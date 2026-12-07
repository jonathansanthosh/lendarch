"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { CalcSheets } from "@/components/CalcSheets";
import { followRun } from "@/lib/follow-run";
import type { LiveRunSnapshot } from "@/lib/live-run-types";
import { reasonText, stageOf, STAGE_LABEL, type Stage } from "@/lib/reasons";
import type { LoanPackage, UnderwritingWorksheet } from "@/lib/types";
import { ACCEPT, mimeFor } from "@/lib/file-types";

/* ---------- document types and the guess from a file name ---------- */

const DOC_TYPES: { value: string; label: string }[] = [
  { value: "PAYSTUB", label: "Paystub" },
  { value: "W2", label: "W-2" },
  { value: "BANK_STATEMENT", label: "Bank statement" },
  { value: "TAX_TRANSCRIPT", label: "IRS tax transcript" },
  { value: "OTHER", label: "Not sure (the reader will tell)" },
];
const typeLabel = (v: string) => DOC_TYPES.find((t) => t.value === v)?.label ?? v;

/** A first guess only. The reader decides what each page really is, so a wrong guess cannot change the decision. */
function guessType(name: string): string {
  const n = name.toLowerCase();
  if (/pay\s*stub|paystub|pay[_ -]?slip|earnings/.test(n)) return "PAYSTUB";
  if (/\bw-?2\b|_w2[_.]|w2_/.test(n)) return "W2";
  if (/transcript|1040|tax[_ -]?return/.test(n)) return "TAX_TRANSCRIPT";
  if (/statement|stmt|bank|checking|savings/.test(n)) return "BANK_STATEMENT";
  // Statements are often named by month, e.g. A01_202609_digital.pdf
  if (/(?:^|[^0-9])20\d{2}(?:0[1-9]|1[0-2])(?:[^0-9]|$)/.test(n)) return "BANK_STATEMENT";
  return "OTHER";
}

const ACCEPTED = /\.(pdf|jpe?g|png|tiff?|heic|heif|docx|zip)$/i;

/* ---------- what docintel found inside each file ---------- */

/** One document found in an uploaded file: a combined PDF holds several, a zip holds files. */
interface FoundDoc {
  key: string;
  fileRef: string;
  name: string;
  /** Detected from the words on the pages: bank_statement, paystub, w2, tax_transcript, unreadable. */
  detected: string;
  /** Only set when the file holds more than one document. */
  pages?: [number, number];
  fromZip?: string;
  zipEntry?: string;
  removed?: boolean;
}

const DETECTED_LABEL: Record<string, string> = {
  bank_statement: "Bank statement",
  paystub: "Paystub",
  w2: "W-2",
  tax_transcript: "IRS tax transcript",
  unreadable: "Not identified",
};
const DETECTED_TO_TYPE: Record<string, string> = { bank_statement: "BANK_STATEMENT", paystub: "PAYSTUB", w2: "W2", tax_transcript: "TAX_TRANSCRIPT" };

async function inspectFile(fileRef: string, name: string, fromZip?: string, zipEntry?: string): Promise<{ found: FoundDoc[]; held: string[] }> {
  const res = await fetch(`/api/uploads/inspect?file=${encodeURIComponent(fileRef)}`);
  const body = (await res.json()) as { documents?: { pages: [number, number]; document_type: string }[]; held?: { reason: string }[] };
  const key = () => `${fileRef}-${Math.random().toString(36).slice(2, 7)}`;
  if (!res.ok || !body.documents) return { found: [{ key: key(), fileRef, name, detected: "unknown", fromZip, zipEntry }], held: [] };
  const many = body.documents.length > 1 || (body.held?.length ?? 0) > 0;
  return {
    found: body.documents.map((d) => ({ key: key(), fileRef, name, detected: d.document_type, pages: many ? d.pages : undefined, fromZip, zipEntry })),
    held: (body.held ?? []).map((h) => h.reason),
  };
}

/* ---------- per-document progress, read from the live run ---------- */

type DocStatus = "waiting" | "uploading" | "uploaded" | "reading" | "accepted" | "held" | "rejected" | "failed";
const STATUS_TEXT: Record<DocStatus, { text: string; cls: string }> = {
  waiting: { text: "Waiting", cls: "neutral" },
  uploading: { text: "Uploading", cls: "info" },
  uploaded: { text: "Uploaded", cls: "neutral" },
  reading: { text: "Reading", cls: "info" },
  accepted: { text: "Accepted", cls: "pass" },
  held: { text: "Held", cls: "warn" },
  rejected: { text: "Contradicts itself", cls: "fail" },
  failed: { text: "Upload failed", cls: "fail" },
};

