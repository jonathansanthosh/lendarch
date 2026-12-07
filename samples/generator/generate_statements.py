#!/usr/bin/env python3
"""
Synthetic bank statement generator for OCR / document-AI training.

Every institution, person, merchant and account number produced here is
fictional. Every page carries a "SPECIMEN - SYNTHETIC" watermark and a
footer disclaimer so the output cannot pass as a genuine record.

Outputs per statement:
  <id>_digital.pdf        vector PDF with an embedded text layer
  <id>_scanned.pdf        rasterised, skewed, noisy image-only PDF (no text layer)
  <id>_truth.json         structured ground truth (header, summary, transactions)
  <id>_words_digital.json word boxes in PDF points (origin top-left)
  <id>_words_scanned.json word boxes in pixels of the scanned page image

Usage:
  python3 generate_statements.py --out OUTDIR [--seed 7] [--extra N]
  --extra N  additionally generates N random statements per layout
"""
import argparse, io, json, math, os, random, datetime as dt
from dataclasses import dataclass, field, asdict

from faker import Faker
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.lib import colors
import pymupdf
from PIL import Image, ImageFilter, ImageEnhance
import numpy as np

W, H = letter
WATERMARK = "SPECIMEN - SYNTHETIC DATA - NOT A REAL BANK STATEMENT"
FOOTER = ("Synthetic sample generated for OCR training. Fictional institution and "
          "account holder. Not a valid financial record.")

# --------------------------------------------------------------------------
# money helpers (integer cents)
# --------------------------------------------------------------------------
def fmt(c, trailing_minus=False, signed=False, dollar=False):
    neg = c < 0
    s = f"{abs(c) // 100:,}.{abs(c) % 100:02d}"
    if dollar:
        s = "$" + s
    if neg:
        return s + "-" if trailing_minus else "-" + s
    return ("+" + s) if signed else s

def tm(c):
    return f"{fmt(abs(c)):>14}{'-' if c < 0 else ' '}"

def cents(lo, hi, rng):
    return rng.randint(int(lo * 100), int(hi * 100))

# --------------------------------------------------------------------------
# fictional reference data
# --------------------------------------------------------------------------
MERCHANTS = {
    "grocery": ["FRESHWAY MARKET #0412", "GREENLEAF GROCERS", "VALLEY FOODS CO-OP",
                "SUNRISE SUPERMARKET 118"],
    "fuel": ["QUIKFILL FUEL 2231", "ROADSTAR GAS #77", "MILEPOST PETRO"],
    "dining": ["BLUE KETTLE CAFE", "MAPLE & RYE BISTRO", "TACO HARBOR 09",
               "CORNER SLICE PIZZA", "BREWHOUSE 1919"],
    "retail": ["HOMEBASE HARDWARE", "BRIGHTLINE PHARMACY #330", "CLOUDCART ONLINE*MKTP",
               "NORTHPOINT OUTFITTERS", "PAPER & PIXEL BOOKS"],
    "subs": ["STREAMLY *SUBSCRIPTION", "TUNEBOX MUSIC", "FITCORE GYM DUES"],
}
EMPLOYERS = ["ALDER RIDGE MEDICAL GRP", "KESTREL LOGISTICS INC", "BRIGHTWATER SCHOOL DIST",
             "SUMMIT VIEW ENGINEERING", "OAKHOLLOW COUNTY"]
SERVICERS = ["LAKESHORE HOME LOAN SVCG", "GRANITE PEAK MORTGAGE", "TIDEWATER LOAN SERVICES"]
UTILITIES = ["METRO POWER & LIGHT", "CITY WATER UTIL", "SKYLINK BROADBAND",
             "NORTHSTAR WIRELESS"]
INSURERS = ["SAFEHARBOR AUTO INS", "EVERGREEN MUTUAL INS"]
CITY_STATE = [("Millbrook", "OR"), ("Fairhaven", "WI"), ("Clearwater Springs", "CO"),
              ("Ashford", "NC"), ("Redfield", "IA")]

# --------------------------------------------------------------------------
# data model
# --------------------------------------------------------------------------
@dataclass
class Txn:
    date: str            # ISO
    description: str
    amount: int          # cents, + credit / - debit
    category: str
    section: str = "checking"
    check_number: int | None = None
    balance: int | None = None

@dataclass
class Statement:
    id: str
    layout: str
    institution: dict
    holder: dict
    account: dict
    period_start: str
    period_end: str
    opening_balance: int
    closing_balance: int = 0
    transactions: list = field(default_factory=list)
    extra: dict = field(default_factory=dict)

# --------------------------------------------------------------------------
# transaction simulation
# --------------------------------------------------------------------------
def daterange(start, end):
    d = start
    while d <= end:
        yield d
        d += dt.timedelta(days=1)

def ref(rng, n=10):
    return "".join(rng.choice("0123456789") for _ in range(n))

