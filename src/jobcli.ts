// The match job (sim.yml "Run the sim"): queues Discord posts for official matches that have ended (one per match) and the
// 4:20 PM Eastern group standings, in data/announce.json. The announce job sends them after the site is published.
// It also locks matches (src/locks.ts): from 10 minutes before a match starts, its result is saved in data/results and later
// builds never play it again, so a sheet edit can't change it.
// Each ended match is also added to the permanent match history (src/history.ts, data/history.json).
// Writes changed=true|false and live=true|false to $GITHUB_OUTPUT.
// Run: npm run job   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { jerseysFromSheet, type Jerseys } from "./jerseys.js";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } from "./sheet/api.js";
import { loadLeague } from "./engine/data.js";
import { coinOf, officialFromSheet, REPLAYS, regionName, seasonName, slotStart } from "./official.js";
import { LOCK_LEAD, publishedMatch, saveLocks } from "./locks.js";
import { addToHistory, loadHistory, saveHistory } from "./history.js";
import { unscramble, type LiveMatch } from "./live.js";
import { SITE_URL, ANNOUNCE_FILE, groupDayPost, olympicsDayPost, loadAnnounce, postTeam, queueResult, queueStandings, resultPost, saveAnnounce, standingsDue } from "./discord.js";
import { parseCalendar, simAt } from "./calendar.js";
import { freezeIfDue } from "./draw.js";
import { SEASON1_PLAN } from "./contenders.js";
import { freezeOlympicsIfReady, OLY, OLYMPICS_NAME } from "./olympics.js";
import { driveLogoSaver, findSignings, loadSignings, saveSignings, SIGNINGS_FILE } from "./signings.js";
import { teamsFromSheet } from "./teams.js";
import { runScrims } from "./scrims.js";
import { dueDays, loadRanked, owlSeasonFrom, playDay, RANKED_FILE, saveRanked, START_SR, RANKED_HOUR } from "./ranked.js";

