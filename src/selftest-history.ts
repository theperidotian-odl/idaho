// Tests the match history (src/history.ts): only finished matches, never changed once saved, and right for players and pairs.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addToHistory, historyKey, loadHistory, playedFor, playerId, saveHistory, teammates, teamSpells, type History, type SheetPlayer } from "./history.js";
import type { LiveMatch } from "./live.js";

const team = (n: string, p: string) => ({ t: { id: n.slice(0, 3).toUpperCase(), n }, six: [1, 2, 3, 4, 5, 6].map((i) => `${p}${i}`) });
const A = team("Alpha", "a"), B = team("Beta", "b");
/** A match from map winners; `subs` gives another line-up for team 1 on a map. */
const match = (k: string, s: number, x: typeof A, y: typeof A, ws: (0 | 1 | 2)[], subs: Record<number, string[]> = {}): LiveMatch => ({
  k, t1: x.t, t2: y.t, s, e: s + 3600_000, label: "Test", w: ws.filter((w) => w === 1).length > ws.filter((w) => w === 2).length ? 1 : 2,
  m: ws.map((w, i) => ({ n: i + 1, mode: "Control", map: "Nepal", tb: false, l1: subs[i] ?? x.six, l2: y.six, s, e: s, w, sc: [0, 0], ev: [] })),
});
const sheet: SheetPlayer[] = [...A.six, ...B.six].map((n) => ({ id: `P-${n}`, name: n, clubTeam: n[0] === "a" ? "Alpha" : "Beta" }));
const empty: History = { v: 1, matches: [] }, T = Date.UTC(2026, 11, 18, 13), DAY = 86400_000;

// A match counts once it has ended, once, whatever happens to the sheet afterwards.
const one = match("CON-KR-F", T, A, B, [1, 0, 2, 1, 1], { 1: ["sub", ...A.six.slice(1)] });
assert.equal(addToHistory(empty, [one], sheet, one.e - 1).matches.length, 0, "an unfinished match is left out");
let h = addToHistory(empty, [one], sheet, one.e);
assert.equal(h.matches.length, 1);
assert.equal(addToHistory(h, [{ ...one, w: 2, label: "Renamed" }], [], one.e), h, "a saved match is never changed or added twice");

// The substitute has one map; a1 sat that map out. The substitute is not on the sheet, so has no ID.
const spell = (n: string, t = "Alpha") => teamSpells(h).find((e) => e.player.name === n && e.team === t)!;
const pair = (x: string, y: string) => teammates(h).find((e) => [e.a.name, e.b.name].sort().join() === [x, y].sort().join());
assert.deepEqual([spell("a1").maps, spell("a1").mapsWon, spell("a1").mapsLost, spell("a1").mapsDrawn], [4, 3, 1, 0]);
assert.deepEqual([spell("sub").maps, spell("sub").mapsDrawn, spell("sub").won, spell("sub").player.id], [1, 1, 1, ""]);
assert.deepEqual([spell("b1", "Beta").won, spell("b1", "Beta").lost, spell("b1", "Beta").mapsWon], [0, 1, 1]);
assert.equal(pair("a1", "sub"), undefined, "the same match but no shared map");
assert.equal(pair("a1", "b1"), undefined, "opponents are not teammates");
assert.deepEqual([pair("a1", "a2")!.maps, pair("a2", "a3")!.maps, pair("a2", "sub")!.maps], [4, 5, 1]);

// Next season reuses the match id. a1 has moved to Beta and a2 has a new name, but is the same player on the sheet.
const A2 = { t: A.t, six: ["new2", ...A.six.slice(2), "b6"] }, B2 = { t: B.t, six: ["a1", ...B.six.slice(0, 5)] };
const later = match("CON-KR-F", T + 90 * DAY, A2, B2, [2, 2, 2]);
assert.notEqual(historyKey(one), historyKey(later));
h = addToHistory(h, [later], sheet.map((p) => (p.name === "a2" ? { ...p, name: "new2" } : p)), later.e);
assert.deepEqual(teamSpells(h).filter((e) => e.player.name === "a1").map((e) => [e.team, e.matches]), [["Alpha", 1], ["Beta", 1]]);
assert.equal(spell("a2"), undefined); assert.equal(spell("new2").matches, 2); assert.equal(pair("new2", "a3")!.matches, 2);
assert.deepEqual([pair("new2", "a3")!.won, pair("new2", "a3")!.lost, pair("a1", "b1")!.won], [1, 1, 1]);

// The Players page: a1's teams, newest first, one line per competition.
const a1 = playedFor(h).get("P-a1")!;
assert.deepEqual(a1.map((e) => [e.competition, e.team, e.won, e.lost, e.mapsWon]), [["Test", "Beta", 1, 0, 3], ["Test", "Alpha", 1, 0, 3]]);
assert.ok(!playedFor(h).has(""), "a player without an ID is not mixed up with another");

// Two players with one name: the club team decides; if it can't, no ID is guessed.
const twins = [{ id: "1", name: "x", clubTeam: "Alpha" }, { id: "2", name: "x", clubTeam: "Beta" }];
assert.deepEqual([playerId("x", "Beta", twins), playerId("x", "Gamma", twins), playerId("y", "Beta", twins)], ["2", "", ""]);

// Saved and read back unchanged; a damaged file stops the job instead of being replaced by an empty list.
const dir = mkdtempSync(join(tmpdir(), "history-")), f = join(dir, "h.json");
assert.deepEqual(loadHistory(f), empty);
saveHistory(h, f); assert.deepEqual(loadHistory(f), h);
writeFileSync(f, "junk"); assert.throws(() => loadHistory(f));
rmSync(dir, { recursive: true });
console.log("Match history OK");
