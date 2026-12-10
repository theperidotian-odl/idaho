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
