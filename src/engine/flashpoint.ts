// Flashpoint (commissioner, 2026-12-23): five points across one big map, open one at a time; the first team to capture three
// wins, so a map can't be drawn.
//
// Overwatch rules used (2026-12-23, Overwatch wiki and Blizzard):
//  - The middle point unlocks after 30 s; each next point unlocks 40 s after a capture.
//  - Taking control of a point: 8 s with one player on it, 5.33 with two, 4 with three or more. The meter pauses while both
//    teams are on the point.
//  - The team in control goes from 0 to 100% in 70 s, contested or not and with nobody on it. At 99% overtime runs while the
//    other team contests. Each team keeps its own % on the point.
//  - After the middle, the next point is the one closer to the team that is behind (Blizzard, June 2025): they get there a few
//    seconds sooner and start taking control. If the teams are level, that is the team that lost the last point.
//  - Overtime does not lengthen respawns here.
// Fights and respawns are the same as on the other maps (tick.ts).
import type { Rng } from "../rng.js";
import type { MapInfo, Role, RoleWeights } from "./types.js";
import { between, deathTimes, fight, GATHER, type Act, type Death, type FightTeam, type Keyframe, type Line, type MapState, type Side } from "./tick.js";

const FIRST_UNLOCK = 30, NEXT_UNLOCK = 40, TO_WIN = 3;
const FILL = 100 / 70; // % a second
const TAKE = [8, 16 / 3, 4]; // seconds to take control with 1, 2 and 3+ players
/** Seconds from a team's spawn to the point being played (the commissioner asked for real data, 2026-12-23). It is the same for
 * both teams and every point: Blizzard's level designers made the run-backs equal (esports.gg interview, August 2023).
 *  - Aatlis: 10-11 s on slow heroes (coach Spilo, overwatchcentral.gg, August 2025).
 *  - New Junk City: ESTIMATE. Players read 124-125 m on screen (Blizzard forums topics 909722 and 971789): 22.7 s at 5.5 m/s,
 *    about 2.6 s less with the spawn door's speed boost, and "slightly" less again since the July 2025 rework.
 *  - Suravasa: ESTIMATE, no figure found; the same as New Junk City, the other large map. */
const WALKS: Record<string, number> = { Aatlis: 11, "New Junk City": 19, Suravasa: 19 };
/** How much sooner the team that is behind reaches the next point, in seconds. ESTIMATE: Blizzard says the point is closer to
 * their spawn but gives no figure. */
const HEAD_START: [number, number] = [3, 6];

export interface FlashpointPlay { winner: Side; points: Side[]; frames: Keyframe[]; end: number }

