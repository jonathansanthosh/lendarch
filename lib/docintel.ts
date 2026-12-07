/**
 * Bridge to the Python document intelligence service (docintel/).
 *
 * Why a separate Python process: the best free document tools (pdfplumber for
 * text-layer PDFs, Tesseract + OpenCV for scans, scikit-learn for the row
 * classifier) live in Python. The Next.js engine stays the decision maker;
 * docintel only reads pages and reports what is printed, with page/box
 * provenance and self-checks. This is the "Code -> Model -> Code" rule: the
 * reader proposes figures, deterministic code in the engine decides.
 *
 * Two ways to reach it:
 *   - child process (default): `python3 -m docintel extract FILE`
 *   - HTTP: set DOCINTEL_URL=http://127.0.0.1:8765 after `python3 -m docintel serve`
 */
import { execFile } from "child_process";
import fs from "fs";
import { fromRoot } from "./paths";
import type { BankStatement, BankTransaction, FigurePlace, Paystub, W2Form } from "./evidence";

export interface DocintelCheck {
  check: string;
  rule: string;
  expected: string;
  computed: string;
  passed: boolean;
  detail?: string[];
}

interface DocintelTxn {
  date: string;
  description: string;
  amount: string;
  running_balance: string | null;
  section: string;
  provenance: { page: number; box: number[] };
  confidence: number;
  sign_source: string;
  notes: string[];
  classification?: { category: string; treatment: string; method: string; confidence: number; reason: string };
  payer_key?: string;
}

interface DocintelAccount {
  name: string;
  subtype: string;
  account_number: string;
  opening_balance: string | null;
  closing_balance: string | null;
  printed_total_credits: string | null;
  printed_total_debits: string | null;
  computed_total_credits: string;
  computed_total_debits: string;
  transactions: DocintelTxn[];
  closing_provenance?: { page: number; box: number[] } | null;
  checks: DocintelCheck[];
  integrity: { status: string; detail: string };
}

/** Where a form field is printed: page number and box (x0, y0, x1, y1) in PDF points. */
export interface DocintelPlace {
  page: number;
  box: number[];
  label?: string;
  /** Field confidence 0 to 100: 100 on the text layer, the Tesseract word confidence on a scan. */
  conf?: number;
}

export interface DocintelDocument {
  pages: [number, number];
  page_list?: number[];
  read_pages?: number[];
  page_offset?: number;
  document_type: DocintelResult["document_type"];
  split_confidence: number;
  notes: string[];
  sub_file?: string;
  /** The document's own reading, with page numbers that refer to the original file. */
  result?: DocintelResult | string;
}

/** What `python -m docintel split FILE` prints. */
export interface DocintelSplit {
  file: string;
  pages: number;
  documents: { pages: [number, number]; document_type: string; split_confidence: number; notes: string[] }[];
  held: { pages: number[]; reason: string }[];
}

/** What `python -m docintel unzip ZIP OUTDIR` prints. */
export interface DocintelUnzip {
  zip: string;
  extracted: { name: string; entry: string; path: string; bytes: number }[];
  held: { name: string; entry?: string; reason: string }[];
  skipped: { name: string; reason: string }[];
}

