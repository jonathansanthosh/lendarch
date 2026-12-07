"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { InvestorGuideline, RuntimeSettings } from "@/lib/types";

interface Field {
  key: keyof RuntimeSettings;
  group: string;
  label: string;
  help: string;
  kind: "number" | "boolean" | "string" | "string-list";
  min?: number;
  max?: number;
  step?: number;
  scope?: "agency" | "lender";
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<RuntimeSettings | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [models, setModels] = useState<{ provider: string; model: string; ready: boolean; note: string }[]>([]);
  const [tests, setTests] = useState<Record<string, { busy: boolean; ok?: boolean; message?: string }>>({});
  const [programs, setPrograms] = useState<Record<string, InvestorGuideline>>({});

  /** One tiny prompt with no borrower data, so the officer sees the model works and how long it takes. */
  async function testNow(provider: string) {
    setTests((t) => ({ ...t, [provider]: { busy: true } }));
    try {
      const res = await fetch("/api/llm/test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider }) });
      const body = (await res.json()) as { ok: boolean; message: string };
      setTests((t) => ({ ...t, [provider]: { busy: false, ok: body.ok, message: body.message } }));
    } catch {
      setTests((t) => ({ ...t, [provider]: { busy: false, ok: false, message: "The desk did not answer. Is it still running?" } }));
    }
  }

  useEffect(() => {
    fetch("/api/llm/status").then((res) => res.json()).then((body) => setModels(body.providers ?? []));
  }, [notice]);

  useEffect(() => {
    fetch("/api/guidelines").then((res) => res.json()).then((body) => setPrograms(body.guidelines ?? {}));
  }, []);

  useEffect(() => {
    fetch("/api/settings").then((res) => res.json()).then((body) => {
      setSettings(body.settings);
      setFields(body.fields);
    });
  }, []);

  async function save(next: RuntimeSettings, reset = false) {
    setError("");
    setNotice("");
    const response = await fetch("/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(reset ? { reset: true } : { settings: next }),
    });
    const body = await response.json();
    if (!response.ok) { setError(body.error); return; }
    setSettings(body.settings);
    setNotice(reset ? "Settings are back to the lending defaults." : "Settings saved. The next package uses them.");
  }

  if (!settings) return <p>Loading settings…</p>;
  const groups = [...new Set(fields.map((field) => field.group))];
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="lede">These apply to every investor. Product caps, statement months, and seasonal history stay on the guideline, because Fannie and a bank-statement investor do not share them.</p>
        </div>
        <button className="secondary" onClick={() => save(settings, true)}>Reset defaults</button>
      </div>
      {error && <div className="error">{error}</div>}
      {notice && <p>{notice}</p>}
      {groups.map((group) => (
        <section className="group" key={group}>
          <h2>{group}</h2>
          {group === "Language models" && models.length > 0 && (
            <div className="card" style={{ marginBottom: 12 }}>
              <strong>Status, in the order they are tried</strong>
              <p className="help" style={{ margin: "4px 0 0" }}>Test now sends one short test sentence, never borrower data.</p>
              <ul className="list">
                {models.map((m) => {
                  const test = tests[m.provider];
                  const name = m.provider === "ollama" ? "Ollama" : "Built-in model";
                  return (
                    <li key={m.provider} className="model-status">
                      <span className={`badge ${m.ready ? "pass" : "warn"}`}>{m.ready ? "Ready" : "Not ready"}</span> <strong>{name}</strong> {m.model}: {m.note}
                      <div className="row" style={{ gap: 8, marginTop: 6 }}>
                        <button type="button" className="secondary" onClick={() => testNow(m.provider)} disabled={test?.busy} aria-describedby={`test-${m.provider}`}>
                          {test?.busy ? "Testing…" : `Test ${name} now`}
                        </button>
                        <span id={`test-${m.provider}`} role="status" className="help">
                          {test && !test.busy && <><span className={`badge ${test.ok ? "pass" : "fail"}`}>{test.ok ? "Works" : "Did not work"}</span> {test.message}</>}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {group === "Review thresholds" && (
            <div className="card" style={{ marginBottom: 12 }}>
              <p className="help" style={{ marginTop: 0 }}>
                These decide when a person looks at a file. They never change how income, debts or DTI are calculated. Program rules that differ by investor
                are kept on each guideline and shown here for reference; change them on the <Link href="/guidelines">Guidelines</Link> page.
              </p>
              <table className="table">
                <thead>
                  <tr><th scope="col">Program</th><th scope="col">Unexplained deposit threshold</th><th scope="col">Year-to-date tolerance</th><th scope="col">Oldest statement allowed</th></tr>
                </thead>
                <tbody>
                  {Object.entries(programs).map(([key, rule]) => (
                    <tr key={key}>
                      <td>{key.replace(":", " ").replaceAll("_", " ")}</td>
                      <td>{rule.large_deposit_percent_of_income ?? 50}% of monthly income <span className="help">(agency rule)</span></td>
                      <td>{rule.ytd_consistency_tolerance_percent ?? 20}% <span className="help">(lender choice)</span></td>
                      <td>{rule.max_statement_age_days ? `${rule.max_statement_age_days} days` : "Off"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="card">
            {fields.filter((field) => field.group === group).map((field) => (
              <label className="field" key={field.key}>
                <strong>
                  {field.label}
                  {field.scope === "lender" && <span className="badge scope-badge">Lender choice, not an agency rule</span>}
                </strong>
                <span>{field.help}</span>
                {field.kind === "boolean" ? (
                  <input type="checkbox" checked={Boolean(settings[field.key])} onChange={(event) => setSettings({ ...settings, [field.key]: event.target.checked })} />
                ) : field.kind === "string-list" ? (
                  <textarea value={((settings[field.key] as string[] | undefined) ?? []).join("\n")} onChange={(event) => setSettings({ ...settings, [field.key]: event.target.value.split("\n") })} />
                ) : (
                  <input
                    type={field.kind === "number" ? "number" : "text"}
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    value={String(settings[field.key] ?? "")}
                    onChange={(event) => setSettings({ ...settings, [field.key]: field.kind === "number" ? Number(event.target.value) : event.target.value })}
                  />
                )}
              </label>
            ))}
          </div>
        </section>
      ))}
      <button onClick={() => save(settings)}>Save settings</button>
    </>
  );
}
