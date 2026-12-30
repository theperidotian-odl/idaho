// The hourly exhibition matches for the live page: started as United States vs Korea (2026-12-09); now PER_HOUR matches every
// hour between Olympics teams drawn at random (commissioner, 2026-12-09 evening), a new draw and new results each hour. Builds the next day of them into the live page's data (data/live.dat).
// Each hour's result comes from a seed made from the service account's private key and the hour, so it is the same on every
// rebuild but cannot be worked out from the repository. To switch the exhibition off, set LIVE_TEST: "off" in sim.yml.
// Run: npm run livetest -- <output path>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } from "./sheet/api.js";
import { loadLeague } from "./engine/data.js";
import { playMatch } from "./engine/match.js";
import { easternDay, formsForDay } from "./engine/tick.js";
import type { League } from "./engine/types.js";
import { teamsFromSheet, type BrandTeam } from "./teams.js";
import { liveMatch, scramble, type LiveMatch } from "./live.js";
import { makeRng } from "./rng.js";
import { lineupFor } from "./engine/ratings.js";
import { liveWindow, officialFromSheet, finishedMatches, roundBreaks } from "./official.js";

export const EXHIBITION = { team1: "United States", team2: "Korea", ids: ["USA", "KOR"] as [string, string] };
const HOUR = 3600_000;
/** A team that can play exhibitions: its name (as in the Line-ups tab) and its code. */
export interface FieldTeam { name: string; id: string; region?: string }
/** The competition the exhibitions are played as (commissioner 2026-12-12: Contenders teams, was Olympics). */
export const EXHIBITION_COMP = "Contenders";
/** Matches at once each hour (commissioner's go, 2026-12-09: test matches with all the Olympics teams). */
export const PER_HOUR = 2;

/** Exhibitions stop for good after the 2 PM Eastern matches on 12/16 (commissioner, 2026-12-16; was 3 PM on 12/15): the last
 * ones start at 2 PM, nothing starts after that. Their stats are never recorded (EXH_STATS_END). */
export const EXHIBITIONS_END = Date.UTC(2026, 11, 16, 20);
/** Exhibition stats count from midnight Eastern on 12/10 (the first full day of the Olympics field and the scoreboard). */
export const STATS_FROM = Date.UTC(2026, 11, 10, 5);
/** Exhibition stats were wiped for good from midnight Eastern on 12/12 (commissioner 2026-12-12): exhibitions are no longer
 * recorded, and the Stats page stays blank until the official matches start on 12/18. */
export const EXH_STATS_END = Date.UTC(2026, 11, 12, 5);

/** One hour's exhibitions: `perHour` pairings drawn at random (seeded by the hour) from `field`; the first team drawn is
 * team 1 (home). None from EXHIBITIONS_END on. */
export function hourMatches(league: League, secret: string, s: number, field: FieldTeam[], perHour = PER_HOUR): LiveMatch[] {
  if (s >= EXHIBITIONS_END) return [];
  const key = new Date(s).toISOString().slice(0, 13), out: LiveMatch[] = [];
  const n = Math.max(1, Math.min(perHour, Math.floor(field.length / 2)));
  const draw = makeRng(`${secret}|exhibition-draw|${key}`), pool = field.slice();
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(draw() * (i + 1)); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
  const form = formsForDay(secret, easternDay(s), makeRng);
  // Pairs: the first team left in the shuffled pool, against the next one from another region (commissioner 2026-12-12:
  // never two teams of the same region). Teams without a region are treated as their own region. Nobody plays twice an hour.
  const pairs: [FieldTeam, FieldTeam][] = [];
  while (pairs.length < n && pool.length >= 2) {
    const a = pool.shift()!, j = pool.findIndex((x) => !a.region || !x.region || x.region !== a.region);
    if (j < 0) continue;
    pairs.push([a, pool.splice(j, 1)[0]!]);
  }
  for (const [a, b] of pairs) {
    const m = playMatch(a.name, b.name, { ...league, competition: EXHIBITION_COMP }, makeRng(`${secret}|exhibition|${key}|${a.id}|${b.id}`), "fights", form, `${secret}|exhibition|${key}|${a.id}|${b.id}`);
    out.push(liveMatch(`EXH-${key}-${a.id}-${b.id}`, m, [a.id, b.id], league, s, "Exhibition"));
  }
  return out;
}

