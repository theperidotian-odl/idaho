// The Team Rosters page's data: for every player on a team, their name, role and nation (with emoji), and which club team
// and Olympics team they are on, and their birthday (public, commissioner 2026-12-10: for age and OWL eligibility on the sim
// date). Built from the Players tab at deploy time. Nothing else from the tab (no stats) is written, because the site is public.
// Run: npm run rosters -- <output path>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom, type SheetsApi } from "./sheet/api.js";

export interface RosterPlayer { name: string; role: string; nation: string; flag: string; club: string; olympics: string; birthday: string; sub?: boolean }

export const ROLE_EMOJI: Record<string, string> = { Tank: "🛡️", Damage: "⚔️", Support: "💉" };

/** Nation names as written on the Players tab -> two-letter codes, turned into flag emoji. */
const NATION_CODES: Record<string, string> = {
  Argentina: "AR", Australia: "AU", Austria: "AT", Belgium: "BE", Brazil: "BR", Cambodia: "KH", Canada: "CA", Chile: "CL",
  China: "CN", Colombia: "CO", Denmark: "DK", Estonia: "EE", Finland: "FI", France: "FR", Germany: "DE", "Hong Kong": "HK",
  Iceland: "IS", India: "IN", Ireland: "IE", Japan: "JP", Korea: "KR", Mexico: "MX", Netherlands: "NL", "New Zealand": "NZ",
  Norway: "NO", Pakistan: "PK", Philippines: "PH", Poland: "PL", Portugal: "PT", "Puerto Rico": "PR", Romania: "RO",
  Russia: "RU", "Saudi Arabia": "SA", Singapore: "SG", Spain: "ES", Sweden: "SE", Taiwan: "TW", Thailand: "TH", Turkey: "TR",
  "United Kingdom": "GB", "United States": "US", Vietnam: "VN", Italy: "IT", Israel: "IL", Ukraine: "UA", Lithuania: "LT",
  Latvia: "LV", Czechia: "CZ", Switzerland: "CH", Greece: "GR", Hungary: "HU", Peru: "PE", Uruguay: "UY", Venezuela: "VE",
  Indonesia: "ID", Malaysia: "MY", Kuwait: "KW", "United Arab Emirates": "AE", Qatar: "QA", Egypt: "EG", Morocco: "MA",
  "South Africa": "ZA", Croatia: "HR", Serbia: "RS", Slovakia: "SK", Slovenia: "SI", Bulgaria: "BG", Belarus: "BY",
  Kazakhstan: "KZ", Mongolia: "MN", Macau: "MO", Jordan: "JO", Lebanon: "LB", Bahrain: "BH", Oman: "OM", "Costa Rica": "CR",
  Guatemala: "GT", "Dominican Republic": "DO", Ecuador: "EC", Bolivia: "BO", Paraguay: "PY", Panama: "PA", Luxembourg: "LU",
};

export function flagFor(nation: string): string {
  const code = NATION_CODES[nation];
  return code ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : "";
}

/** Reads Players!A1:BZ by header. Only players on a club team or an Olympics team are kept. */
export async function rostersFromSheet(sheet: SheetsApi): Promise<{ players: RosterPlayer[]; warnings: string[] }> {
  const [head = [], ...rows] = await sheet.getValues("Players!A1:BZ2000");
  const col = (h: string) => head.findIndex((x) => x.trim() === h);
  const c = { name: col("Name"), role: col("Role"), nation: col("Nation"), club: col("Club team"), olympics: col("Olympics team"), birthday: col("Birthday"), sub: col("Auto sub") };
  const missing = Object.entries(c).filter(([k, i]) => i < 0 && k !== "birthday" && k !== "sub").map(([k]) => k);
  if (missing.length) throw new Error(`The Players tab is missing columns: ${missing.join(", ")}`);
  const players: RosterPlayer[] = [], warnings: string[] = [], noFlag = new Set<string>();
  for (const r of rows) {
    const get = (i: number) => (r[i] ?? "").trim();
    const p = { name: get(c.name), role: get(c.role), nation: get(c.nation), flag: "", club: get(c.club), olympics: get(c.olympics), birthday: /^\d{4}-\d{2}-\d{2}$/.test(get(c.birthday)) ? get(c.birthday) : "" };
    if (!p.name || (!p.club && !p.olympics)) continue;
    // An auto-sub on a managed team (src/autosub.ts): marked Ⓢ on Team Rosters.
    if (c.sub >= 0 && p.club && get(c.sub)) (p as RosterPlayer).sub = true;
    p.flag = flagFor(p.nation);
    if (p.nation && !p.flag) noFlag.add(p.nation);
    players.push(p);
  }
  if (noFlag.size) warnings.push(`No flag known for: ${[...noFlag].join(", ")} (add it to NATION_CODES in src/rosters.ts).`);
  return { players, warnings };
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run rosters -- _site/rosters.json");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? ""));
  const { players, warnings } = await rostersFromSheet(sheet);
  for (const w of warnings) console.log(`::warning::${w}`);
  writeFileSync(out, JSON.stringify({ roleEmoji: ROLE_EMOJI, players }, null, 1) + "\n");
  console.log(`Wrote ${players.length} rostered players to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
