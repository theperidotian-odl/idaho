// OWL franchise scrims (commissioner 2026-12-29/30): every franchise with a trial list plays ONE internal first-to-3 match
// each hour, 6 AM to 1 PM Eastern starts, on the scrim days. Both sides come from the franchise's own invitees
// (data/owl/invites.json), shuffled at random; a player is never in two scrims in the same hour. Results stay out of the
// match feed, Stats, history and chemistry (commissioner 2026-12-30: no chemistry from scrims). Only data/owl/scrims.json
// keeps them: for each team, each player's scrims, wins and losses, and each scrim's score. A scrim shows once it is over
// (SHOW_AFTER past its hour).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fightMap, MODE_ORDER } from "./engine/match.js";
import { formsForDay } from "./engine/tick.js";
import type { League, Player, Role } from "./engine/types.js";
import { makeRng, type Rng } from "./rng.js";
import { rulesAt, slotStart } from "./official.js";

export const SCRIM_FILE = "data/owl/scrims.json";
export const INVITES_FILE = "data/owl/invites.json";
export const SCRIM_DAYS = ["2026-12-31", "2027-01-01", "2027-01-02"];
export const SCRIM_HOURS = [6, 7, 8, 9, 10, 11, 12, 13];
export const SHOW_AFTER = 45 * 60_000;

export interface ScrimLine { s: number; w: number; l: number }
export interface Scrim { team: string; at: number; a: string[]; b: string[]; score: [number, number]; maps: { map: string; mode: string; w: 0 | 1 | 2 }[] }
export interface ScrimFile { v: 1; played: string[]; log: Record<string, Record<string, ScrimLine>>; scrims: Scrim[] }
interface Invitee { name: string; role: Role }
interface InvitesFile { teams: Record<string, Invitee[]> }

export function loadScrims(path = SCRIM_FILE): ScrimFile {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as ScrimFile : { v: 1, played: [], log: {}, scrims: [] };
}
export function saveScrims(f: ScrimFile, path = SCRIM_FILE): void { writeFileSync(path, JSON.stringify(f, null, 1) + "\n"); }

function shuffle<T>(xs: T[], rng: Rng): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

/** Hour slots (start times) that are over enough to show and not played yet. */
export function dueSlots(f: ScrimFile, now: number): { key: string; day: string; at: number }[] {
  const done = new Set(f.played);
  return SCRIM_DAYS.flatMap((day) => SCRIM_HOURS.map((h) => ({ key: `${day}|${h}`, day, at: slotStart(day, h) })))
    .filter((s) => !done.has(s.key) && s.at + SHOW_AFTER <= now);
}

/** Plays one hour: every team in a random order picks 4 tanks, 4 damage and 4 supports from its invitees who are free this
 *  hour, fewest scrims with that team first (ties at random), then splits them into two random sides. */
export function playSlot(f: ScrimFile, slot: { key: string; day: string; at: number }, inv: InvitesFile, league: League, secret: string): ScrimFile {
  const rng = makeRng(`${secret}|scrims|${slot.key}`);
  const byName = new Map(league.players.map((p) => [p.name, p]));
  const lg: League = { ...league, ...rulesAt(slot.at), noSigBonus: true };
  const maps = league.maps.filter((m) => m.inPool && MODE_ORDER.includes(m.mode));
  const forms = formsForDay(secret, slot.day, makeRng);
  const busy = new Set<string>();
  const out: ScrimFile = { ...f, played: [...f.played, slot.key], log: { ...f.log }, scrims: [...f.scrims] };
  for (const team of shuffle(Object.keys(inv.teams).sort(), rng)) {
    const log = (out.log[team] = { ...(out.log[team] ?? {}) });
    const pick = (r: Role): Player[] => {
      const free = shuffle(inv.teams[team]!.filter((x) => x.role === r && !busy.has(x.name) && byName.has(x.name)), rng);
      free.sort((a, b) => (log[a.name]?.s ?? 0) - (log[b.name]?.s ?? 0));
      return free.slice(0, 4).map((x) => byName.get(x.name)!);
    };
    const t = pick("Tank"), d = pick("Damage"), s = pick("Support");
    if (t.length < 4 || d.length < 4 || s.length < 4) continue;
    const [T, D, S] = [shuffle(t, rng), shuffle(d, rng), shuffle(s, rng)];
    const A = [D[0]!, D[1]!, T[0]!, T[1]!, S[0]!, S[1]!], B = [D[2]!, D[3]!, T[2]!, T[3]!, S[2]!, S[3]!];
    for (const p of [...A, ...B]) busy.add(p.name);
    const score: [number, number] = [0, 0], played: Scrim["maps"] = [];
    for (let n = 0; n < 7 && score[0] < 3 && score[1] < 3; n++) {
      const map = maps[Math.floor(rng() * maps.length)]!;
      const r = fightMap(map.mode, map, "Side A", "Side B", A, B, lg, makeRng(`${secret}|scrims|${slot.key}|${team}|${n}`), forms);
      if (r.winner) score[r.winner - 1]! += 1;
      played.push({ map: map.name, mode: map.mode, w: r.winner });
    }
    const winner = score[0] === score[1] ? 0 : score[0] > score[1] ? 1 : 2;
    for (const [side, ps] of [[1, A], [2, B]] as const) for (const p of ps) {
      const x = { ...(log[p.name] ?? { s: 0, w: 0, l: 0 }) };
      x.s += 1; if (winner === side) x.w += 1; else if (winner) x.l += 1;
      log[p.name] = x;
    }
    out.scrims.push({ team, at: slot.at, a: A.map((p) => p.name), b: B.map((p) => p.name), score, maps: played });
  }
  return out;
}

/** The job's step: plays every due hour with the trial lists as they stand. Returns true when the file changed. */
export function runScrims(league: League, secret: string, now: number): boolean {
  if (!existsSync(INVITES_FILE)) return false;
  let f = loadScrims();
  const due = dueSlots(f, now);
  if (!due.length) return false;
  const inv = JSON.parse(readFileSync(INVITES_FILE, "utf8")) as InvitesFile;
  for (const s of due) f = playSlot(f, s, inv, league, secret);
  saveScrims(f);
  console.log(`Scrims: played ${due.map((s) => s.key).join(", ")}.`);
  return true;
}
