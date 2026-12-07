# Underwriting worksheet

Schema: `schemas/underwriting_worksheet.schema.json`. Every successful underwrite returns this object, and a copy is stored under `data/runs/`.

No extra fields. A number that is null was not calculated because an earlier gate stopped the file. `outcome` stays one of three values so older comparisons keep working. `decision` is the four-way label the desk shows people.

## Identity and the decision

| Field | Required | Type | Meaning |
|---|---|---|---|
| `worksheet_id` | yes | string | Id of this run. A later run of the same loan gets a new id. |
| `loan_id` | yes | string | Copied from the package. |
| `evaluated_at` | yes | string | When this run finished. |
| `source` | yes | string | How it started: webhook, the desk, or a named demo file. |
| `outcome` | yes | `QUALIFIED`, `INCOMPLETE_REQUEST_DOCS`, or `REJECTED` | The three-way result the official tests compare. |
| `reason_code` | yes | string | The specific gate, such as `PASS_STRAIGHT_THROUGH` or `FAIL_DTI_EXCEEDED`. |
| `secondary_flags` | yes | string array | A second failure when the file was already rejected. |
| `decision` | no | `APPROVE`, `DECLINE`, `NEEDS_DOCUMENTS`, or `NEEDS_REVIEW` | The label on the report. |
| `requires_human_review` | no | boolean | True when a person has to clear the file before it is treated as finished. |

## Guideline used

| Field | Required | Type | Meaning |
|---|---|---|---|
| `guideline_key` | yes | string | `INVESTOR:PRODUCT` taken from the package. |
| `investor_name` | yes | string | Name from the guideline, printed on the report. |
| `selling_guide_ref` | yes | string | Guide citation stored from the guideline. |
| `rule_version` | no | string or null | Rule-set label from the guideline, when that product has one. |
| `gse_relief_program` | yes | string or null | Named when the product offers vendor relief. |
| `gse_relief_eligible` | yes | boolean | True only when income and assets both came from a Tier 1 feed on a product that offers relief. |
| `audit_copy_token` | yes | string or null | Token from an asset feed when the vendor supplied one. |

## Income, assets, and cash

| Field | Required | Type | Meaning |
|---|---|---|---|
| `gross_monthly_qualifying_income` | yes | number or null | Monthly income the rules counted. |
| `normalized_gross_monthly_income` | yes | number or null | The same qualifying figure after a one-time spike is removed. |
| `stated_income_rejected` | yes | number or null | Gross on the latest paystub that was not used. |
| `stated_monthly_income` | no | number or null | What the application said. Never the qualifying figure. |
| `excluded_income_reason` | yes | string or null | Why a stream was left out, when the file has one sentence for that. |
| `income_components` | yes | array | Each income line. The schema does not constrain the item. The engine writes `label`, `monthly_amount`, `source`, `included`, and optionally `reason`, `status`, `rule_ref`, and `calc_id`. |
| `verified_liquid_assets` | yes | number or null | Checking, savings, and brokerage the rules counted. |
| `required_cash_to_close` | yes | number or null | Price minus loan, plus closing costs when that setting is on. A refinance is closing costs only. |
| `asset_shortfall_amount` | yes | number or null | How much verified cash falls short. Zero when cash covers it. |
| `asset_accounts` | yes | array | Each balance. The schema does not constrain the item. The engine writes `holder`, `account`, `subtype`, `current_balance`, `included`, and `reason`. |
| `loan_amount` | no | number | Copied from the package for the report. |
| `property_purchase_price` | no | number | Copied from the package for the cash-to-close sheet. |
| `loan_purpose` | no | string | Copied from the package. |

## Debts and DTI

| Field | Required | Type | Meaning |
|---|---|---|---|
| `proposed_piti` | yes | number or null | The housing payment from the package. Still filled when debts were never totaled. |
| `borrower_monthly_debts` | yes | number or null | Other debts counted: borrower tradelines plus recurring loan payments found on the statements. The report lists each counted debt under this figure. |
| `dti_percent` | yes | number or null | (debts + housing) / qualifying income, rounded as Settings say. |
| `max_dti_percent` | yes | number or null | The product cap this percent was compared with. |
| `excluded_tradeline_ids` | yes | string array | Tradelines left out. They are not inside `borrower_monthly_debts`. |

### detected_undisclosed_debts

A loan payment on the statements that was not already a tradeline for that borrower. Added into `borrower_monthly_debts`.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `payee` | yes | string | Who was paid, from the statement description. |
| `monthly_amount` | yes | number | The monthly amount added. |

