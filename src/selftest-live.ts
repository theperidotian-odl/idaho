// Tests the live timeline: events in time order, realistic lengths, results matching the engine, and the scrambling.
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { playMatch } from "./engine/match.js";
import { liveMatch, scramble, unscramble } from "./live.js";
import { exhibitions, olympicsField, contendersField, STATS_FROM, EXHIBITIONS_END, EXH_STATS_END } from "./livetest.js";
import { statsData } from "./stats.js";
import { makeRng } from "./rng.js";

const PH = ["ID", "Name", "Role", "Club team", "Olympics team", "Max Elims", "Max Assists", "Max Deaths", "Max Damage", "Max Healing", "Max Mitigated", "Sub-role override"];
const players = [PH];
const slots = ["Damage 1", "Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2"];
for (const team of ["United States", "Korea", "France", "Japan"]) slots.forEach((s, i) => players.push([`${team}${i}`, `${team.slice(0, 2)}${i}`, s.split(" ")[0]!, "", team, "20", "8", "6", "12000", "3000", "3000", s]));
const league = parseLeague({
  players,
  weights: [["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"], ["Damage", "1.5", "1", "-1", "500", "5000", "5000"], ["Tank", "1", "1", "-2", "1500", "5000", "500"], ["Support", "1", "2", "-1", "2000", "500", "5000"]],
  heroMeta: [["Hero", "Sub-Role"]],
  maps: [["Map", "Mode", "Min speed", "Max speed", "Distance 1", "Distance 2", "Distance 3", "In match pool"],
    ["Nepal", "Control", "", "", "", "", "", "yes"], ["Ilios", "Control", "", "", "", "", "", "yes"], ["Oasis", "Control", "", "", "", "", "", "yes"],
    ["Hanamura", "Assault", "", "", "", "", "", "yes"], ["Midtown", "Hybrid", "1.5", "2", "113.45", "95.24", "", "yes"], ["Dorado", "Escort", "1.5", "2", "84.94", "96.25", "85.79", "yes"]],
  lineups: [["Team", "Slot", "Lineup"]],
});
assert.deepEqual(league.maps.find((m) => m.name === "Midtown")!.speeds, [1.5, 2]);

