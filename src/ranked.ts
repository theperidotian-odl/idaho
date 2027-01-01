// Ranked (commissioner, 2026-12-29). On every match day at 5 AM Eastern (commissioner 2026-12-29; was 5 PM), each region's players queue for one hidden game of
// ranked. Only players 13 or older on the sim date play (commissioner 2026-12-29; no birthday = not played). Each game is one real map
// played by the match engine at once (commissioner 2026-12-29: real map structure, just not in real time). Teams are random (role lock: 2 tank, 2 damage, 2 support a side); players left over sit that day out, picked at
// random. A win adds a random 15-40 SR, a loss takes a random 15-40 away (each player rolls their own, so SR follows no
// performance number); a drawn map changes nothing. Everyone starts at 4500 (2500 until the commissioner raised it by 2000 on 2026-12-29). Ranked games play without the Sig Heroes bonus.
// Nothing from the games is kept or shown: no stats, no results, only each player's SR (and their SR before the last day,
// for the change arrow). The leaderboard (Stats > Ranked) lists everyone.
// A player's region comes from their nation (the Players tab's Region column); every OWL player queues in AMER until OWL
// Season 3 (Settings: current_owl_season). Resets only on the commissioner's word: raise RANKED_RESET.
// OWL teams read SR from data/ranked.json when they decide who to trial and sign (commissioner, 2026-12-29).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fightMap, MODE_ORDER } from "./engine/match.js";
import { formsForDay } from "./engine/tick.js";
import type { League, Player, Role } from "./engine/types.js";
import { makeRng, type Rng } from "./rng.js";
import { rulesAt, slotStart } from "./official.js";

export const RANKED_FILE = "data/ranked.json";
/** 4500 since 2026-12-29 (commissioner: raise the SR baseline by 2000; everyone's SR then moved up 2000, gains and losses kept). */
export const START_SR = 4500;
/** The Eastern hour the day's games are played. */
export const RANKED_HOUR = 5;
/** SR won or lost per game, a random whole number in this range. */
export const SR_STEP: [number, number] = [15, 40];
/** Raise by one to reset everyone to START_SR (only when the commissioner says so). Days already played are not replayed. */
export const RANKED_RESET = 1;
/** The first day ranked is played. The commissioner (2026-12-29 morning) asked for the first two rounds at once: Monday 12/28
 * and today, 12/29, played as soon as ranked went live (EARLY). */
export const RANKED_FROM = "2026-12-28";
export const EARLY = ["2026-12-29"];
/** Match days that are not in the current competition's dates: the OWL franchise scrims (Dec 31 - Jan 3). */
export const EXTRA_DAYS = ["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];
/** Extra rounds played at once on a day (commissioner 2026-12-29 midday: "run 30 ranked games"), as rounds "<date>.01" to
 * "<date>.NN", each with its own teams, map and form. They count like any day's round. */
export const BATCHES: Record<string, number> = { "2026-12-29": 30 };
/** OWL players queue in AMER until this OWL season. */
export const OWL_OWN_REGION_FROM = 3;
export const RANKED_REGIONS = ["AMER", "EMEA", "KR", "PAC"];

export interface RankedEntry { sr: number; prev: number }
export interface RankedFile {
  reset: number;
  /** The days played, oldest first. */
  days: string[];
  /** When the last day was played (ms). */
  at: number;
  /** True while OWL players queue in AMER. */
  owlAmer: boolean;
  /** By Players tab ID. A player with no entry has START_SR. */
  players: Record<string, RankedEntry>;
}

export function emptyRanked(): RankedFile { return { reset: RANKED_RESET, days: [], at: 0, owlAmer: true, players: {} }; }
export function loadRanked(path = RANKED_FILE): RankedFile {
  if (!existsSync(path)) return emptyRanked();
  const f = JSON.parse(readFileSync(path, "utf8")) as RankedFile;
  // A reset: everyone back to the start, the days played stay played.
  return f.reset === RANKED_RESET ? f : { ...f, reset: RANKED_RESET, players: {} };
}
export function saveRanked(f: RankedFile, path = RANKED_FILE): void { writeFileSync(path, JSON.stringify(f, null, 1) + "\n"); }

/** Nations whose region the commissioner moved (2026-12-29: Mexico is AMER, not EMEA; Cambodia is Pacific), whatever the Players tab's Region says. */
export const NATION_REGION: Record<string, string> = { Mexico: "AMER", Cambodia: "PAC" };
/** The region a player queues in: OWL players in AMER until OWL Season 3, everyone else their own region. "" = none. */
export function queueRegion(p: Pick<Player, "region" | "clubTeam" | "nation">, owlTeams: Set<string>, owlSeason: number): string {
  if (owlTeams.has(p.clubTeam) && owlSeason < OWL_OWN_REGION_FROM) return "AMER";
  const region = NATION_REGION[p.nation] ?? p.region;
  return RANKED_REGIONS.includes(region) ? region : "";
}

/** The match days whose 5 AM games are due by `now` and not played yet, oldest first. */
export function dueDays(f: RankedFile, matchDays: string[], now: number): string[] {
  const done = new Set(f.days);
  const days = [...new Set([...matchDays, ...EXTRA_DAYS])].filter((d) => d >= RANKED_FROM && (slotStart(d, RANKED_HOUR) <= now || (EARLY.includes(d) && d <= easternDate(now))));
  const batch = Object.entries(BATCHES).filter(([d]) => d <= easternDate(now)).flatMap(([d, n]) => Array.from({ length: n }, (_, i) => `${d}.${String(i + 1).padStart(2, "0")}`));
  return [...days, ...batch].filter((d) => !done.has(d)).sort();
}

/** The Eastern calendar date of a moment, YYYY-MM-DD. */
function easternDate(ms: number): string { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms)); }

