// Tests the Discord posts: the match post's layout, the MVP, the ledger (nothing posted twice), the 4:20 PM standings and
// the webhook handling. Nothing here sends anything.
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { playMatch } from "./engine/match.js";
import { liveMatch } from "./live.js";
import { makeRng } from "./rng.js";
import { seasonFromGroups } from "./contenders.js";
import { announce, baseline, chunkEmbeds, emojiLineScore, emptyAnnounce, groupDayPost, matchEmbed, mvpOf, postTeam, queueResult, queueStandings,
  resultPost, standingsDue, topLine, type Embed, type ResultPost } from "./discord.js";

const PH = ["ID", "Name", "Role", "Club team", "Olympics team", "Max Elims", "Max Assists", "Max Deaths", "Max Damage", "Max Healing", "Max Mitigated", "Sub-role override"];
const players = [PH];
const slots = ["Damage 1", "Damage 2", "Tank 1", "Tank 2", "Support 1", "Support 2"];
for (const team of ["Team Liquid", "Swole Patrol"]) slots.forEach((s, i) => players.push([`${team}${i}`, `${team.slice(0, 2)}${i}`, s.split(" ")[0]!, "", team, "20", "8", "6", "12000", "3000", "3000", s]));
const league = parseLeague({
  players,
  weights: [["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"], ["Damage", "1.5", "1", "-1", "500", "5000", "5000"], ["Tank", "1", "1", "-2", "1500", "5000", "500"], ["Support", "1", "2", "-1", "2000", "500", "5000"]],
  heroMeta: [["Hero", "Sub-Role"]],
  maps: [["Map", "Mode", "Min speed", "Max speed", "Distance 1", "Distance 2", "Distance 3", "In match pool"],
    ["Nepal", "Control", "", "", "", "", "", "yes"], ["Ilios", "Control", "", "", "", "", "", "yes"], ["Oasis", "Control", "", "", "", "", "", "yes"],
    ["Hanamura", "Assault", "", "", "", "", "", "yes"], ["Midtown", "Hybrid", "1.5", "2", "113.45", "95.24", "", "yes"], ["Dorado", "Escort", "1.5", "2", "84.94", "96.25", "85.79", "yes"]],
  lineups: [["Team", "Slot", "Lineup"]],
});

const TL = postTeam({ id: "TL", name: "Team Liquid", emoji: "🐴", primary: "" }, "🟦");
const SWL = postTeam({ id: "SWL", name: "Swole Patrol", emoji: "💪", primary: "#AA2233" });
assert.equal(TL.colour, "#2F6FD6", "no Primary colour: the colour hint is used");
assert.equal(SWL.colour, "#AA2233");

const start = Date.UTC(2026, 11, 18, 19);
for (let i = 0; i < 60; i++) {
  const lm = liveMatch(`k${i}`, playMatch("Team Liquid", "Swole Patrol", league, makeRng(`discord|${i}`)), ["TL", "SWL"], league, start);
  const p = resultPost({ id: `AMER-A-1-${i}`, competition: "Contenders", region: "AMER", stage: "Group A", day: 1, match: lm, t1: TL, t2: SWL, weights: league.weights, sim: Date.UTC(2017, 5, 26, 15) });
  const winners = new Set(lm.m.flatMap((x) => (lm.w === 1 ? x.l1 : x.l2)));
  assert.ok(winners.has(p.mvp), "the MVP plays for the winning team");
  assert.equal(p.mvp, mvpOf(lm, league.weights));
  const e = matchEmbed(p, "https://example.org/idaho/", new Map([["TL", "abc"], ["SWL", "def"]]));
  const w = lm.w === 1 ? TL : SWL;
  assert.ok(e.title.startsWith("🐴 Team Liquid "), "team 1 first");
  assert.ok(e.title.endsWith(" Swole Patrol 💪"));
  assert.equal(e.thumbnail?.url, `https://example.org/idaho/logos/${w.id}.png?v=${w.id === "TL" ? "abc" : "def"}`, "the winner's logo");
  assert.equal(e.color, parseInt(w.colour!.slice(1), 16), "edged in the winner's colour");
  assert.equal(e.url, `https://example.org/idaho/schedule.html#${p.id}`, "each match links to itself (Discord folds embeds sharing a link)");
  assert.equal(e.author?.name, "Contenders · AMER · Group A · Day 1");
  assert.ok(e.description.includes(`⭐ **MVP:** ${w.emoji} ${p.mvp}`));
  assert.ok(!/on time bank|on progress|E,|mitigated|Group A:/.test(e.description), "no player stats, win context or group record");
  assert.equal(e.description.split("\n").filter((l) => /^\d️⃣ (Control|Assault|Hybrid|Escort) · /.test(l)).length, lm.m.length, "one line per map");
  assert.equal(e.footer?.text, "📅 Mon, June 26, 2017 · Full results on the Schedule page");
  if (i === 0) { // jersey numbers (commissioner, 2026-12-26): "⭐ MVP: 🐴 #13 Name" when the MVP has one
    const pj = resultPost({ id: "j", competition: "Contenders", region: "AMER", stage: "Group A", day: 1, match: lm, t1: TL, t2: SWL, weights: league.weights, jersey: (t, n) => (t === w.id && n === p.mvp ? 13 : undefined) });
    assert.equal(pj.mvpNum, 13);
    assert.ok(matchEmbed(pj).description.includes(`⭐ **MVP:** ${w.emoji} #13 ${p.mvp}`));
    assert.equal(p.mvpNum, undefined, "no number, no mvpNum");
  }
  const ls = emojiLineScore(p).split("\n");
  assert.equal(ls.length, 3);
  assert.ok(ls[lm.w]!.endsWith("✅") && ls[3 - lm.w]!.endsWith("❌"));
}

