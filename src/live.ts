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
  /** The part of the map being played: a point (got = % captured) or a payload leg (got = metres, full = leg length). The page
   * moves the bars smoothly from one event's state to the next, so progress shows as it happens. */
  g?: { n: string; full: number; got: number };
  /** Control: this round's capture % for each team. */
  cp?: [number, number];
  /** Attack modes: the attack clock. Running: `e` = the moment (ms) it reaches 0:00. Stopped: `l` = seconds left on it. */
  ck?: { e?: number; l?: number };
}
export interface LiveEvent { t: number; x: string; st: MapState }
export interface LiveMap {
  n: number; mode: string; map: string; tb: boolean; l1: string[]; l2: string[];
  s: number; e: number; w: 0 | 1 | 2; ev: LiveEvent[];
  /** The map's score: Control rounds won; on attack maps, points and checkpoints taken (as Overwatch counts them). */
  sc: [number, number];
  /** Payload maps: each leg's length in metres (for the track and its checkpoints). */
  d?: number[];
}
export interface LiveMatch { k: string; t1: { id: string; n: string }; t2: { id: string; n: string }; s: number; e: number; m: LiveMap[]; w: 1 | 2; label: string }

const between = (rng: Rng, lo: number, hi: number) => lo + rng() * (hi - lo);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
const SWAP = 60, BREAK = 300, ROUND_GAP = 45;

/** One attack's events, starting at `t0` (seconds from the match start). Returns the events and the time it ends.
 * Events with empty text only move the progress display (the feed skips them). */
