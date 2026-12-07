LendArch underwriting desk
============================
Two parts work together:

1. The decision engine and desk (TypeScript, Next.js). Install with `npm install`, start with `npm run dev`, open http://localhost:3000. `npm run suite` runs the 12 official packages.
2. docintel, the document reader (Python, in docintel/). It reads uploaded bank statements, paystubs, W-2s and IRS transcripts with deterministic code: pdfplumber for text-layer PDFs, Tesseract OCR for scans and photos. Every figure carries its page and box, and every statement is self-checked before the engine uses it. Install with `pip install -r requirements.txt` plus the Tesseract program (see requirements.txt).

Accepted file types: PDF (text layer or scanned), Word (.docx), JPEG, PNG, TIFF, iPhone photos (.heic, .heif), and zip files holding any of these. One PDF may hold several documents (a paystub, W-2s and statements); the desk finds and reads each one. Old Word files (.doc) are not read: save them as .docx or PDF. No language model reads any of these files (docs/BUILD_GUIDE.md section 13).

The engine calls docintel for every Tier 2 file. Language models are optional helpers, and both run on your computer: Qwen through Ollama, then the built-in Qwen2.5-3B. No cloud model is used, so borrower data never leaves the machine. Models never decide a loan. They read pages docintel refused (only with LENDARCH_LLM_FALLBACK=1, and every figure must be printed on the page) and write the "Plain-English summary" on each report (every number is checked against the decision). Setup: docs/BUILD_GUIDE.md section 12. Check status on the Settings page. Tests: `npm run test:llm`.

Lenders use the desk: the home page is the loan pipeline, each loan opens a plain-English decision report (printable), and /reader shows any document with the row highlighted. Press "Load 42 sample loans" for a demo. /integration shows a lender system sending a loan and the response it gets.
Tests: `npm run suite` (12 official), `npm run suite:extended` (24 more), `npm run suite:lendarch` (6 loans built on LendArch's sample statements), `npm run suite:all`.
Demo run-sheet: docs/DEMO_SCRIPT.md.
Rulebook mapping: docs/RULEBOOK_COVERAGE.md.

Start here: docs/BUILD_GUIDE.md explains every part, every decision, and the measured results.
Other entry points: /reader on the desk (see what the reader saw, click a row to find it on the page), `python3 -m docintel serve` (HTTP API, docs at /docs), `python3 -m pytest tests -q`, `python3 bench/benchmark.py` (accuracy against labelled statements, see bench/results/summary.md). Sample documents with answer keys are in samples/.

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
