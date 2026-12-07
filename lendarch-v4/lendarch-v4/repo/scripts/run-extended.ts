/**
 * Extended suite: 16 packages built from new statement layouts and synthetic
 * paystubs, W-2s and transcripts (samples/extended/build_cases.py). Expected
 * results come from the generator's answer keys and the written rules, not
 * from running this engine.
 *
 *   npm run suite:extended
 */
import fs from "fs";
import path from "path";
import { shutdownDocumentModel } from "../lib/document-model";
import { shutdownOcr } from "../lib/image-confidence";
import { compareWorksheet } from "../lib/compare";
import { underwrite } from "../lib/engine";
import { fromRoot } from "../lib/paths";
import { writeRecord } from "../lib/store";
import type { ExpectedOutcome, LoanPackage } from "../lib/types";
import { validateWorksheet } from "../lib/validate";

async function main() {
  const set = process.argv.includes("--lendarch") ? "lendarch" : "extended";
  const expected = JSON.parse(fs.readFileSync(fromRoot("ground_truth", `${set}_outcomes.json`), "utf8")) as Record<string, ExpectedOutcome>;
  const dir = fromRoot(`loan_packages_${set}`);
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
  const save = process.argv.includes("--save");
  let failed = 0;
  try {
    for (const file of files) {
      const caseId = file.replace(/\.json$/, "");
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as LoanPackage;
      const worksheet = await underwrite(pkg, `extended:${caseId}`);
      if (save) writeRecord("runs", worksheet.worksheet_id, worksheet);
      const mismatches = [...validateWorksheet(worksheet).map((e) => `schema ${e}`), ...compareWorksheet(worksheet, expected[caseId] ?? {})];
      if (mismatches.length) failed += 1;
      console.log(`${mismatches.length ? "FAIL" : "PASS"}  ${caseId}  ${worksheet.outcome}  ${worksheet.reason_code}  dti=${worksheet.dti_percent} income=${worksheet.gross_monthly_qualifying_income}`);
      for (const m of mismatches) console.log(`      ${m}`);
      if (mismatches.length) {
        for (const item of [...worksheet.missing_or_illegible_items, ...(worksheet.review_items ?? [])]) console.log(`      hold: ${item}`);
      }
    }
    console.log(failed ? `${failed} ${set} case(s) failed` : `All ${files.length} ${set} cases passed.`);
    if (failed) process.exitCode = 1;
  } finally {
    await shutdownDocumentModel();
    await shutdownOcr();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
