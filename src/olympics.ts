// The Olympics (commissioner 2026-12-30): 16 national teams in 4 groups of 4 (A-D), one match at a time from 6 AM Eastern.
//   Thu 1/7, Mon 1/11, Fri 1/15: group rounds 1, 2, 3 (all 8 matches of the round each day, 6 AM to 1 PM).
//   Wed 1/20: quarterfinals A1 v D2, B1 v C2, C1 v A2, D1 v B2 at 11 AM, noon, 1 and 2 PM Eastern (9-12 Mountain).
//   Thu 1/21: semifinals at 10 and 11 AM Eastern, winners of QF1 v QF2 and QF3 v QF4, so two teams from one group can only meet again in a medal match.
//   Fri 1/22: medal matches, best of 7 (first to 4 maps): bronze at 10 AM Eastern, gold at 11 (8 and 9 Mountain); gold waits
//             until 5 minutes after the bronze match ends.
// Every other match is first to 3. Group standings: match wins, map difference, head-to-head, a seeded coin (as Contenders).
// Matches start on the hour, even when the one before runs long (the teams are different), except the gold medal match.
// Team 1 is the higher seed in the knockouts (group winner in the quarterfinals, better group record after), else the home
// team of the round robin.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { groupStandings, groupTable, type Match, type Season, type Stage } from "./contenders.js";
import type { Rng } from "./rng.js";
import { subRole } from "./engine/ratings.js";
import { SUB_ROLES, type League, type LineupRow } from "./engine/types.js";
import type { SheetsApi } from "./sheet/api.js";
import type { BrandTeam } from "./teams.js";

export const OLY = "OLY";
export const OLYMPICS_KEY = "olympics";
export const OLYMPICS_NAME = "Olympics";
/** The engine's line-up key (Line-ups tab "Competition") and the Teams tab competition. */
export const OLYMPICS_COMP = "Olympics";
export const OLYMPICS_DATES = ["2027-01-07", "2027-01-11", "2027-01-15", "2027-01-20", "2027-01-21", "2027-01-22"];
export const OLY_GROUPS = ["A", "B", "C", "D"] as const;
export type OlyGroup = (typeof OLY_GROUPS)[number];
export const FIRST_HOUR = 6;
/** Eastern hours (commissioner 2026-12-30, given in Mountain time). Semifinals 10 + 11 AM Eastern (8 + 9 Mountain). */
export const QF_HOUR = 11, MEDAL_HOUR = 10, SF_HOURS: [number, number] = [10, 11];
/** Minutes between a match that ran past the next one's hour and the next match. Medal day: 5 (commissioner). */
export const OLY_WAIT = 10;
export const MEDAL_WAIT = 5;
/** Maps a medal match is played to (best of 7). */
export const MEDAL_FIRST_TO = 4;

export const ABOUT_OLYMPICS = "16 national teams play in four groups of four. The top two from each group reach the quarterfinals (A1 vs D2, B1 vs C2, C1 vs A2, D1 vs B2), then the semifinals and the medal matches. Medal matches are first to 4 maps; all other matches are first to 3.";

/** Single round robin for 4 teams (the same rounds as Contenders). */
const ROUND_ROBIN: [number, number][][] = [[[0, 3], [1, 2]], [[2, 0], [3, 1]], [[0, 1], [2, 3]]];
export const isMedal = (m: Pick<Match, "stage">) => /medal match$/.test(m.stage);
export const firstToOf = (m: Pick<Match, "stage">) => (isMedal(m) ? MEDAL_FIRST_TO : 3);

const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

/** The whole Olympics from its groups (team codes, in draw order). `managed`: the teams with a manager at the draw.
 *  Managed vs managed group matches go as late in the group stage as they can (commissioner 2026-12-30): each group plays
 *  its rounds in the order that puts them latest, and on each day they take the last hours. */
