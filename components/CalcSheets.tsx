"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { isDocumentFile } from "@/lib/locate";
import type { CalcInput, CalcSource, Calculation, UnderwritingWorksheet } from "@/lib/types";

const usd = (value: number) =>
  value.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

const STATUS: Record<string, { text: string; cls: string }> = {
  CALCULATED: { text: "Counted", cls: "pass" },
  NOT_ELIGIBLE: { text: "Not counted", cls: "fail" },
  NEEDS_REVIEW: { text: "Needs review", cls: "warn" },
  INSUFFICIENT_EVIDENCE: { text: "Missing proof", cls: "warn" },
};

export interface DocTarget {
  file_ref: string;
  page?: number;
  box?: number[];
  label: string;
}

function hasSource(input: CalcInput): input is { label: string; value: number; source: CalcSource } {
  return "source" in input && Boolean(input.source);
}

/** Documents a calculation used, including documents reached through an earlier calculation. */
export function documentsFor(calc: Calculation, byId: Map<string, Calculation>, seen = new Set<string>()): DocTarget[] {
  if (seen.has(calc.id)) return [];
  seen.add(calc.id);
  const out: DocTarget[] = [];
  for (const input of calc.inputs) {
    if (input.counted === false) continue;
    if (hasSource(input) && input.source.file_ref) {
      out.push({
        file_ref: input.source.file_ref,
        page: input.source.page,
        box: input.source.box,
        label: input.label,
      });
    } else if ("calc_id" in input && input.calc_id) {
      const earlier = byId.get(input.calc_id);
      if (earlier) out.push(...documentsFor(earlier, byId, seen));
    }
  }
  return out;
}

function uniqueDocs(targets: DocTarget[]): DocTarget[] {
  const seen = new Set<string>();
  return targets.filter((target) => {
    const key = `${target.file_ref}|${target.page ?? ""}|${(target.box ?? []).join(",")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function fileName(ref: string) {
  return ref.split("/").pop() || ref;
}

function DocPills({ targets }: { targets: DocTarget[] }) {
  const [open, setOpen] = useState<DocTarget | null>(null);
  if (!targets.length) return null;
  return (
    <>
      <span className="doc-pills">
        {targets.map((target, index) => (
          <button
            key={`${target.file_ref}-${target.page ?? 0}-${index}`}
            type="button"
            className="doc-pill"
            onClick={() => setOpen(target)}
          >
            {fileName(target.file_ref)}
            {target.page ? ` · page ${target.page}` : ""}
          </button>
        ))}
      </span>
      {open && <DocumentModal target={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function DocumentModal({ target, onClose }: { target: DocTarget; onClose: () => void }) {
  const titleId = useId();
  const documentFile = isDocumentFile(target.file_ref);
  const [page, setPage] = useState(target.page ?? 1);
  const [size, setSize] = useState<{ width: number; height: number; pages: number } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!documentFile) return;
    let cancel = false;
    setError("");
    fetch(`/api/reader?file=${encodeURIComponent(target.file_ref)}`)
      .then((res) => res.json())
      .then((body) => {
        if (cancel) return;
        if (body.error) {
          setError(body.error);
          return;
        }
        const pages = (body.pages ?? []) as { number: number; width: number; height: number }[];
        const current = pages.find((item) => item.number === (target.page ?? 1)) ?? pages[0];
        setSize(current ? { width: current.width, height: current.height, pages: pages.length || 1 } : { width: 0, height: 0, pages: pages.length || 1 });
      })
      .catch(() => {
        if (!cancel) setError("The document could not be opened.");
      });
    return () => {
      cancel = true;
    };
  }, [documentFile, target.file_ref, target.page]);

  const showBox = Boolean(target.box && target.box.length === 4 && size && size.width > 0 && page === (target.page ?? 1));

  return (
    <div className="doc-modal-back" role="presentation" onClick={onClose}>
      <div
        className="doc-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <h2 id={titleId} style={{ margin: 0 }}>{fileName(target.file_ref)}</h2>
            <p className="help" style={{ margin: "4px 0 0" }}>{target.label}</p>
          </div>
          <button type="button" className="secondary small" onClick={onClose}>Close</button>
        </div>
        {!documentFile && (
          <p style={{ marginTop: 12 }}>
            This figure came from a digital feed, <code>{target.file_ref}</code>. A feed has no page image. The number was copied from that file and then used in the calculation.
          </p>
        )}
        {documentFile && (
          <>
            <div className="row" style={{ justifyContent: "space-between", marginTop: 12 }}>
              <span className="label">Page {page}{size ? ` of ${size.pages}` : ""}</span>
              <div className="row">
                <button type="button" className="secondary" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>‹</button>
                <button type="button" className="secondary" aria-label="Next page" disabled={size ? page >= size.pages : true} onClick={() => setPage((n) => n + 1)}>›</button>
              </div>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            <div style={{ position: "relative", marginTop: 8 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/reader/page?file=${encodeURIComponent(target.file_ref)}&page=${page}`}
                alt={`Page ${page} of ${fileName(target.file_ref)}`}
                style={{ width: "100%", display: "block", border: "1px solid var(--line)" }}
              />
              {showBox && target.box && size && (
                <div
                  className="reader-highlight"
                  style={{
                    left: `${(target.box[0] / size.width) * 100}%`,
                    top: `${(target.box[1] / size.height) * 100}%`,
                    width: `${((target.box[2] - target.box[0]) / size.width) * 100}%`,
                    height: `${((target.box[3] - target.box[1]) / size.height) * 100}%`,
                  }}
                />
              )}
            </div>
            <p className="help">The mark is the figure this calculation used. Other pages of the same file are available with the arrows.</p>
          </>
        )}
      </div>
    </div>
  );
}

