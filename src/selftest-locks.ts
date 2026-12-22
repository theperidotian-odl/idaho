// Tests locked results (src/locks.ts): once a match is locked, no sheet edit changes it; the file gives nothing away until the match ends.
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCK_LEAD, PAD, loadLocks, publishedMatch, saveLocks, seal, unseal } from "./locks.js";
import { scramble, unscramble, type LiveMatch } from "./live.js";
import { mvpOf } from "./discord.js";
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { EVENT_DATES, REGIONS, seasonFromGroups, publicContenders } from "./contenders.js";
import { finishedMatches, liveWindow, playSeason, revealedSeason } from "./official.js";
import { statsData } from "./stats.js";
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

const season = seasonFromGroups(groups, EVENT_DATES), dir = mkdtempSync(join(tmpdir(), "locks-"));
const byId = (ps: ReturnType<typeof playSeason>) => new Map(ps.map((p) => [p.match.id, p.live]));
const first = playSeason(season, league, "secret", names), was = byId(first);

// The semifinals' first morning, 8:20 AM Eastern: group matches over, two semifinals on.
const now = Date.UTC(2026, 11, 21, 13, 20);
saveLocks(was, "secret", now, dir);
const files = readdirSync(dir), over = first.filter((p) => p.live.e <= now), on = first.filter((p) => p.live.e > now && p.start - LOCK_LEAD <= now);
assert.ok(over.length === 48 && on.length >= 1, `${over.length} over, ${on.length} on`);
assert.deepEqual(files.filter((f) => f.endsWith(".json.gz")).sort(), over.map((p) => `${p.match.id}.json.gz`).sort());
assert.deepEqual(files.filter((f) => f.endsWith(".lock")).sort(), on.map((p) => `${p.match.id}.lock`).sort());
assert.equal(saveLocks(was, "secret", now, dir), 0, "a second run changes nothing");
// Ten minutes ahead, not eleven.
const m0 = first.at(-1)!.live, one = new Map([["x", m0]]), d2 = mkdtempSync(join(tmpdir(), "locks-"));
assert.equal(saveLocks(one, "secret", m0.s - LOCK_LEAD - 60_000, d2), 0); assert.equal(saveLocks(one, "secret", m0.s - LOCK_LEAD, d2), 1);
// When it ends, the encrypted file makes way for the readable one, with the same match in it.
assert.equal(saveLocks(one, "secret", m0.e, d2), 1);
assert.deepEqual(readdirSync(d2), ["x.json.gz"]);
assert.deepEqual(loadLocks("another key", d2).get("x"), JSON.parse(JSON.stringify(m0)), "a finished match needs no key");

// The encrypted file: always the same size, unreadable without the key, and not usable for another match.
const sealed = first.map((p) => seal(p.match.id, p.live, "secret"));
assert.deepEqual([...new Set(sealed.map((b) => b.length))], [PAD + 28]);
assert.throws(() => unseal(first[0]!.match.id, sealed[0]!, "other")); assert.throws(() => unseal(first[1]!.match.id, sealed[0]!, "secret"));

// Now edit everything the commissioner can edit: ratings, club teams, line-ups, hero meta, maps, role weights.
const shuffled = players.map((r, i) => (i ? r.map((c, j) => (j >= 5 && j <= 10 ? String(Number(c) * (1 + (i % 7))) : j === 3 ? players[1 + ((i + 11) % (players.length - 1))]![3]! : c)) : r));
const half = shuffled.map((r, i) => (i ? [...r.slice(0, 11), slots[(i - 1) % 6]!] : r));
const edited = { ...league, ...parseLeague({ players: half, heroMeta: [["Hero", "Sub-Role"], ["Mercy", "Support 1"]], lineups: [["Team", "Slot", "Lineup"]],
  weights: [["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"], ["Damage", "9", "1", "-1", "500", "5000", "5000"], ["Tank", "1", "9", "-2", "1500", "5000", "500"], ["Support", "1", "2", "-9", "2000", "500", "5000"]],
  maps: [["Map", "Mode", "Min speed", "Max speed", "Distance 1", "Distance 2", "Distance 3", "In match pool"], ["Lijiang", "Control", "", "", "", "", "", "yes"], ["Volskaya", "Assault", "", "", "", "", "", "yes"], ["Eichenwalde", "Hybrid", "1", "2", "90", "80", "", "yes"], ["Rialto", "Escort", "1", "2", "80", "90", "85", "yes"]] }) };
