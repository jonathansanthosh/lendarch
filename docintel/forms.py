"""Paystubs, W-2s and IRS transcripts.

These are forms: a printed label sits next to (or above) its value. So we find
the label, then take the nearest money token to its right on the same line, or
directly below it in the same column. Every value keeps its page and box.
"""

from __future__ import annotations

import re
from decimal import Decimal

from .layout import Line
from .money import parse_money


def _conf(w) -> int:
    """Field confidence 0 to 100: 100 for the text layer, the Tesseract word confidence for OCR."""
    return int(round(min(1.0, max(0.0, w.conf)) * 100))


def _first_money_after(line: Line, label_regex: str) -> tuple[Decimal, dict] | None:
    m = re.search(label_regex, line.text, re.I)
    if not m:
        return None
    pos = 0
    for w in line.words:
        start = pos
        pos += len(w.text) + 1
        if start < m.end():
            continue
        tok = parse_money(w.text)
        if tok:
            return tok.value * (tok.sign or 1), {"page": line.page, "box": w.box(), "label": m.group(0), "conf": _conf(w)}
    return None


def _two_after(line: Line, label_regex: str) -> tuple[Decimal, Decimal | None, dict] | None:
    """Current and year-to-date amounts on one paystub row: 'Overtime Earnings $1,000.00 $6,500.00'."""
    m = re.search(label_regex, line.text, re.I)
    if not m:
        return None
    pos, vals, boxes, confs = 0, [], [], []
    for w in line.words:
        start = pos
        pos += len(w.text) + 1
        if start < m.end():
            continue
        tok = parse_money(w.text)
        if tok:
            vals.append(tok.value * (tok.sign or 1))
            boxes.append(w.box())
            confs.append(_conf(w))
    if not vals:
        return None
    return vals[0], (vals[1] if len(vals) > 1 else None), {"page": line.page, "box": boxes[0], "label": m.group(0), "conf": confs[0]}


def _find_two(lines: list[Line], label_regex: str):
    for ln in lines:
        hit = _two_after(ln, label_regex)
        if hit:
            return hit
    return None


def _find(lines: list[Line], label_regex: str) -> tuple[Decimal, dict] | None:
    for ln in lines:
        hit = _first_money_after(ln, label_regex)
        if hit:
            return hit
    return None


def _below(lines: list[Line], label_regex: str, want_money: bool = True) -> tuple[object, dict] | None:
    """Value printed under a label in the same column (W-2 boxes)."""
    for i, ln in enumerate(lines):
        for j, w in enumerate(ln.words):
            seg = " ".join(x.text for x in ln.words[j:j + 6])
            if not re.match(label_regex, seg, re.I):
                continue
            x0 = w.x0
            for nxt in lines[i + 1:i + 3]:
                cands = [x for x in nxt.words if x.x0 >= x0 - 8]
                if want_money:
                    for c in cands:
                        tok = parse_money(c.text)
                        if tok:
                            return tok.value, {"page": nxt.page, "box": c.box(), "label": seg, "conf": _conf(c)}
                else:
                    near = [x for x in nxt.words if abs(x.x0 - x0) < 40 or x.x0 >= x0 - 8]
                    texts = []
                    for c in near:
                        if parse_money(c.text):
                            break
                        texts.append(c.text)
                    if texts:
                        return " ".join(texts), {"page": nxt.page, "box": near[0].box(), "label": seg}
    return None


def _text_after(lines: list[Line], label_regex: str) -> tuple[str, dict] | None:
    for ln in lines:
        m = re.search(label_regex + r"\s*:?\s*(.+)", ln.text, re.I)
        if m:
            return m.group(m.lastindex).strip(), {"page": ln.page, "box": ln.box(), "label": label_regex}
    return None


def _freq(text: str) -> str:
    u = re.sub(r"[^A-Z]", "", text.upper())
    if "BIWEEK" in u:
        return "BIWEEKLY"
    if "SEMI" in u:
        return "SEMIMONTHLY"
    if "WEEK" in u:
        return "WEEKLY"
    if "ANNUAL" in u or "YEAR" in u:
        return "ANNUAL"
    if "MONTH" in u:
        return "MONTHLY"
    return ""