function attackEvents(mode: string, info: MapInfo | undefined, team: string, a: Attack, t0: number, rng: Rng, st: (frac: number, c: string, g?: MapState["g"]) => MapState): { ev: LiveEvent[]; end: number; frac: number } {
  const ev: LiveEvent[] = [];
  let t = t0, frac = 0;
  const dist = info?.distances ?? [];
  const [vlo, vhi] = info?.speeds ?? [1.5, 2];
  // How long a payload leg takes: the distance at the map's speed, slowed by fighting (about 2.5-3.5 times the pure push).
  const legTime = (d: number) => (d / between(rng, vlo, vhi)) * between(rng, 2.5, 3.5);
  const segs = mode === "Assault" ? 2 : 3;
  const low = (n: string) => n.replace(/^The /, "the ").replace(/^Leg /, "leg ");
  // The attack clock: each phase (a point or a leg) runs on its own clock end. A failed phase ends when its clock runs out; a
  // phase that is taken leaves some time on the clock, and time is added for the next phase (so the clock jumps up at a
  // checkpoint); the last phase taken leaves the banked time.
  const phaseOf: number[] = [], clockEnd: number[] = [], stopAt: (number | undefined)[] = [];
  let phase = 0;
  const add = (x: string, c: string, g?: MapState["g"]) => { ev.push({ t: Math.round(t), x, st: st(frac, c, g) }); phaseOf.push(phase); stopAt.push(undefined); };
  add(`${team} attack.`, "Attacking");
  let stopped = false;
  a.progress.forEach((v, i) => {
    if (stopped) return; // after a failed phase the attack is over (the engine records 0 for the rest)
    phase = i;
    const isPoint = mode === "Assault" || (mode === "Hybrid" && i === 0);
    const full = isPoint ? 3 : dist[mode === "Hybrid" ? i - 1 : i] ?? 0;
    const done = isPoint ? v === 3 : Math.abs(v - full) < 0.01;
    const part = full > 0 ? v / full : 0;
    const before = frac;
    if (isPoint) {
      const name = mode === "Hybrid" ? "The point" : i === 0 ? "Point A" : "Point B";
      // Fighting for the point first (no progress), then the capture; a failed capture stalls and the clock runs out.
      const total = done ? between(rng, 120, 240) : 240 + between(rng, 0, 45);
      const fight = total * between(rng, 0.25, 0.45);
      t += fight;
      add("", `Fighting for ${low(name)}`, { n: name, full: 0, got: 0 });
      frac = before + part / segs;
      if (done) {
        t += total - fight;
        clockEnd[i] = t + (i === a.progress.length - 1 || a.progress[i + 1] === undefined ? a.time : between(rng, 15, 75));
        add(`${team} capture ${low(name)}.`, mode === "Assault" ? (i === 0 ? "Point A taken" : "Both points taken") : "Payload unlocked", { n: name, full: 0, got: 100 });
      } else {
        const capture = (total - fight) * between(rng, 0.5, 0.75);
        t += capture;
        add("", `Held at ${low(name)}`, { n: name, full: 0, got: Math.round(part * 100) });
        t += total - fight - capture;
        stopped = true;
        clockEnd[i] = t;
        add(`${team} are held at ${low(name)} (${Math.round(part * 100)}% captured).`, `Held at ${low(name)}`, { n: name, full: 0, got: Math.round(part * 100) });
      }
    } else {
      const leg = mode === "Hybrid" ? i : i + 1, name = `Leg ${leg}`;
      // Pushing: the payload moves at the map's speed between fights; a stopped push stalls, then the clock runs out
      // (about 4-5.5 minutes on the first leg, 2-4 on later ones, as time is added at checkpoints).
      const first = mode === "Escort" ? i === 0 : i === 1;
      const push = legTime(done ? full : v);
      add("", `Pushing ${low(name)}`, { n: name, full, got: 0 });
      t += push; frac = before + part / segs;
      if (done) {
        clockEnd[i] = t + (frac > 0.999 ? a.time : between(rng, 10, 60));
        add(frac > 0.999 ? `${team} deliver the payload.` : `${team} reach checkpoint ${leg}.`, frac > 0.999 ? "Payload delivered" : `Checkpoint ${leg}`, { n: name, full, got: full });
      } else {
        add("", `Stopped in ${low(name)}`, { n: name, full, got: v });
        t += Math.max(between(rng, 30, 90), (first ? between(rng, 240, 330) : between(rng, 120, 240)) - push);
        stopped = true;
        clockEnd[i] = t;
        add(`${team} are stopped ${v.toFixed(1)} m into leg ${leg}.`, `Stopped in ${low(name)}`, { n: name, full, got: v });
      }
    }
  });
  if (a.time > 0) add(`${team} finish with ${mmss(a.time)} banked.`, "Complete");
  // Fill in the clock. The event that ends a phase shows the clock as it stands then: stopped at the banked time (or 0:00)
  // when the attack is over, otherwise the next phase's clock is already running.
  const last = phaseOf.length ? Math.max(...phaseOf) : 0;
  const lastOfPhase = (k: number) => k === ev.length - 1 || phaseOf[k + 1] !== phaseOf[k];
  ev.forEach((e, k) => {
    const ph = phaseOf[k]!;
    const ended = ph === last && clockEnd[ph] !== undefined && e.t >= (stopped ? clockEnd[ph]! : clockEnd[ph]! - a.time) - 0.5;
    if (ended) e.st.ck = { l: stopped ? 0 : Math.round(a.time) };
    else if (lastOfPhase(k) && clockEnd[ph + 1] !== undefined) e.st.ck = { e: Math.round(clockEnd[ph + 1]!) }; // checkpoint: time added
    else e.st.ck = { e: Math.round(clockEnd[ph] ?? e.t) };
  });
  return { ev, end: t, frac };
}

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
        // A round with overtime lasts about 3-7 minutes: the point unlocks, both teams build capture %, the winner reaches 100.
        const len = between(rng, 200, 420), lose = Math.round(between(rng, 35, 99));
        const mid: [number, number] = [0, 0], fin: [number, number] = [0, 0];
        mid[w - 1] = Math.round(between(rng, 30, 80)); mid[2 - w] = Math.round(lose * between(rng, 0.3, 0.9));
        fin[w - 1] = 100; fin[2 - w] = lose;
        ev.push({ t: Math.round(t), x: i ? `Round ${i + 1} begins.` : "", st: { r: [won[0], won[1]], cp: [0, 0] } });
        t += 30; // the point unlocks
        ev.push({ t: Math.round(t), x: "", st: { r: [won[0], won[1]], cp: [0, 0] } });
        t += (len - 30) * between(rng, 0.45, 0.65);
        ev.push({ t: Math.round(t), x: "", st: { r: [won[0], won[1]], cp: mid } });
        t = Math.max(t + 20, ev[ev.length - 2]!.t + len);
        won[w - 1] = won[w - 1]! + 1;
        ev.push({ t: Math.round(t), x: `${name(w)} win round ${i + 1} (${fin[0]}%–${fin[1]}%).`, st: { r: [won[0], won[1]], cp: fin } });
        t += ROUND_GAP;
      });
      t -= ROUND_GAP;
    } else {
      const p: [number, number] = [0, 0];
      const one = attackEvents(r.mode, info, m.team1, r.attack1!, t, rng, (f, c, g) => ({ a: 1, p: [f, p[1]], c, ...(g ? { g } : {}) }));
      ev.push(...one.ev); p[0] = one.frac; t = one.end + SWAP;
      const two = attackEvents(r.mode, info, m.team2, r.attack2!, t, rng, (f, c, g) => ({ a: 2, p: [p[0], f], c, ...(g ? { g } : {}) }));
      ev.push(...two.ev); p[1] = two.frac; t = two.end;
    }
    const sc: [number, number] = r.mode === "Control" ? [(r.rounds ?? []).filter((x) => x === 1).length, (r.rounds ?? []).filter((x) => x === 2).length] : [mapPoints(r.mode, info, r.attack1!), mapPoints(r.mode, info, r.attack2!)];
    if (r.winner === 1) s1++; else if (r.winner === 2) s2++;
    ev.push({ t: Math.round(t), x: r.winner ? `${name(r.winner)} take ${r.map} ${Math.max(...sc)}–${Math.min(...sc)}${sc[0] === sc[1] ? " on progress" : ""}. ${m.team1} ${s1}–${s2} ${m.team2}.` : `${r.map} is drawn ${sc[0]}–${sc[1]}. ${m.team1} ${s1}–${s2} ${m.team2}.`, st: ev[ev.length - 1]!.st });
    maps.push({ n: r.n, mode: r.mode, map: r.map, tb: r.tiebreak, l1: r.lineup1, l2: r.lineup2, s: start + mapStart * 1000, e: start + Math.round(t) * 1000, w: r.winner, sc,
      ...(r.mode === "Escort" || r.mode === "Hybrid" ? { d: (info?.distances ?? []).slice(0, r.mode === "Hybrid" ? 2 : 3) } : {}),
      ev: ev.map((e) => ({ ...e, t: start + e.t * 1000, st: e.st.ck?.e !== undefined ? { ...e.st, ck: { e: start + e.st.ck.e * 1000 } } : e.st })) });
    t += BREAK;
  }
  t -= BREAK;
  return { k: key, t1: { id: ids[0], n: m.team1 }, t2: { id: ids[1], n: m.team2 }, s: start, e: start + Math.round(t) * 1000, m: maps, w: m.winner, label };
}
