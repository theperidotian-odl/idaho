// Contenders Season 1 (commissioner 2026-12-24): Season 0's format on Mon 12/28-Wed 12/30, two matches an hour from 6 AM Eastern,
// one region at a time (Pacific, AMER, EMEA, Korea), new match ids, its own coin, and playoffs that wait for late group matches.
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { EVENT_DATES, REGIONS, SEASON1_PLAN, seasonFromGroups, publicContenders } from "./contenders.js";
import { FREEZE_AT, drawnGroups, freezeDraw, freezeIfDue, loadDraw, withFrozenRosters } from "./draw.js";
import { MemorySheets } from "./sheet/memory.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { liveWindow, playSeason, revealedSeason, roundBreaks, slotStart } from "./official.js";
import { makeRng } from "./rng.js";

const PH = ["ID", "Name", "Role", "Club team", "Olympics team", "Max Elims", "Max Assists", "Max Deaths", "Max Damage", "Max Healing", "Max Mitigated", "Sub-role override"];
const players = [PH], slots = ["Damage 1", "Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2"];
const groups: Record<string, { A: string[]; B: string[] }> = {}, names = new Map<string, string>();
for (const { code } of REGIONS) {
  const ids = Array.from({ length: 8 }, (_, i) => `${code}${i}`);
  groups[code] = { A: ids.slice(0, 4), B: ids.slice(4) };
  for (const id of ids) { names.set(id, `Team ${id}`); slots.forEach((s, i) => players.push([`${id}-${i}`, `${id}p${i}`, s.split(" ")[0]!, `Team ${id}`, "", String(15 + (i % 5)), "8", "6", "12000", "3000", "3000", s])); }
}
const league = parseLeague({
  players,
  weights: [["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"], ["Damage", "1.5", "1", "-1", "500", "5000", "5000"], ["Tank", "1", "1", "-2", "1500", "5000", "500"], ["Support", "1", "2", "-1", "2000", "500", "5000"]],
  heroMeta: [["Hero", "Sub-Role"]],
  maps: [["Map", "Mode", "Min speed", "Max speed", "Distance 1", "Distance 2", "Distance 3", "In match pool"],
    ["Nepal", "Control", "", "", "", "", "", "yes"], ["Ilios", "Control", "", "", "", "", "", "yes"], ["Oasis", "Control", "", "", "", "", "", "yes"],
    ["Hanamura", "Assault", "", "", "", "", "", "yes"], ["Midtown", "Hybrid", "1.5", "2", "113.45", "95.24", "", "yes"], ["Dorado", "Escort", "1.5", "2", "84.94", "96.25", "85.79", "yes"]],
  lineups: [["Team", "Slot", "Lineup"]],
});

const s0 = seasonFromGroups(groups, EVENT_DATES), s1 = seasonFromGroups(groups, SEASON1_PLAN.dates, SEASON1_PLAN);
assert.equal(s1.matches.length, 60);
assert.deepEqual(s1.dates, ["2026-12-28", "2026-12-29", "2026-12-30"]);
assert.ok(s1.matches.every((m) => m.id.startsWith("S1-")), "Season 1 has its own match ids");
const ids0 = new Set(s0.matches.map((m) => m.id));
assert.ok(s1.matches.every((m) => !ids0.has(m.id)), "no Season 0 id is reused");
assert.equal(s0.name, undefined, "Season 0 is laid out as before");
// Two matches an hour (the Grand final on its own), never the same team twice in an hour, one region at a time.
const slot = (m: { date: string; hour: number }) => slotStart(m.date, m.hour);
const byHour = new Map<number, typeof s1.matches>();
for (const m of s1.matches) byHour.set(slot(m), [...(byHour.get(slot(m)) ?? []), m]);
for (const [, ms] of byHour) {
  assert.equal(ms.length, ms[0]!.stage === "Final" ? 1 : 2, "two matches an hour (the Grand final on its own)");
  assert.equal(new Set(ms.map((m) => m.region)).size, 1, "one region at a time");
  assert.equal(new Set(ms.flatMap((m) => [m.team1, m.team2]).filter(Boolean)).size, ms.length * 2 - (ms[0]!.team1 ? 0 : ms.length * 2));
}
assert.equal(Math.min(...s1.matches.map(slot)), Date.UTC(2026, 11, 28, 11), "first match Monday 6 AM Eastern");
// Matches per team on each group day: Pacific and Korea 2 then 1, AMER and EMEA 1 then 2.
for (const code of ["PAC", "AMER", "EMEA", "KR"]) for (const [d, want] of [[0, code === "PAC" || code === "KR" ? 2 : 1], [1, code === "PAC" || code === "KR" ? 1 : 2]] as const) {
  const g = s1.matches.filter((m) => m.region === code && m.day === d);
  for (const t of [...groups[code]!.A, ...groups[code]!.B]) assert.equal(g.filter((m) => m.team1 === t || m.team2 === t).length, want, `${code} ${t} day ${d + 1}`);
}
// 12/30: the playoffs only, region by region, semifinals together then the Grand final, 6 AM to 1 PM.
const po = s1.matches.filter((m) => m.day === 2);
assert.ok(po.every((m) => !/^Group/.test(m.stage)) && po.length === 12);
assert.deepEqual(["PAC", "AMER", "EMEA", "KR"].map((c) => po.filter((m) => m.region === c).map((m) => m.hour)), [[6, 6, 7], [8, 8, 9], [10, 10, 11], [12, 12, 13]]);
assert.ok(s1.matches.filter((m) => m.day < 2).every((m) => /^Group/.test(m.stage)));
const hours = (d: number) => s1.matches.filter((m) => m.day === d).map((m) => m.hour);
assert.deepEqual([Math.min(...hours(0)), Math.max(...hours(0)), Math.min(...hours(1)), Math.max(...hours(1))], [6, 17, 6, 17], "group days 6 AM to the 5 PM slot");

