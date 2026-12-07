"""Group words into lines, the way a person reads a page.

A word belongs to a line when its vertical middle is close to the line's
middle. "Close" is a fraction of the typical word height on that page, so the
same rule works for 8-point statement text and for a 2000-pixel phone photo.
"""

from __future__ import annotations

from dataclasses import dataclass
from statistics import median

from .money import parse_money, parse_money_ocr


def money_of(w):
    """Money token for a word; OCR words get the forgiving reader at lower confidence."""
    if w.conf >= 1.0:
        return parse_money(w.text)
    tok = parse_money(w.text)
    if tok:
        return tok
    tok = parse_money_ocr(w.text)
    if tok:
        w.conf = min(w.conf, 0.5)
    return tok
from .pages import Page, Word, merge_split_numbers, split_glued


@dataclass
class Line:
    words: list[Word]
    page: int

    @property
    def text(self) -> str:
        return " ".join(w.text for w in self.words)

    @property
    def top(self) -> float:
        return min(w.top for w in self.words)

    @property
    def bottom(self) -> float:
        return max(w.bottom for w in self.words)

    @property
    def cy(self) -> float:
        return (self.top + self.bottom) / 2

    @property
    def x0(self) -> float:
        return min(w.x0 for w in self.words)

    @property
    def conf(self) -> float:
        return min((w.conf for w in self.words), default=1.0)

    def money_words(self) -> list[tuple[Word, object]]:
        out = []
        for w in self.words:
            m = money_of(w)
            if m:
                out.append((w, m))
        return out

    def box(self) -> list[float]:
        return [round(self.x0, 1), round(self.top, 1), round(max(w.x1 for w in self.words), 1), round(self.bottom, 1)]


def build_lines(page: Page) -> list[Line]:
    base = split_glued(page.words)
    if page.source == "ocr":
        base = merge_split_numbers(base)
    words = sorted(base, key=lambda w: (w.cy, w.x0))
    if not words:
        return []
    typical = median(w.h for w in words) or 8.0
    tol = typical * 0.55
    lines: list[list[Word]] = []
    centers: list[float] = []
    for w in words:
        if lines and abs(w.cy - centers[-1]) <= tol:
            lines[-1].append(w)
            n = len(lines[-1])
            centers[-1] = centers[-1] + (w.cy - centers[-1]) / n
        else:
            lines.append([w])
            centers.append(w.cy)
    result = [Line(sorted(ws, key=lambda w: w.x0), page.number) for ws in lines]
    return result


def all_lines(pages: list[Page]) -> list[Line]:
    out: list[Line] = []
    for p in pages:
        out.extend(build_lines(p))
    return out
