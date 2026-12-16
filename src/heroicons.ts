// Hero icons from the Drive folder "Idaho Delta – Images / Hero icons" (commissioner, 2026-12-12/16): one PNG per hero, named
// as the Hero meta tab spells the hero (Ana.png, Dva.png, Soldier 76.png). The deploy copies them to the site as
// heroes/<key>.png, key = the name in lower case with only letters and digits ("soldier76"), and lists them in heroes.json.
// The live scoreboard shows the icon of the hero each player is on; a hero without a file shows its name instead.
// Run: npm run heroicons -- <site folder>   (needs GOOGLE_SERVICE_ACCOUNT_JSON; HERO_ICONS_FOLDER_ID overrides the folder)
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseServiceAccountKey, serviceAccountToken } from "./sheet/api.js";
import { driveList, isPng, type DriveFile } from "./logos.js";
import { HERO_ROLES } from "./engine/heroes.js";

export const HERO_ICONS_FOLDER = "1ndI65DSZ6Shv1dKj2t7lFJxXQyvjCMO8";
const MAX_BYTES = 2 * 1024 * 1024;

/** The key the site looks a hero up by: lower case, letters and digits only ("Soldier 76" -> "soldier76"). */
export const heroKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Which files become icons: "<hero>.png". A name that matches no known hero is still used, with a warning. */
export function pickHeroIcons(files: DriveFile[]): { picked: { key: string; id: string }[]; warnings: string[] } {
  const known = new Set(Object.keys(HERO_ROLES).map(heroKey));
  const picked: { key: string; id: string }[] = [], warnings: string[] = [], seen = new Set<string>();
  for (const f of files) {
    const m = /^(.+)\.png$/i.exec(f.name.trim());
    const k = m ? heroKey(m[1]!) : "";
    if (!k) { warnings.push(`Hero icons: "${f.name}" is not named <hero>.png; it was skipped.`); continue; }
    if (seen.has(k)) { warnings.push(`Hero icons: there are two files for ${m![1]}; only the first was used.`); continue; }
    if (f.size && Number(f.size) > MAX_BYTES) { warnings.push(`Hero icons: ${f.name} is over 2 MB; it was skipped.`); continue; }
    if (!known.has(k)) warnings.push(`Hero icons: "${f.name}" matches no hero on the Hero meta list (check the spelling).`);
    seen.add(k);
    picked.push({ key: k, id: f.id });
  }
  return { picked, warnings };
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the site folder, e.g. npm run heroicons -- _site");
  const key = parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
  const folder = (process.env.HERO_ICONS_FOLDER_ID ?? "").trim() || HERO_ICONS_FOLDER;
  const token = (await serviceAccountToken(key, "https://www.googleapis.com/auth/drive.readonly")).value;
  const auth = { authorization: `Bearer ${token}` };
  const { picked, warnings } = pickHeroIcons(await driveList(folder, auth, "Hero icons"));
  const dir = join(out, "heroes");
  mkdirSync(dir, { recursive: true });
  const icons: Record<string, string> = {};
  for (const p of picked) {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${p.id}?alt=media`, { headers: auth });
    const buf = Buffer.from(await res.arrayBuffer());
    if (!res.ok || !isPng(buf) || buf.length > MAX_BYTES) { warnings.push(`Hero icons: ${p.key}.png could not be used (not a PNG, too big, or not downloadable); the hero's name shows instead.`); continue; }
    writeFileSync(join(dir, `${p.key}.png`), buf);
    icons[p.key] = createHash("sha256").update(buf).digest("hex").slice(0, 10);
  }
  for (const w of warnings) console.log(`::warning::${w}`);
  writeFileSync(join(out, "heroes.json"), JSON.stringify({ icons }) + "\n");
  console.log(`Wrote ${Object.keys(icons).length} hero icons`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
