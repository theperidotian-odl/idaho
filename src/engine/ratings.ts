// Player ratings and line-ups, ported from the backend sheet:
//  - "Real" = 'Sim Stats'!BH: the player's Max stat line scored with their role's weights.
//  - Sub-role and meta proficiency = the Meta tab; the line-up score = 'Team Preferences'!F; the default line-up = column H.
import type { League, Player, Role, RoleWeights, SubRole } from "./types.js";
import { SUB_ROLES } from "./types.js";
import type { Rng } from "../rng.js";

/** Google Sheets ROUND: halves go away from zero (Math.round would send -2.5 to -2). */
export function sheetRound(x: number, digits = 0): number {
  const f = 10 ** digits;
  const v = Math.abs(x) * f;
  return (Math.sign(x) * Math.round(v + 1e-9)) / f;
}

/** 'Sim Stats'!AP/AW/BD: round(MaxElims*w)+round(MaxAssists*w)+round(MaxDeaths*w)+round(MaxDamage/w)+round(MaxHealing/w)+round(MaxMitigated/w). */
export function realScore(p: Player, w: Record<Role, RoleWeights>): number {
  const r = w[p.role];
  return sheetRound(p.maxElims * r.elims) + sheetRound(p.maxAssists * r.assists) + sheetRound(p.maxDeaths * r.deaths) +
    sheetRound(p.maxDamage / r.damage) + sheetRound(p.maxHealing / r.healing) + sheetRound(p.maxMitigated / r.mitigated);
}

/** Meta!H:M: for each sub-role, 1 if any of the player's heroes is listed with it (COUNTIFS(...)>0 per hero, summed). */
function metaCounts(p: Player, heroMeta: Record<string, string>): Record<SubRole, number> {
  const out = Object.fromEntries(SUB_ROLES.map((s) => [s, 0])) as Record<SubRole, number>;
  for (const s of SUB_ROLES) out[s] = p.heroes.filter((h) => h && heroMeta[h] === s).length;
  return out;
}

/** Meta!O: the override if set, else the role's sub-role with more meta heroes (ties go to the second one, as IF(a>b,..)). */
export function subRole(p: Player, heroMeta: Record<string, string>): SubRole {
  if ((SUB_ROLES as readonly string[]).includes(p.subRoleOverride)) return p.subRoleOverride as SubRole;
  const c = metaCounts(p, heroMeta);
  if (p.role === "Damage") return c["Damage 1"] > c["Damage 2"] ? "Damage 1" : "Damage 2";
  if (p.role === "Tank") return c["Tank 1"] > c["Tank 2"] ? "Tank 1" : "Tank 2";
  return c["Support 1"] > c["Support 2"] ? "Support 1" : "Support 2";
}

/** Meta!Q: SUM(H:M). */
export function metaProficiency(p: Player, heroMeta: Record<string, string>): number {
  return Object.values(metaCounts(p, heroMeta)).reduce((a, b) => a + b, 0);
}

/** 'Team Preferences'!F: round(Real*(1+0.05*MetaProficiency)) + RAND(). */
export function lineupScore(p: Player, league: League, rng: Rng): number {
  return sheetRound(realScore(p, league.weights) * (1 + 0.05 * metaProficiency(p, league.heroMeta))) + rng();
}

/** A team's players: the club team for OWL and Contenders, the Olympics team for national teams. */
export function roster(team: string, league: League): Player[] {
  return league.players.filter((p) => p.clubTeam === team || p.olympicsTeam === team);
}

/**
 * The six players for one map, slot by slot (Damage 1, Damage 2, Tank 1, Tank 2, Support 1, Support 2), from the
 * Line-ups tab rows of the competition being played: the map's override if typed, else the tested player, else the old
 * Lineup column. A team with no usable rows gets 'Team Preferences'!H: the best line-up score for each sub-role.
 */
export function lineupFor(team: string, map: string, league: League, rng: Rng): Player[] {
  const byName = new Map(league.players.map((p) => [p.name, p]));
  const rows = league.lineups.filter((r) => r.team === team && (!league.competition || r.competition === league.competition));
  const names = SUB_ROLES.map((slot) => { const row = rows.find((r) => r.slot === slot); return row ? (row.override[map] || row.tested[map] || row.fallback) : ""; });
  if (names.some(Boolean)) {
    return SUB_ROLES.map((slot, i) => {
      const p = byName.get(names[i]!);
      if (!p) throw new Error(`${team} has no player for ${slot} on ${map} (Line-ups tab: "${names[i]}" is not on the Players tab).`);
      return p;
    });
  }
  const pool = roster(team, league).map((p) => ({ p, sub: subRole(p, league.heroMeta), score: lineupScore(p, league, rng) }));
  return SUB_ROLES.map((slot) => {
    const best = pool.filter((x) => x.sub === slot).sort((a, b) => b.score - a.score)[0];
    if (!best) throw new Error(`${team} has nobody for ${slot}: give a player that sub-role (Players tab) or fill in the Line-ups tab.`);
    return best.p;
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Stat mechanics (commissioner, 2026-12-11)

/** Sig Heroes: each of a player's signature heroes (Hero 1-3) in the meta for the slot they play adds this much; none in
 * the meta takes it away. Players with no signature heroes listed are left as they are. */
export const SIG_BONUS = 0.03;

/** The player with every stat line (max and median) multiplied by `m`, deaths divided by it: a better player also dies less. */
export function scalePlayer(p: Player, m: number): Player {
  if (m === 1) return p;
  const med = p.med && { elims: p.med.elims * m, assists: p.med.assists * m, deaths: p.med.deaths / m, damage: p.med.damage * m, healing: p.med.healing * m, mitigated: p.med.mitigated * m };
  return { ...p, maxElims: p.maxElims * m, maxAssists: p.maxAssists * m, maxDeaths: p.maxDeaths / m, maxDamage: p.maxDamage * m,
    maxHealing: p.maxHealing * m, maxMitigated: p.maxMitigated * m, ...(med ? { med } : {}) };
}

/** Role Max: the factor that makes the player's Max line score their Role Max. With the good stats scaled by f and deaths
 * by 1/f, the score is good*f + deaths/f, so f solves good*f^2 - RoleMax*f + deaths = 0 (deaths count negative). */
export function roleMaxFactor(p: Player, w: Record<Role, RoleWeights>): number {
  if (p.roleMax === undefined) return 1;
  const r = w[p.role];
  const good = p.maxElims * r.elims + p.maxAssists * r.assists + p.maxDamage / r.damage + p.maxHealing / r.healing + p.maxMitigated / r.mitigated;
  const bad = p.maxDeaths * r.deaths;
  if (good <= 0) return 1;
  const target = Math.max(0, p.roleMax);
  return Math.max(0.01, (target + Math.sqrt(target * target - 4 * good * bad)) / (2 * good));
}

/** The player as the engine plays them: stat lines scaled to their Role Max. */
export function applyRoleMax(p: Player, w: Record<Role, RoleWeights>): Player {
  return scalePlayer(p, roleMaxFactor(p, w));
}

/** Sig Heroes multiplier for a player in a slot (Damage 1 etc.), from the Hero meta tab. */
export function sigFactor(p: Player, slot: SubRole, heroMeta: Record<string, string>): number {
  if (!p.heroes.length) return 1;
  const n = p.heroes.filter((h) => heroMeta[h] === slot).length;
  return n > 0 ? 1 + SIG_BONUS * n : 1 - SIG_BONUS;
}
