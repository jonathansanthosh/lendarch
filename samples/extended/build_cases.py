"""Build the extended test suite: 24 loan packages beyond the official 12.

    python samples/extended/build_cases.py

Inputs:  samples/extended/statements/*  (made by samples/generator/generate_statements.py
         --months 6 --accounts 1 --seed 4242 --housing rent)
Outputs: samples/extended/income_docs/*.pdf   synthetic paystubs, W-2s, transcripts
         loan_packages_extended/X*.json        loan packages
         ground_truth/extended_outcomes.json   expected results

Expected results are computed HERE, from the generator's answer keys and the
document values chosen below, using the written rules (rulebook + guideline
file). They do not come from running the engine, so the suite is a real test.
"""

from __future__ import annotations

import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "samples", "generator"))
from make_income_docs import paystub, transcript, w2  # noqa: E402

ST = os.path.join(ROOT, "samples", "extended", "statements")
DOCS = os.path.join(ROOT, "samples", "extended", "income_docs")
PKGS = os.path.join(ROOT, "loan_packages_extended")
GUIDE = json.load(open(os.path.join(ROOT, "config", "investor_guidelines.json")))
os.makedirs(DOCS, exist_ok=True)
os.makedirs(PKGS, exist_ok=True)

MONTHS = ["202605", "202606", "202607", "202608", "202609", "202610"]
D_MONTHS = ["202606", "202607", "202608", "202609", "202610", "202611"]  # layout D cycles end on the 7th


def rel(path: str) -> str:
    return os.path.relpath(path, ROOT).replace(os.sep, "/")


def truth(stem: str) -> dict:
    return json.load(open(os.path.join(ST, f"{stem}_truth.json")))


def num(x) -> float:
    return round(float(str(x).replace(",", "").replace("$", "")), 2)


def payroll_total(stems: list[str]) -> float:
    return sum(num(t["amount"]) for s in stems for t in truth(s)["transactions"] if t["category"] == "payroll")


def ending_assets(stem: str) -> float:
    t = truth(stem)
    if t.get("extra", {}).get("checking_close") is not None:  # layout B holds savings + checking
        return num(t["extra"]["checking_close"]) + num(t["extra"]["savings_close"])
    return num(t["closing_balance"])


def holder(stem: str) -> str:
    return truth(stem)["account_holder"]["name"].title()


def employer_of(stem: str) -> str:
    for t in truth(stem)["transactions"]:
        if t["category"] == "payroll":
            return re.match(r"ACH CREDIT (.+?) PAYROLL", t["description"])[1].title()
    raise ValueError(stem)


def last_payroll(stem: str) -> float:
    rows = [t for t in truth(stem)["transactions"] if t["category"] == "payroll"]
    return num(rows[-1]["amount"])


def doc(doc_id: str, label: str, path: str) -> dict:
    return {"doc_id": doc_id, "applicant_id": "APP-01", "pos_upload_label": label,
            "mime_type": "application/pdf", "file_ref": rel(path)}


def package(case_id: str, investor_product: str, name: str, status: str, docs: list[dict], *, piti: float,
            cash_to_close: float, tradelines: list[dict] | None = None, application_date: str | None = None) -> dict:
    investor, product = investor_product.split(":")
    closing = round(min(3000.0, cash_to_close * 0.3), 2)
    price = 260000.0
    loan = round(price - (cash_to_close - closing), 2)
    meta = {"loan_id": f"LN-{case_id}", "source_system": "Extended_Suite", "submission_timestamp": "2026-12-03T10:00:00Z",
            "lender_id": "LEND-EXT", "target_investor": investor, "product_code": product}
    if application_date:
        meta["application_date"] = application_date
    return {
        "package_metadata": meta,
        "loan_terms": {"loan_purpose": "PURCHASE", "loan_amount": loan, "property_purchase_price": price,
                       "estimated_closing_costs": closing,
                       "proposed_monthly_payment_piti": {"total_piti": piti}},
        "applicants": [{"applicant_id": "APP-01", "role": "PRIMARY_BORROWER", "full_name": name,
                        "stated_employment_status": status, "on_property_title": True}],
        "credit_bureau_liabilities": {"bureau_source": "Synthetic", "tradelines": tradelines or []},
        "verification_evidence": {"tier_1_digital_feeds": [], "tier_2_uploaded_documents": docs},
    }


AUTO = [{"tradeline_id": "TRD-01", "creditor": "Lakeside Auto Finance", "account_type": "AUTO_INSTALLMENT",
         "unpaid_balance": 9800.0, "monthly_payment": 385.0, "applicant_id": "APP-01"}]

