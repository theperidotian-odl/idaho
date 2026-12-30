// Discord posts (commissioner, 2026-12-14), ported from the Blaseball league's announce job: one post per finished OFFICIAL
// match (never exhibitions), and the group standings once a day at 4:20 PM Eastern.
//
// How it works. When the match job reveals a match, it records a ResultPost for it (queueResult): only what is public at that
// moment (teams, map results, the MVP's name). Posts wait in data/announce.json until the announce job (src/announce.ts) has
// sent them, oldest first; each moves to the "posted" list only once Discord has accepted it, so nothing is posted twice.
// The webhook address is read only from DISCORD_WEBHOOK_URL and is never printed, logged or written anywhere.
//
// The match post (agreed 2026-12-14):
//   top line:  "Contenders · AMER · Group A · Day 1" (the stage or phase; only the Grand final gets 🏆)
//   title:     "🐴 Team Liquid 3–1 Swole Patrol 💪" (team 1 first), linked to the Schedule page
//   body:      the emoji map line score, one line per map ("1️⃣ Control · Ilios: TL 2–1"), then "⭐ MVP: 🐴 Ludwig"
//   corner:    the winner's logo; the edge in the winner's colour
//   footer:    the sim date
// No player stats, no "on time bank" or other win context, no group record (commissioner).
import { Rating, matchRatings } from "./rating.js";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { LiveMatch } from "./live.js";
import type { Role, RoleWeights } from "./engine/types.js";
import { fightScore } from "./engine/tick.js";
import { groupStandings, REGIONS_SHOWN, type Match, type Season } from "./contenders.js";
import type { Rng } from "./rng.js";

export const ANNOUNCE_FILE = "data/announce.json";
export const SITE_URL = "https://theperidotian-odl.github.io/idaho/";
/** The daily standings go out at 4:20 PM Eastern (commissioner, 2026-12-14). Matches still going then are left out. */
export const STANDINGS_AT = { h: 16, m: 20 };

/** A team as the post shows it. */
export interface PostTeam { id: string; name: string; emoji: string; colour?: string }

export interface ResultPost {
  /** The match id (Contenders "AMER-A-1-1"). A match is posted at most once under this id. */
  id: string;
  /** When the match ended (UTC ms): its reveal time. */
  endMs: number;
  competition: string;
  /** Region shown on the top line ("AMER", "EMEA", "Korea", "Pacific"); empty when the competition has none. */
  region: string;
  /** "Group A", "Semifinal 1", "Final"... */
  stage: string;
  /** The match day of the competition (1-based). */
  day: number;
  t1: PostTeam; t2: PostTeam;
  maps: { mode: string; map: string; w: 0 | 1 | 2; sc: [number, number]; tb?: boolean }[];
  w: 1 | 2;
  mvp: string;
  /** The MVP's jersey number when the match ended, if they had one (commissioner, 2026-12-26: "⭐ MVP: 🐴 #13 Ludwig"). */
  mvpNum?: number;
  /** The MVP's map rating over the series (site/rating.js, commissioner 2026-12-27: "⭐ MVP: 🐴 Ludwig · 1.34 rating"). */
  mvpRating?: number;
  /** The sim moment the match ended, as ms read as UTC (see calendar.ts), if the calendar had one. */
  sim?: number;
  /** Maps to win, when not 3 (Olympics medal matches: 4), so the line score has 7 columns. */
  ft?: number;
}

export interface StandingsLine { id: string; name: string; emoji: string; w: number; l: number; diff: number }
export interface StandingsPost {
  /** "day|<competition>|<YYYY-MM-DD>" */
  id: string;
  /** When it is due (4:20 PM Eastern on the day). */
  dueMs: number;
  competition: string;
  day: number;
  groups: { title: string; rows: StandingsLine[] }[];
}