export interface DocintelResult {
  schema_version: string;
  file: string;
  sha256: string;
  document_type: "bank_statement" | "paystub" | "w2" | "tax_transcript" | "unreadable";
  type_confidence: number;
  pages: { number: number; source: string; words: number; dpi: number | null; skew_degrees: number; width: number; height: number; mean_conf?: number }[];
  quality: { ocr: boolean; money_tokens: number; min_conf: number; mean_conf: number; low_conf_tokens: number };
  issues: string[];
  read_status: "complete" | "partial" | "unreadable" | "error";
  elapsed_ms: number;
  /** "docx", "heic" or "image" when the file was not a PDF. */
  source_format?: string;
  /** Run-log notes, such as "Converted from Word to a PDF before reading". */
  notes?: string[];
  /** Set when the file is not read at all, with the plain reason (old Word format, a zip, ...). */
  hold_reason?: string;
  /** Set when only some pages were read (a document kept from a combined PDF). */
  page_range?: [number, number];
  /** One entry per document found in the file. A single document has one entry and no result. */
  documents?: DocintelDocument[];
  /** Pages of a combined file that could not be placed in a document: they go to a person. */
  held_pages?: { pages: number[]; reason: string }[];
  /** A scanned statement that failed its self-checks is read once more at 400 dpi; both attempts. */
  read_attempts?: { attempt: number; dpi: number | null; method: string; checks_passed?: number; checks_total?: number; read_status?: string; used?: boolean; error?: string }[];
  /** Pages that look handwritten, and printed pages with handwritten notes. */
  handwriting?: { handwritten_pages: number[]; note_pages: number[] };
  statement?: {
    institution: string;
    holder: string;
    account_number: string;
    subtype: string;
    period_start: string | null;
    period_end: string | null;
    period_text: string;
    accounts: DocintelAccount[];
  };
  paystub?: { fields: Record<string, string | number | boolean | null | string[]>; provenance?: Record<string, DocintelPlace> };
  w2?: { fields: Record<string, string | number | null | Record<string, string>>; provenance?: Record<string, DocintelPlace> };
  tax_transcript?: { fields: Record<string, string | number | null>; provenance?: Record<string, DocintelPlace> };
}

/**
 * Find a Python that can run docintel. Windows names it `python` (or the `py` launcher),
 * macOS and Linux usually `python3`. LENDARCH_PYTHON always wins when set.
 * Each candidate is probed once by importing docintel and its main libraries;
 * the first that works is remembered for the rest of the process.
 */
let resolvedPython: string | null = null;
let probeError = "";

function candidates(): string[] {
  if (process.env.LENDARCH_PYTHON) return [process.env.LENDARCH_PYTHON];
  return process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"];
}

function probe(cmd: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      cmd,
      ["-c", "import docintel, pdfplumber, pytesseract, cv2; print('ok')"],
      { cwd: fromRoot(), timeout: 60_000, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error && stdout.includes("ok")) resolve(null);
        else resolve(`${cmd}: ${(stderr || error?.message || "no output").trim().split("\n").slice(-1)[0]}`);
      },
    );
  });
}

export async function resolvePython(): Promise<string> {
  if (resolvedPython) return resolvedPython;
  const errors: string[] = [];
  for (const cmd of candidates()) {
    const problem = await probe(cmd);
    if (!problem) {
      resolvedPython = cmd;
      return cmd;
    }
    errors.push(problem);
  }
  probeError = errors.join(" | ");
  throw new Error(
    `No working Python found for docintel (${probeError}). Install Python, run \`pip install -r requirements.txt\`, or set LENDARCH_PYTHON to your Python command.`,
  );
}

export function docintelAvailable(): boolean {
  return fs.existsSync(fromRoot("docintel", "__main__.py"));
}

/** Read one file (or only pages first..last of it). Resolves with the parsed JSON, or rejects with a readable error. */
export async function runDocintel(fullPath: string, pageRange?: [number, number]): Promise<DocintelResult> {
  const url = process.env.DOCINTEL_URL;
  if (url) {
    const body = new FormData();
    body.append("file", new Blob([fs.readFileSync(fullPath)]), fullPath.split(/[\\/]/).pop() ?? "upload");
    const response = await fetch(`${url.replace(/\/$/, "")}/v1/extract`, { method: "POST", body });
    if (!response.ok) throw new Error(`docintel HTTP ${response.status}`);
    return (await response.json()) as DocintelResult;
  }
  const cmd = await resolvePython();
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      ["-m", "docintel", "extract", fullPath, ...(pageRange ? ["--pages", `${pageRange[0]}-${pageRange[1]}`] : [])],
      { cwd: fromRoot(), timeout: 180_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`docintel failed: ${error.message}${stderr ? ` ${stderr.slice(0, 400)}` : ""}`));
          return;
        }
        let parsed: DocintelResult;
        try {
          parsed = JSON.parse(stdout) as DocintelResult;
        } catch {
          reject(new Error(`docintel returned output that is not JSON: ${stdout.slice(0, 200)}`));
          return;
        }
        // The CLI reports a failed read as {read_status: "error", issues: [...]} with no pages.
        if (parsed.read_status === "error" || !Array.isArray(parsed.pages)) {
          const why = (parsed.issues ?? []).join(" ") || "unknown error";
          const hint = /TesseractNotFound/.test(why) ? " Install Tesseract OCR and add it to PATH, then open a new terminal." : "";
          reject(new Error(`${why}${hint}`));
          return;
        }
        resolve(parsed);
      },
    );
  });
}

