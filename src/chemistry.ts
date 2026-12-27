// Player chemistry (commissioner, 2026-12-23, reworked 2026-12-27): how much two players want to stay together, from 0 to just
// under 100, worked out from the official maps they played as teammates (src/history.ts). The score is public; the daily rolls
// behind it are not.
//  - Every MAP played together counts: 5 points if they won it, 1 if they lost or drew it. Winning together counts more than
//    playing together, and a losing pair is only less tied, never pushed apart.
//  - Each player rolls a chemistry modifier from 0.8 to 1.2 each day (Eastern time): some days players bond more, some less.
//    A pair's map points are multiplied by the average of their two rolls that day.
//  - Two players in the same role (both tanks, both damage, both supports) get 10% more.
//  - Contenders Season 0 and Season 1 were short, so their points count three times.
//  - Points keep 80% of their value for each season that has started since.
//  - Chemistry = 100 x points / (points + 600): a 14-14 season together, winning maps 3-1, is about 36.
//  - A team that misses the playoffs of a competition loses 5 chemistry between every pair that played for it there.
//
// The player pop-up (site/player.js) shows it. Run: npm run chemistry -- <output path>
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseServiceAccountKey } from "./sheet/api.js";
import { loadHistory, teammates, type History, type HistoryPlayer, type Pair } from "./history.js";

export const MAP_WIN = 5, MAP_LOSS = 1, SAME_ROLE = 1.1, KEEP = 0.8, HALF = 600, MISSED_PLAYOFFS = 5, LOW = 0.8, HIGH = 1.2;

/** When each season started, oldest first. Add a line when a new season's first official match is set: everything before it
 * then fades by one season. `boost` multiplies the points of a short season. */
export const SEASONS: { name: string; from: number; boost?: number }[] = [
  { name: "Contenders Season 0", from: Date.UTC(2026, 11, 18, 5), boost: 3 },
  { name: "Contenders Season 1", from: Date.UTC(2026, 11, 28, 5), boost: 3 },
];

export const scale = (points: number) => (100 * points) / (points + HALF);
/** The points that give `chem`. */
export const unscale = (chem: number) => (chem <= 0 ? 0 : (chem * HALF) / (100 - chem));

const easternDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const keyOf = (p: HistoryPlayer) => p.id || `name:${p.name}`;

/** A player's roll for one day: 0.8 to 1.2 from the league secret. No secret (tests, local runs) = 1. */
export function dayModifier(secret: string, day: string, player: string): number {
  if (!secret) return 1;
  const n = parseInt(createHash("sha256").update(`${secret}|chemistry|${day}|${player}`).digest("hex").slice(0, 12), 16);
  return LOW + (HIGH - LOW) * (n / 0xffffffffffff);
}

/** A team that missed a competition's playoffs: its id and the season (by name) it happened in. */
export interface Missed { team: string; season: string }

/** Teams that missed the playoffs, and the players' roles, from the frozen competitions in data/archive. */
export function fromArchive(dir = "data/archive"): { missed: Missed[]; roles: Map<string, string> } {
  const missed: Missed[] = [], roles = new Map<string, string>();
  if (!existsSync(dir)) return { missed, roles };
  for (const d of readdirSync(dir)) {
    const f = join(dir, d, "season.json");
    if (!existsSync(f)) continue;
    const s = JSON.parse(readFileSync(f, "utf8"));
    for (const r of s.competition?.regions ?? []) for (const g of r.groups ?? []) for (const t of g.standings ?? [])
      if (t.clinch === "E") missed.push({ team: t.team, season: s.competition.name ?? s.name });
    for (const ps of Object.values(s.rosters ?? {}) as { name: string; role?: string }[][]) for (const p of ps) if (p.role) roles.set(`name:${p.name}`, p.role);
  }
  return { missed, roles };
}

export interface Chemistry { pair: Pair; points: number; chemistry: number }
export interface Options { secret?: string; seasons?: typeof SEASONS; missed?: Missed[]; roles?: Map<string, string> }

/** Every pair of teammates with their chemistry at `now`, strongest first. `roles` fills in roles that older matches did not
 * save, by player id or by `name:<name>`. */
