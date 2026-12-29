// Tests team profiles (src/teampages.ts): records, finishes, head to head, timeline, renamed and folded teams, OWL placeholders.
import assert from "node:assert/strict";
import type { Archive } from "./archive.js";
import type { History, HistoryTeam } from "./history.js";
import { teamPages } from "./teampages.js";
import type { BrandTeam } from "./teams.js";

const team = (id: string, p: string): HistoryTeam => ({ id, name: id, players: [1, 2, 3, 4, 5, 6].map((i) => ({ id: `${p}${i}`, name: `${p}${i}` })) });
const six = [0, 1, 2, 3, 4, 5];
const win = (w: 1 | 2, n: number) => Array.from({ length: n }, () => ({ w, l1: six, l2: six }));
const h: History = { v: 1, matches: [
  { key: "CON-AMER-A-1-1@x", label: "Contenders Season 0 · AMER · Group A", start: 1, end: 2, teams: [team("AT", "a"), team("OLD", "o")], w: 1, maps: [...win(1, 3), ...win(2, 1)] },
  { key: "CON-AMER-F@x", label: "Contenders Season 0 · AMER · Grand Final", start: 3, end: 4, teams: [team("AT", "a"), team("GONE", "g")], w: 1, maps: win(1, 3) },
] };
const b = (id: string, name: string, competition = "Contenders"): BrandTeam => ({ id, name, emoji: "", primary: "#112233", secondary: "", competition, region: "AMER" });
const archive = {
  id: "contenders-s0", name: "Contenders Season 0", dates: ["2026-12-18"], teams: [b("AT", "Tornado"), b("OLD", "Old name"), b("GONE", "Gone")],
  competition: { id: "Contenders", name: "Contenders Season 0", regions: [{ code: "AMER", name: "AMER", groups: [{ name: "Group A", standings: [
    { team: "AT", wins: 1, losses: 0, mapsWon: 3, mapsLost: 1, clinch: "Q" }, { team: "OLD", wins: 0, losses: 1, mapsWon: 1, mapsLost: 3, clinch: "E" }] },
    { name: "Group B", standings: [{ team: "GONE", wins: 0, losses: 0, mapsWon: 0, mapsLost: 0, clinch: "Q" }] }] }],
    matches: [{ id: "AMER-F", region: "AMER", stage: "Final", team1: "AT", team2: "GONE", result: { wins1: 3, wins2: 0 } }] },
} as unknown as Archive;
const d = teamPages({
  history: h, archives: [archive], current: [], results: new Map(), now: 10,
  brand: [b("AT", "Tornado"), { ...b("NEW", "New name"), formerly: ["OLD"] }, b("LA", "OWL Los Angeles", "OWL"), b("OWL8", "OWL Team 8", "OWL")],
  players: [{ id: "a1", name: "a1", role: "Damage", flag: "", club: "Tornado" }, { id: "a2", name: "a2", role: "Damage", flag: "", club: "New name" }, { id: "o1", name: "o1", role: "Damage", flag: "", club: "" }],
});
const by = (id: string) => d.teams.find((t) => t.id === id)!;
assert.deepEqual(d.teams.map((t) => t.id).sort(), ["AT", "GONE", "LA", "NEW"], "Contenders, announced OWL, folded teams; no OWL placeholder");
assert.deepEqual(by("AT").rec, { m: [2, 0], maps: [6, 1, 0] }, "the record from the history");
assert.equal(by("AT").comps[0]!.finish, "Champions");
assert.equal(by("GONE").comps[0]!.finish, "Grand final");
assert.equal(by("GONE").active, false, "a folded team is kept, from the Archive");
assert.equal(by("NEW").comps[0]!.finish, "Group stage", "a renamed team keeps its old placing");
assert.deepEqual(by("NEW").formerly, ["OLD"], "and its old name");
assert.deepEqual(by("AT").h2h.map((x) => x.opp).sort(), ["GONE", "NEW"], "head to head under today's codes");
const row = (id: string, p: string) => by(id).timeline.rows.find((r) => r.id === p)!;
assert.equal(row("AT", "a1").now, "here"); assert.equal(row("AT", "a2").now, "NEW"); assert.equal(row("NEW", "o1").now, "fa");
assert.deepEqual(row("AT", "a1").maps, [7], "maps played in each competition");
assert.equal(by("AT").comps[1]?.matches[0]?.id ?? by("AT").comps[0]!.matches[1]!.id, "AMER-F", "match ids for the 🎥 page");
assert.equal(by("AT").ratings, null, "no player ratings without saved results, and no unplayed roster rows for an archived competition");
console.log("team pages OK");
