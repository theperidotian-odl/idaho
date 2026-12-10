// Reads everything the match engine needs from the Command Center tabs: Players, Role weights, Hero meta, Maps, Line-ups.
// Columns are found by their header text, so adding or moving a column in the sheet does not break the job.
import type { SheetsApi } from "../sheet/api.js";
import { SUB_ROLES, type League, type LineupRow, type MapInfo, type Mode, type Player, type Role, type RoleWeights, type SubRole } from "./types.js";

const ROLES: Role[] = ["Damage", "Tank", "Support"];
const MODES: Mode[] = ["Control", "Assault", "Hybrid", "Escort", "Push", "Flashpoint"];

/** Turns a tab (header row first) into objects keyed by header. Throws if a needed header is missing. */
function table(tab: string, rows: string[][], need: string[]): Record<string, string>[] {
  const [head = [], ...body] = rows;
  const idx = new Map(head.map((h, i) => [h.trim(), i]));
  const missing = need.filter((h) => !idx.has(h));
  if (missing.length) throw new Error(`The ${tab} tab has no column called: ${missing.join(", ")}`);
  return body.map((r) => Object.fromEntries([...idx].map(([h, i]) => [h, (r[i] ?? "").trim()])));
}

function num(tab: string, what: string, text: string): number {
  if (text === "") return 0;
  const n = Number(text.replace(/,/g, ""));
  if (!Number.isFinite(n)) throw new Error(`${tab} tab: "${text}" in ${what} is not a number.`);
  return n;
}

export function parseLeague(t: { players: string[][]; weights: string[][]; heroMeta: string[][]; maps: string[][]; lineups: string[][] }): League {
  const players: Player[] = table("Players", t.players, ["ID", "Name", "Role", "Club team", "Olympics team", "Max Elims", "Max Assists", "Max Deaths", "Max Damage", "Max Healing", "Max Mitigated"])
    .filter((r) => r["ID"] && r["Name"])
    .map((r) => {
      const role = r["Role"] as Role;
      if (!ROLES.includes(role)) throw new Error(`Players tab: ${r["Name"]} has the role "${r["Role"]}" (expected Damage, Tank or Support).`);
      const n = (h: string) => num("Players", `${h} for ${r["Name"]}`, r[h] ?? "");
      return {
        id: r["ID"]!, name: r["Name"]!, nation: r["Nation"] ?? "", region: r["Region"] ?? "", role,
        clubTeam: r["Club team"] ?? "", olympicsTeam: r["Olympics team"] ?? "",
        maxElims: n("Max Elims"), maxAssists: n("Max Assists"), maxDeaths: n("Max Deaths"),
        maxDamage: n("Max Damage"), maxHealing: n("Max Healing"), maxMitigated: n("Max Mitigated"),
        ...("Median Elims" in r ? { med: { elims: n("Median Elims"), assists: n("Median Assists"), deaths: n("Median Deaths"), damage: n("Median Damage"), healing: n("Median Healing"), mitigated: n("Median Mitigated") } } : {}),
        heroes: [r["Hero 1"] ?? "", r["Hero 2"] ?? "", r["Hero 3"] ?? ""].filter(Boolean),
        subRoleOverride: r["Sub-role override"] ?? "",
      };
    });

  const weights = {} as Record<Role, RoleWeights>;
  for (const r of table("Role weights", t.weights, ["Role", "Elims (x)", "Assists (x)", "Deaths (x)", "Damage (÷)", "Healing (÷)", "Mitigated (÷)"])) {
    if (!ROLES.includes(r["Role"] as Role)) continue;
    const n = (h: string) => num("Role weights", `${h} for ${r["Role"]}`, r[h] ?? "");
    weights[r["Role"] as Role] = { elims: n("Elims (x)"), assists: n("Assists (x)"), deaths: n("Deaths (x)"), damage: n("Damage (÷)"), healing: n("Healing (÷)"), mitigated: n("Mitigated (÷)") };
  }
  const noWeights = ROLES.filter((r) => !weights[r]);
  if (noWeights.length) throw new Error(`The Role weights tab has no row for: ${noWeights.join(", ")}`);

  const heroMeta: Record<string, string> = {};
  for (const r of table("Hero meta", t.heroMeta, ["Hero", "Sub-Role"])) if (r["Hero"]) heroMeta[r["Hero"]] = r["Sub-Role"] ?? "";

  const maps: MapInfo[] = table("Maps", t.maps, ["Map", "Mode", "Distance 1", "Distance 2", "Distance 3", "In match pool"])
    .filter((r) => r["Map"])
    .map((r) => {
      const mode = r["Mode"] as Mode;
      if (!MODES.includes(mode)) throw new Error(`Maps tab: ${r["Map"]} has the mode "${r["Mode"]}".`);
      const distances = ["Distance 1", "Distance 2", "Distance 3"].map((h) => num("Maps", `${h} for ${r["Map"]}`, r[h] ?? "")).filter((d) => d > 0);
      if ((mode === "Hybrid" && distances.length < 2) || (mode === "Escort" && distances.length < 3)) {
        throw new Error(`Maps tab: ${r["Map"]} (${mode}) is missing distances.`);
      }
      const lo = num("Maps", `Min speed for ${r["Map"]}`, r["Min speed"] ?? ""), hi = num("Maps", `Max speed for ${r["Map"]}`, r["Max speed"] ?? "");
      const opt = (h: string) => num("Maps", `${h} for ${r["Map"]}`, r[h] ?? "");
      const capture = opt("Point capture (s)"), pauses: [number, number, number] = [opt("Pause 1 (s)"), opt("Pause 2 (s)"), opt("Door (s)")];
      return { name: r["Map"]!, mode, distances, inPool: /^y/i.test(r["In match pool"] ?? ""), ...(lo > 0 && hi >= lo ? { speeds: [lo, hi] as [number, number] } : {}),
        ...(capture > 0 ? { capture } : {}), ...(pauses.some((v) => v > 0) ? { pauses } : {}) };
    });

  const [lhead = []] = t.lineups;
  const mapCols = lhead.slice(3).map((h) => h.trim()).filter(Boolean);
  const lineups: LineupRow[] = table("Line-ups", t.lineups, ["Team", "Slot", "Lineup"])
    .filter((r) => r["Team"] && r["Slot"])
    .map((r) => {
      if (!(SUB_ROLES as readonly string[]).includes(r["Slot"]!)) throw new Error(`Line-ups tab: ${r["Team"]} has the slot "${r["Slot"]}".`);
      const byMap: Record<string, string> = {};
      for (const m of mapCols) if (r[m]) byMap[m] = r[m]!;
      return { team: r["Team"]!, slot: r["Slot"] as SubRole, lineup: r["Lineup"] ?? "", byMap };
    });

  return { players, weights, heroMeta, maps, lineups };
}

export async function loadLeague(sheet: SheetsApi): Promise<League> {
  const [players, weights, heroMeta, maps, lineups] = await Promise.all([
    sheet.getValues("Players!A1:Z2000"),
    sheet.getValues("'Role weights'!A1:G20"),
    sheet.getValues("'Hero meta'!A1:B200"),
    sheet.getValues("Maps!A1:H200"),
    sheet.getValues("'Line-ups'!A1:Z2000"),
  ]);
  return parseLeague({ players, weights, heroMeta, maps, lineups });
}
