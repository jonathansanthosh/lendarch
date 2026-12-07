"""Decide what kind of document a page is, from the words on it.

A weighted keyword score is enough here and is easy to explain: each type has
phrases that only appear on that type. The highest score wins, and the margin
over the runner-up becomes the confidence.
"""

from __future__ import annotations

import re

SIGNALS = {
    "bank_statement": [
        (r"beginning balance|opening balance|previous balance", 3),
        (r"ending balance|closing balance|new balance", 3),
        (r"statement period|statement of account|member statement|statement date", 2),
        (r"withdrawals?|deposits?|debits?|credits?", 1),
        (r"checking|savings|share draft", 1),
        (r"running balance|daily ending balance|available balance", 2),
    ],
    "paystub": [
        (r"earnings statement|pay stub|paystub|pay statement", 4),
        (r"net pay", 3),
        (r"gross pay", 3),
        (r"pay period|pay date|pay frequency", 2),
        (r"ytd|year to date", 1),
        (r"federal income tax withholding|fica|medicare", 1),
    ],
    "w2": [
        (r"form w-?2|wage and tax statement", 5),
        (r"employer identification number|\bein\b", 2),
        (r"wages, tips, other compensation", 3),
        (r"social security wages|medicare wages", 2),
    ],
    "tax_transcript": [
        (r"tax return transcript|account transcript|wage and income transcript", 5),
        (r"adjusted gross income|\bagi\b", 3),
        (r"schedule c|filing status|tax period", 2),
        (r"internal revenue service", 1),
    ],
}


def classify(text: str) -> tuple[str, float, dict]:
    scores = {}
    for kind, sigs in SIGNALS.items():
        scores[kind] = sum(weight for pattern, weight in sigs if re.search(pattern, text, re.I))
    ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
    best, top = ranked[0]
    second = ranked[1][1]
    if top < 4:
        return "unreadable", 0.0, scores
    margin = (top - second) / top
    return best, round(min(1.0, 0.5 + margin / 2), 3), scores
