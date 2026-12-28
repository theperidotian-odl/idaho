// Player map rating (site/rating.js): 1.00 is an average map for each role over Contenders Season 0, winners rate higher,
// and the Archive's frozen stats carry every map's rating.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { LiveMatch } from "./live.js";
import { FIXED, Rating, baselines, matchRatings } from "./rating.js";
import type { StatsData } from "./stats.js";

const dir = "data/results", byRole: Record<string, number[]> = {}, won: number[] = [], lost: number[] = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith(".json.gz"))) {
  const m = JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")) as LiveMatch;
  // Each competition is rated against its own averages (commissioner, 2026-12-28), so each one's maps average about 1.00.
  const c = m.label.split(" · ")[0]!;
  for (const x of m.m) {
    const r = Rating.ofMap(x, c);
    for (let s = 0; s < 2; s++) for (let i = 0; i < 6; i++) {
      const v = r[s]![i]!;
      assert.ok(v >= 0 && v < 3, `rating ${v} in range`);
      (byRole[`${c}|${Rating.ROLE[i]}`] ??= []).push(v);
      if (x.w) (x.w === s + 1 ? won : lost).push(v);
    }
  }
  const mr = matchRatings(m);
  assert.equal(mr[0].get(m.m[0]!.l1[0]!)!.length, m.m.filter((x) => x.l1.includes(m.m[0]!.l1[0]!)).length);
}
for (const [key, l] of Object.entries(byRole)) {
  const a = Rating.avg(l)!;
  // Season 0 is exact; a running competition leans a little on Season 0's averages until it has many maps.
  assert.ok(Math.abs(a - 1) <= (key.startsWith(FIXED) ? 0.03 : 0.06), `${key} averages ${a}`);
  console.log(`${key}: average ${a.toFixed(2)} over ${l.length / 4} maps`);
}
assert.ok(Object.keys(byRole).some((k) => k.startsWith(FIXED)), "Season 0 maps are rated");
// Season 0 keeps its fixed averages; a competition with no maps yet uses them too.
assert.deepEqual(Rating.base(FIXED), Rating.AVG);
assert.deepEqual(Rating.base("Overwatch League 2018"), Rating.AVG);
assert.equal(baselines([])[FIXED], undefined);
assert.ok(Rating.avg(won)! > Rating.avg(lost)!, "winners rate higher");
// A clean map: average stats for 10 minutes and a draw = 1.00; deaths count against.
assert.equal(Rating.rate("Tank", [15.6, 11.1, 6.0, 7051, 846, 13196], 10, 0), 1);
assert.ok(Rating.rate("Tank", [15.6, 11.1, 9.0, 7051, 846, 13196], 10, 0) < 1);
assert.equal(Rating.rate("Support", [11.1, 9.4, 5.6, 4021, 8331, 1313], 10, 1), 1.05);
const arch = JSON.parse(readFileSync("data/archive/contenders-s0/stats.json", "utf8")) as StatsData;
for (const p of arch.players) for (const r of p.r) assert.equal(r[12].length, r[3], `${p.n} has a rating for each map`);
console.log("map ratings OK");
