import { DecisionReport } from "./DecisionReport";
import type { UnderwritingWorksheet } from "@/lib/types";

/** Every page that shows a decision uses the same lender-facing report. */
export function WorksheetView({ worksheet }: { worksheet: UnderwritingWorksheet }) {
  return <DecisionReport worksheet={worksheet} />;
}
