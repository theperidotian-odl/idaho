// Who has played with whom (commissioner, 2026-12-23): a permanent record of every official match, kept for player chemistry.
// Players who play and win together should want to stay together in free agency; players who lose together should not.
//
// data/history.json holds one entry per finished official match: the teams, the result, and the six players each team had on
// every map. Entries are only ever added, so later signings, renames in the sheet or a new season never change the past.
// Everything else (a player's teams, the record of each pair of teammates) is worked out from it, so new questions can be
// asked of old matches. It holds only what the match pages already show: never a rating, an attribute or an unfinished match.
//
// The match job (src/jobcli.ts) adds matches as they end; exhibitions never reach it.
// Run: npm run history -- <folder>   writes player-teams.csv and teammates.csv there.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { LiveMatch } from "./live.js";

export const HISTORY_FILE = "data/history.json";

/** `id`: the Players tab ID ("" if the name could not be matched to one player), so a player who changes name stays one player. */
/** `role`: Tank, Damage or Support, saved from 12/27 on (older matches take it from their frozen rosters). */
export interface HistoryPlayer { id: string; name: string; role?: string }
export interface HistoryTeam { id: string; name: string; players: HistoryPlayer[] }
/** `w`: 1 or 2 = the team that won, 0 = drawn (maps only). `l1`, `l2`: who played the map, as positions in the teams' players. */
export interface HistoryMap { w: 0 | 1 | 2; l1: number[]; l2: number[] }
export interface HistoryMatch { key: string; label: string; start: number; end: number; teams: [HistoryTeam, HistoryTeam]; w: 1 | 2; maps: HistoryMap[] }
export interface History { v: 1; matches: HistoryMatch[] }

/** Match ids repeat every season (KR-F), so the start time is part of the key. A locked match never changes its start. */
export const historyKey = (m: LiveMatch) => `${m.k}@${new Date(m.s).toISOString().slice(0, 16)}Z`;

export type SheetPlayer = { id: string; name: string; clubTeam: string; role?: string };

/** The Players tab ID of someone who played for `team`: by name, and by club team too when two players share a name. */
export function playerId(name: string, team: string, players: SheetPlayer[]): string {
  const same = players.filter((p) => p.name === name), here = same.filter((p) => p.clubTeam === team);
  return (same.length === 1 ? same[0] : here.length === 1 ? here[0] : undefined)?.id ?? "";
}

export function historyMatch(m: LiveMatch, players: SheetPlayer[]): HistoryMatch {
  const side = (t: LiveMatch["t1"], l: "l1" | "l2"): HistoryTeam =>
    ({ id: t.id, name: t.n, players: [...new Set(m.m.flatMap((x) => x[l]))].map((name) => {
      const id = playerId(name, t.n, players), role = players.find((p) => p.id === id)?.role;
      return role ? { id, name, role } : { id, name };
    }) });
  const teams: [HistoryTeam, HistoryTeam] = [side(m.t1, "l1"), side(m.t2, "l2")];
  const at = (t: HistoryTeam, names: string[]) => names.map((n) => t.players.findIndex((p) => p.name === n));
  return { key: historyKey(m), label: m.label, start: m.s, end: m.e, teams, w: m.w, maps: m.m.map((x) => ({ w: x.w, l1: at(teams[0], x.l1), l2: at(teams[1], x.l2) })) };
}

/** Adds the matches that have ended by `now` and are not recorded yet. An entry that exists is never changed. */
export function addToHistory(h: History, matches: LiveMatch[], players: SheetPlayer[], now: number): History {
  const have = new Set(h.matches.map((m) => m.key));
  const fresh = matches.filter((m) => m.e <= now && !have.has(historyKey(m))).map((m) => historyMatch(m, players));
  return fresh.length ? { v: 1, matches: [...h.matches, ...fresh].sort((a, b) => a.start - b.start || (a.key < b.key ? -1 : 1)) } : h;
}

/** An unreadable file throws: starting over from an empty list would lose the seasons that are no longer in data/results. */
export function loadHistory(file = HISTORY_FILE): History {
  if (!existsSync(file)) return { v: 1, matches: [] };
  const h = JSON.parse(readFileSync(file, "utf8")) as History;
  if (h.v !== 1 || !Array.isArray(h.matches)) throw new Error(`${file} is not a match history.`);
  return h;
}

export function saveHistory(h: History, file = HISTORY_FILE): void {
  mkdirSync(dirname(file), { recursive: true });
  // One match per line, so a new match is a one-line change.
  writeFileSync(`${file}.tmp`, `{"v":1,"matches":[\n${h.matches.map((m) => JSON.stringify(m)).join(",\n")}\n]}\n`);
  renameSync(`${file}.tmp`, file);
}

export interface Tally { matches: number; won: number; lost: number; maps: number; mapsWon: number; mapsLost: number; mapsDrawn: number; first: number; last: number }
export interface TeamSpell extends Tally { player: HistoryPlayer; team: string }
/** Two teammates. The record counts only maps both played, and matches in which they shared at least one map. */
export interface Pair extends Tally { a: HistoryPlayer; b: HistoryPlayer; teams: string[] }

const blank = (start: number): Tally => ({ matches: 0, won: 0, lost: 0, maps: 0, mapsWon: 0, mapsLost: 0, mapsDrawn: 0, first: start, last: start });
const keyOf = (p: HistoryPlayer) => p.id || `name:${p.name}`;