/** The exhibition matches starting from `back` hours before `now` up to `ahead` hours after it. */
export function exhibitions(league: League, secret: string, now: number, back = 3, ahead = 24,
  field: FieldTeam[] = [{ name: EXHIBITION.team1, id: EXHIBITION.ids[0] }, { name: EXHIBITION.team2, id: EXHIBITION.ids[1] }],
  perHour = PER_HOUR): LiveMatch[] {
  const first = Math.floor(now / HOUR) * HOUR - back * HOUR, out: LiveMatch[] = [];
  for (let s = first; s <= now + ahead * HOUR; s += HOUR) out.push(...hourMatches(league, secret, s, field, perHour));
  return out;
}
export const LIVE_BACK = 3;
export { HOUR };

/** The Contenders teams that can field six (one per slot) on every map in the pool, with their regions. */
export function contendersField(teams: BrandTeam[], league: League): FieldTeam[] {
  const maps = league.maps.filter((m) => m.inPool).map((m) => m.name), lg = { ...league, competition: EXHIBITION_COMP };
  return teams.filter((t) => t.competition === EXHIBITION_COMP).filter((t) => {
    try { for (const m of maps.slice(0, 1)) lineupFor(t.name, m, lg, makeRng("field")); return true; } catch { return false; }
  }).map((t) => ({ name: t.name, id: t.id, region: t.region }));
}

/** The Olympics teams that have a full line-up in the Line-ups tab (tested, or the old Lineup column). */
export function olympicsField(teams: BrandTeam[], league: League): FieldTeam[] {
  const slots = (name: string) => league.lineups.filter((r) => r.team === name && r.competition === "Olympics" && (r.fallback || Object.keys(r.tested).length)).length;
  return teams.filter((t) => t.competition === "Olympics" && slots(t.name) >= 6).map((t) => ({ name: t.name, id: t.id }));
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run livetest -- _site/data/live.dat");
  const key = parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), key);
  const league = await loadLeague(sheet);
  const field = contendersField((await teamsFromSheet(sheet)).teams, league);
  const secret = createHash("sha256").update(key.private_key).digest("hex");
  const now = Date.now(), first = Math.floor(now / HOUR) * HOUR - LIVE_BACK * HOUR;
  const exh = exhibitions(league, secret, now, LIVE_BACK, 24, field);
  // The official Contenders matches (from 2026-12-18), in the same window.
  const { season, played, olympics } = await officialFromSheet(sheet, league, secret);
  const off = liveWindow(played, now, first, now + 24 * HOUR, season.order);
  const matches = [...exh, ...off].sort((a, b) => a.s - b.s || (a.k < b.k ? -1 : 1));
  mkdirSync(dirname(out), { recursive: true });
  // Breaks before playoff rounds still waiting on a match being played (the page counts them down once it ends).
  const breaks = roundBreaks(played, now, season.playoffWait, season.order);
  writeFileSync(out, scramble({ v: 1, built: now, matches, breaks }) + "\n");
  console.log(`Wrote ${exh.length} exhibition and ${off.length} official matches to ${out}`);
  // One file per finished official match, for the schedule's 🎥 links (live.html?match=<id>: final result and stats).
  const rdir = join(dirname(out), "matches"), done = finishedMatches(played, now);
  mkdirSync(rdir, { recursive: true });
  for (const [id, m] of done) writeFileSync(join(rdir, `${id}.dat`), scramble({ v: 1, built: now, matches: [m] }) + "\n");
  console.log(`Wrote ${done.size} match pages`);
  const et = (ms: number) => new Date(ms).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" });
  // THE LOGS ARE PUBLIC: never print anything that hints at a result (number of maps, end time, scores, winners).
  for (const m of off) console.log(`  ${et(m.s)} ET · ${m.label} · ${m.t1.id} vs ${m.t2.id} · ready`);
  const con = played.length - (olympics?.played.length ?? 0);
  console.log(`Season check: ${con} of ${season.matches.length} Contenders matches can be played.`);
  if (con < season.matches.length) console.log(`::warning::Only ${con} of ${season.matches.length} Contenders matches can be played; see the warnings above.`);
  if (olympics) {
    const n = olympics.played.length, all = olympics.season.matches.length;
    console.log(`Olympics check: ${n} of ${all} Olympics matches can be played.`);
    if (n < all) console.log(`::warning::Only ${n} of ${all} Olympics matches can be played; see the warnings above.`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
