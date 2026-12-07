import { NextResponse } from "next/server";
import { providerStatus } from "@/lib/llm/providers";

export const dynamic = "force-dynamic";

/** GET /api/llm/status -> which language models are ready, in the order they are tried. */
export async function GET() {
  return NextResponse.json({ providers: await providerStatus() });
}
