// One match, ported from the backend sheet's "The Process" tab (one 18-row block = one match). Cell references in the
// comments point at that block, so each step can be checked against the sheet.
//
// Changes from the sheet, each decided by the commissioner (2026-12-09):
//  - The match stops as soon as a team has won 3 maps (the sheet always played all five).
//  - If it is 2-2 after five maps (a map can be drawn), one tiebreak Control map is played.
//  - RAND() is a seeded random number (see rng.ts), so a match can be replayed exactly.
//  - Hybrid team 2's second and third legs roll in team 2's direction with the map's own chance (the sheet had slips).
//  - The sheet does not say who wins an Assault, Hybrid or Escort map: more progress, then more time banked, else a draw.
import { makeRng, randBetween, type Rng } from "../rng.js";
import { pickHeroes } from "./heroes.js";
import { lineupFor, realScore, sheetRound } from "./ratings.js";
import { SUB_ROLES, type League, type MapInfo, type Mode, type Player } from "./types.js";
import { playFlashpoint } from "./flashpoint.js";
import { playPush } from "./push.js";
import { mmss, newTeam, playAttack, playRound, type AttackPlay, type Form, type Keyframe, type Line } from "./tick.js";

export type Side = 1 | 2;
export interface Attack { progress: number[]; time: number } // progress per phase (points or distance); time banked in seconds
export interface MapResult {
  n: number; mode: Mode; map: string; tiebreak: boolean;
  lineup1: string[]; lineup2: string[]; strength1: number; strength2: number;
  /** The hero each player of lineup1 / lineup2 plays on this map (commissioner 2026-12-16; shown only, no effect on results). */
  heroes1?: string[]; heroes2?: string[];
  /** P(team 2 wins a draw), the sheet's 1/(1+10^((T1-T2)/400)) */
  p2: number;
  winner: Side | 0; // 0 = draw
  rounds?: Side[]; // Control: who won each round; Flashpoint: who captured each point
  push?: [number, number]; // Push: metres each team's barricade was pushed
  attack1?: Attack; attack2?: Attack; // Assault, Hybrid, Escort
  /** Time bank rounds, when both teams cleared the map (league.timeBank): each round's attacks, team 1's then team 2's
   * (null = that team had no time and did not attack). */
  extra?: { a1: Attack | null; a2: Attack | null }[];
  /** Fight-by-fight engine only: the map as it happened (seconds from the map's start) and how long it took. */
  frames?: Keyframe[]; dur?: number;
  /** Fight-by-fight engine only, PRIVATE (never published): each player's sim stats for this map, team 1 then team 2. */
  simStats?: { name: string; line: Line }[][];
}
export interface MatchResult { team1: string; team2: string; maps: MapResult[]; wins1: number; wins2: number; winner: Side }

/** The fixed order of modes (A2:A6 and row 2 of the block). Push and Flashpoint can be played (fightMap), but no match picks
 * them: the commissioner kept this order when they were built (2026-12-23). */
export const MODE_ORDER: Mode[] = ["Control", "Assault", "Hybrid", "Escort", "Control"];

/** min(TIME(0,0,RAND()*395) x3): time banked by a team that completed the map, whole seconds. */
function bankTime(rng: Rng): number {
  return Math.min(Math.floor(rng() * 395), Math.floor(rng() * 395), Math.floor(rng() * 395));
}

/** LARGE(Index!E<mode rows>, k) with Index!E = RAND(): the mode's maps in a random order. */
function shuffledPool(league: League, mode: Mode, rng: Rng): MapInfo[] {
  const pool = league.maps.filter((m) => m.mode === mode && m.inPool).map((m) => ({ m, r: rng() }));
  if (!pool.length) throw new Error(`The Maps tab has no ${mode} map in the match pool.`);
  return pool.sort((a, b) => b.r - a.r).map((x) => x.m);
}

