/**
 * "Ask about this decision": a loan officer's question, answered by a model on this computer and
 * checked by code before it is shown.
 *
 * The model gets only the facts of the decision (decisionFacts) and the calculation trace. No
 * documents, no account numbers. The answer is shown only when:
 *   - it passes groundingProblem(): every number and date is in the facts or the trace, and a file
 *     that was not approved is not called approved;
 *   - it names a real trace step it relied on.
 * Otherwise the officer sees "I can only answer from this decision." and the trace step closest to
 * the question, chosen by code. The decision is never changed.
 */
import type { UnderwritingWorksheet } from "../types";
import { decisionFacts, groundingProblem } from "./explain";
import { runChain, type LlmAttempt, type ProviderId } from "./providers";

export const REFUSAL = "I can only answer from this decision.";
const MAX_QUESTION = 400;
/** Trace detail sent to the model is cut to this length per step, to keep the prompt small. */
const STEP_CHARS = 320;
const MAX_TRACE_CHARS = 16000;

export interface TraceRef {
  number: number;
  step: string;
  detail: string;
}

export interface Answer {
  question: string;
  ok: boolean;
  answer: string;
  /** The trace step the answer relied on (ok), or the closest step to the question (refused). */
  step: TraceRef | null;
  provider: ProviderId | null;
  model: string;
  /** Why an answer was refused, in plain words. */
  note: string;
  attempts: LlmAttempt[];
}

const SCHEMA = {
  type: "object",
  properties: {
    can_answer: { type: "boolean" },
    answer: { type: "string" },
    trace_step: { type: "integer" },
  },
  required: ["can_answer", "answer", "trace_step"],
} as const;

const SYSTEM = [
  "You answer a loan officer's question about one finished mortgage income decision. A rules engine made the decision; you do not change it, judge it or give advice.",
  "Use only the facts and the numbered calculation steps you are given. Do not invent numbers, dates, names, rules or documents.",
  "answer: two to four plain sentences. Copy dollar amounts as given. Do not write step numbers or reason codes in the answer. No em dashes.",
  "trace_step: the number of the one calculation step your answer relies on most.",
  "If the facts and steps do not answer the question, set can_answer to false, answer with an empty string and trace_step 0.",
].join(" ");

export function traceRefs(ws: UnderwritingWorksheet): TraceRef[] {
  return (ws.calculation_trace ?? []).map((t, i) => ({ number: i + 1, step: t.step, detail: t.detail }));
}

/** The trace as the model sees it: numbered and shortened, newest steps kept when it is too long. */
function traceForPrompt(refs: TraceRef[]): string {
  const lines = refs.map((r) => `${r.number}. ${r.step}: ${r.detail.length > STEP_CHARS ? `${r.detail.slice(0, STEP_CHARS)}...` : r.detail}`);
  let total = 0;
  const kept: string[] = [];
  for (const line of lines) {
    if (total + line.length > MAX_TRACE_CHARS) break;
    kept.push(line);
    total += line.length + 1;
  }
  return kept.join("\n");
}

const STOP = new Set("a an and are as at be by did do does for from had has have how i in is it its me my of on or so than that the this to was we were what when where which who why will with you your loan file".split(" "));
const words = (text: string) => new Set(text.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));

/** The trace step that shares the most words with the question. Chosen by code, not by a model. */
export function closestStep(question: string, refs: TraceRef[]): TraceRef | null {
  const asked = words(question);
  let best: TraceRef | null = null;
  let bestScore = 0;
  for (const ref of refs) {
    const have = words(`${ref.step} ${ref.detail}`);
    let score = 0;
    for (const w of asked) if (have.has(w)) score += 1;
    if (score > bestScore) {
      best = ref;
      bestScore = score;
    }
  }
  return best;
}

export async function askDecision(ws: UnderwritingWorksheet, rawQuestion: string): Promise<Answer> {
  const question = rawQuestion.replace(/\s+/g, " ").trim().slice(0, MAX_QUESTION);
  const refs = traceRefs(ws);
  const facts = decisionFacts(ws);
  const decision = String(facts.decision);
  const refuse = (note: string, attempts: LlmAttempt[] = []): Answer => ({
    question,
    ok: false,
    answer: REFUSAL,
    step: closestStep(question, refs),
    provider: null,
    model: "",
    note,
    attempts,
  });
  if (!question) return refuse("No question was asked.");

  let found: { answer: string; step: TraceRef } | null = null;
  let lastProblem = "";
  const result = await runChain(
    {
      system: SYSTEM,
      prompt: `Facts of the decision (JSON):\n${JSON.stringify(facts, null, 1)}\n\nCalculation steps:\n${traceForPrompt(refs)}\n\nQuestion: ${question}`,
      schema: SCHEMA,
      maxTokens: 500,
    },
    (text) => {
      let json: { can_answer?: unknown; answer?: unknown; trace_step?: unknown };
      try {
        json = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as typeof json;
      } catch {
        return (lastProblem = "the answer is not valid JSON");
      }
      if (json.can_answer !== true || typeof json.answer !== "string" || !json.answer.trim()) {
        return (lastProblem = "the model said the decision does not answer this question");
      }
      const step = refs.find((r) => r.number === Number(json.trace_step));
      if (!step) return (lastProblem = "the answer did not name a calculation step it relied on");
      const problem = groundingProblem(json.answer, { facts, trace: refs.map((r) => `${r.step}: ${r.detail}`) }, decision);
      if (problem) return (lastProblem = problem);
      found = { answer: json.answer.replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim(), step };
      return null;
    },
  );
  if ("failed" in result || !found) {
    const attempts = result.attempts;
    const tried = attempts.filter((a) => !a.note.startsWith("skipped"));
    const why = lastProblem
      ? `The answer was not shown because ${lastProblem}.`
      : tried.length
        ? `No model answered. ${tried.map((a) => a.note).join(" ")}`
        : "No model is set up in Settings.";
    return refuse(why, attempts);
  }
  const done = found as { answer: string; step: TraceRef };
  return {
    question,
    ok: true,
    answer: done.answer,
    step: done.step,
    provider: result.provider,
    model: result.model,
    note: "Every number was matched against this decision before it was shown.",
    attempts: result.attempts,
  };
}
