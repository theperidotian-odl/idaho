// The line-ups job (commissioner, 2026-12-10): tests each team once per competition and writes the result into the
// Command Center's Line-ups tab, then writes the public line-ups (names only, never scores) for the Rosters page.
//
// Line-ups tab layout: Competition, Team, Slot, one column per map with the tested player, then one "<map> override"
// column per map. The job only fills tested cells that are blank, so a team is tested once per map per competition (a map
// added to the pool later gets tested when it first appears); it never touches the override columns, which win when filled.
// Run: npm run lineups -- <output path for lineups.json>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom, type SheetsApi } from "./sheet/api.js";
import { OVERRIDE, parseLeague, parseLineups } from "./engine/data.js";
import { subRole } from "./engine/ratings.js";
import { testTeam } from "./engine/testing.js";
import { SUB_ROLES, type League, type LineupRow, type Player } from "./engine/types.js";
import { makeRng } from "./rng.js";
import { teamsFromSheet, type BrandTeam } from "./teams.js";

/** Competitions tested now, and how each finds its teams' players. */
const COMPETITIONS: { name: string; rosterOf: (team: string, league: League) => Player[] }[] = [
  { name: "Olympics", rosterOf: (team, league) => league.players.filter((p) => p.olympicsTeam === team) },
];

export interface PublicLineups { competitions: Record<string, Record<string, { maps: { map: string; mode: string; six: string[]; bench: string[] }[] }>> }

/** Fills the blank tested cells and returns the new rows, plus warnings. Rows of other competitions are kept as they are. */
export function testedRows(league: League, rows: LineupRow[], teams: BrandTeam[], secret: string): { rows: LineupRow[]; warnings: string[] } {
  const pool = league.maps.filter((m) => m.inPool).map((m) => m.name), warnings: string[] = [];
  const out = rows.map((r) => ({ ...r, tested: { ...r.tested }, override: { ...r.override } }));
  for (const c of COMPETITIONS) {
    for (const t of teams.filter((x) => x.competition === c.name)) {
      let mine = out.filter((r) => r.competition === c.name && r.team === t.name);
      // A test goes stale when its player leaves the team or changes sub-role: blank it so it is tested again.
      const now = new Map(c.rosterOf(t.name, league).map((p) => [p.name, subRole(p, league.heroMeta)]));
      for (const r of mine) for (const [m, name] of Object.entries(r.tested)) if (name && now.get(name) !== r.slot) r.tested[m] = "";
      for (const slot of SUB_ROLES) if (!mine.some((r) => r.slot === slot)) out.push({ competition: c.name, team: t.name, slot, tested: {}, override: {}, fallback: "" });
      mine = out.filter((r) => r.competition === c.name && r.team === t.name);
      const todo = pool.filter((m) => mine.some((r) => !r.tested[m]));
      if (!todo.length) continue;
      const tested = testTeam(c.rosterOf(t.name, league), todo, c.name, t.name, secret, league, makeRng);
      if (!tested) {
        // Not enough players to test: keep the old single line-up (if any) on those maps, so the team can still play.
        const old = SUB_ROLES.map((s) => mine.find((r) => r.slot === s)!.fallback);
        if (old.every(Boolean)) for (const m of todo) mine.forEach((r) => { r.tested[m] = r.fallback; });
        warnings.push(`${t.name} (${c.name}) can't field 2 tanks, 2 damage and 2 supports from its players on the Players tab${old.every(Boolean) ? ", so it keeps its old line-up" : ""}.`);
        continue;
      }
      for (const m of todo) SUB_ROLES.forEach((slot, i) => { const r = mine.find((x) => x.slot === slot)!; if (!r.tested[m]) r.tested[m] = tested[m]![i]!.name; });
    }
  }
  return { rows: out, warnings };
}

/** The tab as a grid: Competition, Team, Slot, the maps (tested), then the maps' override columns. */
export function lineupsGrid(league: League, rows: LineupRow[]): string[][] {
  const maps = league.maps.filter((m) => m.inPool).map((m) => m.name);
  for (const r of rows) for (const m of [...Object.keys(r.tested), ...Object.keys(r.override)]) if (!maps.includes(m)) maps.push(m);
  const head = ["Competition", "Team", "Slot", ...maps, ...maps.map((m) => m + OVERRIDE)];
  return [head, ...rows.map((r) => [r.competition, r.team, r.slot, ...maps.map((m) => r.tested[m] ?? ""), ...maps.map((m) => r.override[m] ?? "")])];
}

/** What the Rosters page shows: each team's six and bench per map in the pool. Names only. */
export function publicLineups(league: League, rows: LineupRow[], teams: BrandTeam[]): PublicLineups {
  const out: PublicLineups = { competitions: {} };
  const pool = league.maps.filter((m) => m.inPool);
  for (const c of COMPETITIONS) {
    const comp: PublicLineups["competitions"][string] = {};
    for (const t of teams.filter((x) => x.competition === c.name)) {
      const mine = rows.filter((r) => r.competition === c.name && r.team === t.name);
      const roster = c.rosterOf(t.name, league).map((p) => p.name);
      const maps = pool.map((m) => {
        const six = SUB_ROLES.map((s) => { const r = mine.find((x) => x.slot === s); return r ? (r.override[m.name] || r.tested[m.name] || r.fallback) : ""; });
        return { map: m.name, mode: m.mode, six, bench: roster.filter((n) => !six.includes(n)).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })) };
      }).filter((x) => x.six.every(Boolean));
      if (maps.length) comp[t.name] = { maps };
    }
    out.competitions[c.name] = comp;
  }
  return out;
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run lineups -- _site/lineups.json");
  const key = parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
  const sheet: SheetsApi = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), key);
  const [players, weights, heroMeta, maps, raw] = await Promise.all([
    sheet.getValues("Players!A1:AZ2000"), sheet.getValues("'Role weights'!A1:G20"), sheet.getValues("'Hero meta'!A1:B200"),
    sheet.getValues("Maps!A1:Z200"), sheet.getValues("'Line-ups'!A1:ZZ2000"),
  ]);
  const league = parseLeague({ players, weights, heroMeta, maps, lineups: raw });
  const teams = (await teamsFromSheet(sheet)).teams;
  const secret = createHash("sha256").update(key.private_key).digest("hex");
  const { rows, warnings } = testedRows(league, parseLineups(raw), teams, secret);
  for (const w of warnings) console.log(`::warning::${w}`);
  const grid = lineupsGrid(league, rows);
  const same = JSON.stringify(grid) === JSON.stringify(raw.map((r) => grid[0]!.map((_, i) => r[i] ?? "")).slice(0, grid.length)) && raw.length === grid.length;
  if (!same) {
    await sheet.clearValues("'Line-ups'!A1:ZZ2000");
    await sheet.setValues("'Line-ups'!A1", grid);
    console.log(`Wrote the Line-ups tab (${rows.length} rows, ${grid[0]!.length} columns).`);
  } else console.log("The Line-ups tab is up to date.");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(publicLineups(league, rows, teams)) + "\n");
  console.log(`Wrote the public line-ups to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
