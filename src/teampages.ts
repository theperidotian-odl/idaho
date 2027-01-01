// Team profiles (commissioner, 2026-12-28: "Create team profiles for all teams. It will show records and results of tournaments
// they have played in as well as a player timeline."). One page, team.html#CODE, opened from a team's name. Its data is
// teams.json, written here at deploy after the other steps (it reads what they wrote into the site folder):
//   - every official match each team has played (data/history.json), with the map scores and modes from the saved results
//     (data/results/<id>.json.gz, only ever written in the clear once a match has ended);
//   - where the team finished in each competition: the Archive's frozen standings, or today's Schedule for the one being played;
//   - the team's rolled match stats (the same sums as the Stats page and box score: never a sheet line, rating or roll range);
//   - head to head against every opponent, and a player timeline: who played for the team in each competition, and where
//     they are now (the same club the Players page and Team Rosters already show).
// Answers chosen with the commissioner (2026-12-28): its own page; every Contenders team, the OWL teams Team Rosters shows, and
// teams that have folded (from the Archive); official matches only; head to head; team stats and best chemistry pairs.
// Run: npm run teampages -- <site folder>
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { ARCHIVE_DIR, loadArchive, type Archive } from "./archive.js";
import { loadHistory, type History, type HistoryMatch } from "./history.js";
import { withWinnersPoints, type LiveMatch } from "./live.js";
import { RESULTS_DIR } from "./locks.js";
import { recordsOf, type StatsPlayer } from "./stats.js";
import type { BrandTeam } from "./teams.js";
import { RENAMED } from "./trophies.js";

/** One map of a match, from the team's side: [mode, map, our score, their score, 1 won / 0 drawn / -1 lost]. */
export type TeamMap = [string, string, number, number, number];
export interface TeamMatch {
  /** The match page's id (live.html?match=<id>), and the archive it is kept in ("" for today's competition). */
  id: string; archive: string; start: number; stage: string; opp: string; home: boolean;
  /** Maps won and lost, and the result: 1 won, 0 lost. */
  s: [number, number]; w: 0 | 1; maps: TeamMap[];
}
export interface Placing {
  name: string; archive: string; region: string; group: string;
  /** Place in the group (1 = top) and the group's size, its record there, and Q/E once locked. */
  place: number; of: number; groupRec: [number, number, number, number]; clinch: string;
  /** "Champions", "Grand final", "Semifinal", "Group stage", or "" while it is still being decided. */
  finish: string;
  matches: TeamMatch[];
}
/** [mode, maps won, lost, drawn] */
export type ModeRec = [string, number, number, number];
export interface TeamStats {
  /** The competition, or "All" */
  name: string; maps: number; minutes: number;
  /** Team totals per 10 minutes: elims, assists, deaths, damage, healing, mitigated. */
  per10: number[];
  modes: ModeRec[];
  /** The team's best players by average map rating there: [name, role, maps, rating]. */
  top: [string, string, number, number][];
}
export interface TimelineRow {
  id: string; name: string; role: string; flag: string;
  /** Maps played for the team in each competition (timeline.cols order); 0 = didn't play. */
  maps: number[];
  /** Where they are now: "here" (on the roster), a team code, "fa" (no team), or "" when unknown. */
  now: string;
}
/** One player's line in the team's latest competition: maps played (0 = on the roster, no map yet), average map rating
 * (null with no maps), and elims, deaths, damage and healing per 10 minutes. */
export interface PlayerRating { id: string; name: string; role: string; flag: string; maps: number; rating: number | null; per10: [number, number, number, number] }
export interface TeamProfile extends BrandTeam {
  /** True when the team is still on the Teams tab; false for a team that folded (its look comes from the Archive). */
  active: boolean; logo: string; formerly: string[];
  rec: { m: [number, number]; maps: [number, number, number] };
  comps: Placing[];
  h2h: { opp: string; m: [number, number]; maps: [number, number, number] }[];
  stats: TeamStats[];
  timeline: { cols: string[]; rows: TimelineRow[] };
  /** Player ratings (commissioner, 2026-12-28): the team's latest competition only, grouped Tank, Damage, Support, best first. */
  ratings: { comp: string; current: boolean; rows: PlayerRating[] } | null;
}
export interface TeamPages { v: 1; built: number; teams: TeamProfile[]; names: Record<string, { name: string; archive: string }> }

