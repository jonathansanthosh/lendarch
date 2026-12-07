# Runtime settings

File: `config/runtime_settings.json`. Schema: `schemas/runtime_settings.schema.json`.

One object. Unknown fields are rejected. The desk reads it on every underwrite, including webhook posts. The Settings screen edits this file. A change applies to the next run and does not rewrite a worksheet already stored. Optional fields may be omitted. The shipped file sets them.

`webhook_shared_secret` may be an empty string, which leaves the local endpoint open.

## Document reading

| Field | Required | Type | Meaning |
|---|---|---|---|
| `ocr_critical_field_confidence_floor` | yes | number | Balances and account numbers on a photo must score at or above this, from 0 to 1. Below it, the file is sent back and the loan is not calculated. |
| `minimum_image_short_side_px` | yes | number | A page photo smaller than this on its shorter side cannot resolve account digits. |
| `ocr_min_bytes_per_pixel` | yes | number | A JPEG or PNG thinner than this has too little detail to trust a balance. |
| `document_model_uri` | yes | string | The built-in model used when “Read pages the reader refused” is on and Ollama does not answer. Weights download into `models/`. Temperature stays at 0. The model copies figures. It does not decide the loan. |

## Language models

| Field | Required | Type | Meaning |
|---|---|---|---|
| `llm_fallback` | yes | boolean | On by default. When docintel cannot use a page, a model on this computer may read it. The model never approves the loan, and a reading it produces still goes to a person. A photo below the confidence floor is held either way. |
| `llm_chain` | no | `ollama` or `local`, as a list | Models are tried in this order. Both run on this computer. |
| `ollama_url` | no | string | Where Ollama is listening. |
| `ollama_model` | no | string | The Ollama model name, such as `qwen3-vl:8b`. |
| `llm_timeout_seconds` | no | number | A model that takes longer than this is skipped and the next one is tried. At least 5. |

## Review thresholds

| Field | Required | Type | Meaning |
|---|---|---|---|
| `min_document_confidence` | no | number | A document whose reading scores below this, from 0 to 100, is not used. 0 turns this off. |
| `min_decision_confidence_to_approve` | no | number | An approval whose decision confidence is below this goes to an underwriter. 0 turns this off. |
| `dti_review_band_points` | no | number | A file whose DTI is within this many points under the cap goes to an underwriter. 0 turns this off. |
| `income_disagreement_tolerance_percent` | no | number | A like-for-like income source that differs by more than this percent goes to an underwriter. |
| `large_deposit_min_dollars` | no | number | An unexplained deposit also has to be at least this many dollars before it needs sourcing. 0 means only the percent applies. |
| `duplicate_figure_tolerance` | no | number | Two copies of the same document agree when every figure is within this amount. |
| `ledger_balance_tolerance` | yes | number | If beginning balance plus credits minus debits misses the ending balance by more than this, the statement is rejected. |
| `paystub_ach_tolerance` | yes | number | If net pay and the payroll deposit disagree by more than this, an underwriter reconciles them. |

## Income math

| Field | Required | Type | Meaning |
|---|---|---|---|
| `weekly_periods_per_year` | yes | number | Weekly gross pay is multiplied by this and divided by months per year. The default is 52. |
| `biweekly_periods_per_year` | yes | number | Biweekly gross pay is multiplied by this and divided by months per year. The default is 26. |
| `semimonthly_periods_per_month` | yes | number | Semimonthly gross pay is multiplied by this to become monthly. The default is 2. |
| `months_per_year` | yes | number | Turns annual and per-period pay into a monthly amount. |

## Bank-statement income

| Field | Required | Type | Meaning |
|---|---|---|---|
| `minimum_clustered_deposit_months` | yes | integer | A repeating deposit counts as income only after the same description shows up in at least this many separate months. |
| `excluded_inflow_phrases` | yes | string array | Deposits whose description contains one of these phrases are left out of income. |

## Undisclosed debt

| Field | Required | Type | Meaning |
|---|---|---|---|
| `recurring_debt_min_months` | yes | integer | The same payee and amount in this many separate months, missing from that borrower's credit report, is added to monthly debts. |
| `recurring_amount_tolerance` | yes | number | Two debits within this many dollars count as the same payment. |

## Tier 1, assets, cash, rounding, bounds, webhook

| Field | Required | Type | Meaning |
|---|---|---|---|
| `tier1_satisfies_paystub_days` | yes | boolean | When a payroll feed is on the package, do not also demand uploaded paystubs for the freshness window. |
| `tier1_satisfies_w2_years` | yes | boolean | When that feed is present, do not also demand the full count of uploaded W-2 years. |
| `liquid_account_subtypes` | yes | string array | Only these account types are added into cash available to close. |
| `excluded_account_subtypes` | yes | string array | These balances are not cash to close, even if they also appear in the liquid list. |
| `include_estimated_closing_costs` | yes | boolean | Cash to close includes the closing costs on the package when this is on. |
| `currency_decimal_places` | yes | integer | Dollar figures on the worksheet are rounded to this many places, from 0 to 4. |
| `dti_decimal_places` | yes | integer | The DTI percentage is rounded to this many places before it is compared with the cap. |
| `max_document_pages` | yes | integer | A file longer than this is returned for a smaller copy. |
| `max_document_bytes` | yes | integer | A file larger than this is returned for a smaller copy. |
| `zip_max_files` | no | integer | A zip with more files than this has the extra files held. From 1 to 500. |
| `zip_max_uncompressed_mb` | no | integer | Files past this unpacked total are held. From 1 to 2000. |
| `webhook_enabled` | yes | boolean | When off, the POS endpoint refuses new packages. |
| `webhook_shared_secret` | yes | string | When set, the POS must send this value in the `x-lendarch-secret` header. |
