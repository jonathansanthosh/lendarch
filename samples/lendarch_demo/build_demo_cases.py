"""Demo loans built around the bank statements LendArch shared.

    python samples/lendarch_demo/build_demo_cases.py

The bank statements are the LendArch sample files, unchanged:
  samples/synthetic_statements/  (A01, B01, D01: two months each, digital and scanned)
  samples/ocr_training_pack/PDFs/01_us_checking_standard.pdf

A loan also needs a paystub and W-2s, which the samples do not include. This
script makes those to match each statement: same employer as the payroll
deposits, and a net pay equal to the last payroll deposit. They are marked
SAMPLE - SYNTHETIC DATA.

Expected results are computed here from LendArch's answer keys (*_truth.json,
Ground_Truth/*.json) and the written rules, not from running our engine.

Outputs: loan_packages_lendarch/L*.json and ground_truth/lendarch_outcomes.json
"""

from __future__ import annotations

import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "samples", "generator"))
from make_income_docs import paystub, w2  # noqa: E402

ST = os.path.join(ROOT, "samples", "synthetic_statements")
PACK = os.path.join(ROOT, "samples", "ocr_training_pack")
DOCS = os.path.join(ROOT, "samples", "lendarch_demo", "income_docs")
OUT = os.path.join(ROOT, "loan_packages_lendarch")
GUIDE = json.load(open(os.path.join(ROOT, "config", "investor_guidelines.json")))
os.makedirs(DOCS, exist_ok=True)
os.makedirs(OUT, exist_ok=True)
FN = "FANNIE_MAE:CONV_30YR_FIXED"
AUTO = [{"tradeline_id": "TRD-01", "creditor": "Lakeside Auto Finance", "account_type": "AUTO_INSTALLMENT",
         "unpaid_balance": 9800.0, "monthly_payment": 385.0, "applicant_id": "APP-01"}]


def num(x) -> float:
    return round(float(str(x).replace(",", "").replace("$", "")), 2)


def rel(p: str) -> str:
    return os.path.relpath(p, ROOT).replace(os.sep, "/")


def truth(stem: str) -> dict:
    return json.load(open(os.path.join(ST, f"{stem}_truth.json")))


def doc(i: int, label: str, path: str) -> dict:
    return {"doc_id": f"DOC-{i:02d}", "applicant_id": "APP-01", "pos_upload_label": label,
            "mime_type": "application/pdf", "file_ref": rel(path)}


cases: dict[str, dict] = {}
expected: dict[str, dict] = {}


def employed_loan(case_id: str, title: str, *, name: str, employer: str, last_net: float, statements: list[str],
                  assets: float, base: float, stated: float, target_dti: float, cash_to_close: float,
                  stub_date: str, submitted: str, note: str, expect: dict | None = None,
                  purpose: str = "REFINANCE", tradelines: list | None = None) -> None:
    ssn4 = "7" + case_id[1:].rjust(3, "0")
    ein = f"7{int(case_id[1:]) % 10}-44{int(case_id[1:]):05d}"
    stub = os.path.join(DOCS, f"{case_id}_paystub_{stub_date}.pdf")
    paystub(stub, employer=employer, ein=ein, employee=name, ssn4=ssn4, pay_date=stub_date,
            period=(stub_date[:8] + "01", stub_date), frequency="BIWEEKLY", base=base,
            base_ytd=round(base * 2.1667 * int(stub_date[5:7]), 2), net=last_net)
    docs = [doc(1, "PAYSTUB", stub)]
    for i, year in enumerate((int(stub_date[:4]) - 2, int(stub_date[:4]) - 1), 2):
        p = os.path.join(DOCS, f"{case_id}_w2_{year}.pdf")
        w2(p, year=year, ein=ein, employer=employer, employee=name, ssn4=ssn4, wages=round(base * 26 * 0.98, 2))
        docs.append(doc(i, "W2", p))
    for j, s in enumerate(statements, len(docs) + 1):
        docs.append(doc(j, "BANK_STATEMENT", s))
    income = base * 26 / 12
    lines = tradelines if tradelines is not None else AUTO
    other = sum(t["monthly_payment"] for t in lines if "MORTGAGE" not in t["account_type"])
    piti = round(target_dti / 100 * income - other, 2)
    if purpose == "REFINANCE":
        # Rate-and-term refinance of the home whose mortgage shows in the statements.
        closing = cash_to_close
        price, loan = 340000.0, 255000.0
    else:
        closing = 3000.0
        price = 300000.0
        loan = round(price - (cash_to_close - closing), 2)
    pkg = {
        "package_metadata": {"loan_id": f"LN-{case_id}", "source_system": "ICE_Encompass", "submission_timestamp": submitted,
                             "lender_id": "LEND-DEMO", "target_investor": "FANNIE_MAE", "product_code": "CONV_30YR_FIXED"},
        "loan_terms": {"loan_purpose": purpose, "loan_amount": loan, "property_purchase_price": price,
                       "estimated_closing_costs": closing, "proposed_monthly_payment_piti": {"total_piti": piti}},
        "applicants": [{"applicant_id": "APP-01", "role": "PRIMARY_BORROWER", "full_name": name,
                        "stated_employment_status": "EMPLOYED", "on_property_title": True,
                        "pos_stated_monthly_income": stated, "pos_stated_liquid_assets": assets}],
        "credit_bureau_liabilities": {"bureau_source": "Synthetic", "tradelines": lines},
        "verification_evidence": {"tier_1_digital_feeds": [], "tier_2_uploaded_documents": docs},
    }
    dti = round((other + piti) / income * 100 + 1e-9, 2)
    if expect is None:
        cap = GUIDE[FN]["max_dti_percent"]
        if dti > cap:
            expect = {"outcome": "REJECTED", "reason_code": "FAIL_DTI_EXCEEDED"}
        elif assets < cash_to_close:
            expect = {"outcome": "REJECTED", "reason_code": "FAIL_INSUFFICIENT_ASSETS_CASH_TO_CLOSE",
                      "asset_shortfall_amount": round(cash_to_close - assets, 2)}
        else:
            expect = {"outcome": "QUALIFIED", "reason_code": "PASS_STRAIGHT_THROUGH"}
        expect.update({"gross_monthly_qualifying_income": round(income, 2), "verified_liquid_assets": round(assets, 2),
                       "required_cash_to_close": cash_to_close, "dti_percent": dti})
    expect["notes"] = note
    name_key = f"{case_id}_{title}"
    cases[name_key] = pkg
    expected[name_key] = expect