## Open items

| Field | Required | Type | Meaning |
|---|---|---|---|
| `missing_or_illegible_items` | yes | string array | Documents or months the file still needs. |
| `review_items` | no | string array | Plain sentences an underwriter has to decide. |
| `review_codes` | no | string array | The `REVIEW_` code for each review item, in the same order. |
| `conditions` | no | string array | Items to clear before closing that do not by themselves stop the calculation. |
| `borrower_requests` | no | string array | Sentences the lender can send the borrower. |
| `borrower_names` | no | string array | Names shown on the report. |

### work_items

| Field | Required | Type | Meaning |
|---|---|---|---|
| `id` | yes | string | Id of this open item. |
| `queue` | yes | `Processor`, `Underwriter`, `Fraud and QC`, or `Closing` | Who owns it. |
| `code` | yes | string | The reason code behind the item. |
| `kind` | yes | `review`, `missing`, `condition`, or `investigation` | What kind of work it is. |
| `text` | yes | string | The sentence a person reads. |

`queues` is the list of those queue names that hold at least one open item.

## calculations

One record per number the desk calculated. The Monthly obligations list is the counted inputs of the record labeled Total monthly debts.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `id` | yes | string | Id used when another calculation or the report points at this one. |
| `label` | yes | string | What the number is, such as Total monthly debts or Cash to close. |
| `value` | yes | number | The calculated number. |
| `formula` | yes | string | The formula in words. |
| `formula_with_values` | yes | string | The same formula with the dollars filled in. |
| `inputs` | yes | array | The figures that went in. |
| `rule_id` | yes | string or null | Guideline rule id when this number is tied to one. |
| `rule_source_url` | yes | string or null | Link to the guide section, when the rule has one. |
| `result_status` | yes | string | `CALCULATED`, `NOT_ELIGIBLE`, `NEEDS_REVIEW`, or `INSUFFICIENT_EVIDENCE`. |
| `depends_on_uncertain` | no | boolean | True when this number rests on a figure the reader was not sure of. |

Each input has `label` and `value` (required), optional `counted` (false means shown but left out of the total), and optional `calc_id`. When `source` is present it has `doc_id`, `file_ref`, and optionally `page`, `box`, `field_confidence` (0 to 100), and `uncertain`.

## decision_confidence

Explains the file. It does not change the outcome unless a review threshold in Settings is on.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `score` | yes | number | 0 to 100. |
| `band` | yes | `High`, `Medium`, or `Low` | The band for that score. |
| `reasons[].text` | yes | string | One plain reason. |
| `reasons[].points` | yes | number | Points that reason added or took away. |

## Checks, deposits, and statement windows

| Field | Required | Type | Meaning |
|---|---|---|---|
| `cross_checks[].check` | yes | string | Name of a cross-document check. |
| `cross_checks[].passed` | yes | boolean | Whether that check passed. |
| `data_checks[].check` | yes | string | A date, duplicate, or check-number check. |
| `data_checks[].passed` | yes | boolean | Whether it passed. |
| `data_checks[].message` | yes | string | What the check found. |
| `data_checks[].doc_id` | no | string | The document it applied to. |
| `duplicate_notes` | no | string array | Duplicates found and how they were handled. |
| `deposits.rows` | yes, when `deposits` is present | array | Every deposit in the window. The schema does not constrain each row. |
| `deposits.totals` | yes, when present | object | Totals by deposit kind. |
| `deposits.threshold` | yes, when present | number | The dollar size above which an unexplained deposit needs a source. |
| `deposits.dropped_overlap` | yes, when present | integer | Rows dropped because they repeated a deposit already counted. |
| `statement_windows[].account` | yes | string | Which account this month window belongs to. |
| `statement_windows[].required` | yes | string array | Months the product asked for. |
| `statement_windows[].present` | yes | string array | Months that were on file. |
| `statement_windows[].missing` | yes | string array | Months that were not. |
| `statement_windows[].gap_found` | yes | string or null | The month where an internal gap was found, or null. |
| `calculation_trace` | yes | array | Ordered steps. The schema does not constrain each item. The engine writes `step` and `detail`. |
| `evidence` | no | array | One row per document. The engine writes `id`, `file_ref`, `kind`, `tier`, `read_by`, `status`, and `summary`. |
| `income_comparison` | no | array | Side-by-side income sources. The schema does not constrain each row. |
