# Tier 1 Vendor Feed Documentation: Plaid Payroll Income (`/credit/payroll_income/get`)

## 1. What Is This File and Why Does It Exist?
In mortgage lending, Plaid separates **bank account assets** (`/asset_report/get`) from **verified employer payroll data** (`/credit/payroll_income/get`). When a borrower logs into their payroll provider (such as ADP, Workday, or Gusto) through Plaid's link flow, Plaid pulls structured digital pay stubs and digital W-2s directly from the payroll system.

Because this data comes straight from the payroll provider without manual PDF uploads, it eliminates pay-stub forgery risk and qualifies the lender for **Fannie Mae Day 1 Certainty** and **Freddie Mac LPA AIM** relief.

---

## 2. Self-Documenting Schema Template

```json
{
  "items": [
    {
      "item_id": "string | Unique Plaid connection ID for the payroll provider",
      "institution_name": "string | Payroll platform name (e.g., 'ADP Workforce Now', 'Workday')",
      "payroll_income": [
        {
          "account_id": "string | Unique payroll employee record ID",
          "pay_stubs": [
            {
              "document_id": "string | Unique digital pay-stub identifier",
              "employer": {
                "name": "string | Legal name of the employer"
              },
              "employee": {
                "name": "string | Full name of the employee",
                "marital_status": "string or null | Filing/marital status on payroll record"
              },
              "pay_period_details": {
                "pay_frequency": "string (enum) | Cadence: 'WEEKLY' | 'BIWEEKLY' | 'SEMIMONTHLY' | 'MONTHLY'",
                "pay_date": "string (YYYY-MM-DD) | Date the paycheck was issued",
                "start_date": "string (YYYY-MM-DD) | First day of the pay period",
                "end_date": "string (YYYY-MM-DD) | Last day of the pay period",
                "gross_earnings": "float | Total pre-tax gross pay for this pay period (USD)",
                "net_pay": "float | Total take-home net pay deposited to bank (USD)"
              },
              "earnings": {
                "breakdown": [
                  {
                    "description": "string | Employer's line-item label (e.g., 'Regular Salary', 'Spot Bonus')",
                    "canonical_description": "string (enum) | Plaid normalized category: 'REGULAR_PAY' | 'OVERTIME' | 'BONUS' | 'COMMISSION'",
                    "current_amount": "float | Gross dollar amount earned this period (USD)",
                    "ytd_amount": "float | Year-to-date gross dollar amount for this category (USD)"
                  }
                ],
                "total": {
                  "current_amount": "float | Total current period gross earnings (USD)",
                  "ytd_amount": "float | Total year-to-date gross earnings (USD)"
                }
              },
              "net_pay": {
                "current_amount": "float | Net take-home pay this period (USD)",
                "ytd_amount": "float | Year-to-date net pay (USD)"
              }
            }
          ],
          "w2s": [
            {
              "document_id": "string | Unique digital W-2 identifier",
              "tax_year": "string (YYYY) | Four-digit tax year (e.g., '2025')",
              "employer": {
                "name": "string | Legal name of employer",
                "ein": "string | Employer Identification Number (XX-XXXXXXX)"
              },
              "employee": {
                "name": "string | Employee's full legal name"
              },
              "wages_tips_other_comp": "float | IRS W-2 Box 1 taxable wages (USD)",
              "federal_income_tax_withheld": "float | IRS W-2 Box 2 federal tax withheld (USD)",
              "social_security_wages": "float | IRS W-2 Box 3 Social Security wages (USD)",
              "medicare_wages_and_tips": "float | IRS W-2 Box 5 Medicare wages (USD)"
            }
          ]
        }
      ]
    }
  ],
  "request_id": "string | Plaid API request trace ID"
}
```

---

## 3. How LendArch Extracts Data From This File

| Target Extraction | Where to Look in JSON | Business Rule Applied |
| :--- | :--- | :--- |
| **Base vs. Spike Separation** | `pay_stubs[].earnings.breakdown[].canonical_description` | LendArch isolates `'REGULAR_PAY'` for baseline salary and checks whether `'BONUS'` or `'OVERTIME'` is a one-time spike vs. multi-year recurring. |
| **Pay-Frequency Normalization** | `pay_stubs[].pay_period_details.pay_frequency` & `gross_earnings` | Converts gross pay deterministically into monthly income: `BIWEEKLY * 26 / 12`, `WEEKLY * 52 / 12`, or `SEMIMONTHLY * 2`. |
| **Multi-Year W-2 Continuity** | `w2s[].tax_year` & `wages_tips_other_comp` | Verifies that the required number of consecutive tax years (`required_w2_years`) are present and consistent with current gross pay. |
| **Net Pay Cross-Check** | `pay_stubs[].net_pay.current_amount` | Can be cross-checked against bank deposit inflows (`plaid_asset_report` or checking PDFs) to confirm exact ACH deposit match. |

---

## 4. Populated Example (`tier1_feeds/plaid_payroll_income_TC01.json` — Abbreviated)

```json
{
  "items": [
    {
      "item_id": "item_payroll_adp_5512",
      "institution_name": "ADP Workforce Now",
      "payroll_income": [
        {
          "account_id": "emp_vance_901",
          "pay_stubs": [
            {
              "document_id": "ps_20261130_01",
              "employer": { "name": "Apex Systems Corp" },
              "employee": { "name": "Jordan M. Vance", "marital_status": "MARRIED" },
              "pay_period_details": {
                "pay_frequency": "BIWEEKLY",
                "pay_date": "2026-11-30",
                "start_date": "2026-11-16",
                "end_date": "2026-11-29",
                "gross_earnings": 5723.08,
                "net_pay": 4180.50
              },
              "earnings": {
                "breakdown": [
                  {
                    "description": "Regular Salary",
                    "canonical_description": "REGULAR_PAY",
                    "current_amount": 5723.08,
                    "ytd_amount": 137353.92
                  }
                ],
                "total": {
                  "current_amount": 5723.08,
                  "ytd_amount": 137353.92
                }
              },
              "net_pay": {
                "current_amount": 4180.50,
                "ytd_amount": 100332.00
              }
            }
          ],
          "w2s": [
            {
              "document_id": "w2_2025_01",
              "tax_year": "2025",
              "employer": { "name": "Apex Systems Corp", "ein": "75-2948102" },
              "employee": { "name": "Jordan M. Vance" },
              "wages_tips_other_comp": 148800.08,
              "federal_income_tax_withheld": 26784.00,
              "social_security_wages": 148800.08,
              "medicare_wages_and_tips": 148800.08
            }
          ]
        }
      ]
    }
  ],
  "request_id": "req_plaid_pi_330194"
}
```