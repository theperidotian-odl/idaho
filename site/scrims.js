// OWL scrims on the Live Games page (commissioner 2026-12-30: scrim info is split between Live Games and Team Rosters, and
// stays out of the match feed). A section under the live matches with a tab per franchise and its finished scrims, newest
// first. Each player's scrims, wins and losses per team are on the Team Rosters trial lists. Data: scrims.json (src/scrims.ts).
// Scrims are not official: nothing here reaches Stats, the match history or chemistry.
(function () {
  "use strict";
  var ROLE_ORDER = { Damage: 0, Tank: 1, Support: 2 };
  var teams = [], players = {}, roleEmoji = {}, invites = {}, scrims = { log: {}, scrims: [] }, picked = "";
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(ms) {
    return new Date(ms).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric" }) + " ET";
  }
  function franchises() {
    return teams.filter(function (t) { return t.competition === "OWL" && (invites[t.id] || scrims.log[t.id]); });
  }
  function results(t) {
    var list = scrims.scrims.filter(function (s) { return s.team === t.id; }).sort(function (a, b) { return b.at - a.at; });
    if (!list.length) return '<p class="muted">No scrims played yet. The first ones start at 6 AM Eastern and show here when they end.</p>';
    return '<ul class="sres">' + list.map(function (s) {
      // Damage, Tank, Support (the line-up order, two each), A to Z within each role (commissioner 2026-12-30).
      var byRole = function (names) { return [0, 2, 4].map(function (i) { return names.slice(i, i + 2).sort(function (a, b) { return a.localeCompare(b, undefined, { sensitivity: "base" }); }); }).reduce(function (a, b) { return a.concat(b); }, []); };
      var side = function (names, won) { return '<span class="side' + (won ? " won" : "") + '">' + byRole(names).map(esc).join(", ") + "</span>"; };
      var w = s.score[0] > s.score[1] ? 1 : s.score[1] > s.score[0] ? 2 : 0;
      return '<li><span class="stime">' + esc(when(s.at)) + '</span><span class="sscore">Side A <b>' + s.score[0] + "–" + s.score[1] + "</b> Side B</span>" +
        '<details><summary>Sides and maps</summary><p><b>Side A' + (w === 1 ? " (won)" : "") + ":</b> " + side(s.a, w === 1) + "</p><p><b>Side B" + (w === 2 ? " (won)" : "") + ":</b> " + side(s.b, w === 2) + "</p>" +
        '<p class="muted small">' + s.maps.map(function (m) { return esc(m.map) + " (" + esc(m.mode) + "): " + (m.w === 1 ? "A" : m.w === 2 ? "B" : "draw"); }).join(" · ") + "</p></details></li>";
    }).join("") + "</ul>";
  }
  function draw() {
    var list = franchises(), el = document.getElementById("scrims");
    if (!list.length) { el.innerHTML = ""; el.hidden = true; return; }
    el.hidden = false;
    var mine = list.filter(function (t) { return window.Brand.isFollowed(t.id); })[0];
    var t = list.filter(function (x) { return x.id === picked; })[0] || mine || list[0];
    el.innerHTML = '<h2 id="scrims-h">OWL scrims</h2><p class="muted">Trial scrims inside each franchise, Dec 31 to Jan 2: one first-to-3 every hour, 6 AM to 1 PM Eastern, sides shuffled. Each shows about 45 minutes after its hour starts. Not official: no Stats, history or chemistry.</p>' +
      '<div class="tabs" role="group" aria-label="Franchise">' + list.map(function (x) {
      return '<button type="button" data-team="' + esc(x.id) + '" aria-pressed="' + (x === t) + '" title="' + esc(x.name) + '">' +
        (window.Brand.hasLogo(x.id) ? '<span class="jlogo" style="background:' + (window.Brand.logoBg(x.id) || "#ffffff") + '">' + window.Brand.mark(x.id) + "</span> " : "") + esc(x.id) + "</button>";
    }).join("") + "</div>" +
      '<div class="steam"><h3>' + window.Brand.teamLink(t.id, esc(t.name)) + "</h3>" + results(t) +
      '<p class="muted small">Each player\'s scrims with this team: <a href="rosters.html#owl">Team Rosters, trial invites</a>.</p></div>';
  }
  document.getElementById("scrims").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-team]");
    if (!b) return;
    picked = b.getAttribute("data-team"); draw();
    document.querySelector('button[data-team="' + picked + '"]').focus({ preventScroll: true });
  });
  function getJson(u) { return fetch(u + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }); }
  Promise.all([getJson("branding.json"), getJson("rosters.json"), getJson("invites.json"), getJson("scrims.json")]).then(function (res) {
    teams = res[0].teams || [];
    (res[1].players || []).forEach(function (p) { players[p.name] = p; });
    roleEmoji = res[1].roleEmoji || { Tank: "🛡️", Damage: "⚔️", Support: "💉" };
    invites = (res[2] && res[2].teams) || {};
    scrims = { log: (res[3] && res[3].log) || {}, scrims: (res[3] && res[3].scrims) || [] };
    return window.Brand.ready;
  }).then(function () { draw(); window.addEventListener("prefs", draw); window.addEventListener("logos", draw); })
    .catch(function () { document.getElementById("scrims").innerHTML = '<p class="error">Could not load the scrims.</p>'; });
  // New scrims every hour: read the file again every 5 minutes while the page is open.
  setInterval(function () { getJson("scrims.json").then(function (s) { if (s && s.log) { scrims = { log: s.log, scrims: s.scrims || [] }; draw(); } }); }, 300000);
})();
