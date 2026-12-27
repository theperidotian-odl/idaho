/**
 * Idaho manager sign-in (Apps Script, bound to the Command Center).
 *
 * Each manager gets one private code for one team. Only a salted SHA-256 hash of it is kept, on the Managers tab next to the
 * team: no names, no emails, no Google accounts. The site's My Team page sends the code here; this script finds the team and
 * answers with that team's players only.
 *
 * Commissioner's rules (2026-12-23):
 *   - Contenders and national (Olympics) teams can have managers. Overwatch League teams are always automated.
 *   - A manager sees their own players' ages and signature heroes, and nothing else for now. Never send ratings, drift or any
 *     other number from the Players tab.
 *   - No shop, no signing requests (managers ask in Discord) and no line-up changes.
 *
 * Tabs: Managers (Team | Code hash | Code made), which "Set up the Managers tab" creates. It reads Teams and Players.
 */

var TZ = "America/New_York";
/** Competition on the Teams tab -> the Players column that says who is on the team. A competition not listed has no managers. */
var ROSTER_COLUMN = { Contenders: "Club team", Olympics: "Olympics team" };
var MAX_WRONG = 100; // wrong codes allowed, from everyone together, in each 10 minutes; then sign-in pauses until the next 10

function onOpen() {
  SpreadsheetApp.getUi().createMenu("Managers")
    .addItem("Set up the Managers tab", "setupTab")
    .addItem("New code for a team…", "newCodeDialog")
    .addItem("Remove a team's code…", "removeCodeDialog")
    .addToUi();
}

// ---------- commissioner's menu ----------

function setupTab() {
  managersSheet();
  salt(); // makes the salt the first time
  SpreadsheetApp.getUi().alert("The Managers tab is ready. Use Managers > New code for a team… to make a code.");
}

function managersSheet() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName("Managers");
  if (!sh) {
    sh = ss.insertSheet("Managers");
    sh.getRange(1, 1, 1, 3).setValues([["Team", "Code hash", "Code made"]]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}

/** Makes a code and shows it once; only its hash is saved. A new code replaces the team's old one. */
function newCodeDialog() {
  var ui = SpreadsheetApp.getUi(), t = askTeam(ui, "New manager code");
  if (!t) return;
  var code = makeCode();
  saveHash(t.id, hash(code));
  ui.alert("Code for " + t.name, code + "\n\nSend this to the manager privately. It is not saved anywhere, so copy it now.", ui.ButtonSet.OK);
}

function removeCodeDialog() {
  var ui = SpreadsheetApp.getUi(), t = askTeam(ui, "Remove a manager code");
  if (!t) return;
  saveHash(t.id, "");
  ui.alert(t.name + " has no code now. The old one has stopped working.");
}

function askTeam(ui, title) {
  var r = ui.prompt(title, "Team code from the Teams tab (for example HLE or KOR):", ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return null;
  var id = r.getResponseText().trim().toUpperCase(), t = teamById(id);
  if (!t) { ui.alert("No team with the code " + id + " on the Teams tab."); return null; }
  if (!ROSTER_COLUMN[t.competition]) { ui.alert(t.name + " can't have a manager: only Contenders and Olympics teams do. Overwatch League teams are always automated."); return null; }
  return t;
}

function saveHash(id, h) {
  var sh = managersSheet(), rows = sh.getDataRange().getDisplayValues(), made = h ? Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd HH:mm") : "", row = 0;
  for (var i = 1; i < rows.length; i++) if (rows[i][0].trim().toUpperCase() === id) { row = i + 1; break; }
  if (!row) { if (!h) return; row = rows.length + 1; }
  sh.getRange(row, 1, 1, 3).setNumberFormat("@").setValues([[id, h, made]]); // plain text, so a hash is never read as a number
}

// ---------- codes ----------

/** 64 easy words. With three words and three numbers there are about 190 billion codes. */
var WORDS = ("AMBER ANCHOR APPLE ARROW AUTUMN BAMBOO BEACON BREEZE BRIDGE CACTUS CANDLE CANYON CASTLE CEDAR CHERRY CLOVER " +
  "COMET COPPER CORAL COTTON CRYSTAL DESERT DOLPHIN EMBER FALCON FEATHER FOREST GARDEN GINGER GLACIER HARBOR HAZEL " +
  "ISLAND IVORY JASPER JUNGLE LANTERN LEMON LILAC MAPLE MARBLE MEADOW MOSAIC OCEAN OLIVE ORBIT ORCHID PEBBLE " +
  "PEPPER PLANET PRAIRIE QUARTZ RIVER SADDLE SILVER SPARROW SUMMIT THISTLE TIMBER TUNDRA VALLEY VELVET WALNUT WILLOW").split(" ");

/** A code like "RIVER-74-LANTERN-19-MAPLE-52", picked from random UUIDs (Math.random can be predicted). */
function makeCode() {
  var b = sha256(Utilities.getUuid() + Utilities.getUuid()), out = [];
  for (var i = 0; i < 3; i++) out.push(WORDS[b[i * 3] % 64], 10 + (b[i * 3 + 1] * 256 + b[i * 3 + 2]) % 90);
  return out.join("-");
}

function sha256(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8).map(function (x) { return (x + 256) % 256; });
}

/** A random salt kept in the script's properties, never on the sheet, so the hashes there can't be looked up. If it is ever
 *  deleted, every code stops working. */
function salt() {
  var props = PropertiesService.getScriptProperties(), s = props.getProperty("CODE_SALT");
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty("CODE_SALT", s); }
  return s;
}

