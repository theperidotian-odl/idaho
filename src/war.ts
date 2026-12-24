// Hidden WAR, wins (maps) above replacement (commissioner 2026-12-24). It helps the roster shuffle judge players; it is never
// published: the site never reads the column, and this job prints counts only (the Actions logs are public).
//
// Built the way MLB's WAR is (FanGraphs / Baseball-Reference, unified replacement level since 2013):
//  1. Runs to wins. MLB turns events into runs and runs into wins. Here, maps are the wins: a linear fit over every hidden map
//     finds how much each stat (per minute, team 1 minus team 2) moves the chance of winning that map.
//  2. Above average at the same position. A player's stat rates are compared with the average player of their role (MLB
//     compares fielding with the position's average and adds a positional adjustment; one role average per role does both).
//     Maps above average = maps played x the fit's value of (player's rates - role average).
//  3. Replacement level. A team of replacement players wins 29.4% of its maps (MLB: a .294 team). So the league holds
//     (0.500 - 0.294) WAR per team-map, split evenly by role, since every team plays 2 of each. Each map a player plays adds
//     their share: (0.500 - 0.294) / 6 = 0.0343 WAR. An average player over the 60-map sample is worth about +2.1 WAR,
//     the same "average regular is about 2 WAR" as MLB.
//  4. A season stat. MLB's WAR is counted per season and summed for a career, with no fading of old seasons. This column is
//     the current season's WAR. It is rewritten when the job runs again.
//
// Sample (commissioner 2026-12-24): official match stats only, plus HIDDEN matches with every player who is 13 or older on the
// current sim date, so everyone has a fair sample. Hidden matches are never saved, shown, or added to stats, history or
// chemistry. Every player gets SAMPLE_MAPS maps in all: their official maps (Season 0's stats), then hidden maps up to that.
// Hidden teams are random 2 tank / 2 damage / 2 support line-ups from the whole league (one replacement level for the league,
// as in MLB), on random maps from the match pool, with every player at even form.
//
// Run: npm run war   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID; writes the Players tab's "WAR" column)
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom, type SheetsApi } from "./sheet/api.js";
import { loadLeague } from "./engine/data.js";
import { fightMap, MODE_ORDER } from "./engine/match.js";
import { subRole } from "./engine/ratings.js";
import type { League, Player, Role } from "./engine/types.js";
import { makeRng, type Rng } from "./rng.js";
import { parseCalendar, simAt } from "./calendar.js";
import { rulesAt } from "./official.js";

export const SAMPLE_MAPS = 60;
export const REPLACEMENT = 0.294;
const ROLES: Role[] = ["Damage", "Tank", "Support"];
const KEYS = ["elims", "assists", "deaths", "damage", "healing", "mitigated"] as const;
const SEASON0_STATS = "data/archive/contenders-s0/stats.json";

/** One player's totals: maps, minutes and the six stats. */
export interface Totals { maps: number; min: number; v: number[] }
const empty = (): Totals => ({ maps: 0, min: 0, v: [0, 0, 0, 0, 0, 0] });

/** Official match totals by player name, from the frozen Season 0 stats ([.., maps, minutes, E, A, D, dmg, heal, mit, won]). */
export function officialTotals(path = SEASON0_STATS): Map<string, Totals> {
  const out = new Map<string, Totals>();
  let data: { players: { n: string; r: number[][] }[] };
  try { data = JSON.parse(readFileSync(path, "utf8")); } catch { return out; }
  for (const p of data.players) {
    const t = out.get(p.n) ?? empty();
    for (const r of p.r) { t.maps += r[3]!; t.min += r[4]!; for (let j = 0; j < 6; j++) t.v[j]! += r[5 + j]!; }
    out.set(p.n, t);
  }
  return out;
}

/** Solves A x = b (small, dense) by Gaussian elimination with a little ridge so a flat stat can't blow it up. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length, M = A.map((row, i) => [...row.map((v, j) => v + (i === j ? 1e-9 * (A[i]![i]! || 1) : 0)), b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    const d = M[c]![c]! || 1e-12;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r]![c]! / d; for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!; }
  }
  return M.map((row, i) => row[n]! / (row[i]! || 1e-12));
}

/** Hidden maps: random line-ups from `pool` until everyone has `need` maps. Returns each player's hidden totals and the map
 * rows for the fit: (team 1 - team 2 per-minute stat sums, result for team 1: 1 win, 0 loss, 0.5 draw). */
