// The hourly exhibition matches for the live page: started as United States vs Korea (2026-12-09); now PER_HOUR matches every
// hour between Olympics teams drawn at random (commissioner, 2026-12-09 evening), a new draw and new results each hour. Builds the next day of them into the live page's data (data/live.dat).
// Each hour's result comes from a seed made from the service account's private key and the hour, so it is the same on every
// rebuild but cannot be worked out from the repository. To switch the exhibition off, set LIVE_TEST: "off" in sim.yml.
// Run: npm run livetest -- <output path>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } from "./sheet/api.js";
import { loadLeague } from "./engine/data.js";
import { playMatch } from "./engine/match.js";
import { easternDay, formsForDay } from "./engine/tick.js";
import type { League } from "./engine/types.js";
import { teamsFromSheet, type BrandTeam } from "./teams.js";
import { liveMatch, scramble, type LiveMatch } from "./live.js";
import { makeRng } from "./rng.js";

export const EXHIBITION = { team1: "United States", team2: "Korea", ids: ["USA", "KOR"] as [string, string] };
const HOUR = 3600_000;
/** A team that can play exhibitions: its name (as in the Line-ups tab) and its code. */
export interface FieldTeam { name: string; id: string }
/** Matches at once each hour (commissioner's go, 2026-12-09: test matches with all the Olympics teams). */
export const PER_HOUR = 2;

/** Exhibitions stop for good at 3 PM Eastern on 12/15 (commissioner, 2026-12-09): after that only official matches are played,
 * and the exhibitions' stats are wiped from the Stats page. */
export const EXHIBITIONS_END = Date.UTC(2026, 11, 15, 20);
/** Exhibition stats count from midnight Eastern on 12/10 (the first full day of the Olympics field and the scoreboard). */
export const STATS_FROM = Date.UTC(2026, 11, 10, 5);

/** One hour's exhibitions: `perHour` pairings drawn at random (seeded by the hour) from `field`; the first team drawn is
 * team 1 (home). None from EXHIBITIONS_END on. */
export function hourMatches(league: League, secret: string, s: number, field: FieldTeam[], perHour = PER_HOUR): LiveMatch[] {
  if (s >= EXHIBITIONS_END) return [];
  const key = new Date(s).toISOString().slice(0, 13), out: LiveMatch[] = [];
  const n = Math.max(1, Math.min(perHour, Math.floor(field.length / 2)));
  const draw = makeRng(`${secret}|exhibition-draw|${key}`), pool = field.slice();
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(draw() * (i + 1)); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
  const form = formsForDay(secret, easternDay(s), makeRng);
  for (let i = 0; i < n; i++) {
    const a = pool[2 * i]!, b = pool[2 * i + 1]!;
    const m = playMatch(a.name, b.name, { ...league, competition: "Olympics" }, makeRng(`${secret}|exhibition|${key}|${a.id}|${b.id}`), "fights", form);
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
  const field = olympicsField((await teamsFromSheet(sheet)).teams, league);
  if (field.length < 2) throw new Error("Fewer than two Olympics teams have a full line-up.");
  const secret = createHash("sha256").update(key.private_key).digest("hex");
  const matches = exhibitions(league, secret, Date.now(), LIVE_BACK, 24, field);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, scramble({ v: 1, built: Date.now(), matches }) + "\n");
  console.log(`Wrote ${matches.length} exhibition matches (${field.length} Olympics teams, ${PER_HOUR} an hour) to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
