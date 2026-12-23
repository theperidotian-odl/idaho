// Tests reading the Teams tab into the site's team list, against an in-memory sheet.
import assert from "node:assert/strict";
import { MemorySheets } from "./sheet/memory.js";
import { teamsFromSheet } from "./teams.js";

const sheet = new MemorySheets({
  Teams: [
    ["Code", "Name", "Emoji", "Primary", "Secondary", "Competition", "Region", "Colour hint", "Manager"],
    ["OWL1", "OWL Team 1", "⚪", "#5f6368", "#5F6368", "OWL", "", "", "Someone"],
    ["TL", "Team Liquid", "🐴", "", "", "Contenders", "AMER", "", " Juno Fan "],
    ["FLY", "FlyQuest", "", "", "", "Contenders", "AMER", "", "npc"],
    ["C9", "Cloud9", "", "", "", "Contenders", "KR", "", "me@example.com"],
    ["NS", "Nongshim RedForce", "", "", "", "Contenders", "KR"],
    ["", "", "", "", "", "", ""],
    ["TL", "Duplicate", "", "", "", "Contenders", ""],
    ["BAD", "Bad Colour", "", "blue", "", "Nowhere", ""],
    ["", "No Code", "", "", "", "", ""],
  ],
});
const { teams, warnings } = await teamsFromSheet(sheet);
assert.deepEqual(teams.map((t) => t.id), ["OWL1", "TL", "FLY", "C9", "NS", "BAD"]);
assert.equal(teams[0]!.primary, "#5F6368");
assert.equal(teams[1]!.competition, "Contenders");
assert.equal(teams[5]!.primary, "");
assert.equal(warnings.length, 5, warnings.join("\n"));
assert.deepEqual(teams.map((t) => t.manager), ["", "Juno Fan", "", "", "", ""], "NPC, blank, OWL and email addresses are not published as managers");
assert.ok(!warnings.join().includes("me@example.com"), "warnings are in the public build log");
console.log("teams from sheet OK");
