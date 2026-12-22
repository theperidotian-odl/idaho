// Locked results (commissioner, 2026-12-22): once an official match is about to start, its whole play-by-play is saved here
// and every later build uses the saved copy instead of playing the match again. So editing ratings, club teams, line-ups, the
// hero meta, the maps or the role weights only ever changes matches that have not been locked yet.
//
// data/results/<match id>.lock     from LOCK_LEAD before the start until the match ends: ENCRYPTED, because this repository is
//                                  public and the file holds the result. The key comes from the service account's private key,
//                                  like the match seeds. Every file is padded to the same size, so it hints at nothing.
// data/results/<match id>.json.gz  once the match has ended: the same data the site publishes for its match page, in the clear
//                                  (it no longer needs the key, so it survives a new service account key).
//
// The match job (src/jobcli.ts) writes these files and sim.yml commits them; the site's build steps only read them.
// They hold names, maps, progress and rolled match stats only: never a rating, an attribute or the seed.
import { createCipheriv, createDecipheriv, createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { LiveMatch } from "./live.js";

export const RESULTS_DIR = "data/results";
/** A match is locked this long before it starts: with a build every 5 minutes, the live page has the locked copy by the start. */
export const LOCK_LEAD = 10 * 60_000;
/** Encrypted files are padded to a multiple of this (a match packs to well under 50 KB, so every file is one block). */
export const PAD = 128 * 1024;

const keyOf = (secret: string) => createHmac("sha256", secret).update("idaho|locked-results|v1").digest();

/** Encrypts a match (AES-256-GCM). The same match always gives the same bytes, so two runs never fight over a file. */
export function seal(id: string, m: LiveMatch, secret: string): Buffer {
  const body = gzipSync(JSON.stringify(m), { level: 9 });
  const plain = Buffer.alloc(Math.ceil((body.length + 4) / PAD) * PAD);
  plain.writeUInt32BE(body.length, 0);
  body.copy(plain, 4);
  const key = keyOf(secret);
  // The nonce is made from the contents, so it only repeats for identical contents.
  const iv = createHmac("sha256", key).update(`${id}|`).update(plain).digest().subarray(0, 12);
  const c = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(id));
  return Buffer.concat([iv, c.update(plain), c.final(), c.getAuthTag()]);
}

/** Opens a sealed match; throws if the key, the match id or a single byte is wrong. */
export function unseal(id: string, data: Buffer, secret: string): LiveMatch {
  const d = createDecipheriv("aes-256-gcm", keyOf(secret), data.subarray(0, 12)).setAAD(Buffer.from(id));
  d.setAuthTag(data.subarray(-16));
  const plain = Buffer.concat([d.update(data.subarray(12, -16)), d.final()]);
  return JSON.parse(gunzipSync(plain.subarray(4, 4 + plain.readUInt32BE(0))).toString("utf8")) as LiveMatch;
}

/** Every saved match, by schedule id. A file that can't be read is reported and left out. */
export function loadLocks(secret: string, dir = RESULTS_DIR, warn: (s: string) => void = (s) => console.log(`::warning::${s}`)): Map<string, LiveMatch> {
  const out = new Map<string, LiveMatch>();
  if (!existsSync(dir)) return out;
  // ".json.gz" sorts before ".lock": a finished copy always wins.
  for (const f of readdirSync(dir).sort()) {
    const [, id, kind] = /^(.+)\.(json\.gz|lock)$/.exec(f) ?? [];
    if (!id || out.has(id)) continue;
    try {
      const raw = readFileSync(join(dir, f));
      out.set(id, kind === "json.gz" ? JSON.parse(gunzipSync(raw).toString("utf8")) as LiveMatch : unseal(id, raw, secret));
    } catch { warn(`Could not read the locked result ${f}`); }
  }
  return out;
}

/** Saves matches that are locked (encrypted until they end, then in the clear). Never changes a finished match's file.
 * Returns how many files changed. */
export function saveLocks(matches: Map<string, LiveMatch>, secret: string, now: number, dir = RESULTS_DIR): number {
  mkdirSync(dir, { recursive: true });
  const write = (f: string, b: Buffer) => { writeFileSync(`${f}.tmp`, b); renameSync(`${f}.tmp`, f); };
  let n = 0;
  for (const [id, m] of matches) {
    const done = join(dir, `${id}.json.gz`), lock = join(dir, `${id}.lock`);
    if (existsSync(done)) continue;
    if (m.e <= now) { write(done, gzipSync(JSON.stringify(m), { level: 9 })); rmSync(lock, { force: true }); n++; continue; }
    if (m.s - LOCK_LEAD > now) continue;
    const b = seal(id, m, secret);
    if (existsSync(lock) && readFileSync(lock).equals(b)) continue;
    write(lock, b); n++;
  }
  return n;
}

/** The copy of a match that is on the website right now, or null. A match that should be locked but has no file yet (the ones
 * played before locking existed, or after a long gap between builds) is locked as people saw it, not played again. */
export async function publishedMatch(id: string, siteUrl: string, unscramble: (t: string) => unknown, fetchFn: typeof fetch = fetch): Promise<LiveMatch | null> {
  for (const path of [`data/matches/${id}.dat`, "data/live.dat"]) {
    try {
      const r = await fetchFn(`${siteUrl.replace(/\/+$/, "")}/${path}?t=${Date.now()}`, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
      if (!r.ok) continue;
      const m = (unscramble(await r.text()) as { matches: LiveMatch[] }).matches.find((x) => x.k === `CON-${id}`);
      if (m) return m;
    } catch { /* try the next one */ }
  }
  return null;
}
