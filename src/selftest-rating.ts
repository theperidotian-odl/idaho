// Player map rating (site/rating.js): 1.00 is an average map for each role over Contenders Season 0, winners rate higher,
// and the Archive's frozen stats carry every map's rating.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { LiveMatch } from "./live.js";
import { Rating, matchRatings } from "./rating.js";
import type { StatsData } from "./stats.js";

const dir = "data/results", byRole: Record<string, number[]> = { Damage: [], Tank: [], Support: [] }, won: number[] = [], lost: number[] = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith(".json.gz"))) {
  const m = JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")) as LiveMatch;
  // The fixed averages come from Season 0, so only its maps (files without a season prefix such as "S1-") must average 1.00.
  // Later seasons are rated against the same baseline and may drift from 1.00 if the game gets faster or slower.
  const s0 = !/^S\d+-/.test(f);
  for (const x of m.m) {
    const r = Rating.ofMap(x);
    for (let s = 0; s < 2; s++) for (let i = 0; i < 6; i++) {
      const v = r[s]![i]!;
      assert.ok(v >= 0 && v < 3, `rating ${v} in range`);
      if (!s0) continue;
      byRole[["Damage", "Damage", "Tank", "Tank", "Support", "Support"][i]!]!.push(v);
      if (x.w) (x.w === s + 1 ? won : lost).push(v);
    }
  }
  const mr = matchRatings(m);
  assert.equal(mr[0].get(m.m[0]!.l1[0]!)!.length, m.m.filter((x) => x.l1.includes(m.m[0]!.l1[0]!)).length);
}
for (const [role, l] of Object.entries(byRole)) {
  const a = Rating.avg(l)!;
  assert.ok(Math.abs(a - 1) <= 0.03, `${role} averages ${a}`);
  console.log(`${role}: average ${a.toFixed(2)} over ${l.length} maps`);
}
assert.ok(Rating.avg(won)! > Rating.avg(lost)!, "winners rate higher");
// A clean map: average stats for 10 minutes and a draw = 1.00; deaths count against.
assert.equal(Rating.rate("Tank", [15.6, 11.1, 6.0, 7051, 846, 13196], 10, 0), 1);
assert.ok(Rating.rate("Tank", [15.6, 11.1, 9.0, 7051, 846, 13196], 10, 0) < 1);
assert.equal(Rating.rate("Support", [11.1, 9.4, 5.6, 4021, 8331, 1313], 10, 1), 1.05);
const arch = JSON.parse(readFileSync("data/archive/contenders-s0/stats.json", "utf8")) as StatsData;
for (const p of arch.players) for (const r of p.r) assert.equal(r[12].length, r[3], `${p.n} has a rating for each map`);
console.log("map ratings OK");
