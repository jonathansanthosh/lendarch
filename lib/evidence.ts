import fs from "fs";
import { extractPdfLines } from "./pdf-text";

export interface BankTransaction {
  date: string;
  month: string;
  description: string;
  amount: number;
  /** Row label from docintel (payroll, transfer_in, p2p_in, ...). */
  category?: string;
  /** How underwriting may treat the row (income_candidate, excluded_p2p, ...). */
  treatment?: string;
  /** Payer with IDs removed, used to group deposits from one source. */
  payerKey?: string;
  /** Page and box [x0, top, x1, bottom] in PDF points where the row is printed. */
  provenance?: { page: number; box: number[] };
  /** Field confidence 0 to 100 (100 for the text layer, the OCR word confidence for a scan). */
  conf?: number;
}

/** Where a form figure is printed, and the reader's confidence in it (0 to 100). */
export interface FigurePlace {
  page: number;
  box: number[];
  conf?: number;
}

export interface BankStatement {
  docId: string;
  fileRef: string;
  holder: string;
  account: string;
  subtype: "checking" | "savings" | "other";
  periodLabel: string;
  month: string;
  beginning: number;
  credits: number;
  debits: number;
  ending: number;
  transactions: BankTransaction[];
  pageCount: number;
  /** docintel integrity status: consistent | tamper_suspected | misread | repaired_needs_review | incomplete */
  integrity?: string;
  checks?: { check: string; rule: string; expected: string; computed: string; passed: boolean }[];
  periodStart?: string;
  periodEnd?: string;
  endingPlace?: FigurePlace;
}

export interface Paystub {
  docId: string;
  fileRef: string;
  employee: string;
  employer: string;
  payDate: string;
  frequency: string;
  base: number;
  overtime: number;
  bonus: number;
  gross: number;
  net: number;
  oneTime: boolean;
  /** Year-to-date amounts printed on the stub (Fannie Mae B3-3.2-01 requires YTD earnings). */
  hasYtd?: boolean;
  baseYtd?: number;
  overtimeYtd?: number;
  bonusYtd?: number;
  commission?: number;
  commissionYtd?: number;
  grossYtd?: number;
  /** Pay period printed on the stub, first and last day. */
  period?: [string, string];
  /** Hours and rate when the stub prints them. Absent on a salary stub. */
  hours?: number;
  rate?: number;
  hoursYtd?: number;
  places?: Record<string, FigurePlace>;
}

export interface W2Form {
  docId: string;
  fileRef: string;
  taxYear: number;
  ein: string;
  employer: string;
  employee: string;
  wages: number;
  memo: string;
  /** Variable pay broken out in box 14, e.g. { overtime: 7200 }. */
  variable?: Record<string, number>;
  /** Box 5 Medicare wages, when printed. Retirement contributions do not reduce it. */
  medicareWages?: number;
  places?: Record<string, FigurePlace>;
}

export function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function shiftMonth(key: string, delta: number): string {
  const [yearText, monthText] = key.split("-");
  const date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1 + delta, 1));
  return monthKey(date.getUTCFullYear(), date.getUTCMonth() + 1);
}

export function formatMonth(key: string): string {
  const [yearText, monthText] = key.split("-");
  const name = new Date(Date.UTC(Number(yearText), Number(monthText) - 1, 1)).toLocaleString("en-US", {
    month: "long",
    timeZone: "UTC",
  });
  return `${name} ${yearText}`;
}

export function readPdf(filePath: string): { lines: string[]; text: string; pageCount: number } {
  const buffer = fs.readFileSync(filePath);
  const { lines, pageCount } = extractPdfLines(buffer);
  return { lines, text: lines.join("\n"), pageCount };
}

export function num(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value.replace(/[$,]/g, ""));
  return 0;
}
