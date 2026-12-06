"use client";

import { useEffect, useState } from "react";
import type { InvestorGuideline } from "@/lib/types";

interface Field { key: keyof InvestorGuideline; label: string; help: string; kind: "string" | "number"; }

const KEY_PATTERN = /^[A-Z0-9_]+:[A-Z0-9_]+$/;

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
  const [key, setKey] = useState("");
  const [draft, setDraft] = useState<InvestorGuideline>(blank());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function load() {
    fetch("/api/guidelines").then((res) => res.json()).then((body) => {
      setBook(body.guidelines);
      setFields(body.fields);
    });
  }
  useEffect(() => { load(); }, []);

  function startNew() {
    setKey("");
    setDraft(blank());
    setError("");
    setNotice("");
  }

  function loadProduct(productKey: string) {
    const rule = book[productKey];
    if (!rule) return;
    setKey(productKey);
    setDraft({ ...rule });
    setError("");
    setNotice("");
  }

  async function save() {
    setError("");
    setNotice("");
    const productKey = key.trim().toUpperCase();
    if (!KEY_PATTERN.test(productKey)) {
      setError("Use a key like FANNIE_MAE:NEW_PRODUCT. Capital letters, digits, and underscores, with one colon.");
      return;
    }
    if (!draft.investor_name.trim()) {
      setError("Enter the investor name before saving.");
      return;
    }
    const response = await fetch("/api/guidelines", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: productKey, rule: draft }),
    });
    const body = await response.json();
    if (!response.ok) { setError(body.error); return; }
    setBook(body.guidelines);
    setKey(productKey);
    setNotice(`${productKey} is in the book and applies to the next package that names it.`);
  }

  async function remove(productKey: string) {
    setError("");
    setNotice("");
    const response = await fetch("/api/guidelines", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: productKey }) });
    const body = await response.json();
    if (!response.ok) { setError(body.error); return; }
    setBook(body.guidelines);
    if (key === productKey) startNew();
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Guidelines</h1>
          <p className="lede">A package is underwritten with the product key <code>target_investor:product_code</code>. Load a product into the form, or fill in a new one and save it.</p>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      {notice && <p>{notice}</p>}
      <div className="grid cols-2">
        <div className="card">
          <h2>Products</h2>
          <p className="help">Load copies a product into the form. Delete removes it from the book, and the next package for that key is unsupported.</p>
          {Object.keys(book).map((productKey) => (
            <div className="row" key={productKey} style={{ justifyContent: "space-between", marginBottom: 8 }}>
              <span style={{ fontWeight: productKey === key ? 650 : 400 }}>{productKey}</span>
              <span className="row">
                <button className="small secondary" type="button" onClick={() => loadProduct(productKey)}>Load</button>
                <button className="small secondary danger" type="button" onClick={() => remove(productKey)}>Delete</button>
              </span>
            </div>
          ))}
        </div>
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <h2>New guideline</h2>
              <p className="case-name">{key || "Not saved yet"}</p>
            </div>
            <button type="button" onClick={save}>Save</button>
          </div>
          <div className="field">
            <span>Product key</span>
            <p className="help">Investor and product, such as FANNIE_MAE:NEW_PRODUCT. Saving writes this key. Change it after a load to add a second product and leave the first one in the list.</p>
            <input value={key} onChange={(event) => setKey(event.target.value.toUpperCase())} placeholder="FANNIE_MAE:NEW_PRODUCT" />
          </div>
          {fields.map((field) => (
            <label className="field" key={field.key}>
              <strong>{field.label}</strong>
              <span>{field.help}</span>
              <input
                type={field.kind === "number" ? "number" : "text"}
                value={String(draft[field.key] ?? "")}
                onChange={(event) => setDraft({ ...draft, [field.key]: field.kind === "number" ? Number(event.target.value) : event.target.value })}
              />
            </label>
          ))}
        </div>
      </div>
    </>
  );
}
