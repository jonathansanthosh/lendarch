"use client";

import { useEffect, useState } from "react";
import { WorksheetView } from "@/components/WorksheetView";
import type { UnderwritingWorksheet } from "@/lib/types";

interface Receipt { receipt_id: string; received_at: string; loan_id: string; outcome: string; reason_code: string; }

export default function WebhookPage() {
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [secretOn, setSecretOn] = useState(false);
  const [worksheet, setWorksheet] = useState<UnderwritingWorksheet | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function load() {
    fetch("/api/catalog").then((res) => res.json()).then((body) => setReceipts(body.receipts ?? []));
    fetch("/api/settings").then((res) => res.json()).then((body) => setSecretOn(Boolean(body.settings.webhook_shared_secret)));
  }
  useEffect(() => { load(); }, []);

  async function sendSample() {
    setBusy(true);
    setError("");
    const sample = await fetch("/api/cases?id=official:TC01_tier1_happy_path.json").then((res) => res.json());
    const response = await fetch("/api/webhook/pos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(sample.loan_package),
    });
    const body = await response.json();
    setBusy(false);
    if (!response.ok) { setError(body.error); return; }
    setWorksheet(body.worksheet);
    load();
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Webhook</h1>
          <p className="lede">A POS or LOS posts one loan package. The response is the same worksheet the desk produces. {secretOn ? "A shared secret is required." : "No shared secret is set, so local posts are accepted."}</p>
        </div>
        <button onClick={sendSample} disabled={busy}>{busy ? "Sending…" : "Post the TC01 package"}</button>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="card">
        <h2>Endpoint</h2>
        <p><code>POST {origin}/api/webhook/pos</code></p>
        <p>Header <code>x-lendarch-secret</code> is checked when a secret is saved in settings. The body is a loan package: metadata, terms, applicants, tradelines, and <code>verification_evidence</code> file references the server can read.</p>
        <pre>{`curl -X POST ${origin}/api/webhook/pos \\
  -H "content-type: application/json" \\
  -H "x-lendarch-secret: YOUR_SECRET" \\
  --data @loan_packages/TC01_tier1_happy_path.json`}</pre>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Recent receipts</h2>
        {receipts.length === 0 && <p>No package has arrived on this endpoint yet.</p>}
        <ul>
          {receipts.map((receipt) => (
            <li key={receipt.receipt_id}>{new Date(receipt.received_at).toLocaleString()} · {receipt.loan_id} · {receipt.outcome} · {receipt.reason_code}</li>
          ))}
        </ul>
      </div>
      {worksheet && <div style={{ marginTop: 16 }}><WorksheetView worksheet={worksheet} /></div>}
    </>
  );
}
