"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { DecisionReport } from "@/components/DecisionReport";
import type { UnderwritingWorksheet } from "@/lib/types";

export default function LoanPage() {
  const { id } = useParams<{ id: string }>();
  const [ws, setWs] = useState<UnderwritingWorksheet | null>(null);
  const [error, setError] = useState("");
  const [back, setBack] = useState("/");
  useEffect(() => {
    fetch(`/api/loans?id=${encodeURIComponent(id)}`)
      .then((res) => res.json())
      .then((body) => (body.worksheet ? setWs(body.worksheet) : setError(body.error ?? "Not found")))
      .catch(() => setError("The decision could not be loaded."));
  }, [id]);
  useEffect(() => {
    // Return to the pipeline tab and search the officer came from.
    try {
      const saved = sessionStorage.getItem("lendarch.pipeline");
      if (saved?.startsWith("/")) setBack(saved);
    } catch {
      // Storage blocked: the plain pipeline is fine.
    }
  }, []);
  return (
    <>
      <h1 className="sr-only">{ws ? `Decision report for ${(ws.borrower_names ?? []).join(" and ") || ws.loan_id}` : "Decision report"}</h1>
      <div className="row no-print" style={{ marginBottom: 12 }}>
        <Link href={back}>← Back to pipeline</Link>
      </div>
      {error && <div className="card" role="alert">{error === "Not found" ? "This decision was not found. It may have been removed." : error}</div>}
      {!ws && !error && <div className="card help" role="status">Loading the decision…</div>}
      {ws && <DecisionReport worksheet={ws} />}
    </>
  );
}
