import crypto from "crypto";
import path from "path";
import { monthKey } from "./evidence";
import { parseMoney } from "./money";
import { fromRoot } from "./paths";
import type { BankStatement, Paystub, W2Form } from "./evidence";

export const DEFAULT_DOCUMENT_MODEL = "hf:Qwen/Qwen2.5-3B-Instruct-GGUF:Q4_K_M";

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

const TRANSACTION_ITEM = {
  type: "object",
  properties: {
    date: { type: "string" },
    description: { type: "string" },
    amount: { type: "string" },
  },
  required: ["date", "description", "amount"],
} as const;

function statementSchema(transactionCount: number) {
  return {
    type: "object",
    properties: {
      thinking: { type: "string" },
      confidence: { type: "number" },
      holder: { type: "string" },
      account: { type: "string" },
      period: { type: "string" },
      subtype: { enum: ["checking", "savings", "other"] },
      beginning: { type: "string" },
      credits: { type: "string" },
      debits: { type: "string" },
      ending: { type: "string" },
      transactions: {
        type: "array",
        minItems: transactionCount,
        maxItems: transactionCount,
        items: TRANSACTION_ITEM,
      },
    },
    required: ["thinking", "confidence", "holder", "account", "period", "subtype", "beginning", "credits", "debits", "ending", "transactions"],
  } as const;
}

const PAYSTUB_SCHEMA = {
  type: "object",
  properties: {
    thinking: { type: "string" },
    confidence: { type: "number" },
    employee: { type: "string" },
    employer: { type: "string" },
    pay_date: { type: "string" },
    frequency: { type: "string" },
    base: { type: "number" },
    overtime: { type: "number" },
    bonus: { type: "number" },
    gross: { type: "number" },
    net: { type: "number" },
    one_time: { type: "boolean" },
  },
  required: ["thinking", "confidence", "employee", "employer", "pay_date", "frequency", "base", "overtime", "bonus", "gross", "net", "one_time"],
} as const;

const W2_SCHEMA = {
  type: "object",
  properties: {
    thinking: { type: "string" },
    confidence: { type: "number" },
    tax_year: { type: "integer" },
    ein: { type: "string" },
    employer: { type: "string" },
    employee: { type: "string" },
    wages: { type: "number" },
    memo: { type: "string" },
  },
  required: ["thinking", "confidence", "tax_year", "ein", "employer", "employee", "wages", "memo"],
} as const;

const TAX_SCHEMA = {
  type: "object",
  properties: {
    thinking: { type: "string" },
    confidence: { type: "number" },
    tax_year: { type: "integer" },
    schedule_c: { type: "number" },
  },
  required: ["thinking", "confidence", "tax_year", "schedule_c"],
} as const;

const EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    thinking: { type: "string" },
    document_type: { enum: ["bank_statement", "paystub", "w2", "tax_transcript", "unreadable"] },
    confidence: { type: "number" },
    holder: { type: "string" },
    account: { type: "string" },
    period: { type: "string" },
    subtype: { enum: ["checking", "savings", "other"] },
    beginning: { type: "number" },
    credits: { type: "number" },
    debits: { type: "number" },
    ending: { type: "number" },
    transactions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          date: { type: "string" },
          description: { type: "string" },
          amount: { type: "number" },
        },
        required: ["date", "description", "amount"],
      },
    },
    employee: { type: "string" },
    employer: { type: "string" },
    pay_date: { type: "string" },
    frequency: { type: "string" },
    base: { type: "number" },
    overtime: { type: "number" },
    bonus: { type: "number" },
    gross: { type: "number" },
    net: { type: "number" },
    one_time: { type: "boolean" },
    tax_year: { type: "integer" },
    ein: { type: "string" },
    wages: { type: "number" },
    schedule_c: { type: "number" },
    memo: { type: "string" },
  },
  required: ["thinking", "document_type", "confidence"],
} as const;

