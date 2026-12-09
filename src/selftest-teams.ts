// Tests reading the Teams tab into the site's team list, against an in-memory sheet.
import assert from "node:assert/strict";
import { MemorySheets } from "./sheet/memory.js";
import { teamsFromSheet } from "./teams.js";

const sheet = new MemorySheets({
  Teams: [
    ["Code", "Name", "Emoji", "Primary", "Secondary", "Competition", "Region"],
    ["OWL1", "OWL Team 1", "⚪", "#5f6368", "#5F6368", "OWL", ""],
    ["TL", "Team Liquid", "🐴", "", "", "Contenders", "AMER"],
    ["", "", "", "", "", "", ""],
    ["TL", "Duplicate", "", "", "", "Contenders", ""],
    ["BAD", "Bad Colour", "", "blue", "", "Nowhere", ""],
    ["", "No Code", "", "", "", "", ""],
  ],
});
const { teams, warnings } = await teamsFromSheet(sheet);
assert.deepEqual(teams.map((t) => t.id), ["OWL1", "TL", "BAD"]);
assert.equal(teams[0]!.primary, "#5F6368");
assert.equal(teams[1]!.competition, "Contenders");
assert.equal(teams[2]!.primary, "");
assert.equal(warnings.length, 4, warnings.join("\n"));
console.log("teams from sheet OK");
