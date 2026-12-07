/**
 * Views built from figures the engine already gathered.
 * They explain the file. They do not replace the income math.
 */
import type { BankStatement, BankTransaction, Paystub, W2Form } from "./evidence";
import type { DepositRow, DepositStatus, DepositsPanel, IncomeComparisonRow } from "./types";

const monthOf = (iso: string) => iso.slice(0, 7);

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export interface CheckPattern {
  description: string;
  cadenceDays: number;
  median: number;
  count: number;
  months: number;
  monthly: number;
  rows: { date: string; amount: number; docId: string; fileRef: string; page?: number; box?: number[] }[];
}

/** Credits that look like pay by check: same rough amount, repeating about every pay period. A single check is never pay. */
export function probablePayrollChecks(statements: BankStatement[], variationPercent: number): CheckPattern[] {
  const credits: { txn: BankTransaction; docId: string; fileRef: string }[] = [];
  for (const statement of statements) {
    for (const txn of statement.transactions) {
      if (txn.amount <= 0) continue;
      const kind = `${txn.category ?? ""} ${txn.description}`.toUpperCase();
      if (!/MOBILE|REMOTE DEPOSIT|BRANCH|\bDEPOSIT\b|\bCHECK\b/.test(kind)) continue;
      if (/PAYROLL|DIRECT DEP|ACH DEPOSIT|ZELLE|VENMO|TRANSFER|REFUND/.test(kind)) continue;
      credits.push({ txn, docId: statement.docId, fileRef: statement.fileRef });
    }
  }
  credits.sort((a, b) => a.txn.date.localeCompare(b.txn.date));
  const used = new Set<number>();
  const patterns: CheckPattern[] = [];
  for (let i = 0; i < credits.length; i += 1) {
    if (used.has(i)) continue;
    const group = [i];
    for (let j = i + 1; j < credits.length; j += 1) {
      if (used.has(j)) continue;
      const anchor = credits[group[group.length - 1]].txn.amount;
      const amount = credits[j].txn.amount;
      if (Math.abs(amount - anchor) / Math.max(anchor, 1) > variationPercent / 100) continue;
      group.push(j);
    }
    if (group.length < 4) continue;
    const dates = group.map((index) => credits[index].txn.date).sort();
    const gaps: number[] = [];
    for (let k = 1; k < dates.length; k += 1) {
      const days = Math.round((Date.parse(dates[k]) - Date.parse(dates[k - 1])) / 86400000);
      gaps.push(days);
    }
    const cadence = [7, 14, 15, 30].find((target) => gaps.length && gaps.every((gap) => Math.abs(gap - target) <= 3));
    const months = new Set(dates.map(monthOf));
    if (!cadence || months.size < 2) continue;
    for (const index of group) used.add(index);
    const amounts = group.map((index) => credits[index].txn.amount).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)];
    const total = amounts.reduce((sum, value) => sum + value, 0);
    patterns.push({
      description: credits[group[0]].txn.description,
      cadenceDays: cadence,
      median,
      count: group.length,
      months: months.size,
      monthly: total / months.size,
      rows: group.map((index) => ({
        date: credits[index].txn.date,
        amount: credits[index].txn.amount,
        docId: credits[index].docId,
        fileRef: credits[index].fileRef,
        page: credits[index].txn.provenance?.page,
        box: credits[index].txn.provenance?.box,
      })),
    });
  }
  return patterns;
}

function matchesPaystub(amount: number, stubs: Paystub[], tolerance: number): boolean {
  return stubs.some((stub) => Math.abs(stub.net - amount) <= tolerance);
}

function matchingTransfer(txn: BankTransaction, statements: BankStatement[]): boolean {
  const start = txn.date;
  const end = addDays(start, 1);
  return statements.some((statement) =>
    statement.transactions.some(
      (other) => other.amount < 0 && Math.abs(Math.abs(other.amount) - txn.amount) < 0.02 && other.date >= start && other.date <= end && other !== txn,
    ),
  );
}

