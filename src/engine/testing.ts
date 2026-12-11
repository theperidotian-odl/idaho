// Map line-ups by testing (commissioner, 2026-12-10). At the start of a competition (Contenders = groups + playoffs; the
// Olympics; each Overwatch League stage), every player on a team rolls one raw map line per map: each stat a draw from
// their own median and max (no daily form), scored with their role's weights. On each map, each sub-role slot goes to the
// best-scoring player of that sub-role, so a weaker player can win a spot by testing well. The rolls are seeded by the
// secret, so they are never written anywhere and cannot be worked out; only the chosen line-ups are stored.
import type { League, Player, RoleWeights, SubRole } from "./types.js";
import { SUB_ROLES } from "./types.js";
import { FIGHTS_PER_MAP, fightScore, linesOf, statDraw, type Line } from "./tick.js";
import { scalePlayer, sigFactor, subRole } from "./ratings.js";
import type { Rng } from "../rng.js";

const KEYS = ["elims", "assists", "deaths", "damage", "healing", "mitigated"] as const;

/** One raw map for a player, rolled as the engine rolls a map (a typical map's worth of fights, each stat drawn on
 * [0, max] around the median), without the day's form; scored with the role weights. */
export function testScore(p: Player, w: RoleWeights, rng: Rng, heroMeta?: Record<string, string>): number {
  const l = linesOf(heroMeta ? scalePlayer(p, sigFactor(p, subRole(p, heroMeta), heroMeta)) : p), x = { elims: 0, assists: 0, deaths: 0, damage: 0, healing: 0, mitigated: 0 } as Line;
  for (let f = 0; f < FIGHTS_PER_MAP; f++) for (const k of KEYS) x[k] += statDraw(l.med[k], l.max[k], rng, undefined, l.lo, k === "deaths");
  return fightScore(x, w);
}

/**
 * The six for one map, in slot order (Damage 1, Damage 2, Tank 1, Tank 2, Support 1, Support 2): each slot first goes to
 * the best-tested player of that sub-role; a slot nobody of that sub-role can fill goes to the best-tested player left in
 * the same role. Returns null when the team can't field two of each role.
 */
export function pickLineup(roster: Player[], score: (p: Player) => number, heroMeta: Record<string, string>): Player[] | null {
  const pool = roster.map((p) => ({ p, sub: subRole(p, heroMeta), s: score(p) })).sort((a, b) => b.s - a.s);
  const used = new Set<string>(), out = new Map<SubRole, Player>();
  for (const slot of SUB_ROLES) {
    const best = pool.find((x) => !used.has(x.p.id) && x.sub === slot);
    if (best) { out.set(slot, best.p); used.add(best.p.id); }
  }
  for (const slot of SUB_ROLES) {
    if (out.has(slot)) continue;
    const role = slot.split(" ")[0];
    const best = pool.find((x) => !used.has(x.p.id) && x.p.role === role);
    if (!best) return null;
    out.set(slot, best.p); used.add(best.p.id);
  }
  return SUB_ROLES.map((s) => out.get(s)!);
}

/** A team's testing for one competition: the line-up on every map given, seeded by secret, competition, team, map and player. */
export function testTeam(roster: Player[], maps: string[], competition: string, team: string, secret: string, league: League,
  makeRng: (seed: string) => Rng): Record<string, Player[]> | null {
  const out: Record<string, Player[]> = {};
  for (const map of maps) {
    const memo = new Map<string, number>();
    const score = (p: Player) => {
      let s = memo.get(p.id);
      if (s === undefined) { s = testScore(p, league.weights[p.role], makeRng(`${secret}|test|${competition}|${team}|${map}|${p.id}`), league.heroMeta); memo.set(p.id, s); }
      return s;
    };
    const l = pickLineup(roster, score, league.heroMeta);
    if (!l) return null;
    out[map] = l;
  }
  return out;
}