def parse_paystub(lines: list[Line]) -> dict:
    text = "\n".join(ln.text for ln in lines)
    fields: dict = {}
    prov: dict = {}

    def put(name, hit):
        if hit:
            fields[name], prov[name] = hit
    first = lines[0].text if lines else ""
    employer = re.split(r"\s+[—-]\s+|\s+earnings statement", first, flags=re.I)[0].strip()
    fields["employer"] = employer
    prov["employer"] = {"page": 1, "box": lines[0].box() if lines else []}
    emp = _text_after(lines, r"employee(?:\s+name)?")
    if emp:
        fields["employee"] = re.split(r"\s+(?:Employee\s+)?(?:SSN|ID)\b", emp[0])[0].strip(" :")
        prov["employee"] = emp[1]
    pd = re.search(r"pay\s*date:?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{2,4})", text, re.I)
    fields["pay_date"] = pd[1] if pd else ""
    fq = re.search(r"pay\s*frequency:?\s*([A-Za-z\- ]+)", text, re.I)
    fields["frequency"] = _freq(fq[1]) if fq else ""
    pp = re.search(r"pay\s*period:?\s*(\S+)\s*(?:to|-|–)\s*(\S+)", text, re.I)
    fields["period"] = [pp[1], pp[2]] if pp else None
    # Each earnings row prints the current amount and then the year-to-date amount.
    # Fannie Mae B3-3.2-01 requires the paystub to show YTD earnings, and the
    # variable-income history rule (B3-3.3-02) is measured from them.
    for name, rx in (("base", r"(regular|base)(\s+base)?\s+(pay|earnings|salary|wages)|regular\b"),
                     ("overtime", r"overtime"), ("bonus", r"bonus"), ("commission", r"commission"),
                     ("gross", r"gross\s+pay|total\s+gross|gross\s+earnings")):
        hit = _find_two(lines, rx)
        if hit:
            cur, ytd, src = hit
            fields[name], prov[name] = cur, src
            if ytd is not None:
                fields[f"{name}_ytd"] = ytd
    put("net", _find(lines, r"net\s+pay"))
    hours = re.search(r"(\d+(?:\.\d+)?)\s*(?:hrs|hours)\b", text, re.I)
    rate = re.search(r"(?:rate|@)\s*\$?(\d+\.\d{2})", text, re.I)
    hours_ytd = re.search(r"hours?\s+ytd\s*:?\s*(\d+(?:\.\d+)?)", text, re.I)
    if hours:
        fields["hours"] = Decimal(hours.group(1))
    if rate:
        fields["rate"] = Decimal(rate.group(1))
    if hours_ytd:
        fields["hours_ytd"] = Decimal(hours_ytd.group(1))
    ein = re.search(r"\b(\d{2}-\d{7})\b", text)
    fields["ein"] = ein[1] if ein else ""
    fields["one_time"] = bool(re.search(r"one[- ]time|discretionary|spot bonus|sign[- ]on", text, re.I))
    for k in ("overtime", "bonus", "commission"):
        fields.setdefault(k, Decimal(0))
    fields["has_ytd"] = any(k.endswith("_ytd") for k in fields)
    return {"fields": fields, "provenance": prov}


def parse_w2(lines: list[Line]) -> dict:
    text = "\n".join(ln.text for ln in lines)
    fields: dict = {}
    prov: dict = {}
    year = re.search(r"tax\s+year\s*(\d{4})", text, re.I) or re.search(r"\b(20\d{2})\b", text)
    fields["tax_year"] = int(year[1]) if year else None
    ein = re.search(r"\b(\d{2}-\d{7})\b", text)
    fields["ein"] = ein[1] if ein else ""
    hit = _below(lines, r"1\s+wages", True) or _find(lines, r"wages,\s*tips,\s*other\s+compensation")
    if hit:
        fields["wages"], prov["wages"] = hit
    emp = _below(lines, r"c\s+employer'?s\s+name", False)
    if emp:
        fields["employer"], prov["employer"] = emp
    ee = _below(lines, r"e\s+employee'?s\s+(full\s+)?name", False)
    if ee:
        fields["employee"], prov["employee"] = ee
    memo = re.search(r"box\s*14[^:]*:\s*(.+)", text, re.I)
    fields["memo"] = memo[1].strip() if memo else ""
    # Box 14 sometimes breaks out variable pay: "OVERTIME $7,200.00; BONUS $3,000.00".
    variable = {}
    for kind in ("overtime", "bonus", "commission"):
        mm = re.search(kind + r"\s*:?\s*\$?([\d,]+\.\d{2})", fields["memo"], re.I)
        if mm:
            variable[kind] = Decimal(mm[1].replace(",", ""))
    fields["variable"] = variable
    med = _below(lines, r"5\s+medicare", True) or _find(lines, r"medicare\s+wages")
    if med:
        fields["medicare_wages"], prov["medicare_wages"] = med
    return {"fields": fields, "provenance": prov}


def parse_transcript(lines: list[Line]) -> dict:
    text = "\n".join(ln.text for ln in lines)
    fields: dict = {}
    prov: dict = {}
    year = re.search(r"tax\s+period\s+ending:?\s*[A-Za-z.]*\s*\d{1,2},?\s*(\d{4})", text, re.I) or re.search(r"tax\s+year:?\s*(\d{4})", text, re.I)
    fields["tax_year"] = int(year[1]) if year else None
    for name, rx in (("wages", r"wages,\s*salaries"), ("unemployment", r"unemployment\s+compensation"), ("schedule_c", r"schedule\s*c"), ("agi", r"adjusted\s+gross\s+income"),
                     ("total_income", r"total\s+income"), ("taxable_income", r"taxable\s+income")):
        hit = _find(lines, rx)
        if hit:
            fields[name], prov[name] = hit
    tp = re.search(r"taxpayer\s+name:?\s*(.+)", text, re.I)
    fields["taxpayer"] = tp[1].strip() if tp else ""
    fs = re.search(r"filing\s+status:?\s*([A-Za-z ]+)", text, re.I)
    fields["filing_status"] = fs[1].strip() if fs else ""
    return {"fields": fields, "provenance": prov}