export function olympicsSeason(groups: Record<OlyGroup, string[]>, managed: string[] = []): Season {
  const matches: Match[] = [];
  const at = (day: number, hour: number) => ({ day, date: OLYMPICS_DATES[day]!, hour });
  const human = new Set(managed), hvh = (t: string[], [h, a]: [number, number]) => human.has(t[h]!) && human.has(t[a]!);
  const group: Match[] = [];
  OLY_GROUPS.forEach((g, gi) => {
    const teams = groups[g];
    if (!teams || teams.length !== 4) throw new Error(`The Olympics needs 4 teams in Group ${g}.`);
    // perm[day] = the round-robin round played that day; the first order with the latest managed pairings wins.
    const late = (perm: number[]) => perm.reduce((s, r, day) => s + ROUND_ROBIN[r]!.filter((p) => hvh(teams, p)).length * (day + 1), 0);
    const perm = PERMS.reduce((best, p) => (late(p) > late(best) ? p : best), PERMS[0]!);
    perm.forEach((r, day) => ROUND_ROBIN[r]!.forEach(([h, a], k) => group.push({ id: `OLY-${g}-${day + 1}-${k + 1}`, region: OLY, stage: `Group ${g}`,
      round: day + 1, ...at(day, 0), team1: teams[h]!, team2: teams[a]!, _k: gi * 2 + k, _h: hvh(teams, [h, a]) } as Match)));
  });
  // Each day: the other matches first (group order), then the managed vs managed ones, one an hour from 6 AM.
  for (let day = 0; day < 3; day++) {
    const today = group.filter((m) => m.day === day) as (Match & { _k: number; _h: boolean })[];
    today.sort((x, y) => Number(x._h) - Number(y._h) || x._k - y._k).forEach((m, i) => { m.hour = FIRST_HOUR + i; });
  }
  for (const m of group as (Match & { _k?: number; _h?: boolean })[]) { delete m._k; delete m._h; matches.push(m); }
  const qf: [string, string][] = [["A1", "D2"], ["B1", "C2"], ["C1", "A2"], ["D1", "B2"]];
  qf.forEach(([f1, f2], i) => matches.push({ id: `OLY-QF${i + 1}`, region: OLY, stage: `Quarterfinal ${i + 1}` as Stage, round: 4, ...at(3, QF_HOUR + i), team1: null, team2: null, from1: f1, from2: f2 }));
  matches.push({ id: "OLY-SF1", region: OLY, stage: "Semifinal 1", round: 5, ...at(4, SF_HOURS[0]), team1: null, team2: null, from1: "Winner of Quarterfinal 1", from2: "Winner of Quarterfinal 2" });
  matches.push({ id: "OLY-SF2", region: OLY, stage: "Semifinal 2", round: 5, ...at(4, SF_HOURS[1]), team1: null, team2: null, from1: "Winner of Quarterfinal 3", from2: "Winner of Quarterfinal 4" });
  matches.push({ id: "OLY-BRONZE", region: OLY, stage: "Bronze medal match", round: 6, ...at(5, MEDAL_HOUR), team1: null, team2: null, from1: "Loser of Semifinal 1", from2: "Loser of Semifinal 2" });
  matches.push({ id: "OLY-GOLD", region: OLY, stage: "Gold medal match", round: 7, ...at(5, MEDAL_HOUR + 1), team1: null, team2: null, from1: "Winner of Semifinal 1", from2: "Winner of Semifinal 2" });
  return { dates: OLYMPICS_DATES, groups: {}, olyGroups: groups, matches, key: OLYMPICS_KEY, name: OLYMPICS_NAME, coinKey: OLYMPICS_KEY, playoffWait: OLY_WAIT, format: "olympics" };
}

const winnerOf = (m: Match) => (m.result && m.team1 && m.team2 ? (m.result.wins1 > m.result.wins2 ? m.team1 : m.team2) : null);
const loserOf = (m: Match) => (m.result && m.team1 && m.team2 ? (m.result.wins1 > m.result.wins2 ? m.team2 : m.team1) : null);

/** Fills in the knockout teams once they are known. Returns the updated matches. */
export function fillOlympics(season: Season, coin: (key: string) => Rng): Match[] {
  const ms = season.matches.map((m) => ({ ...m })), groups = season.olyGroups!;
  const place: Record<string, string> = {}, rec = new Map<string, [number, number, number]>(); // team -> [place, wins, diff]
  for (const g of OLY_GROUPS) {
    const games = ms.filter((m) => m.stage === `Group ${g}`);
    if (!games.every((m) => m.result)) continue;
    groupStandings(groups[g], games, coin(`${OLY}|${g}`)).forEach((r, i) => { place[`${g}${i + 1}`] = r.team; rec.set(r.team, [i + 1, r.wins, r.diff]); });
  }
  const get = (stage: string) => ms.find((m) => m.stage === stage)!;
  for (let i = 1; i <= 4; i++) {
    const m = get(`Quarterfinal ${i}`);
    if (!m.team1 && place[m.from1!]) m.team1 = place[m.from1!]!;
    if (!m.team2 && place[m.from2!]) m.team2 = place[m.from2!]!;
  }
  // Team 1 = the higher seed: better group place, then more wins, then map difference; else the first-named side.
  const seedFirst = (a: string, b: string) => {
    const x = rec.get(a) ?? [9, 0, 0], y = rec.get(b) ?? [9, 0, 0];
    return x[0] < y[0] || (x[0] === y[0] && (x[1] > y[1] || (x[1] === y[1] && x[2] >= y[2])));
  };
  const pair = (m: Match, a: string | null, b: string | null) => {
    if (m.team1 || !a || !b) return;
    [m.team1, m.team2] = seedFirst(a, b) ? [a, b] : [b, a];
  };
  pair(get("Semifinal 1"), winnerOf(get("Quarterfinal 1")), winnerOf(get("Quarterfinal 2")));
  pair(get("Semifinal 2"), winnerOf(get("Quarterfinal 3")), winnerOf(get("Quarterfinal 4")));
  const s1 = get("Semifinal 1"), s2 = get("Semifinal 2");
  pair(get("Bronze medal match"), loserOf(s1), loserOf(s2));
  pair(get("Gold medal match"), winnerOf(s1), winnerOf(s2));
  return ms;
}

