// Team logos from the Drive folder "Idaho Delta – Images / Team logos" (commissioner, 2026-12-12): one PNG per team, named by
// the team's code (LGD.png, USA.png). The deploy copies them to the site as logos/CODE.png and lists them in logos.json; any
// team without a file keeps its emoji. The folder is shared (Viewer) with the site's service account.
// Run: npm run logos -- <site folder>   (needs GOOGLE_SERVICE_ACCOUNT_JSON; LOGOS_FOLDER_ID overrides the folder)
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { parseServiceAccountKey, serviceAccountToken } from "./sheet/api.js";

export const TEAM_LOGOS_FOLDER = "1HPo49IotVGbXr3R_G5X-_Z5OIyQmFbuK";
const MAX_BYTES = 2 * 1024 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The site's copy is at most this many pixels on a side: over three times the largest size a logo is shown. */
export const SITE_LOGO_PX = 256;

/** A smaller copy for the site (still lossless PNG, transparency kept). The original is used when it is already small, or
 *  when the copy would not be a smaller file. The Drive file itself is never touched. */
export async function siteLogo(buf: Buffer): Promise<Buffer> {
  try {
    const meta = await sharp(buf).metadata();
    if (Math.max(meta.width ?? 0, meta.height ?? 0) <= SITE_LOGO_PX) return buf;
    const small = await sharp(buf).resize(SITE_LOGO_PX, SITE_LOGO_PX, { fit: "inside" }).png({ compressionLevel: 9 }).toBuffer();
    return small.length < buf.length ? small : buf;
  } catch { return buf; }
}

export interface DriveFile { id: string; name: string; mimeType: string; size?: string }

/** Which files become logos: CODE.png (any letter case in ".png"), code = letters/digits. Later duplicates are skipped. */
export function pickLogos(files: DriveFile[]): { picked: { code: string; id: string }[]; warnings: string[] } {
  const picked: { code: string; id: string }[] = [], warnings: string[] = [], seen = new Set<string>();
  for (const f of files) {
    const m = /^([A-Za-z0-9]{1,8})\.png$/i.exec(f.name.trim());
    if (!m) { warnings.push(`Team logos: "${f.name}" is not named CODE.png; it was skipped.`); continue; }
    const code = m[1]!.toUpperCase();
    if (seen.has(code)) { warnings.push(`Team logos: there are two files for ${code}; only the first was used.`); continue; }
    if (f.size && Number(f.size) > MAX_BYTES) { warnings.push(`Team logos: ${f.name} is over 2 MB; it was skipped.`); continue; }
    seen.add(code);
    picked.push({ code, id: f.id });
  }
  return { picked, warnings };
}

/** Every file (not sub-folder) in a Drive folder. `label` names the folder in error messages. */
export async function driveList(folder: string, auth: Record<string, string>, label: string): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let page = "";
  do {
    const q = encodeURIComponent(`'${folder}' in parents and trashed = false`);
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,size)&pageSize=200&orderBy=name${page ? `&pageToken=${page}` : ""}`, { headers: auth });
    if (!res.ok) {
      const why = ((await res.text()).match(/"message":\s*"([^"]{0,300})/) ?? [])[1] ?? "";
      throw new Error(`Google Drive answered ${res.status} listing the ${label} folder${why ? ` (${why})` : ""}. Check that the Google Drive API is enabled for the service account's project and that the folder is shared with the service account.`);
    }
    const body = (await res.json()) as { files?: DriveFile[]; nextPageToken?: string };
    files.push(...(body.files ?? []).filter((f) => f.mimeType !== "application/vnd.google-apps.folder"));
    page = body.nextPageToken ?? "";
  } while (page);
  return files;
}

export function isPng(b: Buffer): boolean { return b.length > 8 && b.subarray(0, 8).equals(PNG); }

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the site folder, e.g. npm run logos -- _site");
  const key = parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
  const folder = (process.env.LOGOS_FOLDER_ID ?? "").trim() || TEAM_LOGOS_FOLDER;
  const token = (await serviceAccountToken(key, "https://www.googleapis.com/auth/drive.readonly")).value;
  const auth = { authorization: `Bearer ${token}` };
  const files = await driveList(folder, auth, "Team logos");
  const { picked, warnings } = pickLogos(files);
  const dir = join(out, "logos");
  mkdirSync(dir, { recursive: true });
  const logos: Record<string, string> = {};
  for (const p of picked) {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${p.id}?alt=media`, { headers: auth });
    const buf = Buffer.from(await res.arrayBuffer());
    if (!res.ok || !isPng(buf) || buf.length > MAX_BYTES) { warnings.push(`Team logos: ${p.code}.png could not be used (not a PNG, too big, or not downloadable); the team keeps its emoji.`); continue; }
    const small = await siteLogo(buf);
    writeFileSync(join(dir, `${p.code}.png`), small);
    logos[p.code] = createHash("sha256").update(small).digest("hex").slice(0, 10); // version, so a replaced logo is not cached
  }
  for (const w of warnings) console.log(`::warning::${w}`);
  writeFileSync(join(out, "logos.json"), JSON.stringify({ logos }) + "\n");
  console.log(`Wrote ${Object.keys(logos).length} team logos (${Object.keys(logos).join(", ") || "none"})`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
