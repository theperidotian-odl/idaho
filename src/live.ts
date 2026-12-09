// The live page's data: matches laid out on the clock, map by map and event by event, so the page can show a match as it
// "happens". The page shows an event only once its time has come.
//
// THIS DATA IS PUBLISHED AHEAD OF TIME (scrambled with a shift cipher that only stops casual reading). It holds names, maps,
// progress and results only: no player stats or ratings.
//
// Timing aims for real Overwatch lengths: Control rounds of about 3-7 minutes; Assault points of about 2-4 minutes; payload legs
// at the map's own speed (Maps tab Min/Max speed) slowed by fighting; a minute to swap sides; five minutes between maps.
import type { Attack, MapResult, MatchResult } from "./engine/match.js";
import type { League, MapInfo } from "./engine/types.js";
import type { Rng } from "./rng.js";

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

/** The state of the map after an event, for the page's progress display. */
export interface MapState {
  /** Control: rounds won so far. */
  r?: [number, number];
  /** Attack modes: who is attacking (1/2), how far each team got (0-1 of the map), and the checkpoint text. */
  a?: 1 | 2; p?: [number, number]; c?: string;
}
export interface LiveEvent { t: number; x: string; st: MapState }
export interface LiveMap {
  n: number; mode: string; map: string; tb: boolean; l1: string[]; l2: string[];
  s: number; e: number; w: 0 | 1 | 2; ev: LiveEvent[];
}
export interface LiveMatch { k: string; t1: { id: string; n: string }; t2: { id: string; n: string }; s: number; e: number; m: LiveMap[]; w: 1 | 2; label: string }

const between = (rng: Rng, lo: number, hi: number) => lo + rng() * (hi - lo);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
const SWAP = 60, BREAK = 300, ROUND_GAP = 45;

/** One attack's events, starting at `t0` (seconds from the match start). Returns the events and the time it ends. */
function attackEvents(mode: string, info: MapInfo | undefined, side: 1 | 2, team: string, a: Attack, t0: number, rng: Rng, other: number, st: (frac: number, c: string) => MapState): { ev: LiveEvent[]; end: number; frac: number } {
  const ev: LiveEvent[] = [];
  let t = t0, frac = 0;
  const dist = info?.distances ?? [];
  const [vlo, vhi] = info?.speeds ?? [1.5, 2];
  // How long a payload leg takes: the distance at the map's speed, slowed by fighting (about 2.5-3.5 times the pure push).
  const legTime = (d: number) => (d / between(rng, vlo, vhi)) * between(rng, 2.5, 3.5);
  const pointTime = () => between(rng, 120, 240);
  const segs = mode === "Assault" ? 2 : mode === "Hybrid" ? 3 : 3;
  const add = (x: string, c: string) => ev.push({ t: Math.round(t), x, st: st(frac, c) });
  add(`${team} attack.`, "Attacking");
  a.progress.forEach((v, i) => {
    const isPoint = mode === "Assault" || (mode === "Hybrid" && i === 0);
    const full = isPoint ? 3 : dist[mode === "Hybrid" ? i - 1 : i] ?? 0;
    const done = isPoint ? v === 3 : Math.abs(v - full) < 0.01;
    const part = full > 0 ? v / full : 0;
    if (isPoint) {
      t += done ? pointTime() : 240 + between(rng, 0, 45); // a failed capture runs the clock out (plus overtime)
      frac += part / segs;
      const name = mode === "Hybrid" ? "the point" : i === 0 ? "point A" : "point B";
      add(done ? `${team} capture ${name}.` : `${team} are held at ${name} (${Math.round(part * 100)}% captured).`, done ? (mode === "Assault" ? (i === 0 ? "Point A taken" : "Both points taken") : "Payload unlocked") : `Held at ${name}`);
    } else {
      // A stopped push still runs the clock out: about 4-5.5 minutes on the first leg, 2-4 on later ones (time added at checkpoints).
      const first = mode === "Escort" ? i === 0 : i === 1;
      t += done ? legTime(full) : Math.max(legTime(v) + between(rng, 30, 90), first ? between(rng, 240, 330) : between(rng, 120, 240));
      frac += part / segs;
      const cp = mode === "Hybrid" ? i : i + 1;
      add(done ? (frac > 0.999 ? `${team} deliver the payload.` : `${team} reach checkpoint ${cp}.`) : `${team} are stopped ${v.toFixed(1)} m into leg ${cp}.`,
        done ? (frac > 0.999 ? "Payload delivered" : `Checkpoint ${cp}`) : `Stopped in leg ${cp}`);
    }
  });
  if (a.time > 0) add(`${team} finish with ${mmss(a.time)} banked.`, "Complete");
  void other; void side;
  return { ev, end: t, frac };
}

/** Lays one played match out on the clock, from `start` (ms since 1970). `rng` only sets the timing; results come from `m`. */
export function liveMatch(key: string, m: MatchResult, ids: [string, string], league: League, start: number, rng: Rng, label = ""): LiveMatch {
  const maps: LiveMap[] = [];
  let t = 0, s1 = 0, s2 = 0;
  const name = (side: 1 | 2) => (side === 1 ? m.team1 : m.team2);
  for (const r of m.maps as MapResult[]) {
    const info = league.maps.find((x) => x.name === r.map);
    const mapStart = t, ev: LiveEvent[] = [];
    ev.push({ t: Math.round(t), x: `Map ${r.n}${r.tiebreak ? " (tiebreak)" : ""}: ${r.mode}, ${r.map}.`, st: r.mode === "Control" ? { r: [0, 0] } : { a: 1, p: [0, 0], c: "Setting up" } });
    if (r.mode === "Control") {
      const won: [number, number] = [0, 0];
      (r.rounds ?? []).forEach((w, i) => {
        t += between(rng, 200, 420); // a round with overtime: about 3-7 minutes
        won[w - 1] = won[w - 1]! + 1;
        ev.push({ t: Math.round(t), x: `${name(w)} win round ${i + 1}.`, st: { r: [won[0], won[1]] } });
        t += ROUND_GAP;
      });
      t -= ROUND_GAP;
    } else {
      const p: [number, number] = [0, 0];
      const one = attackEvents(r.mode, info, 1, m.team1, r.attack1!, t, rng, 0, (f, c) => ({ a: 1, p: [f, p[1]], c }));
      ev.push(...one.ev); p[0] = one.frac; t = one.end + SWAP;
      const two = attackEvents(r.mode, info, 2, m.team2, r.attack2!, t, rng, p[0], (f, c) => ({ a: 2, p: [p[0], f], c }));
      ev.push(...two.ev); p[1] = two.frac; t = two.end;
    }
    if (r.winner === 1) s1++; else if (r.winner === 2) s2++;
    ev.push({ t: Math.round(t), x: r.winner ? `${name(r.winner)} take ${r.map}. ${m.team1} ${s1}–${s2} ${m.team2}.` : `${r.map} is drawn. ${m.team1} ${s1}–${s2} ${m.team2}.`, st: ev[ev.length - 1]!.st });
    maps.push({ n: r.n, mode: r.mode, map: r.map, tb: r.tiebreak, l1: r.lineup1, l2: r.lineup2, s: start + mapStart * 1000, e: start + Math.round(t) * 1000, w: r.winner,
      ev: ev.map((e) => ({ ...e, t: start + e.t * 1000 })) });
    t += BREAK;
  }
  t -= BREAK;
  return { k: key, t1: { id: ids[0], n: m.team1 }, t2: { id: ids[1], n: m.team2 }, s: start, e: start + Math.round(t) * 1000, m: maps, w: m.winner, label };
}