export function playFlashpoint(info: MapInfo, names: [string, string], t1: FightTeam, t2: FightTeam, weights: Record<Role, RoleWeights>, rng: Rng): FlashpointPlay {
  const frames: Keyframe[] = [], points: Side[] = [], won: [number, number] = [0, 0];
  const walk = WALKS[info.name] ?? 15;
  const onAt: number[][] = [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]];
  let t = 0, cp: [number, number] = [0, 0], owner: Side | 0 = 0, q: [Side, number] | null = null, ot = false;
  let status = "", acts: [Act, Act] = ["", ""], pend: { s: [Line[], Line[]]; f0: number; k: Death[] } | null = null;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const snap = (text = "") => {
    const st: MapState = { r: [won[0], won[1]], cp: [r1(cp[0]), r1(cp[1])], o: owner, pn: Math.min(5, points.length + 1), fp: points.slice(), c: status, w: [acts[0], acts[1]] };
    if (q) st.q = [q[0], r1(q[1])];
    if (ot) st.ot = true;
    frames.push({ t, x: text, st, ...(pend ? pend : {}) }); pend = null;
  };
  const set = (s: Side, own: Act, foe: Act) => { acts = s === 1 ? [own, foe] : [foe, own]; };
  /** One second of the holders' fill. Contested, it stops at 99% and overtime starts. */
  const fill = (contested: boolean) => {
    if (!owner) return;
    cp[owner - 1] = Math.min(contested ? 99 : 100, cp[owner - 1]! + FILL);
    if (contested && !ot && cp[owner - 1]! >= 99) { ot = true; status = "Overtime"; snap("Overtime."); }
  };
  /** One second of `s` alone on the point, taking control; true once it is theirs. */
  const take = (s: Side, contestedFill: boolean): boolean => {
    const n = Math.min(3, onAt[s - 1]!.filter((v) => v <= t).length);
    if (!q || q[0] !== s) q = [s, 0];
    t++; fill(contestedFill);
    if (n > 0) q[1] = Math.min(100, q[1] + 100 / TAKE[n - 1]!);
    if (q[1] < 100 - 1e-9) { snap(); return false; }
    q = null; owner = s; ot = false; status = `${names[s - 1]} hold the point`;
    return true;
  };

  while (Math.max(...won) < TO_WIN) {
    const n = points.length + 1, wait = n === 1 ? FIRST_UNLOCK : NEXT_UNLOCK;
    cp = [0, 0]; owner = 0; q = null; ot = false; acts = ["", ""]; status = `Point unlocks in ${wait} s`;
    snap(n > 1 ? `Point ${n} is next.` : "");
    t += wait; status = "Point unlocked"; snap();
    if (n === 1) t += Math.round(between(rng, 4, 10));
    else {
      const early: Side = won[0] < won[1] ? 1 : won[1] < won[0] ? 2 : ((3 - points[points.length - 1]!) as Side);
      set(early, "K", ""); status = `${names[early - 1]} there first`;
      for (let i = Math.round(between(rng, HEAD_START[0], HEAD_START[1])); i > 0; i--) {
        if ((owner as Side | 0) !== 0) { t++; fill(false); } else if (take(early, false)) { set(early, "H", ""); snap(`${names[early - 1]} take control of point ${n}.`); }
      }
    }
    for (;;) {
      // A fight on the point: the holders keep filling, and a half-finished takeover waits.
      status = ot ? "Overtime" : "Contested"; acts = ["F", "F"]; snap();
      const f0 = t;
      for (let i = Math.round(between(rng, 8, 14)); i > 0; i--) { t++; fill(true); }
      const gone = (s: Side) => onAt[s - 1]!.map((v) => v > f0);
      const f = fight(t1, t2, weights, rng, [gone(1), gone(2)]), w = f.winner, l = (3 - w) as Side;
      const k = deathTimes(f.lines, f0, t, false, rng, f.kills);
      k.forEach((d) => { if (d.length === 6) (d as number[]).push(walk); onAt[d[0] - 1]![d[1]] = Math.max(onAt[d[0] - 1]![d[1]]!, d[3] + walk); });
      pend = { s: f.lines, f0, k };
      const kw = f.elims[w - 1]!, line = `${names[w - 1]} win the fight (${kw} elim${kw === 1 ? "" : "s"} to ${f.elims[l - 1]!}).`;
      if ((owner as Side | 0) === w) {
        q = null; ot = false; set(w, "H", "R"); status = `${names[w - 1]} hold the point`; snap(line);
      } else {
        if (q && q[0] !== w) q = null;
        set(w, "K", "R"); status = ot ? "Overtime" : `${names[w - 1]} taking control`; q = q ?? [w, 0]; snap(line);
        while (!take(w, true)) { /* a second at a time */ }
        set(w, "H", "R"); snap(`${names[w - 1]} take control of point ${n}.`);
      }
      // The holders fill until the losers are back.
      const o = owner as Side;
      for (let i = Math.max(8, Math.ceil(Math.max(...onAt[l - 1]!) - t) + Math.round(between(rng, GATHER[0], GATHER[1]))); i > 0 && cp[o - 1]! < 100; i--) { t++; fill(false); }
      if (cp[o - 1]! >= 100) {
        points.push(o); won[o - 1]!++; acts = ["", ""]; status = "Point captured";
        snap(`${names[o - 1]} capture point ${n} (${won[0]}–${won[1]}).`);
        break;
      }
    }
  }
  return { winner: won[0] > won[1] ? 1 : 2, points, frames, end: t };
}