def mortgage_line(stem: str, creditor: str) -> list:
    amt = [abs(num(t["amount"])) for t in truth(stem)["transactions"] if t["category"] == "mortgage"][0]
    return AUTO + [{"tradeline_id": "TRD-02", "creditor": creditor, "account_type": "MORTGAGE",
                    "unpaid_balance": 255000.0, "monthly_payment": amt, "applicant_id": "APP-01"}]


def employer_from(stem: str) -> str:
    for t in truth(stem)["transactions"]:
        if t["category"] == "payroll":
            return re.match(r"ACH CREDIT (.+?) PAYROLL", t["description"])[1].title()
    raise ValueError(stem)


def last_payroll(stem: str) -> float:
    return num([t for t in truth(stem)["transactions"] if t["category"] == "payroll"][-1]["amount"])


# The A01, B01 and D01 borrowers already pay a mortgage (it shows in their statements),
# so their demo loans are refinances of that home, the case Karthik raised in the kickoff.

# L01 Chris Curtis: income is fine, savings are not.
employed_loan("L01", "chris_curtis_northwind_cash_short", name="Chris Curtis", employer=employer_from("A01_202610"),
              last_net=last_payroll("A01_202610"), assets=num(truth("A01_202610")["closing_balance"]),
              statements=[os.path.join(ST, "A01_202609_digital.pdf"), os.path.join(ST, "A01_202610_digital.pdf")],
              base=2760.0, stated=7500.0, target_dti=34.0, cash_to_close=4500.0, stub_date="2026-10-23",
              submitted="2026-11-05T15:00:00Z", tradelines=mortgage_line("A01_202610", "Lakeshore Home Loan Svcg"),
              note="LendArch sample A01 (Northwind). Refinance: the current $2,262.85 mortgage is replaced, so DTI is 34%. Income $5,980/month verified (stated $7,500). "
                   "But checking ends at $2,631.94, short of the $4,500 closing costs.")

# L02 Amber Garrison: credit union with savings + checking in one statement; qualifies.
b = truth("B01_202610")["extra"]
employed_loan("L02", "amber_garrison_credit_union_qualifies", name="Amber Garrison", employer=employer_from("B01_202610"),
              last_net=last_payroll("B01_202610"), assets=num(b["checking_close"]) + num(b["savings_close"]),
              statements=[os.path.join(ST, "B01_202609_digital.pdf"), os.path.join(ST, "B01_202610_digital.pdf")],
              base=3600.0, stated=7800.0, target_dti=33.0, cash_to_close=4500.0, stub_date="2026-10-18",
              submitted="2026-11-05T15:00:00Z", tradelines=mortgage_line("B01_202610", "Granite Peak Mortgage"),
              note="LendArch sample B01 (Cedar Ridge CU): savings and checking in one statement. Both balances count ($18,593.49).")

