import fs from "fs";
import crypto from "crypto";
import { readDocument, readingTrace } from "./document-model";
import { scoreImage } from "./image-confidence";
import { money, namesMatch, roundHalfUp, significantOverlap } from "./money";
import { resolveInsideRoot } from "./paths";
import {
  formatMonth,
  monthKey,
  num,
  readPdf,
  shiftMonth,
  type BankStatement,
  type Paystub,
  type W2Form,
} from "./evidence";
import { loadGuidelines, loadSettings } from "./store";
import type {
  Applicant,
  AssetLine,
  IncomeComponent,
  LoanPackage,
  Outcome,
  RuntimeSettings,
  Tier1Ref,
  Tradeline,
  UnderwritingWorksheet,
  UndisclosedDebt,
} from "./types";
import { validateLoanPackage } from "./validate";

interface PayrollFact {
  employer: string;
  employee: string;
  frequency: string;
  perPeriodBase: number;
  monthlyBase: number;
  w2Years: number[];
  payDates: string[];
  active: boolean;
}

interface AssetFact {
  holder: string;
  subtype: string;
  name: string;
  balance: number;
  daysRequested: number | null;
}

interface HalcyonWage {
  taxYear: number;
  ein: string;
  employer: string;
  wages: number;
}

interface Gathered {
  statements: BankStatement[];
  paystubs: Paystub[];
  w2s: W2Form[];
  payroll: PayrollFact | null;
  tier1Asset: { accounts: AssetFact[]; auditToken: string | null; daysRequested: number };
  halcyonWages: HalcyonWage[];
  scheduleC: { taxYear: number; amount: number }[];
  hasTier1Income: boolean;
  hasTier1Assets: boolean;
  gseFromFeed: boolean;
}

function borrowers(pkg: LoanPackage): Applicant[] {
  return pkg.applicants.filter((applicant) => applicant.role !== "NON_BORROWING_SPOUSE");
}

function toMonthly(amount: number, frequency: string, settings: RuntimeSettings): number {
  switch (frequency.toUpperCase()) {
    case "WEEKLY":
      return (amount * settings.weekly_periods_per_year) / settings.months_per_year;
    case "BIWEEKLY":
      return (amount * settings.biweekly_periods_per_year) / settings.months_per_year;
    case "SEMIMONTHLY":
      return amount * settings.semimonthly_periods_per_month;
    case "ANNUAL":
      return amount / settings.months_per_year;
    default:
      return amount;
  }
}

function reliefAvailable(program: string): boolean {
  const name = program.trim();
  return name.length > 0 && !/^none\b/i.test(name);
}

function readJson(fileRef: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(resolveInsideRoot(fileRef), "utf8")) as Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function codeOf(value: unknown): string {
  if (typeof value === "string") return value.toUpperCase();
  const record = asRecord(value);
  return String(record.code ?? record.pay_frequency ?? "").toUpperCase();
}

function loadTier1(ref: Tier1Ref, settings: RuntimeSettings, into: Gathered) {
  const payload = readJson(ref.payload_ref);
  const provider = ref.provider.toLowerCase();
  if (provider.includes("plaid") && (ref.verification_type ?? "").includes("PAYROLL") || provider.includes("plaid") && payload.payroll_income) {
    readPlaidPayroll(payload, settings, into);
    return;
  }
  if (provider.includes("plaid") || payload.report) {
    readPlaidAssets(payload, into);
    return;
  }
  if (provider.includes("equifax") || payload.consumers) {
    readEquifax(payload, settings, into);
    return;
  }
  if (provider.includes("halcyon") || payload.transcripts) {
    readHalcyon(payload, into);
  }
}

function readPlaidPayroll(payload: Record<string, unknown>, settings: RuntimeSettings, into: Gathered) {
  const items = asArray(payload.items);
  for (const item of items) {
    for (const income of asArray(asRecord(item).payroll_income)) {
      const stubs = asArray(asRecord(income).pay_stubs);
      const w2s = asArray(asRecord(income).w2s);
      let base = 0;
      let frequency = "MONTHLY";
      let employer = "";
      let employee = "";
      const payDates: string[] = [];
      for (const stub of stubs) {
        const record = asRecord(stub);
        const period = asRecord(record.pay_period_details);
        frequency = codeOf(period.pay_frequency || frequency);
        employer = String(asRecord(record.employer).name ?? employer);
        employee = String(asRecord(record.employee).name ?? employee);
        if (period.pay_date) payDates.push(String(period.pay_date));
        const breakdown = asArray(asRecord(record.earnings).breakdown);
        const regular = breakdown.find((line) => codeOf(asRecord(line).canonical_description) === "REGULAR_PAY");
        const amount = regular ? num(asRecord(regular).current_amount) : num(period.gross_earnings);
        if (amount > base) base = amount;
      }
      const years = w2s
        .map((form) => Number(asRecord(form).tax_year))
        .filter((year) => Number.isFinite(year));
      if (base > 0) {
        into.payroll = {
          employer,
          employee,
          frequency,
          perPeriodBase: base,
          monthlyBase: toMonthly(base, frequency, settings),
          w2Years: years,
          payDates,
          active: true,
        };
        into.hasTier1Income = true;
        into.gseFromFeed = true;
      }
    }
  }
}