async function main(): Promise<void> {
  const now = Date.now();
  const key = parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), key);
  const league = await loadLeague(sheet);
  const secret = createHash("sha256").update(key.private_key).digest("hex");
  // Contenders Season 1: the draw and the rosters are saved once, from 3:30 PM Eastern on 12/27 (src/draw.ts).
  const drawn = await freezeIfDue(SEASON1_PLAN.key, sheet, league, now, (s) => console.log(`::warning::${s}`));
  if (drawn) console.log(`Saved the ${SEASON1_PLAN.name} draw and rosters.`);
  // The Olympics: the groups and national teams are saved once all 16 are in the Groups tab (src/olympics.ts).
  const olyDrawn = await freezeOlympicsIfReady(sheet, league, now, (s) => console.log(`::warning::${s}`));
  if (olyDrawn) console.log("Saved the Olympics draw and national teams.");
  // Matches that should be locked but have no file yet: take what the website shows, if it has them.
  const { season, teams, played, olympics } = await officialFromSheet(sheet, league, secret, undefined, async (s, have) => {
    const seen = new Map<string, LiveMatch>();
    for (const m of s.matches) if (slotStart(m.date, m.hour) - LOCK_LEAD <= now && !have.has(m.id)) {
      const p = await publishedMatch(m.id, SITE_URL, unscramble);
      // A replayed match: never take the old copy the website may still show (its start is the old slot).
      if (p && (!REPLAYS[m.id] || p.s === slotStart(m.date, m.hour))) seen.set(m.id, p);
    }
    if (seen.size) console.log(`Locking ${seen.size} matches as the website shows them.`);
    return seen;
  });
  const locked = saveLocks(new Map(played.map((p) => [p.match.id, p.live])), secret, now);
  if (locked) console.log(`Locked results: ${locked} files written.`);
  // A problem with the history must not hold back results or posts: warn, and the next run adds what is missing.
  let recorded = 0;
  try {
    const was = loadHistory(), is = addToHistory(was, played.map((p) => p.live), league.players, now);
    recorded = is.matches.length - was.matches.length;
    if (recorded) saveHistory(is);
    const old = new Set(was.matches.map((m) => m.key));
    const noId = is.matches.filter((m) => !old.has(m.key)).flatMap((m) => m.teams.flatMap((t) => t.players.filter((p) => !p.id).map((p) => `${p.name} (${t.name})`)));
    if (recorded) console.log(`Match history: ${recorded} matches added.`);
    if (noId.length) console.log(`::warning::Match history: no single Players tab ID for ${[...new Set(noId)].join(", ")}; kept by name.`);
  } catch (e) { console.log(`::warning::Match history: ${e instanceof Error ? e.message : String(e)}`); }
  // OWL signings from managed teams (src/signings.ts): the manager's stars and the player's "signed from" mark.
  let signed = false;
  try {
    const before = existsSync(SIGNINGS_FILE) ? readFileSync(SIGNINGS_FILE, "utf8") : "";
    const { next, added } = await findSignings(loadSignings(), league.players, (await teamsFromSheet(sheet)).teams, new Date(now), driveLogoSaver(key, new Date(now), (s) => console.log(`::warning::${s}`)));
    for (const x of added) console.log(`OWL signing: ${x.name} from ${x.from.name} (manager ${x.manager}) to ${x.toName}.`);
    saveSignings(next);
    signed = readFileSync(SIGNINGS_FILE, "utf8") !== before;
  } catch (e) { console.log(`::warning::OWL signings: ${e instanceof Error ? e.message : String(e)}`); }
  // Ranked (src/ranked.ts): each match day's hidden 5 AM games, for the SR leaderboard. Never holds back anything else.
  let ranked = false;
  try {
    let r = loadRanked();
    const days = dueDays(r, season.dates, now);
    if (days.length) {
      const owlTeams = new Set(teams.filter((t) => t.competition === "OWL").map((t) => t.name));
      const owlSeason = owlSeasonFrom(await sheet.getValues("Settings!A1:B200").catch(() => [] as string[][]));
      const before = r.players;
      const calRows = parseCalendar(await sheet.getValues("Calendar!A1:Z3000").catch(() => [] as string[][])).rows;
      for (const d of days) { const at = slotStart(d.slice(0, 10), RANKED_HOUR); r = playDay(r, d, league, secret, owlTeams, owlSeason, at, simAt(calRows, at)); }
      // The arrows show the change since the last update, however many rounds it played.
      for (const [id, e] of Object.entries(r.players)) e.prev = before[id]?.sr ?? START_SR;
      saveRanked(r);
      ranked = true;
      console.log(`Ranked: played ${days.join(", ")}.`);
    } else if (!existsSync(RANKED_FILE)) { saveRanked(r); ranked = true; }
  } catch (e) { console.log(`::warning::Ranked: ${e instanceof Error ? e.message : String(e)}`); }
  // OWL franchise scrims (src/scrims.ts): each finished hour's internal matches, kept out of results, history and chemistry.
  let scrims = false;
  try { scrims = await runScrims(league, secret, now, sheet); } catch (e) { console.log(`::warning::Scrims: ${e instanceof Error ? e.message : String(e)}`); }
  const hints = new Map((await sheet.getValues("Teams!A2:H1000").catch(() => [] as string[][])).map((r) => [(r[0] ?? "").trim(), (r[7] ?? "").trim()]));
  const cal = parseCalendar(await sheet.getValues("Calendar!A1:Z3000").catch(() => [] as string[][])).rows;
  const byId = new Map(teams.map((t) => [t.id, t]));
  // Jersey numbers for the MVP line, read only (the deploy fills them). Olympics teams have none.
  const jerseys = await jerseysFromSheet(sheet, { fill: false }).then((j) => j.jerseys).catch(() => ({} as Jerseys));
  const pt = (id: string) => { const t = byId.get(id); return postTeam(t ?? { id, name: id, emoji: "" }, hints.get(id) ?? ""); };

  const before = existsSync(ANNOUNCE_FILE) ? readFileSync(ANNOUNCE_FILE, "utf8") : "";
  let a = loadAnnounce(ANNOUNCE_FILE);
  const ended = played.filter((p) => p.live.e <= now);
  a = queueResult(a, ended.map((p) => resultPost({
    id: p.match.id, competition: p.match.region === OLY ? OLYMPICS_NAME : seasonName(season), region: p.match.region === OLY ? "" : regionName(p.match.region), stage: p.match.stage, day: p.match.day + 1,
    match: p.live, t1: pt(p.match.team1!), t2: pt(p.match.team2!), weights: league.weights, sim: simAt(cal, p.live.e), jersey: (team, n) => jerseys[team]?.[n],
  })));
  const results = new Map(ended.map((p) => [p.match.id, { ...p.match.result!, endMs: p.live.e }]));
  const names = new Map(teams.map((t) => [t.id, { name: t.name, emoji: t.emoji }]));
  for (const date of season.dates) {
    if (standingsDue(date) > now) continue;
    const d = groupDayPost(season, results, date, names, coinOf(season));
    if (d) a = queueStandings(a, d);
  }
  if (olympics) for (const date of olympics.season.dates) {
    if (standingsDue(date) > now) continue;
    const d = olympicsDayPost(olympics.season, results, date, names, coinOf(olympics.season));
    if (d) a = queueStandings(a, d);
  }
  saveAnnounce(ANNOUNCE_FILE, a);
  const changed = !!drawn || !!olyDrawn || signed || ranked || scrims || locked > 0 || recorded > 0 || readFileSync(ANNOUNCE_FILE, "utf8") !== before;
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