export interface DocintelPageWords {
  number: number;
  source: "text_layer" | "ocr";
  text: string;
}

function runPython(args: string[], encoding: "utf8" | "buffer", timeout: number): Promise<string | Buffer> {
  return resolvePython().then(
    (cmd) =>
      new Promise((resolve, reject) => {
        execFile(
          cmd,
          ["-m", "docintel", ...args],
          { cwd: fromRoot(), timeout, maxBuffer: 64 * 1024 * 1024, windowsHide: true, encoding },
          (error, stdout, stderr) => {
            if (error) reject(new Error(`docintel ${args[0]} failed: ${error.message}${stderr ? ` ${String(stderr).slice(0, 400)}` : ""}`));
            else resolve(stdout as string | Buffer);
          },
        );
      }),
  );
}

/**
 * The words on each page as docintel saw them (OCR for scans), even when the document failed its
 * self-checks. Figures a vision model reads from a scan are checked against this text.
 */
export async function docintelWords(fullPath: string): Promise<DocintelPageWords[]> {
  const out = (await runPython(["words", fullPath], "utf8", 180_000)) as string;
  const parsed = JSON.parse(out) as { pages?: DocintelPageWords[] };
  return Array.isArray(parsed.pages) ? parsed.pages : [];
}

/** A photo (HEIC, TIFF, ...) as an upright JPEG, quality 92, so the photo gate can measure it. */
export async function docintelToJpeg(fullPath: string): Promise<Buffer> {
  return (await runPython(["to-jpeg", fullPath], "buffer", 60_000)) as Buffer;
}

/** The documents found in a file (a combined PDF has several), without reading their figures. */
export async function docintelSplit(fullPath: string): Promise<DocintelSplit> {
  return JSON.parse((await runPython(["split", fullPath], "utf8", 300_000)) as string) as DocintelSplit;
}

/** Unpack a zip safely into outDir (zip slip, size, ratio and nesting limits are enforced in Python). */
export async function docintelUnzip(zipPath: string, outDir: string, maxFiles: number, maxMb: number): Promise<DocintelUnzip> {
  const out = await runPython(["unzip", zipPath, outDir, "--max-files", String(maxFiles), "--max-mb", String(maxMb)], "utf8", 300_000);
  return JSON.parse(out as string) as DocintelUnzip;
}

export { DOCUMENT_TYPES } from "./file-types";

/** First bytes: is this an iPhone photo (HEIC), whatever its name? Bytes 4 to 8 are "ftyp", 8 to 12 the brand. */
export function isHeicBytes(head: Buffer): boolean {
  return head.length >= 12 && head.subarray(4, 8).toString("latin1") === "ftyp" && ["heic", "heix", "heif", "mif1", "heim", "heis", "hevc", "hevx", "msf1"].includes(head.subarray(8, 12).toString("latin1"));
}

/** One page as a PNG (a photo is returned upright), for a vision model on this computer. */
export async function renderPage(fullPath: string, page: number, dpi = 150): Promise<Buffer> {
  return (await runPython(["render", fullPath, "--page", String(page), "--dpi", String(dpi)], "buffer", 60_000)) as Buffer;
}

const num = (value: unknown): number => (value === null || value === undefined || value === "" ? Number.NaN : Number(value));