cases: dict[str, dict] = {}
expected: dict[str, dict] = {}


def add(case_id: str, title: str, pkg: dict, exp: dict) -> None:
    name = f"{case_id}_{title}"
    cases[name] = pkg
    expected[name] = exp


def dti(debts: float, piti: float, income: float) -> float:
    return round((debts + piti) / income * 100 + 1e-9, 2)


def piti_for(target: float, income: float, debts: float) -> float:
    return round(target / 100 * income - debts, 2)


# ------------------------------------------------------------------ Non-QM bank statement program
NQ = "NON_QM:BANK_STMT_6MO_ALT"


def nonqm_case(case_id, title, layout, months, target, variant_for=None, note=""):
    stems = [f"{layout}01_{m}" for m in months]
    docs = []
    for i, s in enumerate(stems, 1):
        v = (variant_for or {}).get(s, "digital")
        docs.append(doc(f"DOC-{i:02d}", "BANK_STATEMENT", os.path.join(ST, f"{s}_{v}.pdf")))
    income = payroll_total(stems) / 6
    assets = ending_assets(stems[-1])
    ctc = round(assets * 0.5, 2)
    piti = piti_for(target, income, 385.0)
    pkg = package(case_id, NQ, holder(stems[-1]), "EMPLOYED", docs, piti=piti, cash_to_close=ctc, tradelines=AUTO)
    ratio = dti(385.0, piti, income)
    passes = ratio <= GUIDE[NQ]["max_dti_percent"]
    exp = {"outcome": "QUALIFIED" if passes else "REJECTED",
           "reason_code": "PASS_BANK_STATEMENT_CLUSTERING" if passes else "FAIL_DTI_EXCEEDED",
           "gross_monthly_qualifying_income": round(income, 2), "verified_liquid_assets": round(assets, 2),
           "required_cash_to_close": ctc, "dti_percent": ratio,
           "notes": note or f"Payroll credits in the six {layout} statements average ${income:,.2f}; P2P and transfers excluded."}
    add(case_id, title, pkg, exp)
    return pkg


nonqm_case("X01", "nonqm_layout_A_northwind_qualifies", "A", MONTHS, 32.0,
           note="Layout A (separate withdrawal/deposit columns). Qualifies at about 32% DTI.")
nonqm_case("X02", "nonqm_layout_B_credit_union_two_accounts", "B", MONTHS, 36.0,
           note="Layout B: savings and checking in one statement. Internal transfers between them are not income; both balances count as assets.")
nonqm_case("X03", "nonqm_layout_D_legacy_dti_fail", "D", D_MONTHS, 47.5,
           note="Layout D: legacy mainframe, MMM DD dates, trailing-minus negatives. DTI about 47.5% is over the 43% cap.")

# X04: one statement is a scan that OCR cannot fully verify -> held for a better copy.
p = nonqm_case("X04", "nonqm_scan_unverifiable_held", "A", MONTHS, 32.0, variant_for={"A01_202607": "scanned"})
expected["X04_nonqm_scan_unverifiable_held"] = {
    "outcome": "INCOMPLETE_REQUEST_DOCS", "reason_code": "ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED",
    "notes": "The July statement is a 150-200 dpi scan whose rows do not reconcile after OCR. The engine must not guess figures; it asks for a better copy."}
# X05: a scan that OCR reads completely gives the same answer as the digital file.
nonqm_case("X05", "nonqm_clean_scan_accepted", "A", MONTHS, 32.0, variant_for={"A01_202608": "scanned"},
           note="Same borrower as X01 with the August statement scanned. The scan reconciles, so the result equals X01.")

# X06: a missing month in the middle.
stems = [f"B01_{m}" for m in MONTHS if m != "202607"]
pkg = package("X06", NQ, holder(stems[-1]), "EMPLOYED",
              [doc(f"DOC-{i:02d}", "BANK_STATEMENT", os.path.join(ST, f"{s}_digital.pdf")) for i, s in enumerate(stems, 1)],
              piti=1500.0, cash_to_close=2000.0)
add("X06", "nonqm_missing_july_gap", pkg, {"outcome": "INCOMPLETE_REQUEST_DOCS", "reason_code": "ERR_NON_CONTIGUOUS_STATEMENT_GAP",
                                           "notes": "July is missing from six months, so the window is not contiguous."})

# ------------------------------------------------------------------ Conventional, employed
FN = "FANNIE_MAE:CONV_30YR_FIXED"
FR = "FREDDIE_MAC:CONV_30YR_FIXED"