const redone = byId(playSeason(season, edited, "secret", names));
assert.ok(over.some((p) => redone.get(p.match.id)?.w !== p.live.w), "without the lock the edits change winners");
const locks = loadLocks("secret", dir), kept = playSeason(season, edited, "secret", names, () => {}, locks), after = byId(kept);
for (const p of [...over, ...on]) assert.deepEqual(after.get(p.match.id), JSON.parse(JSON.stringify(p.live)), `${p.match.id} changed`);
assert.ok(kept.filter((p) => !locks.has(p.match.id)).every((p) => p.live.m.every((x) => ["Lijiang", "Volskaya", "Eichenwalde", "Rialto"].includes(x.map))), "matches to come use the edited sheet");
// Everything built from them is the same too: schedule, standings and pairings; stats; match pages; the live page; the MVPs.
const coin = (k: string) => makeRng(`contenders|coin|${k}`), pub = (ps: typeof kept) => JSON.stringify(publicContenders(revealedSeason(season, ps, now), coin));
assert.equal(pub(kept), pub(first));
const st = (ps: typeof kept, l: typeof league) => JSON.stringify(statsData(l, "secret", [], now, ps.map((p) => p.live)));
assert.equal(st(kept, edited), st(first, league));
assert.equal(JSON.stringify([...finishedMatches(kept, now)]), JSON.stringify([...finishedMatches(first, now)]));
assert.equal(JSON.stringify(liveWindow(kept, now, now - 3 * 3600_000, now)), JSON.stringify(liveWindow(first, now, now - 3 * 3600_000, now)));
assert.equal(mvpOf(over[0]!.live, league.weights), mvpOf(after.get(over[0]!.match.id)!, league.weights));
// A team that can no longer field six still keeps its finished matches.
const nobody = playSeason(season, { ...edited, players: [] }, "secret", names, () => {}, locks);
assert.equal(nobody.length, locks.size);

// A new team code (same name) follows the team; a changed draw does not move a locked match.
const id = "KR-A-1-1", old = was.get(id)!, renamed = new Map([...names].map(([c, n]) => [c === old.t1.id ? "NEW" : c, n]));
const g2 = { ...groups, KR: { ...groups.KR!, A: groups.KR!.A.map((c) => (c === old.t1.id ? "NEW" : c)) } };
const r1 = playSeason(seasonFromGroups(g2, EVENT_DATES), league, "secret", renamed, () => {}, locks).find((p) => p.match.id === id)!;
assert.equal(r1.match.team1, "NEW"); assert.equal(r1.live.t1.id, "NEW"); assert.equal(r1.live.w, old.w);
const warns: string[] = [], g3 = { ...groups, KR: { A: [...groups.KR!.A].reverse(), B: groups.KR!.B } };
const r2 = playSeason(seasonFromGroups(g3, EVENT_DATES), league, "secret", names, (w) => warns.push(w), locks).find((p) => p.match.id === id)!;
assert.equal(r2.match.team1, old.t1.id); assert.ok(warns.length > 0 && !/\d–\d|wins/.test(warns.join()));

// A damaged file is reported, not fatal.
writeFileSync(join(dir, on[0]!.match.id + ".lock"), "junk");
const bad: string[] = []; assert.equal(loadLocks("secret", dir, (w) => bad.push(w)).size, locks.size - 1); assert.equal(bad.length, 1);

// Matches with no file yet are taken from the website: the match page first, then the live page.
const site = (pages: Record<string, LiveMatch[]>): typeof fetch => (async (u: unknown) => { const k = Object.keys(pages).find((p) => String(u).includes(p)); return k ? new Response(scramble({ matches: pages[k] })) : new Response("", { status: 404 }); }) as typeof fetch;
assert.deepEqual(await publishedMatch(id, "https://x/", unscramble, site({ [`matches/${id}.dat`]: [old] })), JSON.parse(JSON.stringify(old)));
assert.equal((await publishedMatch(id, "https://x/", unscramble, site({ "live.dat": [was.get("KR-A-1-2")!, old] })))?.k, `CON-${id}`);
assert.equal(await publishedMatch(id, "https://x/", unscramble, site({})), null);
rmSync(dir, { recursive: true }); rmSync(d2, { recursive: true }); assert.ok(!existsSync(dir));
console.log(`Locked results OK (${over.length} finished and ${on.length} running matches survived every sheet edit)`);
