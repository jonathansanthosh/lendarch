# Investor guidelines

File: `config/investor_guidelines.json`. Schema: `schemas/investor_guidelines.schema.json`.

The object is a map. Each key matches `INVESTOR:PRODUCT` in capitals, digits, and underscores, built from the loan package as `target_investor` + `:` + `product_code`. Each product object rejects unknown fields. Fields that are not required may be omitted, and the engine uses its built-in default.

The earlier write-up of this file used `description`, `gse_rep_warrant_relief_available`, and `gse_relief_program_name`. Those names are not in the stored JSON and are not enforced.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `investor_name` | yes | string | Printed on the worksheet so a reviewer can see which investor's rulebook was applied. |
| `selling_guide_ref` | yes | string | The guide section this product is enforcing. Stored on the worksheet. It does not change the math by itself. |
| `required_paystub_days` | yes | integer | The newest paystub must be at least this fresh, unless a Tier 1 payroll feed is allowed to stand in. Zero means this product does not use paystubs. |
| `required_w2_years` | yes | integer | How many distinct tax years of W-2s or an equivalent digital payroll feed are required. Zero means this product does not use W-2s. |
| `required_bank_statement_months` | yes | integer | Contiguous months required. On a bank-statement product a short window or a gap stops the file before any income is guessed. |
| `seasonal_income_min_years` | yes | integer | A second job is added to base pay only when that employer appears in at least this many separate tax years. |
| `max_dti_percent` | yes | number | The loan is rejected when rounded DTI is above this number. |
| `gse_relief_program` | yes | string | Named on the worksheet when income and assets came from a Tier 1 feed. A blank value or a name that starts with `None` means this product has no relief. |
| `rule_version` | no | string | Label for this rule set, copied onto the worksheet. It does not change the math by itself. |
| `effective_date` | no | string | When this rule set took effect. Stored for the record. It does not select a different book. |
| `variable_income_min_months` | no | integer | Months of history before overtime, bonus, or commission can be averaged. The shipped book uses 12. |
| `self_employed_min_years` | no | integer | Years of Schedule C history needed before self-employment income is averaged. The shipped book uses 2. |
| `large_deposit_percent_of_income` | no | number | An unexplained deposit over this percent of monthly qualifying income must be sourced before closing. |
| `ytd_consistency_tolerance_percent` | no | number | Year-to-date base pay may fall short of the pay rate times months worked by this percent before an underwriter reviews it. |
| `max_statement_age_days` | no | integer | A statement whose period ended more than this many days before the application date is not used. 0 or empty turns this off. |
| `fixed_hours_variation_percent` | no | number | Hourly pay whose hours stay within this percent is fixed base pay. A wider swing is variable and needs 12 months of history. |
| `seasonal_unemployment_allowed` | no | boolean | Count unemployment only when two years of tax transcripts tie it to seasonal work. |
| `seasonal_statement_months` | no | integer | A deposit pattern that skips months needs this many statements. Shipped products match their normal statement window. |
| `check_pay_amount_variation_percent` | no | number | Recurring check or mobile deposits within this percent of their median are listed as probable pay. A single check is never pay. |
| `count_recurring_check_deposits` | no | boolean | Off: an underwriter decides whether check deposits are income on a bank-statement loan. On: the engine may count them when the employer is named. |