function readPlaidAssets(payload: Record<string, unknown>, into: Gathered) {
  const report = asRecord(payload.report);
  const token = String(payload.audit_copy_token ?? report.audit_copy_token ?? "") || null;
  const days = num(report.days_requested);
  const accounts: AssetFact[] = [];
  for (const item of asArray(report.items)) {
    for (const account of asArray(asRecord(item).accounts)) {
      const record = asRecord(account);
      const owners = asArray(record.owners);
      const names = owners.flatMap((owner) => asArray(asRecord(owner).names).map(String));
      accounts.push({
        holder: names[0] ?? "",
        subtype: String(record.subtype ?? record.type ?? "other").toLowerCase(),
        name: String(record.name ?? record.official_name ?? "Account"),
        balance: num(asRecord(record.balances).current),
        daysRequested: days,
      });
    }
  }
  into.tier1Asset = { accounts, auditToken: token, daysRequested: days };
  into.hasTier1Assets = accounts.length > 0;
  if (token) into.gseFromFeed = true;
}

function readEquifax(payload: Record<string, unknown>, settings: RuntimeSettings, into: Gathered) {
  const gse = asRecord(payload.gseValidation);
  const fannie = asRecord(gse.fannieMaeDay1Certainty);
  const freddie = asRecord(gse.freddieMacAim);
  if (fannie.eligible === true || freddie.eligible === true) into.gseFromFeed = true;
  for (const consumer of asArray(payload.consumers)) {
    const person = asRecord(asRecord(consumer).personalInformation);
    const name = asRecord(person.name);
    const employee = [name.firstName, name.middleName, name.lastName].filter(Boolean).join(" ");
    for (const job of asArray(asRecord(consumer).employments)) {
      const record = asRecord(job);
      const status = codeOf(record.employmentStatus);
      if (status && status !== "ACTIVE") continue;
      const compensation = asRecord(record.compensation);
      const frequency = codeOf(compensation.payFrequency);
      const rate = num(asRecord(compensation.rateOfPay).amount ?? compensation.rateOfPay);
      const annual = num(compensation.annualizedBaseCompensation ?? compensation.annualizedBaseIncome);
      const monthly = annual > 0 ? annual / settings.months_per_year : toMonthly(rate, frequency, settings);
      const years = asArray(record.annualIncomeSummary)
        .map((row) => Number(asRecord(row).year))
        .filter((year) => {
          const asOf = String(asRecord(asArray(record.annualIncomeSummary).find((item) => Number(asRecord(item).year) === year)).asOfDate ?? "");
          return asOf.endsWith("-12-31") || asOf === "";
        });
      into.payroll = {
        employer: String(asRecord(record.employer).employerName ?? ""),
        employee,
        frequency: frequency || "ANNUAL",
        perPeriodBase: rate || annual,
        monthlyBase: monthly,
        w2Years: years,
        payDates: [],
        active: true,
      };
      into.hasTier1Income = true;
    }
  }
}

function readHalcyon(payload: Record<string, unknown>, into: Gathered) {
  for (const transcript of asArray(payload.transcripts)) {
    const record = asRecord(transcript);
    const year = Number(record.tax_year);
    const summary = asRecord(record.income_summary);
    const scheduleC = num(record.schedule_c_net_profit_loss ?? summary.schedule_c_net_profit_loss);
    if (Number.isFinite(year)) into.scheduleC.push({ taxYear: year, amount: scheduleC });
    for (const wage of asArray(record.w2_wage_records)) {
      const row = asRecord(wage);
      into.halcyonWages.push({
        taxYear: year,
        ein: String(row.employer_ein ?? row.employer?.valueOf?.() ?? ""),
        employer: String(row.employer_name ?? asRecord(row.employer).name ?? ""),
        wages: num(row.wages ?? row.wages_box_1),
      });
    }
  }
}

function daysBetween(laterIso: string, earlierIso: string): number {
  const later = Date.parse(laterIso);
  const earlier = Date.parse(earlierIso);
  if (Number.isNaN(later) || Number.isNaN(earlier)) return 9999;
  return Math.abs(later - earlier) / 86_400_000;
}

function isPayrollDescription(description: string): boolean {
  return /PAYROLL|DIRECT DEP|ACH DEPOSIT/i.test(description);
}

function excludedInflow(description: string, settings: RuntimeSettings): boolean {
  const upper = description.toUpperCase();
  return settings.excluded_inflow_phrases.some((phrase) => phrase.trim() && upper.includes(phrase.toUpperCase()));
}

