// Push (commissioner, 2026-12-23): one robot (TS-1) in the middle of the map and a barricade for each team. The team that
// controls the robot has it walk to their barricade and push it toward the enemy spawn; the longest push wins.
//
// Overwatch rules used (2026-12-23):
//  - The robot unlocks after 30 s; the clock is Competitive's 10:00 (Overwatch wiki).
//  - Pushing a barricade: 1.125 m/s with one player near the robot, 1.2375 with two, 1.35 with three or more (Blizzard patch
//    notes, 2026-12-08). Between barricades it runs about 5 m/s, however many are near it. It stops while both teams are on it.
//  - A team's first time at their checkpoint stops the robot for 8 s (New Queen Street 12). Every time the robot passes it, the
//    defenders' dead respawn 3 s later and the pushing team's forward spawn opens (+2 s to respawn, a shorter walk) until the
//    robot is back at the middle.
//  - Overtime at 0:00 if the team that is behind controls or contests the robot: it ends when they lose it, and they win the
//    moment they pass the other team's distance. Pushing a barricade all the way wins at once.
// Fights, respawns and regrouping are the same as on the attack maps (tick.ts).
import type { Rng } from "../rng.js";
import type { MapInfo, Role, RoleWeights } from "./types.js";
import { between, deathTimes, fight, GATHER, type Act, type Death, type FightTeam, type Keyframe, type Line, type MapState, type Side } from "./tick.js";

export const PUSH_CLOCK = 600;
const UNLOCK = 30, SPEEDS: [number, number] = [1.125, 1.35], ROBOT_RUN = 5, FORWARD_WAIT = 2;
/** Seconds until the defenders' dead are back up once the robot passes a checkpoint. */
const CHECKPOINT_RESPAWN = 3;
/** Per map (the commissioner asked for real data, 2026-12-23):
 *  - checkpoint: metres from the middle to a team's checkpoint, and stop: seconds the robot waits there. Overwatch wiki map
 *    pages. The Maps tab holds only the whole distance; its Pause 1 column wins over the stop here.
 *  - walk: seconds from a team's spawn to the middle. Timed by a player with Soldier: 76 (Blizzard forums topic 757632,
 *    December 2022) for all but Runasapi, which is newer: ESTIMATE, the average of the other three.
 *  - forward: seconds from the forward spawn to the robot. New Queen Street is timed (7-8 s, note.com/yamashita_eee, May 2023);
 *    the others are ESTIMATES, the same share of their walk. */
interface Route { checkpoint: number; stop: number; walk: number; forward: number }
const ROUTES: Record<string, Route> = {
  Colosseo: { checkpoint: 66.43, stop: 8, walk: 18, forward: 11 },
  Esperanca: { checkpoint: 53.55, stop: 8, walk: 12, forward: 7.5 },
  "New Queen Street": { checkpoint: 57.18, stop: 12, walk: 12, forward: 7.5 },
  Runasapi: { checkpoint: 55.53, stop: 8, walk: 14, forward: 9 },
};
const SHORTEST_WALK = 4;
/** A Push map that isn't listed gets typical values. */
function routeOf(info: MapInfo | undefined): Route {
  return ROUTES[(info?.name ?? "").replace("ç", "c")] ?? { checkpoint: (info?.distances[0] ?? 140) * 0.42, stop: 8, walk: 14, forward: 9 };
}

/** The two stretches of a team's route: middle to checkpoint, checkpoint to the end. */
export function pushLegs(info: MapInfo | undefined): [number, number] {
  const total = info?.distances[0] ?? 140, cp = routeOf(info).checkpoint;
  return [cp, Math.round((total - cp) * 100) / 100];
}

export interface PushPlay { winner: Side | 0; dist: [number, number]; frames: Keyframe[]; end: number }