export interface AnnounceFile {
  v: 1;
  /** id -> when it was posted (ISO). An id in here is never posted again. */
  posted: Record<string, string>;
  pending: ResultPost[];
  pendingDays: StandingsPost[];
}

// ---- Recording (called by the match job when it reveals a match) -------------------------------------------------------

const ROLE: Role[] = ["Damage", "Damage", "Tank", "Tank", "Support", "Support"];

/** The match MVP (commissioner, 2026-12-14): the winning team's player with the best score across the whole series, using
 * the same role-weighted score as the engine. Only the name is ever published, never the score. */
export function mvpOf(m: LiveMatch, weights: Record<Role, RoleWeights>): string {
  const side = m.w - 1, tot = new Map<string, { role: Role; v: number[] }>();
  for (const x of m.m) (side === 0 ? x.l1 : x.l2).forEach((n, i) => {
    const a = tot.get(n) ?? { role: ROLE[i]!, v: [0, 0, 0, 0, 0, 0] };
    for (const f of x.f ?? []) for (let j = 0; j < 6; j++) a.v[j]! += f[2 + (side * 6 + i) * 6 + j]!;
    tot.set(n, a);
  });
  let best = "", top = -Infinity;
  for (const [n, a] of tot) {
    const [elims, assists, deaths, damage, healing, mitigated] = a.v as [number, number, number, number, number, number];
    const s = fightScore({ elims, assists, deaths, damage, healing, mitigated }, weights[a.role]);
    if (s > top || (s === top && n.localeCompare(best) < 0)) { top = s; best = n; }
  }
  return best;
}

/** What a post records for a finished match. Everything in it is public once the match has ended. */
export function resultPost(o: { id: string; competition: string; region: string; stage: string; day: number; match: LiveMatch;
  t1: PostTeam; t2: PostTeam; weights: Record<Role, RoleWeights>; sim?: number | null; jersey?: (team: string, player: string) => number | undefined }): ResultPost {
  const m = o.match, mvp = mvpOf(m, o.weights), num = o.jersey?.((m.w === 1 ? o.t1 : o.t2).id, mvp);
  const rated = Rating.avg(matchRatings(m)[(m.w - 1) as 0 | 1].get(mvp) ?? []);
  return {
    id: o.id, endMs: m.e, competition: o.competition, region: o.region, stage: o.stage, day: o.day, t1: o.t1, t2: o.t2,
    maps: m.m.map((x) => ({ mode: x.mode, map: x.map, w: x.w, sc: x.sc, ...(x.tb ? { tb: true } : {}) })),
    w: m.w, mvp, ...(m.ft ? { ft: m.ft } : {}), ...(num !== undefined ? { mvpNum: num } : {}), ...(rated !== null ? { mvpRating: rated } : {}), ...(o.sim != null ? { sim: o.sim } : {}),
  };
}

/** The colour hint column of the Teams tab (a square emoji) as a colour, for teams with no Primary colour yet. */
export const HINT_COLOURS: Record<string, string> = {
  "🟥": "#D64545", "🟧": "#E8833A", "🟨": "#F2C230", "🟩": "#3FA34D", "🟦": "#2F6FD6", "🟪": "#8E5BD6", "🟫": "#8B5A2B", "⬛": "#4A4A4A", "⬜": "#E6E6E6",
};
export function postTeam(t: { id: string; name: string; emoji: string; primary?: string }, hint = ""): PostTeam {
  const colour = t.primary || HINT_COLOURS[hint.trim()] || "";
  return { id: t.id, name: t.name, emoji: t.emoji, ...(colour ? { colour } : {}) };
}

// ---- The ledger -----------------------------------------------------------------------------------------------------------

export function emptyAnnounce(): AnnounceFile { return { v: 1, posted: {}, pending: [], pendingDays: [] }; }

export function loadAnnounce(file: string): AnnounceFile {
  if (!existsSync(file)) return emptyAnnounce();
  const a = JSON.parse(readFileSync(file, "utf8")) as Partial<AnnounceFile>;
  return { v: 1, posted: a.posted ?? {}, pending: a.pending ?? [], pendingDays: a.pendingDays ?? [] };
}

