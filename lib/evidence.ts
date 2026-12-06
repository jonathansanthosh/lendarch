import fs from "fs";
import { extractPdfLines } from "./pdf-text";
import { parseMoney } from "./money";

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

export interface ParsedTaxYear {
  taxYear: number;
  scheduleC: number;
}

const MONTH_INDEX: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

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

function absMoney(raw: string): number {
  return Math.abs(parseMoney(raw));
}

export function readPdf(filePath: string): { lines: string[]; text: string; pageCount: number } {
  const buffer = fs.readFileSync(filePath);
  const { lines, pageCount } = extractPdfLines(buffer);
  return { lines, text: lines.join("\n"), pageCount };
}

export function parseBankStatement(docId: string, fileRef: string, text: string, pageCount: number): BankStatement | null {
  if (!/STATEMENT/i.test(text) || !/Beginning Balance/i.test(text)) return null;
  const holder = text.match(/Account Holder:\s*(.+)/)?.[1]?.trim() ?? "";
  const account = text.match(/Account:\s*(\S+)/)?.[1]?.trim() ?? "";
  const periodLabel = text.match(/Statement Period:\s*(.+)/)?.[1]?.trim() ?? "";
  const beginning = text.match(/Beginning Balance:\s*\$?([\d,]+\.\d{2})/);
  const credits = text.match(/Total Credits:\s*\+?\$?([\d,]+\.\d{2})/);
  const debits = text.match(/Total Debits:\s*-?\$?([\d,]+\.\d{2})/);
  const ending = text.match(/Ending Balance:\s*\$?([\d,]+\.\d{2})/);
  if (!beginning || !credits || !debits || !ending) return null;

  const endMatch = periodLabel.match(/([A-Za-z]+)\s+\d{1,2},\s*(\d{4})\s*$/);
  let month = "";
  if (endMatch) {
    const index = MONTH_INDEX[endMatch[1].toLowerCase()];
    if (index) month = monthKey(Number(endMatch[2]), index);
  }

  const header = text.split("Beginning Balance")[0] ?? text;
  let subtype: BankStatement["subtype"] = "other";
  if (/SAVINGS/i.test(header)) subtype = "savings";
  else if (/CHECKING/i.test(header)) subtype = "checking";

  const transactions: BankTransaction[] = [];
  const row = /(\d{4}-\d{2}-\d{2})\n([^\n]+)\n([+-]?\$[\d,]+\.\d{2})/g;
  let found: RegExpExecArray | null;
  while ((found = row.exec(text))) {
    const signed = found[3].startsWith("-") ? -absMoney(found[3]) : absMoney(found[3]);
    transactions.push({
      date: found[1],
      month: found[1].slice(0, 7),
      description: found[2].trim(),
      amount: signed,
    });
  }

  return {
    docId,
    fileRef,
    holder,
    account,
    subtype,
    periodLabel,
    month,
    beginning: absMoney(beginning[1]),
    credits: absMoney(credits[1]),
    debits: absMoney(debits[1]),
    ending: absMoney(ending[1]),
    transactions,
    pageCount,
  };
}

export function parsePaystub(docId: string, fileRef: string, text: string): Paystub | null {
  if (!/EARNINGS STATEMENT/i.test(text) && !/NET PAY/i.test(text)) return null;
  const base = text.match(/Regular Base Pay\n\$?([\d,]+\.\d{2})/);
  const gross = text.match(/GROSS PAY\n\$?([\d,]+\.\d{2})/);
  const net = text.match(/NET PAY[^\n]*\n\$?([\d,]+\.\d{2})/);
  if (!base || !gross || !net) return null;
  const overtime = text.match(/Overtime Earnings\n\$?([\d,]+\.\d{2})/);
  const bonus = text.match(/Bonus\n\$?([\d,]+\.\d{2})/);
  const employer = text.split("—")[0]?.split("–")[0]?.trim() ?? "";
  return {
    docId,
    fileRef,
    employee: text.match(/Employee:\s*(.+)/)?.[1]?.trim() ?? "",
    employer: employer.replace(/\s+EIN:.*$/, "").trim(),
    payDate: text.match(/Pay Date:\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? "",
    frequency: (text.match(/Pay Frequency:\s*([A-Z]+)/)?.[1] ?? "MONTHLY").toUpperCase(),
    base: absMoney(base[1]),
    overtime: overtime ? absMoney(overtime[1]) : 0,
    bonus: bonus ? absMoney(bonus[1]) : 0,
    gross: absMoney(gross[1]),
    net: absMoney(net[1]),
    oneTime: /one-time|discretionary|spot bonus/i.test(text),
  };
}

export function parseW2(docId: string, fileRef: string, text: string): W2Form | null {
  if (!/Form W-2/i.test(text)) return null;
  const year = text.match(/Tax Year\s*(\d{4})/);
  const einAndWages = text.match(/(\d{2}-\d{7})\n\$?([\d,]+\.\d{2})/);
  const employer = text.match(/2 Federal income tax withheld\n([^\n]+)/);
  const employee = text.match(/5 Medicare wages and tips\n([^\n]+)/);
  if (!year || !einAndWages || !employer || !employee) return null;
  return {
    docId,
    fileRef,
    taxYear: Number(year[1]),
    ein: einAndWages[1],
    employer: employer[1].trim(),
    employee: employee[1].trim(),
    wages: absMoney(einAndWages[2]),
    memo: text.match(/Box 14[^\n]*/)?.[0] ?? "",
  };
}

export function parseTaxPdf(text: string): ParsedTaxYear | null {
  if (!/TAX RETURN TRANSCRIPT/i.test(text)) return null;
  const year = text.match(/Tax Period Ending:\s*[A-Za-z.]+\s*\d{1,2},\s*(\d{4})/);
  const scheduleC = text.match(/SCHEDULE C NET\):\s*\$?([\d,]+\.\d{2})/);
  if (!year || !scheduleC) return null;
  return { taxYear: Number(year[1]), scheduleC: absMoney(scheduleC[1]) };
}

export function num(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value.replace(/[$,]/g, ""));
  return 0;
}
