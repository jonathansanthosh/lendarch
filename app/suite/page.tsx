"use client";

import { useEffect, useState } from "react";
import { RunLog } from "@/components/RunLog";
import type { LoanPackage, SuiteCaseResult } from "@/lib/types";

interface OfficialRow {
  file: string;
  loan_id: string;
  borrower: string;
  guideline_key: string;
}

export default function SuitePage() {
  const [catalog, setCatalog] = useState<OfficialRow[]>([]);
  const [results, setResults] = useState<Record<string, SuiteCaseResult>>({});
  const [packages, setPackages] = useState<Record<string, LoanPackage>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/catalog").then((res) => res.json()).then((body) => setCatalog(body.official ?? []));
    fetch("/api/suite").then((res) => res.json()).then((body) => {
      const map: Record<string, SuiteCaseResult> = {};
      for (const result of body.suite?.results ?? []) map[result.file] = result;
      setResults(map);
    });
  }, []);

  useEffect(() => {
    if (!selected || packages[selected]) return;
    let cancel = false;
    fetch(`/api/cases?id=${encodeURIComponent(`official:${selected}`)}`)
      .then((res) => res.json())
      .then((body) => {
        if (!cancel && body.loan_package) {
          setPackages((current) => ({ ...current, [selected]: body.loan_package }));
        }
      });
    return () => {
      cancel = true;
    };
  }, [selected, packages]);

  async function runOne(file: string) {
    setBusy(file);
    setError("");
    setSelected(file);
    const response = await fetch("/api/suite", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file }),
    });
    const body = await response.json();
    setBusy(null);
    if (!response.ok) {
      setError(body.error ?? "The case failed.");
      return;
    }
    setResults((current) => ({ ...current, [file]: body.result }));
    setPackages((current) => ({ ...current, [file]: body.loan_package }));
  }

  async function runAll() {
    setBusy("all");
    setError("");
    const response = await fetch("/api/suite", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const body = await response.json();
    setBusy(null);
    if (!response.ok) {
      setError(body.error ?? "The suite failed.");
      return;
    }
    const map: Record<string, SuiteCaseResult> = {};
    for (const result of body.results as SuiteCaseResult[]) map[result.file] = result;
    setResults(map);
    if (!selected && body.results[0]) setSelected(body.results[0].file);
  }

  const selectedResult = selected ? results[selected] : undefined;
  const ran = Object.keys(results).length;
  const passed = Object.values(results).filter((item) => item.passed).length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Official suite</h1>
          <p className="lede">Each packaged case has its own Run button. The log under the table shows the package that was received, each processing step, and the worksheet that came back.</p>
        </div>
        <button onClick={runAll} disabled={busy !== null}>{busy === "all" ? "Running…" : "Run all 12"}</button>
      </div>
      {error && <div className="error">{error}</div>}
      {ran > 0 && <p>{passed} of {ran} ran cases match the oracle.</p>}
      <div className="card">
        <table>
          <thead>
            <tr><th>Case</th><th>Borrower</th><th>Guideline</th><th></th><th>Result</th><th>Decision</th></tr>
          </thead>
          <tbody>
            {catalog.map((item) => {
              const result = results[item.file];
              return (
                <tr key={item.file} className={selected === item.file ? "selected" : "clickable"} onClick={() => setSelected(item.file)}>
                  <td>{item.loan_id}</td>
                  <td>{item.borrower}</td>
                  <td>{item.guideline_key}</td>
                  <td>
                    <button className="small" type="button" onClick={(event) => { event.stopPropagation(); runOne(item.file); }} disabled={busy !== null}>
                      {busy === item.file ? "Running…" : "Run"}
                    </button>
                  </td>
                  <td>{result ? <span className={`badge ${result.passed ? "pass" : "fail"}`}>{result.passed ? "Match" : "Differ"}</span> : "—"}</td>
                  <td>
                    {result ? (
                      <>
                        <span className={`badge ${result.worksheet.outcome}`}>{result.worksheet.outcome.replaceAll("_", " ")}</span>
                        <div className="help">{result.worksheet.reason_code}</div>
                      </>
                    ) : "Not run"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 16 }}>
        <RunLog
          title={selected ?? "No case selected"}
          loanPackage={selected ? packages[selected] ?? null : null}
          worksheet={selectedResult?.worksheet ?? null}
        />
      </div>
      {selectedResult && selectedResult.mismatches.length > 0 && (
        <div className="error" style={{ marginTop: 12 }}>{selectedResult.mismatches.join(" · ")}</div>
      )}
    </>
  );
}
