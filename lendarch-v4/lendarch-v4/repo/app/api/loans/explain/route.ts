import { NextResponse } from "next/server";
import { explainWorksheet, type Explanation } from "@/lib/llm/explain";
import type { ProviderId } from "@/lib/llm/providers";
import { readRecord, writeRecord } from "@/lib/store";
import type { UnderwritingWorksheet } from "@/lib/types";

export const dynamic = "force-dynamic";

const clean = (id: string | null | undefined) => (id ?? "").replace(/[^A-Za-z0-9-]/g, "");

/** GET /api/loans/explain?worksheet=ID -> the saved summary, if one was written. */
export function GET(request: Request) {
  const id = clean(new URL(request.url).searchParams.get("worksheet"));
  const saved = id ? readRecord<Explanation>("explanations", id) : null;
  return NextResponse.json({ explanation: saved });
}

/** POST /api/loans/explain {worksheet_id, provider?} -> write (or rewrite) the summary. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { worksheet_id?: string; provider?: ProviderId };
  const id = clean(body.worksheet_id);
  const ws = id ? readRecord<UnderwritingWorksheet>("runs", id) : null;
  if (!ws) return NextResponse.json({ error: "Worksheet not found" }, { status: 404 });
  const only = body.provider === "ollama" ? [body.provider] : undefined;
  const explanation = await explainWorksheet(ws, only);
  writeRecord("explanations", id, explanation);
  return NextResponse.json({ explanation });
}
