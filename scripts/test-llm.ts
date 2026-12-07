/**
 * Tests for the language model layer, with a fake network (no Ollama needed).
 *
 *   npm run test:llm
 *
 * Proves: a summary with an invented number is thrown away, the fixed template is used when no
 * model answers, Ollama is used when it answers, an old setting that still names the removed
 * cloud model is ignored, and no request ever leaves this computer.
 *
 * Phase 4: a vision model's reading of a scan is refused when a figure is not in the OCR words, and
 * a grounded reading sends the loan to underwriter review (X25, REVIEW_MODEL_READ_SCAN). "Ask about
 * this decision" refuses ungrounded answers and answers without a trace step. Settings "Test now"
 * reports the time taken or a plain error, and sends no borrower data.
 */
import fs from "fs";
import { explainWorksheet, groundingProblem } from "../lib/llm/explain";
import { askDecision, REFUSAL } from "../lib/llm/ask";
import { POST as testNowRoute } from "../app/api/llm/test/route";
import { llmConfig, runChain } from "../lib/llm/providers";
import { underwrite } from "../lib/engine";
import { shutdownOcr } from "../lib/image-confidence";
import { fromRoot } from "../lib/paths";
import { loadSettings, saveSettings } from "../lib/store";
import type { LoanPackage } from "../lib/types";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
  if (!ok) failures += 1;
}

type FakeReply = { status: number; body: unknown } | "refused";
const sent: { url: string; body: string }[] = [];
function fakeNetwork(route: (url: string) => FakeReply) {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    sent.push({ url, body: String(init?.body ?? "") });
    const reply = route(url);
    if (reply === "refused") throw new TypeError("fetch failed: connect ECONNREFUSED 127.0.0.1:11434");
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as typeof fetch;
}
const ollamaSays = (obj: unknown) => ({ status: 200, body: { message: { content: JSON.stringify(obj) } } });
const isLocal = (url: string) => /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url);

