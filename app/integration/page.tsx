"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { followRun } from "@/lib/follow-run";
import type { LiveRunSnapshot } from "@/lib/live-run-types";
import { reasonText, stageOf, STAGE_LABEL } from "@/lib/reasons";
import type { LoanPackage } from "@/lib/types";

interface Group { set: string; label: string; loans: { file: string; title: string; loan_id: string; borrower: string }[] }

const STEPS = [
  { key: "received", label: "Package received", test: (m: string) => /loan|applicant|package|tier/i.test(m) },
  { key: "reading", label: "Reading documents", test: (m: string) => /^Document intelligence|^Image confidence/i.test(m) },
  { key: "checks", label: "Self-checks and labels", test: (m: string) => /^Self-check|^Row classification|^Reader decision|^Ledger check/i.test(m) },
  { key: "rules", label: "Investor rules", test: (m: string) => /^Guideline|^Statement window|^Deposit clustering|^Variable income|^Paystub|^DTI|^Refinance|^Cash to close|^Underwriter review|^Document window|^Self-employment|^Large deposits/i.test(m) },
  { key: "decision", label: "Decision returned", test: (m: string) => /^Decision|outcome|reason code/i.test(m) },
];

const usd = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString("en-US", { style: "currency", currency: "USD" }));

export default function IntegrationPage() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [choice, setChoice] = useState("lendarch|");
  const [pkg, setPkg] = useState<LoanPackage | null>(null);
  const [run, setRun] = useState<LiveRunSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    fetch("/api/integration").then((r) => r.json()).then((b) => {
      setGroups(b.groups);
      const first = b.groups[0]?.loans[1] ?? b.groups[0]?.loans[0];
      if (first) setChoice(`${b.groups[0].set}|${first.file}`);
    });
  }, []);

  useEffect(() => {
    const [set, file] = choice.split("|");
    if (!file) return;
    setRun(null);
    fetch(`/api/integration?set=${set}&file=${encodeURIComponent(file)}`).then((r) => r.json()).then((b) => setPkg(b.loan_package));
  }, [choice]);

  useEffect(() => {
    if (!busy || started === null) return;
    const t = setInterval(() => setElapsed(Date.now() - started), 100);
    return () => clearInterval(t);
  }, [busy, started]);

  async function send() {
    if (!pkg) return;
    setBusy(true);
    setRun(null);
    const t0 = Date.now();
    setStarted(t0);
    try {
      const res = await fetch("/api/underwrite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ loan_package: pkg, source: "integration-demo" }),
      });
      const body = await res.json();
      await followRun(body.runId, (snap) => setRun({ ...snap }));
    } finally {
      setElapsed(Date.now() - t0);
      setBusy(false);
    }
  }

  const messages = (run?.lines ?? []).map((l) => l.message);
  const reached = useMemo(() => STEPS.map((s) => messages.some((m) => s.test(m))), [messages]);
  const ws = run?.worksheet ?? null;
  const docs = pkg?.verification_evidence.tier_2_uploaded_documents ?? [];
  const feeds = pkg?.verification_evidence.tier_1_digital_feeds ?? [];
  const requestBody = pkg ? JSON.stringify(pkg, null, 2) : "";

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Integration demo</h1>
          <p className="lede">
            A lender&apos;s loan system (simulated here as Encompass) sends a loan package to LendArch over the API. Watch each step, then see the
            response the lender&apos;s system receives and the report a person reads.
          </p>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: "1fr 1.15fr 1fr", alignItems: "start" }}>
        {/* 1. Lender system */}
        <div className="card">
          <div className="label">1 · Lender&apos;s system</div>
          <h2 style={{ marginTop: 6 }}>Loan to send</h2>
          <select value={choice} onChange={(e) => setChoice(e.target.value)} style={{ width: "100%" }} disabled={busy}>
            {groups.map((g) => (
              <optgroup key={g.set} label={g.label}>
                {g.loans.map((l) => <option key={l.file} value={`${g.set}|${l.file}`}>{l.title}</option>)}
              </optgroup>
            ))}
          </select>
          {pkg && (
            <>
              <table className="table" style={{ marginTop: 12 }}>
                <tbody>
                  <tr><td className="label">Borrower</td><td>{pkg.applicants.filter((a) => a.role !== "NON_BORROWING_SPOUSE").map((a) => a.full_name).join(" & ")}</td></tr>
                  <tr><td className="label">Loan</td><td>{usd(pkg.loan_terms.loan_amount)} · {pkg.loan_terms.loan_purpose?.toLowerCase()}</td></tr>
                  <tr><td className="label">Program</td><td>{pkg.package_metadata.target_investor.replaceAll("_", " ")} · {pkg.package_metadata.product_code.replaceAll("_", " ")}</td></tr>
                  <tr><td className="label">Stated income</td><td>{usd(pkg.applicants[0]?.pos_stated_monthly_income)} / month</td></tr>
                  <tr><td className="label">Evidence</td><td>{feeds.length} vendor feed(s), {docs.length} uploaded file(s)</td></tr>
                </tbody>
              </table>
              <ul className="list" style={{ fontSize: 13 }}>
                {docs.map((d) => (
                  <li key={d.doc_id}>
                    {d.pos_upload_label.replace("_", " ").toLowerCase()}: <Link href={`/reader?file=${encodeURIComponent(d.file_ref)}`} target="_blank">{d.file_ref.split("/").pop()}</Link>
                  </li>
                ))}
              </ul>
              <div className="label" style={{ marginTop: 12 }}>The request</div>
              <pre className="code">{`POST /api/webhook/pos
content-type: application/json
x-lendarch-secret: ••••••

${requestBody.slice(0, 420)}…`}</pre>
              <button onClick={send} disabled={busy} style={{ width: "100%", marginTop: 8 }}>
                {busy ? "Sending…" : "Send to LendArch"}
              </button>
            </>
          )}
        </div>

        {/* 2. Processing */}
        <div className="card">
          <div className="label">2 · LendArch processing</div>
          <h2 style={{ marginTop: 6 }}>What is happening{run ? ` · ${(elapsed / 1000).toFixed(1)} s` : ""}</h2>
          <div className="steps">
            {STEPS.map((s, i) => {
              const done = run?.status === "done" ? true : reached[i];
              const current = busy && reached[i] && !reached.slice(i + 1).some(Boolean);
              return (
                <div key={s.key} className={`step ${done ? "done" : ""} ${current ? "current" : ""}`}>
                  <span className="dot">{done ? "✓" : i + 1}</span> {s.label}
                </div>
              );
            })}
          </div>
          <div className="ilog">
            {!run && <p className="help">Press “Send to LendArch”. Each line below is a real step the engine writes to the audit trail.</p>}
            {(run?.lines ?? []).filter((l) => l.phase === "processing").map((l, i) => (
              <div key={i} className="ilog-line">{l.message}</div>
            ))}
          </div>
        </div>

        {/* 3. Response */}
        <div className="card">
          <div className="label">3 · Response to the lender&apos;s system</div>
          {!ws && <p className="help" style={{ marginTop: 12 }}>The decision appears here when processing finishes.</p>}
          {ws && (
            <>
              <div className={`banner ${stageOf(ws)}`} style={{ marginTop: 10, padding: 16, display: "block" }}>
                <div className="banner-stage">{STAGE_LABEL[stageOf(ws)]}</div>
                <div style={{ fontFamily: "var(--serif)", fontSize: 20, margin: "4px 0" }}>{reasonText(ws.reason_code).title}</div>
                <div className="help">
                  Income {usd(ws.gross_monthly_qualifying_income)} · DTI {ws.dti_percent ?? "—"}% (limit {ws.max_dti_percent}%) · {(ws.borrower_requests ?? []).length} request(s)
                </div>
              </div>
              <Link className="button" href={`/loans/${ws.worksheet_id}`} style={{ display: "block", textAlign: "center", marginTop: 12 }}>
                Open the decision report
              </Link>
              <div className="label" style={{ marginTop: 12 }}>HTTP 200 · JSON the system stores</div>
              <pre className="code">{JSON.stringify(
                {
                  loan_id: ws.loan_id,
                  outcome: ws.outcome,
                  reason_code: ws.reason_code,
                  gross_monthly_qualifying_income: ws.gross_monthly_qualifying_income,
                  dti_percent: ws.dti_percent,
                  max_dti_percent: ws.max_dti_percent,
                  verified_liquid_assets: ws.verified_liquid_assets,
                  required_cash_to_close: ws.required_cash_to_close,
                  missing_or_illegible_items: ws.missing_or_illegible_items,
                  borrower_requests: ws.borrower_requests,
                  rule_version: ws.rule_version,
                  worksheet_id: ws.worksheet_id,
                },
                null,
                2,
              )}</pre>
            </>
          )}
        </div>
      </div>
    </>
  );
}
