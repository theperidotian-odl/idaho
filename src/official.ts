// The official Contenders matches (commissioner, 2026-12-18: "collect stats for the contenders matches today").
// Every scheduled match is played by the engine at its slot (Eastern time), the same way the exhibitions were: its result
// comes from a seed made from the service account's private key and the match id, so it is the same on every rebuild and
// cannot be worked out from the repository. Matches that are about to start, on, or over are locked (src/locks.ts): builds use
// the saved copy and never play them again. Only matches still to come are played from the current sheet on each build.
//  - Live Games (live.dat): matches starting from LIVE_BACK hours ago to 24 hours ahead. A playoff match is only included once
//    every match that decides its teams has ended, so its pairing never leaks early.
//  - Stats (stats.json) and the schedule (results, standings, playoff teams): only matches that have ended.
import type { League } from "./engine/types.js";
import { playMatch } from "./engine/match.js";
import { easternDay, formsForDay } from "./engine/tick.js";
import { coinKeyOf, fillPlayoffs, REGIONS, SEASON0_PLAN, type Match, type Season } from "./contenders.js";
import { liveMatch, withWinnersPoints, type LiveMatch } from "./live.js";
import { makeRng } from "./rng.js";
import { loadLocks } from "./locks.js";
import { fillOlympics, firstToOf, OLY, OLYMPICS_COMP, olympicsStageText, olympicsWait, olympicsWaitsOn, startsEarly } from "./olympics.js";

export const OFFICIAL_COMP = "Contenders";
/** The name people see (site + Discord; commissioner 2026-12-21). OFFICIAL_COMP stays as is: the engine keys line-ups on it. */
export const OFFICIAL_NAME = SEASON0_PLAN.name;
/** The name a season goes by (Season 0's when it has none). */
export const seasonName = (season: Pick<Season, "name">): string => season.name ?? OFFICIAL_NAME;
/** Part of every official match's seed. Changing it rerolls the whole season (commissioner 2026-12-18: rerolled once, "r2",
 * after a build log gave away the first 8 AM matches' lengths). */
export const SEED_ROLL = "r2";
/** Engine rule changes apply only to matches that start on or after this moment, so results already played never change.
 * 2026-12-20 (commissioner): fights come sooner on the last point of Assault and the last leg of Escort/Hybrid, from
 * Monday 12/21 midnight Eastern (the semifinals). 2026-12-21 (commissioner): from the same moment, both teams clearing an
 * attack map goes to Overwatch 1 time bank rounds (League.timeBank) instead of more time banked winning on the spot. */
/** Matches played again (commissioner): the new Eastern date and hour, and a word added to the seed so it gets a new roll.
 * Its old locked file and history entry are removed by hand when it is added here.
 * 2026-12-28: DAMWON vs Flash Lux (Group A, 2 PM) replayed at 6 PM with a new seed, because Choihyobin and shu had played
 * without their signature heroes and sub-roles. */
export const REPLAYS: Record<string, { date: string; hour: number; roll: string }> = {
  "S1-KR-A-1-1": { date: "2026-12-28", hour: 18, roll: "replay-2026-12-28" },
};
export const withReplays = <T extends { matches: Match[] }>(s: T): T => ({ ...s, matches: s.matches.map((m) => { const r = REPLAYS[m.id]; return r ? { ...m, date: r.date, hour: r.hour } : m; }) });
export const RULES_FROM = Date.UTC(2026, 11, 21, 5);
export const LAST_POINT_PACE = 0.6;
/** The wait between two attacks (sides swap, time bank rounds): 30 s instead of 60 (commissioner
 * 2026-12-22), for matches starting from Wednesday 12/23 midnight Eastern (the finals). Earlier matches keep their times. */
export const SWAP_FROM = Date.UTC(2026, 11, 23, 5);
export const SWAP_GAP = 30;
/** Partial captures, tuned to the real league (League.partialCaps; commissioner 2026-12-23), for matches starting from Thursday
 * 12/24 midnight Eastern: the next competition on. Contenders Season 0 ends on 12/23, so none of its matches change. */
