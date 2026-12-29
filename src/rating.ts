// The player map rating (commissioner, 2026-12-27): the site's own formula (site/rating.js), loaded here so the stats data,
// the Archive and the Discord posts use exactly the same numbers as the pages.
// Each competition's own averages (commissioner, 2026-12-28) come from its finished official maps in data/results; deploys add
// them to the site's rating.js (npm run ratingbase -- _site/rating.js). Contenders Season 0 keeps the fixed averages.
import "../site/rating.js";
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { LiveMap, LiveMatch } from "./live.js";

type Base = Record<string, number[]>;
interface RatingApi {
  ROLE: string[];
  AVG: Base;
  base(comp?: string): Base;
  setBase(b: Record<string, Base>): void;
  rate(role: string, v: number[], minutes: number, result: number, comp?: string): number;
  ofMap(x: LiveMap, comp?: string): [number[], number[]];
  avg(list: number[]): number | null;
  fmt(r: number | null | undefined): string;
}
export const Rating = (globalThis as unknown as { Rating: RatingApi }).Rating;

/** The competition that keeps the fixed averages (they were worked out from it). */
export const FIXED = "Contenders Season 0";
/** A new competition's averages count as if it also had this many Season 0 maps, so its first maps don't swing. */
export const LEAN = 20;
const compOf = (m: Pick<LiveMatch, "label">): string => m.label.split(" · ")[0]!;

/** Each competition's own averages per 10 minutes, by role, from its finished maps. */
export function baselines(matches: LiveMatch[]): Record<string, Base> {
  const acc: Record<string, { maps: number; min: number; t: Base }> = {};
  for (const m of matches) {
    const c = compOf(m);
    if (c === FIXED) continue;
    for (const x of m.m) {
      const a = (acc[c] ??= { maps: 0, min: 0, t: { Damage: [0, 0, 0, 0, 0, 0], Tank: [0, 0, 0, 0, 0, 0], Support: [0, 0, 0, 0, 0, 0] } });
      const min = (x.e - x.s) / 60000;
      a.maps += 1; a.min += min;
      for (let s = 0; s < 2; s++) for (let i = 0; i < 6; i++) {
        const t = a.t[Rating.ROLE[i]!]!;
        for (const f of x.f ?? []) for (let k = 0; k < 6; k++) t[k]! += f[2 + (s * 6 + i) * 6 + k]!;
      }
    }
  }
  const out: Record<string, Base> = {};
  for (const [c, a] of Object.entries(acc)) {
    out[c] = {};
    for (const role of ["Damage", "Tank", "Support"]) {
      // Per player and 10 minutes (two players per role per side, so four per map), leaning on Season 0 by LEAN maps.
      out[c]![role] = Rating.AVG[role]!.map((d, k) => {
        const own = a.min ? (a.t[role]![k]! * 10) / (4 * a.min) : d;
        const v = (a.maps * own + LEAN * d) / (a.maps + LEAN);
        return k < 3 ? Math.round(v * 100) / 100 : Math.round(v);
      });
    }
  }
  return out;
}

/** Every finished official match in data/results. */
export function officialMatches(dir = "data/results"): LiveMatch[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".json.gz")).sort()
    .map((f) => JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")) as LiveMatch);
}

// Load the competitions' averages once, so every rating worked out here matches the pages.
Rating.setBase(baselines(officialMatches()));

/** Each player's rating on every map of a match, by side and name, in map order. */
export function matchRatings(m: LiveMatch): [Map<string, number[]>, Map<string, number[]>] {
  const out: [Map<string, number[]>, Map<string, number[]>] = [new Map(), new Map()];
  for (const x of m.m) {
    const r = Rating.ofMap(x, compOf(m));
    [x.l1, x.l2].forEach((names, s) => names.forEach((n, i) => {
      const l = out[s as 0 | 1].get(n) ?? [];
      l.push(r[s]![i]!);
      out[s as 0 | 1].set(n, l);
    }));
  }
  return out;
}

// npm run ratingbase -- _site/rating.js : add the competitions' averages to the deployed rating.js.
if (process.argv[1]?.endsWith("rating.ts") && process.argv[2]) {
  const b = baselines(officialMatches());
  appendFileSync(process.argv[2], "\n// Added on deploy (src/rating.ts): each competition's own averages.\nRating.setBase(" + JSON.stringify(b) + ");\n");
  console.log(`rating averages for ${Object.keys(b).join(", ") || "no new competitions"}`);
}
