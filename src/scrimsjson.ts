// The finished OWL scrims as plain JSON (scrims.json on the site): who played, the score and each player's record per team.
// Scrims still to end are left out, so reading it can't spoil one. For KingJykl's posts.
import { writeFileSync } from "node:fs";
import { loadScrims } from "./scrims.js";

const done = loadScrims().scrims.filter((s) => s.live.e <= Date.now());
const log: Record<string, Record<string, { s: number; w: number; l: number }>> = {};
for (const s of done) for (const [side, names] of [[1, s.a], [2, s.b]] as const) for (const n of names) {
  const x = ((log[s.team] ??= {})[n] ??= { s: 0, w: 0, l: 0 });
  x.s += 1; if (s.live.w === side) x.w += 1; else x.l += 1;
}
writeFileSync(process.argv[2]!, JSON.stringify({ log, scrims: done.map((s) => ({ team: s.team, at: s.at, a: s.a, b: s.b, score: s.score })) }) + "\n");
