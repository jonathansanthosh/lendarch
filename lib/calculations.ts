/**
 * calculations[]: one record per calculated number, built by the same code that does the math.
 *
 * Each record carries the formula in words ("base x 26 / 12") and with the figures filled in
 * ("$2,600.00 x 26 / 12 = $5,633.33"), its inputs (a printed figure with its page and box, or another
 * calculation by id), and the rule behind it from config/rule_register.json.
 *
 * In development (NODE_ENV is not "production") verifyCalculations() re-evaluates every
 * formula_with_values and throws if the left side does not give the right side. It only reads the
 * text; it never feeds a number back into the decision.
 */
import fs from "fs";
import { fromRoot } from "./paths";
import type { CalcInput, CalcSource, Calculation } from "./types";

let register: Map<string, string> | null = null;

/** rule_id -> official_source, from config/rule_register.json. */
export function ruleSource(ruleId: string | null): string | null {
  if (!ruleId) return null;
  if (!register) {
    register = new Map();
    try {
      const book = JSON.parse(fs.readFileSync(fromRoot("config", "rule_register.json"), "utf8")) as { rules?: { rule_id: string; official_source?: string }[] };
      for (const rule of book.rules ?? []) register.set(rule.rule_id, rule.official_source ?? "");
    } catch {
      // Without the register the records still carry their rule_id.
    }
  }
  return register.get(ruleId) || null;
}

export const usdText = (value: number, places = 2) =>
  `${value < 0 ? "-" : ""}$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: places, maximumFractionDigits: places })}`;

const round = (value: number, places: number) => Math.round((value + Number.EPSILON) * 10 ** places) / 10 ** places;

export class CalcBook {
  readonly records: Calculation[] = [];
  private count = 0;

  /**
   * Add a record. `parts` is the formula with values on the left of "=" (already formatted);
   * the right side is the value, formatted as money unless `unit` says otherwise.
   */
  add(rec: {
    id?: string;
    label: string;
    value: number;
    formula: string;
    left: string;
    inputs: CalcInput[];
    rule_id?: string | null;
    result_status?: string;
    unit?: "usd" | "percent";
    places?: number;
  }): Calculation {
    const places = rec.places ?? 2;
    const shown = rec.unit === "percent" ? `${round(rec.value, places).toFixed(places)}%` : usdText(round(rec.value, places), places);
    this.count += 1;
    const record: Calculation = {
      id: rec.id ?? `C${String(this.count).padStart(2, "0")}`,
      label: rec.label,
      value: round(rec.value, places),
      formula: rec.formula,
      formula_with_values: `${rec.left} = ${shown}`,
      inputs: rec.inputs.map((input) => ({ ...input, value: round(input.value, 4) }) as CalcInput),
      rule_id: rec.rule_id ?? null,
      rule_source_url: ruleSource(rec.rule_id ?? null),
      result_status: rec.result_status ?? "CALCULATED",
    };
    this.records.push(record);
    return record;
  }

  /** Mark every record that depends, directly or through another record, on an uncertain figure. */
  finish(): Calculation[] {
    const byId = new Map(this.records.map((r) => [r.id, r]));
    const seen = new Map<string, boolean>();
    const walk = (id: string, depth = 0): boolean => {
      if (seen.has(id)) return seen.get(id)!;
      const rec = byId.get(id);
      if (!rec || depth > 20) return false;
      const flag = rec.inputs.some((input) => (input.calc_id ? walk(input.calc_id, depth + 1) : Boolean(input.source?.uncertain)));
      seen.set(id, flag);
      return flag;
    };
    for (const rec of this.records) {
      if (walk(rec.id)) rec.depends_on_uncertain = true;
    }
    if (process.env.NODE_ENV !== "production") verifyCalculations(this.records);
    return this.records;
  }
}

/** A printed figure as a calculation input. */
export function printed(label: string, value: number, source?: CalcSource): CalcInput {
  return source ? { label, value, source } : { label, value };
}

/** Another calculation as an input. */
export function fromCalc(rec: Calculation): CalcInput {
  return { label: rec.label, value: rec.value, calc_id: rec.id };
}

/* ---------- the dev-only check ---------- */

/** Evaluate "($1,200.00 + $300.00) / 24 x 100", with max() and min(). Throws on anything else. */
export function evaluate(text: string): number {
  const tokens = text
    .replace(/\$(-?[\d,]+(?:\.\d+)?)/g, (_, n: string) => ` ${n.replace(/,/g, "")} `)
    .replace(/−/g, "-")
    .replace(/%/g, " ")
    .match(/\d+(?:\.\d+)?|max|min|[()+\-x*/,]/g);
  if (!tokens) throw new Error(`nothing to evaluate in "${text}"`);
  let i = 0;
  const peek = () => tokens[i];
  const take = (t?: string) => {
    const tok = tokens[i++];
    if (t && tok !== t) throw new Error(`expected ${t} in "${text}"`);
    return tok;
  };
  const primary = (): number => {
    const tok = peek();
    if (tok === "(") {
      take("(");
      const v = sum();
      take(")");
      return v;
    }
    if (tok === "-") {
      take();
      return -primary();
    }
    if (tok === "max" || tok === "min") {
      take();
      take("(");
      const args = [sum()];
      while (peek() === ",") {
        take(",");
        args.push(sum());
      }
      take(")");
      return tok === "max" ? Math.max(...args) : Math.min(...args);
    }
    const n = Number(take());
    if (!Number.isFinite(n)) throw new Error(`unexpected "${tok}" in "${text}"`);
    return n;
  };
  const product = (): number => {
    let v = primary();
    while (peek() === "x" || peek() === "*" || peek() === "/") {
      const op = take();
      const r = primary();
      v = op === "/" ? v / r : v * r;
    }
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (peek() === "+" || peek() === "-") {
      const op = take();
      const r = product();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  const value = sum();
  if (i !== tokens.length) throw new Error(`could not read all of "${text}"`);
  return value;
}

export function verifyCalculations(records: Calculation[]): void {
  for (const rec of records) {
    const at = rec.formula_with_values.lastIndexOf(" = ");
    const left = rec.formula_with_values.slice(0, at);
    const right = rec.formula_with_values.slice(at + 3);
    const expected = evaluate(right);
    const got = evaluate(left);
    const decimals = (right.match(/\.(\d+)/)?.[1].length ?? 0);
    // Inputs are shown rounded to the cent, so allow half a cent per figure plus the result's rounding.
    const figures = (left.match(/\$/g) ?? []).length;
    const rounding = /%/.test(right) ? 0.0002 * Math.abs(expected) : 0.005 * Math.max(figures, 1);
    const tolerance = 0.5 * 10 ** -decimals + rounding + 1e-9;
    if (!Number.isFinite(got) || Math.abs(got - expected) > tolerance) {
      throw new Error(`Calculation ${rec.id} (${rec.label}) does not recompute: ${rec.formula_with_values} gives ${got}.`);
    }
  }
}