const ROLES = ["Damage", "Tank", "Support"];
/** "CON-S1-AMER-A-1-1" -> the schedule's id "S1-AMER-A-1-1". */
const idOf = (key: string) => key.replace(/@.*$/, "").replace(/^CON-/, "");
const compOf = (label: string) => label.split(" · ")[0]!;
const stageOf = (label: string) => label.split(" · ").slice(2).join(" · ") || label;

interface ScheduleComp { id: string; name: string; archive?: string; regions?: { code: string; name: string; groups: { name: string; standings: { team: string; wins: number; losses: number; mapsWon: number; mapsLost: number; clinch?: string }[] }[] }[]; matches: { id: string; region: string; stage: string; team1: string | null; team2: string | null; result?: { wins1: number; wins2: number } }[] }
interface PlayerRow { id: string; name: string; role: string; flag: string; club: string }

export interface Inputs {
  history: History; archives: Archive[]; current: ScheduleComp[]; brand: (BrandTeam & { formerly?: string[] })[];
  players: PlayerRow[]; results: Map<string, LiveMatch>; renamed?: Record<string, string>; now: number;
}

/** Where a team finished, from a competition's standings and playoff matches. */
function placing(c: ScheduleComp, code: string, archive: string): Omit<Placing, "matches"> | null {
  for (const r of c.regions ?? []) for (const g of r.groups) {
    const i = g.standings.findIndex((x) => x.team === code);
    if (i < 0) continue;
    const row = g.standings[i]!, mine = c.matches.filter((m) => m.region === r.code && m.result && (m.team1 === code || m.team2 === code));
    const won = (m: (typeof mine)[number]) => (m.team1 === code ? m.result!.wins1 > m.result!.wins2 : m.result!.wins2 > m.result!.wins1);
    const fin = mine.find((m) => m.stage === "Final"), semi = mine.find((m) => /^Semifinal/.test(m.stage));
    const finish = fin ? (won(fin) ? "Champions" : "Grand final") : semi && !won(semi) ? "Semifinal" : row.clinch === "E" ? "Group stage" : "";
    return { name: c.name, archive, region: r.name, group: g.name, place: i + 1, of: g.standings.length, groupRec: [row.wins, row.losses, row.mapsWon, row.mapsLost], clinch: row.clinch ?? "", finish };
  }
  return null;
}

