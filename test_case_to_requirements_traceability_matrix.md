# LendArch Test Case to Requirements Traceability Matrix

## 1. Overview
This document maps each of the 12 test packages (`TC01`–`TC12`) in `loan_packages/` directly to the functional and integrity requirements (`REQ-1.1` through `REQ-5.4`) defined in `Context+Requirements for LendArch.docx`. It serves as a quick reference so any developer, tester, or reviewer can immediately see **what each test case verifies**, **which files it exercises**, and **what outcome proves the requirement passed**.

---

## 2. Test Case -> Requirements Mapping (`TC01` – `TC12`)

| Test Case ID & File | Scenario Summary | Primary Requirements Verified | Supporting / Cross-Cutting Requirements | Expected Autonomous Outcome & Pass Criteria |
| :--- | :--- | :--- | :--- | :--- |
| **`TC01`**<br>`TC01_tier1_happy_path.json` | **Tier 1 Digital Feeds Happy Path**<br>Ingests raw Plaid `/asset_report/get` + `/credit/payroll_income/get` JSONs with zero Tier 2 uploads. | **REQ-1.1** (Mixed-format intake)<br>**REQ-1.2** (Tier 1 connectors)<br>**REQ-3.1** (Tier 1 extraction & GSE relief)<br>**REQ-4.1** (Checking + Brokerage asset sum) | **REQ-2.1** (Investor rule lookup)<br>**REQ-3.6** (Monthly pay, since this feed is monthly)<br>**REQ-4.3** (DTI calculation)<br>**REQ-4.4** (Threshold gate)<br>**REQ-5.4** (Audit output) | **`QUALIFIED`**<br>Income: `$11,200.00/mo` (Claire Bennett, monthly regular pay)<br>Assets: `$132,500.00` (checking $34,500 + brokerage $98,000)<br>DTI: `27.57%` (`<= 40.0%`)<br>Tags Fannie Mae Day 1 Certainty eligible. |
| **`TC02`**<br>`TC02_clean_6mo_bank_statement_wow_path.json` | **6-Month Bank Statement Path**<br>Borrower declined bank OAuth; uploads 6 consecutive checking PDFs + 1 savings PDF. | **REQ-1.3** (Tier 2 bank PDF parsing)<br>**REQ-3.2** (Autonomous deposit clustering)<br>**REQ-3.3** (Non-income inflow exclusion)<br>**REQ-4.1** (Checking + Savings segregation)<br>**REQ-4.4** (DTI ceiling) | **REQ-2.1**, **REQ-2.2** (6-mo contiguous check)<br>**REQ-4.3**, **REQ-5.1**, **REQ-5.4** | **`REJECTED`** (`FAIL_DTI_EXCEEDED`)<br>Twelve `$2,890` payroll deposits over May–Oct average `$5,780.00/mo` after the `$1,000` internal transfer and `$350` Zelle credit are removed. Assets are `$145,395.00` and cover cash to close, but DTI is `49.63%`, over the Non-QM `43%` cap. |
| **`TC03`**<br>`TC03_low_dpi_credit_union_photo_gate.json` | **Low-DPI Credit Union Mobile Photo Gate**<br>Loan officer uploads a blurry, rotated iPhone JPEG of a local credit union statement. | **REQ-1.4** (OCR confidence & legibility gate)<br>**REQ-2.3** (Hard stop on unreadable inputs) | **REQ-1.1**, **REQ-1.3** (Image intake)<br>**REQ-5.3** (Bounded execution)<br>**REQ-5.4** (Structured hold output) | **`INCOMPLETE_REQUEST_DOCS`**<br>Halts math immediately when OCR confidence on balance/account digits falls below threshold; requests legible scan/PDF. |
| **`TC04`**<br>`TC04_incomplete_2_of_6_months_gate.json` | **Incomplete History ("No Guessing" Gate)**<br>Submits only 2 months of checking statements for `NON_QM:BANK_STMT_6MO_ALT` (requires 6). | **REQ-2.1** (Product rule lookup)<br>**REQ-2.2** (Lookback window check)<br>**REQ-2.3** (Hard stop & missing-info request) | **REQ-1.1**, **REQ-1.3**, **REQ-5.4** | **`INCOMPLETE_REQUEST_DOCS`**<br>Refuses to extrapolate from 2 months; outputs itemized missing-document request for the 4 missing months. |
| **`TC05`**<br>`TC05_one_time_bonus_spike_normalization.json` | **One-Time Bonus/Overtime Spike Normalization**<br>Pay stubs show `$4,000/mo` base inflated to `$7,000/mo` via a one-time spot bonus/OT. | **REQ-1.3** (Pay stub PDF parsing)<br>**REQ-3.4** (One-time spike removal)<br>**REQ-4.4** (DTI ceiling rejection) | **REQ-2.1**, **REQ-3.1**, **REQ-3.6**, **REQ-4.3**, **REQ-5.4** | **`REJECTED`** (`FAIL_DTI_EXCEEDED`)<br>Strips the `$3,000` one-time spike, normalizes income to `$4,000.00/mo` baseline, and rejects at `61.59%` DTI (`> 40.0%`). |
| **`TC06`**<br>`TC06_multi_year_seasonal_income_validation.json` | **Multi-Year Seasonal Income Validation**<br>`$100,000` base income + `$25,000` recurring December seasonal earnings verified across 2024 & 2025 W-2s and Halcyon IRS transcripts. | **REQ-1.2** (Equifax TWN + Halcyon IRS)<br>**REQ-1.3** (W-2 & IRS transcript PDFs)<br>**REQ-3.5** (Multi-year seasonal validation) | **REQ-2.1**, **REQ-2.2**, **REQ-3.1**, **REQ-3.6**, **REQ-4.1**, **REQ-4.3**, **REQ-4.4**, **REQ-5.4** | **`QUALIFIED`**<br>Confirms `>= 2` consecutive years of `$25,000` December seasonal earnings, adding `$2,083.33/mo` to `$8,333.33/mo` base = `$10,416.67/mo` (`35.38%` DTI). |
| **`TC07`**<br>`TC07_non_borrowing_spouse_exclusion.json` | **Non-Borrowing Spouse Isolation**<br>`APP-02` is listed on property title as `NON_BORROWING_SPOUSE` and carries a `$450/mo` credit card debt. | **REQ-1.5** (Non-borrowing spouse isolation)<br>**REQ-4.2** (Liability filtering by borrower role) | **REQ-2.1**, **REQ-3.1**, **REQ-4.3**, **REQ-4.4**, **REQ-5.4** | **`QUALIFIED`**<br>Excludes `APP-02`'s `$450/mo` tradeline from DTI numerator, keeping DTI at `37.00%` (`<= 40.0%`) instead of `42.40%`. |
| **`TC08`**<br>`TC08_tampered_ledger_and_paystub_rejection.json` | **Ledger Math Mismatch & Document Tamper Rejection**<br>Statement ending balance is inflated by `+$40,000` (`Beginning + Credits - Debits != Ending`), and pay stub net pay (`$6,500`) mismatches ACH deposit (`$2,890`). | **REQ-5.1** (Deterministic ledger math check)<br>**REQ-5.2** (Cross-document net-pay vs. ACH tamper rejection) | **REQ-1.3**, **REQ-5.3**, **REQ-5.4** | **`REJECTED`** (`ERR_LEDGER_MATH_MISMATCH` / `ERR_PAYSTUB_ACH_DEPOSIT_MISMATCH`)<br>Immediately fails package due to `>= $0.01` ledger discrepancy and pay-stub forgery. |
| **`TC09`**<br>`TC09_non_contiguous_date_gap.json` | **Non-Contiguous Statement Date Gap**<br>Submits May, June, August, September, and October 2026 checking PDFs (July 2026 missing in the middle). | **REQ-2.2** (Contiguous date-range verification)<br>**REQ-2.3** (Hard stop & missing-window alert) | **REQ-1.3**, **REQ-2.1**, **REQ-5.4** | **`INCOMPLETE_REQUEST_DOCS`**<br>Detects missing July 2026 statement in the middle of the sequence and requests the exact missing month. |
| **`TC10`**<br>`TC10_unverified_1yr_seasonal_income.json` | **Unverified Single-Year Seasonal Income Rejection**<br>Borrower submits 2025 seasonal W-2 (`$25,000`) with no 2024 seasonal history. | **REQ-3.5** (Seasonal continuity gate `< 2` years)<br>**REQ-4.4** (DTI rejection without seasonal add-on) | **REQ-1.3**, **REQ-2.1**, **REQ-3.1**, **REQ-4.3**, **REQ-5.4** | **`REJECTED`** (`FAIL_DTI_EXCEEDED`)<br>Excludes single-year seasonal income per Fannie Mae B3-3.3-08; qualifies only on `$8,333.33/mo` base, failing DTI at `44.22%`. |
| **`TC11`**<br>`TC11_asset_shortfall_cash_to_close.json` | **Cash-to-Close Liquid Asset Shortfall**<br>Strong income passes DTI (`28.47%`), but purchase price (`$540,000`) requires `$191,500` cash-to-close vs. `$132,500` verified assets. | **REQ-4.1** (Liquid asset summation)<br>**REQ-4.4** (Cash-to-close sufficiency rejection) | **REQ-1.2**, **REQ-2.1**, **REQ-3.1**, **REQ-4.3**, **REQ-5.4** | **`REJECTED`** (`FAIL_INSUFFICIENT_ASSETS_CASH_TO_CLOSE`)<br>Passes income and DTI checks, but fails deterministically on the `$59,000.00` cash-to-close shortfall. |
| **`TC12`**<br>`TC12_undisclosed_recurring_debt_detection.json` | **Undisclosed Recurring Debt Detection**<br>Credit report lists `tradelines: []`, but checking statements show recurring `-$410.00 TOYOTA FINANCIAL AUTO PMT` debits. | **REQ-4.2** (Bank outflow scan for undisclosed recurring debt)<br>**REQ-4.3** (DTI calculation with discovered debt) | **REQ-1.3**, **REQ-2.1**, **REQ-3.1**, **REQ-4.4**, **REQ-5.4** | **`QUALIFIED`** (with adjusted DTI)<br>Detects recurring `$410.00/mo` auto debit in bank statements, adds it to the DTI numerator, and computes `39.70%` DTI (`<= 40.0%`). |

