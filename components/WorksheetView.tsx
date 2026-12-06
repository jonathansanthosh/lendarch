import type { UnderwritingWorksheet } from "@/lib/types";

function money(value: number | null) {
  if (value === null || Number.isNaN(value)) return "—";
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

export function WorksheetView({ worksheet }: { worksheet: UnderwritingWorksheet }) {
  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div>
            <div className="label">{worksheet.loan_id}</div>
            <h2 style={{ marginTop: 4 }}>{worksheet.guideline_key}</h2>
            <div>{worksheet.investor_name}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className={`badge ${worksheet.outcome}`}>{worksheet.outcome.replaceAll("_", " ")}</span>
            <div style={{ marginTop: 8 }}><code>{worksheet.reason_code}</code></div>
          </div>
        </div>
        {worksheet.secondary_flags.length > 0 && (
          <div className="chips" style={{ marginTop: 12 }}>
            {worksheet.secondary_flags.map((flag, index) => <span key={`${index}-${flag}`} className="chip">{flag}</span>)}
          </div>
        )}
      </div>
      <div className="grid cols-3">
        <div className="card"><div className="label">Qualifying income</div><div className="metric">{money(worksheet.gross_monthly_qualifying_income)}</div></div>
        <div className="card"><div className="label">DTI</div><div className="metric">{worksheet.dti_percent === null ? "—" : `${worksheet.dti_percent}%`}</div><div className="help">Cap {worksheet.max_dti_percent ?? "—"}%</div></div>
        <div className="card"><div className="label">Liquid assets</div><div className="metric">{money(worksheet.verified_liquid_assets)}</div><div className="help">Cash to close {money(worksheet.required_cash_to_close)}</div></div>
      </div>
      <div className="card">
        <h2>How the income was built</h2>
        <table>
          <thead><tr><th>Component</th><th>Monthly</th><th>Used</th></tr></thead>
          <tbody>
            {worksheet.income_components.length === 0 && <tr><td colSpan={3}>No income component was calculated.</td></tr>}
            {worksheet.income_components.map((row, index) => (
              <tr key={`${index}-${row.label}`}>
                <td>{row.label}{row.reason ? <div className="help">{row.reason}</div> : null}</td>
                <td>{money(row.monthly_amount)}</td>
                <td>{row.included ? "Yes" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {worksheet.excluded_income_reason && <p>{worksheet.excluded_income_reason}</p>}
        {worksheet.stated_income_rejected !== null && <p>Stated gross that was not used: {money(worksheet.stated_income_rejected)}.</p>}
      </div>
      <div className="grid cols-2">
        <div className="card">
          <h2>Assets</h2>
          <table>
            <thead><tr><th>Account</th><th>Balance</th><th>Counted</th></tr></thead>
            <tbody>
              {worksheet.asset_accounts.length === 0 && <tr><td colSpan={3}>No asset account was read.</td></tr>}
              {worksheet.asset_accounts.map((row, index) => (
                <tr key={`${index}-${row.account}-${row.holder}`}>
                  <td>{row.account}<div className="help">{row.holder} · {row.subtype}. {row.reason}</div></td>
                  <td>{money(row.current_balance)}</td>
                  <td>{row.included ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2>Debts and holds</h2>
          <p>Borrower monthly debts {money(worksheet.borrower_monthly_debts)}. Proposed housing payment {money(worksheet.proposed_piti)}.</p>
          {worksheet.excluded_tradeline_ids.length > 0 && <p>Excluded tradelines: {worksheet.excluded_tradeline_ids.join(", ")}.</p>}
          {worksheet.detected_undisclosed_debts.length > 0 && (
            <ul>{worksheet.detected_undisclosed_debts.map((debt, index) => <li key={`${index}-${debt.payee}`}>{debt.payee}: {money(debt.monthly_amount)} / month</li>)}</ul>
          )}
          {worksheet.missing_or_illegible_items.length > 0 && (
            <ul>{worksheet.missing_or_illegible_items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
          )}
          <p className="help">GSE relief {worksheet.gse_relief_eligible ? worksheet.gse_relief_program : "not applied"}{worksheet.audit_copy_token ? ` · ${worksheet.audit_copy_token}` : ""}</p>
        </div>
      </div>
      <div className="card">
        <h2>Calculation trace</h2>
        <ol className="trace">
          {worksheet.calculation_trace.map((step, index) => <li key={index}><strong>{step.step}.</strong> {step.detail}</li>)}
        </ol>
      </div>
    </div>
  );
}