// Played: its own coin and results; playoffs start on their slot or 10 minutes after the last deciding match, whichever is later.
const played = playSeason(s1, league, "secret", names);
assert.equal(played.length, 60);
assert.ok(played.every((p) => p.live.label.startsWith("Contenders Season 1 · ")));
const end = new Map(played.map((p) => [p.match.id, p.live.e]));
let waited = 0;
for (const p of played) {
  const s = slot(p.match);
  if (/^Group/.test(p.match.stage)) { assert.equal(p.start, s); continue; }
  const order = ["PAC", "AMER", "EMEA", "KR"], prev = order[order.indexOf(p.match.region) - 1];
  const feeders = played.filter((q) => q.match.region === p.match.region && (p.match.stage === "Final" ? q.match.stage !== "Final" : /^Group/.test(q.match.stage)))
    .concat(/^Semi/.test(p.match.stage) && prev ? played.filter((q) => q.match.region === prev && q.match.stage === "Final") : []);
  const want = Math.max(s, Math.max(...feeders.map((q) => end.get(q.match.id)!)) + 10 * 60_000);
  assert.equal(p.start, want, `${p.match.id} starts once its teams are known`);
  assert.equal(p.live.s, p.start);
  if (want > s) waited++;
}
console.log(`  playoff matches that waited for a late match: ${waited} of 12`);
// The live page only shows a playoff match once its deciding matches have ended.
const sf = played.find((p) => p.match.id === "S1-PAC-SF1")!;
const lastGroup = Math.max(...played.filter((p) => p.match.region === "PAC" && /^Group/.test(p.match.stage)).map((p) => p.live.e));
// AMER's semifinals wait for Pacific's Grand final.
const pacF = played.find((p) => p.match.id === "S1-PAC-F")!, amSF = played.find((p) => p.match.id === "S1-AMER-SF1")!;
assert.ok(amSF.start >= pacF.live.e + 10 * 60_000 || amSF.start === slot(amSF.match));
assert.ok(liveWindow(played, pacF.live.e - 1, pacF.live.e - 3 * 3600_000, pacF.live.e + 24 * 3600_000, s1.order).every((m) => m.k !== amSF.live.k), "not shown before the final before it ends");
assert.ok(liveWindow(played, lastGroup - 1, lastGroup - 3 * 3600_000, lastGroup + 24 * 3600_000).every((m) => !/Semifinal|Grand/.test(m.label)));
assert.ok(liveWindow(played, lastGroup, lastGroup - 3 * 3600_000, lastGroup + 24 * 3600_000).some((m) => m.k === sf.live.k));
// Round breaks (commissioner 2026-12-30): while Pacific's final is on, the page knows AMER's semis wait on it (start =
// max(s0, its end + 10 min) = their real start), and nothing in the break comes from a match still being played.
{
  const t = pacF.live.e - 1, bs = roundBreaks(played, t, s1.playoffWait, s1.order);
  const am = bs.find((b) => b.label === amSF.live.label)!;
  assert.ok(am, "AMER semis break listed during Pacific's final");
  assert.deepEqual(am.a, [pacF.live.k]);
  assert.equal(Math.max(am.s0, pacF.live.e + am.w), amSF.start);
  assert.ok(am.s0 <= amSF.start && am.s0 !== pacF.live.e + am.w);
  assert.ok(!JSON.stringify(bs).includes(String(pacF.live.e)), "no end time of a match being played");
  assert.equal(bs.filter((b) => b.label === amSF.live.label).length, 1, "one break for both semis");
  // Once the final is over the semis are on the page with their start, so no break is needed for them.
  assert.ok(!roundBreaks(played, pacF.live.e, s1.playoffWait, s1.order).some((b) => b.label === amSF.live.label));
  assert.deepEqual(roundBreaks(played, t, undefined, s1.order), []);
}
const pub = publicContenders(revealedSeason(s1, played, Date.UTC(2026, 11, 31)), (k) => makeRng(`contenders-s1|coin|${k}`));
assert.equal(pub.name, "Contenders Season 1");
assert.ok(pub.matches.every((m) => m.team1 && m.team2 && m.result));
// Same seed, same season; Season 0's matches under the same seed are different matches.
assert.deepEqual(playSeason(s1, league, "secret", names).map((p) => p.match.result), played.map((p) => p.match.result));

