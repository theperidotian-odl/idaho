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
assert.deepEqual(Object.keys(players[0]!).sort(), ["birthday", "club", "flag", "name", "nation", "olympics", "role"]);
assert.equal(players[0]!.flag, "🇰🇷");
assert.equal(warnings.length, 1);
assert.equal(players[0]!.birthday, "2000-01-01", "birthdays are public (commissioner, 2026-12-10), for age and OWL eligibility");
assert.ok(!JSON.stringify(players).includes("\"20\""), "no stats on the public site");
console.log("rosters from sheet OK");

// The sim calendar: real start (Eastern) -> sim start, running at real speed until the next row.
{
  const { parseCalendar, simAt, parseWhen } = await import("./calendar.js");
  assert.deepEqual(parseWhen("2026-12-10 0:00"), [2026, 12, 10, 0, 0]);
  assert.deepEqual(parseWhen("12/18/2026 2:30 PM"), [2026, 12, 18, 14, 30]);
  const { rows, warnings } = parseCalendar([["Real start (ET)", "Sim start", "Competition", "Stage"], ["2026-12-10 0:00", "2017-06-18 0:00", "Olympics", "Exhibitions"], ["2026-12-18 14:00", "2017-06-20 9:00", "Contenders", ""], ["junk", "x"]]);
  assert.equal(warnings.length, 1);
  assert.equal(rows[0]!.real, Date.UTC(2026, 11, 10, 5), "midnight Eastern is 5 AM UTC in December");
  assert.equal(simAt(rows, Date.UTC(2026, 11, 10, 4)), null, "no sim date before the calendar starts");
  assert.equal(simAt(rows, Date.UTC(2026, 11, 10, 18, 30)), Date.UTC(2017, 5, 18, 13, 30), "sim runs at real speed");
  assert.equal(simAt(rows, Date.UTC(2026, 11, 18, 19, 5)), Date.UTC(2017, 5, 20, 9, 5), "a row jumps the sim clock");
  const withMatches = parseCalendar([["Real start (ET)", "Sim start", "Competition", "Stage", "Notes", "Week", "Match type", "Team 1", "Team 2"],
    ["2026-12-10 0:00", "2017-06-18 0:00", "Olympics", "Exhibitions"], ["", "2018-01-10 19:00", "OWL", "Stage 1", "", "1", "Regular", "Los Angeles Valiant", "San Francisco Shock"],
    ["2026-12-20 8:00", "2018-01-11 19:00", "OWL", "Stage 1", "", "1", "Regular", "Shanghai Dragons", "Los Angeles Gladiators"]]);
  assert.equal(withMatches.rows.length, 1, "match rows never move the sim clock"); assert.equal(withMatches.warnings.length, 0, "and are never warned about");
  const planned = parseCalendar([["Real start (ET)", "Sim start", "Competition", "Stage"], ["2026-12-10 0:00", "2017-06-18 0:00", "Olympics", "Exhibitions"], ["", "2017-11-03", "Olympics", "Group Stage"]]);
  assert.equal(planned.rows.length, 1, "a planned row (no real start yet) never moves the sim clock"); assert.equal(planned.warnings.length, 0, "and is not warned about");
  console.log("sim calendar OK");
}
