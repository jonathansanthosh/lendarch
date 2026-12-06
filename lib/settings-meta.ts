import type { RuntimeSettings } from "./types";

export interface SettingField {
  key: keyof RuntimeSettings;
  group: string;
  label: string;
  help: string;
  kind: "number" | "boolean" | "string" | "string-list";
  min?: number;
  max?: number;
  step?: number;
}

export const SETTING_FIELDS: SettingField[] = [
  {
    key: "ocr_critical_field_confidence_floor",
    group: "Document reading",
    label: "Critical-field confidence floor",
    help: "Balances and account numbers on a photo must score at or above this confidence. Below it, the file is sent back and the loan is not calculated.",
    kind: "number",
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: "minimum_image_short_side_px",
    group: "Document reading",
    label: "Minimum image short side (px)",
    help: "A page photo smaller than this on its shorter side cannot resolve account digits. Confidence is scaled down by actual size divided by this size.",
    kind: "number",
    min: 1,
    step: 1,
  },
  {
    key: "document_model_uri",
    group: "Document reading",
    label: "Tier 2 document model",
    help: "Pinned local model that reads every uploaded statement, paystub, W-2, and transcript. The same weights download into this project's models folder on whatever machine runs the desk. Temperature is fixed at 0 so a rerun of the same page produces the same reading. Restart the desk after changing it.",
    kind: "string",
  },
  {
    key: "ocr_min_bytes_per_pixel",
    group: "Document reading",
    label: "Minimum image detail (bytes per pixel)",
    help: "A JPEG or PNG thinner than this has too little detail to trust a balance. Confidence is scaled by actual detail divided by this number.",
    kind: "number",
    min: 0.001,
    step: 0.01,
  },
  {
    key: "ledger_balance_tolerance",
    group: "Integrity",
    label: "Ledger balance tolerance ($)",
    help: "If beginning balance plus credits minus debits misses the ending balance by more than this amount, the statement is rejected as altered.",
    kind: "number",
    min: 0,
    step: 0.01,
  },
  {
    key: "paystub_ach_tolerance",
    group: "Integrity",
    label: "Paystub-to-deposit tolerance ($)",
    help: "If net pay and the payroll deposit in the same package disagree by more than this amount, the package is rejected.",
    kind: "number",
    min: 0,
    step: 0.01,
  },
  {
    key: "weekly_periods_per_year",
    group: "Income math",
    label: "Weekly periods per year",
    help: "Weekly gross pay is multiplied by this number and divided by months per year. The default, 52, is the standard mortgage factor. Changing it changes who qualifies.",
    kind: "number",
    min: 1,
    step: 1,
  },
  {
    key: "biweekly_periods_per_year",
    group: "Income math",
    label: "Biweekly periods per year",
    help: "Biweekly gross pay is multiplied by this number and divided by months per year. The default, 26, is the standard mortgage factor.",
    kind: "number",
    min: 1,
    step: 1,
  },
  {
    key: "semimonthly_periods_per_month",
    group: "Income math",
    label: "Semimonthly periods per month",
    help: "Semimonthly gross pay is multiplied by this number to become monthly income. The default is 2.",
    kind: "number",
    min: 1,
    step: 1,
  },
  {
    key: "months_per_year",
    group: "Income math",
    label: "Months per year",
    help: "Used to turn annual and per-period pay into a monthly amount, and to average multi-year seasonal wages.",
    kind: "number",
    min: 1,
    step: 1,
  },
  {
    key: "minimum_clustered_deposit_months",
    group: "Bank-statement income",
    label: "Minimum clustered deposit months",
    help: "A repeating deposit counts as income only after the same description shows up in at least this many separate months.",
    kind: "number",
    min: 1,
    step: 1,
  },
  {
    key: "excluded_inflow_phrases",
    group: "Bank-statement income",
    label: "Excluded inflow phrases",
    help: "Deposits whose description contains one of these phrases are left out of income. Internal transfers and person-to-person payments belong here.",
    kind: "string-list",
  },
  {
    key: "recurring_debt_min_months",
    group: "Undisclosed debt",
    label: "Minimum distinct months",
    help: "The same payee and amount in this many separate months, and missing from that borrower's credit report, is added to monthly debts.",
    kind: "number",
    min: 1,
    step: 1,
  },
  {
    key: "recurring_amount_tolerance",
    group: "Undisclosed debt",
    label: "Amount match tolerance ($)",
    help: "Two debits within this many dollars count as the same payment.",
    kind: "number",
    min: 0,
    step: 0.01,
  },
  {
    key: "tier1_satisfies_paystub_days",
    group: "Tier 1 relief",
    label: "Payroll feed satisfies the paystub window",
    help: "When a Plaid payroll or Work Number feed is on the package, do not also demand uploaded paystubs for the freshness window.",
    kind: "boolean",
  },
  {
    key: "tier1_satisfies_w2_years",
    group: "Tier 1 relief",
    label: "Payroll feed satisfies W-2 years",
    help: "When that feed is present, do not also demand the full count of uploaded W-2 years. The straight-through digital file qualifies with one digital W-2 because this is on.",
    kind: "boolean",
  },
  {
    key: "liquid_account_subtypes",
    group: "Assets",
    label: "Liquid account subtypes",
    help: "Only these account types are added into cash available to close.",
    kind: "string-list",
  },
  {
    key: "excluded_account_subtypes",
    group: "Assets",
    label: "Excluded account subtypes",
    help: "These balances are not cash to close, even if they also appear in the liquid list. Retirement accounts stay out unless you remove them here and add them to the liquid list.",
    kind: "string-list",
  },
  {
    key: "include_estimated_closing_costs",
    group: "Cash to close",
    label: "Include estimated closing costs",
    help: "Cash to close is the down payment plus the closing costs on the package when this is on.",
    kind: "boolean",
  },
  {
    key: "currency_decimal_places",
    group: "Rounding",
    label: "Dollar decimal places",
    help: "Dollar figures on the worksheet are rounded to this many places before they are shown or compared.",
    kind: "number",
    min: 0,
    max: 4,
    step: 1,
  },
  {
    key: "dti_decimal_places",
    group: "Rounding",
    label: "DTI decimal places",
    help: "The DTI percentage is rounded to this many places, and that rounded value is what is compared with the product cap.",
    kind: "number",
    min: 0,
    max: 4,
    step: 1,
  },
  {
    key: "max_document_pages",
    group: "Bounds",
    label: "Max document pages",
    help: "A file longer than this is returned for a smaller copy instead of being read without a limit.",
    kind: "number",
    min: 1,
    step: 1,
  },
  {
    key: "max_document_bytes",
    group: "Bounds",
    label: "Max document size (bytes)",
    help: "A file larger than this is returned for a smaller copy.",
    kind: "number",
    min: 1,
    step: 1,
  },
  {
    key: "webhook_enabled",
    group: "Webhook",
    label: "Webhook enabled",
    help: "When off, the POS/LOS endpoint refuses new packages.",
    kind: "boolean",
  },
  {
    key: "webhook_shared_secret",
    group: "Webhook",
    label: "Shared secret",
    help: "When set, the POS must send this value in the x-lendarch-secret header. Leave it empty only for local use.",
    kind: "string",
  },
];

