// The finished OWL scrims as plain JSON (scrims.json on the site): who played, the score and each player's record per team.
// Scrims still to end are left out, so reading it can't spoil one. For KingJykl's posts.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { scramble } from "./live.js";
import { loadScrims } from "./scrims.js";
import { scrimSlots } from "./scrimslots.js";

const done = loadScrims().scrims.filter((s) => s.live.e <= Date.now());
const log: Record<string, Record<string, { s: number; w: number; l: number }>> = {};
for (const s of done) for (const [side, names] of [[1, s.a], [2, s.b]] as const) for (const n of names) {
  const x = ((log[s.team] ??= {})[n] ??= { s: 0, w: 0, l: 0 });
  x.s += 1; if (s.live.w === side) x.w += 1; else x.l += 1;
}
writeFileSync(process.argv[2]!, JSON.stringify({ log, scrims: done.map((s) => ({ team: s.team, at: s.at, a: s.a, b: s.b, score: s.score })) }) + "\n");

// For the site's pages, scrambled like scrims.dat (they hold results not shown yet): scrimrec.dat has only who played and who
// won (Team Rosters), and scrims/<hour>.dat has the scrims the Live Games page can show, one file per hour.
const site = dirname(process.argv[2]!), all = loadScrims().scrims;
writeFileSync(join(site, "scrimrec.dat"), scramble({ scrims: all.map((s) => ({ team: s.team, a: s.a, b: s.b, e: s.live.e, w: s.live.w })) }) + "\n");
mkdirSync(join(site, "scrims"), { recursive: true });
const files = scrimSlots(all, Date.now()).map(([at, scrims]) => {
  writeFileSync(join(site, "scrims", `${at}.dat`), scramble({ scrims }) + "\n");
  return `scrims/${at}.dat`;
});
writeFileSync(join(site, "scrims", "index.json"), JSON.stringify({ files }) + "\n");
