// Which scrim hours the Live Games page needs (site/live.js, scrimSection): it shows every scrim still to end, each team's
// latest started one, and the 14 newest others under "Earlier scrims". An hour holding any of those is kept whole, so its file
// never changes once played and browsers can keep it.
import type { Scrim } from "./scrims.js";

export const EARLIER_SHOWN = 14;

export function scrimSlots(all: Scrim[], now: number): [number, Scrim[]][] {
  const byStart = all.slice().sort((a, b) => a.live.s - b.live.s);
  const latest = new Map<string, Scrim>();
  for (const s of byStart) if (s.live.s <= now) latest.set(s.team, s);
  const keep = new Set<number>(byStart.filter((s) => s.live.e > now || latest.get(s.team) === s).map((s) => s.at));
  byStart.filter((s) => s.live.e <= now && latest.get(s.team) !== s).slice(-EARLIER_SHOWN).forEach((s) => keep.add(s.at));
  return [...keep].sort((a, b) => a - b).map((at) => [at, all.filter((s) => s.at === at)]);
}
