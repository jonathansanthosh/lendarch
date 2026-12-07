import { NextResponse } from "next/server";
import crypto from "crypto";
import { listRecords, readRecord, writeRecord } from "@/lib/store";
import { QUEUES } from "@/lib/reasons";
import type { HumanReview, Queue, UnderwritingWorksheet } from "@/lib/types";

export const dynamic = "force-dynamic";

const ACTIONS = ["APPROVE", "APPROVE_WITHOUT_INCOME", "REQUEST_DOCUMENTS", "DECLINE"] as const;

/** GET /api/loans/review?worksheet=ID -> reviews recorded for that worksheet (oldest first) */
export function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("worksheet") ?? "";
  const reviews = listRecords<HumanReview>("reviews")
    .filter((r) => r.worksheet_id === id)
    .sort((a, b) => a.reviewed_at.localeCompare(b.reviewed_at));
  return NextResponse.json({ reviews });
}

/** POST /api/loans/review {worksheet_id, reviewer, action, note}
 *  Records a person's decision next to the system's worksheet. The worksheet itself is never changed,
 *  so the audit shows both what the rules calculated and what the underwriter decided, and why. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Partial<HumanReview>;
  const ws = body.worksheet_id ? readRecord<UnderwritingWorksheet>("runs", body.worksheet_id.replace(/[^A-Za-z0-9-]/g, "")) : null;
  if (!ws) return NextResponse.json({ error: "Unknown worksheet." }, { status: 404 });
  if (!body.reviewer?.trim()) return NextResponse.json({ error: "Enter the reviewer's name." }, { status: 400 });
  if (!ACTIONS.includes(body.action as (typeof ACTIONS)[number])) return NextResponse.json({ error: "Choose a decision." }, { status: 400 });
  if (!body.note || body.note.trim().length < 10) {
    return NextResponse.json({ error: "Write the reason (at least 10 characters). Every human decision needs a recorded rationale." }, { status: 400 });
  }
  const review: HumanReview = {
    review_id: crypto.randomUUID(),
    worksheet_id: ws.worksheet_id,
    loan_id: ws.loan_id,
    reviewer: body.reviewer.trim(),
    action: body.action as HumanReview["action"],
    note: body.note.trim(),
    reviewed_at: new Date().toISOString(),
    items_reviewed: ws.review_items ?? [],
    ...(QUEUES.includes(body.role as Queue) ? { role: body.role as Queue } : {}),
    ...(Array.isArray(body.items_cleared) ? { items_cleared: body.items_cleared.filter((id) => typeof id === "string") } : {}),
  };
  writeRecord("reviews", review.review_id, review);
  return NextResponse.json({ review });
}
