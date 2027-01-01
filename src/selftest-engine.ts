// Tests the match engine on made-up teams and players (no real stats are kept in the repo).
import assert from "node:assert/strict";
import { MemorySheets } from "./sheet/memory.js";
import { loadLeague } from "./engine/data.js";
import { lineupFor, realScore, sheetRound, subRole } from "./engine/ratings.js";
import { compareAttacks, playMatch } from "./engine/match.js";
import { makeRng } from "./rng.js";
import { dayForm, easternDay, fight, formSlot, formsForDay, HALF_HOUR_FORM_FROM, killCredit, linesOf, newTeam, phasesOf, statDraw } from "./engine/tick.js";

// sheetRound: halves away from zero, like Google Sheets.
assert.equal(sheetRound(2.5), 3);
assert.equal(sheetRound(-2.5), -3);
assert.equal(sheetRound(1.005, 2), 1.01);

const PH = ["ID", "Name", "Nation", "Region", "Birthday", "Role", "Club team", "Olympics team",
  "Median Elims", "Max Elims", "Median Assists", "Max Assists", "Median Deaths", "Max Deaths", "Median Damage", "Max Damage",
  "Median Healing", "Max Healing", "Median Mitigated", "Max Mitigated", "Hero 1", "Hero 2", "Hero 3", "Sub-role override"];
const players: string[][] = [PH];
let id = 1;
// Two teams of 8: "Strong" has bigger stat lines than "Weak". The 7th and 8th players are bench.
for (const [team, k] of [["Strong", 2], ["Weak", 1]] as const) {
  const roles = ["Damage", "Damage", "Tank", "Tank", "Support", "Support", "Damage", "Support"];
  const subs = ["Damage 1", "Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2", "Damage 1", "Support 2"];
  roles.forEach((role, i) => {
    const bench = i >= 6 ? 0.5 : 1;
    const s = (x: number) => String(Math.round(x * k * bench));
    players.push([`P${String(id++).padStart(4, "0")}`, `${team}${i + 1}`, "Testland", "AMER", "2000-01-01", role, team, "",
      "", s(20), "", s(10), "", "8", "", s(12000), "", s(role === "Support" ? 9000 : 1000), "", s(role === "Tank" ? 15000 : 500),
      "", "", "", subs[i]!]);
  });
}
// A national team with fixed line-ups (Line-ups tab), using two players from each club.
players.push(["P9000", "Solo", "Testland", "AMER", "2000-01-01", "Damage", "", "Testland", "", "20", "", "5", "", "5", "", "9000", "", "0", "", "0", "Tracer", "", "", ""]);

const sheet = new MemorySheets({
  Players: players,
  "Role weights": [
    ["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"],
    ["Damage", "1.5", "1", "-1", "500", "5000", "5000"],
    ["Tank", "1", "1", "-2", "1500", "5000", "500"],
    ["Support", "1", "2", "-1", "2000", "500", "5000"],
  ],
  "Hero meta": [["Hero", "Sub-Role"], ["Tracer", "Damage 2"], ["Winston", "Tank 1"]],
  Maps: [
    ["Map", "Mode", "Min speed", "Max speed", "Distance 1", "Distance 2", "Distance 3", "In match pool"],
    ["Alpha", "Control", "", "", "", "", "", "yes"], ["Beta", "Control", "", "", "", "", "", "yes"], ["Gamma", "Control", "", "", "", "", "", "yes"],
    ["Delta", "Assault", "", "", "", "", "", "yes"], ["Epsilon", "Hybrid", "", "", "70.5", "90.25", "", "yes"],
    ["Zeta", "Escort", "", "", "60", "70", "80.5", "yes"], ["Push It", "Push", "", "", "140", "", "", "no"],
  ],
  "Line-ups": [
    ["Team", "Slot", "Lineup", "Alpha", "Delta"],
    ["Testland", "Damage 1", "Strong1", "Solo", ""], ["Testland", "Damage 2", "Weak2", "", ""],
    ["Testland", "Tank 1", "Strong3", "", ""], ["Testland", "Tank 2", "Weak4", "", ""],
    ["Testland", "Support 1", "Strong5", "", "Weak5"], ["Testland", "Support 2", "Weak6", "", ""],
  ],
});
const league = await loadLeague(sheet);
assert.equal(league.players.length, 17);
assert.equal(league.maps.filter((m) => m.inPool).length, 6);
assert.deepEqual(league.maps.find((m) => m.name === "Epsilon")!.distances, [70.5, 90.25]);

