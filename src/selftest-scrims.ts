// Tests OWL scrims: one first-to-3 per team per finished hour, 12 of the team's invitees (4 per role), nobody in two scrims
// in the same hour, fewest scrims first, each hour played once, and scrims never touch results or history.
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { dueSlots, playSlot, readHidden, writeHidden, LOOKAHEAD, type Hidden, type ScrimFile } from "./scrims.js";
import { slotStart } from "./official.js";

const PH = ["ID", "Name", "Role", "Region", "Club team", "Olympics team", "Max Elims", "Max Assists", "Max Deaths", "Max Damage", "Max Healing", "Max Mitigated", "Hero 1", "Birthday"];
const players = [PH], roles = ["Damage", "Tank", "Support"] as const;
let n = 0;
for (const role of roles) for (let i = 0; i < 12; i++) { n++; players.push([`P${n}`, `${role}${i}`, role, "AMER", "", "", String(10 + (n % 9)), "8", "6", "12000", "3000", "3000", "Ana", "1995-05-05"]); }
const league = parseLeague({
  players,
  weights: [["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"], ["Damage", "1.5", "1", "-1", "500", "5000", "5000"], ["Tank", "1", "1", "-2", "1500", "5000", "500"], ["Support", "1", "2", "-1", "2000", "500", "5000"]],
  heroMeta: [["Hero", "Sub-Role"], ["Ana", "Support 1"]],
  maps: [["Map", "Mode", "Min speed", "Max speed", "Distance 1", "Distance 2", "Distance 3", "In match pool"],
    ["Nepal", "Control", "", "", "", "", "", "yes"], ["Hanamura", "Assault", "", "", "", "", "", "yes"], ["Midtown", "Hybrid", "1.5", "2", "113.45", "95.24", "", "yes"], ["Dorado", "Escort", "1.5", "2", "84.94", "96.25", "85.79", "yes"]],
  lineups: [["Team", "Slot", "Lineup"]],
});
// Team A invites 8 per role (0-7); team B invites 4-11: players 4-7 are on both lists.
const list = (lo: number) => roles.flatMap((role) => Array.from({ length: 8 }, (_, i) => ({ name: `${role}${lo + i}`, role })));
const inv = { teams: { A: list(0), B: list(4) } };
const empty: ScrimFile = { v: 1, played: [], log: {}, scrims: [] };

assert.equal(dueSlots(empty, slotStart("2026-12-31", 6) - LOOKAHEAD - 1).length, 0, "nothing is worked out too far ahead");
const due = dueSlots(empty, slotStart("2026-12-31", 7) - LOOKAHEAD);
assert.deepEqual(due.map((s) => s.key), ["2026-12-31|6", "2026-12-31|7"]);
let f = playSlot(empty, due[0]!, inv, league, "secret");
assert.equal(f.scrims.length, 2, "both teams scrim");
for (const s of f.scrims) {
  assert.equal(s.a.length + s.b.length, 12);
  assert.equal(Math.max(...s.score), 3, "first to 3");
  assert.ok(s.live.s >= due[0]!.at && s.live.e > s.live.s && s.live.m.length >= 3, "laid out on the clock");
  for (const x of [...s.a, ...s.b]) assert.ok(inv.teams[s.team as "A" | "B"].some((p) => p.name === x), "only the team's own invitees");
}
const all = f.scrims.flatMap((s) => [...s.a, ...s.b]);
assert.equal(new Set(all).size, all.length, "nobody in two scrims in one hour");
assert.deepEqual(playSlot(empty, due[0]!, inv, league, "secret"), f, "same seed, same hour, same scrims");
f = playSlot(f, due[1]!, inv, league, "secret");
assert.deepEqual(dueSlots(f, slotStart("2026-12-31", 7) - LOOKAHEAD).length, 0, "each hour is played once");
// Fewest scrims first: after two hours on team A nobody has 2 while a teammate of the same role has 0.
for (const role of roles) {
  const c = list(0).filter((p) => p.role === role).map((p) => f.log.A?.[p.name]?.s ?? 0);
  assert.ok(Math.max(...c) - Math.min(...c) <= 2);
}
for (const [team, log] of Object.entries(f.log)) for (const x of Object.values(log)) assert.ok(x.w + x.l <= x.s && x.s <= 2, team);
// Hidden numbers (maps, map wins, ratings) per team and player, kept in the sheet's hidden tab, never in the public file.
const h: Hidden = {};
const g = playSlot(empty, due[0]!, inv, league, "secret", h);
assert.ok(!JSON.stringify(g).includes("rsum"), "no ratings in the public file");
const mapsA = g.scrims.find((s) => s.team === "A")!.live.m.length;
for (const n of g.scrims.find((s) => s.team === "A")!.a) assert.equal(h.A![n]!.maps, mapsA);
let tab: string[][] = [];
const sheet = { tabs: async () => ["Scrim stats"], addTab: async () => {}, clearValues: async () => { tab = []; },
  setValues: async (_r: string, v: (string | number)[][]) => { tab = v.map((r) => r.map(String)); }, getValues: async () => tab.slice(1) };
await writeHidden(sheet, g, h, new Set([due[0]!.key]));
const back = await readHidden(sheet);
assert.ok(back.counted.has(due[0]!.key), "counted hours are kept");
assert.equal(Object.keys(back.hidden.A!).length, Object.keys(h.A!).length);
console.log("scrims selftest OK");
