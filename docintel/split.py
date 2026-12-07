"""Find the separate documents inside one file (a "combined PDF").

Borrowers often send one PDF holding a paystub, two W-2s and three months of statements. Each page is
classified on its own with classify(), then pages are grouped into documents. A new document starts
when:

  * the page type changes;
  * bank statement: the account number or the statement period changes, or "Page 1 of N" appears;
  * paystub: the pay date changes;
  * W-2: the tax year, the employer EIN or the employee changes;
  * tax transcript: the tax year changes.

A page with no strong type (blank, cover sheet, "continued" page, fine print) is never classified on
its own: it joins the document before it (or the first document, when it comes first).

When the code is not sure, a person decides. A page whose type is a close call between two types is
not put in any document: it becomes a held item ("Pages 7 to 8 of packet.pdf could not be
identified...") and nothing on it is read into income.

W-2 PDFs often print copies B, C and 2 of the same form. Pages of one W-2 with the same year, EIN,
employee and wages are one document; only the first copy is read, with the note "3 copies of the same
W-2; one used", so wages are never counted twice.

Everything here is deterministic: keyword scores and printed keys. No model is involved.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from .classify import classify
from .dates import find_period
from .forms import parse_paystub, parse_transcript, parse_w2
from .layout import build_lines
from .pages import Page
from .statement import _account_number

# A page whose type wins by less than this (0.5 = a tie, 1.0 = no competitor) is a close call.
TYPE_CONF_FLOOR = 0.6

_PAGE_ONE = re.compile(r"\bpage\s+1\s+of\s+\d+\b", re.I)


@dataclass
class PageInfo:
    number: int
    kind: str  # bank_statement | paystub | w2 | tax_transcript | unreadable
    confidence: float
    keys: dict
    page_one: bool
    wages: str = ""


@dataclass
class Group:
    kind: str
    pages: list[int]
    confidence: float
    keys: dict = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)
    read_pages: list[int] = field(default_factory=list)  # pages actually read (one copy of a W-2)


def _keys(kind: str, lines) -> tuple[dict, str]:
    text = "\n".join(ln.text for ln in lines)
    if kind == "bank_statement":
        top = [ln.text for ln in lines[: max(8, len(lines) // 4)]]
        start, end, _ = find_period([ln.text for ln in lines])
        keys = {"account": _account_number("\n".join(top), allow_bare=False)}
        if start and end:
            keys["period"] = f"{start.isoformat()}..{end.isoformat()}"
        return {k: v for k, v in keys.items() if v}, ""
    if kind == "paystub":
        f = parse_paystub(lines)["fields"]
        return ({"pay_date": f["pay_date"]} if f.get("pay_date") else {}), ""
    if kind == "w2":
        f = parse_w2(lines)["fields"]
        keys = {"tax_year": f.get("tax_year"), "ein": f.get("ein"), "employee": (f.get("employee") or "").strip().lower()}
        return {k: v for k, v in keys.items() if v}, str(f.get("wages") or "")
    if kind == "tax_transcript":
        f = parse_transcript(lines)["fields"]
        return ({"tax_year": f["tax_year"]} if f.get("tax_year") else {}), ""
    _ = text
    return {}, ""


def page_info(page: Page) -> PageInfo:
    lines = build_lines(page)
    text = "\n".join(ln.text for ln in lines)
    kind, conf, _ = classify(text)
    keys, wages = _keys(kind, lines) if kind != "unreadable" else ({}, "")
    return PageInfo(page.number, kind, float(conf), keys, bool(_PAGE_ONE.search(text)), wages)


def _differs(a: dict, b: dict) -> list[str]:
    """Keys printed on both pages with different values."""
    return [k for k in a if k in b and a[k] != b[k]]


def plan(pages: list[Page]) -> dict:
    """Group pages into documents. Returns {"groups": [Group...], "held": [{"pages": [a, b], "reason": str}]}."""
    infos = [page_info(p) for p in pages]
    groups: list[Group] = []
    held_pages: list[int] = []
    leading: list[int] = []  # weak pages before the first document
    for info in infos:
        if info.kind == "unreadable":
            if groups:
                groups[-1].pages.append(info.number)
            else:
                leading.append(info.number)
            continue
        if info.confidence < TYPE_CONF_FLOOR:
            held_pages.append(info.number)
            continue
        cur = groups[-1] if groups else None
        new = cur is None or cur.kind != info.kind
        if not new and cur is not None:
            changed = _differs(info.keys, cur.keys)
            if info.kind == "bank_statement" and info.page_one and len(cur.pages) > 0:
                changed.append("page 1 of N")
            if info.kind == "w2" and not changed and info.wages and cur.keys.get("_wages") and info.wages != cur.keys["_wages"]:
                changed.append("wages")
            new = bool(changed)
        if new:
            keys = dict(info.keys)
            if info.wages:
                keys["_wages"] = info.wages
            groups.append(Group(info.kind, [info.number], info.confidence, keys, [], [info.number]))
        else:
            assert cur is not None
            cur.pages.append(info.number)
            cur.confidence = min(cur.confidence, info.confidence)
            for k, v in info.keys.items():
                cur.keys.setdefault(k, v)
            if info.kind == "w2":
                # Same year, EIN, employee and wages: another printed copy of the same W-2.
                cur.notes.append("copy")
            else:
                cur.read_pages.append(info.number)
    if leading:
        if groups:
            groups[0].pages = sorted(leading + groups[0].pages)
            groups[0].read_pages = sorted(leading + groups[0].read_pages)
        else:
            groups.append(Group("unreadable", leading, 0.0, {}, [], list(leading)))
    for g in groups:
        g.pages.sort()
        copies = g.notes.count("copy")
        g.notes = [n for n in g.notes if n != "copy"]
        if g.kind == "w2" and copies:
            g.notes.append(f"{copies + 1} copies of the same W-2; one used")
        elif g.kind != "w2":
            # Weak pages that joined (continued pages, fine print) are read with their document.
            g.read_pages = list(g.pages)
        else:
            # Keep weak pages that sit inside the first copy's range (a W-2 instructions page is not read).
            g.read_pages = sorted(set(g.read_pages))
        g.keys.pop("_wages", None)
    held = []
    for run in _runs(sorted(held_pages)):
        held.append({"pages": [run[0], run[-1]]})
    return {"groups": groups, "held": held, "infos": infos}


def _runs(numbers: list[int]) -> list[list[int]]:
    out: list[list[int]] = []
    for n in numbers:
        if out and n == out[-1][-1] + 1:
            out[-1].append(n)
        else:
            out.append([n])
    return out


def held_reason(first: int, last: int, file_name: str) -> str:
    where = f"Page {first}" if first == last else f"Pages {first} to {last}"
    return f"{where} of {file_name} could not be identified. Please check them or upload them separately."


def describe(result: dict, file_name: str) -> dict:
    """The JSON printed by `python -m docintel split FILE`."""
    return {
        "file": file_name,
        "pages": len(result["infos"]),
        "documents": [
            {"pages": [g.pages[0], g.pages[-1]], "page_list": g.pages, "read_pages": g.read_pages, "document_type": g.kind,
             "split_confidence": round(g.confidence, 3), "keys": g.keys, "notes": g.notes}
            for g in result["groups"]
        ],
        "held": [{"pages": h["pages"], "reason": held_reason(h["pages"][0], h["pages"][1], file_name)} for h in result["held"]],
        "page_types": [{"page": i.number, "type": i.kind, "confidence": round(i.confidence, 3), "keys": i.keys} for i in result["infos"]],
    }