function blankWorksheet(pkg: LoanPackage, source: string): UnderwritingWorksheet {
  return {
    worksheet_id: crypto.randomUUID(),
    loan_id: pkg.package_metadata.loan_id,
    evaluated_at: new Date().toISOString(),
    source,
    outcome: "REJECTED",
    reason_code: "ERR_UNSUPPORTED_GUIDELINE",
    secondary_flags: [],
    guideline_key: `${pkg.package_metadata.target_investor}:${pkg.package_metadata.product_code}`,
    investor_name: "",
    selling_guide_ref: "",
    gse_relief_program: null,
    gse_relief_eligible: false,
    audit_copy_token: null,
    gross_monthly_qualifying_income: null,
    normalized_gross_monthly_income: null,
    stated_income_rejected: null,
    excluded_income_reason: null,
    verified_liquid_assets: null,
    required_cash_to_close: null,
    asset_shortfall_amount: null,
    proposed_piti: pkg.loan_terms.proposed_monthly_payment_piti.total_piti,
    borrower_monthly_debts: null,
    dti_percent: null,
    max_dti_percent: null,
    excluded_tradeline_ids: [],
    detected_undisclosed_debts: [],
    missing_or_illegible_items: [],
    income_components: [],
    asset_accounts: [],
    calculation_trace: [],
  };
}

function finish(
  sheet: UnderwritingWorksheet,
  outcome: Outcome,
  reason: string,
  trace: { step: string; detail: string }[],
): UnderwritingWorksheet {
  sheet.outcome = outcome;
  sheet.reason_code = reason;
  sheet.calculation_trace = trace;
  return sheet;
}

export interface UnderwriteProgress {
  note?: (step: string, detail: string) => void;
  thinking?: (text: string) => void;
}