interface DocRow {
  key: string;
  file: File;
  type: string;
  status: DocStatus;
  fileRef?: string;
  reader?: string;
  reason?: string;
  /** What docintel found inside the file, after it was uploaded. */
  found?: FoundDoc[];
  /** Pages or zip entries that could not be used, with the plain reason. */
  heldNotes?: string[];
  checking?: boolean;
}

function readerName(raw: string): string {
  const r = raw.toLowerCase();
  if (r.includes("ollama") || r.includes("qwen")) return "Qwen (on this computer)";
  if (r.includes("ocr")) return "OCR";
  if (r.includes("text layer")) return "Text layer";
  if (r.includes("image check")) return "Photo check";
  return raw;
}

/**
 * Follow the engine's own log: which document is being read, by what, and what it decided.
 * The engine logs a document after reading it, and reads them in order, so while the run is going
 * the first document with no result yet is the one being read now.
 */
function progressFromLines(run: LiveRunSnapshot, docCount: number): Record<string, { status: DocStatus; reader?: string; reason?: string }> {
  const out = progressFromLog(run);
  if (run.status === "running") {
    for (let i = 1; i <= docCount; i++) {
      const id = `DOC-${String(i).padStart(2, "0")}`;
      if (!out[id] || out[id].status === "reading") {
        out[id] = { ...out[id], status: "reading" };
        break;
      }
    }
  }
  return out;
}

function progressFromLog(run: LiveRunSnapshot): Record<string, { status: DocStatus; reader?: string; reason?: string }> {
  const out: Record<string, { status: DocStatus; reader?: string; reason?: string }> = {};
  let current = "";
  for (const line of run.lines) {
    if (line.phase !== "processing") continue;
    const m = line.message;
    const doc = m.match(/^(?:Document intelligence|Image confidence|Language model|Document model): .*?\b(DOC-\d+)\b/);
    if (doc && (/^Document intelligence: DOC-/.test(m) || /Scoring DOC-/.test(m) || /read DOC-/.test(m))) {
      current = doc[1];
      out[current] = { ...out[current], status: "reading" };
    }
    if (!current) continue;
    if (/^Document intelligence: DOC-.*read from the text layer/.test(m)) out[current].reader = "Text layer";
    else if (/^Document intelligence: DOC-.*read from the OCR/.test(m)) out[current].reader = "OCR";
    else if (/^(?:Language model|Document model): .*read DOC-/.test(m)) out[current].reader = "Qwen (on this computer)";
    if (/^Reader decision: Accepted/.test(m)) out[current].status = "accepted";
    const held = m.match(/^Reader decision: (?:Not accepted: )?(.*)$/);
    if (held && !/^Reader decision: Accepted/.test(m)) out[current] = { ...out[current], status: "held", reason: held[1] };
  }
  return out;
}

/* ---------- step 1 form ---------- */

interface Basics {
  name: string;
  employment: string;
  loanId: string;
  purpose: string;
  program: string;
  loanAmount: string;
  price: string;
  piti: string;
  closingCosts: string;
  statedIncome: string;
  applicationDate: string;
  debts: { creditor: string; payment: string }[];
}

const EMPTY: Basics = {
  name: "",
  employment: "EMPLOYED",
  loanId: "",
  purpose: "PURCHASE",
  program: "",
  loanAmount: "",
  price: "",
  piti: "",
  closingCosts: "",
  statedIncome: "",
  applicationDate: "",
  debts: [],
};

const money = (s: string) => Number(s.replace(/[$,\s]/g, ""));
const isMoney = (s: string, allowZero = false) => s.trim() !== "" && Number.isFinite(money(s)) && (allowZero ? money(s) >= 0 : money(s) > 0);

