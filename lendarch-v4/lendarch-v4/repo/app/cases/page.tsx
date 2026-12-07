"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { RunLog } from "@/components/RunLog";
import { WorksheetView } from "@/components/WorksheetView";
import { followRun } from "@/lib/follow-run";
import type { RunLogLine } from "@/lib/run-log";
import type { LoanPackage, UnderwritingWorksheet } from "@/lib/types";
import { ACCEPT, mimeFor } from "@/lib/file-types";

interface Catalog {
  tier1: string[];
  tier2: string[];
  official: { file: string; loan_id: string; borrower: string; guideline_key: string }[];
  custom: { case_id: string; name: string; loan_package: LoanPackage }[];
  guidelines?: string[];
}

const emptyPackage = (): LoanPackage => ({
  package_metadata: {
    loan_id: "LN-CUSTOM",
    source_system: "LendArch_Desk",
    submission_timestamp: new Date().toISOString(),
    lender_id: "LEND-DAL-019",
    target_investor: "FANNIE_MAE",
    product_code: "CONV_30YR_FIXED",
  },
  loan_terms: {
    loan_purpose: "PURCHASE",
    loan_amount: 360000,
    property_purchase_price: 450000,
    estimated_closing_costs: 9000,
    proposed_monthly_payment_piti: { principal_and_interest: 2158.38, property_taxes: 450, homeowners_insurance: 140, hoa_dues: 0, total_piti: 2748.38 },
  },
  applicants: [{ applicant_id: "APP-01", role: "PRIMARY_BORROWER", full_name: "", ssn_last4: "0000", stated_employment_status: "EMPLOYED", on_property_title: true, pos_stated_monthly_income: 0, pos_stated_liquid_assets: 0 }],
  credit_bureau_liabilities: { bureau_source: "TransUnion_TriMerge", pull_date: "2026-12-03", credit_score_representative: 740, tradelines: [] },
  verification_evidence: { tier_1_digital_feeds: [], tier_2_uploaded_documents: [] },
});

