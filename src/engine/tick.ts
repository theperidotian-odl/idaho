// The fight-by-fight engine (commissioner, 2026-12-10). A map is played second by second. About every 40 seconds the two
// teams fight; each fight is decided by the players' own stat lines (the Players tab's per-map Median and Max lines),
// scored with the commissioner's role weights (the same formula as "Real"). Winning a fight moves the objective at real
// Overwatch rates; losing it means regrouping while the objective rolls back. Points, distances, rounds and banked time
// all come out of the fights and the clock. Everything is drawn from the seeded rng, so a map can be replayed exactly.
//
// Overwatch rules used (Overwatch wiki, 2026-12-10): attack clock 4:00; Escort checkpoints add 2:30 then 1:30; Assault point
// A adds 3:00; Hybrid's point adds 2:30 and its checkpoint 1:30; the payload rolls back at 0.3 m/s after 10 s with no
// attacker near it, never past a checkpoint; a point's capture falls back to its last third; Control points unlock after
// 30 s and the team holding the point gains 1% every 1.2 s; overtime while attackers are still on the objective at 0:00.
import type { Rng } from "../rng.js";
import type { MapInfo, Player, Role, RoleWeights } from "./types.js";
import { SUB_ROLES } from "./types.js";
import { scalePlayer, sigFactor } from "./ratings.js";

export type Side = 1 | 2;
export interface Line { elims: number; assists: number; deaths: number; damage: number; healing: number; mitigated: number }
const KEYS = ["elims", "assists", "deaths", "damage", "healing", "mitigated"] as const;

/** What the live page shows at a moment of the map. */
export interface MapState {
  /** Control: rounds won, this round's % for each team, and who holds the point (0 = nobody). */
  r?: [number, number]; cp?: [number, number]; o?: 0 | 1 | 2;
  /** Control: a team taking the point and how far through the capture they are (0-100). */
  q?: [Side, number];
  /** Attack modes: who is attacking, how far each team got (0-1 of the map), the status text, the part of the map being
   * played (a point: got = % captured; a payload leg: got = metres of `full`), the clock, and overtime. */
  a?: 1 | 2; p?: [number, number]; c?: string; g?: { n: string; full: number; got: number };
  /** The attack clock: `e` = the moment (seconds from the map start; the live data turns it into ms) it reaches 0:00, or `l` = seconds left when stopped. */
  ck?: { e?: number; l?: number }; ot?: boolean;
  /** Time bank rounds (both teams cleared the map): the extra round's number and the team that attacks first in it. */
  xr?: number; xf?: Side;
  /** While the payload waits (after a capture, at a checkpoint, at a door): when it can move again (seconds from the map
   * start; the live data turns it into ms). */
  hu?: number;
  /** Push: where the robot is (metres from the middle, above 0 = on Team 2's side, where Team 1 pushes) and how far each
   * team's barricade has been pushed; `o` is the team controlling the robot. */
  pu?: { x: number; b: [number, number] };
  /** Flashpoint: the number of the point being played (1-5) and who captured each point before it; `r` counts captures and
   * `cp`, `o` and `q` work as on Control. */
  pn?: number; fp?: Side[];
  /** What each team is doing (Team 1, Team 2): P pushing, K capturing a point, H holding a point, F fighting, C contesting
   * (standing on the objective so it can't move), R regrouping; "" nothing to show (walking in, setting up, map over). */
  w?: [Act, Act];
}
export type Act = "P" | "K" | "H" | "F" | "C" | "R" | "";
/** `s`: each player's numbers from the fight that ends at this frame (team 1's six, then team 2's), and `f0` when that fight
 * began; the live page builds the match stats from them. */
export interface Keyframe { t: number; x: string; st: MapState; s?: [Line[], Line[]]; f0?: number; k?: Death[] }
/** One death in a fight: team, player (0-5 in line-up order), when they died and when they are back (seconds from the map start),
 * then (when known) the killer (0-5 in the other team's line-up) and how many of the other team assisted. Push, Flashpoint and Assault
 * point B (League.partialCaps) add the walk back in seconds, which depends on the map and the objective (everywhere else it is WALK). */
export type Death = [Side, number, number, number] | [Side, number, number, number, number, number] | [Side, number, number, number, number, number, number];
/** Who killed whom in one fight: the victim's side and index, the killer's index (other side) and the assist count. */
export type Kill = [Side, number, number, number];
/** Respawn (Overwatch 2, Season 12 on): 12 s, 14 s in overtime; a player who dies while a teammate's wave is pending joins it
 * if at least 6 s are left, so their wait is 6 to 12 s. */
export const RESPAWN = 12, RESPAWN_OT = 14, WAVE_MIN = 6;
/** When each of a fight's dead died (spread over the fight) and when they respawn, waves included. `extra`: seconds added to
 * each team's respawns (Push's forward spawn). */
export function deathTimes(lines: [Line[], Line[]], f0: number, f1: number, ot: boolean, rng: Rng, kills: Kill[] = [], extra: [number, number] = [0, 0]): Death[] {
  const out: Death[] = [];
  ([1, 2] as Side[]).forEach((side) => {
    const wait = (ot ? RESPAWN_OT : RESPAWN) + extra[side - 1]!;
    const ds = lines[side - 1]!.flatMap((x, i) => (x.deaths > 0 ? [[i, f0 + rng() * Math.max(1, f1 - f0)] as [number, number]] : [])).sort((a, b) => a[1] - b[1]);
    let wave = -Infinity;
    for (const [i, at] of ds) {
      const back = wave - at >= WAVE_MIN ? wave : at + wait;
      wave = back;
      const kl = kills.find((k) => k[0] === side && k[1] === i);
      out.push(kl ? [side, i, Math.round(at), Math.round(back), kl[2], kl[3]] : [side, i, Math.round(at), Math.round(back)]);
    }
  });
  // Nobody gets a kill after they died (spectator report, 2026-12-10): death times are spread at random, so a final blow
  // can land on someone already dead. Hand it to the credited teammate alive longest, else any teammate still alive then.
  // No random draws, so results don't change.
  const diedAt = (sd: Side, p: number) => { const d = out.find((x) => x[0] === sd && x[1] === p); return d ? d[2] : Infinity; };
  for (const d of out) {
    if (d.length < 6) continue;
    const ks = (3 - d[0]) as Side, at = d[2];
    if (diedAt(ks, d[4]!) > at) continue;
    const alive = lines[ks - 1]!.map((_, p) => p).filter((p) => diedAt(ks, p) > at);
    if (!alive.length) { d.length = 4; continue; } // the whole killing side was already down: show only who died
    alive.sort((a, b) => (lines[ks - 1]![b]!.elims - lines[ks - 1]![a]!.elims) || (diedAt(ks, b) - diedAt(ks, a)));
    d[4] = alive[0]!;
  }
  return out;
}
export interface Attack { progress: number[]; time: number }

