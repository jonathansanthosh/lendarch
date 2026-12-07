"""One call that reads a file and returns a reviewed, explainable result.

    extract_file("statement.pdf") -> dict (JSON-ready)

The result says three separate things, on purpose:
  * what is printed (fields and rows, each with page + box provenance),
  * how sure the reader is (OCR confidence, text layer vs scan),
  * whether the figures agree with each other (integrity checks).

Keeping these apart matters. A tampered statement can be read perfectly
(high confidence) and still fail integrity. A blurry scan can be honest and
still be unreadable. The engine treats those two very differently: tamper
rejects the file, unreadable asks for a better copy.
"""

from __future__ import annotations

import dataclasses
import hashlib
import os
import time
from decimal import Decimal

from .classify import classify
from .formats import ROOT, HeldFile, converted_dir, readable_path, sniff
from .forms import parse_paystub, parse_transcript, parse_w2
from .layout import all_lines
from .money import parse_money, q
from .pages import load_pages
from .statement import parse_statement
from .txn_classify import classify_txn, payer_key

SCHEMA_VERSION = "docintel/1.0"

# Below this, an OCR'd figure is not trusted for money math.
NUMERIC_CONF_FLOOR = 0.80


def _dec(v):
    if isinstance(v, Decimal):
        return str(q(v))
    if isinstance(v, dict):
        return {k: _dec(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_dec(x) for x in v]
    return v


def _numeric_quality(pages, lines) -> dict:
    confs = [w.conf for ln in lines for w in ln.words if parse_money(w.text)]
    ocr = any(p.source == "ocr" for p in pages)
    if not confs:
        return {"ocr": ocr, "money_tokens": 0, "min_conf": 0.0, "mean_conf": 0.0, "low_conf_tokens": 0}
    low = sum(1 for c in confs if c < NUMERIC_CONF_FLOOR)
    return {
        "ocr": ocr,
        "money_tokens": len(confs),
        "min_conf": round(min(confs), 3),
        "mean_conf": round(sum(confs) / len(confs), 3),
        "low_conf_tokens": low,
    }


def _integrity(acct) -> dict:
    """Tell a misread apart from an altered document.

    rows_reconcile  printed_totals_reconcile   reading
    pass            pass/absent                 consistent
    fail            pass                        rows misread or missing (ask for a clearer copy)
    pass            fail                        printed summary disagrees with its own rows (possible alteration)
    fail            fail, rows == totals        ending balance disagrees with everything (possible alteration)
    """
    by = {c["check"]: c["passed"] for c in acct.checks}
    repaired = [t for t in acct.txns if "ledger repair" in t.sign_source or any(n.startswith("OCR read balance") for n in t.notes)]
    structural = [c["check"] for c in acct.checks if c["check"] in ("all_amount_lines_parsed", "row_spacing") and not c["passed"]]
    rows = by.get("rows_reconcile")
    totals = by.get("printed_totals_reconcile")
    rows_vs_totals = by.get("credits_match_rows", True) and by.get("debits_match_rows", True)
    if rows is None:
        return {"status": "incomplete", "detail": "Opening or closing balance not found."}
    if rows and totals in (True, None) and structural:
        return {"status": "misread", "detail": "Balances agree, but " + " and ".join(structural) + " failed, so a row may be missing."}
    if rows and totals in (True, None) and repaired:
        return {"status": "repaired_needs_review",
                "detail": f"Balances agree only after {len(repaired)} OCR figure(s) were replaced by ledger-implied values. A person should confirm them."}
    if rows and totals in (True, None):
        return {"status": "consistent", "detail": "Rows, totals and balances agree."}
    if not rows and totals:
        return {"status": "misread", "detail": "Printed totals tie to the closing balance but the rows do not. A row was misread or missed."}
    if rows and totals is False:
        return {"status": "tamper_suspected", "detail": "Rows tie to the closing balance but the printed totals do not."}
    if not rows and totals is False and rows_vs_totals:
        return {"status": "tamper_suspected", "detail": "Rows match the printed totals, but neither ties to the printed closing balance."}
    return {"status": "misread", "detail": "Rows and printed totals both disagree with the closing balance."}


def _page_mean_conf(p) -> float:
    if p.source != "ocr":
        return 1.0
    return round(sum(w.conf for w in p.words) / len(p.words), 3) if p.words else 0.0


def _held(path: str, sha: str, reason: str, t0: float) -> dict:
    """A file that is not read (old Word format, a zip, HEIC without its package, an empty Word file)."""
    return {
        "schema_version": SCHEMA_VERSION,
        "file": os.path.basename(path),
        "sha256": sha,
        "source_format": sniff(path),
        "document_type": "unreadable",
        "type_confidence": 0.0,
        "type_scores": {},
        "pages": [],
        "quality": {"ocr": False, "money_tokens": 0, "min_conf": 0.0, "mean_conf": 0.0, "low_conf_tokens": 0},
        "issues": [reason],
        "hold_reason": reason,
        "read_status": "unreadable",
        "elapsed_ms": int((time.time() - t0) * 1000),
    }


def extract_file(path: str, classify_rows: bool = True, split: bool = True, page_range: tuple[int, int] | None = None) -> dict:
    """Read one file. A file holding several documents also gets documents[] (see split.py).

    A file with a single document keeps exactly the shape and values it always had; documents[] then
    has one entry that points at the top-level result.

    page_range=(first, last) reads only those pages, as one document (a document the loan officer kept
    from a combined PDF). Page numbers in the result still refer to the original file.
    """
    t0 = time.time()
    with open(path, "rb") as f:
        sha = hashlib.sha256(f.read()).hexdigest()
    try:
        readable, source_format, notes = readable_path(path)
        pages = load_pages(readable)
    except HeldFile as exc:
        return _held(path, sha, str(exc), t0)
    if page_range:
        first, last = max(1, page_range[0]), min(len(pages), page_range[1])
        numbers = list(range(first, last + 1))
        if not numbers:
            return _held(path, sha, f"Pages {page_range[0]} to {page_range[1]} are not in {os.path.basename(path)}.", t0)
        out = _read_with_retry(readable, pages, numbers, os.path.basename(path), sha, classify_rows)
        _map_pages(out, {i: n for i, n in enumerate(numbers, start=1)})
        out["page_range"] = [first, last]
        if source_format != "pdf":
            out["source_format"] = source_format
        if notes:
            out["notes"] = list(notes)
        out["elapsed_ms"] = int((time.time() - t0) * 1000)
        return out
    out = _read_with_retry(readable, pages, None, os.path.basename(path), sha, classify_rows)
    if source_format != "pdf":
        out["source_format"] = source_format
    if notes:
        out["notes"] = list(notes)
    if split and sniff(readable) == "pdf" and len(pages) > 1:
        _split_documents(out, pages, readable, sha, classify_rows)
    out["elapsed_ms"] = int((time.time() - t0) * 1000)
    return out


def _checks_summary(out: dict) -> tuple[int, int, bool]:
    """(checks passed, checks run, every account consistent) for a statement reading."""
    accts = (out.get("statement") or {}).get("accounts") or []
    checks = [c for a in accts for c in a.get("checks", [])]
    consistent = bool(accts) and all(a["integrity"]["status"] == "consistent" for a in accts)
    return sum(1 for c in checks if c["passed"]), len(checks), consistent


def _passes_all(out: dict) -> bool:
    passed, total, consistent = _checks_summary(out)
    return out.get("document_type") == "bank_statement" and out.get("read_status") == "complete" and consistent and passed == total


def _read_with_retry(readable: str, pages, numbers: list[int] | None, name: str, sha: str, classify_rows: bool) -> dict:
    """Read the pages once; a scanned statement that fails its self-checks is read once more.

    The retry renders the scan at 400 dpi with contrast normalization and a light denoise (never a
    black-and-white threshold). It is used only when it passes every self-check; otherwise the first
    reading stands. The two readings are never mixed: every row comes from one of them. Both attempts
    are recorded in read_attempts for the audit trail. Handwriting is assessed on the pages used.
    """
    from .handwriting import assess

    chosen = _renumbered(pages, numbers) if numbers else pages
    out = _read_pages(chosen, name, sha, classify_rows)
    if out["quality"]["ocr"] and out["document_type"] == "bank_statement" and not _passes_all(out):
        p1, t1, _ = _checks_summary(out)
        first = {"attempt": 1, "dpi": max((p.dpi or 0) for p in chosen) or None, "method": "standard",
                 "checks_passed": p1, "checks_total": t1, "read_status": out["read_status"]}
        try:
            again = load_pages(readable, retry=True)
            again_chosen = _renumbered(again, numbers) if numbers else again
            out2 = _read_pages(again_chosen, name, sha, classify_rows)
            p2, t2, _ = _checks_summary(out2)
            use = _passes_all(out2)
            second = {"attempt": 2, "dpi": 400, "method": "contrast normalized, light denoise",
                      "checks_passed": p2, "checks_total": t2, "read_status": out2["read_status"], "used": use}
        except Exception as exc:  # the retry is a second chance, never a reason to fail the read
            use, out2, again_chosen = False, None, None
            second = {"attempt": 2, "dpi": 400, "method": "contrast normalized, light denoise", "used": False,
                      "error": f"{type(exc).__name__}: {exc}"}
        first["used"] = not use
        if use and out2 is not None:
            out, chosen = out2, again_chosen
            out.setdefault("notes", []).append("Read again at 400 dpi with contrast normalized; the second reading passed every self-check and was used")
        else:
            out.setdefault("notes", []).append("Read again at 400 dpi with contrast normalized; the second reading did not pass every self-check, so the first reading stands")
        out["read_attempts"] = [first, second]
    hand = assess(chosen)
    if hand:
        if numbers:  # page numbers in the original file
            hand = {k: [numbers[n - 1] for n in v] for k, v in hand.items()}
        out["handwriting"] = hand
    return out


def _renumbered(pages, numbers: list[int]):
    """The chosen pages as a document of their own, numbered 1..n (the parsers expect that)."""
    by = {p.number: p for p in pages}
    out = []
    for i, n in enumerate(numbers, start=1):
        p = by[n]
        out.append(dataclasses.replace(p, number=i, words=[dataclasses.replace(w, page=i) for w in p.words]))
    return out


def _map_pages(value, mapping: dict[int, int]):
    """Point every page number in a sub-document's result back at the page in the original file."""
    if isinstance(value, dict):
        for k, v in value.items():
            if k == "page" and isinstance(v, int) and v in mapping:
                value[k] = mapping[v]
            elif k == "number" and isinstance(v, int) and v in mapping and "source" in value:
                value[k] = mapping[v]
            else:
                _map_pages(v, mapping)
    elif isinstance(value, list):
        for v in value:
            _map_pages(v, mapping)
    return value


def _write_sub_pdf(readable: str, sha: str, numbers: list[int]) -> str:
    """The pages of one found document as their own PDF under data/converted/, for the audit trail."""
    import pypdfium2 as pdfium

    name = f"{sha[:16]}_p{numbers[0]}-{numbers[-1]}{'' if numbers == list(range(numbers[0], numbers[-1] + 1)) else '_' + str(len(numbers))}.pdf"
    target = os.path.join(converted_dir(), name)
    if not os.path.exists(target):
        src = pdfium.PdfDocument(readable)
        dst = pdfium.PdfDocument.new()
        dst.import_pages(src, [n - 1 for n in numbers])
        dst.save(target)
    return target


def _split_documents(out: dict, pages, readable: str, sha: str, classify_rows: bool) -> None:
    from .split import describe, held_reason, plan

    found = plan(pages)
    groups, held = found["groups"], found["held"]
    name = out["file"]
    if len(groups) <= 1 and not held:
        g = groups[0] if groups else None
        out["documents"] = [{
            "pages": [1, len(pages)],
            "document_type": out["document_type"],
            "split_confidence": round(g.confidence, 3) if g else 0.0,
            "notes": g.notes if g else [],
            "result": "same as the top level",
        }]
        if g and g.notes:
            out.setdefault("notes", []).extend(g.notes)
        return
    documents = []
    for g in groups:
        numbers = g.read_pages or g.pages
        body = _read_pages(_renumbered(pages, numbers), name, sha, classify_rows)
        mapping = {i: n for i, n in enumerate(numbers, start=1)}
        _map_pages(body, mapping)
        sub_file = ""
        try:
            sub_file = os.path.relpath(_write_sub_pdf(readable, sha, numbers), ROOT)
        except Exception as exc:  # the audit copy is a convenience; reading does not depend on it
            body.setdefault("issues", []).append(f"Could not save the pages as their own PDF: {type(exc).__name__}")
        if g.notes:
            body.setdefault("notes", []).extend(g.notes)
        documents.append({
            "pages": [g.pages[0], g.pages[-1]],
            "page_list": g.pages,
            "read_pages": numbers,
            "page_offset": g.pages[0] - 1,
            "document_type": body["document_type"],
            "split_confidence": round(g.confidence, 3),
            "notes": g.notes,
            "sub_file": sub_file.replace(os.sep, "/"),
            "result": body,
        })
    out["documents"] = documents
    out["held_pages"] = [{"pages": h["pages"], "reason": held_reason(h["pages"][0], h["pages"][1], name)} for h in held]
    out["issues"].append(f"This file holds {len(documents)} documents; each is read on its own (see documents).")
    out["read_status"] = "partial"
    out["split"] = describe(found, name)


def _read_pages(pages, file_name: str, sha: str, classify_rows: bool) -> dict:
    lines = all_lines(pages)
    text = "\n".join(ln.text for ln in lines)
    kind, kind_conf, scores = classify(text)
    quality = _numeric_quality(pages, lines)
    out: dict = {
        "schema_version": SCHEMA_VERSION,
        "file": file_name,
        "sha256": sha,
        "document_type": kind,
        "type_confidence": kind_conf,
        "type_scores": scores,
        "pages": [
            {"number": p.number, "source": p.source, "words": len(p.words), "dpi": p.dpi,
             "width": round(p.width, 1), "height": round(p.height, 1),
             "skew_degrees": p.skew_degrees, "image_px": p.image_px, "mean_conf": _page_mean_conf(p)}
            for p in pages
        ],
        "quality": quality,
        "issues": [],
    }
    page_widths = {p.number: p.width for p in pages}

    if kind == "bank_statement":
        facts, accounts = parse_statement(lines, page_widths)
        accts = []
        for a in accounts:
            rows = []
            for t in a.txns:
                row = t.to_json()
                if classify_rows:
                    row["classification"] = classify_txn(t.description, 1 if t.amount > 0 else -1)
                    row["payer_key"] = payer_key(t.description)
                rows.append(row)
            accts.append({
                "name": a.name,
                "subtype": a.subtype,
                "account_number": a.number,
                "opening_balance": a.opening,
                "closing_balance": a.closing,
                "printed_total_credits": a.printed_credits,
                "printed_total_debits": a.printed_debits,
                "computed_total_credits": a.credits,
                "computed_total_debits": a.debits,
                "opening_provenance": a.opening_src,
                "closing_provenance": a.closing_src,
                "transactions": rows,
                "checks": a.checks,
                "integrity": _integrity(a),
            })
        out["statement"] = {**facts, "accounts": accts}
        complete = bool(accts) and all(x["opening_balance"] is not None and x["closing_balance"] is not None for x in accts)
        if not facts["period_end"]:
            out["issues"].append("Statement period not found.")
        if not complete:
            out["issues"].append("Opening or closing balance not found for an account.")
        misread = [x for x in accts if x["integrity"]["status"] in ("misread", "repaired_needs_review")]
        if misread:
            out["issues"].append("Rows do not reconcile to the balances on " + ", ".join(x["subtype"] for x in misread) + ".")
        out["read_status"] = "complete" if complete and facts["period_end"] and not misread else ("partial" if accts else "unreadable")
    elif kind == "paystub":
        out["paystub"] = parse_paystub(lines)
        f = out["paystub"]["fields"]
        need = [k for k in ("employee", "base", "gross", "net") if f.get(k) in (None, "")]
        out["read_status"] = "complete" if not need else "partial"
        if need:
            out["issues"].append("Missing paystub fields: " + ", ".join(need))
    elif kind == "w2":
        out["w2"] = parse_w2(lines)
        f = out["w2"]["fields"]
        need = [k for k in ("tax_year", "ein", "employer", "employee", "wages") if f.get(k) in (None, "")]
        out["read_status"] = "complete" if not need else "partial"
        if need:
            out["issues"].append("Missing W-2 fields: " + ", ".join(need))
    elif kind == "tax_transcript":
        out["tax_transcript"] = parse_transcript(lines)
        f = out["tax_transcript"]["fields"]
        out["read_status"] = "complete" if f.get("tax_year") and "schedule_c" in f else "partial"
    else:
        out["read_status"] = "unreadable"
        out["issues"].append("The page does not look like a statement, paystub, W-2 or tax transcript.")

    if quality["ocr"] and quality["money_tokens"] and quality["min_conf"] < NUMERIC_CONF_FLOOR:
        out["issues"].append(
            f"{quality['low_conf_tokens']} of {quality['money_tokens']} printed amounts were read below "
            f"{NUMERIC_CONF_FLOOR:.0%} OCR confidence.")
    return _dec(out)