function validate(b: Basics): Record<string, string> {
  const e: Record<string, string> = {};
  if (!b.name.trim()) e.name = "Enter the borrower's full name.";
  if (!b.program) e.program = "Choose the program.";
  if (!isMoney(b.loanAmount)) e.loanAmount = "Enter the loan amount, for example 255,082.45.";
  if (!isMoney(b.price)) e.price = b.purpose === "PURCHASE" ? "Enter the purchase price." : "Enter the property value.";
  if (!isMoney(b.piti)) e.piti = "Enter the monthly housing payment (principal, interest, taxes and insurance).";
  if (!isMoney(b.closingCosts, true)) e.closingCosts = "Enter the estimated closing costs, or 0.";
  if (b.statedIncome.trim() && !isMoney(b.statedIncome)) e.statedIncome = "Enter a monthly amount, or leave it empty.";
  b.debts.forEach((d, i) => {
    if (!d.creditor.trim()) e[`debt${i}c`] = "Enter who the debt is owed to.";
    if (!isMoney(d.payment)) e[`debt${i}p`] = "Enter the monthly payment.";
  });
  return e;
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && <span className="help" id={`${id}-hint`}>{hint}</span>}
      {children}
      {error && <span className="field-error" id={`${id}-error`} role="alert">{error}</span>}
    </div>
  );
}

