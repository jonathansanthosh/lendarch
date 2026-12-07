import { NextResponse } from "next/server";
import { docintelSplit } from "@/lib/docintel";
import { resolveInsideRoot } from "@/lib/paths";

export const dynamic = "force-dynamic";

/**
 * GET /api/uploads/inspect?file=data/uploads/... -> { documents, held }
 * What docintel finds in one file before anything is decided: each document with its type and page
 * range (a combined PDF holds several), and pages it could not identify, which go to a person.
 * Types come from the words on the pages, never from a model.
 */
export async function GET(request: Request) {
  const file = new URL(request.url).searchParams.get("file") ?? "";
  let full: string;
  try {
    full = resolveInsideRoot(file);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
  try {
    const found = await docintelSplit(full);
    return NextResponse.json({ file, pages: found.pages, documents: found.documents, held: found.held });
  } catch (error) {
    return NextResponse.json({ error: `The file could not be checked: ${(error as Error).message.slice(0, 200)}` }, { status: 500 });
  }
}
