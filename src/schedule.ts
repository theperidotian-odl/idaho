// Builds the schedule page's data (data/schedule.json) from the Command Center: the Groups tab (drawn once, 2026-12-09)
// laid out on the event dates. Results are added by the match job as they are revealed; none are written here.
// Run: npm run schedule -- <output path>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom, type SheetsApi } from "./sheet/api.js";
import { coinKeyOf, EVENT_DATES, publicContenders, REGIONS, seasonFromGroups, type Season } from "./contenders.js";
import { makeRng } from "./rng.js";
import { publicOlympics } from "./olympics.js";

export const ABOUT = "Each region's 8 teams play in two groups of four. The top two from each group reach the semifinals (A1 vs B2, B1 vs A2), then the regional Grand final. All matches are first to 3 maps.";

/** Groups!A:D = Region (name or code), Group (A/B), Code, Team. */
export async function groupsFromSheet(sheet: SheetsApi): Promise<Season["groups"]> {
  const rows = await sheet.getValues("Groups!A2:D200");
  // A team's code can change on the Teams tab after the draw (commissioner 2026-12-13): the Team name in column D finds the
  // team's current code there, so the draw never needs redoing. A name not on the Teams tab keeps the Groups tab's code.
  const codeByName = new Map<string, string>();
  for (const t of await sheet.getValues("Teams!A2:B1000").catch(() => [] as string[][])) { const [c = "", n = ""] = t.map((x) => x.trim()); if (c && n) codeByName.set(n, c); }
  const groups: Season["groups"] = {};
  for (const r of rows) {
    const [region = "", group = "", groupCode = "", name = ""] = r.map((c) => c.trim());
    const code = codeByName.get(name) ?? groupCode;
    if (!code || region === "Olympics") continue; // the Olympics' own rows (src/olympics.ts)
    // The tab may still say "Asia", the Pacific region's name until 2026-12-23.
    const reg = REGIONS.find((x) => x.code === region || x.name === region || (x.code === "PAC" && region === "Asia"));
    if (!reg) throw new Error(`Groups tab: "${region}" is not a Contenders region (${REGIONS.map((x) => x.name).join(", ")}).`);
    if (group !== "A" && group !== "B") throw new Error(`Groups tab: ${code} has the group "${group}" (use A or B).`);
    (groups[reg.code] ??= { A: [], B: [] })[group].push(code);
  }
  return groups;
}

/** `groups`: the archived draw, when the season is in the Archive; otherwise the Groups tab is read. */
export async function scheduleData(sheet: SheetsApi, reveal?: (season: Season) => Season, groups?: Season["groups"] | null, current?: Season, olympics?: Season | null) {
  const drawn = current ?? seasonFromGroups(groups ?? await groupsFromSheet(sheet), EVENT_DATES);
  // Results of the official matches that have ended (src/official.ts), when the build can play them.
  const season = reveal ? reveal(drawn) : drawn;
  // The coin for standings ties is seeded by the region and group, so a tie always breaks the same way.
  const contenders = publicContenders(season, (k) => makeRng(`${coinKeyOf(season)}|coin|${k}`));
  return {
    competitions: [
      { ...contenders, about: ABOUT },
      { id: "OWL", name: "Overwatch League", matches: [] },
      // The Olympics, once drawn (src/olympics.ts); until then an empty tab.
      olympics ? publicOlympics(reveal ? reveal(olympics) : olympics, (k) => makeRng(`${coinKeyOf(olympics)}|coin|${k}`)) : { id: "Olympics", name: "Olympics", matches: [] },
    ],
  };
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run schedule -- _site/data/schedule.json");
  const key = parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), key);
  const { loadLeague } = await import("./engine/data.js");
  const { officialFromSheet, revealedSeason } = await import("./official.js");
  const secret = createHash("sha256").update(key.private_key).digest("hex"), now = Date.now();
  const { season: current, played, olympics } = await officialFromSheet(sheet, await loadLeague(sheet), secret);
  const data = await scheduleData(sheet, (season) => revealedSeason(season, played, now), null, current, olympics?.season);
  const shown = data.competitions[0]!.matches.filter((m: { result?: unknown }) => m.result).length;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(data) + "\n");
  console.log(`Wrote the schedule (${data.competitions[0]!.matches.length} Contenders matches, ${shown} results) to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