// Real score by hand for Weak1 (Damage): 20*1.5 + 10*1 + 8*-1 + 12000/500 + 1000/5000 + 500/5000 = 30+10-8+24+0+0 = 56.
assert.equal(realScore(league.players.find((p) => p.name === "Weak1")!, league.weights), 56);
// Sub-role: override, else meta hero count (Solo plays Tracer = Damage 2).
assert.equal(subRole(league.players.find((p) => p.name === "Strong7")!, league.heroMeta), "Damage 1");
assert.equal(subRole(league.players.find((p) => p.name === "Solo")!, league.heroMeta), "Damage 2");

// Default line-up = the best player per sub-role (starters beat the half-strength bench).
const rng = makeRng("test|lineups");
assert.deepEqual(lineupFor("Strong", "Alpha", league, rng).map((p) => p.name), ["Strong1", "Strong2", "Strong3", "Strong4", "Strong5", "Strong6"]);
// Line-ups tab: per-map cells win over the Lineup column.
assert.deepEqual(lineupFor("Testland", "Alpha", league, rng).map((p) => p.name), ["Solo", "Weak2", "Strong3", "Weak4", "Strong5", "Weak6"]);
assert.deepEqual(lineupFor("Testland", "Delta", league, rng).map((p) => p.name), ["Strong1", "Weak2", "Strong3", "Weak4", "Weak5", "Weak6"]);
assert.throws(() => lineupFor("Nobody", "Alpha", league, rng), /Nobody has nobody for Damage 1/);

// Winner rule: more progress, then more time banked, else a draw.
assert.equal(compareAttacks("Escort", { progress: [60, 10], time: 0 }, { progress: [60, 9.5], time: 0 }), 1);
assert.equal(compareAttacks("Assault", { progress: [3, 3], time: 10 }, { progress: [3, 3], time: 40 }), 2);
assert.equal(compareAttacks("Assault", { progress: [2], time: 0 }, { progress: [2], time: 0 }), 0);
assert.equal(compareAttacks("Hybrid", { progress: [3, 1], time: 0 }, { progress: [2, 0], time: 0 }), 1);

// Same seed = same match.
const a = playMatch("Strong", "Weak", league, makeRng("seed|1"));
const b = playMatch("Strong", "Weak", league, makeRng("seed|1"));
assert.deepEqual(a, b);