const describedBy = (id: string, errors: Record<string, string>, hint = false) =>
  [hint ? `${id}-hint` : "", errors[id] ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;

/* ---------- page ---------- */

/** What was found inside one uploaded file, each with its type, pages and source, and what was held. */
function FoundList({ row, onToggle }: { row: DocRow; onToggle: (key: string) => void }) {
  const found = row.found ?? [];
  const several = found.length > 1 || !!found[0]?.fromZip || !!found[0]?.pages;
  if (!several && !(row.heldNotes?.length ?? 0)) {
    return found[0] && found[0].detected !== "unknown" ? <div className="help">Reader sees: {DETECTED_LABEL[found[0].detected] ?? found[0].detected}</div> : null;
  }
  return (
    <div className="found-list">
      <div className="help">
        Found {found.length} document{found.length === 1 ? "" : "s"}
        {row.heldNotes?.length ? `, ${row.heldNotes.length} item${row.heldNotes.length === 1 ? "" : "s"} held` : ""}:
      </div>
      <ul>
        {found.map((f) => (
          <li key={f.key} className={f.removed ? "removed" : ""}>
            <span>
              <strong>{DETECTED_LABEL[f.detected] ?? "Not checked"}</strong>
              {f.pages ? `, ${f.pages[0] === f.pages[1] ? `page ${f.pages[0]}` : `pages ${f.pages[0]} to ${f.pages[1]}`}` : ""}
              {f.fromZip ? `, ${f.name} (from ${f.fromZip})` : f.pages ? ` of ${f.name}` : ""}
              {f.removed ? " (removed, will not be sent)" : ""}
            </span>
            <button type="button" className="secondary small" onClick={() => onToggle(f.key)} aria-label={`${f.removed ? "Put back" : "Remove"} ${DETECTED_LABEL[f.detected] ?? "document"}${f.pages ? ` pages ${f.pages[0]} to ${f.pages[1]}` : ""} ${f.fromZip ? f.name : ""}`}>
              {f.removed ? "Put back" : "Remove"}
            </button>
          </li>
        ))}
        {(row.heldNotes ?? []).map((note) => (
          <li key={note} className="held-note">
            <span className="badge warn">Held</span> {note}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function NewLoanPage() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [basics, setBasics] = useState<Basics>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [programs, setPrograms] = useState<{ key: string; label: string }[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [dropError, setDropError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [worksheet, setWorksheet] = useState<UnderwritingWorksheet | null>(null);
  const [runError, setRunError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    fetch("/api/guidelines")
      .then((r) => r.json())
      .then((body: { guidelines: Record<string, { investor_name: string }> }) => {
        const list = Object.entries(body.guidelines).map(([key, g]) => ({
          key,
          label: `${g.investor_name}: ${key.split(":")[1].replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}`,
        }));
        setPrograms(list);
        setBasics((b) => (b.program ? b : { ...b, program: list[0]?.key ?? "" }));
      });
  }, []);

  // Move focus to the step heading so keyboard and screen reader users land at the start of each step.
  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const set = <K extends keyof Basics>(k: K, v: Basics[K]) => {
    setBasics((b) => ({ ...b, [k]: v }));
    // An error goes away as soon as the field it belongs to is edited.
    setErrors((e) => {
      const keep = Object.fromEntries(Object.entries(e).filter(([key]) => (k === "debts" ? !key.startsWith("debt") : key !== k)));
      return Object.keys(keep).length === Object.keys(e).length ? e : keep;
    });
  };

  function next1() {
    const e = validate(basics);
    setErrors(e);
    if (Object.keys(e).length) {
      const first = Object.keys(e)[0];
      document.getElementById(first.startsWith("debt") ? `debt-${first.match(/\d+/)![0]}-${first.endsWith("c") ? "creditor" : "payment"}` : first)?.focus();
      return;
    }
    setStep(2);
  }

  function addFiles(list: FileList | File[]) {
    const files = Array.from(list);
    const bad = files.filter((f) => !ACCEPTED.test(f.name));
    setDropError(
      bad.length
        ? `Not added: ${bad.map((f) => f.name).join(", ")}. ${bad.some((f) => /\.doc$/i.test(f.name)) ? "Older Word files (.doc) must be saved as .docx or PDF first. " : ""}The desk reads PDF, Word (.docx), JPEG, PNG, TIFF, iPhone photos (HEIC) and zip files.`
        : "",
    );
    const good = files.filter((f) => ACCEPTED.test(f.name));
    const fresh = good
      .filter((f) => !docs.some((x) => x.file.name === f.name && x.file.size === f.size))
      .map((f) => ({ key: `${f.name}-${f.size}-${Math.random().toString(36).slice(2, 7)}`, file: f, type: guessType(f.name), status: "waiting" as DocStatus, checking: true }));
    setDocs((d) => [...d, ...fresh]);
    for (const row of fresh) void prepare(row);
  }

  const update = (key: string, patch: Partial<DocRow>) => setDocs((d) => d.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  /** Upload a file as soon as it is added, then list what is inside it (zip files, combined PDFs). */
  async function prepare(row: DocRow) {
    update(row.key, { status: "uploading" });
    try {
      const data = new FormData();
      data.append("file", row.file);
      const res = await fetch("/api/uploads", { method: "POST", body: data });
      const body = (await res.json()) as { file_ref?: string; error?: string; files?: { file_ref: string; name: string; entry: string }[]; held?: { reason: string }[] };
      if (!res.ok || !body.file_ref) {
        update(row.key, { status: "failed", reason: body.error ?? "The upload failed.", checking: false });
        return;
      }
      update(row.key, { status: "uploaded", fileRef: body.file_ref });
      const found: FoundDoc[] = [];
      const heldNotes: string[] = (body.held ?? []).map((h) => h.reason);
      const parts = body.files ? body.files.map((f) => ({ ref: f.file_ref, name: f.name, entry: f.entry })) : [{ ref: body.file_ref, name: row.file.name, entry: "" }];
      for (const part of parts) {
        const got = await inspectFile(part.ref, part.name, body.files ? row.file.name : undefined, part.entry || undefined);
        found.push(...got.found);
        heldNotes.push(...got.held);
      }
      update(row.key, { found, heldNotes, checking: false });
    } catch {
      update(row.key, { status: "failed", reason: "The file could not be uploaded. Is the desk still running?", checking: false });
    }
  }

  /** Each document that will be sent: one per kept found document, or the whole file. */
  function packageEntries(rows: DocRow[]) {
    return rows.flatMap((row) => {
      if (!row.found) return [{ row, found: null as FoundDoc | null }];
      return row.found.filter((f) => !f.removed).map((f) => ({ row, found: f as FoundDoc | null }));
    });
  }

  async function decide() {
    setDeciding(true);
    setRunError("");
    setWorksheet(null);
    const rows: DocRow[] = docs.map((d) => ({ ...d, status: "waiting" as DocStatus, reader: undefined, reason: undefined }));
    setDocs(rows);
    try {
      // 1. Upload any file that was not uploaded when it was added.
      const refs: string[] = [];
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (row.fileRef) {
          refs.push(row.fileRef);
          update(row.key, { status: "uploaded" });
          continue;
        }
        setAnnounce(`Uploading ${i + 1} of ${rows.length}: ${row.file.name}`);
        update(row.key, { status: "uploading" });
        const data = new FormData();
        data.append("file", row.file);
        const res = await fetch("/api/uploads", { method: "POST", body: data });
        const body = await res.json();
        if (!res.ok) {
          update(row.key, { status: "failed", reason: body.error });
          throw new Error(`${row.file.name} could not be uploaded: ${body.error}`);
        }
        refs.push(body.file_ref);
        rows[i] = { ...row, fileRef: body.file_ref };
        update(row.key, { status: "uploaded", fileRef: body.file_ref });
      }
      const entries = packageEntries(rows);
      const docIds = entries.map((_, i) => `DOC-${String(i + 1).padStart(2, "0")}`);

      // 2. Build the loan package and send it to the same underwrite endpoint the other pages use.
      const [investor, product] = basics.program.split(":");
      const pkg: LoanPackage = {
        package_metadata: {
          loan_id: basics.loanId.trim() || `LN-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          source_system: "LendArch desk (New loan)",
          submission_timestamp: new Date().toISOString(),
          lender_id: "DESK",
          target_investor: investor,
          product_code: product,
          ...(basics.applicationDate ? { application_date: basics.applicationDate } : {}),
        },
        loan_terms: {
          loan_purpose: basics.purpose,
          loan_amount: money(basics.loanAmount),
          property_purchase_price: money(basics.price),
          estimated_closing_costs: money(basics.closingCosts),
          proposed_monthly_payment_piti: { total_piti: money(basics.piti) },
        },
        applicants: [
          {
            applicant_id: "APP-01",
            role: "PRIMARY_BORROWER",
            full_name: basics.name.trim(),
            stated_employment_status: basics.employment,
            on_property_title: true,
            ...(basics.statedIncome.trim() ? { pos_stated_monthly_income: money(basics.statedIncome) } : {}),
          },
        ],
        credit_bureau_liabilities: {
          bureau_source: "Entered on the desk",
          tradelines: basics.debts.map((d, i) => ({
            tradeline_id: `TRD-${String(i + 1).padStart(2, "0")}`,
            creditor: d.creditor.trim(),
            monthly_payment: money(d.payment),
            applicant_id: "APP-01",
          })),
        },
        verification_evidence: {
          tier_1_digital_feeds: [],
          tier_2_uploaded_documents: entries.map(({ row, found }, i) => ({
            doc_id: docIds[i],
            applicant_id: "APP-01",
            // A found document's type comes from its content; the officer's pick is kept for whole files.
            pos_upload_label: found && DETECTED_TO_TYPE[found.detected] ? DETECTED_TO_TYPE[found.detected] : row.type,
            mime_type: mimeFor(found?.name ?? row.file.name),
            file_ref: found?.fileRef ?? row.fileRef ?? refs[rows.indexOf(row)],
            ...(found?.pages ? { page_range: found.pages } : {}),
            ...(found?.fromZip ? { source_zip: found.fromZip, zip_entry: found.zipEntry } : {}),
          })),
        },
      } as LoanPackage;

      setAnnounce("All documents uploaded. Reading them now.");
      const res = await fetch("/api/underwrite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ loan_package: pkg, source: "desk-new-loan" }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "The loan could not be decided.");

      // 3. Follow the live run and show each document's status as the engine reports it.
      let lastAnnounced = "";
      // A file can be sent as several documents (a zip, a combined PDF): show the file's overall progress.
      const idsOf = (row: DocRow) => docIds.filter((_, i) => entries[i].row.key === row.key);
      const rank: Record<DocStatus, number> = { failed: 7, rejected: 6, held: 5, reading: 4, accepted: 3, uploaded: 2, uploading: 1, waiting: 0 };
      const finished = await followRun(body.runId, (run) => {
        const progress = progressFromLines(run, docIds.length);
        setDocs((d) =>
          d.map((x) => {
            const ps = idsOf(x).map((id) => progress[id]).filter(Boolean);
            if (!ps.length) return x;
            const done = ps.length === idsOf(x).length && ps.every((p) => p.status !== "reading");
            const worst = ps.reduce((a, b) => (rank[b.status] > rank[a.status] ? b : a));
            const status: DocStatus = ps.some((p) => p.status === "reading") || !done ? "reading" : worst.status;
            return { ...x, status, reader: worst.reader ?? x.reader, reason: worst.reason };
          }),
        );
        const readingIndex = docIds.findIndex((id) => progress[id]?.status === "reading");
        const doneCount = Object.values(progress).filter((p) => p.status !== "reading").length;
        const readingName = readingIndex >= 0 ? (entries[readingIndex].found?.name ?? entries[readingIndex].row.file.name) : "";
        const message =
          readingIndex >= 0
            ? `Reading ${readingIndex + 1} of ${docIds.length}: ${readingName}`
            : doneCount >= docIds.length
              ? "All documents read. Checking income, debts and assets against the program rules."
              : "Reading the documents.";
        if (message !== lastAnnounced) {
          lastAnnounced = message;
          setAnnounce(message);
        }
      });
      if (finished.status === "error" || !finished.worksheet) throw new Error(finished.error ?? "The loan could not be decided.");

      // The worksheet is the final word on every document.
      const ws = finished.worksheet;
      setDocs((d) =>
        d.map((x) => {
          const ids = idsOf(x);
          const evs = (ws.evidence ?? []).filter((e) => ids.some((id) => e.id === id || e.id.startsWith(`${id}.`)));
          if (!evs.length) return x;
          const base = x.file.name.replace(/[^A-Za-z0-9._-]/g, "_");
          const request = (ws.borrower_requests ?? []).find((r) => r.includes(base) || evs.some((e) => r.includes(e.file_ref.split("/").pop() ?? "")));
          const worst = evs.find((e) => e.status === "rejected") ?? evs.find((e) => e.status === "held") ?? evs[0];
          const status: DocStatus = worst.status === "used" ? "accepted" : worst.status === "rejected" ? "rejected" : worst.status === "held" ? "held" : x.status;
          return { ...x, status, reader: readerName(worst.read_by), reason: status === "accepted" ? undefined : request ?? x.reason ?? worst.summary };
        }),
      );
      setWorksheet(ws);
      const label = STAGE_LABEL[stageOf(ws)];
      const title = reasonText(ws.reason_code).title;
      setAnnounce(`Decided: ${label}.${title !== label ? ` ${title}.` : ""}`);
    } catch (error) {
      setRunError((error as Error).message);
      setAnnounce(`Stopped: ${(error as Error).message}`);
    } finally {
      setDeciding(false);
    }
  }

  const stage: Stage | null = worksheet ? stageOf(worksheet) : null;
  const total = useMemo(() => money(basics.piti || "0") + basics.debts.reduce((s, d) => s + (money(d.payment || "0") || 0), 0), [basics.piti, basics.debts]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>New loan</h1>
          <p className="lede">Enter the loan, add the borrower&apos;s documents, and the desk decides it with the same rules as every other file.</p>
        </div>
      </div>

      <ol className="wizard-steps" aria-label="Steps">
        {["Borrower and loan", "Documents", "Decide"].map((label, i) => (
          <li key={label} className={step === i + 1 ? "current" : step > i + 1 ? "done" : ""} aria-current={step === i + 1 ? "step" : undefined}>
            <span className="dot" aria-hidden="true">{step > i + 1 ? "✓" : i + 1}</span> {label}
          </li>
        ))}
      </ol>

      {step === 1 && (
        <form
          className="card wizard"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            next1();
          }}
        >
          <h2 ref={headingRef} tabIndex={-1}>Step 1: borrower and loan</h2>
          {Object.keys(errors).length > 0 && (
            <div className="error" role="alert">Please fix {Object.keys(errors).length === 1 ? "the field" : `the ${Object.keys(errors).length} fields`} marked below.</div>
          )}
          <div className="grid cols-2">
            <Field id="name" label="Borrower's full name" error={errors.name}>
              <input id="name" autoComplete="off" value={basics.name} onChange={(e) => set("name", e.target.value)} aria-invalid={!!errors.name} aria-describedby={describedBy("name", errors)} />
            </Field>
            <Field id="employment" label="Employment">
              <select id="employment" value={basics.employment} onChange={(e) => set("employment", e.target.value)}>
                <option value="EMPLOYED">Employed (paystubs and W-2s)</option>
                <option value="SELF_EMPLOYED">Self-employed (tax transcripts)</option>
              </select>
            </Field>
            <Field id="program" label="Program" error={errors.program}>
              <select id="program" value={basics.program} onChange={(e) => set("program", e.target.value)} aria-invalid={!!errors.program} aria-describedby={describedBy("program", errors)}>
                {programs.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </Field>
            <Field id="purpose" label="Loan purpose">
              <select id="purpose" value={basics.purpose} onChange={(e) => set("purpose", e.target.value)}>
                <option value="PURCHASE">Purchase</option>
                <option value="REFINANCE">Refinance</option>
              </select>
            </Field>
            <Field id="loanAmount" label="Loan amount ($)" error={errors.loanAmount}>
              <input id="loanAmount" inputMode="decimal" value={basics.loanAmount} onChange={(e) => set("loanAmount", e.target.value)} aria-invalid={!!errors.loanAmount} aria-describedby={describedBy("loanAmount", errors)} />
            </Field>
            <Field id="price" label={basics.purpose === "PURCHASE" ? "Purchase price ($)" : "Property value ($)"} error={errors.price}>
              <input id="price" inputMode="decimal" value={basics.price} onChange={(e) => set("price", e.target.value)} aria-invalid={!!errors.price} aria-describedby={describedBy("price", errors)} />
            </Field>
            <Field id="piti" label="New monthly housing payment ($)" hint="Principal, interest, taxes and insurance." error={errors.piti}>
              <input id="piti" inputMode="decimal" value={basics.piti} onChange={(e) => set("piti", e.target.value)} aria-invalid={!!errors.piti} aria-describedby={describedBy("piti", errors, true)} />
            </Field>
            <Field id="closingCosts" label="Estimated closing costs ($)" error={errors.closingCosts}>
              <input id="closingCosts" inputMode="decimal" value={basics.closingCosts} onChange={(e) => set("closingCosts", e.target.value)} aria-invalid={!!errors.closingCosts} aria-describedby={describedBy("closingCosts", errors)} />
            </Field>
          </div>

          <fieldset className="debts">
            <legend>Monthly debts on the credit report</legend>
            <p className="help" style={{ marginTop: 0 }}>Car loans, student loans, card minimums and other loans. Leave empty if there are none.</p>
            {basics.debts.map((d, i) => (
              <div className="debt-row" key={i}>
                <Field id={`debt-${i}-creditor`} label={`Debt ${i + 1}: owed to`} error={errors[`debt${i}c`]}>
                  <input
                    id={`debt-${i}-creditor`}
                    value={d.creditor}
                    onChange={(e) => set("debts", basics.debts.map((x, j) => (j === i ? { ...x, creditor: e.target.value } : x)))}
                    aria-invalid={!!errors[`debt${i}c`]}
                  />
                </Field>
                <Field id={`debt-${i}-payment`} label="Monthly payment ($)" error={errors[`debt${i}p`]}>
                  <input
                    id={`debt-${i}-payment`}
                    inputMode="decimal"
                    value={d.payment}
                    onChange={(e) => set("debts", basics.debts.map((x, j) => (j === i ? { ...x, payment: e.target.value } : x)))}
                    aria-invalid={!!errors[`debt${i}p`]}
                  />
                </Field>
                <button type="button" className="secondary small" onClick={() => set("debts", basics.debts.filter((_, j) => j !== i))} aria-label={`Remove debt ${i + 1}`}>
                  Remove
                </button>
              </div>
            ))}
            <button type="button" className="secondary small" onClick={() => set("debts", [...basics.debts, { creditor: "", payment: "" }])}>
              Add a debt
            </button>
          </fieldset>

          <details className="more-fields">
            <summary>More details (optional)</summary>
            <div className="grid cols-3" style={{ marginTop: 10 }}>
              <Field id="loanId" label="Loan ID" hint="From your system. One is made up if empty.">
                <input id="loanId" value={basics.loanId} onChange={(e) => set("loanId", e.target.value)} aria-describedby="loanId-hint" />
              </Field>
              <Field id="applicationDate" label="Application date" hint="Paystub age is measured from this date.">
                <input id="applicationDate" type="date" value={basics.applicationDate} onChange={(e) => set("applicationDate", e.target.value)} aria-describedby="applicationDate-hint" />
              </Field>
              <Field id="statedIncome" label="Monthly income the borrower stated ($)" error={errors.statedIncome}>
                <input id="statedIncome" inputMode="decimal" value={basics.statedIncome} onChange={(e) => set("statedIncome", e.target.value)} aria-invalid={!!errors.statedIncome} aria-describedby={describedBy("statedIncome", errors)} />
              </Field>
            </div>
          </details>

          <div className="wizard-actions">
            <button type="submit">Next: add documents</button>
          </div>
        </form>
      )}

      {step === 2 && (
        <div className="card wizard">
          <h2 ref={headingRef} tabIndex={-1}>Step 2: the borrower&apos;s documents</h2>
          <p className="help" style={{ marginTop: 0 }}>
            Paystubs, W-2s, bank statements and IRS tax transcripts. PDF, Word (.docx), JPEG, PNG, TIFF, iPhone photos (HEIC), or a zip of these. One PDF can hold
            several documents; the desk finds each one. Downloaded PDFs read best; photos must be sharp and flat.
          </p>
          <div
            className={`dropzone ${dragging ? "dragging" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            <p style={{ margin: 0 }}>Drag files here, or</p>
            <button type="button" className="secondary" onClick={() => fileInput.current?.click()}>Choose files</button>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={ACCEPT}
              className="sr-only"
              aria-label="Choose documents"
              tabIndex={-1}
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
          {dropError && <div className="error" role="alert" style={{ marginTop: 12 }}>{dropError}</div>}
          {docs.length > 0 && (
            <table className="table doc-table" style={{ marginTop: 12 }}>
              <thead><tr><th scope="col">File</th><th scope="col">Type</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
              <tbody>
                {docs.map((d, i) => (
                  <tr key={d.key}>
                    <td>
                      <strong>{d.file.name}</strong>
                      <div className="help">{(d.file.size / 1024).toFixed(0)} KB{d.checking ? ". Checking what is inside…" : ""}</div>
                      {d.status === "failed" && d.reason && <div className="field-error" role="alert">{d.reason}</div>}
                      <FoundList row={d} onToggle={(key) => update(d.key, { found: d.found?.map((f) => (f.key === key ? { ...f, removed: !f.removed } : f)) })} />
                    </td>
                    <td>
                      <select aria-label={`Type of ${d.file.name}`} value={d.type} onChange={(e) => update(d.key, { type: e.target.value })}>
                        {DOC_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button type="button" className="secondary small" aria-label={`Remove ${d.file.name}`} onClick={() => setDocs(docs.filter((_, j) => j !== i))}>Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="wizard-actions">
            <button type="button" className="secondary" onClick={() => setStep(1)}>Back</button>
            <button
              type="button"
              disabled={docs.length === 0 || docs.some((d) => d.checking) || packageEntries(docs).length === 0}
              onClick={() => setStep(3)}
            >
              {docs.some((d) => d.checking) ? "Checking files…" : "Next: review and decide"}
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="card wizard">
          <h2 ref={headingRef} tabIndex={-1}>Step 3: decide</h2>
          <dl className="review-grid">
            <div><dt>Borrower</dt><dd>{basics.name}</dd></div>
            <div><dt>Program</dt><dd>{programs.find((p) => p.key === basics.program)?.label}</dd></div>
            <div><dt>Loan</dt><dd>${money(basics.loanAmount).toLocaleString("en-US", { minimumFractionDigits: 2 })} {basics.purpose === "PURCHASE" ? "purchase" : "refinance"}</dd></div>
            <div><dt>Monthly payments</dt><dd>${total.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (housing and {basics.debts.length} other debt{basics.debts.length === 1 ? "" : "s"})</dd></div>
          </dl>

          <p className="sr-only" aria-live="polite" role="status">{announce}</p>
          {(deciding || worksheet || runError) && <p className="progress-line" aria-hidden="true">{announce}</p>}

          <table className="table doc-table">
            <thead><tr><th scope="col" style={{ width: "30%" }}>Document</th><th scope="col">Status</th><th scope="col" style={{ width: 170 }}>Read by</th></tr></thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.key}>
                  <td>
                    <strong>{d.file.name}</strong>
                    <div className="help">{typeLabel(d.type)}</div>
                  </td>
                  <td>
                    <span className={`badge ${STATUS_TEXT[d.status].cls}`}>{STATUS_TEXT[d.status].text}</span>
                    {d.reason && d.status !== "accepted" && <div className="help" style={{ marginTop: 4 }}>{d.reason}</div>}
                  </td>
                  <td className="help">{d.reader ?? (d.status === "reading" ? "…" : "")}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {runError && <div className="error" role="alert" style={{ marginTop: 12 }}>{runError}</div>}

          {worksheet && stage && (
            <div className={`banner ${stage} result-banner`} style={{ marginTop: 16 }}>
              <div>
                <div className="banner-stage">{STAGE_LABEL[stage]}</div>
                <div className="banner-title">{reasonText(worksheet.reason_code).title}</div>
                <p className="banner-detail">{reasonText(worksheet.reason_code).detail}</p>
              </div>
              <div className="banner-side">
                <Link className="button" href={`/loans/${worksheet.worksheet_id}`}>Open the decision report</Link>
              </div>
            </div>
          )}
          {worksheet && <CalcSheets worksheet={worksheet} />}

          <div className="wizard-actions">
            {!worksheet && (
              <>
                <button type="button" className="secondary" disabled={deciding} onClick={() => setStep(2)}>Back</button>
                <button type="button" disabled={deciding || docs.length === 0} onClick={decide}>{deciding ? "Deciding…" : runError ? "Try again" : "Decide"}</button>
              </>
            )}
            {worksheet && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setBasics((b) => ({ ...EMPTY, program: b.program }));
                  setDocs([]);
                  setWorksheet(null);
                  setAnnounce("");
                  setErrors({});
                  setStep(1);
                }}
              >
                Start another loan
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
