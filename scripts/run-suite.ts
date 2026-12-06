import fs from "fs";
import path from "path";
import { shutdownDocumentModel } from "../lib/document-model";
import { shutdownOcr } from "../lib/image-confidence";
import { compareWorksheet } from "../lib/compare";
import { underwrite } from "../lib/engine";
import { fromRoot } from "../lib/paths";
import type { ExpectedOutcome, LoanPackage } from "../lib/types";
import { validateWorksheet } from "../lib/validate";

async function main() {
  const expected = JSON.parse(fs.readFileSync(fromRoot("ground_truth", "expected_outcomes.json"), "utf8")) as Record<string, ExpectedOutcome>;
  const dir = fromRoot("loan_packages");
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
  let failed = 0;
  try {
  for (const file of files) {
    const caseId = file.replace(/\.json$/, "");
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as LoanPackage;
    const worksheet = await underwrite(pkg, `suite:${caseId}`);
    const schemaErrors = validateWorksheet(worksheet);
    const mismatches = [...schemaErrors.map((error) => `schema ${error}`), ...compareWorksheet(worksheet, expected[caseId] ?? {})];
    const mark = mismatches.length ? "FAIL" : "PASS";
    if (mismatches.length) failed += 1;
    console.log(`${mark}  ${caseId}  ${worksheet.outcome}  ${worksheet.reason_code}  dti=${worksheet.dti_percent} income=${worksheet.gross_monthly_qualifying_income}`);
    for (const mismatch of mismatches) console.log(`      ${mismatch}`);
    if (mismatches.length) {
      for (const item of worksheet.missing_or_illegible_items) console.log(`      hold: ${item}`);
    }
  }
  if (failed) {
    console.error(`${failed} case(s) failed`);
    process.exitCode = 1;
  } else {
    console.log(`All ${files.length} official cases passed.`);
  }
  } finally {
    await shutdownDocumentModel();
    await shutdownOcr();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
