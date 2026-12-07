"""Label each transaction and say how it may be treated for income.

Two layers:
1. Rules: short, readable patterns ("PAYROLL", "TRANSFER FROM SAVINGS").
   A rule hit is explainable: the reason names the words that matched.
2. A small trained model (TF-IDF on character n-grams + logistic regression)
   for rows no rule recognises. It is trained on labelled synthetic statements
   by `python -m docintel train`, and saved as plain JSON weights, so it loads
   without pickle and can be reviewed.

The label only proposes a treatment. Whether a deposit counts as qualifying
income is decided later by deterministic rules for the loan program.
"""

from __future__ import annotations

import json
import math
import os
import re

# category -> how underwriting may treat it
TREATMENT = {
    "payroll": "income_candidate",
    "unemployment": "needs_review",
    "merchant_settlement": "business_revenue",
    "mobile_deposit": "needs_sourcing",
    "cash_deposit": "needs_sourcing",
    "wire_in": "needs_sourcing",
    "interest": "asset_income",
    "transfer_in": "excluded_internal_transfer",
    "p2p_in": "excluded_p2p",
    "refund": "excluded_refund",
    "tax_refund": "excluded_refund",
    "loan_proceeds": "excluded_loan_proceeds",
    "transfer_out": "internal_transfer",
    "p2p_out": "spending",
    "mortgage": "debt_payment",
    "auto_loan": "debt_payment",
    "student_loan": "debt_payment",
    "credit_card_payment": "debt_payment",
    "rent": "housing_expense",
    "utilities": "spending",
    "insurance": "spending",
    "card": "spending",
    "atm": "spending",
    "check": "spending",
    "fee": "spending",
    "payroll_out": "business_expense",
    "payroll_tax": "business_expense",
    "wire_out": "spending",
    "other_credit": "needs_review",
    "other_debit": "spending",
}

# (category, direction, pattern). Order matters: first hit wins.
RULES = [
    ("payroll_tax", "debit", r"PAYROLL\s+SVC.*TAX|TAX\s+IMPOUND"),
    ("payroll_out", "debit", r"PAYROLL\s+SVC.*NET\s+PAY|PAYROLL\s+SVC"),
    ("tax_refund", "credit", r"IRS\s+TREAS|TAX\s+REF|STATE\s+TAX\s+REFUND"),
    ("unemployment", "credit", r"\bUNEMPLOY(?:MENT)?\b|\bUI\s+BENEFIT\b|WORKFORCE"),
    ("payroll", "credit", r"PAYROLL|DIRECT\s+DEP|DIR\s+DEP|SALARY|ACH\s+DEPOSIT\s*-|\bPPD\b.*CREDIT|NEFT\s+CREDIT"),
    ("merchant_settlement", "credit", r"CARD\s+SETTLEMENT|MERCHANT\s+(DEP|SETTLE)|STRIPE|SQUARE\s+INC|SHOPIFY"),
    ("mobile_deposit", "credit", r"MOBILE\s+(CHECK\s+)?DEPOSIT|REMOTE\s+DEPOSIT"),
    ("cash_deposit", "credit", r"CASH\s+DEPOSIT|BRANCH\s+DEPOSIT"),
    ("wire_in", "credit", r"INCOMING\s+WIRE|WIRE\s+(IN|CREDIT|FROM)"),
    ("interest", "credit", r"INTEREST|DIVIDEND"),
    ("p2p_in", "credit", r"ZELLE|VENMO|CASH\s*APP|P2P|PAYPAL|UPI/CR"),
    ("transfer_in", "credit", r"TRANSFER\s+FROM|XFER\s+FROM|INTERNAL\s+TRANSFER|FROM\s+(SAVINGS|CHECKING|SHARE)"),
    ("refund", "credit", r"REFUND|RETURN|REVERSAL|CHARGEBACK"),
    ("loan_proceeds", "credit", r"LOAN\s+(PROCEEDS|DISB|ADVANCE)"),
    ("p2p_out", "debit", r"ZELLE|VENMO|CASH\s*APP|P2P|PAYPAL"),
    ("transfer_out", "debit", r"TRANSFER\s+TO|XFER\s+TO|INTERNAL\s+TRANSFER"),
    ("mortgage", "debit", r"MTG|MORTGAGE|HOME\s+LOAN"),
    ("auto_loan", "debit", r"AUTO\s+(PMT|PAYMENT|LOAN|FINANCE)|AUTO\s+FINANCE|TOYOTA\s+FIN|HONDA\s+FIN|ALLY\b|CARMAX"),
    ("student_loan", "debit", r"STUDENT\s+LOAN|NAVIENT|NELNET|SALLIE"),
    ("credit_card_payment", "debit", r"CREDIT\s+CARD\s+PAYMENT|CARD\s+SERVICES\s+PMT|CAPITAL\s+ONE|AMEX\s+EPAYMENT|DISCOVER\s+E-?PAY"),
    ("atm", "debit", r"\bATM\b|CASH\s+WITHDRAWAL|ATM\s+WDL"),
    ("card", "debit", r"\bPOS\b|PURCHASE|DEBIT\s+CARD|UPI/DR"),
    ("rent", "debit", r"\bRENT\b|LEASE|PROPERTIES"),
    ("insurance", "debit", r"INSURANCE|INS\s+PREM|PREMIUM"),
    ("utilities", "debit", r"\bUTIL|\bWATER\b|\bPOWER\b|ELECTRIC|\bENERGY\b|WIRELESS|BROADBAND|\bGAS\s+CO\b|INTERNET|\bPHONE\b|IMPS\s+DR"),
    ("check", "debit", r"^CHECK\b|\bCHECK\s+\d+"),
    ("fee", "debit", r"\bFEE\b|SERVICE\s+CHARGE|OVERDRAFT|NSF"),
    ("wire_out", "debit", r"OUTGOING\s+WIRE|WIRE\s+(OUT|TO)"),
    ("card", "debit", r"CARD\s+\d{4}|CARD\s+PURCHASE"),
]

