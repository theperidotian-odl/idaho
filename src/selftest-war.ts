// Checks the hidden WAR job (src/war.ts) on a made-up league: stronger players score more, every player gets the same
// sample, the league's WAR adds up to MLB-style replacement level, and the column is written without touching others.
import assert from "node:assert/strict";
import { MemorySheets } from "./sheet/memory.js";
import { colName, oldEnough, REPLACEMENT, runWar, SAMPLE_MAPS, writeWar } from "./war.js";

assert.equal(colName(0), "A"); assert.equal(colName(25), "Z"); assert.equal(colName(35), "AJ");
assert.equal(oldEnough("2004-07-12", "2017-07-12"), true);
assert.equal(oldEnough("2004-07-13", "2017-07-12"), false);
assert.equal(oldEnough("", "2017-07-12"), false);

const PH = ["ID", "Name", "Nation", "Region", "Birthday", "Role", "Club team", "Olympics team",
  "Median Elims", "Max Elims", "Median Assists", "Max Assists", "Median Deaths", "Max Deaths", "Median Damage", "Max Damage",
  "Median Healing", "Max Healing", "Median Mitigated", "Max Mitigated", "Hero 1", "Hero 2", "Hero 3", "Sub-role override"];
const players: string[][] = [PH];
let id = 1;
for (const role of ["Damage", "Tank", "Support"]) for (let i = 0; i < 8; i++) {
  const k = 0.6 + i * 0.1, s = (x: number) => String(Math.round(x * k)), d = String(Math.round(10 / k));
  players.push([`P${String(id++).padStart(4, "0")}`, `${role}${i}`, "Testland", "AMER", i === 7 ? "2015-01-01" : "2000-01-01", role, "", "",
    s(12), s(22), s(6), s(11), d, String(Number(d) * 2), s(7000), s(13000), s(role === "Support" ? 6000 : 500), s(role === "Support" ? 11000 : 900),
    s(role === "Tank" ? 9000 : 300), s(role === "Tank" ? 16000 : 600), "", "", "", ""]);
}
const sheet = new MemorySheets({
  Players: players,
  "Role weights": [
    ["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"],
    ["Damage", "1.5", "1", "-1", "500", "5000", "5000"], ["Tank", "1", "1", "-2", "1500", "5000", "500"], ["Support", "1", "2", "-1", "2000", "500", "5000"],
  ],
  "Hero meta": [["Hero", "Sub-Role"]],
  Maps: [["Map", "Mode", "Min speed", "Max speed", "Distance 1", "Distance 2", "Distance 3", "In match pool"],
    ["Alpha", "Control", "", "", "", "", "", "yes"], ["Delta", "Assault", "", "", "", "", "", "yes"], ["Zeta", "Escort", "", "", "60", "70", "80.5", "yes"]],
  "Line-ups": [["Team", "Slot", "Lineup"]],
});
const logs: string[] = [];
const war = await runWar(sheet, "test-secret", Date.UTC(2026, 11, 24), (s) => logs.push(s));
assert.equal(war.size, 21, "the three under-13s get no WAR");
assert.equal(war.has("P0008"), false);
for (const role of [0, 1, 2]) {
  const w = (i: number) => war.get(`P${String(role * 8 + i + 1).padStart(4, "0")}`)!;
  assert.ok(w(6) > w(0), `role ${role}: the strongest beats the weakest (${w(6).toFixed(2)} vs ${w(0).toFixed(2)})`);
}
const total = [...war.values()].reduce((a, b) => a + b, 0), expected = 21 * SAMPLE_MAPS * (0.5 - REPLACEMENT) / 6;
assert.ok(Math.abs(total - expected) < 1e-6, `league WAR = replacement pool (${total.toFixed(3)} vs ${expected.toFixed(3)})`);
assert.ok(!/P0\d{3}/.test(logs.join(" ")) && !logs.join(" ").includes("Damage6"), "logs name no player");
const written = await writeWar(sheet, war);
assert.equal(written, 21);
const after = await sheet.getValues("Players!A1:AZ100");
assert.equal(after[0]![PH.length], "WAR");
assert.deepEqual(after[1]!.slice(0, PH.length), players[1]);
assert.equal(after[8]![PH.length] ?? "", "", "under-13 left blank");
console.log("selftest-war: ok", logs[0]);
