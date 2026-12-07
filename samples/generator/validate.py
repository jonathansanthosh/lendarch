#!/usr/bin/env python3
"""Validate generated statements: arithmetic, text-layer coverage, scanned box alignment."""
import json, sys, os, glob, re
import pymupdf
from PIL import Image, ImageDraw
import io

out = sys.argv[1]
ok = True
def c2(s): return int(round(float(s.replace(",", "")) * 100))

prev_close = {}
for tp in sorted(glob.glob(os.path.join(out, "*_truth.json"))):
    t = json.load(open(tp)); sid = t["statement_id"]
    tx = t["transactions"]
    o, cl = c2(t["opening_balance"]), c2(t["closing_balance"])
    s = sum(x["amount_cents"] for x in tx)
    arith = (o + s == cl)
    # running balance check per section
    rb_ok = True
    if t["layout"] == "B":
        for sec in ("savings", "checking"):
            b = c2(t["extra"][f"{sec}_open"])
            for x in [x for x in tx if x["section"] == sec]:
                b += x["amount_cents"]; rb_ok &= (b == c2(x["running_balance"]))
            rb_ok &= b == c2(t["extra"][f"{sec}_close"])
    else:
        b = o
        for x in tx:
            b += x["amount_cents"]; rb_ok &= (b == c2(x["running_balance"]))
    # continuity across months
    acct = sid.split("_")[0]
    cont = True
    if acct in prev_close:
        cont = prev_close[acct] == o
    prev_close[acct] = cl
    # text-layer coverage: every description token sequence + amount present
    doc = pymupdf.open(tp.replace("_truth.json", "_digital.pdf"))
    text = re.sub(r"\s+", " ", " ".join(p.get_text() for p in doc))
    missing = []
    for x in tx:
        if x["section"] == "checks":
            needle = str(x["check_number"])
        else:
            needle = x["description"]
        if needle not in text:
            missing.append(needle)
        amt = x["amount"].lstrip("-")
        if amt not in text:
            missing.append("AMT " + amt)
    # word file consistency
    wd = json.load(open(tp.replace("_truth.json", "_words_digital.json")))
    ws = json.load(open(tp.replace("_truth.json", "_words_scanned.json")))
    same = all(len(a["words"]) == len(b["words"]) for a, b in zip(wd["pages"], ws["pages"]))
    nwords = sum(len(p["words"]) for p in wd["pages"])
    status = arith and rb_ok and cont and not missing and same
    ok &= status
    print(f"{sid}: arith={arith} running_bal={rb_ok} carryover={cont} "
          f"text_missing={len(missing)} words={nwords} scan_boxes_match={same} -> {'PASS' if status else 'FAIL'}")
    for m in missing[:5]:
        print("   missing:", m)

# overlay scanned boxes for visual check (first page of two samples)
for sid in sys.argv[2:]:
    ws = json.load(open(os.path.join(out, f"{sid}_words_scanned.json")))
    doc = pymupdf.open(os.path.join(out, f"{sid}_scanned.pdf"))
    pg = ws["pages"][0]
    pix = doc[0].get_pixmap(dpi=pg["dpi"])
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    d = ImageDraw.Draw(img)
    for w in pg["words"]:
        if not w["watermark"]:
            d.polygon([tuple(p) for p in w["quad"]], outline=(255, 0, 0))
    img.crop((0, 0, img.width, img.height // 2)).save(f"/home/claude/png/{sid}_overlay.png")
print("ALL PASS" if ok else "FAILURES")
