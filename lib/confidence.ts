/**
 * Confidence, kept apart from validation and rule compliance. Three separate things, never one number:
 *   1. extraction confidence: how sure the reader is of what is printed (field and document confidence);
 *   2. validation: whether the figures agree with each other (self-checks, cross-document checks);
 *   3. rule compliance: whether the loan meets the program (the engine's decision).
 * These scores describe (1) and summarize the facts behind a decision. They never change an outcome
 * by themselves; only the lender's own thresholds in Settings, Review thresholds can send a file to a
 * person, and those are off by default.
 *
 * Field confidence (0 to 100), for every figure:
 *   text layer (or Word converted to PDF)  100
 *   OCR                                    the Tesseract confidence of the figure's words
 *   model-read                             min(the model's own figure, 60), and never above the
 *                                          lender's minimum document confidence when one is set
 *
 * documentConfidence(), start at 100 and take away:
 *   read method        OCR -10, model-read -30, text layer 0
 *   document type      (1 - type_confidence) x 20
 *   photo gate         (1 - photo score) x 20, photos only
 *   self-checks        (1 - passed / run) x 30, when checks ran
 *   weakest figure     (100 - lowest field confidence among the figures used) x 0.4
 * then clamp to 0..100. High is 85 or more, Medium 60 to 84, Low under 60.
 *
 * decisionConfidence(), start at 70, built only from facts already in the worksheet:
 *   income documents   lowest document confidence among documents that fed income: High +10, Medium 0, Low -20;
 *                      income only from a payroll feed +10
 *   cross-checks       all passed +10; each failure -10 (at most -30); none could run -5
 *   DTI                10 or more points under the cap +10, 5 to 10 +5, under 2 points -10, over the cap -20
 *   asset cushion      assets over cash to close: 6 or more months of housing payment +10, 2 to 6 +5, short -20
 *   deposits           no unexplained deposit above the threshold +5; each one -5 (at most -15)
 *   model-read page    -15
 *   income sources     sources that disagree -15
 * then clamp to 0..100, same bands.
 */
import type { Band, Confidence, UnderwritingWorksheet } from "./types";

export function bandOf(score: number): Band {
  return score >= 85 ? "High" : score >= 60 ? "Medium" : "Low";
}

function finish(start: number, reasons: { text: string; points: number }[]): Confidence {
  const score = Math.max(0, Math.min(100, Math.round(start + reasons.reduce((sum, r) => sum + r.points, 0))));
  return { score, band: bandOf(score), reasons: reasons.filter((r) => r.points !== 0 || reasons.length === 1) };
}

export type ReadMethod = "text" | "ocr" | "model";

/** Field confidence for one figure. */
export function fieldConfidence(method: ReadMethod, ocrConfidence: number | undefined, minDocumentConfidence = 0, modelOwn?: number): number {
  if (method === "text") return 100;
  if (method === "ocr") return Math.max(0, Math.min(100, Math.round(ocrConfidence ?? 0)));
  const capped = Math.min(modelOwn ?? 60, 60);
  return Math.round(minDocumentConfidence > 0 ? Math.min(capped, minDocumentConfidence) : capped);
}

export function documentConfidence(input: {
  method: ReadMethod;
  typeConfidence?: number;
  photoScore?: number | null;
  checksPassed?: number;
  checksTotal?: number;
  lowestField?: number | null;
}): Confidence {
  const reasons: { text: string; points: number }[] = [];
  if (input.method === "ocr") reasons.push({ text: "Read by OCR from a scan or photo", points: -10 });
  if (input.method === "model") reasons.push({ text: "Read by a model on this computer", points: -30 });
  if (typeof input.typeConfidence === "number" && input.typeConfidence < 1) {
    reasons.push({ text: `Document type was a ${Math.round(input.typeConfidence * 100)}% match`, points: -Math.round((1 - input.typeConfidence) * 20) });
  }
  if (typeof input.photoScore === "number" && input.photoScore < 1) {
    reasons.push({ text: `Photo quality scored ${input.photoScore.toFixed(2)}`, points: -Math.round((1 - input.photoScore) * 20) });
  }
  if (input.checksTotal) {
    const passed = input.checksPassed ?? 0;
    reasons.push({
      text: passed === input.checksTotal ? `All ${input.checksTotal} self-checks passed` : `${passed} of ${input.checksTotal} self-checks passed`,
      points: -Math.round((1 - passed / input.checksTotal) * 30),
    });
  }
  if (typeof input.lowestField === "number" && input.lowestField < 100) {
    reasons.push({ text: `Least certain figure read at ${input.lowestField}%`, points: -Math.round((100 - input.lowestField) * 0.4) });
  }
  const result = finish(100, reasons);
  if (!result.reasons.length) result.reasons.push({ text: "Read from the PDF's text layer; nothing was guessed", points: 0 });
  // The two or three biggest reasons first.
  result.reasons.sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  return result;
}