/** How many fights a typical map has: turns a per-map stat line into a per-fight one. */
export const FIGHTS_PER_MAP = 15;
/** How tightly a player's fights gather around their median (the Beta distribution's concentration). */
export const FIGHT_SPREAD = 4;

export const between = (rng: Rng, lo: number, hi: number) => lo + rng() * (hi - lo);
function normal(rng: Rng): number { // Box-Muller
  const u = Math.max(1e-12, rng()), v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** A player's Median and Max lines (the Players tab's per-map columns). With no Median columns, the Max line stands for both. */
export interface Lines { med: Line; max: Line; /** Floor: the share of the max every fight starts from (deaths: the share kept off). */ lo: number }
export function linesOf(p: Player): Lines {
  const max: Line = { elims: p.maxElims, assists: p.maxAssists, deaths: p.maxDeaths, damage: p.maxDamage, healing: p.maxHealing, mitigated: p.maxMitigated };
  const med = p.med ?? max;
  // One game in their data (commissioner, 2026-12-10): every Median equals its Max, so the median is taken as half the max.
  const oneGame = p.med !== undefined && KEYS.some((k) => max[k] > 0) && KEYS.every((k) => med[k] === max[k]);
  return { med: oneGame ? halve(max) : med, max, lo: p.floor ?? 0 };
}
const halve = (x: Line): Line => ({ elims: x.elims / 2, assists: x.assists / 2, deaths: x.deaths / 2, damage: x.damage / 2, healing: x.healing / 2, mitigated: x.mitigated / 2 });

/** A player's form (commissioner, 2026-12-10: good days and bad days; rolled again every 30 minutes from 2027-01-01, see
 * formSlot). The same for that player through the window, while every fight on every map is still its own draw. `lift` moves the average toward the max (good day, > 0) or toward
 * zero (bad day, < 0), as a share of the room left; `spread` scales FIGHT_SPREAD (below 1 = a streaky day, above 1 = steady). */
export interface Form { lift: number; spread: number }
export const FORM_LIFT = 0.2, FORM_SPREAD = 0.5;
export const EVEN_FORM: Form = { lift: 0, spread: 1 };
/** Draws one player's form from that player-and-window's own seeded stream. */
export function dayForm(rng: Rng): Form {
  return { lift: Math.max(-1, Math.min(1, normal(rng) / 2)) * FORM_LIFT, spread: Math.exp(normal(rng) * FORM_SPREAD) };
}