def employed_case(case_id, title, product, layout, *, base, target, overtime=0.0, overtime_ytd=0.0, box14_ot=None,
                  stub_date="2026-11-27", app_date=None, w2_employer=None, note="", expect=None,
                  ytd_factor=1.0, stub_employee=None, prior_stub_days=None, transcript_wages=None, status="EMPLOYED"):
    stems = [f"{layout}01_202609", f"{layout}01_202610"] if layout != "D" else ["D01_202610", "D01_202611"]
    name = holder(stems[-1])
    employer = employer_of(stems[-1])
    ssn4 = "4" + case_id[1:].rjust(3, "0")
    n = int(case_id[1:])
    ein = f"8{n % 10}-55{n:05d}"
    ytd_months = int(stub_date[5:7]) - (0 if int(stub_date[8:10]) >= 15 else 1)
    stub_path = os.path.join(DOCS, f"{case_id}_paystub_{stub_date}.pdf")
    paystub(stub_path, employer=employer, ein=ein, employee=stub_employee or name, ssn4=ssn4, pay_date=stub_date,
            period=(stub_date[:8] + "01", stub_date), frequency="BIWEEKLY", base=base,
            base_ytd=round(base * 2.1667 * ytd_months * ytd_factor, 2),
            overtime=overtime, overtime_ytd=overtime_ytd, net=last_payroll(stems[-1]))
    docs = [doc("DOC-01", "PAYSTUB", stub_path)]
    if prior_stub_days:
        import datetime as _dt
        d0 = (_dt.date.fromisoformat(stub_date) - _dt.timedelta(days=prior_stub_days)).isoformat()
        m0 = int(d0[5:7]) - (0 if int(d0[8:10]) >= 15 else 1)
        p0 = os.path.join(DOCS, f"{case_id}_paystub_{d0}.pdf")
        paystub(p0, employer=employer, ein=ein, employee=name, ssn4=ssn4, pay_date=d0, period=(d0[:8] + "01", d0),
                frequency="BIWEEKLY", base=base, base_ytd=round(base * 2.1667 * m0, 2), net=last_payroll(stems[-1]))
        docs.append(doc("DOC-09", "PAYSTUB", p0))
    for i, year in enumerate((2024, 2025), 2):
        p_ = os.path.join(DOCS, f"{case_id}_w2_{year}.pdf")
        memo = f"OVERTIME ${box14_ot:,.2f}" if (box14_ot and year == 2025) else ""
        w2(p_, year=year, ein=ein, employer=w2_employer or employer, employee=name, ssn4=ssn4, wages=round(base * 26 * 0.97, 2), box14=memo)
        docs.append(doc(f"DOC-{i:02d}", "W2", p_))
    for i, s in enumerate(stems, 4):
        docs.append(doc(f"DOC-{i:02d}", "BANK_STATEMENT", os.path.join(ST, f"{s}_digital.pdf")))
    if transcript_wages is not None:
        tp = os.path.join(DOCS, f"{case_id}_transcript_2025.pdf")
        transcript(tp, year=2025, taxpayer=name, ssn4=ssn4, wages=transcript_wages, schedule_c=0.0)
        docs.append(doc("DOC-10", "TAX_TRANSCRIPT", tp))
    base_monthly = base * 26 / 12
    income = base_monthly
    if overtime > 0:
        pay_month = int(stub_date[5:7])
        history = (pay_month if overtime_ytd > 0 else 0) + (12 if box14_ot else 0)
        if history >= GUIDE[product]["variable_income_min_months"]:
            avg = (overtime_ytd + (box14_ot or 0)) / history
            current = overtime_ytd / pay_month
            prior = (box14_ot / 12) if box14_ot else current
            income += min(avg, current) if current < prior else avg
    assets = ending_assets(stems[-1])
    ctc = round(assets * 0.5, 2)
    piti = piti_for(target, income, 385.0)
    pkg = package(case_id, product, name, status, docs, piti=piti, cash_to_close=ctc, tradelines=AUTO,
                  application_date=app_date)
    ratio = dti(385.0, piti, income)
    passes = ratio <= GUIDE[product]["max_dti_percent"]
    exp = expect or {"outcome": "QUALIFIED" if passes else "REJECTED",
                     "reason_code": "PASS_STRAIGHT_THROUGH" if passes else "FAIL_DTI_EXCEEDED",
                     "gross_monthly_qualifying_income": round(income, 2), "verified_liquid_assets": round(assets, 2),
                     "required_cash_to_close": ctc, "dti_percent": ratio}
    exp["notes"] = note
    add(case_id, title, pkg, exp)


employed_case("X07", "fannie_salaried_qualifies", FN, "A", base=2600.0, target=33.0,
              note="Salaried, biweekly. Paystub + 2 W-2s + 2 statements. Base x 26 / 12; Fannie cap 40%.")
