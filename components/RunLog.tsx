"use client";

import { useEffect, useState } from "react";
import { buildRunLog } from "@/lib/run-log";
import type { LoanPackage, UnderwritingWorksheet } from "@/lib/types";

export function RunLog({
  title,
  loanPackage,
  worksheet,
}: {
  title: string;
  loanPackage: LoanPackage | null;
  worksheet: UnderwritingWorksheet | null;
}) {
  const lines = loanPackage && worksheet ? buildRunLog(loanPackage, worksheet) : [];
  const [shown, setShown] = useState(0);

  useEffect(() => {
    setShown(0);
    if (!lines.length) return;
    let count = 0;
    const timer = window.setInterval(() => {
      count += 1;
      setShown(count);
      if (count >= lines.length) window.clearInterval(timer);
    }, 45);
    return () => window.clearInterval(timer);
  }, [worksheet?.worksheet_id, loanPackage, lines.length]);

  return (
    <section className="card log-card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Run log</h2>
        <span className="help">{title}</span>
      </div>
      <p className="help">Received is the package that arrived. Processing is each engine step, including what the document model thought and which figures it kept. Output is the worksheet that was written. Open Input JSON or Output JSON to see the full documents.</p>
      {!worksheet || !loanPackage ? (
        <p>Run one case to fill this log.</p>
      ) : (
        <div className="log" aria-live="polite">
          {shown > 0 && (
            <details className="log-json" key={`in-${worksheet.worksheet_id}`}>
              <summary className="log-line">
                <span className="log-phase received">received</span>
                <span>Input JSON</span>
              </summary>
              <pre>{JSON.stringify(loanPackage, null, 2)}</pre>
            </details>
          )}
          {lines.slice(0, shown).map((line, index) => (
            <div className="log-line" key={`${line.phase}-${index}`}>
              <span className={`log-phase ${line.phase}`}>{line.phase}</span>
              <span>{line.message}</span>
            </div>
          ))}
          {shown >= lines.length && (
            <details className="log-json" key={`out-${worksheet.worksheet_id}`}>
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
