// The Contenders season format (commissioner, 2026-12-09):
//  - Each region's 8 teams are drawn at random into Group A and Group B (4 teams each).
//  - Single round robin in each group (3 rounds). Standings: match wins, then map difference, then head-to-head, then a coin flip.
//  - Semifinals: A1 v B2 and B1 v A2. Then a regional grand final. The four regional champions are the end of the season.
//  - All matches are first to 3 maps. Team 1 is the higher seed, or the home team where there is no seeding.
//  - All regions play on the same days: three group days, two semifinal days, one final day. Eastern hours:
//      group days:  Korea 8 + 9, Pacific 10 + 11, EMEA 12 + 13, AMER 14 + 15 (Group A's two matches together, then Group B's)
//      semis day 1: EMEA 8 + 9, AMER 10 + 11;  semis day 2: Korea 8 + 9, Pacific 10 + 11 (one semifinal per hour)
//      final day:   Korea 8, Pacific 9, EMEA 10, AMER 11
import type { Rng } from "./rng.js";

export interface RegionInfo { code: string; name: string }
export const REGIONS: RegionInfo[] = [
  { code: "KR", name: "Korea" }, { code: "PAC", name: "Pacific" }, { code: "EMEA", name: "EMEA" }, { code: "AMER", name: "AMER" },
];
/** The order regions are listed in for people, on the site and in Discord (commissioner 2026-12-23). REGIONS above stays in playing order. */
export const REGIONS_SHOWN: RegionInfo[] = ["AMER", "EMEA", "KR", "PAC"].map((c) => REGIONS.find((r) => r.code === c)!);
const GROUP_HOURS: Record<string, [number, number]> = { KR: [8, 9], PAC: [10, 11], EMEA: [12, 13], AMER: [14, 15] };
const SEMI_SLOTS: Record<string, { day: number; hours: [number, number] }> = {
  EMEA: { day: 3, hours: [8, 9] }, AMER: { day: 3, hours: [10, 11] }, KR: { day: 4, hours: [8, 9] }, PAC: { day: 4, hours: [10, 11] },
};
const FINAL_HOUR: Record<string, number> = { KR: 8, PAC: 9, EMEA: 10, AMER: 11 };
export const MATCH_DAYS = 6;

/** When and under what name a season is played. Season 0's slots are the constants above; later seasons have their own plan.
 *  Slots are a day (index into `dates`) and an Eastern hour. */
export interface SeasonPlan {
  /** Archive id, e.g. "contenders-s0". */
  key: string;
  /** The name people see on the site and in Discord. */
  name: string;
  /** Put in front of every match id, so each season's saved matches (data/results/<id>) are its own. Season 0 has none. */
  prefix: string;
  /** Seeds the standings coin flips: "<coinKey>|coin|<region>|<group>". */
  coinKey: string;
  dates: string[];
  group(code: string, round: number, group: 0 | 1): [number, number];
  semi(code: string): [number, number, number];
  final(code: string): [number, number];
  /** Minutes a playoff match waits after the last match that decides its teams ends, when that one runs past the playoff's
   *  slot. Leave out to always start on the slot (Season 0: the playoffs were on later days). */
  playoffWait?: number;
  /** Regions played one after another, in this order: a region's semifinals also wait for the previous region's Grand final
   *  on the same day. Left out: all regions at once. */
  order?: string[];
}

/** Contenders Season 0, 12/18-12/23 (played and archived; never change this). */
export const SEASON0_PLAN: SeasonPlan = {
  key: "contenders-s0", name: "Contenders Season 0", prefix: "", coinKey: "contenders", dates: [],
  group: (code, round, g) => [round, GROUP_HOURS[code]![g]!],
  semi: (code) => [SEMI_SLOTS[code]!.day, SEMI_SLOTS[code]!.hours[0], SEMI_SLOTS[code]!.hours[1]],
  final: (code) => [5, FINAL_HOUR[code]!],
};

