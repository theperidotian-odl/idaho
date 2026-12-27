// Tests manager credit for OWL signings (src/signings.ts) and auto-subs (src/autosub.ts).
import assert from "node:assert/strict";
import { emptySignings, findSignings, siteSignings, stars } from "./signings.js";
import { planSubs, regionCode, type SubPlayer } from "./autosub.js";
import type { BrandTeam } from "./teams.js";

// The ladder: three of a kind make the next one up; 🌌 has no cap.
assert.equal(stars(0), "");
assert.equal(stars(1), "💫");
assert.equal(stars(3), "⭐");
assert.equal(stars(14), "🌟⭐💫💫");
assert.equal(stars(81), "🌌");
assert.equal(stars(242), "🌌🌌🌠🌠🌟🌟⭐⭐💫💫");
assert.equal(stars(243), "🌌🌌🌌");
assert.equal(stars(400), "🌌🌌🌌🌌🌠🌠🌟🌟⭐💫");

const team = (id: string, name: string, competition: string, region: string, manager = ""): BrandTeam => ({ id, name, emoji: "⚪", primary: "#112233", secondary: "#445566", competition, region, manager });
const teams = [team("TL", "Team Liquid", "Contenders", "AMER", "Peri"), team("SW", "Second Wind", "Contenders", "AMER"), team("LA", "OWL Los Angeles", "OWL", "AMER"), team("FLY", "FlyQuest", "Contenders", "AMER", "Peri")];
const t0 = new Date(Date.UTC(2027, 0, 2, 20)), logo = async (c: string) => `${c}-20270102.png`;

(async () => {
  // First run: only the snapshot, even if someone is already on an OWL team.
  const first = await findSignings(emptySignings(), [{ id: "1", name: "A", clubTeam: "Team Liquid" }, { id: "2", name: "B", clubTeam: "Second Wind" }, { id: "3", name: "C", clubTeam: "OWL Los Angeles" }, { id: "4", name: "D", clubTeam: "FlyQuest" }], teams, t0, logo);
  assert.equal(first.added.length, 0, "nothing is backdated");
  // A from a managed team, B from an NPC team, D from another of Peri's teams.
  const next = await findSignings(first.next, [{ id: "1", name: "A", clubTeam: "OWL Los Angeles" }, { id: "2", name: "B", clubTeam: "OWL Los Angeles" }, { id: "3", name: "C", clubTeam: "OWL Los Angeles" }, { id: "4", name: "D", clubTeam: "OWL Los Angeles" }], teams, t0, logo);
  assert.deepEqual(next.added.map((x) => x.name), ["A", "D"], "only players from managed teams count");
  assert.equal(next.added[0]!.from.logo, "TL-20270102.png");
  assert.equal(next.added[0]!.from.name, "Team Liquid");
  // The team rebrands later: the mark keeps the old name.
  const renamed = teams.map((t) => (t.id === "TL" ? { ...t, name: "Liquid Gold" } : t));
  const later = await findSignings(next.next, [{ id: "1", name: "A", clubTeam: "OWL Los Angeles" }], renamed, t0, logo);
  assert.equal(later.added.length, 0);
  const site = siteSignings(later.next);
  assert.deepEqual(site.managers, { Peri: { n: 2, stars: "💫💫" } }, "stars follow the manager across teams");
  assert.equal(site.players["1"]![0]!.from.name, "Team Liquid", "frozen branding");

  // Auto-subs: Team Liquid lost a tank to OWL and has one tank left.
  assert.equal(regionCode("North America"), "AMER");
  let row = 1;
  const p = (name: string, role: string, club: string, o: Partial<SubPlayer> = {}): SubPlayer => ({ row: ++row, id: name, name, role, region: "AMER", club, heroes: 3, birthday: "2000-01-01", sub: false, ...o });
  const roster = [p("T1", "Tank", "Team Liquid"), p("D1", "Damage", "Team Liquid"), p("D2", "Damage", "Team Liquid"), p("S1", "Support", "Team Liquid"), p("S2", "Support", "Team Liquid")];
  const pool = [p("FreeTank", "Tank", ""), p("EuTank", "Tank", "", { region: "Europe" }), p("NoHero", "Tank", "", { heroes: 0 }), p("Taken", "Tank", "Second Wind"), p("Young", "Tank", "", { birthday: "2006-01-01" }), p("FreeDps", "Damage", "")];
  const tl = teams.filter((t) => t.id !== "FLY");
  const plan = planSubs([...roster, ...pool], tl, next.next, () => 0.99);
  assert.deepEqual(plan.map((x) => [x.name, x.club, x.sub]), [["FreeTank", "Team Liquid", "Ⓢ"]], "one teamless AMER tank with heroes, old enough");
  // Second Wind is short too but lost nobody to OWL; an NPC team never gets subs.
  assert.equal(planSubs([p("X", "Tank", "Second Wind"), p("Y", "Tank", "")], tl, next.next, () => 0).filter((x) => x.team === "Second Wind").length, 0);
  // The sub stays while needed, and goes once a replacement tank is signed.
  const sub = p("FreeTank2", "Tank", "Team Liquid", { sub: true });
  assert.equal(planSubs([...roster, sub], tl, next.next, () => 0).length, 0, "sub stays");
  const gone = planSubs([...roster, sub, p("NewTank", "Tank", "Team Liquid")], tl, next.next, () => 0);
  assert.deepEqual(gone.map((x) => [x.name, x.club, x.sub]), [["FreeTank2", "", ""]], "sub leaves after a replacement");
  // Nobody to pick: a warning, no change.
  const none = planSubs(roster, tl, next.next, () => 0);
  assert.equal(none.length, 1); assert.equal(none[0]!.row, 0);
  console.log("signings OK");
})().catch((e) => { console.error(e); process.exit(1); });
