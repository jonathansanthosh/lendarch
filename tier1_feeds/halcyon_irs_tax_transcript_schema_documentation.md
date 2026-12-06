# Tier 1 Vendor Feed Documentation: Halcyon IRS Tax Transcript (IVES / 4506-C)

## 1. What Is This File and Why Does It Exist?
**Halcyon** (alongside providers like Stillwater) integrates directly with the IRS Income Verification Express Service (IVES). After the borrower signs digital Form 4506-C consent, Halcyon pulls official tax return transcripts **straight from the IRS** in structured JSON format.

In mortgage underwriting, direct IRS tax transcripts are the **gold standard for verifying multi-year income**—especially for:
1. **Self-Employed Borrowers:** Validating net business profit/loss (`Schedule C`) directly against IRS filings so borrowers cannot submit altered PDF tax returns.
2. **Multi-Year Seasonal or Secondary Income:** Proving that a secondary seasonal job (such as earning $25,000 every December) appeared consistently on IRS tax returns across at least **two consecutive tax years** (`2024` and `2025`).

---

## 2. Self-Documenting Schema Template

```json
{
  "request_id": "string | Unique Halcyon API request identifier",
  "irs_ives_status": "string (enum) | IRS retrieval status: 'DELIVERED' | 'PENDING' | 'REJECTED_CONSENT'",
  "retrieved_at": "string (ISO-8601) | UTC timestamp when the IRS delivered the transcript",
  "taxpayer": {
    "primary_name": "string | Primary taxpayer's full legal name on the return",
    "spouse_name": "string or null | Joint-filing spouse's name (if Married Filing Jointly)",
    "ssn_last4": "string | Last 4 digits of primary taxpayer's SSN",
    "filing_status": "string (enum) | IRS filing status: 'SINGLE' | 'MARRIED_FILING_JOINTLY' | 'HEAD_OF_HOUSEHOLD'"
  },
  "transcripts": [
    {
      "tax_year": "integer | Four-digit tax year (e.g., 2024, 2025)",
      "form_type": "string | IRS form type (e.g., '1040')",
      "tracking_number": "string | Official IRS IVES transcript tracking number",
      "income_summary": {
        "wages_salaries_tips_line_1z": "float | Form 1040 Line 1z total combined W-2 wages reported to the IRS (USD)",
        "taxable_interest_line_2b": "float | Form 1040 Line 2b taxable interest (USD)",
        "ordinary_dividends_line_3b": "float | Form 1040 Line 3b ordinary dividends (USD)",
        "schedule_c_net_profit_loss": "float | Schedule C net profit or loss for self-employed borrowers (USD)",
        "adjusted_gross_income_line_11": "float | Form 1040 Line 11 Adjusted Gross Income (AGI) (USD)"
      },
      "w2_wage_records": [
        {
          "employer_name": "string | Employer name reported on the IRS Wage & Income transcript",
          "employer_ein": "string | Employer EIN (XX-XXXXXXX)",
          "employee_name": "string | Specific spouse/employee who earned these wages (critical when Married Filing Jointly!)",
          "wages_box_1": "float | Box 1 taxable wages reported to the IRS for this specific job (USD)"
        }
      ]
    }
  ]
}
```

---

## 3. How LendArch Extracts Data From This File

| Target Extraction | Where to Look in JSON | Business Rule Applied |
| :--- | :--- | :--- |
| **Joint Return Attribution** | `transcripts[].w2_wage_records[].employee_name` | **Critical Rule:** If a couple files jointly (`MARRIED_FILING_JOINTLY`) but one spouse is a `NON_BORROWING_SPOUSE`, LendArch uses `w2_wage_records[]` to include **only** the borrowing spouse's W-2s and exclude the non-borrowing spouse's wages! |
| **Multi-Year Seasonal Validation** | `transcripts[].tax_year` & `w2_wage_records[]` | Checks whether a secondary seasonal employer (`employer_ein`) appears in both `2024` and `2025`. If present for `>= 2` years, averages the two years (`(25000 + 25000) / 24 = $2,083.33/mo`) and adds it to base income. |
| **Self-Employed Cash Flow** | `transcripts[].income_summary.schedule_c_net_profit_loss` | Averages 2 years of Schedule C net profit when `stated_employment_status == 'SELF_EMPLOYED'`. |
| **Fraud / Tamper Cross-Check** | `w2_wage_records[].wages_box_1` vs. Uploaded W-2 PDFs | If an uploaded W-2 PDF claims higher wages than the official IRS transcript, LendArch immediately rejects the file (`FAIL_DOCUMENT_TAMPER`). |

---

## 4. Populated Example (`tier1_feeds/halcyon_irs_transcript_APP01_20261203.json`)

```json
{
  "request_id": "hal_ives_20261203_904118",
  "irs_ives_status": "DELIVERED",
  "retrieved_at": "2026-12-03T16:42:05Z",
  "taxpayer": {
    "primary_name": "Marcus A. Holloway",
    "spouse_name": "David R. Holloway",
    "ssn_last4": "7392",
    "filing_status": "MARRIED_FILING_JOINTLY"
  },
  "transcripts": [
    {
      "tax_year": 2025,
      "form_type": "1040",
      "tracking_number": "IRS-TX-2025-8839104",
      "income_summary": {
        "wages_salaries_tips_line_1z": 125000.00,
        "taxable_interest_line_2b": 410.00,
        "ordinary_dividends_line_3b": 0.00,
        "schedule_c_net_profit_loss": 0.00,
        "adjusted_gross_income_line_11": 125410.00
      },
      "w2_wage_records": [
        {
          "employer_name": "Northstar Logistics Inc.",
          "employer_ein": "47-1829304",
          "employee_name": "Marcus A. Holloway",
          "wages_box_1": 100000.00
        },
        {
          "employer_name": "Galleria Holiday Events LLC",
          "employer_ein": "82-4491023",
          "employee_name": "Marcus A. Holloway",
          "wages_box_1": 25000.00
        }
      ]
    },
    {
      "tax_year": 2024,
      "form_type": "1040",
      "tracking_number": "IRS-TX-2024-7710293",
      "income_summary": {
        "wages_salaries_tips_line_1z": 121500.00,
        "taxable_interest_line_2b": 380.00,
        "ordinary_dividends_line_3b": 0.00,
        "schedule_c_net_profit_loss": 0.00,
        "adjusted_gross_income_line_11": 121880.00
      },
      "w2_wage_records": [
        {
          "employer_name": "Northstar Logistics Inc.",
          "employer_ein": "47-1829304",
          "employee_name": "Marcus A. Holloway",
          "wages_box_1": 96500.00
        },
        {
          "employer_name": "Galleria Holiday Events LLC",
          "employer_ein": "82-4491023",
          "employee_name": "Marcus A. Holloway",
          "wages_box_1": 25000.00
        }
      ]
    }
  ]
}
```