/** Contenders Season 1, Monday 12/28 to Wednesday 12/30 (commissioner 2026-12-24): Season 0's format, two matches an hour
 *  from 6 AM Eastern, one region at a time in the order Pacific, AMER, EMEA, Korea. Each hour is one group's two matches.
 *    12/28: Pacific and Korea play rounds 1 and 2 (two matches per team), AMER and EMEA round 1 (one match per team).
 *    12/29: the other way round: Pacific and Korea round 3, AMER and EMEA rounds 2 and 3.
 *    12/30: the playoffs, in 8 hourly blocks: each region's two semifinals together, then its Grand final.
 *  Group matches start on the hour. A playoff match waits until 10 minutes after any match it depends on has ended, when that
 *  one runs late: its group matches, its semifinals, and the previous region's Grand final (so regions never overlap). */
export const SEASON1_DATES = ["2026-12-28", "2026-12-29", "2026-12-30"];
/** The rounds (0-2) each region plays on each group day, in the day's order. */
const S1_ROUNDS: [string, number[]][][] = [
  [["PAC", [0, 1]], ["AMER", [0]], ["EMEA", [0]], ["KR", [0, 1]]],
  [["PAC", [2]], ["AMER", [1, 2]], ["EMEA", [1, 2]], ["KR", [2]]],
];
const S1_FIRST_HOUR = 6;
const S1_GROUP_SLOTS: Record<string, [number, number]> = {}; // "<code>|<round>|<group>" -> [day, hour]
S1_ROUNDS.forEach((day, d) => {
  let hour = S1_FIRST_HOUR;
  for (const [code, rounds] of day) for (const r of rounds) for (const g of [0, 1]) S1_GROUP_SLOTS[`${code}|${r}|${g}`] = [d, hour++];
});
const S1_PLAYOFF_HOUR: Record<string, number> = { PAC: 6, AMER: 8, EMEA: 10, KR: 12 };
export const SEASON1_PLAN: SeasonPlan = {
  key: "contenders-s1", name: "Contenders Season 1", prefix: "S1-", coinKey: "contenders-s1", dates: SEASON1_DATES,
  group: (code, round, g) => S1_GROUP_SLOTS[`${code}|${round}|${g}`]!,
  semi: (code) => [2, S1_PLAYOFF_HOUR[code]!, S1_PLAYOFF_HOUR[code]!],
  final: (code) => [2, S1_PLAYOFF_HOUR[code]! + 1],
  playoffWait: 10, order: ["PAC", "AMER", "EMEA", "KR"],
};

export type Stage = "Group A" | "Group B" | "Semifinal 1" | "Semifinal 2" | "Final"
  // The Olympics (src/olympics.ts).
  | "Group C" | "Group D" | "Quarterfinal 1" | "Quarterfinal 2" | "Quarterfinal 3" | "Quarterfinal 4" | "Bronze medal match" | "Gold medal match";
export interface Result { wins1: number; wins2: number }
export interface Match {
  id: string; region: string; stage: Stage; round: number; day: number; date: string; hour: number;
  team1: string | null; team2: string | null;
  /** Where a playoff team comes from until it is known: "A1", "B2", "Winner of Semifinal 1"... */
  from1?: string; from2?: string;
  result?: Result;
}
export interface Season {
  dates: string[]; groups: Record<string, { A: string[]; B: string[] }>; matches: Match[];
  /** From the season's plan (left out = Season 0). */
  key?: string; name?: string; coinKey?: string; playoffWait?: number; order?: string[];
  /** The Olympics (src/olympics.ts): one competition of four groups, A-D (team codes); `groups` is then empty. */
  format?: "olympics"; olyGroups?: Record<"A" | "B" | "C" | "D", string[]>;
}
/** The standings coin for a season: the same key always breaks a tie the same way. */
export function coinKeyOf(season: Pick<Season, "coinKey">): string { return season.coinKey ?? SEASON0_PLAN.coinKey; }

/** The match dates: from the season start, Monday to Thursday only, unless a date is in `extra` (approved by the commissioner). */
export function matchDates(start: string, n: number, extra: string[] = []): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`The season start "${start}" is not a date (use YYYY-MM-DD).`);
  for (let guard = 0; out.length < n && guard < 400; guard++, d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10), wd = d.getUTCDay(); // 0 Sun .. 6 Sat
    if ((wd >= 1 && wd <= 4) || extra.includes(iso)) out.push(iso);
  }
  return out;
}

