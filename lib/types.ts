export type Outcome = "QUALIFIED" | "INCOMPLETE_REQUEST_DOCS" | "REJECTED";

export interface RuntimeSettings {
  ocr_critical_field_confidence_floor: number;
  minimum_image_short_side_px: number;
  ocr_min_bytes_per_pixel: number;
  ledger_balance_tolerance: number;
  paystub_ach_tolerance: number;
  weekly_periods_per_year: number;
  biweekly_periods_per_year: number;
  semimonthly_periods_per_month: number;
  months_per_year: number;
  minimum_clustered_deposit_months: number;
  excluded_inflow_phrases: string[];
  recurring_debt_min_months: number;
  recurring_amount_tolerance: number;
  tier1_satisfies_paystub_days: boolean;
  tier1_satisfies_w2_years: boolean;
  liquid_account_subtypes: string[];
  excluded_account_subtypes: string[];
  include_estimated_closing_costs: boolean;
  currency_decimal_places: number;
  dti_decimal_places: number;
  max_document_pages: number;
  max_document_bytes: number;
  /** Most documents one zip may hold (default 50). */
  zip_max_files?: number;
  /** Most megabytes a zip's files may total once unpacked (default 200). */
  zip_max_uncompressed_mb?: number;
  /** Review thresholds (lender choices, not agency rules). 0 turns a threshold off. */
  /** A document scoring below this (0 to 100) is not used; the file goes to the Processor queue. */
  min_document_confidence?: number;
  /** An approval whose decision confidence is below this (0 to 100) becomes a review instead. */
  min_decision_confidence_to_approve?: number;
  /** DTI within this many points under the cap goes to an underwriter. */
  dti_review_band_points?: number;
  /** Income sources may differ from qualifying income by this % before an underwriter reviews them. */
  income_disagreement_tolerance_percent?: number;
  /** A deposit must also be at least this many dollars before it needs sourcing. */
  large_deposit_min_dollars?: number;
  /** Two copies of one document agree when every figure is within this many dollars. */
  duplicate_figure_tolerance?: number;
  webhook_enabled: boolean;
  webhook_shared_secret: string;
  document_model_uri: string;
  /** When true, a local model may read a page docintel refused. It never decides the loan. Default on. */
  llm_fallback: boolean;
  /** Order to try language models in: "ollama" (Qwen via Ollama), "local" (built-in Qwen2.5-3B). Both run on this computer. */
  llm_chain?: ("ollama" | "local")[];
  ollama_url?: string;
  ollama_model?: string;
  llm_timeout_seconds?: number;
}

export interface InvestorGuideline {
  investor_name: string;
  selling_guide_ref: string;
  required_paystub_days: number;
  required_w2_years: number;
  required_bank_statement_months: number;
  seasonal_income_min_years: number;
  max_dti_percent: number;
  gse_relief_program: string;
  /** Version label and effective date of this rule set (rulebook section 8). */
  rule_version?: string;
  effective_date?: string;
  /** Months of history needed before overtime, bonus or commission can count (Fannie Mae B3-3.3-02). Default 12. */
  variable_income_min_months?: number;
  /** Years of Schedule C history needed for a self-employed borrower (Fannie B3-3.5-01). Default 2. */
  self_employed_min_years?: number;
  /** A deposit that needs sourcing is listed as a condition when above this % of monthly qualifying income. Default 50. */
  large_deposit_percent_of_income?: number;
  /** Paystub base YTD may differ from base pay x months elapsed by this % before review (FNMA-FIX-001). Default 20. No official tolerance exists; this is a test value. */
  ytd_consistency_tolerance_percent?: number;
  /** A statement whose period ended more than this many days before the application is not used. 0 or absent = off. */
  max_statement_age_days?: number;
  /** Hours may vary by this percent and still count as fixed base pay. Fannie Mae B3-3.3-01. Default 10. */
  fixed_hours_variation_percent?: number;
  /** Unemployment tied to seasonal work may be counted. Agency programs yes, Non-QM no, unless set. */
  seasonal_unemployment_allowed?: boolean;
  /** Months of statements a seasonal deposit pattern needs. Lender program rule. Absent means the product's statement window. */
  seasonal_statement_months?: number;
  /** Recurring check deposits may differ from their median by this percent. Default 25. */
  check_pay_amount_variation_percent?: number;
  /** When true, a bank-statement program may count probable payroll checks. Default false: an underwriter decides. */
  count_recurring_check_deposits?: boolean;
}

