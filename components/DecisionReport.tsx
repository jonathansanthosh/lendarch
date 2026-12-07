"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { exactTime, timeAgo } from "@/lib/format";
import { CalcSheets } from "@/components/CalcSheets";
import { clearPrintView, mountPrintView } from "@/components/print-report";
import { CalcTrace, ConfidenceCard, DepositsPanel, IncomeComparison, MonthStrip, PrintAppendix } from "@/components/ReportPanels";
import { evidenceFind, incomeFind, isDocumentFile, readerHref } from "@/lib/locate";
import { HUMAN_ACTION, QUEUES, reasonText, stageOf, STAGE_LABEL, type Stage } from "@/lib/reasons";
import type { Queue } from "@/lib/types";
import type { HumanReview, UnderwritingWorksheet } from "@/lib/types";
import type { Explanation } from "@/lib/llm/explain";
import type { Answer } from "@/lib/llm/ask";

const PROVIDER_LABEL: Record<string, string> = {
  ollama: "Qwen on this computer (Ollama)",
  template: "Fixed template (no model answered)",
};

/* ---------- model badges: shown wherever a model touched something ---------- */

/** Trace steps written while a model was reading or answering. */
const MODEL_STEPS = new Set(["Document model", "Model thinking", "Model decision", "Language model", "Vision model"]);

/** The model named in a trace step or an evidence row, or "" when no model was involved. */
function modelIn(text: string): string {
  const named = text.match(/^\s*(?:ollama|local) \(([^)]+)\):/i)?.[1];
  if (named) return named;
  const via = text.match(/([\w.:/-]+) via ollama(?: \(vision\))?/i);
  if (via) return `${via[1]}${/\(vision\)/i.test(via[0]) ? " (vision)" : ""}`;
  const reader = text.match(/^\s*([\w.:/-]+\.gguf|[\w.:/-]*qwen[\w.:/-]*) on .+? read /i)?.[1];
  return reader ?? "";
}

function ModelBadge({ model, what = "Model" }: { model: string; what?: string }) {
  return (
    <span className="badge model" title={`${what}: ${model}, running on this computer. Code checked its output before it was used.`}>
      <span aria-hidden="true">◆ </span>
      {what}: {model}
    </span>
  );
}

const STAGE_CLASS: Record<Stage, string> = { qualified: "pass", declined: "fail", needs_documents: "warn", needs_review: "warn" };

const usd = (v: number | null | undefined, digits = 2) =>
  v === null || v === undefined || Number.isNaN(v)
    ? "—"
    : v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });

const STATUS_CHIP: Record<string, { text: string; cls: string }> = {
  CALCULATED: { text: "Counted", cls: "pass" },
  NOT_ELIGIBLE: { text: "Not counted", cls: "fail" },
  NEEDS_REVIEW: { text: "Needs review", cls: "warn" },
  INSUFFICIENT_EVIDENCE: { text: "Missing proof", cls: "warn" },
};

/* ---------- collapsible sections that remember their state ---------- */

const storageKey = (id: string) => `lendarch.report.${id}`;

function useRemembered(id: string, fallback: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(fallback);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey(id));
      if (saved === "open" || saved === "closed") setOpen(saved === "open");
    } catch {
      // Storage can be blocked (private windows, strict settings); the default is used.
    }
  }, [id]);
  const set = useCallback(
    (next: boolean) => {
      setOpen(next);
      try {
        localStorage.setItem(storageKey(id), next ? "open" : "closed");
      } catch {
        // Not remembered, but the section still opens and closes.
      }
    },
    [id],
  );
  return [open, set];
}