/** Gamma(shape, 1) (Marsaglia and Tsang), for the Beta draw below. */
function gamma(rng: Rng, shape: number): number {
  if (shape < 1) return gamma(rng, shape + 1) * Math.pow(Math.max(1e-12, rng()), 1 / shape);
  const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number, v: number;
    do { x = normal(rng); v = 1 + c * x; } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/** One fight's number for one stat (commissioner, 2026-12-10): between 0 and the player's max, averaging out at their median.
 * Drawn from a Beta distribution on [0, max] whose mean is median/max; FIGHT_SPREAD sets how tightly fights gather around the
 * median (higher = steadier players, fewer upsets). Per fight = the per-map numbers divided by FIGHTS_PER_MAP. */
/** `lo` is the Floor (commissioner, 2026-12-11): the draw is lifted onto [lo*max, max]; for deaths (`inverse`) it is pressed
 * onto [0, (1-lo)*max] instead, so a high Floor also means fewer deaths. */
export function statDraw(med: number, max: number, rng: Rng, form: Form = EVEN_FORM, lo = 0, inverse = false): number {
  if (max <= 0) return 0;
  let m = Math.min(0.95, Math.max(0.02, med / max)); // a median equal to the max still gets a little spread
  m = form.lift >= 0 ? m + form.lift * (0.95 - m) : m + form.lift * (m - 0.02); // the day's form, still inside 0 to max
  const k = FIGHT_SPREAD * form.spread;
  const a = gamma(rng, m * k), b = gamma(rng, (1 - m) * k);
  const x = a / (a + b);
  return (max / FIGHTS_PER_MAP) * (inverse ? (1 - lo) * x : lo + (1 - lo) * x);
}

/** The commissioner's fantasy score (the "Real" formula) for one fight's numbers. */
export function fightScore(x: Line, w: RoleWeights): number {
  return x.elims * w.elims + x.assists * w.assists + x.deaths * w.deaths + x.damage / w.damage + x.healing / w.healing + x.mitigated / w.mitigated;
}

export interface FightTeam { players: Player[]; lines: Lines[]; forms: Form[]; totals: Line[] }
/** `lines`: each player's numbers from this fight (whole elims and deaths), for the match stats. */
export interface FightResult { winner: Side; elims: [number, number]; lines: [Line[], Line[]]; kills: Kill[] }

/** One fight: each player's numbers for this fight are drawn around their per-fight line, then the two teams' numbers are
 * tied together (commissioner, 2026-12-09): a team's elims and the other team's deaths meet in the middle, allowing for
 * Overwatch sharing kill credit (KILL_CREDIT: elims per death in the players' own lines), and a team's healing never
 * exceeds the damage the other team dealt. Scored with each role's weights; the team with the higher total wins and the
 * losers lose more players. */
export function fight(t1: FightTeam, t2: FightTeam, weights: Record<Role, RoleWeights>, rng: Rng, absent?: [boolean[], boolean[]], numbers = 0): FightResult {
  const draw = (team: FightTeam) => team.lines.map((l, i) => {
    const x = {} as Line;
    for (const k of KEYS) x[k] = statDraw(l.med[k], l.max[k], rng, team.forms[i], l.lo, k === "deaths");
    return x;
  });
  const d1 = draw(t1), d2 = draw(t2);
  // Players still respawning or walking back when the fight starts take no part in it (fight research 2026-12-10: the side
  // with more players usually wins). Their draws still happen, so the dice stay in step.
  const out = (d: Line[], a?: boolean[]) => d.forEach((x, i) => { if (a?.[i]) for (const k of KEYS) x[k] = 0; });
  out(d1, absent?.[0]); out(d2, absent?.[1]);
  const here1 = 6 - (absent?.[0]?.filter(Boolean).length ?? 0), here2 = 6 - (absent?.[1]?.filter(Boolean).length ?? 0);
  const sum = (d: Line[], k: keyof Line) => d.reduce((s, x) => s + x[k], 0);
  const scale = (d: Line[], k: keyof Line, f: number) => d.forEach((x) => { x[k] *= f; });
  const credit = killCredit(t1, t2);
  // Elims of one side and deaths of the other meet in the middle (in kills).
  const link = (att: Line[], def: Line[]) => {
    const e = sum(att, "elims"), dd = sum(def, "deaths"), kills = (e / credit + dd) / 2;
    if (e > 0) scale(att, "elims", (kills * credit) / e);
    if (dd > 0) scale(def, "deaths", kills / dd);
    return kills;
  };
  const k1 = link(d1, d2), k2 = link(d2, d1); // kills by team 1, kills by team 2
  // Healing can't be more than the damage the other side dealt.
  const cap = (heal: Line[], hit: Line[]) => { const h = sum(heal, "healing"), dm = sum(hit, "damage"); if (h > dm && h > 0) scale(heal, "healing", dm / h); };
  cap(d1, d2); cap(d2, d1);
  const s1 = d1.reduce((s, x, i) => s + fightScore(x, weights[t1.players[i]!.role]), 0);
  const s2 = d2.reduce((s, x, i) => s + fightScore(x, weights[t2.players[i]!.role]), 0);
  // `numbers` (League.fightOn): a short-handed side's score shrinks by (players here / 6) to this power, so the side with
  // more players wins more often, as in the real game (with fights back to back, numbers decide them). 0 = off.
  const adj = (x: number, here: number) => (numbers ? x * (x > 0 ? Math.pow(here / 6, numbers) : Math.pow(6 / Math.max(1, here), numbers)) : x);
  const S1 = adj(s1, here1), S2 = adj(s2, here2);
  const winner: Side = S1 === S2 ? (rng() < 0.5 ? 1 : 2) : S1 > S2 ? 1 : 2;
  const margin = Math.abs(S1 - S2) / (Math.abs(S1) + Math.abs(S2) + 1e-9);
  // Players lost: the linked kills, rounded by chance; the losers lose at least one, and more than the winners.
  const round = (x: number) => Math.floor(x) + (rng() < x - Math.floor(x) ? 1 : 0);
  const [kw, kl] = winner === 1 ? [k1, k2] : [k2, k1]; // kills by the winners, by the losers
  const [hereW, hereL] = winner === 1 ? [here1, here2] : [here2, here1];
  const lostL = Math.max(hereL > 0 ? 1 : 0, Math.min(hereL, round(kw * (1 + margin))));
  const lostW = Math.max(0, Math.min(lostL - 1, hereW - 1, round(kl * (1 - margin))));
  const elims: [number, number] = winner === 1 ? [lostL, lostW] : [lostW, lostL];
  // The match stats (published as rolled numbers; commissioner 2026-12-09): whole elims and deaths that add up. Each of
  // the other side's deaths goes to one player of theirs (by who tends to die), and each kill is credited to about
  // KILL_CREDIT players of the killing side (by who tends to get elims), so over a match a team's elims track the other
  // side's deaths. Assists, damage, healing and mitigation are the drawn numbers.
  const pick = (d: Line[], k: keyof Line, n: number): number[] => {
    const w = d.map((x) => x[k] + 1e-6), out: number[] = [];
    for (let j = 0; j < Math.min(n, d.length); j++) {
      const tot = w.reduce((s, x, i) => s + (out.includes(i) ? 0 : x), 0);
      let u = rng() * tot, i = 0;
      for (; i < w.length; i++) { if (out.includes(i)) continue; u -= w[i]!; if (u <= 0) break; }
      out.push(Math.min(i, w.length - 1));
    }
    return out;
  };
  // Who killed whom (commissioner 2026-12-10): kill j goes to the j-th player who died on the other side; the first
  // credited player takes the final blow and the rest are assists. This uses the same draws, so results don't change.
  const victims: [number[], number[]] = [[], []], credits: [number[][], number[][]] = [[], []];
  const add = (si: 0 | 1, team: FightTeam, d: Line[], lost: number, killed: number): Line[] => {
    const inc = d.map((x) => ({ elims: 0, assists: x.assists, deaths: 0, damage: x.damage, healing: x.healing, mitigated: x.mitigated }));
    pick(d, "deaths", lost).forEach((i) => { inc[i]!.deaths += 1; victims[si].push(i); }); // nobody dies twice in one fight
    for (let j = 0; j < killed; j++) { const c = pick(d, "elims", Math.max(1, round(credit))); c.forEach((i) => { inc[i]!.elims += 1; }); credits[si].push(c); }
    inc.forEach((x, i) => { const tot = team.totals[i]!; for (const k of KEYS) tot[k] += x[k]; });
    return inc;
  };
  const lost1 = winner === 1 ? lostW : lostL, lost2 = winner === 2 ? lostW : lostL;
  const lines: [Line[], Line[]] = [add(0, t1, d1, lost1, lost2), add(1, t2, d2, lost2, lost1)];
  const kills: Kill[] = [];
  ([0, 1] as const).forEach((vi) => victims[vi].forEach((v, j) => {
    const c = credits[1 - vi]![j];
    if (c && c.length) kills.push([(vi + 1) as Side, v, c[0]!, c.length - 1]);
  }));
  return { winner, elims, lines, kills };
}

/** `form` gives each player's form for the match day (even form when there is none). */
/** Elims per death in both teams' median lines: how many players share the credit for one kill (about 2.4 in the real data). */
export function killCredit(t1: FightTeam, t2: FightTeam): number {
  const all = [...t1.lines, ...t2.lines], e = all.reduce((s, l) => s + l.med.elims, 0), d = all.reduce((s, l) => s + l.med.deaths, 0);
  return e > 0 && d > 0 ? Math.min(6, Math.max(1, e / d)) : 1;
}
/** `heroMeta`: when given, the six are in slot order (Damage 1 ... Support 2) and each gets their Sig Heroes bonus for their slot. */
export function newTeam(players: Player[], form?: (p: Player) => Form, heroMeta?: Record<string, string>): FightTeam {
  const slotted = heroMeta && players.length === SUB_ROLES.length;
  return { players, lines: players.map((p, i) => linesOf(slotted ? scalePlayer(p, sigFactor(p, SUB_ROLES[i]!, heroMeta)) : p)), forms: players.map((p) => (form ? form(p) : EVEN_FORM)), totals: players.map(() => ({ elims: 0, assists: 0, deaths: 0, damage: 0, healing: 0, mitigated: 0 })) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Attack maps

const CLOCK0 = 240;
/** Time added when a phase is completed, by mode (the last phase adds nothing). */
const BONUS: Record<string, number[]> = { Escort: [150, 90], Assault: [180], Hybrid: [150, 90] };
/** Capture speed in thirds per second with 1, 2 and 3+ attackers on the point (two capture 1.5x as fast as one, three or
 * more twice as fast, as on Hybrid points): Assault A 30/20/15 s, B 20/13.3/10 s. */
const byCount = (base: number): [number, number, number] => [3 / base, 3 / (base / 1.5), 3 / (base / 2)];
const POINT_RATE = { A: byCount(30), B: byCount(20) };
/** Seconds from respawning to being back on the objective (the walk from spawn). */
export const WALK = 8;
/** The same walk on Assault point B with League.partialCaps: the defenders spawn right behind it, the attackers farther away. */
export const WALK_B = { attackers: 14, defenders: 3 };
/** League.partialCaps (commissioner 2026-12-23: as authentic to the real league as possible). Tuned on made-up teams against
 * the Overwatch League 2018-2021 (Blizzard's Stats Lab): attackers took Assault point A 88% of the time, both points 63%,
 * Hybrid's first point 90% and the whole Hybrid map 46%.
 * TOUCH: how often the defenders who lost a fight run back one by one and touch the point as soon as the first of them can
 * (Assault A, Assault B, Hybrid's point), stopping the capture partway, instead of waiting for everyone.
 * TOUCH_LAG: seconds from that player's return to the next fight. */
const TOUCH = { A: 0.75, B: 0.9, Hybrid: 0.75 }, TOUCH_LAG: [number, number] = [0, 3], TOUCH_MIN = 3;
/** Attackers thrown back from a first point wait this share of the usual time to gather. */
const FIRST_GATHER = 0.3;
/** Control: how often the losers touch the point before the winners have captured it. */
const TOUCH_CONTROL = 0.3;
/** Hybrid first point, full capture with one attacker (wiki); three or more capture twice as fast. */
const HYBRID_POINT: Record<string, number> = { "Blizzard World": 25, Eichenwalde: 20, Hollywood: 30, "King's Row": 32, Midtown: 30, "Neon Junction": 32, Numbani: 25, "Paraíso": 30 };
/** Where along the last leg a door stops the payload (Eichenwalde's castle gate): a share of the leg. */
const DOOR_AT = 0.5;
const ROLLBACK = 0.3, ROLLBACK_DELAY = 10;
/** The walk from a captured Assault point to the next one, in seconds (shortest, longest). */
const APPROACH: [number, number] = [15, 25];
/** Seconds as m:ss (0:00 for none). */
export const mmss = (s: number) => { const r = Math.max(0, Math.round(s)); return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`; };
/** After a regroup, the seconds a team takes to gather once its last player is back, before it fights again. */
export const GATHER: [number, number] = [8, 16];
/** League.lastStand: in the last fight of a map, the seconds before the survivors of a lost fight take on the winners again. */
export const LAST_STAND_GAP: [number, number] = [2, 4];
/** League.fightOn: seconds the defenders give ground after a second lost fight in a row, before they fight again. */
export const FALL_BACK: [number, number] = [6, 12];
/** League.fightOn tuning (2026-12-30, against the real league's attack success: Assault A 88%, both 63%, Hybrid point 90%,
 * full 46%, Escort 39%): how much numbers count in a fight, and the defenders' walk back to Assault point B (3 s before). */
export const FIGHT_ON = { numbers: 2, walkB: 6 };

/** pause: seconds the payload waits before it can move on this leg; door: a stop partway along it ([metres, seconds]). */
interface Phase { kind: "point" | "leg"; name: string; full: number; rate?: [number, number, number]; pause?: number; door?: [number, number] }
export function phasesOf(mode: string, info: MapInfo | undefined): Phase[] {
  const d = info?.distances ?? [];
  if (mode === "Assault") return [{ kind: "point", name: "Point A", full: 3, rate: POINT_RATE.A }, { kind: "point", name: "Point B", full: 3, rate: POINT_RATE.B }];
  if (mode === "Hybrid") {
    const base = info?.capture ?? HYBRID_POINT[info?.name ?? ""] ?? 28, ps = info?.pauses ?? [0, 0, 0], l2 = d[1] ?? 80;
    return [{ kind: "point", name: "The point", full: 3, rate: byCount(base) },
      { kind: "leg", name: "Leg 1", full: d[0] ?? 100, pause: ps[0] }, { kind: "leg", name: "Leg 2", full: l2, pause: ps[1], ...(ps[2] > 0 ? { door: [l2 * DOOR_AT, ps[2]] as [number, number] } : {}) }];
  }
  // Escort: Pause 1 is the wait at checkpoint 1 (before leg 2), Pause 2 the wait at checkpoint 2 (before leg 3).
  const ps = info?.pauses ?? [0, 0, 0], legs = [0, 1, 2].map((i) => ({ kind: "leg" as const, name: `Leg ${i + 1}`, full: d[i] ?? 90, pause: i === 0 ? 0 : ps[i - 1] }));
  if (ps[2] > 0) (legs[2] as Phase).door = [legs[2]!.full * DOOR_AT, ps[2]];
  return legs;
}

/** Progress for comparing two attacks: locked thirds on points, metres (2 decimals) on legs. */
function asAttack(phases: Phase[], done: number[], cur: number, x: number, time: number): Attack {
  const prog = done.slice();
  const ph = phases[cur];
  if (ph) prog.push(ph.kind === "point" ? Math.floor(x + 1e-9) : Math.round(x * 100) / 100);
  return { progress: prog, time };
}

export interface AttackPlay { attack: Attack; frames: Keyframe[]; end: number; frac: number; completed: boolean }
/** A time bank round: the attack starts with `clock` (the team's bank) and gets `bonus` for its phases instead of the usual
 * bonus times; `xr`/`xf` mark the frames (extra round number, team attacking first). */
export interface ExtraRound { clock: number; bonus: number[]; xr: number; xf: Side }

/**
 * One team's attack, from `t0` (seconds from the map start). `att`/`def` are the fighting teams; `beat` is the attack to
 * beat (team 2 only): the attack ends the moment it is passed, as in Overwatch.
 */
export function playAttack(mode: string, info: MapInfo | undefined, side: Side, names: [string, string], att: FightTeam, def: FightTeam,
  weights: Record<Role, RoleWeights>, t0: number, rng: Rng, other: [number, number], beat: Attack | null, compare: (a: Attack, b: Attack) => Side | 0, lastPace = 1, extra?: ExtraRound, partial = false, lastStand = false, fightOn = false): AttackPlay {
  const phases = phasesOf(mode, info), bonus = extra ? extra.bonus : BONUS[mode] ?? [];
  const team = names[side - 1]!, foe = names[2 - side]!;
  const frames: Keyframe[] = [];
  let pend: { s: [Line[], Line[]]; f0: number; k: Death[] } | null = null, fStart = t0;
  const speeds = info?.speeds ?? [1.5, 2];
  // Payload speed with 1, 2 and 3+ attackers on it: the Maps tab's min speed is one pusher, max is three or more, and two
  // push at the average (commissioner's tables, 2026-12-10).
  const pushSpeed = (n: number) => (n >= 3 ? speeds[1] : n === 2 ? (speeds[0] + speeds[1]) / 2 : n === 1 ? speeds[0] : 0);
  // When each player is next on the objective (Team 1, Team 2): after a death, their respawn plus the walk back.
  const onAt: number[][] = [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]];
  const onObj = (s: Side) => onAt[s - 1]!.filter((v) => v <= t).length;
  let t = t0, clock = extra ? extra.clock : CLOCK0, ot = false, cur = 0, x = 0, endedAt: number | null = null, completed = false;
  let hold = 0, doorDone = false; // seconds the payload must still wait (after the point, at a checkpoint, at a door)
  const done: number[] = [];
  const total = phases.length;
  // On the last point or leg the teams re-engage sooner (commissioner 2026-12-20): every gap between fights shrinks (on a
  // last point the defenders' spawn is close, so they are back and fighting sooner).
  // With lastPace = 1 every random draw and gap is exactly as before, so older matches replay unchanged.
  const pace = (secs: number) => (cur === total - 1 && lastPace !== 1 ? Math.round(secs * lastPace) : secs);
  const low = (n: string) => n.replace(/^The /, "the ").replace(/^Leg /, "leg ");
  const frac = () => Math.min(1, (cur + (phases[cur] ? x / phases[cur]!.full : 0)) / total);
  // Defenders hold until the first fight, and again while the attackers move up to the next point (commissioner 2026-12-12).
  let status = "Attackers move out", aw: Act = "P", dw: Act = "H";
  const snap = (text = "") => {
    const ph = phases[cur] ?? phases[total - 1]!;
    const got = ph.kind === "point" ? (cur >= total ? 100 : Math.min(100, (x / 3) * 100)) : cur >= total ? ph.full : x;
    const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
    const p: [number, number] = side === 1 ? [r4(frac()), r4(other[1])] : [r4(other[0]), r4(frac())];
    const st: MapState = { a: side, p, c: status, g: { n: ph.name, full: ph.kind === "leg" ? Math.round(ph.full * 100) / 100 : 0, got: Math.round(got * 100) / 100 },
      ck: endedAt !== null || completed ? { l: Math.max(0, Math.round(clock)) } : ot ? { l: 0 } : { e: Math.round(t + clock) } };
    if (ot) st.ot = true;
    if (extra) { st.xr = extra.xr; st.xf = extra.xf; }
    st.w = side === 1 ? [aw, dw] : [dw, aw];
    if (hold > 0 && !completed && endedAt === null) st.hu = Math.round(t + hold);
    const last = frames[frames.length - 1];
    if (last && last.t === Math.round(t) && !text && !last.x && !last.s) frames.pop(); // same second: keep the newest state
    frames.push({ t: Math.round(t), x: text, st, ...(pend ? { s: pend.s, f0: pend.f0, k: pend.k } : {}) }); pend = null;
  };
  snap(extra ? `${team} attack with ${mmss(clock)} banked.` : `${team} attack.`);

  type Regime = "approach" | "window" | "fight" | "dead";
  // The first approach: walking to the point, or pushing the payload out before the defenders meet it.
  let regime: Regime = "approach", left = Math.round(between(rng, 15, 28)), sinceFight = 999;
  // Defenders who lost a fight but kept 4+ alive stay on it and contest: the
  // attackers can't move it until the next fight (fight research, commissioner 2026-12-10).
  let contested = false, heldLast = false;
  status = phases[0]!.kind === "point" ? `Moving to ${low(phases[0]!.name)}` : "Pushing the payload";
  const passed = () => beat !== null && compare(beat, asAttack(phases, done, cur, x, 0)) === 2;
  const finishPhase = () => {
    const ph = phases[cur]!;
    done.push(ph.kind === "point" ? 3 : Math.round(ph.full * 100) / 100);
    const b = bonus[cur];
    cur++; x = 0; doorDone = false;
    if (cur >= total) { completed = true; aw = dw = ""; status = ph.kind === "point" ? "Both points taken" : "Payload delivered"; snap(ph.kind === "point" ? `${team} capture ${low(ph.name)}.` : `${team} deliver the payload.`); return; }
    if (b) { clock = Math.max(clock, 0) + b; ot = false; }
    const next = phases[cur]!;
    hold = next.kind === "leg" ? Math.round(next.pause ?? 0) : 0;
    if (ph.kind === "point" && next.kind === "point") { regime = "approach"; left = pace(Math.round(between(rng, APPROACH[0], APPROACH[1]))); status = `Moving to ${low(next.name)}`; aw = "P"; dw = "H"; }
    else if (ph.kind === "point") status = "Payload unlocked";
    else status = `Checkpoint ${cur - (mode === "Hybrid" ? 1 : 0)} reached`;
    snap(ph.kind === "point" ? `${team} capture ${low(ph.name)}.` : `${team} reach checkpoint ${cur - (mode === "Hybrid" ? 1 : 0)}.`);
    if (ph.kind === "point" && next.kind === "leg") status = hold > 0 ? "Payload getting ready" : "Pushing the payload";
    else if (hold > 0) status = "Payload paused at the checkpoint";
  };

  for (let guard = 0; guard < 4000 && !completed && endedAt === null; guard++) {
    // One second of play.
    const ph = phases[cur]!;
    let moved = false;
    if (regime === "window" || (regime === "approach" && ph.kind === "leg")) {
      const n = regime === "window" ? (contested ? 0 : onObj(side)) : 6; // attackers on the objective this second (none count while contested)
      if (ph.kind === "point") { x = Math.min(3, x + (n > 0 && ph.rate ? ph.rate[Math.min(n, 3) - 1]! : 0)); moved = true; if (Math.round(t) % 2 === 0 || x >= 3 - 1e-9) snap(); } // a frame every 2 s so the ring fills smoothly
      else if (hold > 0) { /* the payload can't move yet */ }
      else {
        const was = x;
        x = Math.min(ph.full, x + (regime === "approach" ? speeds[0] * 0.8 : pushSpeed(n))); moved = true;
        if (ph.door && !doorDone && was < ph.door[0] && x >= ph.door[0]) { x = ph.door[0]; doorDone = true; hold = ph.door[1]; status = "Payload waiting at the door"; snap(); }
      }
    } else if (regime === "dead") {
      sinceFight++;
      if (ph.kind === "point") {
        // The capture falls back to its last third.
        const lock = Math.floor(x + 1e-9);
        if (x > lock + 1e-9 && sinceFight > 2) {
          if (sinceFight === 3) { status = "Capture slipping"; snap(); }
          x = Math.max(lock, x - 0.3); if (Math.round(t) % 2 === 0) snap();
          if (x <= lock + 1e-9) { x = lock; status = "Attackers regrouping"; snap(); }
        }
      } else if (sinceFight > ROLLBACK_DELAY && x > 0) {
        if (sinceFight === ROLLBACK_DELAY + 1) { status = "Payload rolling back"; snap(); }
        x = Math.max(0, x - ROLLBACK);
        if (x === 0) { status = "Payload back at the checkpoint"; snap(); }
      }
    }
    t += 1; clock -= 1; left -= 1;
    if (hold > 0) { hold--; if (hold === 0 && regime === "window") { status = "Pushing the payload"; snap(); } }
    if (moved && (ph.kind === "point" ? x >= 3 - 1e-9 : x >= ph.full - 1e-9)) { finishPhase(); if (completed) break; }
    if (passed()) { endedAt = t; aw = dw = ""; status = "Map won"; snap(); break; }
    if (clock <= 0 && !ot) {
      if (regime === "dead" || regime === "approach" && ph.kind === "point") { endedAt = t; clock = 0; break; }
      ot = true; status = "Overtime"; snap("Overtime.");
    }
    if (left > 0) continue;
    // The regime ends.
    if (regime === "approach" || regime === "window" || regime === "dead") {
      // A follow-up fight against a short-handed side is quicker.
      regime = "fight"; left = Math.round(contested ? between(rng, 5, 9) : between(rng, 8, 14)); contested = false; status = "Contested"; aw = dw = "F"; fStart = Math.round(t); snap();
      continue;
    }
    // A fight ends.
    const gone = (s: Side) => onAt[s - 1]!.map((v) => v > fStart);
    const f = fight(side === 1 ? att : def, side === 1 ? def : att, weights, rng, [gone(1), gone(2)], fightOn ? FIGHT_ON.numbers : 0);
    const k = deathTimes(f.lines, fStart, Math.round(t), ot, rng, f.kills);
    const nearSpawn = partial && mode === "Assault" && cur === total - 1;
    k.forEach((d) => {
      const walk = !nearSpawn ? WALK : d[0] === side ? WALK_B.attackers : (fightOn ? FIGHT_ON.walkB : WALK_B.defenders);
      if (nearSpawn && d.length === 6) (d as number[]).push(walk); // the live page's on-objective counts need it
      onAt[d[0] - 1]![d[1]] = Math.max(onAt[d[0] - 1]![d[1]]!, d[3] + walk);
    });
    pend = { s: f.lines, f0: fStart, k };
    const won = f.winner === side, kw = f.elims[f.winner - 1]!, kl = f.elims[2 - f.winner]!;
    const line = `${won ? team : foe} win the fight (${kw} elim${kw === 1 ? "" : "s"} to ${kl}).`;
    // How long until a side's last dead player is back on the objective (respawn, then the walk back).
    const backIn = (s: Side) => Math.max(0, ...onAt[s - 1]!.map((v) => Math.ceil(v - t)));
    // Defenders down: everyone not yet back on the objective, so a second lost fight while short-handed counts the first one's dead too.
    const defSide = (3 - side) as Side, defLost = onAt[defSide - 1]!.filter((v) => v > t).length;
    // Players of a side standing (not dead or walking back), and the seconds until its first dead player is back.
    const aliveOn = (s: Side) => onAt[s - 1]!.filter((v) => v <= t).length;
    const firstBack = (s: Side) => Math.max(0, Math.ceil(Math.min(...onAt[s - 1]!.filter((v) => v > t)) - t));
    let lastStood = false;
    if (won) {
      // League.lastStand: attackers knocked out of an overtime last stand come back once their side wins a fight again.
      if (lastStand) onAt[side - 1] = onAt[side - 1]!.map((v) => (v === Infinity ? t + RESPAWN_OT + WALK : v));
      regime = "window"; sinceFight = 0;
      // Two lost fights in a row break the hold: the second one always concedes a push.
      // League.fightOn (commissioner 2026-12-30): a side regroups only with 2 or fewer standing; 3+ stay and contest, as often as it takes.
      if (fightOn && aliveOn(defSide) >= 3 && heldLast) {
        // League.fightOn, a second lost fight in a row with 3+ still standing: the defenders give ground for a few seconds
        // (the attackers move it) and take the next fight without waiting for their dead.
        heldLast = false; contested = false; left = pace(Math.round(between(rng, FALL_BACK[0], FALL_BACK[1])));
        status = ph.kind === "point" ? `Capturing ${low(ph.name)}` : "Pushing the payload"; aw = ph.kind === "point" ? "K" : "P"; dw = "C";
      } else if (fightOn ? aliveOn(defSide) >= 3 : defLost <= 2 && !heldLast) {
        heldLast = true;
        // Fight research (2026-12-10): defenders down only 1-2 hold and keep contesting. The next fight comes quickly,
        // before their dead are back, and they fight it short-handed.
        contested = true; left = pace(Math.round(between(rng, 3, 6)));
        status = "Defenders holding"; aw = ph.kind === "point" ? "K" : "P"; dw = "C";
      } else {
        // 3+ down: the defenders regroup and concede a push until their last player is back. With League.partialCaps they often don't wait (below).
        const heldWas = heldLast;
        contested = false; heldLast = false; left = pace(Math.max(8, backIn(defSide) + Math.round(between(rng, GATHER[0], GATHER[1]))));
        status = ph.kind === "point" ? `Capturing ${low(ph.name)}` : "Pushing the payload"; aw = ph.kind === "point" ? "K" : "P"; dw = "R";
        if (lastStand && (ot || left >= clock)) {
          // The last fight of the map (commissioner 2026-12-30): the defenders don't concede either. Survivors stay on the
          // objective and contest; if all are dead, the first one back runs straight in.
          // A second lost fight in a row still breaks the hold: they rush back in one by one rather than regroup.
          lastStood = true;
          if (aliveOn(defSide) > 0 && !heldWas) { contested = true; heldLast = true; left = Math.round(between(rng, LAST_STAND_GAP[0], LAST_STAND_GAP[1])); status = "Defenders fight on"; dw = "C"; }
          else left = Math.max(2, firstBack(defSide) + 1);
        }
      }
      if (partial && !contested && !lastStood && ph.kind === "point") {
        const touch = mode === "Hybrid" ? TOUCH.Hybrid : cur === 0 ? TOUCH.A : TOUCH.B;
        const first = Math.max(0, Math.min(...onAt[defSide - 1]!.filter((v) => v > t)) - t);
        if (rng() < touch) left = Math.max(TOUCH_MIN, Math.round(first + between(rng, TOUCH_LAG[0], TOUCH_LAG[1])));
      }
      snap(line);
    } else {
      // League.lastStand: in overtime the attackers' survivors stay on the objective and fight on (below).
      // Anyone dead or still walking back is out for good: overtime runs out before they could reach the objective.
      if (ot && lastStand) onAt[side - 1] = onAt[side - 1]!.map((v) => (v > t ? Infinity : v));
      if (ot && !(lastStand && aliveOn(side) > 0)) { endedAt = t; aw = dw = ""; snap(line); break; }
      heldLast = false;
      // Attackers back off even after losing 1-2, until their last dead player is back (fight research, 2026-12-10).
      regime = "dead"; left = ot ? 0 : pace(Math.max(6, backIn(side) + Math.round(between(rng, GATHER[0], GATHER[1]) * (partial && cur === 0 && ph.kind === "point" ? FIRST_GATHER : 1)))); sinceFight = 0;
      status = "Attackers regrouping"; aw = "R"; dw = "C";
      if (fightOn && aliveOn(side) >= 3) {
        // League.fightOn (commissioner 2026-12-30): with 3+ still standing the attackers don't back off. They stay on the
        // objective and take the defenders on again, short-handed, while their dead run back in.
        regime = "window"; contested = true; left = pace(Math.round(between(rng, 3, 6))); status = "Attackers fight on"; aw = "C";
      } else if (lastStand && left >= clock) {
        // The last fight of the map (commissioner 2026-12-30): a regroup would outlast the clock, so the attackers don't sit
        // back. The survivors stay on the objective and fight on; the dead run straight back in as they respawn.
        if (aliveOn(side) > 0) { regime = "window"; contested = true; left = Math.round(between(rng, LAST_STAND_GAP[0], LAST_STAND_GAP[1])); status = "Attackers fight on"; aw = "C"; }
        else { left = Math.max(2, firstBack(side) + 1); status = "Attackers rushing back"; }
      }
      snap(line);
    }
  }
  if (!completed && endedAt === null) endedAt = t;
  const attack = asAttack(phases, done, completed ? total : cur, x, completed ? Math.max(0, Math.round(clock)) : 0);
  if (completed) attack.progress = done.slice();
  ot = false; aw = dw = "";
  if (!completed && status !== "Map won") {
    const ph = phases[cur]!;
    status = ph.kind === "point" ? `Held at ${low(ph.name)}` : `Stopped in ${low(ph.name)}`;
    snap(ph.kind === "point" ? `${team} are held at ${low(ph.name)} (${Math.round((Math.floor(x + 1e-9) / 3) * 100)}% captured).` : `${team} are stopped ${x.toFixed(1)} m into ${low(ph.name)}.`);
  } else if (completed) { status = `Cleared with ${mmss(attack.time)} left`; snap(`${team} clear the map with ${mmss(attack.time)} left.`); } // overtime clears show 0:00 (commissioner 2026-12-13)
  return { attack, frames, end: t, frac: frac(), completed };
}

// ---------------------------------------------------------------------------------------------------------------------
// Control

export interface RoundPlay { winner: Side; frames: Keyframe[]; end: number; cp: [number, number] }

/** One Control round from `t0`: the point unlocks after 30 s; whoever wins a fight takes the point, and the team holding it
 * gains 1% every 1.2 s while nobody contests it. First to 100% wins; at 99% the round goes to overtime while it is contested. */
export function playRound(n: number, names: [string, string], t1: FightTeam, t2: FightTeam, weights: Record<Role, RoleWeights>, won: [number, number], t0: number, rng: Rng, partial = false, lastStand = false, fightOn = false): RoundPlay {
  const frames: Keyframe[] = [];
  let t = t0, owner: 0 | 1 | 2 = 0, status = "Point unlocks in 30 s", ww: [Act, Act] = ["", ""], q: [Side, number] | null = null;
  // The holders' 1% every 1.2 s, for one second; it stops at 99% (overtime).
  const holderGains = () => { if (owner !== 0) cp[owner - 1] = Math.min(99, cp[owner - 1]! + 1 / 1.2); };
  const acts = (side: Side, a: Act) => { ww = side === 1 ? [a, "R"] : ["R", a]; };
  const cp: [number, number] = [0, 0];
  // League.partialCaps: how far (0-1) a broken capture got; it stays with that team until the other side wins a fight.
  let kept: { side: Side; part: number } | null = null;
  const snap = (text = "", ot = false) => {
    const st: MapState = { r: [won[0], won[1]], cp: [Math.round(cp[0] * 10) / 10, Math.round(cp[1] * 10) / 10], o: owner, c: status, w: [ww[0], ww[1]] };
    if (q) st.q = [q[0], Math.round(q[1] * 10) / 10];
    if (ot) st.ot = true;
    frames.push({ t: Math.round(t), x: text, st, ...(pend ? { s: pend.s, f0: pend.f0, k: pend.k } : {}) }); pend = null;
  };
  let pend: { s: [Line[], Line[]]; f0: number; k: Death[] } | null = null, absent: [boolean[], boolean[]] | undefined;
  const onAt: number[][] = [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]];
  snap(n > 1 ? `Round ${n} begins.` : "");
  t += 30; status = "Point unlocked"; snap();
  t += Math.round(between(rng, 4, 10));
  for (let guard = 0; guard < 200; guard++) {
    // A fight on the point. As in Overwatch, the team holding it keeps gaining while it is contested (commissioner,
    // 2026-12-10), but not past 99%: there the round goes to overtime until the point is clear.
    let ot = owner !== 0 && cp[owner - 1]! >= 99;
    status = ot ? "Overtime" : "Contested"; ww = ["F", "F"]; snap(ot ? "Overtime." : "", ot);
    const f0 = Math.round(t), fd = Math.round(between(rng, 8, 14));
    for (let i = 0; i < fd; i++) {
      t += 1; holderGains();
      if (!ot && owner !== 0 && cp[owner - 1]! >= 99) { ot = true; status = "Overtime"; snap("Overtime.", true); }
    }
    const f = fight(t1, t2, weights, rng, absent, fightOn ? FIGHT_ON.numbers : 0), w = f.winner, kw = f.elims[w - 1]!, kl = f.elims[2 - w]!;
    const line = `${names[w - 1]} win the fight (${kw} elim${kw === 1 ? "" : "s"} to ${kl}).`;
    pend = { s: f.lines, f0, k: deathTimes(f.lines, f0, Math.round(t), ot, rng, f.kills) };
    if (partial || lastStand || fightOn) for (const d of pend.k) onAt[d[0] - 1]![d[1]] = d[3] + WALK;
    absent = undefined;
    if (kept && kept.side !== w) kept = q = null;
    if (owner !== w) {
      // The winners take the point: a few seconds to capture it, then it is theirs.
      // The ring fills in the capturers' colour, a frame a second.
      const capT = Math.round(between(rng, 5, 9));
      status = `${names[w - 1]} capturing`; acts(w, "K"); q = [w, kept ? kept.part * 100 : 0]; snap(line, ot);
      const from: number = kept ? Math.round(kept.part * capT) : 0;
      // The losers' first player back touches the point before it is taken: the capture stops partway and they fight on,
      // short-handed (commissioner 2026-12-23: partial captures, as in the real league).
      const broken: number = partial && capT - from > 2 && rng() < TOUCH_CONTROL ? from + 1 + Math.floor(rng() * (capT - from - 1)) : 0;
      for (let i = from + 1; i < (broken ? broken + 1 : capT); i++) { t += 1; holderGains(); q = [w, (i / capT) * 100]; snap("", ot); }
      if (broken) {
        kept = { side: w, part: broken / capT };
        const s = Math.round(t); absent = [onAt[0]!.map((v) => v > s), onAt[1]!.map((v) => v > s)];
        if (absent[2 - w]!.every(Boolean)) absent[2 - w]![onAt[2 - w]!.indexOf(Math.min(...onAt[2 - w]!))] = false;
        continue;
      }
      kept = null;
      t += 1; holderGains(); q = null;
      owner = w; status = `${names[w - 1]} hold the point`; acts(w, "H"); snap(`${names[w - 1]} take the point.`);
    } else {
      if (cp[w - 1]! >= 99) { cp[w - 1] = 100; status = "Round won"; ww = ["", ""]; snap(line); break; }
      status = `${names[w - 1]} hold the point`; acts(w, "H"); snap(line);
    }
    // The holders gain until the losers are back (a fresh fight about every 40 s).
    const gain = Math.round(between(rng, 20, 32)) / 1.2;
    const o = owner - 1, need = 100 - cp[o]!;
    const lose = 2 - owner, s0 = Math.round(t), up = onAt[lose]!.filter((v) => v <= s0).length;
    if ((lastStand && gain >= need) || (fightOn && up >= 3)) {
      // The last fight of the round (commissioner 2026-12-30): the holders would finish before the losers regroup, so the
      // losers don't sit back. Survivors take them on again at once; if all are dead, the first one back runs straight in.
      // League.fightOn: losers with 3+ standing never regroup; they take the point on again a few seconds later.
      const wait = up > 0 ? Math.round(gain >= need ? between(rng, LAST_STAND_GAP[0], LAST_STAND_GAP[1]) : between(rng, 3, 6)) : Math.max(2, Math.ceil(Math.min(...onAt[lose]!) - s0) + 1);
      if (need * 1.2 <= wait) { t += Math.round(need * 1.2); cp[o] = 100; status = "Round won"; ww = ["", ""]; snap(); break; }
      cp[o] = Math.min(99, cp[o]! + wait / 1.2); t += wait;
      const s1 = Math.round(t); absent = [onAt[0]!.map((v) => v > s1), onAt[1]!.map((v) => v > s1)];
      continue;
    }
    if (gain >= need) { t += Math.round(need * 1.2); cp[o] = 100; status = "Round won"; ww = ["", ""]; snap(); break; }
    cp[o] = Math.min(99.9, cp[o]! + gain); t += Math.round(gain * 1.2);
    if (cp[o]! >= 99) cp[o] = 99;
  }
  const winner: Side = cp[0] >= 100 ? 1 : 2;
  return { winner, frames, end: t, cp };
}

/** Everyone's form for one window (see formSlot): seeded by the secret, the window and the player, so a player keeps the
 * same form in every match that starts in that window and rolls a new one in the next. */
export function formsForDay(secret: string, day: string, makeRng: (seed: string) => Rng): (p: Player) => Form {
  const cache = new Map<string, Form>();
  return (p) => {
    let f = cache.get(p.id);
    if (!f) { f = dayForm(makeRng(`${secret}|form|${day}|${p.id}`)); cache.set(p.id, f); }
    return f;
  };
}
/** Form is rolled every 30 minutes, not once a day, for matches starting from midnight Eastern on 2027-01-01 (commissioner,
 * 2026-12-31). Earlier matches keep their daily roll, so results already played never change. */
export const HALF_HOUR_FORM_FROM = Date.UTC(2027, 0, 1, 5);
const HALF_HOUR = 30 * 60_000;
/** The window a match starting at `start` takes its form from: its half hour (:00 or :30), or its day before the change. */
export const formSlot = (start: number): string =>
  start < HALF_HOUR_FORM_FROM ? easternDay(start) : new Date(Math.floor(start / HALF_HOUR) * HALF_HOUR).toISOString().slice(0, 16);
/** The Eastern calendar day of a moment, as YYYY-MM-DD. */
export const easternDay = (ms: number): string => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
