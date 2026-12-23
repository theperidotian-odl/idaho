// Tests the official Contenders matches: every slot is played at its Eastern time, playoff teams follow the group results,
// the live window never shows a playoff pairing early, and only finished matches are revealed or counted in the stats.
import assert from "node:assert/strict";
import { parseLeague } from "./engine/data.js";
import { EVENT_DATES, REGIONS, seasonFromGroups, publicContenders } from "./contenders.js";
import { CLOSE_SPAWN_FROM, finishedMatches, liveWindow, playSeason, revealedSeason, rulesAt, slotStart, SWAP_GAP } from "./official.js";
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

// 8 AM Eastern on 12/18 is 13:00 UTC.
assert.equal(slotStart("2026-12-18", 8), Date.UTC(2026, 11, 18, 13));
const season = seasonFromGroups(groups, EVENT_DATES);
const warns: string[] = [];
const played = playSeason(season, league, "secret", names, (w) => warns.push(w));
assert.deepEqual(warns, []);
assert.equal(played.length, 48 + 12, "every group, semifinal and final match is played");
for (const p of played) assert.equal(p.live.s, slotStart(p.match.date, p.match.hour));
// Same seed, same season.
const again = playSeason(season, league, "secret", names);
assert.deepEqual(again.map((p) => p.match.result), played.map((p) => p.match.result));

// Day 1, 10 AM Eastern: Korea's two group hours are under way or done; nothing from the semifinals is on the live page.
const now = Date.UTC(2026, 11, 18, 15);
const win = liveWindow(played, now, now - 3 * 3600_000, now + 24 * 3600_000);
assert.ok(win.some((m) => m.label === "Contenders Season 0 · Korea · Group A"));
assert.ok(win.every((m) => !/Semifinal|Final/.test(m.label)));
// Day 3 evening (all groups done): the semifinals on day 4 appear.
const late = Date.UTC(2026, 11, 21, 2);
assert.ok(liveWindow(played, late, late - 3 * 3600_000, late + 24 * 3600_000).some((m) => /Semifinal/.test(m.label)));

// Only matches that have ended are revealed on the schedule.
const shown = revealedSeason(season, played, now).matches.filter((m) => m.result);
const ended = played.filter((p) => p.live.e <= now);
assert.equal(shown.length, ended.length);
assert.ok(shown.length >= 0 && shown.length <= 4);
// Match pages (the schedule's 🎥): exactly the revealed matches, by schedule id, never one still being played.
const pages = finishedMatches(played, now);
assert.deepEqual([...pages.keys()].sort(), shown.map((m) => m.id).sort());
assert.ok([...pages.values()].every((m) => m.e <= now));
const pub = publicContenders(revealedSeason(season, played, Date.UTC(2026, 11, 24)), (k) => makeRng(`contenders|coin|${k}`));
assert.ok(pub.matches.every((m) => m.team1 && m.team2 && m.result), "the whole season fills in once it is over");
assert.equal(pub.name, "Contenders Season 0"); assert.equal(pub.dates.length, EVENT_DATES.length, "the schedule page needs the match dates");
// The revealed playoff pairings match the ones the season was played with.
for (const p of played) { const m = pub.matches.find((x) => x.id === p.match.id)!; assert.equal(m.team1, p.match.team1); assert.equal(m.team2, p.match.team2); }

// The shorter wait between attacks (from SWAP_FROM) only moves the clock: played with the old wait, every result, map score and
// fight is the same. (The silent frames that fill a capture ring come on even seconds, so those may shift by one.)
{
  const { playMatch } = await import("./engine/match.js");
  const lg = { ...league, competition: "Contenders", lastPointPace: 0.6, timeBank: true };
  let shorter = 0;
  for (let i = 0; i < 40; i++) {
    const a = playMatch("Team KR0", "Team KR1", lg, makeRng(`swap${i}`)), b = playMatch("Team KR0", "Team KR1", { ...lg, swapGap: SWAP_GAP }, makeRng(`swap${i}`));
    const bare = (r: typeof a) => r.maps.map((m) => ({ ...m, dur: 0, frames: m.frames!.filter((f) => f.x || f.s).map((f) => [f.x, f.st.p, f.st.r, f.s]) }));
    assert.deepEqual(bare(b), bare(a), "same play-by-play");
    a.maps.forEach((m, k) => {
      const gaps = m.frames!.filter((f) => f.st.c === "Attackers move out").length - 1;
      assert.equal(m.dur! - b.maps[k]!.dur!, m.mode === "Control" ? 0 : gaps * (60 - SWAP_GAP)); if (gaps > 1) shorter++;
    });
  }
  assert.ok(shorter > 0, "time bank rounds were covered too");
}

// Point B's closer defender spawn waits for the next competition: no Contenders Season 0 match gets it.
assert.ok(played.every((p) => !rulesAt(p.start).closeSpawn), "Season 0 keeps the old point B");
assert.deepEqual(rulesAt(CLOSE_SPAWN_FROM), { lastPointPace: 0.6, timeBank: true, swapGap: 30, closeSpawn: true, stand: true });

// Stats: official matches that started before the live window, finished.
const st = statsData(league, "secret", [], Date.UTC(2026, 11, 18, 20), played.map((p) => p.live));
const counted = played.filter((p) => p.live.s < Date.UTC(2026, 11, 18, 17)).length;
assert.equal(st.label, "Official");
assert.ok(counted >= 4 && st.players.length === counted * 12, `${st.players.length} player lines for ${counted} matches`);
console.log(`Official matches OK (${played.length} played, ${counted} in stats at 3 PM ET on day 1)`);
