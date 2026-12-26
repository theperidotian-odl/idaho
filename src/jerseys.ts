// Jersey numbers (commissioner, 2026-12-26), modelled on Blaseball's: a label from 0 to 99, shown as "#13 Name", that never
// changes a match. They live in the Players tab's "Number" column, one per player, so a player keeps their number when they
// move team. Only players on OWL teams get one: when one of them has a blank cell, the deploy fills it with a random number
// nobody on that team wears. The commissioner can type or change any number. Two teammates with the same number are never
// moved: the "Number check" column next to it says so, for the commissioner to fix. The Olympics never use numbers (a
// player's number belongs to their club team, so an Olympics team has none).
// Run: npm run jerseys -- <output path>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom, type SheetsApi } from "./sheet/api.js";

export const NUMBER_COL = "Number";
export const CHECK_COL = "Number check";

/** Team code -> player name -> number. Only club teams (OWL and Contenders) with numbered players. */
export type Jerseys = Record<string, Record<string, number>>;

const colLetters = (i: number): string => { let s = ""; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

/** A cell's number, or null for a blank cell. "x" for anything else (it is flagged, never shown). */
export function parseNumber(v: string): number | null | "x" {
  const s = v.trim().replace(/^#/, "");
  if (!s) return null;
  return /^\d{1,2}$/.test(s) ? Number(s) : "x";
}

/** Reads the Players and Teams tabs. With `fill`, writes a number for each OWL player who has none and updates the Number
 *  check column, touching only the cells that change. `rand` picks among the free numbers (tests pass their own). */
export async function jerseysFromSheet(sheet: SheetsApi, o: { fill: boolean; rand?: () => number }): Promise<{ jerseys: Jerseys; filled: string[]; flags: string[] }> {
  const [head = [], ...rows] = await sheet.getValues("Players!A1:BZ2000");
  const teamRows = await sheet.getValues("Teams!A2:F1000");
  const codeOf = new Map<string, string>(), owl = new Set<string>();
  for (const r of teamRows) {
    const code = (r[0] ?? "").trim(), name = (r[1] ?? "").trim();
    if (!code || !name) continue;
    codeOf.set(name, code); codeOf.set(code, code);
    if ((r[5] ?? "").trim() === "OWL") owl.add(code);
  }
  const col = (h: string) => head.findIndex((x) => x.trim() === h);
  const cName = col("Name"), cClub = col("Club team");
  if (cName < 0 || cClub < 0) throw new Error("The Players tab is missing the Name or Club team column.");
  let cNum = col(NUMBER_COL), cCheck = col(CHECK_COL);
  const get = (r: string[], i: number) => (i < 0 ? "" : (r[i] ?? "").trim());

  // Everyone on a club team, with what their Number cell holds now.
  const people = rows.map((r, i) => ({ row: i + 2, name: get(r, cName), team: codeOf.get(get(r, cClub)) ?? "", raw: get(r, cNum), check: get(r, cCheck), num: parseNumber(get(r, cNum)) }))
    .filter((p) => p.name && p.team);
  const rand = o.rand ?? Math.random, filled: string[] = [];
  const writes: { col: number; row: number; v: string }[] = [];
  const nextFree = () => { const used = head.reduce((a, h, i) => (h.trim() ? i : a), -1); return used + 1; };
  if (o.fill) {
    for (const p of people) {
      if (p.num !== null || !owl.has(p.team)) continue;
      const taken = new Set(people.filter((q) => q.team === p.team && typeof q.num === "number").map((q) => q.num));
      const free = Array.from({ length: 100 }, (_, n) => n).filter((n) => !taken.has(n));
      if (!free.length) continue;
      p.num = free[Math.floor(rand() * free.length)]!;
      if (cNum < 0) { cNum = nextFree(); head[cNum] = NUMBER_COL; writes.push({ col: cNum, row: 1, v: NUMBER_COL }); }
      writes.push({ col: cNum, row: p.row, v: String(p.num) });
      filled.push(`${p.name} (${p.team}) #${p.num}`);
    }
  }

  // Flags: a cell that is not 0 to 99, or two teammates wearing the same number. Nothing is moved.
  const flags: string[] = [];
  const flagOf = new Map<number, string>();
  for (const p of people) {
    if (p.num === "x") flagOf.set(p.row, `"${p.raw}" is not a number from 0 to 99`);
    else if (typeof p.num === "number") {
      const same = people.filter((q) => q !== p && q.team === p.team && q.num === p.num).map((q) => q.name);
      if (same.length) flagOf.set(p.row, `#${p.num} is also worn by ${same.join(", ")} (${p.team})`);
    }
  }
  for (const p of people) { const f = flagOf.get(p.row); if (f) flags.push(`${p.name}: ${f}`); }
  if (o.fill) {
    for (const r of rows.map((r, i) => ({ row: i + 2, check: get(r, cCheck) }))) {
      const want = flagOf.get(r.row) ?? "";
      if ((want ? `⚠️ ${want}` : "") === r.check) continue;
      if (cCheck < 0) { cCheck = nextFree(); head[cCheck] = CHECK_COL; writes.push({ col: cCheck, row: 1, v: CHECK_COL }); }
      writes.push({ col: cCheck, row: r.row, v: want ? `⚠️ ${want}` : "" });
    }
    for (const w of writes) await sheet.setValues(`Players!${colLetters(w.col)}${w.row}`, [[w.v]]);
  }

  const jerseys: Jerseys = {};
  for (const p of people) if (typeof p.num === "number") (jerseys[p.team] ??= {})[p.name] = p.num;
  return { jerseys, filled, flags };
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run jerseys -- _site/jerseys.json");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? ""));
  const { jerseys, filled, flags } = await jerseysFromSheet(sheet, { fill: process.env.JERSEY_FILL !== "off" });
  for (const f of filled) console.log(`Gave a jersey number: ${f}`);
  for (const f of flags) console.log(`::warning::Jersey number: ${f}`);
  writeFileSync(out, JSON.stringify({ jerseys }) + "\n");
  console.log(`Wrote jersey numbers for ${Object.keys(jerseys).length} teams to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