employed_case("X08", "fannie_overtime_short_history_excluded", FN, "B", base=2400.0, target=38.0,
              overtime=600.0, overtime_ytd=6600.0,
              note="Overtime appears only in 2026 year-to-date (11 months). Fannie B3-3.3-02 needs 12, so it is excluded. "
                   "PITI was set so DTI is 38% on base pay alone; counting the overtime would have hidden nothing here, but the income must equal base only.")
employed_case("X09", "fannie_overtime_two_year_history_counted", FN, "A", base=2500.0, target=36.0,
              overtime=700.0, overtime_ytd=7700.0, box14_ot=7800.0,
              note="Overtime has 11 months YTD plus the 2025 W-2 box 14 ($7,800): 23 months, so it is averaged and counted.")
employed_case("X10", "fannie_stale_paystub_vs_application_date", FN, "A", base=2600.0, target=30.0,
              stub_date="2026-10-16", app_date="2026-12-01",
              expect={"outcome": "INCOMPLETE_REQUEST_DOCS", "reason_code": "ERR_INSUFFICIENT_DOCUMENTATION"},
              note="Paystub dated 2026-10-16 is 46 days before the 2026-12-01 application date (Fannie B3-3.2-01 allows 30).")
employed_case("X11", "paystub_w2_employer_conflict_review", FN, "D", base=2700.0, target=30.0,
              w2_employer="Harbor Point Logistics LLC",
              expect={"outcome": "INCOMPLETE_REQUEST_DOCS", "reason_code": "REVIEW_PAYSTUB_W2_CONFLICT"},
              note="The paystub employer is not on either W-2. Rulebook table 13: route to an underwriter.")
employed_case("X12", "freddie_salaried_dti_over_cap", FR, "D", base=2300.0, target=41.5,
              note="Freddie Mac conventional, DTI 41.5% is over the 40% cap in the guideline file.")



# ---- Rules from the Mortgage Income Rulebook (Dec 6, 2026), section 10 test scenarios
REV = "INCOMPLETE_REQUEST_DOCS"
employed_case("X17", "fannie_overtime_declining_review", FN, "A", base=2500.0, target=34.0,
              overtime=300.0, overtime_ytd=3300.0, box14_ot=7800.0,
              expect={"outcome": REV, "reason_code": "REVIEW_DECLINING_VARIABLE_INCOME"},
              note="Rulebook test 3. Overtime is $300/month this year against $650/month last year (54% lower). "
                   "Stabilization is an underwriter's call (FNMA-ADDON-001), so the file goes to review.")
employed_case("X18", "fannie_ytd_base_below_rate_review", FN, "A", base=2600.0, target=30.0, ytd_factor=0.6,
              expect={"outcome": REV, "reason_code": "REVIEW_YTD_BASE_INCONSISTENT"},
              note="Rulebook test 6. YTD base is 60% of the stated rate x months worked. FNMA-FIX-001 requires consistency.")
employed_case("X19", "paystub_name_not_a_borrower_review", FN, "B", base=2400.0, target=30.0, stub_employee="Jordan P. Ellis",
              expect={"outcome": REV, "reason_code": "REVIEW_BORROWER_IDENTITY_MISMATCH"},
              note="Rulebook section 6: the paystub is in a name that is not a borrower on the application.")
employed_case("X20", "biweekly_stubs_21_days_apart_review", FN, "A", base=2600.0, target=30.0, prior_stub_days=21,
              expect={"outcome": REV, "reason_code": "REVIEW_PAY_FREQUENCY_CONFLICT"},
              note="Rulebook section 6: two BIWEEKLY stubs 21 days apart do not fit the printed frequency.")
employed_case("X21", "w2_vs_irs_transcript_mismatch_review", FN, "D", base=2700.0, target=30.0,
              transcript_wages=round(2700.0 * 26 * 0.97 + 9500.0, 2),
              expect={"outcome": REV, "reason_code": "REVIEW_W2_TRANSCRIPT_MISMATCH"},
              note="Rulebook test 14. Single filer; the 2025 transcript shows $9,500 more wages than the W-2.")
employed_case("X23", "unsupported_income_type_review", FN, "B", base=2400.0, target=30.0, status="MILITARY",
              expect={"outcome": REV, "reason_code": "REVIEW_UNSUPPORTED_INCOME_TYPE"},
              note="Rulebook test 17. Military income is outside the MVP scope and is not calculated automatically.")
