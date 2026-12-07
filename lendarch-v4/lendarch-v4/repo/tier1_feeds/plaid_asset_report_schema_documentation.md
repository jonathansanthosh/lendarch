# Tier 1 Vendor Feed Documentation: Plaid Asset Report (`/asset_report/get`)

## 1. What Is This File and Why Does It Exist?
When a borrower agrees to link their bank and investment accounts online through a Point-of-Sale (POS) portal (via OAuth bank-hosted login), **Plaid** generates a verified snapshot of their accounts, balances, daily balance history, and recent transactions.

In mortgage underwriting, this payload serves **two critical purposes**:
1. **Asset Verification (VOA):** Proving the borrower has enough liquid cash across checking, savings, and brokerage accounts to cover the down payment and closing costs.
2. **GSE Day 1 Certainty / AIM Relief:** The `audit_copy_token` inside this report allows Fannie Mae and Freddie Mac to verify the data directly with Plaid, relieving the lender of buyback liability.

> **Important Developer Watch-Out (Plaid Sign Convention):** In Plaid's official transaction schema, **money entering an account (deposits/credits) is represented as a NEGATIVE number** (e.g., `-2890.00`), while **money leaving an account (debits/withdrawals) is a POSITIVE number** (e.g., `410.00`). Your parser must flip or normalize signs carefully!

---

## 2. Self-Documenting Schema Template

```json
{
  "report": {
    "asset_report_id": "string | Unique Plaid identifier for this generated asset report",
    "client_report_id": "string | Lender's loan ID reference passed when creating the report",
    "date_generated": "string (ISO-8601) | Timestamp when Plaid pulled the bank snapshot",
    "days_requested": "integer | Number of days of bank history requested (e.g., 60 days = 2 months)",
    "audit_copy_token": "string | Token shared with Fannie Mae DU / Freddie Mac LPA for Day 1 Certainty / AIM relief",
    "items": [
      {
        "institution_name": "string | Name of the bank or brokerage (e.g., 'Chase', 'Fidelity Investments')",
        "institution_id": "string | Plaid's unique institution code",
        "accounts": [
          {
            "account_id": "string | Unique Plaid ID for this specific bank/brokerage account",
            "name": "string | Official account title (e.g., 'TOTAL CHECKING')",
            "mask": "string | Last 4 digits of the account number",
            "type": "string (enum) | Broad account class: 'depository' | 'investment' | 'credit' | 'loan'",
            "subtype": "string (enum) | Specific account type: 'checking' | 'savings' | 'brokerage' | '401k' | 'ira'",
            "balances": {
              "available": "float or null | Funds immediately available for withdrawal (USD)",
              "current": "float | Current ledger balance on the date generated (USD)",
              "iso_currency_code": "string | Currency code (e.g., 'USD')"
            },
            "owners": [
              {
                "names": ["string | Legal account holder name(s) used to verify borrower ownership"]
              }
            ],
            "historical_balances": [
              {
                "date": "string (YYYY-MM-DD) | Snapshot date",
                "current": "float | End-of-day account balance (USD)",
                "iso_currency_code": "string | Currency code ('USD')"
              }
            ],
            "transactions": [
              {
                "transaction_id": "string | Unique Plaid transaction ID",
                "date": "string (YYYY-MM-DD) | Posted transaction date",
                "name": "string | Raw bank merchant or ACH description",
                "amount": "float | PLAID SIGN RULE: Negative (-) = Money IN (deposit), Positive (+) = Money OUT (debit)",
                "iso_currency_code": "string | Currency code ('USD')"
              }
            ]
          }
        ]
      }
    ]
  },
  "request_id": "string | Plaid API request trace ID"
}
```

---

## 3. How LendArch Extracts Data From This File

| Target Extraction | Where to Look in JSON | Business Rule Applied |
| :--- | :--- | :--- |
| **Account Ownership Check** | `report.items[].accounts[].owners[].names[]` | Must match an eligible `PRIMARY_BORROWER` or `CO_BORROWER` in the loan package. |
| **Liquid Assets (Cash-to-Close)** | `report.items[].accounts[].balances.current` | Sum across all eligible `checking`, `savings`, and `investment`/`brokerage` accounts. **Never** add investment balances into monthly income! |
| **History Sufficiency Check** | `report.days_requested` & `historical_balances[]` | Must cover the investor's `required_bank_statement_months` (e.g., `60` days = 2 months). |
| **Undisclosed Debt Scan** | `report.items[].accounts[].transactions[]` where `amount > 0` | Positive amounts represent recurring outflows; LendArch checks if any recurring auto/loan payments are missing from the credit report. |
| **GSE Relief Eligibility** | `report.audit_copy_token` | If present and non-null, tags the asset verification as eligible for Day 1 Certainty / AIM relief. |

---

## 4. Populated Example (`tier1_feeds/plaid_asset_report_TC01.json` — Abbreviated)

```json
{
  "report": {
    "asset_report_id": "ar_9948102a7b8c4d1e9f001122",
    "client_report_id": "LN-2026-100001",
    "date_generated": "2026-12-03T10:15:00Z",
    "days_requested": 60,
    "audit_copy_token": "act_sandbox_fannie_du_9948102a7b",
    "items": [
      {
        "institution_name": "Chase",
        "institution_id": "ins_56",
        "accounts": [
          {
            "account_id": "acc_chk_8821",
            "name": "Chase Premier Plus Checking",
            "mask": "8821",
            "type": "depository",
            "subtype": "checking",
            "balances": {
              "available": 48500.00,
              "current": 48500.00,
              "iso_currency_code": "USD"
            },
            "owners": [
              { "names": ["Jordan M. Vance"] }
            ],
            "transactions": [
              {
                "transaction_id": "txn_01",
                "date": "2026-11-30",
                "name": "DIRECT DEP APEX SYSTEMS PAYROLL",
                "amount": -2890.00,
                "iso_currency_code": "USD"
              },
              {
                "transaction_id": "txn_02",
                "date": "2026-11-15",
                "name": "CHASE AUTO FINANCE PMT",
                "amount": 385.00,
                "iso_currency_code": "USD"
              }
            ]
          },
          {
            "account_id": "acc_brk_4410",
            "name": "Chase Self-Directed Brokerage",
            "mask": "4410",
            "type": "investment",
            "subtype": "brokerage",
            "balances": {
              "available": 84000.00,
              "current": 84000.00,
              "iso_currency_code": "USD"
            },
            "owners": [
              { "names": ["Jordan M. Vance"] }
            ],
            "transactions": []
          }
        ]
      }
    ]
  },
  "request_id": "req_plaid_ar_771209"
}
```