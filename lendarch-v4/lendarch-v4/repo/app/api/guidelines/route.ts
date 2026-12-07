import { NextResponse } from "next/server";
import { GUIDELINE_FIELDS } from "@/lib/settings-meta";
import { deleteGuideline, loadGuidelines, upsertGuideline } from "@/lib/store";
import type { InvestorGuideline } from "@/lib/types";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ guidelines: loadGuidelines(), fields: GUIDELINE_FIELDS });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { key?: string; rule?: InvestorGuideline };
    if (!body.key || !body.rule) return NextResponse.json({ error: "key and rule are required." }, { status: 400 });
    if (!/^[A-Z0-9_]+:[A-Z0-9_]+$/.test(body.key)) {
      return NextResponse.json({ error: "Key must look like INVESTOR:PRODUCT_CODE using capital letters, digits, and underscores." }, { status: 400 });
    }
    return NextResponse.json({ guidelines: upsertGuideline(body.key, body.rule) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save the guideline." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    const body = (await request.json()) as { key?: string };
    if (!body.key) return NextResponse.json({ error: "key is required." }, { status: 400 });
    return NextResponse.json({ guidelines: deleteGuideline(body.key) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not delete the guideline." }, { status: 400 });
  }
}