export async function underwrite(pkg: LoanPackage, source = "api", progress?: UnderwriteProgress): Promise<UnderwritingWorksheet> {
  const schemaErrors = validateLoanPackage(pkg);
  if (schemaErrors.length) {
    throw new Error(`Loan package failed schema validation: ${schemaErrors.join("; ")}`);
  }
  const settings = loadSettings();
  const guidelines = loadGuidelines();
  const sheet = blankWorksheet(pkg, source);
  const trace: { step: string; detail: string }[] = [];
  const pushTrace = trace.push.bind(trace);
  trace.push = ((...items: { step: string; detail: string }[]) => {
    progress?.thinking?.("");
    for (const item of items) progress?.note?.(item.step, item.detail);
    return pushTrace(...items);
  }) as typeof trace.push;
  const key = sheet.guideline_key;
  const rule = guidelines[key];
  if (!rule) {
    trace.push({ step: "Guideline lookup", detail: `${key} is not in the guideline book, so the package cannot be underwritten.` });
    return finish(sheet, "REJECTED", "ERR_UNSUPPORTED_GUIDELINE", trace);
  }
  sheet.investor_name = rule.investor_name;
  sheet.selling_guide_ref = rule.selling_guide_ref;
  sheet.max_dti_percent = rule.max_dti_percent;
  sheet.gse_relief_program = reliefAvailable(rule.gse_relief_program) ? rule.gse_relief_program : null;
  trace.push({
    step: "Guideline lookup",
    detail: `${key}: paystubs ${rule.required_paystub_days} days, W-2 years ${rule.required_w2_years}, statements ${rule.required_bank_statement_months}, seasonal years ${rule.seasonal_income_min_years}, max DTI ${rule.max_dti_percent}%.`,
  });

  const places = settings.currency_decimal_places;
  const gathered: Gathered = {
    statements: [],
    paystubs: [],
    w2s: [],
    payroll: null,
    tier1Asset: { accounts: [], auditToken: null, daysRequested: 0 },
    halcyonWages: [],
    scheduleC: [],
    hasTier1Income: false,
    hasTier1Assets: false,
    gseFromFeed: false,
  };

  for (const feed of pkg.verification_evidence.tier_1_digital_feeds) {
    loadTier1(feed, settings, gathered);
    trace.push({ step: "Tier 1 feed", detail: `${feed.provider} ${feed.verification_type ?? ""} from ${feed.payload_ref}.` });
  }

  const illegible: string[] = [];
  if (pkg.verification_evidence.tier_2_uploaded_documents.length === 0) {
    trace.push({
      step: "Document model",
      detail: "This package has no Tier 2 pages, so the document model was not asked to read one.",
    });
  }
  for (const doc of pkg.verification_evidence.tier_2_uploaded_documents) {
    const full = resolveInsideRoot(doc.file_ref);
    const stat = fs.statSync(full);
    if (stat.size > settings.max_document_bytes) {
      illegible.push(`${doc.doc_id} exceeds the ${settings.max_document_bytes} byte document limit.`);
      trace.push({ step: "Document model", detail: `${doc.doc_id} is over the byte limit, so the model was not asked to read it.` });
      continue;
    }
    const mime = (doc.mime_type ?? "").toLowerCase();
    const isImage = mime.startsWith("image/") || /\.(jpe?g|png)$/i.test(doc.file_ref);
    let pageText = "";
    let pageCount = 1;
    let imageBlocked = false;
    if (isImage) {
      trace.push({ step: "Image confidence", detail: `Scoring ${doc.doc_id} before the model reads it.` });
      const score = await scoreImage(full, settings);
      trace.push({
        step: "Image confidence",
        detail: `${doc.doc_id} scored ${score.confidence.toFixed(3)} by ${score.method}. ${score.detail} Floor is ${settings.ocr_critical_field_confidence_floor}.`,
      });
      pageText = score.text || "No readable text was recovered from this image.";
      imageBlocked = score.confidence < settings.ocr_critical_field_confidence_floor;
    } else {
      const pdf = readPdf(full);
      pageCount = pdf.pageCount;
      if (pdf.pageCount > settings.max_document_pages) {
        illegible.push(`${doc.doc_id} is ${pdf.pageCount} pages, over the ${settings.max_document_pages} page limit.`);
        trace.push({ step: "Document model", detail: `${doc.doc_id} is over the page limit, so the model was not asked to read it.` });
        continue;
      }
      pageText = pdf.text || "No text layer was found in this PDF.";
    }
    const reading = await readDocument({
      modelId: settings.document_model_uri,
      docId: doc.doc_id,
      fileRef: doc.file_ref,
      text: pageText,
      pageCount,
      onNote: (step, detail) => {
        trace.push({ step, detail });
      },
      onThinking: (text) => progress?.thinking?.(text),
    });
    trace.push(...readingTrace(reading, doc.doc_id, doc.file_ref));
    if (imageBlocked) {
      illegible.push(
        `${doc.doc_id} (${doc.file_ref}) scored below the ${settings.ocr_critical_field_confidence_floor} confidence floor. Send a clear PDF or a higher-resolution scan.`,
      );
      trace.push({
        step: "Model decision",
        detail: "The image is below the confidence floor, so the model's figures were not used and income was not calculated from this page.",
      });
      continue;
    }
    if (!reading.accepted) {
      illegible.push(`${doc.doc_id} (${doc.file_ref}) ${reading.rejectReason}`);
      continue;
    }
    if (reading.statement) gathered.statements.push(reading.statement);
    else if (reading.paystub) gathered.paystubs.push(reading.paystub);
    else if (reading.w2) gathered.w2s.push(reading.w2);
    else if (reading.tax) gathered.scheduleC.push({ taxYear: reading.tax.taxYear, amount: reading.tax.scheduleC });
  }

  if (illegible.length) {
    sheet.missing_or_illegible_items = illegible;
    trace.push({ step: "Legibility gate", detail: "Unreadable evidence stops the file before income or DTI is calculated." });
    const reason = illegible.some((item) => /confidence floor|rescan|resolution/i.test(item))
      ? "ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED"
      : illegible.some((item) => /byte document limit|page limit/i.test(item))
        ? "ERR_DOCUMENT_EXCEEDS_BOUNDS"
        : "ERR_ILLEGIBLE_DOCUMENT";
    return finish(sheet, "INCOMPLETE_REQUEST_DOCS", reason, trace);
  }

  const ledgerFailures = gathered.statements.filter((statement) => {
    const expected = statement.beginning + statement.credits - statement.debits;
    return Math.abs(expected - statement.ending) > settings.ledger_balance_tolerance;
  });
  if (ledgerFailures.length) {
    const sample = ledgerFailures[0];
    const expected = money(sample.beginning + sample.credits - sample.debits, places);
    trace.push({
      step: "Ledger check",
      detail: `${sample.account} ${sample.month}: ${sample.beginning} + ${sample.credits} − ${sample.debits} = ${expected}, but the statement says ${sample.ending}.`,
    });
  } else if (gathered.statements.length) {
    trace.push({ step: "Ledger check", detail: "Every statement reconciles within the ledger tolerance." });
  }

  const payrollDeposits = gathered.statements.flatMap((statement) =>
    statement.transactions.filter((txn) => txn.amount > 0 && isPayrollDescription(txn.description)),
  );
  const achMismatch =
    gathered.paystubs.length > 0 &&
    payrollDeposits.length > 0 &&
    gathered.paystubs.some(
      (stub) => !payrollDeposits.some((deposit) => Math.abs(deposit.amount - stub.net) <= settings.paystub_ach_tolerance),
    );
  if (achMismatch) {
    trace.push({
      step: "Paystub cross-check",
      detail: `Paystub net pay does not match a payroll deposit within $${settings.paystub_ach_tolerance}.`,
    });
    sheet.secondary_flags.push("ERR_PAYSTUB_ACH_DEPOSIT_MISMATCH");
  }

  if (ledgerFailures.length) {
    return finish(sheet, "REJECTED", "ERR_LEDGER_MATH_MISMATCH", trace);
  }

  const altDoc = rule.required_paystub_days === 0 && rule.required_w2_years === 0 && rule.required_bank_statement_months > 0;
  const depositAccount = pickDepositAccount(gathered.statements);
  if (altDoc) {
    const hold = statementWindowHold(depositAccount, gathered.statements, rule.required_bank_statement_months, key);
    if (hold) {
      sheet.missing_or_illegible_items = hold.items;
      trace.push({ step: "Statement window", detail: hold.items.join(" ") });
      return finish(sheet, "INCOMPLETE_REQUEST_DOCS", hold.reason, trace);
    }
    trace.push({
      step: "Statement window",
      detail: `${rule.required_bank_statement_months} contiguous months are present on ${depositAccount?.account ?? "the deposit account"}.`,
    });
  }

  const components: IncomeComponent[] = [];
  let statedRejected: number | null = null;
  let strippedSpike = false;

  if (gathered.payroll) {
    components.push({
      label: `Base pay from ${gathered.payroll.employer || "Tier 1 payroll"}`,
      monthly_amount: gathered.payroll.monthlyBase,
      source: "tier1",
      included: true,
    });
  } else if (gathered.paystubs.length) {
    const latest = [...gathered.paystubs].sort((a, b) => a.payDate.localeCompare(b.payDate)).at(-1)!;
    const baseMonthly = toMonthly(latest.base, latest.frequency, settings);
    const grossMonthly = toMonthly(latest.gross, latest.frequency, settings);
    const variable = latest.overtime + latest.bonus;
    const unstable =
      latest.oneTime ||
      gathered.paystubs.some((stub) => stub.bonus !== latest.bonus || stub.overtime !== latest.overtime);
    if (variable > 0 && unstable) {
      strippedSpike = true;
      statedRejected = grossMonthly;
      components.push({
        label: "Regular base pay",
        monthly_amount: baseMonthly,
        source: latest.fileRef,
        included: true,
      });
      components.push({
        label: "One-time overtime and bonus",
        monthly_amount: grossMonthly - baseMonthly,
        source: latest.fileRef,
        included: false,
        reason: "Removed because the stub labels it discretionary or one-time, or the amount is not stable across the stubs on file.",
      });
    } else {
      components.push({
        label: "Gross pay",
        monthly_amount: grossMonthly,
        source: latest.fileRef,
        included: true,
      });
    }
  } else if (altDoc && depositAccount) {
    const clustered = clusterDeposits(gathered.statements, depositAccount.account, settings);
    const months = new Set(gathered.statements.filter((statement) => statement.account === depositAccount.account).map((statement) => statement.month));
    const monthCount = Math.max(months.size, 1);
    const total = clustered.reduce((sum, row) => sum + row.total, 0);
    const monthly = total / monthCount;
    components.push({
      label: "Clustered payroll deposits",
      monthly_amount: monthly,
      source: depositAccount.fileRef,
      included: true,
      reason: clustered.map((row) => `${row.description}: $${money(row.total, places)} across ${row.months} months`).join("; "),
    });
    trace.push({
      step: "Deposit clustering",
      detail: `Excluded phrases removed internal transfers and person-to-person credits. Qualifying deposits average $${money(monthly, places)} over ${monthCount} months.`,
    });
  }

  const primaryEmployer = gathered.payroll?.employer || gathered.paystubs[0]?.employer || dominantEmployer(gathered.w2s);
  const secondary = groupSecondaryW2s(gathered.w2s, primaryEmployer);
  let seasonalExcluded = false;
  for (const group of secondary) {
    const years = [...group.years.keys()];
    const averageAnnual = [...group.years.values()].reduce((sum, wages) => sum + wages, 0) / years.length;
    const monthly = averageAnnual / settings.months_per_year;
    if (years.length >= rule.seasonal_income_min_years) {
      components.push({
        label: `Seasonal wages from ${group.employer}`,
        monthly_amount: monthly,
        source: "w2",
        included: true,
        reason: `Present in ${years.sort().join(" and ")}, which meets the ${rule.seasonal_income_min_years}-year rule.`,
      });
    } else {
      seasonalExcluded = true;
      const yearLabel = years[0] ?? "";
      sheet.excluded_income_reason = `${yearLabel} seasonal W-2 ($${money(averageAnnual, 0).toLocaleString("en-US")}) lacks required ${rule.seasonal_income_min_years}-year history under Fannie Mae B3-3.3-08.`;
      components.push({
        label: `Seasonal wages from ${group.employer}`,
        monthly_amount: monthly,
        source: "w2",
        included: false,
        reason: sheet.excluded_income_reason,
      });
    }
  }

  const selfEmployed = borrowers(pkg).some((applicant) => applicant.stated_employment_status === "SELF_EMPLOYED");
  if (selfEmployed && gathered.scheduleC.length >= 2) {
    const recent = [...gathered.scheduleC].sort((a, b) => b.taxYear - a.taxYear).slice(0, 2);
    const monthly = recent.reduce((sum, row) => sum + row.amount, 0) / recent.length / settings.months_per_year;
    components.push({
      label: "Schedule C net profit",
      monthly_amount: monthly,
      source: "tax-transcript",
      included: true,
      reason: `Averaged ${recent.map((row) => row.taxYear).join(" and ")}.`,
    });
  }

  const qualifying = components.filter((component) => component.included).reduce((sum, component) => sum + component.monthly_amount, 0);
  sheet.income_components = components.map((component) => ({
    ...component,
    monthly_amount: money(component.monthly_amount, places),
  }));
  sheet.gross_monthly_qualifying_income = money(qualifying, places);
  sheet.normalized_gross_monthly_income = sheet.gross_monthly_qualifying_income;
  sheet.stated_income_rejected = statedRejected === null ? null : money(statedRejected, places);

  const assetLines = buildAssets(pkg, gathered, settings);
  sheet.asset_accounts = assetLines.map((line) => ({ ...line, current_balance: money(line.current_balance, places) }));
  const liquid = assetLines.filter((line) => line.included).reduce((sum, line) => sum + line.current_balance, 0);
  sheet.verified_liquid_assets = money(liquid, places);
  const downPayment = pkg.loan_terms.property_purchase_price - pkg.loan_terms.loan_amount;
  const cashToClose = downPayment + (settings.include_estimated_closing_costs ? pkg.loan_terms.estimated_closing_costs : 0);
  sheet.required_cash_to_close = money(cashToClose, places);
  sheet.asset_shortfall_amount = money(Math.max(0, cashToClose - liquid), places);
  sheet.audit_copy_token = gathered.tier1Asset.auditToken;
  sheet.gse_relief_eligible = Boolean(sheet.gse_relief_program) && gathered.gseFromFeed && gathered.hasTier1Income;

  const debt = monthlyDebts(pkg, gathered.statements, settings, sheet);
  sheet.borrower_monthly_debts = money(debt.total, places);
  const piti = pkg.loan_terms.proposed_monthly_payment_piti.total_piti;
  const dti = qualifying > 0 ? ((debt.total + piti) / qualifying) * 100 : Number.POSITIVE_INFINITY;
  sheet.dti_percent = Number.isFinite(dti) ? roundHalfUp(dti, settings.dti_decimal_places) : null;
  trace.push({
    step: "DTI",
    detail: `($${money(debt.total, places)} debts + $${money(piti, places)} PITI) / $${money(qualifying, places)} income = ${sheet.dti_percent ?? "n/a"}%. Cap is ${rule.max_dti_percent}%.`,
  });

  const dtiFails = sheet.dti_percent === null || sheet.dti_percent > rule.max_dti_percent;
  if (dtiFails) {
    const reason = strippedSpike
      ? "FAIL_DTI_EXCEEDED_AFTER_SPIKE_NORMALIZATION"
      : seasonalExcluded
        ? "FAIL_DTI_EXCEEDED_SEASONAL_HISTORY_INSUFFICIENT"
        : "FAIL_DTI_EXCEEDED";
    return finish(sheet, "REJECTED", reason, trace);
  }

  const docHold = conventionalDocHold(pkg, rule, settings, gathered);
  if (docHold) {
    sheet.missing_or_illegible_items = docHold.items;
    trace.push({ step: "Document window", detail: docHold.items.join(" ") });
    return finish(sheet, "INCOMPLETE_REQUEST_DOCS", docHold.reason, trace);
  }

  if ((sheet.verified_liquid_assets ?? 0) + 1e-6 < (sheet.required_cash_to_close ?? 0)) {
    trace.push({
      step: "Cash to close",
      detail: `Verified liquid assets $${sheet.verified_liquid_assets} are short of cash to close $${sheet.required_cash_to_close} by $${sheet.asset_shortfall_amount}.`,
    });
    return finish(sheet, "REJECTED", "FAIL_INSUFFICIENT_ASSETS_CASH_TO_CLOSE", trace);
  }

  let reason = "PASS_STRAIGHT_THROUGH";
  if (sheet.detected_undisclosed_debts.length) reason = "PASS_WITH_UNDISCLOSED_DEBT_INCLUDED";
  else if (sheet.excluded_tradeline_ids.length) reason = "PASS_NON_BORROWING_SPOUSE_EXCLUDED";
  else if (components.some((component) => component.included && component.label.startsWith("Seasonal"))) reason = "PASS_SEASONAL_INCOME_VALIDATED";
  else if (altDoc) reason = "PASS_BANK_STATEMENT_CLUSTERING";
  trace.push({ step: "Decision", detail: `${reason}. Assets cover cash to close and DTI is within the cap.` });
  return finish(sheet, "QUALIFIED", reason, trace);
}