/** Adds one match in which `maps` (their winners) were played for side `s`. */
function count(t: Tally, m: HistoryMatch, s: 1 | 2, maps: HistoryMap[]): void {
  t.matches++; if (m.w === s) t.won++; else t.lost++;
  t.maps += maps.length;
  for (const x of maps) { if (x.w === s) t.mapsWon++; else if (x.w) t.mapsLost++; else t.mapsDrawn++; }
  t.first = Math.min(t.first, m.start); t.last = Math.max(t.last, m.start);
}

/** Every team each player has played for, with their record there. Shown under the player's latest name. */
export function teamSpells(h: History): TeamSpell[] {
  const out = new Map<string, TeamSpell>(), latest = new Map<string, HistoryPlayer>();
  for (const m of h.matches) m.teams.forEach((t, i) => t.players.forEach((p, n) => {
    const k = `${keyOf(p)}|${t.name}`, s = (i + 1) as 1 | 2;
    latest.set(keyOf(p), p);
    const e = out.get(k) ?? { player: p, team: t.name, ...blank(m.start) };
    count(e, m, s, m.maps.filter((x) => (i ? x.l2 : x.l1).includes(n)));
    out.set(k, e);
  }));
  return [...out.values()].map((e) => ({ ...e, player: latest.get(keyOf(e.player))! }));
}

/** One team a player has played for in one competition, for the Players page. */
export interface PlayedFor { competition: string; team: string; matches: number; won: number; lost: number; mapsWon: number; mapsLost: number; mapsDrawn: number; last: number }

/** Each player's teams by Players tab ID, newest first: one line per team and competition. */
export function playedFor(h: History): Map<string, PlayedFor[]> {
  const comps = new Map<string, HistoryMatch[]>(), out = new Map<string, PlayedFor[]>();
  for (const m of h.matches) { const c = m.label.split(" · ")[0]!; comps.set(c, [...(comps.get(c) ?? []), m]); }
  for (const [competition, matches] of comps) for (const e of teamSpells({ v: 1, matches })) {
    if (!e.player.id) continue;
    const { team, won, lost, mapsWon, mapsLost, mapsDrawn, last } = e;
    out.set(e.player.id, [...(out.get(e.player.id) ?? []), { competition, team, matches: e.matches, won, lost, mapsWon, mapsLost, mapsDrawn, last }]);
  }
  for (const list of out.values()) list.sort((a, b) => b.last - a.last);
  return out;
}

/** Every pair of players who have shared a map as teammates, on any team, with their record together. */
export function teammates(h: History): Pair[] {
  const out = new Map<string, Pair>(), latest = new Map<string, HistoryPlayer>();
  for (const m of h.matches) m.teams.forEach((t, i) => {
    t.players.forEach((p) => latest.set(keyOf(p), p));
    for (let x = 0; x < t.players.length; x++) for (let y = x + 1; y < t.players.length; y++) {
      const shared = m.maps.filter((g) => { const l = i ? g.l2 : g.l1; return l.includes(x) && l.includes(y); });
      if (!shared.length) continue;
      const [a, b] = [t.players[x]!, t.players[y]!].sort((p, q) => (keyOf(p) < keyOf(q) ? -1 : 1)) as [HistoryPlayer, HistoryPlayer];
      const k = `${keyOf(a)}|${keyOf(b)}`, e = out.get(k) ?? { a, b, teams: [], ...blank(m.start) };
      if (!e.teams.includes(t.name)) e.teams.push(t.name);
      count(e, m, (i + 1) as 1 | 2, shared);
      out.set(k, e);
    }
  });
  return [...out.values()].map((e) => ({ ...e, a: latest.get(keyOf(e.a))!, b: latest.get(keyOf(e.b))! }));
}

/** The two lists as rows, most matches first. */
export function historyTables(h: History): { players: (string | number)[][]; pairs: (string | number)[][] } {
  const day = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));
  const nums = (t: Tally) => [t.matches, t.won, t.lost, t.maps, t.mapsWon, t.mapsLost, t.mapsDrawn, day(t.first), day(t.last)];
  const head = ["Matches", "Won", "Lost", "Maps", "Maps won", "Maps lost", "Maps drawn", "First match", "Last match"];
  const abc = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });
  return {
    players: [["Player", "Team", ...head], ...teamSpells(h).sort((a, b) => abc(a.player.name, b.player.name) || a.first - b.first).map((e) => [e.player.name, e.team, ...nums(e)])],
    pairs: [["Player", "Teammate", "Teams together", ...head], ...teammates(h).sort((a, b) => b.matches - a.matches || b.won - a.won || b.mapsWon - a.mapsWon || abc(a.a.name, b.a.name)).map((e) => [e.a.name, e.b.name, e.teams.join(", "), ...nums(e)])],
  };
}

function main(): void {
  const dir = process.argv[2];
  if (!dir) throw new Error("Give a folder to write to, e.g. npm run history -- /tmp/history");
  const t = historyTables(loadHistory()), csv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(",")).join("\n") + "\n";
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "player-teams.csv"), csv(t.players)); writeFileSync(join(dir, "teammates.csv"), csv(t.pairs));
  console.log(`Wrote ${t.players.length - 1} player and team rows and ${t.pairs.length - 1} pairs of teammates to ${dir}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
