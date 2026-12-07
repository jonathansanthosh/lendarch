# Loan package

Schema: `schemas/loan_package.schema.json`. This is the body of `POST /api/webhook/pos`, the files in `loan_packages/`, `loan_packages_extended/`, and `loan_packages_lendarch/`, and the `loan_package` inside a saved custom case. A package that fails this schema is refused and no worksheet is stored.

Extra fields are allowed and kept. Only the fields marked required below are enforced.

## package_metadata

Who sent the file and which product to apply.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `loan_id` | yes | string | The loan’s id, printed on the worksheet and used to group reruns. |
| `target_investor` | yes | string | Investor key, such as `FANNIE_MAE`. Joined with `product_code` to pick the guideline. |
| `product_code` | yes | string | Product key, such as `CONV_30YR_FIXED`. Unknown pairs are declined. |
| `source_system` | no | string | The origination system that posted the package. Stored, not used in the math. |
| `submission_timestamp` | no | string | When the package was submitted. Paystub age uses this only when `application_date` is absent. |
| `application_date` | no | string | Initial application date. Paystub age is measured from it. |
| `lender_id` | no | string | The lender’s own id. Stored, not used in the math. |

## loan_terms

The loan the borrower applied for. Housing is the proposed payment. The desk does not re-amortize it.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `loan_purpose` | no | string | A value containing `REFI` is a refinance: cash to close drops the down payment, and the current mortgage tradeline is replaced by the new PITI. |
| `loan_amount` | yes | number | Note amount. On a purchase, cash to close starts as price minus this amount. |
| `property_purchase_price` | yes | number | Price on a purchase. On a refinance, cash to close uses closing costs only. |
| `estimated_closing_costs` | yes | number | Added to cash to close when `include_estimated_closing_costs` is on. |

### proposed_monthly_payment_piti

| Field | Required | Type | Meaning |
|---|---|---|---|
| `total_piti` | yes | number | Monthly principal, interest, taxes, insurance, and dues, already totaled. This is the housing figure in DTI. |
| `principal_and_interest` | no | number | Principal and interest portion. |
| `property_taxes` | no | number | Monthly property tax portion. |
| `homeowners_insurance` | no | number | Monthly insurance portion. |
| `hoa_dues` | no | number | Monthly association dues, when the package includes them in the total. |

## applicants

At least one person. Stated income and stated assets are stored and never become the qualifying figures.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `applicant_id` | yes | string | Joins this person to tradelines, feeds, and uploaded documents. |
| `role` | yes | `PRIMARY_BORROWER`, `CO_BORROWER`, or `NON_BORROWING_SPOUSE` | A non-borrowing spouse’s tradelines and accounts are listed and left out of DTI and cash. |
| `full_name` | yes | string | Compared with the name on a paystub, W-2, or statement. |
| `ssn_last4` | no | string | Last four digits only. The desk does not match a full Social Security number. |
| `stated_employment_status` | no | string | `SELF_EMPLOYED` tells the desk to look for Schedule C instead of a paystub and W-2. |
| `on_property_title` | no | boolean | Whether this person is on title. Stored, not a separate eligibility rule. |
| `pos_stated_monthly_income` | no | number | What the application said. Shown next to verified income. Never used as qualifying income. |
| `pos_stated_liquid_assets` | no | number | What the application said. Cash to close uses verified balances. |
| `other_income[].type` | no | string | `SEASONAL` tells the desk the application calls this income seasonal. `SECOND_JOB` is stored the same way. |
| `other_income[].description` | no | string | Free text for that other-income line. Not a dollar amount. |

## credit_bureau_liabilities

The report the origination system already pulled. This desk does not order a bureau pull. An empty `tradelines` array is zero bureau debt.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `tradelines` | yes | array | One object per account. May be empty. |
| `bureau_source` | no | string | Which bureau file this came from. No score cutoff reads it. |
| `pull_date` | no | string | When the report was pulled. Not a freshness gate. |
| `credit_score_representative` | no | number | The score on the package. Pricing that depends on it happens upstream. |

### tradelines

| Field | Required | Type | Meaning |
|---|---|---|---|
| `tradeline_id` | yes | string | Id used when a tradeline is excluded. |
| `creditor` | yes | string | Who is owed. Matched to a bank-statement payee so the same payment is not counted twice. |
| `monthly_payment` | yes | number | The payment added to monthly debts when this borrower is counted. Minimum 0. |
| `applicant_id` | yes | string | Whose debt this is. A non-borrowing spouse is excluded. |
| `account_type` | no | string | Such as `AUTO_INSTALLMENT` or `MORTGAGE`. A mortgage on a refinance is replaced by the new housing payment. |
| `unpaid_balance` | no | number | Stored. DTI uses `monthly_payment`. A blank payment is not imputed from this balance. |

## verification_evidence

`payload_ref` and `file_ref` are paths inside this project. The engine refuses a path that leaves the project directory.

### tier_1_digital_feeds

Payroll, asset, or transcript JSON already on disk. Read directly. They do not go through the page reader.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `feed_id` | yes | string | Id of this feed on the package. |
| `provider` | yes | string | Plaid, Equifax The Work Number, or Halcyon, as the package names them. |
| `applicant_id` | yes | string | Which person this feed belongs to. |
| `payload_ref` | yes | string | Path inside this project. |
| `verification_type` | no | string | What the feed verifies, such as `VOE_VOI` or `OPEN_BANKING_VOA`. |

### tier_2_uploaded_documents

The upload label is a hint. The type used in the math comes from the page.

| Field | Required | Type | Meaning |
|---|---|---|---|
| `doc_id` | yes | string | Id of this upload on the worksheet’s evidence list. |
| `applicant_id` | yes | string | Which person this file belongs to. |
| `pos_upload_label` | yes | string | What the sender called it: `BANK_STATEMENT`, `PAYSTUB`, `W2`, `TAX_DOCUMENT`, or `TAX_TRANSCRIPT`. |
| `file_ref` | yes | string | Path inside this project. |
| `mime_type` | no | string | The sender’s type. The reader still decides from the bytes. |
| `page_range` | no | two integers | First and last page when this document is a slice of a combined PDF. |
| `source_zip` | no | string | The zip this file was unpacked from. |
| `zip_entry` | no | string | The file name inside that zip. |