type RawExtraction = {
  thinking: string;
  document_type: "bank_statement" | "paystub" | "w2" | "tax_transcript" | "unreadable";
  confidence: number;
  holder?: string;
  account?: string;
  period?: string;
  subtype?: "checking" | "savings" | "other";
  beginning?: number;
  credits?: number;
  debits?: number;
  ending?: number;
  transactions?: { date: string; description: string; amount: number }[];
  employee?: string;
  employer?: string;
  pay_date?: string;
  frequency?: string;
  base?: number;
  overtime?: number;
  bonus?: number;
  gross?: number;
  net?: number;
  one_time?: boolean;
  tax_year?: number;
  ein?: string;
  wages?: number;
  schedule_c?: number;
  memo?: string;
};

export interface DocumentReading {
  modelId: string;
  device: string;
  thinking: string;
  documentType: RawExtraction["document_type"];
  confidence: number;
  accepted: boolean;
  rejectReason: string;
  statement: BankStatement | null;
  paystub: Paystub | null;
  w2: W2Form | null;
  tax: { taxYear: number; scheduleC: number } | null;
}

interface Runtime {
  llama: { gpu: string | false; dispose: () => Promise<void> };
  model: { dispose: () => Promise<void> };
  // The llama.cpp context sequence type is created inside the loader and consumed by LlamaChatSession.
  context: { getSequence: () => any; dispose: () => Promise<void> };
  grammar: { parse: (json: string) => RawExtraction };
  createGrammar: (schema: object) => Promise<{ parse: (json: string) => RawExtraction }>;
  modelId: string;
}

let runtimePromise: Promise<Runtime> | null = null;
let queue: Promise<unknown> = Promise.resolve();
const cache = new Map<string, RawExtraction>();

const SYSTEM_PROMPT = [
  "You read one mortgage document and copy what is printed. Do not repair totals that do not tie.",
  "For a bank statement, credits and the credit total are positive numbers. The debit total is the positive amount printed beside Total Debits.",
  "Each transaction amount is positive for a credit and negative for a debit. Copy every transaction row.",
  "For a paystub, put current regular base pay in base, current overtime in overtime, current bonus in bonus, current gross in gross, and current net in net. Do not put paystub amounts in wages. one_time is true whenever the stub mentions a one-time, discretionary, or spot bonus, even when that current amount is zero.",
  "For a W-2, wages are box 1, and memo is any box 14 or seasonal note.",
  "For a tax transcript, schedule_c is the Schedule C net profit or loss.",
  "thinking is two or three plain sentences a reviewer can read: what the page is, which figures you copied, and whether a figure looks altered or the page is unreadable.",
  "Use document_type unreadable when the page does not contain those figures. Leave fields that do not belong to this document empty.",
].join(" ");

function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function loadRuntime(modelId: string): Promise<Runtime> {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      const { getLlama, resolveModelFile } = await import("node-llama-cpp");
      const modelPath = await resolveModelFile(modelId, {
        directory: fromRoot("models"),
        cli: false,
      });
      const llama = await getLlama({ gpu: "auto" });
      const model = await llama.loadModel({ modelPath });
      const context = await model.createContext({ contextSize: 4096, flashAttention: false });
      const grammar = await llama.createGrammarForJsonSchema(EXTRACTION_SCHEMA);
      return {
        llama,
        model,
        context,
        grammar,
        createGrammar: (schema: object) => llama.createGrammarForJsonSchema(schema as typeof EXTRACTION_SCHEMA),
        modelId,
      };
    })().catch((error) => {
      runtimePromise = null;
      throw error;
    });
  }
  const runtime = await runtimePromise;
  if (runtime.modelId !== modelId) {
    throw new Error(`The document model is already loaded as ${runtime.modelId}. Restart the desk to switch to ${modelId}.`);
  }
  return runtime;
}

export async function shutdownDocumentModel(): Promise<void> {
  const pending = runtimePromise;
  runtimePromise = null;
  cache.clear();
  if (!pending) return;
  const runtime = await pending.catch(() => null);
  if (!runtime) return;
  await runtime.context.dispose();
  await runtime.model.dispose();
  await runtime.llama.dispose();
}

function asAmount(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) {
    try {
      return parseMoney(value);
    } catch {
      return Number.NaN;
    }
  }
  return Number.NaN;
}

