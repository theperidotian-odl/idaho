// Tests the Contenders format: group draw, round robin, the day/hour layout, standings tiebreaks and the playoffs.
import assert from "node:assert/strict";
import { buildSeason, fillPlayoffs, groupStandings, groupTable, matchDates, publicContenders, REGIONS, type Match } from "./contenders.js";
import { makeRng } from "./rng.js";

// Dates: Monday to Thursday only, unless approved.
assert.deepEqual(matchDates("2026-12-17", 6), ["2026-12-17", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28"]);
assert.deepEqual(matchDates("2026-12-17", 3, ["2026-12-18"]), ["2026-12-17", "2026-12-18", "2026-12-21"]);

const teams: Record<string, string[]> = {};
for (const { code } of REGIONS) teams[code] = Array.from({ length: 8 }, (_, i) => `${code}${i + 1}`);
const dates = matchDates("2027-01-04", 6);
const s = buildSeason(teams, dates, makeRng("draw|1"));
assert.deepEqual(buildSeason(teams, dates, makeRng("draw|1")), s, "same seed, same draw");
assert.notDeepEqual(buildSeason(teams, dates, makeRng("draw|2")).groups, s.groups, "another seed, another draw");
for (const { code } of REGIONS) {
  const g = s.groups[code]!;
  assert.equal(new Set([...g.A, ...g.B]).size, 8);
  for (const name of ["A", "B"]) {
    const gm = s.matches.filter((m) => m.region === code && m.stage === `Group ${name}`);
    assert.equal(gm.length, 6);
    const pairs = new Set(gm.map((m) => [m.team1, m.team2].sort().join("v")));
    assert.equal(pairs.size, 6, "every pair meets exactly once");
  }
}
// Layout: on a group day each hour has two matches per region (one from each group); no team plays twice in a day.
for (let day = 0; day < 3; day++) {
  const dm = s.matches.filter((m) => m.day === day);
  assert.equal(dm.length, 16);
  const seen = new Set<string>();
  for (const m of dm) { assert.ok(!seen.has(m.team1!) && !seen.has(m.team2!)); seen.add(m.team1!); seen.add(m.team2!); }
  for (const { code } of REGIONS) {
    const hours = dm.filter((m) => m.region === code).map((m) => m.hour).sort();
    assert.equal(hours.length, 4); assert.equal(hours[0], hours[1]); assert.equal(hours[2], hours[3]); assert.equal(hours[2]! - hours[0]!, 1);
    // Group A plays together in the first hour, Group B in the second.
    assert.ok(dm.filter((m) => m.region === code && m.hour === hours[0]).every((m) => m.stage === "Group A"));
    assert.ok(dm.filter((m) => m.region === code && m.hour === hours[2]).every((m) => m.stage === "Group B"));
  }
}
assert.deepEqual(s.matches.filter((m) => m.region === "KR" && m.stage.startsWith("Group")).map((m) => m.hour).filter((h, i, a) => a.indexOf(h) === i), [8, 9]);
assert.deepEqual(s.matches.filter((m) => m.stage === "Final").map((m) => [m.region, m.hour, m.day]), [["KR", 8, 5], ["PAC", 9, 5], ["EMEA", 10, 5], ["AMER", 11, 5]]);
assert.deepEqual(s.matches.filter((m) => m.stage.startsWith("Semi") && m.day === 3).map((m) => m.region + m.hour), ["EMEA8", "EMEA9", "AMER10", "AMER11"]);

// Standings tiebreaks.
const M = (t1: string, t2: string, w1: number, w2: number): Match => ({ id: t1 + t2, region: "KR", stage: "Group A", round: 1, day: 0, date: "", hour: 8, team1: t1, team2: t2, result: { wins1: w1, wins2: w2 } });
// a beats b, b beats c, c beats a, all 3-0, and everyone beats d 3-1: a, b and c level on wins and map difference.
let st = groupStandings(["a", "b", "c", "d"], [M("a", "b", 3, 0), M("b", "c", 3, 0), M("c", "a", 3, 0), M("a", "d", 3, 1), M("b", "d", 3, 1), M("c", "d", 3, 1)], makeRng("coin"));
assert.equal(st[3]!.team, "d");
assert.ok(st.slice(0, 3).every((r) => r.coinFlip), "a three-way h2h tie goes to the coin");
// Map difference before head-to-head: a and b are 2-1; b lost to a but has the better map difference.
st = groupStandings(["a", "b", "c", "d"], [M("a", "b", 3, 2), M("a", "c", 3, 2), M("d", "a", 3, 0), M("b", "c", 3, 0), M("b", "d", 3, 0), M("c", "d", 3, 0)], makeRng("coin"));
assert.deepEqual(st.map((r) => r.team).slice(0, 2), ["b", "a"]);
// Head-to-head when wins and map difference are level.
st = groupStandings(["a", "b", "c", "d"], [M("a", "b", 3, 1), M("c", "a", 3, 1), M("b", "c", 3, 1), M("a", "d", 3, 1), M("b", "d", 3, 1), M("d", "c", 3, 1)], makeRng("coin"));
assert.deepEqual(st.map((r) => r.team).slice(0, 2), ["a", "b"]);
assert.ok(!st[0]!.coinFlip);

// Playoffs fill in as results arrive: A1 v B2, B1 v A2, then the final with the higher seed as team 1.
const coin = (k: string) => makeRng(`coin|${k}`);
const played = s.matches.map((m) => (m.stage.startsWith("Group") ? { ...m, result: { wins1: 3, wins2: m.hour % 2 } } : m));
const filled = fillPlayoffs({ ...s, matches: played }, coin);
const kr = (id: string) => filled.find((m) => m.id === id)!;
const stA = groupStandings(s.groups.KR!.A, filled.filter((m) => m.region === "KR" && m.stage === "Group A"), coin("KR|A"));
const stB = groupStandings(s.groups.KR!.B, filled.filter((m) => m.region === "KR" && m.stage === "Group B"), coin("KR|B"));
assert.deepEqual([kr("KR-SF1").team1, kr("KR-SF1").team2], [stA[0]!.team, stB[1]!.team]);
assert.deepEqual([kr("KR-SF2").team1, kr("KR-SF2").team2], [stB[0]!.team, stA[1]!.team]);
assert.equal(kr("KR-F").team1, null);
const semis = filled.map((m) => (m.stage.startsWith("Semi") ? { ...m, result: { wins1: 1, wins2: 3 } } : m));
const fin = fillPlayoffs({ ...s, matches: semis }, coin).find((m) => m.id === "KR-F")!;
assert.deepEqual(new Set([fin.team1, fin.team2]), new Set([kr("KR-SF1").team2, kr("KR-SF2").team2]));
assert.deepEqual(publicContenders(s, coin).regions.map((r) => r.name), ["AMER", "EMEA", "Korea", "Pacific"]);
assert.throws(() => buildSeason({ ...teams, KR: ["x"] }, dates, makeRng("x")), /needs exactly 8/);
console.log("contenders format OK");

// The schedule from a Groups tab.
import { MemorySheets } from "./sheet/memory.js";
import { scheduleData } from "./schedule.js";
const gRows = [["Region", "Group", "Code", "Team"]];
for (const { code, name } of REGIONS) teams[code]!.forEach((t, i) => gRows.push([i % 2 ? name : code, i < 4 ? "A" : "B", t, t]));
const sd = await scheduleData(new MemorySheets({ Groups: gRows }));
assert.equal(sd.competitions[0]!.matches.length, 4 * 15);
assert.deepEqual(sd.competitions.map((c) => c.id), ["Contenders", "OWL", "Olympics"]);
assert.ok(sd.competitions[0]!.matches.every((m) => !("result" in m) || m.result === undefined), "no results are written here");
await assert.rejects(scheduleData(new MemorySheets({ Groups: [["Region"], ["Mars", "A", "X", "X"]] })), /not a Contenders region/);
{
  const asia = await scheduleData(new MemorySheets({ Groups: gRows.map((r) => r.map((c) => (c === "Pacific" ? "Asia" : c))) }));
  assert.deepEqual(asia, sd, "the Pacific region's old name still works in the Groups tab");
}
console.log("schedule from Groups tab OK");
{
  // A code changed on the Teams tab after the draw: the schedule follows the Teams tab, found by the team's name.
  const old = teams.KR![0]!;
  const sd2 = await scheduleData(new MemorySheets({ Groups: gRows, Teams: [["Code", "Name"], ["NEW1", old]] }));
  const ids = sd2.competitions[0]!.matches.flatMap((m) => [m.team1, m.team2]);
  assert.ok(ids.includes("NEW1") && !ids.includes(old), "renamed code used");
  console.log("Groups tab follows renamed codes OK");
}
const fresh = groupStandings(["d", "c", "b", "a"], [], makeRng("coin"));
assert.deepEqual(fresh.map((r) => r.team), ["d", "c", "b", "a"]);
assert.ok(fresh.every((r) => !r.coinFlip));
console.log("unplayed group keeps draw order OK");

// Group table: rank change against the previous match day, and locked-in / knocked-out marks.
{
  const D = (m: Match, date: string, r?: boolean): Match => ({ ...m, date, result: r === false ? undefined : m.result });
  const c = () => makeRng("coin|t");
  const day1 = [D(M("a", "b", 0, 3), "d1"), D(M("c", "d", 3, 0), "d1")];
  let t = groupTable(["a", "b", "c", "d"], [...day1, D(M("a", "c", 0, 0), "d2", false), D(M("b", "d", 0, 0), "d2", false), D(M("a", "d", 0, 0), "d3", false), D(M("b", "c", 0, 0), "d3", false)], c);
  assert.ok(t.every((r) => r.prev === undefined), "no arrows after the first day");
  assert.ok(t.every((r) => !r.clinch), "nothing locked after one round");
  const day2 = [D(M("a", "c", 3, 2), "d2"), D(M("b", "d", 3, 0), "d2")];
  t = groupTable(["a", "b", "c", "d"], [...day1, ...day2, D(M("a", "d", 0, 0), "d3", false), D(M("b", "c", 0, 0), "d3", false)], c);
  assert.equal(t[0]!.team, "b"); assert.equal(t.find((r) => r.team === "b")!.clinch, "Q", "2-0 with a 3-0 and 3-0 is through");
  assert.equal(t.find((r) => r.team === "d")!.clinch, "E", "0-2 at -6 is out");
  assert.ok(t.every((r) => typeof r.prev === "number"), "arrows from the second day");
  console.log("group table arrows and Q/E OK");
}