function shuffle<T>(xs: T[], rng: Rng): T[] {
  return xs.map((x) => ({ x, r: rng() })).sort((a, b) => a.r - b.r).map((y) => y.x);
}

/** Single round robin for 4 teams; each team is home (team 1) in one or two of its three matches. */
const ROUND_ROBIN: [number, number][][] = [[[0, 3], [1, 2]], [[2, 0], [3, 1]], [[0, 1], [2, 3]]];

/** Draws the groups at random (each region's 8 teams into A and B), then lays out the season. */
export function buildSeason(teamsByRegion: Record<string, string[]>, dates: string[], rng: Rng): Season {
  const groups: Season["groups"] = {};
  for (const { code } of REGIONS) {
    const teams = teamsByRegion[code] ?? [];
    if (teams.length !== 8) throw new Error(`Contenders ${code} has ${teams.length} teams; the format needs exactly 8.`);
    const drawn = shuffle(teams, rng);
    groups[code] = { A: drawn.slice(0, 4), B: drawn.slice(4) };
  }
  return seasonFromGroups(groups, dates);
}

/** Lays out the whole season from groups already drawn (the Command Center's Groups tab). */
export function seasonFromGroups(groups: Season["groups"], dates: string[], plan: SeasonPlan = SEASON0_PLAN): Season {
  const need = Math.max(...REGIONS.flatMap(({ code }) => [plan.final(code)[0], plan.semi(code)[0], plan.group(code, 2, 1)[0]])) + 1;
  if (dates.length < need) throw new Error(`${plan.name} needs ${need} match days; only ${dates.length} were given.`);
  const P = plan.prefix;
  const matches: Match[] = [];
  for (const { code, name: rname } of REGIONS) {
    const g = groups[code];
    if (!g || g.A.length !== 4 || g.B.length !== 4) throw new Error(`The Groups tab needs 4 teams in Group A and 4 in Group B for ${rname}.`);
    // Each group plays its two matches of the round at the same time: Group A in the region's first hour, Group B in the second.
    ROUND_ROBIN.forEach((pairs, round) => {
      (["A", "B"] as const).forEach((name, gi) => {
        pairs.forEach(([h, a], k) => {
          const [day, hour] = plan.group(code, round, gi as 0 | 1);
          matches.push({ id: `${P}${code}-${name}-${round + 1}-${k + 1}`, region: code, stage: `Group ${name}`, round: round + 1, day,
            date: dates[day]!, hour, team1: g[name][h]!, team2: g[name][a]! });
        });
      });
    });
    const [sd, s1, s2] = plan.semi(code), [fd, fh] = plan.final(code);
    matches.push({ id: `${P}${code}-SF1`, region: code, stage: "Semifinal 1", round: 4, day: sd, date: dates[sd]!, hour: s1, team1: null, team2: null, from1: "A1", from2: "B2" });
    matches.push({ id: `${P}${code}-SF2`, region: code, stage: "Semifinal 2", round: 4, day: sd, date: dates[sd]!, hour: s2, team1: null, team2: null, from1: "B1", from2: "A2" });
    matches.push({ id: `${P}${code}-F`, region: code, stage: "Final", round: 5, day: fd, date: dates[fd]!, hour: fh, team1: null, team2: null, from1: "Winner of Semifinal 1", from2: "Winner of Semifinal 2" });
  }
  const season: Season = { dates: dates.slice(0, need), groups, matches };
  // Season 0 stays exactly as it was saved (no plan fields), so its archive and pages never change.
  return plan === SEASON0_PLAN ? season : { ...season, key: plan.key, name: plan.name, coinKey: plan.coinKey, playoffWait: plan.playoffWait, order: plan.order };
}

export interface StandingRow { team: string; played: number; wins: number; losses: number; mapsWon: number; mapsLost: number; diff: number; coinFlip?: boolean }

