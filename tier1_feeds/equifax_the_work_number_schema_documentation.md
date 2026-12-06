# Tier 1 Vendor Feed Documentation: Equifax The Work Number (VOE / VOI)

## 1. What Is This File and Why Does It Exist?
**Equifax The Work Number** is the top rung of the mortgage verification waterfall ("Step 1: Database Lookup"). When a borrower works for a participating employer (such as major corporations, universities, or hospital systems), the lender can query The Work Number instantly using the borrower's name and SSN—**with zero login or document upload required from the borrower**.

This JSON payload provides instant **Verification of Employment (VOE)** and **Verification of Income (VOI)**, including current job status, hire date, base pay rate, pay frequency, and multi-year historical earnings broken down by base salary, overtime, and bonuses.

---

## 2. Self-Documenting Schema Template

```json
{
  "transactionId": "string | Unique Equifax transaction tracking ID",
  "timestamp": "string (ISO-8601) | Timestamp when Equifax generated the verification response",
  "gseValidation": {
    "fannieMaeDay1Certainty": {
      "eligible": "boolean | True if verified data qualifies for Fannie Mae Day 1 Certainty rep & warrant relief",
      "referenceId": "string | Official Fannie Mae DU validation reference code"
    },
    "freddieMacAim": {
      "eligible": "boolean | True if verified data qualifies for Freddie Mac Loan Product Advisor AIM relief",
      "referenceId": "string | Official Freddie Mac AIM validation reference code"
    }
  },
  "consumers": [
    {
      "consumerId": "string | Equifax consumer tracking ID",
      "firstName": "string | Employee's legal first name",
      "middleName": "string or null | Employee's middle name or initial",
      "lastName": "string | Employee's legal last name",
      "ssnLast4": "string | Last 4 digits of SSN for applicant matching",
      "employments": [
        {
          "employer": {
            "employerCode": "string | Equifax internal employer code",
            "employerName": "string | Official legal name of employer",
            "fein": "string | Federal Employer Identification Number (XX-XXXXXXX)"
          },
          "employmentStatus": "string (enum) | Current job status: 'ACTIVE' | 'INACTIVE' | 'LEAVE_OF_ABSENCE'",
          "positionTitle": "string | Employee's job title",
          "originalHireDate": "string (YYYY-MM-DD) | Date employee originally started at this company",
          "mostRecentHireDate": "string (YYYY-MM-DD) | Most recent start/rehire date",
          "compensation": {
            "payFrequency": "string (enum) | Pay cycle: 'WEEKLY' | 'BIWEEKLY' | 'SEMIMONTHLY' | 'MONTHLY' | 'ANNUAL'",
            "rateOfPay": "float | Base gross pay rate per pay period (USD)",
            "annualizedBaseIncome": "float | Employer-reported annualized base salary (USD)",
            "currency": "string | Currency code ('USD')"
          },
          "annualIncomeSummary": [
            {
              "year": "integer | Calendar tax year (e.g., 2024, 2025, 2026)",
              "isYtd": "boolean | True if this entry is partial Year-to-Date earnings; false if full calendar year",
              "asOfDate": "string (YYYY-MM-DD) | Date through which earnings are reported",
              "basePay": "float | Total base salary/hourly wages earned in this period (USD)",
              "overtime": "float | Total overtime earned in this period (USD)",
              "bonus": "float | Total bonus earned in this period (USD)",
              "commission": "float | Total commission earned in this period (USD)",
              "totalIncome": "float | Sum of all compensation categories for this period (USD)"
            }
          ]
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
| **Active Employment Gate** | `consumers[].employments[].employmentStatus` | Must be `'ACTIVE'`. If `'INACTIVE'`, this job cannot be counted toward ongoing qualifying income. |
| **Base Qualifying Income** | `compensation.payFrequency` & `compensation.rateOfPay` | Calculated deterministically in code (`rateOfPay * 26 / 12` for biweekly, or `annualizedBaseIncome / 12`). |
| **Multi-Year History & Variable Pay** | `annualIncomeSummary[]` | Confirms multi-year stability (`2024` & `2025`) and allows LendArch to verify whether bonuses/overtime are consistent over 2+ years or one-time spikes. |
| **GSE Relief Tagging** | `gseValidation.fannieMaeDay1Certainty` / `freddieMacAim` | Records the official `referenceId` on the Underwriting Audit Worksheet for investor compliance. |

---

## 4. Populated Example (`tier1_feeds/equifax_twn_voe_APP01_20261203.json`)

```json
{
  "transactionId": "TWN-20261203-884920",
  "timestamp": "2026-12-03T16:40:12Z",
  "gseValidation": {
    "fannieMaeDay1Certainty": {
      "eligible": true,
      "referenceId": "FNMA-D1C-9940128"
    },
    "freddieMacAim": {
      "eligible": true,
      "referenceId": "FHLMC-AIM-7731049"
    }
  },
  "consumers": [
    {
      "consumerId": "CON-7392-MH",
      "firstName": "Marcus",
      "middleName": "A",
      "lastName": "Holloway",
      "ssnLast4": "7392",
      "employments": [
        {
          "employer": {
            "employerCode": "10492",
            "employerName": "Northstar Logistics Inc.",
            "fein": "47-1829304"
          },
          "employmentStatus": "ACTIVE",
          "positionTitle": "Senior Operations Analyst",
          "originalHireDate": "2021-03-15",
          "mostRecentHireDate": "2021-03-15",
          "compensation": {
            "payFrequency": "BIWEEKLY",
            "rateOfPay": 3846.15,
            "annualizedBaseIncome": 100000.00,
            "currency": "USD"
          },
          "annualIncomeSummary": [
            {
              "year": 2026,
              "isYtd": true,
              "asOfDate": "2026-11-30",
              "basePay": 92307.60,
              "overtime": 0.00,
              "bonus": 0.00,
              "commission": 0.00,
              "totalIncome": 92307.60
            },
            {
              "year": 2025,
              "isYtd": false,
              "asOfDate": "2025-12-31",
              "basePay": 100000.00,
              "overtime": 0.00,
              "bonus": 0.00,
              "commission": 0.00,
              "totalIncome": 100000.00
            },
            {
              "year": 2024,
              "isYtd": false,
              "asOfDate": "2024-12-31",
              "basePay": 96500.00,
              "overtime": 0.00,
              "bonus": 0.00,
              "commission": 0.00,
              "totalIncome": 96500.00
            }
          ]
        }
      ]
    }
  ]
}
```