// Player chemistry (commissioner, 2026-12-23): how much two players want to stay together, from 0 to just under 100, worked out
// from the official matches they played as teammates (src/history.ts). It is public: it only uses public results.
//  - A match together is worth 2 points, 3 more if they won it and 1 less if they lost it. So winning together counts more than
//    playing together, which counts more than losing together, and a losing pair is only less tied, never pushed apart.
//  - Points keep 80% of their value for each season that has started since.
//  - Chemistry = 100 x points / (points + 120): a 40-match season together with an even record (120 points) is 50.
//
// The player pop-up (site/player.js) shows it. Run: npm run chemistry -- <output path>
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { loadHistory, teammates, type History, type Pair } from "./history.js";

export const TOGETHER = 2, WIN = 3, LOSS = -1, KEEP = 0.8, HALF = 120;

/** When each season started, oldest first. Add a line when a new season's first official match is set: everything before it
 * then fades by one season. */
export const SEASONS: { name: string; from: number }[] = [
  { name: "Contenders Season 0", from: Date.UTC(2026, 11, 18, 5) },
  { name: "Contenders Season 1", from: Date.UTC(2026, 11, 28, 5) },
];

export const scale = (points: number) => (100 * points) / (points + HALF);

export interface Chemistry { pair: Pair; points: number; chemistry: number }

/** Every pair of teammates with their chemistry at `now`, strongest first. */
export function chemistry(h: History, now: number, seasons = SEASONS): Chemistry[] {
  const begun = seasons.filter((s) => s.from <= now), out = new Map<string, Chemistry>();
  const key = (p: Pair) => [p.a, p.b].map((x) => x.id || `name:${x.name}`).join("|");
  // The full record for display, then the points season by season.
  for (const pair of teammates(h)) out.set(key(pair), { pair, points: 0, chemistry: 0 });
  begun.forEach((s, i) => {
    const start = i ? s.from : -Infinity, end = begun[i + 1]?.from ?? Infinity;
    const part = teammates({ v: 1, matches: h.matches.filter((m) => m.start >= start && m.start < end) });
    for (const p of part) out.get(key(p))!.points += (p.matches * TOGETHER + p.won * WIN + p.lost * LOSS) * KEEP ** (begun.length - 1 - i);
  });
  return [...out.values()].map((c) => ({ ...c, chemistry: scale(c.points) })).sort((a, b) => b.points - a.points);
}

/** What the site reads: every name a player has played under -> their Players tab ID, their latest name, and each pair as
 * [player, player, chemistry to one decimal, matches together, won, lost]. A player without an ID goes by name. */
export interface ChemistryData { v: 1; ids: Record<string, string>; names: Record<string, string>; pairs: [string, string, number, number, number, number][] }

export function chemistryData(h: History, now: number): ChemistryData {
  const ids: Record<string, string> = {}, names: Record<string, string> = {};
  for (const m of h.matches) for (const t of m.teams) for (const p of t.players) { ids[p.name] = p.id || p.name; names[p.id || p.name] = p.name; }
  return { v: 1, ids, names, pairs: chemistry(h, now).map(({ pair: p, chemistry: c }) => [p.a.id || p.a.name, p.b.id || p.b.name, Math.round(c * 10) / 10, p.matches, p.won, p.lost]) };
}

function main(): void {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run chemistry -- _site/chemistry.json");
  const d = chemistryData(loadHistory(), Date.now());
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(d) + "\n");
  console.log(`Wrote the chemistry of ${d.pairs.length} pairs of players to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
