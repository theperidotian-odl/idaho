// Hero picks (commissioner, 2026-12-16): each player plays ONE hero per map, chosen from their signature heroes (Hero 1-3 on
// the Players tab) and the slot they play (Damage 1 ... Support 2). Shown on the Live Games scoreboard. The pick does NOT
// change results: the Sig Heroes bonus (ratings.ts sigFactor) is worked out exactly as before, and the picks use their own
// random numbers, never the match's, so every match plays out the same as without them.
//
// Rules (defaults offered 2026-12-16):
//  1. Signature heroes in the meta for the player's slot: one is rolled each map, Hero 1 : Hero 2 : Hero 3 = 3 : 2 : 1.
//  2. None of those: a random meta hero for the slot (commissioner 2026-12-16: "hero within subrole that matches the
//     player's signature heroes, then hero within subrole").
//  3. Only if the slot has no meta hero left: the highest-listed off-meta signature hero of the role, else any hero of the role.
//  4. No hero twice on one team (both teams may play it). A clash goes to whoever lists the hero higher; the other picks
//     again from what is left, by the same rules.
import type { Rng } from "../rng.js";
import type { Player, Role, SubRole } from "./types.js";

/** Every hero's role, as the Hero meta tab lists them (Damage, Support and Tank blocks). Names are the tab's spellings. */
export const HERO_ROLES: Record<string, Role> = {
  Anran: "Damage", Ashe: "Damage", Bastion: "Damage", Cassidy: "Damage", Echo: "Damage", Emre: "Damage", Freja: "Damage",
  Genji: "Damage", Hanzo: "Damage", Junkrat: "Damage", Mei: "Damage", Pharah: "Damage", Reaper: "Damage", Shion: "Damage",
  Sierra: "Damage", Sojourn: "Damage", "Soldier 76": "Damage", Sombra: "Damage", Symmetra: "Damage", Torbjorn: "Damage",
  Tracer: "Damage", Vendetta: "Damage", Venture: "Damage", Widowmaker: "Damage",
  Ana: "Support", Baptiste: "Support", Brigitte: "Support", Illari: "Support", "Jetpack Cat": "Support", Juno: "Support",
  Kiriko: "Support", Lifeweaver: "Support", Lucio: "Support", Mercy: "Support", Mizuki: "Support", Moira: "Support",
  Wuyang: "Support", Zenyatta: "Support",
  Domina: "Tank", Doomfist: "Tank", Dva: "Tank", Hazard: "Tank", "Junker Queen": "Tank", Mauga: "Tank", Orisa: "Tank",
  Ramattra: "Tank", Reinhardt: "Tank", Roadhog: "Tank", Sigma: "Tank", Winston: "Tank", "Wrecking Ball": "Tank", Zarya: "Tank",
};

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A hero name as the Hero meta tab spells it ("junkerqueen", "D.Va" -> "Junker Queen", "Dva"), or the name as typed if unknown. */
export function heroName(raw: string, heroMeta: Record<string, string>): string {
  const k = key(raw);
  for (const n of Object.keys(heroMeta)) if (key(n) === k) return n;
  for (const n of Object.keys(HERO_ROLES)) if (key(n) === k) return n;
  return raw.trim();
}

export function heroRole(hero: string): Role | undefined {
  const k = key(hero);
  for (const [n, r] of Object.entries(HERO_ROLES)) if (key(n) === k) return r;
  return undefined;
}

const WEIGHTS = [3, 2, 1];

/** One team's heroes for one map: `players[i]` plays `slots[i]`. Returns a hero name per player ("" if there is no hero at all).
 *  `sigFirst` (scrims, commissioner 2026-12-31): with no meta signature hero for the slot, take any signature hero of the
 *  role, from either sub-role or off the meta, before a hero the player does not list. */
export function pickHeroes(players: Player[], slots: readonly SubRole[], heroMeta: Record<string, string>, rng: Rng, sigFirst = false): string[] {
  const sig = players.map((p) => [...new Set(p.heroes.map((h) => heroName(h, heroMeta)).filter(Boolean))]);
  const taken = new Set<string>();
  const roleOf = (i: number): Role => (slots[i]!.split(" ")[0] as Role);
  // What each player would pick with nothing taken yet; its place in their list decides clashes (lower wins).
  const choose = (i: number): { hero: string; rank: number } => {
    const slot = slots[i]!, list = sig[i]!;
    const meta = list.map((h, r) => ({ h, r })).filter((x) => heroMeta[x.h] === slot && !taken.has(x.h));
    if (meta.length) {
      const tot = meta.reduce((s, x) => s + (WEIGHTS[x.r] ?? 1), 0);
      let u = rng() * tot;
      for (const x of meta) { u -= WEIGHTS[x.r] ?? 1; if (u < 0) return { hero: x.h, rank: x.r }; }
      return { hero: meta[meta.length - 1]!.h, rank: meta[meta.length - 1]!.r };
    }
    if (sigFirst) {
      const own = list.map((h, r) => ({ h, r })).filter((x) => heroRole(x.h) === roleOf(i) && !taken.has(x.h));
      if (own.length) {
        const tot = own.reduce((s, x) => s + (WEIGHTS[x.r] ?? 1), 0);
        let u = rng() * tot;
        for (const x of own) { u -= WEIGHTS[x.r] ?? 1; if (u < 0) return { hero: x.h, rank: x.r }; }
        return { hero: own[own.length - 1]!.h, rank: own[own.length - 1]!.r };
      }
    }
    // Then any meta hero for the slot (commissioner 2026-12-16: "hero within subrole" comes before anything else).
    let pool = Object.keys(heroMeta).filter((h) => heroMeta[h] === slot && !taken.has(h));
    if (!pool.length) { // the slot has no meta hero left: an off-meta signature hero of the role, else any hero of the role
      const own = list.findIndex((h) => heroRole(h) === roleOf(i) && !heroMeta[h] && !taken.has(h));
      if (own >= 0) return { hero: list[own]!, rank: own };
      pool = Object.keys(HERO_ROLES).filter((h) => HERO_ROLES[h] === roleOf(i) && !taken.has(h));
    }
    pool.sort((a, b) => a.localeCompare(b));
    return { hero: pool.length ? pool[Math.floor(rng() * pool.length)]! : "", rank: 9 };
  };
  const want = players.map((_, i) => choose(i));
  const out: string[] = players.map(() => "");
  // Settle in order of how high each player lists their pick (then slot order), so the higher listing keeps a clashing hero.
  const order = players.map((_, i) => i).sort((a, b) => want[a]!.rank - want[b]!.rank || a - b);
  for (const i of order) {
    const w = want[i]!.hero && !taken.has(want[i]!.hero) ? want[i]! : choose(i);
    out[i] = w.hero;
    if (w.hero) taken.add(w.hero);
  }
  return out;
}
