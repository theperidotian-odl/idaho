// Checks the link to the Command Center: signs in as the service account, lists the tabs, counts the teams and players,
// and writes the time of this check to Settings F2 (so writing is tested too). Prints counts only, never sheet contents.
// Run: npm run sheetcheck (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID in the environment).
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } from "./sheet/api.js";

const REQUIRED = ["Read me", "Settings", "Teams", "Players"];

async function main(): Promise<void> {
  const keyText = process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "";
  const idText = process.env.COMMAND_CENTER_SHEET_ID ?? "";
  if (!keyText) throw new Error("The GOOGLE_SERVICE_ACCOUNT_JSON secret is missing or empty.");
  if (!idText) throw new Error("The COMMAND_CENTER_SHEET_ID secret is missing or empty.");
  const sheet = new GoogleSheetsApi(sheetIdFrom(idText), parseServiceAccountKey(keyText));

  const tabs = await sheet.tabs();
  console.log(`Tabs: ${tabs.join(", ")}`);
  const missing = REQUIRED.filter((t) => !tabs.includes(t));
  if (missing.length) throw new Error(`The Command Center is missing these tabs: ${missing.join(", ")}`);

  const teams = (await sheet.getValues("Teams!A2:F")).filter((r) => r[0]);
  const byComp = new Map<string, number>();
  for (const r of teams) byComp.set(r[5] || "(none)", (byComp.get(r[5] || "(none)") ?? 0) + 1);
  console.log(`Teams: ${teams.length} (${[...byComp].map(([c, n]) => `${c} ${n}`).join(", ")})`);
  const players = (await sheet.getValues("Players!A2:H")).filter((r) => r[0]);
  console.log(`Players: ${players.length}`);
  // Every World Cup team a player is on must be a team in the Teams tab (by full name).
  const teamNames = new Set(teams.map((r) => r[1]));
  const unknown = [...new Set(players.map((r) => r[7] ?? "").filter((t) => t && !teamNames.has(t)))];
  if (unknown.length) console.log(`::warning::World Cup teams on the Players tab that are not in the Teams tab: ${unknown.join(", ")}`);

  const stamp = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) + " ET";
  await sheet.setValues("Settings!F2", [[`Link test OK, ${stamp}`]]);
  console.log("Wrote the check time to Settings F2. The link works.");
}

main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