/** Group standings from the finished matches: match wins, map difference, head-to-head, then a seeded coin flip. */
export function groupStandings(teams: string[], played: Match[], coin: Rng): StandingRow[] {
  const rows = new Map(teams.map((t) => [t, { team: t, played: 0, wins: 0, losses: 0, mapsWon: 0, mapsLost: 0, diff: 0 } as StandingRow]));
  const done = played.filter((m) => m.result && m.team1 && m.team2 && rows.has(m.team1) && rows.has(m.team2));
  for (const m of done) {
    const a = rows.get(m.team1!)!, b = rows.get(m.team2!)!, r = m.result!;
    a.played++; b.played++;
    a.mapsWon += r.wins1; a.mapsLost += r.wins2; b.mapsWon += r.wins2; b.mapsLost += r.wins1;
    if (r.wins1 > r.wins2) { a.wins++; b.losses++; } else { b.wins++; a.losses++; }
  }
  for (const r of rows.values()) r.diff = r.mapsWon - r.mapsLost;
  // Before any match is played, the teams stay in the order they were drawn (no coin flips yet).
  if (!done.length) return [...rows.values()];
  // The coin is drawn for every team up front, so the order does not depend on how the sort compares.
  const flip = new Map(teams.map((t) => [t, coin()]));
  const list = [...rows.values()].sort((x, y) => y.wins - x.wins || y.diff - x.diff);
  // Head-to-head among teams level on wins and map difference: match wins in the matches between them.
  const out: StandingRow[] = [];
  for (let i = 0; i < list.length;) {
    let j = i + 1;
    while (j < list.length && list[j]!.wins === list[i]!.wins && list[j]!.diff === list[i]!.diff) j++;
    const tied = list.slice(i, j);
    if (tied.length > 1) {
      const names = new Set(tied.map((r) => r.team)), h2h = new Map(tied.map((r) => [r.team, 0]));
      for (const m of done) if (names.has(m.team1!) && names.has(m.team2!)) {
        const w = m.result!.wins1 > m.result!.wins2 ? m.team1! : m.team2!;
        h2h.set(w, h2h.get(w)! + 1);
      }
      tied.sort((x, y) => h2h.get(y.team)! - h2h.get(x.team)! || flip.get(y.team)! - flip.get(x.team)!);
      // Mark the places that only a coin flip separated, so the page can say so.
      for (let k = 1; k < tied.length; k++) if (h2h.get(tied[k]!.team) === h2h.get(tied[k - 1]!.team)) { tied[k]!.coinFlip = true; tied[k - 1]!.coinFlip = true; }
    }
    out.push(...tied);
    i = j;
  }
  return out;
}

/** A group table row as the schedule page shows it: the standings plus the place at the end of the previous match day
 *  (for the rank-change arrows) and "Q" (semifinal place locked in) or "E" (knocked out) once no remaining result can change it. */
export interface GroupRow extends StandingRow { prev?: number; clinch?: "Q" | "E" }
const OUTCOMES: Result[] = [[3, 0], [3, 1], [3, 2], [2, 3], [1, 3], [0, 3]].map(([wins1, wins2]) => ({ wins1: wins1!, wins2: wins2! }));

export function groupTable(teams: string[], games: Match[], coin: () => Rng, advance = 2): GroupRow[] {
  const done = games.filter((m) => m.result);
  const rows: GroupRow[] = groupStandings(teams, games, coin());
  if (!done.length) return rows;
  // Rank change: against the table at the end of the previous match day (none until a second day has results).
  const last = done.map((m) => m.date).sort().at(-1)!;
  const before = done.filter((m) => m.date < last);
  if (before.length) {
    const prev = groupStandings(teams, before, coin()).map((r) => r.team);
    for (const r of rows) r.prev = prev.indexOf(r.team) + 1;
  }
  // Locked in or out: try every score (3-0 ... 0-3) for every match still to play.
  const left = games.filter((m) => !m.result && m.team1 && m.team2);
  // A place that only a coin flip would settle counts as open, so the marks never give away how the coin falls.
  const sureIn = new Map(teams.map((t) => [t, 0])), sureOut = new Map(teams.map((t) => [t, 0]));
  let total = 0;
  const walk = (i: number, acc: Match[]) => {
    if (i === left.length) {
      total++;
      const st = groupStandings(teams, acc, coin()), a = st[advance - 1], b = st[advance];
      const open = a && b && a.coinFlip && b.coinFlip && a.wins === b.wins && a.diff === b.diff
        ? (r: StandingRow) => !!r.coinFlip && r.wins === a.wins && r.diff === a.diff : () => false;
      st.forEach((r, k) => { if (!open(r)) (k < advance ? sureIn : sureOut).set(r.team, (k < advance ? sureIn : sureOut).get(r.team)! + 1); });
      return;
    }
    for (const result of OUTCOMES) walk(i + 1, [...acc, { ...left[i]!, result }]);
  };
  walk(0, done);
  for (const r of rows) {
    if (sureIn.get(r.team) === total) r.clinch = "Q"; else if (sureOut.get(r.team) === total) r.clinch = "E";
  }
  return rows;
}