function unprintedStatementAmounts(raw: RawExtraction, text: string): string[] {
  const values: unknown[] = [raw.beginning, raw.credits, raw.debits, raw.ending, ...(raw.transactions ?? []).map((txn) => txn.amount)];
  const missing: string[] = [];
  for (const value of values) {
    const amount = asAmount(value);
    if (!Number.isFinite(amount) || !textHasAmount(text, amount)) {
      missing.push(typeof value === "string" && value.trim() ? value.trim() : Number.isFinite(amount) ? amount.toFixed(2) : String(value));
    }
  }
  return missing;
}

function textHasAmount(text: string, value: number): boolean {
  const normalized = text.replace(/[$,]/g, "");
  const absolute = Math.abs(value);
  if (!Number.isFinite(absolute)) return false;
  return normalized.includes(absolute.toFixed(2));
}

function normalizeFrequency(value: string): string {
  const upper = value.toUpperCase().replace(/[^A-Z]/g, "");
  if (upper.includes("BIWEEK")) return "BIWEEKLY";
  if (upper.includes("SEMI")) return "SEMIMONTHLY";
  if (upper.includes("WEEK")) return "WEEKLY";
  if (upper.includes("ANNUAL") || upper.includes("YEAR")) return "ANNUAL";
  if (upper.includes("MONTH")) return "MONTHLY";
  return upper || "MONTHLY";
}

function periodMonth(period: string, dates: string[]): string {
  const matches = [...period.matchAll(/([A-Za-z]+)\s+\d{1,2},\s*(\d{4})/g)];
  const last = matches.at(-1);
  if (last) {
    const index = MONTH_INDEX[last[1].toLowerCase()];
    if (index) return monthKey(Number(last[2]), index);
  }
  const dated = dates.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort();
  return dated.at(-1)?.slice(0, 7) ?? "";
}

