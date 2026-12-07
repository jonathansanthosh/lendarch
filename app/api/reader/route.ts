import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { runDocintel } from "@/lib/docintel";
import { fromRoot, resolveInsideRoot } from "@/lib/paths";

export const dynamic = "force-dynamic";

const ROOTS = ["tier2_docs", "samples", "data/uploads"]; // samples/ includes samples/extended
const OK = /\.(pdf|jpe?g|png|tiff?|heic|heif|docx)$/i;

function walk(dir: string, out: string[]) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (OK.test(entry.name)) out.push(path.relative(fromRoot(), full).split(path.sep).join("/"));
  }
}

/** GET /api/reader            -> list of readable documents
 *  GET /api/reader?file=...   -> docintel result for one document */
export async function GET(request: Request) {
  const file = new URL(request.url).searchParams.get("file");
  if (!file) {
    const files: string[] = [];
    for (const root of ROOTS) walk(fromRoot(root), files);
    return NextResponse.json({ files: files.sort() });
  }
  try {
    const full = resolveInsideRoot(file);
    if (!ROOTS.some((root) => file.startsWith(`${root}/`)) || !OK.test(file)) throw new Error("Not a readable document path.");
    const result = await runDocintel(full);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