/** Fills in the playoff teams once they are known (group finished, semifinal finished). Returns the updated matches. */
export function fillPlayoffs(season: Season, coin: (region: string) => Rng): Match[] {
  const ms = season.matches.map((m) => ({ ...m }));
  for (const { code } of REGIONS) {
    const g = season.groups[code];
    if (!g) continue;
    const place: Record<string, string> = {};
    for (const name of ["A", "B"] as const) {
      const games = ms.filter((m) => m.region === code && m.stage === `Group ${name}`);
      if (!games.every((m) => m.result)) continue;
      groupStandings(g[name], games, coin(`${code}|${name}`)).forEach((r, i) => { place[`${name}${i + 1}`] = r.team; });
    }
    const sf = [ms.find((m) => m.region === code && m.stage === "Semifinal 1")!, ms.find((m) => m.region === code && m.stage === "Semifinal 2")!];
    for (const m of sf) {
      if (!m.team1 && place[m.from1!]) m.team1 = place[m.from1!]!;
      if (!m.team2 && place[m.from2!]) m.team2 = place[m.from2!]!;
    }
    const f = ms.find((m) => m.region === code && m.stage === "Final")!;
    const winner = (m: Match) => (m.result && m.team1 && m.team2 ? (m.result.wins1 > m.result.wins2 ? m.team1 : m.team2) : null);
    const w1 = winner(sf[0]!), w2 = winner(sf[1]!);
    if (w1 && w2 && !f.team1) {
      // Team 1 in the final = the higher seed: the better group record (wins, then map difference), else semifinal 1's winner.
      const rec = (t: string) => {
        const name = g.A.includes(t) ? "A" : "B";
        const row = groupStandings(g[name], ms.filter((m) => m.region === code && m.stage === `Group ${name}`), coin(`${code}|${name}`)).find((r) => r.team === t)!;
        return [row.wins, row.diff];
      };
      const [a, b] = [rec(w1), rec(w2)];
      const firstIsHigher = a[0]! > b[0]! || (a[0] === b[0] && a[1]! >= b[1]!);
      f.team1 = firstIsHigher ? w1 : w2; f.team2 = firstIsHigher ? w2 : w1;
    }
  }
  return ms;
}

/** What the schedule page reads (data/schedule.json, Contenders part): matches with any results already shown, and standings. */
export function publicContenders(season: Season, coin: (key: string) => Rng) {
  const matches = fillPlayoffs(season, coin);
  return {
    id: "Contenders", name: season.name ?? SEASON0_PLAN.name, dates: season.dates, // shown name (commissioner 2026-12-21)
    regions: REGIONS_SHOWN.map(({ code, name }) => ({
      code, name,
      groups: (["A", "B"] as const).map((g) => ({
        name: `Group ${g}`,
        standings: groupTable(season.groups[code]![g], matches.filter((m) => m.region === code && m.stage === `Group ${g}`), () => coin(`${code}|${g}`)),
      })),
    })),
    matches,
  };
}

/** The promotional event's dates, approved by the commissioner (2026-12-09), Friday to Sunday included. */
export const EVENT_DATES = ["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"];
