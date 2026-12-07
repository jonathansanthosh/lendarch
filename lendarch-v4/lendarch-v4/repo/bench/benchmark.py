"""Score docintel against labelled statements.

Usage:
    python bench/benchmark.py --set provided=../data_a --set test=../gen_test --pack ../data_b/.../  --out bench/results

For every statement it compares what docintel read with the answer key:
  * header fields: holder, account last 4, period, opening, closing
  * rows: matched on (date, signed amount); description exact match on matched rows
  * classification: our category vs the labelled category
A statement is "perfect" when every field and every row matches.
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import re
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from decimal import Decimal
from difflib import SequenceMatcher

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from docintel.api_core import extract_file  # noqa: E402

CAT_ALIASES = {"payroll": "payroll", "merchant_settlement": "merchant_settlement"}


def D(x) -> Decimal:
    return Decimal(str(x).replace(",", "").replace("$", "")).quantize(Decimal("0.01"))


def norm_desc(s: str) -> str:
    return re.sub(r"\s+", " ", s.upper()).strip()


def norm_name(s: str) -> str:
    return re.sub(r"[^a-z]", "", (s or "").lower())


def last4(s: str) -> str:
    d = re.sub(r"\D", "", s or "")
    return d[-4:]


def load_truth_a(path: str) -> dict:
    t = json.load(open(path))
    rows = [{"date": r["date"], "amount": D(r["amount"]), "description": r["description"],
             "category": r.get("category"), "section": r.get("section")} for r in t["transactions"]]
    return {"holder": t["account_holder"]["name"], "account": t["account"]["masked_number"],
            "period_start": t["period_start"], "period_end": t["period_end"],
            "opening": D(t["opening_balance"]), "closing": D(t["closing_balance"]), "rows": rows,
            "layout": t.get("layout", "?")}


def load_truth_b(path: str) -> dict:
    t = json.load(open(path))
    rows = [{"date": r["date"], "amount": D(r["credit"]) - D(r["debit"]), "description": r["description"],
             "category": None} for r in t["transactions"]]
    return {"holder": t["account_holder"], "account": t["account_number"], "period_start": rows[0]["date"][:8] + "01",
            "period_end": None, "opening": D(t["opening_balance"]), "closing": D(t["closing_balance"]),
            "rows": rows, "layout": "pack"}


def score_one(job: tuple[str, str, str, str]) -> dict:
    set_name, variant, pdf, truth_path = job
    truth = load_truth_a(truth_path) if truth_path.endswith("_truth.json") else load_truth_b(truth_path)
    t0 = time.time()
    try:
        r = extract_file(pdf)
    except Exception as exc:
        return {"set": set_name, "variant": variant, "file": os.path.basename(pdf), "error": repr(exc)}
    secs = time.time() - t0
    st = r.get("statement") or {}
    accts = st.get("accounts", [])
    rows = []
    for a in accts:
        for x in a["transactions"]:
            rows.append(x)
    opening = sum((D(a["opening_balance"]) for a in accts if a["opening_balance"] is not None), Decimal(0)) if accts else None
    closing = sum((D(a["closing_balance"]) for a in accts if a["closing_balance"] is not None), Decimal(0)) if accts else None

    # match rows on (date, amount)
    pool = defaultdict(list)
    for i, x in enumerate(rows):
        pool[(x["date"], D(x["amount"]))].append(i)
    matched, desc_ok, desc_near, cat_total, cat_ok = 0, 0, 0, 0, 0
    misses, cat_conf = [], Counter()
    for tr in truth["rows"]:
        key = (tr["date"], tr["amount"])
        if pool.get(key):
            i = pool[key].pop(0)
            matched += 1
            ratio = SequenceMatcher(None, norm_desc(rows[i]["description"]), norm_desc(tr["description"])).ratio()
            desc_near += ratio >= 0.9
            if norm_desc(rows[i]["description"]) == norm_desc(tr["description"]):
                desc_ok += 1
            elif len(misses) < 4:
                misses.append(f"desc: {rows[i]['description']!r} vs {tr['description']!r}")
            if tr.get("category") and rows[i].get("classification"):
                cat_total += 1
                pred = rows[i]["classification"]["category"]
                if pred == tr["category"]:
                    cat_ok += 1
                else:
                    cat_conf[(tr["category"], pred)] += 1
        elif len(misses) < 4:
            misses.append(f"missing row {tr['date']} {tr['amount']} {tr['description'][:40]}")
    fields = {
        "holder": norm_name(st.get("holder")) == norm_name(truth["holder"]),
        "account": bool(accts) and last4(truth["account"]) in re.sub(r"\D", "", accts[0]["account_number"]),
        "period": st.get("period_start") == truth["period_start"] and (truth["period_end"] is None or st.get("period_end") == truth["period_end"]),
        "opening": opening == truth["opening"],
        "closing": closing == truth["closing"],
    }
    n_t, n_r = len(truth["rows"]), len(rows)
    perfect = all(fields.values()) and matched == n_t == n_r and desc_ok == n_t
    # Money-correct: every amount, date, opening and closing right (descriptions may have OCR typos).
    money_correct = fields["opening"] and fields["closing"] and matched == n_t == n_r
    flagged = r.get("read_status") != "complete" or any(a["integrity"]["status"] != "consistent" for a in accts)
    return {
        "set": set_name, "variant": variant, "file": os.path.basename(pdf), "layout": truth["layout"],
        "seconds": round(secs, 2), "read_status": r.get("read_status"),
        "integrity": [a["integrity"]["status"] for a in accts],
        "fields": fields, "rows_truth": n_t, "rows_read": n_r, "rows_matched": matched, "desc_exact": desc_ok, "desc_near": desc_near,
        "cat_total": cat_total, "cat_ok": cat_ok, "cat_confusions": {f"{a}->{b}": c for (a, b), c in cat_conf.items()},
        "perfect": perfect, "money_correct": money_correct, "flagged": flagged,
        "silent_error": (not money_correct) and not flagged, "misses": misses, "ledger_repairs": sum(1 for x in rows if "ledger repair" in x.get("sign_source", "")),
        "min_conf": r.get("quality", {}).get("min_conf"),
    }


def jobs_for_dir(set_name: str, root: str, variants: list[str]) -> list[tuple]:
    out = []
    for truth in sorted(glob.glob(os.path.join(root, "*_truth.json"))):
        stem = truth[: -len("_truth.json")]
        for v in variants:
            pdf = f"{stem}_{v}.pdf"
            if os.path.exists(pdf):
                out.append((set_name, v, pdf, truth))
    return out


def jobs_for_pack(set_name: str, root: str) -> list[tuple]:
    out = []
    for truth in sorted(glob.glob(os.path.join(root, "Ground_Truth", "*.json"))):
        name = os.path.splitext(os.path.basename(truth))[0]
        pdf = os.path.join(root, "PDFs", name + ".pdf")
        if os.path.exists(pdf):
            out.append((set_name, "digital", pdf, truth))
    return out


def summarize(results: list[dict]) -> list[dict]:
    groups = defaultdict(list)
    for r in results:
        groups[(r["set"], r["variant"])].append(r)
    table = []
    for (s, v), rs in sorted(groups.items()):
        ok = [r for r in rs if "error" not in r]
        rt = sum(r["rows_truth"] for r in ok)
        rr = sum(r["rows_read"] for r in ok)
        rm = sum(r["rows_matched"] for r in ok)
        de = sum(r["desc_exact"] for r in ok)
        dn = sum(r["desc_near"] for r in ok)
        ct = sum(r["cat_total"] for r in ok)
        co = sum(r["cat_ok"] for r in ok)
        fields = Counter()
        for r in ok:
            for k, val in r["fields"].items():
                fields[k] += int(val)
        table.append({
            "set": s, "variant": v, "statements": len(rs), "errors": len(rs) - len(ok),
            "perfect_statements": sum(r["perfect"] for r in ok),
            "row_recall": round(rm / rt, 4) if rt else None,
            "row_precision": round(rm / rr, 4) if rr else None,
            "description_exact": round(de / rm, 4) if rm else None,
            "description_near90": round(dn / rm, 4) if rm else None,
            "money_correct": sum(r["money_correct"] for r in ok),
            "flagged_for_review": sum(r["flagged"] for r in ok),
            "silent_errors": sum(r["silent_error"] for r in ok),
            "category_accuracy": round(co / ct, 4) if ct else None,
            **{f"field_{k}": f"{fields[k]}/{len(ok)}" for k in ("holder", "account", "period", "opening", "closing")},
            "consistent_integrity": sum(all(i == "consistent" for i in r["integrity"]) for r in ok),
            "ledger_repairs": sum(r["ledger_repairs"] for r in ok),
            "avg_seconds": round(sum(r["seconds"] for r in ok) / max(len(ok), 1), 2),
        })
    return table


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--set", action="append", default=[], help="name=dir with *_truth.json")
    ap.add_argument("--pack", action="append", default=[], help="name=dir with PDFs/ and Ground_Truth/")
    ap.add_argument("--variants", default="digital,scanned")
    ap.add_argument("--out", default="bench/results")
    ap.add_argument("--workers", type=int, default=os.cpu_count() or 2)
    args = ap.parse_args()
    jobs = []
    for item in args.set:
        name, root = item.split("=", 1)
        jobs += jobs_for_dir(name, root, args.variants.split(","))
    for item in args.pack:
        name, root = item.split("=", 1)
        jobs += jobs_for_pack(name, root)
    with ProcessPoolExecutor(max_workers=args.workers) as ex:
        results = list(ex.map(score_one, jobs))
    os.makedirs(args.out, exist_ok=True)
    table = summarize(results)
    json.dump({"summary": table, "statements": results}, open(os.path.join(args.out, "results.json"), "w"), indent=1, default=str)
    cols = list(table[0].keys()) if table else []
    md = ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    for row in table:
        md.append("| " + " | ".join(str(row[c]) for c in cols) + " |")
    open(os.path.join(args.out, "summary.md"), "w").write("\n".join(md) + "\n")
    print("\n".join(md))
    bad = [r for r in results if not r.get("perfect")]
    for r in bad[:40]:
        print(r["set"], r["variant"], r["file"], r.get("error") or {k: v for k, v in r["fields"].items() if not v}, r.get("rows_truth"), r.get("rows_read"), r.get("rows_matched"), r.get("integrity"), (r.get("misses") or [])[:3])


if __name__ == "__main__":
    main()
