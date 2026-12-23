// Tests League.closeSpawn on made-up teams (commissioner 2026-12-23): between even teams the defenders hold Assault point B
// 63% of the time, partial takes are common, and the better team still wins most maps. Nothing else changes.
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { fightMap } from "./engine/match.js";
import { WALK_B, WALK_B_STAND } from "./engine/tick.js";
import { makeRng } from "./rng.js";

const slots = ["Damage 1", "Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2"];
const STATS = ["Elims", "Assists", "Deaths", "Damage", "Healing", "Mitigated"];
const MAX: Record<string, number[]> = { Damage: [32, 4, 12, 14000, 300, 300], Tank: [28, 4, 12, 9000, 300, 13000], Support: [14, 14, 12, 3000, 12000, 300] };
const players = [["ID", "Name", "Role", "Club team", "Olympics team", ...STATS.flatMap((s) => [`Median ${s}`, `Max ${s}`]), "Sub-role override"]];
for (const [team, k] of [["Reds", 1], ["Blues", 1], ["Better", 1.05]] as const) slots.forEach((slot, i) => {
  const role = slot.split(" ")[0]!;
  const line = MAX[role]!.flatMap((x, j) => { const v = STATS[j] === "Deaths" ? x / k : x * k; return [String(v * 0.55), String(v)]; });
  players.push([`${team}${i}`, `${team}${i}`, role, team, "", ...line, slot]);
});
const league = parseLeague({
  players,
  weights: [["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"], ["Damage", "1.5", "1", "-1", "500", "5000", "5000"], ["Tank", "1", "1", "-2", "1500", "5000", "500"], ["Support", "1", "2", "-1", "2000", "500", "5000"]],
  heroMeta: [["Hero", "Sub-Role"]],
  maps: [["Map", "Mode", "Distance 1", "Distance 2", "Distance 3", "In match pool"], ["Hanamura", "Assault", "", "", "", "yes"], ["Route 66", "Escort", "80", "80", "80", "yes"], ["Midtown", "Hybrid", "80", "80", "", "yes"]],
  lineups: [["Team", "Slot", "Lineup"]],
});
const six = (team: string) => league.players.filter((p) => p.clubTeam === team);
const old = { ...league, lastPointPace: 0.6, timeBank: true, swapGap: 30 }, now = { ...old, closeSpawn: true }, stand = { ...now, stand: true };
const play = (lg: typeof league, map: string, a: string, b: string, seed: string) => { const m = league.maps.find((x) => x.name === map)!; return fightMap(m.mode, m, a, b, six(a), six(b), lg, makeRng(seed)); };

// Escort and Hybrid don't have a point B: exactly the same play.
for (let i = 0; i < 40; i++) for (const map of ["Route 66", "Midtown"]) assert.deepEqual(play(now, map, "Reds", "Blues", `s${i}`), play(old, map, "Reds", "Blues", `s${i}`));

const N = 1200;
function tally(lg: typeof league) {
  const wb = lg.stand ? WALK_B_STAND : WALK_B;
  let reached = 0, held = 0, partial = 0, attacks = 0, drawn = 0, better = 0, decided = 0, walks = 0;
  for (let i = 0; i < N; i++) {
    const r = play(lg, "Hanamura", "Reds", "Blues", `a${i}`);
    if (!r.winner) drawn++;
    for (const a of [r.attack1!, r.attack2!]) {
      attacks++;
      const b = a.progress[1];
      if (a.progress[0] === 3) { reached++; if (b !== 3) held++; }
      const end = a.progress[a.progress.length - 1]!;
      if (end > 0 && end < 3) partial++;
    }
    let last = -1;
    for (const f of r.frames!) {
      assert.ok(f.t >= last, "frames in time order"); last = f.t;
      for (const d of f.k ?? []) if (d.length === 7) { walks++; assert.equal(f.st.g!.n, "Point B"); assert.equal(d[6], d[0] === f.st.a ? wb.attackers : wb.defenders); }
    }
    const home = i % 2 === 0, w = play(lg, "Hanamura", home ? "Better" : "Reds", home ? "Reds" : "Better", `b${i}`).winner;
    if (w) { decided++; if ((w === 1) === home) better++; }
  }
  return { held: held / reached, partial: partial / attacks, drawn: drawn / N, better: better / decided, walks };
}
const was = tally(old), is = tally(now);
assert.equal(was.walks, 0, "older rules send no walk times"); assert.ok(is.walks > 0);
assert.ok(Math.abs(is.held - 0.63) < 0.04, `even teams hold point B ${(is.held * 100).toFixed(1)}%`);
assert.ok(is.partial > 0.3 && was.partial < 0.05, "more partial takes");
assert.ok(is.better > 0.8, `players 5% better still win most maps: ${was.better} -> ${is.better}`);
const pc = (x: number) => `${(x * 100).toFixed(1)}%`;
console.log(`assault OK: even teams hold B ${pc(was.held)} -> ${pc(is.held)}, partial takes ${pc(was.partial)} -> ${pc(is.partial)}, draws ${pc(was.drawn)} -> ${pc(is.drawn)}, better team wins ${pc(was.better)} -> ${pc(is.better)}`);

// League.stand (commissioner 2026-12-23): defenders fight to the last player on a point, and point B stays at 63%.
{
  const st = tally(stand);
  assert.ok(Math.abs(st.held - 0.63) < 0.04, `standing defenders hold point B ${pc(st.held)}`);
  assert.ok(st.better > 0.8);
  let captures = 0, legs = 0;
  for (let i = 0; i < 200; i++) for (const map of ["Hanamura", "Midtown", "Route 66"]) {
    for (const f of play(stand, map, "Reds", "Blues", `st${i}`).frames!) {
      const def = f.st.a === 1 ? 1 : 0;
      if (f.st.g!.full === 0 && f.st.w![def] === "R" && f.s) { captures++; }
      if (f.st.g!.full > 0) for (const d of f.k ?? []) if (d.length === 7 && d[0] !== f.st.a) { legs++; assert.equal(d[6], 3); }
    }
  }
  assert.ok(captures > 0 && legs > 0);
  console.log(`standing defenders OK: hold B ${pc(st.held)}, partial takes ${pc(st.partial)}, draws ${pc(st.drawn)}, better team wins ${pc(st.better)}`);
}
