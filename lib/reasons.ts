/**
 * Plain-English meaning of every reason code, for the lender-facing report.
 * The codes stay in the API for systems; people read these sentences.
 */
import type { Queue, UnderwritingWorksheet } from "./types";

export type Stage = "qualified" | "needs_documents" | "needs_review" | "declined";

export const REASONS: Record<string, { title: string; detail: string }> = {
  PASS_STRAIGHT_THROUGH: { title: "Qualified", detail: "Income, debts and assets meet the program rules with no exceptions." },
  PASS_BANK_STATEMENT_CLUSTERING: { title: "Qualified on bank-statement income", detail: "Recurring payroll deposits over the full statement window support the income." },
  PASS_SEASONAL_INCOME_VALIDATED: { title: "Qualified with seasonal income", detail: "Seasonal wages have the required two-year history and were counted." },
  PASS_NON_BORROWING_SPOUSE_EXCLUDED: { title: "Qualified (spouse's debts excluded)", detail: "A non-borrowing spouse's debts were left out, as the rules allow." },
  PASS_WITH_UNDISCLOSED_DEBT_INCLUDED: { title: "Qualified after adding a hidden debt", detail: "A recurring loan payment found in the bank statements was added to the debts and the loan still fits." },
  FAIL_DTI_EXCEEDED: { title: "Declined: payments too high for the income", detail: "Debt-to-income is above the program limit." },
  FAIL_DTI_EXCEEDED_AFTER_SPIKE_NORMALIZATION: { title: "Declined after removing one-time pay", detail: "Without the one-time bonus or overtime, debt-to-income is above the limit." },
  FAIL_DTI_EXCEEDED_SEASONAL_HISTORY_INSUFFICIENT: { title: "Declined: seasonal income cannot count yet", detail: "Seasonal wages lack the two-year history, and without them debt-to-income is above the limit." },
  FAIL_INSUFFICIENT_ASSETS_CASH_TO_CLOSE: { title: "Declined: not enough cash to close", detail: "Verified savings do not cover the down payment and closing costs." },
  ERR_LEDGER_MATH_MISMATCH: { title: "Declined: a statement does not add up", detail: "A bank statement's balances contradict its own transactions. The file needs investigation." },
  ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED: { title: "Needs a clearer copy", detail: "A scan or photo could not be read reliably. No figures were guessed." },
  ERR_ILLEGIBLE_DOCUMENT: { title: "Needs a readable document", detail: "A document could not be read." },
  ERR_DOCUMENT_EXCEEDS_BOUNDS: { title: "Document too large", detail: "A file is over the size or page limit." },
  ERR_INSUFFICIENT_DOCUMENTATION: { title: "Needs more documents", detail: "Required documents for this program are missing or out of date." },
  ERR_INSUFFICIENT_STATEMENT_HISTORY: { title: "Needs more bank statements", detail: "The program requires more months of statements." },
  ERR_NON_CONTIGUOUS_STATEMENT_GAP: { title: "Missing a statement month", detail: "The statements skip a month; the window must be continuous." },
  ERR_UNSUPPORTED_GUIDELINE: { title: "Program not set up", detail: "The investor and product on this loan are not in the guideline book." },
  REVIEW_DECLINING_SELF_EMPLOYMENT_INCOME: { title: "Underwriter review: falling business income", detail: "Self-employment income dropped year over year. A written cash-flow analysis is required before it is used." },
  REVIEW_PAYSTUB_W2_CONFLICT: { title: "Underwriter review: employer mismatch", detail: "The paystub and W-2s name different employers." },
  REVIEW_PAYSTUB_DEPOSIT_MISMATCH: { title: "Underwriter review: pay does not match deposits", detail: "The paystub's net pay does not appear as a deposit in the bank statements." },
  REVIEW_DECLINING_VARIABLE_INCOME: { title: "Underwriter review: falling overtime or bonus", detail: "Overtime, bonus or commission is lower this year. It counts only after the lender confirms it has stabilized." },
  REVIEW_YTD_BASE_INCONSISTENT: { title: "Underwriter review: year-to-date pay does not fit", detail: "Year-to-date base pay on the paystub does not match the regular pay rate for the time worked." },
  REVIEW_BORROWER_IDENTITY_MISMATCH: { title: "Underwriter review: name mismatch", detail: "An income document is in a name that is not a borrower on the loan." },
  REVIEW_PAY_FREQUENCY_CONFLICT: { title: "Underwriter review: pay dates do not fit the schedule", detail: "Paystub dates do not match the pay frequency printed on them." },
  REVIEW_W2_TRANSCRIPT_MISMATCH: { title: "Underwriter review: W-2 and IRS transcript differ", detail: "W-2 wages and the IRS transcript for the same year do not match." },
  REVIEW_SELF_EMPLOYMENT_LOSS: { title: "Underwriter review: business loss", detail: "A tax year shows a business loss. A written cash-flow analysis is required." },
  REVIEW_UNSUPPORTED_INCOME_TYPE: { title: "Underwriter review: income type not automated", detail: "The borrower has an income type outside the automated scope (W-2 and self-employment)." },
  REVIEW_DEPOSIT_PATTERN_GAP: { title: "Underwriter review: payroll gap", detail: "Payroll deposits are missing from part of the statement window." },
  REVIEW_MODEL_READ_SCAN: {
    title: "Underwriter review: a scan was read by a model",
    detail: "The document reader could not read a scan or photo, so a model on this computer read it. Every figure was found in the scanned words, but a person must check them against the page before the loan can be approved.",
  },
  REVIEW_CONFLICTING_DUPLICATE: {
    title: "Review: two copies of a document disagree",
    detail: "The same document was sent twice and the copies show different figures. Neither copy was used until a person checks them.",
  },
  REVIEW_LOW_DOCUMENT_CONFIDENCE: {
    title: "Review: a document was not read clearly enough",
    detail: "A document's reading scored below the lender's minimum confidence, so its figures were set aside until a person checks them.",
  },
  REVIEW_LOW_DECISION_CONFIDENCE: {
    title: "Underwriter review: approval with low confidence",
    detail: "The file meets the rules, but its decision confidence is below the lender's minimum for an automatic approval.",
  },
  REVIEW_INCOME_SOURCES_DISAGREE: {
    title: "Underwriter review: income sources disagree",
    detail: "Two sources for the same income differ by more than the lender's tolerance.",
  },
  REVIEW_HANDWRITTEN_DOCUMENT: {
    title: "Review: a handwritten document",
    detail: "A document appears to be handwritten. Code does not read handwriting into income; a person checks it.",
  },
  REVIEW_DTI_NEAR_CAP: {
    title: "Underwriter review: DTI close to the limit",
    detail: "Debt-to-income is within the lender's review band under the program limit.",
  },
  REVIEW_DECLINING_VARIABLE_BASE: {
    title: "Underwriter review: hourly pay is falling",
    detail: "Hours or the hourly rate are lower this year. The lower current pace is what was counted, and an underwriter confirms it.",
  },
  REVIEW_VARIABLE_BASE_SHORT_HISTORY: {
    title: "Underwriter review: hourly history is short",
    detail: "Base pay varies with the hours, and there is less than a year of history. It is not counted until an underwriter accepts it.",
  },
  REVIEW_DECLINING_SEASONAL_INCOME: {
    title: "Underwriter review: seasonal pay is falling",
    detail: "The most recent season paid less than the one before. It is not counted automatically.",
  },
  REVIEW_SEASONAL_CONTINUANCE: {
    title: "Underwriter review: a seasonal job may be between seasons",
    detail: "The borrower says the job is seasonal and simply out of season. An underwriter decides whether it will continue.",
  },
  REVIEW_CHECK_PAID_INCOME: {
    title: "Underwriter review: pay appears to arrive as a check",
    detail: "Recurring check deposits look like pay. On a bank-statement loan they are listed and not counted until an underwriter accepts them.",
  },
  ERR_SEASONAL_NEEDS_12_MONTHS: {
    title: "Needs a full year of statements",
    detail: "Pay from this source arrives in some months and not others, and the statements on file are shorter than the seasonal window.",
  },
};

