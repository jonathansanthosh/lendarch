"use client";

import { useState } from "react";
import { SCHEMA_DOCS } from "@/lib/schema-guide";

export function AboutSchemas() {
  const [id, setId] = useState(SCHEMA_DOCS[0].id);
  const doc = SCHEMA_DOCS.find((item) => item.id === id) ?? SCHEMA_DOCS[0];
  return (
    <>
      <h2>Schemas</h2>
      <p>
        These are the JSON contracts the desk actually checks. A package, a setting, or a guideline that does not match is refused. The same words are in <code>docs/schemas/</code>. Required means the schema rejects the file without that field.
      </p>
      <div className="subtabs inner" role="tablist" aria-label="Schemas">
        {SCHEMA_DOCS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={item.id === doc.id} className={item.id === doc.id ? "on" : ""} onClick={() => setId(item.id)}>
            {item.title}
          </button>
        ))}
      </div>
      <p>{doc.summary}</p>
      <p>
        Schema file: <code>{doc.file}</code>
      </p>
      <p className="help">{doc.extra}</p>
      {doc.groups.map((group) => (
        <section key={group.title}>
          <h3>{group.title}</h3>
          {group.note && <p>{group.note}</p>}
          <table>
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Required</th>
                <th scope="col">Type</th>
                <th scope="col">Meaning</th>
              </tr>
            </thead>
            <tbody>
              {group.fields.map((field) => (
                <tr key={group.title + field.name}>
                  <td><code>{field.name}</code></td>
                  <td className={field.required ? "req yes" : "req no"}>{field.required ? "Required" : "Optional"}</td>
                  <td><code>{field.type}</code></td>
                  <td>{field.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
