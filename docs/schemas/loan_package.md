# Loan package

Schema: `schemas/loan_package.schema.json`. This is the body of `POST /api/webhook/pos`, the official files in `loan_packages/`, and the `loan_package` inside a saved custom case.

Required groups:

- `package_metadata.loan_id`, `target_investor`, `product_code`
- `loan_terms.loan_amount`, `property_purchase_price`, `estimated_closing_costs`, and `proposed_monthly_payment_piti.total_piti`
- `applicants[]` with `applicant_id`, `role` (`PRIMARY_BORROWER`, `CO_BORROWER`, or `NON_BORROWING_SPOUSE`), and `full_name`
- `credit_bureau_liabilities.tradelines[]`, which may be empty. A listed tradeline has `tradeline_id`, `creditor`, `monthly_payment`, and `applicant_id`
- `verification_evidence.tier_1_digital_feeds[]` (`feed_id`, `provider`, `applicant_id`, `payload_ref`) and `tier_2_uploaded_documents[]` (`doc_id`, `applicant_id`, `pos_upload_label`, `file_ref`)

`payload_ref` and `file_ref` are paths inside this project, such as `tier1_feeds/plaid_asset_report_TC01.json`. The engine refuses a path that leaves the project directory.
