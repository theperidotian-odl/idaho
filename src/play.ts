// Plays one test match between two teams from the Command Center and prints it map by map.
// Run: npm run play -- "Team one" "Team two" [test seed]. Needs GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID.
// The seed here is a throwaway test seed, never the league's private one. Ratings are not printed (the logs are public).
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } from "./sheet/api.js";
import { loadLeague } from "./engine/data.js";
import { playMatch, type MapResult } from "./engine/match.js";
import { makeRng } from "./rng.js";
import { easternDay, formsForDay } from "./engine/tick.js";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function detail(m: MapResult, t1: string, t2: string): string {
  if (m.rounds) return `rounds ${m.rounds.map((r) => (r === 1 ? t1 : t2)).join(", ")}`;
  if (m.push) return `${t1} ${m.push[0]} m | ${t2} ${m.push[1]} m`;
  const a = (x: MapResult["attack1"]) => (x ? `${x.progress.join(" + ")}${x.time ? `, ${mmss(x.time)} banked` : ""}` : "");
  return `${t1} ${a(m.attack1)} | ${t2} ${a(m.attack2)}`;
}

async function main(): Promise<void> {
  const [t1, t2, seed = `test|${Date.now()}`] = process.argv.slice(2);
  if (!t1 || !t2) throw new Error('Name two teams: npm run play -- "Australia" "Korea"');
  const keyText = process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "", idText = process.env.COMMAND_CENTER_SHEET_ID ?? "";
  if (!keyText || !idText) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON and COMMAND_CENTER_SHEET_ID are needed.");
  const league = await loadLeague(new GoogleSheetsApi(sheetIdFrom(idText), parseServiceAccountKey(keyText)));
  const m = playMatch(t1, t2, league, makeRng(seed), "fights", formsForDay(seed, easternDay(Date.now()), makeRng));
  console.log(`${t1} vs ${t2} (test seed "${seed}")`);
  for (const x of m.maps) {
    const who = x.winner === 1 ? t1 : x.winner === 2 ? t2 : "draw";
    console.log(`Map ${x.n}${x.tiebreak ? " (tiebreak)" : ""}: ${x.mode}, ${x.map}: ${who}. ${detail(x, t1, t2)}`);
    console.log(`   ${t1}: ${x.lineup1.join(", ")}`);
    console.log(`   ${t2}: ${x.lineup2.join(", ")}`);
  }
  console.log(`Result: ${m.winner === 1 ? t1 : t2} wins ${Math.max(m.wins1, m.wins2)}-${Math.min(m.wins1, m.wins2)}`);
}

main().catch((e: unknown) => { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
