import { NextResponse } from "next/server";
import { listZipEntries } from "@/lib/zip-list";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const file = new URL(request.url).searchParams.get("file") ?? "";
  if (!file.toLowerCase().endsWith(".zip")) return NextResponse.json({ entries: [] });
  try {
    return NextResponse.json({ entries: listZipEntries(file) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "The zip could not be read." }, { status: 400 });
  }
}
