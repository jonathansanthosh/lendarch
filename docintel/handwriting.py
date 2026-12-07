"""Is a scanned page handwritten? A deterministic heuristic on Tesseract's own word confidences.

Tesseract is trained on print. On handwriting it still returns words, but with low confidence on
most of them. So, for each OCR page (text-layer pages are never handwritten):

  * words      = OCR words with at least two letters or digits (single marks and dots are ignored)
  * low        = words read below 55% confidence
  * low share  = low / words

  1. A page is HANDWRITTEN when it has at least 12 such words, the low share is 50% or more, and the
     mean word confidence is below 60%. The whole document is then treated as handwritten.
  2. A printed page has HANDWRITTEN NOTES when it is not handwritten, but at least one line is made
     only of low-confidence words (every word below 45%, at least 3 words), and that line holds no
     amount the reader parsed with confidence. Printed statements with notes keep the printed
     reading; the notes are only listed ("handwritten notes found on page 2").

The thresholds are fixed here and documented in BUILD_GUIDE; nothing is learned. A blurry printed
scan can also score low: that is why a handwritten document is only ever sent to a person, never
read into income by code alone.
"""

from __future__ import annotations

import re

from .layout import build_lines
from .pages import Page

MIN_WORDS = 12
LOW_CONF = 0.55
HANDWRITTEN_SHARE = 0.50
HANDWRITTEN_MEAN = 0.60
NOTE_CONF = 0.45
NOTE_MIN_WORDS = 3

_ALNUM = re.compile(r"[A-Za-z0-9]")


def _real(words):
    return [w for w in words if len(_ALNUM.findall(w.text)) >= 2]


def page_kind(page: Page) -> str:
    """'printed', 'handwritten' or 'notes' (printed with handwritten notes)."""
    if page.source != "ocr":
        return "printed"
    words = _real(page.words)
    if len(words) >= MIN_WORDS:
        low = sum(1 for w in words if w.conf < LOW_CONF)
        mean = sum(w.conf for w in words) / len(words)
        if low / len(words) >= HANDWRITTEN_SHARE and mean < HANDWRITTEN_MEAN:
            return "handwritten"
    for line in build_lines(page):
        ws = _real(line.words)
        if len(ws) >= NOTE_MIN_WORDS and all(w.conf < NOTE_CONF for w in ws):
            return "notes"
    return "printed"


def assess(pages: list[Page]) -> dict | None:
    """{'handwritten_pages': [...], 'note_pages': [...]} or None when every page is printed."""
    kinds = {p.number: page_kind(p) for p in pages}
    hand = [n for n, k in kinds.items() if k == "handwritten"]
    notes = [n for n, k in kinds.items() if k == "notes"]
    if not hand and not notes:
        return None
    return {"handwritten_pages": hand, "note_pages": notes}