export const PARTIAL_CAPS_FROM = Date.UTC(2026, 11, 24, 5);
/** From the Olympics on (commissioner 2026-12-30): last stands (League.lastStand: in a map's last fight both sides fight to
 * the last player) and fewer regroups (League.fightOn: only with 2 or fewer standing). The moment the Olympics' first match
 * starts; null until the Olympics schedule is set, so nothing before it (Contenders, Ranked, scrims) changes.
 * WHOEVER BUILDS THE OLYMPICS SCHEDULE: set this to its first match's start. */
export const OLYMPICS_RULES_FROM: number | null = Date.UTC(2027, 0, 7, 11); // Thu 1/7 6 AM Eastern, the first Olympics match
/** The engine rules in force for a match starting at `start`. Every competition should play by these. */
export function rulesAt(start: number): Pick<League, "lastPointPace" | "timeBank" | "swapGap" | "partialCaps" | "lastStand" | "fightOn"> {
  return { ...(start >= RULES_FROM ? { lastPointPace: LAST_POINT_PACE, timeBank: true } : {}), ...(start >= SWAP_FROM ? { swapGap: SWAP_GAP } : {}), ...(start >= PARTIAL_CAPS_FROM ? { partialCaps: true } : {}), ...(OLYMPICS_RULES_FROM !== null && start >= OLYMPICS_RULES_FROM ? { lastStand: true, fightOn: true } : {}) };
}

/** A slot's start: the match date at its Eastern hour. The event runs 12/18-12/23, all in Eastern Standard Time (UTC-5). */
export function slotStart(date: string, hour: number): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const utc = Date.UTC(y, m - 1, d, hour + 5);
  // Daylight saving (UTC-4) if the season is ever moved into summer: check what New York's clock says.
  const ny = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(new Date(utc)));
  return ny === hour ? utc : utc - 3600_000;
}

export interface OfficialMatch { match: Match; live: LiveMatch; start: number }

/** The standings coin of a season (Season 0: "contenders|coin|<key>"). */
export const coinOf = (season: Pick<Season, "coinKey">) => (k: string) => makeRng(`${coinKeyOf(season)}|coin|${k}`);

export function regionName(code: string): string { return REGIONS.find((r) => r.code === code)?.name ?? code; }
export function officialLabel(m: Match, name = OFFICIAL_NAME): string {
  if (m.region === OLY) return `${name} · ${olympicsStageText(m.stage)}`; // "Olympics · Group A", "Olympics · Quarterfinal"
  return `${name} · ${regionName(m.region)} · ${m.stage === "Final" ? "Grand final" : /^Semifinal/.test(m.stage) ? "Semifinal" : m.stage}`;
}

/** Plays the whole season in order (groups, then semifinals, then finals as their teams become known). `names` maps team code
 * to the name used in the Line-ups tab. A match a team cannot field six for is skipped (with a warning).
 * `locks`: matches already locked, by id. They are taken as saved, whatever the sheet says now. */
