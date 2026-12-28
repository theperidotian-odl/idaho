// One-off check (commissioner 2026-12-28): would today's two Flash Lux matches have gone differently if Choihyobin and shu
// had had their signature heroes? Replays them with the SAME seed, twice: once with their Hero 1-3 blank (should give the
// saved result, as a check), once with Hero 1-3 as the sheet has them now. Writes nothing; prints map winners and scores only.
import { createHash } from "node:crypto";
import { GoogleSheetsApi, parseServiceAccountKey, sheetIdFrom } from "./sheet/api.js";
import { loadLeague } from "./engine/data.js";
import { currentSeason, playSeason } from "./official.js";
import { loadLocks } from "./locks.js";
import { teamsFromSheet } from "./teams.js";
import type { League } from "./engine/types.js";
import type { LiveMatch } from "./live.js";

const IDS = (process.env.REPLAY_IDS ?? "S1-KR-A-1-1,S1-KR-A-2-2").split(",");
const NAMES = (process.env.REPLAY_PLAYERS ?? "Choihyobin,shu").split(",");

async function main(): Promise<void> {
  const key = parseServiceAccountKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
  const sheet = new GoogleSheetsApi(sheetIdFrom(process.env.COMMAND_CENTER_SHEET_ID ?? ""), key);
  const secret = createHash("sha256").update(key.private_key).digest("hex");
  let league = await loadLeague(sheet);
  const { draw, ...season } = await currentSeason(sheet);
  if (draw) league = (await import("./draw.js")).withFrozenRosters(league, draw);
  const names = new Map((await teamsFromSheet(sheet)).teams.map((t) => [t.id, t.name]));
  const saved = loadLocks(secret);
  const locks = new Map([...saved].filter(([id]) => !IDS.includes(id)));
  for (const n of NAMES) { const p = league.players.find((x) => x.name === n); console.log(`${n}: Hero 1-3 now ${p?.heroes.join(", ") || "(blank)"}; Sub-role override ${p?.subRoleOverride || "(blank)"}`); }
  const blank: League = { ...league, players: league.players.map((p) => NAMES.includes(p.name) ? { ...p, heroes: [] } : p) };
  const line = (m: LiveMatch) => `${m.t1.n} ${m.m.filter((x) => x.w === 1).length}-${m.m.filter((x) => x.w === 2).length} ${m.t2.n} | ` +
    m.m.map((x) => `${x.map} ${x.sc?.join("-") ?? ""} ${x.w === 1 ? m.t1.id : x.w === 2 ? m.t2.id : "draw"}` + (x.h1 && x.h2 ? ` [${pick(m, x)}]` : "")).join("; ");
  const pick = (m: LiveMatch, x: LiveMatch["m"][number]) => [...x.l1.map((p, i) => [p, x.h1![i]]), ...x.l2.map((p, i) => [p, x.h2![i]])].filter(([p]) => NAMES.includes(p!)).map(([p, h]) => `${p} ${h}`).join(", ");
  const run = (lg: League) => new Map(playSeason(season, lg, secret, names, () => {}, locks).filter((p) => IDS.includes(p.match.id)).map((p) => [p.match.id, p.live]));
  const a = run(blank), b = run(league);
  for (const id of IDS) {
    const s = saved.get(id), x = a.get(id), y = b.get(id);
    console.log(`\n${id}`);
    if (s) console.log(`  saved (as played):     ${line(s)}`);
    if (x) console.log(`  replay, heroes blank:  ${line(x)}`);
    if (y) console.log(`  replay, heroes filled: ${line(y)}`);
  }
}
main().catch((e: unknown) => { console.error(e); process.exit(1); });
