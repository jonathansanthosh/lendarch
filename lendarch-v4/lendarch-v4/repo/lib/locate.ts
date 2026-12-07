/**
 * Links from a decision report to the exact place on a document.
 *
 * The worksheet does not store page and box for each line, and the engine is not changed to add them.
 * Instead the link carries a hint and the Document reader finds the figure in its own reading of the
 * file (the same docintel output, which records page and box for every row and form field):
 *   find=field:overtime,bonus   the first of these form fields that has a non-zero value
 *   find=row:payroll            the first statement row labelled payroll
 * page= and box= can also be given directly (box is x0,y0,x1,y1 in PDF points).
 */

export const isDocumentFile = (ref: string) => /\.(pdf|jpe?g|png|tiff?|heic|heif|docx)$/i.test(ref);

export function readerHref(fileRef: string, opts: { find?: string; page?: number; box?: number[] } = {}): string {
  const p = new URLSearchParams({ file: fileRef });
  if (opts.page) p.set("page", String(opts.page));
  if (opts.box?.length === 4) p.set("box", opts.box.map((n) => Math.round(n * 10) / 10).join(","));
  if (opts.find) p.set("find", opts.find);
  return `/reader?${p.toString()}`;
}

/** Where an income line's figure is printed, from its label. */
export function incomeFind(label: string): string | undefined {
  const l = label.toLowerCase();
  if (/overtime|bonus|commission/.test(l)) return "field:overtime,bonus,commission";
  if (/base pay|salary/.test(l)) return "field:base";
  if (/gross pay/.test(l)) return "field:gross";
  if (/deposit/.test(l)) return "row:payroll";
  if (/schedule c/.test(l)) return "field:schedule_c";
  if (/wages/.test(l)) return "field:wages";
  return undefined;
}

/** The figure that best represents an evidence item. */
export function evidenceFind(kind: string): string | undefined {
  const k = kind.toLowerCase();
  if (k.includes("paystub")) return "field:gross,net";
  if (k.includes("w2") || k.includes("w-2")) return "field:wages";
  if (k.includes("transcript")) return "field:schedule_c,wages,agi";
  if (k.includes("statement")) return "row:payroll";
  return undefined;
}
