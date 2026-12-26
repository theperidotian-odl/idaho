// The site's team list comes from the Command Center's Teams tab: code, name, emoji, colours, competition and region.
// teamsFromSheet turns the tab into branding.json's shape; the CLI part writes it where the site is being built.
// Run: npm run teams -- <output path>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom, type SheetsApi } from "./sheet/api.js";

export interface BrandTeam { id: string; name: string; emoji: string; primary: string; secondary: string; competition: string; region: string; manager?: string; partner?: string; partnerLogo?: string }

const HEX = /^#[0-9a-fA-F]{6}$/;
export const COMPETITIONS = ["OWL", "Contenders", "Olympics"];

/** Reads the Teams tab: columns A to G by place, and the Manager column by its heading. Rows without a code or name are skipped.
 *  `manager` is "" for a team nobody manages: a blank cell, "NPC", or any OWL team (always automated, commissioner 2026-12-23).
 *  Problems come back as plain-English warnings. */
export async function teamsFromSheet(sheet: SheetsApi): Promise<{ teams: BrandTeam[]; warnings: string[] }> {
  const rows = await sheet.getValues("Teams!A2:Z1000");
  const head = (await sheet.getValues("Teams!A1:Z1"))[0] ?? [];
  const colOf = (h: string) => head.findIndex((x) => x.trim().toLowerCase() === h);
  const managerCol = colOf("manager");
  // OWL franchises only (commissioner 2026-12-26): the operating partner's name, and the code of its logo file in the Team logos
  // folder (TSM -> TSM.png). Type a partner in only once it is public: whatever is in the cell is published at the next deploy.
  const partnerCol = colOf("operating partner"), partnerLogoCol = colOf("partner logo");
  const teams: BrandTeam[] = [], warnings: string[] = [], seen = new Set<string>();
  rows.forEach((r, i) => {
    const [code = "", name = "", emoji = "", primary = "", secondary = "", competition = "", region = ""] = r.map((c) => c.trim());
    if (!code && !name) return;
    const row = i + 2;
    if (!code || !name) { warnings.push(`Teams row ${row} needs both a code and a name; it was left out.`); return; }
    if (seen.has(code)) { warnings.push(`Teams row ${row}: the code ${code} is used twice; the second one was left out.`); return; }
    seen.add(code);
    const colour = (c: string, what: string) => { if (c && !HEX.test(c)) { warnings.push(`Teams row ${row} (${code}): ${what} colour "${c}" is not #rrggbb; it was ignored.`); return ""; } return c.toUpperCase(); };
    if (competition && !COMPETITIONS.includes(competition)) warnings.push(`Teams row ${row} (${code}): competition "${competition}" is not one of ${COMPETITIONS.join(", ")}.`);
    let manager = managerCol < 0 || competition === "OWL" ? "" : (r[managerCol] ?? "").trim();
    if (/^npc$/i.test(manager)) manager = "";
    // The site is public, so an email address typed there by mistake is never published.
    if (/\S@\S/.test(manager)) { warnings.push(`Teams row ${row} (${code}): the Manager looks like an email address, so it was left out. Use a display name.`); manager = ""; }
    const team: BrandTeam = { id: code, name, emoji, primary: colour(primary, "primary"), secondary: colour(secondary, "secondary"), competition, region, manager };
    if (competition === "OWL") {
      const cell = (c: number) => (c < 0 ? "" : (r[c] ?? "").trim());
      team.partner = cell(partnerCol);
      team.partnerLogo = /^[A-Za-z0-9]+$/.test(cell(partnerLogoCol)) ? cell(partnerLogoCol).toUpperCase() : "";
    }
    teams.push(team);
  });
  return { teams, warnings };
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run teams -- _site/branding.json");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? ""));
  const { teams, warnings } = await teamsFromSheet(sheet);
  for (const w of warnings) console.log(`::warning::${w}`);
  if (!teams.length) throw new Error("The Teams tab has no teams; the site keeps its previous team list.");
  writeFileSync(out, JSON.stringify({ teams }, null, 1) + "\n");
  console.log(`Wrote ${teams.length} teams to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