const start = Date.UTC(2026, 11, 9, 20);
let shortest = Infinity, longest = 0;
for (let i = 0; i < 300; i++) {
  const m = playMatch("United States", "Korea", league, makeRng(`live|${i}`));
  const lm = liveMatch(`k${i}`, m, ["USA", "KOR"], league, start);
  assert.equal(lm.m.length, m.maps.length);
  assert.deepEqual(lm.m.map((x) => x.w), m.maps.map((x) => x.winner));
  for (const x of lm.m) {
    if (x.w) assert.ok(x.sc[x.w - 1]! >= x.sc[2 - x.w]!, `the winner of ${x.mode} has at least the loser's score`);
    if (x.mode === "Control") assert.equal(Math.max(...x.sc), 2);
  }
  let last = start;
  for (const map of lm.m) {
    assert.ok(map.s >= last && map.e >= map.s);
    for (const e of map.ev) {
      assert.ok(e.t >= last, "events in time order"); last = e.t;
      if (map.mode !== "Control" && e.st.c !== "Setting up") {
        const ck = e.st.ck;
        assert.ok(ck, "attack maps carry the attack clock");
        if (ck!.e !== undefined) { const left = (ck!.e - e.t) / 1000; assert.ok(left >= -1 && left <= 12 * 60, `${map.mode} clock ${left.toFixed(0)} s left`); }
        else assert.ok(ck!.l! >= 0 && ck!.l! <= 12 * 60);
      }
    }
    if (map.mode === "Escort" || map.mode === "Hybrid") assert.equal(map.d?.length, map.mode === "Escort" ? 3 : 2);
    const mins = (map.e - map.s) / 60000;
    assert.ok(mins > 2 && mins < 40, `${map.mode} took ${mins.toFixed(1)} minutes`);
  }
  const total = (lm.e - lm.s) / 60000;
  shortest = Math.min(shortest, total); longest = Math.max(longest, total);
  assert.ok(!/strength|simStats|"elims"|mitigated/.test(JSON.stringify(lm)), "no ratings or sim stats in the live data");
}
console.log(`live timeline OK: matches last ${shortest.toFixed(0)}-${longest.toFixed(0)} minutes`);
// Out of reach (commissioner 2026-12-13): once team 1 has cleared the map, team 2's attack ends the moment even a perfect
// run can't bank more time; the map goes to team 1, and every clear carries the time left (0:00 for an overtime clear).
{
  let early = 0, clears = 0;
  for (let i = 0; i < 300; i++) {
    const m = playMatch("United States", "Korea", league, makeRng(`live|${i}`));
    const lm = liveMatch(`k${i}`, m, ["USA", "KOR"], league, start);
    m.maps.forEach((r, j) => {
      if (r.mode === "Control") return;
      const ended = r.frames!.find((f) => /can't beat/.test(f.x)), x = lm.m[j]!;
      if (x.cl) { clears++; x.cl.forEach((v) => assert.ok(v === null || (v >= 0 && Number.isInteger(v)))); }
      r.frames!.filter((f) => /clear the map with/.test(f.x)).forEach((f) => assert.match(f.x, /with \d+:\d\d left/));
      if (!ended) return;
      early++;
      assert.equal(r.winner, 1, "an attack that can't catch up loses the map");
      assert.ok(x.cl && x.cl[0] !== null && x.cl[1] === null, "only team 1 cleared");
      assert.equal(ended, r.frames![r.frames!.length - 1], "nothing happens after the map is called");
    });
  }
  assert.ok(early > 0 && clears >= early);
  console.log(`out-of-reach OK: ${early} attacks called early, ${clears} maps with a clear`);
}

const ex = exhibitions(league, "secret", start + 10 * 60000, 1, 3);
assert.equal(ex.length, 5);
assert.equal(ex[1]!.s, start);
assert.deepEqual(exhibitions(league, "secret", start + 50 * 60000, 1, 3)[1], ex[1], "the same hour gives the same match on every rebuild");
assert.notDeepEqual(ex[1]!.m.map((x) => x.map + x.w), ex[2]!.m.map((x) => x.map + x.w).concat(["x"]));
// All the Olympics teams: two matches an hour, four different teams, the same draw on every rebuild.
{
  const field = [["United States", "USA"], ["Korea", "KOR"], ["France", "FRA"], ["Japan", "JPN"]].map(([name, id]) => ({ name: name!, id: id! }));
  const ox = exhibitions(league, "secret", start + 10 * 60000, 0, 23, field);
  assert.equal(ox.length, 48, "two matches every hour");
  const seen = new Set<string>();
  for (let h = 0; h < 24; h++) {
    const pair = ox.slice(2 * h, 2 * h + 2), ids = pair.flatMap((m) => [m.t1.id, m.t2.id]);
    assert.equal(new Set(ids).size, 4, "nobody plays twice in one hour");
    assert.ok(pair.every((m) => m.s === start + h * 3600_000));
    ids.forEach((x) => seen.add(x));
  }
  assert.equal(seen.size, 4, "every team gets games");
  assert.deepEqual(exhibitions(league, "secret", start + 40 * 60000, 0, 23, field)[5], ox[5], "same draw on every rebuild");
  const brand = (name: string, competition: string) => ({ id: name.slice(0, 3), name, emoji: "", primary: "", secondary: "", competition, region: "" });
  const lu = { ...league, lineups: slots.map((slot) => ({ competition: "Olympics", team: "France", slot, tested: { Nepal: "x" }, override: {}, fallback: "" })) } as typeof league;
  assert.deepEqual(olympicsField([brand("France", "Olympics"), brand("Japan", "Olympics"), brand("LYON", "Contenders")], lu).map((t) => t.name), ["France"], "only Olympics teams with a full line-up");
  console.log("Olympics exhibitions OK");
  // Contenders exhibitions (commissioner 2026-12-12): never two teams of the same region.
  const reg = [["United States", "USA", "AMER"], ["Korea", "KOR", "AMER"], ["France", "FRA", "EMEA"], ["Japan", "JPN", "EMEA"]].map(([name, id, region]) => ({ name: name!, id: id!, region: region! }));
  const cx = exhibitions(league, "secret", start + 10 * 60000, 0, 47, reg);
  assert.equal(cx.length, 96, "still two matches an hour");
  const rOf = (id: string) => reg.find((t) => t.id === id)!.region;
  assert.ok(cx.every((m) => rOf(m.t1.id) !== rOf(m.t2.id)), "no same-region match-ups");
  for (let h = 0; h < 48; h++) assert.equal(new Set(cx.slice(2 * h, 2 * h + 2).flatMap((m) => [m.t1.id, m.t2.id])).size, 4, "once per hour");
  const cbrand = (name: string, competition: string, region: string) => ({ id: name.slice(0, 3), name, emoji: "", primary: "", secondary: "", competition, region });
  assert.deepEqual(contendersField([cbrand("France", "Contenders", "EMEA"), cbrand("Nobody", "Contenders", "KR"), cbrand("Japan", "Olympics", "PAC")], league).map((t) => [t.name, t.region]), [["France", "EMEA"]], "Contenders teams that can field six");
  console.log("Contenders exhibitions OK");
}
// Stats: only finished matches before the live data's first hour; exhibitions stop (and are wiped) at 3 PM ET on 12/15.
{
  const field = [["United States", "USA"], ["Korea", "KOR"], ["France", "FRA"], ["Japan", "JPN"]].map(([name, id]) => ({ name: name!, id: id! }));
  const now = STATS_FROM + 10 * 3600_000 + 20 * 60000;
  const sd = statsData(league, "secret", field, now);
  assert.equal(sd.until, STATS_FROM + 7 * 3600_000, "stats stop where the live data starts");
  const lines = sd.players.flatMap((p) => p.r);
  assert.ok(lines.length > 0 && lines.every((r) => r[0] < sd.until), "only matches before the live data");
  assert.equal(sd.maps.length > 0 && sd.maps.every((r) => r[0] <= now), true, "only finished maps");
  assert.ok(!/"med"|maxElims|strength/.test(JSON.stringify(sd)), "no sheet lines in the stats");
  const e = lines.reduce((s, r) => s + r[5], 0), d = lines.reduce((s, r) => s + r[7], 0);
  assert.ok(e > d, "elims share kill credit, so they outnumber deaths");
  assert.equal(exhibitions(league, "secret", EXHIBITIONS_END + 3600_000, 3, 5, field).filter((m) => m.s >= EXHIBITIONS_END).length, 0, "no exhibitions after 12/15 3 PM ET");
  assert.equal(statsData(league, "secret", field, EXH_STATS_END + 60000).players.length, 0, "exhibition stats wiped from 12/12");
  console.log(`stats OK (${sd.players.length} players, ${lines.length} match lines, ${sd.maps.length} maps)`);
}
assert.deepEqual(unscramble(scramble({ a: "Korea ✓" })), { a: "Korea ✓" });
console.log("exhibition + scrambling OK");
