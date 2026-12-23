// Tests Push and Flashpoint (built 2026-12-23, not in the map order) on made-up teams.
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { fightMap, MODE_ORDER, type MatchResult, type MapResult } from "./engine/match.js";
import { pushLegs } from "./engine/push.js";
import type { Mode } from "./engine/types.js";
import { liveMatch, pushScore } from "./live.js";
import { makeRng } from "./rng.js";

const players = [["ID", "Name", "Role", "Club team", "Olympics team", "Max Elims", "Max Assists", "Max Deaths", "Max Damage", "Max Healing", "Max Mitigated", "Sub-role override"]];
const slots = ["Damage 1", "Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2"];
for (const team of ["Reds", "Blues"]) slots.forEach((s, i) => players.push([`${team}${i}`, `${team}${i}`, s.split(" ")[0]!, team, "", "20", "8", "6", "12000", "3000", "3000", s]));
const league = parseLeague({
  players,
  weights: [["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"], ["Damage", "1.5", "1", "-1", "500", "5000", "5000"], ["Tank", "1", "1", "-2", "1500", "5000", "500"], ["Support", "1", "2", "-1", "2000", "500", "5000"]],
  heroMeta: [["Hero", "Sub-Role"]],
  maps: [["Map", "Mode", "Distance 1", "Distance 2", "Distance 3", "In match pool"], ["Colosseo", "Push", "139.62", "", "", "no"], ["New Queen Street", "Push", "128.11", "", "", "no"], ["Aatlis", "Flashpoint", "", "", "", "no"]],
  lineups: [["Team", "Slot", "Lineup"]],
});
const six = (team: string) => league.players.filter((p) => p.clubTeam === team);
const play = (name: string, seed: string) => { const m = league.maps.find((x) => x.name === name)!; return { ...fightMap(m.mode, m, "Reds", "Blues", six("Reds"), six("Blues"), league, makeRng(seed)), mode: m.mode as Mode, map: name }; };
/** The played map as the live page gets it. */
const live = (r: ReturnType<typeof play>) => {
  const map = { ...r, n: 1, tiebreak: false, lineup1: six("Reds").map((p) => p.name), lineup2: six("Blues").map((p) => p.name), strength1: 0, strength2: 0, p2: 0.5 } as MapResult;
  const m: MatchResult = { team1: "Reds", team2: "Blues", maps: [map], wins1: r.winner === 1 ? 1 : 0, wins2: r.winner === 2 ? 1 : 0, winner: r.winner === 2 ? 2 : 1 };
  return liveMatch("k", m, ["RED", "BLU"], league, 0).m[0]!;
};

// The commissioner kept the map order (2026-12-23).
assert.deepEqual(MODE_ORDER, ["Control", "Assault", "Hybrid", "Escort", "Control"]);
assert.deepEqual(pushLegs(league.maps[0]), [66.43, 73.19]);
assert.deepEqual(pushScore([104.4, 87.2]), [104, 87]);
assert.deepEqual(pushScore([87.41, 87.3]), [87.4, 87.3]);
assert.deepEqual(pushScore([87.44, 87.41]), [87.44, 87.41]);

