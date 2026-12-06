import fs from "fs";
import path from "path";
import { fromRoot } from "./paths";

function walk(dir: string, prefix: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) found.push(...walk(path.join(dir, entry.name), rel));
    else found.push(rel);
  }
  return found;
}

export function documentCatalog() {
  return {
    tier1: walk(fromRoot("tier1_feeds"), "tier1_feeds").filter((file) => file.endsWith(".json")),
    tier2: walk(fromRoot("tier2_docs"), "tier2_docs").filter((file) => !file.endsWith(".md")),
    official: fs.readdirSync(fromRoot("loan_packages")).filter((file) => file.endsWith(".json")).sort(),
  };
}