function pickDepositAccount(statements: BankStatement[]): BankStatement | null {
  const checking = statements.filter((statement) => statement.subtype === "checking");
  const pool = checking.length ? checking : statements;
  if (!pool.length) return null;
  return [...pool].sort((a, b) => a.month.localeCompare(b.month)).at(-1) ?? null;
}

function statementWindowHold(
  latest: BankStatement | null,
  statements: BankStatement[],
  required: number,
  guidelineKey: string,
): { reason: string; items: string[] } | null {
  if (!latest) {
    return {
      reason: "ERR_INSUFFICIENT_STATEMENT_HISTORY",
      items: [`No readable bank statement was provided. ${guidelineKey} requires ${required} contiguous months.`],
    };
  }
  const months = [
    ...new Set(statements.filter((statement) => statement.account === latest.account).map((statement) => statement.month)),
  ].sort();
  const end = months[months.length - 1];
  const needed: string[] = [];
  for (let index = required - 1; index >= 0; index -= 1) needed.push(shiftMonth(end, -index));
  const missing = needed.filter((month) => !months.includes(month));
  if (!missing.length) return null;
  const span = months.length >= 2 ? monthDistance(months[0], months[months.length - 1]) + 1 : months.length;
  const internalGap = span > months.length;
  if (internalGap) {
    const hole = missing[0];
    const previous = shiftMonth(hole, -1);
    const next = shiftMonth(hole, 1);
    return {
      reason: "ERR_NON_CONTIGUOUS_STATEMENT_GAP",
      items: [`Missing ${formatMonth(hole)} checking statement (gap detected between ${formatMonth(previous)} and ${formatMonth(next)}).`],
    };
  }
  const first = formatMonth(missing[0]);
  const last = formatMonth(missing[missing.length - 1]);
  const range = missing.length === 1 ? first : `${first} – ${last}`;
  return {
    reason: "ERR_INSUFFICIENT_STATEMENT_HISTORY",
    items: [
      `Missing ${missing.length} consecutive monthly checking statements (${range}) required by ${guidelineKey}.`,
    ],
  };
}