/** What the borrower is told, for reason codes whose request is not built from the file's own details. */
export const BORROWER_MESSAGE: Record<string, string> = {
  REVIEW_MODEL_READ_SCAN:
    "One of your documents is a scan or photo. A loan officer is checking it by hand, which can take a little longer. To speed this up, you can upload the original PDF downloaded from your bank or employer.",
  REVIEW_CONFLICTING_DUPLICATE:
    "You sent the same document twice, and the two copies show different figures. Please send the original PDF downloaded from your bank or employer.",
  REVIEW_LOW_DOCUMENT_CONFIDENCE:
    "One of your documents could not be read clearly enough. Please upload the original PDF downloaded from your bank or employer, or a sharp, flat scan of every page.",
  REVIEW_HANDWRITTEN_DOCUMENT:
    "One of your documents is handwritten. Please send printed payroll records, a written verification of employment the employer signs, or your W-2s and IRS transcripts. A clearer photo of the same handwritten page will not replace those.",
  REVIEW_VARIABLE_BASE_SHORT_HISTORY:
    "Your hours change from paycheck to paycheck, and we do not have a full year of that pay yet. Please send W-2s or a written verification of employment showing this year's pay and last year's.",
  REVIEW_CHECK_PAID_INCOME:
    "Some of your deposits look like paychecks. Please send paystubs, W-2s, or a written verification of employment so that pay can be confirmed.",
  ERR_SEASONAL_NEEDS_12_MONTHS:
    "Your pay from a seasonal job comes in some months and not others. Please send 12 months of statements so the full year can be measured.",
  REVIEW_SEASONAL_CONTINUANCE:
    "You listed seasonal work that is not on the latest tax documents. Please send this year's pay records if the job is continuing, or tell us the job has ended.",
};