// Many matches: each ends the moment a team has 3 wins, the five modes come in order, tiebreaks are Control.
const ORDER = ["Control", "Assault", "Hybrid", "Escort", "Control"];
let strongWins = 0, draws = 0, tiebreaks = 0;
const N = 2000;
for (let i = 0; i < N; i++) {
  const m = playMatch("Strong", "Weak", league, makeRng(`seed|many|${i}`));
  const regular = m.maps.filter((x) => !x.tiebreak);
  regular.forEach((x, j) => assert.equal(x.mode, ORDER[j]));
  assert.equal(regular[0]!.map === regular[4]?.map, false, "map 5 must differ from map 1");
  const w1 = m.maps.filter((x) => x.winner === 1).length, w2 = m.maps.filter((x) => x.winner === 2).length;
  assert.equal(w1, m.wins1); assert.equal(w2, m.wins2);
  assert.notEqual(m.wins1, m.wins2);
  if (m.maps.some((x) => x.tiebreak)) {
    tiebreaks++;
    assert.equal(regular.length, 5);
    for (const t of m.maps.filter((x) => x.tiebreak)) assert.equal(t.mode, "Control");
  } else {
    // First to 3, unless drawn maps leave it short after all five (e.g. 2-1 with two draws): then the leader wins.
    assert.ok(Math.max(m.wins1, m.wins2) === 3 || regular.length === 5);
  }
  // No map is played after a team reaches 3.
  let s1 = 0, s2 = 0;
  for (const x of m.maps) { assert.ok(s1 < 3 && s2 < 3); if (x.winner === 1) s1++; else if (x.winner === 2) s2++; }
  draws += m.maps.filter((x) => x.winner === 0).length;
  for (const x of m.maps) assert.equal(x.map === "Push It", false);
  if (m.winner === 1) strongWins++;
}
assert.ok(strongWins > N * 0.6, `the stronger team should usually win (won ${strongWins}/${N})`);
assert.ok(draws > 0, "a map can be drawn");
console.log(`engine OK: stronger team won ${strongWins}/${N}, ${draws} drawn maps, ${tiebreaks} tiebreaks`);

// Fairness: two equal sides should each win about half the time (checks no roll leans to team 1 or team 2).
let firstWins = 0;
const M = 4000;
for (let i = 0; i < M; i++) if (playMatch("Strong", "Strong", league, makeRng(`seed|fair|${i}`)).winner === 1) firstWins++;
assert.ok(Math.abs(firstWins / M - 0.5) < 0.04, `equal teams: team 1 won ${firstWins}/${M}`);
console.log(`fairness OK: team 1 won ${firstWins}/${M} between equal sides`);

// The old one-roll-per-phase engine (The Process as it was) still plays, for comparisons.
{
  const old = playMatch("Strong", "Weak", league, makeRng("sheet|1"), "sheet");
  assert.ok(old.maps.length >= 3 && !old.maps.some((x) => x.frames), "the sheet engine has no fight timeline");
  const neu = playMatch("Strong", "Weak", league, makeRng("fights|1"));
  assert.ok(neu.maps.every((x) => x.frames && x.frames.length > 3 && x.dur! > 120), "every fight-engine map has a timeline");
  assert.ok(neu.maps.every((x) => x.frames!.some((f) => / win the fight \(\d elims? to \d\)\./.test(f.x))), "fights show in the feed");
  console.log("both engines OK");
}

