/**
 * Language model providers, tried in order until one answers.
 *
 *   ollama  Qwen on this computer through Ollama (free, open source, nothing leaves the machine)
 *   local   the built-in Qwen2.5-3B in node-llama-cpp. Only used for page reading, by document-model.ts.
 *
 * No cloud model is used. Borrower data never leaves this computer.
 *
 * Models never decide a loan and never calculate a number. They are used for two jobs:
 *   1. reading a page the deterministic reader (docintel) refused, and every figure they return
 *      must be printed on that page or it is thrown away;
 *   2. writing a plain-English summary of a finished decision, and every number in it must
 *      appear in the decision or the summary is thrown away (explain.ts).
 */
import { loadSettings } from "../store";
import type { RuntimeSettings } from "../types";

// Not imported from defaults.ts: that file imports document-model.ts, which imports this file.
const FALLBACK = {
  llm_chain: ["ollama", "local"] as ProviderId[],
  ollama_url: "http://127.0.0.1:11434",
  ollama_model: "qwen3-vl:8b",
  llm_timeout_seconds: 90,
};

export type ProviderId = "ollama" | "local";
const PROVIDERS: ProviderId[] = ["ollama", "local"];

export interface LlmRequest {
  system: string;
  prompt: string;
  /** Ask for JSON. Ollama gets the schema as a constraint. */
  schema?: object;
  maxTokens?: number;
  /** Page images (base64 PNG) for a vision model. Sent only to Ollama on this computer. */
  images?: string[];
  /** Use this Ollama model instead of the one in Settings (handwriting is read only by Qwen3-VL). */
  model?: string;
  /** Called with each piece of the answer as Ollama writes it. */
  onDelta?: (chunk: string) => void;
}

export interface LlmAttempt {
  provider: ProviderId;
  model: string;
  ok: boolean;
  ms: number;
  note: string;
}

export interface LlmResult {
  provider: ProviderId;
  model: string;
  text: string;
  ms: number;
  attempts: LlmAttempt[];
}

export interface LlmConfig {
  chain: ProviderId[];
  ollamaUrl: string;
  ollamaModel: string;
  timeoutMs: number;
}

export function llmConfig(): LlmConfig {
  let s: Partial<RuntimeSettings> = {};
  try {
    s = loadSettings();
  } catch {
    s = {};
  }
  // Only known providers are kept, so an old setting or variable that still names a cloud model is ignored.
  const chainEnv = process.env.LENDARCH_LLM_CHAIN?.split(",").map((p) => p.trim()).filter((p): p is ProviderId => PROVIDERS.includes(p as ProviderId));
  const saved = (s.llm_chain ?? FALLBACK.llm_chain).filter((p): p is ProviderId => PROVIDERS.includes(p as ProviderId));
  return {
    chain: chainEnv?.length ? chainEnv : saved,
    ollamaUrl: (process.env.OLLAMA_HOST || s.ollama_url || FALLBACK.ollama_url).replace(/\/$/, ""),
    ollamaModel: process.env.LENDARCH_OLLAMA_MODEL || s.ollama_model || FALLBACK.ollama_model,
    timeoutMs: 1000 * (s.llm_timeout_seconds ?? FALLBACK.llm_timeout_seconds),
  };
}

