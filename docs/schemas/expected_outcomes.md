# Expected outcomes

File: `ground_truth/expected_outcomes.json`. Schema: `schemas/expected_outcomes.schema.json`.

A map from the official case id (the loan-package file name without `.json`) to the answers that case must produce. Only the fields present on an entry are compared. Dollar amounts and DTI have to land within two cents. Each entry rejects unknown fields.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `outcome` | yes | string | `QUALIFIED`, `INCOMPLETE_REQUEST_DOCS`, or `REJECTED`. |
| `reason_code` | yes | string | The gate the worksheet must name. |
| `secondary_flags` | no | string array | Extra failure codes that must also be present. |
| `gse_relief_eligible` | no | boolean | Whether vendor relief must be eligible. |
| `audit_copy_token` | no | string | Token the asset feed must have supplied. |
| `gross_monthly_qualifying_income` | no | number | Qualifying income, within two cents. |
| `normalized_gross_monthly_income` | no | number | Income after a spike is removed, within two cents. |
| `stated_income_rejected` | no | number | Paystub gross that must have been left out. |
| `verified_liquid_assets` | no | number | Counted cash, within two cents. |
| `required_cash_to_close` | no | number | Cash needed, within two cents. |
| `asset_shortfall_amount` | no | number | Shortfall, within two cents. |
| `dti_percent` | no | number | DTI, within two cents of a percent. |
| `excluded_tradeline_ids` | no | string array | Tradeline ids that must be excluded. Order does not matter. |
| `excluded_income_reason` | no | string | Why income was left out, when the case checks that sentence. |
| `detected_undisclosed_debts` | no | array | Payee and monthly amount that must have been found on the statements. The comparison uses `payee` and `monthly_amount`. |
| `missing_or_illegible_items` | no | string array | Items the worksheet must still be asking for. |
| `duplicate_notes` | no | string array | Sentences the worksheet must include when an exact duplicate was ignored. |
| `notes` | no | string | Commentary for a reader. Not compared. |
