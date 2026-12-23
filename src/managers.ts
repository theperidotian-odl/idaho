// Where the My Team page finds the manager sign-in (apps-script/Managers.gs): the "Manager app URL" row of the Settings tab,
// copied into site.json. The address is public; the codes never are. Without the row the page says sign-in isn't on yet.
// Run: npm run managers -- <output path>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } from "./sheet/api.js";

/** Settings rows (name in A, value in B) -> the web app's address. Managers' codes are sent there, so only a Google Apps
 *  Script web app address is accepted. */
export function managerUrlFrom(rows: string[][]): { url: string; warnings: string[] } {
  const value = (rows.find((r) => (r[0] ?? "").trim().toLowerCase() === "manager app url")?.[1] ?? "").trim();
  if (!value) return { url: "", warnings: [] };
  if (/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(value)) return { url: value, warnings: [] };
  return { url: "", warnings: ["Settings: Manager app URL should look like https://script.google.com/macros/s/.../exec, so manager sign-in is off."] };
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run managers -- _site/site.json");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? ""));
  const { url, warnings } = managerUrlFrom(await sheet.getValues("Settings!A1:B200"));
  for (const w of warnings) console.log(`::warning::${w}`);
  writeFileSync(out, JSON.stringify({ managerUrl: url }) + "\n");
  console.log(`Manager sign-in is ${url ? "on" : "off"}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
