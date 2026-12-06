import fs from "fs";
import path from "path";
import { compareWorksheet } from "./compare";
import { underwrite, type UnderwriteProgress } from "./engine";
import { fromRoot } from "./paths";
import { writeRecord } from "./store";
import type { ExpectedOutcome, LoanPackage, SuiteCaseResult } from "./types";

export interface CaseProgress extends UnderwriteProgress {
  begin?: (pkg: LoanPackage) => void;
}
import { validateWorksheet } from "./validate";

export function officialFiles(): string[] {
  return fs
    .readdirSync(fromRoot("loan_packages"))
    .filter((name) => name.endsWith(".json"))
    .sort();
}

export function loadExpected(): Record<string, ExpectedOutcome> {
  return JSON.parse(fs.readFileSync(fromRoot("ground_truth", "expected_outcomes.json"), "utf8")) as Record<string, ExpectedOutcome>;
}

export async function runOfficialCase(file: string, progress?: CaseProgress): Promise<{ result: SuiteCaseResult; loan_package: LoanPackage }> {
  const safe = path.basename(file);
  const full = path.join(fromRoot("loan_packages"), safe);
  if (!fs.existsSync(full)) throw new Error(`Official case ${safe} was not found.`);
  const pkg = JSON.parse(fs.readFileSync(full, "utf8")) as LoanPackage;
  const caseId = safe.replace(/\.json$/, "");
  progress?.begin?.(pkg);
  const worksheet = await underwrite(pkg, `suite:${caseId}`, progress);
  const mismatches = [
    ...validateWorksheet(worksheet).map((error) => `schema ${error}`),
    ...compareWorksheet(worksheet, loadExpected()[caseId] ?? {}),
  ];
  const result: SuiteCaseResult = { case_id: caseId, file: safe, passed: mismatches.length === 0, mismatches, worksheet };
  writeRecord("runs", worksheet.worksheet_id, { ...worksheet, case_id: caseId, passed: result.passed, mismatches });
  const previous = lastSuite();
  const others = (previous?.results ?? []).filter((item) => item.case_id !== caseId);
  const results = [...others, result].sort((a, b) => a.file.localeCompare(b.file));
  writeSuite(results);
  return { result, loan_package: pkg };
}

export async function runOfficialSuite(): Promise<SuiteCaseResult[]> {
  const expected = loadExpected();
  const results: SuiteCaseResult[] = [];
  for (const file of officialFiles()) {
    const pkg = JSON.parse(fs.readFileSync(path.join(fromRoot("loan_packages"), file), "utf8")) as LoanPackage;
    const caseId = file.replace(/\.json$/, "");
    const worksheet = await underwrite(pkg, `suite:${caseId}`);
    const mismatches = [
      ...validateWorksheet(worksheet).map((error) => `schema ${error}`),
      ...compareWorksheet(worksheet, expected[caseId] ?? {}),
    ];
    const result: SuiteCaseResult = { case_id: caseId, file, passed: mismatches.length === 0, mismatches, worksheet };
    results.push(result);
    writeRecord("runs", worksheet.worksheet_id, { ...worksheet, case_id: caseId, passed: result.passed, mismatches });
  }
  writeSuite(results);
  return results;
}

function writeSuite(results: SuiteCaseResult[]) {
  fs.mkdirSync(fromRoot("data"), { recursive: true });
  fs.writeFileSync(fromRoot("data", "suite-last.json"), JSON.stringify({ ran_at: new Date().toISOString(), results }, null, 2));
}

export function lastSuite(): { ran_at: string; results: SuiteCaseResult[] } | null {
  const file = fromRoot("data", "suite-last.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as { ran_at: string; results: SuiteCaseResult[] };
}
