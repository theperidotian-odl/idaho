// The Olympics (commissioner 2026-12-30): 4 groups of 4, one match an hour from 6 AM Eastern on 1/7, 1/11, 1/15; quarterfinals
// A1-D2, B1-C2, C1-A2, D1-B2 on 1/19 from 11 AM; semifinals 1/20; medal matches best of 7 on 1/21 (bronze 10 AM, gold after it).
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { playMatch } from "./engine/match.js";
import { fillOlympics, olympicsSeason, OLY_GROUPS, publicOlympics, freezeOlympics, withOlympicRosters } from "./olympics.js";
import { liveWindow, playSeason, revealedSeason, roundBreaks, rulesAt, slotStart, officialLabel, coinOf } from "./official.js";
import { stageLabel, emojiLineScore, olympicsDayPost } from "./discord.js";
import { makeRng } from "./rng.js";
import type { BrandTeam } from "./teams.js";

const PH = ["ID", "Name", "Role", "Club team", "Olympics team", "Max Elims", "Max Assists", "Max Deaths", "Max Damage", "Max Healing", "Max Mitigated", "Sub-role override"];
const players = [PH], slots = ["Damage 1", "Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2"];
const groups = {} as Record<(typeof OLY_GROUPS)[number], string[]>, names = new Map<string, string>(), teams: BrandTeam[] = [];
OLY_GROUPS.forEach((g, gi) => {
  groups[g] = Array.from({ length: 4 }, (_, i) => `N${gi}${i}`);
  for (const id of groups[g]) {
    names.set(id, `Nation ${id}`); teams.push({ id, name: `Nation ${id}`, emoji: "", competition: "Olympics", region: "" } as BrandTeam);
    slots.forEach((s, i) => players.push([`${id}-${i}`, `${id}p${i}`, s.split(" ")[0]!, "", `Nation ${id}`, String(12 + ((i * 7 + gi) % 9)), "8", "6", "12000", "3000", "3000", s]));
  }
});
const league = parseLeague({
  players,
  weights: [["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"], ["Damage", "1.5", "1", "-1", "500", "5000", "5000"], ["Tank", "1", "1", "-2", "1500", "5000", "500"], ["Support", "1", "2", "-1", "2000", "500", "5000"]],
  heroMeta: [["Hero", "Sub-Role"]],
  maps: [["Map", "Mode", "Min speed", "Max speed", "Distance 1", "Distance 2", "Distance 3", "In match pool"],
    ["Nepal", "Control", "", "", "", "", "", "yes"], ["Ilios", "Control", "", "", "", "", "", "yes"], ["Oasis", "Control", "", "", "", "", "", "yes"],
    ["Hanamura", "Assault", "", "", "", "", "", "yes"], ["Anubis", "Assault", "", "", "", "", "", "yes"],
    ["Midtown", "Hybrid", "1.5", "2", "113.45", "95.24", "", "yes"], ["Eichenwalde", "Hybrid", "1.5", "2", "100", "90", "", "yes"],
    ["Dorado", "Escort", "1.5", "2", "84.94", "96.25", "85.79", "yes"]],
  lineups: [["Team", "Slot", "Lineup"]],
});

const s = olympicsSeason(groups);
assert.equal(s.matches.length, 24 + 4 + 2 + 2);
const day = (d: string) => s.matches.filter((m) => m.date === d);
for (const d of ["2027-01-07", "2027-01-11", "2027-01-15"]) {
  const ms = day(d);
  assert.equal(ms.length, 8, "8 group matches a day");
  assert.deepEqual(ms.map((m) => m.hour).sort((a, b) => a - b), [6, 7, 8, 9, 10, 11, 12, 13], "one at a time from 6 AM");
  const ts = ms.flatMap((m) => [m.team1, m.team2]);
  assert.equal(new Set(ts).size, 16, "every nation plays once a group day");
}
assert.equal(slotStart("2027-01-07", 6), Date.UTC(2027, 0, 7, 11));
assert.deepEqual(day("2027-01-19").map((m) => [m.stage, m.hour, m.from1, m.from2]), [["Quarterfinal 1", 11, "A1", "D2"], ["Quarterfinal 2", 12, "B1", "C2"], ["Quarterfinal 3", 13, "C1", "A2"], ["Quarterfinal 4", 14, "D1", "B2"]]);
assert.deepEqual(day("2027-01-21").map((m) => [m.stage, m.hour]), [["Bronze medal match", 10], ["Gold medal match", 11]]);
// Each round-robin pair plays once.
for (const g of OLY_GROUPS) {
  const pairs = s.matches.filter((m) => m.stage === `Group ${g}`).map((m) => [m.team1, m.team2].sort().join());
  assert.equal(new Set(pairs).size, 6);
}
// The new fight rules start at the first Olympics match, not before.
assert.equal(rulesAt(Date.UTC(2027, 0, 7, 11)).lastStand, true);
assert.equal(rulesAt(Date.UTC(2027, 0, 7, 10, 59)).lastStand, undefined);

