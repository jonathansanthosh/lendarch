import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { fromRoot } from "@/lib/paths";
import type { LoanPackage } from "@/lib/types";

export const dynamic = "force-dynamic";

const SETS: Record<string, { dir: string; label: string }> = {
  lendarch: { dir: "loan_packages_lendarch", label: "LendArch sample statements" },
  official: { dir: "loan_packages", label: "Official test cases" },
  extended: { dir: "loan_packages_extended", label: "Extended test cases" },
};

/** GET /api/integration               -> loans a simulated lender system can send
 *  GET /api/integration?set=&file=    -> one loan package */
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const set = params.get("set");
  const file = params.get("file");
  if (set && file) {
    const meta = SETS[set];
    if (!meta || !/^[A-Za-z0-9_.-]+\.json$/.test(file)) return NextResponse.json({ error: "Unknown package" }, { status: 400 });
    const pkg = JSON.parse(fs.readFileSync(path.join(fromRoot(meta.dir), file), "utf8")) as LoanPackage;
    return NextResponse.json({ loan_package: pkg });
  }
  const groups = Object.entries(SETS).map(([key, meta]) => {
    const dir = fromRoot(meta.dir);
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort() : [];
    return {
      set: key,
      label: meta.label,
      loans: files.map((name) => {
        const pkg = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as LoanPackage;
        const borrower = pkg.applicants.filter((a) => a.role !== "NON_BORROWING_SPOUSE").map((a) => a.full_name).join(" & ");
        return { file: name, title: name.replace(/\.json$/, "").replace(/_/g, " "), loan_id: pkg.package_metadata.loan_id, borrower };
      }),
    };
  });
  return NextResponse.json({ groups });
}
