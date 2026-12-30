// The live page's data: matches laid out on the clock, map by map and event by event, so the page can show a match as it
// "happens". The page shows an event only once its time has come.
//
// THIS DATA IS PUBLISHED AHEAD OF TIME (scrambled with a shift cipher that only stops casual reading). It holds names, maps,
// progress and results only: no player stats or ratings.
//
// Since 2026-12-10 the maps are played fight by fight by the engine (src/engine/tick.ts), which also records what the page
// shows second by second; this file lays the maps out on the clock with a 1-minute break between them.
import { compareAttacks } from "./engine/match.js";
import { PUSH_CLOCK, pushLegs } from "./engine/push.js";
import type { Attack, MapResult, MatchResult } from "./engine/match.js";
import type { League, MapInfo } from "./engine/types.js";

export const LIVE_SHIFT = 19; // the page (site/live.js) has the same number
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function scramble(data: unknown): string {
  const b64 = Buffer.from(JSON.stringify(data), "utf8").toString("base64");
  return [...b64].map((ch) => { const k = ALPHABET.indexOf(ch); return k < 0 ? ch : ALPHABET[(k + LIVE_SHIFT) % 64]!; }).join("");
}
export function unscramble(text: string): unknown {
  const b64 = [...text.trim()].map((ch) => { const k = ALPHABET.indexOf(ch); return k < 0 ? ch : ALPHABET[(k - LIVE_SHIFT + 64) % 64]!; }).join("");
  return JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
}

export type { MapState } from "./engine/tick.js";
import type { MapState } from "./engine/tick.js";
export interface LiveEvent { t: number; x: string; st: MapState }
export interface LiveMap {
  n: number; mode: string; map: string; tb: boolean; l1: string[]; l2: string[];
  /** The hero each player of l1 / l2 plays on this map (public: signature heroes and the meta are public). */
  h1?: string[]; h2?: string[];
  s: number; e: number; w: 0 | 1 | 2; ev: LiveEvent[];
  /** The map's score: Control rounds won; Flashpoint points captured; Push metres pushed (pushScore); on attack maps, points and checkpoints taken (as Overwatch counts them), plus one
   * for the winner when those are level (winnersPoint). Only a drawn map has a level score. */
  sc: [number, number];
  /** How an attack map with level points and checkpoints was won: "t" = more time banked (same progress), "p" = more progress. */
  by?: "t" | "p";
  /** Attack maps: the time each team had left when they cleared the map, in seconds (0 = cleared in overtime), or null if
   * they didn't clear it (commissioner 2026-12-13). Left out when neither team cleared. */
  cl?: [number | null, number | null];
  /** Payload maps: each leg's length in metres (for the track and its checkpoints). Push: from the middle to a team's
   * checkpoint, then on to the end (the same both ways). */
  d?: number[];
  /** The match stats, fight by fight (rolled numbers only, never the sheet's lines): [start s, end s (seconds from the map's start), then for each player of
   * l1 and then l2: elims, assists, deaths, damage, healing, mitigated]. The page adds them up as the fights happen. */
  f?: number[][];
  /** Deaths: [team, player 0-5, died s, back s, killer, assists, walk back s (Push and Flashpoint only)] (seconds from the map's start); the page strikes the name through with a skull until they are back. */
  k?: number[][];
}
export interface LiveMatch { k: string; t1: { id: string; n: string }; t2: { id: string; n: string }; s: number; e: number; m: LiveMap[]; w: 1 | 2; label: string;
  /** Maps to win, when not 3 (the Olympics medal matches: 4). */
  ft?: number }

/** The break between maps (the live page counts it down). */
export const BREAK = 60; // commissioner 2026-12-10: 1 minute, down from 3

/** Points scored on an attack map: each point captured and each checkpoint reached counts 1. */
export function mapPoints(mode: string, info: MapInfo | undefined, a: Attack): number {
  const dist = info?.distances ?? [];
  let n = 0;
  for (let i = 0; i < a.progress.length; i++) {
    const v = a.progress[i]!, isPoint = mode === "Assault" || (mode === "Hybrid" && i === 0);
    const full = isPoint ? 3 : dist[mode === "Hybrid" ? i - 1 : i] ?? 0;
    if (isPoint ? v === 3 : full > 0 && Math.abs(v - full) < 0.01) n++; else break;
  }
  return n;
}

/** The winner of a map always finishes ahead (commissioner 2026-12-22): when both teams took the same points and checkpoints
 * and the map was won on progress or time bank, the winner's score goes up by one, as in Overwatch (2–2 becomes 3–2). */
export function winnersPoint(sc: [number, number], w: 0 | 1 | 2): [number, number] {
  return w && sc[0] === sc[1] ? (w === 1 ? [sc[0] + 1, sc[1]] : [sc[0], sc[1] + 1]) : sc;
}

/** Push: the metres each team pushed, whole unless that would hide who pushed further (then with decimals). */
export function pushScore(d: [number, number]): [number, number] {
  for (const p of [1, 10]) { const r = d.map((v) => Math.round(v * p) / p) as [number, number]; if (r[0] !== r[1] || d[0] === d[1]) return r; }
  return d;
}

/** A map's state before its first event. */
function openingState(mode: string): MapState {
  if (mode === "Control") return { r: [0, 0], cp: [0, 0], o: 0, c: "Point unlocks in 30 s" };
  if (mode === "Flashpoint") return { r: [0, 0], cp: [0, 0], o: 0, pn: 1, fp: [], c: "Point unlocks in 30 s" };
  if (mode === "Push") return { pu: { x: 0, b: [0, 0] }, o: 0, ck: { l: PUSH_CLOCK }, c: "Robot unlocks in 30 s" };
  return { a: 1, p: [0, 0], c: "Setting up" };
}

