// Tests the Players page's data: every player is listed, only public columns, and the first season each is old enough for.
import assert from "node:assert/strict";
import { eligibility, playersFromSheet, SEASONS } from "./players.js";
import { MemorySheets } from "./sheet/memory.js";

assert.deepEqual(eligibility("1994-08-28"), { season: "OWL 2018", from: "" }, "already 18 when the league opens");
assert.deepEqual(eligibility("2000-01-10"), { season: "OWL 2018", from: "" }, "18 on opening day");
assert.deepEqual(eligibility("2000-01-11"), { season: "OWL 2018", from: "2018-01-11" }, "18 the day after it opens");
assert.deepEqual(eligibility("2000-07-28"), { season: "OWL 2018", from: "2018-07-28" }, "18 on the last day");
assert.deepEqual(eligibility("2000-07-29"), { season: "OWL 2019", from: "" }, "18 between seasons waits for the next one");
assert.deepEqual(eligibility("2004-08-07"), { season: "OWL 2022", from: "2022-08-07" });
assert.deepEqual(eligibility("2006-02-25"), { season: "OWCS 2024", from: "" }, "OWCS stands in once the OWL ends");
assert.deepEqual(eligibility("2008-03-13"), { season: "OWCS 2026", from: "2026-03-13" }, "the placeholder birthday counts as real");
assert.equal(eligibility("2009-01-01"), null, "no season that late yet");
assert.equal(eligibility(""), null);
for (let i = 1; i < SEASONS.length; i++) assert.ok(SEASONS[i]!.start > SEASONS[i - 1]!.end, "seasons are in order and never overlap");

const sheet = new MemorySheets({
  Players: [
    ["ID", "Name", "Nation", "Region", "Birthday", "Role", "Club team", "Olympics team", "Median Elims", "Max Elims", "Hero 1", "Hero 2", "Hero 3"],
    ["P1", "Alpha", "Korea", "KR", "2004-08-17", "Tank", "Cloud9", "Korea", "777", "888", "Junkerqueen", "Dva", ""],
    ["P2", "Beta", "Japan", "PAC", "2004-08-18", "Support", "", "", "777", "888"],
    ["P3", "Gamma", "Japan", "PAC", "soon", "Damage", "", "", "777", "888"],
    ["P4", "", "Japan", "PAC", "2000-01-01", "Damage"],
  ],
});
const { players, warnings } = await playersFromSheet(sheet);
assert.deepEqual(players.map((p) => p.name), ["Alpha", "Beta", "Gamma"], "players without a team are listed; nameless rows are not");
assert.deepEqual(players.map((p) => p.bornInTime), [true, false, false], "free agents are born before August 18, 2004");
const ages = await playersFromSheet(new MemorySheets({
  Players: [["ID", "Name", "Nation", "Region", "Birthday", "Role", "Club team", "Hero 1", "Hero 2", "Hero 3"],
    ...["2004-05-09", "2004-05-10", "2004-08-18", "2004-08-19", ""].map((b, i) => [`P${i}`, `N${i}`, "Japan", "PAC", b, "Tank", ""])],
}));
assert.deepEqual(ages.players.map((p) => p.olympics), [true, false, false, false, false], "Olympics: 13 by May 9, 2017");
assert.deepEqual(ages.players.map((p) => p.contenders), [true, true, true, false, false], "Contenders Season 1: 13 before August 19, 2017");
assert.deepEqual(players[0]!.heroes, ["Junker Queen", "Dva"], "hero names follow the Hero meta spelling");
assert.equal(players[2]!.season, "");
assert.equal(warnings.length, 1);
assert.ok(!/777|888/.test(JSON.stringify(players)), "no stats on the public site");
console.log("player directory OK");
