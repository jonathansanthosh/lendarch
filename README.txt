LendArch underwriting desk
============================
The React application lives in this directory. Install dependencies and start it with `npm install` then `npm run dev`. The desk is http://localhost:3000. `npm run suite` checks the 12 official packages. The first run that reads a Tier 2 page downloads the pinned Qwen2.5-3B document model into `models/` (about 2.1 GB) and uses it on every later run of this directory. What the application enforces, and the TC02 correction, is written in docs/POST_IMPLEMENTATION.md.

LendArch End-to-End Test Suite v3 (Official Raw Vendor Schemas + 12 Scenarios)
=============================================================================
All Tier 1 JSON feeds now conform to official vendor API response schemas:
- tier1_feeds/plaid_asset_report_TC01.json          : Official Plaid /asset_report/get raw schema (report.items[].accounts[].balances, historical_balances, transactions, audit_copy_token).
- tier1_feeds/plaid_payroll_income_TC01.json        : Official Plaid /credit/payroll_income/get raw schema (items[].payroll_income[].pay_stubs & w2s).
- tier1_feeds/equifax_twn_voe_APP01_20261203.json   : Official Equifax The Work Number nested consumers[].employments[] schema with gseValidation flags.
- tier1_feeds/halcyon_irs_transcript_APP01_20261203.json : Official Halcyon / IRS IVES Direct 1040 & W-2 wage transcript JSON schema.


Covers 100% of REQ-1.1 through REQ-5.4 (Pass, Recoverable Hold, and Terminal Rejection):

- TC01_tier1_happy_path.json                     : Tier 1 Plaid feed straight-through pass (QUALIFIED).
- TC02_clean_6mo_bank_statement_wow_path.json    : 6-month bank statement deposit clustering & transfer exclusion. Assets qualify, but observed payroll deposits average $5,780/mo and DTI is 49.63% (REJECTED, over the 43% Non-QM cap).
- TC03_low_dpi_credit_union_photo_gate.json      : Blurry iPhone photo OCR confidence halt (INCOMPLETE_REQUEST_DOCS).
- TC04_incomplete_2_of_6_months_gate.json        : Short lookback window (2 of 6 months provided) (INCOMPLETE_REQUEST_DOCS).
- TC05_one_time_bonus_spike_normalization.json   : $4k base -> $7k spike normalized back to $4k (REJECTED - DTI 61.59%).
- TC06_multi_year_seasonal_income_validation.json: $100k base + $25k Dec seasonal validated across 2 yrs W-2/1040 (QUALIFIED).
- TC07_non_borrowing_spouse_exclusion.json       : Non-borrowing spouse $450/mo debt excluded (QUALIFIED - DTI 37.00%).
- TC08_tampered_ledger_and_paystub_rejection.json: Math mismatch (+$40k fake balance) & paystub-vs-ACH mismatch (REJECTED).
- TC09_non_contiguous_date_gap.json              : Missing July 2026 statement in May-Oct sequence (INCOMPLETE_REQUEST_DOCS).
- TC10_unverified_1yr_seasonal_income.json       : 1st-year-only seasonal W-2 excluded per 2-yr Fannie Mae B3-3.3-08 rule (REJECTED).
- TC11_asset_shortfall_cash_to_close.json        : DTI passes (28.47%) but verified assets ($132.5k) < cash-to-close ($191.5k) (REJECTED).
- TC12_undisclosed_recurring_debt_detection.json : Detects recurring $410/mo auto debit omitted from credit report (QUALIFIED - DTI 39.70%).
