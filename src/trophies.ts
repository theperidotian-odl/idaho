// Trophies (commissioner, 2026-12-26): one for every Grand Final won, shown in a Trophies row on the team's Team Rosters card
// and in the pop-up of every player who played in that Grand Final. A trophy stays with the team (its code at the time)
// through roster changes; when a team changes brand, the commissioner says so and RENAMED below carries its trophies over.
// Built from data/history.json, so the sheet can never add, move or take away a trophy. Future competitions (OWL stages and
// finals, the Olympics) count as soon as their Grand Final is in the history with a label ending "· Grand Final".
// Run: npm run trophies -- <output path>
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { loadHistory, type History } from "./history.js";

/** One title: "Contenders Season 0 · AMER" (competition and season, then the region when there is one), and the winning
 *  team's code today (after RENAMED), so the pill behind it can wear that team's primary colour (commissioner 2026-12-27). */
export interface Trophy { title: string; date: string; team: string }
export interface Trophies { teams: Record<string, Trophy[]>; players: Record<string, Trophy[]> }

/** Old team code -> new code, for a team that changed brand and keeps its trophies (add a line when the commissioner says so). */
export const RENAMED: Record<string, string> = {};

// Season 0 wrote "Grand Final", later seasons "Grand final" (the bible's spelling, 2026-12-24): both count. The Olympics'
// title is its gold medal match ("Olympics · Gold medal match", 2026-12-30).
const FINAL = / · (Grand final|Gold medal match)$/i;

export function trophiesFrom(h: History, renamed: Record<string, string> = RENAMED): Trophies {
  const out: Trophies = { teams: {}, players: {} };
  const add = (map: Record<string, Trophy[]>, k: string, t: Trophy) => { (map[k] = map[k] ?? []).push(t); };
  const code = (c: string) => { let x = c; for (let i = 0; i < 20 && renamed[x]; i++) x = renamed[x]!; return x; };
  for (const m of [...h.matches].sort((a, b) => a.start - b.start)) {
    if (!FINAL.test(m.label)) continue;
    const side = m.w === 1 ? 0 : 1, team = m.teams[side];
    const t: Trophy = { title: m.label.replace(FINAL, ""), date: new Date(m.start).toISOString().slice(0, 10), team: code(team.id) };
    add(out.teams, code(team.id), t);
    // Everyone who played at least one map of the Grand Final for the winners.
    const played = new Set(m.maps.flatMap((x) => (side === 0 ? x.l1 : x.l2)));
    for (const i of played) { const p = team.players[i]; if (p && p.id) add(out.players, p.id, t); }
  }
  return out;
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run trophies -- _site/trophies.json");
  const t = trophiesFrom(loadHistory());
  writeFileSync(out, JSON.stringify(t) + "\n");
  console.log(`Wrote ${Object.values(t.teams).flat().length} team trophies to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
