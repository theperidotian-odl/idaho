// The data the match engine needs, as read from the Command Center.

export type Role = "Tank" | "Damage" | "Support";
export const SUB_ROLES = ["Damage 1", "Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2"] as const;
export type SubRole = (typeof SUB_ROLES)[number];
export type Mode = "Control" | "Assault" | "Hybrid" | "Escort" | "Push" | "Flashpoint";

/** Players tab: the stat lines are the backend's Sim Stats columns B:M. */
export interface Player {
  id: string; name: string; nation: string; region: string; role: Role;
  clubTeam: string; olympicsTeam: string;
  maxElims: number; maxAssists: number; maxDeaths: number; maxDamage: number; maxHealing: number; maxMitigated: number;
  /** The Median stat lines (a typical map). Optional: when the sheet has no Median columns, the Max line is used. */
  med?: { elims: number; assists: number; deaths: number; damage: number; healing: number; mitigated: number };
  heroes: string[]; subRoleOverride: string;
  /** Stat mechanics (commissioner, 2026-12-11), from the Players tab. `roleMax`: the Role Max column, the best map score
   * the player can put up (Drift, Degradation, Ceiling and the 200 cap already in it); the stat lines are scaled to it when
   * the league is read. `floor`: the Floor column as a share of the max (Floor 50 = 0.25). Both absent on older sheets. */
  roleMax?: number; floor?: number;
  /** Players tab Birthday (YYYY-MM-DD), "" when blank. Used by ranked (13 and older only). */
  birthday?: string;
}

/** Role weights tab: elims, assists and deaths are multiplied; damage, healing and mitigated are divided. */
export interface RoleWeights { elims: number; assists: number; deaths: number; damage: number; healing: number; mitigated: number }

/** speeds: the payload's speed range in metres per second (Maps tab Min/Max speed), for Escort and Hybrid timing. */
/** capture: Hybrid point capture time in seconds with one attacker. pauses: seconds the payload waits before it can move
 * [after the point (or at the start), at the checkpoint, at the door partway along the last leg]. */
export interface MapInfo { name: string; mode: Mode; distances: number[]; inPool: boolean; speeds?: [number, number]; capture?: number; pauses?: [number, number, number] }

/** Line-ups tab: one row per competition, team and slot. `tested`: the player testing put in this slot, by map (written by
 * the line-ups job); `override`: a name typed in the map's "override" column, which wins. `fallback`: the old tab's single
 * Lineup column (before testing). Only filled cells are kept. */
export interface LineupRow { competition: string; team: string; slot: SubRole; tested: Record<string, string>; override: Record<string, string>; fallback: string }

export interface League {
  players: Player[];
  weights: Record<Role, RoleWeights>;
  heroMeta: Record<string, string>; // hero -> sub-role ("" when the hero is off-meta)
  maps: MapInfo[];
  lineups: LineupRow[];
  /** The competition being played: picks that competition's rows of the Line-ups tab. */
  competition?: string;
  /** Gaps between fights on an attack's LAST point or leg (Assault point B, the last leg of Escort and Hybrid), as a share of
   * the usual gaps: below 1 = fights come sooner (commissioner 2026-12-20). Missing = 1 (matches played before the change). */
  lastPointPace?: number;
  /** Overwatch 1 competitive time bank rounds when both teams clear an attack map (commissioner 2026-12-21, from the
   * Contenders semifinals on). Missing = the older rule (more time banked wins on the spot). */
  timeBank?: boolean;
  /** Captures can stop partway, tuned to the real league (commissioner 2026-12-23): beaten defenders often run back and touch
   * the point before it is taken (Assault, Hybrid's first point, Control), and on Assault point B the defenders' spawn is
   * close. Missing = the older rules, where a won fight nearly always meant a full capture. */
  partialCaps?: boolean;
  /** Seconds between two attacks on an attack map (sides swap, or a time bank round is set up). Missing = 60, as before
   * 2026-12-23. It only moves the clock: no dice are involved, so it can't change a result. */
  swapGap?: number;
  /** The last fight of a map (commissioner 2026-12-30): when a regroup would outlast the clock (or in overtime), neither
   * side sits back. The survivors of a lost fight stay on the objective and fight on, and the dead run straight back in.
   * Control: the same when the holders would finish the round before the losers regroup. Missing = the older rules. */
  lastStand?: boolean;
  /** Regroups only with 2 or fewer players standing (commissioner 2026-12-30): a side that loses a fight with 3+ still up stays
   * on the objective and fights on (attack maps and Control). Missing = the older rules (attackers always regroup). */
  fightOn?: boolean;
  /** Ranked games (commissioner 2026-12-29): no Sig Heroes bonus or penalty. Missing = the bonus applies, as in every match. */
  noSigBonus?: boolean;
  /** Maps to win the match (commissioner 2026-12-30: the Olympics medal matches are best of 7, first to 4). Missing = 3. */
  firstTo?: number;
}
