import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { documentCatalog } from "@/lib/catalog";
import { fromRoot } from "@/lib/paths";
import { dataDir, listRecords } from "@/lib/store";
import { loadExpected } from "@/lib/suite";

export const dynamic = "force-dynamic";

export function GET() {
  const expected = loadExpected();
  const official = documentCatalog().official.map((file) => {
    const pkg = JSON.parse(fs.readFileSync(fromRoot("loan_packages", file), "utf8")) as {
      package_metadata: { loan_id: string; target_investor: string; product_code: string; submission_timestamp?: string };
      applicants: { full_name: string }[];
    };
    const oracle = expected[file.replace(/\.json$/, "")] ?? {};
    return {
      file,
      loan_id: pkg.package_metadata.loan_id,
      borrower: pkg.applicants[0]?.full_name ?? "",
      created_at: pkg.package_metadata.submission_timestamp ?? "",
      guideline_key: `${pkg.package_metadata.target_investor}:${pkg.package_metadata.product_code}`,
      expected_outcome: oracle.outcome ?? "",
      expected_reason_code: oracle.reason_code ?? "",
      expected: oracle,
    };
  });
  return NextResponse.json({
    ...documentCatalog(),
    official,
    custom: listRecords<{ case_id: string; created_at?: string }>("custom_cases").map((item) => ({
      ...item,
      created_at: item.created_at || fileCreatedAt(item.case_id),
    })),
    receipts: listRecords("webhook_receipts").slice(-12).reverse(),
  });
}

function fileCreatedAt(caseId: string) {
  try {
    const stat = fs.statSync(path.join(dataDir("custom_cases"), `${caseId}.json`));
    const when = stat.birthtime.getTime() > 0 ? stat.birthtime : stat.mtime;
    return when.toISOString();
  } catch {
    return new Date(0).toISOString();
  }
}
