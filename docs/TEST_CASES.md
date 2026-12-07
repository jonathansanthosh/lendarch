# What each test case is testing

This document covers every package the desk ships with: 13 official cases (TC01–TC13), 24 extended cases (X01–X24), and 6 sample loans (L01–L06). Each section says what the case is designed to prove, then lists the loan, the people, the credit report, the evidence, and every field of the published answer.

The published answer is the ground truth. Official answers are in `ground_truth/expected_outcomes.json`. Extended answers are in `ground_truth/extended_outcomes.json`. Sample-loan answers are in `ground_truth/lendarch_outcomes.json`. A run matches when the outcome, the reason, and the dollar figures agree within two cents.

## How a result is read

Three outcomes appear below.

- **Qualified.** Income is supported, debt-to-income is inside the product's cap, and verified cash covers cash to close.
- **Declined.** The ratio is over the cap, the cash is short, or a statement's own math does not tie.
- **Paused.** A page could not be read, a required month or year is missing, or two documents disagree and a person has to look. The reason code says which.

Debt-to-income is (monthly debts + the proposed housing payment) ÷ qualifying income. Housing is the PITI total on the package: principal and interest, property taxes, homeowners insurance, and association dues. The desk uses that total. It does not re-amortize the note.

Cash to close, on a purchase, is the price minus the loan amount, plus estimated closing costs. On a refinance in these samples, the cash figure is the closing-cost amount the package was built with. Cash on hand is checking, savings, and brokerage owned by a borrower. A 401(k), IRA, certificate of deposit, or money market is left out. A Plaid asset feed, when one is attached, replaces statement balances. The two are not added together.

Debts start with tradelines of the primary borrower and any co-borrower. A non-borrowing spouse's tradeline is listed and left out. A repeating loan payment on the bank statements, same payee and same amount in at least two months, is added when it is not already a tradeline. The representative credit score is on the package and is not a cutoff. Stated income and stated assets are what the borrower typed. They are stored and they are not the qualifying figures.

The three products used by these cases:

- Fannie Mae 30-year conventional (`FANNIE_MAE:CONV_30YR_FIXED`): 40% cap, paystub within 30 days, two years of W-2s, two months of statements.
- Freddie Mac 30-year conventional (`FREDDIE_MAC:CONV_30YR_FIXED`): 40% cap in this book, same document windows. These tests expect an automatic decision.
- Non-QM six-month bank statements (`NON_QM:BANK_STMT_6MO_ALT`): 43% cap, six continuous months, income from recurring payroll deposits.

X04, X05, and L04 are scans. Reading them needs Tesseract OCR 5 installed on the computer. The published answers below are the answers when that scan can be read. Without the program, those three files stop because the page could not be read.

## Index

| Case | Borrower | Product | Published result | Reason |
| --- | --- | --- | --- | --- |
| TC01_tier1_happy_path | Claire E. Bennett | FANNIE_MAE:CONV_30YR_FIXED | Qualified | `PASS_STRAIGHT_THROUGH` |
| TC02_clean_6mo_bank_statement_wow_path | Marcus A. Holloway | NON_QM:BANK_STMT_6MO_ALT | Declined | `FAIL_DTI_EXCEEDED` |
| TC03_low_dpi_credit_union_photo_gate | Marcus A. Holloway | FANNIE_MAE:CONV_30YR_FIXED | Paused | `ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED` |
| TC04_incomplete_2_of_6_months_gate | Marcus A. Holloway | NON_QM:BANK_STMT_6MO_ALT | Paused | `ERR_INSUFFICIENT_STATEMENT_HISTORY` |
| TC05_one_time_bonus_spike_normalization | Devon K. Brooks | FANNIE_MAE:CONV_30YR_FIXED | Declined | `FAIL_DTI_EXCEEDED_AFTER_SPIKE_NORMALIZATION` |
| TC06_multi_year_seasonal_income_validation | Marcus A. Holloway | FANNIE_MAE:CONV_30YR_FIXED | Qualified | `PASS_SEASONAL_INCOME_VALIDATED` |
| TC07_non_borrowing_spouse_exclusion | Marcus A. Holloway | FREDDIE_MAC:CONV_30YR_FIXED | Qualified | `PASS_NON_BORROWING_SPOUSE_EXCLUDED` |
| TC08_tampered_ledger_and_paystub_rejection | Victor R. Sterling | FANNIE_MAE:CONV_30YR_FIXED | Declined | `ERR_LEDGER_MATH_MISMATCH` |
| TC09_non_contiguous_date_gap | Marcus A. Holloway | NON_QM:BANK_STMT_6MO_ALT | Paused | `ERR_NON_CONTIGUOUS_STATEMENT_GAP` |
| TC10_unverified_1yr_seasonal_income | Marcus A. Holloway | FANNIE_MAE:CONV_30YR_FIXED | Declined | `FAIL_DTI_EXCEEDED_SEASONAL_HISTORY_INSUFFICIENT` |
| TC11_asset_shortfall_cash_to_close | Claire E. Bennett | FANNIE_MAE:CONV_30YR_FIXED | Declined | `FAIL_INSUFFICIENT_ASSETS_CASH_TO_CLOSE` |
| TC12_undisclosed_recurring_debt_detection | Marcus A. Holloway | FANNIE_MAE:CONV_30YR_FIXED | Qualified | `PASS_WITH_UNDISCLOSED_DEBT_INCLUDED` |
| TC13_exact_duplicate_file_ignored | Marcus A. Holloway | FANNIE_MAE:CONV_30YR_FIXED | Qualified | `PASS_WITH_UNDISCLOSED_DEBT_INCLUDED` |
| X01_nonqm_layout_A_northwind_qualifies | Jennifer Johnson | NON_QM:BANK_STMT_6MO_ALT | Qualified | `PASS_BANK_STATEMENT_CLUSTERING` |
| X02_nonqm_layout_B_credit_union_two_accounts | Karen Calhoun | NON_QM:BANK_STMT_6MO_ALT | Qualified | `PASS_BANK_STATEMENT_CLUSTERING` |
| X03_nonqm_layout_D_legacy_dti_fail | Allison Kim | NON_QM:BANK_STMT_6MO_ALT | Declined | `FAIL_DTI_EXCEEDED` |
| X04_nonqm_scan_unverifiable_held | Jennifer Johnson | NON_QM:BANK_STMT_6MO_ALT | Paused | `ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED` |
| X05_nonqm_clean_scan_accepted | Jennifer Johnson | NON_QM:BANK_STMT_6MO_ALT | Qualified | `PASS_BANK_STATEMENT_CLUSTERING` |
| X06_nonqm_missing_july_gap | Karen Calhoun | NON_QM:BANK_STMT_6MO_ALT | Paused | `ERR_NON_CONTIGUOUS_STATEMENT_GAP` |
| X07_fannie_salaried_qualifies | Jennifer Johnson | FANNIE_MAE:CONV_30YR_FIXED | Qualified | `PASS_STRAIGHT_THROUGH` |
| X08_fannie_overtime_short_history_excluded | Karen Calhoun | FANNIE_MAE:CONV_30YR_FIXED | Qualified | `PASS_STRAIGHT_THROUGH` |
| X09_fannie_overtime_two_year_history_counted | Jennifer Johnson | FANNIE_MAE:CONV_30YR_FIXED | Qualified | `PASS_STRAIGHT_THROUGH` |
| X10_fannie_stale_paystub_vs_application_date | Jennifer Johnson | FANNIE_MAE:CONV_30YR_FIXED | Paused | `ERR_INSUFFICIENT_DOCUMENTATION` |
| X11_paystub_w2_employer_conflict_review | Allison Kim | FANNIE_MAE:CONV_30YR_FIXED | Paused | `REVIEW_PAYSTUB_W2_CONFLICT` |
| X12_freddie_salaried_dti_over_cap | Allison Kim | FREDDIE_MAC:CONV_30YR_FIXED | Declined | `FAIL_DTI_EXCEEDED` |
| X13_self_employed_rising_schedule_c_averaged | Jennifer Johnson | FANNIE_MAE:CONV_30YR_FIXED | Qualified | `PASS_STRAIGHT_THROUGH` |
| X14_self_employed_declining_schedule_c_review | Jennifer Johnson | FANNIE_MAE:CONV_30YR_FIXED | Paused | `REVIEW_DECLINING_SELF_EMPLOYMENT_INCOME` |
| X15_self_employed_one_year_only | Jennifer Johnson | FANNIE_MAE:CONV_30YR_FIXED | Paused | `ERR_INSUFFICIENT_DOCUMENTATION` |
| X16_business_statements_only_not_income | Taylor Brooks | FANNIE_MAE:CONV_30YR_FIXED | Paused | `ERR_INSUFFICIENT_DOCUMENTATION` |
| X17_fannie_overtime_declining_review | Jennifer Johnson | FANNIE_MAE:CONV_30YR_FIXED | Paused | `REVIEW_DECLINING_VARIABLE_INCOME` |
| X18_fannie_ytd_base_below_rate_review | Jennifer Johnson | FANNIE_MAE:CONV_30YR_FIXED | Paused | `REVIEW_YTD_BASE_INCONSISTENT` |
| X19_paystub_name_not_a_borrower_review | Karen Calhoun | FANNIE_MAE:CONV_30YR_FIXED | Paused | `REVIEW_BORROWER_IDENTITY_MISMATCH` |
| X20_biweekly_stubs_21_days_apart_review | Jennifer Johnson | FANNIE_MAE:CONV_30YR_FIXED | Paused | `REVIEW_PAY_FREQUENCY_CONFLICT` |
| X21_w2_vs_irs_transcript_mismatch_review | Allison Kim | FANNIE_MAE:CONV_30YR_FIXED | Paused | `REVIEW_W2_TRANSCRIPT_MISMATCH` |
| X22_self_employed_business_loss_review | Jennifer Johnson | FANNIE_MAE:CONV_30YR_FIXED | Paused | `REVIEW_SELF_EMPLOYMENT_LOSS` |
| X23_unsupported_income_type_review | Karen Calhoun | FANNIE_MAE:CONV_30YR_FIXED | Paused | `REVIEW_UNSUPPORTED_INCOME_TYPE` |
| X24_two_biweekly_stubs_and_matching_transcript_qualify | Jennifer Johnson | FANNIE_MAE:CONV_30YR_FIXED | Qualified | `PASS_STRAIGHT_THROUGH` |
| L01_chris_curtis_northwind_cash_short | Chris Curtis | FANNIE_MAE:CONV_30YR_FIXED | Declined | `FAIL_INSUFFICIENT_ASSETS_CASH_TO_CLOSE` |
| L02_amber_garrison_credit_union_qualifies | Amber Garrison | FANNIE_MAE:CONV_30YR_FIXED | Qualified | `PASS_STRAIGHT_THROUGH` |
| L03_justin_mccormick_pinecrest_dti_over | Justin Mccormick | FANNIE_MAE:CONV_30YR_FIXED | Declined | `FAIL_DTI_EXCEEDED` |
| L04_chris_curtis_scanned_copies_held | Chris Curtis | FANNIE_MAE:CONV_30YR_FIXED | Paused | `ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED` |
| L05_jordan_taylor_one_month_statement | Jordan Taylor | FANNIE_MAE:CONV_30YR_FIXED | Paused | `ERR_INSUFFICIENT_DOCUMENTATION` |
| L06_amber_garrison_pay_not_in_deposits_review | Amber Garrison | FANNIE_MAE:CONV_30YR_FIXED | Paused | `REVIEW_PAYSTUB_DEPOSIT_MISMATCH` |

