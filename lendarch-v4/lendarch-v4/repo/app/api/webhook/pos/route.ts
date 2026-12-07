import { NextResponse } from "next/server";
import crypto from "crypto";
import { underwrite } from "@/lib/engine";
import { loadSettings, writeRecord } from "@/lib/store";
import type { LoanPackage } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const settings = loadSettings();
  if (!settings.webhook_enabled) {
    return NextResponse.json({ error: "The POS webhook is turned off in settings." }, { status: 503 });
  }
  if (settings.webhook_shared_secret) {
    const provided = request.headers.get("x-lendarch-secret") ?? "";
    if (provided !== settings.webhook_shared_secret) {
      return NextResponse.json({ error: "Shared secret did not match." }, { status: 401 });
    }
  }
  try {
    const loanPackage = (await request.json()) as LoanPackage;
    const worksheet = await underwrite(loanPackage, "webhook");
    const receipt = {
      receipt_id: crypto.randomUUID(),
      received_at: new Date().toISOString(),
      loan_id: worksheet.loan_id,
      outcome: worksheet.outcome,
      reason_code: worksheet.reason_code,
      worksheet_id: worksheet.worksheet_id,
    };
    writeRecord("webhook_receipts", receipt.receipt_id, { ...receipt, worksheet });
    writeRecord("runs", worksheet.worksheet_id, worksheet);
    return NextResponse.json({ receipt, worksheet });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Webhook rejected the package." }, { status: 400 });
  }
}
