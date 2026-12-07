# Underwriting worksheet

Schema: `schemas/underwriting_worksheet.schema.json`. Every successful underwrite returns this object, and a copy is stored under `data/runs/`.

`outcome` is `QUALIFIED`, `INCOMPLETE_REQUEST_DOCS`, or `REJECTED`. `reason_code` is the specific gate. `secondary_flags` carries a second integrity failure when the primary reason is already a rejection, as with a paystub that does not match its deposit while the statement ledger is also wrong.

Numeric results are numbers or null. Null means that gate stopped the file before the figure was calculated (an unreadable photo, a missing month, a broken ledger). `income_components` records each piece of income and whether it was used. `asset_accounts` records each balance and whether it was counted. `calculation_trace` is the ordered explanation shown on the desk.