export function saveAnnounce(file: string, a: AnnounceFile): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(a, null, 1) + "\n");
  renameSync(tmp, file);
}

/** Adds finished matches that are neither waiting nor posted. */
export function queueResult(a: AnnounceFile, posts: ResultPost[]): AnnounceFile {
  const known = new Set([...Object.keys(a.posted), ...a.pending.map((p) => p.id)]);
  const add = posts.filter((p) => !known.has(p.id));
  return add.length ? { ...a, pending: [...a.pending, ...add].sort((x, y) => x.endMs - y.endMs || x.id.localeCompare(y.id)) } : a;
}

/** Adds a day's standings post that is neither waiting nor posted. */
export function queueStandings(a: AnnounceFile, d: StandingsPost): AnnounceFile {
  if (a.posted[d.id] || a.pendingDays.some((x) => x.id === d.id)) return a;
  return { ...a, pendingDays: [...a.pendingDays, d].sort((x, y) => x.dueMs - y.dueMs) };
}

/** 4:20 PM Eastern on an Eastern date (YYYY-MM-DD), as UTC ms (daylight saving included). */
export function standingsDue(date: string): number {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, mo - 1, d, STANDINGS_AT.h + 5, STANDINGS_AT.m);
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(new Date(guess)));
  return guess - (h - STANDINGS_AT.h) * 3600_000;
}

// ---- Rendering ------------------------------------------------------------------------------------------------------------

const KEYCAP = ["0️⃣", "1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣"];
const keycaps = (n: number): string => [...String(n)].map((d) => KEYCAP[Number(d)]).join("");

/** "Final" is shown as "Grand final" with 🏆 (the only stage with an emoji); "Semifinal 1" as "Semifinal". */
export function stageLabel(stage: string): string {
  if (stage === "Final" || stage === "Grand final") return "🏆 Grand final";
  if (/^(Semifinal|Quarterfinal)/.test(stage)) return stage.replace(/ \d$/, "");
  // The Olympics' medal matches (2026-12-30): 🥇 and 🥉, as only a Grand final has 🏆.
  if (stage === "Gold medal match") return "🥇 Gold medal match";
  if (stage === "Bronze medal match") return "🥉 Bronze medal match";
  return stage;
}

/** The top line: "Contenders · AMER · Group A · Day 1", "Contenders · AMER · Semifinal", "Contenders · AMER · 🏆 Grand final". */
export function topLine(p: ResultPost): string {
  const group = /^Group /.test(p.stage);
  return [p.competition, p.region, stageLabel(p.stage), group ? `Day ${p.day}` : ""].filter(Boolean).join(" · ");
}

/** The map line score: a header of map numbers, then a row per team (✅ won, ❌ lost, ➖ drawn, 💤 not played) and maps won. */
export function emojiLineScore(p: ResultPost): string {
  const n = Math.max((p.ft ?? 3) * 2 - 1, p.maps.length);
  const won = (s: 1 | 2) => p.maps.filter((x) => x.w === s).length;
  const row = (s: 1 | 2, t: PostTeam) => {
    const cells = Array.from({ length: n }, (_, i) => { const x = p.maps[i]; return !x ? "💤" : x.w === 0 ? "➖" : x.w === s ? "✅" : "❌"; }).join("");
    return `${t.emoji || t.id}|${cells}|${keycaps(won(s))}${p.w === s ? "✅" : "❌"}`;
  };
  return [`🗺️|${Array.from({ length: n }, (_, i) => keycaps(i + 1)).join("")}|🏆`, row(1, p.t1), row(2, p.t2)].join("\n");
}