/** Convert every account on a docintel statement into the engine's BankStatement shape. */
export function toStatements(result: DocintelResult, docId: string, fileRef: string): BankStatement[] {
  const st = result.statement;
  if (!st) return [];
  const month = (st.period_end ?? "").slice(0, 7);
  return st.accounts.map((acct, index) => {
    const transactions: BankTransaction[] = acct.transactions.map((txn) => ({
      date: txn.date,
      month: txn.date ? txn.date.slice(0, 7) : month,
      description: txn.description,
      amount: num(txn.amount),
      category: txn.classification?.category,
      treatment: txn.classification?.treatment,
      payerKey: txn.payer_key,
      provenance: txn.provenance,
      conf: Math.round((typeof txn.confidence === "number" ? txn.confidence : 1) * 100),
    }));
    const credits = Number.isFinite(num(acct.printed_total_credits)) ? num(acct.printed_total_credits) : num(acct.computed_total_credits);
    const debits = Number.isFinite(num(acct.printed_total_debits)) ? num(acct.printed_total_debits) : num(acct.computed_total_debits);
    return {
      docId: st.accounts.length > 1 ? `${docId}#${index + 1}` : docId,
      fileRef,
      holder: st.holder,
      account: acct.account_number || st.account_number,
      subtype: (["checking", "savings"].includes(acct.subtype) ? acct.subtype : "other") as BankStatement["subtype"],
      periodLabel: st.period_text || `${st.period_start} to ${st.period_end}`,
      month,
      beginning: num(acct.opening_balance),
      credits: Math.abs(credits),
      debits: Math.abs(debits),
      ending: num(acct.closing_balance),
      transactions,
      pageCount: result.pages.length,
      integrity: acct.integrity.status,
      checks: acct.checks,
      periodStart: st.period_start ?? undefined,
      periodEnd: st.period_end ?? undefined,
      endingPlace: acct.closing_provenance ? { ...acct.closing_provenance, conf: result.quality?.ocr ? Math.round((result.quality.min_conf ?? 0) * 100) : 100 } : undefined,
    };
  });
}

/** Form provenance as figure places. A text-layer figure is 100; an OCR figure without its own score gets the page's lowest. */
function placesOf(prov: Record<string, DocintelPlace> | undefined, result: DocintelResult): Record<string, FigurePlace> {
  const out: Record<string, FigurePlace> = {};
  const fallback = result.quality?.ocr ? Math.round((result.quality.min_conf ?? 0) * 100) : 100;
  for (const [name, place] of Object.entries(prov ?? {})) {
    if (!place || typeof place.page !== "number") continue;
    out[name] = { page: place.page, box: place.box ?? [], conf: typeof place.conf === "number" ? place.conf : fallback };
  }
  return out;
}

export function toPaystub(result: DocintelResult, docId: string, fileRef: string): Paystub | null {
  const f = result.paystub?.fields;
  if (!f) return null;
  return {
    docId,
    fileRef,
    employee: String(f.employee ?? ""),
    employer: String(f.employer ?? ""),
    payDate: String(f.pay_date ?? ""),
    frequency: String(f.frequency || "MONTHLY"),
    base: Math.abs(num(f.base)),
    overtime: Math.abs(num(f.overtime) || 0),
    bonus: Math.abs(num(f.bonus) || 0),
    gross: Math.abs(num(f.gross)),
    net: Math.abs(num(f.net)),
    oneTime: Boolean(f.one_time),
    hasYtd: Boolean(f.has_ytd),
    baseYtd: Number.isFinite(num(f.base_ytd)) ? num(f.base_ytd) : undefined,
    overtimeYtd: Number.isFinite(num(f.overtime_ytd)) ? num(f.overtime_ytd) : undefined,
    bonusYtd: Number.isFinite(num(f.bonus_ytd)) ? num(f.bonus_ytd) : undefined,
    commission: Math.abs(num(f.commission) || 0),
    commissionYtd: Number.isFinite(num(f.commission_ytd)) ? num(f.commission_ytd) : undefined,
    grossYtd: Number.isFinite(num(f.gross_ytd)) ? num(f.gross_ytd) : undefined,
    period: Array.isArray(f.period) && f.period.length === 2 ? [String(f.period[0]), String(f.period[1])] : undefined,
    hours: Number.isFinite(num(f.hours)) && num(f.hours) > 0 ? num(f.hours) : undefined,
    rate: Number.isFinite(num(f.rate)) && num(f.rate) > 0 ? num(f.rate) : undefined,
    hoursYtd: Number.isFinite(num(f.hours_ytd)) && num(f.hours_ytd) > 0 ? num(f.hours_ytd) : undefined,
    places: placesOf(result.paystub?.provenance, result),
  };
}

