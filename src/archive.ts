// The Archive (commissioner, 2026-12-23: "lock the current results of the tournaments and create an Archive tab"): a finished
// competition frozen for good in data/archive/<id>/, so nothing done later in the Command Center (signings, renamed teams, new
// colours or logos, a new draw in the Groups tab) can change it.
//   season.json   teams (name, code, emoji, colours), draw, results, standings, playoffs, champions, rosters, and a
//                 fingerprint (SHA-256) of every match file in data/results, which hold the matches themselves.
//   stats.json    every player's rolled match stats (never the sheet's lines, ratings or seed).
//   logos/        small copies of the team logos.
//
//   npm run archive -- build <site folder>    copies the archives into the site, with one page file per match (the deploy).
//   npm run archive -- freeze <folder>        made Contenders Season 0's archive, once, from the published site's files (see
//                                             freezeContenders). Refuses to touch an archive that already exists.
// Neither reads the Command Center.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { loadDraw } from "./draw.js";
import { EVENT_DATES, REGIONS, SEASON1_PLAN, publicContenders, seasonFromGroups, type Season } from "./contenders.js";
import type { League } from "./engine/types.js";
import { scramble, type LiveMatch } from "./live.js";
import { RESULTS_DIR } from "./locks.js";
import { OFFICIAL_NAME, playSeason, revealedSeason, type OfficialMatch } from "./official.js";
import { makeRng } from "./rng.js";
import type { RosterPlayer } from "./rosters.js";
import { ABOUT } from "./schedule.js";
import type { SheetsApi } from "./sheet/api.js";
import { recordsOf, type MapRec, type StatsData, type StatsPlayer } from "./stats.js";
import type { BrandTeam } from "./teams.js";

export const ARCHIVE_DIR = "data/archive";
export const SEASON0 = "contenders-s0";

