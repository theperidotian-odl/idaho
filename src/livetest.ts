// The hourly exhibition match for the live page (commissioner, 2026-12-09): United States vs Korea, starting on every hour,
// a new match with a new result each hour. Builds the next day of them into the live page's data (data/live.dat).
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
import { liveMatch, scramble, type LiveMatch } from "./live.js";
import { makeRng } from "./rng.js";

export const EXHIBITION = { team1: "United States", team2: "Korea", ids: ["USA", "KOR"] as [string, string] };
const HOUR = 3600_000;

/** The exhibition matches starting from `back` hours before `now` up to `ahead` hours after it. */
export function exhibitions(league: League, secret: string, now: number, back = 3, ahead = 24): LiveMatch[] {
  const first = Math.floor(now / HOUR) * HOUR - back * HOUR, out: LiveMatch[] = [];
  for (let s = first; s <= now + ahead * HOUR; s += HOUR) {
    const key = new Date(s).toISOString().slice(0, 13);
    const form = formsForDay(secret, easternDay(s), makeRng);
    const m = playMatch(EXHIBITION.team1, EXHIBITION.team2, league, makeRng(`${secret}|exhibition|${key}`), "fights", form);
    out.push(liveMatch(`EXH-${key}`, m, EXHIBITION.ids, league, s, "Exhibition"));
  }
  return out;
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run livetest -- _site/data/live.dat");
  const key = parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
  const league = await loadLeague(new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), key));
  const secret = createHash("sha256").update(key.private_key).digest("hex");
  const matches = exhibitions(league, secret, Date.now());
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, scramble({ v: 1, built: Date.now(), matches }) + "\n");
  console.log(`Wrote ${matches.length} exhibition matches to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
