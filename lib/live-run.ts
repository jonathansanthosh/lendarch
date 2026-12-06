import { randomUUID } from "crypto";
import type { LiveRunSnapshot } from "./live-run-types";

export type LiveRun = LiveRunSnapshot;

const globalStore = globalThis as typeof globalThis & { __lendarchRuns?: Map<string, LiveRun> };
const runs = globalStore.__lendarchRuns ?? new Map<string, LiveRun>();
globalStore.__lendarchRuns = runs;

export function createLiveRun(title: string): LiveRun {
  const run: LiveRun = {
    id: randomUUID(),
    status: "running",
    title,
    activeFile: null,
    lines: [],
    thinking: null,
    loanPackage: null,
    worksheet: null,
    error: null,
    completed: [],
  };
  runs.set(run.id, run);
  while (runs.size > 12) {
    const oldest = runs.keys().next().value;
    if (!oldest || oldest === run.id) break;
    runs.delete(oldest);
  }
  return run;
}

export function getLiveRun(id: string): LiveRunSnapshot | null {
  const run = runs.get(id);
  if (!run) return null;
  return {
    ...run,
    lines: run.lines.slice(),
    completed: run.completed.slice(),
  };
}

export function failLiveRun(run: LiveRun, error: unknown) {
  run.status = "error";
  run.thinking = null;
  run.error = error instanceof Error ? error.message : "The run failed.";
  run.lines.push({ phase: "output", message: run.error });
}