/**
 * Who owns each open item. One table: the engine stamps the queue on every item from here.
 *   Processor     missing or unreadable documents, low document confidence, borrower requests, handwriting
 *   Underwriter   income judgment calls, DTI band, low decision confidence
 *   Fraud and QC  ledger math, tampering, conflicting duplicates, identity, W-2 against the IRS transcript
 *   Closing       deposits that need sourcing and other conditions before closing
 */
export const QUEUES: Queue[] = ["Processor", "Underwriter", "Fraud and QC", "Closing"];

export const QUEUE_OF: Record<string, Queue> = {
  ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED: "Processor",
  ERR_ILLEGIBLE_DOCUMENT: "Processor",
  ERR_DOCUMENT_EXCEEDS_BOUNDS: "Processor",
  ERR_INSUFFICIENT_DOCUMENTATION: "Processor",
  ERR_INSUFFICIENT_STATEMENT_HISTORY: "Processor",
  ERR_NON_CONTIGUOUS_STATEMENT_GAP: "Processor",
  REVIEW_LOW_DOCUMENT_CONFIDENCE: "Processor",
  REVIEW_HANDWRITTEN_DOCUMENT: "Processor",
  REVIEW_MODEL_READ_SCAN: "Processor",
  BORROWER_REQUEST: "Processor",
  REVIEW_DECLINING_VARIABLE_INCOME: "Underwriter",
  REVIEW_YTD_BASE_INCONSISTENT: "Underwriter",
  REVIEW_SELF_EMPLOYMENT_LOSS: "Underwriter",
  REVIEW_DECLINING_SELF_EMPLOYMENT_INCOME: "Underwriter",
  REVIEW_UNSUPPORTED_INCOME_TYPE: "Underwriter",
  REVIEW_PAY_FREQUENCY_CONFLICT: "Underwriter",
  REVIEW_PAYSTUB_W2_CONFLICT: "Underwriter",
  REVIEW_PAYSTUB_DEPOSIT_MISMATCH: "Underwriter",
  REVIEW_DEPOSIT_PATTERN_GAP: "Underwriter",
  REVIEW_INCOME_SOURCES_DISAGREE: "Underwriter",
  REVIEW_LOW_DECISION_CONFIDENCE: "Underwriter",
  REVIEW_DTI_NEAR_CAP: "Underwriter",
  REVIEW_DECLINING_VARIABLE_BASE: "Underwriter",
  REVIEW_VARIABLE_BASE_SHORT_HISTORY: "Underwriter",
  REVIEW_DECLINING_SEASONAL_INCOME: "Underwriter",
  REVIEW_SEASONAL_CONTINUANCE: "Underwriter",
  REVIEW_CHECK_PAID_INCOME: "Underwriter",
  ERR_SEASONAL_NEEDS_12_MONTHS: "Processor",
  ERR_LEDGER_MATH_MISMATCH: "Fraud and QC",
  TAMPER_SUSPECTED: "Fraud and QC",
  REVIEW_CONFLICTING_DUPLICATE: "Fraud and QC",
  REVIEW_BORROWER_IDENTITY_MISMATCH: "Fraud and QC",
  REVIEW_W2_TRANSCRIPT_MISMATCH: "Fraud and QC",
  CONDITION: "Closing",
};

export function queueOf(code: string): Queue {
  return QUEUE_OF[code] ?? (code.startsWith("REVIEW_") ? "Underwriter" : "Processor");
}

/** A file is cleared when every queue that holds an item has recorded a decision. */
export function openQueues(ws: Pick<UnderwritingWorksheet, "queues">, reviews: { role?: Queue }[]): Queue[] {
  // Decisions recorded before roles existed were underwriter decisions.
  const decided = new Set(reviews.map((r) => r.role ?? "Underwriter"));
  return (ws.queues ?? []).filter((q) => !decided.has(q));
}

export function stageOf(ws: Pick<UnderwritingWorksheet, "outcome" | "reason_code">): Stage {
  if (ws.outcome === "QUALIFIED") return "qualified";
  if (ws.outcome === "REJECTED") return "declined";
  return ws.reason_code.startsWith("REVIEW_") ? "needs_review" : "needs_documents";
}

export const STAGE_LABEL: Record<Stage, string> = {
  qualified: "Qualified",
  needs_documents: "Needs documents",
  needs_review: "Needs underwriter review",
  declined: "Declined",
};

export function reasonText(code: string): { title: string; detail: string } {
  return REASONS[code] ?? { title: code.replaceAll("_", " ").toLowerCase(), detail: "" };
}

export const HUMAN_ACTION: Record<string, { label: string; cls: string; detail: string }> = {
  APPROVE: { label: "Approved by underwriter", cls: "pass", detail: "The underwriter accepted the income as calculated." },
  APPROVE_WITHOUT_INCOME: { label: "Approved without the flagged income", cls: "pass", detail: "The underwriter left the flagged income out and approved on the rest." },
  REQUEST_DOCUMENTS: { label: "Underwriter requested documents", cls: "warn", detail: "The underwriter asked the borrower for more evidence." },
  DECLINE: { label: "Declined by underwriter", cls: "fail", detail: "The underwriter declined the file." },
};
