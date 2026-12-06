import { NextResponse } from "next/server";
import fs from "fs";
import { fromRoot } from "@/lib/paths";
import { deleteRecord, listRecords, readRecord, writeRecord } from "@/lib/store";
import { validateLoanPackage } from "@/lib/validate";
import type { LoanPackage } from "@/lib/types";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ cases: listRecords("custom_cases") });
  if (id.startsWith("official:")) {
    const file = id.slice("official:".length);
    const full = fromRoot("loan_packages", file);
    if (!fs.existsSync(full)) return NextResponse.json({ error: "Official case not found." }, { status: 404 });
    return NextResponse.json({ loan_package: JSON.parse(fs.readFileSync(full, "utf8")) });
  }
  const saved = readRecord("custom_cases", id);
  if (!saved) return NextResponse.json({ error: "Custom case not found." }, { status: 404 });
  return NextResponse.json(saved);
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { case_id?: string; name?: string; notes?: string; loan_package?: LoanPackage };
    if (!body.case_id || !body.name || !body.loan_package) {
      return NextResponse.json({ error: "case_id, name, and loan_package are required." }, { status: 400 });
    }
    if (!body.loan_package.applicants?.some((applicant) => applicant.role === "PRIMARY_BORROWER")) {
      return NextResponse.json({ error: "Add a primary borrower before saving." }, { status: 400 });
    }
    const errors = validateLoanPackage(body.loan_package);
    if (errors.length) return NextResponse.json({ error: errors.join("; ") }, { status: 400 });
    const existing = readRecord<{ created_at?: string }>("custom_cases", body.case_id);
    const record = {
      case_id: body.case_id,
      name: body.name,
      notes: body.notes ?? "",
      created_at: existing?.created_at ?? new Date().toISOString(),
      loan_package: body.loan_package,
    };
    writeRecord("custom_cases", body.case_id, record);
    return NextResponse.json(record);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save the case." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required." }, { status: 400 });
  deleteRecord("custom_cases", id);
  return NextResponse.json({ ok: true });
}
