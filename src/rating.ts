// The player map rating (commissioner, 2026-12-27): the site's own formula (site/rating.js), loaded here so the stats data,
// the Archive and the Discord posts use exactly the same numbers as the pages.
import "../site/rating.js";
import type { LiveMap, LiveMatch } from "./live.js";

interface RatingApi {
  rate(role: string, v: number[], minutes: number, result: number): number;
  ofMap(x: LiveMap): [number[], number[]];
  avg(list: number[]): number | null;
  fmt(r: number | null | undefined): string;
}
export const Rating = (globalThis as unknown as { Rating: RatingApi }).Rating;

/** Each player's rating on every map of a match, by side and name, in map order. */
export function matchRatings(m: LiveMatch): [Map<string, number[]>, Map<string, number[]>] {
  const out: [Map<string, number[]>, Map<string, number[]>] = [new Map(), new Map()];
  for (const x of m.m) {
    const r = Rating.ofMap(x);
    [x.l1, x.l2].forEach((names, s) => names.forEach((n, i) => {
      const l = out[s as 0 | 1].get(n) ?? [];
      l.push(r[s]![i]!);
      out[s as 0 | 1].set(n, l);
    }));
  }
  return out;
}
