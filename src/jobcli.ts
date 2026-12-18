// The match job (sim.yml "Run the sim"): queues Discord posts for official matches that have ended (one per match) and the
// 4:20 PM Eastern group standings, in data/announce.json. The announce job sends them after the site is published.
// Results themselves are not stored: every build plays the season again from the private seed (src/official.ts).
// Writes changed=true|false and live=true|false to $GITHUB_OUTPUT.
// Run: npm run job   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } from "./sheet/api.js";
import { loadLeague } from "./engine/data.js";
import { officialFromSheet, regionName, OFFICIAL_COMP } from "./official.js";
import { ANNOUNCE_FILE, groupDayPost, loadAnnounce, postTeam, queueResult, queueStandings, resultPost, saveAnnounce, standingsDue } from "./discord.js";
import { parseCalendar, simAt } from "./calendar.js";
import { makeRng } from "./rng.js";

async function main(): Promise<void> {
  const now = Date.now();
  const key = parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), key);
  const league = await loadLeague(sheet);
  const secret = createHash("sha256").update(key.private_key).digest("hex");
  const { season, teams, played } = await officialFromSheet(sheet, league, secret);
  const hints = new Map((await sheet.getValues("Teams!A2:H1000").catch(() => [] as string[][])).map((r) => [(r[0] ?? "").trim(), (r[7] ?? "").trim()]));
  const cal = parseCalendar(await sheet.getValues("Calendar!A1:Z3000").catch(() => [] as string[][])).rows;
  const byId = new Map(teams.map((t) => [t.id, t]));
  const pt = (id: string) => { const t = byId.get(id); return postTeam(t ?? { id, name: id, emoji: "" }, hints.get(id) ?? ""); };

  const before = existsSync(ANNOUNCE_FILE) ? readFileSync(ANNOUNCE_FILE, "utf8") : "";
  let a = loadAnnounce(ANNOUNCE_FILE);
  const ended = played.filter((p) => p.live.e <= now);
  a = queueResult(a, ended.map((p) => resultPost({
    id: p.match.id, competition: OFFICIAL_COMP, region: regionName(p.match.region), stage: p.match.stage, day: p.match.day + 1,
    match: p.live, t1: pt(p.match.team1!), t2: pt(p.match.team2!), weights: league.weights, sim: simAt(cal, p.live.e),
  })));
  const results = new Map(ended.map((p) => [p.match.id, { ...p.match.result!, endMs: p.live.e }]));
  const names = new Map(teams.map((t) => [t.id, { name: t.name, emoji: t.emoji }]));
  for (const date of season.dates) {
    if (standingsDue(date) > now) continue;
    const d = groupDayPost(season, results, date, names, (k) => makeRng(`contenders|coin|${k}`));
    if (d) a = queueStandings(a, d);
  }
  saveAnnounce(ANNOUNCE_FILE, a);
  const changed = readFileSync(ANNOUNCE_FILE, "utf8") !== before;
  console.log(`${ended.length} official matches have ended; ${a.pending.length} match posts and ${a.pendingDays.length} standings posts waiting.`);
  const out = process.env.GITHUB_OUTPUT;
  if (out) appendFileSync(out, `changed=${changed}\nlive=${process.env.LIVE_TEST === "on"}\n`);
}

// A problem here must never stop the site from being published: warn, report "no change", and try again next run.
main().catch((e: unknown) => {
  console.log(`::warning::Match job: ${e instanceof Error ? e.message : String(e)}`);
  const out = process.env.GITHUB_OUTPUT;
  if (out) appendFileSync(out, `changed=false\nlive=${process.env.LIVE_TEST === "on"}\n`);
});
