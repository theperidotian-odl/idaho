// Tests building the roster list from the Players tab: only rostered players, only public columns, flags from nations.
import assert from "node:assert/strict";
import { MemorySheets } from "./sheet/memory.js";
import { flagFor, rostersFromSheet } from "./rosters.js";

assert.equal(flagFor("Korea"), "🇰🇷");
assert.equal(flagFor("United Kingdom"), "🇬🇧");
assert.equal(flagFor("Atlantis"), "");
const sheet = new MemorySheets({
  Players: [
    ["ID", "Name", "Nation", "Region", "Birthday", "Role", "Club team", "Olympics team", "Median Elims", "Max Elims"],
    ["P1", "Alpha", "Korea", "KR", "2000-01-01", "Tank", "OWL Team 1", "Korea", "10", "20"],
    ["P2", "Beta", "Atlantis", "EMEA", "2000-01-01", "Support", "", "Brazil", "10", "20"],
    ["P3", "Gamma", "Japan", "PAC", "2000-01-01", "Damage", "", "", "10", "20"],
  ],
});
const { players, warnings } = await rostersFromSheet(sheet);
assert.deepEqual(players.map((p) => p.name), ["Alpha", "Beta"]);
assert.deepEqual(Object.keys(players[0]!).sort(), ["club", "flag", "name", "nation", "olympics", "role"]);
assert.equal(players[0]!.flag, "🇰🇷");
assert.equal(warnings.length, 1);
assert.ok(!JSON.stringify(players).includes("2000-01-01"), "no birthdays on the public site");
console.log("rosters from sheet OK");
