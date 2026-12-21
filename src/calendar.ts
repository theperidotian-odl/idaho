// The simulation calendar (commissioner, 2026-12-10): the Command Center's Calendar tab maps real time to the sim's own
// date, which the site shows in the header, on live match cards, and uses for player ages and OWL eligibility.
//
// Calendar tab: Real start (ET) | Sim start | Competition | Stage | Notes. From each row's real start, the sim clock runs
// at real speed from its sim start until the next row begins, so a row can jump the sim ahead (several sim days can fall
// in one real day). Before the first row there is no sim date.
// Match rows (commissioner, 2026-12-10: the OWL 2018-19 matches live in this tab too): a row with Team 1 filled is a match
// (F Week, G Match type, H Team 1, I Team 2; its sim time in Sim start, its Real start blank until known). Match rows never
// move the sim clock and are never warned about. Neither are planned rows (Sim start filled, Real start still blank): they
// start moving the clock once a real start is filled in.
// Run: npm run calendar -- <output path>   (needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID)
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom, type SheetsApi } from "./sheet/api.js";

/** real: the real moment (ms); sim: the sim moment, as ms of a clock with no time zone (read it as UTC). */
export interface CalRow { real: number; sim: number; competition: string; stage: string }

/** "2026-12-10 0:00", "2026-12-10", "12/10/2026 8:00 AM", "12/10/2026 13:30:00" -> [y, m, d, h, min] or null. */
export function parseWhen(s: string): [number, number, number, number, number] | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?)?$/i.exec(t);
  let y: number, mo: number, d: number, h = 0, mi = 0, ap: string | undefined;
  if (m) { y = +m[1]!; mo = +m[2]!; d = +m[3]!; h = +(m[4] ?? 0); mi = +(m[5] ?? 0); ap = m[6]; }
  else {
    m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?)?$/i.exec(t);
    if (!m) return null;
    mo = +m[1]!; d = +m[2]!; y = +m[3]!; h = +(m[4] ?? 0); mi = +(m[5] ?? 0); ap = m[6];
  }
  if (ap) { h = h % 12 + (/pm/i.test(ap) ? 12 : 0); }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  return [y, mo, d, h, mi];
}

/** A wall-clock time in New York -> the real moment (ms), daylight saving included. */
export function easternToMs(y: number, mo: number, d: number, h: number, mi: number): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = (ms: number) => {
    const p: Record<string, number> = {};
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
      .formatToParts(new Date(ms)).forEach((x) => { if (x.type !== "literal") p[x.type] = +x.value; });
    return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - ms;
  };
  return guess - off(guess - off(guess));
}

export function parseCalendar(rows: string[][]): { rows: CalRow[]; warnings: string[] } {
  const [head = [], ...body] = rows, warnings: string[] = [];
  const col = (h: string) => head.findIndex((x) => x.trim().toLowerCase().startsWith(h));
  const c = { real: col("real start"), sim: col("sim start"), comp: col("competition"), stage: col("stage"), team1: col("team 1") };
  if (c.real < 0 || c.sim < 0) throw new Error("The Calendar tab needs the columns Real start (ET) and Sim start.");
  const out: CalRow[] = [];
  body.forEach((r, i) => {
    const rs = (r[c.real] ?? "").trim(), ss = (r[c.sim] ?? "").trim();
    if (!rs && !ss) return;
    if (c.team1 >= 0 && (r[c.team1] ?? "").trim()) return; // a match row, not a clock anchor
    if (!rs) return; // a planned row (sim date only, real start not set yet): not a clock anchor until it has one
    const a = parseWhen(rs), b = parseWhen(ss);
    if (!a || !b) { warnings.push(`Calendar tab row ${i + 2}: can't read "${rs}" / "${ss}" as dates (use 2026-12-18 8:00).`); return; }
    out.push({ real: easternToMs(...a), sim: Date.UTC(b[0], b[1] - 1, b[2], b[3], b[4]), competition: (r[c.comp] ?? "").trim(), stage: (r[c.stage] ?? "").trim() });
  });
  out.sort((x, y) => x.real - y.real);
  return { rows: out, warnings };
}

/** The sim moment at a real moment, or null before the calendar starts. */
export function simAt(rows: CalRow[], real: number): number | null {
  let row: CalRow | null = null;
  for (const r of rows) if (r.real <= real) row = r;
  return row ? row.sim + (real - row.real) : null;
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error("Give the path to write, e.g. npm run calendar -- _site/calendar.json");
  const sheet: SheetsApi = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? ""));
  const { rows, warnings } = parseCalendar(await sheet.getValues("Calendar!A1:Z3000"));
  for (const w of warnings) console.log(`::warning::${w}`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ rows }) + "\n");
  console.log(`Wrote ${rows.length} calendar rows to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
