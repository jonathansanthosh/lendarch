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

export const CASE_SETS = [
  { id: "official", dir: "loan_packages", truth: "expected_outcomes.json", label: "Official" },
  { id: "extended", dir: "loan_packages_extended", truth: "extended_outcomes.json", label: "Extended" },
  { id: "lendarch", dir: "loan_packages_lendarch", truth: "lendarch_outcomes.json", label: "Sample loans" },
] as const;

export type CaseSetId = (typeof CASE_SETS)[number]["id"];

export function caseSet(id: string) {
  return CASE_SETS.find((set) => set.id === id) ?? null;
}

export function caseFiles(setId: CaseSetId): string[] {
  const set = caseSet(setId);
  if (!set) return [];
  const dir = fromRoot(set.dir);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
}

export function officialFiles(): string[] {
  return caseFiles("official");
}

const expectedCache = new Map<CaseSetId, Record<string, ExpectedOutcome>>();

export function loadExpected(setId: CaseSetId = "official"): Record<string, ExpectedOutcome> {
  const cached = expectedCache.get(setId);
  if (cached) return cached;
  const set = caseSet(setId);
  if (!set) return {};
  const parsed = JSON.parse(fs.readFileSync(fromRoot("ground_truth", set.truth), "utf8")) as Record<string, ExpectedOutcome>;
  expectedCache.set(setId, parsed);
  return parsed;
}

export function locateCase(file: string, setId?: string): { set: CaseSetId; file: string } {
  const safe = path.basename(file);
  if (setId) {
    const set = caseSet(setId);
    if (set && fs.existsSync(path.join(fromRoot(set.dir), safe))) return { set: set.id, file: safe };
  }
  for (const set of CASE_SETS) {
    if (fs.existsSync(path.join(fromRoot(set.dir), safe))) return { set: set.id, file: safe };
  }
  throw new Error(`Case ${safe} was not found.`);
}

export async function runSuiteCase(setId: CaseSetId, file: string, progress?: CaseProgress): Promise<{ result: SuiteCaseResult; loan_package: LoanPackage }> {
  const set = caseSet(setId);
  const safe = path.basename(file);
  if (!set) throw new Error(`Case set ${setId} was not found.`);
  const full = path.join(fromRoot(set.dir), safe);
  if (!fs.existsSync(full)) throw new Error(`Case ${safe} was not found in ${set.label}.`);
  const pkg = JSON.parse(fs.readFileSync(full, "utf8")) as LoanPackage;
  const caseId = safe.replace(/\.json$/, "");
  progress?.begin?.(pkg);
  const worksheet = await underwrite(pkg, `suite:${setId}:${caseId}`, progress);
  const mismatches = [
    ...validateWorksheet(worksheet).map((error) => `schema ${error}`),
    ...compareWorksheet(worksheet, loadExpected(setId)[caseId] ?? {}),
  ];
  const result: SuiteCaseResult = { case_id: caseId, set: setId, file: safe, passed: mismatches.length === 0, mismatches, worksheet };
  writeRecord("runs", worksheet.worksheet_id, { ...worksheet, case_id: caseId, passed: result.passed, mismatches });
  const previous = lastSuite();
  const others = (previous?.results ?? []).filter((item) => item.set !== setId || item.case_id !== caseId);
  const results = [...others, result].sort((a, b) => (a.set ?? "").localeCompare(b.set ?? "") || a.file.localeCompare(b.file));
  writeSuite(results);
  return { result, loan_package: pkg };
}

export async function runOfficialCase(file: string, progress?: CaseProgress): Promise<{ result: SuiteCaseResult; loan_package: LoanPackage }> {
  return runSuiteCase("official", file, progress);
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
    const result: SuiteCaseResult = { case_id: caseId, set: "official", file, passed: mismatches.length === 0, mismatches, worksheet };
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