async function main() {
  // 1. Grounding
  const facts = { decision: "NEEDS_REVIEW", qualifying_monthly_income: 5633.33, dti_percent: 30, dti_limit_percent: 40 };
  check("real numbers pass", groundingProblem("Income is $5,633.33 a month; DTI 30% against 40%.", facts, "NEEDS_REVIEW") === null);
  check("rounded dollars pass", groundingProblem("Income is about $5,633 a month.", facts, "NEEDS_REVIEW") === null);
  check("invented number fails", groundingProblem("Income is $6,100 a month.", facts, "NEEDS_REVIEW") !== null);
  check("calling a held file approved fails", groundingProblem("The loan has been approved.", facts, "NEEDS_REVIEW") !== null);

  // 2. The removed cloud model is ignored even if an old setting or variable still names it.
  process.env.LENDARCH_LLM_CHAIN = "gemini,ollama";
  process.env.GEMINI_API_KEY = "test-key";
  process.env.LENDARCH_ALLOW_CLOUD = "1";
  check("old 'gemini' entry in the model order is ignored", JSON.stringify(llmConfig().chain) === JSON.stringify(["ollama"]), JSON.stringify(llmConfig().chain));
  delete process.env.LENDARCH_LLM_CHAIN;
  check("saved model order has no cloud model", llmConfig().chain.every((p) => p === "ollama" || p === "local"), JSON.stringify(llmConfig().chain));

  // A real worksheet: X17 (declining overtime, needs review).
  process.env.LENDARCH_LLM_CHAIN = "gemini,ollama";
  const pkg = JSON.parse(fs.readFileSync(fromRoot("loan_packages_extended", "X17_fannie_overtime_declining_review.json"), "utf8")) as LoanPackage;
  const realFetch = globalThis.fetch;
  const ws = await underwrite(pkg, "test-llm");
  const income = ws.gross_monthly_qualifying_income!;
  const good = {
    lender_summary: `This file needs underwriter review. Qualifying income is $${income.toLocaleString("en-US", { minimumFractionDigits: 2 })} a month and DTI is ${ws.dti_percent}% against a ${ws.max_dti_percent}% limit. Overtime is lower this year and is not counted until it is confirmed stable.`,
    borrower_message: `Your overtime pay is lower this year than last year. Please ask your employer to confirm your current hours.`,
    next_steps: ["Complete the underwriter review."],
  };
  sent.length = 0;

  // 3. Ollama down -> template, and the reason is explained.
  fakeNetwork(() => "refused");
  let e = await explainWorksheet(ws);
  check("no model answered -> template", e.provider === "template", e.provider);
  check("ollama failure explained", e.attempts.some((a) => a.provider === "ollama" && /Ollama is not running/.test(a.note)));
  check("only Ollama was tried", e.attempts.every((a) => a.provider === "ollama"), JSON.stringify(e.attempts.map((a) => a.provider)));

  // 4. Ollama invents a number -> rejected; with no other model, the template is used.
  fakeNetwork(() => ollamaSays({ ...good, lender_summary: "Income is $9,999 a month." }));
  e = await explainWorksheet(ws);
  check("ollama answer with invented number rejected", e.attempts.some((a) => a.provider === "ollama" && /9999/.test(a.note)), JSON.stringify(e.attempts));
  check("rejected answer never shown (template used)", e.provider === "template" && !e.lender_summary.includes("9,999"), e.lender_summary);

  // 5. Ollama answers correctly -> used.
  fakeNetwork(() => ollamaSays(good));
  e = await explainWorksheet(ws);
  check("ollama used when it answers", e.provider === "ollama", e.provider);
  check("grounded summary shown as written", e.lender_summary.includes(ws.dti_percent!.toString()), e.lender_summary);

  // 6. Page reading through the chain also stays on this computer.
  fakeNetwork(() => ({ status: 200, body: { message: { content: "ok" } } }));
  const chained = await runChain({ system: "Read.", prompt: "Employee: Devon K. Brooks, account 4417302291" });
  check("page reading answered by Ollama", !("failed" in chained) && chained.provider === "ollama", "failed" in chained ? "failed" : chained.provider);

  // 7. Ask about this decision (X17). The model sees only the decision facts and the trace.
  const steps = ws.calculation_trace;
  const otStep = steps.findIndex((t) => /overtime/i.test(`${t.step} ${t.detail}`)) + 1;
  const dtiStep = steps.findIndex((t) => /\bDTI\b|debt-to-income/i.test(`${t.step} ${t.detail}`)) + 1;
  fakeNetwork(() => ollamaSays({ can_answer: true, answer: `Debt-to-income is ${ws.dti_percent}% against a ${ws.max_dti_percent}% limit.`, trace_step: dtiStep }));
  let a = await askDecision(ws, "What is the DTI?");
  check("grounded answer with a trace step is shown", a.ok && a.answer.includes(String(ws.dti_percent)) && a.step?.number === dtiStep && a.model.length > 0, JSON.stringify(a).slice(0, 300));
  const askBody = sent.at(-1)?.body ?? "";
  check("question prompt holds the decision and trace, not the documents", askBody.includes("Calculation steps") && !/\.pdf/i.test(JSON.parse(askBody).messages[1].content.split("Calculation steps")[0]), askBody.slice(0, 200));
  fakeNetwork(() => ollamaSays({ can_answer: true, answer: "Overtime was cut because the borrower earns $12,345.67 a month.", trace_step: otStep }));
  a = await askDecision(ws, "Why was overtime not counted?");
  check("answer with an invented number refused", !a.ok && a.answer === REFUSAL && !a.answer.includes("12,345"), JSON.stringify(a).slice(0, 300));
  check("refusal shows the closest trace step", a.step !== null && /overtime/i.test(`${a.step.step} ${a.step.detail}`), JSON.stringify(a.step));
  fakeNetwork(() => ollamaSays({ can_answer: true, answer: `Debt-to-income is ${ws.dti_percent}%.`, trace_step: 9999 }));
  a = await askDecision(ws, "What is the DTI?");
  check("answer that names no real trace step refused", !a.ok && a.answer === REFUSAL && /step/.test(a.note), a.note);
  fakeNetwork(() => ollamaSays({ can_answer: false, answer: "", trace_step: 0 }));
  a = await askDecision(ws, "What is the borrower's favourite colour?");
  check("question the decision cannot answer refused", !a.ok && a.answer === REFUSAL, JSON.stringify(a).slice(0, 200));
  fakeNetwork(() => "refused");
  a = await askDecision(ws, "Why was overtime not counted?");
  check("no model running: refusal, never a made-up answer", !a.ok && a.answer === REFUSAL && /Ollama is not running/.test(a.note), a.note);

  // 8. Settings "Test now": the time taken, or a plain error. No borrower data in the test prompt.
  const testNow = async (provider: string) => (await (await testNowRoute(new Request("http://localhost/api/llm/test", { method: "POST", body: JSON.stringify({ provider }) }))).json()) as { ok: boolean; ms: number; message: string };
  fakeNetwork(() => ({ status: 200, body: { message: { content: "ready" } } }));
  let t = await testNow("ollama");
  check("Test now (Ollama) reports the time taken", t.ok && typeof t.ms === "number" && /Answered in \d+\.\d s/.test(t.message), JSON.stringify(t));
  check("Test now sends no borrower data", /connection test/.test(sent.at(-1)?.body ?? "") && !/Jennifer|Johnson|LN-X|\$/.test(sent.at(-1)?.body ?? ""), sent.at(-1)?.body);
  fakeNetwork(() => "refused");
  t = await testNow("ollama");
  check("Test now (Ollama down) explains in plain words", !t.ok && /Ollama is not running/.test(t.message), JSON.stringify(t));
  fakeNetwork(() => ({ status: 404, body: { error: "model 'qwen3-vl:8b' not found" } }));
  t = await testNow("ollama");
  check("Test now (model missing) says how to get it", !t.ok && /ollama pull/.test(t.message), JSON.stringify(t));
  const modelsDir = fromRoot("models");
  const hadModel = fs.existsSync(modelsDir) && fs.readdirSync(modelsDir).some((f) => /qwen.*\.gguf$/i.test(f));
  if (!hadModel) {
    t = await testNow("local");
    check("Test now (built-in model not downloaded) says so, without downloading", !t.ok && /not on this computer/.test(t.message) && !fs.existsSync(modelsDir), JSON.stringify(t));
  } else {
    console.log("SKIP  built-in model is downloaded on this computer, so the not-downloaded message is not tested");
  }

  // 9. X25: a scanned paystub docintel refuses (the Net Pay label is covered). A vision model reads it.
  const x25 = JSON.parse(fs.readFileSync(fromRoot("samples", "extended", "x25", "X25_scanned_paystub_model_read_review.json"), "utf8")) as LoanPackage;
  const stub = { thinking: "A biweekly paystub for Jennifer Johnson at Kestrel Logistics Inc. The net pay label is covered but the amount is readable.", document_type: "paystub", confidence: 0.86, employee: "Jennifer Johnson", employer: "Kestrel Logistics Inc", pay_date: "2026-11-27", frequency: "BIWEEKLY", base: 2600, overtime: 0, bonus: 0, gross: 2600, net: 2524.47, one_time: false };
  const savedSettings = loadSettings();
  try {
    saveSettings({ ...savedSettings, llm_fallback: false });
    const held = await underwrite(x25, "test-llm");
    check("X25 without model fallback: scan held, nothing guessed", held.outcome === "INCOMPLETE_REQUEST_DOCS" && held.reason_code.startsWith("ERR_"), `${held.outcome} ${held.reason_code}`);
    saveSettings({ ...savedSettings, llm_fallback: true });
    sent.length = 0;
    fakeNetwork(() => ollamaSays({ ...stub, net: 2542.47 }));
    const refused = await underwrite(x25, "test-llm");
    check("X25 vision reading with a figure not in the OCR words refused", refused.outcome === "INCOMPLETE_REQUEST_DOCS" && refused.reason_code === held.reason_code && refused.missing_or_illegible_items.some((i) => /model's reading was also refused/.test(i)), `${refused.outcome} ${refused.reason_code} ${refused.missing_or_illegible_items.join(" | ")}`);
    const visionCall = sent.find((x) => x.url.endsWith("/api/chat"));
    const visionBody = visionCall ? (JSON.parse(visionCall.body) as { messages: { images?: string[] }[] }) : null;
    check("X25 page image sent only to Ollama on this computer", !!visionBody?.messages.some((m) => (m.images?.length ?? 0) > 0) && sent.every((x) => isLocal(x.url)), sent.map((x) => x.url).join(", "));
    fakeNetwork(() => ollamaSays(stub));
    const x25ws = await underwrite(x25, "test-llm");
    check("X25 grounded vision reading -> underwriter review, never approved", x25ws.reason_code === "REVIEW_MODEL_READ_SCAN" && x25ws.requires_human_review === true && x25ws.decision !== "APPROVE", `${x25ws.outcome} ${x25ws.reason_code} ${x25ws.decision}`);
    check("X25 income from the model's reading matches X07", x25ws.gross_monthly_qualifying_income === 5633.33, String(x25ws.gross_monthly_qualifying_income));
    const ev = x25ws.evidence?.find((e) => e.id === "DOC-01");
    check("X25 evidence row names the model that read it", !!ev && /via ollama \(vision\)/.test(ev.read_by) && ev.status === "used", JSON.stringify(ev));
    check("X25 borrower is told in plain words", (x25ws.borrower_requests ?? []).some((r) => /scan or photo/.test(r) && !/REVIEW_|model/i.test(r)), JSON.stringify(x25ws.borrower_requests));
  } finally {
    saveSettings(savedSettings);
  }

  // 10. Across every call above, nothing was sent anywhere but this computer.
  check("every request went to this computer", sent.length > 0 && sent.every((s) => isLocal(s.url)), sent.filter((s) => !isLocal(s.url)).map((s) => s.url).join(", "));
  check("API key never sent anywhere", !sent.some((s) => s.url.includes("test-key") || s.body.includes("test-key")));
  check("no request to Google", !sent.some((s) => /googleapis|generativelanguage/.test(s.url)));

  globalThis.fetch = realFetch;
  await shutdownOcr().catch(() => undefined);
  console.log(failures ? `${failures} check(s) failed.` : "All language model checks passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
