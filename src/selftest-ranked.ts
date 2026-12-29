// Tests ranked: role-locked random games per region, leftovers sit out, SR moves 15-40 per game, OWL players queue in AMER
// until OWL Season 3, days are played once, a reset puts everyone back to the start SR, and ranked leaves out the Sig Heroes bonus.
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { dueDays as dueAll, emptyRanked, playDay, playRegion, queueRegion, RANKED_FROM, RANKED_HOUR, START_SR, owlSeasonFrom } from "./ranked.js";
import { slotStart } from "./official.js";

const PH = ["ID", "Name", "Role", "Region", "Club team", "Olympics team", "Max Elims", "Max Assists", "Max Deaths", "Max Damage", "Max Healing", "Max Mitigated", "Hero 1"];
const players = [PH];
const regions = ["AMER", "EMEA", "KR", "PAC"], roles = ["Damage", "Tank", "Support"];
let n = 0;
// 26 per role in AMER (6 games, 2 left over per role), 9 tanks in EMEA (2 games there: tanks run out first).
for (const r of regions) for (const role of roles) for (let i = 0; i < (r === "EMEA" && role === "Tank" ? 9 : 26); i++) {
  n++; players.push([`P${n}`, `${r}${role}${i}`, role, r, i === 0 && r === "KR" ? "OWL Seoul" : "", "", String(10 + (n % 9)), "8", "6", "12000", "3000", "3000", "Ana"]);
}
const league = parseLeague({
  players,
  weights: [["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"], ["Damage", "1.5", "1", "-1", "500", "5000", "5000"], ["Tank", "1", "1", "-2", "1500", "5000", "500"], ["Support", "1", "2", "-1", "2000", "500", "5000"]],
  heroMeta: [["Hero", "Sub-Role"], ["Ana", "Support 1"]],
  maps: [["Map", "Mode", "Min speed", "Max speed", "Distance 1", "Distance 2", "Distance 3", "In match pool"],
    ["Nepal", "Control", "", "", "", "", "", "yes"], ["Hanamura", "Assault", "", "", "", "", "", "yes"], ["Midtown", "Hybrid", "1.5", "2", "113.45", "95.24", "", "yes"], ["Dorado", "Escort", "1.5", "2", "84.94", "96.25", "85.79", "yes"]],
  lineups: [["Team", "Slot", "Lineup"]],
});
const owl = new Set(["OWL Seoul"]);

// OWL players queue in AMER until Season 3, then in their own region.
const seoul = league.players.find((p) => p.clubTeam === "OWL Seoul")!;
assert.equal(queueRegion(seoul, owl, 0), "AMER");
assert.equal(queueRegion(seoul, owl, 2), "AMER");
assert.equal(queueRegion(seoul, owl, 3), "KR");
assert.equal(queueRegion({ region: "EMEA", clubTeam: "", nation: "Mexico" }, owl, 0), "AMER", "Mexico queues in AMER");
assert.equal(queueRegion({ region: "EMEA", clubTeam: "", nation: "Cambodia" }, owl, 0), "PAC");
// A batch of 30 rounds on 12/29, once.
assert.equal(dueAll(emptyRanked(), [], slotStart("2026-12-29", 12)).filter((d) => d.startsWith("2026-12-29.")).length, 30);
assert.equal(owlSeasonFrom([["current_owl_season", ""]]), 0);
assert.equal(owlSeasonFrom([["x"], ["current_owl_season", "2"]]), 2);