export function hiddenMaps(pool: Player[], need: Map<string, number>, league: League, rng: Rng) {
  const totals = new Map<string, Totals>(), rows: { x: number[]; y: number }[] = [];
  const left = new Map(pool.map((p) => [p.id, need.get(p.id) ?? 0]));
  const byRole = new Map(ROLES.map((r) => [r, pool.filter((p) => p.role === r)]));
  const maps = league.maps.filter((m) => m.inPool && MODE_ORDER.includes(m.mode));
  if (!maps.length) throw new Error("The Maps tab has no map in the match pool.");
  const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; };
  let guard = 0;
  while ([...left.values()].some((v) => v > 0)) {
    if (++guard > 100000) throw new Error("Hidden maps did not finish.");
    // Players who still need maps go first; others fill in only where a role runs short, and a filler's map isn't counted
    // (so every player ends with exactly their sample).
    const picks = new Map<Role, Player[]>();
    let cap = Infinity, needy = 0;
    for (const r of ROLES) {
      const all = byRole.get(r)!, want = shuffle(all.filter((p) => left.get(p.id)! > 0)), rest = shuffle(all.filter((p) => left.get(p.id)! <= 0));
      picks.set(r, [...want, ...rest]);
      cap = Math.min(cap, Math.floor(all.length / 2));
      needy = Math.max(needy, Math.ceil(want.length / 2));
    }
    let teams = Math.min(cap, needy + (needy % 2));
    teams -= teams % 2;
    if (teams < 2) throw new Error("Not enough players in each role for hidden maps.");
    const line = (t: number) => {
      const two = (r: Role) => picks.get(r)!.slice(t * 2, t * 2 + 2).sort((a, b) => (subRole(a, league.heroMeta).endsWith("1") ? 0 : 1) - (subRole(b, league.heroMeta).endsWith("1") ? 0 : 1));
      return [...two("Damage"), ...two("Tank"), ...two("Support")];
    };
    for (let t = 0; t < teams; t += 2) {
      const l1 = line(t), l2 = line(t + 1), info = maps[Math.floor(rng() * maps.length)]!;
      const r = fightMap(info.mode, info, "Hidden 1", "Hidden 2", l1, l2, league, rng);
      const min = (r.dur ?? 600) / 60, sums = [Array(6).fill(0) as number[], Array(6).fill(0) as number[]];
      r.simStats!.forEach((side, s) => side.forEach(({ line: ln }, i) => {
        const p = (s === 0 ? l1 : l2)[i]!;
        KEYS.forEach((k, j) => { sums[s]![j]! += ln[k]; });
        if (left.get(p.id)! <= 0) return;
        const tt = totals.get(p.id) ?? empty();
        tt.maps += 1; tt.min += min;
        KEYS.forEach((k, j) => { tt.v[j]! += ln[k]; });
        totals.set(p.id, tt);
        left.set(p.id, left.get(p.id)! - 1);
      }));
      rows.push({ x: sums[0]!.map((v, j) => (v - sums[1]![j]!) / min), y: r.winner === 1 ? 1 : r.winner === 2 ? 0 : 0.5 });
    }
  }
  return { totals, rows };
}

/** The linear weights: each stat's value, per minute of team differential, in map wins. */
export function fitWeights(rows: { x: number[]; y: number }[]): { b: number[]; correct: number } {
  const A = KEYS.map(() => KEYS.map(() => 0)), c = KEYS.map(() => 0);
  for (const { x, y } of rows) for (let i = 0; i < 6; i++) { c[i]! += x[i]! * (y - 0.5); for (let j = 0; j < 6; j++) A[i]![j]! += x[i]! * x[j]!; }
  const b = solve(A, c);
  const decided = rows.filter((r) => r.y !== 0.5);
  const correct = decided.filter((r) => (r.x.reduce((s, v, i) => s + v * b[i]!, 0) > 0) === (r.y === 1)).length / (decided.length || 1);
  return { b, correct };
}

