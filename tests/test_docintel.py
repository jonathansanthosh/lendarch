"""Small tests that pin down the rules a reviewer most needs to trust.

    python -m pytest tests -q
"""

import os
import sys
from decimal import Decimal

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from docintel.api_core import extract_file  # noqa: E402
from docintel.dates import find_period, row_date  # noqa: E402
from docintel.money import parse_money, parse_money_ocr  # noqa: E402
from docintel.txn_classify import classify_txn, payer_key  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..")


def test_money_signs():
    assert parse_money("5,655.69-").sign == -1
    assert parse_money("(1,234.56)").sign == -1
    assert parse_money("+$2,890.00").value == Decimal("2890.00")
    assert parse_money("-$4,995.83").sign == -1
    assert parse_money("$4,112.62").sign is None
    assert parse_money("24") is None  # a count, not money
    assert parse_money("2343") is None  # a check number
    assert parse_money("6.149.18").value == Decimal("6149.18")  # OCR read a comma as a period


def test_ocr_digit_swaps_only_for_real_amounts():
    assert parse_money_ocr("§8.02-").value == Decimal("58.02")
    assert parse_money_ocr("CO") is None
    assert parse_money_ocr("ID:9083") is None


def test_row_dates():
    assert row_date(["2026-01-03", "PAYROLL"]) == ((2026, 1, 3), 1)
    assert row_date(["09/01", "ACH"]) == ((None, 9, 1), 1)
    assert row_date(["SEP", "08", "ACH"]) == ((None, 9, 8), 2)


def test_periods():
    s, e, _ = find_period(["STATEMENT PERIODJan 01–31, 2026 CURRENCY USD"])
    assert (s.isoformat(), e.isoformat()) == ("2026-01-01", "2026-01-31")
    s, e, _ = find_period(["PERIOD SEP 08 2026 THROUGH OCT 07 2026"])
    assert (s.isoformat(), e.isoformat()) == ("2026-09-08", "2026-10-07")


def test_classifier_rules():
    assert classify_txn("P2P TRANSFER FROM AMY BROWN CONF# 511253287", 1)["treatment"] == "excluded_p2p"
    assert classify_txn("ACH CREDIT ALDER RIDGE MEDICAL GRP PAYROLL PPD ID:9232752368", 1)["category"] == "payroll"
    assert classify_txn("POS PURCHASE 09/29 BRIGHTLINE PHARMACY CLEARWATER SPRINGS CO CARD 4486", -1)["category"] == "card"
    assert payer_key("ACH CREDIT ALDER RIDGE MEDICAL GRP PAYROLL PPD ID:9232752368") == "ALDER RIDGE MEDICAL GRP"


def test_tampered_statement_is_read_but_flagged():
    r = extract_file(os.path.join(ROOT, "tier2_docs/bank_statements/tampered_checking_mismatch_202610.pdf"))
    acct = r["statement"]["accounts"][0]
    assert r["read_status"] == "complete"
    assert acct["integrity"]["status"] == "tamper_suspected"


def test_clean_statement_reconciles():
    r = extract_file(os.path.join(ROOT, "tier2_docs/bank_statements/holloway_checking_202610.pdf"))
    acct = r["statement"]["accounts"][0]
    assert acct["integrity"]["status"] == "consistent"
    assert all(c["passed"] for c in acct["checks"])
    assert acct["transactions"][0]["provenance"]["page"] == 1


def test_payer_key_ignores_ocr_digit_noise():
    # 'ID' misread as '1D' must not split one employer into two payers.
    assert payer_key("ACH CREDIT KESTREL LOGISTICS INC PAYROLL PPD 1D:8707229710") == "KESTREL LOGISTICS"
    assert payer_key("ACH CREDIT KESTREL LOGISTICS INC PAYROLL PPD ID:8707229710") == "KESTREL LOGISTICS"


def test_paystub_year_to_date_and_w2_box14():
    r = extract_file(os.path.join(ROOT, "tier2_docs/paystubs/spike_borrower_paystub_20261130.pdf"))
    f = r["paystub"]["fields"]
    assert f["has_ytd"] and f["base_ytd"] == "88000.00" and f["overtime_ytd"] == "1000.00"
    w = extract_file(os.path.join(ROOT, "samples/extended/income_docs/X09_w2_2025.pdf"))
    assert w["w2"]["fields"]["variable"] == {"overtime": "7800.00"}


def test_words_command_returns_ocr_text_even_when_the_read_fails():
    """A vision model's figures are checked against these words, so they must come back for a refused scan."""
    import json
    import subprocess

    scan = os.path.join(ROOT, "samples", "extended", "x25", "X25_paystub_2026-11-27_scanned.pdf")
    assert extract_file(scan)["read_status"] != "complete"  # the Net Pay label is covered, so the read fails
    out = subprocess.run([sys.executable, "-m", "docintel", "words", scan], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    pages = json.loads(out)["pages"]
    assert [p["source"] for p in pages] == ["ocr"]
    assert "2,524.47" in pages[0]["text"] and "Jennifer Johnson" in pages[0]["text"]