// Best of 7: first to 4, 7 maps planned; a best of 5 plays exactly as before.
const lg = { ...league, competition: "Olympics" };
const b5 = playMatch("Nation N00", "Nation N01", lg, makeRng("x"), "sheet"), b5again = playMatch("Nation N00", "Nation N01", { ...lg, firstTo: 3 }, makeRng("x"), "sheet");
assert.deepEqual(b5, b5again);
for (let i = 0; i < 30; i++) {
  const r = playMatch("Nation N00", "Nation N01", { ...lg, firstTo: 4 }, makeRng(`b7|${i}`), "sheet");
  assert.ok(Math.max(r.wins1, r.wins2) >= 3 && r.maps.length <= 9 && r.maps.length >= 4);
  if (r.maps.length >= 7) assert.deepEqual(r.maps.slice(0, 7).map((x) => x.mode), ["Control", "Assault", "Hybrid", "Escort", "Control", "Assault", "Hybrid"]);
}

// The whole Olympics plays through, knockouts filled from the groups.
const played = playSeason(s, lg, "secret", names);
assert.equal(played.length, 32, "all 32 matches can be played");
const ms = fillOlympics({ ...s, matches: played.map((p) => p.match) }, coinOf(s));
const qf = ms.filter((m) => /^Quarter/.test(m.stage));
const inGroup = (t: string) => OLY_GROUPS.find((g) => groups[g].includes(t));
assert.deepEqual(qf.map((m) => [inGroup(m.team1!), inGroup(m.team2!)]), [["A", "D"], ["B", "C"], ["C", "A"], ["D", "B"]]);
const medal = played.filter((p) => / medal match$/.test(p.match.stage));
assert.ok(medal.every((p) => p.live.ft === 4 && Math.max(p.match.result!.wins1, p.match.result!.wins2) >= 3));
assert.ok(played.filter((p) => !/ medal match$/.test(p.match.stage)).every((p) => !p.live.ft));
const bronze = medal.find((p) => p.match.stage === "Bronze medal match")!, gold = medal.find((p) => p.match.stage === "Gold medal match")!;
assert.equal(bronze.start, slotStart("2027-01-21", 10));
assert.equal(gold.start, bronze.live.e + 5 * 60_000, "gold 5 minutes after bronze");
// Every other match starts on its hour.
assert.ok(played.filter((p) => p !== gold).every((p) => p.start === slotStart(p.match.date, p.match.hour)));
// Two teams from one group only meet again in a medal match.
const sf = ms.filter((m) => /^Semi/.test(m.stage));
for (const m of sf) assert.notEqual(inGroup(m.team1!), inGroup(m.team2!));
assert.equal(officialLabel(qf[0]!, "Olympics"), "Olympics · Quarterfinal");
assert.equal(officialLabel(ms.find((m) => m.stage === "Gold medal match")!, "Olympics"), "Olympics · Gold medal match");
assert.equal(stageLabel("Gold medal match"), "🥇 Gold medal match");
assert.equal(stageLabel("Quarterfinal 3"), "Quarterfinal");