/** One of a team's six, in line-up order (Damage, Damage, Tank, Tank, Support, Support). `age`: on the event's first day. */
export interface ArchivedPlayer { name: string; role: string; nation: string; flag: string; age: number | null }
export interface Archive {
  v: 1; id: string; name: string; frozen: string;
  dates: string[];
  /** The sim dates of the first and last match day (YYYY-MM-DD). */
  sim: [string, string];
  about: string;
  teams: BrandTeam[];
  groups: Season["groups"];
  /** Region code -> the regional champion's team code. */
  champions: Record<string, string>;
  competition: ReturnType<typeof publicContenders>;
  /** Team code -> the players who played for it. */
  rosters: Record<string, ArchivedPlayer[]>;
  /** Match id -> SHA-256 of its file in data/results. */
  files: Record<string, string>;
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** An archive by id, or null when there is none. */
export function loadArchive(id: string, dir = ARCHIVE_DIR): Archive | null {
  const f = join(dir, id, "season.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) as Archive : null;
}

/** The archived draw, with each team's current code (found by its name on the Teams tab, as groupsFromSheet does), or null when
 * the competition isn't archived. Once it is, the schedule and stats use this and the Groups tab is free for the next draw. */
export async function archivedGroups(sheet: SheetsApi, id = SEASON0, dir = ARCHIVE_DIR): Promise<Season["groups"] | null> {
  const a = loadArchive(id, dir);
  if (!a) return null;
  const current = new Map((await sheet.getValues("Teams!A2:B1000").catch(() => [] as string[][])).map((r) => [(r[1] ?? "").trim(), (r[0] ?? "").trim()]));
  const nameOf = new Map(a.teams.map((t) => [t.id, t.name]));
  const now = (code: string) => current.get(nameOf.get(code) ?? "") || code;
  return Object.fromEntries(Object.entries(a.groups).map(([r, g]) => [r, { A: g.A.map(now), B: g.B.map(now) }]));
}

/** The archive's matches as saved in data/results. Throws when a file is missing or is not the one that was archived. */
export function archivedMatches(a: Archive, results = RESULTS_DIR): Map<string, LiveMatch> {
  const out = new Map<string, LiveMatch>();
  for (const [id, want] of Object.entries(a.files)) {
    const f = join(results, `${id}.json.gz`);
    if (!existsSync(f)) throw new Error(`${a.name}: the saved match ${id} is missing from ${results}`);
    const raw = readFileSync(f);
    if (sha(raw) !== want) throw new Error(`${a.name}: the saved match ${id} is not the one that was archived`);
    out.set(id, JSON.parse(gunzipSync(raw).toString("utf8")) as LiveMatch);
  }
  return out;
}

/** The season played back from saved matches only (nothing is simulated: every match has a file). */
export function replaySeason(groups: Season["groups"], names: Map<string, string>, matches: Map<string, LiveMatch>): { season: Season; played: OfficialMatch[] } {
  const season = seasonFromGroups(groups, EVENT_DATES);
  const missing = season.matches.filter((m) => !matches.has(m.id));
  if (missing.length) throw new Error(`No saved match for ${missing.map((m) => m.id).join(", ")}`);
  const warnings: string[] = [];
  const played = playSeason(season, {} as League, "", names, (s) => warnings.push(s), matches);
  if (warnings.length) throw new Error(warnings.join("\n"));
  return { season, played };
}

/** Every player's stats and every map of the season, for the archive's Player stats table and the match pages' head to head. */
export function seasonStats(played: OfficialMatch[]): StatsData {
  const byName = new Map<string, StatsPlayer>(), maps: MapRec[] = [];
  for (const { live: m } of [...played].sort((a, b) => a.start - b.start || (a.match.id < b.match.id ? -1 : 1))) {
    recordsOf(m, byName);
    for (const x of m.m) maps.push([x.e, m.t1.id, m.t2.id, x.mode, x.map, x.w]);
  }
  const end = Math.max(...played.map((p) => p.live.e));
  return { v: 1, built: end, until: end + 1, label: "Official", players: [...byName.values()], maps };
}

/** Copies every archive into the site: archive/index.json, and per archive season.json, stats.json, logos/ and matches/<id>.dat. */
export function buildArchives(site: string, dir = ARCHIVE_DIR, results = RESULTS_DIR): string[] {
  const list: Pick<Archive, "id" | "name" | "dates" | "sim">[] = [];
  for (const id of existsSync(dir) ? readdirSync(dir).sort() : []) {
    const a = loadArchive(id, dir);
    if (!a) continue;
    const out = join(site, "archive", id);
    const { played } = replaySeason(a.groups, new Map(a.teams.map((t) => [t.id, t.name])), archivedMatches(a, results));
    mkdirSync(join(out, "matches"), { recursive: true });
    cpSync(join(dir, id), out, { recursive: true });
    // A match page needs its two teams as they were; the whole list is small, and the same everywhere.
    const frozen = { archive: id, teams: a.teams };
    for (const p of played) {
      const page = scramble({ v: 1, built: p.live.e, matches: [p.live], ...frozen }) + "\n";
      writeFileSync(join(out, "matches", `${p.match.id}.dat`), page);
      if (id === SEASON0) { mkdirSync(join(site, "data", "matches"), { recursive: true }); writeFileSync(join(site, "data", "matches", `${p.match.id}.dat`), page); } // links made before the Archive
    }
    // ...until the next season is drawn: then it has the Schedule and Stats pages, and Season 0 is on the Archive only.
    if (id === SEASON0 && !loadDraw(SEASON1_PLAN.key)) keepOnSite(site, a, JSON.parse(readFileSync(join(dir, id, "stats.json"), "utf8")) as StatsData);
    list.push({ id, name: a.name, dates: a.dates, sim: a.sim });
  }
  mkdirSync(join(site, "archive"), { recursive: true });
  list.sort((x, y) => (x.dates[0]! < y.dates[0]! ? 1 : -1)); // newest first
  writeFileSync(join(site, "archive", "index.json"), JSON.stringify({ archives: list }) + "\n");
  return list.map((x) => x.id);
}

/** Contenders Season 0 stays on the Schedule and Stats pages until the next competition. They show the archived copy, teams and
 * all, whatever the Command Center says by now (commissioner 2026-12-23: teams will be changed there). This runs after the
 * other build steps and replaces what they made from the sheet. */
export function keepOnSite(site: string, a: Archive, stats: StatsData): void {
  const f = join(site, "data", "schedule.json");
  const comp = { ...a.competition, about: a.about, archive: a.id, teams: a.teams };
  const data = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) as { competitions: { id: string }[] } : { competitions: [{ id: comp.id }] };
  data.competitions = data.competitions.map((c) => (c.id === comp.id ? comp : c));
  mkdirSync(join(site, "data"), { recursive: true });
  writeFileSync(f, JSON.stringify(data) + "\n");
  writeFileSync(join(site, "data", "stats.json"), JSON.stringify({ ...stats, archive: a.id, teams: a.teams }) + "\n");
}

function ageOn(birthday: string, day: string): number | null {
  if (!birthday) return null;
  return +day.slice(0, 4) - +birthday.slice(0, 4) - (day.slice(5) < birthday.slice(5) ? 1 : 0);
}

/** Contenders Season 0, frozen from a copy of the published site (branding.json, rosters.json, calendar.json, data/schedule.json)
 * and the locked matches. Everything is worked out again from the matches and must agree with what the site shows. */
export function freezeContenders(site: string, now: Date, results = RESULTS_DIR): { archive: Archive; stats: StatsData } {
  const read = (f: string) => JSON.parse(readFileSync(join(site, f), "utf8"));
  const shown = (read("data/schedule.json").competitions as ReturnType<typeof publicContenders>[]).find((c) => c.id === "Contenders")!;
  const files: Record<string, string> = {}, matches = new Map<string, LiveMatch>();
  for (const m of shown.matches) {
    const raw = readFileSync(join(results, `${m.id}.json.gz`));
    const live = JSON.parse(gunzipSync(raw).toString("utf8")) as LiveMatch;
    if (live.e > now.getTime()) throw new Error(`${m.id} has not finished yet`);
    files[m.id] = sha(raw); matches.set(m.id, live);
  }
  // The draw, in its drawn order, from the first round's pairs (1st v 4th, 2nd v 3rd).
  const groups: Season["groups"] = {};
  for (const { code } of REGIONS) {
    const g = (n: string) => { const f = (k: number) => shown.matches.find((m) => m.id === `${code}-${n}-1-${k}`)!; return [f(1).team1!, f(2).team1!, f(2).team2!, f(1).team2!]; };
    groups[code] = { A: g("A"), B: g("B") };
  }
  const inIt = new Set(Object.values(groups).flatMap((g) => [...g.A, ...g.B]));
  const teams = (read("branding.json").teams as BrandTeam[]).filter((t) => inIt.has(t.id));
  assert.equal(teams.length, inIt.size, "every team is on the Teams tab");
  const { season, played } = replaySeason(groups, new Map(teams.map((t) => [t.id, t.name])), matches);
  const competition = publicContenders(revealedSeason(season, played, now.getTime()), (k) => makeRng(`contenders|coin|${k}`));
  const { about: _about, ...site0 } = shown as typeof shown & { about?: string };
  assert.deepEqual(JSON.parse(JSON.stringify(competition)), site0, "the archive agrees with the schedule page");

  const cal = read("calendar.json").rows as { real: number; sim: number }[];
  const simDay = (real: number) => { const r = cal.filter((x) => x.real <= real).sort((a, b) => b.real - a.real)[0]!; return new Date(r.sim + real - r.real).toISOString().slice(0, 10); };
  const starts = played.map((p) => p.start), sim: [string, string] = [simDay(Math.min(...starts)), simDay(Math.max(...starts))];
  const people = read("rosters.json").players as RosterPlayer[], rosters: Archive["rosters"] = {};
  for (const t of teams) {
    const six: string[] = [];
    for (const { live } of played) for (const x of live.m) for (const l of live.t1.id === t.id ? [x.l1] : live.t2.id === t.id ? [x.l2] : []) for (const n of l) if (!six.includes(n)) six.push(n);
    rosters[t.id] = six.map((n) => {
      const p = people.filter((q) => q.name === n && q.club === t.name);
      assert.equal(p.length, 1, `${n} is on ${t.name}'s roster`);
      return { name: n, role: p[0]!.role, nation: p[0]!.nation, flag: p[0]!.flag, age: ageOn(p[0]!.birthday, sim[0]) };
    });
    assert.equal(people.filter((q) => q.club === t.name).length, six.length, `${t.name}'s roster is the players who played`);
  }
  const champions = Object.fromEntries(competition.matches.filter((m) => m.stage === "Final").map((m) => [m.region, m.result!.wins1 > m.result!.wins2 ? m.team1! : m.team2!]));
  return { archive: { v: 1, id: SEASON0, name: OFFICIAL_NAME, frozen: now.toISOString().slice(0, 10), dates: season.dates, sim, about: ABOUT, teams, groups, champions, competition, rosters, files }, stats: seasonStats(played) };
}

function main(): void {
  const [cmd, folder] = process.argv.slice(2);
  if (cmd === "build" && folder) {
    // The logs are public, but everything in an archive is over and already published.
    console.log(`Archives in the site: ${buildArchives(folder).join(", ") || "none"}`);
  } else if (cmd === "freeze" && folder) {
    const out = join(ARCHIVE_DIR, SEASON0);
    if (existsSync(join(out, "season.json"))) throw new Error(`${SEASON0} is already archived; an archive is never changed.`);
    const { archive, stats } = freezeContenders(folder, new Date());
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "season.json"), JSON.stringify(archive, null, 1) + "\n");
    writeFileSync(join(out, "stats.json"), JSON.stringify(stats) + "\n");
    console.log(`Archived ${archive.name}: ${archive.teams.length} teams, ${Object.keys(archive.files).length} matches, ${stats.players.length} players. Now add ${out}/logos/<CODE>.png.`);
  } else throw new Error("Use: npm run archive -- build <site folder>");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
