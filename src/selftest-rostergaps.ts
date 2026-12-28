// Tests the roster gap check and the managed teams' Sub-role fill.
import assert from "node:assert/strict";
import { checkRosterGaps, gapsText, rosterGaps, subRoleFills } from "./rostergaps.js";
import { MemorySheets } from "./sheet/memory.js";

const head = ["ID", "Name", "Nation", "Region", "Birthday", "Role", "Club team", "Olympics team", "Hero 1", "Hero 2", "Hero 3", "Sub-role override"];
const grid = () => [head,
  ["P1", "Ok", "", "", "", "Tank", "Flash Lux", "", "Dva", "", "", "Tank 1"],
  ["P2", "Choi", "", "", "", "Tank", "Flash Lux", "", "Dva", "Roadhog", "Sigma", ""],
  ["P3", "NoSub", "", "", "", "Support", "Cloud9", "", "Ana", "Kiriko", "", ""],
  ["P4", "Neither", "", "", "", "Damage", "Flash Lux"],
  ["P5", "FreeAgent", "", "", "", "Damage", "", "", "", "", "", ""],
  ["P6", "WrongSlot", "", "", "", "Support", "Cloud9", "", "Ana", "", "", "Tank 1"],
  ["P7", "Void", "", "", "", "Tank", "Damwon Gaming", "", "Reinhardt", "", "", ""],
  ["P8", "Rio", "", "", "", "Tank", "Damwon Gaming", "", "Dva", "Sigma", "", ""],
];
const meta = { Dva: "Tank 2", Sigma: "Tank 2", Reinhardt: "Tank 1", Ana: "Support 2", Kiriko: "Support 2", Tracer: "Damage 1" };
const managed = new Set(["Flash Lux", "Damwon Gaming"]);

const gaps = rosterGaps(grid());
assert.deepEqual(gaps.map((g) => g.name), ["NoSub", "WrongSlot", "Rio", "Void", "Choi", "Neither"], "rostered only, sorted by team");
assert.deepEqual(gaps.find((g) => g.name === "Neither")?.problems, ["no Hero 1-3", "no Sub-role"]);
assert.deepEqual(gaps.find((g) => g.name === "WrongSlot")?.problems, ["Sub-role Tank 1 is not a Support slot"]);
assert.equal(gapsText([], "now"), "None (checked now)");

const fills = subRoleFills(grid(), managed, meta);
assert.deepEqual(fills.map((f) => [f.name, f.slot]).sort(), [["Choi", "Tank 2"], ["Neither", "Damage 2"], ["Rio", "Tank 2"], ["Void", "Tank 1"]].sort(),
  "the free slot of the role; both free -> the meta heroes' slot; never an unmanaged team (NoSub)");
assert.ok(!fills.some((f) => f.name === "Ok"), "a filled cell is never changed");

const sheet = new MemorySheets({ Players: grid(), Settings: [["Setting", "Value", "What it means", "", "Job status"], ["next_season_start", "", "", "", "Last run", "x"]] });
const r = await checkRosterGaps(sheet, managed, meta, new Date(Date.UTC(2026, 11, 28, 23)));
assert.equal(r.fills.length, 4);
assert.equal((await sheet.getValues("Players!L3"))[0]![0], "Tank 2", "written to the Sub-role override column");
assert.equal((await sheet.getValues("Players!L2"))[0]![0], "Tank 1", "filled cells untouched");
const s = await sheet.getValues("Settings!A1:F3");
assert.equal(s[2]![4], "Roster gaps");
assert.equal(s[2]![5], "3 players (checked Dec 28, 2026, 6:00 PM ET):\nNoSub (Cloud9): no Sub-role\nWrongSlot (Cloud9): Sub-role Tank 1 is not a Support slot\nNeither (Flash Lux): no Hero 1-3",
  "after the fill only what is still missing is listed");
assert.equal(s[1]![5], "x", "the rest of the status area is left alone");
console.log("roster gaps: ok");
