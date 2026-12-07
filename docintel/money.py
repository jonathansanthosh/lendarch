"""Money parsing with Decimal.

Why Decimal and not float: 0.1 + 0.2 == 0.30000000000000004 in float. A ledger
check compares sums of hundreds of amounts to the cent, so float drift could
fail an honest statement or pass a tampered one. Decimal keeps exact cents.

Bank statements print signs in many ways. All of these must be understood:
    +$2,890.00   -$4,995.83   5,655.69-   (1,234.56)   $4,112.62   -2,394.24
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP

CENT = Decimal("0.01")

# Characters that OCR often glues onto the start or end of a number.
_LEAD_NOISE = "\"'`‘’“”:;_|~*.,"
_TRAIL_NOISE = "\"'`‘’“”:;_|~*.,"

# The number part: 1,234.56 or 1234.56 (a space is sometimes read instead of a comma).
_MONEY = re.compile(
    r"""^
    (?P<open>\()?
    (?P<sign>[+\-−–])?
    \$?\s?
    (?P<int>\d{1,3}(?:,\d{3})+|\d+)
    \.(?P<cents>\d{2})
    (?P<trail>-)?
    (?P<close>\))?
    $""",
    re.X,
)


@dataclass(frozen=True)
class MoneyToken:
    value: Decimal  # always positive
    sign: int | None  # +1, -1, or None when the token itself does not say
    raw: str


def q(value: Decimal | int | float | str) -> Decimal:
    """Round to cents, half up (the convention used on statements)."""
    return Decimal(str(value)).quantize(CENT, rounding=ROUND_HALF_UP)


_OCR_DIGITS = str.maketrans({"O": "0", "o": "0", "D": "0", "l": "1", "I": "1", "]": "1", "|": "1",
                              "S": "5", "§": "5", "£": "5", "B": "8", "g": "9", "Z": "2"})


def parse_money_ocr(text: str) -> MoneyToken | None:
    """Like parse_money, but forgives common OCR letter-for-digit swaps.

    Only used on OCR words, and only when the result is a well-formed amount
    with at least three real digits, so "CO" or "ID" never turns into money.
    """
    tok = parse_money(text)
    if tok or sum(c.isdigit() for c in text) < 3 or not re.search(r"[.,]\S{2}-?$", text.strip()):
        return tok
    return parse_money(text.translate(_OCR_DIGITS))


def parse_money(text: str) -> MoneyToken | None:
    """Return a MoneyToken when `text` is a printed dollar amount, else None.

    Example: parse_money("5,655.69-") -> MoneyToken(value=5655.69, sign=-1)
    A plain count like "24" or a check number like "2343" is not money,
    because every amount on a statement is printed with two decimals.
    """
    raw = text
    t = text.strip().lstrip(_LEAD_NOISE).rstrip(_TRAIL_NOISE)
    # OCR sometimes reads a trailing minus as "=" or "~" on legacy layouts.
    if len(t) > 3 and t[-1] in "=~" and t[-2].isdigit():
        t = t[:-1] + "-"
    # "6.149.18": a period read where the comma was.
    if re.match(r"^[+\-]?\$?\d{1,3}(\.\d{3})+\.\d{2}-?$", t):
        head, cents = t.rsplit(".", 1)
        t = head.replace(".", ",") + "." + cents
    if t.startswith("$-") or t.startswith("$+"):
        t = t[1] + "$" + t[2:]
    m = _MONEY.match(t)
    if not m:
        return None
    value = Decimal(m.group("int").replace(",", "") + "." + m.group("cents"))
    sign = None
    if m.group("sign") in ("-", "−", "–") or m.group("trail") or (m.group("open") and m.group("close")):
        sign = -1
    elif m.group("sign") == "+":
        sign = +1
    return MoneyToken(value=value, sign=sign, raw=raw)


def fmt(value: Decimal) -> str:
    """1234.5 -> '1,234.50' (how amounts are printed)."""
    return f"{q(value):,.2f}"


def digits_distance(a: Decimal, b: Decimal) -> int:
    """How many printed characters differ between two amounts.

    Used to decide whether a ledger-implied amount is a plausible OCR misread
    of what was printed (one or two wrong digits), or a different number.
    """
    sa, sb = fmt(abs(a)), fmt(abs(b))
    if len(sa) != len(sb):
        return max(len(sa), len(sb))
    return sum(1 for x, y in zip(sa, sb) if x != y)