export function playPush(info: MapInfo, names: [string, string], t1: FightTeam, t2: FightTeam, weights: Record<Role, RoleWeights>, rng: Rng): PushPlay {
  const [cp, rest] = pushLegs(info), total = cp + rest, route = routeOf(info), stop = info.pauses?.[0] || route.stop;
  const [slow, fast] = info.speeds ?? SPEEDS;
  const speed = (n: number) => (n >= 3 ? fast : n === 2 ? (slow + fast) / 2 : n === 1 ? slow : 0);
  const frames: Keyframe[] = [];
  const best: [number, number] = [0, 0], reached = [false, false], forward = [false, false];
  const onAt: number[][] = [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]];
  let t = 0, clock = PUSH_CLOCK, running = false, over = false, ot = false, x = 0, owner: Side | 0 = 0, hold = 0;
  let status = `Robot unlocks in ${UNLOCK} s`, acts: [Act, Act] = ["", ""], pend: { s: [Line[], Line[]]; f0: number; k: Death[] } | null = null;
  let lastDeaths: Death[] = [];
  const other = (s: Side) => (3 - s) as Side;
  /** How far onto the enemy's side the robot is, as `s` sees it. */
  const depth = (s: Side) => (s === 1 ? x : -x);
  const onRobot = (s: Side) => onAt[s - 1]!.filter((v) => v <= t).length;
  /** The leader so far, 0 when level. */
  const leader = (): Side | 0 => (best[0] > best[1] ? 1 : best[1] > best[0] ? 2 : 0);
  /** Seconds from respawning to being back on the robot. The two spawns are at the two ends of the route, so with the robot in
   * the middle it is the map's walk, at the enemy's end twice that, and next to nothing at a team's own end. An open forward
   * spawn sits near the fighting, so it is about the same walk wherever the robot is. */
  const walk = (s: Side) => { const w = route.walk * (1 + depth(s) / total); return Math.round(Math.max(SHORTEST_WALK, forward[s - 1] ? Math.min(w, route.forward) : w)); };
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const set = (s: Side, own: Act, foe: Act) => { acts = s === 1 ? [own, foe] : [foe, own]; };
  const snap = (text = "") => {
    const st: MapState = { pu: { x: r2(x) + 0, b: [r2(best[0]), r2(best[1])] }, o: owner, c: status, w: [acts[0], acts[1]],
      ck: ot ? { l: 0 } : running && !over ? { e: t + clock } : { l: Math.max(0, clock) } };
    if (ot) st.ot = true;
    if (hold > 0 && !over) st.hu = t + hold;
    const last = frames[frames.length - 1];
    if (last && last.t === t && !text && !last.x && !last.s) frames.pop(); // same second: keep the newest state
    frames.push({ t, x: text, st, ...(pend ? pend : {}) }); pend = null;
  };
  const moving = () => {
    const s = owner as Side;
    status = hold > 0 ? "Robot stopped at the checkpoint" : depth(s) < best[s - 1]! - 1e-9 ? `Robot heading to ${names[s - 1]}'s barricade` : "Pushing the barricade";
  };

  snap();
  t += UNLOCK; running = true; status = "Robot unlocked"; snap();
  type Regime = "arrive" | "move" | "held" | "fight";
  let regime: Regime = "arrive", left = Math.round(between(rng, 4, 10)), fStart = t, heldBy: Side | 0 = 0, pace = 0;

  /** One second of the robot moving for the team controlling it. */
  const move = () => {
    const s = owner as Side, foe = other(s), was = depth(s), mine = best[s - 1]!;
    if (hold > 0) { hold--; if (hold === 0) { moving(); snap(); } return; }
    const walking = was < mine - 1e-9, v = walking ? ROBOT_RUN : speed(onRobot(s));
    if (!walking && v !== pace) { pace = v; snap(); } // the page moves the robot evenly between frames, so mark each change of speed
    let now = Math.min(walking ? mine : total, was + v);
    const passes = was < cp && now >= cp, first = passes && !reached[s - 1];
    if (first) now = cp;
    x = s === 1 ? now : -now;
    if (!walking) best[s - 1] = now;
    if (depth(foe) <= 0) forward[foe - 1] = false;
    if (passes) {
      reached[s - 1] = forward[s - 1] = true;
      for (const d of lastDeaths) if (d[0] === foe && d[3] > t + 1 + CHECKPOINT_RESPAWN) { d[3] = t + 1 + CHECKPOINT_RESPAWN; onAt[foe - 1]![d[1]] = d[3] + walk(foe); if (d.length === 7) d[6] = walk(foe); }
    }
    if (first) hold = stop;
    if (first || (walking && now >= mine - 1e-9)) { t++; clock--; moving(); snap(first ? `${names[s - 1]} reach their checkpoint.` : ""); t--; clock++; }
  };

  for (let guard = 0; guard < 20000 && !over; guard++) {
    if (regime === "move") move(); else if (hold > 0) hold--;
    t++; clock--; left--;
    if (owner && best[owner - 1]! >= total - 1e-9) { over = true; status = "Barricade pushed all the way"; acts = ["", ""]; snap(`${names[owner - 1]} push their barricade all the way.`); break; }
    if (ot && owner && best[owner - 1]! > best[other(owner) - 1]!) { over = true; ot = false; status = "Map won"; acts = ["", ""]; snap(`${names[owner - 1]} pass ${names[other(owner) - 1]}'s distance in overtime.`); break; }
    if (clock <= 0 && !ot) {
      if (regime === "move" && owner === leader()) { over = true; status = "Time is up"; acts = ["", ""]; snap("Time is up."); break; }
      ot = true; clock = 0; if (regime !== "move") status = "Overtime"; snap("Overtime.");
    }
    if (left > 0) continue;
    if (regime !== "fight") {
      left = Math.round(regime === "held" ? between(rng, 5, 9) : between(rng, 8, 14));
      regime = "fight"; status = ot ? "Overtime" : "Contested"; acts = ["F", "F"]; fStart = t; snap();
      continue;
    }
    const gone = (s: Side) => onAt[s - 1]!.map((v) => v > fStart);
    const f = fight(t1, t2, weights, rng, [gone(1), gone(2)]), w = f.winner, l = other(w);
    const k = deathTimes(f.lines, fStart, t, ot, rng, f.kills, [forward[0] ? FORWARD_WAIT : 0, forward[1] ? FORWARD_WAIT : 0]);
    k.forEach((d) => { const wk = walk(d[0]); if (d.length === 6) (d as number[]).push(wk); onAt[d[0] - 1]![d[1]] = Math.max(onAt[d[0] - 1]![d[1]]!, d[3] + wk); });
    lastDeaths = k; pend = { s: f.lines, f0: fStart, k };
    const kw = f.elims[w - 1]!, line = `${names[w - 1]} win the fight (${kw} elim${kw === 1 ? "" : "s"} to ${f.elims[l - 1]!}).`;
    if (ot && w === leader()) { over = true; ot = false; status = "Time is up"; acts = ["", ""]; snap(line); break; }
    if (owner !== w) hold = 0;
    owner = w; pace = 0;
    const down = onAt[l - 1]!.filter((v) => v > t).length;
    if (down <= 2 && heldBy !== l) {
      // Down one or two, the losers stay on the robot once, so it can't move until the next, quicker fight.
      heldBy = l; regime = "held"; left = Math.round(between(rng, 3, 6));
      status = `${names[l - 1]} still on the robot`; set(w, "P", "C");
    } else {
      heldBy = 0; regime = "move"; left = Math.max(8, Math.ceil(Math.max(...onAt[l - 1]!) - t) + Math.round(between(rng, GATHER[0], GATHER[1])));
      moving(); set(w, "P", "R"); if (status === "Pushing the barricade") pace = speed(onRobot(w));
    }
    snap(line);
  }
  const winner = leader(), dist: [number, number] = [r2(best[0]), r2(best[1])];
  return { winner, dist, frames, end: t };
}
