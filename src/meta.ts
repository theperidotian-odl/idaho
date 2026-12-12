// The Meta Heroes bar on the Live Games page (commissioner 2026-12-12): the heroes the Hero meta tab puts in each line-up slot,
// slots in the order Damage 1, Damage 2, Tank 1, Tank 2, Support 1, Support 2, heroes A-Z. Only the hero list is published,
// never any bonus or number. The meta changes now and then (never mid-day), so reading it at deploy time is enough.
// Run: npm run meta -- <output path>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } from "./sheet/api.js";

export const META_SLOTS = ["Damage 1", "Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2"];

/** Hero meta rows (header Hero, Sub-Role) -> one entry per slot, heroes A-Z. Heroes with no slot are left out. */
export function metaFromRows(rows: string[][]): { slots: { slot: string; heroes: string[] }[]; warnings: string[] } {
  const [head = [], ...body] = rows;
  const h = head.findIndex((x) => x.trim() === "Hero"), s = head.findIndex((x) => x.trim() === "Sub-Role");
  if (h < 0 || s < 0) throw new Error("The Hero meta tab needs Hero and Sub-Role columns.");
  const by = new Map<string, string[]>(META_SLOTS.map((x) => [x, []])), warnings: string[] = [];
  for (const r of body) {
    const hero = (r[h] ?? "").trim(), slot = (r[s] ?? "").trim();
    if (!hero || !slot) continue;
    if (!by.has(slot)) { warnings.push(`Hero meta: ${hero} has an unknown slot "${slot}".`); continue; }
    by.get(slot)!.push(hero);
  }
  return { slots: META_SLOTS.map((slot) => ({ slot, heroes: by.get(slot)!.sort((a, b) => a.localeCompare(b)) })), warnings };
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run meta -- _site/meta.json");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? ""));
  const { slots, warnings } = metaFromRows(await sheet.getValues("'Hero meta'!A1:B200"));
  warnings.forEach((w) => console.log(`::warning::${w}`));
  writeFileSync(out, JSON.stringify({ slots }) + "\n");
  console.log(`Wrote the meta (${slots.reduce((n, x) => n + x.heroes.length, 0)} heroes) to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