## Official

### TC01_tier1_happy_path

**What this case is testing.** This is the clean digital file. Nothing is uploaded as a page. Income comes from a Plaid payroll feed, and cash comes from a Plaid asset feed, so both numbers are already structured and the page reader is never asked to guess.

Claire E. Bennett states $11,200 a month and $132,500 in assets. The payroll feed's regular pay is $11,200 a month, so qualifying income is $11,200. The asset feed's checking balance of $34,500 plus the brokerage balance of $98,000 is $132,500. Those feed balances are used instead of bank-statement balances. They are not added on top of statements, and there are no statements on this file.

The credit report lists one debt: Honda Finance, an auto installment, unpaid balance $11,000, monthly payment $340. The representative score is 780. The score is stored and is not a cutoff.

Housing (PITI) is $2,158.38 principal and interest + $450 taxes + $140 insurance + $0 association dues = $2,748.38. Debts plus housing are $340 + $2,748.38 = $3,088.38. Divided by $11,200 that is 27.57%, under the 40% conventional cap.

Cash to close is the $450,000 price minus the $360,000 loan, plus $9,000 estimated closing costs, which is $99,000. Verified cash of $132,500 covers it.

Because the income came from a vendor payroll feed, the published answer also marks GSE relief as eligible and records the sandbox audit token act_sandbox_fannie_du_9948102a7b. A file built only from uploaded PDFs does not get that relief flag.

**The loan.** LN-TC01. Source system Blend_POS_v4.2. Submitted 2026-12-03T10:00:00Z. Lender LEND-DAL-019. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $360,000.00. Price $450,000.00. Estimated closing costs $9,000.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $99,000.00. Principal and interest $2,158.38. Property taxes $450.00. Homeowners insurance $140.00. Association dues $0.00. total housing payment $2,748.38.

**The people.**

