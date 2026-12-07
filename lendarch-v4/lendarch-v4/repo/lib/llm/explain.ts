/**
 * Plain-English summaries of a finished decision, written by a language model and checked by code.
 *
 * The model gets only the facts of the decision (no documents, no SSNs, no account numbers).
 * It writes a short summary for the lender and a message for the borrower. Then code checks it:
 *   - every number in the text must appear in the facts (rounding to whole dollars is allowed);
 *   - every date must appear in the facts;
 *   - a file that was not approved may not be described as approved.
 * If a provider's text fails a check, the next provider is tried. If all fail, a fixed template
 * written from the same facts is used. The decision itself is never changed.
 */
import { reasonText } from "../reasons";
import type { UnderwritingWorksheet } from "../types";
import { runChain, type LlmAttempt, type ProviderId } from "./providers";

export interface Explanation {
  worksheet_id: string;
  provider: ProviderId | "template";
  model: string;
  lender_summary: string;
  borrower_message: string;
  next_steps: string[];
  checked: string;
  attempts: LlmAttempt[];
  written_at: string;
}

const SCHEMA = {
  type: "object",
  properties: {
    lender_summary: { type: "string" },
    borrower_message: { type: "string" },
    next_steps: { type: "array", items: { type: "string" }, maxItems: 4 },
  },
  required: ["lender_summary", "borrower_message", "next_steps"],
} as const;

const SYSTEM = [
  "You explain a finished mortgage income decision in plain English. The decision is already made by a rules engine; you do not change it, judge it or add advice.",
  "Use only the facts you are given. Do not invent numbers, dates, names, rules or documents. Copy dollar amounts as given (you may round to whole dollars).",
  "lender_summary: 3 to 5 short sentences for a loan officer: the decision, the qualifying monthly income, debt-to-income against the limit, and what is open.",
  "borrower_message: a short, friendly message to the borrower in plain words: what happens next and exactly which documents or answers are needed. No jargon, no reason codes.",
  "next_steps: up to 4 short actions for the loan officer.",
  "Write like a careful person, not a brochure. No em dashes. Do not say a file is approved unless the decision is APPROVE.",
].join(" ");

export function decisionFacts(ws: UnderwritingWorksheet) {
  const reason = reasonText(ws.reason_code);
  return {
    decision: ws.decision ?? ws.outcome,
    decision_title: reason.title,
    decision_meaning: reason.detail,
    program: ws.investor_name,
    loan_purpose: ws.loan_purpose ?? null,
    loan_amount: ws.loan_amount ?? null,
    qualifying_monthly_income: ws.gross_monthly_qualifying_income,
    stated_monthly_income: ws.stated_monthly_income ?? null,
    monthly_debts: ws.borrower_monthly_debts,
    proposed_housing_payment: ws.proposed_piti,
    dti_percent: ws.dti_percent,
    dti_limit_percent: ws.max_dti_percent,
    verified_liquid_assets: ws.verified_liquid_assets,
    cash_to_close: ws.required_cash_to_close,
    asset_shortfall: ws.asset_shortfall_amount,
    income_lines: ws.income_components.map((c) => ({
      label: c.label,
      monthly: c.monthly_amount,
      counted: c.included,
      why: c.reason ?? null,
    })),
    excluded_income_reason: ws.excluded_income_reason,
    hidden_debts_found: ws.detected_undisclosed_debts.length,
    needs_underwriter_review: ws.review_items ?? [],
    documents_missing_or_unreadable: ws.missing_or_illegible_items,
    borrower_requests: ws.borrower_requests ?? [],
    conditions_before_closing: ws.conditions ?? [],
  };
}

function numbersIn(text: string): number[] {
  return (text.replace(/\d{4}-\d{2}-\d{2}/g, " ").match(/\d[\d,]*(?:\.\d+)?/g) ?? [])
    .map((n) => Number(n.replace(/,/g, "")))
    .filter((n) => Number.isFinite(n));
}