/** Picks the maps: A2:A5 = RANDBETWEEN(1,4); A6 = A2+1 (wrapping), so map 5 is never map 1. Also a third Control map for a tiebreak. */
export function pickMaps(league: League, rng: Rng): { maps: MapInfo[]; tiebreak: MapInfo } {
  const control = shuffledPool(league, "Control", rng), assault = shuffledPool(league, "Assault", rng);
  const hybrid = shuffledPool(league, "Hybrid", rng), escort = shuffledPool(league, "Escort", rng);
  const pick = (pool: MapInfo[]) => pool[(randBetween(rng, 1, 4) - 1) % pool.length]!;
  const k1 = (randBetween(rng, 1, 4) - 1) % control.length;
  const k5 = (k1 + 1) % control.length;
  const used = new Set([k1, k5]);
  const kt = control.findIndex((_, i) => !used.has(i));
  const maps = [control[k1]!, pick(assault), pick(hybrid), pick(escort), control[k5]!];
  // Best of 7 (League.firstTo 4): maps 6 and 7 carry on the order (Assault, then Hybrid), each a map not played yet in the
  // match. Drawn after everything above, so a best-of-5 match picks exactly the maps it always did.
  if ((league.firstTo ?? 3) > 3) {
    const other = (pool: MapInfo[], than: MapInfo) => { const rest = pool.filter((m) => m !== than); return rest.length ? rest[(randBetween(rng, 1, 4) - 1) % rest.length]! : than; };
    maps.push(other(assault, maps[1]!), other(hybrid, maps[2]!));
  }
  return { maps, tiebreak: control[kt >= 0 ? kt : k1]! };
}

const sumStrength = (ps: Player[], league: League) => ps.reduce((s, p) => s + realScore(p, league.weights), 0);

/** Control (H3:I5 for map 1, J14:K16 for map 5): best of 3 rounds, each IF(RAND()>p, team 1, team 2). */
function control(p2: number, rng: Rng): { winner: Side; rounds: Side[] } {
  const r = (): Side => (rng() > p2 ? 1 : 2);
  const rounds = [r(), r()];
  if (rounds[0] !== rounds[1]) rounds.push(r());
  const ones = rounds.filter((x) => x === 1).length;
  return { winner: ones >= 2 ? 1 : 2, rounds };
}

/** IF(RAND() beats p, 3, ROUNDDOWN(RAND()*3)): 3 = the point was taken, else 0-2 ticks of progress. */
function pointOrTicks(rng: Rng, team1: boolean, p2: number): number {
  const ok = team1 ? rng() > p2 : rng() < p2;
  return ok ? 3 : Math.floor(rng() * 3);
}

/** Assault (H7:I12). */
function assault(p2: number, rng: Rng): { a1: Attack; a2: Attack } {
  const t1a = pointOrTicks(rng, true, p2); // I7
  const t1b = t1a === 3 ? pointOrTicks(rng, true, p2) : null; // I8
  const t1time = t1b === 3 ? bankTime(rng) : 0; // I9
  const t2a = pointOrTicks(rng, false, p2); // I10
  const t2b = t2a > t1a ? null : t2a === 3 ? pointOrTicks(rng, false, p2) : null; // I11
  const t2time = t2b === 3 ? bankTime(rng) : 0; // I12
  return {
    a1: { progress: t1b === null ? [t1a] : [t1a, t1b], time: t1time },
    a2: { progress: t2b === null ? [t2a] : [t2a, t2b], time: t2time },
  };
}

/** round(IF(RAND() beats p, full, RAND()*full), 2): distance pushed in one leg. */
function leg(rng: Rng, beats: boolean, full: number): number {
  return sheetRound(beats ? full : rng() * full, 2);
}

