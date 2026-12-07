# Rulebook coverage

This table maps each rule in *LendArch Consolidated Corrected Income Rulebook* (Dec 5, 2026) to what the code does, where it does it, and which test proves it. Status labels follow the rulebook's own: **Done** means implemented and tested; **Partial** means part of the rule is covered; **Roadmap** means not built.

Test IDs: `TC01`–`TC12` are the sponsor's official cases (`npm run suite`). `X01`–`X16` are the extended cases (`npm run suite:extended`), built by `samples/extended/build_cases.py` from new bank layouts and synthetic paystubs, W-2s and transcripts. Their expected answers are computed from the generator's answer keys and the written rules, not by running the engine.

| Rulebook rule | Status | Where in the code | Proven by |
|---|---|---|---|
| §1 Never guess when evidence is incomplete | Done | `lib/engine.ts` holds; `docintel` integrity statuses | TC03, TC04, X04, X15 |
| §1 Rules by investor and product, versioned | Partial | `config/investor_guidelines.json`: `rule_version`, `effective_date` per product. Loan purpose and occupancy keys are roadmap | All cases record `rule_version` |
| §2 Double-count prevention (paystub, W-2, deposits are one stream) | Done | One income source per stream; deposits only cross-check paystubs | TC06, X07 |
| §2 Source quality recorded | Done | Worksheet `evidence[]`: tier, read method, checks, used or held | Every report |
| §2 Business deposits are not borrower income | Done | Business card settlements labelled `business_revenue`, never counted for conventional loans | X16 |
| §3.1 Paystub dated within 30 days of the **application date** | Done | `conventionalDocHold`, `package_metadata.application_date` (falls back to submission time) | X10 |
| §3.1 Paystub must show year-to-date earnings | Done | `docintel/forms.py` reads the YTD column; engine holds a stub without it | Unit test, X09 |
| §3.2 Self-employed: two-year history | Done | `self_employed_min_years` (default 2); otherwise hold for the missing year | X15 |
| §3.3, §3.4, §3.5 Self-employed exceptions and business-return waiver | Roadmap | Needs ownership %, business age and Form 1084 data the packages do not carry | — |
| §3.6 Declining self-employment income: no automatic averaging | Done | `REVIEW_DECLINING_SELF_EMPLOYMENT_INCOME`; component marked `NEEDS_REVIEW` | X14 |
| §3.6 Schedule C stable or rising: averaged | Done | Two most recent years averaged | X13 |
| Table 4 / B3-3.3-02 Overtime, bonus, commission need ≥12 months history | Done | `variable_income_min_months` (default 12); history = YTD months + 12 per prior-year W-2 that breaks out variable pay in box 14 | X08 (excluded), X09 (counted) |
| B3-3.3-02 Averaged over the history; declining uses the lower current pace | Done | Variable-income branch in `lib/engine.ts` | X09 |
| One-time bonus is not stable income | Done | Spike normalization | TC05 |
| Table 4 / B3-3.3-08 Seasonal W-2 needs two years | Done | `seasonal_income_min_years` | TC06, TC10 |
| §4.5 Seasonal unemployment benefits | Roadmap | Not a document type yet | — |
| §5 AIM is not "upload a PDF and sum deposits"; relief is conditional | Done | `gse_relief_eligible` only with vendor feed data; report says why relief is unavailable for uploads | TC01, every Tier 2 case |
| §5.1 Uploaded statements: exclude transfers, refunds, P2P, loan proceeds, unsourced cash | Done | `docintel/txn_classify.py` treatments; engine excludes all `excluded_*` | TC02, X02 |
| §5.1 Match recurring payroll to one employer | Done | `payer_key` grouping, robust to OCR digit noise | X01–X05 |
| Continuity: payroll in every month of the window | Done | `REVIEW_DEPOSIT_PATTERN_GAP` | Added after X05 exposed an OCR label split; no dedicated case yet |
| Large or unexplained deposits need sourcing | Done | Non-blocking `conditions[]` above `large_deposit_percent_of_income` (default 50%) | No dedicated case yet |
| Table 12 statuses: INSUFFICIENT_EVIDENCE, NOT_ELIGIBLE, NEEDS_REVIEW, CALCULATED | Done | Each income component has `status` and `rule_ref`; NEEDS_REVIEW holds use `REVIEW_*` reason codes | X08, X11, X14 |
| Table 12: missing proof is not a rejection | Done | No provable income + missing documents gives `INCOMPLETE_REQUEST_DOCS`, not a DTI failure | X16 |
| Table 13 Paystub and W-2 conflict → review | Done | `REVIEW_PAYSTUB_W2_CONFLICT` | X11 |
| A scan or photo read by a model is never approved without a person | Done | `REVIEW_MODEL_READ_SCAN` (only when Settings `llm_fallback` is on); every figure must be in the OCR words | X25 in `scripts/test-llm.ts` |
| Table 13 Bank deposits differ from net pay → review | Partial | Flag `ERR_PAYSTUB_ACH_DEPOSIT_MISMATCH` | TC08 |
| Table 13 Missing verbal VOE / PCV → provisional | Roadmap | Needs a VOE data source | — |
| §7.1 Borrower-facing messages | Done | `borrower_requests[]`, shown under "What to ask the borrower" with a copy button | X04, X10, X14, X15 |
| §8 Evidence fields with provenance | Done | Page and box for every figure read from a document; `/reader` highlights it | Document reader |
| §2 Overrides recorded with who and why | Roadmap | Needs user accounts | — |
| §10 Professional sign-off before live use | Roadmap (by design) | Report footer states the prototype is not an approved policy | — |

