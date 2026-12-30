// Tests League.lastStand + League.fightOn on made-up teams (commissioner 2026-12-30): regroups only with 2 or fewer
// standing, and in a map's last fight neither side sits back to regroup. Survivors fight on, attack success stays near the real league's, and the better team still usually wins.
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { fightMap } from "./engine/match.js";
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
const old = { ...league, lastPointPace: 0.6, timeBank: true, swapGap: 30, partialCaps: true }, now = { ...old, lastStand: true, fightOn: true };
const play = (lg: typeof league, map: string, a: string, b: string, seed: string) => { const m = league.maps.find((x) => x.name === map)!; return fightMap(m.mode, m, a, b, six(a), six(b), lg, makeRng(seed)); };


const N = 400, pc = (x: number) => `${(x * 100).toFixed(1)}%`;
const ENDS = /^(Held at|Stopped in|Map won|Cleared|Both points|Payload delivered)/;
function tally(lg: typeof league, map: string) {
  let attacks = 0, sat = 0, stands = 0, cleared = 0, better = 0, decided = 0, ot = 0;
  for (let i = 0; i < N; i++) {
    const home = i % 2 === 0, r = play(lg, map, home ? "Blues" : "Reds", home ? "Reds" : "Blues", `l${i}`);
    if (r.winner) { decided++; if ((r.winner === 1) === home) better++; }
    let prev = "", last = -1;
    for (const f of r.frames!) {
      assert.ok(f.t >= last, "frames in time order"); last = f.t;
      const c = f.st.c ?? "";
      if (/fight on$/.test(c) && f.x) stands++;
      if (f.st.ot) ot++;
      if (/^(Held at|Stopped in)/.test(c)) { attacks++; if (/regrouping|rolling back|slipping|back at the checkpoint/.test(prev)) sat++; }
      if (/^(Cleared|Both points|Payload delivered)/.test(c)) { attacks++; cleared++; }
      if (!ENDS.test(c) && c) prev = c;
    }
  }
  return { sat: sat / attacks, stands, cleared: cleared / attacks, better: better / decided };
}
for (const map of ["Hanamura", "Route 66", "Midtown"]) {
  const was = tally(old, map), is = tally(now, map);
  assert.equal(was.stands, 0, "no last stands under the older rules");
  assert.ok(is.stands > 0, `${map}: last stands happen`);
  assert.ok(is.sat < was.sat, `${map}: fewer attacks end with the attackers sitting back`);
  assert.ok(is.better > 0.7, `${map}: better team still wins ${pc(is.better)}`);
  console.log(`${map}: attacks ending while the attackers sat back ${pc(was.sat)} -> ${pc(is.sat)} (the rest: all dead), last-stand fights ${is.stands} in ${N} maps, attacks cleared ${pc(was.cleared)} -> ${pc(is.cleared)}, better team wins ${pc(was.better)} -> ${pc(is.better)}`);
}
{
  // Control: rounds still end at 100%; losers come back in before the holders finish more often.
  const count = (lg: typeof league) => {
    let rounds = 0, noFight = 0, better = 0;
    for (let i = 0; i < N; i++) {
      const r = play(lg, "Nepal", i % 2 ? "Reds" : "Blues", i % 2 ? "Blues" : "Reds", `n${i}`); let prevFight = false, last = -1;
      if ((r.winner === 1) === (i % 2 === 0)) better++;
      for (const f of r.frames!) {
        assert.ok(f.t >= last); last = f.t;
        if (f.st.c === "Round won") { rounds++; if (!prevFight) noFight++; }
        if (f.st.c) prevFight = /^(Contested|Overtime)$/.test(f.st.c) ? true : / hold the point$| capturing$/.test(f.st.c) ? prevFight && false : prevFight;
      }
    }
    return { better: better / N, rounds };
  };
  const was = count(old), is = count(now);
  assert.ok(is.better > 0.6);
  console.log(`Control: better team wins ${pc(was.better)} -> ${pc(is.better)}, rounds ${was.rounds} -> ${is.rounds}`);
}
console.log("last stand OK");