// AMER: 26 per role + the Seoul tank = 27 tanks, 26 damage, 26 support -> 6 games, 72 players.
const amer = league.players.filter((p) => queueRegion(p, owl, 0) === "AMER");
const r1 = playRegion("AMER", "2026-12-29", amer, league, "secret");
assert.equal(r1.size, 72);
for (const d of r1.values()) assert.ok(d === 0 || (Math.abs(d) >= 15 && Math.abs(d) <= 40), `step ${d}`);
assert.deepEqual([...playRegion("AMER", "2026-12-29", amer, league, "secret")], [...r1], "same seed, same day");
// Wins and losses balance out game by game (24 win, 24 loss when no map is drawn): roughly half go up.
const ups = [...r1.values()].filter((d) => d > 0).length, downs = [...r1.values()].filter((d) => d < 0).length;
assert.ok(ups % 6 === 0 && downs % 6 === 0, "a whole team wins or loses together");
// EMEA: 9 tanks -> 2 games.
assert.equal(playRegion("EMEA", "2026-12-29", league.players.filter((p) => p.region === "EMEA"), league, "secret").size, 24);

// A day: everyone who played moved, the rest stay at the start SR (no entry), prev is the SR before the day.
let f = playDay(emptyRanked(), "2026-12-29", league, "secret", owl, 0);
assert.deepEqual(f.days, ["2026-12-29"]);
assert.equal(Object.keys(f.players).length, 72 + 24 + 72 + 72);
assert.ok(Object.values(f.players).every((e) => e.prev === START_SR));
const f2 = playDay(f, "2026-12-30", league, "secret", owl, 0);
for (const [id, e] of Object.entries(f2.players)) assert.equal(e.prev, f.players[id]?.sr ?? START_SR);
assert.ok(Object.values(f2.players).some((e) => e.sr !== e.prev));

const dueDays = (...a: Parameters<typeof dueAll>) => dueAll(...a).filter((d) => d.length === 10);
// Due days: from RANKED_FROM, at 5 AM Eastern, each only once.
assert.equal(RANKED_HOUR, 5);
// The first two rounds (12/28 and 12/29) are played together on 12/29; later days wait for 5 AM.
assert.deepEqual(dueDays(emptyRanked(), ["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30"], slotStart("2026-12-29", 7)), ["2026-12-28", "2026-12-29"]);
assert.deepEqual(dueDays(emptyRanked(), ["2026-12-28", "2026-12-29", "2026-12-30"], slotStart("2026-12-30", 5) - 1), ["2026-12-28", "2026-12-29"]);
assert.deepEqual(dueDays(emptyRanked(), ["2026-12-28", "2026-12-29", "2026-12-30"], slotStart("2026-12-30", 5)), ["2026-12-28", "2026-12-29", "2026-12-30"]);
assert.ok(RANKED_FROM === "2026-12-28");
assert.deepEqual(dueDays(f, ["2026-12-29", "2026-12-30"], slotStart("2027-01-01", 18)), ["2026-12-30", "2026-12-31", "2027-01-01"]);

// Ranked leaves the Sig Heroes bonus out: the same game with and without it differs only through that bonus.
const { fightMap } = await import("./engine/match.js");
const { makeRng } = await import("./rng.js");
const sup = league.players.filter((p) => p.role === "Support");
const l1 = [...amer.filter((p) => p.role === "Damage").slice(0, 2), ...amer.filter((p) => p.role === "Tank").slice(0, 2), ...sup.slice(0, 2)];
const l2 = [...amer.filter((p) => p.role === "Damage").slice(2, 4), ...amer.filter((p) => p.role === "Tank").slice(2, 4), ...sup.slice(2, 4)];
const map = league.maps[0]!;
const a = fightMap(map.mode, map, "A", "B", l1, l2, { ...league, noSigBonus: true }, makeRng("x"));
const b = fightMap(map.mode, map, "A", "B", l1, l2, { ...league, heroMeta: {}, noSigBonus: true }, makeRng("x"));
assert.deepEqual(a.simStats, b.simStats, "with noSigBonus the hero meta makes no difference");
const c = fightMap(map.mode, map, "A", "B", l1, l2, league, makeRng("x"));
assert.notDeepEqual(a.simStats, c.simStats, "official matches still get the bonus");

console.log("ranked: ok");
