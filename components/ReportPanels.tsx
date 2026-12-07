"use client";

import Link from "next/link";
import { isDocumentFile, readerHref } from "@/lib/locate";
import type { Calculation, UnderwritingWorksheet } from "@/lib/types";

const usd = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

const DEPOSIT_LABEL: Record<string, string> = {
  payroll_matched: "Payroll, matched to a paystub",
  payroll: "Payroll or probable paycheck",
  transfer_own: "Transfer from the borrower's own account",
  p2p: "Person to person",
  refund: "Refund",
  loan_proceeds: "Loan proceeds",
  other_income: "Other income",
  unexplained: "Unexplained",
};

export function ConfidenceCard({ worksheet }: { worksheet: UnderwritingWorksheet }) {
  const score = worksheet.decision_confidence;
  if (!score) return null;
  return (
    <section className="card" style={{ marginTop: 16 }} aria-labelledby="confidence-h">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <h2 id="confidence-h" style={{ margin: 0 }}>Confidence</h2>
        <span className={`badge ${score.band === "High" ? "pass" : score.band === "Low" ? "fail" : "warn"}`}>{score.band}</span>
      </div>
      <p className="metric" style={{ margin: "8px 0" }}>{score.score}</p>
      <p className="help">This score explains the file. It does not change the decision unless a review threshold in Settings is on.</p>
      <ul className="calc-inputs">
        {score.reasons.map((reason) => (
          <li key={reason.text}>
            <span>{reason.text}</span>
            <strong>{reason.points > 0 ? `+${reason.points}` : reason.points}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MonthStrip({ worksheet }: { worksheet: UnderwritingWorksheet }) {
  const windows = worksheet.statement_windows ?? [];
  if (!windows.length) return null;
  return (
    <section className="card" style={{ marginTop: 16 }} aria-labelledby="months-h">
      <h2 id="months-h">Statement months</h2>
      <p className="help">Required months for each account. A missing month is marked. This is the same window the desk already used. It is not calculated a second time.</p>
      {windows.map((window) => (
        <div key={window.account} style={{ marginTop: 12 }}>
          <strong>{window.account}</strong>
          {window.gap_found && <span className="help"> Gap found at {window.gap_found}.</span>}
          <div className="month-strip">
            {window.required.map((month) => {
              const present = window.present.includes(month);
              return (
                <span key={month} className={`month-chip ${present ? "present" : "missing"}`}>
                  {month}
                  <span className="sr-only">{present ? " present" : " missing"}</span>
                </span>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}

export function IncomeComparison({ worksheet }: { worksheet: UnderwritingWorksheet }) {
  const rows = worksheet.income_comparison ?? [];
  if (!rows.length) return null;
  return (
    <section className="card" style={{ marginTop: 16 }} aria-labelledby="compare-h">
      <h2 id="compare-h">Income sources side by side</h2>
      <p className="help">Each source next to the income used for that employer. A prior-year W-2 or a bank deposit is shown for reference. Deposits are take-home pay and are not compared with gross.</p>
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Source</th>
            <th scope="col" style={{ textAlign: "right" }}>Monthly</th>
            <th scope="col" style={{ textAlign: "right" }}>Difference</th>
            <th scope="col"><span className="sr-only">Page</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.employer}-${row.source}`}>
              <td>
                <strong>{row.source}</strong>
                <div className="help">{row.employer}. {row.note}</div>
                {row.disagrees && <span className="badge warn">Differs</span>}
              </td>
              <td style={{ textAlign: "right" }}>{usd(row.monthly)}</td>
              <td style={{ textAlign: "right" }}>{usd(row.difference)}{row.difference_percent !== null ? ` (${row.difference_percent}%)` : ""}</td>
              <td className="no-print">
                {row.link && isDocumentFile(row.link.file_ref) && (
                  <Link href={readerHref(row.link.file_ref, { page: row.link.page, box: row.link.box })}>View on page</Link>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function DepositsPanel({ worksheet }: { worksheet: UnderwritingWorksheet }) {
  const panel = worksheet.deposits;
  if (!panel || panel.rows.length === 0) return null;
  return (
    <section className="card" style={{ marginTop: 16 }} aria-labelledby="deposits-h">
      <h2 id="deposits-h">Every deposit in the window</h2>
      <p className="help">
        {Object.entries(panel.totals)
          .map(([status, bucket]) => `${DEPOSIT_LABEL[status] ?? status}: ${bucket.count} totaling ${usd(bucket.amount)}`)
          .join(". ")}
        {panel.dropped_overlap ? ` ${panel.dropped_overlap} overlapping transactions were counted once.` : ""}
      </p>
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Description</th>
            <th scope="col" style={{ textAlign: "right" }}>Amount</th>
            <th scope="col">Status</th>
            <th scope="col"><span className="sr-only">Page</span></th>
          </tr>
        </thead>
        <tbody>
          {panel.rows.map((row, index) => (
            <tr key={`${row.date}-${row.account}-${index}`}>
              <td>{row.date}<div className="help">{row.account}</div></td>
              <td>{row.description}{row.note && <div className="help">{row.note}</div>}{row.above_threshold && <div className="help">Above the sourcing threshold.</div>}</td>
              <td style={{ textAlign: "right" }}>{usd(row.amount)}</td>
              <td>{DEPOSIT_LABEL[row.status] ?? row.status}</td>
              <td className="no-print">
                {isDocumentFile(row.file_ref) && (
                  <Link href={readerHref(row.file_ref, { page: row.page, box: row.box, find: row.description })}>View on page</Link>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function CalcTrace({ calculation, onClose, onOpen }: { calculation: Calculation; onClose: () => void; onOpen: (id: string) => void }) {
  return (
    <aside className="calc-trace" role="dialog" aria-label={calculation.label}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>{calculation.label}</h2>
        <button type="button" className="secondary small" onClick={onClose}>Close</button>
      </div>
      <p className="help">{calculation.id}. {calculation.formula}</p>
      <p className="calc-worked">{calculation.formula_with_values}</p>
      <ul className="calc-inputs">
        {calculation.inputs.map((input, index) => (
          <li key={`${input.label}-${index}`}>
            <span>
              {input.calc_id ? (
                <button type="button" className="linklike" onClick={() => onOpen(input.calc_id!)}>{input.label}</button>
              ) : (
                input.label
              )}
              {input.source?.field_confidence !== undefined && (
                <span className="help" title={`Field confidence ${input.source.field_confidence} out of 100`}> · {input.source.field_confidence}{input.source.uncertain ? " uncertain" : ""}</span>
              )}
            </span>
            <strong>{usd(input.value)}</strong>
            {input.source && isDocumentFile(input.source.file_ref) && (
              <Link href={readerHref(input.source.file_ref, { page: input.source.page, box: input.source.box, find: input.label }) + (input.source.uncertain ? "&uncertain=1" : "")}>View on page</Link>
            )}
          </li>
        ))}
      </ul>
      {calculation.rule_id && (
        <p className="help">
          Rule {calculation.rule_id}
          {calculation.rule_source_url && <> · <a href={calculation.rule_source_url}>{calculation.rule_source_url}</a></>}
        </p>
      )}
    </aside>
  );
}

export function PrintAppendix({ worksheet }: { worksheet: UnderwritingWorksheet }) {
  const records = worksheet.calculations ?? [];
  if (!records.length) return null;
  return (
    <section className="print-only card" style={{ marginTop: 16 }}>
      <h2>Calculation appendix</h2>
      {records.map((record) => (
        <p key={record.id}>
          <strong>{record.label}.</strong> {record.formula_with_values}
          {record.rule_id ? ` Rule ${record.rule_id}.` : ""}
        </p>
      ))}
    </section>
  );
}
