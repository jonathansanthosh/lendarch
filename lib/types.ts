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
  webhook_enabled: boolean;
  webhook_shared_secret: string;
  document_model_uri: string;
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
}

export interface AssetLine {
  holder: string;
  account: string;
  subtype: string;
  current_balance: number;
  included: boolean;
  reason: string;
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
  notes?: string;
}

export interface SuiteCaseResult {
  case_id: string;
  file: string;
  passed: boolean;
  mismatches: string[];
  worksheet: UnderwritingWorksheet;
}
