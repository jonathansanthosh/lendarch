import { NextResponse } from "next/server";
import { underwrite } from "@/lib/engine";
import { createLiveRun, failLiveRun } from "@/lib/live-run";
import { outputLines, receivedLines } from "@/lib/run-log";
import { writeRecord } from "@/lib/store";
import type { LoanPackage } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { loan_package?: LoanPackage; source?: string };
    if (!body.loan_package) return NextResponse.json({ error: "loan_package is required." }, { status: 400 });
    const loanPackage = body.loan_package;
    const run = createLiveRun(loanPackage.package_metadata.loan_id);
    run.loanPackage = loanPackage;
    run.lines = receivedLines(loanPackage);
    void (async () => {
      try {
        const worksheet = await underwrite(loanPackage, body.source ?? "desk", {
          note(step, detail) {
            run.thinking = null;
            run.lines.push({ phase: "processing", message: `${step}: ${detail}` });
          },
          thinking(text) {
            run.thinking = text || null;
          },
        });
        writeRecord("runs", worksheet.worksheet_id, worksheet);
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
    return NextResponse.json({ error: error instanceof Error ? error.message : "Underwriting failed." }, { status: 400 });
  }
}
