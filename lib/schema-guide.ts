import { GUIDELINE_FIELDS, SETTING_FIELDS } from "./settings-meta";

/** One field in a JSON schema, written for the About page and kept in step with docs/schemas. */
export interface SchemaField {
  name: string;
  type: string;
  required: boolean;
  meaning: string;
}

export interface SchemaGroup {
  title: string;
  note?: string;
  fields: SchemaField[];
}

export interface SchemaDoc {
  id: string;
  title: string;
  file: string;
  summary: string;
  extra: string;
  groups: SchemaGroup[];
}

const SETTINGS_REQUIRED = new Set([
  "ocr_critical_field_confidence_floor",
  "minimum_image_short_side_px",
  "ocr_min_bytes_per_pixel",
  "ledger_balance_tolerance",
  "paystub_ach_tolerance",
  "weekly_periods_per_year",
  "biweekly_periods_per_year",
  "semimonthly_periods_per_month",
  "months_per_year",
  "minimum_clustered_deposit_months",
  "excluded_inflow_phrases",
  "recurring_debt_min_months",
  "recurring_amount_tolerance",
  "tier1_satisfies_paystub_days",
  "tier1_satisfies_w2_years",
  "liquid_account_subtypes",
  "excluded_account_subtypes",
  "include_estimated_closing_costs",
  "currency_decimal_places",
  "dti_decimal_places",
  "max_document_pages",
  "max_document_bytes",
  "webhook_enabled",
  "webhook_shared_secret",
  "document_model_uri",
  "llm_fallback",
]);

const SETTING_TYPE: Record<string, string> = {
  number: "number",
  boolean: "boolean",
  string: "string",
  "string-list": "string[]",
};

const SETTING_MEANING: Record<string, string> = {
  document_model_uri:
    "The built-in model used when “Read pages the reader refused” is on and Ollama does not answer. Weights download into models/. Temperature stays at 0. The model copies figures. It does not decide the loan.",
};

function settingsGroups(): SchemaGroup[] {
  const byGroup = new Map<string, SchemaField[]>();
  for (const field of SETTING_FIELDS) {
    const list = byGroup.get(field.group) ?? [];
    list.push({
      name: field.key,
      type: SETTING_TYPE[field.kind],
      required: SETTINGS_REQUIRED.has(field.key),
      meaning: SETTING_MEANING[field.key] ?? field.help,
    });
    byGroup.set(field.group, list);
  }
  return [...byGroup.entries()].map(([title, fields]) => ({ title, fields }));
}

const GUIDELINE_REQUIRED = new Set([
  "investor_name",
  "selling_guide_ref",
  "required_paystub_days",
  "required_w2_years",
  "required_bank_statement_months",
  "seasonal_income_min_years",
  "max_dti_percent",
  "gse_relief_program",
]);

const GUIDELINE_ORDER = [
  "investor_name",
  "selling_guide_ref",
  "required_paystub_days",
  "required_w2_years",
  "required_bank_statement_months",
  "seasonal_income_min_years",
  "max_dti_percent",
  "gse_relief_program",
  "rule_version",
  "effective_date",
  "variable_income_min_months",
  "self_employed_min_years",
  "large_deposit_percent_of_income",
  "ytd_consistency_tolerance_percent",
  "max_statement_age_days",
  "fixed_hours_variation_percent",
  "seasonal_unemployment_allowed",
  "seasonal_statement_months",
  "check_pay_amount_variation_percent",
  "count_recurring_check_deposits",
] as const;

const GUIDELINE_EXTRA: Record<string, { type: string; meaning: string }> = {
  rule_version: { type: "string", meaning: "Label for this rule set, copied onto the worksheet. It does not change the math by itself." },
  effective_date: { type: "string", meaning: "When this rule set took effect. Stored for the record. It does not select a different book." },
  variable_income_min_months: {
    type: "integer",
    meaning: "Months of history before overtime, bonus, or commission can be averaged. The shipped book uses 12.",
  },
  self_employed_min_years: {
    type: "integer",
    meaning: "Years of Schedule C history needed before self-employment income is averaged. The shipped book uses 2.",
  },
};