def personal_txns(rng, start, end, persona, section="checking"):
    t = []
    pay = persona["pay"]
    # biweekly payroll on persona pay-day anchor
    d = persona["pay_anchor"]
    while d < start:
        d += dt.timedelta(days=14)
    while d <= end:
        t.append(Txn(d.isoformat(),
                     f"ACH CREDIT {persona['employer']} PAYROLL PPD ID:{persona['emp_id']}",
                     pay + rng.randint(-1500, 1500), "payroll", section))
        d += dt.timedelta(days=14)
    for day in daterange(start, end):
        if day.day == 1 or (day.day == 2 and start.day != 1 and False):
            pass
    # monthly fixed debits
    month_days = list(daterange(start, end))
    def on(day_of_month):
        for x in month_days:
            if x.day == day_of_month:
                return x
        return None
    m = on(1) or month_days[0]
    if persona.get("housing") == "rent":  # a first-time buyer who rents today
        t.append(Txn(m.isoformat(), f"ACH DEBIT {persona['landlord']} RENT PAYMENT",
                     -persona["mortgage"], "rent", section))
    else:
        t.append(Txn(m.isoformat(),
                     f"ACH DEBIT {persona['servicer']} MTG PYMT LN#****{persona['loan4']}",
                     -persona["mortgage"], "mortgage", section))
    for i, u in enumerate(rng.sample(UTILITIES, 3)):
        d2 = on(rng.choice([5, 8, 12, 15, 19, 22])) or month_days[-1]
        t.append(Txn(d2.isoformat(), f"ACH DEBIT {u} AUTOPAY {ref(rng, 8)}",
                     -cents(48, 210, rng), "utilities", section))
    d3 = on(17) or month_days[len(month_days) // 2]
    t.append(Txn(d3.isoformat(), f"ACH DEBIT {rng.choice(INSURERS)} PREM {ref(rng, 6)}",
                 -cents(96, 188, rng), "insurance", section))
    # card purchases
    for _ in range(rng.randint(14, 24)):
        cat = rng.choices(list(MERCHANTS), weights=[5, 3, 5, 4, 1])[0]
        d4 = rng.choice(month_days)
        lo, hi = {"grocery": (18, 230), "fuel": (28, 74), "dining": (9, 96),
                  "retail": (6, 180), "subs": (9.99, 49.99)}[cat]
        city, st = rng.choice(CITY_STATE)
        desc = (f"POS PURCHASE {d4.strftime('%m/%d')} {rng.choice(MERCHANTS[cat])} "
                f"{city.upper()} {st} CARD 4{rng.randint(100,999)}")
        t.append(Txn(d4.isoformat(), desc, -cents(lo, hi, rng), "card", section))
    # ATM
    for _ in range(rng.randint(0, 3)):
        d5 = rng.choice(month_days)
        t.append(Txn(d5.isoformat(), f"ATM WITHDRAWAL {ref(rng, 6)} {rng.choice(CITY_STATE)[0].upper()}",
                     -rng.choice([4000, 6000, 10000, 20000]), "atm", section))
    # P2P
    fk = persona["faker"]
    for _ in range(rng.randint(1, 4)):
        d6 = rng.choice(month_days)
        if rng.random() < 0.5:
            t.append(Txn(d6.isoformat(), f"P2P TRANSFER FROM {fk.first_name().upper()} {fk.last_name().upper()} CONF# {ref(rng,9)}",
                         cents(15, 400, rng), "p2p_in", section))
        else:
            t.append(Txn(d6.isoformat(), f"P2P PAYMENT TO {fk.first_name().upper()} {fk.last_name().upper()} CONF# {ref(rng,9)}",
                         -cents(15, 300, rng), "p2p_out", section))
    # one paper check
    if rng.random() < 0.7:
        d7 = rng.choice(month_days)
        n = persona["next_check"]; persona["next_check"] += 1
        t.append(Txn(d7.isoformat(), f"CHECK {n}", -cents(40, 650, rng), "check", section, check_number=n))
    # transfer to savings
    d8 = rng.choice(month_days)
    t.append(Txn(d8.isoformat(), f"ONLINE TRANSFER TO SAVINGS XXXXXX{persona['sav4']} REF #{ref(rng,8)}",
                 -rng.choice([10000, 25000, 50000]), "transfer_out", section))
    return t

def business_txns(rng, start, end, persona):
    t = []
    days = [d for d in daterange(start, end) if d.weekday() < 5]
    for d in days:
        if rng.random() < 0.75:
            t.append(Txn(d.isoformat(), f"CARD SETTLEMENT BATCH {ref(rng,6)} MID {persona['mid']}",
                         cents(300, 4200, rng), "merchant_settlement", "deposits"))
    for _ in range(rng.randint(3, 6)):
        d = rng.choice(days)
        t.append(Txn(d.isoformat(), f"MOBILE DEPOSIT REF {ref(rng,9)}",
                     cents(250, 6800, rng), "mobile_deposit", "deposits"))
    if rng.random() < 0.6:
        d = rng.choice(days)
        t.append(Txn(d.isoformat(), f"INCOMING WIRE ORIG:{persona['faker'].company().upper()[:28]} FED REF {ref(rng,12)}",
                     cents(5000, 25000, rng), "wire_in", "deposits"))
    # electronic debits
    for d in days[::5]:
        t.append(Txn(d.isoformat(), f"ACH DEBIT PAYROLL SVC CO NET PAY {ref(rng,7)}",
                     -cents(6000, 14000, rng), "payroll_out", "withdrawals"))
        t.append(Txn(d.isoformat(), f"ACH DEBIT PAYROLL SVC CO TAX IMPOUND {ref(rng,7)}",
                     -cents(1800, 4200, rng), "payroll_tax", "withdrawals"))
    d = days[0]
    t.append(Txn(d.isoformat(), f"ACH DEBIT {persona['landlord']} LEASE {ref(rng,6)}",
                 -persona["rent"], "rent", "withdrawals"))
    for u in rng.sample(UTILITIES, 2):
        t.append(Txn(rng.choice(days).isoformat(), f"ACH DEBIT {u} COMM ACCT {ref(rng,8)}",
                     -cents(120, 640, rng), "utilities", "withdrawals"))
    for _ in range(rng.randint(4, 8)):
        t.append(Txn(rng.choice(days).isoformat(),
                     f"BUSINESS CARD PURCHASE {rng.choice(MERCHANTS['retail'] + MERCHANTS['fuel'])}",
                     -cents(20, 900, rng), "card", "withdrawals"))
    if rng.random() < 0.5:
        dd = rng.choice(days)
        t.append(Txn(dd.isoformat(), f"OUTGOING WIRE BNF:{persona['faker'].company().upper()[:26]} REF {ref(rng,10)}",
                     -cents(4000, 18000, rng), "wire_out", "withdrawals"))
        t.append(Txn(dd.isoformat(), "OUTGOING WIRE FEE", -3000, "fee", "withdrawals"))
    # checks paid (some out of sequence / gaps)
    for _ in range(rng.randint(8, 14)):
        n = persona["next_check"]
        persona["next_check"] += 1 if rng.random() < 0.8 else 2
        t.append(Txn(rng.choice(days).isoformat(), f"CHECK {n}", -cents(85, 5200, rng),
                     "check", "checks", check_number=n))
    return t

def finalize(st, txns, fee_rule=None):
    txns.sort(key=lambda x: (x.date, 0 if x.amount > 0 else 1, x.description))
    bal = st.opening_balance
    for x in txns:
        bal += x.amount
        x.balance = bal
    st.transactions = txns
    st.closing_balance = bal

# --------------------------------------------------------------------------
# drawing primitives
# --------------------------------------------------------------------------
class Pager:
    """Wraps a reportlab canvas with page-break handling and common chrome."""
    def __init__(self, path, st, header_fn, total_pages=None, font="Helvetica"):
        self.c = canvas.Canvas(path, pagesize=letter)
        self.c.setTitle(f"SYNTHETIC SPECIMEN {st.id}")
        self.c.setAuthor("Synthetic OCR training data generator")
        self.c.setSubject(WATERMARK)
        self.st, self.header_fn = st, header_fn
        self.total = total_pages
        self.page = 1
        self.font = font
        self.y = None

    def chrome(self):
        c = self.c
        # footer
        c.setFont(self.font, 6.5); c.setFillColor(colors.HexColor("#555555"))
        c.drawString(40, 26, FOOTER)
        tot = self.total if self.total else "?"
        c.drawRightString(W - 40, 26, f"Page {self.page} of {tot}")
        c.setFillColor(colors.black)

    def watermark(self):
        c = self.c
        c.saveState()
        c.setFillColor(colors.Color(0.55, 0.55, 0.55, alpha=0.18))
        c.setFont("Helvetica-Bold", 30)
        c.translate(W / 2, H / 2); c.rotate(35)
        c.drawCentredString(0, 30, "SPECIMEN - SYNTHETIC DATA")
        c.setFont("Helvetica-Bold", 16)
        c.drawCentredString(0, -6, "NOT A REAL BANK STATEMENT")
        c.restoreState()

    def need(self, h, continued_fn=None):
        if self.y - h < 50:
            self.chrome(); self.watermark()
            self.c.showPage(); self.page += 1
            self.y = self.header_fn(self, first=False)
            if continued_fn:
                continued_fn()

    def finish(self):
        self.chrome(); self.watermark(); self.c.save()
        return self.page

def wrap(text, font, size, width, c):
    words, lines, cur = text.split(), [], ""
    for w_ in words:
        trial = (cur + " " + w_).strip()
        if c.stringWidth(trial, font, size) <= width:
            cur = trial
        else:
            lines.append(cur); cur = w_
    if cur:
        lines.append(cur)
    return lines

def md(iso, f="%m/%d"):
    return dt.date.fromisoformat(iso).strftime(f)

# --------------------------------------------------------------------------
# Layout A: Northwind Federal Savings - personal checking,
#           separate Withdrawals / Deposits columns, running balance, wrapping
# --------------------------------------------------------------------------
def render_A(st, path, total=None):
    inst = st.institution
    def header(p, first=True):
        c = p.c
        c.setFillColor(colors.HexColor("#123B6D")); c.rect(40, H - 78, 34, 34, fill=1, stroke=0)
        c.setFillColor(colors.white); c.setFont("Helvetica-Bold", 18); c.drawCentredString(57, H - 68, "N")
        c.setFillColor(colors.HexColor("#123B6D")); c.setFont("Helvetica-Bold", 15)
        c.drawString(82, H - 60, inst["name"])
        c.setFont("Helvetica", 7.5); c.setFillColor(colors.black)
        c.drawString(82, H - 72, inst["address"])
        c.drawString(82, H - 81, f"Customer Service {inst['phone']}  |  {inst['web']}")
        c.setFont("Helvetica-Bold", 9)
        c.drawRightString(W - 40, H - 58, "Personal Checking Statement")
        c.setFont("Helvetica", 8)
        c.drawRightString(W - 40, H - 70, f"Statement Period: {md(st.period_start,'%m/%d/%Y')} - {md(st.period_end,'%m/%d/%Y')}")
        c.drawRightString(W - 40, H - 81, f"Account Number: {st.account['masked']}")
        c.setStrokeColor(colors.HexColor("#123B6D")); c.setLineWidth(1.2)
        c.line(40, H - 90, W - 40, H - 90)
        return H - 104
    p = Pager(path, st, header, total)
    c = p.c
    y = header(p)
    # address block
    h = st.holder
    c.setFont("Helvetica", 9.5)
    for i, line in enumerate([h["name"].upper(), h["street"].upper(), h["citystatezip"].upper()]):
        c.drawString(60, y - 14 - i * 12, line)
    # summary box
    deps = [x for x in st.transactions if x.amount > 0]
    wds = [x for x in st.transactions if x.amount < 0]
    fees = [x for x in wds if x.category == "fee"]
    bx, by, bw, bh = 330, y - 98, W - 370, 96
    c.setFillColor(colors.HexColor("#EEF3F9")); c.rect(bx, by, bw, bh, fill=1, stroke=0)
    c.setFillColor(colors.black); c.setFont("Helvetica-Bold", 9.5)
    c.drawString(bx + 8, by + bh - 14, "Account Summary")
    rows = [("Beginning Balance on " + md(st.period_start, "%b %d, %Y"), fmt(st.opening_balance, dollar=True)),
            (f"Deposits and Other Credits ({len(deps)})", fmt(sum(x.amount for x in deps), dollar=True)),
            (f"Withdrawals and Other Debits ({len(wds) - len(fees)})", "-" + fmt(-sum(x.amount for x in wds if x.category != 'fee'), dollar=True)),
            (f"Service Fees ({len(fees)})", "-" + fmt(-sum(x.amount for x in fees), dollar=True)),
            ("Ending Balance on " + md(st.period_end, "%b %d, %Y"), fmt(st.closing_balance, dollar=True))]
    c.setFont("Helvetica", 8.5)
    for i, (k, v) in enumerate(rows):
        yy = by + bh - 32 - i * 13
        if i == 4:
            c.setFont("Helvetica-Bold", 8.5); c.line(bx + 8, yy + 10, bx + bw - 8, yy + 10)
        c.drawString(bx + 8, yy, k); c.drawRightString(bx + bw - 8, yy, v)
    p.y = by - 24
    # table
    cols = {"date": 42, "desc": 82, "wd": 430, "dep": 492, "bal": W - 42}
    def thead():
        c.setFont("Helvetica-Bold", 10.5); c.drawString(40, p.y, "Transaction Detail"); p.y -= 16
        c.setFillColor(colors.HexColor("#123B6D")); c.rect(40, p.y - 4, W - 80, 15, fill=1, stroke=0)
        c.setFillColor(colors.white); c.setFont("Helvetica-Bold", 8)
        c.drawString(cols["date"] + 2, p.y + 1, "Date"); c.drawString(cols["desc"], p.y + 1, "Description")
        c.drawRightString(cols["wd"], p.y + 1, "Withdrawals"); c.drawRightString(cols["dep"], p.y + 1, "Deposits")
        c.drawRightString(cols["bal"], p.y + 1, "Balance"); c.setFillColor(colors.black); p.y -= 16
    def cont():
        c.setFont("Helvetica-Oblique", 8); c.drawString(40, p.y, "Transaction Detail (continued)"); p.y -= 4
        p.y -= 10; thead_cols()
    def thead_cols():
        c.setFillColor(colors.HexColor("#123B6D")); c.rect(40, p.y - 4, W - 80, 15, fill=1, stroke=0)
        c.setFillColor(colors.white); c.setFont("Helvetica-Bold", 8)
        c.drawString(cols["date"] + 2, p.y + 1, "Date"); c.drawString(cols["desc"], p.y + 1, "Description")
        c.drawRightString(cols["wd"], p.y + 1, "Withdrawals"); c.drawRightString(cols["dep"], p.y + 1, "Deposits")
        c.drawRightString(cols["bal"], p.y + 1, "Balance"); c.setFillColor(colors.black); p.y -= 16
    thead()
    c.setFont("Helvetica", 8)
    c.drawString(cols["desc"], p.y, "Beginning Balance"); c.drawRightString(cols["bal"], p.y, fmt(st.opening_balance)); p.y -= 12
    for i, x in enumerate(st.transactions):
        lines = wrap(x.description, "Helvetica", 8, cols["wd"] - 60 - cols["desc"], c)
        p.need(11 * len(lines) + 4, cont)
        c.setFont("Helvetica", 8)
        if i % 2 == 0:
            c.setFillColor(colors.HexColor("#F6F8FB")); c.rect(40, p.y - 3 - 11 * (len(lines) - 1), W - 80, 11 * len(lines), fill=1, stroke=0); c.setFillColor(colors.black)
        c.drawString(cols["date"] + 2, p.y, md(x.date))
        for j, ln in enumerate(lines):
            c.drawString(cols["desc"], p.y - j * 11, ln)
        if x.amount < 0: c.drawRightString(cols["wd"], p.y, fmt(-x.amount))
        else: c.drawRightString(cols["dep"], p.y, fmt(x.amount))
        c.drawRightString(cols["bal"], p.y, fmt(x.balance))
        p.y -= 11 * len(lines) + 2
    p.need(30, cont)
    c.setFont("Helvetica-Bold", 8); c.drawString(cols["desc"], p.y, "Ending Balance")
    c.drawRightString(cols["bal"], p.y, fmt(st.closing_balance)); p.y -= 24
    p.need(60)
    c.setFont("Helvetica", 7)
    for ln in wrap("In case of errors or questions about your electronic transfers, contact us as soon as you can "
                   "at the number shown above. We must hear from you no later than 60 days after we sent the FIRST "
                   "statement on which the problem appeared. (Illustrative notice text for synthetic sample.)",
                   "Helvetica", 7, W - 80, c):
        c.drawString(40, p.y, ln); p.y -= 9
    return p.finish()

# --------------------------------------------------------------------------
# Layout B: Cedar Ridge Community Credit Union - two share sections,
#           single signed amount column, dividends, YTD box
# --------------------------------------------------------------------------
def render_B(st, path, total=None):
    inst = st.institution
    green = colors.HexColor("#2E6B3A")
    def header(p, first=True):
        c = p.c
        c.setFillColor(green); c.circle(58, H - 58, 17, fill=1, stroke=0)
        c.setFillColor(colors.white); c.setFont("Helvetica-Bold", 13); c.drawCentredString(58, H - 63, "CR")
        c.setFillColor(green); c.setFont("Helvetica-Bold", 14); c.drawString(84, H - 54, inst["name"])
        c.setFont("Helvetica", 7.5); c.setFillColor(colors.black)
        c.drawString(84, H - 66, f"{inst['address']}  -  {inst['phone']}")
        c.setFont("Helvetica-Bold", 8.5)
        c.drawRightString(W - 40, H - 50, "MEMBER STATEMENT")
        c.setFont("Helvetica", 8)
        c.drawRightString(W - 40, H - 61, f"Member Number: {st.account['member_no']}")
        c.drawRightString(W - 40, H - 72, f"{md(st.period_start,'%b %d, %Y')} thru {md(st.period_end,'%b %d, %Y')}")
        c.setStrokeColor(green); c.setLineWidth(2); c.line(40, H - 82, W - 40, H - 82)
        return H - 96
    p = Pager(path, st, header, total)
    c = p.c
    y = header(p)
    h = st.holder
    c.setFont("Courier", 9.5)
    for i, line in enumerate([h["name"].upper(), h["street"].upper(), h["citystatezip"].upper()]):
        c.drawString(56, y - 12 - i * 11, line)
    # YTD box
    c.setStrokeColor(green); c.setLineWidth(0.6); c.rect(360, y - 50, W - 400, 48)
    c.setFont("Helvetica-Bold", 8); c.drawString(366, y - 13, "Year-To-Date Summary")
    c.setFont("Helvetica", 8)
    c.drawString(366, y - 26, "Dividends Earned YTD"); c.drawRightString(W - 46, y - 26, fmt(st.extra["ytd_div"], dollar=True))
    c.drawString(366, y - 38, "Courtesy Pay Fees YTD"); c.drawRightString(W - 46, y - 38, fmt(st.extra["ytd_fees"], dollar=True))
    p.y = y - 76
    for sec_key, sec_title, acct_suffix in [("savings", "PRIMARY SHARE SAVINGS", "S01"),
                                             ("checking", "SHARE DRAFT CHECKING", "S70")]:
        txs = [x for x in st.transactions if x.section == sec_key]
        ob = st.extra[f"{sec_key}_open"]; cb = st.extra[f"{sec_key}_close"]
        p.need(60)
        c.setFillColor(green); c.rect(40, p.y - 4, W - 80, 16, fill=1, stroke=0)
        c.setFillColor(colors.white); c.setFont("Helvetica-Bold", 9)
        c.drawString(46, p.y + 1, f"{sec_title}   ID {acct_suffix}   Acct XXXXX{st.account['last4']}")
        c.setFillColor(colors.black); p.y -= 18
        c.setFont("Helvetica-Bold", 7.5)
        hdr = lambda: (c.drawString(46, p.y, "Eff. Date"), c.drawString(96, p.y, "Transaction Description"),
                       c.drawRightString(470, p.y, "Amount"), c.drawRightString(W - 46, p.y, "Balance"))
        hdr(); c.setLineWidth(0.4); c.line(40, p.y - 3, W - 40, p.y - 3); p.y -= 13
        c.setFont("Helvetica", 8)
        c.drawString(96, p.y, "Previous Balance"); c.drawRightString(W - 46, p.y, fmt(ob)); p.y -= 11
        bal = ob
        for x in txs:
            def cont():
                c.setFont("Helvetica-Bold", 8.5); c.drawString(40, p.y, f"{sec_title} (continued)"); p.y -= 14
                c.setFont("Helvetica-Bold", 7.5); hdr(); p.y -= 13; c.setFont("Helvetica", 8)
            lines = wrap(x.description, "Helvetica", 8, 410 - 96, c)
            p.need(11 * len(lines) + 1, cont)
            c.setFont("Helvetica", 8)
            bal += x.amount
            c.drawString(46, p.y, md(x.date, "%b %d"))
            for j, ln in enumerate(lines):
                c.drawString(96 if j == 0 else 104, p.y - j * 10, ln)
            c.drawRightString(470, p.y, fmt(x.amount, signed=True))
            c.drawRightString(W - 46, p.y, fmt(bal))
            p.y -= 10 * (len(lines) - 1) + 11
        assert bal == cb
        c.setFont("Helvetica-Bold", 8)
        c.drawString(96, p.y, "New Balance"); c.drawRightString(W - 46, p.y, fmt(cb)); p.y -= 11
        c.setFont("Helvetica", 7.5)
        c.drawString(96, p.y, f"Total Credits {fmt(sum(x.amount for x in txs if x.amount>0))}   "
                              f"Total Debits {fmt(sum(x.amount for x in txs if x.amount<0))}")
        p.y -= 22
    p.need(40)
    c.setFont("Helvetica-Oblique", 7.5)
    c.drawString(40, p.y, f"Annual Percentage Yield Earned {st.extra['apye']}% on Primary Share Savings this period.")
    c.drawString(40, p.y - 10, "Federally insured by a fictional agency for purposes of this synthetic example only.")
    return p.finish()

# --------------------------------------------------------------------------
# Layout C: Harborline Bank - business analysis-style statement:
#           Deposits / Electronic Withdrawals / Checks Paid grid / Daily Balances grid
# --------------------------------------------------------------------------
def render_C(st, path, total=None):
    inst = st.institution
    navy = colors.HexColor("#1F2A44"); teal = colors.HexColor("#1B8A8F")
    def header(p, first=True):
        c = p.c
        c.setFillColor(navy); c.rect(0, H - 70, W, 70, fill=1, stroke=0)
        c.setFillColor(teal); c.rect(0, H - 74, W, 4, fill=1, stroke=0)
        c.setFillColor(colors.white); c.setFont("Helvetica-Bold", 17); c.drawString(40, H - 42, inst["name"].upper())
        c.setFont("Helvetica", 7.5); c.drawString(40, H - 56, f"{inst['address']}   {inst['phone']}")
        c.setFont("Helvetica-Bold", 9); c.drawRightString(W - 40, H - 36, "BUSINESS CHECKING")
        c.setFont("Helvetica", 8)
        c.drawRightString(W - 40, H - 48, f"Account {st.account['masked']}")
        c.drawRightString(W - 40, H - 59, f"{md(st.period_start,'%B %d, %Y')} - {md(st.period_end,'%B %d, %Y')}")
        c.setFillColor(colors.black)
        return H - 92
    p = Pager(path, st, header, total)
    c = p.c
    y = header(p)
    h = st.holder
    c.setFont("Helvetica-Bold", 9.5); c.drawString(56, y - 10, h["name"].upper())
    c.setFont("Helvetica", 9)
    c.drawString(56, y - 22, f"DBA {h['dba'].upper()}")
    c.drawString(56, y - 33, h["street"].upper()); c.drawString(56, y - 44, h["citystatezip"].upper())
    groups = {
        "deposits": [x for x in st.transactions if x.section == "deposits"],
        "withdrawals": [x for x in st.transactions if x.section == "withdrawals"],
        "checks": [x for x in st.transactions if x.section == "checks"],
    }
    # summary
    sx = 340
    c.setFont("Helvetica-Bold", 8.5); c.drawString(sx, y - 10, "Balance Summary")
    c.setFont("Helvetica", 8)
    srows = [("Beginning balance", fmt(st.opening_balance)),
             (f"Deposits/Credits   {len(groups['deposits'])}", fmt(sum(x.amount for x in groups['deposits']))),
             (f"Electronic Debits  {len(groups['withdrawals'])}", fmt(sum(x.amount for x in groups['withdrawals']))),
             (f"Checks Paid        {len(groups['checks'])}", fmt(sum(x.amount for x in groups['checks']))),
             ("Ending balance", fmt(st.closing_balance))]
    for i, (k, v) in enumerate(srows):
        c.drawString(sx, y - 23 - i * 11, k); c.drawRightString(W - 40, y - 23 - i * 11, v)
    p.y = y - 92
    def section(title, rows, kind):
        def head():
            c.setFont("Helvetica-Bold", 9.5); c.setFillColor(teal); c.drawString(40, p.y, title)
            c.setFillColor(colors.black); c.setStrokeColor(teal); c.setLineWidth(0.8)
            c.line(40, p.y - 4, W - 40, p.y - 4); p.y -= 15
            c.setFont("Helvetica-Bold", 7.5)
            c.drawString(42, p.y, "Date"); c.drawString(86, p.y, "Description"); c.drawRightString(W - 42, p.y, "Amount"); p.y -= 11
        def cont():
            nonlocal title
            t0 = title
            title = t0 + " (continued)"; head(); title = t0
        p.need(40); head()
        for x in rows:
            c.setFont("Helvetica", 8)
            lines = wrap(x.description, "Helvetica", 8, 470 - 86, c)
            p.need(10.5 * len(lines), cont)
            c.setFont("Helvetica", 8)
            c.drawString(42, p.y, md(x.date))
            for j, ln in enumerate(lines):
                c.drawString(86, p.y - j * 10, ln)
            c.drawRightString(W - 42, p.y, fmt(x.amount)); p.y -= 10 * (len(lines) - 1) + 10.5
        p.need(14, cont)
        c.setFont("Helvetica-Bold", 8); c.drawString(86, p.y, f"Total {title.lower()}")
        c.drawRightString(W - 42, p.y, fmt(sum(x.amount for x in rows))); p.y -= 22
    section("Deposits and Other Credits", groups["deposits"], "dep")
    section("Electronic Withdrawals and Other Debits", groups["withdrawals"], "wd")
    # checks grid (3 across), sorted by number, gap marked with *
    chks = sorted(groups["checks"], key=lambda x: x.check_number)
    p.need(50)
    c.setFont("Helvetica-Bold", 9.5); c.setFillColor(teal); c.drawString(40, p.y, "Checks Paid")
    c.setFillColor(colors.black); c.line(40, p.y - 4, W - 40, p.y - 4); p.y -= 15
    colx = [42, 222, 402]
    c.setFont("Helvetica-Bold", 7.5)
    for cx in colx:
        c.drawString(cx, p.y, "Number"); c.drawString(cx + 52, p.y, "Date"); c.drawRightString(cx + 165, p.y, "Amount")
    p.y -= 11
    c.setFont("Helvetica", 8)
    prev = None
    rows_n = math.ceil(len(chks) / 3)
    for r in range(rows_n):
        p.need(11)
        for k in range(3):
            i = k * rows_n + r
            if i < len(chks):
                x = chks[i]
                star = "*" if (i > 0 and x.check_number != chks[i - 1].check_number + 1) else ""
                c.drawString(colx[k], p.y, f"{x.check_number}{star}")
                c.drawString(colx[k] + 52, p.y, md(x.date))
                c.drawRightString(colx[k] + 165, p.y, fmt(-x.amount))
        p.y -= 10.5
    c.setFont("Helvetica-Oblique", 7); c.drawString(42, p.y - 2, "* Indicates a break in check number sequence"); p.y -= 22
    # daily balance grid
    daily = {}
    for x in st.transactions:
        daily[x.date] = x.balance
    items = sorted(daily.items())
    p.need(50)
    c.setFont("Helvetica-Bold", 9.5); c.setFillColor(teal); c.drawString(40, p.y, "Daily Ending Balance")
    c.setFillColor(colors.black); c.line(40, p.y - 4, W - 40, p.y - 4); p.y -= 15
    c.setFont("Helvetica", 8)
    rows_n = math.ceil(len(items) / 4)
    for r in range(rows_n):
        p.need(11)
        for k in range(4):
            i = k * rows_n + r
            if i < len(items):
                d, b = items[i]
                c.drawString(42 + k * 135, p.y, md(d)); c.drawRightString(42 + k * 135 + 110, p.y, fmt(b))
        p.y -= 10.5
    return p.finish()

# --------------------------------------------------------------------------
# Layout D: Pinecrest Trust Co. - legacy mainframe style, monospaced,
#           no gridlines, "MMM DD" dates, trailing-minus debits
# --------------------------------------------------------------------------
def render_D(st, path, total=None):
    inst = st.institution
    def header(p, first=True):
        c = p.c
        c.setFont("Courier-Bold", 12); c.drawString(40, H - 50, inst["name"].upper())
        c.setFont("Courier", 8)
        c.drawString(40, H - 61, inst["address"].upper())
        c.drawString(40, H - 71, f"TELEPHONE BANKING {inst['phone']}")
        c.drawRightString(W - 40, H - 50, f"STATEMENT DATE {md(st.period_end,'%m-%d-%y')}")
        c.drawRightString(W - 40, H - 61, f"ACCOUNT  {st.account['masked']}")
        c.drawRightString(W - 40, H - 71, f"PAGE {p.page}")
        c.drawString(40, H - 82, "-" * 104)
        return H - 96
    p = Pager(path, st, header, total, font="Courier")
    c = p.c
    y = header(p)
    h = st.holder
    c.setFont("Courier", 9)
    for i, line in enumerate([h["name"].upper(), h["street"].upper(), h["citystatezip"].upper()]):
        c.drawString(70, y - 6 - i * 11, line)
    y -= 52
    c.setFont("Courier-Bold", 9); c.drawString(40, y, "STATEMENT OF ACCOUNT  -  " + st.account["type"].upper())
    y -= 13
    c.setFont("Courier", 8.5)
    deps = sum(x.amount for x in st.transactions if x.amount > 0)
    wds = sum(x.amount for x in st.transactions if x.amount < 0)
    summary = [
        f"PERIOD {md(st.period_start,'%b %d %Y').upper()} THROUGH {md(st.period_end,'%b %d %Y').upper()}",
        f"{'PREVIOUS BALANCE':.<34}{tm(st.opening_balance)}",
        f"{str(sum(1 for x in st.transactions if x.amount>0)) + ' DEPOSITS/CREDITS':.<34}{tm(deps)}",
        f"{str(sum(1 for x in st.transactions if x.amount<0)) + ' CHECKS/DEBITS':.<34}{tm(wds)}",
        f"{'  INCL SERVICE CHARGE':.<34}{tm(st.extra.get('svc',0))}",
        f"{'NEW BALANCE':.<34}{tm(st.closing_balance)}",
    ]
    for ln in summary:
        c.drawString(40, y, ln); y -= 10.5
    y -= 10
    p.y = y
    def head():
        c.setFont("Courier-Bold", 8.5)
        c.drawString(40, p.y, "DATE    DESCRIPTION")
        c.drawRightString(470, p.y, "AMOUNT"); c.drawRightString(W - 40, p.y, "BALANCE"); p.y -= 12
    head()
    for x in st.transactions:
        lines = wrap(x.description, "Courier", 8, 330, c)
        p.need(10 * len(lines) + 2, head)
        c.setFont("Courier", 8)
        c.drawString(40, p.y, md(x.date, "%b %d").upper())
        for j, ln in enumerate(lines):
            c.drawString(88, p.y - j * 10, ln)
        c.drawRightString(470, p.y, fmt(x.amount, trailing_minus=True))
        c.drawRightString(W - 40, p.y, fmt(x.balance, trailing_minus=True))
        p.y -= 10 * len(lines) + 1
    p.need(30, head)
    c.setFont("Courier-Bold", 8.5); c.drawString(40, p.y - 4, "*** END OF STATEMENT ***")
    return p.finish()

RENDER = {"A": render_A, "B": render_B, "C": render_C, "D": render_D}

# --------------------------------------------------------------------------
# institutions (all fictional)
# --------------------------------------------------------------------------
INST = {
    "A": dict(name="Northwind Federal Savings", address="PO Box 4410, Millbrook, OR 97000",
              phone="1-800-555-0142", web="northwind-fs.example"),
    "B": dict(name="Cedar Ridge Community Credit Union", address="88 Orchard Lane, Fairhaven, WI 53000",
              phone="(555) 010-2230"),
    "C": dict(name="Harborline Bank", address="1200 Wharf Street, Ashford, NC 27000",
              phone="1-888-555-0177"),
    "D": dict(name="Pinecrest Trust Company", address="17 Granite Row, Redfield, IA 50000",
              phone="1-877-555-0109"),
}

def make_holder(fk, rng, business=False):
    city, st_ = rng.choice(CITY_STATE)
    zip5 = f"{rng.choice(['97','53','80','27','50'])}{rng.randint(0,999):03d}"  # zips padded, still fictional
    h = dict(name=fk.name(), street=fk.street_address(), citystatezip=f"{city}, {st_} {zip5}")
    if business:
        h["name"] = fk.company()
        h["dba"] = fk.last_name() + " " + rng.choice(["Supply", "Design Studio", "Catering", "Auto Repair"])
    return h

def first_of(d):
    return d.replace(day=1)

HOUSING = "mortgage"

def build_series(layout, rng, fk, idx, months):
    """Build `months` consecutive statements for one fictional account."""
    out = []
    business = layout == "C"
    holder = make_holder(fk, rng, business)
    last4 = f"{rng.randint(0, 9999):04d}"
    acct = dict(last4=last4, masked=f"XXXX-XXXX-{last4}",
                type=rng.choice(["Regular Checking", "Interest Checking"]),
                member_no=f"{rng.randint(10000,99999)}")
    persona = dict(pay=cents(1800, 3600, rng), employer=rng.choice(EMPLOYERS), emp_id=ref(rng, 10),
                   servicer=rng.choice(SERVICERS), loan4=f"{rng.randint(0,9999):04d}",
                   mortgage=cents(1150, 2900, rng), sav4=f"{rng.randint(0,9999):04d}",
                   pay_anchor=dt.date(2026, 8, rng.randint(1, 14)) - dt.timedelta(days=14 * 26), next_check=rng.randint(1001, 4800),
                   faker=fk, mid=ref(rng, 12), landlord=rng.choice(["WHARFSIDE PROPERTIES LLC", "OAKMONT REALTY MGMT"]),
                   rent=cents(2400, 6800, rng), housing=HOUSING)
    # statement cycles (extended for the LendArch extended suite: up to 12 consecutive cycles,
    # ending on the same dates as the original 3-cycle version so earlier samples are unchanged)
    def shift(d, k):
        y, m = d.year, d.month + k
        while m < 1:
            m += 12; y -= 1
        while m > 12:
            m -= 12; y += 1
        import calendar
        return dt.date(y, m, min(d.day, calendar.monthrange(y, m)[1]))
    def month_end(d):
        import calendar
        return d.replace(day=calendar.monthrange(d.year, d.month)[1])
    n_cycles = max(3, months)
    if layout in ("A", "B"):
        cycles = [(shift(dt.date(2026, 10, 1), -k), month_end(shift(dt.date(2026, 10, 1), -k))) for k in range(n_cycles)][::-1]
    elif layout == "C":
        cycles = [(shift(dt.date(2026, 10, 16), -k), shift(dt.date(2026, 11, 15), -k)) for k in range(n_cycles)][::-1]
    else:
        cycles = [(shift(dt.date(2026, 10, 8), -k), shift(dt.date(2026, 11, 7), -k)) for k in range(n_cycles)][::-1]
    cycles = cycles[-months:]
    bal = cents(2600, 11000, rng) if not business else cents(18000, 60000, rng)
    sav = cents(1500, 25000, rng)
    ytd_div = cents(5, 40, rng); ytd_fees = rng.choice([0, 0, 3000])
    for (s, e) in cycles:
        sid = f"{layout}{idx:02d}_{e.strftime('%Y%m')}"
        st = Statement(sid, layout, INST[layout], holder, acct, s.isoformat(), e.isoformat(), bal)
        if layout == "C":
            tx = business_txns(rng, s, e, persona)
            tx.append(Txn(e.isoformat(), "MONTHLY SERVICE CHARGE - ANALYSIS", -rng.choice([1500, 2500, 3500]), "fee", "withdrawals"))
            finalize(st, tx)
        elif layout == "B":
            ck = personal_txns(rng, s, e, persona, "checking")
            xfer = [x for x in ck if x.category == "transfer_out"]
            sv = [Txn(x.date, f"TRANSFER FROM SHARE DRAFT S70 REF #{ref(rng,6)}", -x.amount, "transfer_in", "savings") for x in xfer]
            div = cents(0.4, 6, rng)
            sv.append(Txn(e.isoformat(), "DIVIDEND DEPOSIT", div, "interest", "savings"))
            ytd_div += div
            sv.sort(key=lambda x: x.date); ck.sort(key=lambda x: (x.date, 0 if x.amount > 0 else 1, x.description))
            # running balances within each section
            b1 = bal
            for x in ck: b1 += x.amount; x.balance = b1
            b2 = sav
            for x in sv: b2 += x.amount; x.balance = b2
            st.transactions = sv + ck
            st.opening_balance = bal + sav; st.closing_balance = b1 + b2
            st.extra = dict(checking_open=bal, checking_close=b1, savings_open=sav, savings_close=b2,
                            ytd_div=ytd_div, ytd_fees=ytd_fees, apye=f"{rng.uniform(0.05, 0.85):.2f}")
            bal, sav = b1, b2
            out.append(st); continue
        else:
            tx = personal_txns(rng, s, e, persona)
            if layout == "A":
                provisional = bal + sum(x.amount for x in tx)
                if provisional < 150000 and rng.random() < 0.6:
                    tx.append(Txn(e.isoformat(), "MONTHLY MAINTENANCE FEE", -1200, "fee"))
                tx.append(Txn(e.isoformat(), "INTEREST PAYMENT", cents(0.01, 1.5, rng), "interest"))
            if layout == "D":
                st.extra["svc"] = -rng.choice([0, 0, 800])
                if st.extra["svc"]:
                    tx.append(Txn(e.isoformat(), "SERVICE CHARGE", st.extra["svc"], "fee"))
            finalize(st, tx)
            # inject an overdraft edge case if balance dips negative
            if any(x.balance < 0 for x in st.transactions):
                first_neg = next(x for x in st.transactions if x.balance < 0)
                tx.append(Txn(first_neg.date, "OVERDRAFT ITEM FEE", -3500, "fee"))
                finalize(st, tx)
        bal = st.closing_balance
        out.append(st)
    return out

# --------------------------------------------------------------------------
# ground truth extraction + scan simulation
# --------------------------------------------------------------------------
def words_from_pdf(pdf_path):
    doc = pymupdf.open(pdf_path)
    pages = []
    for pno, page in enumerate(doc):
        words = []
        d = page.get_text("rawdict")
        for b in d["blocks"]:
            for line in b.get("lines", []):
                is_wm = abs(line["dir"][1]) > 0.01  # rotated text = watermark
                # assemble words from chars
                for span in line["spans"]:
                    cur, box = "", None
                    for ch in span["chars"] + [None]:
                        if ch is None or ch["c"].isspace():
                            if cur:
                                words.append(dict(text=cur, bbox=[round(v, 2) for v in box],
                                                  font=span["font"], size=round(span["size"], 1),
                                                  watermark=is_wm))
                            cur, box = "", None
                            continue
                        x0, y0, x1, y1 = ch["bbox"]
                        cur += ch["c"]
                        box = [x0, y0, x1, y1] if box is None else [min(box[0], x0), min(box[1], y0), max(box[2], x1), max(box[3], y1)]
        pages.append(dict(page=pno + 1, width=page.rect.width, height=page.rect.height, words=words))
    return pages

def simulate_scan(digital_pdf, out_pdf, rng, words_digital, dpi=200, profile="office_scanner"):
    doc = pymupdf.open(digital_pdf)
    imgs, pages_meta = [], []
    for pno, page in enumerate(doc):
        pix = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY)
        img = Image.frombytes("L", (pix.width, pix.height), pix.samples)
        angle = rng.uniform(-1.4, 1.4)
        scale = dpi / 72.0
        # paper tint + contrast
        img = ImageEnhance.Contrast(img).enhance(rng.uniform(0.8, 1.15))
        img = img.rotate(angle, resample=Image.BICUBIC, fillcolor=rng.randint(225, 245))
        arr = np.asarray(img).astype(np.float32)
        arr += np.random.default_rng(rng.randint(0, 10**6)).normal(0, rng.uniform(4, 11), arr.shape)
        if profile == "fax":
            arr = np.where(arr < rng.uniform(150, 175), 0, 255).astype(np.float32)
        # speckle
        sp = np.random.default_rng(rng.randint(0, 10**6)).random(arr.shape)
        arr[sp < 0.0006] = 0
        # left-edge scanner shadow
        ramp = np.clip(np.linspace(-60, 30, arr.shape[1]), -60, 0)
        arr += ramp[None, :] * rng.uniform(0.2, 0.6)
        img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
        if profile != "fax":
            img = img.filter(ImageFilter.GaussianBlur(rng.uniform(0.3, 0.75)))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=rng.randint(45, 70), dpi=(dpi, dpi))
        imgs.append(buf.getvalue())
        # transform word boxes: points -> px -> rotate about centre (PIL rotates CCW)
        cx, cy = img.width / 2, img.height / 2
        th = math.radians(angle)
        cos_, sin_ = math.cos(th), math.sin(th)
        def tr(x, y):
            dx, dy = x * scale - cx, y * scale - cy
            return (cx + dx * cos_ + dy * sin_, cy - dx * sin_ + dy * cos_)
        tw = []
        for w_ in words_digital[pno]["words"]:
            x0, y0, x1, y1 = w_["bbox"]
            pts = [tr(x0, y0), tr(x1, y0), tr(x1, y1), tr(x0, y1)]
            tw.append(dict(text=w_["text"], watermark=w_["watermark"],
                           quad=[[round(a, 1), round(b, 1)] for a, b in pts],
                           bbox=[round(min(p[0] for p in pts), 1), round(min(p[1] for p in pts), 1),
                                 round(max(p[0] for p in pts), 1), round(max(p[1] for p in pts), 1)]))
        pages_meta.append(dict(page=pno + 1, width_px=img.width, height_px=img.height, dpi=dpi,
                               skew_degrees=round(angle, 3), profile=profile, words=tw))
    import img2pdf
    with open(out_pdf, "wb") as f:
        f.write(img2pdf.convert(imgs))
    return pages_meta