/** Applies winnersPoint to a match saved before that rule (src/locks.ts): only the score shown changes, never who won. */
export function withWinnersPoints(m: LiveMatch): LiveMatch {
  return { ...m, m: m.m.map((x) => {
    const sc = winnersPoint(x.sc, x.w);
    if (sc === x.sc) return x;
    // The map's closing line carries the score too: "... take Hollywood 1–1 on progress."
    const ev = x.ev.map((e) => ({ ...e, x: e.x.replace(/ (\d+)–\1 on (?:time bank|progress)\./, ` ${Math.max(...sc)}–${Math.min(...sc)}.`) }));
    return { ...x, sc, ev };
  }) };
}

/** Lays one played match out on the clock, from `start` (ms since 1970). The maps are played fight by fight by the engine
 * (MapResult.frames); this only places them one after another with a 1-minute break between maps. Nothing private (ratings,
 * sim stats) is copied. */
export function liveMatch(key: string, m: MatchResult, ids: [string, string], league: League, start: number, label = ""): LiveMatch {
  const maps: LiveMap[] = [];
  let t = 0, s1 = 0, s2 = 0;
  const name = (side: 1 | 2) => (side === 1 ? m.team1 : m.team2);
  const ms = (sec: number) => start + Math.round(sec) * 1000;
  for (const r of m.maps as MapResult[]) {
    if (!r.frames) throw new Error("The live page needs maps played by the fight-by-fight engine.");
    const info = league.maps.find((x) => x.name === r.map);
    const mapStart = t;
    const ev: LiveEvent[] = [{ t: ms(t), x: `Map ${r.n}${r.tiebreak ? " (tiebreak)" : ""}: ${r.mode}, ${r.map}.`, st: openingState(r.mode) }];
    const fights: number[][] = [], deaths: number[][] = [];
    for (const f of r.frames) {
      const st: MapState = { ...f.st, ...(f.st.ck?.e !== undefined ? { ck: { e: ms(mapStart + f.st.ck.e) } } : {}), ...(f.st.hu !== undefined ? { hu: ms(mapStart + f.st.hu) } : {}) };
      ev.push({ t: ms(mapStart + f.t), x: f.x, st });
      (f.k ?? []).forEach((d) => deaths.push(d.slice(0, 7)));
      if (f.s) fights.push([f.f0 ?? f.t, f.t, ...f.s[0].concat(f.s[1]).flatMap((x) => [x.elims, Math.round(x.assists * 100) / 100, x.deaths, Math.round(x.damage), Math.round(x.healing), Math.round(x.mitigated)])]);
    }
    t = mapStart + (r.dur ?? 0);
    const byRounds = r.mode === "Control" || r.mode === "Flashpoint", attacks = !byRounds && r.mode !== "Push";
    let sc: [number, number] = r.mode === "Push" ? pushScore(r.push!) : byRounds ? [(r.rounds ?? []).filter((x) => x === 1).length, (r.rounds ?? []).filter((x) => x === 2).length] : [mapPoints(r.mode, info, r.attack1!), mapPoints(r.mode, info, r.attack2!)];
    // Time bank rounds add their points to the map score (as Overwatch's scoreboard does).
    for (const xr of r.extra ?? []) { if (xr.a1) sc[0] += mapPoints(r.mode, info, xr.a1); if (xr.a2) sc[1] += mapPoints(r.mode, info, xr.a2); }
    if (r.winner === 1) s1++; else if (r.winner === 2) s2++;
    // Level points on an attack map: the same progress means it went to time banked (commissioner 2026-12-10), not "progress".
    const by = r.winner && attacks && sc[0] === sc[1] ? (r.extra?.length ? "p" : compareAttacks(r.mode, { ...r.attack1!, time: 0 }, { ...r.attack2!, time: 0 }) === 0 ? "t" : "p") : undefined;
    sc = winnersPoint(sc, r.winner);
    ev.push({ t: ms(t), x: r.winner ? `${name(r.winner)} take ${r.map} ${Math.max(...sc)}–${Math.min(...sc)}${r.mode === "Push" ? " m" : ""}. ${m.team1} ${s1}–${s2} ${m.team2}.` : `${r.map} is drawn ${sc[0]}–${sc[1]}. ${m.team1} ${s1}–${s2} ${m.team2}.`, st: ev[ev.length - 1]!.st });
    const phases = r.mode === "Assault" ? 2 : 3, cleared = (a?: Attack) => (a && mapPoints(r.mode, info, a) >= phases ? a.time : null);
    const cl: [number | null, number | null] = !attacks ? [null, null] : [cleared(r.attack1), cleared(r.attack2)];
    maps.push({ n: r.n, mode: r.mode, map: r.map, tb: r.tiebreak, l1: r.lineup1, l2: r.lineup2, ...(r.heroes1 ? { h1: r.heroes1, h2: r.heroes2 ?? [] } : {}), s: ms(mapStart), e: ms(t), w: r.winner, sc, ...(by ? { by } : {}),
      ...(cl[0] !== null || cl[1] !== null ? { cl } : {}),
      ...(r.mode === "Escort" || r.mode === "Hybrid" ? { d: (info?.distances ?? []).slice(0, r.mode === "Hybrid" ? 2 : 3) } : {}),
      ...(r.mode === "Push" ? { d: pushLegs(info) } : {}), ev, f: fights, k: deaths });
    t += BREAK;
  }
  t -= BREAK;
  return { k: key, t1: { id: ids[0], n: m.team1 }, t2: { id: ids[1], n: m.team2 }, s: start, e: ms(t), m: maps, w: m.winner, label };
}