/** The matches whose results decide an Olympics match's teams; for the gold medal match also the bronze match (it starts 5
 *  minutes after that one ends). Earlier rounds are on earlier days, so only the gold medal match can ever wait. */
export function olympicsWaitsOn(m: Match, all: Match[]): Match[] {
  if (/^Quarterfinal/.test(m.stage)) return all.filter((x) => /^Group /.test(x.stage));
  if (/^Semifinal/.test(m.stage)) return all.filter((x) => /^Quarterfinal/.test(x.stage));
  if (m.stage === "Bronze medal match") return all.filter((x) => /^Semifinal/.test(x.stage));
  if (m.stage === "Gold medal match") return all.filter((x) => /^Semifinal/.test(x.stage) || x.stage === "Bronze medal match");
  return [];
}

/** Minutes after the match before it that an Olympics match may start (5 on medal day). */
export const olympicsWait = (m: Pick<Match, "stage">) => (isMedal(m) ? MEDAL_WAIT : OLY_WAIT);
/** The gold medal match starts 5 minutes after the bronze match ends, even before its hour (commissioner 2026-12-30). */
export const startsEarly = (m: Pick<Match, "stage">) => m.stage === "Gold medal match";

export function olympicsStageText(stage: string): string { return /^(Quarterfinal|Semifinal) \d$/.test(stage) ? stage.replace(/ \d$/, "") : stage; }

/** What the schedule page reads for the Olympics: matches (results already revealed) and the group tables. */
export function publicOlympics(season: Season, coin: (key: string) => Rng) {
  const matches = fillOlympics(season, coin);
  return {
    id: "Olympics", name: OLYMPICS_NAME, format: "olympics", dates: season.dates, about: ABOUT_OLYMPICS,
    regions: [{
      code: OLY, name: OLYMPICS_NAME,
      groups: OLY_GROUPS.map((g) => ({
        name: `Group ${g}`,
        standings: groupTable(season.olyGroups![g], matches.filter((m) => m.stage === `Group ${g}`), () => coin(`${OLY}|${g}`)),
      })),
    }],
    matches,
  };
}

// ---- The draw ---------------------------------------------------------------------------------------------------------------
// Saved once to data/seasons/olympics/draw.json: the groups and each nation's six (its "Olympics team" players, one per
// sub-role), so later sheet edits never change who played for whom.
export interface OlyDraw {
  v: 1; key: string; drawn: string; groups: Record<OlyGroup, { code: string; name: string }[]>;
  /** Teams (codes) with a manager at the draw: their matches against each other go last (olympicsSeason). */
  managed?: string[];
  rosters: Record<string, { id: string; name: string }[]>; lineups: LineupRow[];
}
export const olyDrawFile = (dir = "data/seasons") => join(dir, OLYMPICS_KEY, "draw.json");
export function loadOlyDraw(dir = "data/seasons"): OlyDraw | null {
  const f = olyDrawFile(dir);
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) as OlyDraw : null;
}
export function olyGroupsOf(d: OlyDraw, current: { id: string; name: string }[]): Record<OlyGroup, string[]> {
  const byName = new Map(current.map((t) => [t.name, t.id]));
  return Object.fromEntries(OLY_GROUPS.map((g) => [g, d.groups[g].map((t) => byName.get(t.name) ?? t.code)])) as Record<OlyGroup, string[]>;
}

/** Groups!A:D rows with Region "Olympics": Group A-D, Code, Team. Empty when none are typed. */
export async function olyGroupsFromSheet(sheet: SheetsApi): Promise<Record<OlyGroup, string[]> | null> {
  const rows = await sheet.getValues("Groups!A2:D300");
  const codeByName = new Map<string, string>();
  for (const t of await sheet.getValues("Teams!A2:B1000").catch(() => [] as string[][])) { const [c = "", n = ""] = t.map((x) => x.trim()); if (c && n) codeByName.set(n, c); }
  const out = Object.fromEntries(OLY_GROUPS.map((g) => [g, [] as string[]])) as Record<OlyGroup, string[]>;
  let any = false;
  for (const r of rows) {
    const [region = "", group = "", code0 = "", name = ""] = r.map((c) => c.trim());
    if (region !== OLYMPICS_NAME) continue;
    const code = codeByName.get(name) ?? code0;
    if (!code) continue;
    if (!(OLY_GROUPS as readonly string[]).includes(group)) throw new Error(`Groups tab: ${code} (Olympics) has the group "${group}" (use A, B, C or D).`);
    out[group as OlyGroup].push(code); any = true;
  }
  return any ? out : null;
}

