import type { LiveRunSnapshot } from "./live-run-types";

/** Poll a desk run and hand each snapshot to the caller until it finishes. */
export async function followRun(
  runId: string,
  onUpdate: (run: LiveRunSnapshot) => void,
  signal?: AbortSignal,
): Promise<LiveRunSnapshot> {
  let latest: LiveRunSnapshot | null = null;
  while (!signal?.aborted) {
    const response = await fetch(`/api/live?id=${encodeURIComponent(runId)}`, { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "The run log could not be read.");
    latest = body.run as LiveRunSnapshot;
    onUpdate(latest);
    if (latest.status !== "running") return latest;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 250);
      signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }
  if (latest) return latest;
  throw new DOMException("Aborted", "AbortError");
}
