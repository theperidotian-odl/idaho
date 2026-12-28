// The group draw of a season after Season 0 (Season 0's is in its archive): data/seasons/<key>/draw.json, saved once.
// Contenders Season 1 (commissioner 2026-12-24): the commissioner draws the groups in the Groups tab at 3 PM on Sunday 12/27,
// and the rosters freeze at the draw. The first match job run from FREEZE_AT on saves the Groups tab, every Contenders
// team's players and its Contenders rows of the Line-ups tab. From then on the season uses this file, not the sheet, for who
// plays for whom; the players' own lines still come from the Players tab (they are never published).
// The draw and the rosters are public (Schedule, Team Rosters), so the file is kept in the repository.
// Teams are kept by name as well as code, so a team whose code changes on the Teams tab later still finds its place.
//   npm run draw -- <season key>      saves it now, by hand (needs the Command Center secrets); refuses if already saved.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { REGIONS, type Season } from "./contenders.js";
import type { League, LineupRow } from "./engine/types.js";
import type { SheetsApi } from "./sheet/api.js";
import type { BrandTeam } from "./teams.js";

/** Contenders Season 1's draw is saved from this moment: 3:30 PM Eastern on Sunday 12/27 (the draw is at 3 PM). */
export const FREEZE_AT = Date.UTC(2026, 11, 27, 20, 30);
export const SEASONS_DIR = "data/seasons";
export interface DrawTeam { code: string; name: string }
export interface FrozenPlayer { id: string; name: string }
export interface Draw {
  v: 1; key: string; drawn: string; groups: Record<string, { A: DrawTeam[]; B: DrawTeam[] }>;
  /** Team name -> its players at the draw. */
  rosters?: Record<string, FrozenPlayer[]>;
  /** The teams' Contenders rows of the Line-ups tab at the draw. */
  lineups?: LineupRow[];
}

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

/** The draw to save: `groups` as the Groups tab has them, with every drawn team's players and Contenders line-up rows.
 * Throws (nothing is saved) when a region doesn't have 4 + 4 teams, a team is drawn twice, or the draw is still `previous`'s. */
export function freezeDraw(key: string, groups: Season["groups"], teams: BrandTeam[], league: League, when: Date, previous?: Season["groups"] | null): Draw {
  const nameOf = new Map(teams.map((t) => [t.id, t.name])), seen = new Set<string>(), out: Draw["groups"] = {};
  for (const { code, name } of REGIONS) {
    const g = groups[code];
    if (!g || g.A.length !== 4 || g.B.length !== 4) throw new Error(`The Groups tab needs 4 teams in Group A and 4 in Group B for ${name}.`);
    for (const t of [...g.A, ...g.B]) {
      if (seen.has(t)) throw new Error(`${t} is drawn twice.`);
      seen.add(t);
      // Only teams that are Contenders teams of this region on the Teams tab now (a stale draw names teams that have left).
      const team = teams.find((x) => x.id === t);
      if (!team || team.competition !== "Contenders" || ![code, name, code === "PAC" ? "Asia" : code].includes(team.region)) throw new Error(`${t} in ${name} is not one of the region's Contenders teams on the Teams tab.`);
      const six = league.players.filter((p) => p.clubTeam === team.name).length;
      if (six < 6) throw new Error(`${team.name} has ${six} players on the Players tab; a team needs at least 6.`);
    }
    out[code] = { A: g.A.map((c) => ({ code: c, name: nameOf.get(c) ?? c })), B: g.B.map((c) => ({ code: c, name: nameOf.get(c) ?? c })) };
  }
  const same = (x: Season["groups"], y: Season["groups"]) => REGIONS.every(({ code }) => ["A", "B"].every((n) => [...x[code]![n as "A"]].sort().join() === [...(y[code]?.[n as "A"] ?? [])].sort().join()));
  if (previous && same(groups, previous)) throw new Error("The Groups tab still has the previous season's draw.");
  const names = new Set(Object.values(out).flatMap((g) => [...g.A, ...g.B].map((t) => t.name)));
  const rosters: Record<string, FrozenPlayer[]> = {};
  for (const n of names) rosters[n] = league.players.filter((p) => p.clubTeam === n).map((p) => ({ id: p.id, name: p.name }));
  const lineups = league.lineups.filter((r) => r.competition === "Contenders" && names.has(r.team));
  return { v: 1, key, drawn: when.toISOString(), groups: out, rosters, lineups };
}

