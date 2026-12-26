// Tests jersey numbers: only OWL players are given one, never a number a teammate wears; repeats are flagged, not moved;
// a player keeps their number when they change team; Olympics teams have none.
import assert from "node:assert/strict";
import { MemorySheets } from "./sheet/memory.js";
import { jerseysFromSheet, parseNumber } from "./jerseys.js";

assert.equal(parseNumber(""), null);
assert.equal(parseNumber("7"), 7);
assert.equal(parseNumber("#13"), 13);
assert.equal(parseNumber("100"), "x");
assert.equal(parseNumber("ten"), "x");

const teams = [["LA", "OWL Los Angeles", "⚪", "", "", "OWL"], ["SF", "OWL San Francisco", "⚪", "", "", "OWL"], ["TL", "Team Liquid", "💧", "", "", "Contenders"], ["KOR", "Korea", "🇰🇷", "", "", "Olympics"]];
const sheet = new MemorySheets({
  Teams: [["Code", "Name", "Emoji", "Primary", "Secondary", "Competition"], ...teams],
  Players: [
    ["ID", "Name", "Club team", "Olympics team"],
    ["P1", "Alpha", "OWL Los Angeles", "Korea"],
    ["P2", "Beta", "OWL Los Angeles", ""],
    ["P3", "Gamma", "Team Liquid", ""],
    ["P4", "Delta", "", "Korea"],
  ],
});
// Picks the first free number each time: Alpha gets 0, Beta 1.
const first = await jerseysFromSheet(sheet, { fill: true, rand: () => 0 });
assert.deepEqual(first.jerseys, { LA: { Alpha: 0, Beta: 1 } }, "only OWL players are given numbers; Contenders and Olympics none");
assert.deepEqual(first.filled, ["Alpha (LA) #0", "Beta (LA) #1"]);
assert.deepEqual(sheet.rows("Players")[0], ["ID", "Name", "Club team", "Olympics team", "Number"], "the Number column is added when missing");
assert.equal(sheet.rows("Players")[1]![4], "0");
assert.deepEqual(first.flags, []);

// Typed numbers are kept, a Contenders player's typed number is shown, a repeat is flagged and neither player moves.
sheet.setTab("Players", [
  ["ID", "Name", "Club team", "Olympics team", "Number"],
  ["P1", "Alpha", "OWL Los Angeles", "Korea", "13"],
  ["P2", "Beta", "OWL Los Angeles", "", "13"],
  ["P3", "Gamma", "Team Liquid", "", "9"],
  ["P5", "Eps", "OWL San Francisco", "", "abc"],
]);
const dup = await jerseysFromSheet(sheet, { fill: true, rand: () => 0 });
assert.deepEqual(dup.jerseys, { LA: { Alpha: 13, Beta: 13 }, TL: { Gamma: 9 } });
assert.equal(dup.filled.length, 0, "a cell with something in it is never filled over");
assert.equal(dup.flags.length, 3);
const rows = sheet.rows("Players");
assert.equal(rows[0]![5], "Number check");
assert.match(rows[1]![5]!, /^⚠️ #13 is also worn by Beta \(LA\)$/);
assert.match(rows[4]![5]!, /not a number/);
const calls = sheet.calls.length;
await jerseysFromSheet(sheet, { fill: true });
assert.equal(sheet.calls.filter((c, i) => i >= calls && /^set/i.test(c)).length, 0, "nothing is written when nothing changed");

// Beta moves to San Francisco and keeps 13 (free there); the flags are cleared.
sheet.setTab("Players", [...sheet.rows("Players").map((r) => [...r])]);
const moved = sheet.rows("Players").map((r) => [...r]); moved[2]![2] = "OWL San Francisco"; moved[4]![4] = "4";
sheet.setTab("Players", moved);
const after = await jerseysFromSheet(sheet, { fill: true });
assert.deepEqual(after.jerseys, { LA: { Alpha: 13 }, SF: { Beta: 13, Eps: 4 }, TL: { Gamma: 9 } });
assert.deepEqual(after.flags, []);
assert.ok(sheet.rows("Players").every((r) => !(r[5] ?? "").startsWith("⚠️")), "flags are cleared once fixed");

// Without fill (the match job), nothing is written.
const ro = new MemorySheets({ Teams: [["Code", "Name", "Emoji", "Primary", "Secondary", "Competition"], ...teams], Players: [["ID", "Name", "Club team"], ["P1", "Alpha", "OWL Los Angeles"]] });
assert.deepEqual((await jerseysFromSheet(ro, { fill: false })).jerseys, {});
assert.deepEqual(ro.rows("Players")[0], ["ID", "Name", "Club team"]);
console.log("jersey numbers OK");