// Daily form and the one-game rule (commissioner, 2026-12-10).
{
  const p = { ...league.players[0]!, id: "X1", maxElims: 20, maxAssists: 10, maxDeaths: 8, maxDamage: 9000, maxHealing: 0, maxMitigated: 0,
    med: { elims: 20, assists: 10, deaths: 8, damage: 9000, healing: 0, mitigated: 0 } };
  assert.deepEqual(linesOf(p).med, { elims: 10, assists: 5, deaths: 4, damage: 4500, healing: 0, mitigated: 0 }, "one game: median = half the max");
  const q = { ...p, med: { ...p.med, elims: 12 } };
  assert.equal(linesOf(q).med.elims, 12, "more than one game: the median stays");
  const a = formsForDay("s", "2026-12-18", makeRng), b = formsForDay("s", "2026-12-18", makeRng), c = formsForDay("s", "2026-12-19", makeRng);
  assert.deepEqual(a(p), b(p), "same player, same day, same form");
  assert.notDeepEqual(a(p), c(p), "a new day brings a new form");
  assert.equal(easternDay(Date.UTC(2026, 11, 18, 3)), "2026-12-17", "days are Eastern");
  const forms = Array.from({ length: 2000 }, (_, i) => dayForm(makeRng(`f|${i}`)));
  const good = forms.filter((f) => f.lift > 0).length;
  assert.ok(Math.abs(good / 2000 - 0.5) < 0.05, `good and bad days balance: ${good}/2000 good`);
  const r = makeRng("draws"), avg = (f: { lift: number; spread: number }) => { let s = 0; for (let i = 0; i < 4000; i++) s += statDraw(10, 20, r, f); return s / 4000; };
  const even = avg({ lift: 0, spread: 1 }), hot = avg({ lift: 0.2, spread: 1 }), cold = avg({ lift: -0.2, spread: 1 });
  assert.ok(hot > even && even > cold, `form moves the day's average: ${cold.toFixed(3)} < ${even.toFixed(3)} < ${hot.toFixed(3)}`);
  for (let i = 0; i < 2000; i++) { const x = statDraw(10, 20, r, forms[i]!); assert.ok(x >= 0 && x <= 20 / 15, "a fight stays between 0 and max"); }
  const m1 = playMatch("Strong", "Weak", league, makeRng("form|1"), "fights", formsForDay("s", "2026-12-18", makeRng));
  const m2 = playMatch("Strong", "Weak", league, makeRng("form|1"), "fights", formsForDay("s", "2026-12-18", makeRng));
  assert.deepEqual(m1.maps.map((x) => x.winner), m2.maps.map((x) => x.winner), "same seed and day replay the same");
  // Rolled every 30 minutes from the change (commissioner 2026-12-31); by the day before it.
  const T = HALF_HOUR_FORM_FROM, MIN = 60_000;
  assert.equal(formSlot(T - 1), easternDay(T - 1));
  assert.equal(formSlot(T), formSlot(T + 29 * MIN));
  assert.notEqual(formSlot(T), formSlot(T + 30 * MIN));
  console.log(`daily form OK (cold ${cold.toFixed(3)}, even ${even.toFixed(3)}, hot ${hot.toFixed(3)} per fight on a 10/20 line)`);
}

// Linked numbers (commissioner, 2026-12-09): elims meet the other side's deaths on average (allowing for shared kill credit),
// and healing never exceeds the other side's damage.
{
  const withMed = (p: (typeof league.players)[number]) => ({ ...p, med: { elims: p.maxElims * 0.5, assists: p.maxAssists * 0.5, deaths: p.maxDeaths * 0.4, damage: p.maxDamage * 0.5, healing: p.maxHealing * 0.5, mitigated: p.maxMitigated * 0.5 } });
  const pick = (t: string) => league.players.filter((p) => p.clubTeam === t).slice(0, 6).map(withMed);
  const a = newTeam(pick("Strong")), b = newTeam(pick("Weak"));
  const credit = killCredit(a, b), r = makeRng("link");
  let lostA = 0, lostB = 0;
  for (let i = 0; i < 3000; i++) { const f = fight(a, b, league.weights, r); lostB += f.elims[0]; lostA += f.elims[1]; }
  const tot = (t: typeof a, k: "elims" | "deaths" | "healing" | "damage") => t.totals.reduce((s, x) => s + x[k], 0);
  const ratioA = tot(a, "elims") / (tot(b, "deaths") * credit), ratioB = tot(b, "elims") / (tot(a, "deaths") * credit);
  assert.ok(ratioA > 0.6 && ratioA < 1.6 && ratioB > 0.6 && ratioB < 1.6, `elims track the other side's deaths: ${ratioA.toFixed(2)}, ${ratioB.toFixed(2)} (credit ${credit.toFixed(2)})`);
  assert.ok(tot(a, "healing") <= tot(b, "damage") + 1e-6 && tot(b, "healing") <= tot(a, "damage") + 1e-6, "healing never beats the other side's damage");
  console.log(`linked stats OK (kill credit ${credit.toFixed(2)}, elims/deaths ${ratioA.toFixed(2)} and ${ratioB.toFixed(2)})`);
}