/** One line per map played: "1️⃣ Control · Ilios: **TL 2–1**" (winner's score first); a drawn map says so. */
export function mapLines(p: ResultPost): string[] {
  return p.maps.map((x, i) => {
    const head = `${keycaps(i + 1)} ${x.mode} · ${x.map}${x.tb ? " (tiebreak)" : ""}:`;
    if (!x.w) return `${head} drawn ${x.sc[0]}–${x.sc[1]}`;
    const win = x.w === 1 ? p.t1 : p.t2;
    return `${head} **${win.id} ${Math.max(...x.sc)}–${Math.min(...x.sc)}${x.mode === "Push" ? " m" : ""}**`;
  });
}

export function simDateText(sim: number): string {
  return new Date(sim).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "long", day: "numeric", year: "numeric" });
}

export interface Embed {
  title: string; description: string; url: string; color?: number;
  author?: { name: string }; thumbnail?: { url: string }; footer?: { text: string };
}

const hex = (c?: string): number | undefined => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? parseInt(c.slice(1), 16) : undefined);
const base = (siteUrl: string) => siteUrl.replace(/\/+$/, "");
export const scheduleLink = (siteUrl: string) => `${base(siteUrl)}/schedule.html`;

/** One embed for a finished match. `logos`: team code -> logo version, for teams with a logo on the site (logos.json); without one, no corner picture. */
export function matchEmbed(p: ResultPost, siteUrl = SITE_URL, logos: Map<string, string> = new Map()): Embed {
  const w = p.w === 1 ? p.t1 : p.t2;
  const name = (t: PostTeam) => [t.emoji, t.name].filter(Boolean).join(" ");
  const title = `${name(p.t1)} ${p.maps.filter((x) => x.w === 1).length}–${p.maps.filter((x) => x.w === 2).length} ${[p.t2.name, p.t2.emoji].filter(Boolean).join(" ")}`;
  const description = [emojiLineScore(p), "", ...mapLines(p), "", `⭐ **MVP:** ${[w.emoji, p.mvpNum !== undefined ? `#${p.mvpNum}` : "", p.mvp].filter(Boolean).join(" ")}${p.mvpRating !== undefined ? ` · ${Rating.fmt(p.mvpRating)} rating` : ""}`].join("\n");
  const color = hex(w.colour);
  return {
    author: { name: clip(topLine(p), 256) },
    title: clip(title, LIMITS.title), description: clip(description, LIMITS.description), url: `${scheduleLink(siteUrl)}#${encodeURIComponent(p.id)}`,
    ...(color !== undefined ? { color } : {}),
    ...(logos.has(w.id) ? { thumbnail: { url: `${base(siteUrl)}/logos/${encodeURIComponent(w.id)}.png?v=${logos.get(w.id)}` } } : {}),
    footer: { text: [p.sim !== undefined ? `📅 ${simDateText(p.sim)}` : "", "Full results on the Schedule page"].filter(Boolean).join(" · ") },
  };
}

/** One embed for a day's group standings: each group that has played, in standings order. */
export function standingsEmbed(d: StandingsPost, siteUrl = SITE_URL): Embed {
  const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "±0");
  const blocks = d.groups.map((g) => [`**${g.title}**`, ...g.rows.map((r, i) =>
    `**${i + 1}.** ${[r.emoji, r.name].filter(Boolean).join(" ")} **${r.w}–${r.l}** (${signed(r.diff)} ${Math.abs(r.diff) === 1 ? "map" : "maps"})`)].join("\n"));
  return {
    title: clip(`📊 ${d.competition} groups after Day ${d.day}`, LIMITS.title),
    description: clip(blocks.join("\n\n"), LIMITS.description), url: scheduleLink(siteUrl),
  };
}

// ---- Sending --------------------------------------------------------------------------------------------------------------

/** Discord's webhook limits: embed title 256, description 4096, 6000 characters per message, 10 embeds per message. */
export const LIMITS = { title: 256, description: 4096, perMessage: 6000, embeds: 10 } as const;
export function clip(s: string, n: number): string { return s.length <= n ? s : `${s.slice(0, n - 1)}…`; }

