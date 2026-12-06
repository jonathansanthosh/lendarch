import { NextResponse } from "next/server";
import fs from "fs";
import { documentCatalog } from "@/lib/catalog";
import { fromRoot } from "@/lib/paths";
import { listRecords } from "@/lib/store";

export const dynamic = "force-dynamic";

export function GET() {
  const official = documentCatalog().official.map((file) => {
    const pkg = JSON.parse(fs.readFileSync(fromRoot("loan_packages", file), "utf8")) as {
      package_metadata: { loan_id: string; target_investor: string; product_code: string };
      applicants: { full_name: string }[];
    };
    return {
      file,
      loan_id: pkg.package_metadata.loan_id,
      borrower: pkg.applicants[0]?.full_name ?? "",
      guideline_key: `${pkg.package_metadata.target_investor}:${pkg.package_metadata.product_code}`,
    };
  });
  return NextResponse.json({
    ...documentCatalog(),
    official,
    custom: listRecords("custom_cases"),
    receipts: listRecords("webhook_receipts").slice(-12).reverse(),
  });
}