// Hybrid pauses (commissioner's table, 2026-12-10): the payload waits after the point, at the checkpoint, and at a door.
{
  const ph = phasesOf("Hybrid", { name: "Eichenwalde", mode: "Hybrid", distances: [127.96, 67.74], inPool: true, capture: 20, pauses: [4, 10, 7] }) as { kind: string; pause?: number; door?: [number, number]; rate?: number[] }[];
  assert.equal(ph[1]!.pause, 4); assert.equal(ph[2]!.pause, 10); assert.deepEqual(ph[2]!.door, [67.74 * 0.5, 7]);
  assert.ok(Math.abs(ph[0]!.rate![0]! - 3 / 20) < 1e-9 && Math.abs(ph[0]!.rate![1]! - 3 / (20 / 1.5)) < 1e-9 && Math.abs(ph[0]!.rate![2]! - 3 / 10) < 1e-9, "capture time from the sheet, for 1/2/3 players");
  const es = phasesOf("Escort", { name: "Dorado", mode: "Escort", distances: [84.94, 96.25, 85.79], inPool: true, pauses: [15, 5, 0] }) as { pause?: number; door?: unknown }[];
  assert.deepEqual(es.map((x) => x.pause), [0, 15, 5]); assert.ok(!es[2]!.door);
  console.log("hybrid + escort pauses OK");
}

// Map line-ups by testing (commissioner, 2026-12-10): raw rolls per map, best per sub-role, overrides win, blanks only.
{
  const { pickLineup, testTeam } = await import("./engine/testing.js");
  const { testedRows, lineupsGrid, publicLineups } = await import("./lineups.js");
  const { parseLineups } = await import("./engine/data.js");
  const strong = league.players.filter((p) => p.clubTeam === "Strong");
  // Sub-roles respected: the bench Damage 1 (Strong7) can only take Damage 1, never Damage 2.
  const fav7 = (p: { name: string }) => (p.name === "Strong7" ? 1e9 : 1);
  assert.deepEqual(pickLineup(strong, fav7, league.heroMeta)!.map((p) => p.name), ["Strong7", "Strong2", "Strong3", "Strong4", "Strong5", "Strong6"]);
  // A slot nobody of that sub-role can fill goes to the best player left in the role.
  const noD2 = strong.filter((p) => p.name !== "Strong2");
  assert.deepEqual(pickLineup(noD2, (p) => (p.name === "Strong1" ? 2 : 1), league.heroMeta)!.slice(0, 2).map((p) => p.name), ["Strong1", "Strong7"]);
  assert.equal(pickLineup(strong.filter((p) => p.role !== "Tank" || p.name === "Strong3"), () => 1, league.heroMeta), null, "two tanks needed");
  // Seeded: the same every run; a weaker bench player sometimes wins a spot over many maps and teams.
  const maps = league.maps.filter((m) => m.inPool).map((m) => m.name);
  const a = testTeam(strong, maps, "Olympics", "Strong", "s", league, makeRng), b = testTeam(strong, maps, "Olympics", "Strong", "s", league, makeRng);
  assert.deepEqual(a, b);
  let benchWins = 0;
  for (let i = 0; i < 40; i++) { const r = testTeam(strong, maps, "Olympics", `T${i}`, "s", league, makeRng)!; for (const m of maps) if (r[m]!.some((p) => p.name === "Strong7" || p.name === "Strong8")) benchWins++; }
  assert.ok(benchWins < 240 * 0.5, `bench players win a spot sometimes (${benchWins} of 240 map line-ups)`);
  // The job: old tab -> new layout; overrides kept; only blank tested cells filled; a second run changes nothing.
  const teams = [{ id: "STR", name: "Strong", emoji: "", primary: "", secondary: "", competition: "Olympics", region: "" }];
  const lg = { ...league, players: league.players.map((p) => (p.clubTeam === "Strong" ? { ...p, olympicsTeam: "Strong" } : p)) };
  const old = [["Team", "Slot", "Lineup", "Alpha"], ["Strong", "Damage 1", "Strong1", "Strong7"], ...["Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2"].map((s, i) => ["Strong", s, `Strong${i + 2}`, ""])];
  const run1 = testedRows(lg, parseLineups(old), teams, "s");
  const grid = lineupsGrid(lg, run1.rows);
  assert.deepEqual(grid[0]!.slice(0, 4), ["Competition", "Team", "Slot", "Alpha"]);
  assert.ok(grid[0]!.includes("Alpha override"));
  const back = parseLineups(grid);
  assert.equal(back.find((r) => r.slot === "Damage 1")!.override["Alpha"], "Strong7", "old map cells become overrides");
  assert.ok(back.every((r) => maps.every((m) => r.tested[m])), "every pool map tested");
  assert.deepEqual(lineupsGrid(lg, testedRows(lg, back, teams, "s").rows), grid, "a second run changes nothing");
  assert.equal(lineupFor("Strong", "Alpha", { ...lg, lineups: back, competition: "Olympics" }, makeRng("x"))[0]!.name, "Strong7", "override wins");
  const pub = publicLineups(lg, back, teams).competitions["Olympics"]!["Strong"]!;
  assert.equal(pub.maps.length, maps.length); assert.equal(pub.maps[0]!.six.length + pub.maps[0]!.bench.length, 8);
  assert.ok(!JSON.stringify(pub).match(/\d{3,}/), "no scores in the public line-ups");
  console.log(`map testing OK (bench won ${benchWins} of 240 map spots)`);
}

