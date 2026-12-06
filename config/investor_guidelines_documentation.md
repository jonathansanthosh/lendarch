# LendArch Internal Rule Configuration: `investor_guidelines.json`

The stored field names are `investor_name`, `selling_guide_ref`, `required_paystub_days`, `required_w2_years`, `required_bank_statement_months`, `seasonal_income_min_years`, `max_dti_percent`, and `gse_relief_program`. The engine and `schemas/investor_guidelines.schema.json` use those names. See `docs/schemas/investor_guidelines.md`. The template further down in this file that mentions `description` and `gse_rep_warrant_relief_available` is not the stored shape.

## 1. What Is This File and Why Does It Exist?
In the mortgage industry, lenders rarely hold onto the loans they originate—they package and sell them to secondary-market institutional investors like **Fannie Mae**, **Freddie Mac**, or private **Non-QM** investors. Every investor publishes strict rules for each specific loan product (for example, how many months of bank statements are required, or the maximum allowed Debt-to-Income ratio).

Instead of trusting the upstream Point-of-Sale (POS) system to send these rules, **LendArch stores the rulebook internally** in `config/investor_guidelines.json`. When a loan package arrives, LendArch combines `target_investor` and `product_code` (e.g., `"FANNIE_MAE:CONV_30YR_FIXED"`) to look up the exact rules it must enforce before calculating income or approving the borrower.

---

## 2. Self-Documenting Schema Template

```json
{
  "<INVESTOR>:<PRODUCT_CODE>": {
    "description": "string | Plain-English name of the mortgage product and investor program",
    "required_paystub_days": "integer | Minimum days of consecutive pay-stub history required (0 if pay stubs are not required for this product)",
    "required_w2_years": "integer | Minimum consecutive tax years of W-2s or tax transcripts required (0 if not required)",
    "required_bank_statement_months": "integer | Minimum contiguous months of bank statements required (e.g., 2 for standard conventional loans, 6 for bank-statement loans)",
    "seasonal_income_min_years": "integer | Minimum consecutive years of historical proof required to count seasonal earnings (typically 2 years)",
    "max_dti_percent": "float | Maximum allowable post-transaction Debt-to-Income (DTI) percentage (e.g., 40.0 means 40%)",
    "gse_rep_warrant_relief_available": "boolean | True if verifying income/assets via Tier 1 digital feeds grants Representation & Warranty relief (Day 1 Certainty / AIM)",
    "gse_relief_program_name": "string or null | Official investor validation program name (e.g., 'Fannie Mae DU Day 1 Certainty', 'Freddie Mac LPA AIM', or null for Non-QM)"
  }
}
```

---

## 3. Field-by-Field Breakdown

| Field Name | Data Type | Plain-English Meaning & How LendArch Uses It |
| :--- | :--- | :--- |
| **`<INVESTOR>:<PRODUCT_CODE>`** | `string` (Key) | Composite lookup key built from the incoming loan package (`package_metadata.target_investor + ":" + package_metadata.product_code`). If a key is missing, LendArch rejects the package due to an unsupported product. |
| **`description`** | `string` | Human-readable label printed on the final Underwriting Audit Worksheet so anyone reading the output knows which rulebook was applied. |
| **`required_paystub_days`** | `integer` | Lookback freshness window for pay stubs (e.g., `30` means pay stubs covering the most recent 30 days must be present unless satisfied by a Tier 1 digital payroll/VOE feed). |
| **`required_w2_years`** | `integer` | Number of consecutive prior tax years of W-2s or IRS transcripts needed to verify employment stability (e.g., `2` means both 2024 and 2025 are required). |
| **`required_bank_statement_months`** | `integer` | Number of consecutive, unbroken monthly bank statements needed. If a borrower submits 2 months when `6` are required, LendArch immediately halts and emits `INCOMPLETE_REQUEST_DOCS`. |
| **`seasonal_income_min_years`** | `integer` | Controls whether seasonal earnings (like a recurring December bonus) can be added to base salary. If `2`, LendArch checks for at least 2 consecutive years of that seasonal income; if only 1 year exists, the seasonal income is excluded. |
| **`max_dti_percent`** | `float` | The hard affordability ceiling. After computing `DTI = (Monthly Credit Debts + Proposed PITI) / Gross Monthly Qualifying Income`, LendArch compares the result against this ceiling. Exceeding it triggers `REJECTED` (`FAIL_DTI_EXCEEDED`). |
| **`gse_rep_warrant_relief_available`** | `boolean` | Indicates whether the investor waives buyback liability on income/asset calculations when verified through an approved Tier 1 digital API vendor instead of uploaded PDFs. |
| **`gse_relief_program_name`** | `string` / `null` | Exact compliance tag recorded on the audit trail when Tier 1 relief applies (`null` for private Non-QM loans). |

---

## 4. Populated Example (`config/investor_guidelines.json`)

```json
{
  "FANNIE_MAE:CONV_30YR_FIXED": {
    "description": "Fannie Mae Conventional 30-Year Fixed (Selling Guide B3-3 / SEL-2026-02)",
    "required_paystub_days": 30,
    "required_w2_years": 2,
    "required_bank_statement_months": 2,
    "seasonal_income_min_years": 2,
    "max_dti_percent": 40.0,
    "gse_rep_warrant_relief_available": true,
    "gse_relief_program_name": "Fannie Mae DU Day 1 Certainty"
  },
  "FREDDIE_MAC:CONV_30YR_FIXED": {
    "description": "Freddie Mac Conventional 30-Year Fixed (Series 5300 / Bulletin 2026-07)",
    "required_paystub_days": 30,
    "required_w2_years": 2,
    "required_bank_statement_months": 2,
    "seasonal_income_min_years": 2,
    "max_dti_percent": 40.0,
    "gse_rep_warrant_relief_available": true,
    "gse_relief_program_name": "Freddie Mac LPA AIM"
  },
  "NON_QM:BANK_STMT_6MO_ALT": {
    "description": "Non-QM 6-Month Bank Statement Alternative Income Program",
    "required_paystub_days": 0,
    "required_w2_years": 0,
    "required_bank_statement_months": 6,
    "seasonal_income_min_years": 2,
    "max_dti_percent": 43.0,
    "gse_rep_warrant_relief_available": false,
    "gse_relief_program_name": null
  }
}
```