// Auto-subs for managed teams (commissioner, 2026-12-27). When an OWL team signs a player from a managed Contenders team and
// the manager hasn't signed a replacement before the team's next Contenders match, a random player plays for the team as a
// sub. Rosters freeze at each Contenders draw (src/draw.ts), so the subs are added just before a draw is saved.
//  - Only when the team can't field 2 tanks, 2 damage and 2 supports without one.
//  - The sub is a player with no club team, from the team's region, in the missing role, with signature heroes (players
//    without Hero 1-3 aren't used on rosters), old enough for Contenders.
//  - The sub goes on the team in the Players tab (Club team) with "Ⓢ" in the "Auto sub" column, and is marked Ⓢ on Team
//    Rosters. They stay until the team can field the role without them (the manager signed a replacement): then their Club
//    team and Auto sub cells are cleared. Their matches count in the history and chemistry like anyone's.
//  - To keep a sub for good, clear their Auto sub cell: they become an ordinary player of the team.
import type { SheetsApi } from "./sheet/api.js";
import type { BrandTeam } from "./teams.js";
import type { Signings } from "./signings.js";
import { FREE_AGENT_BORN_BEFORE } from "./players.js";

export const SUB_COL = "Auto sub";
export const SUB_MARK = "Ⓢ";
const ROLES = ["Tank", "Damage", "Support"] as const;

/** The Teams tab's region codes, and the words a Players tab Region cell may use for them. */
const REGION_WORDS: Record<string, string[]> = {
  AMER: ["amer", "americas", "america", "north america", "south america", "na", "sa", "latam", "brazil"],
  EMEA: ["emea", "europe", "eu", "middle east", "africa"],
  KR: ["kr", "korea", "south korea"],
  PAC: ["pac", "pacific", "asia", "apac", "oceania", "china", "japan", "sea"],
};
export function regionCode(s: string): string {
  const w = s.trim().toLowerCase();
  for (const [code, words] of Object.entries(REGION_WORDS)) if (w === code.toLowerCase() || words.includes(w)) return code;
  return s.trim().toUpperCase();
}

export interface SubPlayer { row: number; id: string; name: string; role: string; region: string; club: string; heroes: number; birthday: string; sub: boolean }
export interface SubChange { row: number; name: string; team: string; club: string; sub: string; why: string }

/** The changes to make: subs to add (random, from `rand`) and subs no longer needed. Only managed Contenders teams that
 *  have lost a player to OWL get subs; a sub already on a team is let go only when the team can field the role without them. */
export function planSubs(players: SubPlayer[], teams: BrandTeam[], s: Signings, rand: () => number): SubChange[] {
  const lost = new Set(s.signings.flatMap((x) => [x.from.code, x.from.name]));
  const out: SubChange[] = [], taken = new Set<number>();
  for (const t of teams) {
    if (t.competition !== "Contenders") continue;
    const mine = players.filter((p) => p.club === t.name);
    for (const role of ROLES) {
      const regulars = mine.filter((p) => p.role === role && !p.sub).length;
      const subs = mine.filter((p) => p.role === role && p.sub);
      let need = Math.max(0, 2 - regulars);
      for (const p of subs) {
        if (need > 0) { need--; continue; }
        out.push({ row: p.row, name: p.name, team: t.name, club: "", sub: "", why: `${t.name} can field two ${role.toLowerCase()} players without them` });
      }
      if (!need || !t.manager || !lost.has(t.id) && !lost.has(t.name)) continue;
      const pool = players.filter((p) => !p.club && !taken.has(p.row) && p.role === role && p.heroes > 0 && regionCode(p.region) === regionCode(t.region) &&
        (!p.birthday || p.birthday < FREE_AGENT_BORN_BEFORE));
      for (; need > 0 && pool.length; need--) {
        const p = pool.splice(Math.floor(rand() * pool.length), 1)[0]!;
        taken.add(p.row);
        out.push({ row: p.row, name: p.name, team: t.name, club: t.name, sub: SUB_MARK, why: `${t.name} is short of a ${role.toLowerCase()} player after an OWL signing` });
      }
      if (need > 0) out.push({ row: 0, name: "", team: t.name, club: "", sub: "", why: `no teamless ${role.toLowerCase()} player in ${t.region} to sub for ${t.name}` });
    }
  }
  return out;
}

const colLetters = (i: number): string => { let s = ""; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

/** Reads the Players tab, plans the subs and writes them (Club team + Auto sub cells). Returns what changed. */
export async function applySubs(sheet: SheetsApi, teams: BrandTeam[], s: Signings, rand: () => number): Promise<{ changes: SubChange[]; warnings: string[] }> {
  const [head = [], ...rows] = await sheet.getValues("Players!A1:BZ2000");
  const col = (h: string) => head.findIndex((x) => x.trim() === h);
  const c = { id: col("ID"), name: col("Name"), role: col("Role"), region: col("Region"), club: col("Club team"), birthday: col("Birthday"), h1: col("Hero 1"), h2: col("Hero 2"), h3: col("Hero 3") };
  if (c.name < 0 || c.club < 0 || c.role < 0) throw new Error("The Players tab is missing the Name, Role or Club team column.");
  let cSub = col(SUB_COL);
  const get = (r: string[], i: number) => (i < 0 ? "" : (r[i] ?? "").trim());
  const players: SubPlayer[] = rows.map((r, i) => ({
    row: i + 2, id: get(r, c.id), name: get(r, c.name), role: get(r, c.role), region: get(r, c.region), club: get(r, c.club),
    heroes: [c.h1, c.h2, c.h3].filter((x) => get(r, x)).length, birthday: get(r, c.birthday), sub: !!get(r, cSub),
  })).filter((p) => p.name);
  const plan = planSubs(players, teams, s, rand);
  const changes = plan.filter((x) => x.row), warnings = plan.filter((x) => !x.row).map((x) => `Auto-sub: ${x.why}.`);
  if (changes.length && cSub < 0) {
    cSub = head.reduce((a, h, i) => (h.trim() ? i : a), -1) + 1;
    await sheet.setValues(`Players!${colLetters(cSub)}1`, [[SUB_COL]]);
  }
  for (const x of changes) {
    await sheet.setValues(`Players!${colLetters(c.club)}${x.row}`, [[x.club]]);
    await sheet.setValues(`Players!${colLetters(cSub)}${x.row}`, [[x.sub]]);
  }
  return { changes, warnings };
}
