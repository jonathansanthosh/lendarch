import fs from "fs";
import { extractPdfLines } from "./pdf-text";

export interface BankTransaction {
  date: string;
  month: string;
  description: string;
  amount: number;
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
