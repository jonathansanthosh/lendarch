"use client";

import { useEffect, useState } from "react";
import type { RuntimeSettings } from "@/lib/types";

interface Field {
  key: keyof RuntimeSettings;
  group: string;
  label: string;
  help: string;
  kind: "number" | "boolean" | "string" | "string-list";
  min?: number;
  max?: number;
  step?: number;
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<RuntimeSettings | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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
        <button className="secondary danger" onClick={() => save(settings, true)}>Reset defaults</button>
      </div>
      {error && <div className="error">{error}</div>}
      {notice && <p>{notice}</p>}
      {groups.map((group) => (
        <section className="group" key={group}>
          <h2>{group}</h2>
          <div className="card">
            {fields.filter((field) => field.group === group).map((field) => (
              <label className="field" key={field.key}>
                <strong>{field.label}</strong>
                <span>{field.help}</span>
                {field.kind === "boolean" ? (
                  <input type="checkbox" checked={Boolean(settings[field.key])} onChange={(event) => setSettings({ ...settings, [field.key]: event.target.checked })} />
                ) : field.kind === "string-list" ? (
                  <textarea value={(settings[field.key] as string[]).join("\n")} onChange={(event) => setSettings({ ...settings, [field.key]: event.target.value.split("\n") })} />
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