// Stat mechanics (2026-12-11): Role Max scales the whole line, Floor lifts every fight, Sig Heroes add or take 3%.
{
  const { applyRoleMax, sigFactor, realScore: rs } = await import("./engine/ratings.js");
  const W = { Damage: { elims: 1.5, assists: 1, deaths: -1, damage: 500, healing: 5000, mitigated: 5000 },
    Tank: { elims: 1, assists: 1, deaths: -2, damage: 1500, healing: 5000, mitigated: 500 },
    Support: { elims: 1, assists: 2, deaths: -1, damage: 2000, healing: 500, mitigated: 5000 } };
  const base = { id: "X", name: "X", nation: "", region: "", role: "Damage" as const, clubTeam: "", olympicsTeam: "",
    maxElims: 30, maxAssists: 10, maxDeaths: 12, maxDamage: 15000, maxHealing: 1000, maxMitigated: 500, heroes: ["Tracer", "Ashe"], subRoleOverride: "" };
  const irl = rs(base, W);
  for (const target of [60, irl, 200]) {
    const p = applyRoleMax({ ...base, roleMax: target }, W);
    assert.ok(Math.abs(rs(p, W) - target) <= 4, `Role Max ${target}: max line scores ${rs(p, W)}`);
    if (target < irl) assert.ok(p.maxDeaths > base.maxDeaths, "a weaker player dies more");
  }
  assert.equal(applyRoleMax(base, W), base, "no Role Max column: unchanged");
  // Floor 100 = half the max: no fight below half, and deaths at most half.
  const r = makeRng("floor");
  for (let i = 0; i < 2000; i++) {
    assert.ok(statDraw(5, 15, r, undefined, 0.5) >= 0.5 * 15 / 15 - 1e-9);
    assert.ok(statDraw(5, 15, r, undefined, 0.5, true) <= 0.5 * 15 / 15 + 1e-9);
  }
  const meta = { Tracer: "Damage 1", Ashe: "Damage 1", Genji: "Damage 2" };
  assert.equal(sigFactor(base, "Damage 1", meta), 1.06);
  assert.equal(sigFactor(base, "Damage 2", meta), 0.97);
  assert.equal(sigFactor({ ...base, heroes: [] }, "Damage 2", meta), 1, "no sig heroes listed: no effect");
  console.log(`stat mechanics OK (IRL ${irl} scaled to 60 / 200)`);
}