export function decisionConfidence(ws: UnderwritingWorksheet): Confidence {
  const reasons: { text: string; points: number }[] = [];
  const incomeDocs = (ws.evidence ?? []).filter((e) => e.fed_income && e.tier === "tier2" && e.confidence);
  if (incomeDocs.length) {
    const lowest = incomeDocs.reduce((a, b) => (a.confidence!.score <= b.confidence!.score ? a : b));
    const c = lowest.confidence!;
    reasons.push({
      text: `Least certain income document (${lowest.id}) scored ${c.score}, ${c.band.toLowerCase()}`,
      points: c.band === "High" ? 10 : c.band === "Medium" ? 0 : -20,
    });
  } else if ((ws.evidence ?? []).some((e) => e.fed_income && e.tier === "tier1")) {
    reasons.push({ text: "Income came from a payroll data feed, not a document", points: 10 });
  }
  const checks = ws.cross_checks ?? [];
  const failed = checks.filter((c) => !c.passed).length;
  if (!checks.length) reasons.push({ text: "No cross-document check could be run", points: -5 });
  else if (!failed) reasons.push({ text: `All ${checks.length} cross-document checks passed`, points: 10 });
  else reasons.push({ text: `${failed} of ${checks.length} cross-document checks failed`, points: -Math.min(30, 10 * failed) });
  if (ws.dti_percent !== null && ws.max_dti_percent !== null) {
    const margin = ws.max_dti_percent - ws.dti_percent;
    const points = margin < 0 ? -20 : margin < 2 ? -10 : margin >= 10 ? 10 : margin >= 5 ? 5 : 0;
    const text =
      margin < 0 ? `DTI is ${(-margin).toFixed(2)} points over the cap` : `DTI is ${margin.toFixed(2)} points under the cap`;
    reasons.push({ text, points });
  }
  if (ws.verified_liquid_assets !== null && ws.required_cash_to_close !== null) {
    const cushion = ws.verified_liquid_assets - ws.required_cash_to_close;
    const piti = ws.proposed_piti || 1;
    const months = cushion / piti;
    const points = cushion < 0 ? -20 : months >= 6 ? 10 : months >= 2 ? 5 : 0;
    reasons.push({
      text: cushion < 0 ? "Assets are short of cash to close" : `Assets left after closing cover ${months.toFixed(1)} months of the housing payment`,
      points,
    });
  }
  const unexplained = (ws.deposits?.rows ?? []).filter((r) => r.status === "unexplained" && r.above_threshold).length;
  if (ws.deposits) {
    reasons.push(
      unexplained
        ? { text: `${unexplained} unexplained deposit${unexplained === 1 ? "" : "s"} above the threshold`, points: -Math.min(15, 5 * unexplained) }
        : { text: "No unexplained deposit above the threshold", points: 5 },
    );
  }
  const modelRead =
    (ws.review_codes ?? []).includes("REVIEW_MODEL_READ_SCAN") || (ws.evidence ?? []).some((e) => /via ollama|\.gguf|qwen/i.test(e.read_by));
  if (modelRead) reasons.push({ text: "A page was read by a model", points: -15 });
  if ((ws.income_comparison ?? []).some((r) => r.disagrees)) reasons.push({ text: "Income sources disagree", points: -15 });
  return finish(70, reasons);
}