function accept(raw: RawExtraction, text: string, docId: string, fileRef: string, pageCount: number): DocumentReading {
  const base = {
    modelId: "",
    device: "",
    thinking: (raw.thinking || "The model did not explain its reading.").trim(),
    documentType: raw.document_type,
    confidence: Number(raw.confidence) || 0,
    statement: null,
    paystub: null,
    w2: null,
    tax: null,
  };
  const reject = (rejectReason: string): DocumentReading => ({ ...base, accepted: false, rejectReason });

  if (raw.document_type === "unreadable") {
    return reject("The model could not find a statement, paystub, W-2, or tax transcript on the page.");
  }

  if (raw.document_type === "bank_statement") {
    const beginning = Math.abs(asAmount(raw.beginning));
    const credits = Math.abs(asAmount(raw.credits));
    const debits = Math.abs(asAmount(raw.debits));
    const ending = Math.abs(asAmount(raw.ending));
    const transactions = (raw.transactions ?? []).map((txn) => ({
      date: txn.date.trim(),
      month: /^\d{4}-\d{2}-\d{2}$/.test(txn.date.trim()) ? txn.date.trim().slice(0, 7) : "",
      description: txn.description.trim(),
      amount: asAmount(txn.amount),
    }));
    const totals = [beginning, credits, debits, ending];
    if (totals.some((value) => !Number.isFinite(value)) || !raw.account?.trim() || !raw.holder?.trim()) {
      return reject("The model did not return a complete statement (holder, account, and the four balances).");
    }
    if (transactions.length === 0 && /\d{4}-\d{2}-\d{2}/.test(text)) {
      return reject("The page lists dated transactions, and the model did not return them.");
    }
    const missing = [...totals, ...transactions.map((txn) => txn.amount)].filter((value) => !textHasAmount(text, value));
    if (missing.length) {
      return reject(`The model returned ${missing.map((value) => value.toFixed(2)).join(", ")} which is not printed on the statement, so the reading was discarded.`);
    }
    const statement: BankStatement = {
      docId,
      fileRef,
      holder: raw.holder.trim(),
      account: raw.account.trim(),
      subtype: raw.subtype ?? "other",
      periodLabel: raw.period?.trim() ?? "",
      month: periodMonth(raw.period ?? "", transactions.map((txn) => txn.date)),
      beginning,
      credits,
      debits,
      ending,
      transactions,
      pageCount,
    };
    return { ...base, accepted: true, rejectReason: "", statement };
  }

  if (raw.document_type === "paystub") {
    const basePay = Number(raw.base);
    const overtime = Number(raw.overtime ?? 0);
    const bonus = Number(raw.bonus ?? 0);
    const gross = Number(raw.gross);
    const net = Number(raw.net);
    if (![basePay, gross, net].every((value) => Number.isFinite(value)) || !raw.employee?.trim()) {
      return reject("The model did not return employee, base, gross, and net pay.");
    }
    const missing = [basePay, overtime, bonus, gross, net].filter((value) => value !== 0 && !textHasAmount(text, value));
    if (missing.length) {
      return reject("The model returned a pay figure that is not printed on the stub, so the reading was discarded.");
    }
    const paystub: Paystub = {
      docId,
      fileRef,
      employee: raw.employee.trim(),
      employer: (raw.employer ?? "").replace(/\s+EIN:.*$/, "").trim(),
      payDate: raw.pay_date?.trim() ?? "",
      frequency: normalizeFrequency(raw.frequency ?? ""),
      base: Math.abs(basePay),
      overtime: Math.abs(overtime),
      bonus: Math.abs(bonus),
      gross: Math.abs(gross),
      net: Math.abs(net),
      oneTime: Boolean(raw.one_time),
    };
    return { ...base, accepted: true, rejectReason: "", paystub };
  }

  if (raw.document_type === "w2") {
    const wages = Number(raw.wages);
    const taxYear = Number(raw.tax_year);
    if (!Number.isFinite(wages) || !Number.isFinite(taxYear) || !raw.ein?.trim() || !raw.employer?.trim() || !raw.employee?.trim()) {
      return reject("The model did not return the W-2 year, EIN, employer, employee, and wages.");
    }
    if (!textHasAmount(text, wages)) {
      return reject("The model returned wages that are not printed on the W-2, so the reading was discarded.");
    }
    if (!text.includes(String(taxYear)) || !text.includes(raw.ein.trim())) {
      return reject("The model returned a year or EIN that is not printed on the W-2, so the reading was discarded.");
    }
    const w2: W2Form = {
      docId,
      fileRef,
      taxYear,
      ein: raw.ein.trim(),
      employer: raw.employer.trim(),
      employee: raw.employee.trim(),
      wages: Math.abs(wages),
      memo: raw.memo?.trim() ?? "",
    };
    return { ...base, accepted: true, rejectReason: "", w2 };
  }

  const scheduleC = Number(raw.schedule_c);
  const taxYear = Number(raw.tax_year);
  if (!Number.isFinite(scheduleC) || !Number.isFinite(taxYear)) {
    return reject("The model did not return the tax year and Schedule C net.");
  }
  if (!textHasAmount(text, scheduleC)) {
    return reject("The model returned a Schedule C amount that is not printed on the transcript, so the reading was discarded.");
  }
  return { ...base, accepted: true, rejectReason: "", tax: { taxYear, scheduleC } };
}

/** Pull the thinking string out of a JSON object that is still being written. */
export function partialThinking(jsonSoFar: string): string | null {
  const key = jsonSoFar.indexOf('"thinking"');
  if (key < 0) return null;
  const colon = jsonSoFar.indexOf(":", key + 10);
  if (colon < 0) return null;
  let index = colon + 1;
  while (index < jsonSoFar.length && /\s/.test(jsonSoFar[index])) index += 1;
  if (jsonSoFar[index] !== '"') return null;
  index += 1;
  let text = "";
  while (index < jsonSoFar.length) {
    const char = jsonSoFar[index];
    if (char === "\\") {
      if (index + 1 >= jsonSoFar.length) return text;
      const next = jsonSoFar[index + 1];
      if (next === "u") {
        if (index + 5 >= jsonSoFar.length) return text;
        text += String.fromCharCode(Number.parseInt(jsonSoFar.slice(index + 2, index + 6), 16));
        index += 6;
        continue;
      }
      text += next === "n" ? "\n" : next === "t" ? "\t" : next === "r" ? "\r" : next;
      index += 2;
      continue;
    }
    if (char === '"') return text;
    text += char;
    index += 1;
  }
  return text;
}