// Stage lines: only the Grand final gets the trophy.
const base = { id: "x", endMs: 0, competition: "Contenders", region: "Korea", stage: "Group A", day: 4, t1: TL, t2: SWL, maps: [], w: 1, mvp: "" } as ResultPost;
assert.equal(topLine({ ...base, stage: "Semifinal 2" }), "Contenders · Korea · Semifinal");
assert.equal(topLine({ ...base, stage: "Final", day: 6 }), "Contenders · Korea · 🏆 Grand final");
assert.ok(!topLine({ ...base, stage: "Group B" }).includes("🏆"));
// No logo on the site: no corner picture; no sim date: no date in the footer.
const bare = matchEmbed({ ...base, stage: "Group A", maps: [{ mode: "Control", map: "Ilios", w: 1, sc: [2, 1] }] });
assert.equal(bare.thumbnail, undefined);
assert.equal(bare.footer?.text, "Full results on the Schedule page");
assert.ok(bare.description.includes("1️⃣ Control · Ilios: **TL 2–1**"));

// 4:20 PM Eastern, winter and summer.
assert.equal(standingsDue("2026-12-18"), Date.UTC(2026, 11, 18, 21, 20));
assert.equal(standingsDue("2027-06-18"), Date.UTC(2027, 5, 18, 20, 20));

// The ledger: queued once, posted once, oldest first; a refused send leaves it waiting.
const mk = (id: string, endMs: number): ResultPost => ({ ...base, id, endMs, stage: "Group A", maps: [{ mode: "Control", map: "Ilios", w: 1, sc: [2, 0] }] });
let a = queueResult(emptyAnnounce(), [mk("b", 200), mk("a", 100), mk("later", 10_000)]);
a = queueResult(a, [mk("a", 100)]);
assert.deepEqual(a.pending.map((p) => p.id), ["a", "b", "later"]);
const sent: Embed[][] = [];
let run = await announce(a, async (e) => { sent.push(e); return 204; }, 5000);
assert.equal(run.sent, 2);
assert.deepEqual(Object.keys(run.file.posted).sort(), ["a", "b"]);
assert.deepEqual(run.file.pending.map((p) => p.id), ["later"], "a match not yet over waits");
assert.equal(queueResult(run.file, [mk("a", 100)]).pending.length, 1, "a posted match is never queued again");
run = await announce(a, async () => 500, 5000);
assert.equal(run.sent, 0); assert.equal(run.file.pending.length, 3); assert.equal(run.stop, false);
run = await announce(a, async () => 404, 5000);
assert.equal(run.stop, true, "a refused webhook stops the run");
assert.deepEqual(baseline(a, 0).pending, []);
assert.equal(Object.keys(baseline(a, 0).posted).length, 3);
assert.equal(chunkEmbeds(Array.from({ length: 23 }, () => ({ title: "t", description: "d", url: "u" }))).length, 3, "10 embeds a message");

// The 4:20 PM standings: only matches over by then count; group days only.
const ids = { KR: ["K1", "K2", "K3", "K4", "K5", "K6", "K7", "K8"], PAC: ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"], EMEA: ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"], AMER: ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8"] };
const groups = Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, { A: v.slice(0, 4), B: v.slice(4) }]));
const season = seasonFromGroups(groups, ["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"]);
const due = standingsDue("2026-12-18"), results = new Map<string, { wins1: number; wins2: number; endMs: number }>();
for (const m of season.matches.filter((x) => x.date === "2026-12-18")) results.set(m.id, { wins1: 3, wins2: 1, endMs: m.region === "AMER" && m.stage === "Group B" ? due + 60_000 : due - 60_000 });
const teams = new Map(Object.values(ids).flat().map((c) => [c, { name: `Team ${c}`, emoji: "⚪" }]));
const day = groupDayPost(season, results, "2026-12-18", teams, (k) => makeRng(`coin|${k}`))!;
assert.equal(day.dueMs, due); assert.equal(day.day, 1);
assert.equal(day.groups.length, 7, "AMER Group B was still playing at 4:20 PM, so it is left out");
assert.ok(day.groups.every((g) => g.rows.length === 4));
assert.equal(groupDayPost(season, results, "2026-12-21", teams, (k) => makeRng(`coin|${k}`)), null, "no standings post on semifinal days");
const q = queueStandings(queueStandings(emptyAnnounce(), day), day);
assert.equal(q.pendingDays.length, 1);
run = await announce(q, async () => 204, due - 1);
assert.equal(run.sent, 0, "not before 4:20 PM");
run = await announce(q, async () => 204, due);
assert.equal(run.sent, 1); assert.ok(run.file.posted[day.id]);

console.log("Discord posts: all checks passed");
