# Investor guidelines

File: `config/investor_guidelines.json`. Schema: `schemas/investor_guidelines.schema.json`.

The object is a map. Each key matches `INVESTOR:PRODUCT_CODE` in capitals, digits, and underscores, built from the loan package as `target_investor + ":" + product_code`. Each value has:

| Field | Meaning |
|---|---|
| `investor_name` | Name printed on the worksheet |
| `selling_guide_ref` | Guide citation stored on the worksheet |
| `required_paystub_days` | How fresh a paystub must be. Zero means the product does not use paystubs |
| `required_w2_years` | Distinct W-2 tax years required. Zero means the product does not use W-2s |
| `required_bank_statement_months` | Contiguous statement months. On a product with both of the counts above at zero, a short window or a gap stops the file before income is calculated |
| `seasonal_income_min_years` | Years of the same secondary employer required before those wages are added |
| `max_dti_percent` | Rounded DTI above this number rejects the package |
| `gse_relief_program` | Named when a Tier 1 feed verified the file. A blank value, or a name starting with `None`, means no relief |

The earlier write-up of this file used `description`, `gse_rep_warrant_relief_available`, and `gse_relief_program_name`. Those names are not in the stored JSON and are not enforced.
