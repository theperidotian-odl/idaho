// Tests League.partialCaps on made-up teams (commissioner 2026-12-23): captures can stop partway on Assault, Hybrid's first
// point and Control, the attackers' success stays near the real Overwatch League's, and the better team still usually wins.
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { fightMap } from "./engine/match.js";
import { WALK_B } from "./engine/tick.js";
import { makeRng } from "./rng.js";

const slots = ["Damage 1", "Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2"];
const STATS = ["Elims", "Assists", "Deaths", "Damage", "Healing", "Mitigated"];
const MAX: Record<string, number[]> = { Damage: [32, 4, 12, 14000, 300, 300], Tank: [28, 4, 12, 9000, 300, 13000], Support: [14, 14, 12, 3000, 12000, 300] };
const players = [["ID", "Name", "Role", "Club team", "Olympics team", ...STATS.flatMap((s) => [`Median ${s}`, `Max ${s}`]), "Sub-role override"]];
for (const [team, k] of [["Reds", 1], ["Blues", 1.05], ["Better", 1.1]] as const) slots.forEach((slot, i) => {
  const role = slot.split(" ")[0]!;
  const line = MAX[role]!.flatMap((x, j) => { const v = STATS[j] === "Deaths" ? x / k : x * k; return [String(v * 0.55), String(v)]; });
  players.push([`${team}${i}`, `${team}${i}`, role, team, "", ...line, slot]);
});
const league = parseLeague({
  players,
  weights: [["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"], ["Damage", "1.5", "1", "-1", "500", "5000", "5000"], ["Tank", "1", "1", "-2", "1500", "5000", "500"], ["Support", "1", "2", "-1", "2000", "500", "5000"]],
  heroMeta: [["Hero", "Sub-Role"]],
  maps: [["Map", "Mode", "Distance 1", "Distance 2", "Distance 3", "In match pool"], ["Hanamura", "Assault", "", "", "", "yes"], ["Route 66", "Escort", "80", "80", "80", "yes"], ["Midtown", "Hybrid", "80", "80", "", "yes"], ["Nepal", "Control", "", "", "", "yes"]],
  lineups: [["Team", "Slot", "Lineup"]],
});
const six = (team: string) => league.players.filter((p) => p.clubTeam === team);
const old = { ...league, lastPointPace: 0.6, timeBank: true, swapGap: 30 }, now = { ...old, partialCaps: true };
const play = (lg: typeof league, map: string, a: string, b: string, seed: string) => { const m = league.maps.find((x) => x.name === map)!; return fightMap(m.mode, m, a, b, six(a), six(b), lg, makeRng(seed)); };

// Escort has no point to capture: exactly the same play.
for (let i = 0; i < 40; i++) assert.deepEqual(play(now, "Route 66", "Reds", "Blues", `s${i}`), play(old, "Route 66", "Reds", "Blues", `s${i}`));

const N = 400, pc = (x: number) => `${(x * 100).toFixed(0)}%`;
/** Attack maps: how often each point falls, and how often an attack held on a point keeps a third or two of it. */
function tally(lg: typeof league, map: string, points: number) {
  let attacks = 0, first = 0, all = 0, held = 0, partial = 0, better = 0, decided = 0;
  for (let i = 0; i < N; i++) {
    const home = i % 2 === 0, r = play(lg, map, home ? "Blues" : "Reds", home ? "Reds" : "Blues", `a${i}`);
    if (r.winner) { decided++; if ((r.winner === 1) === home) better++; }
    for (const a of [r.attack1!, r.attack2!]) {
      attacks++;
      if (a.progress[0] === 3) first++;
      if (points === 2 && a.progress[1] === 3) all++;
      const stopped = a.progress.length <= points ? a.progress[a.progress.length - 1]! : 3;
      if (stopped < 3) { held++; if (stopped > 0) partial++; }
    }
    let last = -1;
    for (const f of r.frames!) {
      assert.ok(f.t >= last, "frames in time order"); last = f.t;
      for (const d of f.k ?? []) if (d.length === 7) { assert.equal(f.st.g!.n, "Point B"); assert.equal(d[6], d[0] === f.st.a ? WALK_B.attackers : WALK_B.defenders); }
    }
  }
  return { first: first / attacks, all: all / attacks, partial: partial / held, better: better / decided };
}
for (const [map, points] of [["Hanamura", 2], ["Midtown", 1]] as const) {
  const was = tally(old, map, points), is = tally(now, map, points);
  assert.ok(is.first > 0.8 && is.first < 0.96, `${map}: first point falls ${pc(is.first)}`);
  if (points === 2) assert.ok(is.all > 0.55 && is.all < 0.8, `both points fall ${pc(is.all)}`);
  assert.ok(is.partial > 0.45 && is.better > 0.65);
  console.log(`${map}: first point ${pc(was.first)} -> ${pc(is.first)}${points === 2 ? `, both points ${pc(was.all)} -> ${pc(is.all)}` : ""}, held attacks with a partial take ${pc(was.partial)} -> ${pc(is.partial)}, better team wins ${pc(was.better)} -> ${pc(is.better)}`);
}
{
  // Control: some captures stop partway and go on from there; a round still ends at 100%.
  const count = (lg: typeof league) => {
    let stopped = 0, taken = 0;
    for (let i = 0; i < N; i++) {
      const r = play(lg, "Nepal", "Reds", "Blues", `c${i}`); let prev: [number, number] | undefined, last = -1;
      for (const f of r.frames!) {
        assert.ok(f.t >= last); last = f.t;
        if (f.st.q && prev && /^(Contested|Overtime)$/.test(f.st.c!)) { assert.ok(f.st.q[1] < 100); stopped++; prev = undefined; continue; }
        if (/ hold the point$/.test(f.st.c!)) assert.ok(!f.st.q, "a held point shows no old capture");
        if (!f.st.q && prev) taken++;
        if (f.st.q && prev && f.st.q[0] === prev[0]) assert.ok(f.st.q[1] >= prev[1], "a capture goes on from where it stopped");
        prev = f.st.q;
      }
    }
    return stopped / (stopped + taken);
  };
  assert.equal(count(old), 0); const share = count(now);
  assert.ok(share > 0.15 && share < 0.4, `${share}`);
  console.log(`partial captures OK: ${pc(share)} of Control capture attempts stop partway`);
}