function guidelineFields(): SchemaField[] {
  const known = new Map(GUIDELINE_FIELDS.map((field) => [field.key, field]));
  return GUIDELINE_ORDER.map((key) => {
    const field = known.get(key);
    const extra = GUIDELINE_EXTRA[key];
    return {
      name: key,
      type: field ? (field.kind === "number" ? "number" : field.kind) : extra.type,
      required: GUIDELINE_REQUIRED.has(key),
      meaning: field?.help ?? extra.meaning,
    };
  });
}

export const SCHEMA_DOCS: SchemaDoc[] = [
  {
    id: "loan_package",
    title: "Loan package",
    file: "schemas/loan_package.schema.json",
    summary:
      "The body of a webhook post, each file in loan_packages/, loan_packages_extended/, and loan_packages_lendarch/, and the loan_package inside a saved custom case. A package that fails this schema is refused and no worksheet is stored.",
    extra: "Extra fields are allowed and kept. The engine only requires the fields marked Required.",
    groups: [
      {
        title: "package_metadata",
        note: "Who sent the file and which product to apply.",
        fields: [
          { name: "loan_id", type: "string", required: true, meaning: "The loan’s id, printed on the worksheet and used to group reruns." },
          { name: "target_investor", type: "string", required: true, meaning: "Investor key, such as FANNIE_MAE. Joined with product_code to pick the guideline." },
          { name: "product_code", type: "string", required: true, meaning: "Product key, such as CONV_30YR_FIXED. Unknown pairs are declined." },
          { name: "source_system", type: "string", required: false, meaning: "The origination system that posted the package. Stored, not used in the math." },
          { name: "submission_timestamp", type: "string", required: false, meaning: "When the package was submitted. Paystub age uses this only when application_date is absent." },
          { name: "application_date", type: "string", required: false, meaning: "Initial application date. Paystub age is measured from it. When it is missing, submission_timestamp is the anchor." },
          { name: "lender_id", type: "string", required: false, meaning: "The lender’s own id. Stored, not used in the math." },
        ],
      },
      {
        title: "loan_terms",
        note: "The loan the borrower applied for. Housing is the proposed payment, not a payment the desk recalculates.",
        fields: [
          { name: "loan_purpose", type: "string", required: false, meaning: "A value containing REFI is a refinance: cash to close drops the down payment, and the current mortgage tradeline is replaced by the new PITI." },
          { name: "loan_amount", type: "number", required: true, meaning: "Note amount. Cash to close on a purchase is price minus this amount, plus closing costs when that setting is on." },
          { name: "property_purchase_price", type: "number", required: true, meaning: "Price on a purchase. On a refinance the desk still reads it, and cash to close uses closing costs only." },
          { name: "estimated_closing_costs", type: "number", required: true, meaning: "Added to cash to close when include_estimated_closing_costs is on." },
        ],
      },
      {
        title: "loan_terms.proposed_monthly_payment_piti",
        note: "The housing payment in the DTI ratio. Only the total is required. The parts are stored for display.",
        fields: [
          { name: "total_piti", type: "number", required: true, meaning: "Monthly principal, interest, taxes, insurance, and dues, already totaled. This is the housing figure in DTI." },
          { name: "principal_and_interest", type: "number", required: false, meaning: "Principal and interest portion. Not re-amortized." },
          { name: "property_taxes", type: "number", required: false, meaning: "Monthly property tax portion." },
          { name: "homeowners_insurance", type: "number", required: false, meaning: "Monthly insurance portion." },
          { name: "hoa_dues", type: "number", required: false, meaning: "Monthly association dues, when the package includes them in the total." },
        ],
      },
      {
        title: "applicants[]",
        note: "At least one person. Stated income and stated assets are stored and never become the qualifying figures.",
        fields: [
          { name: "applicant_id", type: "string", required: true, meaning: "Joins this person to tradelines, feeds, and uploaded documents." },
          { name: "role", type: "PRIMARY_BORROWER | CO_BORROWER | NON_BORROWING_SPOUSE", required: true, meaning: "A non-borrowing spouse’s tradelines and accounts are listed and left out of DTI and cash." },
          { name: "full_name", type: "string", required: true, meaning: "Compared with the name on a paystub, W-2, or statement." },
          { name: "ssn_last4", type: "string", required: false, meaning: "Last four digits only. The desk does not match a full Social Security number." },
          { name: "stated_employment_status", type: "string", required: false, meaning: "SELF_EMPLOYED tells the desk to look for Schedule C instead of a paystub and W-2." },
          { name: "on_property_title", type: "boolean", required: false, meaning: "Whether this person is on title. Stored, not a separate eligibility rule." },
          { name: "pos_stated_monthly_income", type: "number", required: false, meaning: "What the application said. Shown next to verified income. Never used as qualifying income." },
          { name: "pos_stated_liquid_assets", type: "number", required: false, meaning: "What the application said. Cash to close uses verified balances." },
          { name: "other_income[].type", type: "string", required: false, meaning: "SEASONAL tells the desk the application calls this income seasonal. SECOND_JOB is stored the same way." },
          { name: "other_income[].description", type: "string", required: false, meaning: "Free text for that other-income line. Not a dollar amount." },
        ],
      },
      {
        title: "credit_bureau_liabilities",
        note: "The report the origination system already pulled. This desk does not order a bureau pull. An empty tradelines array is zero bureau debt.",
        fields: [
          { name: "tradelines", type: "array", required: true, meaning: "One object per account. May be empty." },
          { name: "bureau_source", type: "string", required: false, meaning: "Which bureau file this came from. Stored. No score cutoff reads it." },
          { name: "pull_date", type: "string", required: false, meaning: "When the report was pulled. Stored. Not a freshness gate." },
          { name: "credit_score_representative", type: "number", required: false, meaning: "The score on the package. Stored. Pricing and eligibility that depend on it happen upstream." },
        ],
      },
      {
        title: "credit_bureau_liabilities.tradelines[]",
        fields: [
          { name: "tradeline_id", type: "string", required: true, meaning: "Id used when a tradeline is excluded, such as a non-borrowing spouse’s account." },
          { name: "creditor", type: "string", required: true, meaning: "Who is owed. Matched to a bank-statement payee so the same payment is not counted twice." },
          { name: "monthly_payment", type: "number", required: true, meaning: "The payment added to monthly debts when this borrower is counted. Minimum 0. The unpaid balance is not the DTI figure." },
          { name: "applicant_id", type: "string", required: true, meaning: "Whose debt this is. A non-borrowing spouse is excluded." },
          { name: "account_type", type: "string", required: false, meaning: "Such as AUTO_INSTALLMENT or MORTGAGE. A mortgage on a refinance is replaced by the new housing payment." },
          { name: "unpaid_balance", type: "number", required: false, meaning: "Stored. DTI uses monthly_payment. A blank payment is not imputed from this balance." },
        ],
      },
      {
        title: "verification_evidence.tier_1_digital_feeds[]",
        note: "Payroll, asset, or transcript JSON already on disk. These are read directly. They do not go through the page reader.",
        fields: [
          { name: "feed_id", type: "string", required: true, meaning: "Id of this feed on the package." },
          { name: "provider", type: "string", required: true, meaning: "Plaid, Equifax The Work Number, or Halcyon, as the package names them." },
          { name: "applicant_id", type: "string", required: true, meaning: "Which person this feed belongs to." },
          { name: "payload_ref", type: "string", required: true, meaning: "Path inside this project, such as tier1_feeds/plaid_asset_report_TC01.json. A path that leaves the project is refused." },
          { name: "verification_type", type: "string", required: false, meaning: "What the feed verifies, such as VOE_VOI or OPEN_BANKING_VOA." },
        ],
      },
      {
        title: "verification_evidence.tier_2_uploaded_documents[]",
        note: "Uploaded pages. The upload label is a hint. The type used in the math comes from the page.",
        fields: [
          { name: "doc_id", type: "string", required: true, meaning: "Id of this upload on the worksheet’s evidence list." },
          { name: "applicant_id", type: "string", required: true, meaning: "Which person this file belongs to." },
          { name: "pos_upload_label", type: "string", required: true, meaning: "What the sender called it: BANK_STATEMENT, PAYSTUB, W2, TAX_DOCUMENT, or TAX_TRANSCRIPT." },
          { name: "file_ref", type: "string", required: true, meaning: "Path inside this project. A path that leaves the project is refused." },
          { name: "mime_type", type: "string", required: false, meaning: "The sender’s type. The reader still decides from the bytes." },
          { name: "page_range", type: "[integer, integer]", required: false, meaning: "First and last page when this document is a slice of a combined PDF." },
          { name: "source_zip", type: "string", required: false, meaning: "The zip this file was unpacked from, when the upload was an archive." },
          { name: "zip_entry", type: "string", required: false, meaning: "The file name inside that zip." },
        ],
      },
    ],
  },
  {
    id: "worksheet",
    title: "Worksheet",
    file: "schemas/underwriting_worksheet.schema.json",
    summary:
      "What a successful underwrite returns, and what is stored under data/runs/. Outcome stays one of three values so older comparisons keep working. decision is the four-way label the desk shows people.",
    extra: "No extra fields. A number that is null was not calculated because an earlier gate stopped the file.",
    groups: [
      {
        title: "Identity and the decision",
        fields: [
          { name: "worksheet_id", type: "string", required: true, meaning: "Id of this run. A later run of the same loan gets a new id." },
          { name: "loan_id", type: "string", required: true, meaning: "Copied from the package." },
          { name: "evaluated_at", type: "string", required: true, meaning: "When this run finished." },
          { name: "source", type: "string", required: true, meaning: "How it started: webhook, the desk, or a named demo file." },
          { name: "outcome", type: "QUALIFIED | INCOMPLETE_REQUEST_DOCS | REJECTED", required: true, meaning: "The three-way result the official tests compare." },
          { name: "reason_code", type: "string", required: true, meaning: "The specific gate, such as PASS_STRAIGHT_THROUGH or FAIL_DTI_EXCEEDED." },
          { name: "secondary_flags", type: "string[]", required: true, meaning: "A second failure when the file was already rejected, such as a paystub that also misses its deposit." },
          { name: "decision", type: "APPROVE | DECLINE | NEEDS_DOCUMENTS | NEEDS_REVIEW", required: false, meaning: "The label on the report. QUALIFIED maps to APPROVE, REJECTED to DECLINE, a REVIEW_ reason to NEEDS_REVIEW, and other holds to NEEDS_DOCUMENTS." },
          { name: "requires_human_review", type: "boolean", required: false, meaning: "True when a person has to clear the file before it is treated as finished." },
        ],
      },
      {
        title: "Guideline used",
        fields: [
          { name: "guideline_key", type: "string", required: true, meaning: "INVESTOR:PRODUCT taken from the package." },
          { name: "investor_name", type: "string", required: true, meaning: "Name from the guideline, printed on the report." },
          { name: "selling_guide_ref", type: "string", required: true, meaning: "Guide citation stored from the guideline." },
          { name: "rule_version", type: "string | null", required: false, meaning: "Rule-set label from the guideline, when that product has one." },
          { name: "gse_relief_program", type: "string | null", required: true, meaning: "Named when the product offers vendor relief. Null when it does not." },
          { name: "gse_relief_eligible", type: "boolean", required: true, meaning: "True only when income and assets both came from a Tier 1 feed on a product that offers relief." },
          { name: "audit_copy_token", type: "string | null", required: true, meaning: "Token from an asset feed when the vendor supplied one." },
        ],
      },
      {
        title: "Income",
        fields: [
          { name: "gross_monthly_qualifying_income", type: "number | null", required: true, meaning: "Monthly income the rules counted. Null when the file stopped before income was finished." },
          { name: "normalized_gross_monthly_income", type: "number | null", required: true, meaning: "The same qualifying figure after a one-time spike is removed. On these rules it matches qualifying income." },
          { name: "stated_income_rejected", type: "number | null", required: true, meaning: "Gross on the latest paystub that was not used, such as a one-time bonus left out of the ratio." },
          { name: "stated_monthly_income", type: "number | null", required: false, meaning: "What the application said, copied so the report can show the gap. Never the qualifying figure." },
          { name: "excluded_income_reason", type: "string | null", required: true, meaning: "Why a stream was left out, when the file has one sentence for that." },
          { name: "income_components", type: "array", required: true, meaning: "Each income line. The schema does not constrain the item. The engine writes label, monthly_amount, source, included, and optionally reason, status, rule_ref, and calc_id." },
        ],
      },
      {
        title: "Assets and cash",
        fields: [
          { name: "verified_liquid_assets", type: "number | null", required: true, meaning: "Checking, savings, and brokerage the rules counted." },
          { name: "required_cash_to_close", type: "number | null", required: true, meaning: "Price minus loan, plus closing costs when that setting is on. A refinance is closing costs only." },
          { name: "asset_shortfall_amount", type: "number | null", required: true, meaning: "How much verified cash falls short of cash to close. Zero when cash covers it." },
          { name: "asset_accounts", type: "array", required: true, meaning: "Each balance. The schema does not constrain the item. The engine writes holder, account, subtype, current_balance, included, and reason." },
          { name: "loan_amount", type: "number", required: false, meaning: "Copied from the package for the report." },
          { name: "property_purchase_price", type: "number", required: false, meaning: "Copied from the package for the cash-to-close sheet." },
          { name: "loan_purpose", type: "string", required: false, meaning: "Copied from the package." },
        ],
      },
      {
        title: "Debts and DTI",
        fields: [
          { name: "proposed_piti", type: "number | null", required: true, meaning: "The housing payment from the package. Still filled when debts were never totaled." },
          { name: "borrower_monthly_debts", type: "number | null", required: true, meaning: "Other debts counted: borrower tradelines plus recurring loan payments found on the statements. Null when that total was never calculated. The report lists each counted debt under this figure." },
          { name: "dti_percent", type: "number | null", required: true, meaning: "(debts + housing) / qualifying income, rounded as Settings say." },
          { name: "max_dti_percent", type: "number | null", required: true, meaning: "The product cap this percent was compared with." },
          { name: "excluded_tradeline_ids", type: "string[]", required: true, meaning: "Tradelines left out, such as a non-borrowing spouse. They are not inside borrower_monthly_debts." },
        ],
      },
      {
        title: "detected_undisclosed_debts[]",
        note: "A loan payment on the statements that was not already a tradeline for that borrower. Added into borrower_monthly_debts.",
        fields: [
          { name: "payee", type: "string", required: true, meaning: "Who was paid, from the statement description." },
          { name: "monthly_amount", type: "number", required: true, meaning: "The monthly amount added." },
        ],
      },
      {
        title: "Open items",
        fields: [
          { name: "missing_or_illegible_items", type: "string[]", required: true, meaning: "Documents or months the file still needs." },
          { name: "review_items", type: "string[]", required: false, meaning: "Plain sentences an underwriter has to decide." },
          { name: "review_codes", type: "string[]", required: false, meaning: "The REVIEW_ code for each review item, in the same order." },
          { name: "conditions", type: "string[]", required: false, meaning: "Items to clear before closing that do not by themselves stop the calculation." },
          { name: "borrower_requests", type: "string[]", required: false, meaning: "Sentences the lender can send the borrower." },
          { name: "borrower_names", type: "string[]", required: false, meaning: "Names shown on the report." },
        ],
      },
      {
        title: "work_items[] and queues",
        fields: [
          { name: "work_items[].id", type: "string", required: true, meaning: "Id of this open item." },
          { name: "work_items[].queue", type: "Processor | Underwriter | Fraud and QC | Closing", required: true, meaning: "Who owns it." },
          { name: "work_items[].code", type: "string", required: true, meaning: "The reason code behind the item." },
          { name: "work_items[].kind", type: "review | missing | condition | investigation", required: true, meaning: "What kind of work it is." },
          { name: "work_items[].text", type: "string", required: true, meaning: "The sentence a person reads." },
          { name: "queues", type: "queue[]", required: false, meaning: "Queues that hold at least one open item. Same four names as work_items[].queue." },
        ],
      },
      {
        title: "calculations[]",
        note: "One record per number the desk calculated. The Monthly obligations list is the counted inputs of the record labeled Total monthly debts.",
        fields: [
          { name: "id", type: "string", required: true, meaning: "Id used when another calculation or the report points at this one." },
          { name: "label", type: "string", required: true, meaning: "What the number is, such as Total monthly debts or Cash to close." },
          { name: "value", type: "number", required: true, meaning: "The calculated number." },
          { name: "formula", type: "string", required: true, meaning: "The formula in words." },
          { name: "formula_with_values", type: "string", required: true, meaning: "The same formula with the dollars filled in." },
          { name: "inputs", type: "array", required: true, meaning: "The figures that went in. See the next group." },
          { name: "rule_id", type: "string | null", required: true, meaning: "Guideline rule id when this number is tied to one." },
          { name: "rule_source_url", type: "string | null", required: true, meaning: "Link to the guide section, when the rule has one." },
          { name: "result_status", type: "string", required: true, meaning: "CALCULATED, NOT_ELIGIBLE, NEEDS_REVIEW, or INSUFFICIENT_EVIDENCE." },
          { name: "depends_on_uncertain", type: "boolean", required: false, meaning: "True when this number rests on a figure the reader was not sure of." },
        ],
      },
      {
        title: "calculations[].inputs[]",
        fields: [
          { name: "label", type: "string", required: true, meaning: "Name of this input, such as a creditor or a statement row." },
          { name: "value", type: "number", required: true, meaning: "The amount." },
          { name: "counted", type: "boolean", required: false, meaning: "False when the line is shown but left out of the total. Omitted or true means it is in the total." },
          { name: "calc_id", type: "string", required: false, meaning: "Another calculation this input came from." },
          { name: "source.doc_id", type: "string", required: true, meaning: "Document that printed the figure. Required only when source is present." },
          { name: "source.file_ref", type: "string", required: true, meaning: "File path of that document." },
          { name: "source.page", type: "integer", required: false, meaning: "Page the figure was read from." },
          { name: "source.box", type: "number[]", required: false, meaning: "Where on the page the figure sits." },
          { name: "source.field_confidence", type: "number", required: false, meaning: "How sure the reader was, from 0 to 100." },
          { name: "source.uncertain", type: "boolean", required: false, meaning: "True when field confidence is under the reading floor." },
        ],
      },
      {
        title: "decision_confidence",
        note: "Explains the file. It does not change the outcome unless a review threshold in Settings is on.",
        fields: [
          { name: "score", type: "number", required: true, meaning: "0 to 100." },
          { name: "band", type: "High | Medium | Low", required: true, meaning: "The band for that score." },
          { name: "reasons[].text", type: "string", required: true, meaning: "One plain reason." },
          { name: "reasons[].points", type: "number", required: true, meaning: "Points that reason added or took away." },
        ],
      },
      {
        title: "Checks, deposits, and statement windows",
        fields: [
          { name: "cross_checks[].check", type: "string", required: true, meaning: "Name of a cross-document check, such as paystub against deposits." },
          { name: "cross_checks[].passed", type: "boolean", required: true, meaning: "Whether that check passed." },
          { name: "data_checks[].check", type: "string", required: true, meaning: "A date, duplicate, or check-number check." },
          { name: "data_checks[].passed", type: "boolean", required: true, meaning: "Whether it passed." },
          { name: "data_checks[].message", type: "string", required: true, meaning: "What the check found." },
          { name: "data_checks[].doc_id", type: "string", required: false, meaning: "The document it applied to." },
          { name: "duplicate_notes", type: "string[]", required: false, meaning: "Duplicates found and how they were handled." },
          { name: "deposits.rows", type: "array", required: true, meaning: "Every deposit in the window. Required when deposits is present. The schema does not constrain each row." },
          { name: "deposits.totals", type: "object", required: true, meaning: "Totals by deposit kind." },
          { name: "deposits.threshold", type: "number", required: true, meaning: "The dollar size above which an unexplained deposit needs a source." },
          { name: "deposits.dropped_overlap", type: "integer", required: true, meaning: "Rows dropped because they repeated a deposit already counted." },
          { name: "statement_windows[].account", type: "string", required: true, meaning: "Which account this month window belongs to." },
          { name: "statement_windows[].required", type: "string[]", required: true, meaning: "Months the product asked for." },
          { name: "statement_windows[].present", type: "string[]", required: true, meaning: "Months that were on file." },
          { name: "statement_windows[].missing", type: "string[]", required: true, meaning: "Months that were not." },
          { name: "statement_windows[].gap_found", type: "string | null", required: true, meaning: "The month where an internal gap was found, or null." },
          { name: "calculation_trace", type: "array", required: true, meaning: "Ordered steps. The schema does not constrain each item. The engine writes step and detail." },
          { name: "evidence", type: "array", required: false, meaning: "One row per document. The schema does not constrain the item. The engine writes id, file_ref, kind, tier, read_by, status, and summary." },
          { name: "income_comparison", type: "array", required: false, meaning: "Side-by-side income sources. The schema does not constrain each row." },
        ],
      },
    ],
  },
  {
    id: "guidelines",
    title: "Guidelines",
    file: "schemas/investor_guidelines.schema.json",
    summary:
      "config/investor_guidelines.json. A map from INVESTOR:PRODUCT to the windows and the DTI cap for that product. The key has to match target_investor and product_code on the package.",
    extra: "Each product object rejects unknown fields. Fields that are not required may be omitted, and the engine uses its built-in default.",
    groups: [{ title: "Each product", fields: guidelineFields() }],
  },
  {
    id: "settings",
    title: "Settings",
    file: "schemas/runtime_settings.schema.json",
    summary:
      "config/runtime_settings.json. Read on every underwrite, including a webhook post. The Settings screen edits this file. A change applies to the next run. It does not rewrite a worksheet already stored.",
    extra: "Unknown fields are rejected. Optional fields may be omitted. The shipped file sets them.",
    groups: settingsGroups(),
  },
  {
    id: "expected",
    title: "Expected outcomes",
    file: "schemas/expected_outcomes.schema.json",
    summary:
      "ground_truth/expected_outcomes.json. A map from the official case id (the loan-package file name without .json) to the answers that case must produce. Only fields present on an entry are compared. Dollar amounts and DTI have to land within two cents.",
    extra: "Each entry rejects unknown fields. notes is commentary and is not compared.",
    groups: [
      {
        title: "Each case",
        fields: [
          { name: "outcome", type: "string", required: true, meaning: "QUALIFIED, INCOMPLETE_REQUEST_DOCS, or REJECTED." },
          { name: "reason_code", type: "string", required: true, meaning: "The gate the worksheet must name." },
          { name: "secondary_flags", type: "string[]", required: false, meaning: "Extra failure codes that must also be present." },
          { name: "gse_relief_eligible", type: "boolean", required: false, meaning: "Whether vendor relief must be eligible." },
          { name: "audit_copy_token", type: "string", required: false, meaning: "Token the asset feed must have supplied." },
          { name: "gross_monthly_qualifying_income", type: "number", required: false, meaning: "Qualifying income, within two cents." },
          { name: "normalized_gross_monthly_income", type: "number", required: false, meaning: "Income after a spike is removed, within two cents." },
          { name: "stated_income_rejected", type: "number", required: false, meaning: "Paystub gross that must have been left out." },
          { name: "verified_liquid_assets", type: "number", required: false, meaning: "Counted cash, within two cents." },
          { name: "required_cash_to_close", type: "number", required: false, meaning: "Cash needed, within two cents." },
          { name: "asset_shortfall_amount", type: "number", required: false, meaning: "Shortfall, within two cents." },
          { name: "dti_percent", type: "number", required: false, meaning: "DTI, within two cents of a percent." },
          { name: "excluded_tradeline_ids", type: "string[]", required: false, meaning: "Tradeline ids that must be excluded. Order does not matter." },
          { name: "excluded_income_reason", type: "string", required: false, meaning: "Why income was left out, when the case checks that sentence." },
          { name: "detected_undisclosed_debts", type: "array", required: false, meaning: "Payee and monthly amount that must have been found on the statements. The schema does not constrain each item; the comparison uses payee and monthly_amount." },
          { name: "missing_or_illegible_items", type: "string[]", required: false, meaning: "Items the worksheet must still be asking for." },
          { name: "duplicate_notes", type: "string[]", required: false, meaning: "Sentences the worksheet must include when an exact duplicate was ignored." },
          { name: "notes", type: "string", required: false, meaning: "Commentary for a reader. Not compared." },
        ],
      },
    ],
  },
  {
    id: "custom_case",
    title: "Custom case",
    file: "schemas/custom_test_case.schema.json",
    summary: "data/custom_cases/<case_id>.json. A package saved from the Cases screen so it can be run again.",
    extra: "Unknown fields are rejected. loan_package is checked again with the loan-package schema before it is saved.",
    groups: [
      {
        title: "The saved case",
        fields: [
          { name: "case_id", type: "string", required: true, meaning: "Id used as the file name. It cannot be empty." },
          { name: "name", type: "string", required: true, meaning: "The name shown on Cases." },
          { name: "loan_package", type: "object", required: true, meaning: "A full loan package. Validated with the loan-package schema." },
          { name: "notes", type: "string", required: false, meaning: "Free text on the case. Not used in the decision." },
          { name: "expected", type: "object", required: false, meaning: "Reserved for an optional oracle. Not required, and not compared by the official suite." },
        ],
      },
    ],
  },
];