export type GuidelineBook = Record<string, InvestorGuideline>;

export interface LoanPackage {
  package_metadata: {
    loan_id: string;
    source_system?: string;
    submission_timestamp?: string;
    lender_id?: string;
    target_investor: string;
    product_code: string;
    /** Initial loan application date. Paystub age is measured from it (Fannie Mae B3-3.2-01). */
    application_date?: string;
  };
  loan_terms: {
    loan_purpose?: string;
    loan_amount: number;
    property_purchase_price: number;
    estimated_closing_costs: number;
    proposed_monthly_payment_piti: {
      principal_and_interest?: number;
      property_taxes?: number;
      homeowners_insurance?: number;
      hoa_dues?: number;
      total_piti: number;
    };
  };
  applicants: Applicant[];
  credit_bureau_liabilities: {
    bureau_source?: string;
    pull_date?: string;
    credit_score_representative?: number;
    tradelines: Tradeline[];
  };
  verification_evidence: {
    tier_1_digital_feeds: Tier1Ref[];
    tier_2_uploaded_documents: Tier2Ref[];
  };
}

export interface Applicant {
  applicant_id: string;
  role: string;
  full_name: string;
  ssn_last4?: string;
  stated_employment_status?: string;
  on_property_title?: boolean;
  pos_stated_monthly_income?: number;
  pos_stated_liquid_assets?: number;
  /** Optional. SEASONAL or SECOND_JOB, when the application says so. */
  other_income?: { type?: string; description?: string }[];
}

export interface Tradeline {
  tradeline_id: string;
  creditor: string;
  account_type?: string;
  unpaid_balance?: number;
  monthly_payment: number;
  applicant_id: string;
}

export interface Tier1Ref {
  feed_id: string;
  provider: string;
  verification_type?: string;
  applicant_id: string;
  payload_ref: string;
}

export interface Tier2Ref {
  doc_id: string;
  applicant_id: string;
  pos_upload_label: string;
  mime_type?: string;
  file_ref: string;
  /** Only these pages of file_ref (a document found inside a combined PDF), first and last, 1-based. */
  page_range?: [number, number];
  /** Set when the file was unpacked from a zip: the zip's name and the entry inside it. */
  source_zip?: string;
  zip_entry?: string;
}

export interface TraceStep {
  step: string;
  detail: string;
}

export interface IncomeComponent {
  label: string;
  monthly_amount: number;
  source: string;
  included: boolean;
  reason?: string;
  /** Rulebook stream status: CALCULATED | NOT_ELIGIBLE | INSUFFICIENT_EVIDENCE | NEEDS_REVIEW */
  status?: string;
  rule_ref?: string;
  /** The calculations[] record behind monthly_amount. */
  calc_id?: string;
}

export interface EvidenceItem {
  id: string;
  file_ref: string;
  kind: string;
  tier: "tier1" | "tier2";
  read_by: string;
  status: "used" | "held" | "rejected" | "info";
  summary: string;
  checks_passed?: number;
  checks_total?: number;
  /** Pages of file_ref this item covers, when the file held several documents. */
  pages?: [number, number];
  /** The zip the file came from, when it was unpacked from one. */
  source_zip?: string;
  /** How sure the reading is (extraction only; never blended with validation or rules). */
  confidence?: Confidence;
  /** True when figures from this document went into income. */
  fed_income?: boolean;
  /** A scan read twice: the first attempt and the 400 dpi retry, and which one was used. */
  read_attempts?: { attempt: number; dpi: number | null; method: string; checks_passed?: number; checks_total?: number; used?: boolean; error?: string }[];
  /** "handwritten notes found on page 2" and similar. */
  notes?: string[];
}