function hash(code) {
  return sha256(salt() + "|" + String(code).trim().toUpperCase()).map(function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
}

// ---------- web app ----------

/** The site posts {action: "team", code} as text/plain (no CORS preflight). Every answer is JSON. The team always comes from
 *  the code: the page never says which team it wants. `signedOut` tells the page that a saved code no longer works. */
function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    if (req.action !== "team") out = { ok: false, error: "Unknown action." };
    else if (wrongTries() >= MAX_WRONG) out = { ok: false, error: "Too many wrong codes were tried. Sign-in is paused for up to 10 minutes." };
    else {
      var t = teamForCode(req.code);
      if (t) out = { ok: true, team: { id: t.id, name: t.name, players: playersOf(t) } };
      else { countWrongTry(); out = { ok: false, signedOut: true, error: "That code doesn't match any team." }; }
    }
  } catch (err) {
    console.error(err);
    out = { ok: false, error: "Something went wrong. Try again in a minute." };
  }
  return json(out);
}

function doGet() { return json({ ok: true, app: "Idaho managers" }); }
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function tryKey() { return "wrong-" + Math.floor(Date.now() / 600000); }
function wrongTries() { return Number(CacheService.getScriptCache().get(tryKey())) || 0; }
function countWrongTry() {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { CacheService.getScriptCache().put(tryKey(), String(wrongTries() + 1), 660); } finally { lock.releaseLock(); }
}

function teamForCode(code) {
  if (typeof code !== "string" || !code.trim()) return null;
  var h = hash(code), rows = tabRows("Managers");
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][1] !== h) continue;
    var t = teamById(rows[i][0].trim().toUpperCase());
    return t && ROSTER_COLUMN[t.competition] ? t : null; // a hash next to an OWL team opens nothing
  }
  return null;
}

/** The team's players: name, role, birthday (the site works out the age on the sim date) and signature heroes. */
function playersOf(t) {
  var rows = tabRows("Players"), head = rows[0];
  function col(name) {
    for (var i = 0; i < head.length; i++) if (head[i].trim() === name) return i;
    throw new Error("The Players tab is missing the column " + name + ".");
  }
  var name = col("Name"), role = col("Role"), birthday = col("Birthday"), team = col(ROSTER_COLUMN[t.competition]);
  var heroes = ["Hero 1", "Hero 2", "Hero 3"].map(col);
  return rows.slice(1).filter(function (r) { return r[name].trim() && r[team].trim() === t.name; }).map(function (r) {
    return {
      name: r[name].trim(), role: r[role].trim(), birthday: r[birthday].trim(),
      heroes: heroes.map(function (i) { return r[i].trim(); }).filter(Boolean),
    };
  });
}

function teamById(id) {
  var rows = tabRows("Teams"), head = rows[0].map(function (h) { return h.trim(); });
  var code = head.indexOf("Code"), name = head.indexOf("Name"), comp = head.indexOf("Competition");
  for (var i = 1; i < rows.length; i++) {
    if (id && rows[i][code].trim().toUpperCase() === id) return { id: rows[i][code].trim(), name: rows[i][name].trim(), competition: rows[i][comp].trim() };
  }
  return null;
}

/** A tab as the text shown in its cells, so a birthday stays "2001-05-31" however the cell is stored. */
function tabRows(name) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  return sh ? sh.getDataRange().getDisplayValues() : [];
}
