import fs from "fs";
import crypto from "crypto";
import path from "path";
import { readDocument, readingTrace, readScanWithVision } from "./document-model";
import { buildDepositsPanel, buildIncomeComparison, probablePayrollChecks } from "./panels";
import { BORROWER_MESSAGE, queueOf } from "./reasons";
import { CalcBook, fromCalc, printed, usdText } from "./calculations";
import { decisionConfidence, documentConfidence, fieldConfidence, type ReadMethod } from "./confidence";
import {
  DOCUMENT_TYPES,
  docintelAvailable,
  docintelTrace,
  docintelUnzip,
  isHeicBytes,
  runDocintel,
  toPaystub,
  toStatements,
  toW2,
  type DocintelResult,
} from "./docintel";
import { scoreImage } from "./image-confidence";
import { money, namesMatch, roundHalfUp, significantOverlap } from "./money";
import { fromRoot, resolveInsideRoot } from "./paths";
import {
  type FigurePlace,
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
import type { CalcInput, CalcSource, Calculation, Confidence, DataCheck, DepositRow, DepositsPanel, DepositStatus, EvidenceItem, IncomeComparisonRow, StatementWindow, WorkItem } from "./types";
import type {
  Applicant,
  AssetLine,
  IncomeComponent,
  InvestorGuideline,
  LoanPackage,
  Outcome,
  RuntimeSettings,
  Tier1Ref,
  Tier2Ref,
  TraceStep,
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
  scheduleC: { taxYear: number; amount: number; docId?: string; fileRef?: string; place?: FigurePlace }[];
  /** IRS transcript wage lines, for the W-2 vs transcript cross-check (FNMA-XCHK-W2-TRANSCRIPT). */
  transcripts: { taxYear: number; wages: number; unemployment?: number; taxpayer: string; joint: boolean; fileRef: string }[];
  hasTier1Income: boolean;
  hasTier1Assets: boolean;
  gseFromFeed: boolean;
}

/** Employment statuses the rules engine can calculate. Everything else goes to an underwriter. */
const SUPPORTED_EMPLOYMENT = new Set(["EMPLOYED", "SELF_EMPLOYED", "UNEMPLOYED", "W2", "SALARIED", "HOURLY"]);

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

/** toMonthly() as text: the words ("x 26 / 12") and the factor with values, for calculations[]. */
function monthlyFactor(frequency: string, settings: RuntimeSettings): string {
  switch (frequency.toUpperCase()) {
    case "WEEKLY":
      return ` x ${settings.weekly_periods_per_year} / ${settings.months_per_year}`;
    case "BIWEEKLY":
      return ` x ${settings.biweekly_periods_per_year} / ${settings.months_per_year}`;
    case "SEMIMONTHLY":
      return ` x ${settings.semimonthly_periods_per_month}`;
    case "ANNUAL":
      return ` / ${settings.months_per_year}`;
    default:
      return "";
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

function isPayrollDescription(description: string, category?: string): boolean {
  if (category) return category === "payroll";
  return /PAYROLL|DIRECT DEP|ACH DEPOSIT/i.test(description);
}

/** A credit that is never qualifying income: a configured phrase, or a docintel label such as transfer_in or p2p_in. */
function excludedInflow(description: string, settings: RuntimeSettings, treatment?: string): boolean {
  if (treatment && treatment.startsWith("excluded")) return true;
  const upper = description.toUpperCase();
  return settings.excluded_inflow_phrases.some((phrase) => phrase.trim() && upper.includes(phrase.toUpperCase()));
}

interface TakenDocument {
  accepted: boolean;
  reason: string;
  summary: string;
  statements: BankStatement[];
  paystub: Paystub | null;
  w2: W2Form | null;
  tax: { taxYear: number; amount: number; wages: number | null; unemployment?: number; taxpayer: string; joint: boolean; place?: FigurePlace } | null;
}

/* ---------- getting documents into the engine: zips, combined PDFs, Word and HEIC ---------- */

const baseName = (ref: string) => ref.split(/[\\/]/).pop() ?? ref;

/** A photo, by type, name or content (an iPhone HEIC photo renamed .jpg is still a photo). */
function isPhoto(doc: Tier2Ref, full: string): boolean {
  const mime = (doc.mime_type ?? "").toLowerCase();
  if (mime.startsWith("image/") || /\.(jpe?g|png|heic|heif|tiff?)$/i.test(doc.file_ref)) return true;
  try {
    const fd = fs.openSync(full, "r");
    const head = Buffer.alloc(12);
    fs.readSync(fd, head, 0, 12, 0);
    fs.closeSync(fd);
    return isHeicBytes(head);
  } catch {
    return false;
  }
}

const isZipRef = (doc: Tier2Ref) => /\.zip$/i.test(doc.file_ref) || (doc.mime_type ?? "").toLowerCase() === "application/zip";

/** "1 paystub, 2 W-2s, 3 bank statements" */
function documentCounts(types: string[]): string {
  const label: Record<string, [string, string]> = {
    paystub: ["paystub", "paystubs"],
    w2: ["W-2", "W-2s"],
    bank_statement: ["bank statement", "bank statements"],
    tax_transcript: ["tax transcript", "tax transcripts"],
    unreadable: ["unidentified document", "unidentified documents"],
  };
  const counts = new Map<string, number>();
  for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([t, n]) => `${n} ${(label[t] ?? [t, t])[n === 1 ? 0 : 1]}`).join(", ");
}

/**
 * Replace each zip in the package with the files inside it (DOC-03 -> DOC-03.1, DOC-03.2, ...).
 * Unpacking happens in Python (docintel/bundle.py) with the zip slip, size, ratio and nesting limits.
 * The files go to data/uploads/zip-<hash>/ with a copy of the original zip beside them. Files the
 * zip holds that cannot be used are returned as held items, by name.
 */
async function expandZips(
  docs: Tier2Ref[],
  settings: RuntimeSettings,
  trace: TraceStep[],
  held: string[],
): Promise<Tier2Ref[]> {
  const out: Tier2Ref[] = [];
  for (const doc of docs) {
    if (!isZipRef(doc)) {
      out.push(doc);
      continue;
    }
    const full = resolveInsideRoot(doc.file_ref);
    const zipName = baseName(doc.file_ref);
    const hash = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex").slice(0, 16);
    const dir = fromRoot("data", "uploads", `zip-${hash}`);
    fs.mkdirSync(dir, { recursive: true });
    const keep = path.join(dir, zipName);
    if (!fs.existsSync(keep) && path.resolve(keep) !== path.resolve(full)) fs.copyFileSync(full, keep);
    let unpacked;
    try {
      unpacked = await docintelUnzip(full, path.join(dir, "files"), settings.zip_max_files ?? 50, settings.zip_max_uncompressed_mb ?? 200);
    } catch (error) {
      held.push(`${doc.doc_id} (${doc.file_ref}) could not be read: the zip could not be unpacked (${(error as Error).message.slice(0, 200)}).`);
      continue;
    }
    trace.push({
      step: "Zip",
      detail: `${zipName}: ${unpacked.extracted.length} file${unpacked.extracted.length === 1 ? "" : "s"} unpacked${unpacked.held.length ? `, ${unpacked.held.length} held` : ""}${unpacked.skipped.length ? `, ${unpacked.skipped.length} system file${unpacked.skipped.length === 1 ? "" : "s"} skipped` : ""}. Each file is read for what it is; the label "${doc.pos_upload_label}" is kept for display only.`,
    });
    for (const item of unpacked.held) held.push(`${doc.doc_id} (${zipName}) ${item.reason}`);
    unpacked.extracted.forEach((file, i) => {
      const rel = path.relative(fromRoot(), file.path).split(path.sep).join("/");
      const ext = (file.name.split(".").pop() ?? "").toLowerCase();
      out.push({
        doc_id: `${doc.doc_id}.${i + 1}`,
        applicant_id: doc.applicant_id,
        pos_upload_label: doc.pos_upload_label,
        mime_type: DOCUMENT_TYPES[ext],
        file_ref: rel,
        source_zip: zipName,
        zip_entry: file.entry,
      });
    });
  }
  return out;
}

/**
 * Decide whether a docintel reading may be used.
 * "Read faithfully" is separate from "valid": a tampered statement is accepted here
 * (every figure is printed) so the ledger check can reject it with the right code.
 * A misread, a ledger repair, or a dropped row is never used for money math.
 */
function takeDocintel(result: DocintelResult, docId: string, fileRef: string): TakenDocument {
  const none = { statements: [], paystub: null, w2: null, tax: null };
  const refuse = (reason: string): TakenDocument => ({ accepted: false, reason, summary: "", ...none });
  // A file docintel does not read at all (an old Word format, an empty Word file, HEIC without its package).
  if (result.hold_reason) return refuse(result.hold_reason);
  if (result.read_status === "unreadable" || result.document_type === "unreadable") {
    return refuse("is not a readable statement, paystub, W-2 or tax transcript. Send a clearer copy (rescan) or a native PDF.");
  }
  if (result.document_type === "bank_statement") {
    const statements = toStatements(result, docId, fileRef);
    if (!statements.length) return refuse("has no account the reader could follow. Send a clearer copy (rescan).");
    const unsafe = statements.filter((statement) => ["misread", "repaired_needs_review", "incomplete"].includes(statement.integrity ?? ""));
    if (unsafe.length) {
      return refuse(
        `rows on ${unsafe.map((statement) => statement.account).join(", ")} do not reconcile to the printed balances (${unsafe.map((statement) => statement.integrity).join(", ")}). Figures were not guessed. Send a clearer copy (rescan) or a native PDF.`,
      );
    }
    if (result.read_status !== "complete") return refuse(`was only partly read: ${result.issues.join(" ")}`);
    const summary = statements
      .map((statement) => `${statement.subtype} ${statement.account} ${statement.month}: ${statement.transactions.length} rows, integrity ${statement.integrity}`)
      .join("; ");
    return { accepted: true, reason: "", summary: `Accepted ${summary}.`, ...none, statements };
  }
  if (result.document_type === "paystub") {
    const stub = toPaystub(result, docId, fileRef);
    if (!stub || !stub.employee || ![stub.base, stub.gross, stub.net].every(Number.isFinite)) {
      return refuse("is a paystub without employee, base, gross and net pay all printed.");
    }
    return {
      accepted: true,
      reason: "",
      summary: `Accepted a ${stub.frequency.toLowerCase()} paystub for ${stub.employee}: base ${stub.base}, overtime ${stub.overtime}, bonus ${stub.bonus}, gross ${stub.gross}, net ${stub.net}.`,
      ...none,
      paystub: stub,
    };
  }
  if (result.document_type === "w2") {
    const form = toW2(result, docId, fileRef);
    if (!form || !Number.isFinite(form.taxYear) || !form.ein || !form.employer || !form.employee || !Number.isFinite(form.wages)) {
      return refuse("is a W-2 without year, EIN, employer, employee and box 1 wages all printed.");
    }
    return { accepted: true, reason: "", summary: `Accepted a ${form.taxYear} W-2 from ${form.employer} (${form.ein}), wages ${form.wages}.`, ...none, w2: form };
  }
  const fields = result.tax_transcript?.fields ?? {};
  const taxYear = Number(fields.tax_year);
  const scheduleC = Number(fields.schedule_c);
  if (!Number.isFinite(taxYear) || !Number.isFinite(scheduleC)) return refuse("is a tax transcript without a tax year and Schedule C line.");
  const wages = fields.wages === null || fields.wages === undefined ? null : Number(fields.wages);
  return {
    accepted: true,
    reason: "",
    summary: `Accepted a ${taxYear} tax transcript, Schedule C ${scheduleC}${wages !== null && Number.isFinite(wages) ? `, wages ${wages}` : ""}.`,
    ...none,
    tax: {
      taxYear,
      amount: scheduleC,
      wages: wages !== null && Number.isFinite(wages) ? wages : null,
      unemployment: Number.isFinite(Number(fields.unemployment)) ? Number(fields.unemployment) : undefined,
      taxpayer: String(fields.taxpayer ?? ""),
      joint: /joint/i.test(String(fields.filing_status ?? "")),
      place: transcriptPlace(result),
    },
  };
}

/** Where the Schedule C figure is printed on a transcript, with its confidence. */
function transcriptPlace(result: DocintelResult): FigurePlace | undefined {
  const place = result.tax_transcript?.provenance?.schedule_c;
  if (!place) return undefined;
  const conf = typeof place.conf === "number" ? place.conf : result.quality?.ocr ? Math.round((result.quality.min_conf ?? 0) * 100) : 100;
  return { page: place.page, box: place.box ?? [], conf };
}

/** The lowest field confidence among the figures a reading supplies (0 to 100), or null when none is known. */
function lowestFigure(taken: { statements: BankStatement[]; paystub: Paystub | null; w2: W2Form | null; tax: { place?: FigurePlace } | null }): number | null {
  const confs: number[] = [];
  for (const statement of taken.statements) {
    for (const txn of statement.transactions) if (typeof txn.conf === "number") confs.push(txn.conf);
    if (typeof statement.endingPlace?.conf === "number") confs.push(statement.endingPlace.conf);
  }
  for (const places of [taken.paystub?.places, taken.w2?.places]) {
    for (const place of Object.values(places ?? {})) if (typeof place.conf === "number") confs.push(place.conf);
  }
  if (typeof taken.tax?.place?.conf === "number") confs.push(taken.tax.place.conf);
  return confs.length ? Math.min(...confs) : null;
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
    review_items: [],
    conditions: [],
    borrower_requests: [],
    rule_version: null,
    evidence: [],
    loan_amount: pkg.loan_terms.loan_amount,
    property_purchase_price: pkg.loan_terms.property_purchase_price,
    loan_purpose: pkg.loan_terms.loan_purpose ?? "",
    borrower_names: pkg.applicants.filter((a) => a.role !== "NON_BORROWING_SPOUSE").map((a) => a.full_name),
    stated_monthly_income: (() => {
      const stated = pkg.applicants
        .filter((a) => a.role !== "NON_BORROWING_SPOUSE" && typeof a.pos_stated_monthly_income === "number")
        .reduce((sum, a) => sum + (a.pos_stated_monthly_income ?? 0), 0);
      return stated > 0 ? stated : null;
    })(),
  };
}

/**
 * Plain-language requests the lender can forward to the borrower (rulebook section 7.1).
 * Each hold, review item or condition becomes one sentence a borrower can act on.
 */
function borrowerRequests(sheet: UnderwritingWorksheet): string[] {
  const out: string[] = [];
  const add = (text: string) => {
    if (!out.includes(text)) out.push(text);
  };
  const ACCEPTED = "We accept PDF, Word (.docx), JPEG, PNG and TIFF files, iPhone photos (HEIC), and zip files that hold any of these.";
  for (const item of sheet.missing_or_illegible_items) {
    const file = item.match(/\(([^)]+\.(?:pdf|jpe?g|png|tiff?|heic|heif|docx?|zip))\)/i)?.[1]?.split("/").pop();
    const named = file ? `"${file}"` : "one of your files";
    if (/older Word format/i.test(item)) {
      add(`${file ? `"${file}" is` : "One of your files is"} in an older Word format (.doc). Please save it as .docx or PDF and upload it again.`);
    } else if (/password protected/i.test(item)) {
      add(`The zip file ${named} is password protected. Please send the files without a password.`);
    } else if (/zip inside the zip/i.test(item)) {
      add(`The zip file ${named} has another zip inside it. Please upload those files directly.`);
    } else if (/is not a supported document type/i.test(item)) {
      const inner = item.match(/\) (.+?) is not a supported document type/)?.[1];
      add(`${inner ? `"${inner}"` : "A file you sent"} is a type we cannot read. ${ACCEPTED}`);
    } else if (/could not be identified/i.test(item)) {
      const pages = item.match(/(Pages? [\d ,to]+) of/)?.[1];
      add(`We could not tell what ${pages ? pages.toLowerCase() : "some pages"} of ${named} ${pages && /^Page /.test(pages) ? "is" : "are"}. Please upload ${pages && /^Page /.test(pages) ? "that page" : "those pages"} as a separate file, or tell us what they are.`);
    } else if (/points outside the zip|expands to more than|zip can hold at most|can total at most|larger than the zip says|not a zip file|could not be unpacked/i.test(item)) {
      add(`We could not safely open everything in the zip file ${named}. Please upload the documents one by one. ${ACCEPTED}`);
    } else if (/HEIC photos need/i.test(item)) {
      add(`We could not open the iPhone photo ${named}. Please send it as a JPEG or PDF instead.`);
    } else if (/no text or pictures/i.test(item)) {
      add(`The Word file ${named} looks empty to us. Please send the document as a PDF.`);
    } else if (/confidence floor|rescan|clearer copy|could not be read|not a readable|resolution/i.test(item)) {
      add(
        `${file ? `We could not read "${file}" clearly.` : "One of your documents could not be read clearly."} Please upload the original PDF downloaded from your bank or employer, or a sharp, flat scan of every page. ${ACCEPTED}`,
      );
    } else if (/paystub/i.test(item)) {
      add("Please send your most recent complete paystub showing year-to-date earnings, dated within 30 days of your application.");
    } else if (/W-2/i.test(item)) {
      const n = item.match(/(\d+) tax years?/)?.[1] ?? "2";
      add(`Please send your W-2 forms for the last ${n} years.`);
    } else if (/schedule c|tax return|transcript/i.test(item)) {
      add("Please send signed federal tax returns (or IRS transcripts) for the last 2 years, including Schedule C.");
    } else if (/gap detected|contiguous|statement/i.test(item)) {
      add(`We are missing bank statements. ${item} Please send every page of each missing month.`);
    } else {
      add(item);
    }
  }
  for (const item of sheet.review_items ?? []) {
    if (/Overtime, bonus and commission are running/i.test(item)) {
      add("Your overtime, bonus or commission pay is lower this year than last year. Please ask your employer to confirm your current hours and pay, or explain what changed.");
    } else if (/Year-to-date base pay|fewer than 30 days of earnings/i.test(item)) {
      add("The year-to-date pay on your paystub does not line up with your regular pay. Please tell us about any raise, pay cut, start date or unpaid leave this year, and send a letter or offer letter from your employer if you have one.");
    } else if (/does not match a borrower on the application/i.test(item)) {
      add("A document you sent shows a different name from your application. If your name changed, please send proof (for example a marriage certificate). Otherwise please send documents in your own name.");
    } else if (/days apart, which does not fit/i.test(item)) {
      add("The dates on your paystubs do not match your pay schedule. Please send your two most recent consecutive paystubs.");
    } else if (/IRS transcript reports/i.test(item)) {
      add("The wages on your W-2 do not match your IRS tax transcript for the same year. Please send any amended return or missing W-2.");
    } else if (/net loss or no profit/i.test(item)) {
      add("Your tax returns show a business loss. The lender will review your business records; please send a year-to-date profit and loss statement and recent business bank statements.");
    } else if (/income type needs an underwriter/i.test(item)) {
      add("Part of your income is a type we review by hand. A loan officer will contact you about the documents needed.");
    } else if (/declin|fell from/i.test(item)) {
      add("Your self-employment income shows a downward trend. The lender must review the business cash flow and supporting records before this income can be finalized.");
    } else if (/looks handwritten/i.test(item)) {
      add(BORROWER_MESSAGE.REVIEW_HANDWRITTEN_DOCUMENT);
    } else if (/hours change|hourly history/i.test(item)) {
      add(BORROWER_MESSAGE.REVIEW_VARIABLE_BASE_SHORT_HISTORY);
    } else if (/paychecks|arrive as a check/i.test(item)) {
      add(BORROWER_MESSAGE.REVIEW_CHECK_PAID_INCOME);
    } else if (/some months and not others/i.test(item)) {
      add(BORROWER_MESSAGE.ERR_SEASONAL_NEEDS_12_MONTHS);
    } else if (/between seasons|out of season/i.test(item)) {
      add(BORROWER_MESSAGE.REVIEW_SEASONAL_CONTINUANCE);
    } else if (/read by a language model/i.test(item)) {
      add(BORROWER_MESSAGE.REVIEW_MODEL_READ_SCAN);
    } else if (/does not match any payroll deposit/i.test(item)) {
      add("The take-home pay on your paystub does not match a deposit in the bank statements you sent. If your pay is split between accounts, please send statements for every account that receives it.");
    } else if (/employer/i.test(item)) {
      add("The employer on your paystub does not match your W-2. Please confirm your employment history, or ask your employer to complete a written verification of employment.");
    } else {
      add(item);
    }
  }
  for (const item of sheet.conditions ?? []) {
    const m = item.match(/\$([\d,]+\.\d{2}) .*? on (\d{4}-\d{2}-\d{2})/);
    if (m) add(`Please explain and document where the $${m[1]} deposit on ${m[2]} came from (for example a letter and the matching statement from the sending account).`);
  }
  return out;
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
  sheet.borrower_requests = borrowerRequests(sheet);
  sheet.requires_human_review = reason.startsWith("REVIEW_");
  sheet.decision =
    outcome === "QUALIFIED" ? "APPROVE" : outcome === "REJECTED" ? "DECLINE" : sheet.requires_human_review ? "NEEDS_REVIEW" : "NEEDS_DOCUMENTS";
  sheet.work_items = workItems(sheet, reason, trace);
  sheet.queues = [...new Set(sheet.work_items.map((item) => item.queue))];
  // A summary of the facts above; it never changes the outcome.
  sheet.decision_confidence = decisionConfidence(sheet);
  return sheet;
}