export function buildDepositsPanel(
  statements: BankStatement[],
  stubs: Paystub[],
  tolerance: number,
  threshold: number,
  checks: CheckPattern[],
  droppedOverlap: number,
): DepositsPanel {
  const rows: DepositRow[] = [];
  for (const statement of statements) {
    for (const txn of statement.transactions) {
      if (txn.amount <= 0) continue;
      const check = checks.some((pattern) => pattern.rows.some((row) => row.date === txn.date && Math.abs(row.amount - txn.amount) < 0.02 && row.docId === statement.docId));
      let status: DepositStatus = "unexplained";
      let note: string | undefined;
      const category = txn.category ?? "";
      if (category === "payroll" || txn.treatment === "income_candidate") {
        status = matchesPaystub(txn.amount, stubs, tolerance) ? "payroll_matched" : "payroll";
      } else if (check) {
        status = "payroll";
        note = "Probable pay by check. It is listed here and is not added to income unless an underwriter counts it.";
      } else if (category === "transfer_in" || txn.treatment === "excluded_internal_transfer") {
        if (matchingTransfer(txn, statements)) status = "transfer_own";
        else {
          status = "unexplained";
          note = "Described as a transfer, and the other account's statement was not provided.";
        }
      } else if (category === "p2p_in" || txn.treatment === "excluded_p2p") status = "p2p";
      else if (category === "refund" || category === "tax_refund" || txn.treatment === "excluded_refund") status = "refund";
      else if (category === "loan_proceeds" || txn.treatment === "excluded_loan_proceeds") status = "loan_proceeds";
      else if (category === "unemployment") {
        status = "other_income";
        note = "Unemployment seen on a statement is not counted. Tax returns or 1099-G forms are required.";
      }
      rows.push({
        date: txn.date,
        account: statement.account,
        description: txn.description,
        amount: txn.amount,
        status,
        ...(note ? { note } : {}),
        above_threshold: status === "unexplained" && threshold > 0 && txn.amount > threshold,
        doc_id: statement.docId,
        file_ref: statement.fileRef,
        page: txn.provenance?.page,
        box: txn.provenance?.box,
      });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.account.localeCompare(b.account));
  const totals: DepositsPanel["totals"] = {};
  for (const row of rows) {
    const bucket = totals[row.status] ?? { count: 0, amount: 0 };
    bucket.count += 1;
    bucket.amount += row.amount;
    totals[row.status] = bucket;
  }
  return { rows, totals, threshold, dropped_overlap: droppedOverlap };
}

function row(
  employer: string,
  source: string,
  monthly: number,
  compared: number,
  tolerance: number,
  canDisagree: boolean,
  note: string,
  link?: IncomeComparisonRow["link"],
): IncomeComparisonRow {
  const difference = monthly - compared;
  const differencePercent = compared > 0 ? (difference / compared) * 100 : null;
  const disagrees = canDisagree && differencePercent !== null && Math.abs(differencePercent) > tolerance;
  return {
    employer,
    source,
    monthly,
    compared_with: "Qualifying income for this employer",
    compared_amount: compared,
    difference,
    difference_percent: differencePercent === null ? null : Math.round(differencePercent * 100) / 100,
    can_disagree: canDisagree,
    disagrees,
    note,
    ...(link ? { link } : {}),
  };
}

/** Each income source next to the figure the engine used. Prior-year documents are shown and do not, by themselves, open a review. */
export function buildIncomeComparison(input: {
  employer: string;
  qualifyingMonthly: number;
  tolerancePercent: number;
  paystub?: Paystub;
  paystubMonthly?: number;
  ytdMonthly?: number | null;
  w2s: W2Form[];
  transcripts: { taxYear: number; wages: number; fileRef: string }[];
  feedMonthly?: number | null;
  depositMonthly?: number | null;
}): IncomeComparisonRow[] {
  const employer = input.employer || "Employer";
  const used = input.qualifyingMonthly;
  const tolerance = input.tolerancePercent;
  const out: IncomeComparisonRow[] = [];
  if (input.paystub && input.paystubMonthly !== undefined) {
    out.push(
      row(
        employer,
        "Paystub base, annualized",
        input.paystubMonthly,
        used,
        tolerance,
        true,
        "Current base pay converted to a month. This is the figure the engine starts from when a paystub is on file.",
        { file_ref: input.paystub.fileRef, page: input.paystub.places?.base?.page, box: input.paystub.places?.base?.box },
      ),
    );
  }
  if (input.ytdMonthly) {
    out.push(
      row(
        employer,
        "Paystub year-to-date, projected",
        input.ytdMonthly,
        used,
        tolerance,
        false,
        "Year-to-date base divided by the months elapsed. A raise, unpaid leave, or a late start explains a gap. The year-to-date consistency check is what sends a shortfall to review.",
        input.paystub ? { file_ref: input.paystub.fileRef, page: input.paystub.places?.base_ytd?.page, box: input.paystub.places?.base_ytd?.box } : undefined,
      ),
    );
  }
  for (const form of input.w2s) {
    out.push(
      row(
        employer,
        `${form.taxYear} W-2`,
        form.wages / 12,
        used,
        tolerance,
        false,
        "A prior year, shown next to this year's income. A raise or overtime makes these differ. It is not treated as a disagreement by itself.",
        { file_ref: form.fileRef, page: form.places?.wages?.page, box: form.places?.wages?.box },
      ),
    );
  }
  for (const transcript of input.transcripts) {
    if (transcript.wages <= 0) continue;
    out.push(
      row(
        employer,
        `${transcript.taxYear} IRS transcript`,
        transcript.wages / 12,
        used,
        tolerance,
        false,
        "Wages the IRS transcript reports for that year. The W-2 cross-check is what flags a mismatch.",
        { file_ref: transcript.fileRef },
      ),
    );
  }
  if (input.feedMonthly) {
    out.push(row(employer, "Payroll feed", input.feedMonthly, used, tolerance, true, "The digital payroll feed, compared with the income used."));
  }
  if (input.depositMonthly) {
    out.push(
      row(
        employer,
        "Payroll deposits, as take-home pay",
        input.depositMonthly,
        used,
        tolerance,
        false,
        "Deposits are net pay. They are never compared with gross income, and gross is never inferred from them.",
      ),
    );
  }
  return out;
}
