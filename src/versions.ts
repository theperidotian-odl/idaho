// Writes <site>/versions.json: a short fingerprint of every data file in the built site, so browsers only download a file again
// when it has changed (window.Fresh in site/theme.js). Run it last, after every data file is written.
// Run: npm run versions -- <site folder>
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function versions(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !/\.(json|dat)$/.test(e.name)) continue;
    const path = join(e.parentPath, e.name), url = path.slice(join(dir, "/").length).replaceAll("\\", "/");
    if (url !== "versions.json") out[url] = createHash("sha256").update(readFileSync(path)).digest("hex").slice(0, 10);
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = process.argv[2];
  if (!dir) throw new Error("Give the site folder, e.g. npm run versions -- _site");
  const v = versions(dir);
  writeFileSync(join(dir, "versions.json"), JSON.stringify(v) + "\n");
  console.log(`Wrote versions.json (${Object.keys(v).length} files)`);
}