/** Returns a problem description, or null when every number and date in `text` is backed by the facts. */
export function groundingProblem(text: string, facts: object, decision: string): string | null {
  const factText = JSON.stringify(facts);
  const allowed = numbersIn(factText);
  for (const date of text.match(/\d{4}-\d{2}-\d{2}/g) ?? []) {
    if (!factText.includes(date)) return `date ${date} is not in the decision`;
  }
  for (const n of numbersIn(text)) {
    const ok = allowed.some((a) => Math.abs(a - n) < 0.006 || (Number.isInteger(n) && Math.abs(Math.round(a) - n) < 0.5 && Math.abs(a) >= 10));
    if (!ok) return `the number ${n} is not in the decision`;
  }
  if (decision !== "APPROVE" && /\b(?:is|was|has been|have been|are)\s+(?:now\s+)?approved\b|\byou qualify\b|\bqualifies\b/i.test(text)) {
    return "it calls a file approved that was not approved";
  }
  return null;
}

function tidy(s: string): string {
  return s.replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim();
}

export function templateExplanation(ws: UnderwritingWorksheet): Omit<Explanation, "attempts" | "written_at"> {
  const reason = reasonText(ws.reason_code);
  const money = (n: number | null | undefined) => (n === null || n === undefined ? "n/a" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const parts = [`${reason.title}. ${reason.detail}`];
  if (ws.gross_monthly_qualifying_income !== null) parts.push(`Qualifying income is ${money(ws.gross_monthly_qualifying_income)} a month.`);
  if (ws.dti_percent !== null) parts.push(`Debt-to-income is ${ws.dti_percent}% against a limit of ${ws.max_dti_percent}%.`);
  const open = (ws.review_items?.length ?? 0) + ws.missing_or_illegible_items.length;
  if (open) parts.push(`${open} item${open === 1 ? "" : "s"} still open.`);
  const requests = ws.borrower_requests ?? [];
  return {
    worksheet_id: ws.worksheet_id,
    provider: "template",
    model: "fixed text",
    lender_summary: parts.join(" "),
    borrower_message: requests.length ? `Thank you for your application. To keep it moving: ${requests.join(" ")}` : "Thank you for your application. We do not need anything else from you right now.",
    next_steps: [...(ws.review_items ?? []).map(() => "Complete the underwriter review on this file."), ...(requests.length ? ["Send the borrower the requests above."] : [])].slice(0, 4),
    checked: "Written from the decision by fixed rules, no model used.",
  };
}

export async function explainWorksheet(ws: UnderwritingWorksheet, only?: ProviderId[]): Promise<Explanation> {
  const facts = decisionFacts(ws);
  const decision = String(facts.decision);
  let parsed: { lender_summary: string; borrower_message: string; next_steps: string[] } | null = null;
  const result = await runChain(
    {
      system: SYSTEM,
      prompt: `Facts of the decision (JSON):\n${JSON.stringify(facts, null, 1)}`,
      schema: SCHEMA,
      maxTokens: 900,
    },
    (text) => {
      try {
        const json = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as typeof parsed;
        if (!json || typeof json.lender_summary !== "string" || typeof json.borrower_message !== "string") return "the JSON is missing fields";
        const steps = Array.isArray(json.next_steps) ? json.next_steps.map(String).slice(0, 4) : [];
        const problem = groundingProblem([json.lender_summary, json.borrower_message, ...steps].join("\n"), facts, decision);
        if (problem) return problem;
        parsed = { lender_summary: tidy(json.lender_summary), borrower_message: tidy(json.borrower_message), next_steps: steps.map(tidy) };
        return null;
      } catch {
        return "the answer is not valid JSON";
      }
    },
    only,
  );
  const written_at = new Date().toISOString();
  if ("failed" in result || !parsed) {
    return { ...templateExplanation(ws), attempts: "failed" in result ? result.attempts : result.attempts, written_at };
  }
  const p = parsed as { lender_summary: string; borrower_message: string; next_steps: string[] };
  return {
    worksheet_id: ws.worksheet_id,
    provider: result.provider,
    model: result.model,
    ...p,
    checked: "Every number and date was matched against the decision before this was shown.",
    attempts: result.attempts,
    written_at,
  };
}
