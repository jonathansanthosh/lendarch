"""Dates as banks print them, and the statement period.

Row dates often have no year ("09/01", "SEP 08"). We take the year from the
statement period, and handle a December-to-January statement by picking the
year that puts the date inside the period.
"""

from __future__ import annotations

import re
from datetime import date, timedelta

MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], start=1)}

ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
SLASH = re.compile(r"^(\d{1,2})/(\d{1,2})(?:/(\d{2}|\d{4}))?$")
MON = re.compile(r"^([A-Za-z]{3})[A-Za-z]*\.?$")
DAY = re.compile(r"^(\d{1,2}),?$")


def _mk(y: int, m: int, d: int) -> date | None:
    try:
        return date(y, m, d)
    except ValueError:
        return None


def row_date(tokens: list[str]) -> tuple[tuple[int | None, int, int], int] | None:
    """Read a date from the first tokens of a line.

    Returns ((year or None, month, day), tokens_used) or None.
    Examples: ["2026-01-03", ...] -> ((2026,1,3),1); ["SEP","08",...] -> ((None,9,8),2)
    """
    if not tokens:
        return None
    t0 = tokens[0].strip(".:;,'\"‘“")
    m = ISO.match(t0)
    if m:
        return (int(m[1]), int(m[2]), int(m[3])), 1
    m = SLASH.match(t0)
    if m:
        mo, d = int(m[1]), int(m[2])
        if 1 <= mo <= 12 and 1 <= d <= 31:
            y = m[3]
            year = None if y is None else (int(y) + 2000 if len(y) == 2 else int(y))
            return (year, mo, d), 1
    m = MON.match(t0)
    if m and m[1].lower() in MONTHS and len(tokens) > 1:
        d = DAY.match(tokens[1].strip(".:;"))
        if d and 1 <= int(d[1]) <= 31:
            return (None, MONTHS[m[1].lower()], int(d[1])), 2
    return None


def resolve_year(parts: tuple[int | None, int, int], start: date | None, end: date | None) -> date | None:
    y, mo, d = parts
    if y is not None:
        return _mk(y, mo, d)
    if not end:
        return None
    best = None
    for year in (end.year, end.year - 1, end.year + 1):
        cand = _mk(year, mo, d)
        if not cand:
            continue
        lo = (start or end - timedelta(days=40)) - timedelta(days=10)
        hi = end + timedelta(days=10)
        if lo <= cand <= hi:
            return cand
        if best is None:
            best = cand
    return best


_P_FULL = re.compile(r"([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})")
_P_SLASH = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{2,4})")
_P_ISO = re.compile(r"(\d{4})-(\d{2})-(\d{2})")
_P_COMPACT = re.compile(r"([A-Za-z]{3,9})\.?\s+(\d{1,2})\s*[–\-]\s*(\d{1,2}),?\s+(\d{4})")


def find_period(lines_text: list[str]) -> tuple[date | None, date | None, str]:
    """Find the statement period on lines that mention it.

    Handles: '09/01/2026 - 09/30/2026', 'Sep 01, 2026 thru Sep 30, 2026',
    'September 16, 2026 - October 15, 2026', 'SEP 08 2026 THROUGH OCT 07 2026',
    'Jan 01–31, 2026', 'October 1, 2026 – October 31, 2026'.
    """
    lines_text = [re.sub(r"([A-Z]{2,})([A-Z][a-z])", r"\1 \2", t) for t in lines_text]
    keyed = [t for t in lines_text if re.search(r"period|thru|through|statement date|\bto\b|–| - ", t, re.I)]
    for text in keyed + lines_text:
        found: list[date] = []
        m = _P_COMPACT.search(text)
        if m and m[1][:3].lower() in MONTHS:
            mo, y = MONTHS[m[1][:3].lower()], int(m[4])
            a, b = _mk(y, mo, int(m[2])), _mk(y, mo, int(m[3]))
            if a and b:
                return a, b, m[0]
        for m in _P_ISO.finditer(text):
            dd = _mk(int(m[1]), int(m[2]), int(m[3]))
            if dd:
                found.append(dd)
        for m in _P_SLASH.finditer(text):
            y = int(m[3]) + (2000 if len(m[3]) == 2 else 0)
            dd = _mk(y, int(m[1]), int(m[2]))
            if dd:
                found.append(dd)
        for m in _P_FULL.finditer(text):
            if m[1][:3].lower() in MONTHS:
                dd = _mk(int(m[3]), MONTHS[m[1][:3].lower()], int(m[2]))
                if dd:
                    found.append(dd)
        # 'SEP 08 2026 THROUGH OCT 07 2026' (no comma)
        for m in re.finditer(r"\b([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})\b", text):
            if m[1].lower() in MONTHS:
                dd = _mk(int(m[3]), MONTHS[m[1].lower()], int(m[2]))
                if dd and dd not in found:
                    found.append(dd)
        found = sorted(set(found))
        if len(found) >= 2 and 20 <= (found[-1] - found[0]).days <= 40:
            return found[0], found[-1], text
    return None, None, ""