export default function CasesPage() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [guidelines, setGuidelines] = useState<string[]>([]);
  const [pkg, setPkg] = useState<LoanPackage>(emptyPackage);
  const [name, setName] = useState("New case");
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [worksheet, setWorksheet] = useState<UnderwritingWorksheet | null>(null);
  const [loggedPackage, setLoggedPackage] = useState<LoanPackage | null>(null);
  const [logLines, setLogLines] = useState<RunLogLine[] | null>(null);
  const [thinking, setThinking] = useState<string | null>(null);
  const [logActive, setLogActive] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const watch = useRef<AbortController | null>(null);

  useEffect(() => () => watch.current?.abort(), []);

  function refresh() {
    fetch("/api/catalog").then((res) => res.json()).then(setCatalog);
    fetch("/api/guidelines").then((res) => res.json()).then((body) => setGuidelines(Object.keys(body.guidelines)));
  }
  useEffect(() => { refresh(); }, []);

  const selectedKey = `${pkg.package_metadata.target_investor}:${pkg.package_metadata.product_code}`;
  const feeds = useMemo(() => new Set(pkg.verification_evidence.tier_1_digital_feeds.map((feed) => feed.payload_ref)), [pkg]);
  const docs = useMemo(() => new Set(pkg.verification_evidence.tier_2_uploaded_documents.map((doc) => doc.file_ref)), [pkg]);

  function update(next: LoanPackage) {
    setPkg(next);
    setJsonText(JSON.stringify(next, null, 2));
  }

  function setGuideline(key: string) {
    const [investor, product] = key.split(":");
    update({ ...pkg, package_metadata: { ...pkg.package_metadata, target_investor: investor, product_code: product } });
  }

  function toggleFeed(file: string) {
    const existing = pkg.verification_evidence.tier_1_digital_feeds.filter((feed) => feed.payload_ref !== file);
    const nextFeeds = feeds.has(file) ? existing : [...existing, { feed_id: `FEED-${existing.length + 1}`, provider: providerFor(file), verification_type: typeFor(file), applicant_id: "APP-01", payload_ref: file }];
    update({ ...pkg, verification_evidence: { ...pkg.verification_evidence, tier_1_digital_feeds: nextFeeds } });
  }

  function toggleDoc(file: string) {
    const existing = pkg.verification_evidence.tier_2_uploaded_documents.filter((doc) => doc.file_ref !== file);
    const nextDocs = docs.has(file) ? existing : [...existing, { doc_id: `DOC-${existing.length + 1}`, applicant_id: "APP-01", pos_upload_label: labelFor(file), mime_type: mimeFor(file), file_ref: file }];
    update({ ...pkg, verification_evidence: { ...pkg.verification_evidence, tier_2_uploaded_documents: nextDocs } });
  }

  async function loadOfficial(file: string) {
    const response = await fetch(`/api/cases?id=${encodeURIComponent(`official:${file}`)}`);
    const body = await response.json();
    if (body.loan_package) {
      setName(file.replace(/\.json$/, ""));
      update(body.loan_package);
      setWorksheet(null);
      setLoggedPackage(null);
      setLogLines(null);
      setThinking(null);
      setLogActive(false);
    }
  }

  async function watchRun(runId: string) {
    watch.current?.abort();
    const controller = new AbortController();
    watch.current = controller;
    setLogActive(true);
    try {
      const finished = await followRun(runId, (run) => {
        setLogLines(run.lines);
        setThinking(run.thinking);
        if (run.loanPackage) setLoggedPackage(run.loanPackage);
        if (run.worksheet) setWorksheet(run.worksheet);
        if (run.error) setError(run.error);
      }, controller.signal);
      if (finished.loanPackage) update(finished.loanPackage);
    } catch (caught) {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "The run failed.");
    } finally {
      if (watch.current === controller) {
        setBusy(false);
        setLogActive(false);
        setThinking(null);
      }
    }
  }

  async function runOfficial(file: string) {
    setBusy(true);
    setError("");
    setName(file.replace(/\.json$/, ""));
    setWorksheet(null);
    setThinking(null);
    setLogActive(true);
    setLogLines([{ phase: "processing", message: "Opening this case." }]);
    const response = await fetch("/api/suite", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file }),
    });
    const body = await response.json();
    if (!response.ok) { setBusy(false); setLogActive(false); setError(body.error ?? "The case failed."); return; }
    await watchRun(body.runId);
  }

  async function upload(file: File) {
    const data = new FormData();
    data.set("file", file);
    const response = await fetch("/api/uploads", { method: "POST", body: data });
    const body = await response.json();
    if (!response.ok) { setError(body.error); return; }
    // A zip is added as one document: the engine unpacks it and reads each file inside for what it is.
    toggleDoc(body.file_ref);
    if (body.held?.length) setError(`From ${file.name}: ${body.held.map((h: { reason: string }) => h.reason).join(" ")}`);
    refresh();
  }

  async function run() {
    setBusy(true);
    setError("");
    setWorksheet(null);
    setThinking(null);
    setLoggedPackage(pkg);
    setLogActive(true);
    setLogLines([{ phase: "processing", message: "Opening this case." }]);
    const response = await fetch("/api/underwrite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ loan_package: pkg, source: "desk-case" }) });
    const body = await response.json();
    if (!response.ok) { setBusy(false); setLogActive(false); setError(body.error); setWorksheet(null); return; }
    await watchRun(body.runId);
  }

  async function save() {
    setError("");
    const caseId = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "custom-case";
    const response = await fetch("/api/cases", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ case_id: caseId, name, loan_package: pkg }) });
    const body = await response.json();
    if (!response.ok) { setError(body.error); return; }
    refresh();
  }

  async function remove(id: string) {
    await fetch(`/api/cases?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    refresh();
  }

  function applyJson() {
    try {
      update(JSON.parse(jsonText) as LoanPackage);
      setError("");
    } catch {
      setError("That JSON could not be parsed.");
    }
  }

  const borrower = pkg.applicants[0];
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Cases</h1>
          <p className="lede">Run any official case on its own, or build a package and run that. The log shows what was received, each processing step, and the worksheet.</p>
        </div>
        <div className="row">
          <button className="secondary" onClick={() => setJsonMode(!jsonMode)}>{jsonMode ? "Form" : "JSON"}</button>
          <button className="secondary" onClick={save}>Save case</button>
          <button onClick={run} disabled={busy}>{busy ? "Underwriting…" : "Run case"}</button>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="grid cols-2">
        <div className="card">
          <h2>Start from</h2>
          <div className="field"><span>Official package — load it into the form, or run that case by itself</span>
            {(catalog?.official ?? []).map((item) => (
              <div className="row" key={item.file} style={{ justifyContent: "space-between", marginBottom: 6 }}>
                <span>{item.loan_id} · {item.borrower}</span>
                <span>
                  <button className="small secondary" type="button" onClick={() => loadOfficial(item.file)}>Load</button>
                  <button className="small" type="button" onClick={() => runOfficial(item.file)} disabled={busy}>Run</button>
                </span>
              </div>
            ))}
          </div>
          {(catalog?.custom ?? []).length > 0 && (
            <>
              <h2>Saved on this desk</h2>
              <ul>
                {catalog?.custom.map((item) => (
                  <li key={item.case_id}>
                    <button className="secondary" onClick={() => { setName(item.name); update(item.loan_package); }}>{item.name}</button>
                    <button className="secondary" onClick={() => remove(item.case_id)}>Delete</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="card">
          <h2>{jsonMode ? "Package JSON" : name}</h2>
          {jsonMode ? (
            <>
              <textarea value={jsonText || JSON.stringify(pkg, null, 2)} onChange={(event) => setJsonText(event.target.value)} />
              <button onClick={applyJson}>Apply JSON</button>
            </>
          ) : (
            <>
              <div className="field"><span>Case name</span><input value={name} onChange={(event) => setName(event.target.value)} /></div>
              <div className="field"><span>Guideline</span>
                <select value={guidelines.includes(selectedKey) ? selectedKey : ""} onChange={(event) => setGuideline(event.target.value)}>
                  {!guidelines.includes(selectedKey) && <option value="">{selectedKey} is not in the book</option>}
                  {guidelines.map((key) => <option key={key}>{key}</option>)}
                </select>
              </div>
              <div className="grid cols-2">
                <div className="field"><span>Loan amount</span><input type="number" value={pkg.loan_terms.loan_amount} onChange={(event) => update({ ...pkg, loan_terms: { ...pkg.loan_terms, loan_amount: Number(event.target.value) } })} /></div>
                <div className="field"><span>Purchase price</span><input type="number" value={pkg.loan_terms.property_purchase_price} onChange={(event) => update({ ...pkg, loan_terms: { ...pkg.loan_terms, property_purchase_price: Number(event.target.value) } })} /></div>
                <div className="field"><span>Closing costs</span><input type="number" value={pkg.loan_terms.estimated_closing_costs} onChange={(event) => update({ ...pkg, loan_terms: { ...pkg.loan_terms, estimated_closing_costs: Number(event.target.value) } })} /></div>
                <div className="field"><span>Proposed PITI</span><input type="number" value={pkg.loan_terms.proposed_monthly_payment_piti.total_piti} onChange={(event) => update({ ...pkg, loan_terms: { ...pkg.loan_terms, proposed_monthly_payment_piti: { ...pkg.loan_terms.proposed_monthly_payment_piti, total_piti: Number(event.target.value) } } })} /></div>
              </div>
              <div className="field"><span>Primary borrower</span><input value={borrower?.full_name ?? ""} onChange={(event) => update({ ...pkg, applicants: pkg.applicants.map((applicant, index) => index === 0 ? { ...applicant, full_name: event.target.value } : applicant) })} /></div>
              <div className="field"><span>Monthly tradeline payment (leave creditor blank for none)</span>
                <input placeholder="Creditor" value={pkg.credit_bureau_liabilities.tradelines[0]?.creditor ?? ""} onChange={(event) => {
                  const rest = pkg.credit_bureau_liabilities.tradelines.slice(1);
                  const payment = pkg.credit_bureau_liabilities.tradelines[0]?.monthly_payment ?? 0;
                  const tradelines = event.target.value ? [{ tradeline_id: "TRD-01", creditor: event.target.value, monthly_payment: payment, applicant_id: "APP-01" }, ...rest] : rest;
                  update({ ...pkg, credit_bureau_liabilities: { ...pkg.credit_bureau_liabilities, tradelines } });
                }} />
                <input type="number" value={pkg.credit_bureau_liabilities.tradelines[0]?.monthly_payment ?? 0} onChange={(event) => {
                  const [first, ...rest] = pkg.credit_bureau_liabilities.tradelines;
                  const creditor = first?.creditor ?? "Creditor";
                  update({ ...pkg, credit_bureau_liabilities: { ...pkg.credit_bureau_liabilities, tradelines: [{ tradeline_id: first?.tradeline_id ?? "TRD-01", creditor, monthly_payment: Number(event.target.value), applicant_id: "APP-01" }, ...rest] } });
                }} />
              </div>
            </>
          )}
        </div>
      </div>
      {!jsonMode && (
        <div className="grid cols-2" style={{ marginTop: 16 }}>
          <div className="card">
            <h2>Tier 1 feeds</h2>
            {(catalog?.tier1 ?? []).map((file) => (
              <label key={file} className="row"><input type="checkbox" checked={feeds.has(file)} onChange={() => toggleFeed(file)} />{file}</label>
            ))}
          </div>
          <div className="card">
            <h2>Documents</h2>
            <div className="field"><span>Upload a document into this case (PDF, Word, JPEG, PNG, TIFF, iPhone HEIC, or a zip of these)</span><input type="file" accept={ACCEPT} onChange={(event) => event.target.files?.[0] && upload(event.target.files[0])} /></div>
            <div style={{ maxHeight: 280, overflow: "auto" }}>
              {(catalog?.tier2 ?? []).concat([...docs].filter((file) => file.startsWith("data/uploads"))).map((file) => (
                <label key={file} className="row"><input type="checkbox" checked={docs.has(file)} onChange={() => toggleDoc(file)} />{file}</label>
              ))}
            </div>
          </div>
        </div>
      )}
      <div style={{ marginTop: 16 }}>
        <RunLog title={name} loanPackage={loggedPackage} worksheet={worksheet} lines={logLines} thinking={thinking} active={logActive} />
      </div>
      {worksheet && <div style={{ marginTop: 16 }}><WorksheetView worksheet={worksheet} /></div>}
    </>
  );
}

function providerFor(file: string) {
  if (file.includes("equifax")) return "Equifax_The_Work_Number";
  if (file.includes("halcyon")) return "Halcyon_IRS";
  return "Plaid";
}
function typeFor(file: string) {
  if (file.includes("payroll")) return "PAYROLL_DIRECT";
  if (file.includes("asset")) return "OPEN_BANKING_VOA";
  if (file.includes("equifax")) return "VOE_VOI";
  return "IRS_TRANSCRIPT";
}
function labelFor(file: string) {
  if (file.includes("paystub")) return "PAYSTUB";
  if (file.includes("/w2s/")) return "W2";
  if (file.includes("tax_docs")) return "TAX_DOCUMENT";
  return "BANK_STATEMENT";
}
