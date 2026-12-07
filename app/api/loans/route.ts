import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { underwrite } from "@/lib/engine";
import { fromRoot } from "@/lib/paths";
import { stageOf } from "@/lib/reasons";
import { listRecords, readRecord, writeRecord } from "@/lib/store";
import type { HumanReview, LoanPackage, UnderwritingWorksheet } from "@/lib/types";

export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __lendarchDemo?: { running: boolean; done: number; total: number; error?: string } };

/** GET /api/loans            -> pipeline: latest decision per loan
 *  GET /api/loans?id=...     -> one full worksheet */
export function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (id) {
    const ws = readRecord<UnderwritingWorksheet>("runs", id.replace(/[^A-Za-z0-9-]/g, ""));
    return ws ? NextResponse.json({ worksheet: ws }) : NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const latest = new Map<string, UnderwritingWorksheet>();
  for (const ws of listRecords<UnderwritingWorksheet>("runs")) {
    const prev = latest.get(ws.loan_id);
    if (!prev || ws.evaluated_at > prev.evaluated_at) latest.set(ws.loan_id, ws);
  }
  const reviews = new Map<string, HumanReview>();
  for (const r of listRecords<HumanReview>("reviews")) {
    const prev = reviews.get(r.worksheet_id);
    if (!prev || r.reviewed_at > prev.reviewed_at) reviews.set(r.worksheet_id, r);
  }
  const loans = [...latest.values()]
    .sort((a, b) => b.evaluated_at.localeCompare(a.evaluated_at))
    .map((ws) => ({
      id: ws.worksheet_id,
      loan_id: ws.loan_id,
      borrowers: ws.borrower_names ?? [],
      program: ws.guideline_key,
      investor: ws.investor_name,
      loan_amount: ws.loan_amount ?? null,
      income: ws.gross_monthly_qualifying_income,
      stated_income: ws.stated_monthly_income ?? null,
      dti: ws.dti_percent,
      max_dti: ws.max_dti_percent,
      outcome: ws.outcome,
      reason_code: ws.reason_code,
      stage: stageOf(ws),
      decision: ws.decision ?? null,
      human_review: reviews.get(ws.worksheet_id) ?? null,
      open_items: (ws.borrower_requests ?? []).length + (ws.review_items ?? []).length,
      queues: ws.queues ?? [],
      confidence: ws.decision_confidence?.score ?? null,
      confidence_band: ws.decision_confidence?.band ?? null,
      low_document: (ws.evidence ?? []).reduce<number | null>((lowest, item) => {
        const score = item.confidence?.score;
        if (score === undefined) return lowest;
        return lowest === null ? score : Math.min(lowest, score);
      }, null),
      conditions: (ws.conditions ?? []).length,
      evaluated_at: ws.evaluated_at,
      source: ws.source,
    }));
  return NextResponse.json({ loans, demo: g.__lendarchDemo ?? null });
}

/** POST /api/loans {action:"demo"} -> run the official 12 and the extended 16 packages and save them. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { action?: string };
  if (body.action !== "demo") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  if (g.__lendarchDemo?.running) return NextResponse.json({ demo: g.__lendarchDemo });
  const files: string[] = [];
  for (const dir of ["loan_packages_lendarch", "loan_packages", "loan_packages_extended"]) {
    const full = fromRoot(dir);
    if (!fs.existsSync(full)) continue;
    for (const name of fs.readdirSync(full).filter((n) => n.endsWith(".json")).sort()) files.push(path.join(full, name));
  }
  const state: { running: boolean; done: number; total: number; error?: string } = { running: true, done: 0, total: files.length };
  g.__lendarchDemo = state;
  void (async () => {
    try {
      for (const file of files) {
        const pkg = JSON.parse(fs.readFileSync(file, "utf8")) as LoanPackage;
        const ws = await underwrite(pkg, `demo:${path.basename(file, ".json")}`);
        writeRecord("runs", ws.worksheet_id, ws);
        state.done += 1;
      }
    } catch (error) {
      (state as { error?: string }).error = (error as Error).message;
    } finally {
      state.running = false;
    }
  })();
  return NextResponse.json({ demo: state });
}
