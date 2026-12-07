import { execFile } from "child_process";
import { fromRoot, resolveInsideRoot } from "@/lib/paths";
import { resolvePython } from "@/lib/docintel";

export const dynamic = "force-dynamic";

/** GET /api/reader/page?file=...&page=1 -> PNG of that page, rendered by docintel. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const file = params.get("file") ?? "";
  const page = Math.max(1, Number(params.get("page") ?? 1) || 1);
  let full: string;
  try {
    full = resolveInsideRoot(file);
  } catch (error) {
    return new Response((error as Error).message, { status: 400 });
  }
  const cmd = await resolvePython().catch(() => null);
  if (!cmd) return new Response("No working Python found for docintel", { status: 500 });
  const png = await new Promise<Buffer>((resolve, reject) => {
    execFile(
      cmd,
      ["-m", "docintel", "render", full, "--page", String(page)],
      { cwd: fromRoot(), encoding: "buffer", maxBuffer: 64 * 1024 * 1024, timeout: 60_000 },
      (error, stdout) => (error ? reject(error) : resolve(stdout as Buffer)),
    );
  }).catch(() => null);
  if (!png) return new Response("Could not render page", { status: 500 });
  return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "max-age=300" } });
}
