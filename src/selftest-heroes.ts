// Hero picks (src/engine/heroes.ts) and hero icon file names (src/heroicons.ts).
import assert from "node:assert/strict";
import { heroName, pickHeroes } from "./engine/heroes.js";
import { SUB_ROLES, type Player } from "./engine/types.js";
import { heroKey, pickHeroIcons } from "./heroicons.js";
import { makeRng } from "./rng.js";

const meta: Record<string, string> = { Genji: "Damage 1", Tracer: "Damage 1", Cassidy: "Damage 2", Widowmaker: "Damage 2", Winston: "Tank 1",
  Reinhardt: "Tank 1", Dva: "Tank 2", Zarya: "Tank 2", Lucio: "Support 1", Ana: "Support 2", Kiriko: "Support 2", Mercy: "", Sombra: "", "Junker Queen": "", "Soldier 76": "" };
const pl = (name: string, role: Player["role"], heroes: string[]): Player => ({ id: name, name, nation: "", region: "", role, clubTeam: "T", olympicsTeam: "",
  maxElims: 1, maxAssists: 1, maxDeaths: 1, maxDamage: 1, maxHealing: 1, maxMitigated: 1, heroes, subRoleOverride: "" });

assert.equal(heroName("junkerqueen", meta), "Junker Queen");
assert.equal(heroName("D.Va", meta), "Dva");
assert.equal(heroKey("Soldier 76"), "soldier76");

// 1: meta signature heroes rolled 3:2:1. Genji (Hero 1) and Tracer (Hero 3) both in the meta for Damage 1: about 3:1.
const team = [pl("a", "Damage", ["Genji", "Sombra", "Tracer"]), pl("b", "Damage", ["Sombra", "Soldier 76"]), pl("c", "Tank", ["Winston"]),
  pl("d", "Tank", ["Junkerqueen"]), pl("e", "Support", ["Soldier 76"]), pl("f", "Support", ["Ana", "Kiriko"])];
let genji = 0;
for (let i = 0; i < 4000; i++) { const h = pickHeroes(team, SUB_ROLES, meta, makeRng(`h|${i}`)); if (h[0] === "Genji") genji++;
  assert.equal(new Set(h).size, 6, "no hero twice on a team");
  assert.equal(meta[h[1]!], "Damage 2", "2: a meta Damage 2 hero"); assert.equal(h[2], "Winston"); assert.equal(meta[h[3]!], "Tank 2");
  assert.equal(h[4], "Lucio", "3: no support signature hero -> a meta hero for Support 1");
}
assert.ok(genji > 2800 && genji < 3200, `Hero 1 : Hero 3 should be about 3:1 (Genji ${genji} of 4000)`);

// 4: a clash goes to whoever lists the hero higher.
const clash = [pl("a", "Damage", ["Tracer"]), pl("b", "Damage", ["Cassidy"]), pl("c", "Tank", ["Winston"]), pl("d", "Tank", ["Dva"]),
  pl("e", "Support", ["Mercy", "Ana"]), pl("f", "Support", ["Ana"])];
for (let i = 0; i < 200; i++) {
  const h = pickHeroes(clash, SUB_ROLES, meta, makeRng(`c|${i}`));
  assert.equal(h[5], "Ana"); assert.equal(h[4], "Lucio", "Mercy is off-meta, so the Support 1 meta hero");
}
// Clashes can only happen off-meta (a meta hero belongs to one slot): with no Damage meta, both want Sombra; same listing,
// so slot order decides and the other takes their next off-meta hero.
const noDmg = { ...meta, Genji: "", Tracer: "", Cassidy: "", Widowmaker: "", Echo: "" };
const clash3 = [pl("a", "Damage", ["Sombra"]), pl("b", "Damage", ["Sombra", "Echo"]), pl("c", "Tank", ["Winston"]), pl("d", "Tank", ["Dva"]),
  pl("e", "Support", ["Lucio"]), pl("f", "Support", ["Ana"])];
for (let i = 0; i < 50; i++) {
  const h = pickHeroes(clash3, SUB_ROLES, noDmg, makeRng(`d|${i}`));
  assert.equal(h[0], "Sombra"); assert.equal(h[1], "Echo");
}

// Sub-role first: a Damage 1 player whose only meta signature hero is Damage 2's Widowmaker plays a Damage 1 meta hero
// or an off-meta one of theirs, never Widowmaker.
const sub = [pl("a", "Damage", ["Widowmaker", "Sombra"]), pl("b", "Damage", ["Cassidy"]), pl("c", "Tank", ["Winston"]), pl("d", "Tank", ["Dva"]),
  pl("e", "Support", ["Lucio"]), pl("f", "Support", ["Ana"])];
for (let i = 0; i < 200; i++) assert.ok(["Genji", "Tracer"].includes(pickHeroes(sub, SUB_ROLES, meta, makeRng(`s|${i}`))[0]!));
// A slot with no meta hero at all: off-meta signature hero of the role.
const noMeta = { ...meta, Genji: "", Tracer: "" };
for (let i = 0; i < 50; i++) assert.equal(pickHeroes(sub, SUB_ROLES, noMeta, makeRng(`n|${i}`))[0], "Sombra");
const sub2 = [pl("a", "Damage", ["Widowmaker", "Cassidy"]), ...sub.slice(1)];
for (let i = 0; i < 200; i++) assert.ok(["Genji", "Tracer"].includes(pickHeroes(sub2, SUB_ROLES, meta, makeRng(`t|${i}`))[0]!));

// Icon files.
const { picked, warnings } = pickHeroIcons([{ id: "1", name: "Soldier 76.png", mimeType: "image/png" }, { id: "2", name: "Dva.PNG", mimeType: "image/png" },
  { id: "3", name: "notes.txt", mimeType: "text/plain" }, { id: "4", name: "Genjii.png", mimeType: "image/png" }]);
assert.deepEqual(picked.map((p) => p.key), ["soldier76", "dva", "genjii"]);
assert.equal(warnings.length, 2);
console.log("hero picks OK");
