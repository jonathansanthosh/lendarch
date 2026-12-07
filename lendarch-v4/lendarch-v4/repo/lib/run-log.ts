import type { LoanPackage, UnderwritingWorksheet } from "./types";

export interface RunLogLine {
  phase: "received" | "processing" | "output";
  message: string;
}

function money(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "n/a";
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** The package lines shown as soon as a run starts, before any document is read. */
export function receivedLines(pkg: LoanPackage): RunLogLine[] {
  const lines: RunLogLine[] = [];
  const received = (message: string) => lines.push({ phase: "received", message });
  const meta = pkg.package_metadata;
  received(`Package ${meta.loan_id} from ${meta.source_system ?? "unknown source"} at ${meta.submission_timestamp ?? "an unspecified time"}.`);
  received(`Routed to ${meta.target_investor}:${meta.product_code} for lender ${meta.lender_id ?? "unspecified"}.`);
  received(
    `Terms: ${pkg.loan_terms.loan_purpose ?? "loan"} ${money(pkg.loan_terms.loan_amount)} on a ${money(pkg.loan_terms.property_purchase_price)} purchase, closing costs ${money(pkg.loan_terms.estimated_closing_costs)}, proposed PITI ${money(pkg.loan_terms.proposed_monthly_payment_piti.total_piti)}.`,
  );
  for (const applicant of pkg.applicants) {
    received(
      `Applicant ${applicant.applicant_id} ${applicant.full_name} is ${applicant.role}, stated income ${money(applicant.pos_stated_monthly_income)}, stated assets ${money(applicant.pos_stated_liquid_assets)}.`,
    );
  }
  if (pkg.credit_bureau_liabilities.tradelines.length === 0) {
    received(`Credit report ${pkg.credit_bureau_liabilities.bureau_source ?? ""} has no tradelines.`);
  }
  for (const line of pkg.credit_bureau_liabilities.tradelines) {
    received(`Tradeline ${line.tradeline_id} ${line.creditor} ${money(line.monthly_payment)}/mo on ${line.applicant_id}.`);
  }
  if (pkg.verification_evidence.tier_1_digital_feeds.length === 0) received("No Tier 1 digital feeds were attached.");
  for (const feed of pkg.verification_evidence.tier_1_digital_feeds) {
    received(`Tier 1 ${feed.feed_id} ${feed.provider} ${feed.verification_type ?? ""} → ${feed.payload_ref}.`);
  }
  if (pkg.verification_evidence.tier_2_uploaded_documents.length === 0) received("No uploaded documents were attached.");
  for (const doc of pkg.verification_evidence.tier_2_uploaded_documents) {
    received(`Document ${doc.doc_id} ${doc.pos_upload_label} (${doc.mime_type ?? "file"}) → ${doc.file_ref}.`);
  }
  return lines;
}

/** The decision lines appended when a worksheet is finished. */
export function outputLines(worksheet: UnderwritingWorksheet): RunLogLine[] {
  const lines: RunLogLine[] = [];
  const output = (message: string) => lines.push({ phase: "output", message });
  output(`Decision ${worksheet.outcome} / ${worksheet.reason_code}.`);
  if (worksheet.secondary_flags.length) output(`Secondary flags: ${worksheet.secondary_flags.join(", ")}.`);
  output(
    `Qualifying income ${money(worksheet.gross_monthly_qualifying_income)}, debts ${money(worksheet.borrower_monthly_debts)}, PITI ${money(worksheet.proposed_piti)}, DTI ${worksheet.dti_percent ?? "n/a"}% against a ${worksheet.max_dti_percent ?? "n/a"}% cap.`,
  );
  output(`Liquid assets ${money(worksheet.verified_liquid_assets)}, cash to close ${money(worksheet.required_cash_to_close)}, shortfall ${money(worksheet.asset_shortfall_amount)}.`);
  if (worksheet.gse_relief_eligible) output(`GSE relief applied: ${worksheet.gse_relief_program ?? "unnamed program"}${worksheet.audit_copy_token ? `, token ${worksheet.audit_copy_token}` : ""}.`);
  if (worksheet.excluded_tradeline_ids.length) output(`Excluded tradelines: ${worksheet.excluded_tradeline_ids.join(", ")}.`);
  for (const debt of worksheet.detected_undisclosed_debts) {
    output(`Undisclosed debt added: ${debt.payee} ${money(debt.monthly_amount)}/mo.`);
  }
  for (const item of worksheet.missing_or_illegible_items) output(`Hold item: ${item}`);
  if (worksheet.excluded_income_reason) output(`Income left out: ${worksheet.excluded_income_reason}`);
  output(`Worksheet ${worksheet.worksheet_id} written at ${worksheet.evaluated_at}.`);
  return lines;
}

/** Turn a package and its worksheet into the three-part run log shown on the desk. */
export function buildRunLog(pkg: LoanPackage, worksheet: UnderwritingWorksheet): RunLogLine[] {
  const processing: RunLogLine[] = worksheet.calculation_trace.length
    ? worksheet.calculation_trace.map((step) => ({ phase: "processing", message: `${step.step}: ${step.detail}` }))
    : [{ phase: "processing", message: "The engine returned no intermediate steps." }];
  return [...receivedLines(pkg), ...processing, ...outputLines(worksheet)];
}