export function playSeason(season: Season, league: League, secret: string, names: Map<string, string>, warn: (s: string) => void = () => {}, locks: Map<string, LiveMatch> = new Map()): OfficialMatch[] {
  const out: OfficialMatch[] = [];
  let ms = season.matches.map((m) => ({ ...m }));
  const oly = season.format === "olympics";
  const lg = { ...league, competition: oly ? OLYMPICS_COMP : OFFICIAL_COMP };
  const coin = coinOf(season), name = seasonName(season), label = (m: Match) => officialLabel(m, name);
  const fill = (ms: Match[]) => (oly ? fillOlympics : fillPlayoffs)({ ...season, matches: ms }, coin);
  // When a playoff match's deciding matches run past its slot, it waits until they are over (season.playoffWait minutes after).
  const startOf = (m: Match): number => {
    const slot = slotStart(m.date, m.hour);
    if (season.playoffWait === undefined) return slot;
    const ends = waitsOn(m, ms, season.order).map((f) => out.find((p) => p.match.id === f.id)?.live.e ?? 0);
    const wait = (oly ? olympicsWait(m) : season.playoffWait) * 60_000;
    if (!ends.length) return slot;
    // The gold medal match starts 5 minutes after the bronze match, even before its own hour (commissioner 2026-12-30).
    return oly && startsEarly(m) ? Math.max(...ends) + wait : Math.max(slot, Math.max(...ends) + wait);
  };
  // A locked match keeps its teams by name; a team whose code changed since is shown under its new one (logos, standings).
  const codeOf = new Map([...names].map(([id, n]) => [n, id]));
  const team = (t: LiveMatch["t1"]) => ({ id: codeOf.get(t.n) ?? t.id, n: t.n });
  // Regions played one after another go one at a time (a region's first match can wait for the previous region's final).
  const lastRound = Math.max(...season.matches.map((m) => m.round));
  for (const pass of season.order ? season.order.map((c) => new Set([c])) : [null]) for (let round = 1; round <= lastRound; round++) {
    // Fill in the playoff teams from the results so far (groups done -> semis, semis done -> final).
    ms = fill(ms);
    for (const m of ms) {
      if (m.round !== round || m.result || (pass && !pass.has(m.region))) continue;
      const saved = locks.get(m.id);
      if (saved) {
        const t1 = team(saved.t1), t2 = team(saved.t2);
        if ((m.team1 && m.team1 !== t1.id) || (m.team2 && m.team2 !== t2.id)) warn(`${m.id} is locked as ${t1.id} vs ${t2.id}, but the Groups tab or the standings now say otherwise. The locked match stands.`);
        m.team1 = t1.id; m.team2 = t2.id;
        m.result = { wins1: saved.m.filter((x) => x.w === 1).length, wins2: saved.m.filter((x) => x.w === 2).length };
        out.push({ match: { ...m }, live: { ...withWinnersPoints(saved), t1, t2, label: label(m) }, start: saved.s });
        continue;
      }
      if (!m.team1 || !m.team2) continue;
      const n1 = names.get(m.team1) ?? m.team1, n2 = names.get(m.team2) ?? m.team2, start = startOf(m);
      const ft = oly ? firstToOf(m) : 3;
      const rules = { ...lg, ...rulesAt(start), ...(ft !== 3 ? { firstTo: ft } : {}) };
      const seed = `${secret}|${oly ? "olympics" : "contenders"}|${SEED_ROLL}|${m.id}|${m.team1}|${m.team2}` + (REPLAYS[m.id] ? `|${REPLAYS[m.id]!.roll}` : "");
      try {
        const r = playMatch(n1, n2, rules, makeRng(seed), "fights", formsForDay(secret, easternDay(start), makeRng), seed);
        m.result = { wins1: r.wins1, wins2: r.wins2 };
        out.push({ match: { ...m }, live: { ...liveMatch(`CON-${m.id}`, r, [m.team1, m.team2], league, start, label(m)), ...(ft !== 3 ? { ft } : {}) }, start });
      } catch (e) {
        warn(`Could not play ${m.id} (${m.team1} vs ${m.team2}): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  return out;
}

/** The ids of the matches whose results decide a playoff match's teams. */
function feeders(m: Match, all: Match[]): Match[] {
  if (/^Semifinal/.test(m.stage)) return all.filter((x) => x.region === m.region && /^Group /.test(x.stage));
  if (m.stage === "Final") return all.filter((x) => x.region === m.region && x.stage !== "Final");
  return [];
}

/** The matches that must end before `m` may start: its feeders and, when regions play one after another, for a semifinal
 * the previous region's Grand final on the same day (so a long final never overlaps the next region's playoffs). */
export function waitsOn(m: Match, all: Match[], order?: string[]): Match[] {
  if (m.region === OLY) return olympicsWaitsOn(m, all.filter((x) => x.region === OLY));
  const i = order ? order.indexOf(m.region) : -1;
  const prev = i > 0 && /^Semifinal/.test(m.stage) ? all.filter((x) => x.region === order![i - 1] && x.stage === "Final" && x.date === m.date) : [];
  return [...feeders(m, all), ...prev];
}

/** Matches for the live page: starting between `from` and `to`, and (playoffs) only once their teams are decided by `now`. */
export function liveWindow(played: OfficialMatch[], now: number, from: number, to: number, order?: string[]): LiveMatch[] {
  const all = played.map((p) => p.match), end = new Map(played.map((p) => [p.match.id, p.live.e]));
  // A match whose start can move (it waits for another) is only shown once that one has ended, so its time gives nothing away.
  return played.filter((p) => p.start >= from && p.start <= to)
    .filter((p) => waitsOn(p.match, all, order).every((f) => (end.get(f.id) ?? Infinity) <= now))
    .map((p) => p.live);
}

/** A break before a playoff round (commissioner 2026-12-30: a countdown on Live Games for the 10 minute break between
 *  tournament rounds; round and timer only). `a` = the live keys of the matches it still waits on, all on the live page now;
 *  `s0` = the earliest it may start from what has already ended (its slot, or an ended match's end + the break); `w` = the
 *  break. The page starts the countdown the moment the last of `a` ends: start = max(s0, last end + w). Nothing in it comes
 *  from a match that has not ended, so it gives no result away. */
export interface RoundBreak { label: string; s0: number; a: string[]; w: number }

export function roundBreaks(played: OfficialMatch[], now: number, wait: number | undefined, order?: string[]): RoundBreak[] {
  const all = played.map((p) => p.match), by = new Map(played.map((p) => [p.match.id, p]));
  const shownNow = new Set(liveWindow(played, now, -Infinity, Infinity, order).map((m) => m.k));
  const out = new Map<string, RoundBreak>();
  for (const p of played) {
    // Contenders: before its semifinals and Grand finals. Olympics: before each knockout match (not the group stage).
    const oly = p.match.region === OLY;
    if (oly ? /^Group /.test(p.match.stage) : wait === undefined || !/^Semifinal|^Final$/.test(p.match.stage)) continue;
    const w = (oly ? olympicsWait(p.match) : wait!) * 60_000;
    // Only a break on the day itself (the Olympics' knockouts wait on matches days earlier).
    if (slotStart(p.match.date, p.match.hour) > now + 12 * 3600_000) continue;
    const deps = waitsOn(p.match, all, order).map((f) => by.get(f.id)).filter((x): x is OfficialMatch => !!x);
    const open = deps.filter((d) => d.live.e > now);
    // Waits on nothing still being played: the match itself is on the live page already, with its start.
    if (!open.length || !open.every((d) => shownNow.has(d.live.k))) continue;
    const ended = deps.filter((d) => d.live.e <= now).map((d) => d.live.e + w);
    const b = { label: p.live.label, s0: oly && startsEarly(p.match) && ended.length ? Math.max(...ended) : Math.max(slotStart(p.match.date, p.match.hour), ...ended), a: open.map((d) => d.live.k).sort(), w };
    out.set(b.label + "|" + b.a.join(","), b);
  }
  return [...out.values()];
}

/** Match pages (commissioner 2026-12-18: 🎥 on the schedule pulls up a played match's final results and stats): every
 * official match that has ended by `now`, by schedule id, for data/matches/<id>.dat. Never one that is still on. */
export function finishedMatches(played: OfficialMatch[], now: number): Map<string, LiveMatch> {
  return new Map(played.filter((p) => p.live.e <= now).map((p) => [p.match.id, p.live]));
}

/** The season as the public may see it at `now`: results only for matches that have ended. */
export function revealedSeason(season: Season, played: OfficialMatch[], now: number): Season {
  const done = new Map(played.filter((p) => p.live.e <= now).map((p) => [p.match.id, p.match]));
  // The teams of playoff matches still to come are left for publicContenders to fill from the revealed results.
  return { ...season, matches: season.matches.map((m) => { const d = done.get(m.id); return d ? { ...m, team1: d.team1, team2: d.team2, result: d.result } : { ...m }; }) };
}

/** The season on the site now: the latest season whose groups are drawn (src/draw.ts), else Season 0 from its archive (or the
 * Groups tab before it was archived). Season 0 is over and archived, so a build plays only the current season. */
export async function currentSeason(sheet: import("./sheet/api.js").SheetsApi): Promise<Season & { draw?: import("./draw.js").Draw }> {
  const { groupsFromSheet } = await import("./schedule.js");
  const { EVENT_DATES, SEASON1_PLAN, seasonFromGroups } = await import("./contenders.js");
  const { archivedGroups } = await import("./archive.js");
  const { drawnGroups, loadDraw } = await import("./draw.js");
  const s1 = loadDraw(SEASON1_PLAN.key);
  if (s1) {
    const { teamsFromSheet } = await import("./teams.js");
    return { ...withReplays(seasonFromGroups(drawnGroups(s1, (await teamsFromSheet(sheet)).teams), SEASON1_PLAN.dates, SEASON1_PLAN)), draw: s1 };
  }
  // Once Season 0 is archived its draw comes from the archive, not from the Groups tab (src/archive.ts).
  return seasonFromGroups(await archivedGroups(sheet) ?? await groupsFromSheet(sheet), EVENT_DATES);
}

/** Everything a build needs to play the season: the private seed, the league, the drawn groups and the team names. Locked
 * matches come from data/results; `extra` adds ones to lock that have no file yet (the match job). */
export async function officialFromSheet(sheet: import("./sheet/api.js").SheetsApi, league: League, secret: string, warn: (s: string) => void = (s) => console.log(`::warning::${s}`),
  extra?: (season: Season, locks: Map<string, LiveMatch>) => Promise<Map<string, LiveMatch>>) {
  const { teamsFromSheet } = await import("./teams.js");
  const { draw, ...season } = await currentSeason(sheet);
  // Rosters freeze at the draw (commissioner 2026-12-24): who plays for whom comes from the saved draw.
  if (draw) league = (await import("./draw.js")).withFrozenRosters(league, draw);
  const teams = (await teamsFromSheet(sheet)).teams;
  const names = new Map(teams.map((t) => [t.id, t.name]));
  let locks = loadLocks(secret, undefined, warn);
  if (extra) locks = new Map([...await extra(season, locks), ...locks]);
  const played = playSeason(season, league, secret, names, warn, locks);
  // The Olympics (src/olympics.ts), once its draw is saved: played alongside, with the national teams as saved at its draw.
  const olympics = await olympicsFrom(teams);
  if (!olympics) return { season, teams, played, olympics: null };
  if (extra) locks = new Map([...await extra(olympics, locks), ...locks]);
  const op = playSeason(olympics, olympics.league(league), secret, names, warn, locks);
  return { season, teams, played: [...played, ...op], olympics: { season: olympics as Season, played: op } };
}

/** The Olympics as drawn (data/seasons/olympics/draw.json), or null before its draw. */
export async function olympicsFrom(teams: { id: string; name: string }[], dir?: string): Promise<(Season & { league: (l: League) => League }) | null> {
  const { loadOlyDraw, olympicsSeason, olyGroupsOf, withOlympicRosters } = await import("./olympics.js");
  const d = loadOlyDraw(dir);
  // Managed teams by their code now (a code renamed since the draw is found by the team's name).
  const now = (c: string) => { const n = Object.values(d?.groups ?? {}).flat().find((t) => t.code === c)?.name; return teams.find((t) => t.name === n)?.id ?? c; };
  return d ? { ...olympicsSeason(olyGroupsOf(d, teams), (d.managed ?? []).map(now)), league: (l: League) => withOlympicRosters(l, d) } : null;
}
