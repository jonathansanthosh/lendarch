"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ZipEntries } from "@/components/ZipEntries";
import type { LoanPackage } from "@/lib/types";

interface CaseRow {
  set: string;
  set_label: string;
  file: string;
  loan_id: string;
  borrower: string;
  created_at?: string;
}

interface Catalog {
  tier1: string[];
  tier2: string[];
  official: CaseRow[];
  cases?: CaseRow[];
  custom: { case_id: string; name: string; created_at?: string; loan_package: LoanPackage }[];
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
  const [section, setSection] = useState<(typeof SECTIONS)[number]["id"]>("package");
  const [feedTab, setFeedTab] = useState<"tier1" | "tier2">("tier1");
  const [jsonText, setJsonText] = useState("");
  const [error, setError] = useState("");

  function refresh() {
    fetch("/api/catalog").then((res) => res.json()).then(setCatalog);
    fetch("/api/guidelines").then((res) => res.json()).then((body) => setGuidelines(Object.keys(body.guidelines)));
  }
  useEffect(() => { refresh(); }, []);

  const selectedKey = `${pkg.package_metadata.target_investor}:${pkg.package_metadata.product_code}`;
  const starters = useMemo(() => {
    return (catalog?.cases ?? catalog?.official ?? []).map((item) => ({
      id: `${item.set}:${item.file}`,
      label: `${item.loan_id} · ${item.borrower}`,
      set: item.set,
      set_label: item.set_label ?? "Official",
      file: item.file,
    }));
  }, [catalog]);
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

  async function loadOfficial(file: string, set = "official") {
    const response = await fetch(`/api/cases?id=${encodeURIComponent(`case:${set}:${file}`)}`);
    const body = await response.json();
    if (body.loan_package) {
      setName(file.replace(/\.json$/, ""));
      update(body.loan_package);
    }
  }

  async function upload(file: File) {
    const data = new FormData();
    data.set("file", file);
    const response = await fetch("/api/uploads", { method: "POST", body: data });
    const body = await response.json();
    if (!response.ok) { setError(body.error); return; }
    toggleDoc(body.file_ref);
    refresh();
  }

