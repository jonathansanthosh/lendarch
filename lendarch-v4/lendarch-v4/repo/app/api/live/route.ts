import { NextResponse } from "next/server";
import { getLiveRun } from "@/lib/live-run";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const run = getLiveRun(id);
  if (!run) return NextResponse.json({ error: "That run is not in this desk session." }, { status: 404 });
  return NextResponse.json({ run });
}
