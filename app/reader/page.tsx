"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { DocintelPlace, DocintelResult } from "@/lib/docintel";

type Box = { page: number; box: number[] };
/** What is highlighted, and the row or field it belongs to (so the list can mark it too). */
type Focus = Box & { label?: string; key?: string };

const STATUS_CLASS: Record<string, string> = {
  consistent: "pass",
  tamper_suspected: "fail",
  misread: "warn",
  repaired_needs_review: "warn",
  incomplete: "warn",
};

const FIELD_LABEL: Record<string, string> = {
  base: "base pay",
  overtime: "overtime",
  bonus: "bonus",
  commission: "commission",
  gross: "gross pay",
  net: "net pay",
  wages: "wages",
  schedule_c: "Schedule C profit",
  agi: "adjusted gross income",
};

/**
 * Find the figure a report link asked for (see lib/locate.ts):
 *   field:a,b   the first listed form field with a non-zero value and a known position
 *   row:payroll the first statement row labelled payroll
 */
function locate(result: DocintelResult, find: string): Focus | null {
  const [kind, list = ""] = find.split(":");
  if (kind === "field") {
    const form = result.paystub ?? result.w2 ?? result.tax_transcript;
    const places = (form?.provenance ?? {}) as Record<string, DocintelPlace>;
    const fields = (form?.fields ?? {}) as Record<string, unknown>;
    const names = list.split(",").filter((n) => places[n]);
    const pick = names.find((n) => Number(fields[n]) !== 0) ?? names[0];
    if (!pick) return null;
    return { page: places[pick].page, box: places[pick].box, key: `field-${pick}`, label: `${FIELD_LABEL[pick] ?? pick} ${fields[pick] ?? ""}`.trim() };
  }
  if (kind === "row") {
    const accounts = result.statement?.accounts ?? [];
    for (let i = 0; i < accounts.length; i++) {
      const j = accounts[i].transactions.findIndex((t) => t.classification?.category === list);
      if (j >= 0) {
        const t = accounts[i].transactions[j];
        return { ...t.provenance, key: `row-${i}-${j}`, label: `${t.date} ${t.description} ${t.amount}` };
      }
    }
  }
  return null;
}

function parseBox(raw: string | null): number[] | null {
  const nums = (raw ?? "").split(",").map(Number);
  return nums.length === 4 && nums.every(Number.isFinite) ? nums : null;
}