---

## 3. Reverse Coverage Verification (Requirements -> Test Cases)

Every single requirement in `Context+Requirements for LendArch.docx` is covered by at least one dedicated test case:

* **REQ-1.1 (Mixed-Format Ingestion):** `TC01`, `TC03`, `TC06`, `TC07`, `TC10`, `TC11`, `TC12`
* **REQ-1.2 (Tier 1 Digital Connectors):** `TC01`, `TC03`, `TC06`, `TC07`, `TC10`, `TC11`, `TC12`
* **REQ-1.3 (Tier 2 Uploaded PDFs & Images):** `TC02`, `TC03`, `TC04`, `TC05`, `TC06`, `TC08`, `TC09`, `TC10`, `TC12`
* **REQ-1.4 (OCR Confidence & Legibility Gate):** `TC03`
* **REQ-1.5 (Non-Borrowing Spouse Isolation):** `TC07`
* **REQ-2.1 (Investor & Product Guideline Lookup):** `TC01` through `TC12`
* **REQ-2.2 (Contiguous Date-Range Verification):** `TC02`, `TC04`, `TC09`
* **REQ-2.3 (Hard Stop & Missing-Info Request):** `TC03`, `TC04`, `TC09`
* **REQ-3.1 (Direct Document & Digital Feed Extraction):** `TC01`, `TC05`, `TC06`, `TC07`, `TC10`, `TC11`, `TC12`
* **REQ-3.2 (Bank Statement Deposit Clustering):** `TC02`
* **REQ-3.3 (Non-Income Inflow Exclusion):** `TC02`
* **REQ-3.4 (One-Time Spike vs. Base Pay Normalization):** `TC05`
* **REQ-3.5 (Multi-Year Seasonal Income Validation):** `TC06` (Pass), `TC10` (Fail)
* **REQ-3.6 (Deterministic Pay-Frequency Standardization):** `TC01`, `TC02`, `TC05`, `TC06`, `TC07`, `TC10`, `TC11`, `TC12`
* **REQ-4.1 (Account-Type Segregation & Asset Summation):** `TC01`, `TC02`, `TC11`
* **REQ-4.2 (Liability Aggregation & Undisclosed Debt Check):** `TC07`, `TC12`
* **REQ-4.3 (Deterministic Post-Transaction DTI Calculation):** `TC01`, `TC02`, `TC05`, `TC06`, `TC07`, `TC10`, `TC11`, `TC12`
* **REQ-4.4 (Autonomous Threshold Qualification Gate):** `TC01`, `TC02`, `TC05`, `TC06`, `TC07`, `TC10`, `TC11`, `TC12`
* **REQ-5.1 (Deterministic Ledger Math Reconciliation):** `TC02` (Pass), `TC08` (Fail)
* **REQ-5.2 (Cross-Document Consistency & Tamper Rejection):** `TC08`
* **REQ-5.3 (Bounded Execution & Schema Enforcement):** `TC01` through `TC12`
* **REQ-5.4 (Explainable Underwriting Audit Trail & Output):** `TC01` through `TC12`