/** Hybrid (H14:I17 team 1, J3:K5 + I18 team 2). B17/B18 = the map's two distances. */
function hybrid(p2: number, d: number[], rng: Rng): { a1: Attack; a2: Attack } {
  const [b17 = 0, b18 = 0] = d;
  const i14 = pointOrTicks(rng, true, p2); // I14
  const i15 = i14 < 3 ? 0 : leg(rng, rng() > p2, b17); // I15
  const i16 = i15 === b17 ? leg(rng, rng() > p2, b18) : null; // I16
  const i17 = i16 === b18 ? bankTime(rng) : 0; // I17
  const k3 = pointOrTicks(rng, false, p2); // K3
  // K4 and K5: the sheet had RAND()>p (team 1's direction) and, for K5, map 4's chance (A14). Fixed on the
  // commissioner's word (2026-12-09): team 2's legs use RAND()<p with this map's own chance, like every other team-2 roll.
  const k4 = k3 < 3 ? 0 : leg(rng, rng() < p2, b17);
  const k5 = k4 === b17 ? leg(rng, rng() < p2, b18) : null;
  const i18 = k5 === b18 ? bankTime(rng) : 0; // I18
  return {
    a1: { progress: i16 === null ? [i14, i15] : [i14, i15, i16], time: i17 },
    a2: { progress: k5 === null ? [k3, k4] : [k3, k4, k5], time: i18 },
  };
}

/** Escort (K7:K12, K17:K18). C17:E17 = the map's three distances. */
function escort(p2: number, d: number[], rng: Rng): { a1: Attack; a2: Attack } {
  const [c = 0, dd = 0, e = 0] = d;
  const k7 = leg(rng, rng() > p2, c);
  const k8 = k7 === c ? leg(rng, rng() > p2, dd) : null;
  const k9 = k8 === dd ? leg(rng, rng() > p2, e) : null;
  const k17 = k9 === e ? bankTime(rng) : 0;
  const k10 = leg(rng, rng() < p2, c);
  const k11 = k10 === c ? leg(rng, rng() < p2, dd) : null;
  const k12 = k11 === dd ? leg(rng, rng() < p2, e) : null;
  const k18 = k12 === e ? bankTime(rng) : 0;
  const prog = (...xs: (number | null)[]) => xs.filter((x): x is number => x !== null);
  return { a1: { progress: prog(k7, k8, k9), time: k17 }, a2: { progress: prog(k10, k11, k12), time: k18 } };
}

/** More progress wins (Hybrid: the point first, then distance), then more time banked; otherwise a draw. */
export function compareAttacks(mode: Mode, a1: Attack, a2: Attack): Side | 0 {
  const sum = (xs: number[]) => sheetRound(xs.reduce((s, x) => s + x, 0), 2);
  const keys = (a: Attack) => (mode === "Hybrid" ? [a.progress[0] ?? 0, sum(a.progress.slice(1)), a.time] : [sum(a.progress), a.time]);
  const k1 = keys(a1), k2 = keys(a2);
  for (let i = 0; i < k1.length; i++) {
    if (k1[i]! > k2[i]!) return 1;
    if (k1[i]! < k2[i]!) return 2;
  }
  return 0;
}

const ROUND_GAP = 45;
/** Seconds between two attacks (sides swap, or a time bank round is set up) when the league doesn't say (League.swapGap). */
const SWAP = 60;

/** Assault: time added for taking point A in a time bank round (Overwatch 1 competitive); other bonuses are not given. */
const EXTRA_BONUS: Record<string, number[]> = { Assault: [30] };
const MIN_BANK = 60;

/**
 * Time bank rounds (commissioner 2026-12-21, from the Overwatch wiki's competitive rules), played when both teams cleared
 * the map, before each extra round:
 *  - The team with less time left attacks first; checkpoints add no time (Assault point A adds 0:30).
 *  - Both teams 2:00 or more: both lose the same time until the lower one is at 2:00.
 *  - Lower team 1:00-1:59: no change.
 *  - Lower team under 1:00 (0:00 included): it is raised to 1:00 and the other team gets the same time added; so both at
 *    0:00 get 1:00 each, and a 0:00 team against one under 1:00 gets 1:00 and the other +1:00.
 *  - One team at 0:00 and the other 1:00 or more, Hybrid and Assault: only the team with time attacks; one tick (33.3%)
 *    on the first point wins the map, else a draw. On Escort both always attack (the rule above).
 *  - Within a round the second attacker wins the moment it passes the first; winning on partial progress needs more
 *    progress than the other team and at least one tick (33.3%), so the same progress is a draw; if both clear again,
 *    another round with the time they have left.
 */
