import type { RunLogLine } from "./run-log";
import type { LoanPackage, SuiteCaseResult, UnderwritingWorksheet } from "./types";

export interface LiveRunSnapshot {
  id: string;
  status: "running" | "done" | "error";
  title: string;
  activeFile: string | null;
  lines: RunLogLine[];
  thinking: string | null;
  loanPackage: LoanPackage | null;
  worksheet: UnderwritingWorksheet | null;
  error: string | null;
  completed: { file: string; result: SuiteCaseResult; lines: RunLogLine[]; loanPackage: LoanPackage }[];
}