# L03 Justin McCormick: legacy statement layout; DTI over the Fannie cap in the guideline file.
employed_loan("L03", "justin_mccormick_pinecrest_dti_over", name="Justin Mccormick", employer=employer_from("D01_202611"),
              last_net=last_payroll("D01_202611"), assets=num(truth("D01_202611")["closing_balance"]),
              statements=[os.path.join(ST, "D01_202610_digital.pdf"), os.path.join(ST, "D01_202611_digital.pdf")],
              base=4400.0, stated=9800.0, target_dti=44.5, cash_to_close=4500.0, stub_date="2026-11-03",
              submitted="2026-11-12T15:00:00Z", tradelines=mortgage_line("D01_202611", "Lakeshore Home Loan Svcg"),
              note="LendArch sample D01 (Pinecrest, legacy mainframe layout, trailing-minus amounts). DTI 44.5% is over 40%.")

# L04 Chris Curtis again, but the borrower uploaded the scanned copies.
employed_loan("L04", "chris_curtis_scanned_copies_held", name="Chris Curtis", employer=employer_from("A01_202610"),
              last_net=last_payroll("A01_202610"), assets=num(truth("A01_202610")["closing_balance"]),
              statements=[os.path.join(ST, "A01_202609_scanned.pdf"), os.path.join(ST, "A01_202610_scanned.pdf")],
              base=2760.0, stated=7500.0, target_dti=34.0, cash_to_close=2000.0, stub_date="2026-10-23",
              submitted="2026-11-05T15:00:00Z", tradelines=mortgage_line("A01_202610", "Lakeshore Home Loan Svcg"),
              note="Same borrower as L01 with LendArch's scanned copies. Compared with the answer key, OCR misses rows on the September scan, "
                   "so the right behaviour is to ask for a clearer copy, not to calculate.",
              expect={"outcome": "INCOMPLETE_REQUEST_DOCS", "reason_code": "ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED"})

# L05 Jordan Taylor (training pack 01): one month of statements where the program needs two.
employed_loan("L05", "jordan_taylor_one_month_statement", name="Jordan Taylor", employer="Acme Analytics",
              last_net=3200.0, assets=7226.39, statements=[os.path.join(PACK, "PDFs", "01_us_checking_standard.pdf")],
              base=4200.0, stated=9000.0, target_dti=30.0, cash_to_close=5000.0, stub_date="2026-01-15",
              submitted="2026-02-05T15:00:00Z", purpose="PURCHASE",
              tradelines=[{"tradeline_id": "TRD-01", "creditor": "Northstar Auto Finance", "account_type": "AUTO_INSTALLMENT",
                           "unpaid_balance": 12400.0, "monthly_payment": 425.0, "applicant_id": "APP-01"}],
              note="LendArch training pack 01 (Cedar Valley Bank, January 2026). Fannie needs two months of statements; one is on file.",
              expect={"outcome": "INCOMPLETE_REQUEST_DOCS", "reason_code": "ERR_INSUFFICIENT_DOCUMENTATION"})

# L06 Amber Garrison again, but the paystub's net pay does not land in her account.
employed_loan("L06", "amber_garrison_pay_not_in_deposits_review", name="Amber Garrison", employer=employer_from("B01_202610"),
              last_net=3120.40, assets=num(b["checking_close"]) + num(b["savings_close"]),
              statements=[os.path.join(ST, "B01_202609_digital.pdf"), os.path.join(ST, "B01_202610_digital.pdf")],
              base=3600.0, stated=7800.0, target_dti=33.0, cash_to_close=4500.0, stub_date="2026-10-18",
              submitted="2026-11-05T15:00:00Z", tradelines=mortgage_line("B01_202610", "Granite Peak Mortgage"),
              note="Same file as L02, but the paystub says net pay $3,120.40 and no deposit of that amount exists. "
                   "Rulebook table 13: a person reconciles it (split deposit, second account, timing). The system does not guess.",
              expect={"outcome": "INCOMPLETE_REQUEST_DOCS", "reason_code": "REVIEW_PAYSTUB_DEPOSIT_MISMATCH"})

for name, pkg in cases.items():
    json.dump(pkg, open(os.path.join(OUT, f"{name}.json"), "w"), indent=2)
json.dump(expected, open(os.path.join(ROOT, "ground_truth", "lendarch_outcomes.json"), "w"), indent=2)
print(f"wrote {len(cases)} demo loans to {rel(OUT)}")