def truth_json(st, n_pages):
    def tx(x):
        d = dict(date=x.date, description=x.description, amount=fmt(x.amount), amount_cents=x.amount,
                 direction="credit" if x.amount > 0 else "debit", category=x.category, section=x.section,
                 running_balance=fmt(x.balance) if x.balance is not None else None)
        if x.check_number: d["check_number"] = x.check_number
        return d
    return dict(
        synthetic=True, notice=WATERMARK, statement_id=st.id, layout=st.layout,
        institution=st.institution, account_holder=st.holder,
        account=dict(masked_number=st.account["masked"], type=st.account["type"],
                     member_number=st.account["member_no"] if st.layout == "B" else None),
        period_start=st.period_start, period_end=st.period_end,
        opening_balance=fmt(st.opening_balance), closing_balance=fmt(st.closing_balance),
        total_credits=fmt(sum(x.amount for x in st.transactions if x.amount > 0)),
        total_debits=fmt(sum(x.amount for x in st.transactions if x.amount < 0)),
        transaction_count=len(st.transactions), pages=n_pages,
        extra={k: (fmt(v) if isinstance(v, int) else v) for k, v in st.extra.items()},
        transactions=[tx(x) for x in st.transactions])

LAYOUT_NOTES = {
    "A": "Personal checking; separate Withdrawals/Deposits columns; running balance; wrapped descriptions; shaded summary box; zebra rows.",
    "B": "Credit union member statement; two sub-accounts (savings + checking) each with own running balance; single signed Amount column; YTD box; Courier address block.",
    "C": "Business checking; sectioned (credits / electronic debits / checks); multi-column Checks Paid grid with sequence-break asterisks; Daily Ending Balance grid; no per-row running balance; non-calendar cycle.",
    "D": "Legacy mainframe style; all monospaced; no ruling lines; MMM DD dates; trailing-minus negatives; dotted-leader summary.",
}

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--months", type=int, default=2)
    ap.add_argument("--accounts", type=int, default=1, help="accounts per layout")
    ap.add_argument("--housing", choices=["mortgage", "rent"], default="mortgage",
                    help="rent: the borrower pays rent instead of an existing mortgage (first-time buyer)")
    args = ap.parse_args()
    global HOUSING
    HOUSING = args.housing
    os.makedirs(args.out, exist_ok=True)
    rng = random.Random(args.seed)
    fk = Faker("en_US"); Faker.seed(args.seed)
    manifest = []
    for layout in "ABCD":
        for a in range(args.accounts):
            for st in build_series(layout, rng, fk, a + 1, args.months):
                base = os.path.join(args.out, st.id)
                dig = base + "_digital.pdf"
                n = RENDER[layout](st, dig)              # pass 1: count pages
                RENDER[layout](st, dig, total=n)         # pass 2: real "Page x of N"
                wd = words_from_pdf(dig)
                profile = rng.choice(["office_scanner", "office_scanner", "fax"]) if layout != "C" else "office_scanner"
                ws = simulate_scan(dig, base + "_scanned.pdf", rng, wd, dpi=rng.choice([150, 200, 200]), profile=profile)
                tj = truth_json(st, n)
                json.dump(tj, open(base + "_truth.json", "w"), indent=2)
                json.dump(dict(statement_id=st.id, units="pdf_points_top_left_origin", pages=wd),
                          open(base + "_words_digital.json", "w"))
                json.dump(dict(statement_id=st.id, units="pixels_top_left_origin", pages=ws),
                          open(base + "_words_scanned.json", "w"))
                manifest.append(dict(statement_id=st.id, layout=layout, institution=st.institution["name"],
                                     layout_notes=LAYOUT_NOTES[layout], period=f"{st.period_start}..{st.period_end}",
                                     pages=n, transactions=len(st.transactions),
                                     scan_profile=profile, scan_dpi=ws[0]["dpi"],
                                     files=[os.path.basename(base) + s for s in
                                            ["_digital.pdf", "_scanned.pdf", "_truth.json",
                                             "_words_digital.json", "_words_scanned.json"]]))
                print(st.id, n, "pages", len(st.transactions), "txns", profile)
    json.dump(manifest, open(os.path.join(args.out, "manifest.json"), "w"), indent=2)

if __name__ == "__main__":
    main()