export default function ReaderPage() {
  const [files, setFiles] = useState<string[]>([]);
  const [file, setFile] = useState("");
  const [result, setResult] = useState<DocintelResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [focus, setFocus] = useState<Focus | null>(null);
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState("");
  const wanted = useRef<{ page?: number; box?: number[] | null; find?: string | null } | null>(null);
  const [uncertain, setUncertain] = useState(false);

  useEffect(() => {
    fetch("/api/reader").then((r) => r.json()).then((body) => setFiles(body.files ?? []));
    const params = new URLSearchParams(window.location.search);
    const target = params.get("file");
    if (target) {
      wanted.current = { page: Number(params.get("page")) || undefined, box: parseBox(params.get("box")), find: params.get("find") };
      setUncertain(params.get("uncertain") === "1");
      void read(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Once the reading arrives, go to the place the link asked for.
  useEffect(() => {
    const want = wanted.current;
    if (!result || !want) return;
    wanted.current = null;
    let target: Focus | null = null;
    if (want.box && want.page) target = { page: want.page, box: want.box, label: "the marked figure" };
    else if (want.find) {
      // In a combined PDF, look in the document that holds the requested page first.
      const subs = (result.documents ?? []).filter((d) => typeof d.result === "object");
      const holder = subs.find((d) => want.page && want.page >= d.pages[0] && want.page <= d.pages[1]);
      target = (holder ? locate(holder.result as DocintelResult, want.find) : null) ?? subs.map((d) => locate(d.result as DocintelResult, want.find!)).find(Boolean) ?? locate(result, want.find);
    }
    if (target) {
      setFocus(target);
      setPage(target.page);
      setNotice(`Highlighted on page ${target.page}: ${target.label ?? "the figure"}.`);
      if (target.key) setTimeout(() => document.getElementById(target!.key!)?.scrollIntoView({ block: "center" }), 50);
    } else {
      if (want.page && want.page <= result.pages.length) setPage(want.page);
      if (want.find) setNotice("That figure could not be found on this document, so the first page is shown.");
    }
  }, [result]);

  async function read(target: string) {
    setFile(target);
    setResult(null);
    setError("");
    setFocus(null);
    setNotice("");
    setPage(1);
    if (!target) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/reader?file=${encodeURIComponent(target)}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Read failed");
      setResult(body);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function show(target: Focus) {
    setFocus(target);
    setPage(target.page);
    setNotice("");
  }

  const pageInfo = result?.pages.find((p) => p.number === page);
  const groups = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const f of files) {
      const dir = f.split("/").slice(0, -1).join("/");
      (out[dir] ??= []).push(f);
    }
    return out;
  }, [files]);
  // A combined PDF holds several documents: the fields shown are those of the document on this page.
  const parts = (result?.documents ?? []).filter((d) => typeof d.result === "object");
  const partIndex = parts.length > 1 ? Math.max(0, parts.findIndex((d) => page >= d.pages[0] && page <= d.pages[1])) : -1;
  const view: DocintelResult | null = partIndex >= 0 ? (parts[partIndex].result as DocintelResult) : result;
  const form = view?.paystub ?? view?.w2 ?? view?.tax_transcript;
  const formPlaces = (form?.provenance ?? {}) as Record<string, DocintelPlace>;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Document reader</h1>
          <p className="lede">
            What the deterministic reader saw on each page: every figure, where it is printed, and whether the figures agree with each other.
            Click a row to highlight it on the page.
          </p>
        </div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row">
          <label className="field-inline">
            <span>Document</span>
            <select value={file} onChange={(e) => read(e.target.value)} style={{ minWidth: 420 }}>
              <option value="">Choose a document…</option>
              {Object.entries(groups).map(([dir, list]) => (
                <optgroup key={dir} label={dir}>
                  {list.map((f) => (
                    <option key={f} value={f}>
                      {f.split("/").pop()}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {busy && <span className="label" role="status">Reading… (scans take a few seconds per page)</span>}
          {error && <span className="badge fail" role="alert">{error}</span>}
        </div>
        {notice && <p className="help" role="status" style={{ margin: "10px 0 0" }}>{notice}</p>}
      </div>

      {result && parts.length > 1 && (
        <div className="card" style={{ marginBottom: 16 }} role="group" aria-label="Documents in this file">
          <div className="label">This file holds {parts.length} documents</div>
          <div className="row" style={{ flexWrap: "wrap", gap: 8, marginTop: 8 }}>
            {parts.map((d, i) => (
              <button
                key={`${d.pages[0]}-${d.pages[1]}`}
                type="button"
                className={i === partIndex ? "" : "secondary"}
                aria-pressed={i === partIndex}
                onClick={() => {
                  setFocus(null);
                  setPage(d.pages[0]);
                }}
              >
                {d.document_type.replace("_", " ")}, {d.pages[0] === d.pages[1] ? `page ${d.pages[0]}` : `pages ${d.pages[0]} to ${d.pages[1]}`}
              </button>
            ))}
          </div>
          {(result.held_pages ?? []).map((h) => (
            <p key={h.reason} className="help" style={{ margin: "8px 0 0" }}><span className="badge warn">Held</span> {h.reason}</p>
          ))}
        </div>
      )}
      {result && view && (
        <div className="grid" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1.1fr)", alignItems: "start" }}>
          <div className="card" style={{ position: "sticky", top: 16 }}>
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
              <span className="label">
                Page {page} of {result.pages.length} · {pageInfo?.source === "ocr" ? `OCR, skew ${pageInfo.skew_degrees}°` : "text layer"}
              </span>
              <div className="row">
                <button className="secondary" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  ‹
                </button>
                <button className="secondary" aria-label="Next page" disabled={page >= result.pages.length} onClick={() => setPage(page + 1)}>
                  ›
                </button>
              </div>
            </div>
            <div style={{ position: "relative", width: "100%" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/reader/page?file=${encodeURIComponent(file)}&page=${page}`} alt={`Page ${page} of ${file.split("/").pop()}`} style={{ width: "100%", display: "block", border: "1px solid var(--line)" }} />
              {focus && focus.page === page && pageInfo && (
                <div
                  className={`reader-highlight${uncertain ? " uncertain" : ""}`}
                  style={{
                    left: `${(focus.box[0] / pageInfo.width) * 100}%`,
                    top: `${(focus.box[1] / pageInfo.height) * 100}%`,
                    width: `${((focus.box[2] - focus.box[0]) / pageInfo.width) * 100}%`,
                    height: `${((focus.box[3] - focus.box[1]) / pageInfo.height) * 100}%`,
                  }}
                />
              )}
            </div>
          </div>

          <div className="grid">
            <div className="card">
              <div className="label">Document</div>
              <h2 style={{ marginTop: 4 }}>
                {view.document_type.replace("_", " ")} · read {view.read_status}
              </h2>
              <p className="lede" style={{ marginTop: 0 }}>
                Type confidence {view.type_confidence}. Read in {view.elapsed_ms} ms.
                {view.quality.ocr && ` OCR amount confidence: lowest ${view.quality.min_conf}, mean ${view.quality.mean_conf}.`}
              </p>
              {view.issues.map((issue) => (
                <div key={issue} className="badge warn" style={{ marginRight: 6 }}>
                  {issue}
                </div>
              ))}
              {view.statement && (
                <p style={{ margin: "8px 0 0" }}>
                  {view.statement.institution} · {view.statement.holder} · {view.statement.period_start} to {view.statement.period_end}
                </p>
              )}
            </div>

            {view.statement?.accounts.map((acct, i) => (
              <div className="card" key={i}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <h2 style={{ margin: 0 }}>
                    {acct.subtype} {acct.account_number}
                  </h2>
                  <span className={`badge ${STATUS_CLASS[acct.integrity.status] ?? "warn"}`}>{acct.integrity.status}</span>
                </div>
                <p className="lede" style={{ marginTop: 4 }}>{acct.integrity.detail}</p>
                <table className="table">
                  <tbody>
                    {acct.checks.map((c) => (
                      <tr key={c.check}>
                        <td>{c.passed ? "✓" : "✗"}</td>
                        <td>{c.rule}</td>
                        <td>expected {c.expected}</td>
                        <td>got {c.computed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <table className="table" style={{ marginTop: 12, fontSize: 13 }}>
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Description</th>
                      <th scope="col" style={{ textAlign: "right" }}>Amount</th>
                      <th scope="col">Label</th>
                    </tr>
                  </thead>
                  <tbody>
                    {acct.transactions.map((t, j) => {
                      const key = `row-${i}-${j}`;
                      return (
                        <tr
                          key={j}
                          id={key}
                          className={`clickable ${focus?.key === key ? "selected" : ""}`}
                          tabIndex={0}
                          onClick={() => show({ ...t.provenance, key })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") show({ ...t.provenance, key });
                          }}
                          style={{ background: focus?.key !== key && t.notes.length ? "var(--amber-soft)" : undefined }}
                          title={[t.sign_source, ...t.notes].join(" · ")}
                        >
                          <td>{t.date}</td>
                          <td>{t.description}</td>
                          <td style={{ textAlign: "right", color: Number(t.amount) > 0 ? "var(--green)" : undefined }}>{t.amount}</td>
                          <td>
                            <span className={`badge ${t.classification?.treatment.startsWith("excluded") ? "warn" : t.classification?.category === "payroll" ? "pass" : ""}`}>
                              {t.classification?.category}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}

            {form && (
              <div className="card">
                <h2>Fields</h2>
                <table className="table">
                  <tbody>
                    {Object.entries(form.fields).map(([k, v]) => {
                      const place = formPlaces[k];
                      const key = `field-${k}`;
                      const value = Array.isArray(v) ? v.join(" to ") : typeof v === "object" && v !== null ? JSON.stringify(v) : String(v);
                      return (
                        <tr
                          key={k}
                          id={key}
                          className={`${place ? "clickable" : ""} ${focus?.key === key ? "selected" : ""}`}
                          tabIndex={place ? 0 : undefined}
                          onClick={place ? () => show({ ...place, key }) : undefined}
                          onKeyDown={place ? (e) => { if (e.key === "Enter") show({ ...place, key }); } : undefined}
                        >
                          <td className="label">{k}</td>
                          <td>{value}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
