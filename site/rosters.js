// The Team Rosters page: one section per competition (Overwatch League, Contenders by region, Olympics), one card per
// team in the team's colours, listing each player's role, name and nation. The followed team is outlined and listed first.
(function () {
  "use strict";
  var SECTIONS = [
    { id: "owl", comp: "OWL", title: "Overwatch League", key: "club" },
    { id: "contenders", comp: "Contenders", title: "Contenders", key: "club", byRegion: true },
    { id: "olympics", comp: "Olympics", title: "Olympics", key: "olympics" }
  ];
  var REGIONS = ["AMER", "EMEA", "PAC", "KR"];
  var ROLE_ORDER = { Tank: 0, Damage: 1, Support: 2 };
  var teams = [], players = [], roleEmoji = {}, lineups = {};
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-"); }

  function card(t, key) {
    var f = window.Brand.isFollowed(t.id);
    var list = players.filter(function (p) { return p[key] === t.name; }).sort(function (a, b) {
      return (ROLE_ORDER[a.role] - ROLE_ORDER[b.role]) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
    var rows = list.length ? '<ul class="plist">' + list.map(function (p) {
      return '<li><span class="role" title="' + esc(p.role) + '"><span aria-hidden="true">' + esc(roleEmoji[p.role] || "") + "</span> " + esc(p.role) + "</span>" +
        '<span class="pname">' + esc(p.name) + "</span>" +
        '<span class="nation"><span aria-hidden="true">' + esc(p.flag) + "</span> " + esc(p.nation) + "</span></li>";
    }).join("") + "</ul>" : '<p class="muted empty">No players yet.</p>';
    return '<li class="rcard' + (f ? " followed-card" : "") + '" id="team-' + slug(t.id) + '">' +
      '<h4 class="rhead" style="' + window.Brand.cardStyle(t.id) + '">' + (f ? '<span class="star-follow" aria-label="Your team"></span>' : "") +
      window.Brand.label(t.name) + ' <span class="tcode">' + esc(t.id) + "</span>" +
      '<span class="count">' + list.length + (list.length === 1 ? " player" : " players") + "</span></h4>" + rows + mapLineups(t) + "</li>";
  }
  // Who starts on each map this competition (from testing at the start of the competition; names only), and the bench.
  // A player who isn't in the team's usual six (the most common starter in that slot) is marked, so a bench player who
  // tested their way into a map stands out.
  var MODE_ORDER = { Control: 0, Assault: 1, Hybrid: 2, Escort: 3, Push: 4, Flashpoint: 5 };
  function mapLineups(t) {
    var l = (lineups[t.competition] || {})[t.name];
    if (!l || !l.maps.length) return "";
    var usual = [0, 1, 2, 3, 4, 5].map(function (i) {
      var c = {}; l.maps.forEach(function (m) { c[m.six[i]] = (c[m.six[i]] || 0) + 1; });
      return Object.keys(c).sort(function (a, b) { return c[b] - c[a]; })[0];
    });
    var maps = l.maps.slice().sort(function (a, b) { return (MODE_ORDER[a.mode] - MODE_ORDER[b.mode]) || a.map.localeCompare(b.map); });
    var nm = function (n) { return usual.indexOf(n) >= 0 ? esc(n) : '<b class="swap" title="Not in the usual six">' + esc(n) + "</b>"; };
    return '<details class="mapl"><summary>Map line-ups</summary><p class="muted small">Starting six on each map, from testing at the start of the competition. <b class="swap">Marked</b> players start ahead of the usual six.</p><ul class="mapl-l">' +
      maps.map(function (m) {
        return '<li><span class="mname">' + esc(m.map) + ' <span class="muted">' + esc(m.mode) + "</span></span>" +
          '<span class="six">⚔️ ' + nm(m.six[0], 0) + ", " + nm(m.six[1], 1) + " · 🛡️ " + nm(m.six[2], 2) + ", " + nm(m.six[3], 3) + " · 💉 " + nm(m.six[4], 4) + ", " + nm(m.six[5], 5) + "</span>" +
          (m.bench.length ? '<span class="bench muted">Bench: ' + esc(m.bench.join(", ")) + "</span>" : "") + "</li>";
      }).join("") + "</ul></details>";
  }
  function grid(list, key) {
    list = list.slice().sort(function (a, b) {
      var fa = window.Brand.isFollowed(a.id) ? 0 : 1, fb = window.Brand.isFollowed(b.id) ? 0 : 1;
      return fa - fb || a.name.localeCompare(b.name, undefined, { numeric: true });
    });
    return '<ul class="rgrid">' + list.map(function (t) { return card(t, key); }).join("") + "</ul>";
  }
  function draw() {
    document.getElementById("rosters").innerHTML = SECTIONS.map(function (s) {
      var list = teams.filter(function (t) { return t.competition === s.comp; });
      var body;
      if (!list.length) body = '<p class="muted">No teams yet.</p>';
      else if (s.byRegion) {
        body = REGIONS.concat(list.map(function (t) { return t.region || "Other"; }).filter(function (r, i, a) { return REGIONS.indexOf(r) < 0 && a.indexOf(r) === i; }))
          .map(function (r) {
            var inR = list.filter(function (t) { return (t.region || "Other") === r; });
            return inR.length ? '<h4 class="region">' + esc(r) + "</h4>" + grid(inR, s.key) : "";
          }).join("");
      } else body = grid(list, s.key);
      return '<section class="comp" id="' + s.id + '" aria-labelledby="' + s.id + '-h"><h3 id="' + s.id + '-h">' + esc(s.title) +
        ' <span class="muted">(' + list.length + " teams)</span></h3>" + body + "</section>";
    }).join("");
  }
  function getJson(u) { return fetch(u + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }); }
  Promise.all([getJson("branding.json"), getJson("rosters.json"), getJson("lineups.json")]).then(function (res) {
    lineups = (res[2] && res[2].competitions) || {};
    teams = res[0].teams || [];
    players = res[1].players || [];
    roleEmoji = res[1].roleEmoji || { Tank: "🛡️", Damage: "⚔️", Support: "💉" };
    return window.Brand.ready;
  }).then(function () { draw(); window.addEventListener("prefs", draw); })
    .catch(function () { document.getElementById("rosters").innerHTML = '<p class="error">Could not load the rosters.</p>'; });
})();
