// Tests player chemistry (src/chemistry.ts) against the rules the commissioner set (2026-12-27).
import assert from "node:assert/strict";
import { chemistry, chemistryData, dayModifier, fromArchive, scale, unscale } from "./chemistry.js";
import { loadHistory, type History } from "./history.js";

const DAY = 86400_000, S = [0, 1000, 2000].map((d, i) => ({ name: `S${i}`, from: d * DAY }));
/** Seasons of [match wins, match losses] for one pair; each match is 4 maps, won 3-1 or lost 1-3. */
const record = (roles: [string?, string?], ...r: [number, number][]): History => ({ v: 1, matches: r.flatMap(([w, l], s) => Array.from({ length: w + l }, (_, i) => {
  const won = i < w, maps = [1, 1, 1, 2].map((x) => ({ w: (won ? x : 3 - x) as 1 | 2, l1: [0, 1], l2: [] }));
  return { key: `${s}-${i}`, label: "", start: (s * 1000 + i) * DAY, end: 0, w: (won ? 1 : 2) as 1 | 2, maps,
    teams: [{ id: "A", name: "A", players: [{ id: "1", name: "x", role: roles[0] }, { id: "2", name: "y", role: roles[1] }] }, { id: "B", name: "B", players: [] }] as History["matches"][0]["teams"] };
})) });
const chem = (roles: [string?, string?], ...r: [number, number][]) => Math.round(chemistry(record(roles, ...r), ((r.length - 1) * 1000 + 500) * DAY, { seasons: S })[0]!.chemistry);
// A 14-14 season is about 36; a 20-20 season bends lower than before (44); same role adds 10%.
assert.deepEqual([chem([], [14, 14]), chem(["Tank", "Tank"], [14, 14]), chem([], [20, 20]), chem(["Tank", "Support"], [14, 14])], [36, 38, 44, 36]);
assert.ok(chem([], [28, 0]) > chem([], [14, 14]) && chem([], [14, 14]) > chem([], [0, 28]) && chem([], [0, 28]) > 0, "winning counts more, losing still ties");
// A season apart: the points fade by 80%.
const one = chemistry(record([], [14, 14]), 500 * DAY, { seasons: S })[0]!, apart = chemistry(record([], [14, 14]), 1500 * DAY, { seasons: S })[0]!;
assert.equal(Math.round(apart.points * 1000), Math.round(one.points * 800));
// Short seasons count three times.
const boosted = chemistry(record([], [14, 14]), 500 * DAY, { seasons: [{ name: "S0", from: 0, boost: 3 }] })[0]!;
assert.equal(Math.round(boosted.points), Math.round(one.points * 3));
// Missing the playoffs: 5 less chemistry.
const missed = chemistry(record([], [14, 14]), 500 * DAY, { seasons: S, missed: [{ team: "A", season: "S0" }] })[0]!;
assert.equal(Math.round(missed.chemistry * 10), Math.round((one.chemistry - 5) * 10));
assert.equal(unscale(-3), 0); assert.equal(Math.round(scale(unscale(42)) * 1000), 42000);
// Daily rolls: 0.8 to 1.2, the same for the same day and player, different across days; none without a secret.
const rolls = Array.from({ length: 500 }, (_, i) => dayModifier("s", `2026-12-${(i % 28) + 1}`, `P${i}`));
assert.ok(rolls.every((x) => x >= 0.8 && x <= 1.2) && Math.min(...rolls) < 0.82 && Math.max(...rolls) > 1.18);
assert.equal(dayModifier("s", "2026-12-28", "P1"), dayModifier("s", "2026-12-28", "P1"));
assert.notEqual(dayModifier("s", "2026-12-28", "P1"), dayModifier("s", "2026-12-29", "P1"));
assert.equal(dayModifier("", "2026-12-28", "P1"), 1);

const arch = fromArchive();
assert.ok(arch.missed.length === 16 && arch.roles.size >= 190, "Season 0: 16 teams missed the playoffs, roles from the rosters");
const real = chemistry(loadHistory(), Date.UTC(2026, 11, 24), { secret: "test", ...arch });
assert.equal(real.length, 480); assert.ok(real.every((c) => c.points >= 0 && c.chemistry < 100));
const d = chemistryData(loadHistory(), Date.UTC(2026, 11, 24), arch);
assert.equal(Object.keys(d.names).length, 192); assert.ok(d.pairs.every(([a, b]) => d.names[a] && d.names[b]));
console.log("Chemistry OK");