function Sheet({
  id,
  title,
  formula,
  worked,
  result,
  status,
  badge,
  inputs,
  note,
}: {
  id: string;
  title: string;
  formula: string;
  worked: string;
  result: string;
  status?: string;
  badge?: { text: string; cls: string };
  inputs: { label: string; value: string; documents: DocTarget[]; counted: boolean }[];
  note?: string;
}) {
  const chip = badge ?? STATUS[status ?? "CALCULATED"] ?? { text: status ?? "Counted", cls: "pass" };
  return (
    <article className="calc-sheet" id={`calc-${id}`}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        <span className={`badge ${chip.cls}`}>{chip.text}</span>
      </div>
      <p className="help" style={{ margin: "4px 0 0" }}>{id} · {formula}</p>
      <p className="calc-worked">{worked}</p>
      <p className="calc-result">{result}</p>
      {inputs.length > 0 && (
        <ul className="calc-inputs">
          {inputs.map((input, index) => (
            <li key={`${input.label}-${index}`}>
              <span>{input.label}</span>
              <strong>{input.value}</strong>
              {input.counted === false && <span className="badge fail">Not counted</span>}
              <DocPills targets={input.documents} />
            </li>
          ))}
        </ul>
      )}
      {note && <p className="help">{note}</p>}
    </article>
  );
}

function inputRows(calc: Calculation, byId: Map<string, Calculation>): { label: string; value: string; documents: DocTarget[]; counted: boolean }[] {
  return calc.inputs.map((input) => {
    const counted = input.counted !== false;
    if (hasSource(input)) {
      return {
        label: input.label,
        value: usd(input.value),
        counted,
        documents: input.source.file_ref
          ? [{ file_ref: input.source.file_ref, page: input.source.page, box: input.source.box, label: input.label }]
          : [],
      };
    }
    const earlier = "calc_id" in input && input.calc_id ? byId.get(input.calc_id) : undefined;
    return {
      label: input.label,
      value: usd(input.value),
      counted,
      documents: earlier ? uniqueDocs(documentsFor(earlier, byId)) : [],
    };
  });
}

function shownResult(calc: Calculation): string {
  if (calc.label.toLowerCase() === "debt-to-income") {
    const side = calc.formula_with_values.split(" = ").pop();
    if (side) return side;
  }
  return usd(calc.value);
}

