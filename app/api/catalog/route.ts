import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { documentCatalog } from "@/lib/catalog";
import { fromRoot } from "@/lib/paths";
import { dataDir, listRecords } from "@/lib/store";
import { CASE_SETS, caseFiles, loadExpected, type CaseSetId } from "@/lib/suite";
import type { ExpectedOutcome, Tier2Ref } from "@/lib/types";

export const dynamic = "force-dynamic";

interface PackageShape {
  package_metadata: { loan_id: string; target_investor: string; product_code: string; submission_timestamp?: string };
  applicants: { full_name: string }[];
  verification_evidence?: { tier_2_uploaded_documents?: Tier2Ref[] };
}

function row(setId: CaseSetId, label: string, dir: string, file: string, expected: Record<string, ExpectedOutcome>) {
  const pkg = JSON.parse(fs.readFileSync(path.join(fromRoot(dir), file), "utf8")) as PackageShape;
  const oracle = expected[file.replace(/\.json$/, "")] ?? {};
  const documents = (pkg.verification_evidence?.tier_2_uploaded_documents ?? []).map((doc) => ({
    doc_id: doc.doc_id,
    label: doc.pos_upload_label,
    file_ref: doc.file_ref,
    source_zip: doc.source_zip ?? "",
    zip_entry: doc.zip_entry ?? "",
  }));
  return {
    set: setId,
    set_label: label,
    file,
    loan_id: pkg.package_metadata.loan_id,
    borrower: pkg.applicants[0]?.full_name ?? "",
    created_at: pkg.package_metadata.submission_timestamp ?? "",
    guideline_key: `${pkg.package_metadata.target_investor}:${pkg.package_metadata.product_code}`,
    expected_outcome: oracle.outcome ?? "",
    expected_reason_code: oracle.reason_code ?? "",
    expected: oracle,
    documents,
  };
}

export function GET() {
  const cases = CASE_SETS.flatMap((set) => {
    const expected = loadExpected(set.id);
    return caseFiles(set.id).map((file) => row(set.id, set.label, set.dir, file, expected));
  });
  return NextResponse.json({
    ...documentCatalog(),
    official: cases.filter((item) => item.set === "official"),
    cases,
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
