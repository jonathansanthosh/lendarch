import { NextResponse } from "next/server";
import { askDecision } from "@/lib/llm/ask";
import { readRecord } from "@/lib/store";
import type { UnderwritingWorksheet } from "@/lib/types";

export const dynamic = "force-dynamic";

const clean = (id: string | null | undefined) => (id ?? "").replace(/[^A-Za-z0-9-]/g, "");

/**
 * POST /api/loans/ask {worksheet_id, question} -> {answer}
 * Answered by a model on this computer from the decision's facts and calculation trace only, and
 * checked by code before it is returned. Nothing is saved: the question history lives on the page.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { worksheet_id?: string; question?: string };
  const id = clean(body.worksheet_id);
  const ws = id ? readRecord<UnderwritingWorksheet>("runs", id) : null;
  if (!ws) return NextResponse.json({ error: "Decision not found" }, { status: 404 });
  return NextResponse.json({ answer: await askDecision(ws, String(body.question ?? "")) });
}