// No spoilers: before the first group day ends nothing is revealed; the gold medal match is only live once bronze is over.
const pub = publicOlympics(revealedSeason(s, played, Date.UTC(2027, 0, 7, 10)), coinOf(s));
assert.ok(pub.matches.every((m) => !m.result) && pub.matches.filter((m) => /^Quarter/.test(m.stage)).every((m) => !m.team1));
assert.equal(pub.regions[0]!.groups.length, 4);
const during = bronze.start + 60_000;
const shown = liveWindow(played, during, during - 3 * 3600_000, during + 24 * 3600_000);
assert.ok(shown.some((m) => m.k === bronze.live.k) && !shown.some((m) => m.k === gold.live.k));
const br = roundBreaks(played, during, undefined);
assert.equal(br.length, 1); assert.equal(br[0]!.w, 5 * 60_000); assert.deepEqual(br[0]!.a, [bronze.live.k]);
assert.equal(roundBreaks(played, slotStart("2027-01-07", 7), undefined).length, 0, "no breaks in the group stage");
// Discord: the Olympics standings at 4:20 and a 7-column line score for a medal match.
const results = new Map(played.map((p) => [p.match.id, { ...p.match.result!, endMs: p.live.e }]));
const post = olympicsDayPost(s, results, "2027-01-07", new Map([...names].map(([k, v]) => [k, { name: v, emoji: "" }])), coinOf(s));
assert.equal(post!.groups.length, 4); assert.equal(post!.id, "day|Olympics|2027-01-07");
assert.ok(post!.groups.every((g) => g.rows.reduce((a, r) => a + r.w, 0) === 2));
const ls = emojiLineScore({ id: "x", endMs: 0, competition: "Olympics", region: "", stage: "Gold medal match", day: 6, t1: { id: "A", name: "A", emoji: "" }, t2: { id: "B", name: "B", emoji: "" }, maps: [], w: 1, mvp: "", ft: 4 });
assert.equal(ls.split("\n")[0]!.split("|")[1], "1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣");

// The draw saves each nation's six; later sheet moves don't change who plays.
const d = freezeOlympics(groups, teams, league, new Date(0));
assert.equal(Object.values(d.rosters).every((r) => r.length === 6), true);
const moved = { ...league, players: league.players.map((p) => (p.name === "N00p0" ? { ...p, olympicsTeam: "Nation N01" } : p)) };
assert.equal(withOlympicRosters(moved, d).players.find((p) => p.name === "N00p0")!.olympicsTeam, "Nation N00");
assert.throws(() => freezeOlympics({ ...groups, A: groups.A.slice(0, 3) }, teams, league, new Date(0)));
console.log("olympics OK");

// Managed vs managed group matches go last (commissioner 2026-12-30), with the real draw of 2026-12-30.
{
  const g = { A: ["UK", "BRA", "CHN", "SWE"], B: ["ESP", "KOR", "FIN", "THA"], C: ["JPN", "USA", "CAN", "FRA"], D: ["AUS", "GER", "DEN", "MEX"] };
  const managed = ["UK", "CHN", "KOR", "FIN", "USA", "CAN", "FRA"];
  const s2 = olympicsSeason(g, managed), hvh = (m: { team1: string | null; team2: string | null }) => managed.includes(m.team1!) && managed.includes(m.team2!);
  const groupMs = s2.matches.filter((m) => /^Group/.test(m.stage));
  assert.equal(groupMs.length, 24);
  for (const d of [0, 1, 2]) {
    const ms = groupMs.filter((m) => m.day === d).sort((a, b) => a.hour - b.hour);
    assert.deepEqual(ms.map((m) => m.hour), [6, 7, 8, 9, 10, 11, 12, 13]);
    assert.equal(new Set(ms.flatMap((m) => [m.team1, m.team2])).size, 16);
    const firstH = ms.findIndex(hvh);
    if (firstH >= 0) assert.ok(ms.slice(firstH).every(hvh), "managed vs managed take the last hours");
  }
  // A's and B's only managed pairing is on the last day; C has one each day (it has 3 managed teams).
  assert.deepEqual([0, 1, 2].map((d) => groupMs.filter((m) => m.day === d && hvh(m)).length), [1, 1, 3]);
  for (const x of ["A", "B", "C", "D"]) { const pairs = groupMs.filter((m) => m.stage === `Group ${x}`).map((m) => [m.team1, m.team2].sort().join()); assert.equal(new Set(pairs).size, 6); }
  for (const m of groupMs.sort((a, b) => a.day - b.day || a.hour - b.hour)) console.log(`  ${m.date} ${m.hour}:00 ${m.stage} ${m.team1} v ${m.team2}${hvh(m) ? "  *" : ""}`);
}
console.log("olympics managed order OK");
