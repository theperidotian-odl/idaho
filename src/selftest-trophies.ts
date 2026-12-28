// Tests trophies (src/trophies.ts): only Grand Final wins, to the winning team and the players who played in it.
import assert from "node:assert/strict";
import { trophiesFrom } from "./trophies.js";
import type { History, HistoryTeam } from "./history.js";

const team = (id: string, p: string): HistoryTeam => ({ id, name: id, players: [1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: `${p}${i}`, name: `${p}${i}` })) });
const six = [0, 1, 2, 3, 4, 5];
const h: History = { v: 1, matches: [
  { key: "a", label: "Contenders Season 0 · AMER · Semifinal 1", start: 1, end: 2, teams: [team("AT", "a"), team("ODY", "o")], w: 1, maps: [{ w: 1, l1: six, l2: six }] },
  { key: "b", label: "Contenders Season 0 · AMER · Grand Final", start: Date.UTC(2026, 11, 23), end: 3, teams: [team("RVV", "r"), team("AT", "a")], w: 2,
    maps: [{ w: 2, l1: six, l2: six }, { w: 2, l1: six, l2: [6, 1, 2, 3, 4, 5] }] },
] };
const t = trophiesFrom(h);
assert.deepEqual(t.teams, { AT: [{ title: "Contenders Season 0 · AMER", date: "2026-12-23", team: "AT" }] }, "only the Grand Final winner gets a trophy");
assert.deepEqual(Object.keys(t.players).sort(), ["a1", "a2", "a3", "a4", "a5", "a6", "a7"], "every winner who played a map, the sub too; no loser");
assert.deepEqual(Object.keys(trophiesFrom(h, { AT: "NEW" }).teams), ["NEW"], "a renamed team keeps its trophies");
assert.equal(trophiesFrom(h, { AT: "NEW" }).players.a1![0]!.team, "NEW", "a player's trophy wears the renamed team's colours");
console.log("trophies OK");
// Later seasons write "Grand final" (the bible's spelling): it still counts.
const later = trophiesFrom({ v: 1, matches: [{ ...h.matches[1]!, label: "Contenders Season 1 · AMER · Grand final" }] });
assert.deepEqual(later.teams.AT?.map((x) => x.title), ["Contenders Season 1 · AMER"], "a Grand final spelled the new way gets a trophy");
console.log("trophies (new spelling) OK");