## Where the sponsor's tests and the rulebook disagree

1. **Scope.** The rulebook limits the prototype to income analysis. The official tests also require debt-to-income, cash-to-close and a Non-QM deposit program (TC02, TC11), so those stay. Treat them as sponsor-specified test programs.
2. **DTI limits.** The guideline file caps Fannie Mae and Freddie Mac at 40%. That is the sponsor's test value, not a published agency limit.

# Mortgage Income Rulebook (received Dec 6, 2026)

The second rulebook adds rule IDs, a cross-document validation table (section 6), a three-way decision model (QUALIFIED, NEED MORE, STOP HUMAN REVIEW) and 19 test scenarios (section 10). Every rule taken from it is listed in `config/rule_register.json` with its ID, Selling Guide section, source URL, effective date, confidence status and the test that proves it. Income components in the report now carry the rule ID in `rule_ref`, for example `Fannie Mae B3-3.3-02 (FNMA-ADDON-001)`.

## What changed in the code

| Rule | Rulebook reference | What the engine now does | Proven by |
|---|---|---|---|
| Declining overtime, bonus or commission | FNMA-ADDON-001, FNMA-VAR-001, test 3, section 12 | Before: the lower current-year pace was used automatically. Now: the variable income is held (`NEEDS_REVIEW`) and the file goes to an underwriter with `REVIEW_DECLINING_VARIABLE_INCOME`, because deciding that income has stabilized is a judgment call. Base pay still counts. | X17 |
| YTD base must fit the pay rate | FNMA-FIX-001, test 6 | `REVIEW_YTD_BASE_INCONSISTENT` when YTD base is more than 20% below rate x months elapsed. YTD above the rate means a pay cut, and the lower current rate is already used, so that is not held. With under 30 days of earnings, base pay is compared with last year's W-2 instead. | X18, TC05 (pay cut, not held) |
| Name on documents is a borrower | Section 6 identity check | `REVIEW_BORROWER_IDENTITY_MISMATCH` when a paystub, W-2 or transcript name matches no borrower | X19 |
| Pay dates fit the pay frequency | Section 6 | `REVIEW_PAY_FREQUENCY_CONFLICT` when two stubs from one employer are not a whole number of pay cycles apart (3 days of drift allowed for holidays) | X20, X24 |
| W-2 vs IRS transcript | B3-3.1-02, test 14 | Transcript wages are now read. `REVIEW_W2_TRANSCRIPT_MISMATCH` when they differ from that year's W-2s by more than $1. On a joint return the spouse's wages are included, so only W-2 wages above the transcript are a conflict. | X21, X24, TC06 (joint, not held) |
| Self-employment loss | FNMA-SE-001, test 13 | `REVIEW_SELF_EMPLOYMENT_LOSS` when either of the two most recent Schedule C years is zero or negative | X22 |
| Income outside the MVP | Section 1, test 17 | `REVIEW_UNSUPPORTED_INCOME_TYPE` for any stated employment status other than employed, self-employed or unemployed (military, retired, disability and so on) | X23 |
| Tolerance setting | Section 6 ("no universal tolerance invented") | `ytd_consistency_tolerance_percent` (20) in the guideline file. It is a test value, labelled as such, not an agency number. | X18 |

