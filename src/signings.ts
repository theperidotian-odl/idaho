// Manager credit for OWL signings (commissioner, 2026-12-27). OWL teams can sign players from teams a person manages
// ("Manned" teams), and the manager can't stop it. Each signing earns the manager a star next to their name on Team Rosters,
// and the player's pop-up says where they came from: "Signed to OWL from <manager> · <logo> <team>", with the team's
// branding on the day of the signing (a later rebrand doesn't change it).
//
// Stars: one 💫 per player signed; three 💫 make a ⭐, three ⭐ a 🌟, three 🌟 a 🌠, three 🌠 a 🌌 (81 players). 🌌 has no cap.
// The stars follow the manager (by name), not the team. Counting started with the first OWL signings (Jan 2): nothing is
// backdated.
//
// How a signing is found: data/signings.json keeps, for every player, the club team and its manager as last seen. When a
// player last seen on a managed Contenders team is now on an OWL team, that is a signing. The first run only takes the
// snapshot. The match job runs this (src/jobcli.ts) and commits the file, so the sheet can never take a signing away.
//   npm run signings -- build <site folder>     writes signings.json and the frozen logos for the site
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { BrandTeam } from "./teams.js";
import { TEAM_LOGOS_FOLDER, driveList, isPng } from "./logos.js";
import { serviceAccountToken, type ServiceAccountKey } from "./sheet/api.js";

export const SIGNINGS_FILE = "data/signings.json";
export const SIGNING_LOGOS = "data/signings";

/** A team as it looked on the day of a signing. `logo` is a file in data/signings (blank: no logo then). */
export interface FrozenTeam { code: string; name: string; emoji: string; primary: string; secondary: string; logo: string }
export interface Signing { id: string; name: string; manager: string; from: FrozenTeam; to: string; toName: string; at: string }
export interface Seen { club: string; manager: string }
export interface Signings { v: 1; started: string; seen: Record<string, Seen>; signings: Signing[] }

export function emptySignings(): Signings { return { v: 1, started: "", seen: {}, signings: [] }; }
export function loadSignings(file = SIGNINGS_FILE): Signings { return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as Signings : emptySignings(); }
export function saveSignings(s: Signings, file = SIGNINGS_FILE): void { writeFileSync(file, JSON.stringify(s, null, 1) + "\n"); }

const LADDER = ["💫", "⭐", "🌟", "🌠", "🌌"];
/** The stars for `n` signings, biggest first: 14 -> 🌟⭐💫💫. 🌌 (81) keeps adding with no cap. */
export function stars(n: number): string {
  if (!(n > 0)) return "";
  let s = LADDER[4]!.repeat(Math.floor(n / 81)), rest = n % 81;
  for (let i = 3; i >= 0; i--) { const v = 3 ** i; s += LADDER[i]!.repeat(Math.floor(rest / v)); rest %= v; }
  return s;
}

export type ClubPlayer = { id: string; name: string; clubTeam: string };

/** Compares the players' clubs with the snapshot. Returns the new snapshot and the signings it found. `logoFor` gives the
 *  frozen logo file for a team code (or "" when there is none). The first run (no `started`) only takes the snapshot. */
export async function findSignings(was: Signings, players: ClubPlayer[], teams: BrandTeam[], now: Date, logoFor: (code: string) => Promise<string>): Promise<{ next: Signings; added: Signing[] }> {
  const byName = new Map(teams.map((t) => [t.name, t]));
  const added: Signing[] = [], seen: Record<string, Seen> = {};
  for (const p of players) {
    if (!p.id) continue;
    const team = byName.get(p.clubTeam);
    seen[p.id] = { club: p.clubTeam, manager: team?.manager ?? "" };
    const old = was.seen[p.id], from = old ? byName.get(old.club) : undefined;
    if (!was.started || !old || !old.manager || !team || team.competition !== "OWL" || old.club === p.clubTeam) continue;
    if (from && from.competition === "OWL") continue;
    added.push({
      id: p.id, name: p.name, manager: old.manager, to: team.id, toName: team.name, at: now.toISOString(),
      from: from ? { code: from.id, name: from.name, emoji: from.emoji, primary: from.primary, secondary: from.secondary, logo: await logoFor(from.id) }
        : { code: "", name: old.club, emoji: "", primary: "", secondary: "", logo: "" },
    });
  }
  return { next: { v: 1, started: was.started || now.toISOString(), seen, signings: [...was.signings, ...added] }, added };
}

/** What the site needs: each manager's count and stars, and each signed player's marks (newest last). */
export function siteSignings(s: Signings): { managers: Record<string, { n: number; stars: string }>; players: Record<string, Omit<Signing, "id">[]> } {
  const managers: Record<string, { n: number; stars: string }> = {}, players: Record<string, Omit<Signing, "id">[]> = {};
  for (const x of s.signings) {
    const m = (managers[x.manager] ??= { n: 0, stars: "" });
    m.n++; m.stars = stars(m.n);
    const { id, ...rest } = x;
    (players[id] ??= []).push(rest);
  }
  return { managers, players };
}

/** Copies a team's logo (CODE.png in the Team logos folder) to data/signings/CODE-YYYYMMDD.png, so the mark keeps the logo of
 *  the day. Returns the file name, or "" when the team has no logo or Drive can't be read (the mark then uses the emoji). */
export function driveLogoSaver(key: ServiceAccountKey, now: Date, warn: (s: string) => void): (code: string) => Promise<string> {
  let files: Promise<{ auth: Record<string, string>; ids: Map<string, string> }> | null = null;
  return async (code) => {
    try {
      files ??= serviceAccountToken(key, "https://www.googleapis.com/auth/drive.readonly").then(async (t) => {
        const auth = { authorization: `Bearer ${t.value}` };
        const list = await driveList(TEAM_LOGOS_FOLDER, auth, "Team logos");
        return { auth, ids: new Map(list.map((f) => [f.name.trim().toUpperCase(), f.id])) };
      });
      const { auth, ids } = await files, id = ids.get(`${code.toUpperCase()}.PNG`);
      if (!id) return "";
      const res = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, { headers: auth });
      const buf = Buffer.from(await res.arrayBuffer());
      if (!res.ok || !isPng(buf)) return "";
      const name = `${code.toUpperCase()}-${now.toISOString().slice(0, 10).replace(/-/g, "")}.png`;
      mkdirSync(SIGNING_LOGOS, { recursive: true });
      writeFileSync(join(SIGNING_LOGOS, name), buf);
      return name;
    } catch (e) { warn(`OWL signings: could not save ${code}'s logo (${e instanceof Error ? e.message : String(e)}); the mark uses its emoji.`); return ""; }
  };
}

function build(out: string): void {
  const s = loadSignings();
  writeFileSync(join(out, "signings.json"), JSON.stringify(siteSignings(s)) + "\n");
  const files = [...new Set(s.signings.map((x) => x.from.logo).filter(Boolean))];
  if (files.length) mkdirSync(join(out, "signlogos"), { recursive: true });
  for (const f of files) if (existsSync(join(SIGNING_LOGOS, f))) copyFileSync(join(SIGNING_LOGOS, f), join(out, "signlogos", f));
  console.log(`Wrote ${s.signings.length} OWL signings from managed teams to ${join(out, "signings.json")}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    if (process.argv[2] !== "build" || !process.argv[3]) throw new Error("Use: npm run signings -- build <site folder>");
    build(process.argv[3]);
  } catch (e) { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); }
}
