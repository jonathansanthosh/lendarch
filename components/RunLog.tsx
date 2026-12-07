"use client";

import { useEffect, useRef } from "react";
import { buildRunLog, type RunLogLine } from "@/lib/run-log";
import type { LoanPackage, UnderwritingWorksheet } from "@/lib/types";

export function RunLog({
  title,
  loanPackage,
  worksheet,
  lines,
  thinking,
  active = false,
}: {
  title: string;
  loanPackage: LoanPackage | null;
  worksheet: UnderwritingWorksheet | null;
  lines?: RunLogLine[] | null;
  thinking?: string | null;
  active?: boolean;
}) {
  const shown = lines ?? (loanPackage && worksheet ? buildRunLog(loanPackage, worksheet) : null);
  const logRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    const el = logRef.current;
    if (!el || !stick.current) return;
    el.scrollTop = el.scrollHeight;
  }, [shown, thinking]);

  return (
    <section className="card log-card no-print">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Run log</h2>
        <span className="help">{title}</span>
      </div>
      <p className="help">Received is the package that arrived. Processing lines appear as the desk works, including the document model’s thinking while a page is still being read. Output is the worksheet. Open Input JSON or Output JSON to see the full documents.</p>
      {!shown ? (
        <p>Run one case to fill this log.</p>
      ) : (
        <div
          className="log"
          aria-live="polite"
          ref={logRef}
          onScroll={(event) => {
            const el = event.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          }}
        >
          {loanPackage && (
            <details className="log-json">
              <summary className="log-line">
                <span className="log-phase received">received</span>
                <span>Input JSON</span>
              </summary>
              <pre>{JSON.stringify(loanPackage, null, 2)}</pre>
            </details>
          )}
          {shown.map((line, index) => (
            <div className="log-line" key={`${line.phase}-${index}`}>
              <span className={`log-phase ${line.phase}`}>{line.phase}</span>
              <span>{line.message}</span>
            </div>
          ))}
          {thinking && (
            <div className="log-line log-draft">
              <span className="log-phase processing">processing</span>
              <span>Model thinking: {thinking}</span>
            </div>
          )}
          {active && !thinking && (
            <div className="log-line log-draft">
              <span className="log-phase processing">processing</span>
              <span>Working…</span>
            </div>
          )}
          {worksheet && (
            <details className="log-json">
              <summary className="log-line">
                <span className="log-phase output">output</span>
                <span>Output JSON</span>
              </summary>
              <pre>{JSON.stringify(worksheet, null, 2)}</pre>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
