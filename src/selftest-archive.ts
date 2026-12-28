// Tests the Archive (src/archive.ts): the committed Contenders Season 0 agrees with its saved matches, nothing private is in it,
// and changing the Command Center afterwards changes nothing that shows the season.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ARCHIVE_DIR, SEASON0, archivedGroups, archivedMatches, buildArchives, keepOnSite, loadArchive, replaySeason, seasonStats } from "./archive.js";
import { SEASON1_PLAN, publicContenders } from "./contenders.js";
import { loadDraw } from "./draw.js";
import { revealedSeason } from "./official.js";
import { makeRng } from "./rng.js";
import { MemorySheets } from "./sheet/memory.js";
import { unscramble } from "./live.js";

const a = loadArchive(SEASON0)!, dir = join(ARCHIVE_DIR, SEASON0), stats = JSON.parse(readFileSync(join(dir, "stats.json"), "utf8"));
assert.equal(a.teams.length, 32); assert.equal(Object.keys(a.files).length, 60); assert.equal(Object.keys(a.champions).length, 4);
for (const t of a.teams) {
  assert.ok(existsSync(join(dir, "logos", `${t.id}.png`)), `${t.id} has a logo`);
  assert.deepEqual(a.rosters[t.id]!.map((p) => p.role), ["Damage", "Damage", "Tank", "Tank", "Support", "Support"], `${t.id}'s six`);
  for (const p of a.rosters[t.id]!) assert.deepEqual(Object.keys(p).sort(), ["age", "flag", "name", "nation", "role"], "public details only");
}
// Every saved match is the one that was archived (a changed file would throw), and the results, standings and stats follow from them.
const names = new Map(a.teams.map((t) => [t.id, t.name])), { season, played } = replaySeason(a.groups, names, archivedMatches(a));
assert.deepEqual(JSON.parse(JSON.stringify(publicContenders(revealedSeason(season, played, Infinity), (k) => makeRng(`contenders|coin|${k}`)))), a.competition);
assert.deepEqual(JSON.parse(JSON.stringify(seasonStats(played))), stats);
console.log("archive agrees with the saved matches OK");

// A changed or missing match file is caught.
const bad = mkdtempSync(join(tmpdir(), "arch-"));
cpSync("data/results", bad, { recursive: true });
writeFileSync(join(bad, "KR-F.json.gz"), readFileSync(join(bad, "KR-SF1.json.gz")));
assert.throws(() => archivedMatches(a, bad), /KR-F is not the one that was archived/);
console.log("a changed match file is caught OK");

// The commissioner renames, recodes and replaces teams, and the sheet's own build makes something else of Season 0.
const t0 = a.teams[0]!, t1 = a.teams[1]!;
const sheet = new MemorySheets({ Teams: [["Code", "Name"], ["NEW", t0.name], [t1.id, "Someone Else"]] });
const g = (await archivedGroups(sheet))!, was = Object.values(a.groups).flatMap((x) => [...x.A, ...x.B]), is = Object.values(g).flatMap((x) => [...x.A, ...x.B]);
assert.deepEqual(is, was.map((c) => (c === t0.id ? "NEW" : c)), "the draw stays, under a renamed code");
const site = mkdtempSync(join(tmpdir(), "site-"));
mkdirSync(join(site, "data"));
writeFileSync(join(site, "data", "schedule.json"), JSON.stringify({ competitions: [{ id: "Contenders", matches: [] }, { id: "OWL", matches: [] }] }));
writeFileSync(join(site, "data", "stats.json"), "{}");
assert.deepEqual(buildArchives(site), [SEASON0]);
const read = (f: string) => JSON.parse(readFileSync(join(site, f), "utf8"));
// Once the next season is drawn, Season 0 is on the Archive only and the Schedule and Stats pages are left to it.
if (loadDraw(SEASON1_PLAN.key)) {
  assert.deepEqual(read("data/schedule.json").competitions[0].matches, []); assert.deepEqual(read("data/stats.json"), {});
  keepOnSite(site, a, stats); // what the pages showed before the draw
}
const sc = read("data/schedule.json").competitions;
assert.deepEqual(sc.map((c: { id: string }) => c.id), ["Contenders", "OWL"]);
assert.deepEqual(sc[0].matches, a.competition.matches); assert.deepEqual(sc[0].regions, a.competition.regions); assert.deepEqual(sc[0].teams, a.teams);
assert.deepEqual(read("data/stats.json").players, stats.players);
for (const f of [`archive/${SEASON0}/matches/AMER-F.dat`, "data/matches/AMER-F.dat"]) {
  const d = unscramble(readFileSync(join(site, f), "utf8")) as { archive: string; matches: { m: unknown[] }[] };
  assert.equal(d.archive, SEASON0); assert.equal(d.matches.length, 1);
}
console.log("later changes in the Command Center leave the season alone OK");