/** WAR for every player with a sample: maps above the role average plus replacement level per map played. */
export function warOf(players: Player[], totals: Map<string, Totals>, b: number[]): Map<string, number> {
  const out = new Map<string, number>(), perMap = (0.5 - REPLACEMENT) / 6;
  for (const role of ROLES) {
    const ps = players.filter((p) => p.role === role && (totals.get(p.id)?.min ?? 0) > 0);
    const sum = empty();
    for (const p of ps) { const t = totals.get(p.id)!; sum.min += t.min; sum.maps += t.maps; t.v.forEach((v, j) => { sum.v[j]! += v; }); }
    const avg = sum.v.map((v) => v / (sum.min || 1));
    for (const p of ps) {
      const t = totals.get(p.id)!;
      // The fit turns a team's per-minute stat edge into win chance, so a player's per-minute edge over the role average,
      // over the minutes they played (counted in average-length maps), is the maps they won above average.
      const avgMapMin = sum.min / (sum.maps || 1);
      const aboveAvg = t.v.reduce((s, v, j) => s + b[j]! * (v - avg[j]! * t.min), 0) / avgMapMin;
      out.set(p.id, aboveAvg + t.maps * perMap);
    }
  }
  return out;
}

/** Birthday on or before the sim date minus 13 years. */
export function oldEnough(birthday: string, simDay: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return false;
  const cut = `${Number(simDay.slice(0, 4)) - 13}${simDay.slice(4)}`;
  return birthday <= cut;
}

export async function runWar(sheet: SheetsApi, secret: string, now = Date.now(), log = console.log): Promise<Map<string, number>> {
  const league = { ...(await loadLeague(sheet)), ...rulesAt(now) };
  const raw = await sheet.getValues("Players!A1:AZ2000");
  const head = raw[0] ?? [], col = (h: string) => head.indexOf(h);
  let cal: ReturnType<typeof parseCalendar>["rows"] = [];
  try { cal = parseCalendar(await sheet.getValues("Calendar!A1:Z3000")).rows; } catch { /* no Calendar tab: use today's date */ }
  const sim = simAt(cal, now);
  const simDay = sim === null ? new Date(now).toISOString().slice(0, 10) : new Date(sim).toISOString().slice(0, 10);
  const birthday = new Map(raw.slice(1).map((r) => [r[col("ID")] ?? "", r[col("Birthday")] ?? ""]));
  const pool = league.players.filter((p) => oldEnough(birthday.get(p.id) ?? "", simDay));

  const official = officialTotals(), byName = new Map<string, Totals>();
  for (const p of pool) { const t = official.get(p.name); if (t) byName.set(p.id, t); }
  const need = new Map(pool.map((p) => [p.id, Math.max(0, SAMPLE_MAPS - (byName.get(p.id)?.maps ?? 0))]));
  const { totals: hidden, rows } = hiddenMaps(pool, need, league, makeRng(`war|${secret}|${simDay}`));
  const { b, correct } = fitWeights(rows);
  const totals = new Map<string, Totals>();
  for (const p of pool) {
    const t = empty();
    for (const s of [byName.get(p.id), hidden.get(p.id)]) if (s) { t.maps += s.maps; t.min += s.min; s.v.forEach((v, j) => { t.v[j]! += v; }); }
    totals.set(p.id, t);
  }
  const war = warOf(pool, totals, b);
  log(`WAR: ${pool.length} players aged 13+ on sim ${simDay}, ${byName.size} with official maps, ${rows.length} hidden maps; the fit calls ${Math.round(correct * 100)}% of decided maps.`);
  return war;
}

/** Writes the "WAR" column of the Players tab (adds the heading after the last one if missing). Blank for players without a sample. */
export async function writeWar(sheet: SheetsApi, war: Map<string, number>): Promise<number> {
  const raw = await sheet.getValues("Players!A1:AZ2000");
  const head = raw[0] ?? [];
  let c = head.indexOf("WAR");
  if (c < 0) { c = head.length; await sheet.setValues(`Players!${colName(c)}1`, [["WAR"]]); }
  const idCol = head.indexOf("ID");
  const values = raw.slice(1).map((r) => { const w = war.get(r[idCol] ?? ""); return [w === undefined ? "" : Math.round(w * 10) / 10]; });
  if (values.length) await sheet.setValues(`Players!${colName(c)}2:${colName(c)}${values.length + 1}`, values);
  return values.filter((v) => v[0] !== "").length;
}

export function colName(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

async function main(): Promise<void> {
  const keyText = process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "", idText = process.env.COMMAND_CENTER_SHEET_ID ?? "";
  if (!keyText || !idText) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID are needed.");
  const key = parseServiceAccountKey(keyText);
  const sheet = new GoogleSheetsApi(sheetIdFrom(idText), key);
  const secret = createHash("sha256").update(key.private_key).digest("hex");
  const war = await runWar(sheet, secret);
  console.log(`WAR written for ${await writeWar(sheet, war)} players.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