employed_case("X24", "two_biweekly_stubs_and_matching_transcript_qualify", FN, "A", base=2600.0, target=33.0, prior_stub_days=14,
              transcript_wages=round(2600.0 * 26 * 0.97, 2),
              note="Control case for the new checks: consecutive biweekly stubs 14 days apart, YTD consistent, "
                   "transcript equals the W-2, names match. Same answer as X07.")

# ------------------------------------------------------------------ Self-employed
def self_employed_case(case_id, title, years: dict[int, float], target, note, expect=None):
    stems = ["A01_202609", "A01_202610"]
    name = holder(stems[-1])
    docs = []
    for i, (year, sc) in enumerate(sorted(years.items()), 1):
        p_ = os.path.join(DOCS, f"{case_id}_transcript_{year}.pdf")
        transcript(p_, year=year, taxpayer=name, ssn4="5" + case_id[1:].rjust(3, "0"), wages=0.0, schedule_c=sc)
        docs.append(doc(f"DOC-{i:02d}", "TAX_TRANSCRIPT", p_))
    for j, s in enumerate(stems, len(docs) + 1):
        docs.append(doc(f"DOC-{j:02d}", "BANK_STATEMENT", os.path.join(ST, f"{s}_digital.pdf")))
    recent = [years[y] for y in sorted(years, reverse=True)[:2]]
    income = sum(recent) / len(recent) / 12 if len(recent) == 2 else 0.0
    assets = ending_assets(stems[-1])
    ctc = round(assets * 0.5, 2)
    piti = piti_for(target, income, 385.0) if income else 1800.0
    pkg = package(case_id, FN, name, "SELF_EMPLOYED", docs, piti=piti, cash_to_close=ctc, tradelines=AUTO)
    exp = expect or {"outcome": "QUALIFIED", "reason_code": "PASS_STRAIGHT_THROUGH",
                     "gross_monthly_qualifying_income": round(income, 2), "verified_liquid_assets": round(assets, 2),
                     "required_cash_to_close": ctc, "dti_percent": dti(385.0, piti, income)}
    exp["notes"] = note
    add(case_id, title, pkg, exp)


self_employed_case("X13", "self_employed_rising_schedule_c_averaged", {2024: 84000.0, 2025: 96000.0}, 34.0,
                   "Schedule C rose from $84,000 to $96,000, so the two years are averaged: $7,500 a month.")
self_employed_case("X14", "self_employed_declining_schedule_c_review", {2024: 96000.0, 2025: 72000.0}, 30.0,
                   "Schedule C fell 25%. Rulebook 3.6: no automatic averaging; route for a written cash-flow analysis.",
                   expect={"outcome": "INCOMPLETE_REQUEST_DOCS", "reason_code": "REVIEW_DECLINING_SELF_EMPLOYMENT_INCOME"})
self_employed_case("X15", "self_employed_one_year_only", {2025: 90000.0}, 30.0,
                   "Only one year of Schedule C. Fannie B3-3.5-01 expects two years; ask for the missing year.",
                   expect={"outcome": "INCOMPLETE_REQUEST_DOCS", "reason_code": "ERR_INSUFFICIENT_DOCUMENTATION"})

self_employed_case("X22", "self_employed_business_loss_review", {2024: 42000.0, 2025: -12000.0}, 30.0,
                   "Rulebook test 13. 2025 Schedule C is a $12,000 loss. Losses need an underwriter's cash-flow analysis.",
                   expect={"outcome": "INCOMPLETE_REQUEST_DOCS", "reason_code": "REVIEW_SELF_EMPLOYMENT_LOSS"})

# X16: a business account (layout C) is not borrower income on a conventional loan.
stems = ["C01_202609", "C01_202610"]
pkg = package("X16", FN, "Taylor Brooks", "EMPLOYED",
              [doc(f"DOC-{i:02d}", "BANK_STATEMENT", os.path.join(ST, f"{s}_digital.pdf")) for i, s in enumerate(stems, 1)],
              piti=1500.0, cash_to_close=2000.0)
add("X16", "business_statements_only_not_income", pkg,
    {"outcome": "INCOMPLETE_REQUEST_DOCS", "reason_code": "ERR_INSUFFICIENT_DOCUMENTATION",
     "notes": "Only business-account statements in another name. No paystub or W-2, so conventional income cannot be documented; "
              "card settlements are business receipts, never borrower income (rulebook table 2)."})

for name, pkg in cases.items():
    json.dump(pkg, open(os.path.join(PKGS, f"{name}.json"), "w"), indent=2)
json.dump(expected, open(os.path.join(ROOT, "ground_truth", "extended_outcomes.json"), "w"), indent=2)
print(f"wrote {len(cases)} packages to {rel(PKGS)} and ground_truth/extended_outcomes.json")
