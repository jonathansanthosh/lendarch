"""Bank statement parser that does not depend on one bank's template.

How it reads a statement (the same steps a person uses):

1. Find the column header row ("Date Description Withdrawals Deposits Balance").
   It tells us which x-position means debit, credit, amount, or balance.
2. A transaction row starts with a date and ends with one or more amounts.
   Lines with text but no date continue the description above them.
3. Section titles change the meaning of rows: under "Checks Paid" every amount
   is a debit; under "Daily Ending Balance" the rows are not transactions; a
   "SAVINGS ... Acct" title starts a new sub-account.
4. Each amount gets a sign from, in order: the token itself (5.00-, -$5.00,
   +5.00), its column, the running balance, or the section.
5. Self-check: opening + every row = closing, every running balance follows
   from the one before, and the printed totals match the rows.

The parser never invents a figure. When OCR misreads one digit and the
running balance proves the true value, the fix is recorded with both the
printed reading and the ledger-implied value, so a reviewer can see it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from .dates import find_period, resolve_year, row_date
from .layout import Line, money_of
from .money import MoneyToken, digits_distance, fmt, parse_money, q

TOL = Decimal("0.01")

DEBIT_HDR = ("withdrawal", "withdrawals", "debit", "debits", "out", "payments", "charges")
CREDIT_HDR = ("deposit", "deposits", "credit", "credits", "in", "additions")
AMOUNT_HDR = ("amount",)
BALANCE_HDR = ("balance",)
HEADER_HINTS = ("date", "description", "transaction", "details", "posted", "eff", "number")


@dataclass
class Column:
    role: str  # debit | credit | amount | balance
    x0: float
    x1: float

    @property
    def cx(self) -> float:
        return (self.x0 + self.x1) / 2


@dataclass
class Txn:
    date: str
    description: str
    amount: Decimal  # signed: + credit, - debit
    balance: Decimal | None
    page: int
    box: list[float]
    conf: float
    sign_source: str
    section: str
    notes: list[str] = field(default_factory=list)

    def to_json(self) -> dict:
        return {
            "date": self.date,
            "description": self.description,
            "amount": str(self.amount),
            "direction": "credit" if self.amount > 0 else "debit",
            "running_balance": None if self.balance is None else str(self.balance),
            "section": self.section,
            "provenance": {"page": self.page, "box": self.box},
            "confidence": round(self.conf, 3),
            "sign_source": self.sign_source,
            "notes": self.notes,
        }


@dataclass
class Account:
    name: str
    subtype: str
    number: str = ""
    opening: Decimal | None = None
    closing: Decimal | None = None
    printed_credits: Decimal | None = None
    printed_debits: Decimal | None = None
    opening_src: dict | None = None
    closing_src: dict | None = None
    txns: list[Txn] = field(default_factory=list)
    checks: list[dict] = field(default_factory=list)
    _credit_parts: dict = field(default_factory=dict)
    _debit_parts: dict = field(default_factory=dict)
    _summary_closed: bool = False
    unparsed: list = field(default_factory=list)

    @property
    def credits(self) -> Decimal:
        return sum((t.amount for t in self.txns if t.amount > 0), Decimal(0))

    @property
    def debits(self) -> Decimal:
        return -sum((t.amount for t in self.txns if t.amount < 0), Decimal(0))


# ------------------------------------------------------------------ helpers


_JUNK = re.compile(r"^[^A-Za-z0-9]+$|^[A-Za-z]{1,2}[^A-Za-z0-9]*$|^[a-z]{1,3}[.,:;]?$")


def row_date_skip(ln: Line):
    """row_date, but on scans allow up to 3 stray marks before the date ('“', ':', 'a,')."""
    tokens = [w.text for w in ln.words]
    rd = row_date(tokens)
    if rd or ln.conf >= 1.0:
        return rd
    for k in range(1, 4):
        if k >= len(tokens) or not all(_JUNK.match(t) for t in tokens[:k]):
            break
        rd = row_date(tokens[k:])
        if rd:
            return rd[0], rd[1] + k
    return None


def clean_description(words) -> str:
    """Drop OCR specks (lone punctuation) and trailing punctuation glued to words."""
    out = []
    for w in words:
        t = w.text
        if w.conf < 1.0:
            if re.match(r"^[^A-Za-z0-9#*&@/$]+$", t):
                continue
            t = t.replace("“", "*").replace("”", "*") if t.startswith(("“", "”")) else t
            t = re.sub(r"[.,:;'`~_|]+$", "", t)
            t = re.sub(r"^[.,:;'`~_|]+", "", t)
            if not t:
                continue
        out.append(t)
    return re.sub(r"\s+", " ", " ".join(out)).strip()


def _norm(word: str) -> str:
    return re.sub(r"[^a-z/]", "", word.lower())


def _role(word: str) -> str | None:
    w = _norm(word)
    for part in w.split("/"):
        if part in BALANCE_HDR or part.startswith("balance"):
            return "balance"
        if part in AMOUNT_HDR or part.startswith("amount") or part.endswith("amount"):
            return "amount"
        if part in DEBIT_HDR or part.startswith("withdrawal") or part.startswith("debit"):
            return "debit"
        if part in CREDIT_HDR or part.startswith("deposit") or part.startswith("credit"):
            return "credit"
    return None


def parse_header(line: Line) -> list[Column] | None:
    """Return columns if this line is a transaction table header."""
    if line.money_words():
        return None
    words = line.words
    roles: list[Column] = []
    hint = any(_norm(w.text) in HEADER_HINTS for w in words)
    for i, w in enumerate(words):
        r = _role(w.text)
        if not r:
            continue
        # "MONEY OUT", "MONEY IN": the role word is the second of a pair.
        if _norm(w.text) in ("out", "in") and not (i and _norm(words[i - 1].text) == "money"):
            continue
        x0 = words[i - 1].x0 if (i and _norm(words[i - 1].text) in ("money", "running", "available", "ending")) else w.x0
        roles.append(Column(r, x0, w.x1))
    if not roles or not hint:
        return None
    kinds = {c.role for c in roles}
    if kinds == {"balance"} and len(words) > 4:
        return None
    return roles


ACCOUNT_SECTION = re.compile(
    r"\b(share\s+savings|savings|share\s+draft|checking|money\s+market)\b.*\b(acct|account|id)\b", re.I)
CHECKS_SECTION = re.compile(r"^\s*checks?\s+paid\b", re.I)
DAILY_SECTION = re.compile(r"daily\s+(ending\s+)?balance", re.I)
CREDIT_SECTION = re.compile(r"^\s*(deposits?|credits?|deposits and other credits|additions)\b", re.I)
DEBIT_SECTION = re.compile(r"^\s*(electronic\s+)?(withdrawals?|debits?|other debits|payments)\b", re.I)
STOP_SECTION = re.compile(r"(end of statement|interest summary|year[- ]to[- ]date|fee summary)", re.I)

LABELS = {
    "opening": re.compile(r"\b(beginning|opening|previous|starting)\s+balance", re.I),
    "closing": re.compile(r"\b(ending|closing|new)\s+balance", re.I),
    "credits": re.compile(
        r"(total\s+credits|total\s+deposits(\s*(and|&)\s*other\s+credits)?|deposits\s*(and|&)\s*other\s+credits|deposits\s*/\s*credits|total\s+deposits"
        r"|(?<![a-z])deposits(?![a-z/])|money\s+in)", re.I),
    "debits": re.compile(
        r"(total\s+debits|total\s+(electronic\s+)?withdrawals(\s*(and|&)\s*other\s+debits)?|withdrawals\s*(and|&)\s*other\s+debits|checks\s*/\s*debits|electronic\s+debits"
        r"|checks\s+paid|(?<![a-z/])withdrawals(?![a-z])|service\s+fees|money\s+out)", re.I),
}


def _account_number(text: str, allow_bare: bool = True) -> str:
    for m in re.finditer(r"(?:account|acct)\.?\s*(?:number|no\.?|#)?\s*:?\s*([A-Z0-9][A-Z0-9\-\*]{3,})", text, re.I):
        if re.search(r"\d", m[1]):
            return m[1].upper()
    if not allow_bare:
        return ""
    m = re.search(r"\b(X{2,}[\-X]*\d{3,})\b", text)
    return m[1] if m else ""


def _subtype(text: str) -> str:
    t = text.lower()
    if "brokerage" in t or "investment" in t:
        return "brokerage"
    if "savings" in t and "checking" not in t:
        return "savings"
    if "money market" in t:
        return "money market"
    if "checking" in t or "share draft" in t:
        return "checking"
    return "other"


# --------------------------------------------------------------- the parser


class StatementParser:
    def __init__(self, lines: list[Line], page_widths: dict[int, float]):
        self.lines = lines
        self.page_widths = page_widths
        self.notes: list[str] = []

    # ---- header facts ------------------------------------------------------

    def header_facts(self) -> dict:
        first_page = [ln for ln in self.lines if ln.page == 1]
        texts = [ln.text for ln in first_page]
        start, end, period_text = find_period(texts)
        institution = ""
        for ln in first_page[:4]:
            name = re.split(r"\s+(?:—|-)\s+|\s{2,}", ln.text)[0]
            name = re.sub(r"\s*(personal|business|member)?\s*(checking|savings)?\s*statement.*$", "", name, flags=re.I)
            name = re.sub(r"\s+(personal|business)\s+(checking|savings)$|\s+member$", "", name, flags=re.I).strip(" —-")
            if re.search(r"synthetic|test data|specimen", name, re.I) or len(name) < 4:
                continue
            institution = name
            break
        holder = self._holder(first_page)
        number = ""
        for t in texts[:15]:
            number = _account_number(t, allow_bare=False)
            if number:
                break
        if not number:
            for t in texts[:15]:
                number = _account_number(t)
                if number:
                    break
        top = " ".join(texts[:12])
        return {
            "institution": institution,
            "holder": holder,
            "account_number": number,
            "subtype": _subtype(top),
            "period_start": start.isoformat() if start else None,
            "period_end": end.isoformat() if end else None,
            "period_text": period_text,
        }

    def _holder(self, first_page: list[Line]) -> str:
        for ln in first_page[:20]:
            m = re.search(r"account\s+holder:?\s*(.+?)(?:\s+account\s+(?:number|no)|$)", ln.text, re.I)
            if m:
                return m[1].strip()
        # Otherwise: the address block. Find a street line ("159 RENEE FOREST")
        # in the left half, then walk up to the first line of that block.
        width = self.page_widths.get(1, 612)
        left = [(ln, [w for w in ln.words if w.x1 < width * 0.55]) for ln in first_page[:30]]
        left = [(ln, ws) for ln, ws in left if ws]
        for i, (ln, ws) in enumerate(left):
            text = " ".join(w.text for w in ws)
            if (re.match(r"^\d{1,6}\s+[A-Za-z]", text) and i > 0
                    and not re.search(r"\bbox\b|\(\d{3}\)|,\s*[A-Z]{2}\s+\d{5}", text, re.I)):
                j = i - 1
                block_x = ws[0].x0
                while j - 1 >= 0:
                    prev = " ".join(w.text for w in left[j - 1][1])
                    gap = left[j][0].top - left[j - 1][0].bottom
                    if abs(left[j - 1][1][0].x0 - block_x) > 6 or gap > 12 or re.search(r"\d|statement|bank|period|account|summary", prev, re.I):
                        break
                    j -= 1
                name = " ".join(w.text for w in left[j][1])
                name = re.sub(r"\s+(account|balance|year-to-date|statement).*$", "", name, flags=re.I)
                if not re.search(r"\d", name) and len(name.split()) <= 6:
                    return name.strip()
        return ""

    # ---- main loop ---------------------------------------------------------

    def parse(self) -> tuple[dict, list[Account]]:
        facts = self.header_facts()
        p_start = date.fromisoformat(facts["period_start"]) if facts["period_start"] else None
        p_end = date.fromisoformat(facts["period_end"]) if facts["period_end"] else None

        main = Account(name="primary", subtype=facts["subtype"], number=facts["account_number"])
        accounts = [main]
        acct = main
        cols: list[Column] | None = None
        section = "body"
        context_sign = 0  # +1 under a deposits title, -1 under a withdrawals title
        last: Txn | None = None
        pending: dict | None = None  # a date row whose amounts are on the next line
        seen_txn = False

        for ln in self.lines:
            text = ln.text.strip()
            tokens = [w.text for w in ln.words]
            money = ln.money_words()

            if re.search(r"synthetic sample|not a valid financial record|page \d+ of \d+|federally insured", text, re.I):
                last = None
                continue

            # New sub-account ("PRIMARY SHARE SAVINGS ID S01 Acct XXXXX7304")
            if not money and ACCOUNT_SECTION.search(text) and not row_date(tokens) and len(tokens) <= 12:
                number = _account_number(text) or main.number
                sid = re.search(r"\bID\s+([A-Z]?\d{1,3})\b", text)
                if sid:  # one member number, several shares: keep each sub-account distinct
                    number = f"{number}-{sid[1]}"
                if acct.txns or acct.opening is not None or seen_txn:
                    acct = Account(name=text, subtype=_subtype(text), number=number)
                    accounts.append(acct)
                else:
                    acct.name, acct.subtype = text, _subtype(text)
                    acct.number = number
                section, context_sign, last, cols = "body", 0, None, None
                continue

            hdr = parse_header(ln)
            if hdr:
                cols = hdr
                last = None
                continue

            if not money and CHECKS_SECTION.search(text):
                section, context_sign, last = "checks", -1, None
                continue
            if not money and DAILY_SECTION.search(text):
                section, last = "daily", None
                continue
            if not money and STOP_SECTION.search(text):
                section, last = "stop", None
                continue
            if not money and CREDIT_SECTION.search(text) and not row_date(tokens):
                section, context_sign, last = "credits", +1, None
                continue
            if not money and DEBIT_SECTION.search(text) and not row_date(tokens):
                section, context_sign, last = "debits", -1, None
                continue

            # Summary and balance labels (they carry money but are not rows).
            if money and not row_date_skip(ln):
                if self._labels(ln, acct, seen_txn):
                    last = None
                    continue

            if section == "daily":
                continue
            if section == "checks":
                self._check_grid(ln, acct, p_start, p_end)
                continue

            rd = row_date_skip(ln)
            if rd:
                parts, used = rd
                d = resolve_year(parts, p_start, p_end)
                desc_words = []
                amounts = []
                for w in ln.words[used:]:
                    tok = money_of(w)
                    if tok:
                        amounts.append((w, tok))
                    elif amounts:
                        # text after an amount: OCR noise or a stray mark
                        continue
                    else:
                        desc_words.append(w)
                if not amounts:
                    pending = {"date": d, "desc": desc_words, "line": ln, "section": section}
                    last = None
                    continue
                pending = None
                txn = self._make_txn(d, desc_words, amounts, ln, cols, context_sign, section)
                if txn:
                    acct.txns.append(txn)
                    acct._summary_closed = True
                    seen_txn = True
                    last = txn
                continue

            if pending and money and len(money) == len(ln.words) or (pending and money and len(money) >= 1 and len(money) >= len(ln.words) - 2):
                txn = self._make_txn(pending["date"], pending["desc"], [(w, t) for w, t in money], pending["line"], cols, context_sign, section)
                if txn:
                    acct.txns.append(txn)
                    acct._summary_closed = True
                    seen_txn = True
                    last = txn
                pending = None
                continue
            if pending and not money:
                pending["desc"].extend(ln.words)
                continue

            # Continuation of the previous description.
            if last and not money and ln.page == last.page and ln.top - last.box[3] < 14:
                extra = clean_description(ln.words)
                if len(extra) < 60 and not re.search(r"total|balance|summary", extra, re.I):
                    last.description = f"{last.description} {extra}".strip()
                    last.box[3] = round(ln.bottom, 1)
                    continue
            if money and seen_txn and section in ("body", "credits", "debits"):
                # A line with amounts that is not a row, a total or a label. On a scan this is
                # usually a row whose date was misread. Never drop it silently.
                acct.unparsed.append({"page": ln.page, "box": ln.box(), "text": text})
            last = None

        accounts = [a for a in accounts if a.txns or a.opening is not None]
        for a in accounts:
            self._resolve_signs(a)
            self._finish_totals(a)
            self._self_check(a)
        return facts, accounts

    # ---- labelled values ---------------------------------------------------

    def _labels(self, ln: Line, acct: Account, seen_txn: bool) -> bool:
        found = False
        text = ln.text
        for key in ("opening", "closing"):
            for m in LABELS[key].finditer(text):
              for tok, w in _values_after_span(ln, m.end()):
                src = {"page": ln.page, "box": w.box(), "text": text}
                if key == "opening":
                    if acct.opening is None:
                        acct.opening, acct.opening_src = tok.value * (tok.sign or 1), src
                else:
                    acct.closing, acct.closing_src = tok.value * (tok.sign or 1), src
                found = True
        if re.search(r"\bincl\b", text, re.I):
            return True
        for key, parts in (("credits", acct._credit_parts), ("debits", acct._debit_parts)):
            for m in LABELS[key].finditer(text):
                for tok, w in _values_after_span(ln, m.end()):
                    label = m.group(0).lower()
                    label = "total" if label.startswith("total") and ("credit" in label or "debit" in label or label in ("total deposits", "total withdrawals")) else label
                    # Before any row: the summary block. Its parts add up (Electronic Debits + Checks Paid).
                    # After rows begin: section subtotals and per-account "Total ..." lines.
                    phase = "after" if acct._summary_closed else "summary"
                    parts.setdefault((phase, label), tok.value)
                    found = True
                    break
        return found

    def _check_grid(self, ln: Line, acct: Account, p_start, p_end) -> None:
        """'2343 10/12 1,663.91  2347 09/21 418.80 ...' -> one debit per triple."""
        ws = ln.words
        i = 0
        while i + 2 < len(ws) + 0:
            num, dt, amt = ws[i].text.rstrip("*"), ws[i + 1].text, ws[i + 2].text
            rd = row_date([dt])
            tok = money_of(ws[i + 2])
            if num.isdigit() and rd and tok:
                d = resolve_year(rd[0], p_start, p_end)
                box = [round(ws[i].x0, 1), round(ln.top, 1), round(ws[i + 2].x1, 1), round(ln.bottom, 1)]
                conf = min(ws[i].conf, ws[i + 1].conf, ws[i + 2].conf)
                acct.txns.append(Txn(d.isoformat() if d else dt, f"CHECK {num}", -tok.value, None, ln.page, box,
                                     conf, "section:checks", "checks"))
                acct._summary_closed = True
                i += 3
            else:
                i += 1

    # ---- one row -------------------------------------------------------------

    def _make_txn(self, d, desc_words, amounts, ln: Line, cols, context_sign, section) -> Txn | None:
        desc = clean_description(desc_words)
        if re.match(r"^(beginning|opening|previous|ending|closing|new)\s+balance", desc, re.I):
            return None
        conf = min([w.conf for w in desc_words] + [w.conf for w, _ in amounts] + [1.0])
        amount_tok: MoneyToken | None = None
        balance: Decimal | None = None
        sign: int | None = None
        source = ""

        if cols:
            assigned: dict[str, tuple] = {}
            for w, tok in amounts:
                col = min(cols, key=lambda c: min(abs(w.x1 - c.x1), abs((w.x0 + w.x1) / 2 - c.cx)))
                assigned.setdefault(col.role, (w, tok))
            for role in ("debit", "credit", "amount"):
                if role in assigned:
                    amount_tok = assigned[role][1]
                    if role == "debit":
                        sign, source = -1, "column:debit"
                    elif role == "credit":
                        sign, source = +1, "column:credit"
                    break
            if "balance" in assigned and assigned["balance"][1] is not amount_tok:
                if amount_tok is not None:
                    bt = assigned["balance"][1]
                    balance = bt.value * (bt.sign or 1)
        if amount_tok is None:
            amount_tok = amounts[0][1]
            if len(amounts) >= 2:
                last_tok = amounts[-1][1]
                balance = last_tok.value * (last_tok.sign or 1)
        if amount_tok.sign is not None:
            sign, source = amount_tok.sign, "printed sign"
        if sign is None and context_sign:
            sign, source = context_sign, f"section:{section}"
        a_word = next(w for w, t in amounts if t is amount_tok)
        box = [round(ln.x0, 1), round(ln.top, 1), round(max(w.x1 for w in ln.words), 1), round(ln.bottom, 1)]
        txn = Txn(
            date=d.isoformat() if d else "",
            description=desc,
            amount=amount_tok.value * (sign or 0) if sign else amount_tok.value,
            balance=balance,
            page=ln.page,
            box=box,
            conf=conf,
            sign_source=source if sign else "unresolved",
            section=section,
        )
        txn._raw = amount_tok.value  # type: ignore[attr-defined]
        txn._amount_word = a_word  # type: ignore[attr-defined]
        return txn

    # ---- signs from the running balance -------------------------------------

    def _resolve_signs(self, a: Account) -> None:
        prev = a.opening
        n = len(a.txns)
        for i, t in enumerate(a.txns):
            raw = getattr(t, "_raw", abs(t.amount))
            if t.balance is not None and prev is not None:
                if t.sign_source == "unresolved":
                    if abs(prev + raw - t.balance) <= TOL:
                        t.amount, t.sign_source = raw, "running balance"
                    elif abs(prev - raw - t.balance) <= TOL:
                        t.amount, t.sign_source = -raw, "running balance"
                if abs(prev + t.amount - t.balance) > TOL:
                    self._repair(a, i, prev)
            if t.sign_source == "unresolved":
                t.amount = self._keyword_sign(t.description) * raw
                t.sign_source = "description keyword"
                t.conf = min(t.conf, 0.6)
                t.notes.append("Sign taken from description words; no column, sign or balance said it.")
            if t.balance is not None:
                prev = t.balance
            elif prev is not None:
                prev = prev + t.amount
        _ = n

    def _repair(self, a: Account, i: int, prev: Decimal) -> None:
        """A row does not follow from the one before. Work out which figure is off.

        Case 1, the amount was misread: the balance before and after agree with
        each other and with the next row, and |balance - prev| differs from the
        printed amount by one or two characters. Use the implied amount.
        Case 2, the balance was misread: prev + amount explains the next row.
        Otherwise leave both figures as printed and report a chain break.
        """
        t = a.txns[i]
        nxt = a.txns[i + 1] if i + 1 < len(a.txns) else None
        implied = q(t.balance - prev)
        sign_ok = (t.amount == 0) or (implied > 0) == (t.amount > 0) or t.sign_source in ("running balance", "unresolved")
        if t.conf < 1.0 and sign_ok and 0 < digits_distance(implied, t.amount) <= 2:
            next_ok = nxt is None or nxt.balance is None or abs(t.balance + nxt.amount - nxt.balance) <= TOL
            if next_ok:
                t.notes.append(f"OCR read {fmt(abs(t.amount))}; the running balance requires {fmt(abs(implied))}. Used the ledger value.")
                t.amount = implied
                t.sign_source = t.sign_source + "+ledger repair"
                t.conf = min(t.conf, 0.85)
                return
        if nxt is not None and nxt.balance is not None:
            fixed = q(prev + t.amount)
            if abs(fixed + nxt.amount - nxt.balance) <= TOL and t.conf < 1.0 and digits_distance(fixed, t.balance) <= 2:
                t.notes.append(f"OCR read balance {fmt(t.balance)}; the rows around it require {fmt(fixed)}.")
                t.balance = fixed
                t.conf = min(t.conf, 0.85)
                return
        t.notes.append(f"Running balance does not follow: {fmt(prev)} {'+' if t.amount >= 0 else '-'} {fmt(abs(t.amount))} != {fmt(t.balance)}.")

    @staticmethod
    def _keyword_sign(desc: str) -> int:
        d = desc.upper()
        if re.search(r"\b(DEPOSIT|CREDIT|PAYROLL|REFUND|INTEREST|DIVIDEND|FROM)\b", d) and not re.search(r"\bDEBIT\b|PAYMENT TO|TRANSFER TO", d):
            return 1
        return -1

    # ---- totals and self-check ---------------------------------------------

    def _finish_totals(self, a: Account) -> None:
        """Printed totals: the summary block if there is one, else the explicit 'Total ...' line."""
        for attr, parts in (("printed_credits", a._credit_parts), ("printed_debits", a._debit_parts)):
            summary = [v for (phase, _), v in parts.items() if phase == "summary"]
            after_total = [v for (phase, label), v in parts.items() if phase == "after" and label == "total"]
            after_any = [v for (phase, _), v in parts.items() if phase == "after"]
            if summary:
                setattr(a, attr, sum(dict.fromkeys(summary), Decimal(0)))
            elif after_total:
                setattr(a, attr, after_total[0])
            elif after_any:
                setattr(a, attr, after_any[0])

    def _self_check(self, a: Account) -> None:
        checks = []
        if a.opening is not None and a.closing is not None:
            computed = q(a.opening + sum((t.amount for t in a.txns), Decimal(0)))
            checks.append({
                "check": "rows_reconcile",
                "rule": "opening + sum(rows) == closing",
                "expected": str(a.closing), "computed": str(computed),
                "passed": abs(computed - a.closing) <= TOL,
            })
            if a.printed_credits is not None and a.printed_debits is not None:
                via = q(a.opening + a.printed_credits - a.printed_debits)
                checks.append({
                    "check": "printed_totals_reconcile",
                    "rule": "opening + printed credits - printed debits == closing",
                    "expected": str(a.closing), "computed": str(via),
                    "passed": abs(via - a.closing) <= TOL,
                })
        if a.printed_credits is not None:
            checks.append({"check": "credits_match_rows", "rule": "printed credits == sum(credit rows)",
                           "expected": str(a.printed_credits), "computed": str(q(a.credits)),
                           "passed": abs(a.printed_credits - a.credits) <= TOL})
        if a.printed_debits is not None:
            checks.append({"check": "debits_match_rows", "rule": "printed debits == sum(debit rows)",
                           "expected": str(a.printed_debits), "computed": str(q(a.debits)),
                           "passed": abs(a.printed_debits - a.debits) <= TOL})
        with_bal = [t for t in a.txns if t.balance is not None]
        if with_bal:
            broken = [t for t in with_bal if any(n.startswith("Running balance does not follow") for n in t.notes)]
            checks.append({"check": "running_balance_chain", "rule": "each balance = previous balance + row",
                           "expected": str(len(with_bal)), "computed": str(len(with_bal) - len(broken)),
                           "passed": not broken})
            if a.closing is not None and a.txns[-1].balance is not None:
                checks.append({"check": "last_balance_is_closing", "rule": "last running balance == printed closing balance",
                               "expected": str(a.closing), "computed": str(a.txns[-1].balance),
                               "passed": abs(a.txns[-1].balance - a.closing) <= TOL})
        if a.unparsed:
            checks.append({"check": "all_amount_lines_parsed", "rule": "every line with amounts is a row, total or label",
                           "expected": "0", "computed": str(len(a.unparsed)), "passed": False,
                           "detail": [u["text"][:80] for u in a.unparsed[:5]]})
        gaps = self._row_gaps(a)
        if gaps is not None:
            checks.append({"check": "row_spacing", "rule": "no unexplained blank space between consecutive rows (a dropped line)",
                           "expected": "0", "computed": str(len(gaps)), "passed": not gaps, "detail": gaps[:5]})
        a.checks = checks

    @staticmethod
    def _row_gaps(a: Account):
        """Rows on a page are evenly spaced. A gap of about one extra row means OCR skipped a line."""
        from statistics import median

        pairs = []
        for p, n in zip(a.txns, a.txns[1:]):
            if p.page == n.page and p.section == n.section and n.box[1] > p.box[1]:
                pairs.append((p, n, n.box[1] - p.box[3]))
        if len(pairs) < 4:
            return None
        heights = [t.box[3] - t.box[1] for t in a.txns]
        h = median(heights) or 8
        g = median(x[2] for x in pairs)
        out = []
        for p, n, gap in pairs:
            if gap > g + 0.75 * h:
                out.append(f"page {n.page}: {round(gap, 1)}pt gap before {n.date} {n.description[:30]}")
        return out


STOP_WORDS = ("total", "deposits", "withdrawals", "ending", "closing", "beginning", "opening",
              "previous", "new", "credits", "debits", "checks", "service", "money")


def _values_after_span(ln: Line, end_char: int) -> list[tuple[MoneyToken, object]]:
    """First money token after character `end_char` of the line text.

    Skips counts like "(6)" or "24" and words like "on Sep 01, 2026".
    Stops if another label starts first, so a label with no value does not
    steal its neighbour's number.
    """
    pos = 0
    started = False
    for w in ln.words:
        start = pos
        pos += len(w.text) + 1
        if start + len(w.text) <= end_char:
            continue
        if start < end_char:  # label glued to number: "BALANCE$2,850.00"
            tok = parse_money(w.text[end_char - start:])
            if tok:
                return [(tok, w)]
            continue
        tok = money_of(w)
        if tok:
            return [(tok, w)]
        if started and w.text.lower().strip(":.") in STOP_WORDS:
            return []
        started = True
    return []


def parse_statement(lines: list[Line], page_widths: dict[int, float]) -> tuple[dict, list[Account]]:
    return StatementParser(lines, page_widths).parse()