export type Band = "High" | "Medium" | "Low";

/** A 0 to 100 score with its band and the plain reasons behind it (each with the points it added or took away). */
export interface Confidence {
  score: number;
  band: Band;
  reasons: { text: string; points: number }[];
}

/** Where a figure is printed and how sure the reader is of it (0 to 100). */
export interface CalcSource {
  doc_id: string;
  file_ref: string;
  page?: number;
  box?: number[];
  field_confidence?: number;
  /** Below the reading floor: shown as "uncertain". */
  uncertain?: boolean;
}

export type CalcInput =
  | { label: string; value: number; source?: CalcSource; calc_id?: undefined; counted?: boolean }
  | { label: string; value: number; calc_id: string; source?: undefined; counted?: boolean };

/** One calculated number, with the formula and the figures it came from. */
export interface Calculation {
  id: string;
  label: string;
  value: number;
  formula: string;
  formula_with_values: string;
  inputs: CalcInput[];
  rule_id: string | null;
  rule_source_url: string | null;
  result_status: string;
  /** True when this number depends, directly or through another calculation, on an uncertain figure. */
  depends_on_uncertain?: boolean;
}

export type Queue = "Processor" | "Underwriter" | "Fraud and QC" | "Closing";

/** One open item with the queue that owns it. */
export interface WorkItem {
  id: string;
  queue: Queue;
  code: string;
  kind: "review" | "missing" | "condition" | "investigation";
  text: string;
}

export interface IncomeComparisonRow {
  employer: string;
  source: string;
  monthly: number;
  compared_with: string;
  compared_amount: number;
  difference: number;
  difference_percent: number | null;
  /** Only like-for-like rows can disagree; the others are shown for reference. */
  can_disagree: boolean;
  disagrees: boolean;
  note: string;
  link?: { file_ref: string; page?: number; box?: number[]; find?: string };
}

export type DepositStatus = "payroll_matched" | "payroll" | "transfer_own" | "p2p" | "refund" | "loan_proceeds" | "other_income" | "unexplained";

export interface DepositRow {
  date: string;
  account: string;
  description: string;
  amount: number;
  status: DepositStatus;
  note?: string;
  above_threshold?: boolean;
  doc_id: string;
  file_ref: string;
  page?: number;
  box?: number[];
}

export interface DepositsPanel {
  rows: DepositRow[];
  totals: Partial<Record<DepositStatus, { count: number; amount: number }>>;
  threshold: number;
  dropped_overlap: number;
}

export interface StatementWindow {
  account: string;
  required: string[];
  present: string[];
  missing: string[];
  /** The month where a gap was found (an internal hole), if any. */
  gap_found: string | null;
}

export interface DataCheck {
  check: string;
  passed: boolean;
  message: string;
  doc_id?: string;
}

export interface AssetLine {
  holder: string;
  account: string;
  subtype: string;
  current_balance: number;
  included: boolean;
  reason: string;
  /** Statement that printed this ending balance, when the balance was read from a page. */
  doc_id?: string;
  file_ref?: string;
  page?: number;
  box?: number[];
  conf?: number;
}

export interface UndisclosedDebt {
  payee: string;
  monthly_amount: number;
}

