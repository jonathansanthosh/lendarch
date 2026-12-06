import { NextResponse } from "next/server";
import { underwrite } from "@/lib/engine";
import { writeRecord } from "@/lib/store";
import type { LoanPackage } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { loan_package?: LoanPackage; source?: string };
    if (!body.loan_package) return NextResponse.json({ error: "loan_package is required." }, { status: 400 });
    const worksheet = await underwrite(body.loan_package, body.source ?? "desk");
    writeRecord("runs", worksheet.worksheet_id, worksheet);
    return NextResponse.json({ worksheet });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Underwriting failed." }, { status: 400 });
  }
}