/** The league with the rosters as they were at the draw: each frozen player plays for his team then, a player who joined a
 * drawn team after the draw doesn't play for it, and the teams' Contenders line-up rows are the saved ones. */
export function withFrozenRosters(league: League, d: Draw): League {
  if (!d.rosters) return league;
  const teamOf = new Map<string, string>(), byName = new Map<string, string>();
  for (const [team, ps] of Object.entries(d.rosters)) for (const p of ps) { if (p.id) teamOf.set(p.id, team); byName.set(p.name, team); }
  const drawn = new Set(Object.keys(d.rosters));
  const players = league.players.map((p) => {
    const t = (p.id && teamOf.get(p.id)) || (!p.id ? byName.get(p.name) : undefined);
    if (t) return { ...p, clubTeam: t };
    return drawn.has(p.clubTeam) ? { ...p, clubTeam: "" } : p;
  });
  const lineups = d.lineups ? [...league.lineups.filter((r) => !(r.competition === "Contenders" && drawn.has(r.team))), ...d.lineups] : league.lineups;
  return { ...league, players, lineups };
}

/** Saves the draw if it is due and not saved yet. Returns the saved draw, or null (not due, already saved, or not ready:
 * the reason goes to `warn`, and the next run tries again). */
export async function freezeIfDue(key: string, sheet: SheetsApi, league: League, now: number, warn: (s: string) => void, dir = SEASONS_DIR): Promise<Draw | null> {
  if (now < FREEZE_AT || loadDraw(key, dir)) return null;
  const { groupsFromSheet } = await import("./schedule.js");
  const { teamsFromSheet } = await import("./teams.js");
  const { archivedGroups } = await import("./archive.js");
  try {
    const teams = (await teamsFromSheet(sheet)).teams;
    // Auto-subs for managed teams short of a role after an OWL signing (src/autosub.ts), just before the rosters freeze.
    const { applySubs } = await import("./autosub.js");
    const { loadSignings } = await import("./signings.js");
    // A problem here never holds back the draw: it is only a warning.
    try {
      const subs = await applySubs(sheet, teams, loadSignings(), Math.random);
      for (const w of subs.warnings) console.log(`::warning::${w}`);
      for (const x of subs.changes) console.log(x.club ? `Auto-sub: ${x.name} plays for ${x.team} (${x.why}).` : `Auto-sub: ${x.name} leaves ${x.team} (${x.why}).`);
      if (subs.changes.length) league = await (await import("./engine/data.js")).loadLeague(sheet);
    } catch (e) { console.log(`::warning::Auto-subs skipped: ${e instanceof Error ? e.message : String(e)}`); }
    const d = freezeDraw(key, await groupsFromSheet(sheet), teams, league, new Date(now), await archivedGroups(sheet));
    mkdirSync(join(dir, key), { recursive: true });
    writeFileSync(drawFile(key, dir), JSON.stringify(d, null, 1) + "\n");
    return d;
  } catch (e) { warn(`${key} draw not saved yet: ${e instanceof Error ? e.message : String(e)}`); return null; }
}

async function main(): Promise<void> {
  const key = process.argv[2];
  if (!key) throw new Error("Give the season, e.g. npm run draw -- contenders-s1");
  if (loadDraw(key)) throw new Error(`${key} is already drawn (${drawFile(key)}); a draw is never redone.`);
  const { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } = await import("./sheet/api.js");
  const { loadLeague } = await import("./engine/data.js");
  const sheet: SheetsApi = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? ""));
  const d = await freezeIfDue(key, sheet, await loadLeague(sheet), Math.max(Date.now(), FREEZE_AT), (s) => { throw new Error(s); });
  if (d) for (const { code, name } of REGIONS) for (const g of ["A", "B"] as const) console.log(`${name} Group ${g}: ${d.groups[code]![g].map((t) => t.name).join(", ")}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