  async function save() {
    setError("");
    if (!pkg.applicants.some((applicant) => applicant.role === "PRIMARY_BORROWER")) {
      setSection("applicants");
      setError("Add a primary borrower before saving.");
      return;
    }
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

  function setTerms(patch: Partial<LoanPackage["loan_terms"]>) {
    update({ ...pkg, loan_terms: { ...pkg.loan_terms, ...patch } });
  }

  function setPiti(patch: Partial<LoanPackage["loan_terms"]["proposed_monthly_payment_piti"]>, recomputeTotal: boolean) {
    const next = { ...pkg.loan_terms.proposed_monthly_payment_piti, ...patch };
    if (recomputeTotal) {
      const sum = (next.principal_and_interest ?? 0) + (next.property_taxes ?? 0) + (next.homeowners_insurance ?? 0) + (next.hoa_dues ?? 0);
      next.total_piti = Math.round(sum * 100) / 100;
    }
    setTerms({ proposed_monthly_payment_piti: next });
  }

  function setApplicant(index: number, patch: Partial<LoanPackage["applicants"][number]>) {
    const current = pkg.applicants[index];
    const applicants = pkg.applicants.map((applicant, i) => (i === index ? { ...applicant, ...patch } : applicant));
    let next: LoanPackage = { ...pkg, applicants };
    if (patch.applicant_id && patch.applicant_id !== current.applicant_id) {
      const from = current.applicant_id;
      const to = patch.applicant_id;
      next = {
        ...next,
        credit_bureau_liabilities: {
          ...next.credit_bureau_liabilities,
          tradelines: next.credit_bureau_liabilities.tradelines.map((line) => (line.applicant_id === from ? { ...line, applicant_id: to } : line)),
        },
        verification_evidence: {
          tier_1_digital_feeds: next.verification_evidence.tier_1_digital_feeds.map((feed) => (feed.applicant_id === from ? { ...feed, applicant_id: to } : feed)),
          tier_2_uploaded_documents: next.verification_evidence.tier_2_uploaded_documents.map((doc) => (doc.applicant_id === from ? { ...doc, applicant_id: to } : doc)),
        },
      };
    }
    update(next);
  }

  function addApplicant() {
    const applicant_id = nextId("APP", pkg.applicants.map((applicant) => applicant.applicant_id));
    update({
      ...pkg,
      applicants: [...pkg.applicants, { applicant_id, role: "CO_BORROWER", full_name: "", ssn_last4: "", stated_employment_status: "EMPLOYED", on_property_title: false, pos_stated_monthly_income: 0, pos_stated_liquid_assets: 0 }],
    });
  }

  function setCredit(patch: Partial<LoanPackage["credit_bureau_liabilities"]>) {
    update({ ...pkg, credit_bureau_liabilities: { ...pkg.credit_bureau_liabilities, ...patch } });
  }

  function setTradeline(index: number, patch: Partial<LoanPackage["credit_bureau_liabilities"]["tradelines"][number]>) {
    setCredit({ tradelines: pkg.credit_bureau_liabilities.tradelines.map((line, i) => (i === index ? { ...line, ...patch } : line)) });
  }

  function addTradeline() {
    const tradelines = pkg.credit_bureau_liabilities.tradelines;
    setCredit({
      tradelines: [...tradelines, {
        tradeline_id: nextId("TRD", tradelines.map((line) => line.tradeline_id)),
        creditor: "",
        account_type: "INSTALLMENT",
        unpaid_balance: 0,
        monthly_payment: 0,
        applicant_id: pkg.applicants[0]?.applicant_id ?? "APP-01",
      }],
    });
  }

  const piti = pkg.loan_terms.proposed_monthly_payment_piti;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Cases</h1>
          <p className="lede">Load an official, extended, or sample package into the form, or build and save one of your own. The form covers the loan, the people, the credit report, and the feeds. Running a case, and its log, is on Test cases.</p>
        </div>
        <div className="row">
          <button className="secondary" onClick={() => setJsonMode(!jsonMode)}>{jsonMode ? "Form" : "JSON"}</button>
          <button className="secondary" onClick={save}>Save case</button>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="grid cols-2">
        <div className="card">
          <h2>Start from</h2>
          <div className="field"><span>Load a package into the form.</span>
            {starters.map((item, index) => {
              const showGroup = index === 0 || starters[index - 1].set !== item.set;
              return (
                <div key={item.id}>
                  {showGroup && <h3 className="suite-label">{item.set_label}</h3>}
                  <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
                    <span>{item.label}</span>
                    <button className="small secondary" type="button" onClick={() => loadOfficial(item.file, item.set)}>Load</button>
                  </div>
                </div>
              );
            })}
          </div>
          {(catalog?.custom ?? []).length > 0 && (
            <>
              <h3 className="suite-label">Saved on this desk</h3>
              {(catalog?.custom ?? []).map((item) => {
                const borrower = item.loan_package.applicants.find((applicant) => applicant.role === "PRIMARY_BORROWER")?.full_name
                  || item.loan_package.applicants[0]?.full_name
                  || "";
                return (
                  <div className="row" key={item.case_id} style={{ justifyContent: "space-between", marginBottom: 6 }}>
                    <span>{borrower ? `${item.name} · ${borrower}` : item.name}</span>
                    <span className="row">
                      <button className="small secondary" type="button" onClick={() => { setName(item.name); update(item.loan_package); }}>Load</button>
                      <button className="small secondary danger" type="button" onClick={() => remove(item.case_id)}>Delete</button>
                    </span>
                  </div>
                );
              })}
            </>
          )}
        </div>
        <div className="card">
          <h2>New case</h2>
          <p className="case-name">{name}</p>
          {jsonMode ? (
            <>
              <textarea value={jsonText || JSON.stringify(pkg, null, 2)} onChange={(event) => setJsonText(event.target.value)} />
              <button onClick={applyJson}>Apply JSON</button>
            </>
          ) : (
            <>
              <div className="subtabs" role="tablist" aria-label="New case sections">
                {SECTIONS.map((item) => (
                  <button key={item.id} type="button" role="tab" aria-selected={section === item.id} onClick={() => setSection(item.id)}>{item.label}</button>
                ))}
              </div>
              {section === "package" && (
            <>
              <Field label="Case name" help="The name of this saved case on the desk. It is separate from the loan id inside the package.">
                <input value={name} onChange={(event) => setName(event.target.value)} />
              </Field>
              <p className="help">Who sent the file, and when. The submission time is the date a paystub is measured against.</p>
              <div className="grid cols-2">
                <Field label="Loan id" help="Printed on the worksheet and in the run log.">
                  <input value={pkg.package_metadata.loan_id} onChange={(event) => update({ ...pkg, package_metadata: { ...pkg.package_metadata, loan_id: event.target.value } })} />
                </Field>
                <Field label="Source system" help="The system that originated the package. Recorded in the log.">
                  <input value={pkg.package_metadata.source_system ?? ""} onChange={(event) => update({ ...pkg, package_metadata: { ...pkg.package_metadata, source_system: event.target.value } })} />
                </Field>
                <Field label="Lender id" help="The lender on the package. Recorded in the log.">
                  <input value={pkg.package_metadata.lender_id ?? ""} onChange={(event) => update({ ...pkg, package_metadata: { ...pkg.package_metadata, lender_id: event.target.value } })} />
                </Field>
                <Field label="Submitted" help="Paystubs must fall within the guideline’s day window of this time, unless a payroll feed covers that check.">
                  <input type="datetime-local" value={toLocalInput(pkg.package_metadata.submission_timestamp)} onChange={(event) => update({ ...pkg, package_metadata: { ...pkg.package_metadata, submission_timestamp: fromLocalInput(event.target.value) } })} />
                </Field>
              </div>
              <Field label="Guideline" help="Investor and product. This selects the paystub window, W-2 years, statement months, seasonal history, and DTI cap.">
                <select value={guidelines.includes(selectedKey) ? selectedKey : ""} onChange={(event) => setGuideline(event.target.value)}>
                  {!guidelines.includes(selectedKey) && <option value="">{selectedKey} is not in the book</option>}
                  {guidelines.map((key) => <option key={key}>{key}</option>)}
                </select>
              </Field>
            </>
              )}

              {section === "terms" && (
            <>
              <p className="help">Cash to close is the purchase price minus the loan amount, plus closing costs when that setting is on. DTI uses the PITI total.</p>
              <Field label="Loan purpose" help="Recorded on the package and in the log. The decision uses the amounts below.">
                <select value={pkg.loan_terms.loan_purpose ?? "PURCHASE"} onChange={(event) => setTerms({ loan_purpose: event.target.value })}>
                  {withCurrent(PURPOSES, pkg.loan_terms.loan_purpose).map((purpose) => <option key={purpose} value={purpose}>{purposeLabel(purpose)}</option>)}
                </select>
              </Field>
              <div className="grid cols-2">
                <Field label="Loan amount" help="Amount borrowed. Cash to close starts from the purchase price minus this.">
                  <input type="number" value={pkg.loan_terms.loan_amount} onChange={(event) => setTerms({ loan_amount: Number(event.target.value) })} />
                </Field>
                <Field label="Purchase price" help="Property price used with the loan amount for cash to close.">
                  <input type="number" value={pkg.loan_terms.property_purchase_price} onChange={(event) => setTerms({ property_purchase_price: Number(event.target.value) })} />
                </Field>
                <Field label="Closing costs" help="Added to cash to close when Include estimated closing costs is on in Settings.">
                  <input type="number" value={pkg.loan_terms.estimated_closing_costs} onChange={(event) => setTerms({ estimated_closing_costs: Number(event.target.value) })} />
                </Field>
              </div>
              <div className="grid cols-2">
                <Field label="Principal and interest" help="Monthly principal and interest. Changing this replaces the PITI total with the sum of the four lines.">
                  <input type="number" step="0.01" value={piti.principal_and_interest ?? 0} onChange={(event) => setPiti({ principal_and_interest: Number(event.target.value) }, true)} />
                </Field>
                <Field label="Property taxes" help="Monthly taxes. Changing this replaces the PITI total with the sum of the four lines.">
                  <input type="number" step="0.01" value={piti.property_taxes ?? 0} onChange={(event) => setPiti({ property_taxes: Number(event.target.value) }, true)} />
                </Field>
                <Field label="Homeowners insurance" help="Monthly insurance. Changing this replaces the PITI total with the sum of the four lines.">
                  <input type="number" step="0.01" value={piti.homeowners_insurance ?? 0} onChange={(event) => setPiti({ homeowners_insurance: Number(event.target.value) }, true)} />
                </Field>
                <Field label="HOA dues" help="Monthly association dues. Changing this replaces the PITI total with the sum of the four lines.">
                  <input type="number" step="0.01" value={piti.hoa_dues ?? 0} onChange={(event) => setPiti({ hoa_dues: Number(event.target.value) }, true)} />
                </Field>
              </div>
              <Field label="Total PITI" help="The housing payment added to debts for DTI. Edit it directly when the total should differ from the four lines.">
                <input type="number" step="0.01" value={piti.total_piti} onChange={(event) => setPiti({ total_piti: Number(event.target.value) }, false)} />
              </Field>
            </>
              )}

              {section === "applicants" && (
            <>
              <p className="help">Primary and co-borrower debts count in DTI. A non-borrowing spouse’s tradelines are listed and left out. A bank account counts only when its holder matches a borrower’s name. Self-employed adds two years of Schedule C when those transcripts are attached. You can remove the last person while you edit. Saving needs at least one primary borrower.</p>
              {pkg.applicants.length === 0 && <p className="help">No applicants yet.</p>}
              {pkg.applicants.map((applicant, index) => (
                <div className="subcard" key={`${applicant.applicant_id}-${index}`}>
                  <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
                    <strong>{applicant.full_name || applicant.applicant_id}</strong>
                    <button className="small secondary danger" type="button" onClick={() => update({ ...pkg, applicants: pkg.applicants.filter((_, i) => i !== index) })}>Remove</button>
                  </div>
                  <div className="grid cols-2">
                    <Field label="Applicant id" help="Tradelines, feeds, and documents point at this id. Changing it retargets them.">
                      <input value={applicant.applicant_id} onChange={(event) => setApplicant(index, { applicant_id: event.target.value })} />
                    </Field>
                    <Field label="Role" help="Primary borrower and co-borrower are on the loan. A non-borrowing spouse is on the file and off the debt total.">
                      <select value={applicant.role} onChange={(event) => setApplicant(index, { role: event.target.value })}>
                        {withCurrent(ROLES, applicant.role).map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
                      </select>
                    </Field>
                    <Field label="Full name" help="Matched to the account holder on a bank statement before that balance counts as an asset.">
                      <input value={applicant.full_name} onChange={(event) => setApplicant(index, { full_name: event.target.value })} />
                    </Field>
                    <Field label="SSN last 4" help="Stored on the package. The decision does not read it.">
                      <input value={applicant.ssn_last4 ?? ""} maxLength={4} onChange={(event) => setApplicant(index, { ssn_last4: event.target.value })} />
                    </Field>
                    <Field label="Employment" help="Self-employed averages Schedule C net profit when two tax years are present. Other statuses are recorded and do not create income by themselves.">
                      <select value={applicant.stated_employment_status ?? "EMPLOYED"} onChange={(event) => setApplicant(index, { stated_employment_status: event.target.value })}>
                        {withCurrent(JOBS, applicant.stated_employment_status).map((job) => <option key={job} value={job}>{jobLabel(job)}</option>)}
                      </select>
                    </Field>
                    <Field label="Stated monthly income" help="What the point of sale claimed. Qualifying income comes from the feeds and documents, and this figure is logged beside it.">
                      <input type="number" step="0.01" value={applicant.pos_stated_monthly_income ?? 0} onChange={(event) => setApplicant(index, { pos_stated_monthly_income: Number(event.target.value) })} />
                    </Field>
                    <Field label="Stated liquid assets" help="What the point of sale claimed. Verified assets come from feeds and statements, and this figure is logged beside it.">
                      <input type="number" step="0.01" value={applicant.pos_stated_liquid_assets ?? 0} onChange={(event) => setApplicant(index, { pos_stated_liquid_assets: Number(event.target.value) })} />
                    </Field>
                  </div>
                  <label className="row"><input type="checkbox" checked={Boolean(applicant.on_property_title)} onChange={(event) => setApplicant(index, { on_property_title: event.target.checked })} /> On the property title. Stored on the package. The decision does not read it.</label>
                </div>
              ))}
              <button className="secondary" type="button" onClick={addApplicant}>Add applicant</button>
            </>
              )}

              {section === "credit" && (
            <>
              <p className="help">Tradelines are optional. A report with none is complete, and several official packages are built that way. When a tradeline is listed, its monthly payment is added to DTI for a primary borrower or co-borrower, and the creditor name keeps that same debit from being counted again off the bank statements. With no tradelines, DTI uses the housing payment, plus a recurring debit only when the statements show one.</p>
              {pkg.credit_bureau_liabilities.tradelines.length === 0 && <p className="help">No tradelines on this report.</p>}
              <div className="grid cols-2">
                <Field label="Representative credit score" help="The score on the credit report. Stored on the package. The decision does not gate on it.">
                  <input type="number" value={pkg.credit_bureau_liabilities.credit_score_representative ?? 0} onChange={(event) => setCredit({ credit_score_representative: Number(event.target.value) })} />
                </Field>
                <Field label="Bureau" help="Where the report came from. Stored on the package.">
                  <input value={pkg.credit_bureau_liabilities.bureau_source ?? ""} onChange={(event) => setCredit({ bureau_source: event.target.value })} />
                </Field>
                <Field label="Pull date" help="The date of the credit pull. Stored on the package.">
                  <input type="date" value={(pkg.credit_bureau_liabilities.pull_date ?? "").slice(0, 10)} onChange={(event) => setCredit({ pull_date: event.target.value })} />
                </Field>
              </div>
              {pkg.credit_bureau_liabilities.tradelines.map((line, index) => (
                <div className="subcard" key={`${line.tradeline_id}-${index}`}>
                  <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
                    <strong>{line.creditor || line.tradeline_id}</strong>
                    <button className="small secondary danger" type="button" onClick={() => setCredit({ tradelines: pkg.credit_bureau_liabilities.tradelines.filter((_, i) => i !== index) })}>Remove</button>
                  </div>
                  <div className="grid cols-2">
                    <Field label="Tradeline id" help="How this debt is named when it is excluded from DTI.">
                      <input value={line.tradeline_id} onChange={(event) => setTradeline(index, { tradeline_id: event.target.value })} />
                    </Field>
                    <Field label="Creditor" help="Matched to recurring bank debits so a debt already on the report is not added again.">
                      <input value={line.creditor} onChange={(event) => setTradeline(index, { creditor: event.target.value })} />
                    </Field>
                    <Field label="Account type" help="Stored on the package. DTI uses the monthly payment.">
                      <select value={line.account_type ?? "INSTALLMENT"} onChange={(event) => setTradeline(index, { account_type: event.target.value })}>
                        {withCurrent(ACCOUNT_TYPES, line.account_type).map((type) => <option key={type} value={type}>{accountLabel(type)}</option>)}
                      </select>
                    </Field>
                    <Field label="Whose debt" help="Counts in DTI when this person is a primary borrower or co-borrower. Left out for a non-borrowing spouse.">
                      <select value={line.applicant_id} onChange={(event) => setTradeline(index, { applicant_id: event.target.value })}>
                        {pkg.applicants.map((applicant) => <option key={applicant.applicant_id} value={applicant.applicant_id}>{applicant.full_name || applicant.applicant_id}</option>)}
                        {!pkg.applicants.some((applicant) => applicant.applicant_id === line.applicant_id) && <option value={line.applicant_id}>{line.applicant_id}</option>}
                      </select>
                    </Field>
                    <Field label="Unpaid balance" help="Stored on the package. DTI uses the monthly payment.">
                      <input type="number" step="0.01" value={line.unpaid_balance ?? 0} onChange={(event) => setTradeline(index, { unpaid_balance: Number(event.target.value) })} />
                    </Field>
                    <Field label="Monthly payment" help="Added to debts for DTI when this tradeline belongs to a borrower.">
                      <input type="number" step="0.01" value={line.monthly_payment} onChange={(event) => setTradeline(index, { monthly_payment: Number(event.target.value) })} />
                    </Field>
                  </div>
                </div>
              ))}
              <button className="secondary" type="button" onClick={addTradeline}>Add tradeline</button>
            </>
              )}

              {section === "feeds" && (
            <>
              <div className="subtabs inner" role="tablist" aria-label="Feeds">
                <button type="button" role="tab" aria-selected={feedTab === "tier1"} onClick={() => setFeedTab("tier1")}>Tier 1 Digital</button>
                <button type="button" role="tab" aria-selected={feedTab === "tier2"} onClick={() => setFeedTab("tier2")}>Tier 2 Documents</button>
              </div>
              {feedTab === "tier1" && (
                <>
                  <p className="help">Payroll, asset, or tax data already on file. A payroll or Work Number feed can stand in for paystubs and W-2s when those settings are on.</p>
                  {(catalog?.tier1 ?? []).map((file) => (
                    <label key={file} className="row"><input type="checkbox" checked={feeds.has(file)} onChange={() => toggleFeed(file)} />{file}</label>
                  ))}
                </>
              )}
              {feedTab === "tier2" && (
                <>
                  <p className="help">Pages attached to this package. They are read when the case is run from Test cases.</p>
                  <div className="field"><span>Upload a document into this case</span><p className="help">A PDF with text is read from that text. A scanned PDF is read as a photo. A Word document (.docx), JPEG, PNG, HEIC, and TIFF are read here. A zip stays one document, and the files inside it are listed under it.</p><input type="file" accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff,.heic,.heif,.docx,.zip" onChange={(event) => event.target.files?.[0] && upload(event.target.files[0])} /></div>
                  <div style={{ maxHeight: 360, overflow: "auto" }}>
                    {(catalog?.tier2 ?? []).concat([...docs].filter((file) => !(catalog?.tier2 ?? []).includes(file))).map((file) => (
                      <div key={file} className="doc-row">
                        <label className="row"><input type="checkbox" checked={docs.has(file)} onChange={() => toggleDoc(file)} />{file}</label>
                        {file.toLowerCase().endsWith(".zip") && docs.has(file) ? <ZipEntries file={file} /> : null}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
              )}
            </>
          )}
        </div>
      </div>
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
function mimeFor(file: string) {
  const lower = file.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".heic") || lower.endsWith(".heif")) return "image/heic";
  if (lower.endsWith(".tif") || lower.endsWith(".tiff")) return "image/tiff";
  if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (lower.endsWith(".zip")) return "application/zip";
  return "application/pdf";
}

const SECTIONS = [
  { id: "package", label: "Package" },
  { id: "terms", label: "Loan terms" },
  { id: "applicants", label: "Applicants" },
  { id: "credit", label: "Credit" },
  { id: "feeds", label: "Feeds" },
] as const;

const PURPOSES = ["PURCHASE", "REFINANCE", "CASH_OUT_REFINANCE"];
const ROLES = ["PRIMARY_BORROWER", "CO_BORROWER", "NON_BORROWING_SPOUSE"];
const JOBS = ["EMPLOYED", "SELF_EMPLOYED", "UNEMPLOYED", "RETIRED"];
const ACCOUNT_TYPES = ["AUTO_INSTALLMENT", "INSTALLMENT", "REVOLVING_CREDIT", "MORTGAGE", "STUDENT_LOAN"];

function Field({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <div className="field">
      <span>{label}</span>
      <p className="help">{help}</p>
      {children}
    </div>
  );
}

function withCurrent(options: string[], current?: string) {
  if (current && !options.includes(current)) return [current, ...options];
  return options;
}

function nextId(prefix: string, existing: string[]) {
  let n = existing.length + 1;
  let id = `${prefix}-${String(n).padStart(2, "0")}`;
  while (existing.includes(id)) {
    n += 1;
    id = `${prefix}-${String(n).padStart(2, "0")}`;
  }
  return id;
}

function toLocalInput(iso?: string) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 16);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromLocalInput(value: string) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

function purposeLabel(purpose: string) {
  if (purpose === "PURCHASE") return "Purchase";
  if (purpose === "REFINANCE") return "Refinance";
  if (purpose === "CASH_OUT_REFINANCE") return "Cash-out refinance";
  return purpose;
}

function roleLabel(role: string) {
  if (role === "PRIMARY_BORROWER") return "Primary borrower";
  if (role === "CO_BORROWER") return "Co-borrower";
  if (role === "NON_BORROWING_SPOUSE") return "Non-borrowing spouse";
  return role;
}

function jobLabel(job: string) {
  if (job === "EMPLOYED") return "Employed";
  if (job === "SELF_EMPLOYED") return "Self-employed";
  if (job === "UNEMPLOYED") return "Unemployed";
  if (job === "RETIRED") return "Retired";
  return job;
}

function accountLabel(type: string) {
  if (type === "AUTO_INSTALLMENT") return "Auto installment";
  if (type === "INSTALLMENT") return "Installment";
  if (type === "REVOLVING_CREDIT") return "Revolving credit";
  if (type === "MORTGAGE") return "Mortgage";
  if (type === "STUDENT_LOAN") return "Student loan";
  return type;
}
