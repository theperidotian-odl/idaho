// The Players page's data (commissioner, 2026-12-22): every player on the Players tab with their name, role, nation, region,
// birthday, club team, signature heroes, the first season they are old enough (18) to play in, and whether
// they are old enough for the 2017 events. Those are the only
// columns read into the file: stats, ratings and every other sheet number stay out, because the site is public.
// Run: npm run players -- <output path>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { HERO_ROLES } from "./engine/heroes.js";
import { heroKey } from "./heroicons.js";
import { loadHistory, playedFor, type PlayedFor } from "./history.js";
import { flagFor, ROLE_EMOJI } from "./rosters.js";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom, type SheetsApi } from "./sheet/api.js";

/** The real seasons, first match to final. The Overwatch League ran 2018-2023; the Overwatch Champions Series (OWCS) stands
 *  in for the years after it, from its first open qualifier to its World Finals. */
export const SEASONS: { league: "OWL" | "OWCS"; year: number; start: string; end: string }[] = [
  { league: "OWL", year: 2018, start: "2018-01-10", end: "2018-07-28" },
  { league: "OWL", year: 2019, start: "2019-02-14", end: "2019-09-29" },
  { league: "OWL", year: 2020, start: "2020-02-08", end: "2020-10-10" },
  { league: "OWL", year: 2021, start: "2021-04-16", end: "2021-09-25" },
  { league: "OWL", year: 2022, start: "2022-05-05", end: "2022-11-04" },
  { league: "OWL", year: 2023, start: "2023-04-27", end: "2023-10-01" },
  { league: "OWCS", year: 2024, start: "2024-03-01", end: "2024-11-24" },
  { league: "OWCS", year: 2025, start: "2025-01-16", end: "2025-11-30" },
  { league: "OWCS", year: 2026, start: "2026-02-21", end: "2026-12-06" },
];

/** Free agents are players born before this day who are not on an OWL team (the page checks the team). */
export const FREE_AGENT_BORN_BEFORE = "2004-08-18";

/** The 2017 events (commissioner, 2026-12-23): the latest birthday that is old enough for each. Both real rulebooks ask for
 *  players over 13. Contenders counts that before the first day of competition (Season 1 opened August 19, 2017); the 2017
 *  World Cup, which Idaho calls the Olympics, counts it on May 9, 2017. A birthday later on does not let a player in. */
export const CONTENDERS_S1_BORN_BY = "2004-08-18";
export const OLYMPICS_2017_BORN_BY = "2004-05-09";

export interface Eligibility { season: string; from: string }

/** The first season that is still running when the player turns 18. `from` is their 18th birthday when it falls during that
 *  season (they can play from that day), "" when they are 18 before it opens. Null with no birthday or no season yet. */
export function eligibility(birthday: string): Eligibility | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthday);
  if (!m) return null;
  // Date.UTC turns Feb 29 into Mar 1 in a year without one.
  const at18 = new Date(Date.UTC(+m[1]! + 18, +m[2]! - 1, +m[3]!)).toISOString().slice(0, 10);
  const s = SEASONS.find((x) => x.end >= at18);
  return s ? { season: `${s.league} ${s.year}`, from: at18 > s.start ? at18 : "" } : null;
}

export interface DirectoryPlayer {
  id: string; name: string; role: string; nation: string; flag: string; region: string; birthday: string; club: string;
  heroes: string[]; season: string; from: string; bornInTime: boolean;
  /** Old enough for Contenders Season 1 (2017) and for the 2017 Olympics. False with no birthday. */
  contenders: boolean; olympics: boolean;
}

const HERO_NAMES = new Map(Object.keys(HERO_ROLES).map((h) => [heroKey(h), h]));

/** Reads the Players tab by header. Every named player is kept, on a team or not. */
export async function playersFromSheet(sheet: SheetsApi): Promise<{ players: DirectoryPlayer[]; warnings: string[] }> {
  const [head = [], ...rows] = await sheet.getValues("Players!A1:Z2000");
  const col = (h: string) => {
    const i = head.findIndex((x) => x.trim() === h);
    if (i < 0) throw new Error(`The Players tab is missing the column ${h}.`);
    return i;
  };
  const c = { id: col("ID"), name: col("Name"), role: col("Role"), nation: col("Nation"), region: col("Region"), birthday: col("Birthday"), club: col("Club team") };
  const heroCols = ["Hero 1", "Hero 2", "Hero 3"].map(col);
  const players: DirectoryPlayer[] = [], warnings: string[] = [];
  for (const r of rows) {
    const get = (i: number) => (r[i] ?? "").trim();
    const name = get(c.name);
    if (!name) continue;
    const birthday = /^\d{4}-\d{2}-\d{2}$/.test(get(c.birthday)) ? get(c.birthday) : "";
    if (!birthday) warnings.push(`${name} has no birthday the site can read (use 2001-05-31), so they show no age or season.`);
    const e = eligibility(birthday);
    players.push({
      id: get(c.id), name, role: get(c.role), nation: get(c.nation), flag: flagFor(get(c.nation)), region: get(c.region), birthday, club: get(c.club),
      heroes: heroCols.map(get).filter(Boolean).map((h) => HERO_NAMES.get(heroKey(h)) ?? h),
      season: e?.season ?? "", from: e?.from ?? "", bornInTime: birthday !== "" && birthday < FREE_AGENT_BORN_BEFORE,
      contenders: birthday !== "" && birthday <= CONTENDERS_S1_BORN_BY, olympics: birthday !== "" && birthday <= OLYMPICS_2017_BORN_BY,
    });
  }
  return { players, warnings };
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run players -- _site/players.json");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? ""));
  const { players, warnings } = await playersFromSheet(sheet);
  for (const w of warnings) console.log(`::warning::${w}`);
  // The teams each has played official matches for (src/history.ts). Without the history the page still lists the players.
  let teams = new Map<string, PlayedFor[]>();
  try { teams = playedFor(loadHistory()); } catch (e) { console.log(`::warning::Match history: ${e instanceof Error ? e.message : String(e)}`); }
  writeFileSync(out, JSON.stringify({ roleEmoji: ROLE_EMOJI, seasons: SEASONS.map((s) => `${s.league} ${s.year}`), players: players.map((p) => ({ ...p, played: teams.get(p.id) ?? [] })) }) + "\n");
  console.log(`Wrote ${players.length} players to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