function Section({
  id,
  title,
  meta,
  defaultOpen,
  noPrint,
  children,
}: {
  id: string;
  title: string;
  meta?: string;
  defaultOpen: boolean;
  noPrint?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useRemembered(id, defaultOpen);
  const bodyId = useId();
  return (
    <section className={`card collapsible ${noPrint ? "no-print" : ""}`} style={{ marginTop: 16 }} aria-labelledby={`${bodyId}-h`}>
      <h2 className="collapsible-head" id={`${bodyId}-h`}>
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
          <span className="chevron" aria-hidden="true">{open ? "▾" : "▸"}</span>
          <span>{title}</span>
          {meta && <span className="help collapsible-meta">{meta}</span>}
        </button>
      </h2>
      {/* Hidden, not removed: print styles show every section. */}
      <div id={bodyId} className="collapsible-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}

/* ---------- model summary (unchanged behaviour) ---------- */

function SummaryPanel({ ws }: { ws: UnderwritingWorksheet }) {
  const [exp, setExp] = useState<Explanation | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    fetch(`/api/loans/explain?worksheet=${ws.worksheet_id}`).then((r) => r.json()).then((b) => setExp(b.explanation ?? null));
  }, [ws.worksheet_id]);
  async function write() {
    setBusy(true);
    try {
      const res = await fetch("/api/loans/explain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ worksheet_id: ws.worksheet_id }),
      });
      const body = await res.json();
      setExp(body.explanation ?? null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`card summary-panel ${exp ? "" : "no-print"}`} style={{ marginTop: 16 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2>Plain-English summary</h2>
        <button className="secondary no-print" onClick={write} disabled={busy}>
          {busy ? "Writing…" : exp ? "Rewrite" : "Write summary"}
        </button>
      </div>
      {!exp && !busy && (
        <p className="help">
          A language model on this computer writes a short summary for you and a message for the borrower from this decision. Code then checks that every
          number and date in it matches the decision; anything that does not match is thrown away. The decision itself is never changed.
        </p>
      )}
      {busy && <p className="help" role="status">Asking the model (Settings, Language models). A local model can take up to a minute on a laptop.</p>}
      {exp && (
        <>
          <p>{exp.lender_summary}</p>
          {exp.next_steps.length > 0 && <ul className="list">{exp.next_steps.map((s) => <li key={s}>{s}</li>)}</ul>}
          <div className="label" style={{ marginTop: 12 }}>Message for the borrower</div>
          <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
            <p style={{ flex: 1, margin: "6px 0" }}>{exp.borrower_message}</p>
            <button
              className="secondary no-print"
              onClick={() => {
                navigator.clipboard?.writeText(exp.borrower_message);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="help" style={{ marginTop: 8 }}>
            {exp.provider === "template" ? (
              <span className="badge warn">{PROVIDER_LABEL.template}</span>
            ) : (
              <ModelBadge model={`${exp.model}, ${PROVIDER_LABEL[exp.provider] ?? exp.provider}`} what="Written by" />
            )}{" "}
            {exp.checked}
          </div>
          <details className="help no-print" style={{ marginTop: 6 }}>
            <summary>Which models were tried</summary>
            <ul className="list">
              {exp.attempts.map((a, i) => (
                <li key={i}>
                  {a.provider} ({a.model}): {a.ok ? `answered in ${(a.ms / 1000).toFixed(1)} s` : a.note}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

/* ---------- ask about this decision ---------- */

function AskPanel({ ws }: { ws: UnderwritingWorksheet }) {
  // History lives only in this component: nothing is saved, and it is gone when the page closes.
  const [history, setHistory] = useState<Answer[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputId = useId();
  async function ask(event: React.FormEvent) {
    event.preventDefault();
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/loans/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ worksheet_id: ws.worksheet_id, question: q }),
      });
      const body = (await res.json()) as { answer?: Answer; error?: string };
      if (!res.ok || !body.answer) throw new Error(body.error ?? "The question could not be sent.");
      setHistory((h) => [...h, body.answer!]);
      setQuestion("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={`card ask-panel ${history.length ? "" : "no-print"}`} style={{ marginTop: 16 }} aria-labelledby={`${inputId}-h`}>
      <h2 id={`${inputId}-h`}>Ask about this decision</h2>
      <p className="help">
        A model on this computer answers from this decision and its calculation steps only. Code checks every number before the answer is shown, and each answer
        names the step it relied on. Questions are not saved.
      </p>
      {history.length > 0 && (
        <ol className="ask-history" aria-live="polite">
          {history.map((a, i) => (
            <li key={i}>
              <div className="ask-q"><span className="sr-only">Question: </span>{a.question}</div>
              <div className={`ask-a ${a.ok ? "" : "refused"}`}>
                <p>{a.answer}</p>
                {a.step && (
                  <div className="help">
                    {a.ok ? "Based on" : "The closest calculation step"}: step {a.step.number}, <strong>{a.step.step}.</strong> {a.step.detail}
                  </div>
                )}
                <div className="help" style={{ marginTop: 6 }}>
                  {a.ok && a.model ? <ModelBadge model={a.model} what="Answered by" /> : null} {a.ok ? a.note : a.note && <span>Why: {a.note}</span>}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
      <form className="ask-form no-print" onSubmit={ask}>
        <label htmlFor={inputId} className="label">Your question</label>
        <div className="row" style={{ gap: 8, alignItems: "stretch" }}>
          <input
            id={inputId}
            type="text"
            value={question}
            maxLength={400}
            placeholder="For example: why was overtime not counted?"
            onChange={(e) => setQuestion(e.target.value)}
            style={{ flex: 1 }}
          />
          <button type="submit" disabled={busy || !question.trim()}>{busy ? "Asking…" : "Ask"}</button>
        </div>
        {busy && <p className="help" role="status">Asking the model on this computer. This can take up to a minute.</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
      </form>
    </section>
  );
}

/* ---------- underwriter decision, stepping through the review items ---------- */

function ReviewPanel({ ws }: { ws: UnderwritingWorksheet }) {
  const items = ws.review_items ?? [];
  const [index, setIndex] = useState(0);
  const [reviews, setReviews] = useState<HumanReview[]>([]);
  const [reviewer, setReviewer] = useState("");
  const [action, setAction] = useState<HumanReview["action"]>("APPROVE");
  const [note, setNote] = useState("");
  const [role, setRole] = useState<Queue>("Underwriter");
  const [error, setError] = useState("");
  const owned = (ws.work_items ?? []).filter((item) => item.queue === role);
  const shownItems = owned.length ? owned.map((item) => item.text) : items;
  const load = useCallback(() => {
    fetch(`/api/loans/review?worksheet=${ws.worksheet_id}`).then((r) => r.json()).then((b) => setReviews(b.reviews ?? []));
  }, [ws.worksheet_id]);
  useEffect(load, [load]);
  const latest = reviews.at(-1);
  async function submit() {
    setError("");
    const res = await fetch("/api/loans/review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ worksheet_id: ws.worksheet_id, reviewer, action, note, role, items_cleared: owned.map((item) => item.id) }),
    });
    const body = await res.json();
    if (!res.ok) return setError(body.error);
    setNote("");
    load();
  }
  return (
    <section id="underwriter" className="card review-panel" style={{ marginTop: 16 }} aria-labelledby="underwriter-h">
      <h2 id="underwriter-h">Underwriter decision</h2>
      <p className="help">
        Your decision is recorded beside the system&apos;s result, with your name, your reason and the time. It never changes the calculation.
      </p>
      <label className="field" style={{ marginTop: 8 }}>
        <span>Your queue</span>
        <select value={role} onChange={(e) => { setRole(e.target.value as Queue); setIndex(0); }}>
          {QUEUES.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <p className="help">{owned.length ? `${owned.length} open item${owned.length === 1 ? "" : "s"} on this queue.` : "No open item is stamped for this queue. The review list below is the whole file."}</p>
      {shownItems.length > 0 && (
        <div className="review-step">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <strong aria-live="polite">Item {Math.min(index, shownItems.length - 1) + 1} of {shownItems.length}</strong>
            {shownItems.length > 1 && (
              <div className="row no-print">
                <button type="button" className="secondary small" disabled={index === 0} onClick={() => setIndex(index - 1)}>Previous</button>
                <button type="button" className="secondary small" disabled={index >= shownItems.length - 1} onClick={() => setIndex(index + 1)}>Next</button>
              </div>
            )}
          </div>
          <p style={{ margin: "8px 0 0" }}>{shownItems[Math.min(index, shownItems.length - 1)]}</p>
          <ol className="list print-only">{shownItems.map((r) => <li key={r}>{r}</li>)}</ol>
        </div>
      )}
      {reviews.map((r) => (
        <div key={r.review_id} className="review-entry">
          <span className={`badge ${HUMAN_ACTION[r.action].cls}`}>{HUMAN_ACTION[r.action].label}</span>{" "}
          <strong>{r.reviewer}</strong>{r.role ? ` · ${r.role}` : ""} · <time dateTime={r.reviewed_at} title={exactTime(r.reviewed_at)}>{exactTime(r.reviewed_at)}</time>
          <div>{r.note}</div>
        </div>
      ))}
      <div className="no-print">
        <div className="grid cols-2" style={{ marginTop: 12 }}>
          <label className="field"><span>Your name</span><input value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="e.g. A. Underwriter" /></label>
          <label className="field">
            <span>Decision</span>
            <select value={action} onChange={(e) => setAction(e.target.value as HumanReview["action"])}>
              <option value="APPROVE">Approve: income is acceptable as calculated</option>
              <option value="APPROVE_WITHOUT_INCOME">Approve without the flagged income</option>
              <option value="REQUEST_DOCUMENTS">Request documents from the borrower</option>
              <option value="DECLINE">Decline</option>
            </select>
          </label>
        </div>
        <label className="field" style={{ marginTop: 8 }}>
          <span>Reason (required)</span>
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Employer confirmed the lower overtime is a permanent schedule change." />
        </label>
        {error && <div className="error" role="alert">{error}</div>}
        <button onClick={submit}>{latest ? "Record another decision" : "Record decision"}</button>
      </div>
    </section>
  );
}

/* ---------- bars on the metric cards ---------- */

function Bar({ value, limit, label }: { value: number; limit: number; label: string }) {
  const max = Math.max(limit * 1.5, value * 1.05, 1);
  const over = value > limit;
  return (
    <div className="bar" role="img" aria-label={label}>
      <div className={`bar-fill ${over ? "over" : ""}`} style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
      <div className="bar-limit" style={{ left: `${(limit / max) * 100}%` }} />
    </div>
  );
}

/* ---------- "What's needed": one checklist, each item with its owner ---------- */

type Owner = "Borrower" | "Underwriter" | "Before closing";
const OWNER_CLASS: Record<Owner, string> = { Borrower: "owner-borrower", Underwriter: "owner-underwriter", "Before closing": "owner-closing" };

function WhatsNeeded({ ws, stage }: { ws: UnderwritingWorksheet; stage: Stage }) {
  const [copied, setCopied] = useState(false);
  const requests = ws.borrower_requests ?? [];
  const missing = ws.missing_or_illegible_items;
  const items: { owner: Owner; text: string; action?: React.ReactNode }[] = [
    ...(ws.review_items ?? []).map((text) => ({
      owner: "Underwriter" as Owner,
      text,
      action: <a href="#underwriter" className="no-print">Record a decision</a>,
    })),
    ...requests.map((text) => ({ owner: "Borrower" as Owner, text })),
    // Missing items repeat the borrower requests in technical words; list them only when there is no request.
    ...(requests.length ? [] : missing.map((text) => ({ owner: "Borrower" as Owner, text }))),
    ...(ws.conditions ?? []).map((text) => ({ owner: "Before closing" as Owner, text })),
  ];
  const none =
    stage === "qualified"
      ? "Nothing. The income, debts and assets meet the program rules."
      : stage === "declined"
        ? "Nothing is requested. The reasons are below; the file can be resubmitted if the facts change."
        : "Nothing is listed. Check the details below.";
  return (
    <section className="card needed" style={{ marginTop: 16 }} aria-labelledby="needed-h">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 id="needed-h" style={{ margin: 0 }}>What&apos;s needed</h2>
        {requests.length > 0 && (
          <button
            type="button"
            className="secondary small no-print"
            onClick={() => {
              navigator.clipboard?.writeText(requests.map((r, i) => `${i + 1}. ${r}`).join("\n"));
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "Copied" : "Copy borrower message"}
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p style={{ margin: "8px 0 0" }}>{none}</p>
      ) : (
        <ul className="checklist">
          {items.map((item) => (
            <li key={item.owner + item.text}>
              <span className={`owner ${OWNER_CLASS[item.owner]}`}>{item.owner}</span>
              <span>
                {item.text} {item.action}
              </span>
            </li>
          ))}
        </ul>
      )}
      {requests.length > 0 && missing.length > 0 && (
        <details className="help" style={{ marginTop: 8 }}>
          <summary>What the desk found</summary>
          <ul className="list">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </details>
      )}
    </section>
  );
}

/* ---------- the slim header shown once the banner scrolls away ---------- */

function StickyHeader({ names, stage, dti, limit, show, onPrint }: { names: string; stage: Stage; dti: number | null; limit: number | null; show: boolean; onPrint: () => void }) {
  return (
    <div className={`report-sticky no-print ${show ? "shown" : ""}`} aria-hidden={!show}>
      <strong className="report-sticky-name">{names}</strong>
      <span className={`badge ${STAGE_CLASS[stage]}`}>{STAGE_LABEL[stage]}</span>
      <span className="help">DTI {dti === null ? "—" : `${dti}%`}{limit !== null ? ` of ${limit}%` : ""}</span>
      <button type="button" className="secondary small" tabIndex={show ? 0 : -1} onClick={onPrint} style={{ marginLeft: "auto" }}>
        Print
      </button>
    </div>
  );
}

/* ---------- the report ---------- */

function openCalc(ws: UnderwritingWorksheet, setTraceId: (id: string) => void, label: RegExp) {
  const found = (ws.calculations ?? []).find((record) => label.test(record.label));
  if (found) setTraceId(found.id);
}

/** Counted debts that add up to "Other debts counted". Excluded tradelines stay off this list. */
function debtParts(ws: UnderwritingWorksheet): { id: string; label: string; value: number; calcId: string }[] {
  if (ws.borrower_monthly_debts === null) return [];
  const record = (ws.calculations ?? []).find((item) => item.label === "Total monthly debts");
  if (!record) return [];
  const lines = record.inputs.filter((input) => input.counted !== false);
  const sum = lines.reduce((total, line) => total + line.value, 0);
  if (Math.abs(sum - ws.borrower_monthly_debts) > 0.02) return [];
  return lines.map((line, index) => ({
    id: line.calc_id ?? `${line.label}-${index}`,
    label: line.label,
    value: line.value,
    calcId: line.calc_id ?? record.id,
  }));
}

function debtName(label: string): { name: string; source: string } {
  const fromCredit = /, credit report$/.test(label);
  const name = label
    .replace(/, credit report$/, "")
    .replace(/_/g, " ")
    .replace(/\bauto installment\b/i, "auto loan")
    .replace(/\brevolving credit\b/i, "credit card");
  return { name, source: fromCredit ? "Credit report" : "Bank statements" };
}

export function DecisionReport({ worksheet: ws }: { worksheet: UnderwritingWorksheet }) {
  const [traceId, setTraceId] = useState<string | null>(null);
  const traced = (ws.calculations ?? []).find((record) => record.id === traceId) ?? null;
  const stage = stageOf(ws);
  const reason = reasonText(ws.reason_code);
  const names = (ws.borrower_names ?? []).join(" & ") || ws.loan_id;
  const conditions = ws.conditions ?? [];
  const evidence = ws.evidence ?? [];
  // A $0 income on a held file means "not calculated yet", not "earns nothing".
  const income = ws.outcome !== "QUALIFIED" && !ws.gross_monthly_qualifying_income ? null : ws.gross_monthly_qualifying_income;
  const stated = ws.stated_monthly_income ?? null;
  const assetsShort = (ws.asset_shortfall_amount ?? 0) > 0;
  const debts = debtParts(ws);
  const debtCalc = (ws.calculations ?? []).find((item) => item.label === "Total monthly debts");
  const bannerRef = useRef<HTMLDivElement>(null);
  const reportRef = useRef<HTMLDivElement>(null);
  const [pastBanner, setPastBanner] = useState(false);
  const printTitle = `${ws.loan_id} ${names}`.trim();

  const printReport = useCallback(() => {
    if (reportRef.current) mountPrintView(reportRef.current, printTitle);
    window.print();
  }, [printTitle]);

  useEffect(() => {
    const onBefore = () => {
      if (reportRef.current && !document.querySelector(".print-view")) mountPrintView(reportRef.current, printTitle);
    };
    window.addEventListener("beforeprint", onBefore);
    window.addEventListener("afterprint", clearPrintView);
    return () => {
      window.removeEventListener("beforeprint", onBefore);
      window.removeEventListener("afterprint", clearPrintView);
      clearPrintView();
    };
  }, [printTitle]);

  useEffect(() => {
    const el = bannerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setPastBanner(!entry.isIntersecting && entry.boundingClientRect.top < 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  let headline = reason.title;
  let detail = reason.detail;
  if (ws.reason_code.startsWith("FAIL_DTI") && ws.dti_percent !== null && ws.max_dti_percent && income) {
    headline = `Declined: debt-to-income ${ws.dti_percent}% is above the ${ws.max_dti_percent}% limit`;
    const obligations = (ws.borrower_monthly_debts ?? 0) + (ws.proposed_piti ?? 0);
    const neededIncome = obligations / (ws.max_dti_percent / 100);
    const lowerPayment = obligations - (ws.max_dti_percent / 100) * income;
    detail = `${reason.detail} To fit, verified income would need to be about ${usd(neededIncome, 0)} a month, or monthly payments about ${usd(lowerPayment, 0)} lower.`;
  }
  // Facts that explain the result and would otherwise sit in a closed section.
  const why: string[] = ws.detected_undisclosed_debts.map(
    (d) => `Added ${d.payee} at ${usd(d.monthly_amount)} a month: it is paid from the bank statements but is not on the credit report.`,
  );
  if (ws.excluded_tradeline_ids.length) why.push(`Not counted: ${ws.excluded_tradeline_ids.join(", ")}, which belong to a non-borrowing spouse.`);
  for (const note of ws.duplicate_notes ?? []) why.push(note);

  return (
    <div className="report" ref={reportRef}>
      <StickyHeader names={names} stage={stage} dti={ws.dti_percent} limit={ws.max_dti_percent} show={pastBanner} onPrint={printReport} />

      <div ref={bannerRef} className={`banner ${stage}`}>
        <div>
          <div className="banner-stage">{STAGE_LABEL[stage]}</div>
          <h2 className="banner-title">{headline}</h2>
          <p className="banner-detail">{detail}</p>
          {why.length > 0 && <ul className="banner-why">{why.map((w) => <li key={w}>{w}</li>)}</ul>}
        </div>
        <div className="banner-side">
          <div className="banner-name">{names}</div>
          <div className="help">
            {ws.loan_id} · {ws.investor_name} {ws.guideline_key.split(":")[1]?.replaceAll("_", " ")}
          </div>
          <div className="help no-print">
            Decided <time dateTime={ws.evaluated_at} title={exactTime(ws.evaluated_at)}>{timeAgo(ws.evaluated_at)}</time>
            {ws.rule_version ? ` · rules ${ws.rule_version}` : ""}
          </div>
          <div className="help print-only">Decided {exactTime(ws.evaluated_at)}</div>
          <button type="button" className="secondary small no-print" style={{ marginTop: 8 }} onClick={printReport}>
            Print or save as PDF
          </button>
        </div>
      </div>

      <WhatsNeeded ws={ws} stage={stage} />

      <div className="grid cols-3 metrics" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="label">Qualifying monthly income</div>
          <button type="button" className="metric linklike" onClick={() => openCalc(ws, setTraceId, /total qualifying income|base pay|clustered payroll/i)}>{usd(income)}</button>
          {income === null && <div className="help">Not calculated until the open items are resolved.</div>}
          {stated !== null && income !== null && (
            <div className="help">
              Borrower stated {usd(stated, 0)}.{" "}
              {Math.abs(stated - income) > 1 ? `${usd(Math.abs(stated - income), 0)} ${stated > income ? "could not be verified" : "more was verified"}.` : "Matches."}
            </div>
          )}
        </div>
        <div className="card">
          <div className="label">Debt-to-income</div>
          <button type="button" className="metric linklike" onClick={() => openCalc(ws, setTraceId, /debt-to-income/i)}>{ws.dti_percent === null ? "—" : `${ws.dti_percent}%`}</button>
          {ws.dti_percent !== null && ws.max_dti_percent !== null && (
            <Bar value={ws.dti_percent} limit={ws.max_dti_percent} label={`Debt-to-income ${ws.dti_percent}% against a limit of ${ws.max_dti_percent}%`} />
          )}
          <div className="help">
            Limit {ws.max_dti_percent ?? "—"}%.{" "}
            {ws.borrower_monthly_debts === null
              ? `Waiting for verified income. Housing payment ${usd(ws.proposed_piti)} a month.`
              : `Housing ${usd(ws.proposed_piti)} + other debts ${usd(ws.borrower_monthly_debts)} a month.`}
          </div>
        </div>
        <div className="card">
          <div className="label">Cash to close</div>
          <button type="button" className="metric linklike" onClick={() => openCalc(ws, setTraceId, /cash to close/i)}>{usd(ws.required_cash_to_close, 0)}</button>
          {ws.verified_liquid_assets !== null && ws.required_cash_to_close ? (
            <Bar
              value={ws.required_cash_to_close}
              limit={ws.verified_liquid_assets}
              label={`Cash needed ${usd(ws.required_cash_to_close, 0)} against verified assets ${usd(ws.verified_liquid_assets, 0)}`}
            />
          ) : null}
          <div className="help">
            {ws.verified_liquid_assets === null
              ? "Liquid assets are not verified yet."
              : `Verified liquid assets ${usd(ws.verified_liquid_assets, 0)}.${assetsShort ? ` Short by ${usd(ws.asset_shortfall_amount, 0)}.` : " Covered."}`}
          </div>
        </div>
      </div>

      <SummaryPanel ws={ws} />

      <AskPanel ws={ws} />

      {(ws.requires_human_review || stage === "needs_review") && <ReviewPanel ws={ws} />}

      <Section id="income" title="How the income was calculated" meta={`${ws.income_components.length} line${ws.income_components.length === 1 ? "" : "s"}`} defaultOpen>
        <table className="table">
          <thead>
            <tr><th scope="col">Income source</th><th scope="col" style={{ textAlign: "right" }}>Monthly</th><th scope="col">Status</th><th scope="col">Rule</th></tr>
          </thead>
          <tbody>
            {ws.income_components.length === 0 && <tr><td colSpan={4}>No income could be calculated from the evidence on file.</td></tr>}
            {ws.income_components.map((c) => {
              const chip = STATUS_CHIP[c.status ?? (c.included ? "CALCULATED" : "NOT_ELIGIBLE")];
              return (
                <tr key={c.label + c.source}>
                  <td>
                    <strong>{c.label}</strong>
                    {c.reason && <div className="help">{c.reason}</div>}
                    {isDocumentFile(c.source) && (
                      <div className="help no-print">
                        <Link href={readerHref(c.source, { find: incomeFind(c.label) })}>View on page</Link>
                      </div>
                    )}
                  </td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    {c.calc_id ? <button type="button" className="linklike" onClick={() => setTraceId(c.calc_id!)}>{usd(c.monthly_amount)}</button> : usd(c.monthly_amount)}
                  </td>
                  <td><span className={`badge ${chip.cls}`}>{chip.text}</span></td>
                  <td className="help">{c.rule_ref ?? ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {ws.stated_income_rejected !== null && (
          <p className="help">Gross pay on the latest paystub was {usd(ws.stated_income_rejected)}; the one-time part was removed.</p>
        )}
      </Section>

      <CalcSheets worksheet={ws} />
      {traced && <CalcTrace calculation={traced} onClose={() => setTraceId(null)} onOpen={setTraceId} />}
      <ConfidenceCard worksheet={ws} />
      <IncomeComparison worksheet={ws} />
      <MonthStrip worksheet={ws} />
      <DepositsPanel worksheet={ws} />

      <Section id="obligations" title="Monthly obligations" meta={`${usd((ws.proposed_piti ?? 0) + (ws.borrower_monthly_debts ?? 0))} a month`} defaultOpen={false}>
        <table className="table">
          <tbody>
            <tr><td>Proposed housing payment (PITI)</td><td style={{ textAlign: "right" }}>{usd(ws.proposed_piti)}</td></tr>
            <tr className={debts.length || (ws.borrower_monthly_debts === 0 && debtCalc) ? "debt-head" : undefined}>
              <td>Other debts counted</td>
              <td style={{ textAlign: "right" }}>
                {debtCalc && ws.borrower_monthly_debts !== null ? (
                  <button type="button" className="linklike" onClick={() => setTraceId(debtCalc.id)}>{usd(ws.borrower_monthly_debts)}</button>
                ) : (
                  usd(ws.borrower_monthly_debts)
                )}
              </td>
            </tr>
            {debts.map((part) => {
              const named = debtName(part.label);
              return (
                <tr key={part.id} className="debt-part">
                  <td>
                    {named.name}
                    <span className="help"> · {named.source}</span>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <button type="button" className="linklike" onClick={() => setTraceId(part.calcId)}>{usd(part.value)}</button>
                  </td>
                </tr>
              );
            })}
            {debts.length === 0 && ws.borrower_monthly_debts === 0 && debtCalc && (
              <tr className="debt-part"><td className="help" colSpan={2}>No other monthly debts were counted.</td></tr>
            )}
            {debts.length === 0 && ws.detected_undisclosed_debts.map((d) => (
              <tr key={d.payee}><td className="help">Includes {d.payee}, found in bank statements but not on the credit report</td><td style={{ textAlign: "right" }}>{usd(d.monthly_amount)}</td></tr>
            ))}
            {ws.excluded_tradeline_ids.length > 0 && (
              <tr><td className="help" colSpan={2}>Not counted: {ws.excluded_tradeline_ids.join(", ")} (belongs to a non-borrowing spouse).</td></tr>
            )}
          </tbody>
        </table>
        {conditions.length > 0 && <p className="help">Conditions before closing are listed under What&apos;s needed.</p>}
      </Section>

      <Section id="assets" title="Assets" meta={`${ws.asset_accounts.length} account${ws.asset_accounts.length === 1 ? "" : "s"}`} defaultOpen={false}>
        <table className="table">
          <tbody>
            {ws.asset_accounts.length === 0 && <tr><td>No account balances were verified.</td></tr>}
            {ws.asset_accounts.map((a) => (
              <tr key={a.account + a.holder}>
                <td>{a.subtype} {a.account}<div className="help">{a.holder}. {a.reason}</div></td>
                <td style={{ textAlign: "right" }}>{usd(a.current_balance)}</td>
                <td>{a.included ? <span className="badge pass">Counted</span> : <span className="badge fail">Not counted</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {ws.gse_relief_program && (
          <p className="help">Rep and warrant relief ({ws.gse_relief_program}): {ws.gse_relief_eligible ? "eligible through the vendor data" : "not available, because income came from uploaded documents"}.</p>
        )}
      </Section>

      {evidence.length > 0 && (
        <Section id="evidence" title="Evidence reviewed" meta={`${evidence.length} item${evidence.length === 1 ? "" : "s"}`} defaultOpen={(ws.duplicate_notes ?? []).length > 0}>
          <table className="table">
            <thead><tr><th scope="col">Item</th><th scope="col">Read by</th><th scope="col">Checks</th><th scope="col">Confidence</th><th scope="col">Result</th><th scope="col"><span className="sr-only">Page</span></th></tr></thead>
            <tbody>
              {evidence.map((e) => (
                <tr key={e.id + e.file_ref}>
                  <td><strong>{e.id}</strong> {e.kind}<div className="help">{e.summary}</div></td>
                  <td className="help">{modelIn(e.read_by) ? <ModelBadge model={modelIn(e.read_by)} what="Read by" /> : e.read_by}</td>
                  <td className="help">{e.checks_total ? `${e.checks_passed}/${e.checks_total} passed` : "—"}</td>
                  <td className="help" title={e.confidence?.reasons.map((reason) => reason.text).join(". ")}>{e.confidence ? `${e.confidence.score} ${e.confidence.band}` : "—"}</td>
                  <td>
                    <span className={`badge ${e.status === "used" ? "pass" : e.status === "rejected" ? "fail" : "warn"}`}>
                      {e.status === "used" ? "Used" : e.status === "rejected" ? "Contradicts itself" : e.status === "held" ? "Not used" : /exact duplicate/i.test(e.summary) ? "Ignored" : e.status}
                    </span>
                  </td>
                  <td className="no-print" style={{ whiteSpace: "nowrap" }}>
                    {e.tier === "tier2" && isDocumentFile(e.file_ref) && <Link href={readerHref(e.file_ref, { find: evidenceFind(e.kind), page: e.pages?.[0] })}>View on page</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <Section id="audit" title="Full audit trail" meta={`${ws.calculation_trace.length} steps, worksheet ${ws.worksheet_id.slice(0, 8)}`} defaultOpen={false}>
        <ol className="trace">
          {(() => {
            let lastModel = "";
            return ws.calculation_trace.map((step, i) => {
              const named = modelIn(step.detail);
              if (named) lastModel = named;
              const model = MODEL_STEPS.has(step.step) ? named || lastModel : "";
              return (
                <li key={i} id={`trace-step-${i + 1}`}>
                  <strong>{step.step}.</strong> {model && <ModelBadge model={model} />} {step.detail}
                </li>
              );
            });
          })()}
        </ol>
      </Section>

      <Section id="json" title="Raw worksheet JSON" meta="what the API returns to other systems" defaultOpen={false}>
        <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>{JSON.stringify(ws, null, 2)}</pre>
      </Section>

      <PrintAppendix worksheet={ws} />
      <p className="help" style={{ marginTop: 16 }}>
        Calculated from the stored guideline book ({ws.selling_guide_ref}). This prototype supports an underwriter; it is not a lending decision or a
        professionally approved policy.
      </p>
    </div>
  );
}