const size = (e: Embed) => e.title.length + e.description.length + (e.author?.name.length ?? 0) + (e.footer?.text.length ?? 0);
export function chunkEmbeds(embeds: Embed[]): Embed[][] {
  const out: Embed[][] = [];
  let cur: Embed[] = [], n = 0;
  for (const e of embeds) {
    if (cur.length && (cur.length >= LIMITS.embeds || n + size(e) > LIMITS.perMessage)) { out.push(cur); cur = []; n = 0; }
    cur.push(e); n += size(e);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** The request body: mentions switched off, so a name can never ping anyone. */
export function payloadOf(embeds: Embed[]) { return { allowed_mentions: { parse: [] as never[] }, embeds }; }

/** Sends one message; returns the HTTP status. A 429 waits for Discord's retry_after and tries again (a few times). */
export type Send = (embeds: Embed[]) => Promise<number>;
export function webhookSender(url: string, fetchFn: typeof fetch = fetch, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))): Send {
  return async (embeds) => {
    const body = JSON.stringify(payloadOf(embeds));
    for (let attempt = 0; ; attempt++) {
      const r = await fetchFn(url, { method: "POST", headers: { "content-type": "application/json" }, body });
      if (r.status !== 429 || attempt >= 4) return r.status;
      const j = (await r.json().catch(() => ({}))) as { retry_after?: number };
      await wait(Math.ceil((j.retry_after ?? 1) * 1000) + 250);
    }
  };
}

export interface AnnounceRun { file: AnnounceFile; sent: number; log: string[]; stop: boolean }

/** Posts what is due, oldest first: the finished matches, then the standings whose time (4:20 PM Eastern) has come.
 * A result is marked posted only after Discord accepted it. A refused webhook (401/403/404) stops the run. */
export async function announce(a: AnnounceFile, send: Send, now: number, siteUrl = SITE_URL, logos: Map<string, string> = new Map()): Promise<AnnounceRun> {
  const file: AnnounceFile = { ...a, posted: { ...a.posted }, pending: [...a.pending], pendingDays: [...a.pendingDays] };
  const log: string[] = [];
  let sent = 0, stop = false;
  const refused = (s: number) => s === 401 || s === 403 || s === 404;
  const ready = file.pending.filter((p) => p.endMs <= now && !file.posted[p.id]);
  // One message per match (2026-12-18): Discord folds embeds that share a link into one, so two results sent together
  // showed as one. Each embed also links to its own match on the Schedule page.
  for (const group of ready.map((p) => [matchEmbed(p, siteUrl, logos)])) {
    const ids = ready.splice(0, group.length).map((p) => p.id);
    const s = await send(group);
    if (s >= 200 && s < 300) {
      const at = new Date(now).toISOString();
      for (const id of ids) file.posted[id] = at;
      file.pending = file.pending.filter((p) => !ids.includes(p.id));
      sent += ids.length; log.push(`Posted ${ids.length} match result${ids.length === 1 ? "" : "s"}.`);
    } else { log.push(`Discord refused the match results (HTTP status ${s}); the next run tries again.`); stop = refused(s); break; }
  }
  if (!stop && !file.pending.some((p) => p.endMs <= now)) for (const d of file.pendingDays.filter((x) => x.dueMs <= now)) {
    const s = await send([standingsEmbed(d, siteUrl)]);
    if (s >= 200 && s < 300) {
      file.posted[d.id] = new Date(now).toISOString();
      file.pendingDays = file.pendingDays.filter((x) => x.id !== d.id);
      sent++; log.push(`Posted the standings (${d.id}).`);
    } else { log.push(`Could not post the standings (HTTP status ${s}); the next run tries again.`); stop = refused(s); break; }
  }
  return { file, sent, log, stop };
}

