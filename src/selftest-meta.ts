// Tests the Meta Heroes data: slot order, heroes A-Z, heroes without a slot left out.
import assert from "node:assert/strict";
import { metaFromRows, META_SLOTS } from "./meta.js";
const { slots, warnings } = metaFromRows([["Hero", "Sub-Role"], ["Tracer", "Damage 1"], ["Genji", "Damage 1"], ["Mauga"], ["Ana", "Support 2"], ["X", "Flex"]]);
assert.deepEqual(slots.map((s) => s.slot), META_SLOTS);
assert.deepEqual(slots[0]!.heroes, ["Genji", "Tracer"]);
assert.deepEqual(slots[5]!.heroes, ["Ana"]);
assert.ok(slots.every((s) => !s.heroes.includes("Mauga")));
assert.equal(warnings.length, 1);
console.log("meta heroes OK");
