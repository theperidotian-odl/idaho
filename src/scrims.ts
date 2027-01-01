// OWL franchise scrims (commissioner 2026-12-29/30): every franchise with a trial list plays ONE internal first-to-3 match
// each hour, 6 AM to 1 PM Eastern starts, on the scrim days. Both sides come from the franchise's own invitees
// (data/owl/invites.json), shuffled at random; a player is never in two scrims in the same hour. They play live on the Live
// Games page, in their own section (commissioner 2026-12-31), and stay out of the match feed, Stats, history and chemistry
// (commissioner 2026-12-30: no chemistry from scrims). data/owl/scrims.dat keeps them, scrambled.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fightMap, pickMaps, type MapResult } from "./engine/match.js";
import { pickHeroes } from "./engine/heroes.js";
import { liveMatch, scramble, unscramble, type LiveMatch } from "./live.js";
import { formSlot, formsForDay } from "./engine/tick.js";
import { SUB_ROLES, type League, type MapInfo, type Player, type Role } from "./engine/types.js";
import { makeRng, type Rng } from "./rng.js";
import { rulesAt, slotStart } from "./official.js";
import { Rating } from "./rating.js";
import type { SheetsApi } from "./sheet/api.js";

export const SCRIM_FILE = "data/owl/scrims.dat";
export const INVITES_FILE = "data/owl/invites.json";
export const SCRIM_DAYS = ["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]; // 1/3 added by the commissioner, 1/1
export const SCRIM_HOURS = [6, 7, 8, 9, 10, 11, 12, 13];
/** Scrims play live on the Live Games page (commissioner 2026-12-31), so each hour is worked out ahead of its start, like
 *  official matches. The file is scrambled: it holds results the page has not shown yet. */
export const LOOKAHEAD = 3 * 3600_000;
/** A franchise's next scrim waits this long if its last one runs past the hour. */
const GAP = 60_000;

export interface ScrimLine { s: number; w: number; l: number }
export interface Scrim { team: string; at: number; a: string[]; b: string[]; score: [number, number]; live: LiveMatch }
/** Hidden, for asking prices, cuts and signings (commissioner 2026-12-30): each player's maps and map ratings, per team.
 *  Never in the public file: it goes to the Command Center's hidden "Scrim stats" tab (writeHidden). */
export interface HiddenLine { id: string; role: string; maps: number; mw: number; ml: number; rsum: number }
export type Hidden = Record<string, Record<string, HiddenLine>>;
export interface ScrimFile { v: 1; played: string[]; log: Record<string, Record<string, ScrimLine>>; scrims: Scrim[] }
interface Invitee { name: string; role: Role }
interface InvitesFile { teams: Record<string, Invitee[]> }

export function loadScrims(path = SCRIM_FILE): ScrimFile {
  return existsSync(path) ? unscramble(readFileSync(path, "utf8")) as ScrimFile : { v: 1, played: [], log: {}, scrims: [] };
}
export function saveScrims(f: ScrimFile, path = SCRIM_FILE): void { writeFileSync(path, scramble(f) + "\n"); }

function shuffle<T>(xs: T[], rng: Rng): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

/** Hour slots (start times) that are near enough to work out and not played yet. */
export function dueSlots(f: ScrimFile, now: number): { key: string; day: string; at: number }[] {
  const done = new Set(f.played);
  return SCRIM_DAYS.flatMap((day) => SCRIM_HOURS.map((h) => ({ key: `${day}|${h}`, day, at: slotStart(day, h) })))
    .filter((s) => !done.has(s.key) && s.at - LOOKAHEAD <= now);
}

/** Plays one hour: every team in a random order picks 4 tanks, 4 damage and 4 supports from its invitees who are free this
 *  hour, fewest scrims with that team first (ties at random), then splits them into two random sides. */
export function playSlot(f: ScrimFile, slot: { key: string; day: string; at: number }, inv: InvitesFile, league: League, secret: string, hidden: Hidden = {}): ScrimFile {
  const rng = makeRng(`${secret}|scrims|${slot.key}`);
  const byName = new Map(league.players.map((p) => [p.name, p]));
  const lg: League = { ...league, ...rulesAt(slot.at), noSigBonus: true };
  const forms = formsForDay(secret, formSlot(slot.at), makeRng);
  const out: ScrimFile = { ...f, played: [...f.played, slot.key], log: { ...f.log }, scrims: [...f.scrims] };
  // Who plays for whom this hour. A player on several lists can only scrim once an hour, so up to 20 random team orders are
  // tried and the one that lets the most teams play is kept. Each team takes the players it has scrimmed least first, then
  // the ones on the fewest other lists (so a player only one team invited isn't left out), ties at random.
  const lists = new Map<string, number>();
  for (const l of Object.values(inv.teams)) for (const x of l) lists.set(x.name, (lists.get(x.name) ?? 0) + 1);
  let plan: { team: string; t: Player[]; d: Player[]; s: Player[] }[] = [];
  const short = new Set<string>(); // teams left without a scrim by an earlier try
  for (let attempt = 0; attempt < 500; attempt++) {
    const busy = new Set<string>(), got: typeof plan = [];
    // Every team scrims every hour (commissioner 2026-12-31): after 20 random orders, the teams that missed out pick first.
    let order = shuffle(Object.keys(inv.teams).sort(), rng);
    if (attempt >= 20) order = [...order.filter((t) => short.has(t)), ...order.filter((t) => !short.has(t))];
    for (const team of order) {
      const log = out.log[team] ?? {};
      const pick = (r: Role): Player[] => {
        const free = shuffle(inv.teams[team]!.filter((x) => x.role === r && !busy.has(x.name) && byName.has(x.name)), rng);
        free.sort((a, b) => ((log[a.name]?.s ?? 0) - (log[b.name]?.s ?? 0)) || ((lists.get(a.name) ?? 0) - (lists.get(b.name) ?? 0)));
        return free.slice(0, 4).map((x) => byName.get(x.name)!);
      };
      const t = pick("Tank"), d = pick("Damage"), s = pick("Support");
      if (t.length < 4 || d.length < 4 || s.length < 4) { short.add(team); continue; }
      for (const p of [...t, ...d, ...s]) busy.add(p.name);
      got.push({ team, t, d, s });
    }
    if (got.length > plan.length) plan = got;
    if (plan.length === Object.keys(inv.teams).length) break;
  }
  for (const { team, t, d, s } of plan.sort((a, b) => a.team.localeCompare(b.team))) {
    const log = (out.log[team] = { ...(out.log[team] ?? {}) });
    const [T, D, S] = [shuffle(t, rng), shuffle(d, rng), shuffle(s, rng)];
    const A = [D[0]!, D[1]!, T[0]!, T[1]!, S[0]!, S[1]!], B = [D[2]!, D[3]!, T[2]!, T[3]!, S[2]!, S[3]!];
    // Played like a league match: the usual map order, first to 3, a Control tiebreak if level.
    const { maps, tiebreak } = pickMaps(lg, makeRng(`${secret}|scrims|${slot.key}|${team}|maps`));
    const score: [number, number] = [0, 0], played: MapResult[] = [], h = (hidden[team] ??= {});
    const play = (map: MapInfo, isTiebreak: boolean) => {
      const n = played.length + 1, seed = `${secret}|scrims|${slot.key}|${team}|${n}`, hr = makeRng(`${seed}|heroes`);
      const base = { n, mode: map.mode, map: map.name, tiebreak: isTiebreak, lineup1: A.map((p) => p.name), lineup2: B.map((p) => p.name), strength1: 0, strength2: 0, p2: 0.5,
        heroes1: pickHeroes(A, SUB_ROLES, lg.heroMeta, hr, true), heroes2: pickHeroes(B, SUB_ROLES, lg.heroMeta, hr, true) };
      const r: MapResult = { ...base, ...fightMap(map.mode, map, "Side A", "Side B", A, B, lg, makeRng(seed), forms) };
      if (r.winner) score[r.winner - 1]! += 1;
      const min = (r.dur ?? 600) / 60;
      [A, B].forEach((ps, s) => ps.forEach((p, i) => {
        const l = r.simStats?.[s]?.[i]?.line, res = r.winner === 0 ? 0 : r.winner === s + 1 ? 1 : -1;
        const x = (h[p.name] ??= { id: p.id, role: p.role, maps: 0, mw: 0, ml: 0, rsum: 0 });
        x.maps += 1; if (res > 0) x.mw += 1; else if (res < 0) x.ml += 1;
        if (l) x.rsum += Rating.rate(p.role, [l.elims, l.assists, l.deaths, l.damage, l.healing, l.mitigated], min, res, "Contenders Season 0");
      }));
      played.push(r);
    };
    const need = lg.firstTo ?? 3;
    for (let i = 0; i < maps.length && score[0] < need && score[1] < need; i++) play(maps[i]!, false);
    while (score[0] === score[1]) play(tiebreak, true);
    const last = out.scrims.filter((x) => x.team === team).reduce((a, x) => Math.max(a, x.live.e + GAP), 0);
    const start = Math.max(slot.at, last);
    const winner = score[0] > score[1] ? 1 : 2;
    const live: LiveMatch = liveMatch(`SCR-${team}-${slot.key}`, { team1: "Side A", team2: "Side B", maps: played, wins1: score[0], wins2: score[1], winner }, [`${team}-A`, `${team}-B`], lg, start, "Scrim");
    for (const [side, ps] of [[1, A], [2, B]] as const) for (const p of ps) {
      const x = { ...(log[p.name] ?? { s: 0, w: 0, l: 0 }) };
      x.s += 1; if (winner === side) x.w += 1; else x.l += 1;
      log[p.name] = x;
    }
    out.scrims.push({ team, at: slot.at, a: A.map((p) => p.name), b: B.map((p) => p.name), score, live });
  }
  return out;
}

export const HIDDEN_TAB = "Scrim stats";
const HEAD = ["Team", "ID", "Name", "Role", "Scrims", "Scrim W", "Scrim L", "Maps", "Map W", "Map L", "Avg map rating", "Rating sum", "", "Hours counted"];

/** Reads the hidden tab: the totals so far and the hours already in them. */
export async function readHidden(sheet: SheetsApi): Promise<{ hidden: Hidden; counted: Set<string> }> {
  if (!(await sheet.tabs()).includes(HIDDEN_TAB)) await sheet.addTab(HIDDEN_TAB, true, HEAD.length);
  const rows = await sheet.getValues(`${HIDDEN_TAB}!A2:N2000`);
  const hidden: Hidden = {}, counted = new Set<string>();
  for (const r of rows) {
    if (r[13]) counted.add(r[13]);
    if (!r[0] || !r[2]) continue;
    (hidden[r[0]] ??= {})[r[2]] = { id: r[1] ?? "", role: r[3] ?? "", maps: +(r[7] ?? 0), mw: +(r[8] ?? 0), ml: +(r[9] ?? 0), rsum: +(r[11] ?? 0) };
  }
  return { hidden, counted };
}
/** Writes the hidden tab again: one row per team and player, with the public scrim counts beside the hidden map numbers. */
export async function writeHidden(sheet: SheetsApi, f: ScrimFile, hidden: Hidden, counted: Set<string>): Promise<void> {
  const rows: (string | number)[][] = [];
  for (const team of Object.keys(hidden).sort()) for (const [name, x] of Object.entries(hidden[team]!).sort()) {
    const s = f.log[team]?.[name] ?? { s: 0, w: 0, l: 0 };
    rows.push([team, x.id, name, x.role, s.s, s.w, s.l, x.maps, x.mw, x.ml, x.maps ? Math.round((x.rsum / x.maps) * 100) / 100 : "", Math.round(x.rsum * 100) / 100, "", ""]);
  }
  const keys = [...counted];
  for (let i = 0; i < keys.length; i++) { while (rows.length <= i) rows.push(Array(HEAD.length).fill("")); rows[i]![13] = keys[i]!; }
  await sheet.clearValues(`${HIDDEN_TAB}!A1:N2000`);
  await sheet.setValues(`${HIDDEN_TAB}!A1`, [HEAD, ...rows]);
}

/** The job's step: plays every due hour with the trial lists as they stand, adds the hidden numbers to the Command Center's
 *  "Scrim stats" tab first (an hour already counted there is not added twice), then saves the public file. Returns true when
 *  the public file changed. */
export async function runScrims(league: League, secret: string, now: number, sheet: SheetsApi): Promise<boolean> {
  if (!existsSync(INVITES_FILE)) return false;
  let f = loadScrims();
  const due = dueSlots(f, now);
  if (!due.length) return false;
  const inv = JSON.parse(readFileSync(INVITES_FILE, "utf8")) as InvitesFile;
  let { hidden, counted } = await readHidden(sheet);
  if (!f.played.length) { hidden = {}; counted = new Set(); } // no scrims saved yet (or worked out again): the tab starts over
  for (const s of due) {
    const h: Hidden = counted.has(s.key) ? {} : hidden;
    f = playSlot(f, s, inv, league, secret, h);
    counted.add(s.key);
  }
  await writeHidden(sheet, f, hidden, counted);
  saveScrims(f);
  console.log(`Scrims: played ${due.map((s) => s.key).join(", ")}.`);
  return true;
}
