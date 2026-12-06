# Custom test case

Stored as `data/custom_cases/<case_id>.json`. Schema: `schemas/custom_test_case.schema.json`.

`case_id` and `name` identify the case on the desk. `loan_package` is a loan package and is validated with the loan-package schema before it is saved. `notes` is optional. `expected` is reserved for an optional oracle and is not required.