function shuffle<T>(xs: T[], rng: Rng): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
const step = (rng: Rng) => SR_STEP[0] + Math.floor(rng() * (SR_STEP[1] - SR_STEP[0] + 1));

/** Old enough for ranked: 13 or older at `sim` (ms). False with no birthday; everyone counts when there is no sim date. */
export function oldEnough(p: Pick<Player, "birthday">, sim: number | null): boolean {
  if (sim === null) return true;
  const b = p.birthday ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b)) return false;
  const now = new Date(sim).toISOString().slice(0, 10);
  const age = +now.slice(0, 4) - +b.slice(0, 4) - (now.slice(5) < b.slice(5) ? 1 : 0);
  return age >= MIN_AGE;
}
export const MIN_AGE = 13;

/** One region's games for a round: who played and what happened to their SR (+n, -n or 0 for a drawn map). Hidden: nothing else is kept. */
export function playRegion(region: string, date: string, pool: Player[], league: League, secret: string, reset = RANKED_RESET): Map<string, number> {
  const rng = makeRng(`${secret}|ranked|${reset}|${date}|${region}`);
  const by = (r: Role) => shuffle(pool.filter((p) => p.role === r), rng);
  const tanks = by("Tank"), dps = by("Damage"), sups = by("Support");
  const games = Math.min(Math.floor(tanks.length / 4), Math.floor(dps.length / 4), Math.floor(sups.length / 4));
  const lg: League = { ...league, ...rulesAt(slotStart(date.slice(0, 10), RANKED_HOUR)), noSigBonus: true };
  const maps = league.maps.filter((m) => m.inPool && MODE_ORDER.includes(m.mode));
  const forms = formsForDay(secret, date, makeRng);
  const out = new Map<string, number>();
  for (let g = 0; g < games; g++) {
    const t = tanks.slice(g * 4, g * 4 + 4), d = dps.slice(g * 4, g * 4 + 4), s = sups.slice(g * 4, g * 4 + 4);
    // Slot order Damage 1, Damage 2, Tank 1, Tank 2, Support 1, Support 2 (the slot only matters for the Sig Heroes bonus, which ranked leaves out).
    const l1 = [d[0]!, d[1]!, t[0]!, t[1]!, s[0]!, s[1]!], l2 = [d[2]!, d[3]!, t[2]!, t[3]!, s[2]!, s[3]!];
    const map = maps[Math.floor(rng() * maps.length)]!;
    const r = fightMap(map.mode, map, "Team 1", "Team 2", l1, l2, lg, makeRng(`${secret}|ranked|${reset}|${date}|${region}|${g}`), forms);
    for (const [side, team] of [[1, l1], [2, l2]] as const) for (const p of team) out.set(p.id, r.winner === 0 ? 0 : r.winner === side ? step(rng) : -step(rng));
  }
  return out;
}

/** Plays a day for every region and returns the file with the new SR. `prev` becomes each player's SR before this day. */
export function playDay(f: RankedFile, date: string, league: League, secret: string, owlTeams: Set<string>, owlSeason: number, now = slotStart(date.slice(0, 10), RANKED_HOUR), sim: number | null = null): RankedFile {
  const players: Record<string, RankedEntry> = {};
  for (const [id, e] of Object.entries(f.players)) players[id] = { sr: e.sr, prev: e.sr };
  for (const region of RANKED_REGIONS) {
    const pool = league.players.filter((p) => p.id && queueRegion(p, owlTeams, owlSeason) === region && oldEnough(p, sim));
    for (const [id, delta] of playRegion(region, date, pool, league, secret, f.reset)) {
      const was = players[id]?.sr ?? START_SR;
      players[id] = { sr: Math.max(0, was + delta), prev: was };
    }
  }
  return { reset: f.reset, days: [...f.days, date].sort(), at: now, owlAmer: owlSeason < OWL_OWN_REGION_FROM, players };
}

/** Settings tab: current_owl_season (blank = 0, before the first OWL season). */
export function owlSeasonFrom(rows: string[][]): number {
  const v = (rows.find((r) => (r[0] ?? "").trim().toLowerCase() === "current_owl_season")?.[1] ?? "").trim();
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
}
