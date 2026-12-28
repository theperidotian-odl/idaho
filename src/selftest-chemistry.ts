// Tests player chemistry (src/chemistry.ts) against the numbers the commissioner approved.
import assert from "node:assert/strict";
import { chemistry, chemistryData } from "./chemistry.js";
import { loadHistory, type History } from "./history.js";

const DAY = 86400_000, S = [0, 1000, 2000].map((d, i) => ({ name: `S${i}`, from: d * DAY }));
/** Seasons of [wins, losses] for one pair. */
const record = (...r: [number, number][]): History => ({ v: 1, matches: r.flatMap(([w, l], s) => Array.from({ length: w + l }, (_, i) => ({
  key: `${s}-${i}`, label: "", start: (s * 1000 + i) * DAY, end: 0, w: (i < w ? 1 : 2) as 1 | 2, maps: [{ w: 1 as const, l1: [0, 1], l2: [] }],
  teams: [{ id: "A", name: "A", players: [{ id: "1", name: "x" }, { id: "2", name: "y" }] }, { id: "B", name: "B", players: [] }] as History["matches"][0]["teams"],
}))) });
const chem = (...r: [number, number][]) => Math.round(chemistry(record(...r), ((r.length - 1) * 1000 + 500) * DAY, S)[0]!.chemistry);
assert.deepEqual([chem([40, 0]), chem([30, 10]), chem([20, 20]), chem([10, 30]), chem([0, 40]), chem([5, 0])], [63, 57, 50, 40, 25, 17]);
assert.deepEqual([chem([20, 20], [20, 20]), chem([20, 20], [20, 20], [20, 20])], [64, 71]);
// A season apart: the points fade, the record stays.
const apart = chemistry(record([20, 20]), 1500 * DAY, S)[0]!;
assert.equal(apart.points, 96); assert.equal(apart.pair.matches, 40);

// Contenders Season 0 as it stood on Dec 24 (the history keeps growing with later competitions, which have their own tests).
const DEC24 = Date.UTC(2026, 11, 24), all = loadHistory(), s0: History = { ...all, matches: all.matches.filter((m) => m.start < DEC24) };
const real = chemistry(s0, DEC24);
assert.equal(real.length, 480); assert.ok(real.every((c) => c.points > 0 && c.chemistry < 100));
const d = chemistryData(s0, DEC24);
assert.equal(Object.keys(d.names).length, 192); assert.ok(d.pairs.every(([a, b]) => d.names[a] && d.names[b]));
console.log("Chemistry OK");