export function teamPages(inp: Inputs): TeamPages {
  const renamed = { ...(inp.renamed ?? RENAMED) };
  for (const t of inp.brand) for (const old of t.formerly ?? []) if (old !== t.id) renamed[old] = t.id;
  const code = (c: string) => { let x = c; for (let i = 0; i < 20 && renamed[x]; i++) x = renamed[x]!; return x; };
  const archiveOf = new Map(inp.archives.map((a) => [a.name, a.id]));
  const brandById = new Map(inp.brand.map((t) => [t.id, t]));
  const byClub = new Map(inp.brand.map((t) => [t.name, t.id]));
  // Every team a match was ever played by, with the newest look the Archive has for those that folded.
  const frozen = new Map<string, { team: BrandTeam; archive: string }>();
  for (const a of [...inp.archives].sort((x, y) => (x.dates[0]! < y.dates[0]! ? -1 : 1))) for (const t of a.teams) frozen.set(code(t.id), { team: t, archive: a.id });

  // Map details and stats from the saved results of matches that are in the history (so have ended).
  const statsBy = new Map<string, StatsPlayer>(), resultOf = new Map<string, LiveMatch>();
  for (const m of inp.history.matches) {
    const r = inp.results.get(idOf(m.key));
    if (!r || r.e > inp.now || r.s !== m.start) continue;
    const fixed = withWinnersPoints(r);
    resultOf.set(m.key, fixed);
    recordsOf({ ...fixed, t1: { ...fixed.t1, id: code(fixed.t1.id) }, t2: { ...fixed.t2, id: code(fixed.t2.id) }, label: m.label }, statsBy);
  }

  const shown = new Set<string>();
  for (const t of inp.brand) {
    // OWL: the franchises Team Rosters shows (the first 12 rows); National teams: none yet (their tab shows no teams).
    if (t.competition === "Contenders") shown.add(t.id);
  }
  // Placeholder rows ("OWL Team 8", code OWL8) are franchises not announced yet: no profile until they have a name.
  inp.brand.filter((t) => t.competition === "OWL").slice(0, 12).filter((t) => !/^OWL\d+$/.test(t.id)).forEach((t) => shown.add(t.id));
  for (const m of inp.history.matches) for (const t of m.teams) shown.add(code(t.id));

  const comps = [...new Set(inp.history.matches.map((m) => compOf(m.label)))];
  const playerById = new Map(inp.players.map((p) => [p.id, p])), playerByName = new Map(inp.players.map((p) => [p.name, p]));

  const teams: TeamProfile[] = [];
  for (const id of shown) {
    const live = brandById.get(id), old = frozen.get(id);
    const base: BrandTeam = live ?? old?.team ?? { id, name: id, emoji: "", primary: "", secondary: "", competition: "Contenders", region: "" };
    const mine = inp.history.matches.filter((m) => m.teams.some((t) => code(t.id) === id));
    const formerly = [...new Set(mine.flatMap((m) => m.teams.filter((t) => code(t.id) === id && t.name !== base.name).map((t) => t.name)))];
    const p: TeamProfile = {
      ...base, id, active: !!live, logo: live ? "" : old ? `archive/${old.archive}/logos/${encodeURIComponent(old.team.id)}.png` : "", formerly,
      rec: { m: [0, 0], maps: [0, 0, 0] }, comps: [], h2h: [], stats: [], timeline: { cols: [], rows: [] }, ratings: null,
    };
    const h2h = new Map<string, TeamProfile["h2h"][number]>();
    const byComp = new Map<string, TeamMatch[]>();
    for (const m of mine) {
      const side = m.teams.findIndex((t) => code(t.id) === id), us = (side + 1) as 1 | 2, opp = code(m.teams[1 - side]!.id);
      const r = resultOf.get(m.key);
      const maps: TeamMap[] = m.maps.map((x, i) => {
        const lm = r?.m[i], sc = lm ? (side ? [lm.sc[1], lm.sc[0]] : lm.sc) : [0, 0];
        return [lm?.mode ?? "", lm?.map ?? "", sc[0]!, sc[1]!, x.w === us ? 1 : x.w ? -1 : 0];
      });
      const s: [number, number] = [maps.filter((x) => x[4] === 1).length, maps.filter((x) => x[4] === -1).length];
      const won = m.w === us ? 1 : 0;
      const c = compOf(m.label);
      (byComp.get(c) ?? byComp.set(c, []).get(c)!).push({ id: idOf(m.key), archive: archiveOf.get(c) ?? "", start: m.start, stage: stageOf(m.label), opp, home: side === 0, s, w: won, maps });
      p.rec.m[won ? 0 : 1]++;
      const drawn = maps.filter((x) => x[4] === 0).length;
      p.rec.maps[0] += s[0]; p.rec.maps[1] += s[1]; p.rec.maps[2] += drawn;
      const h = h2h.get(opp) ?? { opp, m: [0, 0], maps: [0, 0, 0] };
      h.m[won ? 0 : 1]++; h.maps[0] += s[0]; h.maps[1] += s[1]; h.maps[2] += drawn;
      h2h.set(opp, h);
    }
    p.h2h = [...h2h.values()].sort((a, b) => b.m[0] + b.m[1] - (a.m[0] + a.m[1]) || b.m[0] - a.m[0] || (a.opp < b.opp ? -1 : 1));

    // Competitions, oldest first; today's competition shows up as soon as the team is drawn in it.
    const compList: { name: string; archive: string; src: ScheduleComp | null }[] = [];
    for (const a of [...inp.archives].sort((x, y) => (x.dates[0]! < y.dates[0]! ? -1 : 1))) compList.push({ name: a.name, archive: a.id, src: a.competition as unknown as ScheduleComp });
    for (const c of inp.current) if (!c.archive && !archiveOf.has(c.name) && c.matches.length) compList.push({ name: c.name, archive: "", src: c });
    for (const c of comps) if (!compList.some((x) => x.name === c)) compList.push({ name: c, archive: "", src: null });
    for (const c of compList) {
      const ms = (byComp.get(c.name) ?? []).sort((a, b) => a.start - b.start);
      // A renamed team: its old code in the standings of an archived season.
      const pl = c.src ? placing(c.src, id, c.archive) ?? Object.keys(renamed).filter((o) => code(o) === id).map((o) => placing(c.src!, o, c.archive)).find(Boolean) ?? null : null;
      if (!pl && !ms.length) continue;
      p.comps.push({ ...(pl ?? { name: c.name, archive: c.archive, region: "", group: "", place: 0, of: 0, groupRec: [0, 0, 0, 0], clinch: "", finish: "" }), matches: ms });
    }

    // Stats: each competition, then all of them together.
    const lines = [...statsBy.values()].flatMap((sp) => sp.r.filter((r) => r[1] === id).map((r) => ({ sp, r })));
    const statFor = (name: string, rs: typeof lines): TeamStats | null => {
      if (!rs.length) return null;
      const v = [0, 0, 0, 0, 0, 0];
      let minutes = 0;
      for (const { r } of rs) { minutes += r[4]; for (let j = 0; j < 6; j++) v[j]! += r[5 + j] as number; }
      const teamMin = minutes / 6, matches = mine.filter((m) => name === "All" || compOf(m.label) === name);
      const modes = new Map<string, ModeRec>();
      for (const m of matches) for (const x of p.comps.flatMap((c) => c.matches).find((t) => t.id === idOf(m.key))?.maps ?? []) {
        if (!x[0]) continue;
        const e = modes.get(x[0]) ?? [x[0], 0, 0, 0];
        e[x[4] === 1 ? 1 : x[4] === -1 ? 2 : 3]++;
        modes.set(x[0], e);
      }
      const per = new Map<string, { role: string; rs: number[] }>();
      for (const { sp, r } of rs) { const e = per.get(sp.n) ?? { role: sp.role, rs: [] }; e.rs.push(...r[12]); per.set(sp.n, e); }
      const top = [...per.entries()].filter(([, e]) => e.rs.length).map(([n, e]) => [n, e.role, e.rs.length, Math.round((e.rs.reduce((a, b) => a + b, 0) / e.rs.length) * 100) / 100] as [string, string, number, number])
        .sort((a, b) => b[3] - a[3] || b[2] - a[2]).slice(0, 3);
      const maps = matches.reduce((n, m) => n + m.maps.length, 0);
      return { name, maps, minutes: Math.round(teamMin), per10: v.map((x) => (teamMin ? Math.round((x / teamMin) * 10 * 10) / 10 : 0)), modes: [...modes.values()].sort((a, b) => b[1] + b[2] + b[3] - (a[1] + a[2] + a[3])), top };
    };
    for (const c of p.comps) { const s = statFor(c.name, lines.filter(({ r }) => r[13] === c.name)); if (s) p.stats.push(s); }
    if (p.stats.length > 1) p.stats.push(statFor("All", lines)!);

    // The player timeline: everyone who played a map for the team, and today's roster.
    const cols = p.comps.map((c) => c.name), rows = new Map<string, TimelineRow>();
    const rowOf = (pid: string, name: string, role: string) => {
      const k = pid || `name:${name}`;
      const cur = (pid && playerById.get(pid)) || (!pid ? playerByName.get(name) : undefined);
      const r = rows.get(k) ?? { id: pid || cur?.id || "", name: cur?.name ?? name, role: cur?.role ?? role, flag: cur?.flag ?? "", maps: cols.map(() => 0), now: "" };
      if (cur) r.now = cur.club === base.name ? "here" : cur.club ? byClub.get(cur.club) ?? "" : "fa";
      rows.set(k, r);
      return r;
    };
    for (const m of mine) {
      const side = m.teams.findIndex((t) => code(t.id) === id), t = m.teams[side]!, ci = cols.indexOf(compOf(m.label));
      t.players.forEach((pl, i) => {
        const n = m.maps.filter((x) => (side ? x.l2 : x.l1).includes(i)).length;
        if (!n) return;
        const role = ["Damage", "Damage", "Tank", "Tank", "Support", "Support"][m.maps.map((x) => (side ? x.l2 : x.l1).indexOf(i)).find((x) => x >= 0) ?? 0]!;
        rowOf(pl.id, pl.name, role).maps[ci]! += n;
      });
    }
    if (live) for (const pl of inp.players) if (pl.club === base.name) rowOf(pl.id, pl.name, pl.role);
    const firstCol = (r: TimelineRow) => { const i = r.maps.findIndex((x) => x > 0); return i < 0 ? cols.length : i; };
    p.timeline = {
      cols,
      rows: [...rows.values()].sort((a, b) => (a.now === "here" ? 0 : 1) - (b.now === "here" ? 0 : 1) || ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || firstCol(a) - firstCol(b) || a.name.localeCompare(b.name)),
    };
    // Player ratings: everyone who played for the team in its latest competition, and (while that competition is today's)
    // roster players who have not played a map yet.
    const last = p.comps[p.comps.length - 1];
    if (last) {
      const current = !last.archive && !!live, pr = new Map<string, { role: string; maps: number; min: number; rs: number[]; v: number[] }>();
      for (const { sp, r } of lines) {
        if (r[13] !== last.name) continue;
        const e = pr.get(sp.n) ?? { role: sp.role, maps: 0, min: 0, rs: [], v: [0, 0, 0, 0] };
        e.maps += r[3]; e.min += r[4]; e.rs.push(...r[12]);
        e.v[0]! += r[5]; e.v[1]! += r[7]; e.v[2]! += r[8]; e.v[3]! += r[9];
        pr.set(sp.n, e);
      }
      if (current) for (const pl of inp.players) if (pl.club === base.name && !pr.has(pl.name)) pr.set(pl.name, { role: pl.role, maps: 0, min: 0, rs: [], v: [0, 0, 0, 0] });
      const r1 = (x: number) => Math.round(x * 10) / 10, ORDER = ["Tank", "Damage", "Support"];
      const rowsR: PlayerRating[] = [...pr.entries()].map(([n, e]) => {
        const cur = playerByName.get(n);
        return { id: cur?.id ?? "", name: n, role: e.role, flag: cur?.flag ?? "", maps: e.maps,
          rating: e.rs.length ? Math.round((e.rs.reduce((a, b) => a + b, 0) / e.rs.length) * 100) / 100 : null,
          per10: e.v.map((x) => (e.min ? r1((x / e.min) * 10) : 0)) as PlayerRating["per10"] };
      }).sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role) || (b.rating ?? -1) - (a.rating ?? -1) || b.maps - a.maps || a.name.localeCompare(b.name));
      if (rowsR.length) p.ratings = { comp: last.name, current, rows: rowsR };
    }
    teams.push(p);
  }
  // Names for opponents and teams that are only in the Archive now.
  const names: TeamPages["names"] = {};
  for (const [k, f] of frozen) names[k] = { name: f.team.name, archive: f.archive };
  for (const t of inp.brand) names[t.id] = { name: t.name, archive: "" };
  return { v: 1, built: inp.now, teams, names };
}