async function postJson(url: string, body: unknown, headers: Record<string, string>, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      let message = text.slice(0, 300);
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } | string };
        message = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? message;
      } catch {
        // keep the raw text
      }
      throw new Error(`HTTP ${res.status}: ${message}`);
    }
    return JSON.parse(text);
  } catch (error) {
    if ((error as Error).name === "AbortError") throw new Error(`timed out after ${Math.round(timeoutMs / 1000)} s`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function callOllama(cfg: LlmConfig, req: LlmRequest): Promise<string> {
  if (req.onDelta) return streamOllama(cfg, req);
  const data = (await postJson(
    `${cfg.ollamaUrl}/api/chat`,
    {
      model: cfg.ollamaModel,
      stream: false,
      // Qwen3 models think out loud by default; the answer must be the JSON only.
      think: false,
      format: req.schema ?? undefined,
      options: { temperature: 0, num_predict: req.maxTokens ?? 1200 },
      messages: [
        { role: "system", content: req.system },
        req.images?.length ? { role: "user", content: req.prompt, images: req.images } : { role: "user", content: req.prompt },
      ],
    },
    {},
    cfg.timeoutMs,
  )) as { message?: { content?: string } };
  const text = data.message?.content ?? "";
  if (!text.trim()) throw new Error("empty answer");
  return text;
}

/** Read Ollama's streamed chat and hand each text piece to onDelta as it arrives. */
async function streamOllama(cfg: LlmConfig, req: LlmRequest): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  try {
    const res = await fetch(`${cfg.ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: cfg.ollamaModel,
        stream: true,
        think: false,
        format: req.schema ?? undefined,
        options: { temperature: 0, num_predict: req.maxTokens ?? 1200 },
        messages: [
          { role: "system", content: req.system },
          req.images?.length ? { role: "user", content: req.prompt, images: req.images } : { role: "user", content: req.prompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok || !res.body) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let pending = "";
    let full = "";
    const take = (row: string) => {
      if (!row.trim()) return;
      let parsed: { message?: { content?: string } };
      try {
        parsed = JSON.parse(row) as { message?: { content?: string } };
      } catch {
        return;
      }
      const piece = parsed.message?.content ?? "";
      if (!piece) return;
      full += piece;
      req.onDelta?.(piece);
    };
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      pending += decoder.decode(step.value, { stream: true });
      const rows = pending.split("\n");
      pending = rows.pop() ?? "";
      for (const row of rows) take(row);
    }
    take(pending);
    if (!full.trim()) throw new Error("empty answer");
    return full;
  } catch (error) {
    if ((error as Error).name === "AbortError") throw new Error(`timed out after ${Math.round(cfg.timeoutMs / 1000)} s`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** An Ollama error in words a loan officer can act on. */
export function plainOllamaError(message: string, cfg: LlmConfig): string {
  if (/fetch failed|ECONNREFUSED/i.test(message)) return "Ollama is not running. Start the Ollama app, then run: ollama pull " + cfg.ollamaModel;
  if (/not found/i.test(message)) return `model not downloaded. Run: ollama pull ${cfg.ollamaModel}`;
  return message;
}

/**
 * Settings "Test now" for Ollama: one tiny prompt with no borrower data.
 * Returns the time taken, or what went wrong in plain words.
 */
export async function testOllama(): Promise<{ ok: boolean; ms: number; model: string; message: string }> {
  const cfg = llmConfig();
  const started = Date.now();
  try {
    const text = await callOllama({ ...cfg, timeoutMs: Math.min(cfg.timeoutMs, 60_000) }, { system: "You are a connection test.", prompt: "Reply with the single word: ready", maxTokens: 8 });
    const ms = Date.now() - started;
    return { ok: true, ms, model: cfg.ollamaModel, message: `Answered in ${(ms / 1000).toFixed(1)} s ("${text.trim().slice(0, 40)}").` };
  } catch (error) {
    return { ok: false, ms: Date.now() - started, model: cfg.ollamaModel, message: plainOllamaError((error as Error).message, cfg) };
  }
}

/** Why a provider will be skipped, or "" when it can be tried. */
export function skipReason(provider: ProviderId, _cfg: LlmConfig): string {
  if (provider === "local") return "the built-in model is used only for page reading";
  return "";
}

/**
 * Try each provider in the configured order. `accept` lets the caller reject an answer
 * (bad JSON, a number that is not grounded) and move on to the next provider.
 */
export async function runChain(
  req: LlmRequest,
  accept: (text: string) => string | null = () => null,
  only?: ProviderId[],
): Promise<LlmResult | { failed: true; attempts: LlmAttempt[] }> {
  const base = llmConfig();
  const cfg = req.model ? { ...base, ollamaModel: req.model } : base;
  const attempts: LlmAttempt[] = [];
  for (const provider of cfg.chain.filter((p) => !only || only.includes(p))) {
    const model = provider === "ollama" ? cfg.ollamaModel : "built-in";
    const skip = skipReason(provider, cfg);
    if (skip) {
      attempts.push({ provider, model, ok: false, ms: 0, note: `skipped: ${skip}` });
      continue;
    }
    const started = Date.now();
    try {
      const text = await callOllama(cfg, req);
      const problem = accept(text);
      const ms = Date.now() - started;
      if (problem) {
        attempts.push({ provider, model, ok: false, ms, note: `answer rejected: ${problem}` });
        continue;
      }
      attempts.push({ provider, model, ok: true, ms, note: "answered" });
      return { provider, model, text, ms, attempts };
    } catch (error) {
      attempts.push({ provider, model, ok: false, ms: Date.now() - started, note: plainOllamaError((error as Error).message, cfg) });
    }
  }
  return { failed: true, attempts };
}

/** Status for the Settings page: which providers are ready. */
export async function providerStatus(): Promise<{ provider: ProviderId; model: string; ready: boolean; note: string }[]> {
  const cfg = llmConfig();
  const out: { provider: ProviderId; model: string; ready: boolean; note: string }[] = [];
  for (const provider of cfg.chain) {
    if (provider === "ollama") {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2500);
        const res = await fetch(`${cfg.ollamaUrl}/api/tags`, { signal: controller.signal });
        clearTimeout(timer);
        const tags = ((await res.json()) as { models?: { name: string }[] }).models?.map((m) => m.name) ?? [];
        const have = tags.some((t) => t === cfg.ollamaModel || t === `${cfg.ollamaModel}:latest`);
        out.push({
          provider,
          model: cfg.ollamaModel,
          ready: have,
          note: have ? "running, model downloaded" : `running, but ${cfg.ollamaModel} is not downloaded. Run: ollama pull ${cfg.ollamaModel}`,
        });
      } catch {
        out.push({ provider, model: cfg.ollamaModel, ready: false, note: `Ollama is not reachable at ${cfg.ollamaUrl}. Install it from ollama.com and start it.` });
      }
    } else {
      const fallbackOn = loadSettings().llm_fallback !== false;
      out.push({
        provider,
        model: "Qwen2.5-3B (built-in)",
        ready: fallbackOn,
        note: fallbackOn ? "on for page reading" : "off in Settings. Turn on “Read pages the reader refused” to use it when docintel cannot read a page.",
      });
    }
  }
  return out;
}