function timeBankRounds(mode: Mode, info: MapInfo, names: [string, string], teams: [ReturnType<typeof newTeam>, ReturnType<typeof newTeam>],
  league: League, rng: Rng, t0: number, bank0: [number, number]): { winner: Side | 0; extra: { a1: Attack | null; a2: Attack | null }[]; frames: Keyframe[]; end: number } {
  const frames: Keyframe[] = [], extra: { a1: Attack | null; a2: Attack | null }[] = [];
  const cmp = (a: Attack, b: Attack) => compareAttacks(mode, { ...a, time: 0 }, { ...b, time: 0 });
  const bonus = EXTRA_BONUS[mode] ?? [], swap = league.swapGap ?? SWAP;
  let bank: [number, number] = [Math.round(bank0[0]), Math.round(bank0[1])], t = t0;
  const last = (): Keyframe => frames[frames.length - 1]!;
  for (let xr = 1; xr <= 12; xr++) {
    const lo = Math.min(...bank), hi = Math.max(...bank);
    // One team finished on overtime (0:00) and the other has 1:00 or more: on Hybrid and Assault only the team with time
    // attacks, and one tick (33.3%) on the first point wins the map; otherwise a draw. On Escort both always attack.
    const solo = lo <= 0 && hi >= MIN_BANK && mode !== "Escort";
    if (!solo) {
      if (lo >= 2 * MIN_BANK) bank = [bank[0] - (lo - 2 * MIN_BANK), bank[1] - (lo - 2 * MIN_BANK)]; // both 2:00+: lower down to 2:00
      else if (lo < MIN_BANK) bank = [bank[0] + (MIN_BANK - lo), bank[1] + (MIN_BANK - lo)]; // lower up to 1:00 (0:00 too), the other gets the same
    }
    // Who attacks first: less time left (a tie: team 1, the higher seed, as in round 1).
    const first: Side = bank[1] < bank[0] ? 2 : 1, second: Side = (3 - first) as Side;
    t += swap;
    const soloSide: Side = bank[0] > bank[1] ? 1 : 2;
    const opener = solo ? `Time bank round ${xr}: only ${names[soloSide - 1]} have time left (${mmss(hi)}); one tick on the first point wins the map.`
      : `Time bank round ${xr}: ${names[first - 1]} ${mmss(bank[first - 1]!)}, ${names[second - 1]} ${mmss(bank[second - 1]!)}.`;
    const play = (side: Side, at: number, other: [number, number], beat: Attack | null): AttackPlay =>
      playAttack(mode, info, side, names, teams[side - 1]!, teams[2 - side]!, league.weights, at, rng, other, beat, cmp, league.lastPointPace,
        { clock: bank[side - 1]!, bonus, xr, xf: solo ? soloSide : first }, league.partialCaps, league.lastStand, league.fightOn);
    if (solo) {
      const none: Attack = { progress: [0], time: 0 };
      const a = play(soloSide, t, [0, 0], none);
      a.frames[0] = { ...a.frames[0]!, x: `${opener} ${a.frames[0]!.x}` };
      frames.push(...a.frames); t = a.end;
      extra.push(soloSide === 1 ? { a1: a.attack, a2: null } : { a1: null, a2: a.attack });
      const won = cmp(a.attack, none) === 1;
      if (!won) frames.push({ t: t + 1, x: "No tick on the first point: the map is drawn.", st: { ...last().st, c: "Map drawn" } });
      return { winner: won ? soloSide : 0, extra, frames, end: t + (won ? 0 : 1) };
    }
    const a = play(first, t, [0, 0], null);
    a.frames[0] = { ...a.frames[0]!, x: `${opener} ${a.frames[0]!.x}` };
    frames.push(...a.frames); t = a.end + swap;
    frames.push({ t: a.end + 1, x: "", st: { ...last().st, c: "Teams swap sides" } });
    const fr: [number, number] = first === 1 ? [a.frac, 0] : [0, a.frac];
    const b = play(second, t, fr, a.attack);
    frames.push(...b.frames); t = b.end;
    extra.push(first === 1 ? { a1: a.attack, a2: b.attack } : { a1: b.attack, a2: a.attack });
    if (!(a.completed && b.completed)) {
      const r = cmp(a.attack, b.attack);
      const winner: Side | 0 = r === 1 ? first : r === 2 ? second : 0;
      if (!winner) frames.push({ t: t + 1, x: "Same progress: the map is drawn.", st: { ...last().st, c: "Map drawn" } });
      return { winner, extra, frames, end: t + (winner ? 0 : 1) };
    }
    bank = first === 1 ? [a.attack.time, b.attack.time] : [b.attack.time, a.attack.time];
  }
  frames.push({ t: t + 1, x: "The map is drawn.", st: { ...last().st, c: "Map drawn" } });
  return { winner: 0, extra, frames, end: t + 1 };
}