export function chemistry(h: History, now: number, o: Options = {}): Chemistry[] {
  const seasons = o.seasons ?? SEASONS, secret = o.secret ?? "", roles = o.roles ?? new Map<string, string>();
  const begun = seasons.filter((s) => s.from <= now);
  const pk = (a: HistoryPlayer, b: HistoryPlayer) => [keyOf(a), keyOf(b)].sort().join("|");
  const roleOf = (p: HistoryPlayer) => p.role ?? roles.get(keyOf(p)) ?? roles.get(`name:${p.name}`);
  const out = new Map<string, Chemistry>();
  for (const pair of teammates(h)) out.set(pk(pair.a, pair.b), { pair, points: 0, chemistry: 0 });
  begun.forEach((s, i) => {
    const start = i ? s.from : -Infinity, end = begun[i + 1]?.from ?? Infinity, boost = s.boost ?? 1;
    if (i) for (const c of out.values()) c.points *= KEEP;
    const inSeason = h.matches.filter((m) => m.start >= start && m.start < end);
    const played = new Map<string, Set<string>>(); // team id -> pairs that played for it this season
    for (const m of inSeason) {
      const day = easternDay(m.start);
      m.teams.forEach((t, side) => {
        for (let x = 0; x < t.players.length; x++) for (let y = x + 1; y < t.players.length; y++) {
          const a = t.players[x]!, b = t.players[y]!, k = pk(a, b), c = out.get(k);
          if (!c) continue;
          let pts = 0;
          for (const g of m.maps) {
            const l = side ? g.l2 : g.l1;
            if (l.includes(x) && l.includes(y)) pts += g.w === side + 1 ? MAP_WIN : MAP_LOSS;
          }
          if (!pts) continue;
          const ra = roleOf(a), same = ra && ra === roleOf(b) ? SAME_ROLE : 1;
          c.points += pts * boost * same * ((dayModifier(secret, day, keyOf(a)) + dayModifier(secret, day, keyOf(b))) / 2);
          if (!played.has(t.id)) played.set(t.id, new Set());
          played.get(t.id)!.add(k);
        }
      });
    }
    // Missed the playoffs: 5 less chemistry between everyone who played for that team in this season.
    for (const miss of (o.missed ?? []).filter((x) => x.season === s.name))
      for (const k of played.get(miss.team) ?? []) { const c = out.get(k)!; c.points = unscale(scale(c.points) - MISSED_PLAYOFFS); }
  });
  return [...out.values()].map((c) => ({ ...c, chemistry: scale(c.points) })).sort((a, b) => b.points - a.points);
}

/** What the site reads: every name a player has played under -> their Players tab ID, their latest name, and each pair as
 * [player, player, chemistry to one decimal, matches together, won, lost]. A player without an ID goes by name. */
export interface ChemistryData { v: 1; ids: Record<string, string>; names: Record<string, string>; pairs: [string, string, number, number, number, number][] }

export function chemistryData(h: History, now: number, o: Options = {}): ChemistryData {
  const ids: Record<string, string> = {}, names: Record<string, string> = {};
  for (const m of h.matches) for (const t of m.teams) for (const p of t.players) { ids[p.name] = p.id || p.name; names[p.id || p.name] = p.name; }
  return { v: 1, ids, names, pairs: chemistry(h, now, o).map(({ pair: p, chemistry: c }) => [p.a.id || p.a.name, p.b.id || p.b.name, Math.round(c * 10) / 10, p.matches, p.won, p.lost]) };
}

/** The league secret, made as the match job makes it: from the service account key. */
function leagueSecret(): string {
  try { return createHash("sha256").update(parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "").private_key).digest("hex"); }
  catch { return ""; }
}

function main(): void {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run chemistry -- _site/chemistry.json");
  const secret = leagueSecret();
  if (!secret) console.log("::warning::No league secret: chemistry is worked out without the daily rolls");
  const d = chemistryData(loadHistory(), Date.now(), { secret, ...fromArchive() });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(d) + "\n");
  console.log(`Wrote the chemistry of ${d.pairs.length} pairs of players to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