// The draw (commissioner 2026-12-24: drawn in the Groups tab at 3 PM on 12/27, rosters freeze at the draw).
const teams = REGIONS.flatMap(({ code }) => Array.from({ length: 8 }, (_, i) => ({ id: `${code}${i}`, name: `Team ${code}${i}`, emoji: "", primary: "", secondary: "", competition: "Contenders", region: code })));
const swapped = Object.fromEntries(Object.entries(groups).map(([r, g]) => [r, { A: [g.B[0]!, ...g.A.slice(1)], B: [g.A[0]!, ...g.B.slice(1)] }]));
assert.throws(() => freezeDraw("contenders-s1", groups, teams, league, new Date(FREEZE_AT), groups), /previous season/, "Season 0's draw is never taken");
assert.throws(() => freezeDraw("contenders-s1", { ...swapped, KR: { A: swapped.KR!.A.slice(1), B: swapped.KR!.B } }, teams, league, new Date(FREEZE_AT), groups), /4 teams in Group A/);
assert.throws(() => freezeDraw("contenders-s1", swapped, teams.filter((t) => t.id !== "KR0"), league, new Date(FREEZE_AT), groups), /not one of the region's Contenders teams/, "a team that left is never drawn");
const d = freezeDraw("contenders-s1", swapped, teams, league, new Date(FREEZE_AT), groups);
assert.equal(Object.keys(d.rosters!).length, 32);
assert.ok(Object.values(d.rosters!).every((ps) => ps.length === 6));
// A player who moves after the draw still plays for his old team; one who joins later doesn't play.
const moved = { ...league, players: league.players.map((p) => (p.id === "KR0-0" ? { ...p, clubTeam: "Team KR1" } : p.id === "KR2-0" ? { ...p, clubTeam: "" } : p)) };
const frozen = withFrozenRosters(moved, d);
assert.equal(frozen.players.find((p) => p.id === "KR0-0")!.clubTeam, "Team KR0");
assert.equal(frozen.players.find((p) => p.id === "KR2-0")!.clubTeam, "Team KR2");
const late = withFrozenRosters({ ...league, players: [...league.players, { ...league.players[0]!, id: "NEW-1", name: "Newbie", clubTeam: "Team KR0" }] }, d);
assert.equal(late.players.find((p) => p.id === "NEW-1")!.clubTeam, "", "a signing after the draw sits out the season");
const renamed = drawnGroups(d, teams.map((t) => (t.id === "KR0" ? { ...t, id: "NEW" } : t)));
assert.ok([...renamed.KR!.A, ...renamed.KR!.B].includes("NEW"));
// The match job saves it from 3:30 PM Eastern on 12/27, once, and only a finished new draw.
{
  const dir = mkdtempSync(join(tmpdir(), "draw-"));
  const rows = (g: typeof groups): string[][] => Object.entries(g).flatMap(([r, x]) => (["A", "B"] as const).flatMap((n) => x[n].map((c) => [r, n, c, `Team ${c}`])));
  const sheet = new MemorySheets({ Groups: [["Region", "Group", "Code", "Team"], ...rows(swapped)], Teams: [["Code", "Name", "Emoji", "Primary", "Secondary", "Competition", "Region"], ...teams.map((t) => [t.id, t.name, "", "", "", "Contenders", t.region])] });
  const w: string[] = [];
  assert.equal(await freezeIfDue("contenders-s1", sheet, league, FREEZE_AT - 1, (s) => w.push(s), dir), null, "not before 3:30 PM");
  assert.ok(await freezeIfDue("contenders-s1", sheet, league, FREEZE_AT, (s) => w.push(s), dir));
  assert.equal(w.length, 0, w.join("; "));
  assert.ok(loadDraw("contenders-s1", dir));
  assert.equal(await freezeIfDue("contenders-s1", sheet, league, FREEZE_AT + 60_000, (s) => w.push(s), dir), null, "saved once");
}
console.log("Contenders Season 1 OK");
