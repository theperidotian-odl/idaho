// Tests the manager sign-in: the Settings address, and apps-script/Managers.gs itself run against a stand-in for Google's
// services (codes, who may have one, what a code opens, wrong tries).
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { managerUrlFrom } from "./managers.js";

const good = "https://script.google.com/macros/s/AKfy_cb-1/exec";
assert.deepEqual(managerUrlFrom([["Setting", "Value"], ["Manager app URL ", ` ${good} `]]), { url: good, warnings: [] });
assert.deepEqual(managerUrlFrom([["Setting", "Value"]]), { url: "", warnings: [] }, "no row: sign-in is simply off");
for (const bad of ["https://evil.example/macros/s/x/exec", "http://script.google.com/macros/s/x/exec", "https://script.google.com.evil.example/macros/s/x/exec"]) {
  const r = managerUrlFrom([["Manager app URL", bad]]);
  assert.equal(r.url, "", bad);
  assert.equal(r.warnings.length, 1);
}

type Grid = string[][];
const player = (name: string, role: string, club: string, nation: string, heroes: string[]) =>
  ["P1", name, role, "2000-01-02", club, nation, "777", "888", heroes[0] ?? "", heroes[1] ?? "", heroes[2] ?? "", "999"];
const tabs: Record<string, Grid> = {
  Teams: [
    ["Code", "Name", "Emoji", "Primary", "Secondary", "Competition"],
    ["OWL1", "OWL Team 1", "", "", "", "OWL"], ["HLE", "HanWha Life", "", "", "", "Contenders"], ["C9", "Cloud9", "", "", "", "Contenders"], ["KOR", "Korea", "", "", "", "Olympics"],
  ],
  Players: [
    ["ID", "Name", "Role", "Birthday", "Club team", "Olympics team", "Median Elims", "Max Elims", "Hero 1", "Hero 2", "Hero 3", "Drift"],
    player("Alpha", "Tank", "HanWha Life", "Korea", ["Dva", "", "Sigma"]), player("Beta", "Support", "Cloud9", "Korea", ["Ana"]), player("Gamma", "Damage", "HanWha Life", "", []),
  ],
};
const prompts: string[] = [], alerts: string[] = [], props = new Map<string, string>(), cache = new Map<string, string>();
const sheetOf = (name: string) => tabs[name] && {
  getDataRange: () => ({ getDisplayValues: () => tabs[name]!.map((r) => [...r]) }),
  getRange: (row: number, col: number) => {
    const range = {
      setFontWeight: () => range, setNumberFormat: () => range,
      setValues: (v: Grid) => { v.forEach((r, i) => { const g = (tabs[name]![row - 1 + i] ??= []); r.forEach((c, j) => { g[col - 1 + j] = c; }); }); return range; },
    };
    return range;
  },
  setFrozenRows: () => undefined,
};
const ui = {
  ButtonSet: { OK: 1, OK_CANCEL: 2 }, Button: { OK: "ok" },
  prompt: () => ({ getSelectedButton: () => "ok", getResponseText: () => prompts.shift() ?? "" }),
  alert: (...a: unknown[]) => { alerts.push(a.filter((x) => typeof x === "string").join("\n")); },
};
const gs = createContext({
  console: { error: () => undefined },
  SpreadsheetApp: { getUi: () => ui, getActive: () => ({ getSheetByName: (n: string) => sheetOf(n) ?? null, insertSheet: (n: string) => { tabs[n] = []; return sheetOf(n); } }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v) }) },
  CacheService: { getScriptCache: () => ({ get: (k: string) => cache.get(k) ?? null, put: (k: string, v: string) => cache.set(k, v) }) },
  LockService: { getScriptLock: () => ({ waitLock: () => undefined, releaseLock: () => undefined }) },
  ContentService: { MimeType: { JSON: "json" }, createTextOutput: (s: string) => ({ setMimeType: () => s }) },
  Utilities: {
    DigestAlgorithm: { SHA_256: "sha256" }, Charset: { UTF_8: "utf8" }, getUuid: () => randomUUID(), formatDate: () => "2026-12-23 11:00",
    computeDigest: (_: string, t: string) => [...createHash("sha256").update(t).digest()].map((b) => (b > 127 ? b - 256 : b)), // signed bytes, as Google returns
  },
});
runInContext(readFileSync(new URL("../apps-script/Managers.gs", import.meta.url), "utf8"), gs);
const run = (js: string): unknown => runInContext(js, gs);
const post = (body: unknown): any => { (gs as any).body = JSON.stringify(body); return JSON.parse(run("doPost({postData: {contents: body}})") as string); };
const CODE = /[A-Z]+-\d\d-[A-Z]+-\d\d-[A-Z]+-\d\d/;
const newCode = (team: string): string => { prompts.push(team); run("newCodeDialog()"); return CODE.exec(alerts.at(-1)!)?.[0] ?? ""; };

assert.equal(run("new Set(WORDS).size"), 64, "64 different words");
run("setupTab()");
assert.deepEqual(tabs.Managers, [["Team", "Code hash", "Code made"]]);

const hle = newCode("hle"), kor = newCode("KOR");
assert.ok(hle && kor && hle !== kor);
assert.ok(!JSON.stringify(tabs).includes(hle), "the code itself is never on the sheet");
assert.match(tabs.Managers![1]![1]!, /^[0-9a-f]{64}$/);

const team = post({ action: "team", code: ` ${hle.toLowerCase()} ` });
assert.deepEqual(team, { ok: true, team: { id: "HLE", name: "HanWha Life", players: [
  { name: "Alpha", role: "Tank", birthday: "2000-01-02", heroes: ["Dva", "Sigma"] }, { name: "Gamma", role: "Damage", birthday: "2000-01-02", heroes: [] },
] } }, "a club's own players, with only these details");
assert.ok(!/777|888|999/.test(JSON.stringify(team)), "no stats or ratings are ever sent");
assert.deepEqual(post({ action: "team", code: kor }).team.players.map((p: { name: string }) => p.name), ["Alpha", "Beta"], "a national team's players");
assert.equal(post({ action: "team", code: hle, team: "C9" }).team.id, "HLE", "asking for another team changes nothing");

assert.equal(newCode("OWL1"), "", "OWL teams are always automated");
assert.match(alerts.at(-1)!, /always automated/);
assert.equal(newCode("NOPE"), "");
tabs.Managers!.push(["OWL1", run("hash('TEST')") as string, ""]);
assert.equal(post({ action: "team", code: "TEST" }).ok, false, "even with a hash on the sheet");

const hle2 = newCode("HLE");
assert.equal(tabs.Managers!.filter((r) => r[0] === "HLE").length, 1, "a new code replaces the old one");
assert.equal(post({ action: "team", code: hle }).signedOut, true);
assert.equal(post({ action: "team", code: hle2 }).ok, true);
prompts.push("HLE"); run("removeCodeDialog()");
assert.equal(post({ action: "team", code: hle2 }).ok, false);
for (const c of ["", "   ", null, 5, undefined]) assert.equal(post({ action: "team", code: c }).ok, false, "a blank code never matches a team with no code");
assert.equal(post({ action: "open", code: kor }).ok, false);

for (let i = 0; i < 100; i++) post({ action: "team", code: "WRONG" });
const paused = post({ action: "team", code: kor });
assert.match(paused.error, /paused/);
assert.equal(paused.signedOut, undefined, "a pause doesn't forget a saved code");
cache.clear();
assert.equal(post({ action: "team", code: kor }).ok, true);
console.log("manager sign-in OK");