function monthDistance(start: string, end: string): number {
  const [sy, sm] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  return (ey - sy) * 12 + (em - sm);
}

function clusterDeposits(statements: BankStatement[], account: string, settings: RuntimeSettings) {
  const groups = new Map<string, { description: string; total: number; months: Set<string> }>();
  for (const statement of statements.filter((item) => item.account === account)) {
    for (const txn of statement.transactions) {
      if (txn.amount <= 0 || excludedInflow(txn.description, settings) || !isPayrollDescription(txn.description)) continue;
      const key = txn.description.toUpperCase();
      const group = groups.get(key) ?? { description: txn.description, total: 0, months: new Set<string>() };
      group.total += txn.amount;
      group.months.add(txn.month);
      groups.set(key, group);
    }
  }
  return [...groups.values()]
    .filter((group) => group.months.size >= settings.minimum_clustered_deposit_months)
    .map((group) => ({ description: group.description, total: group.total, months: group.months.size }));
}

function dominantEmployer(w2s: W2Form[]): string {
  const totals = new Map<string, number>();
  for (const form of w2s) totals.set(form.employer, (totals.get(form.employer) ?? 0) + form.wages);
  return [...totals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

function groupSecondaryW2s(w2s: W2Form[], primaryEmployer: string) {
  const groups = new Map<string, { employer: string; years: Map<number, number> }>();
  for (const form of w2s) {
    if (primaryEmployer && namesMatch(form.employer, primaryEmployer)) continue;
    if (primaryEmployer && significantOverlap(form.employer, primaryEmployer)) continue;
    const group = groups.get(form.ein) ?? { employer: form.employer, years: new Map<number, number>() };
    group.years.set(form.taxYear, form.wages);
    groups.set(form.ein, group);
  }
  return [...groups.values()];
}

function buildAssets(pkg: LoanPackage, gathered: Gathered, settings: RuntimeSettings): AssetLine[] {
  const lines: AssetLine[] = [];
  const allowed = new Set(settings.liquid_account_subtypes.map((item) => item.toLowerCase()));
  const blocked = new Set(settings.excluded_account_subtypes.map((item) => item.toLowerCase()));
  const eligible = borrowers(pkg);

  for (const account of gathered.tier1Asset.accounts) {
    const owned = eligible.some((applicant) => namesMatch(applicant.full_name, account.holder));
    const liquid = allowed.has(account.subtype) && !blocked.has(account.subtype);
    lines.push({
      holder: account.holder,
      account: account.name,
      subtype: account.subtype,
      current_balance: account.balance,
      included: owned && liquid,
      reason: !owned ? "Holder is not a borrowing applicant." : !liquid ? `${account.subtype} is not an eligible liquid subtype.` : "Tier 1 balance.",
    });
  }

  const latestByAccount = new Map<string, BankStatement>();
  for (const statement of gathered.statements) {
    const current = latestByAccount.get(statement.account);
    if (!current || statement.month > current.month) latestByAccount.set(statement.account, statement);
  }
  if (!gathered.hasTier1Assets) {
    for (const statement of latestByAccount.values()) {
      const owned = eligible.some((applicant) => namesMatch(applicant.full_name, statement.holder));
      const liquid = allowed.has(statement.subtype) && !blocked.has(statement.subtype);
      lines.push({
        holder: statement.holder,
        account: statement.account,
        subtype: statement.subtype,
        current_balance: statement.ending,
        included: owned && liquid,
        reason: !owned
          ? "Account holder does not match a borrowing applicant, so the balance is not counted."
          : !liquid
            ? `${statement.subtype} is not an eligible liquid subtype.`
            : "Latest statement ending balance.",
      });
    }
  }
  return lines;
}

function monthlyDebts(
  pkg: LoanPackage,
  statements: BankStatement[],
  settings: RuntimeSettings,
  sheet: UnderwritingWorksheet,
): { total: number } {
  const borrowerIds = new Set(borrowers(pkg).map((applicant) => applicant.applicant_id));
  let total = 0;
  for (const tradeline of pkg.credit_bureau_liabilities.tradelines) {
    if (!borrowerIds.has(tradeline.applicant_id)) {
      sheet.excluded_tradeline_ids.push(tradeline.tradeline_id);
      continue;
    }
    total += tradeline.monthly_payment;
  }

  const disclosed = pkg.credit_bureau_liabilities.tradelines.filter((line) => borrowerIds.has(line.applicant_id));
  const groups = new Map<string, { payee: string; amount: number; months: Set<string> }>();
  for (const statement of statements) {
    for (const txn of statement.transactions) {
      if (txn.amount >= 0 || isPayrollDescription(txn.description)) continue;
      if (/WHOLE FOODS|ELECTRIC|UTILITY|GROCERY|RENT PAYMENT/i.test(txn.description)) continue;
      const amount = Math.abs(txn.amount);
      if (alreadyDisclosed(txn.description, amount, disclosed, settings)) continue;
      const key = txn.description.toUpperCase();
      const group = groups.get(key) ?? { payee: key, amount, months: new Set<string>() };
      if (Math.abs(group.amount - amount) <= settings.recurring_amount_tolerance) {
        group.months.add(txn.month);
        groups.set(key, group);
      }
    }
  }
  const found: UndisclosedDebt[] = [];
  for (const group of groups.values()) {
    if (group.months.size >= settings.recurring_debt_min_months) {
      found.push({ payee: group.payee, monthly_amount: money(group.amount, settings.currency_decimal_places) });
      total += group.amount;
    }
  }
  sheet.detected_undisclosed_debts = found;
  return { total };
}

function alreadyDisclosed(description: string, amount: number, tradelines: Tradeline[], settings: RuntimeSettings): boolean {
  return tradelines.some(
    (line) =>
      Math.abs(line.monthly_payment - amount) <= settings.recurring_amount_tolerance &&
      (significantOverlap(description, line.creditor) || significantOverlap(line.creditor, description)),
  );
}

function conventionalDocHold(
  pkg: LoanPackage,
  rule: { required_paystub_days: number; required_w2_years: number; required_bank_statement_months: number },
  settings: RuntimeSettings,
  gathered: Gathered,
): { reason: string; items: string[] } | null {
  const items: string[] = [];
  const tier1CoversPaystubs = settings.tier1_satisfies_paystub_days && gathered.hasTier1Income;
  const tier1CoversW2 = settings.tier1_satisfies_w2_years && gathered.hasTier1Income;
  const submitted = pkg.package_metadata.submission_timestamp ?? "";

  if (rule.required_paystub_days > 0 && !tier1CoversPaystubs) {
    const fresh = [...gathered.paystubs, ...(gathered.payroll?.payDates ?? []).map((payDate) => ({ payDate }))].some((stub) =>
      submitted ? daysBetween(submitted, stub.payDate) <= rule.required_paystub_days : gathered.paystubs.length > 0,
    );
    if (!fresh) items.push(`A paystub dated within ${rule.required_paystub_days} days of submission is required.`);
  }

  if (rule.required_w2_years > 0 && !tier1CoversW2) {
    const years = new Set<number>([...gathered.w2s.map((form) => form.taxYear), ...(gathered.payroll?.w2Years ?? [])]);
    if (years.size < rule.required_w2_years) {
      items.push(`${rule.required_w2_years} tax years of W-2s are required and ${years.size} were found.`);
    }
  }

  const assetDaysCovered =
    gathered.hasTier1Assets && gathered.tier1Asset.daysRequested >= rule.required_bank_statement_months * 30;
  if (rule.required_bank_statement_months > 0 && !assetDaysCovered && !altStyle(rule)) {
    const hold = statementWindowHold(
      pickDepositAccount(gathered.statements),
      gathered.statements,
      rule.required_bank_statement_months,
      "this product",
    );
    if (hold && gathered.statements.length > 0) items.push(...hold.items);
    else if (hold && !gathered.hasTier1Assets) items.push(...hold.items);
  }

  if (!items.length) return null;
  const reason = items.some((item) => /gap detected/i.test(item))
    ? "ERR_NON_CONTIGUOUS_STATEMENT_GAP"
    : "ERR_INSUFFICIENT_DOCUMENTATION";
  return { reason, items };
}

function altStyle(rule: { required_paystub_days: number; required_w2_years: number }): boolean {
  return rule.required_paystub_days === 0 && rule.required_w2_years === 0;
}
