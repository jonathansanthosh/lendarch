"use client";

import { useEffect, useState } from "react";
import type { InvestorGuideline } from "@/lib/types";

interface Field { key: keyof InvestorGuideline; label: string; help: string; kind: "string" | "number" | "boolean"; }

const blank = (): InvestorGuideline => ({
  investor_name: "",
  selling_guide_ref: "",
  required_paystub_days: 30,
  required_w2_years: 2,
  required_bank_statement_months: 2,
  seasonal_income_min_years: 2,
  max_dti_percent: 40,
  gse_relief_program: "None",
});

export default function GuidelinesPage() {
  const [book, setBook] = useState<Record<string, InvestorGuideline>>({});
  const [fields, setFields] = useState<Field[]>([]);
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState<InvestorGuideline>(blank());
  const [newKey, setNewKey] = useState("FANNIE_MAE:NEW_PRODUCT");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function load() {
    fetch("/api/guidelines").then((res) => res.json()).then((body) => {
      setBook(body.guidelines);
      setFields(body.fields);
      const first = Object.keys(body.guidelines)[0] ?? "";
      setSelected((current) => current || first);
      if (first && body.guidelines[first]) setDraft(body.guidelines[currentKey(body.guidelines, first)]);
    });
  }
  useEffect(() => { load(); }, []);

  function choose(key: string) {
    setSelected(key);
    setDraft(book[key]);
    setNotice("");
  }

  async function save(key: string, rule: InvestorGuideline) {
    setError("");
    setNotice("");
    const response = await fetch("/api/guidelines", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key, rule }) });
    const body = await response.json();
    if (!response.ok) { setError(body.error); return; }
    setBook(body.guidelines);
    setSelected(key);
    setNotice(`${key} is now enforced on the next package.`);
  }

  async function remove(key: string) {
    const response = await fetch("/api/guidelines", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) });
    const body = await response.json();
    if (!response.ok) { setError(body.error); return; }
    setBook(body.guidelines);
    const next = Object.keys(body.guidelines)[0] ?? "";
    setSelected(next);
    if (next) setDraft(body.guidelines[next]);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Guidelines</h1>
          <p className="lede">A package is underwritten with <code>target_investor:product_code</code>. Every threshold below is read by the engine. Deleting a product makes the next package for that key unsupported.</p>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      {notice && <p>{notice}</p>}
      <div className="grid cols-2">
        <div className="card">
          <h2>Products</h2>
          {Object.keys(book).map((key) => (
            <button key={key} className={key === selected ? "" : "secondary"} onClick={() => choose(key)} style={{ display: "block", marginBottom: 8 }}>{key}</button>
          ))}
          <h2>Add a product</h2>
          <div className="field"><span>Key, such as FANNIE_MAE:HOME_READY_LOW_INC</span><input value={newKey} onChange={(event) => setNewKey(event.target.value.toUpperCase())} /></div>
          <button onClick={() => save(newKey, blank())}>Create</button>
        </div>
        {selected && book[selected] && (
          <div className="card">
            <h2>{selected}</h2>
            {fields.map((field) => (
              <label className="field" key={field.key}>
                <strong>{field.label}</strong>
                <span>{field.help}</span>
                {field.kind === "boolean" ? (
                  <input
                    type="checkbox"
                    checked={Boolean(draft[field.key])}
                    onChange={(event) => setDraft({ ...draft, [field.key]: event.target.checked })}
                  />
                ) : (
                  <input
                    type={field.kind === "number" ? "number" : "text"}
                    value={String(draft[field.key] ?? "")}
                    onChange={(event) => setDraft({ ...draft, [field.key]: field.kind === "number" ? Number(event.target.value) : event.target.value })}
                  />
                )}
              </label>
            ))}
            <div className="row">
              <button onClick={() => save(selected, draft)}>Save {selected}</button>
              <button className="danger" onClick={() => remove(selected)}>Delete</button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function currentKey(book: Record<string, InvestorGuideline>, fallback: string) {
  return book[fallback] ? fallback : Object.keys(book)[0];
}