export const GUIDELINE_FIELDS: {
  key: keyof import("./types").InvestorGuideline;
  label: string;
  help: string;
  kind: "string" | "number";
}[] = [
  {
    key: "investor_name",
    label: "Investor name",
    help: "Printed on the worksheet so a reviewer can see which investor's rulebook was applied.",
    kind: "string",
  },
  {
    key: "selling_guide_ref",
    label: "Selling guide reference",
    help: "The guide section this product is enforcing. Stored on the worksheet. It does not change the math by itself.",
    kind: "string",
  },
  {
    key: "required_paystub_days",
    label: "Required paystub days",
    help: "The newest paystub must be at least this fresh, unless a Tier 1 payroll feed is allowed to stand in. Zero means this product does not use paystubs.",
    kind: "number",
  },
  {
    key: "required_w2_years",
    label: "Required W-2 years",
    help: "How many distinct tax years of W-2s or an equivalent digital payroll feed are required. Zero means this product does not use W-2s.",
    kind: "number",
  },
  {
    key: "required_bank_statement_months",
    label: "Required bank-statement months",
    help: "Contiguous months required. On a bank-statement product (no paystubs and no W-2s) a short window or a gap stops the file before any income is guessed.",
    kind: "number",
  },
  {
    key: "seasonal_income_min_years",
    label: "Seasonal income minimum years",
    help: "A second job is added to base pay only when that employer appears in at least this many separate tax years. Fewer years and the wages are excluded.",
    kind: "number",
  },
  {
    key: "max_dti_percent",
    label: "Maximum DTI percent",
    help: "The loan is rejected when rounded DTI is above this number. Debts of borrowing applicants plus the proposed housing payment, divided by qualifying income.",
    kind: "number",
  },
  {
    key: "gse_relief_program",
    label: "GSE relief program",
    help: "Named on the worksheet when income and assets came from a Tier 1 feed. A blank value or a name that starts with None means this product has no relief.",
    kind: "string",
  },
];