function readJson<T>(f: string, fallback: T): T {
  try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return fallback; }
}

/** Saved results of finished matches only (the encrypted .lock files of matches not played yet are never opened). */
export function finishedResults(dir = RESULTS_DIR): Map<string, LiveMatch> {
  const out = new Map<string, LiveMatch>();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    const id = /^(.+)\.json\.gz$/.exec(f)?.[1];
    if (id) try { out.set(id, JSON.parse(gunzipSync(readFileSync(join(dir, f))).toString("utf8")) as LiveMatch); } catch { console.log(`::warning::Could not read ${f}`); }
  }
  return out;
}

function main(): void {
  const site = process.argv[2];
  if (!site) throw new Error("Give the site folder, e.g. npm run teampages -- _site");
  const archives = (existsSync(ARCHIVE_DIR) ? readdirSync(ARCHIVE_DIR) : []).map((id) => loadArchive(id)).filter((a): a is Archive => !!a);
  const data = teamPages({
    history: loadHistory(), archives, results: finishedResults(), now: Date.now(),
    current: readJson<{ competitions: ScheduleComp[] }>(join(site, "data", "schedule.json"), { competitions: [] }).competitions,
    brand: readJson<{ teams: BrandTeam[] }>(join(site, "branding.json"), { teams: [] }).teams,
    players: readJson<{ players: PlayerRow[] }>(join(site, "players.json"), { players: [] }).players,
  });
  writeFileSync(join(site, "teams.json"), JSON.stringify({ ...data, built: undefined }) + "\n"); // no build time: same data, same bytes (window.Fresh)
  console.log(`Wrote ${data.teams.length} team profiles to ${join(site, "teams.json")}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
