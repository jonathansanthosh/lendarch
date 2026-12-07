/**
 * Build a print-only copy of the decision report.
 * Closed sections are opened here, because a browser will not print an element
 * marked hidden, and the run log is not part of this copy.
 */
export function mountPrintView(root: HTMLElement, title: string) {
  document.querySelector(".print-view")?.remove();
  const view = document.createElement("div");
  view.className = "print-view";
  const clone = root.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("[hidden]").forEach((el) => el.removeAttribute("hidden"));
  clone.querySelectorAll("details").forEach((el) => {
    (el as HTMLDetailsElement).open = true;
  });
  clone.querySelectorAll(".no-print, .calc-trace, .doc-modal-back, .report-sticky").forEach((el) => el.remove());
  view.appendChild(clone);
  document.body.appendChild(view);
  const html = document.documentElement;
  if (!html.dataset.printTitle) html.dataset.printTitle = document.title;
  document.title = title;
}

export function clearPrintView() {
  document.querySelector(".print-view")?.remove();
  const previous = document.documentElement.dataset.printTitle;
  if (previous) {
    document.title = previous;
    delete document.documentElement.dataset.printTitle;
  }
}