export function toW2(result: DocintelResult, docId: string, fileRef: string): W2Form | null {
  const f = result.w2?.fields;
  if (!f) return null;
  return {
    docId,
    fileRef,
    taxYear: Number(f.tax_year),
    ein: String(f.ein ?? ""),
    employer: String(f.employer ?? ""),
    employee: String(f.employee ?? ""),
    wages: Math.abs(num(f.wages)),
    memo: String(f.memo ?? ""),
    variable: Object.fromEntries(
      Object.entries((f.variable as unknown as Record<string, string>) ?? {}).map(([k, v]) => [k, Number(v)]),
    ),
    medicareWages: Number.isFinite(num(f.medicare_wages)) && num(f.medicare_wages) > 0 ? num(f.medicare_wages) : undefined,
    places: placesOf(result.w2?.provenance, result),
  };
}

/** Plain-language trace lines for the run log. */
export function docintelTrace(result: DocintelResult, docId: string): { step: string; detail: string }[] {
  const lines: { step: string; detail: string }[] = [];
  const sources = [...new Set((result.pages ?? []).map((page) => (page.source === "ocr" ? "OCR" : "text layer")))].join(" + ");
  lines.push({
    step: "Document intelligence",
    detail: `${docId}: ${result.document_type.replace("_", " ")} (type confidence ${result.type_confidence}), ${(result.pages ?? []).length} page(s) read from the ${sources} in ${result.elapsed_ms} ms.`,
  });
  if (result.notes?.length) {
    lines.push({ step: "Document intelligence", detail: `${docId}: ${result.notes.join(". ")}.` });
  }
  for (const a of result.read_attempts ?? []) {
    lines.push({
      step: "Scan retry",
      detail: `${docId} attempt ${a.attempt} (${a.method}${a.dpi ? `, ${a.dpi} dpi` : ""}): ${a.error ? `failed, ${a.error}` : `${a.checks_passed ?? 0} of ${a.checks_total ?? 0} self-checks passed`}. ${a.used ? "This reading was used." : "Not used."}`,
    });
  }
  if (result.handwriting?.handwritten_pages.length) {
    lines.push({ step: "Handwriting", detail: `${docId}: page ${result.handwriting.handwritten_pages.join(", ")} looks handwritten (most words read below 55% OCR confidence).` });
  }
  if (result.handwriting?.note_pages.length) {
    lines.push({ step: "Handwriting", detail: `${docId}: handwritten notes found on page ${result.handwriting.note_pages.join(", ")}. The printed reading is kept.` });
  }
  if (result.quality?.ocr) {
    lines.push({
      step: "Document intelligence",
      detail: `OCR confidence on printed amounts: lowest ${result.quality.min_conf}, mean ${result.quality.mean_conf}; ${result.quality.low_conf_tokens} of ${result.quality.money_tokens} below the floor.`,
    });
  }
  for (const acct of result.statement?.accounts ?? []) {
    const failed = acct.checks.filter((check) => !check.passed).map((check) => `${check.check} (expected ${check.expected}, got ${check.computed})`);
    lines.push({
      step: "Self-check",
      detail: `${acct.subtype} ${acct.account_number}: opening ${acct.opening_balance}, closing ${acct.closing_balance}, ${acct.transactions.length} rows. ${acct.checks.length - failed.length}/${acct.checks.length} checks passed${failed.length ? `; failed: ${failed.join("; ")}` : ""}. Integrity: ${acct.integrity.status}. ${acct.integrity.detail}`,
    });
    const excluded = acct.transactions.filter((txn) => Number(txn.amount) > 0 && txn.classification?.treatment.startsWith("excluded"));
    if (excluded.length) {
      lines.push({
        step: "Row classification",
        detail: `Credits that are not income: ${excluded.map((txn) => `${txn.description} ${txn.amount} (${txn.classification!.category}, ${txn.classification!.reason})`).join("; ")}.`,
      });
    }
  }
  for (const issue of result.issues ?? []) lines.push({ step: "Document intelligence", detail: issue });
  return lines;
}
