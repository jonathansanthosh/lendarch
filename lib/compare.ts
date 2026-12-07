import type { ExpectedOutcome, UnderwritingWorksheet } from "./types";

function close(actual: number | null, expected: number): boolean {
  if (actual === null || Number.isNaN(actual)) return false;
  return Math.abs(actual - expected) <= 0.02;
}

function norm(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function compareWorksheet(worksheet: UnderwritingWorksheet, expected: ExpectedOutcome): string[] {
  const mismatches: string[] = [];
  const check = (name: string, ok: boolean, detail: string) => {
    if (!ok) mismatches.push(`${name}: ${detail}`);
  };

  if (expected.outcome) check("outcome", worksheet.outcome === expected.outcome, `expected ${expected.outcome}, got ${worksheet.outcome}`);
  if (expected.reason_code) {
    check("reason_code", worksheet.reason_code === expected.reason_code, `expected ${expected.reason_code}, got ${worksheet.reason_code}`);
  }
  if (expected.secondary_flags) {
    check(
      "secondary_flags",
      JSON.stringify(worksheet.secondary_flags) === JSON.stringify(expected.secondary_flags),
      `expected ${expected.secondary_flags.join(", ")}`,
    );
  }
  if (expected.gse_relief_eligible !== undefined) {
    check("gse_relief_eligible", worksheet.gse_relief_eligible === expected.gse_relief_eligible, `expected ${expected.gse_relief_eligible}`);
  }
  if (expected.audit_copy_token) {
    check("audit_copy_token", worksheet.audit_copy_token === expected.audit_copy_token, `expected ${expected.audit_copy_token}`);
  }
  const numbers: [keyof ExpectedOutcome, keyof UnderwritingWorksheet][] = [
    ["gross_monthly_qualifying_income", "gross_monthly_qualifying_income"],
    ["normalized_gross_monthly_income", "normalized_gross_monthly_income"],
    ["stated_income_rejected", "stated_income_rejected"],
    ["verified_liquid_assets", "verified_liquid_assets"],
    ["required_cash_to_close", "required_cash_to_close"],
    ["asset_shortfall_amount", "asset_shortfall_amount"],
    ["dti_percent", "dti_percent"],
  ];
  for (const [expectedKey, actualKey] of numbers) {
    const target = expected[expectedKey];
    if (typeof target !== "number") continue;
    const actual = worksheet[actualKey];
    check(expectedKey, close(typeof actual === "number" ? actual : null, target), `expected ${target}, got ${String(actual)}`);
  }
  if (expected.excluded_tradeline_ids) {
    check(
      "excluded_tradeline_ids",
      JSON.stringify([...worksheet.excluded_tradeline_ids].sort()) === JSON.stringify([...expected.excluded_tradeline_ids].sort()),
      `expected ${expected.excluded_tradeline_ids.join(", ")}`,
    );
  }
  if (expected.excluded_income_reason) {
    check(
      "excluded_income_reason",
      norm(worksheet.excluded_income_reason ?? "") === norm(expected.excluded_income_reason),
      `expected ${expected.excluded_income_reason}`,
    );
  }
  if (expected.detected_undisclosed_debts) {
    for (const debt of expected.detected_undisclosed_debts) {
      const found = worksheet.detected_undisclosed_debts.find((item) => norm(item.payee) === norm(debt.payee));
      check(
        `debt ${debt.payee}`,
        Boolean(found) && close(found?.monthly_amount ?? null, debt.monthly_amount),
        `expected ${debt.monthly_amount}`,
      );
    }
  }
  if (expected.missing_or_illegible_items?.length) {
    check(
      "missing_or_illegible_items",
      worksheet.missing_or_illegible_items.length > 0,
      "expected a missing-document list and got none",
    );
  }
  if (expected.duplicate_notes?.length) {
    const actual = worksheet.duplicate_notes ?? [];
    check(
      "duplicate_notes",
      expected.duplicate_notes.every((note) => actual.some((item) => norm(item) === norm(note))),
      `expected ${expected.duplicate_notes.join(" | ")}, got ${actual.join(" | ") || "none"}`,
    );
  }
  return mismatches;
}
