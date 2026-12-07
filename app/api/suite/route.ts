import { NextResponse } from "next/server";
import { createLiveRun, failLiveRun, type LiveRun } from "@/lib/live-run";
import { outputLines, receivedLines } from "@/lib/run-log";
import { CASE_SETS, caseFiles, lastSuite, locateCase, runSuiteCase, type CaseSetId } from "@/lib/suite";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ suite: lastSuite() });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { file?: string; set?: string };
    const run = createLiveRun(body.file ?? "all-cases");
    void execute(run, body.file, body.set).catch((error) => failLiveRun(run, error));
    return NextResponse.json({ runId: run.id });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Suite failed." }, { status: 500 });
  }
}

async function execute(run: LiveRun, file?: string, set?: string) {
  const jobs = file
    ? [locateCase(file, set)]
    : CASE_SETS.flatMap((item) => caseFiles(item.id).map((name) => ({ set: item.id as CaseSetId, file: name })));
  if (!file) {
    run.lines.push({ phase: "processing", message: `Starting ${jobs.length} cases, one at a time.` });
  }
  for (const job of jobs) {
    const name = job.file;
    const { result, loan_package: loanPackage } = await runSuiteCase(job.set, name, {
      begin(pkg) {
        run.activeFile = name;
        run.loanPackage = pkg;
        run.worksheet = null;
        run.thinking = null;
        run.lines = receivedLines(pkg);
      },
      note(step, detail) {
        run.thinking = null;
        run.lines.push({ phase: "processing", message: `${step}: ${detail}` });
      },
      thinking(text) {
        run.thinking = text || null;
      },
    });
    run.lines.push(...outputLines(result.worksheet));
    run.worksheet = result.worksheet;
    run.loanPackage = loanPackage;
    run.completed.push({ file: name, result, lines: run.lines.slice(), loanPackage });
  }
  run.thinking = null;
  run.status = "done";
}
