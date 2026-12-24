// The group draw of a season after Season 0 (Season 0's is in its archive): data/seasons/<key>/draw.json, written once by
//   npm run draw -- <season key>      e.g. npm run draw -- contenders-s1   (needs the Command Center secrets)
// It takes the Contenders teams on the Teams tab at that moment, 8 per region, and draws each region's teams at random into
// Group A and Group B. The draw is public as soon as it is made, so it is kept in the repository and never drawn again.
// Teams are kept by name as well as code, so a team whose code changes on the Teams tab later still finds its place.
import { randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { REGIONS, type Season } from "./contenders.js";
import type { SheetsApi } from "./sheet/api.js";
import type { BrandTeam } from "./teams.js";

export const SEASONS_DIR = "data/seasons";
export interface DrawTeam { code: string; name: string }
export interface Draw { v: 1; key: string; drawn: string; groups: Record<string, { A: DrawTeam[]; B: DrawTeam[] }> }

export function drawFile(key: string, dir = SEASONS_DIR): string { return join(dir, key, "draw.json"); }

export function loadDraw(key: string, dir = SEASONS_DIR): Draw | null {
  const f = drawFile(key, dir);
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) as Draw : null;
}

/** The draw with each team's current code (by its name on the Teams tab; the drawn code if the name is gone). */
export function drawnGroups(d: Draw, current: { id: string; name: string }[]): Season["groups"] {
  const byName = new Map(current.map((t) => [t.name, t.id]));
  const now = (t: DrawTeam) => byName.get(t.name) ?? t.code;
  return Object.fromEntries(Object.entries(d.groups).map(([r, g]) => [r, { A: g.A.map(now), B: g.B.map(now) }]));
}

/** Draws every region's 8 Contenders teams into two groups of four. `pick(n)` gives a whole number from 0 to n - 1. */
export function makeDraw(key: string, teams: BrandTeam[], when: Date, pick: (n: number) => number = (n) => randomInt(n)): Draw {
  const groups: Draw["groups"] = {};
  for (const { code, name } of REGIONS) {
    const pool = teams.filter((t) => t.competition === "Contenders" && (t.region === code || t.region === name || (code === "PAC" && t.region === "Asia"))).map((t) => ({ code: t.id, name: t.name }));
    if (pool.length !== 8) throw new Error(`${name} has ${pool.length} Contenders teams on the Teams tab; the draw needs exactly 8.`);
    // Fisher-Yates: every order equally likely.
    for (let i = pool.length - 1; i > 0; i--) { const j = pick(i + 1); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
    groups[code] = { A: pool.slice(0, 4), B: pool.slice(4) };
  }
  return { v: 1, key, drawn: when.toISOString(), groups };
}

async function main(): Promise<void> {
  const key = process.argv[2];
  if (!key) throw new Error("Give the season, e.g. npm run draw -- contenders-s1");
  const f = drawFile(key);
  if (existsSync(f)) throw new Error(`${key} is already drawn (${f}); a draw is never redone.`);
  const { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } = await import("./sheet/api.js");
  const { teamsFromSheet } = await import("./teams.js");
  const sheet: SheetsApi = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? ""));
  const d = makeDraw(key, (await teamsFromSheet(sheet)).teams, new Date());
  mkdirSync(join(SEASONS_DIR, key), { recursive: true });
  writeFileSync(f, JSON.stringify(d, null, 1) + "\n");
  for (const { code, name } of REGIONS) for (const g of ["A", "B"] as const) console.log(`${name} Group ${g}: ${d.groups[code]![g].map((t) => t.name).join(", ")}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