export interface UnderwritingWorksheet {
  worksheet_id: string;
  loan_id: string;
  evaluated_at: string;
  source: string;
  outcome: Outcome;
  reason_code: string;
  secondary_flags: string[];
  guideline_key: string;
  investor_name: string;
  selling_guide_ref: string;
  gse_relief_program: string | null;
  gse_relief_eligible: boolean;
  audit_copy_token: string | null;
  gross_monthly_qualifying_income: number | null;
  normalized_gross_monthly_income: number | null;
  stated_income_rejected: number | null;
  excluded_income_reason: string | null;
  verified_liquid_assets: number | null;
  required_cash_to_close: number | null;
  asset_shortfall_amount: number | null;
  proposed_piti: number | null;
  borrower_monthly_debts: number | null;
  dti_percent: number | null;
  max_dti_percent: number | null;
  excluded_tradeline_ids: string[];
  detected_undisclosed_debts: UndisclosedDebt[];
  missing_or_illegible_items: string[];
  income_components: IncomeComponent[];
  asset_accounts: AssetLine[];
  calculation_trace: TraceStep[];
  /** Items an underwriter must decide (rulebook NEEDS_REVIEW). */
  review_items?: string[];
  /** Non-blocking conditions to clear before closing (rulebook CALCULATED - PROVISIONAL). */
  conditions?: string[];
  /** Plain-language requests the lender can send to the borrower (rulebook section 7.1). */
  borrower_requests?: string[];
  rule_version?: string | null;
  evidence?: EvidenceItem[];
  borrower_names?: string[];
  stated_monthly_income?: number | null;
  loan_amount?: number;
  property_purchase_price?: number;
  loan_purpose?: string;
  /** Four-state decision for people: APPROVE | DECLINE | NEEDS_DOCUMENTS | NEEDS_REVIEW.
   *  `outcome` keeps the sponsor's three values for system compatibility. */
  decision?: "APPROVE" | "DECLINE" | "NEEDS_DOCUMENTS" | "NEEDS_REVIEW";
  requires_human_review?: boolean;
  /** Reason code of each review item, in the same order as review_items. */
  review_codes?: string[];
  /** Every open item with the queue that owns it. */
  work_items?: WorkItem[];
  /** Queues that hold at least one open item. */
  queues?: Queue[];
  /** One record per calculated number. */
  calculations?: Calculation[];
  /** How sure the decision is, from facts in this worksheet. Never changes the outcome by itself. */
  decision_confidence?: Confidence;
  /** Cross-document checks that ran (paystub vs deposits, W-2 vs transcript, ...). */
  cross_checks?: { check: string; passed: boolean }[];
  income_comparison?: IncomeComparisonRow[];
  deposits?: DepositsPanel;
  statement_windows?: StatementWindow[];
  /** Date, duplicate and check-number checks; a failed one names the figure that was not used. */
  data_checks?: DataCheck[];
  /** Duplicates found and how they were handled. */
  duplicate_notes?: string[];
}

/** A person's decision on a file, kept beside the system's worksheet (never overwriting it). */
export interface HumanReview {
  review_id: string;
  worksheet_id: string;
  loan_id: string;
  reviewer: string;
  action: "APPROVE" | "APPROVE_WITHOUT_INCOME" | "REQUEST_DOCUMENTS" | "DECLINE";
  note: string;
  reviewed_at: string;
  items_reviewed: string[];
  /** The queue the reviewer worked as. */
  role?: Queue;
  /** work_items ids this person cleared. */
  items_cleared?: string[];
}

export interface ExpectedOutcome {
  outcome?: string;
  reason_code?: string;
  secondary_flags?: string[];
  gse_relief_eligible?: boolean;
  audit_copy_token?: string;
  gross_monthly_qualifying_income?: number;
  normalized_gross_monthly_income?: number;
  stated_income_rejected?: number;
  verified_liquid_assets?: number;
  required_cash_to_close?: number;
  asset_shortfall_amount?: number;
  dti_percent?: number;
  excluded_tradeline_ids?: string[];
  excluded_income_reason?: string;
  detected_undisclosed_debts?: UndisclosedDebt[];
  missing_or_illegible_items?: string[];
  /** Exact content duplicates the worksheet must name, and say it ignored. */
  duplicate_notes?: string[];
  notes?: string;
}

export interface SuiteCaseResult {
  case_id: string;
  set?: string;
  file: string;
  passed: boolean;
  mismatches: string[];
  worksheet: UnderwritingWorksheet;
}