/** Every open item with the queue that owns it (lib/reasons.ts QUEUE_OF). */
function workItems(sheet: UnderwritingWorksheet, reason: string, trace: { step: string; detail: string }[]): WorkItem[] {
  const items: WorkItem[] = [];
  const add = (kind: WorkItem["kind"], code: string, text: string) => {
    const queue = queueOf(code);
    const id = `${queue.replace(/[^A-Z]/g, "")}-${crypto.createHash("sha1").update(`${code}|${text}`).digest("hex").slice(0, 8)}`;
    if (!items.some((item) => item.id === id)) items.push({ id, queue, code, kind, text });
  };
  const codes = sheet.review_codes ?? [];
  (sheet.review_items ?? []).forEach((text, i) => add("review", codes[i] ?? reason, text));
  const missingCode = reason.startsWith("ERR_") ? reason : "ERR_INSUFFICIENT_DOCUMENTATION";
  for (const text of sheet.missing_or_illegible_items) add("missing", missingCode, text);
  if (reason === "ERR_LEDGER_MATH_MISMATCH") {
    const ledger = trace.find((step) => step.step === "Ledger check");
    add("investigation", reason, `Confirm whether the statement was altered before the decline is final. ${ledger?.detail ?? ""}`.trim());
  }
  for (const row of sheet.evidence ?? []) {
    if (row.status === "rejected") add("investigation", "TAMPER_SUSPECTED", `${row.id} contradicts itself: ${row.summary}`);
  }
  for (const text of sheet.conditions ?? []) add("condition", "CONDITION", text);
  return items;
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
    for (const item of items) progress?.note?.(item.step, item.detail);
    return pushTrace(...items);
  }) as typeof trace.push;
  // Part B bookkeeping: every calculated number, each document's reading confidence, and checks.
  const calcs = new CalcBook();
  const crossChecks: { check: string; passed: boolean }[] = [];
  const dataChecks: DataCheck[] = [];
  const duplicateNotes: string[] = [];
  const reviewCodes: string[] = [];
  const minDocConfidence = settings.min_document_confidence ?? 0;
  const uncertainBelow = Math.round(settings.ocr_critical_field_confidence_floor * 100);
  /** How each document was read, by doc id (sub-documents of a combined file have their own ids). */
  const docMeta = new Map<string, { fileRef: string; method: ReadMethod; photoScore: number | null; confidence?: Confidence }>();
  const metaOf = (docId: string) => docMeta.get(docId) ?? docMeta.get(docId.split("#")[0]);
  /** Where a figure is printed and how sure the reader is of it. */
  const sourceOf = (docId: string, fileRef: string, place?: { page: number; box: number[]; conf?: number }): CalcSource => {
    const method = metaOf(docId)?.method ?? "text";
    const conf = fieldConfidence(method, place?.conf ?? (method === "ocr" ? 0 : undefined), minDocConfidence);
    return {
      doc_id: docId.split("#")[0],
      file_ref: fileRef,
      ...(place ? { page: place.page, box: place.box } : {}),
      field_confidence: conf,
      ...(conf < uncertainBelow ? { uncertain: true } : {}),
    };
  };
  const done = (outcome: Outcome, reason: string): UnderwritingWorksheet => {
    if (calcs.records.length) sheet.calculations = calcs.finish();
    if (crossChecks.length) sheet.cross_checks = crossChecks;
    if (dataChecks.length) sheet.data_checks = dataChecks;
    if (duplicateNotes.length) sheet.duplicate_notes = duplicateNotes;
    if (reviewCodes.length) sheet.review_codes = reviewCodes;
    return finish(sheet, outcome, reason, trace);
  };
  const key = sheet.guideline_key;
  const rule = guidelines[key];
  if (!rule) {
    trace.push({ step: "Guideline lookup", detail: `${key} is not in the guideline book, so the package cannot be underwritten.` });
    return done("REJECTED", "ERR_UNSUPPORTED_GUIDELINE");
  }
  sheet.rule_version = rule.rule_version ?? null;
  const evidence: EvidenceItem[] = (sheet.evidence = []);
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
    transcripts: [],
    hasTier1Income: false,
    hasTier1Assets: false,
    gseFromFeed: false,
  };

  let payrollFeed: { id: string; ref: string } | null = null;
  let assetFeed: { id: string; ref: string } | null = null;
  for (const feed of pkg.verification_evidence.tier_1_digital_feeds) {
    const hadPayroll = gathered.payroll;
    const hadAssets = gathered.tier1Asset.accounts.length;
    loadTier1(feed, settings, gathered);
    if (gathered.payroll && gathered.payroll !== hadPayroll) payrollFeed = { id: feed.feed_id, ref: feed.payload_ref };
    if (gathered.tier1Asset.accounts.length && gathered.tier1Asset.accounts.length !== hadAssets) assetFeed = { id: feed.feed_id, ref: feed.payload_ref };
    trace.push({ step: "Tier 1 feed", detail: `${feed.provider} ${feed.verification_type ?? ""} from ${feed.payload_ref}.` });
    evidence.push({
      id: feed.feed_id,
      file_ref: feed.payload_ref,
      kind: `${feed.provider} ${feed.verification_type ?? ""}`.trim(),
      tier: "tier1",
      read_by: "structured vendor data",
      status: "used",
      summary: "Data received directly from the provider; no document reading needed.",
    });
  }

  const illegible: string[] = [];
  // Scans and photos a vision model read. Never approved automatically: an underwriter checks them.
  const modelReadScans: { docId: string; fileRef: string; model: string }[] = [];
  if (pkg.verification_evidence.tier_2_uploaded_documents.length === 0) {
    trace.push({
      step: "Document model",
      detail: "This package has no Tier 2 pages, so the document model was not asked to read one.",
    });
  }
  // Put an accepted docintel reading into the evidence the engine calculates from.
  const useTaken = (taken: TakenDocument, fileRef: string, docId = "") => {
    gathered.statements.push(...taken.statements);
    if (taken.paystub) gathered.paystubs.push(taken.paystub);
    if (taken.w2) gathered.w2s.push(taken.w2);
    if (taken.tax) {
      gathered.scheduleC.push({ taxYear: taken.tax.taxYear, amount: taken.tax.amount, docId, fileRef, place: taken.tax.place });
      if (taken.tax.wages !== null) {
        gathered.transcripts.push({ taxYear: taken.tax.taxYear, wages: taken.tax.wages, unemployment: taken.tax.unemployment, taxpayer: taken.tax.taxpayer, joint: taken.tax.joint, fileRef });
      }
    }
  };
  const documents = await expandZips(pkg.verification_evidence.tier_2_uploaded_documents, settings, trace, illegible);
  const lowConfidenceDocs: { docId: string; fileRef: string; score: number }[] = [];
  const handwrittenDocs: { docId: string; fileRef: string; pages: number[]; read: boolean }[] = [];
  const llmFallbackOn = settings.llm_fallback !== false;
  /**
   * Score a docintel reading (extraction confidence only) and decide whether its figures may be used:
   * not when the document looks handwritten, and not when it scores below the lender's minimum.
   */
  const judgeReading = (docId: string, fileRef: string, result: DocintelResult, taken: TakenDocument, row: EvidenceItem): boolean => {
    const method: ReadMethod = result.quality?.ocr ? "ocr" : "text";
    const photoScore = docMeta.get(docId)?.photoScore ?? null;
    const checks = taken.statements.flatMap((statement) => statement.checks ?? []);
    const confidence = documentConfidence({
      method,
      typeConfidence: result.type_confidence,
      photoScore,
      checksPassed: checks.filter((check) => check.passed).length,
      checksTotal: checks.length,
      lowestField: taken.accepted ? lowestFigure(taken) : null,
    });
    docMeta.set(docId, { fileRef, method, photoScore, confidence });
    row.confidence = confidence;
    if (result.read_attempts?.length) row.read_attempts = result.read_attempts.map(({ read_status: _status, ...attempt }) => attempt);
    if (result.handwriting?.note_pages.length) {
      row.notes = [`handwritten notes found on page ${result.handwriting.note_pages.join(", ")}`];
    }
    if (!taken.accepted) return false;
    if (minDocConfidence > 0 && confidence.score < minDocConfidence) {
      lowConfidenceDocs.push({ docId, fileRef, score: confidence.score });
      row.status = "held";
      row.summary += ` Not used: the reading scored ${confidence.score}, below the minimum document confidence of ${minDocConfidence}.`;
      trace.push({ step: "Document confidence", detail: `${docId} scored ${confidence.score} (${confidence.band}); below the minimum of ${minDocConfidence}, so its figures are held for the Processor.` });
      return false;
    }
    return true;
  };
  /** Section 14: a handwritten document is never read into income by code. A model may read it only when allowed. */
  const handleHandwriting = async (docId: string, fileRef: string, full: string, result: DocintelResult, row: EvidenceItem | undefined): Promise<boolean> => {
    const pages = result.handwriting?.handwritten_pages ?? [];
    if (!pages.length) return false;
    const entry = { docId, fileRef, pages, read: false };
    handwrittenDocs.push(entry);
    if (row) {
      row.status = "held";
      row.summary = `Looks handwritten (page ${pages.join(", ")}). Code does not read handwriting into income; a person checks it.`;
    }
    trace.push({ step: "Handwriting", detail: `${docId} looks handwritten, so code does not use its figures. It goes to the Processor.` });
    if (!llmFallbackOn) return true;
    const model = /qwen3-vl/i.test(settings.ollama_model ?? "") ? settings.ollama_model! : "qwen3-vl:8b";
    trace.push({ step: "Vision model", detail: `Model fallback is on, so ${model} on this computer reads the handwriting. Its figures stay at or below the review threshold and a person confirms them.` });
    const seen = await readScanWithVision({
      docId,
      fileRef,
      fullPath: full,
      model,
      onNote: (step, detail) => trace.push({ step, detail }),
      onThinking: (text) => progress?.thinking?.(text),
    });
    if (!seen?.accepted) return true;
    trace.push(...readingTrace(seen, docId, fileRef));
    docMeta.set(docId, { fileRef, method: "model", photoScore: null, confidence: documentConfidence({ method: "model", lowestField: fieldConfidence("model", undefined, minDocConfidence) }) });
    if (seen.statement) gathered.statements.push(seen.statement);
    else if (seen.paystub) gathered.paystubs.push(seen.paystub);
    else if (seen.w2) gathered.w2s.push(seen.w2);
    else if (seen.tax) gathered.scheduleC.push({ taxYear: seen.tax.taxYear, amount: seen.tax.scheduleC, docId, fileRef });
    entry.read = true;
    if (row) Object.assign(row, { read_by: seen.modelId, status: "used", confidence: docMeta.get(docId)!.confidence, summary: `Handwritten (page ${pages.join(", ")}). Read by ${seen.modelId}; every figure was found in the scanned words, and a person must confirm them.` });
    return true;
  };
  /** Section 7: the same file sent twice is read once. Key: SHA-256 of the bytes, plus the page range. */
  const seenFiles = new Map<string, Tier2Ref>();
  for (const doc of documents) {
    const full = resolveInsideRoot(doc.file_ref);
    const stat = fs.statSync(full);
    const sha = `${crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex")}|${doc.page_range?.join("-") ?? ""}`;
    const first = seenFiles.get(sha);
    if (first) {
      const note = `${doc.doc_id} (${baseName(doc.file_ref)}) is an exact duplicate of ${first.doc_id} (${baseName(first.file_ref)}). The file contents are identical, so ${doc.doc_id} was ignored and not read. ${first.doc_id} was used once.`;
      duplicateNotes.push(note);
      trace.push({ step: "Duplicate documents", detail: note });
      evidence.push({ id: doc.doc_id, file_ref: doc.file_ref, kind: doc.pos_upload_label, tier: "tier2", read_by: "not read", status: "info", summary: note, source_zip: doc.source_zip });
      continue;
    }
    seenFiles.set(sha, doc);
    if (stat.size > settings.max_document_bytes) {
      illegible.push(`${doc.doc_id} exceeds the ${settings.max_document_bytes} byte document limit.`);
      trace.push({ step: "Document model", detail: `${doc.doc_id} is over the byte limit, so the model was not asked to read it.` });
      continue;
    }
    const isImage = isPhoto(doc, full);
    // A Word file has no PDF text layer of its own; docintel converts it to a PDF and reads that.
    const isWord = /\.docx?$/i.test(doc.file_ref) || (doc.mime_type ?? "").includes("wordprocessingml");
    const fromZip = doc.source_zip ? ` (from ${doc.source_zip})` : "";
    let pageText = "";
    let pageCount = 1;
    let imageBlocked = false;
    if (isImage) {
      trace.push({ step: "Image confidence", detail: `Scoring ${doc.doc_id} before the model reads it.` });
      const score = await scoreImage(full, settings);
      docMeta.set(doc.doc_id, { fileRef: doc.file_ref, method: "ocr", photoScore: score.confidence });
      trace.push({
        step: "Image confidence",
        detail: `${doc.doc_id} scored ${score.confidence.toFixed(3)} by ${score.method}. ${score.detail} Floor is ${settings.ocr_critical_field_confidence_floor}.`,
      });
      pageText = score.text || "No readable text was recovered from this image.";
      imageBlocked = score.confidence < settings.ocr_critical_field_confidence_floor;
    } else if (isWord) {
      pageText = "";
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
    // Code first: the deterministic reader. The local model is only a fallback, and only when Settings allow it.
    let isScan = isImage || /^No text layer/.test(pageText);
    let readerRefusal = "";
    if (docintelAvailable()) {
      // A photo below the confidence floor is held before any reading: none of its figures may be used.
      if (imageBlocked) {
        illegible.push(
          `${doc.doc_id} (${doc.file_ref}) scored below the ${settings.ocr_critical_field_confidence_floor} confidence floor. Send a clear PDF or a higher-resolution scan.`,
        );
        trace.push({
          step: "Reader decision",
          detail: "The image is below the confidence floor, so no figure from it is used and income is not calculated from this page.",
        });
        evidence.push({ id: doc.doc_id, file_ref: doc.file_ref, kind: doc.pos_upload_label, tier: "tier2", read_by: "image check", status: "held", summary: `${fromZip ? `${baseName(doc.file_ref)}${fromZip}. ` : ""}Photo is below the confidence floor. A clear PDF or sharper scan is needed.`, source_zip: doc.source_zip });
        continue;
      }
      let result: DocintelResult | null = null;
      let readError = "";
      try {
        result = await runDocintel(full, doc.page_range);
      } catch (error) {
        readError = (error as Error).message;
        trace.push({ step: "Document intelligence", detail: `${doc.doc_id} could not be read by docintel: ${readError}` });
      }
      // One file holding several documents (a combined PDF): each is read and used like its own upload.
      if (result && ((result.documents?.length ?? 0) > 1 || (result.held_pages?.length ?? 0) > 0)) {
        const name = baseName(doc.file_ref);
        const found = (result.documents ?? []).filter((d) => typeof d.result === "object");
        trace.push({ step: "Combined file", detail: `${name}${fromZip} holds ${found.length} document${found.length === 1 ? "" : "s"}: ${documentCounts(found.map((d) => d.document_type))}.` });
        for (const h of result.held_pages ?? []) {
          illegible.push(`${doc.doc_id} (${doc.file_ref}) ${h.reason}`);
          trace.push({ step: "Combined file", detail: `${h.reason} A person decides what these pages are; nothing on them is used.` });
        }
        found.forEach((part, i) => {
          const sub = part.result as DocintelResult;
          const subId = `${doc.doc_id}.${i + 1}`;
          const [first, last] = part.pages;
          const where = `${first === last ? `page ${first}` : `pages ${first} to ${last}`} of ${name}${fromZip}, ${part.document_type.replace("_", " ")}`;
          trace.push(...docintelTrace(sub, subId));
          for (const note of part.notes ?? []) trace.push({ step: "Combined file", detail: `${subId}: ${note}.` });
          // The confidence floor applies per page: a blurry page holds only the document it belongs to.
          const blurry = (sub.pages ?? []).filter((p) => p.source === "ocr" && typeof p.mean_conf === "number" && p.mean_conf < settings.ocr_critical_field_confidence_floor);
          if (blurry.length) {
            const pagesText = blurry.map((p) => p.number).join(", ");
            illegible.push(
              `${subId} (${doc.file_ref}) ${where}: page ${pagesText} scored below the ${settings.ocr_critical_field_confidence_floor} confidence floor. Send a clear PDF or a higher-resolution scan.`,
            );
            evidence.push({ id: subId, file_ref: doc.file_ref, kind: part.document_type.replace("_", " "), tier: "tier2", read_by: "OCR (scan)", status: "held", summary: `${where}. Not used: page ${pagesText} is below the confidence floor.`, pages: part.pages, source_zip: doc.source_zip });
            return;
          }
          const takenPart = takeDocintel(sub, subId, doc.file_ref);
          const partChecks = takenPart.statements.flatMap((statement) => statement.checks ?? []);
          evidence.push({
            id: subId,
            file_ref: doc.file_ref,
            kind: sub.document_type.replace("_", " "),
            tier: "tier2",
            read_by: sub.quality?.ocr ? "OCR (scan)" : "text layer",
            status: takenPart.accepted ? (takenPart.statements.some((statement) => statement.integrity === "tamper_suspected") ? "rejected" : "used") : "held",
            summary: `${where}. ${takenPart.accepted ? takenPart.summary : `Not used: ${takenPart.reason}`}`,
            checks_passed: partChecks.length ? partChecks.filter((check) => check.passed).length : undefined,
            checks_total: partChecks.length || undefined,
            pages: part.pages,
            source_zip: doc.source_zip,
          });
          const partRow = evidence.at(-1)!;
          const usable = judgeReading(subId, doc.file_ref, sub, takenPart, partRow);
          if (sub.handwriting?.handwritten_pages.length) {
            handwrittenDocs.push({ docId: subId, fileRef: doc.file_ref, pages: sub.handwriting.handwritten_pages, read: false });
            Object.assign(partRow, { status: "held", summary: `${where}. Looks handwritten; code does not read handwriting into income.` });
            return;
          }
          if (!takenPart.accepted) {
            illegible.push(`${subId} (${doc.file_ref}) ${where}: ${takenPart.reason}`);
            trace.push({ step: "Reader decision", detail: `${subId} not accepted: ${takenPart.reason}` });
            return;
          }
          if (!usable) return;
          useTaken(takenPart, doc.file_ref, subId);
          trace.push({ step: "Reader decision", detail: `${subId}: ${takenPart.summary}` });
          trace.push({ step: "Document model", detail: `The language model was not asked to read ${name}. Docintel accepted this part from the ${sub.quality?.ocr ? "scan" : "text layer"}.` });
        });
        continue;
      }
      if (result) {
        trace.push(...docintelTrace(result, doc.doc_id));
        const taken = takeDocintel(result, doc.doc_id, doc.file_ref);
        const checks = taken.statements.flatMap((statement) => statement.checks ?? []);
        evidence.push({
          id: doc.doc_id,
          file_ref: doc.file_ref,
          kind: result.document_type.replace("_", " "),
          tier: "tier2",
          read_by: result.hold_reason ? "not read" : result.quality?.ocr ? "OCR (scan)" : result.source_format === "docx" ? "Word, converted to PDF" : "text layer",
          status: taken.accepted ? (taken.statements.some((statement) => statement.integrity === "tamper_suspected") ? "rejected" : "used") : "held",
          summary: `${fromZip ? `${baseName(doc.file_ref)}${fromZip}. ` : ""}${doc.page_range ? `Pages ${doc.page_range[0]} to ${doc.page_range[1]}. ` : ""}${taken.accepted ? taken.summary : `Not used: ${taken.reason}`}`,
          checks_passed: checks.length ? checks.filter((check) => check.passed).length : undefined,
          checks_total: checks.length || undefined,
          ...(doc.page_range ? { pages: doc.page_range } : {}),
          ...(doc.source_zip ? { source_zip: doc.source_zip } : {}),
        });
        const row = evidence.at(-1)!;
        const usable = judgeReading(doc.doc_id, doc.file_ref, result, taken, row);
        if (await handleHandwriting(doc.doc_id, doc.file_ref, full, result, row)) continue;
        if (taken.accepted) {
          if (usable) {
            useTaken(taken, doc.file_ref, doc.doc_id);
            trace.push({ step: "Reader decision", detail: taken.summary });
          }
          trace.push({
            step: "Document model",
            detail: `The language model was not asked to read ${baseName(doc.file_ref)}. Docintel accepted it from the ${result.quality?.ocr ? "scan" : "text layer"}.`,
          });
          continue;
        }
        if (result.quality?.ocr) isScan = true;
        readerRefusal = taken.reason;
        trace.push({ step: "Reader decision", detail: `Not accepted: ${taken.reason}` });
        if (!llmFallbackOn) {
          illegible.push(`${doc.doc_id} (${doc.file_ref}) ${taken.reason}`);
          trace.push({
            step: "Document model",
            detail: `The language model was not asked to read ${baseName(doc.file_ref)}. Docintel could not use the page, and model fallback is off in Settings.`,
          });
          continue;
        }
        trace.push({ step: "Reader decision", detail: "Model fallback is on in Settings, so a model on this computer will try this page." });
      } else if (!llmFallbackOn) {
        illegible.push(`${doc.doc_id} (${doc.file_ref}) could not be read: ${readError}`);
        trace.push({
          step: "Document model",
            detail: `The language model was not asked to read ${baseName(doc.file_ref)}. Docintel failed, and model fallback is off in Settings.`,
        });
        continue;
      }
    }
    // A scan or photo: a vision model on this computer looks at the page images. Every figure must be
    // among the words OCR found on the page, and the file then goes to an underwriter.
    if (isScan && !imageBlocked) {
      trace.push({ step: "Vision model", detail: `${doc.doc_id} is a scan or photo, so a vision model on this computer will look at the page images.` });
      const seen = await readScanWithVision({
        docId: doc.doc_id,
        fileRef: doc.file_ref,
        fullPath: full,
        onNote: (step, detail) => {
          trace.push({ step, detail });
        },
        onThinking: (text) => progress?.thinking?.(text),
      });
      if (seen) {
        trace.push(...readingTrace(seen, doc.doc_id, doc.file_ref));
        const row = evidence.filter((item) => item.id === doc.doc_id).at(-1);
        if (!seen.accepted) {
          illegible.push(`${doc.doc_id} (${doc.file_ref}) ${readerRefusal || "could not be read."} A model's reading was also refused: ${seen.rejectReason}`);
          if (row) row.summary = `Not used: a model's reading of this scan was refused. ${seen.rejectReason}`;
          continue;
        }
        if (seen.statement) gathered.statements.push(seen.statement);
        else if (seen.paystub) gathered.paystubs.push(seen.paystub);
        else if (seen.w2) gathered.w2s.push(seen.w2);
        else if (seen.tax) gathered.scheduleC.push({ taxYear: seen.tax.taxYear, amount: seen.tax.scheduleC, docId: doc.doc_id, fileRef: doc.file_ref });
        modelReadScans.push({ docId: doc.doc_id, fileRef: doc.file_ref, model: seen.modelId });
        docMeta.set(doc.doc_id, { fileRef: doc.file_ref, method: "model", photoScore: docMeta.get(doc.doc_id)?.photoScore ?? null, confidence: documentConfidence({ method: "model", photoScore: docMeta.get(doc.doc_id)?.photoScore ?? null, lowestField: fieldConfidence("model", undefined, minDocConfidence) }) });
        const summary = "Read from the scan by a vision model on this computer. Every figure was found in the scanned words; an underwriter must confirm it.";
        if (row) Object.assign(row, { read_by: seen.modelId, status: "used", summary, confidence: docMeta.get(doc.doc_id)!.confidence });
        else evidence.push({ id: doc.doc_id, file_ref: doc.file_ref, kind: doc.pos_upload_label, tier: "tier2", read_by: seen.modelId, status: "used", summary });
        continue;
      }
      trace.push({ step: "Vision model", detail: "No vision model reading was available, so the text model tries the page text." });
    }
    const reading = await readDocument({
      modelId: settings.document_model_uri,
      docId: doc.doc_id,
      fileRef: doc.file_ref,
      text: pageText,
      pageCount,
      personNames: pkg.applicants.map((applicant) => applicant.full_name),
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
    // Show on the evidence row that a model read this page, and which one.
    const readRow = evidence.filter((item) => item.id === doc.doc_id).at(-1);
    const readSummary = `Read by ${reading.modelId} on ${reading.device}. Every figure was found printed on the page.`;
    const modelConfidence = documentConfidence({ method: "model", photoScore: docMeta.get(doc.doc_id)?.photoScore ?? null, lowestField: fieldConfidence("model", undefined, minDocConfidence, reading.confidence > 1 ? reading.confidence : reading.confidence * 100) });
    docMeta.set(doc.doc_id, { fileRef: doc.file_ref, method: "model", photoScore: docMeta.get(doc.doc_id)?.photoScore ?? null, confidence: modelConfidence });
    if (readRow) Object.assign(readRow, { read_by: `${reading.modelId}`, status: "used", summary: readSummary, confidence: modelConfidence });
    else evidence.push({ id: doc.doc_id, file_ref: doc.file_ref, kind: doc.pos_upload_label, tier: "tier2", read_by: reading.modelId, status: "used", summary: readSummary, confidence: modelConfidence });
    if (reading.statement) gathered.statements.push(reading.statement);
    else if (reading.paystub) gathered.paystubs.push(reading.paystub);
    else if (reading.w2) gathered.w2s.push(reading.w2);
    else if (reading.tax) gathered.scheduleC.push({ taxYear: reading.tax.taxYear, amount: reading.tax.scheduleC, docId: doc.doc_id, fileRef: doc.file_ref });
  }

  // Section 15: dates and check numbers. A figure that fails is not used, and the reason is listed.
  runDataChecks(gathered, pkg, rule, dataChecks);
  for (const check of dataChecks.filter((c) => !c.passed)) trace.push({ step: "Date checks", detail: check.message });
  // Section 7: the same document sent twice as different files, and statements that overlap.
  const conflicts = dedupeDocuments(gathered, settings, (docId) => metaOf(docId), duplicateNotes);
  for (const note of duplicateNotes) trace.push({ step: "Duplicate documents", detail: note });
  const droppedOverlap = dropOverlappingRows(gathered.statements, duplicateNotes);
  if (droppedOverlap) trace.push({ step: "Duplicate documents", detail: duplicateNotes.at(-1)! });

  if (illegible.length) {
    sheet.missing_or_illegible_items = illegible;
    trace.push({ step: "Legibility gate", detail: "Unreadable evidence stops the file before income or DTI is calculated." });
    const reason = illegible.some((item) => /confidence floor|rescan|resolution/i.test(item))
      ? "ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED"
      : illegible.some((item) => /byte document limit|page limit/i.test(item))
        ? "ERR_DOCUMENT_EXCEEDS_BOUNDS"
        : "ERR_ILLEGIBLE_DOCUMENT";
    return done("INCOMPLETE_REQUEST_DOCS", reason);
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
    statement.transactions.filter((txn) => txn.amount > 0 && isPayrollDescription(txn.description, txn.category)),
  );
  let paystubDepositConflict = false;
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
    paystubDepositConflict = true;
  }

  if (ledgerFailures.length) {
    return done("REJECTED", "ERR_LEDGER_MATH_MISMATCH");
  }

  const altDoc = rule.required_paystub_days === 0 && rule.required_w2_years === 0 && rule.required_bank_statement_months > 0;
  const depositAccount = pickDepositAccount(gathered.statements);
  // Section 15: one window per account, computed once. The deposit account's window also decides the
  // statement holds below (statementWindowHold reads it rather than counting months again).
  const windows = rule.required_bank_statement_months > 0 ? statementWindows(gathered.statements, rule.required_bank_statement_months) : [];
  if (windows.length) sheet.statement_windows = windows;
  const depositWindow = windows.find((w) => w.account === depositAccount?.account) ?? null;
  if (altDoc) {
    const hold = statementWindowHold(depositAccount, depositWindow, rule.required_bank_statement_months, key);
    if (hold) {
      sheet.missing_or_illegible_items = hold.items;
      trace.push({ step: "Statement window", detail: hold.items.join(" ") });
      return done("INCOMPLETE_REQUEST_DOCS", hold.reason);
    }
    trace.push({
      step: "Statement window",
      detail: `${rule.required_bank_statement_months} contiguous months are present on ${depositAccount?.account ?? "the deposit account"}.`,
    });
  }

  const components: IncomeComponent[] = [];
  const reviews: { code: string; text: string }[] = [];
  for (const entry of handwrittenDocs.filter((item) => !item.read)) {
    reviews.push({
      code: "REVIEW_HANDWRITTEN_DOCUMENT",
      text: `${entry.docId} (${entry.fileRef.split(/[\\/]/).pop()}) looks handwritten. Code does not use those figures. Send printed payroll records, a written verification the employer signs, or W-2s and IRS transcripts.`,
    });
  }
  for (const scan of modelReadScans) {
    reviews.push({
      code: "REVIEW_MODEL_READ_SCAN",
      text: `${scan.docId} (${scan.fileRef.split("/").pop()}) is a scan or photo the document reader could not read, so it was read by a language model on this computer (${scan.model.replace(/ via ollama.*$/, "")}). Every figure it returned was found in the scanned words. Check the figures against the page before this file can be approved.`,
    });
  }
  // Rulebook section 1 and test 17: income types outside the MVP (retirement, military, public assistance,
  // rental and others) are not calculated automatically; an underwriter handles them.
  for (const applicant of borrowers(pkg)) {
    const status = (applicant.stated_employment_status ?? "").toUpperCase();
    if (status && !SUPPORTED_EMPLOYMENT.has(status)) {
      reviews.push({
        code: "REVIEW_UNSUPPORTED_INCOME_TYPE",
        text: `${applicant.full_name} lists ${status.replaceAll("_", " ").toLowerCase()} income. LendArch calculates W-2 and self-employment income only (rulebook MVP scope); this income type needs an underwriter.`,
      });
    }
  }
  const selfEmployedMissing: string[] = [];
  let statedRejected: number | null = null;
  let strippedSpike = false;

  if (gathered.payroll) {
    const pay = gathered.payroll;
    const feed = payrollFeed ? { doc_id: payrollFeed.id, file_ref: payrollFeed.ref, field_confidence: 100 } : undefined;
    const annualBased = pay.frequency === "ANNUAL" || Math.abs(pay.monthlyBase - toMonthly(pay.perPeriodBase, pay.frequency, settings)) > 0.005;
    const rec = calcs.add({
      label: `Base pay from ${pay.employer || "Tier 1 payroll"}`,
      value: pay.monthlyBase,
      formula: annualBased ? "annual base / 12" : `base per pay period${monthlyFactor(pay.frequency, settings)}`,
      left: annualBased ? `${usd2(pay.monthlyBase * settings.months_per_year)} / ${settings.months_per_year}` : `${usd2(pay.perPeriodBase)}${monthlyFactor(pay.frequency, settings)}`,
      inputs: [printed(annualBased ? "Annual base from the payroll feed" : `Base per ${pay.frequency.toLowerCase()} pay period`, annualBased ? pay.monthlyBase * settings.months_per_year : pay.perPeriodBase, feed)],
      rule_id: "FNMA-FIX-001",
    });
    components.push({
      label: `Base pay from ${gathered.payroll.employer || "Tier 1 payroll"}`,
      monthly_amount: gathered.payroll.monthlyBase,
      source: "tier1",
      included: true,
      calc_id: rec.id,
    });
  } else if (gathered.paystubs.length) {
    const latest = [...gathered.paystubs].sort((a, b) => a.payDate.localeCompare(b.payDate)).at(-1)!;
    const hourly = resolveHourlyBase(gathered.paystubs, gathered.w2s, latest, rule, settings);
    if (hourly?.review) reviews.push(hourly.review);
    if (hourly?.trace) trace.push({ step: "Hourly base pay", detail: hourly.trace });
    const baseMonthly = hourly?.monthly ?? toMonthly(latest.base, latest.frequency, settings);
    const grossMonthly = toMonthly(latest.gross, latest.frequency, settings);
    const variable = latest.overtime + latest.bonus + (latest.commission ?? 0);
    const factor = monthlyFactor(latest.frequency, settings);
    const stubSource = (field: string) => sourceOf(latest.docId, latest.fileRef, latest.places?.[field]);
    const baseCalc = () =>
      calcs.add({
        label: "Regular base pay",
        value: baseMonthly,
        formula: `base${factor}`,
        left: `${usd2(latest.base)}${factor}`,
        inputs: [printed(`Base pay on the ${latest.payDate} paystub`, latest.base, stubSource("base"))],
        rule_id: "FNMA-FIX-001",
      });
    const unstable =
      latest.oneTime ||
      gathered.paystubs.some((stub) => stub.bonus !== latest.bonus || stub.overtime !== latest.overtime);
    const labelledOneTime = latest.oneTime && latest.bonus > 0;
    if (variable > 0 && (labelledOneTime || (unstable && !latest.hasYtd))) {
      strippedSpike = true;
      statedRejected = grossMonthly;
      const base = baseCalc();
      const spike = calcs.add({
        label: "One-time overtime and bonus",
        value: grossMonthly - baseMonthly,
        formula: `gross${factor} - base${factor}`,
        left: `${usd2(latest.gross)}${factor} - ${usd2(latest.base)}${factor}`,
        inputs: [printed(`Gross pay on the ${latest.payDate} paystub`, latest.gross, stubSource("gross")), printed(`Base pay on the ${latest.payDate} paystub`, latest.base, stubSource("base"))],
        rule_id: "FNMA-ADDON-001",
        result_status: "NOT_ELIGIBLE",
      });
      components.push({
        label: "Regular base pay",
        monthly_amount: baseMonthly,
        source: latest.fileRef,
        included: true,
        status: "CALCULATED",
        rule_ref: "Fannie Mae B3-3.3-01 (FNMA-FIX-001)",
        calc_id: base.id,
      });
      components.push({
        calc_id: spike.id,
        label: "One-time overtime and bonus",
        monthly_amount: grossMonthly - baseMonthly,
        source: latest.fileRef,
        included: false,
        status: "NOT_ELIGIBLE",
        rule_ref: "Fannie Mae B3-3.3-02 (FNMA-ADDON-001)",
        reason: "Removed because the stub labels it discretionary or one-time, or the amount is not stable across the stubs on file.",
      });
    } else if (variable > 0) {
      // Rulebook / Fannie Mae B3-3.3-02: overtime, bonus and commission need a documented history
      // (at least 12 months; 24 preferred) and are averaged over that history, never taken from one stub.
      const minMonths = rule.variable_income_min_months ?? 12;
      const payYear = Number(latest.payDate.slice(0, 4));
      const ytdMonths = Number(latest.payDate.slice(5, 7)) || 12;
      const ytdVariable = (latest.overtimeYtd ?? 0) + (latest.bonusYtd ?? 0) + (latest.commissionYtd ?? 0);
      const sameEmployer = gathered.w2s.filter(
        (form) => form.taxYear < payYear && (namesMatch(form.employer, latest.employer) || significantOverlap(form.employer, latest.employer)),
      );
      const priorYears = sameEmployer.filter((form) => form.variable && Object.keys(form.variable).length);
      const priorTotal = priorYears.reduce((sum, form) => sum + Object.values(form.variable ?? {}).reduce((a, b) => a + b, 0), 0);
      const historyMonths = (ytdVariable > 0 ? ytdMonths : 0) + 12 * priorYears.length;
      const base = baseCalc();
      components.push({
        label: "Regular base pay",
        monthly_amount: baseMonthly,
        source: latest.fileRef,
        included: true,
        status: "CALCULATED",
        rule_ref: "Fannie Mae B3-3.3-01 (FNMA-FIX-001)",
        calc_id: base.id,
      });
      if (historyMonths >= minMonths) {
        const averaged = (ytdVariable + priorTotal) / historyMonths;
        const currentPace = ytdVariable / Math.max(ytdMonths, 1);
        const priorPace = priorYears.length ? priorTotal / (12 * priorYears.length) : currentPace;
        const declining = currentPace < priorPace;
        const used = declining ? Math.min(averaged, currentPace) : averaged;
        if (declining) {
          // Rulebook FNMA-ADDON-001 / section 12: whether declining income has stabilized is an underwriter's call.
          // The lower current-year pace is shown for reference but not counted until a person confirms it.
          const drop = priorPace > 0 ? Math.round((1 - currentPace / priorPace) * 100) : 0;
          reviews.push({
            code: "REVIEW_DECLINING_VARIABLE_INCOME",
            text: `Overtime, bonus and commission are running at $${money(currentPace, places)} a month this year against $${money(priorPace, places)} a month last year (${drop}% lower). Fannie Mae B3-3.3-02 allows this income only after the lender confirms it has stabilized; until then it is not counted.`,
          });
        }
        const parts: CalcInput[] = [];
        if (ytdVariable > 0) {
          for (const [field, value] of [["overtime", latest.overtimeYtd], ["bonus", latest.bonusYtd], ["commission", latest.commissionYtd]] as const) {
            if (value) parts.push(printed(`${field[0].toUpperCase()}${field.slice(1)} year to date (${latest.payDate} paystub)`, value, stubSource(field)));
          }
        }
        for (const form of priorYears) {
          for (const [kind, value] of Object.entries(form.variable ?? {})) {
            if (value) parts.push(printed(`${form.taxYear} W-2 box 14 ${kind}`, value, sourceOf(form.docId, form.fileRef, form.places?.wages)));
          }
        }
        const sumText = parts.length > 1 ? `(${parts.map((p) => usd2(p.value)).join(" + ")})` : usd2(parts[0]?.value ?? 0);
        const varRec = calcs.add({
          label: "Overtime, bonus and commission",
          value: used,
          formula: declining ? "min(variable pay over the history / months of history, this year's variable pay / months this year)" : "variable pay over the history / months of history",
          left: declining
            ? `min(${sumText} / ${historyMonths}, ${usd2(ytdVariable)} / ${Math.max(ytdMonths, 1)})`
            : `${sumText} / ${historyMonths}`,
          inputs: parts,
          rule_id: "FNMA-ADDON-001",
          result_status: declining ? "NEEDS_REVIEW" : "CALCULATED",
        });
        components.push({
          calc_id: varRec.id,
          label: "Overtime, bonus and commission",
          monthly_amount: used,
          source: latest.fileRef,
          included: !declining,
          status: declining ? "NEEDS_REVIEW" : "CALCULATED",
          rule_ref: "Fannie Mae B3-3.3-02 (FNMA-ADDON-001)",
          reason: `Averaged over ${historyMonths} months ($${(ytdVariable + priorTotal).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} total: ${ytdMonths} months year-to-date plus ${priorYears.map((f) => f.taxYear).join(", ") || "no"} prior-year W-2 box 14).${declining ? " The current year is lower than the prior year. The lower current-year pace is shown, held until an underwriter confirms the income has stabilized." : ""}`,
        });
        trace.push({ step: "Variable income", detail: `${historyMonths} months of overtime/bonus history meets the ${minMonths}-month rule; $${money(used, places)} a month is used.` });
      } else {
        sheet.excluded_income_reason = `Overtime/bonus of $${money(variable, places)} this period has ${historyMonths} months of documented history; Fannie Mae B3-3.3-02 requires at least ${minMonths}.`;
        const shortRec = calcs.add({
          label: "Overtime, bonus and commission",
          value: grossMonthly - baseMonthly,
          formula: `gross${factor} - base${factor}`,
          left: `${usd2(latest.gross)}${factor} - ${usd2(latest.base)}${factor}`,
          inputs: [printed(`Gross pay on the ${latest.payDate} paystub`, latest.gross, stubSource("gross")), printed(`Base pay on the ${latest.payDate} paystub`, latest.base, stubSource("base"))],
          rule_id: "FNMA-ADDON-001",
          result_status: "NOT_ELIGIBLE",
        });
        components.push({
          calc_id: shortRec.id,
          label: "Overtime, bonus and commission",
          monthly_amount: grossMonthly - baseMonthly,
          source: latest.fileRef,
          included: false,
          status: "NOT_ELIGIBLE",
          rule_ref: "Fannie Mae B3-3.3-02 (FNMA-ADDON-001)",
          reason: sheet.excluded_income_reason,
        });
        trace.push({ step: "Variable income", detail: sheet.excluded_income_reason });
      }
    } else {
      const grossRec = calcs.add({
        label: "Gross pay",
        value: grossMonthly,
        formula: `gross${factor}`,
        left: `${usd2(latest.gross)}${factor}`,
        inputs: [printed(`Gross pay on the ${latest.payDate} paystub`, latest.gross, stubSource("gross"))],
        rule_id: "FNMA-FIX-001",
      });
      components.push({
        calc_id: grossRec.id,
        label: "Gross pay",
        monthly_amount: grossMonthly,
        source: latest.fileRef,
        included: true,
        status: "CALCULATED",
        rule_ref: "Fannie Mae B3-3.3-01 (FNMA-FIX-001)",
      });
    }
  } else if (altDoc && depositAccount) {
    const clustered = clusterDeposits(gathered.statements, depositAccount.account, settings);
    const months = new Set(gathered.statements.filter((statement) => statement.account === depositAccount.account).map((statement) => statement.month));
    const monthCount = Math.max(months.size, 1);
    const total = clustered.reduce((sum, row) => sum + row.total, 0);
    const monthly = total / monthCount;
    // Continuity: the main payer should appear in every month of the window. A month with no
    // deposit from it is either a job change or a misread label; either way a person decides.
    const main = [...clustered].sort((a, b) => b.total - a.total)[0];
    if (main && main.monthSet.size < monthCount) {
      const gaps = [...months].filter((month) => !main.monthSet.has(month)).sort();
      reviews.push({
        code: "REVIEW_DEPOSIT_PATTERN_GAP",
        text: `Payroll from ${main.description} appears in ${main.monthSet.size} of ${monthCount} months; none was found in ${gaps.join(", ")}. Confirm continuous employment or explain the gap before this income is used.`,
      });
    }
    const clusterInputs = clustered.map((row) => {
      const rows = row.rows;
      const sub = calcs.add({
        label: `Deposits from ${row.description}`,
        value: row.total,
        formula: "sum of the payroll deposits from this payer",
        left: rows.length > 1 ? rows.map((r) => usd2(r.txn.amount)).join(" + ") : `${usd2(rows[0]?.txn.amount ?? 0)} x 1`,
        inputs: rows.map((r) => printed(`${r.txn.date} ${r.txn.description}`, r.txn.amount, sourceOf(r.docId, r.fileRef, r.txn.provenance ? { ...r.txn.provenance, conf: r.txn.conf } : undefined))),
        rule_id: null,
      });
      return fromCalc(sub);
    });
    const clusterRec = calcs.add({
      label: "Clustered payroll deposits",
      value: monthly,
      formula: "payroll deposits in the window / months in the window",
      left: `${clusterInputs.length > 1 ? `(${clusterInputs.map((c) => usd2(c.value)).join(" + ")})` : usd2(clusterInputs[0]?.value ?? 0)} / ${monthCount}`,
      inputs: clusterInputs,
      rule_id: null,
    });
    components.push({
      calc_id: clusterRec.id,
      label: "Clustered payroll deposits",
      monthly_amount: monthly,
      source: depositAccount.fileRef,
      included: true,
      status: "CALCULATED",
      rule_ref: `${rule.selling_guide_ref}; transfers, P2P and refunds excluded`,
      reason: clustered
        .map((row) => `${row.description}: $${row.total.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} across ${row.months} months`)
        .join("; "),
    });
    trace.push({
      step: "Deposit clustering",
      detail: `Excluded phrases removed internal transfers and person-to-person credits. Qualifying deposits average $${money(monthly, places)} over ${monthCount} months.`,
    });
    const windowMonths = [...months];
    const seasonalPayers = clustered.filter((row) => seasonalDepositPattern(row.monthSet, windowMonths));
    const seasonalMonths = rule.seasonal_statement_months ?? rule.required_bank_statement_months;
    const applicationSeasonal = borrowers(pkg).some((applicant) => (applicant.other_income ?? []).some((item) => String(item.type).toUpperCase() === "SEASONAL"));
    if ((seasonalPayers.length > 0 || applicationSeasonal) && monthCount < seasonalMonths) {
      const who = seasonalPayers[0]?.description ?? "the seasonal employer";
      sheet.missing_or_illegible_items = [
        `Pay from ${who} comes in some months and not others. ${seasonalMonths} months of statements are required so the full year can be measured, and ${monthCount} are on file.`,
      ];
      trace.push({ step: "Seasonal deposits", detail: sheet.missing_or_illegible_items[0] });
      return done("INCOMPLETE_REQUEST_DOCS", "ERR_SEASONAL_NEEDS_12_MONTHS");
    }
  }

  const primaryEmployer = gathered.payroll?.employer || gathered.paystubs[0]?.employer || dominantEmployer(gathered.w2s);
  const secondary = groupSecondaryW2s(gathered.w2s, primaryEmployer);
  let seasonalExcluded = false;
  const appYear = Number((pkg.package_metadata.application_date ?? "").slice(0, 4));
  const saysSeasonal = borrowers(pkg).some((applicant) => (applicant.other_income ?? []).some((item) => String(item.type).toUpperCase() === "SEASONAL"));
  for (const group of secondary) {
    const years = [...group.years.keys()];
    const averageAnnual = [...group.years.values()].reduce((sum, wages) => sum + wages, 0) / years.length;
    let monthly = averageAnnual / settings.months_per_year;
    const latestYear = Math.max(...years);
    const seasonalStub = gathered.paystubs
      .filter((stub) => namesMatch(stub.employer, group.employer) || significantOverlap(stub.employer, group.employer))
      .sort((a, b) => a.payDate.localeCompare(b.payDate))
      .at(-1);
    const ytd = seasonalStub?.baseYtd ?? 0;
    if (years.length >= 2 && ytd > 0 && seasonalStub) {
      const recent = [...group.years.entries()].sort((a, b) => a[0] - b[0]).slice(-2);
      const recentSum = recent.reduce((sum, [, wages]) => sum + wages, 0);
      const elapsed = Math.max(1, Number(seasonalStub.payDate.slice(5, 7)) - 1 + Number(seasonalStub.payDate.slice(8, 10)) / 30);
      const averageA = recentSum / recent.length / settings.months_per_year;
      const averageB = (recentSum + ytd) / (recent.length * 12 + elapsed);
      monthly = Math.min(averageA, averageB);
      trace.push({
        step: "Seasonal income",
        detail: `${group.employer}: two-year average ${usd2(averageA)} a month, or ${usd2(averageB)} with this year's pay included. The lower figure, ${usd2(monthly)}, is used.`,
      });
    }
    const stillThere = !appYear || latestYear >= appYear - 1 || Boolean(seasonalStub);
    if (!stillThere) {
      seasonalExcluded = true;
      const reason = `No pay from ${group.employer} since ${latestYear}. Income from a job that ended is not counted.`;
      sheet.excluded_income_reason = reason;
      if (saysSeasonal) {
        reviews.push({
          code: "REVIEW_SEASONAL_CONTINUANCE",
          text: `${group.employer} last appears in ${latestYear}. The application calls it seasonal and it may simply be out of season. An underwriter decides whether it continues.`,
        });
      }
      components.push({ label: `Seasonal wages from ${group.employer}`, monthly_amount: monthly, source: "w2", included: false, reason });
      continue;
    }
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
  if (rule.seasonal_unemployment_allowed) {
    const benefitYears = gathered.transcripts.filter((row) => (row.unemployment ?? 0) > 0);
    const seasons = new Set(benefitYears.map((row) => row.taxYear));
    if (seasons.size >= 2 && secondary.length) {
      const annual = benefitYears.reduce((sum, row) => sum + (row.unemployment ?? 0), 0) / seasons.size;
      components.push({
        label: "Seasonal unemployment compensation",
        monthly_amount: annual / settings.months_per_year,
        source: "tax-transcript",
        included: true,
        status: "CALCULATED",
        rule_ref: "Fannie Mae B3-3.4-17 (FNMA-UNEMP-001)",
        reason: `Unemployment compensation appears in ${[...seasons].sort().join(" and ")} and seasonal work is documented. Two-year average divided by 12.`,
      });
    }
  }

  const selfEmployed = borrowers(pkg).some((applicant) => applicant.stated_employment_status === "SELF_EMPLOYED");

  if (selfEmployed) {
    const minYears = rule.self_employed_min_years ?? 2;
    const years = [...gathered.scheduleC].sort((a, b) => b.taxYear - a.taxYear);
    if (years.length < minYears) {
      selfEmployedMissing.push(`${minYears} tax years of returns or IRS transcripts with Schedule C are required for self-employed income and ${years.length} were found.`);
    } else if (years.length >= 2) {
      const [latestYear, priorYear] = years;
      const lossYears = [latestYear, priorYear].filter((row) => row.amount <= 0);
      if (lossYears.length) {
        // Rulebook test 13 / FNMA-SE-001: a business loss needs an underwriter's cash-flow analysis.
        reviews.push({
          code: "REVIEW_SELF_EMPLOYMENT_LOSS",
          text: `Schedule C shows a net loss or no profit in ${lossYears.map((row) => `${row.taxYear} ($${row.amount.toLocaleString("en-US")})`).join(" and ")}. Fannie Mae B3-3.2-01 and B3-3.5 to B3-3.7 require an underwriter to analyse business losses and cash flow before any self-employment income is used.`,
        });
        components.push({
          label: "Schedule C net profit",
          monthly_amount: (latestYear.amount + priorYear.amount) / 2 / settings.months_per_year,
          source: "tax-transcript",
          included: false,
          status: "NEEDS_REVIEW",
          rule_ref: "Fannie Mae B3-3.2-01, B3-3.5-01 (FNMA-SE-001)",
          reason: "A tax year shows a business loss; held for underwriter cash-flow analysis.",
        });
      } else if (latestYear.amount < priorYear.amount) {
        // Rulebook 3.6: no automatic averaging or "use the lower year" when income is falling.
        reviews.push({
          code: "REVIEW_DECLINING_SELF_EMPLOYMENT_INCOME",
          text: `Schedule C net profit fell from $${priorYear.amount.toLocaleString("en-US")} (${priorYear.taxYear}) to $${latestYear.amount.toLocaleString("en-US")} (${latestYear.taxYear}). Fannie Mae B3-3.5-01 requires a written business cash-flow and trend analysis (Form 1084 or equivalent) before this income is used.`,
        });
        components.push({
          label: "Schedule C net profit",
          monthly_amount: latestYear.amount / settings.months_per_year,
          source: "tax-transcript",
          included: false,
          status: "NEEDS_REVIEW",
          rule_ref: "Fannie Mae B3-3.2-01, B3-3.5-01 (FNMA-SE-001)",
          reason: "Income is declining; held for underwriter cash-flow analysis.",
        });
      } else {
        const recent = years.slice(0, 2);
        const monthly = recent.reduce((sum, row) => sum + row.amount, 0) / recent.length / settings.months_per_year;
        components.push({
          label: "Schedule C net profit",
          monthly_amount: monthly,
          source: "tax-transcript",
          included: true,
          status: "CALCULATED",
          rule_ref: "Fannie Mae B3-3.5-01, B3-3.6-03 (FNMA-SE-001)",
          reason: `Averaged ${recent.map((row) => row.taxYear).join(" and ")}; income is stable or rising.`,
        });
      }
    }
  }

  // Rulebook table 13: deposits that differ from net pay are reconciled by a person, not replaced by deposits.
  if (paystubDepositConflict) {
    const latest = [...gathered.paystubs].sort((a, b) => a.payDate.localeCompare(b.payDate)).at(-1)!;
    reviews.push({
      code: "REVIEW_PAYSTUB_DEPOSIT_MISMATCH",
      text: `Paystub net pay of $${latest.net.toLocaleString("en-US", { minimumFractionDigits: 2 })} does not match any payroll deposit within $${settings.paystub_ach_tolerance}. Reconcile split deposits, other accounts or timing before using this income.`,
    });
  }

  // Rulebook table 13: a paystub and W-2 from different employers is a conflict for an underwriter.
  if (gathered.paystubs.length && gathered.w2s.length && !gathered.payroll) {
    const latest = [...gathered.paystubs].sort((a, b) => a.payDate.localeCompare(b.payDate)).at(-1)!;
    const matches = gathered.w2s.some((form) => namesMatch(form.employer, latest.employer) || significantOverlap(form.employer, latest.employer));
    if (!matches) {
      reviews.push({
        code: "REVIEW_PAYSTUB_W2_CONFLICT",
        text: `The paystub employer (${latest.employer}) does not appear on any W-2 (${[...new Set(gathered.w2s.map((form) => form.employer))].join(", ")}). Confirm the employment history or obtain a written VOE (Form 1005).`,
      });
    }
  }

  // Rulebook FNMA-FIX-001 / test 6: qualifying base pay must agree with the year-to-date base on the stub.
  if (gathered.paystubs.length && !gathered.payroll) {
    const latest = [...gathered.paystubs].sort((a, b) => a.payDate.localeCompare(b.payDate)).at(-1)!;
    const baseYtd = latest.baseYtd ?? 0;
    const month = Number(latest.payDate.slice(5, 7));
    const day = Number(latest.payDate.slice(8, 10));
    const year = Number(latest.payDate.slice(0, 4));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const elapsed = month - 1 + day / daysInMonth;
    const baseMonthly = toMonthly(latest.base, latest.frequency, settings);
    const tolerance = (rule.ytd_consistency_tolerance_percent ?? 20) / 100;
    if (latest.hasYtd && baseYtd > 0 && baseMonthly > 0 && Number.isFinite(elapsed)) {
      if (elapsed * 30 >= 30) {
        const expected = baseMonthly * elapsed;
        const gap = (baseYtd - expected) / expected;
        // Below the expected amount: an unexplained shortfall (raise not yet verified, late start, unpaid leave).
        // Above it: pay was cut, and the lower current rate is already the one used (B3-3.3-01), so no hold.
        if (gap < -tolerance) {
          reviews.push({
            code: "REVIEW_YTD_BASE_INCONSISTENT",
            text: `Year-to-date base pay on the ${latest.payDate} paystub is $${money(baseYtd, places).toLocaleString("en-US", { minimumFractionDigits: 2 })}, but $${money(baseMonthly, places).toLocaleString("en-US", { minimumFractionDigits: 2 })} a month for ${elapsed.toFixed(1)} months would be about $${money(expected, places).toLocaleString("en-US", { minimumFractionDigits: 2 })} (${Math.round(gap * 100)}%). Fannie Mae B3-3.3-01 requires qualifying income to be consistent with YTD base earnings; confirm a raise, pay cut, start date or unpaid leave.`,
          });
        } else {
          trace.push({ step: "YTD consistency", detail: `Base YTD $${baseYtd} is within ${Math.round(tolerance * 100)}% of $${money(expected, places)} expected for ${elapsed.toFixed(1)} months.` });
        }
      } else {
        // Fewer than 30 days of earnings: compare with the prior year instead.
        const prior = gathered.w2s
          .filter((form) => form.taxYear === year - 1 && (namesMatch(form.employer, latest.employer) || significantOverlap(form.employer, latest.employer)))
          .reduce((sum, form) => sum + form.wages, 0);
        if (prior > 0 && (baseMonthly * settings.months_per_year - prior) / prior > tolerance) {
          reviews.push({
            code: "REVIEW_YTD_BASE_INCONSISTENT",
            text: `The paystub covers fewer than 30 days of earnings, so base pay was compared with the ${year - 1} W-2 ($${prior.toLocaleString("en-US")}). An annual base of $${money(baseMonthly * settings.months_per_year, places).toLocaleString("en-US")} is not consistent with it (Fannie Mae B3-3.3-01).`,
          });
        }
      }
    }
  }

  // Rulebook section 6: the name on the income documents must be a borrower on the loan.
  const borrowerNames = borrowers(pkg).map((applicant) => applicant.full_name);
  const strangers = [
    ...gathered.paystubs.map((stub) => ({ kind: "paystub", name: stub.employee, file: stub.fileRef })),
    ...gathered.w2s.map((form) => ({ kind: `${form.taxYear} W-2`, name: form.employee, file: form.fileRef })),
    ...gathered.transcripts.filter((row) => row.taxpayer).map((row) => ({ kind: `${row.taxYear} tax transcript`, name: row.taxpayer, file: row.fileRef })),
  ].filter((doc) => doc.name && !borrowerNames.some((name) => namesMatch(doc.name, name) || namesMatch(name, doc.name)));
  if (strangers.length) {
    reviews.push({
      code: "REVIEW_BORROWER_IDENTITY_MISMATCH",
      text: `The name on ${strangers.map((doc) => `the ${doc.kind} (${doc.name})`).join(", ")} does not match a borrower on the application (${borrowerNames.join(", ")}). Confirm a legal name change or remove documents that belong to someone else.`,
    });
  }

  // Rulebook section 6: pay dates must fit the pay frequency printed on the stubs.
  const cycleDays: Record<string, number> = { WEEKLY: 7, BIWEEKLY: 14, SEMIMONTHLY: 365 / 24, MONTHLY: 365 / 12 };
  const byEmployer = new Map<string, Paystub[]>();
  for (const stub of gathered.paystubs) {
    const key = stub.employer.toUpperCase();
    byEmployer.set(key, [...(byEmployer.get(key) ?? []), stub]);
  }
  for (const stubs of byEmployer.values()) {
    const sorted = [...stubs].sort((a, b) => a.payDate.localeCompare(b.payDate));
    for (let i = 1; i < sorted.length; i += 1) {
      const cycle = cycleDays[sorted[i].frequency.toUpperCase()];
      if (!cycle || sorted[i].frequency.toUpperCase() !== sorted[i - 1].frequency.toUpperCase()) continue;
      const days = daysBetween(sorted[i].payDate, sorted[i - 1].payDate);
      const periods = Math.max(1, Math.round(days / cycle));
      // Allow 3 days of drift per gap for weekends and holidays.
      if (days === 0 || Math.abs(days - periods * cycle) > 3) {
        reviews.push({
          code: "REVIEW_PAY_FREQUENCY_CONFLICT",
          text: `Paystubs from ${sorted[i].employer} dated ${sorted[i - 1].payDate} and ${sorted[i].payDate} are ${days} days apart, which does not fit the printed ${sorted[i].frequency.toLowerCase()} frequency. Confirm the pay schedule or an off-cycle check before converting pay to a monthly amount.`,
        });
        break;
      }
    }
  }

  // Rulebook section 6 / test 14: W-2 wages and the IRS transcript for the same year should match.
  for (const row of gathered.transcripts) {
    const forms = gathered.w2s.filter((form) => form.taxYear === row.taxYear);
    if (!forms.length || row.wages <= 0) continue;
    const w2Total = forms.reduce((sum, form) => sum + form.wages, 0);
    // A joint return also carries the other spouse's wages, so only W-2 wages above the transcript are a conflict.
    const conflict = row.joint ? w2Total - row.wages > 1 : Math.abs(w2Total - row.wages) > 1;
    if (conflict) {
      reviews.push({
        code: "REVIEW_W2_TRANSCRIPT_MISMATCH",
        text: `${row.taxYear} W-2 wages total $${w2Total.toLocaleString("en-US", { minimumFractionDigits: 2 })}, but the IRS transcript reports $${row.wages.toLocaleString("en-US", { minimumFractionDigits: 2 })}. Fannie Mae B3-3.1-02: reconcile an amended return, a missing W-2 or a delayed transcript before using this income.`,
      });
    }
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
  // A refinance has no down payment: cash to close is the closing costs.
  const refinance = /REFI/i.test(pkg.loan_terms.loan_purpose ?? "");
  const downPayment = refinance ? 0 : pkg.loan_terms.property_purchase_price - pkg.loan_terms.loan_amount;
  const cashToClose = downPayment + (settings.include_estimated_closing_costs ? pkg.loan_terms.estimated_closing_costs : 0);
  sheet.required_cash_to_close = money(cashToClose, places);
  sheet.asset_shortfall_amount = money(Math.max(0, cashToClose - liquid), places);
  sheet.audit_copy_token = gathered.tier1Asset.auditToken;
  sheet.gse_relief_eligible = Boolean(sheet.gse_relief_program) && gathered.gseFromFeed && gathered.hasTier1Income;

  const debt = monthlyDebts(pkg, gathered.statements, settings, sheet);
  if (refinance) {
    trace.push({
      step: "Refinance",
      detail: "The new loan pays off the current mortgage on this home, so that payment is replaced by the new PITI and is not counted again as a debt.",
    });
  }
  sheet.borrower_monthly_debts = money(debt.total, places);
  const piti = pkg.loan_terms.proposed_monthly_payment_piti.total_piti;
  const incomeInput = (component: IncomeComponent): CalcInput => {
    const earlier = component.calc_id ? calcs.records.find((record) => record.id === component.calc_id) : undefined;
    const input = earlier ? fromCalc(earlier) : printed(component.label, component.monthly_amount);
    return component.included ? input : { ...input, counted: false };
  };
  const incomeRec = components.length
    ? calcs.add({
        label: "Total qualifying income",
        value: qualifying,
        formula: "sum of the income lines that were counted",
        left: addition(components.filter((component) => component.included).map((component) => component.monthly_amount)),
        inputs: [
          ...components.filter((component) => component.included).map(incomeInput),
          ...components.filter((component) => !component.included).map(incomeInput),
        ],
        rule_id: null,
      })
    : undefined;
  const debtInputs = debt.lines.map((line) => {
    const input = line.sightings.length
      ? fromCalc(
          calcs.add({
            label: line.label,
            value: line.amount,
            formula: "monthly payment; each row is a month it appears on the statements",
            left: `${usd2(line.amount)} x 1`,
            inputs: line.sightings.map((sighting) =>
              printed(
                sighting.label,
                sighting.amount,
                sourceOf(
                  sighting.docId,
                  sighting.fileRef,
                  sighting.page && sighting.box ? { page: sighting.page, box: sighting.box, conf: sighting.conf } : undefined,
                ),
              ),
            ),
            rule_id: null,
            result_status: line.counted ? "CALCULATED" : "NOT_ELIGIBLE",
          }),
        )
      : printed(line.label, line.amount);
    return line.counted ? input : { ...input, counted: false };
  });
  const debtRec = calcs.add({
    label: "Total monthly debts",
    value: debt.total,
    formula: "borrower tradelines plus recurring loan payments on the statements",
    left: addition(debt.lines.filter((line) => line.counted).map((line) => line.amount)),
    inputs: debtInputs,
    rule_id: null,
  });
  const assetInputs = assetLines.map((line) => {
    const name = `${line.subtype} ${line.account}`.replace(/\s+/g, " ").trim();
    const source =
      line.doc_id && line.file_ref
        ? sourceOf(line.doc_id, line.file_ref, line.page && line.box ? { page: line.page, box: line.box, conf: line.conf } : undefined)
        : undefined;
    const input = printed(line.file_ref ? `${name} ending balance` : `${name}, asset feed`, line.current_balance, source);
    return line.included ? input : { ...input, counted: false };
  });
  const assetRec = calcs.add({
    label: "Verified liquid assets",
    value: liquid,
    formula: "sum of counted checking, savings and brokerage balances",
    left: addition(assetLines.filter((line) => line.included).map((line) => line.current_balance)),
    inputs: assetInputs,
    rule_id: null,
  });
  const price = pkg.loan_terms.property_purchase_price;
  const loanAmount = pkg.loan_terms.loan_amount;
  const closingCosts = pkg.loan_terms.estimated_closing_costs;
  const countCosts = settings.include_estimated_closing_costs;
  const cashInputs: CalcInput[] = refinance
    ? [printed(countCosts ? "Estimated closing costs" : "Down payment", countCosts ? closingCosts : 0)]
    : [
        printed("Purchase price", price),
        printed("Loan amount", loanAmount),
        ...(countCosts ? [printed("Estimated closing costs", closingCosts)] : []),
      ];
  const cashLeft = refinance
    ? `${usd2(countCosts ? closingCosts : 0)} x 1`
    : countCosts
      ? `(${usd2(price)} - ${usd2(loanAmount)}) + ${usd2(closingCosts)}`
      : `${usd2(price)} - ${usd2(loanAmount)}`;
  const cashRec = calcs.add({
    label: "Cash to close",
    value: cashToClose,
    formula: refinance
      ? countCosts
        ? "estimated closing costs"
        : "no down payment on a refinance"
      : countCosts
        ? "price minus loan, plus estimated closing costs"
        : "price minus loan",
    left: cashLeft,
    inputs: cashInputs,
    rule_id: null,
  });
  calcs.add({
    label: "Cash shortfall",
    value: Math.max(0, cashToClose - liquid),
    formula: "max(0, cash to close - verified liquid assets)",
    left: `max(0, ${usd2(cashToClose)} - ${usd2(liquid)})`,
    inputs: [fromCalc(cashRec), fromCalc(assetRec)],
    rule_id: null,
  });
  if (qualifying > 0) {
    calcs.add({
      label: "Debt-to-income",
      value: ((debt.total + piti) / qualifying) * 100,
      formula: "(monthly debts + housing payment) / qualifying income x 100",
      left: `(${usd2(debt.total)} + ${usd2(piti)}) / ${usd2(qualifying)} x 100`,
      inputs: [
        fromCalc(debtRec),
        printed("Proposed housing payment", piti),
        incomeRec ? fromCalc(incomeRec) : printed("Qualifying income", qualifying),
      ],
      rule_id: null,
      unit: "percent",
      places: settings.dti_decimal_places,
    });
  }

  const dti = qualifying > 0 ? ((debt.total + piti) / qualifying) * 100 : Number.POSITIVE_INFINITY;
  sheet.dti_percent = Number.isFinite(dti) ? roundHalfUp(dti, settings.dti_decimal_places) : null;
  trace.push({
    step: "DTI",
    detail: `($${money(debt.total, places)} debts + $${money(piti, places)} PITI) / $${money(qualifying, places)} income = ${sheet.dti_percent ?? "n/a"}%. Cap is ${rule.max_dti_percent}%.`,
  });

  // Rulebook 5.1 / Fannie Mae B3-4.2-02: a deposit that is not payroll and not explained needs a source.
  const largeCut = ((rule.large_deposit_percent_of_income ?? 50) / 100) * qualifying;
  if (qualifying > 0) {
    for (const statement of gathered.statements) {
      for (const txn of statement.transactions) {
        const minDollars = settings.large_deposit_min_dollars ?? 0;
        if (txn.amount > 0 && largeCut > 0 && txn.amount > largeCut && txn.amount >= minDollars && (txn.treatment === "needs_sourcing" || txn.treatment === "needs_review")) {
          sheet.conditions!.push(
            `Source the $${money(txn.amount, places).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${txn.category?.replace("_", " ") ?? "deposit"} on ${txn.date} in ${statement.account} (${txn.description}). It is over ${rule.large_deposit_percent_of_income ?? 50}% of monthly qualifying income.`,
          );
        }
      }
    }
    if (sheet.conditions!.length) trace.push({ step: "Large deposits", detail: sheet.conditions!.join(" ") });
  }

  const checkPatterns = probablePayrollChecks(gathered.statements, rule.check_pay_amount_variation_percent ?? 25);
  if (altDoc && checkPatterns.length && rule.count_recurring_check_deposits !== true) {
    const sample = checkPatterns[0];
    reviews.push({
      code: "REVIEW_CHECK_PAID_INCOME",
      text: `${sample.count} deposits of about ${usd2(sample.median)} every ${sample.cadenceDays} days look like pay by check (${sample.description}). On this bank-statement program they are not counted until an underwriter accepts them. Counting them would add about ${usd2(sample.monthly)} a month.`,
    });
  } else if (checkPatterns.length && gathered.paystubs.length) {
    trace.push({
      step: "Pay by check",
      detail: `Paid by check. ${checkPatterns[0].count} deposits of about ${usd2(checkPatterns[0].median)} every ${checkPatterns[0].cadenceDays} days are listed with the deposits. Income still comes from the paystub.`,
    });
  }
  const depositMonthly = altDoc ? qualifying : null;
  const baseLine = components.find((component) => component.included && /base pay/i.test(component.label));
  const latestStub = [...gathered.paystubs].sort((a, b) => a.payDate.localeCompare(b.payDate)).at(-1);
  const ytdMonthly = latestStub?.baseYtd && latestStub.payDate
    ? latestStub.baseYtd / Math.max(1, Number(latestStub.payDate.slice(5, 7)) - 1 + Number(latestStub.payDate.slice(8, 10)) / 30)
    : null;
  sheet.income_comparison = buildIncomeComparison({
    employer: primaryEmployer,
    qualifyingMonthly: baseLine?.monthly_amount ?? qualifying,
    tolerancePercent: settings.income_disagreement_tolerance_percent ?? 25,
    paystub: gathered.payroll ? undefined : latestStub,
    paystubMonthly: !gathered.payroll && latestStub ? toMonthly(latestStub.base, latestStub.frequency, settings) : undefined,
    ytdMonthly,
    w2s: gathered.w2s.filter((form) => !primaryEmployer || namesMatch(form.employer, primaryEmployer) || significantOverlap(form.employer, primaryEmployer)),
    transcripts: gathered.transcripts,
    feedMonthly: gathered.payroll?.monthlyBase ?? null,
    depositMonthly,
  });
  if (sheet.income_comparison.some((item) => item.disagrees) && !reviews.some((review) => review.code === "REVIEW_INCOME_SOURCES_DISAGREE")) {
    const sample = sheet.income_comparison.find((item) => item.disagrees)!;
    reviews.push({
      code: "REVIEW_INCOME_SOURCES_DISAGREE",
      text: `${sample.source} is ${usd2(sample.monthly)} a month and the income used is ${usd2(sample.compared_amount)}. They differ by ${sample.difference_percent}%, past the ${settings.income_disagreement_tolerance_percent ?? 25}% tolerance. A raise, overtime, or pay split across accounts can explain it. An underwriter decides.`,
    });
  }
  const largeCutShown = ((rule.large_deposit_percent_of_income ?? 50) / 100) * qualifying;
  sheet.deposits = buildDepositsPanel(
    gathered.statements,
    gathered.paystubs,
    settings.paystub_ach_tolerance,
    Math.max(largeCutShown, settings.large_deposit_min_dollars ?? 0),
    checkPatterns,
    droppedOverlap,
  );

  if (selfEmployedMissing.length) {
    sheet.missing_or_illegible_items = selfEmployedMissing;
    trace.push({ step: "Self-employment documents", detail: selfEmployedMissing.join(" ") });
    return done("INCOMPLETE_REQUEST_DOCS", "ERR_INSUFFICIENT_DOCUMENTATION");
  }
  if (reviews.length) {
    sheet.review_items = reviews.map((review) => review.text);
    trace.push({ step: "Underwriter review", detail: reviews.map((review) => review.text).join(" ") });
    return done("INCOMPLETE_REQUEST_DOCS", reviews[0].code);
  }

  // Rulebook table 12: INSUFFICIENT_EVIDENCE is not NOT_ELIGIBLE. With no provable income and missing
  // documents, ask for the documents instead of rejecting on a DTI that could not be calculated.
  if (qualifying <= 0) {
    const missing = conventionalDocHold(pkg, rule, settings, gathered, depositWindow);
    if (missing) {
      sheet.missing_or_illegible_items = missing.items;
      trace.push({ step: "Document window", detail: `No income could be documented. ${missing.items.join(" ")}` });
      return done("INCOMPLETE_REQUEST_DOCS", missing.reason);
    }
  }

  const dtiFails = sheet.dti_percent === null || sheet.dti_percent > rule.max_dti_percent;
  if (dtiFails) {
    const reason = strippedSpike
      ? "FAIL_DTI_EXCEEDED_AFTER_SPIKE_NORMALIZATION"
      : seasonalExcluded
        ? "FAIL_DTI_EXCEEDED_SEASONAL_HISTORY_INSUFFICIENT"
        : "FAIL_DTI_EXCEEDED";
    return done("REJECTED", reason);
  }

  const docHold = conventionalDocHold(pkg, rule, settings, gathered, depositWindow);
  if (docHold) {
    sheet.missing_or_illegible_items = docHold.items;
    trace.push({ step: "Document window", detail: docHold.items.join(" ") });
    return done("INCOMPLETE_REQUEST_DOCS", docHold.reason);
  }

  if ((sheet.verified_liquid_assets ?? 0) + 1e-6 < (sheet.required_cash_to_close ?? 0)) {
    trace.push({
      step: "Cash to close",
      detail: `Verified liquid assets $${sheet.verified_liquid_assets} are short of cash to close $${sheet.required_cash_to_close} by $${sheet.asset_shortfall_amount}.`,
    });
    return done("REJECTED", "FAIL_INSUFFICIENT_ASSETS_CASH_TO_CLOSE");
  }

  let reason = "PASS_STRAIGHT_THROUGH";
  if (sheet.detected_undisclosed_debts.length) reason = "PASS_WITH_UNDISCLOSED_DEBT_INCLUDED";
  else if (sheet.excluded_tradeline_ids.length) reason = "PASS_NON_BORROWING_SPOUSE_EXCLUDED";
  else if (components.some((component) => component.included && component.label.startsWith("Seasonal"))) reason = "PASS_SEASONAL_INCOME_VALIDATED";
  else if (altDoc) reason = "PASS_BANK_STATEMENT_CLUSTERING";
  trace.push({ step: "Decision", detail: `${reason}. Assets cover cash to close and DTI is within the cap.` });
  return done("QUALIFIED", reason);
}

const usd2 = (value: number) => usdText(value, 2);

/** A sum the worksheet can recompute. One figure is shown as itself; none is zero. */
function addition(values: number[]): string {
  if (values.length === 0) return `${usd2(0)} x 1`;
  if (values.length === 1) return `${usd2(values[0])} x 1`;
  return values.map((value) => usd2(value)).join(" + ");
}

/** Section 15 checks. Each failure removes the figure involved and leaves a plain message. */
function runDataChecks(
  gathered: Gathered,
  pkg: LoanPackage,
  rule: { max_statement_age_days?: number },
  out: DataCheck[],
): void {
  const applied = pkg.package_metadata.application_date ?? "";
  const appYear = applied ? Number(applied.slice(0, 4)) : new Date().getUTCFullYear();
  const thisYear = new Date().getUTCFullYear();
  const fail = (check: string, message: string, docId?: string) => out.push({ check, passed: false, message, ...(docId ? { doc_id: docId } : {}) });
  const ran = new Set<string>();

  // A transaction dated outside its statement period.
  for (const statement of gathered.statements) {
    if (!statement.periodStart || !statement.periodEnd) continue;
    ran.add("transaction_in_period");
    statement.transactions = statement.transactions.filter((txn) => {
      if (!txn.date || (txn.date >= statement.periodStart! && txn.date <= statement.periodEnd!)) return true;
      fail(
        "transaction_in_period",
        `${statement.docId}: the ${usd2(Math.abs(txn.amount))} row "${txn.description}" is dated ${txn.date}, outside the statement period ${statement.periodStart} to ${statement.periodEnd}, so it was not used.`,
        statement.docId,
      );
      return false;
    });
  }
  // A statement period ending after the application date, or older than the program allows.
  const maxAge = rule.max_statement_age_days ?? 0;
  if (applied) {
    gathered.statements = gathered.statements.filter((statement) => {
      if (!statement.periodEnd) return true;
      ran.add("statement_dates");
      if (statement.periodEnd > applied.slice(0, 10)) {
        fail("statement_dates", `${statement.docId}: the statement period ends ${statement.periodEnd}, after the application date ${applied.slice(0, 10)}, so it was not used.`, statement.docId);
        return false;
      }
      if (maxAge > 0 && daysBetween(applied, statement.periodEnd) > maxAge) {
        fail("statement_dates", `${statement.docId}: the statement period ended ${statement.periodEnd}, more than ${maxAge} days before the application, so it was not used.`, statement.docId);
        return false;
      }
      return true;
    });
  }
  // A pay date before the pay period ends, or a paystub dated after the application date.
  gathered.paystubs = gathered.paystubs.filter((stub) => {
    ran.add("paystub_dates");
    const periodEnd = stub.period?.[1] && /^\d{4}-\d{2}-\d{2}$/.test(stub.period[1]) ? stub.period[1] : "";
    if (periodEnd && stub.payDate && stub.payDate < periodEnd) {
      fail("paystub_dates", `${stub.docId}: the pay date ${stub.payDate} is before the pay period ends (${periodEnd}), so this paystub was not used.`, stub.docId);
      return false;
    }
    if (applied && stub.payDate && stub.payDate > applied.slice(0, 10)) {
      fail("paystub_dates", `${stub.docId}: the paystub is dated ${stub.payDate}, after the application date ${applied.slice(0, 10)}, so it was not used.`, stub.docId);
      return false;
    }
    return true;
  });
  // A W-2 for a year that has not ended, or later than the application year.
  gathered.w2s = gathered.w2s.filter((form) => {
    ran.add("w2_year");
    if (form.taxYear > appYear || form.taxYear >= thisYear + 1) {
      fail("w2_year", `${form.docId}: the W-2 is for ${form.taxYear}, later than the application year ${appYear}, so it was not used.`, form.docId);
      return false;
    }
    return true;
  });
  // The same check number twice in one account.
  const checkNumbers = new Map<string, string>();
  for (const statement of gathered.statements) {
    statement.transactions = statement.transactions.filter((txn) => {
      const number = txn.amount < 0 ? txn.description.match(/\bCHE?C?K\s*(?:NO\.?|#)?\s*(\d{3,})\b/i)?.[1] : undefined;
      if (!number) return true;
      ran.add("check_numbers");
      const key = `${statement.account}|${number}`;
      const first = checkNumbers.get(key);
      if (first && first !== `${statement.docId}|${txn.date}|${txn.amount}`) {
        fail("check_numbers", `${statement.docId}: check ${number} appears twice in account ${statement.account} (${txn.date}, ${usd2(Math.abs(txn.amount))}). The second one was not used.`, statement.docId);
        return false;
      }
      checkNumbers.set(key, `${statement.docId}|${txn.date}|${txn.amount}`);
      return true;
    });
  }
  const PASSED: Record<string, string> = {
    transaction_in_period: "Every transaction is dated inside its statement period.",
    statement_dates: "Every statement period ends on or before the application date.",
    paystub_dates: "Every paystub is dated after its pay period and on or before the application date.",
    w2_year: "Every W-2 is for a year that has ended.",
    check_numbers: "No check number is used twice in one account.",
  };
  for (const check of ran) {
    if (!out.some((c) => c.check === check)) out.push({ check, passed: true, message: PASSED[check] });
  }
}

type Meta = { method: ReadMethod; confidence?: Confidence } | undefined;

/**
 * Section 7: one document sent as two different files. The content key is
 *   statement: account and period; paystub: employer, employee and pay date;
 *   W-2: EIN, employee and tax year; transcript: taxpayer (or file) and tax year.
 * Same key and same figures: the better copy is used (text layer over OCR over a model, then the higher
 * document confidence). Same key and different figures: neither is used; returned as a conflict.
 */
function dedupeDocuments(
  gathered: Gathered,
  settings: RuntimeSettings,
  meta: (docId: string) => Meta,
  notes: string[],
): { what: string; docs: string[]; fields: string[] }[] {
  const tolerance = settings.duplicate_figure_tolerance ?? 0.01;
  const conflicts: { what: string; docs: string[]; fields: string[] }[] = [];
  const rank = (docId: string) => {
    const m = meta(docId);
    return (m?.method === "text" ? 0 : m?.method === "ocr" ? 1000 : 2000) - (m?.confidence?.score ?? 0);
  };
  const name = (fileRef: string) => fileRef.split("/").pop() ?? fileRef;
  function pass<T extends { docId: string; fileRef: string }>(items: T[], keyOf: (item: T) => string, figures: (item: T) => Record<string, number>, what: (item: T) => string): T[] {
    const groups = new Map<string, T[]>();
    for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
    const keep: T[] = [];
    for (const [key, group] of groups) {
      const docs = [...new Set(group.map((item) => item.docId.split("#")[0]))];
      if (!key || group.length < 2 || docs.length < 2) {
        keep.push(...group);
        continue;
      }
      const base = figures(group[0]);
      const differ = new Set<string>();
      for (const other of group.slice(1)) {
        const f = figures(other);
        for (const field of Object.keys({ ...base, ...f })) {
          if (!(Math.abs((base[field] ?? Number.NaN) - (f[field] ?? Number.NaN)) <= tolerance)) differ.add(field);
        }
      }
      if (differ.size) {
        conflicts.push({ what: what(group[0]), docs, fields: [...differ] });
        notes.push(`${group.map((item) => name(item.fileRef)).join(" and ")} are the same ${what(group[0])} with different figures (${[...differ].join(", ")}); neither was used.`);
        continue;
      }
      const best = [...group].sort((a, b) => rank(a.docId) - rank(b.docId))[0];
      keep.push(best);
      const others = group.filter((item) => item !== best).map((item) => name(item.fileRef));
      notes.push(`${name(best.fileRef)} and ${others.join(", ")} are the same ${what(best)}; ${name(best.fileRef)} was used (${meta(best.docId)?.method === "text" ? "read from the text layer" : "the clearer reading"}).`);
    }
    return items.filter((item) => keep.includes(item));
  }
  gathered.statements = pass(
    gathered.statements,
    (s) => (s.account ? `${s.account}|${s.periodStart && s.periodEnd ? `${s.periodStart}..${s.periodEnd}` : s.month}` : ""),
    (s) => ({ opening: s.beginning, closing: s.ending, credits: s.credits, debits: s.debits, rows: s.transactions.length }),
    (s) => `statement (${s.account}, ${s.periodLabel || s.month})`,
  );
  gathered.paystubs = pass(
    gathered.paystubs,
    (p) => (p.employer && p.employee && p.payDate ? `${p.employer.toUpperCase()}|${p.employee.toUpperCase()}|${p.payDate}` : ""),
    (p) => ({ base: p.base, gross: p.gross, net: p.net, overtime: p.overtime, bonus: p.bonus }),
    (p) => `paystub (${p.employer}, ${p.payDate})`,
  );
  gathered.w2s = pass(
    gathered.w2s,
    (w) => (w.ein && w.employee ? `${w.ein}|${w.employee.toUpperCase()}|${w.taxYear}` : ""),
    (w) => ({ wages: w.wages }),
    (w) => `${w.taxYear} W-2 (${w.employer})`,
  );
  // Uploaded transcripts (a feed's transcript has no doc id and is never a duplicate of an upload).
  const uploaded = gathered.scheduleC.filter((row) => row.docId) as { taxYear: number; amount: number; docId: string; fileRef: string }[];
  const keptTax = pass(
    uploaded,
    (row) => {
      const taxpayer = gathered.transcripts.find((t) => t.fileRef === row.fileRef && t.taxYear === row.taxYear)?.taxpayer ?? "";
      return `${taxpayer.toUpperCase()}|${row.taxYear}`;
    },
    (row) => ({ schedule_c: row.amount, wages: gathered.transcripts.find((t) => t.fileRef === row.fileRef && t.taxYear === row.taxYear)?.wages ?? 0 }),
    (row) => `${row.taxYear} tax transcript`,
  );
  const dropped = new Set(uploaded.filter((row) => !keptTax.includes(row)).map((row) => `${row.fileRef}|${row.taxYear}`));
  if (dropped.size) {
    gathered.scheduleC = gathered.scheduleC.filter((row) => !row.docId || !dropped.has(`${row.fileRef}|${row.taxYear}`));
    gathered.transcripts = gathered.transcripts.filter((row) => !dropped.has(`${row.fileRef}|${row.taxYear}`) || keptTax.some((k) => k.fileRef === row.fileRef && k.taxYear === row.taxYear));
  }
  return conflicts;
}

/** Overlapping statements for one account: each transaction is counted once (same date, amount and description). */
function dropOverlappingRows(statements: BankStatement[], notes: string[]): number {
  let dropped = 0;
  const byAccount = new Map<string, BankStatement[]>();
  for (const statement of statements) byAccount.set(statement.account, [...(byAccount.get(statement.account) ?? []), statement]);
  for (const [account, list] of byAccount) {
    const sorted = [...list].sort((a, b) => (a.periodStart ?? a.month).localeCompare(b.periodStart ?? b.month));
    const seen = new Set<string>();
    let here = 0;
    for (let i = 0; i < sorted.length; i += 1) {
      const statement = sorted[i];
      const overlaps = sorted.slice(0, i).some((earlier) => earlier.periodEnd && statement.periodStart && statement.periodStart <= earlier.periodEnd);
      statement.transactions = statement.transactions.filter((txn) => {
        const key = `${txn.date}|${txn.amount}|${txn.description.toUpperCase()}`;
        if (overlaps && seen.has(key)) {
          here += 1;
          return false;
        }
        seen.add(key);
        return true;
      });
    }
    if (here) {
      dropped += here;
      notes.push(`Statements for ${account} overlap; ${here} transaction${here === 1 ? " that appeared" : "s that appeared"} on both ${here === 1 ? "was" : "were"} counted once.`);
    }
  }
  return dropped;
}

function pickDepositAccount(statements: BankStatement[]): BankStatement | null {
  const checking = statements.filter((statement) => statement.subtype === "checking");
  const pool = checking.length ? checking : statements;
  if (!pool.length) return null;
  return [...pool].sort((a, b) => a.month.localeCompare(b.month)).at(-1) ?? null;
}

/** The required months for each account, which are present, which are missing, and where a gap was found. */
function statementWindows(statements: BankStatement[], required: number): StatementWindow[] {
  const accounts = [...new Set(statements.map((statement) => statement.account))];
  return accounts.map((account) => {
    const months = [...new Set(statements.filter((statement) => statement.account === account).map((statement) => statement.month))].sort();
    const end = months[months.length - 1];
    const needed: string[] = [];
    for (let index = required - 1; index >= 0; index -= 1) needed.push(shiftMonth(end, -index));
    const missing = needed.filter((month) => !months.includes(month));
    const span = months.length >= 2 ? monthDistance(months[0], months[months.length - 1]) + 1 : months.length;
    return { account, required: needed, present: months, missing, gap_found: missing.length && span > months.length ? missing[0] : null };
  });
}

function statementWindowHold(
  latest: BankStatement | null,
  window: StatementWindow | null,
  required: number,
  guidelineKey: string,
): { reason: string; items: string[] } | null {
  if (!latest || !window) {
    return {
      reason: "ERR_INSUFFICIENT_STATEMENT_HISTORY",
      items: [`No readable bank statement was provided. ${guidelineKey} requires ${required} contiguous months.`],
    };
  }
  const missing = window.missing;
  if (!missing.length) return null;
  if (window.gap_found) {
    const hole = window.gap_found;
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
  const groups = new Map<string, { description: string; total: number; months: Set<string>; rows: { txn: BankStatement["transactions"][number]; docId: string; fileRef: string }[] }>();
  for (const statement of statements.filter((item) => item.account === account)) {
    for (const txn of statement.transactions) {
      if (txn.amount <= 0 || excludedInflow(txn.description, settings, txn.treatment) || !isPayrollDescription(txn.description, txn.category)) continue;
      // Group by payer, not by the full description: payroll IDs and trace numbers change every deposit.
      const key = (txn.payerKey || txn.description).toUpperCase();
      const group = groups.get(key) ?? { description: txn.description, total: 0, months: new Set<string>(), rows: [] };
      group.total += txn.amount;
      group.months.add(txn.month);
      group.rows.push({ txn, docId: statement.docId, fileRef: statement.fileRef });
      groups.set(key, group);
    }
  }
  return [...groups.values()]
    .filter((group) => group.months.size >= settings.minimum_clustered_deposit_months)
    .map((group) => ({ description: group.description, total: group.total, months: group.months.size, monthSet: group.months, rows: group.rows }));
}

function dominantEmployer(w2s: W2Form[]): string {
  const totals = new Map<string, number>();
  for (const form of w2s) totals.set(form.employer, (totals.get(form.employer) ?? 0) + form.wages);
  return [...totals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** Hours that move more than the guideline percent, with a full year of history, use the average. Otherwise today's paystub formula stands. */
function resolveHourlyBase(
  stubs: Paystub[],
  w2s: W2Form[],
  latest: Paystub,
  rule: InvestorGuideline,
  settings: RuntimeSettings,
): { monthly: number; trace: string; review?: { code: string; text: string } } | null {
  const withHours = stubs.filter((stub) => typeof stub.hours === "number" && stub.hours > 0);
  if (withHours.length < 2 && !(latest.hoursYtd && latest.hours)) return null;
  const hours = withHours.map((stub) => stub.hours!);
  const low = Math.min(...(hours.length ? hours : [latest.hours!]));
  const high = Math.max(...(hours.length ? hours : [latest.hours!]));
  const swing = high <= 0 ? 0 : (high - low) / high;
  const limit = (rule.fixed_hours_variation_percent ?? 10) / 100;
  const sameEmployer = w2s.filter((form) => namesMatch(form.employer, latest.employer) || significantOverlap(form.employer, latest.employer));
  const elapsed = Math.max(1, Number(latest.payDate.slice(5, 7)) - 1 + Number(latest.payDate.slice(8, 10)) / 30);
  const ytdPace = latest.baseYtd ? latest.baseYtd / elapsed : null;
  const current = toMonthly(latest.base, latest.frequency, settings);
  const ytdGap = ytdPace && current > 0 ? Math.abs(ytdPace - current) / current : 0;
  if (swing <= limit && ytdGap <= limit) return null;
  const historyMonths = elapsed + sameEmployer.length * 12;
  const needed = rule.variable_income_min_months ?? 12;
  if (historyMonths < needed) {
    return {
      monthly: current,
      trace: `Hours run from ${low} to ${high}, and only ${historyMonths.toFixed(1)} months of history are on file. The current paystub formula is kept so a short history is not treated as zero.`,
      review: {
        code: "REVIEW_VARIABLE_BASE_SHORT_HISTORY",
        text: `Base pay from ${latest.employer} varies with the hours (${low} to ${high} per period) and the history is under ${needed} months. An underwriter may accept a prior job in the same line of work. The current paystub figure is still the one on the worksheet.`,
      },
    };
  }
  const prior = sameEmployer.reduce((sum, form) => sum + (form.medicareWages ?? form.wages), 0);
  const average = ((latest.baseYtd ?? 0) + prior) / historyMonths;
  const lastYear = [...sameEmployer].sort((a, b) => b.taxYear - a.taxYear)[0];
  const lastPace = lastYear ? (lastYear.medicareWages ?? lastYear.wages) / 12 : null;
  const declining = ytdPace !== null && lastPace !== null && ytdPace < lastPace;
  return {
    monthly: declining && ytdPace !== null ? ytdPace : average,
    trace: `Hourly, hours vary from ${low} to ${high}. Average of year-to-date and prior-year wages is ${usd2(average)} a month.${declining ? " This year is lower, so that pace is used." : " The trend is not lower, so the average is used."}`,
    ...(declining
      ? {
          review: {
            code: "REVIEW_DECLINING_VARIABLE_BASE",
            text: `Hourly pay at ${latest.employer} is running below last year. The lower figure, ${usd2(ytdPace ?? average)} a month, is on the worksheet for an underwriter to confirm.`,
          },
        }
      : {}),
  };
}

function seasonalDepositPattern(months: Set<string>, windowMonths: string[]): boolean {
  if (months.size < 2) return false;
  const sorted = [...months].sort();
  let consecutive = false;
  for (let index = 1; index < sorted.length; index += 1) {
    if (monthDistance(sorted[index - 1], sorted[index]) === 1) consecutive = true;
  }
  return consecutive && windowMonths.some((month) => !months.has(month));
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
        doc_id: statement.docId,
        file_ref: statement.fileRef,
        ...(statement.endingPlace
          ? { page: statement.endingPlace.page, box: statement.endingPlace.box, conf: statement.endingPlace.conf }
          : {}),
      });
    }
  }
  return lines;
}

/** A section title for a payment found on the statements, rather than the raw ledger line. */
function paymentTitle(raw: string): string {
  const titled = raw
    .toLowerCase()
    .replace(/\bpmt\b/g, "payment")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
  return /payment|loan/i.test(titled) ? titled : `${titled} payment`;
}

interface PaymentSighting {
  label: string;
  amount: number;
  docId: string;
  fileRef: string;
  page?: number;
  box?: number[];
  conf?: number;
}

interface DebtLine {
  label: string;
  amount: number;
  counted: boolean;
  /** A borrower tradeline, including a mortgage the refinance replaces. Statement rows attach here and are not counted twice. */
  matchable: boolean;
  creditor: string;
  months: Set<string>;
  sightings: PaymentSighting[];
}

function monthlyDebts(
  pkg: LoanPackage,
  statements: BankStatement[],
  settings: RuntimeSettings,
  sheet: UnderwritingWorksheet,
): { total: number; lines: DebtLine[] } {
  const borrowerIds = new Set(borrowers(pkg).map((applicant) => applicant.applicant_id));
  let total = 0;
  const refinance = /REFI/i.test(pkg.loan_terms.loan_purpose ?? "");
  const lines: DebtLine[] = [];
  for (const tradeline of pkg.credit_bureau_liabilities.tradelines) {
    const borrower = borrowerIds.has(tradeline.applicant_id);
    const replaced = refinance && /MORTGAGE/i.test(tradeline.account_type ?? "");
    if (!borrower) sheet.excluded_tradeline_ids.push(tradeline.tradeline_id);
    const counted = borrower && !replaced;
    if (counted) total += tradeline.monthly_payment;
    const kind = (tradeline.account_type ?? "").toLowerCase().replace(/_/g, " ");
    lines.push({
      label: !borrower
        ? `${tradeline.creditor}, not a borrower`
        : replaced
          ? `${tradeline.creditor} mortgage, replaced by the new housing payment`
          : `${tradeline.creditor}${kind ? ` ${kind}` : ""}, credit report`,
      amount: tradeline.monthly_payment,
      counted,
      matchable: borrower,
      creditor: tradeline.creditor,
      months: new Set<string>(),
      sightings: [],
    });
  }

  const groups = new Map<string, DebtLine>();
  for (const statement of statements) {
    for (const txn of statement.transactions) {
      if (txn.amount >= 0 || isPayrollDescription(txn.description)) continue;
      // With docintel labels, only loan-type payments can be debts (mortgage, auto, student loan, card).
      // Subscriptions, insurance and utilities are spending, not DTI obligations.
      if (txn.treatment && txn.treatment !== "debt_payment") continue;
      if (refinance && txn.category === "mortgage") continue;
      if (/WHOLE FOODS|ELECTRIC|UTILITY|GROCERY|RENT PAYMENT/i.test(txn.description)) continue;
      const amount = Math.abs(txn.amount);
      const known = lines.find(
        (line) =>
          line.matchable &&
          Math.abs(line.amount - amount) <= settings.recurring_amount_tolerance &&
          (significantOverlap(txn.description, line.creditor) || significantOverlap(line.creditor, txn.description)),
      );
      const sighting: PaymentSighting = {
        label: `${txn.date} ${txn.description}`.trim(),
        amount,
        docId: statement.docId,
        fileRef: statement.fileRef,
        ...(txn.provenance ? { page: txn.provenance.page, box: txn.provenance.box } : {}),
        ...(typeof txn.conf === "number" ? { conf: txn.conf } : {}),
      };
      if (known) {
        if (!known.months.has(txn.month)) {
          known.months.add(txn.month);
          known.sightings.push(sighting);
        }
        continue;
      }
      const key = (txn.payerKey || txn.description).toUpperCase();
      const group = groups.get(key) ?? {
        label: paymentTitle(txn.description || key),
        amount,
        counted: false,
        matchable: false,
        creditor: key,
        months: new Set<string>(),
        sightings: [],
      };
      if (Math.abs(group.amount - amount) <= settings.recurring_amount_tolerance) {
        if (!group.months.has(txn.month)) {
          group.months.add(txn.month);
          group.sightings.push(sighting);
        }
        groups.set(key, group);
      }
    }
  }
  const found: UndisclosedDebt[] = [];
  for (const group of groups.values()) {
    if (group.months.size >= settings.recurring_debt_min_months) {
      group.counted = true;
      found.push({ payee: group.creditor, monthly_amount: money(group.amount, settings.currency_decimal_places) });
      total += group.amount;
      lines.push(group);
    }
  }
  sheet.detected_undisclosed_debts = found;
  return { total, lines };
}

function conventionalDocHold(
  pkg: LoanPackage,
  rule: { required_paystub_days: number; required_w2_years: number; required_bank_statement_months: number },
  settings: RuntimeSettings,
  gathered: Gathered,
  depositWindow: StatementWindow | null,
): { reason: string; items: string[] } | null {
  const items: string[] = [];
  const tier1CoversPaystubs = settings.tier1_satisfies_paystub_days && gathered.hasTier1Income;
  const tier1CoversW2 = settings.tier1_satisfies_w2_years && gathered.hasTier1Income;
  // Rulebook 3.1 / Fannie Mae B3-3.2-01: the paystub must be dated no earlier than 30 days before the
  // initial application date. Packages without an application date fall back to the submission time.
  const applied = pkg.package_metadata.application_date ?? "";
  const submitted = applied || (pkg.package_metadata.submission_timestamp ?? "");
  const anchor = applied ? "the application date" : "submission";
  // A borrower who is only self-employed has no paystub or W-2; tax returns are checked instead.
  const allSelfEmployed = borrowers(pkg).every((applicant) => applicant.stated_employment_status === "SELF_EMPLOYED");

  if (rule.required_paystub_days > 0 && !tier1CoversPaystubs && !allSelfEmployed) {
    const fresh = [...gathered.paystubs, ...(gathered.payroll?.payDates ?? []).map((payDate) => ({ payDate }))].some((stub) =>
      submitted ? Math.abs(daysBetween(submitted, stub.payDate)) <= rule.required_paystub_days : gathered.paystubs.length > 0,
    );
    if (!fresh) items.push(`A paystub dated within ${rule.required_paystub_days} days of ${anchor} is required.`);
    const latest = [...gathered.paystubs].sort((a, b) => a.payDate.localeCompare(b.payDate)).at(-1);
    if (latest && latest.hasYtd === false) items.push("The most recent paystub must show year-to-date earnings (Fannie Mae B3-3.2-01).");
  }

  if (rule.required_w2_years > 0 && !tier1CoversW2 && !allSelfEmployed) {
    const years = new Set<number>([...gathered.w2s.map((form) => form.taxYear), ...(gathered.payroll?.w2Years ?? [])]);
    if (years.size < rule.required_w2_years) {
      items.push(`${rule.required_w2_years} tax years of W-2s are required and ${years.size} were found.`);
    }
  }

  const assetDaysCovered =
    gathered.hasTier1Assets && gathered.tier1Asset.daysRequested >= rule.required_bank_statement_months * 30;
  if (rule.required_bank_statement_months > 0 && !assetDaysCovered && !altStyle(rule)) {
    const hold = statementWindowHold(pickDepositAccount(gathered.statements), depositWindow, rule.required_bank_statement_months, "this product");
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
