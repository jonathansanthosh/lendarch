# Expected outcomes

File: `ground_truth/expected_outcomes.json`. Schema: `schemas/expected_outcomes.schema.json`.

A map from official case id (the loan-package file name without `.json`) to the fields that case must produce. Only the fields present on an entry are compared. `outcome` and `reason_code` are required. Dollar amounts and DTI must land within two cents of the expected number. `notes` is commentary for a reader and is not compared.
