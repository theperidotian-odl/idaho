// Tests the live timeline: events in time order, realistic lengths, results matching the engine, and the scrambling.
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { playMatch } from "./engine/match.js";
import { liveMatch, scramble, unscramble } from "./live.js";
import { exhibitions } from "./livetest.js";
import { makeRng } from "./rng.js";

const PH = ["ID", "Name", "Role", "Club team", "Olympics team", "Max Elims", "Max Assists", "Max Deaths", "Max Damage", "Max Healing", "Max Mitigated", "Sub-role override"];
const players = [PH];
const slots = ["Damage 1", "Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2"];
for (const team of ["United States", "Korea"]) slots.forEach((s, i) => players.push([`${team}${i}`, `${team.slice(0, 2)}${i}`, s.split(" ")[0]!, "", team, "20", "8", "6", "12000", "3000", "3000", s]));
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

const ex = exhibitions(league, "secret", start + 10 * 60000, 1, 3);
assert.equal(ex.length, 5);
assert.equal(ex[1]!.s, start);
assert.deepEqual(exhibitions(league, "secret", start + 50 * 60000, 1, 3)[1], ex[1], "the same hour gives the same match on every rebuild");
assert.notDeepEqual(ex[1]!.m.map((x) => x.map + x.w), ex[2]!.m.map((x) => x.map + x.w).concat(["x"]));
assert.deepEqual(unscramble(scramble({ a: "Korea ✓" })), { a: "Korea ✓" });
console.log("exhibition + scrambling OK");