/** One map, fight by fight (the engine the commissioner chose on 2026-12-10). */
export function fightMap(mode: Mode, info: MapInfo, team1: string, team2: string, l1: Player[], l2: Player[], league: League, rng: Rng, form?: (p: Player) => Form):
  Pick<MapResult, "winner" | "rounds" | "push" | "attack1" | "attack2" | "extra" | "frames" | "dur" | "simStats"> {
  const meta = league.noSigBonus ? undefined : league.heroMeta, t1 = newTeam(l1, form, meta), t2 = newTeam(l2, form, meta), names: [string, string] = [team1, team2];
  const frames: Keyframe[] = [];
  let out: Pick<MapResult, "winner" | "rounds" | "push" | "attack1" | "attack2" | "extra">;
  let t = 0;
  if (mode === "Control") {
    const won: [number, number] = [0, 0], rounds: Side[] = [];
    for (let n = 1; won[0] < 2 && won[1] < 2; n++) {
      const rp = playRound(n, names, t1, t2, league.weights, won, t, rng, league.partialCaps, league.lastStand, league.fightOn);
      frames.push(...rp.frames);
      won[rp.winner - 1] = won[rp.winner - 1]! + 1; rounds.push(rp.winner);
      const pct = (x: number) => Math.round(Math.min(100, x));
      frames.push({ t: rp.end, x: `${names[rp.winner - 1]} win round ${n} (${pct(rp.cp[0])}%–${pct(rp.cp[1])}%).`, st: { ...rp.frames[rp.frames.length - 1]!.st, r: [won[0], won[1]], c: "Round over" } });
      t = rp.end + ROUND_GAP;
    }
    t -= ROUND_GAP;
    out = { winner: won[0] > won[1] ? 1 : 2, rounds };
  } else if (mode === "Push") {
    const p = playPush(info, names, t1, t2, league.weights, rng);
    frames.push(...p.frames); t = p.end;
    out = { winner: p.winner, push: p.dist };
  } else if (mode === "Flashpoint") {
    const p = playFlashpoint(info, names, t1, t2, league.weights, rng);
    frames.push(...p.frames); t = p.end;
    out = { winner: p.winner, rounds: p.points };
  } else {
    const cmp = (a: Attack, b: Attack) => compareAttacks(mode, a, b);
    const one = playAttack(mode, info, 1, names, t1, t2, league.weights, 0, rng, [0, 0], null, cmp, league.lastPointPace, undefined, league.partialCaps, league.lastStand, league.fightOn);
    frames.push(...one.frames);
    t = one.end + (league.swapGap ?? SWAP);
    frames.push({ t: one.end + 1, x: "", st: { ...one.frames[one.frames.length - 1]!.st, c: "Teams swap sides" } });
    const two = playAttack(mode, info, 2, names, t2, t1, league.weights, t, rng, [one.frac, 0], one.attack, cmp, league.lastPointPace, undefined, league.partialCaps, league.lastStand, league.fightOn);
    frames.push(...two.frames);
    t = two.end;
    out = { winner: compareAttacks(mode, one.attack, two.attack), attack1: one.attack, attack2: two.attack };
    if (league.timeBank && one.completed && two.completed) {
      const tb = timeBankRounds(mode, info, names, [t1, t2], league, rng, t, [one.attack.time, two.attack.time]);
      frames.push(...tb.frames); t = tb.end;
      out = { ...out, winner: tb.winner, extra: tb.extra };
    }
  }
  const stats = (team: typeof t1) => team.players.map((p, i) => ({ name: p.name, line: team.totals[i]! }));
  return { ...out, frames, dur: t, simStats: [stats(t1), stats(t2)] };
}