_MODEL_PATH = os.path.join(os.path.dirname(__file__), "models", "txn_classifier.json")
_model_cache: dict | None = None


def normalize(desc: str) -> str:
    """Remove the parts of a description that change every time (IDs, dates, card numbers)."""
    d = desc.upper()
    d = re.sub(r"\d{2}/\d{2}", " ", d)
    d = re.sub(r"[#*]*\d{3,}", " ", d)
    d = re.sub(r"\s+", " ", d)
    return d.strip()


def payer_key(desc: str) -> str:
    """Group deposits from the same source: 'ACH CREDIT ALDER RIDGE MEDICAL GRP PAYROLL PPD ID:...' -> 'ALDER RIDGE MEDICAL GRP'.

    Tokens with digits are dropped first, so an OCR misread such as '1D:870722' (for 'ID:870722')
    cannot split one employer into two payers.
    """
    stop = {"ACH", "CREDIT", "DEPOSIT", "DIRECT", "DEP", "PPD", "ID", "PAYROLL", "PAY", "REF", "TRACE", "CONF",
            "CO", "INC", "LLC", "CCD", "WEB", "TEL"}
    words = []
    for tok in desc.upper().split():
        if re.search(r"\d", tok):
            continue
        tok = re.sub(r"[^A-Z]", "", tok)
        if len(tok) < 2 or tok in stop:
            continue
        words.append(tok)
    return " ".join(words)


def _load_model() -> dict | None:
    global _model_cache
    if _model_cache is None and os.path.exists(_MODEL_PATH):
        with open(_MODEL_PATH) as f:
            _model_cache = json.load(f)
    return _model_cache


def _char_ngrams(text: str, lo: int, hi: int) -> dict[str, int]:
    t = f" {text} "
    out: dict[str, int] = {}
    for n in range(lo, hi + 1):
        for i in range(len(t) - n + 1):
            g = t[i:i + n]
            out[g] = out.get(g, 0) + 1
    return out


def model_predict(desc: str, direction: str) -> tuple[str, float] | None:
    m = _load_model()
    if not m:
        return None
    text = f"{direction.upper()} {normalize(desc)}"
    counts = _char_ngrams(text, m["ngram_min"], m["ngram_max"])
    vocab, idf = m["vocab"], m["idf"]
    vec = {}
    for g, c in counts.items():
        j = vocab.get(g)
        if j is not None:
            vec[j] = (1 + math.log(c)) * idf[j]  # sublinear tf, like sklearn
    norm = math.sqrt(sum(v * v for v in vec.values())) or 1.0
    scores = []
    for k, cls in enumerate(m["classes"]):
        w = m["coef"][k]
        s = m["intercept"][k] + sum(w[j] * v / norm for j, v in vec.items())
        scores.append(s)
    mx = max(scores)
    exps = [math.exp(s - mx) for s in scores]
    z = sum(exps)
    best = max(range(len(scores)), key=lambda k: scores[k])
    cls = m["classes"][best]
    return cls, exps[best] / z


def classify_txn(desc: str, amount_sign: int) -> dict:
    direction = "credit" if amount_sign > 0 else "debit"
    d = desc.upper()
    for cat, dirn, pattern in RULES:
        if dirn != direction:
            continue
        hit = re.search(pattern, d)
        if hit:
            return {"category": cat, "treatment": TREATMENT[cat], "method": "rule",
                    "confidence": 0.97, "reason": f"matched '{hit.group(0).strip()}'"}
    pred = model_predict(desc, direction)
    if pred and pred[1] >= 0.55 and TREATMENT.get(pred[0]):
        return {"category": pred[0], "treatment": TREATMENT[pred[0]], "method": "model",
                "confidence": round(pred[1], 3), "reason": "trained classifier (no rule matched)"}
    cat = "other_credit" if direction == "credit" else "other_debit"
    return {"category": cat, "treatment": TREATMENT[cat], "method": "default", "confidence": 0.5,
            "reason": "no rule matched and the model was not confident"}
