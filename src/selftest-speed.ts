// Tests the faster-loading pieces: which scrim hours the site keeps, the file fingerprints, and the smaller logo copies.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { siteLogo, SITE_LOGO_PX } from "./logos.js";
import { scrimSlots } from "./scrimslots.js";
import type { Scrim } from "./scrims.js";
import { versions } from "./versions.js";

// Two teams, one scrim each per hour, 20 hours, each 30 "minutes" long.
const all: Scrim[] = [];
for (let h = 0; h < 20; h++) for (const team of ["A", "B"]) all.push({ team, at: h * 60, a: [], b: [], score: [3, 0], live: { s: h * 60, e: h * 60 + 30 } as Scrim["live"] });
const kept = scrimSlots(all, 15 * 60 + 10).map(([at]) => at / 60);
// Live (15), still to come (16-19), and the 14 newest finished others (hours 8-14).
assert.deepEqual(kept, [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
assert.ok(scrimSlots(all, 15 * 60 + 10).every(([, s]) => s.length === 2), "an hour is kept whole");

const dir = mkdtempSync(join(tmpdir(), "versions-"));
mkdirSync(join(dir, "data"));
writeFileSync(join(dir, "data", "live.dat"), "abc");
writeFileSync(join(dir, "page.html"), "x");
writeFileSync(join(dir, "versions.json"), "{}");
assert.deepEqual(versions(dir), { "data/live.dat": createHash("sha256").update("abc").digest("hex").slice(0, 10) });
rmSync(dir, { recursive: true });

const big = await sharp({ create: { width: 900, height: 450, channels: 4, background: { r: 200, g: 0, b: 0, alpha: 0.5 } } }).png({ compressionLevel: 0 }).toBuffer();
const small = await sharp(await siteLogo(big)).metadata();
assert.deepEqual([small.width, small.height, small.hasAlpha], [SITE_LOGO_PX, SITE_LOGO_PX / 2, true]);
const tiny = await sharp({ create: { width: 75, height: 75, channels: 4, background: "#000" } }).png().toBuffer();
assert.equal(await siteLogo(tiny), tiny, "a small logo is left as it is");

console.log("speed selftest OK");