/** Read one Tier 2 page with the pinned local model. The same page text is read once per process. */
export async function readDocument(input: {
  modelId: string;
  docId: string;
  fileRef: string;
  text: string;
  pageCount: number;
  onNote?: (step: string, detail: string) => void;
  onThinking?: (text: string) => void;
}): Promise<DocumentReading> {
  const modelId = input.modelId.trim() || DEFAULT_DOCUMENT_MODEL;
  return enqueue(async () => {
    const modelName = path.basename(modelId);
    if (!runtimePromise) {
      input.onNote?.("Document model", `Loading ${modelName}. The first page waits while the weights open.`);
    }
    const runtime = await loadRuntime(modelId);
    const device = runtime.llama.gpu ? String(runtime.llama.gpu) : "cpu";
    input.onNote?.("Document model", `${modelName} on ${device} is reading ${input.docId} (${input.fileRef}).`);
    const key = crypto.createHash("sha256").update(`${modelId}\n${input.text}`).digest("hex");
    let raw = cache.get(key);
    if (!raw) {
      const { LlamaChatSession } = await import("node-llama-cpp");
      const datedRows = input.text.match(/\d{4}-\d{2}-\d{2}/g)?.length ?? 0;
      const statementLike = /statement/i.test(input.text) && /beginning balance/i.test(input.text) && datedRows > 0 && datedRows <= 20;
      const w2Like = /form w-2/i.test(input.text);
      const taxLike = /tax return transcript/i.test(input.text);
      const paystubLike = /earnings statement|net pay/i.test(input.text);
      const grammar = statementLike
        ? await runtime.createGrammar(statementSchema(datedRows))
        : w2Like
          ? await runtime.createGrammar(W2_SCHEMA)
          : taxLike
            ? await runtime.createGrammar(TAX_SCHEMA)
            : paystubLike
              ? await runtime.createGrammar(PAYSTUB_SCHEMA)
              : runtime.grammar;
      const instruction = statementLike
        ? `\n\nThis page is a bank statement with exactly ${datedRows} dated rows. Copy every dollar figure as printed, including commas, such as 60,090.00. Copy every row into transactions, in order. A credit keeps its plus and a debit keeps its minus. Do not repair an ending balance that does not tie.`
        : w2Like
          ? "\n\nThis page is a Form W-2. Copy box 1 into wages and copy the EIN exactly as printed."
          : taxLike
            ? "\n\nThis page is a tax transcript. schedule_c is the Schedule C net, including zero."
            : paystubLike
              ? "\n\nThis page is a paystub. Copy the current amounts, not the year-to-date amounts."
              : "";
      const forcedType: RawExtraction["document_type"] | null = statementLike
        ? "bank_statement"
        : w2Like
          ? "w2"
          : taxLike
            ? "tax_transcript"
            : paystubLike
              ? "paystub"
              : null;
      const ask = async (prompt: string, maxTokens: number) => {
        const session = new LlamaChatSession({
          contextSequence: runtime.context.getSequence(),
          systemPrompt: SYSTEM_PROMPT,
        });
        let buffer = "";
        let lastSent = "";
        let lastAt = 0;
        try {
          const answer = await session.prompt(prompt, {
            grammar: grammar as never,
            temperature: 0,
            maxTokens,
            onTextChunk(chunk: string) {
              buffer += chunk;
              const text = partialThinking(buffer);
              if (!text || text === lastSent) return;
              const now = Date.now();
              if (lastSent && text.length - lastSent.length < 24 && now - lastAt < 200 && !/[.!?]\s*$/.test(text)) return;
              lastSent = text;
              lastAt = now;
              input.onThinking?.(text);
            },
          });
          return grammar.parse(answer);
        } finally {
          session.dispose({ disposeSequence: true });
        }
      };
      try {
        raw = await ask(`${input.text.slice(0, 12000)}${instruction}`, statementLike ? 2200 : 900);
        if (forcedType) raw = { ...raw, document_type: forcedType };
        if (statementLike) {
          const missing = unprintedStatementAmounts(raw, input.text);
          if (missing.length) {
            input.onNote?.("Document model", `Checking ${missing.join(", ")} against the printed statement.`);
            try {
              const corrected = await ask(
                `${input.text.slice(0, 12000)}${instruction}\n\nThe amounts ${missing.join(", ")} are not printed on this statement. Copy each balance and each transaction amount again, character for character.`,
                2200,
              );
              const stillMissing = unprintedStatementAmounts({ ...corrected, document_type: "bank_statement" }, input.text);
              if (stillMissing.length < missing.length) {
                raw = { ...corrected, document_type: "bank_statement", thinking: `${raw.thinking} ${corrected.thinking}`.trim() };
              }
            } catch {
              // Keep the first reading. Grounding below refuses amounts that are not printed.
            }
          }
        }
      } catch {
        raw = {
          thinking: "The model did not finish a complete reading of this page.",
          document_type: "unreadable",
          confidence: 0,
        };
      }
      cache.set(key, raw);
    }
    const reading = accept(raw, input.text, input.docId, input.fileRef, input.pageCount);
    reading.modelId = path.basename(modelId);
    reading.device = device;
    return reading;
  });
}

