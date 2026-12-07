"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { RunLog } from "@/components/RunLog";
import { WorksheetView } from "@/components/WorksheetView";
import { followRun } from "@/lib/follow-run";
import type { RunLogLine } from "@/lib/run-log";
import type { LoanPackage, UnderwritingWorksheet } from "@/lib/types";

interface Receipt { receipt_id: string; received_at: string; loan_id: string; outcome: string; reason_code: string; }

interface CatalogCase {
  set: string;
  set_label: string;
  file: string;
  loan_id: string;
  borrower: string;
}

interface SavedCase {
  case_id: string;
  name: string;
  loan_package: LoanPackage;
}

const LAST_RUN = "lendarch.webhook.last";

interface LastRun {
  choice: string;
  worksheet: UnderwritingWorksheet | null;
  logPackage: LoanPackage | null;
  lines: RunLogLine[] | null;
  error: string;
}

function readLastRun(): LastRun | null {
  try {
    const raw = sessionStorage.getItem(LAST_RUN);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LastRun;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeLastRun(value: LastRun) {
  try {
    sessionStorage.setItem(LAST_RUN, JSON.stringify(value));
  } catch {
    try {
      sessionStorage.setItem(LAST_RUN, JSON.stringify({ ...value, lines: null }));
    } catch {
      /* the run stays on screen for this visit */
    }
  }
}

export default function WebhookPage() {
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [cases, setCases] = useState<CatalogCase[]>([]);
  const [saved, setSaved] = useState<SavedCase[]>([]);
  const [choice, setChoice] = useState("");
  const [secretOn, setSecretOn] = useState(false);
  const [worksheet, setWorksheet] = useState<UnderwritingWorksheet | null>(null);
  const [logPackage, setLogPackage] = useState<LoanPackage | null>(null);
  const [lines, setLines] = useState<RunLogLine[] | null>(null);
  const [thinking, setThinking] = useState<string | null>(null);
  const [logActive, setLogActive] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const watch = useRef<AbortController | null>(null);
  const logAnchor = useRef<HTMLDivElement>(null);
  const restored = useRef(false);

  useEffect(() => {
    const saved = readLastRun();
    if (saved) {
      if (saved.choice) setChoice(saved.choice);
      setWorksheet(saved.worksheet);
      setLogPackage(saved.logPackage);
      setLines(saved.lines);
      if (saved.error) setError(saved.error);
    }
    restored.current = true;
    return () => watch.current?.abort();
  }, []);

  function load() {
    fetch("/api/catalog").then((res) => res.json()).then((body) => {
      const rows = (body.cases ?? []) as CatalogCase[];
      const custom = (body.custom ?? []) as SavedCase[];
      setCases(rows);
      setSaved(custom);
      setReceipts(body.receipts ?? []);
      setChoice((current) => current || (rows[0] ? publishedId(rows[0]) : custom[0] ? savedId(custom[0].case_id) : ""));
    });
    fetch("/api/settings").then((res) => res.json()).then((body) => setSecretOn(Boolean(body.settings.webhook_shared_secret)));
  }
  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!restored.current) return;
    if (!worksheet && !logPackage && !lines?.length) return;
    writeLastRun({ choice, worksheet, logPackage, lines, error });
  }, [choice, worksheet, logPackage, lines, error]);

  const groups = useMemo(() => {
    const order: { id: string; label: string; options: { id: string; label: string }[] }[] = [];
    for (const row of cases) {
      let group = order.find((item) => item.id === row.set);
      if (!group) {
        group = { id: row.set, label: row.set_label, options: [] };
        order.push(group);
      }
      group.options.push({
        id: publishedId(row),
        label: `${row.file.replace(/\.json$/, "")} · ${row.borrower || row.loan_id}`,
      });
    }
    if (saved.length) {
      order.push({
        id: "saved",
        label: "Saved on this desk",
        options: saved.map((item) => ({
          id: savedId(item.case_id),
          label: item.name || item.loan_package.package_metadata.loan_id,
        })),
      });
    }
    return order;
  }, [cases, saved]);

  const selected = cases.find((row) => publishedId(row) === choice);

  async function sendPackage() {
    if (!choice) return;
    setBusy(true);
    setError("");
    setWorksheet(null);
    setThinking(null);
    setLines([]);
    setLogActive(true);
    const id = choice.startsWith("saved:") ? choice.slice("saved:".length) : choice;
    const sample = await fetch(`/api/cases?id=${encodeURIComponent(id)}`).then((res) => res.json());
    if (!sample.loan_package) {
      setBusy(false);
      setLogActive(false);
      setError(sample.error || "That package could not be loaded.");
      return;
    }
    setLogPackage(sample.loan_package);
    requestAnimationFrame(() => logAnchor.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    watch.current?.abort();
    const controller = new AbortController();
    watch.current = controller;
    try {
      const response = await fetch("/api/webhook/pos?stream=1", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sample.loan_package),
        signal: controller.signal,
      });
      const body = await response.json();
      if (!response.ok || !body.runId) {
        setError(body.error || "The webhook did not start a run.");
        return;
      }
      const finished = await followRun(body.runId, (run) => {
        setLines(run.lines);
        setThinking(run.thinking);
        if (run.loanPackage) setLogPackage(run.loanPackage);
        if (run.worksheet) setWorksheet(run.worksheet);
      }, controller.signal);
      if (finished.status === "error") setError(finished.error || "The webhook rejected the package.");
      else if (finished.worksheet) setWorksheet(finished.worksheet);
      load();
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError((err as Error).message);
    } finally {
      setBusy(false);
      setLogActive(false);
      setThinking(null);
    }
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const samplePath = selected ? `${selected.set === "official" ? "loan_packages" : selected.set === "extended" ? "loan_packages_extended" : "loan_packages_lendarch"}/${selected.file}` : "loan_packages/TC01_tier1_happy_path.json";
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Webhook</h1>
          <p className="lede">A POS or LOS posts one loan package. The response is the same worksheet the desk produces. Pick any official, extended, sample, or saved package below and post that one. {secretOn ? "A shared secret is required." : "No shared secret is set, so local posts are accepted."}</p>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="card">
        <h2>Send a package</h2>
        <p>One package runs at a time. The list is every test case on this desk, plus any case saved from Cases.</p>
        <div className="field">
          <span>Package</span>
          <select value={choice} onChange={(event) => setChoice(event.target.value)} disabled={busy || groups.length === 0}>
            {groups.map((group) => (
              <optgroup key={group.id} label={group.label}>
                {group.options.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <button onClick={sendPackage} disabled={busy || !choice}>{busy ? "Sending…" : "Post this package"}</button>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Endpoint</h2>
        <p><code>POST {origin}/api/webhook/pos</code></p>
        <p>Header <code>x-lendarch-secret</code> is checked when a secret is saved in settings. The body is a loan package: metadata, terms, applicants, tradelines, and <code>verification_evidence</code> file references the server can read. Any package file works. The example uses the package selected above.</p>
        <pre>{`curl -X POST ${origin}/api/webhook/pos \\
  -H "content-type: application/json" \\
  -H "x-lendarch-secret: YOUR_SECRET" \\
  --data @${samplePath}`}</pre>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Recent receipts</h2>
        {receipts.length === 0 && <p>No package has arrived on this endpoint yet.</p>}
        <ul>
          {receipts.map((receipt) => (
            <li key={receipt.receipt_id}>{new Date(receipt.received_at).toLocaleString()} · {receipt.loan_id} · {receipt.outcome} · {receipt.reason_code}</li>
          ))}
        </ul>
      </div>
      {worksheet && <div style={{ marginTop: 16 }}><WorksheetView worksheet={worksheet} /></div>}
      <div ref={logAnchor} style={{ marginTop: 16 }}>
        <RunLog
          title={logPackage?.package_metadata.loan_id ?? "No package posted"}
          loanPackage={logPackage}
          worksheet={logActive ? null : worksheet}
          lines={lines}
          thinking={thinking}
          active={logActive}
        />
      </div>
    </>
  );
}

function publishedId(row: { set: string; file: string }) {
  return `case:${row.set}:${row.file}`;
}

function savedId(caseId: string) {
  return `saved:${caseId}`;
}
