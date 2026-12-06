import path from "path";

export const ROOT = process.cwd();

export function fromRoot(...parts: string[]): string {
  return path.join(ROOT, ...parts);
}

/** Resolve a package file reference and refuse paths that leave the project. */
export function resolveInsideRoot(fileRef: string): string {
  const normalized = path.normalize(fileRef).replace(/^([/\\])+/, "");
  if (normalized.startsWith("..") || path.isAbsolute(fileRef)) {
    throw new Error(`File reference must stay inside the project: ${fileRef}`);
  }
  const full = path.resolve(ROOT, normalized);
  const rootWithSep = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;
  if (full !== ROOT && !full.startsWith(rootWithSep)) {
    throw new Error(`File reference must stay inside the project: ${fileRef}`);
  }
  return full;
}