/** The draw to save. Throws (nothing saved) unless every group has 4 Olympics teams with 6 players each, none twice. */
export function freezeOlympics(groups: Record<OlyGroup, string[]>, teams: BrandTeam[], league: League, when: Date): OlyDraw {
  const seen = new Set<string>(), out = {} as OlyDraw["groups"];
  for (const g of OLY_GROUPS) {
    const list = groups[g] ?? [];
    if (list.length !== 4) throw new Error(`Olympics Group ${g} has ${list.length} teams; it needs 4.`);
    out[g] = list.map((c) => {
      if (seen.has(c)) throw new Error(`${c} is drawn twice.`);
      seen.add(c);
      const t = teams.find((x) => x.id === c);
      if (!t || t.competition !== OLYMPICS_COMP) throw new Error(`${c} in Group ${g} is not an Olympics team on the Teams tab.`);
      const n = league.players.filter((p) => p.olympicsTeam === t.name).length;
      if (n < 6) throw new Error(`${t.name} has ${n} players on the Players tab; a national team needs 6.`);
      return { code: c, name: t.name };
    });
  }
  const names = new Set(Object.values(out).flatMap((l) => l.map((t) => t.name)));
  const rosters: OlyDraw["rosters"] = {};
  for (const n of names) rosters[n] = league.players.filter((p) => p.olympicsTeam === n).map((p) => ({ id: p.id, name: p.name }));
  const managed = Object.values(out).flat().filter((t) => teams.find((x) => x.id === t.code)?.manager).map((t) => t.code);
  // The line-up saved is the six themselves, one per sub-role, never the Line-ups tab's older tests.
  const lineups: LineupRow[] = [];
  for (const n of names) {
    for (const slot of SUB_ROLES) {
      const fits = league.players.filter((p) => p.olympicsTeam === n && subRole(p, league.heroMeta) === slot);
      if (fits.length !== 1) throw new Error(`${n} has ${fits.length} players at ${slot}; a national team needs one (Players tab, Sub-role override).`);
      lineups.push({ competition: OLYMPICS_COMP, team: n, slot, tested: {}, override: {}, fallback: fits[0]!.name });
    }
  }
  return { v: 1, key: OLYMPICS_KEY, drawn: when.toISOString(), groups: out, managed, rosters, lineups };
}

/** The league with the national teams as saved at the draw. */
export function withOlympicRosters(league: League, d: OlyDraw): League {
  const teamOf = new Map<string, string>(), byName = new Map<string, string>();
  for (const [team, ps] of Object.entries(d.rosters)) for (const p of ps) { if (p.id) teamOf.set(p.id, team); byName.set(p.name, team); }
  const drawn = new Set(Object.keys(d.rosters));
  const players = league.players.map((p) => {
    const t = (p.id && teamOf.get(p.id)) || (!p.id ? byName.get(p.name) : undefined);
    if (t) return { ...p, olympicsTeam: t };
    return drawn.has(p.olympicsTeam) ? { ...p, olympicsTeam: "" } : p;
  });
  return { ...league, players, lineups: [...league.lineups.filter((r) => !(r.competition === OLYMPICS_COMP && drawn.has(r.team))), ...d.lineups] };
}

/** Saves the Olympics draw from the Groups tab once all 16 are typed there and ready. Returns it, or null (not ready yet). */
export async function freezeOlympicsIfReady(sheet: SheetsApi, league: League, now: number, warn: (s: string) => void, dir = "data/seasons"): Promise<OlyDraw | null> {
  if (loadOlyDraw(dir)) return null;
  try {
    const groups = await olyGroupsFromSheet(sheet);
    if (!groups) return null;
    const { teamsFromSheet } = await import("./teams.js");
    const d = freezeOlympics(groups, (await teamsFromSheet(sheet)).teams, league, new Date(now));
    mkdirSync(join(dir, OLYMPICS_KEY), { recursive: true });
    writeFileSync(olyDrawFile(dir), JSON.stringify(d, null, 1) + "\n");
    return d;
  } catch (e) { warn(`Olympics draw not saved yet: ${e instanceof Error ? e.message : String(e)}`); return null; }
}
