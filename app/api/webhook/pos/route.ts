import { NextResponse } from "next/server";
import crypto from "crypto";
import { underwrite } from "@/lib/engine";
import { createLiveRun, failLiveRun } from "@/lib/live-run";
import { outputLines, receivedLines } from "@/lib/run-log";
import { loadSettings, writeRecord } from "@/lib/store";
import type { LoanPackage, UnderwritingWorksheet } from "@/lib/types";

export const dynamic = "force-dynamic";

function storeReceipt(worksheet: UnderwritingWorksheet) {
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
  return receipt;
}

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
    const stream = new URL(request.url).searchParams.get("stream") === "1";
    if (!stream) {
      const worksheet = await underwrite(loanPackage, "webhook");
      const receipt = storeReceipt(worksheet);
      return NextResponse.json({ receipt, worksheet });
    }
    const run = createLiveRun(loanPackage.package_metadata.loan_id);
    run.loanPackage = loanPackage;
    run.lines = receivedLines(loanPackage);
    void (async () => {
      try {
        const worksheet = await underwrite(loanPackage, "webhook", {
          note(step, detail) {
            run.thinking = null;
            run.lines.push({ phase: "processing", message: `${step}: ${detail}` });
          },
          thinking(text) {
            run.thinking = text || null;
          },
        });
        storeReceipt(worksheet);
        run.lines.push(...outputLines(worksheet));
        run.worksheet = worksheet;
        run.thinking = null;
        run.status = "done";
      } catch (error) {
        failLiveRun(run, error);
      }
    })();
    return NextResponse.json({ runId: run.id });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Webhook rejected the package." }, { status: 400 });
  }
}
