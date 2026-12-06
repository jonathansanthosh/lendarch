import { NextResponse } from "next/server";
import { lastSuite, runOfficialCase, runOfficialSuite } from "@/lib/suite";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ suite: lastSuite() });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { file?: string };
    if (body.file) {
      const ran = await runOfficialCase(body.file);
      return NextResponse.json(ran);
    }
    const results = await runOfficialSuite();
    const passed = results.filter((result) => result.passed).length;
    return NextResponse.json({ passed, total: results.length, results });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Suite failed." }, { status: 500 });
  }
}
