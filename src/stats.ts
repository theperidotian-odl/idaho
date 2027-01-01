// The Stats page's data (commissioner, 2026-12-09): each player's ROLLED match stats from simulated matches, match by match.
// Only finished matches, and never the Command Center's own lines (medians, maxes, ratings, roll ranges).
// data/stats.json holds the matches that started before the live page's data does; the page adds the newer finished ones
// from data/live.dat itself, so the two never overlap. Exhibition stats count from STATS_FROM until EXHIBITIONS_END; after
// that they are wiped (left out) and only official matches will count.
// Run: npm run stats -- <output path>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } from "./sheet/api.js";
import { loadLeague } from "./engine/data.js";
import type { League } from "./engine/types.js";
import type { LiveMatch } from "./live.js";
import { EXH_STATS_END, HOUR, LIVE_BACK, STATS_FROM, contendersField, hourMatches, type FieldTeam } from "./livetest.js";
import { teamsFromSheet } from "./teams.js";
import { officialFromSheet } from "./official.js";
import { matchRatings } from "./rating.js";

const ROLE = ["Damage", "Damage", "Tank", "Tank", "Support", "Support"];
/** One player's line from one match: [start ms, team, opponent, maps played, minutes, E, A, D, damage, healing, mitigated, won 1/0,
 * map ratings in map order (site/rating.js; 1.00 = an average map for the role), competition ("Contenders Season 0"),
 * match key ("CON-AMER-F": the match page is live.html?match=AMER-F)]. */
export type Rec = [number, string, string, number, number, number, number, number, number, number, number, number, number[], string, string];
export interface StatsPlayer { n: string; role: string; r: Rec[] }
/** Every finished map, for the live page's head-to-head: [map end ms, team 1, team 2, mode, map, winner 0/1/2]. */
export type MapRec = [number, string, string, string, string, number];
export interface StatsData { v: 1; built: number; until: number; label: string; players: StatsPlayer[]; maps: MapRec[] }

/** The competition a match belongs to: the first part of its label ("Contenders Season 0 · AMER · Group A"). */
export const competitionOf = (m: Pick<LiveMatch, "label">): string => m.label.split(" · ")[0]!;

/** Each player's totals in one finished match (the same sums the live scoreboard shows at the end). */
export function recordsOf(m: LiveMatch, byName: Map<string, StatsPlayer>): void {
  const ids = [m.t1.id, m.t2.id], rated = matchRatings(m);
  const acc = new Map<string, { team: number; role: string; maps: number; min: number; v: number[] }>();
  for (const x of m.m) {
    const min = (x.e - x.s) / 60000;
    [x.l1, x.l2].forEach((names, s) => names.forEach((n, i) => {
      const k = `${s}|${n}`;
      const a = acc.get(k) ?? { team: s, role: ROLE[i]!, maps: 0, min: 0, v: [0, 0, 0, 0, 0, 0] };
      a.maps += 1; a.min += min;
      for (const f of x.f ?? []) for (let j = 0; j < 6; j++) a.v[j]! += f[2 + (s * 6 + i) * 6 + j]!;
      acc.set(k, a);
    }));
  }
  for (const [k, a] of acc) {
    const n = k.slice(k.indexOf("|") + 1), team = ids[a.team]!;
    const key = `${team}|${n}`;
    const p = byName.get(key) ?? { n, role: a.role, r: [] };
    p.r.push([m.s, team, ids[1 - a.team]!, a.maps, Math.round(a.min * 10) / 10, ...a.v.map((v) => Math.round(v)), m.w === a.team + 1 ? 1 : 0, rated[a.team as 0 | 1].get(n) ?? [], competitionOf(m), m.k] as Rec);
    byName.set(key, p);
  }
}

/** The exhibitions from STATS_FROM up to (not including) the live data's first hour, all finished by then. */
export function statsData(league: League, secret: string, field: FieldTeam[], now: number, official: LiveMatch[] = []): StatsData {
  const until = Math.floor(now / HOUR) * HOUR - LIVE_BACK * HOUR, exUntil = Math.min(until, EXH_STATS_END);
  const byName = new Map<string, StatsPlayer>(), maps: MapRec[] = [];
  if (now < EXH_STATS_END) for (let s = STATS_FROM; s < exUntil; s += HOUR) for (const m of hourMatches(league, secret, s, field)) {
    recordsOf(m, byName);
    for (const x of m.m) maps.push([x.e, m.t1.id, m.t2.id, x.mode, x.map, x.w]);
  }
  // Official matches (Contenders from 2026-12-18) that started before the live data's first hour (all finished by then).
  for (const m of official) {
    if (m.s >= until || m.e > now) continue;
    recordsOf(m, byName);
    for (const x of m.m) maps.push([x.e, m.t1.id, m.t2.id, x.mode, x.map, x.w]);
  }
  const players = [...byName.values()];
  return { v: 1, built: now, until: Math.max(until, STATS_FROM), label: now < EXH_STATS_END ? "Exhibitions" : "Official", players, maps };
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run stats -- _site/data/stats.json");
  const key = parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), key);
  const league = await loadLeague(sheet);
  const field = contendersField((await teamsFromSheet(sheet)).teams, league);
  const secret = createHash("sha256").update(key.private_key).digest("hex");
  const { played } = await officialFromSheet(sheet, league, secret);
  const data = statsData(league, secret, field, Date.now(), played.map((p) => p.live));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ ...data, built: undefined }) + "\n"); // no build time in the file: unchanged data stays the same bytes (window.Fresh)
  console.log(`Wrote stats for ${data.players.length} players (${data.players.reduce((s, p) => s + p.r.length, 0)} match lines) to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
