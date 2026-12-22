// One check before locking goes live: are the finished matches on the website, the ones a fresh build plays, and the ones
// posted to Discord (git history of data/announce.json) the same? Finished matches only; prints counts, nothing else.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } from "./sheet/api.js";
import { loadLeague } from "./engine/data.js";
import { officialFromSheet, playSeason } from "./official.js";
import { publishedMatch, saveLocks, loadLocks } from "./locks.js";
import { unscramble, type LiveMatch } from "./live.js";
import { SITE_URL, mvpOf, type AnnounceFile, type ResultPost } from "./discord.js";

const key = parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), key);
const league = await loadLeague(sheet), secret = createHash("sha256").update(key.private_key).digest("hex"), now = Date.now();
const { season, teams, played } = await officialFromSheet(sheet, league, secret);
const over = played.filter((p) => p.live.e <= now), seen = new Map<string, LiveMatch>();
for (const p of over) { const m = await publishedMatch(p.match.id, SITE_URL, unscramble); if (m) seen.set(p.match.id, m); }
console.log(`finished: ${over.length}; on the website: ${seen.size}`);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const diff = over.filter((p) => seen.has(p.match.id) && !same(seen.get(p.match.id), p.live)).map((p) => p.match.id);
console.log(`website differs from a fresh build: ${diff.length} ${diff.join(" ")}`);

const posts = new Map<string, ResultPost>();
for (const c of execFileSync("git", ["log", "--format=%H", "origin/main", "--", "data/announce.json"], { encoding: "utf8" }).trim().split("\n")) {
  const a = JSON.parse(execFileSync("git", ["show", `${c}:data/announce.json`], { encoding: "utf8", maxBuffer: 1e8 })) as AnnounceFile;
  for (const p of a.pending) posts.set(p.id, p);
}
const odd: string[] = [];
let n = 0;
for (const [id, m] of seen) {
  const p = posts.get(id);
  if (!p) continue;
  n++;
  const what = [p.endMs !== m.e && "end", p.w !== m.w && "winner", !same(p.maps.map((x) => [x.map, x.w, x.sc]), m.m.map((x) => [x.map, x.w, x.sc])) && "maps", p.mvp !== mvpOf(m, league.weights) && "mvp",
    (p.t1.id !== m.t1.id || p.t2.id !== m.t2.id) && "teams"].filter(Boolean);
  if (what.length) odd.push(`${id}(${what.join(",")})`);
}
console.log(`Discord posts compared: ${n} of ${seen.size}; different: ${odd.length} ${odd.join(" ")}`);

// The real files, written to a scratch folder and read back.
const dir = mkdtempSync(`${tmpdir()}/locks-`), names = new Map(teams.map((t) => [t.id, t.name]));
const wrote = saveLocks(new Map([...seen]), secret, now, dir), locks = loadLocks(secret, dir);
const again = playSeason(season, { ...league, players: [] }, secret, names, () => {}, locks);
console.log(`files written: ${wrote}; read back: ${locks.size}; matches unchanged with no players at all in the sheet: ${again.filter((p) => same(p.live, seen.get(p.match.id))).length}`);
