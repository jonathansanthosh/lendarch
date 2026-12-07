# Custom test case

Stored as `data/custom_cases/<case_id>.json`. Schema: `schemas/custom_test_case.schema.json`.

Unknown fields are rejected. `loan_package` is checked again with the loan-package schema before it is saved.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `case_id` | yes | string | Id used as the file name. It cannot be empty. |
| `name` | yes | string | The name shown on Cases. |
| `loan_package` | yes | object | A full loan package. Validated with the loan-package schema. |
| `notes` | no | string | Free text on the case. Not used in the decision. |
| `expected` | no | object | Reserved for an optional oracle. Not required, and not compared by the official suite. |
