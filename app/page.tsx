"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { exactTime, timeAgo } from "@/lib/format";
import { HUMAN_ACTION, QUEUES, reasonText, STAGE_LABEL, type Stage } from "@/lib/reasons";
import type { Queue } from "@/lib/types";

interface LoanRow {
  id: string;
  loan_id: string;
  borrowers: string[];
  program: string;
  investor: string;
  loan_amount: number | null;
  income: number | null;
  stated_income: number | null;
  dti: number | null;
  max_dti: number | null;
  outcome: string;
  reason_code: string;
  stage: Stage;
  open_items: number;
  conditions: number;
  evaluated_at: string;
  source: string;
  human_review: { action: string; reviewer: string; reviewed_at: string } | null;
  queues?: Queue[];
  confidence?: number | null;
  confidence_band?: string | null;
  low_document?: number | null;
}

interface DemoState {
  running: boolean;
  done: number;
  total: number;
  error?: string;
}

type Filter = Stage | "all";
type Sort = "newest" | "dti" | "open";

const STAGE_CLASS: Record<Stage, string> = { qualified: "pass", declined: "fail", needs_documents: "warn", needs_review: "warn" };
const SORT_LABEL: Record<Sort, string> = { newest: "Newest first", dti: "Highest DTI first", open: "Most open items first" };
const usd = (v: number | null) => (v === null ? "—" : v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }));

/** Stage tabs: "Needs underwriter review" leads whenever someone has work waiting. */
function tabOrder(counts: Record<string, number>): Filter[] {
  const stages: Stage[] =
    counts.needs_review > 0
      ? ["needs_review", "qualified", "needs_documents", "declined"]
      : ["qualified", "needs_documents", "needs_review", "declined"];
  return ["all", ...stages];
}

function readUrl(): { filter: Filter; query: string; sort: Sort } {
  if (typeof window === "undefined") return { filter: "all", query: "", sort: "newest" };
  const p = new URLSearchParams(window.location.search);
  const stage = p.get("stage");
  const sort = p.get("sort");
  return {
    filter: stage && stage in STAGE_LABEL ? (stage as Stage) : "all",
    query: p.get("q") ?? "",
    sort: sort === "dti" || sort === "open" ? sort : "newest",
  };
}

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 6 }, (_, i) => (
        <tr key={i} className="skeleton-row" aria-hidden="true">
          {Array.from({ length: 8 }, (__, j) => (
            <td key={j}><span className="skeleton" style={{ width: `${[70, 55, 60, 45, 35, 40, 50, 55][j]}%` }} /></td>
          ))}
        </tr>
      ))}
    </>
  );
}