export type EngineKind = "fights" | "sheet";

/** Plays a match between team 1 and team 2 (the two teams of the block, B2 and B10). `engine`: "fights" (fight by fight,
 * the default since 2026-12-10) or "sheet" (one roll per phase, as The Process did; kept for comparison). `form`: each player's
 * form on the match day (see dayForm); without it everyone plays to their usual lines. `heroSeed`: seeds the hero picks
 * (pickHeroes), which never draw from `rng`, so they can't change a result. Pass a private seed for real matches. */
export function playMatch(team1: string, team2: string, league: League, rng: Rng, engine: EngineKind = "fights", form?: (p: Player) => Form, heroSeed = `${team1}|${team2}`): MatchResult {
  const { maps, tiebreak } = pickMaps(league, rng);
  // The sheet works out every map's line-ups and chances up front (C3:G10, A8:A16).
  const setup = (m: MapInfo) => {
    const l1 = lineupFor(team1, m.name, league, rng), l2 = lineupFor(team2, m.name, league, rng);
    const s1 = sumStrength(l1, league), s2 = sumStrength(l2, league);
    return { m, l1, l2, s1, s2, p2: 1 / (1 + 10 ** ((s1 - s2) / 400)) };
  };
  const plan = maps.map(setup);
  const out: MapResult[] = [];
  let w1 = 0, w2 = 0;
  const play = (i: number, s: ReturnType<typeof setup>, isTiebreak: boolean) => {
    const n = out.length + 1, hr = makeRng(`heroes|${heroSeed}|${n}|${s.m.name}`);
    const base = { n, mode: s.m.mode, map: s.m.name, tiebreak: isTiebreak, lineup1: s.l1.map((p) => p.name), lineup2: s.l2.map((p) => p.name), strength1: s.s1, strength2: s.s2, p2: s.p2,
      heroes1: pickHeroes(s.l1, SUB_ROLES, league.heroMeta, hr), heroes2: pickHeroes(s.l2, SUB_ROLES, league.heroMeta, hr) };
    let r: MapResult;
    if (engine === "fights") r = { ...base, ...fightMap(s.m.mode, s.m, team1, team2, s.l1, s.l2, league, rng, form) };
    else if (s.m.mode === "Control") { const c = control(s.p2, rng); r = { ...base, winner: c.winner, rounds: c.rounds }; }
    else if (s.m.mode === "Push" || s.m.mode === "Flashpoint") throw new Error(`The sheet engine has no rules for ${s.m.mode}.`);
    else {
      const a = s.m.mode === "Assault" ? assault(s.p2, rng) : s.m.mode === "Hybrid" ? hybrid(s.p2, s.m.distances, rng) : escort(s.p2, s.m.distances, rng);
      r = { ...base, winner: compareAttacks(s.m.mode, a.a1, a.a2), attack1: a.a1, attack2: a.a2 };
    }
    if (r.winner === 1) w1++; else if (r.winner === 2) w2++;
    out.push(r);
    void i;
  };
  const need = league.firstTo ?? 3;
  for (let i = 0; i < plan.length && w1 < need && w2 < need; i++) play(i, plan[i]!, false);
  // 2-2 (or any level score) after all the maps (five, or seven): one tiebreak Control map. If that is somehow level too, keep playing Control.
  while (w1 === w2) play(out.length, setup(tiebreak), true);
  return { team1, team2, maps: out, wins1: w1, wins2: w2, winner: w1 > w2 ? 1 : 2 };
}
