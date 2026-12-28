// Roster gaps (commissioner 2026-12-28). Every player on a club team needs Hero 1-3 and a Sub-role override, or the engine
// quietly plays them with random meta heroes and no signature-hero bonus. Hand signings for managed teams skip the roster
// shuffle, which is what fills these for everyone else, so each build:
//  1. fills a blank Sub-role override for players on MANAGED teams (Teams tab "Manager" column): the slot of their role that
//     no teammate holds; if both are free (or both taken), the slot their meta signature heroes point to (the engine's own
//     rule, ratings.ts subRole). Never changes a filled cell.
//  2. writes what is still missing (blank Hero 1-3, blank or wrong-role Sub-role) for every rostered player to the
//     Command Center (Settings E3:F3, in the job status area) and to the build log. Names and teams only: never stats.
// Run: npm run rostergaps   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom, type SheetsApi } from "./sheet/api.js";
import { subRole } from "./engine/ratings.js";
import type { Player, SubRole } from "./engine/types.js";
import { teamsFromSheet } from "./teams.js";

export const GAPS_CELL = "Settings!E3:F3";
const ROLES = ["Damage", "Tank", "Support"] as const;

export interface Gap { name: string; team: string; problems: string[] }
export interface Fill { row: number; name: string; team: string; slot: SubRole }

function columns(head: string[]) {
  const col = (h: string) => {
    const i = head.findIndex((x) => x.trim() === h);
    if (i < 0) throw new Error(`The Players tab is missing the column ${h}.`);
    return i;
  };
  return { name: col("Name"), role: col("Role"), club: col("Club team"), sub: col("Sub-role override"), heroes: ["Hero 1", "Hero 2", "Hero 3"].map(col) };
}

const letters = (i: number): string => (i >= 26 ? letters(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

/** The Sub-role overrides to fill for players on managed teams (rows are sheet row numbers). */
export function subRoleFills(grid: string[][], managed: Set<string>, heroMeta: Record<string, string>): Fill[] {
  const [head = [], ...rows] = grid;
  const c = columns(head);
  const people = rows.map((r, i) => {
    const get = (k: number) => (r[k] ?? "").trim();
    return { row: i + 2, name: get(c.name), team: get(c.club), role: get(c.role), sub: get(c.sub), heroes: c.heroes.map(get).filter(Boolean) };
  }).filter((p) => p.name && p.team && managed.has(p.team));
  const out: Fill[] = [];
  for (const team of new Set(people.map((p) => p.team))) for (const role of ROLES) {
    const mine = people.filter((p) => p.team === team && p.role === role);
    const slots = [`${role} 1`, `${role} 2`] as SubRole[];
    const taken = new Set(mine.map((p) => p.sub).filter((s) => slots.includes(s as SubRole)));
    for (const p of mine.filter((x) => !x.sub)) {
      const free = slots.filter((s) => !taken.has(s));
      const pref = subRole({ role, heroes: p.heroes, subRoleOverride: "" } as unknown as Player, heroMeta);
      const slot = free.length === 1 ? free[0]! : pref;
      taken.add(slot);
      out.push({ row: p.row, name: p.name, team, slot });
    }
  }
  return out;
}

/** Players on a club team with blank Hero 1-3, a blank Sub-role override, or a sub-role of another role. */
export function rosterGaps(grid: string[][]): Gap[] {
  const [head = [], ...rows] = grid;
  const c = columns(head);
  const out: Gap[] = [];
  for (const r of rows) {
    const get = (i: number) => (r[i] ?? "").trim();
    const name = get(c.name), team = get(c.club), role = get(c.role), sub = get(c.sub);
    if (!name || !team) continue;
    const problems: string[] = [];
    if (!c.heroes.some((i) => get(i))) problems.push("no Hero 1-3");
    if (!sub) problems.push("no Sub-role");
    else if (role && !sub.startsWith(role + " ")) problems.push(`Sub-role ${sub} is not a ${role} slot`);
    if (problems.length) out.push({ name, team, problems });
  }
  return out.sort((a, b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name));
}

/** The text for the Settings cell: "None" or one line per player. */
export function gapsText(gaps: Gap[], stamp: string): string {
  if (!gaps.length) return `None (checked ${stamp})`;
  return [`${gaps.length} player${gaps.length === 1 ? "" : "s"} (checked ${stamp}):`, ...gaps.map((g) => `${g.name} (${g.team}): ${g.problems.join(", ")}`)].join("\n");
}

export async function checkRosterGaps(sheet: SheetsApi, managed: Set<string>, heroMeta: Record<string, string>, now = new Date()): Promise<{ fills: Fill[]; gaps: Gap[] }> {
  const grid = await sheet.getValues("Players!A1:AZ2000");
  const fills = subRoleFills(grid, managed, heroMeta);
  if (fills.length) {
    const sub = letters(columns(grid[0] ?? []).sub);
    for (const f of fills) {
      await sheet.setValues(`Players!${sub}${f.row}`, [[f.slot]]);
      const row = grid[f.row - 1]!;
      while (row.length <= columns(grid[0]!).sub) row.push("");
      row[columns(grid[0]!).sub] = f.slot;
    }
  }
  const gaps = rosterGaps(grid);
  const stamp = now.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) + " ET";
  await sheet.setValues(GAPS_CELL, [["Roster gaps", gapsText(gaps, stamp)]]);
  return { fills, gaps };
}

async function main(): Promise<void> {
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? ""));
  const managed = new Set((await teamsFromSheet(sheet)).teams.filter((t) => t.manager).map((t) => t.name));
  const heroMeta: Record<string, string> = {};
  const [mh = [], ...mr] = await sheet.getValues("'Hero meta'!A1:B200");
  const hi = mh.findIndex((x) => x.trim() === "Hero"), si = mh.findIndex((x) => x.trim() === "Sub-Role");
  for (const r of mr) if (r[hi]) heroMeta[r[hi]!.trim()] = (r[si] ?? "").trim();
  // DRY_RUN=1: print what would be filled and flagged, write nothing (previews on a branch).
  const target: SheetsApi = process.env.DRY_RUN ? { ...sheet, getValues: (r) => sheet.getValues(r), setValues: async () => {}, clearValues: async () => {}, tabs: () => sheet.tabs(), addTab: async () => {} } : sheet;
  const { fills, gaps } = await checkRosterGaps(target, managed, heroMeta);
  for (const f of fills) console.log(`Sub-role filled: ${f.name} (${f.team}) -> ${f.slot}`);
  for (const g of gaps) console.log(`::warning::Roster gap: ${g.name} (${g.team}): ${g.problems.join(", ")}`);
  console.log(gaps.length ? `${gaps.length} rostered players have roster gaps (written to Settings F3).` : "No roster gaps.");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
