"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface Summary {
  guidelines: Record<string, unknown>;
  settings: { ocr_critical_field_confidence_floor: number; webhook_enabled: boolean };
  suite: { ran_at: string; results: { passed: boolean }[] } | null;
}

export default function DeskPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    Promise.all([fetch("/api/guidelines").then((res) => res.json()), fetch("/api/settings").then((res) => res.json()), fetch("/api/suite").then((res) => res.json())]).then(
      ([guidelines, settings, suite]) => setSummary({ guidelines: guidelines.guidelines, settings: settings.settings, suite: suite.suite }),
    );
  }, []);
  const results = summary?.suite?.results ?? [];
  const passed = results.filter((item) => item.passed).length;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Desk</h1>
          <p className="lede">LendArch reads a loan package, applies the investor guideline you have stored, and returns one worksheet: qualified, send back for documents, or rejected.</p>
        </div>
        <Link className="button" href="/suite">Run the official suite</Link>
      </div>
      <div className="grid cols-3">
        <div className="card"><div className="label">Guidelines on file</div><div className="metric">{summary ? Object.keys(summary.guidelines).length : "—"}</div></div>
        <div className="card"><div className="label">OCR confidence floor</div><div className="metric">{summary ? summary.settings.ocr_critical_field_confidence_floor : "—"}</div></div>
        <div className="card"><div className="label">Last official suite</div><div className="metric">{results.length ? `${passed}/${results.length}` : "—"}</div><div className="help">{summary?.suite ? new Date(summary.suite.ran_at).toLocaleString() : "Not run in this workspace yet"}</div></div>
      </div>
      <div className="grid cols-2" style={{ marginTop: 16 }}>
        <div className="card">
          <h2>Where a package can come from</h2>
          <p>The official 12 cases live in <code>loan_packages</code>. A case you build is saved under <code>data/custom_cases</code>. A point-of-sale system posts the same loan-package JSON to <code>/api/webhook/pos</code>.</p>
          <div className="row">
            <Link className="button secondary" href="/cases">Build a case</Link>
            <Link className="button secondary" href="/webhook">Webhook</Link>
          </div>
        </div>
        <div className="card">
          <h2>What actually changes a decision</h2>
          <p>Each guideline field is enforced: paystub freshness, W-2 years, statement months, seasonal history, and the DTI cap. Settings change the OCR floor, the ledger tolerance, which deposits count as income, and which account types count as cash.</p>
          <div className="row">
            <Link className="button secondary" href="/guidelines">Guidelines</Link>
            <Link className="button secondary" href="/settings">Settings</Link>
          </div>
        </div>
      </div>
    </>
  );
}