- Claire E. Bennett (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 2219, stated monthly income $11,200.00, stated liquid assets $132,500.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 780. The score is stored and is not a cutoff.

- TRD-01: Honda Finance, account type AUTO_INSTALLMENT, unpaid balance $11,000.00, monthly payment $340.00, owed by APP-01.

**Digital feeds.**

- FEED-01: Plaid, type OPEN_BANKING_VOA, for APP-01, file `tier1_feeds/plaid_asset_report_TC01.json`.
- FEED-02: Plaid, type PAYROLL_DIRECT, for APP-01, file `tier1_feeds/plaid_payroll_income_TC01.json`.

**Uploaded documents.**

- None. This package has no uploaded pages.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_STRAIGHT_THROUGH
- GSE relief eligible: yes
- Audit copy token: act_sandbox_fannie_du_9948102a7b
- Gross monthly qualifying income: $11,200.00
- Verified liquid assets: $132,500.00
- Required cash to close: $99,000.00
- Debt-to-income: 27.57%

### TC02_clean_6mo_bank_statement_wow_path

**What this case is testing.** This is the six-month bank-statement program, and it is declined for debt-to-income even though the statements are complete and the cash is enough.

Marcus A. Holloway states $9,500 a month. That typed figure is ignored. There is no paystub and no payroll feed. Income is the average of recurring payroll deposits on the checking statements for May, June, July, August, September, and October 2026, plus an October savings statement for the cash.

The checking statements show twelve payroll deposits of $2,890 (two a month). A $1,000 internal transfer and a $350 Zelle credit are on the statements and are left out of income. Twelve times $2,890 is $34,680 over six months, which is $5,780 a month. Treating one $2,890 deposit as if it were gross biweekly pay (2,890 × 26 / 12 = $6,261.67) is the wrong method. That older figure is not the answer, and it still would not have cleared the cap.

The credit report already lists Toyota Financial Services at $410 a month (unpaid balance $14,200). The matching auto debit on the statements is the same debt, so it is not added a second time. Housing is $1,918.56 + $410 taxes + $130 insurance = $2,458.56. Payments are $410 + $2,458.56 = $2,868.56. Divided by $5,780 that is 49.63%, over the Non-QM cap of 43%.

Cash is not the problem. October checking ends at $78,180 and savings at $67,215, together $145,395. Cash to close is $400,000 − $320,000 + $8,500 = $88,500. The file is declined for the ratio, so cash is not a second reason. The score of 755 is stored and unused. There is no tradeline besides the Toyota loan.

**The loan.** LN-TC02. Source system ICE_Encompass. Submitted 2026-12-03T10:15:00Z. Lender LEND-DAL-019. Investor and product: Non-QM six-month bank-statement program. Debt-to-income cap 43%. No paystub-day requirement and no W-2-year requirement. Six continuous months of statements. Income is the average of recurring payroll deposits.

Purpose PURCHASE. Loan amount $320,000.00. Price $400,000.00. Estimated closing costs $8,500.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $88,500.00. Principal and interest $1,918.56. Property taxes $410.00. Homeowners insurance $130.00. Association dues $0.00. total housing payment $2,458.56.

**The people.**

- Marcus A. Holloway (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 7392, stated monthly income $9,500.00, stated liquid assets $145,395.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 755. The score is stored and is not a cutoff.

- TRD-01: Toyota Financial Services, account type AUTO_INSTALLMENT, unpaid balance $14,200.00, monthly payment $410.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202605.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202606.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202607.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202608.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202609.pdf`.
- DOC-06: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202610.pdf`.
- DOC-07: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_savings_202610.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: REJECTED
- Reason code: FAIL_DTI_EXCEEDED
- Gross monthly qualifying income: $5,780.00
- Verified liquid assets: $145,395.00
- Required cash to close: $88,500.00
- Debt-to-income: 49.63%
- Answer-key note: Corrected after reading the statements. Twelve $2,890 payroll deposits over May-Oct 2026 average $5,780.00 a month once the $1,000 internal transfer and $350 Zelle credit are excluded. Checking $78,180.00 plus savings $67,215.00 is $145,395.00 and covers $88,500 cash to close, but debts of $410 plus PITI of $2,458.56 produce 49.63% DTI, over the Non-QM 43% cap. The earlier $6,261.67 figure annualized the net deposit as if it were gross biweekly pay and still would not have cleared 43%.

### TC03_low_dpi_credit_union_photo_gate

**What this case is testing.** This tests the photo gate. The only uploaded evidence is a low-resolution phone photo of a Des Moines Community Credit Union statement for October 2026 (des_moines_cu_low_dpi_photo.jpg). The image scores under the 0.90 confidence floor. The desk must not read dollars off that photo and must not invent a statement.

The package also carries an Equifax The Work Number feed. That feed is not allowed to rescue the file. The illegible upload pauses the case first, with a request for a clear PDF or a high-resolution scan. The published missing-item sentence names DOC-01.

The credit report has no tradelines. Stated income is $8,333.33 and stated assets are $48,584.12. Neither is used, because the file never reaches the income math. The score of 755 is stored and unused. The outcome is a document request, not a decline for debt-to-income.

**The loan.** LN-TC03. Source system Blend_POS_v4.2. Submitted 2026-12-03T10:30:00Z. Lender LEND-DAL-019. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $320,000.00. Price $400,000.00. Estimated closing costs $8,500.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $88,500.00. Principal and interest $1,918.56. Property taxes $410.00. Homeowners insurance $130.00. Association dues $0.00. total housing payment $2,458.56.

**The people.**

- Marcus A. Holloway (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 7392, stated monthly income $8,333.33, stated liquid assets $48,584.12.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 755. The score is stored and is not a cutoff.

- None. An empty tradeline list is a complete report whose bureau debts are zero.

**Digital feeds.**

- FEED-01: Equifax_The_Work_Number, type VOE_VOI, for APP-01, file `tier1_feeds/equifax_twn_voe_APP01_20261203.json`.

**Uploaded documents.**

- DOC-01: BANK_STATEMENT for APP-01, `tier2_docs/mobile_photos/des_moines_cu_low_dpi_photo.jpg`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED
- What to ask for: Des Moines Community Credit Union Oct 2026 Statement (DOC-01) failed OCR legibility threshold; request clear PDF or high-DPI scan.

### TC04_incomplete_2_of_6_months_gate

**What this case is testing.** This tests a short statement history on the six-month bank-statement product. Only two checking statements are uploaded: September 2026 and October 2026. The product requires six consecutive months. May, June, July, and August 2026 are missing.

The desk pauses the file and names those four months. It does not average the two months it has and then decline the loan. There is no payroll feed, no paystub, and no tradeline. Stated income of $8,333.33 and stated assets of $78,180 stay on the application and are not the qualifying figures. The score of 755 is unused.

**The loan.** LN-TC04. Source system Blend_POS_v4.2. Submitted 2026-12-03T10:45:00Z. Lender LEND-DAL-019. Investor and product: Non-QM six-month bank-statement program. Debt-to-income cap 43%. No paystub-day requirement and no W-2-year requirement. Six continuous months of statements. Income is the average of recurring payroll deposits.

Purpose PURCHASE. Loan amount $320,000.00. Price $400,000.00. Estimated closing costs $8,500.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $88,500.00. Principal and interest $1,918.56. Property taxes $410.00. Homeowners insurance $130.00. Association dues $0.00. total housing payment $2,458.56.

**The people.**

- Marcus A. Holloway (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 7392, stated monthly income $8,333.33, stated liquid assets $78,180.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 755. The score is stored and is not a cutoff.

- None. An empty tradeline list is a complete report whose bureau debts are zero.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202609.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202610.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: ERR_INSUFFICIENT_STATEMENT_HISTORY
- What to ask for: Missing 4 consecutive monthly checking statements (May 2026 – August 2026) required by NON_QM:BANK_STMT_6MO_ALT.

### TC05_one_time_bonus_spike_normalization

**What this case is testing.** This tests a one-time bonus. Devon K. Brooks states $7,000 a month. Two paystubs are on the file, dated around October 31 and November 30, 2026. The gross on the stub that includes the bonus looks like a $7,000 month. The stub labels the extra as a one-time bonus, so qualifying income is the $4,000 base. The $7,000 figure is stored as the income that was not used.

The credit report lists Capital One Auto, unpaid balance $12,000, payment $320. Housing is $1,678.74 + $350 taxes + $115 insurance = $2,143.74. Payments are $320 + $2,143.74 = $2,463.74. Divided by $4,000 that is 61.59%, over the 40% cap. The reason says the ratio is over after the spike was removed, so a reader can see that counting the bonus would have been the wrong income.

Year-to-date pay that sits above the current rate is treated as a pay cut already reflected in the current base. This file is declined for the ratio. It is not paused for a year-to-date review. The only bank statement attached is holloway_savings_202610.pdf. Cash is not the published result, because the ratio fails first. Stated assets are $85,000. The score is 730 and is unused.

**The loan.** LN-TC05. Source system Blend_POS_v4.2. Submitted 2026-12-03T11:00:00Z. Lender LEND-DAL-019. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $280,000.00. Price $350,000.00. Estimated closing costs $7,500.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $77,500.00. Principal and interest $1,678.74. Property taxes $350.00. Homeowners insurance $115.00. Association dues $0.00. total housing payment $2,143.74.

**The people.**

- Devon K. Brooks (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 5512, stated monthly income $7,000.00, stated liquid assets $85,000.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 730. The score is stored and is not a cutoff.

- TRD-01: Capital One Auto, account type AUTO_INSTALLMENT, unpaid balance $12,000.00, monthly payment $320.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `tier2_docs/paystubs/spike_borrower_paystub_20261031.pdf`.
- DOC-02: PAYSTUB for APP-01, `tier2_docs/paystubs/spike_borrower_paystub_20261130.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_savings_202610.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: REJECTED
- Reason code: FAIL_DTI_EXCEEDED_AFTER_SPIKE_NORMALIZATION
- Normalized gross monthly income: $4,000.00
- Stated income that was not used: $7,000.00
- Debt-to-income: 61.59%

### TC06_multi_year_seasonal_income_validation

**What this case is testing.** This tests seasonal wages that have the two-year history the product requires. Marcus A. Holloway has a primary job and a second, seasonal job.

The primary job is documented with two paystubs (November 15 and November 30, 2026), base W-2s for 2024 and 2025, an Equifax The Work Number feed, and IRS transcripts for 2024 and 2025 (uploaded pages and a Halcyon transcript feed). The primary employer's W-2 is not stacked on top of the paystub or the payroll feed. Base qualifying income from that job is $8,333.33 a month.

The seasonal job is documented with a 2024 seasonal W-2 and a 2025 seasonal W-2. Two separate tax years is enough. The seasonal wages are $25,000 a year, which is $2,083.33 a month, and they are added. Qualifying income is $8,333.33 + $2,083.34 = $10,416.67. The joint transcript covers both the borrower and a spouse's wages where that applies, so this file is not paused for a transcript mismatch.

Toyota Financial is $410 a month. Housing is $2,518.11 + $546.88 taxes + $165 insurance + $45 association dues = $3,274.99. Payments are $410 + $3,274.99 = $3,684.99. Divided by $10,416.67 that is 35.38%, under 40%.

Cash uses the September and October checking statements and the October savings statement: $145,395. Cash to close is $525,000 − $420,000 + $10,850 = $115,850, which the cash covers. The score is 762 and is unused. Stated income of $10,416.67 happens to match the verified total. The desk still builds that total from the documents, not from the typed amount.

**The loan.** LN-TC06. Source system Blend_POS_v4.2. Submitted 2026-12-03T11:15:00Z. Lender LEND-DAL-019. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $420,000.00. Price $525,000.00. Estimated closing costs $10,850.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $115,850.00. Principal and interest $2,518.11. Property taxes $546.88. Homeowners insurance $165.00. Association dues $45.00. total housing payment $3,274.99.

**The people.**

- Marcus A. Holloway (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 7392, stated monthly income $10,416.67, stated liquid assets $145,395.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 762. The score is stored and is not a cutoff.

- TRD-01: Toyota Financial Services, account type AUTO_INSTALLMENT, unpaid balance $14,200.00, monthly payment $410.00, owed by APP-01.

**Digital feeds.**

- FEED-01: Equifax_The_Work_Number, type VOE_VOI, for APP-01, file `tier1_feeds/equifax_twn_voe_APP01_20261203.json`.
- FEED-02: Halcyon_IRS, type IRS_TRANSCRIPT, for APP-01, file `tier1_feeds/halcyon_irs_transcript_APP01_20261203.json`.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `tier2_docs/paystubs/holloway_m_paystub_20261115.pdf`.
- DOC-02: PAYSTUB for APP-01, `tier2_docs/paystubs/holloway_m_paystub_20261130.pdf`.
- DOC-03: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2024_base.pdf`.
- DOC-04: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2025_base.pdf`.
- DOC-05: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2024_seasonal.pdf`.
- DOC-06: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2025_seasonal.pdf`.
- DOC-07: TAX_DOCUMENT for APP-01, `tier2_docs/tax_docs/holloway_irs_transcript_2024.pdf`.
- DOC-08: TAX_DOCUMENT for APP-01, `tier2_docs/tax_docs/holloway_irs_transcript_2025.pdf`.
- DOC-09: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202609.pdf`.
- DOC-10: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202610.pdf`.
- DOC-11: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_savings_202610.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_SEASONAL_INCOME_VALIDATED
- Gross monthly qualifying income: $10,416.67
- Verified liquid assets: $145,395.00
- Required cash to close: $115,850.00
- Debt-to-income: 35.38%

### TC07_non_borrowing_spouse_exclusion

**What this case is testing.** This tests a spouse who is on the title and on the credit report, but is not a borrower on the note.

Marcus A. Holloway is the primary borrower, employed, on title, last four 7392, stated income $8,333.33. David R. Holloway is the non-borrowing spouse, unemployed, also on title, last four 6054, stated income $0 and stated assets $0.

Two tradelines are on the TransUnion tri-merge pulled 2026-12-03. TRD-01 is Toyota Financial Services, auto installment, balance $14,200, payment $410, owed by the borrower. TRD-02 is Capital One Venture, revolving, balance $15,000, payment $450, owed by the spouse. The spouse's $450 is listed and left out of the ratio. The published answer names the excluded id TRD-02.

Qualifying income is $8,333.33 from the paystubs (November 15 and November 30) and the Work Number feed, with 2024 and 2025 base W-2s on the file. Housing is $2,098.43 + $440 taxes + $135 insurance = $2,673.43. Counted payments are $410 + $2,673.43 = $3,083.43. Divided by $8,333.33 that is 37.00%, under the 40% Freddie Mac cap in this book. If the spouse's $450 had been included, the ratio would be higher. The reason is the spouse exclusion, not a generic pass.

This is a Freddie Mac conventional loan. The written rulebook marks Freddie Mac rules as unconfirmed, which would send every Freddie Mac file to a person. This test expects an automatic qualification, and the desk follows the test. Checking and savings statements are on the file for cash. The score is 762 and is unused.

**The loan.** LN-TC07. Source system Blend_POS_v4.2. Submitted 2026-12-03T11:30:00Z. Lender LEND-DAL-019. Investor and product: Freddie Mac 30-year conventional. Debt-to-income cap in this book is 40%. The same document windows as the Fannie Mae 30-year product. The written rulebook marks Freddie Mac rules unconfirmed; these tests still expect an automatic decision.

Purpose PURCHASE. Loan amount $350,000.00. Price $440,000.00. Estimated closing costs $9,000.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $99,000.00. Principal and interest $2,098.43. Property taxes $440.00. Homeowners insurance $135.00. Association dues $0.00. total housing payment $2,673.43.

**The people.**

- Marcus A. Holloway (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 7392, stated monthly income $8,333.33, stated liquid assets $145,395.00.
- David R. Holloway (APP-02), role Non Borrowing Spouse, employment status UNEMPLOYED, on title: yes, last four 6054, stated monthly income $0.00, stated liquid assets $0.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 762. The score is stored and is not a cutoff.

- TRD-01: Toyota Financial Services, account type AUTO_INSTALLMENT, unpaid balance $14,200.00, monthly payment $410.00, owed by APP-01.
- TRD-02: Capital One Venture, account type REVOLVING_CREDIT, unpaid balance $15,000.00, monthly payment $450.00, owed by APP-02.

**Digital feeds.**

- FEED-01: Equifax_The_Work_Number, type VOE_VOI, for APP-01, file `tier1_feeds/equifax_twn_voe_APP01_20261203.json`.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `tier2_docs/paystubs/holloway_m_paystub_20261115.pdf`.
- DOC-02: PAYSTUB for APP-01, `tier2_docs/paystubs/holloway_m_paystub_20261130.pdf`.
- DOC-03: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2024_base.pdf`.
- DOC-04: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2025_base.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202609.pdf`.
- DOC-06: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202610.pdf`.
- DOC-07: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_savings_202610.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_NON_BORROWING_SPOUSE_EXCLUDED
- Gross monthly qualifying income: $8,333.33
- Excluded tradeline ids: TRD-02
- Debt-to-income: 37.0%

### TC08_tampered_ledger_and_paystub_rejection

**What this case is testing.** This tests a statement whose printed total does not match its own rows, together with a paystub whose net pay does not show up as a deposit.

Victor R. Sterling states $8,500 a month and $90,000 in assets. The credit report has no tradelines. The score is 710 and is unused. Two documents are uploaded: a paystub dated around November 30, 2026, and an October 2026 checking statement.

On that statement the rows add to $6,090 and the printed ending balance is $46,090. The difference is $40,000. Beginning balance plus credits minus debits must equal the printed ending balance within a penny. The reader is required to copy the printed ending balance. It must not repair the total so the page will tie. The mismatch declines the file with ERR_LEDGER_MATH_MISMATCH. That reason is treated as a file that needs investigation.

A second problem is recorded and does not replace the first. The paystub's net pay does not match a payroll deposit on the statement. That secondary flag is ERR_PAYSTUB_ACH_DEPOSIT_MISMATCH. The written rulebook would send a suspicious document to review rather than treat it as proof of fraud. This sponsor test expects a decline, and the desk declines it. The published answer has no qualifying income and no DTI, because the ledger failure is the decision.

**The loan.** LN-TC08. Source system Blend_POS_v4.2. Submitted 2026-12-03T11:45:00Z. Lender LEND-DAL-019. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $300,000.00. Price $375,000.00. Estimated closing costs $8,000.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $83,000.00. Principal and interest $1,798.65. Property taxes $380.00. Homeowners insurance $120.00. Association dues $0.00. total housing payment $2,298.65.

**The people.**

- Victor R. Sterling (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 8840, stated monthly income $8,500.00, stated liquid assets $90,000.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 710. The score is stored and is not a cutoff.

- None. An empty tradeline list is a complete report whose bureau debts are zero.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `tier2_docs/paystubs/tampered_paystub_20261130.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/tampered_checking_mismatch_202610.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: REJECTED
- Reason code: ERR_LEDGER_MATH_MISMATCH
- Secondary flags: ERR_PAYSTUB_ACH_DEPOSIT_MISMATCH

### TC09_non_contiguous_date_gap

**What this case is testing.** This tests a hole in the middle of a statement window. The product still needs six continuous months. Five checking statements are uploaded: May, June, August, September, and October 2026. July is not there. The months on either side of the hole are present, so this is a gap, not merely a short history.

The desk pauses the file and asks for the July 2026 checking statement. It does not average the five months and continue. There is no tradeline, no payroll feed, and no paystub. Stated income is $8,333.33 and stated assets are $78,180. The score is 755. None of those become the decision. Compare this with TC04, which is missing the first four months of the same window, and with TC02, which has all six months and then fails the ratio.

**The loan.** LN-TC09. Source system ICE_Encompass. Submitted 2026-12-03T12:00:00Z. Lender LEND-DAL-019. Investor and product: Non-QM six-month bank-statement program. Debt-to-income cap 43%. No paystub-day requirement and no W-2-year requirement. Six continuous months of statements. Income is the average of recurring payroll deposits.

Purpose PURCHASE. Loan amount $320,000.00. Price $400,000.00. Estimated closing costs $8,500.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $88,500.00. Principal and interest $1,918.56. Property taxes $410.00. Homeowners insurance $130.00. Association dues $0.00. total housing payment $2,458.56.

**The people.**

- Marcus A. Holloway (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 7392, stated monthly income $8,333.33, stated liquid assets $78,180.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 755. The score is stored and is not a cutoff.

- None. An empty tradeline list is a complete report whose bureau debts are zero.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202605.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202606.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202608.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202609.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202610.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: ERR_NON_CONTIGUOUS_STATEMENT_GAP
- What to ask for: Missing July 2026 checking statement (gap detected between June 2026 and August 2026).

### TC10_unverified_1yr_seasonal_income

**What this case is testing.** This is the same borrower, the same loan size, and the same housing payment as TC06, with one change that matters: the seasonal job has only one tax year.

The 2025 seasonal W-2 shows $25,000. There is no 2024 seasonal W-2. Fannie Mae's seasonal rule in this book (B3-3.3-08) requires two years, so the $25,000 is excluded. The stated income of $10,416.67 includes that seasonal amount. Qualifying income stays at the base-job figure of $8,333.33, from the November paystubs, the 2024 and 2025 base W-2s, and the Work Number feed. There is no Halcyon feed and no uploaded transcript on this file.

Toyota remains $410 a month. Housing is still $3,274.99, including $45 of association dues. Payments are $410 + $3,274.99 = $3,684.99. Divided by $8,333.33 that is 44.22%, over the 40% cap. The reason says the ratio is over because the seasonal year could not count. Cash from the checking and savings statements is not the decision, because the ratio fails first. The score is 762 and is unused.

**The loan.** LN-TC10. Source system Blend_POS_v4.2. Submitted 2026-12-03T12:15:00Z. Lender LEND-DAL-019. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $420,000.00. Price $525,000.00. Estimated closing costs $10,850.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $115,850.00. Principal and interest $2,518.11. Property taxes $546.88. Homeowners insurance $165.00. Association dues $45.00. total housing payment $3,274.99.

**The people.**

- Marcus A. Holloway (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 7392, stated monthly income $10,416.67, stated liquid assets $145,395.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 762. The score is stored and is not a cutoff.

- TRD-01: Toyota Financial Services, account type AUTO_INSTALLMENT, unpaid balance $14,200.00, monthly payment $410.00, owed by APP-01.

**Digital feeds.**

- FEED-01: Equifax_The_Work_Number, type VOE_VOI, for APP-01, file `tier1_feeds/equifax_twn_voe_APP01_20261203.json`.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `tier2_docs/paystubs/holloway_m_paystub_20261115.pdf`.
- DOC-02: PAYSTUB for APP-01, `tier2_docs/paystubs/holloway_m_paystub_20261130.pdf`.
- DOC-03: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2024_base.pdf`.
- DOC-04: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2025_base.pdf`.
- DOC-05: W2 for APP-01, `tier2_docs/w2s/first_year_seasonal_w2_2025.pdf`.
- DOC-06: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202609.pdf`.
- DOC-07: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202610.pdf`.
- DOC-08: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_savings_202610.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: REJECTED
- Reason code: FAIL_DTI_EXCEEDED_SEASONAL_HISTORY_INSUFFICIENT
- Gross monthly qualifying income: $8,333.33
- Why income was excluded: 2025 seasonal W-2 ($25,000) lacks required 2-year history under Fannie Mae B3-3.3-08.
- Debt-to-income: 44.22%

### TC11_asset_shortfall_cash_to_close

**What this case is testing.** This is TC01's income file on a more expensive purchase, so debt-to-income passes and cash to close does not.

Claire E. Bennett again has the Plaid payroll feed at $11,200 a month and the same Plaid asset feed: checking $34,500 plus brokerage $98,000 = $132,500. There are still no uploaded pages. Honda Finance is still $340 a month on an $11,000 balance. The score is still 780 and is still unused.

The loan amount is still $360,000, but the price is $540,000 and estimated closing costs are $11,500. Cash to close is $540,000 − $360,000 + $11,500 = $191,500. The shortfall is $191,500 − $132,500 = $59,000.

Housing is $2,158.38 + $540 taxes + $150 insurance = $2,848.38. Payments are $340 + $2,848.38 = $3,188.38. Divided by $11,200 that is 28.47%, under 40%. Cash is checked only after the ratio passes, and that is the decline. The published answer includes the shortfall amount. It does not include the GSE-relief token that TC01 carries.

**The loan.** LN-TC11. Source system Blend_POS_v4.2. Submitted 2026-12-03T12:30:00Z. Lender LEND-DAL-019. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $360,000.00. Price $540,000.00. Estimated closing costs $11,500.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $191,500.00. Principal and interest $2,158.38. Property taxes $540.00. Homeowners insurance $150.00. Association dues $0.00. total housing payment $2,848.38.

**The people.**

- Claire E. Bennett (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 2219, stated monthly income $11,200.00, stated liquid assets $132,500.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 780. The score is stored and is not a cutoff.

- TRD-01: Honda Finance, account type AUTO_INSTALLMENT, unpaid balance $11,000.00, monthly payment $340.00, owed by APP-01.

**Digital feeds.**

- FEED-01: Plaid, type OPEN_BANKING_VOA, for APP-01, file `tier1_feeds/plaid_asset_report_TC01.json`.
- FEED-02: Plaid, type PAYROLL_DIRECT, for APP-01, file `tier1_feeds/plaid_payroll_income_TC01.json`.

**Uploaded documents.**

- None. This package has no uploaded pages.

**Published answer.** Every field stored for this case:

- Outcome: REJECTED
- Reason code: FAIL_INSUFFICIENT_ASSETS_CASH_TO_CLOSE
- Gross monthly qualifying income: $11,200.00
- Debt-to-income: 28.47%
- Verified liquid assets: $132,500.00
- Required cash to close: $191,500.00
- Asset shortfall: $59,000.00

### TC12_undisclosed_recurring_debt_detection

**What this case is testing.** This tests a loan payment that is on the bank statements and missing from the credit report.

Marcus A. Holloway's TransUnion tri-merge, pulled 2026-12-03, has no tradelines. The score is 762 and is unused. Income is $8,333.33 from the November 15 and November 30 paystubs, the 2024 and 2025 base W-2s, and the Work Number feed. Stated income matches that figure and is not what the desk uses.

The September and October checking statements show a repeating debit to Toyota Financial for an auto payment of $410, in at least two different months, for the same payee and the same amount. Groceries, utilities, and rent would be skipped. This row is a debt payment, and it is not already a tradeline, so it is added. The published discovered debt is payee TOYOTA FINANCIAL AUTO PMT, $410 a month.

Housing is $2,278.29 + $475 taxes + $145 insurance = $2,898.29. Payments are $410 + $2,898.29 = $3,308.29. Divided by $8,333.33 that is 39.70%, still under the 40% cap. The loan qualifies with the hidden debt included. The October savings statement is on the file for cash. Compare this with TC02, where the same $410 Toyota payment is already a tradeline and is not added twice, and where the ratio then fails for a different income.

**The loan.** LN-TC12. Source system Blend_POS_v4.2. Submitted 2026-12-03T12:45:00Z. Lender LEND-DAL-019. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $380,000.00. Price $475,000.00. Estimated closing costs $9,500.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $104,500.00. Principal and interest $2,278.29. Property taxes $475.00. Homeowners insurance $145.00. Association dues $0.00. total housing payment $2,898.29.

**The people.**

- Marcus A. Holloway (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 7392, stated monthly income $8,333.33, stated liquid assets $145,395.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 762. The score is stored and is not a cutoff.

- None. An empty tradeline list is a complete report whose bureau debts are zero.

**Digital feeds.**

- FEED-01: Equifax_The_Work_Number, type VOE_VOI, for APP-01, file `tier1_feeds/equifax_twn_voe_APP01_20261203.json`.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `tier2_docs/paystubs/holloway_m_paystub_20261115.pdf`.
- DOC-02: PAYSTUB for APP-01, `tier2_docs/paystubs/holloway_m_paystub_20261130.pdf`.
- DOC-03: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2024_base.pdf`.
- DOC-04: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2025_base.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202609.pdf`.
- DOC-06: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202610.pdf`.
- DOC-07: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_savings_202610.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_WITH_UNDISCLOSED_DEBT_INCLUDED
- Gross monthly qualifying income: $8,333.33
- Debts found on the statements: TOYOTA FINANCIAL AUTO PMT $410.00 a month
- Debt-to-income: 39.7%

### TC13_exact_duplicate_file_ignored

**What this case is testing.** This is TC12 with one extra upload. DOC-08 is a byte-for-byte copy of the October checking statement, saved under a different file name. The desk compares file contents, not names. The copy is identical, so it is ignored and not read. DOC-06 is used once. The Toyota payment stays $410 a month, not $820, and the income and debt-to-income match TC12. The worksheet says so in plain language, on the decision and on the evidence row for DOC-08.

**The loan.** LN-TC13. Source system Blend_POS_v4.2. Submitted 2026-12-03T13:00:00Z. Lender LEND-DAL-019. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $380,000.00. Price $475,000.00. Estimated closing costs $9,500.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $104,500.00. Principal and interest $2,278.29. Property taxes $475.00. Homeowners insurance $145.00. Association dues $0.00. total housing payment $2,898.29.

**The people.**

- Marcus A. Holloway (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four 7392, stated monthly income $8,333.33, stated liquid assets $145,395.00.

**The credit report.** Bureau TransUnion_TriMerge. Pulled 2026-12-03. Representative score 762. The score is stored and is not a cutoff.

- None. An empty tradeline list is a complete report whose bureau debts are zero.

**Digital feeds.**

- FEED-01: Equifax_The_Work_Number, type VOE_VOI, for APP-01, file `tier1_feeds/equifax_twn_voe_APP01_20261203.json`.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `tier2_docs/paystubs/holloway_m_paystub_20261115.pdf`.
- DOC-02: PAYSTUB for APP-01, `tier2_docs/paystubs/holloway_m_paystub_20261130.pdf`.
- DOC-03: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2024_base.pdf`.
- DOC-04: W2 for APP-01, `tier2_docs/w2s/holloway_m_w2_2025_base.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202609.pdf`.
- DOC-06: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202610.pdf`.
- DOC-07: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_savings_202610.pdf`.
- DOC-08: BANK_STATEMENT for APP-01, `tier2_docs/bank_statements/holloway_checking_202610_exact_copy.pdf`. Same bytes as DOC-06.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_WITH_UNDISCLOSED_DEBT_INCLUDED
- Gross monthly qualifying income: $8,333.33
- Debts found on the statements: TOYOTA FINANCIAL AUTO PMT $410.00 a month
- Debt-to-income: 39.7%
- Duplicate note: DOC-08 (holloway_checking_202610_exact_copy.pdf) is an exact duplicate of DOC-06 (holloway_checking_202610.pdf). The file contents are identical, so DOC-08 was ignored and not read. DOC-06 was used once.

## Extended

### X01_nonqm_layout_A_northwind_qualifies

**What this case is testing.** This is the first of three bank-statement layouts. Layout A prints withdrawals and deposits in separate columns. The program is the six-month Non-QM bank-statement product, whose cap is 43%.

Recurring payroll deposits are clustered by payee across the statement months. Person-to-person transfers and the borrower's own transfers are left out. The published average is $5,459.69 a month. Verified cash is $14,050.14. Cash to close is $7,025.07, and the cash covers it. Debt-to-income is 32.0%, under 43%, so the file qualifies on bank-statement income. This generated file names the bureau as Synthetic and does not carry a representative score or a typed income. The auto tradeline on the report is Lakeside Auto Finance at $385 a month.

**The loan.** LN-X01. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Non-QM six-month bank-statement program. Debt-to-income cap 43%. No paystub-day requirement and no W-2-year requirement. Six continuous months of statements. Income is the average of recurring payroll deposits.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,362.10.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202605_digital.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202606_digital.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202607_digital.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202608_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-06: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_BANK_STATEMENT_CLUSTERING
- Gross monthly qualifying income: $5,459.69
- Verified liquid assets: $14,050.14
- Required cash to close: $7,025.07
- Debt-to-income: 32.0%
- Answer-key note: Layout A (separate withdrawal/deposit columns). Qualifies at about 32% DTI.

### X02_nonqm_layout_B_credit_union_two_accounts

**What this case is testing.** Layout B is a credit-union statement that prints savings and checking together. Money moving between those two accounts is an internal transfer and is not income. Both ending balances count as cash, and they are not double-counted when one transfer shows up on both sides.

Qualifying income from the recurring payroll cluster is $5,209.75 a month. Verified cash is $32,188.61. Cash to close is $16,094.31. Debt-to-income is 36.0%, under the 43% cap, so the file qualifies. This is the layout later reused by the Cedar Ridge sample loan L02.

**The loan.** LN-X02. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Non-QM six-month bank-statement program. Debt-to-income cap 43%. No paystub-day requirement and no W-2-year requirement. Six continuous months of statements. Income is the average of recurring payroll deposits.

Purpose PURCHASE. Loan amount $246,905.69. Price $260,000.00. Estimated closing costs $3,000.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $16,094.31. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,490.51.

**The people.**

- Karen Calhoun (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202605_digital.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202606_digital.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202607_digital.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202608_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202609_digital.pdf`.
- DOC-06: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_BANK_STATEMENT_CLUSTERING
- Gross monthly qualifying income: $5,209.75
- Verified liquid assets: $32,188.61
- Required cash to close: $16,094.31
- Debt-to-income: 36.0%
- Answer-key note: Layout B: savings and checking in one statement. Internal transfers between them are not income; both balances count as assets.

### X03_nonqm_layout_D_legacy_dti_fail

**What this case is testing.** Layout D is an old mainframe statement. Dates look like MMM DD, and negative amounts are marked with a trailing minus instead of a leading minus. The reader still has to recover the rows, the balances, and which amounts are money in versus money out.

The payroll cluster averages $4,130.25 a month. Verified cash is $8,357.60, and cash to close is $4,178.80, so cash is enough. Debt-to-income is 47.5%, over the 43% cap, so the file is declined for the ratio. A trailing minus that was misread as a deposit would have changed both the income and the ledger. The published answer uses the corrected reading.

**The loan.** LN-X03. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Non-QM six-month bank-statement program. Debt-to-income cap 43%. No paystub-day requirement and no W-2-year requirement. Six continuous months of statements. Income is the average of recurring payroll deposits.

Purpose PURCHASE. Loan amount $257,074.84. Price $260,000.00. Estimated closing costs $1,253.64. Cash to close on the purchase formula (price minus loan plus closing costs) is $4,178.80. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,576.87.

**The people.**

- Allison Kim (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202606_digital.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202607_digital.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202608_digital.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202610_digital.pdf`.
- DOC-06: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202611_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: REJECTED
- Reason code: FAIL_DTI_EXCEEDED
- Gross monthly qualifying income: $4,130.25
- Verified liquid assets: $8,357.60
- Required cash to close: $4,178.80
- Debt-to-income: 47.5%
- Answer-key note: Layout D: legacy mainframe, MMM DD dates, trailing-minus negatives. DTI about 47.5% is over the 43% cap.

### X04_nonqm_scan_unverifiable_held

**What this case is testing.** The July statement in an otherwise six-month window is a scan at about 150 to 200 dots per inch. After optical character recognition, the rows do not reconcile to the printed balances. The desk must not guess the missing or garbled figures and must not average the months it can read.

The file is paused with a request for a clearer copy. No qualifying income, cash, or debt-to-income is published, because the calculation is not allowed to proceed on an unreadable month. Reading this scan requires Tesseract OCR 5 on the computer. Without that program the file still cannot be calculated, but the reason reported is that the document could not be read at all.

**The loan.** LN-X04. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Non-QM six-month bank-statement program. Debt-to-income cap 43%. No paystub-day requirement and no W-2-year requirement. Six continuous months of statements. Income is the average of recurring payroll deposits.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,362.10.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202605_digital.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202606_digital.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202607_scanned.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202608_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-06: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED
- Answer-key note: The July statement is a 150-200 dpi scan whose rows do not reconcile after OCR. The engine must not guess figures; it asks for a better copy.

### X05_nonqm_clean_scan_accepted

**What this case is testing.** This is the same borrower and the same numbers as X01, with one change: the August statement is a scan rather than a text PDF. The scan is clean enough that the rows reconcile. A readable scan is allowed to supply the same figures a text PDF would.

The published result therefore matches X01 exactly: income $5,459.69, cash $14,050.14, cash to close $7,025.07, debt-to-income 32.0%, qualified on the bank-statement cluster. This scan also needs Tesseract OCR 5. Without it, the August page cannot be read and the file does not reach this qualified answer.

**The loan.** LN-X05. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Non-QM six-month bank-statement program. Debt-to-income cap 43%. No paystub-day requirement and no W-2-year requirement. Six continuous months of statements. Income is the average of recurring payroll deposits.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,362.10.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202605_digital.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202606_digital.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202607_digital.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202608_scanned.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-06: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_BANK_STATEMENT_CLUSTERING
- Gross monthly qualifying income: $5,459.69
- Verified liquid assets: $14,050.14
- Required cash to close: $7,025.07
- Debt-to-income: 32.0%
- Answer-key note: Same borrower as X01 with the August statement scanned. The scan reconciles, so the result equals X01.

### X06_nonqm_missing_july_gap

**What this case is testing.** Six months are required and July is missing, with the months on both sides present. The window is not continuous. The file is paused for the missing July statement. Income is not averaged from the months that did arrive. This is the extended-set version of the official gap case TC09, built on a generated statement layout rather than the Holloway statements.

**The loan.** LN-X06. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Non-QM six-month bank-statement program. Debt-to-income cap 43%. No paystub-day requirement and no W-2-year requirement. Six continuous months of statements. Income is the average of recurring payroll deposits.

Purpose PURCHASE. Loan amount $258,600.00. Price $260,000.00. Estimated closing costs $600.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $2,000.00. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,500.00.

**The people.**

- Karen Calhoun (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- None. An empty tradeline list is a complete report whose bureau debts are zero.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202605_digital.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202606_digital.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202608_digital.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: ERR_NON_CONTIGUOUS_STATEMENT_GAP
- Answer-key note: July is missing from six months, so the window is not contiguous.

### X07_fannie_salaried_qualifies

**What this case is testing.** This is a straight salaried Fannie Mae file built from pages: a biweekly paystub, two years of W-2s, and two months of statements. Base pay is converted as biweekly gross times 26, divided by 12. The published qualifying income is $5,633.33, which is $2,600 × 26 / 12.

The primary employer's W-2 confirms the job and is not added on top of the paystub. The two statements support cash of $14,050.14 against cash to close of $7,025.07. Debt-to-income is 33.0%, under the 40% cap. The file qualifies with no exception. Later cases X08 through X12 and X17 through X24 change one thing on a file of this shape.

**The loan.** LN-X07. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,474.00.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X07_paystub_2026-11-27.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X07_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X07_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_STRAIGHT_THROUGH
- Gross monthly qualifying income: $5,633.33
- Verified liquid assets: $14,050.14
- Required cash to close: $7,025.07
- Debt-to-income: 33.0%
- Answer-key note: Salaried, biweekly. Paystub + 2 W-2s + 2 statements. Base x 26 / 12; Fannie cap 40%.

### X08_fannie_overtime_short_history_excluded

**What this case is testing.** The paystub shows overtime, but that overtime exists only in the current year's year-to-date column, covering 11 months. The product requires 12 months of history before overtime, bonus, or commission can count (Fannie Mae B3-3.3-02). Eleven months is not enough, so the overtime is listed and left out.

Qualifying income is base pay only, $5,200 a month. Housing was set so that debt-to-income on that base is 38.0%, under the 40% cap, and the file qualifies. Counting the overtime would have produced a lower ratio and would have hidden the fact that the overtime was ineligible. The published income must equal the base. Cash is $32,188.61 against cash to close of $16,094.31, from the two-account credit-union layout.

**The loan.** LN-X08. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $246,905.69. Price $260,000.00. Estimated closing costs $3,000.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $16,094.31. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,591.00.

**The people.**

- Karen Calhoun (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X08_paystub_2026-11-27.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X08_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X08_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_STRAIGHT_THROUGH
- Gross monthly qualifying income: $5,200.00
- Verified liquid assets: $32,188.61
- Required cash to close: $16,094.31
- Debt-to-income: 38.0%
- Answer-key note: Overtime appears only in 2026 year-to-date (11 months). Fannie B3-3.3-02 needs 12, so it is excluded. PITI was set so DTI is 38% on base pay alone; counting the overtime would have hidden nothing here, but the income must equal base only.

### X09_fannie_overtime_two_year_history_counted

**What this case is testing.** Overtime on this file has history. The paystub's year-to-date overtime covers 11 months, and the 2025 W-2 breaks the same overtime out in box 14 as $7,800. Eleven months plus a prior full year is 23 months, which clears the 12-month rule. The overtime is averaged over that history and added.

The published qualifying income is $6,090.58 a month, and the notes on the answer record the averaged overtime at $673.91 a month. Debt-to-income is 36.0%, under 40%. Cash is $14,050.14 against $7,025.07 to close. The file qualifies, and the overtime is part of the income rather than an excluded line.

**The loan.** LN-X09. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,807.61.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X09_paystub_2026-11-27.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X09_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X09_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_STRAIGHT_THROUGH
- Gross monthly qualifying income: $6,090.58
- Verified liquid assets: $14,050.14
- Required cash to close: $7,025.07
- Debt-to-income: 36.0%
- Answer-key note: Overtime has 11 months YTD plus the 2025 W-2 box 14 ($7,800): 23 months, so it is averaged and counted.

### X10_fannie_stale_paystub_vs_application_date

**What this case is testing.** The paystub is real and readable, and it is too old. It is dated 2026-10-16. The application date is 2026-12-01. That is 46 days. The Fannie Mae window on this product is 30 days (B3-3.2-01).

The file is paused for insufficient documentation, and the borrower is asked for a newer paystub. The desk does not use the stale stub's gross as qualifying income. A Tier 1 payroll feed can stand in for this age check when that setting is on. This file has no such feed. It is pages only.

**The loan.** LN-X10. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,305.00.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X10_paystub_2026-10-16.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X10_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X10_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: ERR_INSUFFICIENT_DOCUMENTATION
- Answer-key note: Paystub dated 2026-10-16 is 46 days before the 2026-12-01 application date (Fannie B3-3.2-01 allows 30).

### X11_paystub_w2_employer_conflict_review

**What this case is testing.** The paystub names one employer. Both W-2s name Harbor Point Logistics LLC, and the paystub's employer is not that name. The two documents disagree about who pays the borrower.

The file is paused for an underwriter. The reason is REVIEW_PAYSTUB_W2_CONFLICT. The desk does not pick the paystub's employer, does not pick the W-2's employer, and does not average them. The base used to build the file was $2,700 a pay period on the legacy statement layout, but that math is not the decision.

**The loan.** LN-X11. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $257,074.84. Price $260,000.00. Estimated closing costs $1,253.64. Cash to close on the purchase formula (price minus loan plus closing costs) is $4,178.80. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,370.00.

**The people.**

- Allison Kim (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X11_paystub_2026-11-27.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X11_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X11_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202610_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202611_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: REVIEW_PAYSTUB_W2_CONFLICT
- Answer-key note: The paystub employer is not on either W-2. Rulebook table 13: route to an underwriter.

### X12_freddie_salaried_dti_over_cap

**What this case is testing.** This is a salaried Freddie Mac conventional file whose payments are too high for the income. Qualifying income is $4,983.33 a month. Debt-to-income is 41.5%. The cap in the guideline file for this product is 40%, so the loan is declined.

Cash would have been enough: $8,357.60 verified against $4,178.80 to close. Cash is not reached, because the ratio fails first. The written rulebook would send every Freddie Mac loan to review because those rules are marked unconfirmed. This test expects the automatic decline, and the desk follows the test. The statements use the legacy mainframe layout.

**The loan.** LN-X12. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Freddie Mac 30-year conventional. Debt-to-income cap in this book is 40%. The same document windows as the Fannie Mae 30-year product. The written rulebook marks Freddie Mac rules unconfirmed; these tests still expect an automatic decision.

Purpose PURCHASE. Loan amount $257,074.84. Price $260,000.00. Estimated closing costs $1,253.64. Cash to close on the purchase formula (price minus loan plus closing costs) is $4,178.80. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,683.08.

**The people.**

- Allison Kim (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X12_paystub_2026-11-27.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X12_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X12_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202610_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202611_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: REJECTED
- Reason code: FAIL_DTI_EXCEEDED
- Gross monthly qualifying income: $4,983.33
- Verified liquid assets: $8,357.60
- Required cash to close: $4,178.80
- Debt-to-income: 41.5%
- Answer-key note: Freddie Mac conventional, DTI 41.5% is over the 40% cap in the guideline file.

### X13_self_employed_rising_schedule_c_averaged

**What this case is testing.** The borrower is self-employed. Two tax transcripts show Schedule C net profit rising from $84,000 in 2024 to $96,000 in 2025. Stable or rising self-employment income with two years is averaged. ($84,000 + $96,000) / 2 / 12 = $7,500 a month.

Two months of personal bank statements support cash of $14,050.14 against cash to close of $7,025.07. An auto payment is on the credit report. Debt-to-income is 34.0%, under 40%, so the file qualifies. The typed application income is not the average. Wage rows inside a Halcyon-style transcript, if any were present, would be stored and would not be this Schedule C line. These transcripts are uploaded pages.

**The loan.** LN-X13. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $2,165.00.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status SELF_EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: TAX_TRANSCRIPT for APP-01, `samples/extended/income_docs/X13_transcript_2024.pdf`.
- DOC-02: TAX_TRANSCRIPT for APP-01, `samples/extended/income_docs/X13_transcript_2025.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_STRAIGHT_THROUGH
- Gross monthly qualifying income: $7,500.00
- Verified liquid assets: $14,050.14
- Required cash to close: $7,025.07
- Debt-to-income: 34.0%
- Answer-key note: Schedule C rose from $84,000 to $96,000, so the two years are averaged: $7,500 a month.

### X14_self_employed_declining_schedule_c_review

**What this case is testing.** Schedule C fell from $96,000 in 2024 to $72,000 in 2025. That is a 25% drop. The rule does not average a decline, and it does not silently use the lower year. Falling self-employment income needs a written cash-flow analysis by an underwriter.

The file is paused with REVIEW_DECLINING_SELF_EMPLOYMENT_INCOME. No qualifying income is published. The two statement months and the auto tradeline are on the package, and they do not become a debt-to-income decision while the income is unresolved.

**The loan.** LN-X14. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,715.00.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status SELF_EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: TAX_TRANSCRIPT for APP-01, `samples/extended/income_docs/X14_transcript_2024.pdf`.
- DOC-02: TAX_TRANSCRIPT for APP-01, `samples/extended/income_docs/X14_transcript_2025.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: REVIEW_DECLINING_SELF_EMPLOYMENT_INCOME
- Answer-key note: Schedule C fell 25%. Rulebook 3.6: no automatic averaging; route for a written cash-flow analysis.

### X15_self_employed_one_year_only

**What this case is testing.** Only the 2025 transcript is on the file, with Schedule C net profit of $90,000. The product expects two years of self-employment returns (Fannie Mae B3-3.5-01). One year is not averaged and is not divided by 12 into qualifying income.

The file is paused for the missing year. The published answer has no income and no ratio. Ownership percentage, the age of the business, and a Form 1084 cash-flow worksheet are not in the package and are not calculated. The missing document here is specifically the second year.

**The loan.** LN-X15. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,800.00.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status SELF_EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: TAX_TRANSCRIPT for APP-01, `samples/extended/income_docs/X15_transcript_2025.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: ERR_INSUFFICIENT_DOCUMENTATION
- Answer-key note: Only one year of Schedule C. Fannie B3-3.5-01 expects two years; ask for the missing year.

### X16_business_statements_only_not_income

**What this case is testing.** The only evidence is business-account statements, and the account is in a name other than the borrower on the application. Card-settlement deposits on a business account are business receipts. They are not the borrower's wages.

The product is conventional, so income has to come from a paystub, W-2s, or a payroll feed. None of those are on the file. The desk does not sum the business deposits and call that qualifying income. The file is paused because conventional income is not documented. A missing proof is a document request, not a debt-to-income decline.

**The loan.** LN-X16. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $258,600.00. Price $260,000.00. Estimated closing costs $600.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $2,000.00. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,500.00.

**The people.**

- Taylor Brooks (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- None. An empty tradeline list is a complete report whose bureau debts are zero.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: BANK_STATEMENT for APP-01, `samples/extended/statements/C01_202609_digital.pdf`.
- DOC-02: BANK_STATEMENT for APP-01, `samples/extended/statements/C01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: ERR_INSUFFICIENT_DOCUMENTATION
- Answer-key note: Only business-account statements in another name. No paystub or W-2, so conventional income cannot be documented; card settlements are business receipts, never borrower income (rulebook table 2).

### X17_fannie_overtime_declining_review

**What this case is testing.** Overtime has history, and the history is falling. This year the overtime pace is $300 a month. Last year it was $650 a month, which the answer describes as 54% lower. A variable amount that has dropped is not averaged upward, and it is not quietly dropped so the file can pass on base pay alone.

Stabilizing that income is an underwriter's call. The file is paused with REVIEW_DECLINING_VARIABLE_INCOME. The paystub also carries year-to-date overtime of $3,300, and the prior W-2 box 14 shows $7,800 of overtime, which is how both paces are known.

**The loan.** LN-X17. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,558.67.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X17_paystub_2026-11-27.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X17_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X17_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: REVIEW_DECLINING_VARIABLE_INCOME
- Answer-key note: Rulebook test 3. Overtime is $300/month this year against $650/month last year (54% lower). Stabilization is an underwriter's call (FNMA-ADDON-001), so the file goes to review.

### X18_fannie_ytd_base_below_rate_review

**What this case is testing.** Year-to-date base pay on the stub is only 60% of the printed pay rate multiplied by the months worked. The guideline tolerance for that comparison is 20%. Sixty percent of the expected year-to-date figure is far outside it.

The file is paused with REVIEW_YTD_BASE_INCONSISTENT. The current rate is not silently used, and the year-to-date figure is not silently substituted. A year-to-date figure above the rate is a different situation: that is treated as a pay cut already reflected in the lower current rate, and it is not this hold. This case is the shortfall direction. The base used to build the stub is $2,600 a period.

**The loan.** LN-X18. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,305.00.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X18_paystub_2026-11-27.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X18_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X18_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: REVIEW_YTD_BASE_INCONSISTENT
- Answer-key note: Rulebook test 6. YTD base is 60% of the stated rate x months worked. FNMA-FIX-001 requires consistency.

### X19_paystub_name_not_a_borrower_review

**What this case is testing.** The paystub's employee name is Jordan P. Ellis. That name is not a borrower on the application. The rest of the file can be a normal salaried package on the credit-union statement layout, with base pay of $2,400 a period.

An income document in someone else's name is paused with REVIEW_BORROWER_IDENTITY_MISMATCH and sent to Fraud and QC. The desk does not treat the stub as the borrower's income. The account holder on a bank statement is matched the same way when cash is being counted. Here the failing document is the paystub.

**The loan.** LN-X19. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $246,905.69. Price $260,000.00. Estimated closing costs $3,000.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $16,094.31. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,175.00.

**The people.**

- Karen Calhoun (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X19_paystub_2026-11-27.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X19_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X19_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: REVIEW_BORROWER_IDENTITY_MISMATCH
- Answer-key note: Rulebook section 6: the paystub is in a name that is not a borrower on the application.

### X20_biweekly_stubs_21_days_apart_review

**What this case is testing.** Two paystubs both say the borrower is paid every two weeks, and their pay dates are 21 days apart. A biweekly schedule is 14 days. The check allows a few days of drift for a holiday. Twenty-one days is not a whole number of pay cycles.

The file is paused with REVIEW_PAY_FREQUENCY_CONFLICT. The desk does not pick one stub, does not average the gap, and does not re-label the frequency as semi-monthly to make the dates fit. Base pay on the stubs is $2,600 a period.

**The loan.** LN-X20. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,305.00.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X20_paystub_2026-11-27.pdf`.
- DOC-09: PAYSTUB for APP-01, `samples/extended/income_docs/X20_paystub_2026-11-06.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X20_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X20_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: REVIEW_PAY_FREQUENCY_CONFLICT
- Answer-key note: Rulebook section 6: two BIWEEKLY stubs 21 days apart do not fit the printed frequency.

### X21_w2_vs_irs_transcript_mismatch_review

**What this case is testing.** The borrower files as a single taxpayer. The 2025 W-2 wages and the 2025 IRS transcript wages differ by more than a dollar. The transcript shows $9,500 more wages than the W-2.

Wages on the W-2s above the transcript, or a transcript that does not tie to the W-2s, pause the file with REVIEW_W2_TRANSCRIPT_MISMATCH. On a joint return the spouse's wages are included in the transcript, so a joint transcript that is larger because of a spouse is not this conflict. This filer is single, so the $9,500 gap stands. The file goes to Fraud and QC. The desk does not pick the higher number as income.

**The loan.** LN-X21. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $257,074.84. Price $260,000.00. Estimated closing costs $1,253.64. Cash to close on the purchase formula (price minus loan plus closing costs) is $4,178.80. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,370.00.

**The people.**

- Allison Kim (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X21_paystub_2026-11-27.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X21_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X21_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202610_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/D01_202611_digital.pdf`.
- DOC-10: TAX_TRANSCRIPT for APP-01, `samples/extended/income_docs/X21_transcript_2025.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: REVIEW_W2_TRANSCRIPT_MISMATCH
- Answer-key note: Rulebook test 14. Single filer; the 2025 transcript shows $9,500 more wages than the W-2.

### X22_self_employed_business_loss_review

**What this case is testing.** Two years of Schedule C are present, and the newer year is a loss. 2024 net profit is $42,000. 2025 is a $12,000 loss. A loss is not averaged with the prior profit, and it is not dropped so the older year can be used alone.

The file is paused with REVIEW_SELF_EMPLOYMENT_LOSS for a written cash-flow analysis. No qualifying income is published.

**The loan.** LN-X22. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $-10.00.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status SELF_EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: TAX_TRANSCRIPT for APP-01, `samples/extended/income_docs/X22_transcript_2024.pdf`.
- DOC-02: TAX_TRANSCRIPT for APP-01, `samples/extended/income_docs/X22_transcript_2025.pdf`.
- DOC-03: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: REVIEW_SELF_EMPLOYMENT_LOSS
- Answer-key note: Rulebook test 13. 2025 Schedule C is a $12,000 loss. Losses need an underwriter's cash-flow analysis.

### X23_unsupported_income_type_review

**What this case is testing.** The borrower's employment status on the application is military. The automated income rules cover W-2 wages and self-employment. Military pay is outside that scope: the desk does not compute basic allowance for housing, subsistence, or other military components.

The file is paused with REVIEW_UNSUPPORTED_INCOME_TYPE. The paystub and statements can still be on the package. They are not turned into a qualified W-2 income figure while the employment type is one the rules do not automate. The base figure used to build the sample stub is $2,400 a period.

**The loan.** LN-X23. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $246,905.69. Price $260,000.00. Estimated closing costs $3,000.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $16,094.31. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,175.00.

**The people.**

- Karen Calhoun (APP-01), role Primary Borrower, employment status MILITARY, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X23_paystub_2026-11-27.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X23_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X23_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/B01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: REVIEW_UNSUPPORTED_INCOME_TYPE
- Answer-key note: Rulebook test 17. Military income is outside the MVP scope and is not calculated automatically.

### X24_two_biweekly_stubs_and_matching_transcript_qualify

**What this case is testing.** This is the control for the review checks added around it. Two biweekly stubs are 14 days apart, so the pay frequency fits. Year-to-date base fits the rate. The employee name is a borrower. The IRS transcript wages equal the W-2 for that year. Nothing in the new checks fires.

The result matches the clean salaried file X07: qualifying income $5,633.33 ($2,600 × 26 / 12), cash $14,050.14, cash to close $7,025.07, debt-to-income 33.0%, qualified with no exception. The transcript was built as the W-2 wage figure, which is the biweekly gross adjusted to the W-2 box, so the match is exact within a dollar.

**The loan.** LN-X24. Source system Extended_Suite. Submitted 2026-12-03T10:00:00Z. Lender LEND-EXT. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $255,082.45. Price $260,000.00. Estimated closing costs $2,107.52. Cash to close on the purchase formula (price minus loan plus closing costs) is $7,025.07. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,474.00.

**The people.**

- Jennifer Johnson (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, no stated monthly income, no stated liquid assets.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/extended/income_docs/X24_paystub_2026-11-27.pdf`.
- DOC-09: PAYSTUB for APP-01, `samples/extended/income_docs/X24_paystub_2026-11-13.pdf`.
- DOC-02: W2 for APP-01, `samples/extended/income_docs/X24_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/extended/income_docs/X24_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/extended/statements/A01_202610_digital.pdf`.
- DOC-10: TAX_TRANSCRIPT for APP-01, `samples/extended/income_docs/X24_transcript_2025.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_STRAIGHT_THROUGH
- Gross monthly qualifying income: $5,633.33
- Verified liquid assets: $14,050.14
- Required cash to close: $7,025.07
- Debt-to-income: 33.0%
- Answer-key note: Control case for the new checks: consecutive biweekly stubs 14 days apart, YTD consistent, transcript equals the W-2, names match. Same answer as X07.

## Sample loans

### L01_chris_curtis_northwind_cash_short

**What this case is testing.** This is a refinance on the Northwind statement layout, and the cash is short after the ratio has passed.

Chris Curtis states $7,500 a month. The paystubs and statements support $5,980 a month, and that lower figure is the qualifying income. The stated $7,500 is not used. The credit report has two debts. Lakeside Auto Finance is $385 a month and counts. Lakeshore Home Loan Svcg is a mortgage, unpaid balance $255,000, payment $2,262.85. Because the loan is a refinance, that mortgage tradeline is the housing payment being replaced and is left out of the new ratio. The new housing payment is $1,648.20. Counted payments are $385 + $1,648.20 = $2,033.20. Divided by $5,980 that is 34.0%, under the 40% cap.

Cash to close on this refinance is the $4,500 of closing costs. The checking account ends at $2,631.94. The shortfall is $4,500 − $2,631.94 = $1,868.06. The file is declined for cash. Retirement-style accounts are not used to fill that gap. The score is stored and unused.

**The loan.** LN-L01. Source system ICE_Encompass. Submitted 2026-11-05T15:00:00Z. Lender LEND-DEMO. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose REFINANCE. Loan amount $255,000.00. Price $340,000.00. Estimated closing costs $4,500.00. This is a refinance. Price minus loan plus closing costs would be $89,500.00. That purchase formula is not the cash figure this case uses. The cash to close in the published answer is the figure the case was built to test, and a mortgage tradeline is left out of the new ratio. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,648.20.

**The people.**

- Chris Curtis (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, stated monthly income $7,500.00, stated liquid assets $2,631.94.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.
- TRD-02: Lakeshore Home Loan Svcg, account type MORTGAGE, unpaid balance $255,000.00, monthly payment $2,262.85, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/lendarch_demo/income_docs/L01_paystub_2026-10-23.pdf`.
- DOC-02: W2 for APP-01, `samples/lendarch_demo/income_docs/L01_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/lendarch_demo/income_docs/L01_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/synthetic_statements/A01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/synthetic_statements/A01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: REJECTED
- Reason code: FAIL_INSUFFICIENT_ASSETS_CASH_TO_CLOSE
- Asset shortfall: $1,868.06
- Gross monthly qualifying income: $5,980.00
- Verified liquid assets: $2,631.94
- Required cash to close: $4,500.00
- Debt-to-income: 34.0%
- Answer-key note: LendArch sample A01 (Northwind). Refinance: the current $2,262.85 mortgage is replaced, so DTI is 34%. Income $5,980/month verified (stated $7,500). But checking ends at $2,631.94, short of the $4,500 closing costs.

### L02_amber_garrison_credit_union_qualifies

**What this case is testing.** This is the clean credit-union sample. Amber Garrison's statement is layout B: savings and checking on one statement. Transfers between them are not income. Both ending balances count, and together they are $18,593.49.

Qualifying income is $7,800 a month. This is a refinance. Granite Peak Mortgage, $2,394.24 a month on a $255,000 balance, is the current mortgage and is left out of the new ratio. Lakeside Auto Finance at $385 counts. The new housing payment is $2,189. Counted payments are $385 + $2,189 = $2,574. Divided by $7,800 that is 33.0%, under the 40% cap. Cash to close is the $4,500 of closing costs, which the $18,593.49 covers. The file qualifies with no exception. L06 is this same file with one paystub figure changed so the deposit no longer matches.

**The loan.** LN-L02. Source system ICE_Encompass. Submitted 2026-11-05T15:00:00Z. Lender LEND-DEMO. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose REFINANCE. Loan amount $255,000.00. Price $340,000.00. Estimated closing costs $4,500.00. This is a refinance. Price minus loan plus closing costs would be $89,500.00. That purchase formula is not the cash figure this case uses. The cash to close in the published answer is the figure the case was built to test, and a mortgage tradeline is left out of the new ratio. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $2,189.00.

**The people.**

- Amber Garrison (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, stated monthly income $7,800.00, stated liquid assets $18,593.49.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.
- TRD-02: Granite Peak Mortgage, account type MORTGAGE, unpaid balance $255,000.00, monthly payment $2,394.24, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/lendarch_demo/income_docs/L02_paystub_2026-10-18.pdf`.
- DOC-02: W2 for APP-01, `samples/lendarch_demo/income_docs/L02_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/lendarch_demo/income_docs/L02_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/synthetic_statements/B01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/synthetic_statements/B01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: QUALIFIED
- Reason code: PASS_STRAIGHT_THROUGH
- Gross monthly qualifying income: $7,800.00
- Verified liquid assets: $18,593.49
- Required cash to close: $4,500.00
- Debt-to-income: 33.0%
- Answer-key note: LendArch sample B01 (Cedar Ridge CU): savings and checking in one statement. Both balances count ($18,593.49).

### L03_justin_mccormick_pinecrest_dti_over

**What this case is testing.** Justin Mccormick's statements are the Pinecrest legacy layout: mainframe dates and trailing-minus amounts, the same family of page as X03. The reader has to get the signs right. The package spells the name Justin Mccormick.

Qualifying income is $9,533.33 a month. Stated income is $9,800 and is not used. This is a refinance. Lakeshore Home Loan Svcg, $2,744.79 a month on a $255,000 balance, is the current mortgage and is left out. Lakeside Auto Finance at $385 counts. The new housing payment is $3,857.33. Counted payments are $385 + $3,857.33 = $4,242.33. Divided by $9,533.33 that is 44.5%, over the 40% cap, so the loan is declined for the ratio. Verified cash is $10,200.25 against $4,500 to close, so cash would have been enough and is not the reason. The trailing-minus amounts are part of what makes the page easy to misread. The published ratio uses the corrected signs.

**The loan.** LN-L03. Source system ICE_Encompass. Submitted 2026-11-12T15:00:00Z. Lender LEND-DEMO. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose REFINANCE. Loan amount $255,000.00. Price $340,000.00. Estimated closing costs $4,500.00. This is a refinance. Price minus loan plus closing costs would be $89,500.00. That purchase formula is not the cash figure this case uses. The cash to close in the published answer is the figure the case was built to test, and a mortgage tradeline is left out of the new ratio. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $3,857.33.

**The people.**

- Justin Mccormick (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, stated monthly income $9,800.00, stated liquid assets $10,200.25.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.
- TRD-02: Lakeshore Home Loan Svcg, account type MORTGAGE, unpaid balance $255,000.00, monthly payment $2,744.79, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/lendarch_demo/income_docs/L03_paystub_2026-11-03.pdf`.
- DOC-02: W2 for APP-01, `samples/lendarch_demo/income_docs/L03_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/lendarch_demo/income_docs/L03_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/synthetic_statements/D01_202610_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/synthetic_statements/D01_202611_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: REJECTED
- Reason code: FAIL_DTI_EXCEEDED
- Gross monthly qualifying income: $9,533.33
- Verified liquid assets: $10,200.25
- Required cash to close: $4,500.00
- Debt-to-income: 44.5%
- Answer-key note: LendArch sample D01 (Pinecrest, legacy mainframe layout, trailing-minus amounts). DTI 44.5% is over 40%.

### L04_chris_curtis_scanned_copies_held

**What this case is testing.** This is L01's borrower with scanned copies instead of the digital Northwind PDFs. Compared with the answer key for those statements, optical character recognition drops rows on the September scan. A statement with missing rows does not tie, and the desk must not fill the rows in.

The file is paused for a clearer copy. Income, the refinance math, and the cash shortfall from L01 are not calculated from the damaged scan. This case needs Tesseract OCR 5. Without it, the scans cannot be read and the file still cannot be decided from those pages.

**The loan.** LN-L04. Source system ICE_Encompass. Submitted 2026-11-05T15:00:00Z. Lender LEND-DEMO. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose REFINANCE. Loan amount $255,000.00. Price $340,000.00. Estimated closing costs $2,000.00. This is a refinance. Price minus loan plus closing costs would be $87,000.00. That purchase formula is not the cash figure this case uses. The cash to close in the published answer is the figure the case was built to test, and a mortgage tradeline is left out of the new ratio. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $1,648.20.

**The people.**

- Chris Curtis (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, stated monthly income $7,500.00, stated liquid assets $2,631.94.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.
- TRD-02: Lakeshore Home Loan Svcg, account type MORTGAGE, unpaid balance $255,000.00, monthly payment $2,262.85, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/lendarch_demo/income_docs/L04_paystub_2026-10-23.pdf`.
- DOC-02: W2 for APP-01, `samples/lendarch_demo/income_docs/L04_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/lendarch_demo/income_docs/L04_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/synthetic_statements/A01_202609_scanned.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/synthetic_statements/A01_202610_scanned.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED
- Answer-key note: Same borrower as L01 with LendArch's scanned copies. Compared with the answer key, OCR misses rows on the September scan, so the right behaviour is to ask for a clearer copy, not to calculate.

### L05_jordan_taylor_one_month_statement

**What this case is testing.** Jordan Taylor's file has a single bank statement, January 2026, from Cedar Valley Bank, out of the training pack. The Fannie Mae product on this book requires two months of statements. One month is not a complete conventional asset file, and it is not turned into a bank-statement income average.

The file is paused for the missing documentation. No qualifying income or ratio is published.

**The loan.** LN-L05. Source system ICE_Encompass. Submitted 2026-02-05T15:00:00Z. Lender LEND-DEMO. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose PURCHASE. Loan amount $298,000.00. Price $300,000.00. Estimated closing costs $3,000.00. Cash to close on the purchase formula (price minus loan plus closing costs) is $5,000.00. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $2,305.00.

**The people.**

- Jordan Taylor (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, stated monthly income $9,000.00, stated liquid assets $7,226.39.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Northstar Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $12,400.00, monthly payment $425.00, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/lendarch_demo/income_docs/L05_paystub_2026-01-15.pdf`.
- DOC-02: W2 for APP-01, `samples/lendarch_demo/income_docs/L05_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/lendarch_demo/income_docs/L05_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/ocr_training_pack/PDFs/01_us_checking_standard.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: ERR_INSUFFICIENT_DOCUMENTATION
- Answer-key note: LendArch training pack 01 (Cedar Valley Bank, January 2026). Fannie needs two months of statements; one is on file.

### L06_amber_garrison_pay_not_in_deposits_review

**What this case is testing.** This starts from the same credit-union file as L02, which would otherwise qualify. The paystub says net pay of $3,120.40. No deposit of that amount appears on the statements.

A paystub whose take-home pay never lands in the account is paused with REVIEW_PAYSTUB_DEPOSIT_MISMATCH. A person has to reconcile it. The usual explanations are a split deposit, a second account that was not provided, or a timing difference around the statement cutoff. The desk does not pick one of those, does not ignore the stub, and does not decline the loan for fraud on this flag alone. L02 remains the qualified version of the same borrower.

**The loan.** LN-L06. Source system ICE_Encompass. Submitted 2026-11-05T15:00:00Z. Lender LEND-DEMO. Investor and product: Fannie Mae 30-year conventional. Debt-to-income cap 40%. Paystub within 30 days. Two years of W-2s. Two months of statements. Seasonal income needs 2 years. Overtime, bonus, and commission need 12 months.

Purpose REFINANCE. Loan amount $255,000.00. Price $340,000.00. Estimated closing costs $4,500.00. This is a refinance. Price minus loan plus closing costs would be $89,500.00. That purchase formula is not the cash figure this case uses. The cash to close in the published answer is the figure the case was built to test, and a mortgage tradeline is left out of the new ratio. The package gives the housing total only, without a split into principal, taxes, insurance, and dues. Total housing payment $2,189.00.

**The people.**

- Amber Garrison (APP-01), role Primary Borrower, employment status EMPLOYED, on title: yes, last four not on the package, stated monthly income $7,800.00, stated liquid assets $18,593.49.

**The credit report.** Bureau Synthetic. Pull date not on the package. No representative score is on this package.

- TRD-01: Lakeside Auto Finance, account type AUTO_INSTALLMENT, unpaid balance $9,800.00, monthly payment $385.00, owed by APP-01.
- TRD-02: Granite Peak Mortgage, account type MORTGAGE, unpaid balance $255,000.00, monthly payment $2,394.24, owed by APP-01.

**Digital feeds.**

- None. Income and cash, if they are calculated, come from the uploaded pages.

**Uploaded documents.**

- DOC-01: PAYSTUB for APP-01, `samples/lendarch_demo/income_docs/L06_paystub_2026-10-18.pdf`.
- DOC-02: W2 for APP-01, `samples/lendarch_demo/income_docs/L06_w2_2024.pdf`.
- DOC-03: W2 for APP-01, `samples/lendarch_demo/income_docs/L06_w2_2025.pdf`.
- DOC-04: BANK_STATEMENT for APP-01, `samples/synthetic_statements/B01_202609_digital.pdf`.
- DOC-05: BANK_STATEMENT for APP-01, `samples/synthetic_statements/B01_202610_digital.pdf`.

**Published answer.** Every field stored for this case:

- Outcome: INCOMPLETE_REQUEST_DOCS
- Reason code: REVIEW_PAYSTUB_DEPOSIT_MISMATCH
- Answer-key note: Same file as L02, but the paystub says net pay $3,120.40 and no deposit of that amount exists. Rulebook table 13: a person reconciles it (split deposit, second account, timing). The system does not guess.