const N = 1000;
{
  let wins = 0, full = 0, comebacks = 0, stops = 0, longest = 0;
  for (let i = 0; i < N; i++) {
    const name = i % 2 ? "Colosseo" : "New Queen Street", r = play(name, `push|${i}`), [cp, rest] = pushLegs(league.maps.find((m) => m.name === name)), total = cp + rest, [a, b] = r.push!;
    if (i === 0) assert.deepEqual(play(name, "push|0"), r, "same seed, same map");
    assert.ok(r.winner && (r.winner === 1 ? a > b : b > a), "the longer push wins");
    assert.ok(Math.max(a, b) <= total + 1e-6);
    let last = -1, px = 0, pt = 0, pb: [number, number] = [0, 0], pushed = false;
    for (const f of r.frames!) {
      const { pu, ck, hu } = f.st, dt = f.t - pt;
      assert.ok(f.t >= last, "in time order"); last = f.t;
      assert.ok(pu && ck, "every frame has the robot and the clock");
      // The robot never passes the barricade it is walking to, and never moves faster than its 5 m/s.
      assert.ok(pu.x <= pu.b[0] + 0.011 && -pu.x <= pu.b[1] + 0.011, "the robot stays between the barricades");
      assert.ok(Math.abs(pu.x - px) <= 5 * dt + 0.02, `${name}: ${Math.abs(pu.x - px)} m in ${dt} s`);
      for (const s of [0, 1] as const) { assert.ok(pu.b[s] >= pb[s], "a barricade never goes back"); assert.ok(pu.b[s] - pb[s] <= 1.35 * dt + 0.02, "never pushed faster than 1.35 m/s"); }
      if (hu !== undefined) { pushed = true; assert.ok(hu - f.t <= (name === "Colosseo" ? 8 : 12)); }
      if (ck.e !== undefined) assert.ok(ck.e <= 30 + 600 && ck.e >= f.t);
      px = pu.x; pt = f.t; pb = pu.b;
    }
    if (pushed) stops++;
    assert.equal(Math.max(a, b) >= cp, pushed, "the robot stops the first time a checkpoint is reached");
    const ot = r.frames!.some((f) => f.st.ot);
    if (Math.max(a, b) >= total - 0.01) full++; else assert.ok(r.dur! >= 630, "without a full push the whole clock is played");
    if (!ot) assert.ok(r.dur! <= 630); else if (/overtime\.$/.test(r.frames![r.frames!.length - 1]!.x)) comebacks++;
    for (const f of r.frames!) for (const d of f.k ?? []) if (d.length === 7) assert.ok(d[6]! >= 4 && d[6]! <= (name === "Colosseo" ? 36 : 24), `walk back ${d[6]} s`);
    if (r.winner === 1) wins++; longest = Math.max(longest, r.dur!);
    const lm = live(r);
    assert.ok(lm.sc[r.winner - 1]! > lm.sc[2 - r.winner]!); assert.equal(lm.d!.length, 2); assert.equal(lm.cl, undefined);
    assert.match(lm.ev[lm.ev.length - 1]!.x, / m\. /);
    assert.ok(!/simStats|"elims"|mitigated/.test(JSON.stringify(lm)), "no sim stats in the live data");
  }
  assert.ok(Math.abs(wins / N - 0.5) < 0.06, `equal teams: team 1 won ${wins}/${N}`);
  assert.ok(full > 0 && full < N && comebacks > 0 && stops > 0);
  console.log(`push OK: team 1 won ${wins}/${N}, ${full} full pushes, ${comebacks} overtime comebacks, longest ${(longest / 60).toFixed(1)} min`);
}
{
  let wins = 0, five = 0, helped = 0, later = 0;
  for (let i = 0; i < N; i++) {
    const r = play("Aatlis", `flash|${i}`), pts = r.rounds!, one = pts.filter((s) => s === 1).length;
    if (i === 0) assert.deepEqual(play("Aatlis", "flash|0"), r);
    assert.ok(pts.length >= 3 && pts.length <= 5);
    assert.equal(Math.max(one, pts.length - one), 3, "first to three points");
    assert.equal(pts[pts.length - 1], r.winner);
    let last = -1, pn = 0, prev: [number, number] = [0, 0], pt = 0, opened = 0;
    for (const f of r.frames!) {
      const st = f.st; assert.ok(f.t >= last); last = f.t;
      if (st.pn !== pn && st.c !== "Point captured") { pn = st.pn!; prev = [0, 0]; opened = f.t + (pn === 1 ? 30 : 40); }
      for (const s of [0, 1] as const) { if (st.cp![s] < prev[s]) assert.equal(st.cp![s], 0); else assert.ok(st.cp![s] - prev[s] <= (100 / 70) * (f.t - pt) + 0.2, "never faster than 100% in 70 s"); }
      if (st.o) assert.ok(f.t >= opened + 4, "nobody holds a point within 4 s of it opening");
      for (const d of f.k ?? []) if (d.length === 7) assert.equal(d[6], 11, "Aatlis walk back");
      prev = st.cp!; pt = f.t;
    }
    // The team behind gets to the next point first.
    pts.slice(0, -1).forEach((_, j) => {
      const w1 = pts.slice(0, j + 1).filter((s) => s === 1).length, w2 = j + 1 - w1, behind = w1 < w2 ? "Reds" : w2 < w1 ? "Blues" : pts[j] === 1 ? "Blues" : "Reds";
      const first = r.frames!.find((f) => f.st.pn === j + 2 && / there first$/.test(f.st.c ?? "") || f.st.pn === j + 2 && f.st.c === "Contested");
      if (/ there first$/.test(first?.st.c ?? "")) { later++; if (first!.st.c === `${behind} there first`) helped++; }
    });
    if (pts.length === 5) five++;
    if (r.winner === 1) wins++;
    const lm = live(r);
    assert.deepEqual(lm.sc, [one, pts.length - one]); assert.equal(lm.by, undefined);
  }
  assert.ok(later > 0 && helped === later);
  assert.ok(Math.abs(wins / N - 0.5) < 0.06, `equal teams: team 1 won ${wins}/${N}`);
  console.log(`flashpoint OK: team 1 won ${wins}/${N}, ${five} went to five points`);
}