/** One worksheet per calculated number, with a pill for each document that supplied a figure. */
export function CalcSheets({ worksheet }: { worksheet: UnderwritingWorksheet }) {
  const calcs = worksheet.calculations ?? [];
  const byId = new Map(calcs.map((calc) => [calc.id, calc]));
  const incomeDocs = uniqueDocs(calcs.flatMap((calc) => documentsFor(calc, byId)));
  const sheets: ReactNode[] = calcs.map((calc) => (
    <Sheet
      key={calc.id}
      id={calc.id}
      title={calc.label}
      formula={calc.formula}
      worked={calc.formula_with_values}
      result={shownResult(calc)}
      status={calc.result_status}
      badge={
        calc.label.toLowerCase() === "cash shortfall"
          ? calc.value > 0.004
            ? { text: "Short", cls: "fail" }
            : { text: "Covered", cls: "pass" }
          : undefined
      }
      inputs={inputRows(calc, byId)}
      note={
        [
          calc.depends_on_uncertain ? "This number depends on a figure the reader was not sure of." : "",
          calc.rule_id ? `Rule ${calc.rule_id}${calc.rule_source_url ? ` · ${calc.rule_source_url}` : ""}` : "",
        ]
          .filter(Boolean)
          .join(" ")
      }
    />
  ));

  const titled = new Set(calcs.map((calc) => calc.label.toLowerCase()));
  if (!titled.has("debt-to-income") && worksheet.dti_percent !== null && worksheet.gross_monthly_qualifying_income && worksheet.borrower_monthly_debts !== null && worksheet.proposed_piti !== null) {
    const debts = worksheet.borrower_monthly_debts;
    const housing = worksheet.proposed_piti;
    const income = worksheet.gross_monthly_qualifying_income;
    sheets.push(
      <Sheet
        key="dti"
        id="DTI"
        title="Debt-to-income"
        formula="(monthly debts + housing payment) / qualifying income"
        worked={`(${usd(debts)} + ${usd(housing)}) / ${usd(income)} = ${worksheet.dti_percent}%`}
        result={`${worksheet.dti_percent}%`}
        inputs={[
          { label: "Monthly debts", value: usd(debts), documents: [], counted: true },
          { label: "Housing payment", value: usd(housing), documents: [], counted: true },
          { label: "Qualifying income", value: usd(income), documents: incomeDocs, counted: true },
        ]}
        note={
          worksheet.max_dti_percent !== null
            ? `Compared with the product cap of ${worksheet.max_dti_percent}%. Debt payments come from the credit report on the package${worksheet.detected_undisclosed_debts.length ? " and from loan payments found on the statements" : ""}. Housing is the proposed payment on the package.`
            : undefined
        }
      />,
    );
  }

  if (!titled.has("cash shortfall") && !titled.has("cash to close") && worksheet.required_cash_to_close !== null && worksheet.verified_liquid_assets !== null) {
    const needed = worksheet.required_cash_to_close;
    const have = worksheet.verified_liquid_assets;
    const assetDocs = (worksheet.evidence ?? [])
      .filter((item) => item.status === "used" && (item.fed_income || /statement|asset/i.test(`${item.kind} ${item.file_ref}`)))
      .map((item) => ({ file_ref: item.file_ref, page: item.pages?.[0], label: item.summary || item.kind }));
    sheets.push(
      <Sheet
        key="cash"
        id="CASH"
        title="Cash to close"
        formula="verified liquid assets compared with cash needed"
        worked={`${usd(have)} on hand, ${usd(needed)} needed${worksheet.asset_shortfall_amount ? `, short ${usd(worksheet.asset_shortfall_amount)}` : ""}`}
        result={worksheet.asset_shortfall_amount ? `Short ${usd(worksheet.asset_shortfall_amount)}` : "Covered"}
        badge={worksheet.asset_shortfall_amount ? { text: "Short", cls: "fail" } : { text: "Covered", cls: "pass" }}
        inputs={[
          { label: "Verified liquid assets", value: usd(have), documents: assetDocs.length ? assetDocs : incomeDocs, counted: true },
          { label: "Cash needed", value: usd(needed), documents: [], counted: true },
        ]}
        note="Cash needed is the price minus the loan, plus estimated closing costs, except on a refinance where the package names the closing costs. Counted cash is checking, savings, and brokerage. A payroll or asset feed replaces statement balances when one is attached."
      />,
    );
  }

  if (!sheets.length) return null;
  return (
    <section className="card" style={{ marginTop: 16 }} aria-labelledby="calc-sheets-heading">
      <h2 id="calc-sheets-heading">Calculation worksheets</h2>
      <p className="help">Each number the desk calculated, in the order it was worked. A pill names the document that supplied a figure. Open it to see that page, with the figure marked.</p>
      <div className="calc-grid">{sheets}</div>
    </section>
  );
}