export default function PipelinePage() {
  const router = useRouter();
  const [loans, setLoans] = useState<LoanRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [demo, setDemo] = useState<DemoState | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const [queue, setQueue] = useState<Queue | "all">("all");
  const [now, setNow] = useState(() => Date.now());

  // Restore the view from the address bar, so a link such as /?stage=needs_review opens on that tab.
  useEffect(() => {
    const url = readUrl();
    setFilter(url.filter);
    setQuery(url.query);
    setSort(url.sort);
  }, []);

  useEffect(() => {
    const p = new URLSearchParams();
    if (filter !== "all") p.set("stage", filter);
    if (query) p.set("q", query);
    if (sort !== "newest") p.set("sort", sort);
    const qs = p.toString();
    const here = qs ? `/?${qs}` : "/";
    window.history.replaceState(null, "", here);
    try {
      sessionStorage.setItem("lendarch.pipeline", here);
    } catch {
      // Storage can be blocked; the back link then opens the plain pipeline.
    }
  }, [filter, query, sort]);

  const load = useCallback(async () => {
    try {
      const body = await fetch("/api/loans").then((res) => res.json());
      setLoans(body.loans ?? []);
      setDemo(body.demo);
      return body.demo as DemoState | null;
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!demo?.running) return;
    const timer = setInterval(async () => {
      const state = await load();
      if (!state?.running) clearInterval(timer);
    }, 1500);
    return () => clearInterval(timer);
  }, [demo?.running, load]);

  async function startDemo() {
    const body = await fetch("/api/loans", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "demo" }) }).then((res) => res.json());
    setDemo(body.demo);
  }

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: loans.length, qualified: 0, needs_documents: 0, needs_review: 0, declined: 0 };
    for (const l of loans) c[l.stage] += 1;
    return c;
  }, [loans]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = loans.filter(
      (l) => (filter === "all" || l.stage === filter) && (queue === "all" || (l.queues ?? []).includes(queue)) && (!q || `${l.loan_id} ${l.borrowers.join(" ")}`.toLowerCase().includes(q)),
    );
    if (sort === "dti") rows.sort((a, b) => (b.dti ?? -1) - (a.dti ?? -1));
    else if (sort === "open") rows.sort((a, b) => b.open_items - a.open_items || b.evaluated_at.localeCompare(a.evaluated_at));
    else rows.sort((a, b) => b.evaluated_at.localeCompare(a.evaluated_at));
    return rows;
  }, [loans, filter, query, sort, queue]);

  const open = (id: string) => router.push(`/loans/${id}`);
  const demoStep = demo?.running ? Math.min(demo.done + 1, demo.total) : 0;
  const listTitle = filter === "all" ? "All loans" : STAGE_LABEL[filter];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Loan pipeline</h1>
          <p className="lede">Every loan the desk has decided. Start with the loans that need you, then open one to see what happened, what is needed and why.</p>
        </div>
        <div className="row">
          {loans.length > 0 && (
            <button className="secondary" disabled={demo?.running} onClick={startDemo}>
              Load 42 sample loans
            </button>
          )}
          <Link className="button" href="/new">New loan</Link>
        </div>
      </div>

      {demo?.running && (
        <div className="card demo-progress" role="status" aria-live="polite">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <strong>Deciding loan {demoStep} of {demo.total}</strong>
            <span className="help">Each loan is decided by the same rules a real file would be.</span>
          </div>
          <div className="progress" role="progressbar" aria-label="Sample loans decided" aria-valuemin={0} aria-valuemax={demo.total} aria-valuenow={demo.done}>
            <div className="progress-fill" style={{ width: `${demo.total ? (demo.done / demo.total) * 100 : 0}%` }} />
          </div>
        </div>
      )}
      {demo?.error && !demo.running && <div className="error">The sample loans stopped early: {demo.error}</div>}

      <div className="stage-tabs" role="group" aria-label="Show loans by stage">
        {tabOrder(counts).map((s) => (
          <button
            key={s}
            type="button"
            className={`stage-tab ${s !== "all" ? `tone-${STAGE_CLASS[s]}` : ""} ${filter === s ? "active" : ""}`}
            aria-pressed={filter === s}
            onClick={() => setFilter(s)}
          >
            <span className="stage-tab-label">{s === "all" ? "All loans" : STAGE_LABEL[s]}</span>
            <span className="stage-tab-count">{loaded ? counts[s] : "–"}</span>
          </button>
        ))}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="row toolbar" hidden={loaded && loans.length === 0}>
          <h2 style={{ margin: 0, flex: 1 }}>{listTitle}</h2>
          <label className="field-inline">
            <span>Search</span>
            <input type="search" placeholder="Borrower name or loan ID" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <label className="field-inline">
            <span>My queue</span>
            <select value={queue} onChange={(e) => setQueue(e.target.value as Queue | "all")}>
              <option value="all">All queues</option>
              {QUEUES.map((name) => <option key={name} value={name}>{name} ({loans.filter((loan) => (loan.queues ?? []).includes(name)).length})</option>)}
            </select>
          </label>
          <label className="field-inline">
            <span>Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              {(Object.keys(SORT_LABEL) as Sort[]).map((s) => <option key={s} value={s}>{SORT_LABEL[s]}</option>)}
            </select>
          </label>
        </div>

        {loaded && loans.length === 0 && !demo?.running ? (
          <div className="empty">
            <p>No loans have been decided yet.</p>
            <button onClick={startDemo}>Load 42 sample loans</button>
          </div>
        ) : (
          <table className="pipeline">
            <caption className="sr-only">{listTitle}. Press Enter on a row to open the loan.</caption>
            <thead>
              <tr><th scope="col">Borrower</th><th scope="col">Program</th><th scope="col">Decision</th><th scope="col" style={{ textAlign: "right" }}>Income / mo</th><th scope="col" style={{ textAlign: "right" }}>DTI</th><th scope="col">Confidence</th><th scope="col">Open items</th><th scope="col">Decided</th></tr>
            </thead>
            <tbody>
              {!loaded && <SkeletonRows />}
              {loaded && shown.length === 0 && (
                <tr>
                  <td colSpan={8} className="help">
                    No loans match{query ? ` "${query}"` : ""}{filter !== "all" ? ` in ${STAGE_LABEL[filter]}` : ""}.{" "}
                    <button type="button" className="linklike" onClick={() => { setQuery(""); setFilter("all"); }}>Show all loans</button>
                  </td>
                </tr>
              )}
              {shown.map((l) => {
                const name = l.borrowers.join(" & ") || l.loan_id;
                return (
                  <tr
                    key={l.id}
                    className="clickable"
                    tabIndex={0}
                    aria-label={`Open ${l.loan_id}, ${name}, ${STAGE_LABEL[l.stage]}`}
                    onClick={() => open(l.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        open(l.id);
                      }
                    }}
                  >
                    <td>
                      <Link href={`/loans/${l.id}`} tabIndex={-1} className="row-link"><strong>{name}</strong></Link>
                      <div className="help">{l.loan_id}{l.loan_amount ? ` · ${usd(l.loan_amount)} loan` : ""}</div>
                    </td>
                    <td>{l.investor}<div className="help">{l.program.split(":")[1]?.replaceAll("_", " ")}</div></td>
                    <td>
                      <span className={`badge ${STAGE_CLASS[l.stage]}`}>{STAGE_LABEL[l.stage]}</span>
                      <div className="help">{reasonText(l.reason_code).title}</div>
                      {l.human_review && (
                        <div style={{ marginTop: 4 }}>
                          <span className={`badge ${HUMAN_ACTION[l.human_review.action].cls}`}>{HUMAN_ACTION[l.human_review.action].label}</span>
                          <div className="help">by {l.human_review.reviewer}</div>
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: "right" }}>{l.outcome !== "QUALIFIED" && !l.income ? "—" : usd(l.income)}{l.stated_income !== null && l.income !== null && l.stated_income - l.income > 1 && <div className="help">stated {usd(l.stated_income)}</div>}</td>
                    <td style={{ textAlign: "right" }}>{l.dti === null ? "—" : `${l.dti}%`}<div className="help">limit {l.max_dti ?? "—"}%</div></td>
                    <td>{l.confidence === null || l.confidence === undefined ? "—" : l.confidence}{l.confidence_band ? <div className="help">{l.confidence_band}{l.low_document !== null && l.low_document !== undefined ? ` · doc ${l.low_document}` : ""}</div> : null}{(l.queues ?? []).length > 0 && <div className="help">{(l.queues ?? []).join(", ")}</div>}</td>
                    <td>{l.open_items ? `${l.open_items} to resolve` : "None"}{l.conditions ? <div className="help">{l.conditions} condition{l.conditions === 1 ? "" : "s"}</div> : null}</td>
                    <td className="help"><time dateTime={l.evaluated_at} title={exactTime(l.evaluated_at)}>{timeAgo(l.evaluated_at, now)}</time></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <p className="help" style={{ marginTop: 12 }}>
        Systems use the same decisions as JSON through <code>/api/webhook/pos</code> and <code>/api/loans</code>. Testing tools are under Admin and testing in the menu.
      </p>
    </>
  );
}