/** Marks everything waiting as posted and sends nothing (run once before going live, so old matches are not posted). */
export function baseline(a: AnnounceFile, now: number): AnnounceFile {
  const at = new Date(now).toISOString(), posted = { ...a.posted };
  for (const p of a.pending) posted[p.id] = at;
  for (const d of a.pendingDays) posted[d.id] = at;
  return { v: 1, posted, pending: [], pendingDays: [] };
}

// ---- The daily standings (Contenders groups) -------------------------------------------------------------------------------


/** The standings post for one Contenders group day: every group that played that day, counting only matches that had ended
 * by 4:20 PM Eastern (`endMs` per match id); a match still going then is left out, as in the Blaseball league. Returns null
 * on a day with no group matches (semifinal and final days). */
export function groupDayPost(season: Season, results: Map<string, { wins1: number; wins2: number; endMs: number }>, date: string,
  teams: Map<string, { name: string; emoji: string }>, coin: (key: string) => Rng): StandingsPost | null {
  const day = season.dates.indexOf(date);
  const todays = season.matches.filter((m) => m.date === date && /^Group /.test(m.stage));
  if (day < 0 || !todays.length) return null;
  const due = standingsDue(date);
  const counted = (m: Match): Match => { const r = results.get(m.id); return r && r.endMs <= due ? { ...m, result: { wins1: r.wins1, wins2: r.wins2 } } : { ...m, result: undefined }; };
  const groups: StandingsPost["groups"] = [];
  for (const { code, name: rname } of REGIONS_SHOWN) for (const g of ["A", "B"] as const) {
    if (!todays.some((m) => m.region === code && m.stage === `Group ${g}`)) continue;
    const played = season.matches.filter((m) => m.region === code && m.stage === `Group ${g}` && m.date <= date).map(counted);
    if (!played.some((m) => m.result)) continue;
    const rows = groupStandings(season.groups[code]![g], played, coin(`${code}|${g}`)).map((r) => {
      const t = teams.get(r.team);
      return { id: r.team, name: t?.name ?? r.team, emoji: t?.emoji ?? "", w: r.wins, l: r.losses, diff: r.diff };
    });
    groups.push({ title: `${rname} Group ${g}`, rows });
  }
  return groups.length ? { id: `day|Contenders|${date}`, dueMs: due, competition: season.name ?? "Contenders Season 0", day: day + 1, groups } : null;
}

/** The Olympics standings at 4:20 PM on a group day: every group with a result by then, "Group A" to "Group D". */
export function olympicsDayPost(season: Season, results: Map<string, { wins1: number; wins2: number; endMs: number }>, date: string,
  teams: Map<string, { name: string; emoji: string }>, coin: (key: string) => Rng): StandingsPost | null {
  const day = season.dates.indexOf(date), groups0 = season.olyGroups;
  if (day < 0 || !groups0 || !season.matches.some((m) => m.date === date && /^Group /.test(m.stage))) return null;
  const due = standingsDue(date);
  const counted = (m: Match): Match => { const r = results.get(m.id); return r && r.endMs <= due ? { ...m, result: { wins1: r.wins1, wins2: r.wins2 } } : { ...m, result: undefined }; };
  const groups: StandingsPost["groups"] = [];
  for (const g of ["A", "B", "C", "D"] as const) {
    const played = season.matches.filter((m) => m.stage === `Group ${g}` && m.date <= date).map(counted);
    if (!played.some((m) => m.result)) continue;
    const rows = groupStandings(groups0[g], played, coin(`OLY|${g}`)).map((r) => {
      const t = teams.get(r.team);
      return { id: r.team, name: t?.name ?? r.team, emoji: t?.emoji ?? "", w: r.wins, l: r.losses, diff: r.diff };
    });
    groups.push({ title: `Group ${g}`, rows });
  }
  return groups.length ? { id: `day|Olympics|${date}`, dueMs: due, competition: season.name ?? "Olympics", day: day + 1, groups } : null;
}