export function readingTrace(reading: DocumentReading, docId: string, fileRef: string): { step: string; detail: string }[] {
  const lines: { step: string; detail: string }[] = [
    {
      step: "Document model",
      detail: `${reading.modelId} on ${reading.device} read ${docId} (${fileRef}).`,
    },
  ];
  const sentences = reading.thinking.split(/(?<=[.!?])\s+/).map((sentence) => sentence.trim()).filter(Boolean);
  for (const sentence of sentences.length ? sentences : ["The model returned no explanation."]) {
    lines.push({ step: "Model thinking", detail: sentence });
  }
  if (reading.accepted && reading.statement) {
    const statement = reading.statement;
    lines.push({
      step: "Model decision",
      detail: `Accepted a ${statement.subtype} statement for ${statement.holder}, account ${statement.account}, ${statement.periodLabel || statement.month}. Beginning ${statement.beginning.toFixed(2)}, credits ${statement.credits.toFixed(2)}, debits ${statement.debits.toFixed(2)}, ending ${statement.ending.toFixed(2)}, ${statement.transactions.length} transactions. Confidence ${reading.confidence.toFixed(2)}.`,
    });
  } else if (reading.accepted && reading.paystub) {
    const stub = reading.paystub;
    lines.push({
      step: "Model decision",
      detail: `Accepted a ${stub.frequency.toLowerCase()} paystub for ${stub.employee} at ${stub.employer || "an unnamed employer"}. Base ${stub.base.toFixed(2)}, overtime ${stub.overtime.toFixed(2)}, bonus ${stub.bonus.toFixed(2)}, gross ${stub.gross.toFixed(2)}, net ${stub.net.toFixed(2)}. ${stub.oneTime ? "The stub describes a one-time or discretionary bonus." : "No one-time bonus was treated as recurring."} Confidence ${reading.confidence.toFixed(2)}.`,
    });
  } else if (reading.accepted && reading.w2) {
    const form = reading.w2;
    lines.push({
      step: "Model decision",
      detail: `Accepted a ${form.taxYear} W-2 for ${form.employee} from ${form.employer} (${form.ein}), wages ${form.wages.toFixed(2)}.${form.memo ? ` Memo: ${form.memo}` : ""} Confidence ${reading.confidence.toFixed(2)}.`,
    });
  } else if (reading.accepted && reading.tax) {
    lines.push({
      step: "Model decision",
      detail: `Accepted a ${reading.tax.taxYear} tax transcript. Schedule C net ${reading.tax.scheduleC.toFixed(2)}. Confidence ${reading.confidence.toFixed(2)}.`,
    });
  } else {
    lines.push({
      step: "Model decision",
      detail: `Did not accept the page (${reading.documentType}, confidence ${reading.confidence.toFixed(2)}). ${reading.rejectReason}`,
    });
  }
  return lines;
}
