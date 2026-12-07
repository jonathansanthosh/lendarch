"use client";

import { useEffect, useRef, useState } from "react";
import { RunLog } from "@/components/RunLog";
import { followRun } from "@/lib/follow-run";
import type { LiveRunSnapshot } from "@/lib/live-run-types";
import type { RunLogLine } from "@/lib/run-log";
import type { ExpectedOutcome, LoanPackage, SuiteCaseResult, UnderwritingWorksheet } from "@/lib/types";

function reasonCode(code: string): string {
  return code.replaceAll("_", "_\u200b");
}

interface OfficialRow {
  file: string;
  loan_id: string;
  borrower: string;
  guideline_key: string;
  expected_outcome: string;
  expected_reason_code: string;
  expected: ExpectedOutcome;
}

export default function SuitePage() {
  const [catalog, setCatalog] = useState<OfficialRow[]>([]);
  const [results, setResults] = useState<Record<string, SuiteCaseResult>>({});
  const [packages, setPackages] = useState<Record<string, LoanPackage>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [live, setLive] = useState<LiveRunSnapshot | null>(null);
  const [storedLogs, setStoredLogs] = useState<Record<string, { lines: RunLogLine[]; worksheet: UnderwritingWorksheet }>>({});
  const [jsonOpen, setJsonOpen] = useState<string | null>(null);
  const watch = useRef<AbortController | null>(null);
  const follow = useRef(true);

  useEffect(() => () => watch.current?.abort(), []);

  useEffect(() => {
    fetch("/api/catalog").then((res) => res.json()).then((body) => setCatalog(body.official ?? []));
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

  function applyRun(run: LiveRunSnapshot) {
    setLive(run);
    if (follow.current && run.activeFile) setSelected(run.activeFile);
    if (run.loanPackage && run.activeFile) {
      setPackages((current) => ({ ...current, [run.activeFile as string]: run.loanPackage as LoanPackage }));
    }
    if (run.completed.length) {
      setResults((current) => {
        const next = { ...current };
        for (const item of run.completed) next[item.file] = item.result;
        return next;
      });
      setPackages((current) => {
        const next = { ...current };
        for (const item of run.completed) next[item.file] = item.loanPackage;
        return next;
      });
      setStoredLogs((current) => {
        const next = { ...current };
        for (const item of run.completed) next[item.file] = { lines: item.lines, worksheet: item.result.worksheet };
        return next;
      });
    }
    if (run.error) setError(run.error);
  }

  async function watchRun(runId: string) {
    watch.current?.abort();
    const controller = new AbortController();
    watch.current = controller;
    try {
      await followRun(runId, applyRun, controller.signal);
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(caught instanceof Error ? caught.message : "The run failed.");
        setLive((current) => current ? { ...current, status: "error", thinking: null } : current);
      }
    } finally {
      if (watch.current === controller) setBusy(null);
    }
  }

  async function runOne(file: string) {
    setBusy(file);
    setError("");
    follow.current = true;
    setSelected(file);
    setLive({
      id: "",
      status: "running",
      title: file,
      activeFile: file,
      lines: [{ phase: "processing", message: "Opening this case." }],
      thinking: null,
      loanPackage: null,
      worksheet: null,
      error: null,
      completed: [],
    });
    setResults((current) => {
      const next = { ...current };
      delete next[file];
      return next;
    });
    setStoredLogs((current) => {
      const next = { ...current };
      delete next[file];
      return next;
    });
    const response = await fetch("/api/suite", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file }),
    });
    const body = await response.json();
    if (!response.ok) {
      setBusy(null);
      setError(body.error ?? "The case failed.");
      return;
    }
    await watchRun(body.runId);
  }

  async function runAll() {
    setBusy("all");
    setError("");
    follow.current = true;
    setResults({});
    setStoredLogs({});
    setSelected(null);
    setLive({
      id: "",
      status: "running",
      title: "official-suite",
      activeFile: null,
      lines: [{ phase: "processing", message: "Starting the official cases, one at a time." }],
      thinking: null,
      loanPackage: null,
      worksheet: null,
      error: null,
      completed: [],
    });
    const response = await fetch("/api/suite", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const body = await response.json();
    if (!response.ok) {
      setBusy(null);
      setError(body.error ?? "The suite failed.");
      return;
    }
    await watchRun(body.runId);
  }

  const selectedResult = selected ? results[selected] : undefined;
  const stored = selected ? storedLogs[selected] : undefined;
  const watchingLive = Boolean(
    live &&
    (!selected || !live.activeFile || selected === live.activeFile) &&
    (live.status === "running" || (live.status === "error" && !stored)),
  );
  const logLines = watchingLive ? live?.lines ?? null : stored?.lines ?? null;
  const logThinking = watchingLive ? live?.thinking ?? null : null;
  const logPackage = watchingLive
    ? live?.loanPackage ?? (selected ? packages[selected] ?? null : null)
    : selected ? packages[selected] ?? null : null;
  const logWorksheet = watchingLive ? live?.worksheet ?? null : stored?.worksheet ?? selectedResult?.worksheet ?? null;
  const logActive = Boolean(watchingLive && live?.status === "running");
  const ran = Object.keys(results).length;
  const passed = Object.values(results).filter((item) => item.passed).length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Official suite</h1>
          <p className="lede">Nothing runs when this page opens. Press Run on one case, or Run all 12. The log fills while that case is still running. After it finishes, the row shows the expected decision beside the actual decision, whether they match, and the time of that run.</p>
        </div>
        <button onClick={runAll} disabled={busy !== null}>{busy === "all" ? "Running…" : "Run all 12"}</button>
      </div>
      {error && <div className="error">{error}</div>}
      {ran > 0 && <p>{passed} of {ran} ran cases match the oracle.</p>}
      <div className="card">
        <table>
          <thead>
            <tr><th>Case</th><th>Borrower</th><th>Guideline</th><th></th><th>Result</th></tr>
          </thead>
          <tbody>
            {catalog.map((item) => {
              const result = results[item.file];
              return (
                <tr key={item.file} className={selected === item.file ? "selected" : "clickable"} onClick={() => { follow.current = live?.status === "running" && live.activeFile === item.file; setSelected(item.file); }}>
                  <td>{item.loan_id}</td>
                  <td>{item.borrower}</td>
                  <td>{item.guideline_key}</td>
                  <td>
                    <button className="small" type="button" onClick={(event) => { event.stopPropagation(); runOne(item.file); }} disabled={busy !== null}>
                      {busy === item.file ? "Running…" : "Run"}
                    </button>
                  </td>
                  <td>
                    {result ? (
                      <div className="result-cell">
                        <div className="compare">
                          <div>
                            <div className="label">Expected</div>
                            <span className={`badge ${item.expected_outcome}`}>{item.expected_outcome.replaceAll("_", " ")}</span>
                            <div className="help">{reasonCode(item.expected_reason_code)}</div>
                          </div>
                          <div>
                            <div className="label">Actual</div>
                            <span className={`badge ${result.worksheet.outcome}`}>{result.worksheet.outcome.replaceAll("_", " ")}</span>
                            <div className="help">{reasonCode(result.worksheet.reason_code)}</div>
                          </div>
                        </div>
                        <div className="result-meta">
                          <div className="row">
                            <span className={`badge ${result.passed ? "pass" : "fail"}`}>{result.passed ? "Match" : "Differ"}</span>
                            <button
                              type="button"
                              className="json-pill"
                              aria-expanded={jsonOpen === item.file}
                              onClick={(event) => {
                                event.stopPropagation();
                                setJsonOpen((current) => current === item.file ? null : item.file);
                              }}
                            >
                              {jsonOpen === item.file ? "Close" : "JSON"}
                            </button>
                          </div>
                          <div className="help">{new Date(result.worksheet.evaluated_at).toLocaleString()}</div>
                          {jsonOpen === item.file && (
                            <div className="json-compare" role="region" aria-label="Expected and actual JSON">
                              <div className="json-pane">
                                <div className="label">Expected</div>
                                <pre>{JSON.stringify(item.expected, null, 2)}</pre>
                              </div>
                              <div className="json-pane">
                                <div className="label">Actual</div>
                                <pre>{JSON.stringify(result.worksheet, null, 2)}</pre>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 16 }}>
        <RunLog
          title={watchingLive && live?.activeFile ? live.activeFile : selected ?? "No case selected"}
          loanPackage={logPackage}
          worksheet={logWorksheet}
          lines={logLines}
          thinking={logThinking}
          active={logActive}
        />
      </div>
      {selectedResult && selectedResult.mismatches.length > 0 && (
        <div className="error" style={{ marginTop: 12 }}>{selectedResult.mismatches.join(" · ")}</div>
      )}
    </>
  );
}