Each new review also writes a plain-language request for the borrower.

## Already covered before this rulebook

Pay frequency conversions (FNMA-FIX-001 formulas, all six), paystub within 30 days of the application with YTD (FNMA-GEN-001), 12-month history for variable income, two-year seasonal history (FNMA-SEAS-001), two years of returns and declining self-employment review (FNMA-SE-001), paystub vs W-2 employer conflict, deposits vs net pay, transfers and one-time deposits never counted as income, gross pay never net.

## Not built, and why

| Rule | Why not |
|---|---|
| Employment gap over one month in the last 12 months (B3-3.2-02, test 7) | Packages carry no employment start and end dates. Partly covered: `REVIEW_DEPOSIT_PATTERN_GAP` catches missing payroll months in bank statements. |
| Verbal VOE and Form 1005 (B3-3.1-04) | No VOE data source in the packages. |
| Pay raises and pending lower pay (B3-3.2-02) | Needs employer-confirmed raise terms. A raise not yet in YTD is caught by the YTD check and goes to review. |
| Temporary leave income (B3-3.3-09) | Needs leave dates and reserves; outside MVP. |
| Non-recurring event exclusion | Section 12 says this is human judgment. |
| Seasonal average including YTD over 36 months | When a current paystub for that employer shows year-to-date pay, the engine uses the lower of the two-year average and the average that includes this year. Without that paystub it keeps the two-year W-2 average, which is what TC06 publishes. |
| Ownership 25% test and personally obligated business debt | Packages carry no ownership percentage or business debt. |

## Where this rulebook and the sponsor's tests disagree

1. **Freddie Mac.** The rulebook marks every Freddie Mac rule UNCONFIRMED with `auto_apply: false`, which would send every Freddie Mac loan to review. The official test TC07 and extended case X12 expect automatic decisions on Freddie Mac loans, so the engine uses the sponsor's Freddie Mac test values. Before live use, Freddie Mac Guide Topic 5300 must be verified.
2. **Self-employment.** FNMA-SE-001 is also UNCONFIRMED (`auto_apply: false`). The engine still averages two stable or rising years (X13), because the earlier consolidated rulebook allows it. Declines and losses go to review as both rulebooks require.
3. **Unreadable documents.** The rulebook sends them to STOP HUMAN REVIEW. The sponsor's tests expect `INCOMPLETE_REQUEST_DOCS` with a rescan request (TC03). A rescan request is the faster path for the borrower, so the engine keeps it.
4. **Suspected alteration.** The rulebook says a suspicious-document flag "is not proof of fraud" and should go to review. The sponsor's test (TC08) expects a rejection when a statement's ledger math does not add up. The engine keeps the sponsor's answer; the report already says the file needs investigation.
5. **Decision names.** The rulebook's QUALIFIED / NEED MORE / STOP HUMAN REVIEW map to the engine's `decision` field: APPROVE, NEEDS_DOCUMENTS and NEEDS_REVIEW, plus DECLINE for the sponsor's DTI and cash-to-close failures.
