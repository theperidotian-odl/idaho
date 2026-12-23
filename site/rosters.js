// The Team Rosters page: one section per competition (Overwatch League, Contenders by region, Olympics), one card per
// team in the team's colours, listing each player's role, name and nation. The followed team is outlined and listed first.
(function () {
  "use strict";
  var SECTIONS = [
    // Hidden for now (commissioner 2026-12-12): the OWL teams are still placeholders. Remove `hidden` to bring the section back.
    { id: "owl", comp: "OWL", title: "Overwatch League", key: "club", hidden: true },
    { id: "contenders", comp: "Contenders", title: "Contenders Season 0", key: "club", byRegion: true },
    // Hidden for now (commissioner 2026-12-13). Remove `hidden` (and put the jump link back in rosters.html) to bring it back.
    { id: "olympics", comp: "Olympics", title: "Olympics", key: "olympics", hidden: true }
  ];
  var REGIONS = window.Brand.REGIONS;
  var ROLE_ORDER = { Damage: 0, Tank: 1, Support: 2 };
  var teams = [], players = [], roleEmoji = {}, lineups = {};
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-"); }

  // Age and OWL eligibility (18 or older) on the current sim date (commissioner, 2026-12-10). Birthdays are public.
  function simToday() { var s = window.SimClock ? window.SimClock.at(Date.now()) : null; return s === null ? null : new Date(s); }
  function ageLine(p) {
    var now = simToday(), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.birthday || "");
    if (!now || !m) return "";
    var by = +m[1], bm = +m[2] - 1, bd = +m[3];
    var age = now.getUTCFullYear() - by - ((now.getUTCMonth() < bm || (now.getUTCMonth() === bm && now.getUTCDate() < bd)) ? 1 : 0);
    var at18 = Date.UTC(by + 18, bm, bd), elig;
    if (age >= 18) elig = '<span class="elig yes">✓ OWL eligible</span>';
    else {
      var days = Math.ceil((at18 - now.getTime()) / 86400000);
      elig = '<span class="elig no">✗ OWL eligible in ' + days + (days === 1 ? " day" : " days") + " (" + esc(new Date(at18).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })) + ")</span>";
    }
    return '<span class="age">Age ' + age + " · " + elig + "</span>";
  }
  function card(t, key) {
    var f = window.Brand.isFollowed(t.id);
    var list = players.filter(function (p) { return p[key] === t.name; }).sort(function (a, b) {
      return (ROLE_ORDER[a.role] - ROLE_ORDER[b.role]) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
    var rows = list.length ? '<ul class="plist">' + list.map(function (p) {
      return '<li><span class="role" title="' + esc(p.role) + '"><span aria-hidden="true">' + esc(roleEmoji[p.role] || "") + "</span> " + esc(p.role) + "</span>" +
        '<span class="pname">' + esc(p.name) + "</span>" +
        '<span class="nation"><span aria-hidden="true">' + esc(p.flag) + "</span> " + esc(p.nation) + "</span>" + ageLine(p) + "</li>";
    }).join("") + "</ul>" : '<p class="muted empty">No players yet.</p>';
    return '<li class="rcard' + (f ? " followed-card" : "") + '" id="team-' + slug(t.id) + '">' +
      '<h4 class="rhead" style="' + window.Brand.cardStyle(t.id) + '">' + (f ? '<span class="star-follow" aria-label="Your team"></span>' : "") +
      // The logo sits in its own white or black cell (commissioner 2026-12-16); no player count.
      (window.Brand.hasLogo(t.id) ? '<span class="lcell" style="background:' + (window.Brand.logoBg(t.id) || "#ffffff") + '">' + window.Brand.mark(t.id) + "</span>" +
        '<span class="tname">' + esc(t.name) + "</span>" : window.Brand.label(t.name)) + ' <span class="tcode">' + esc(t.id) + "</span></h4>" + rows + mapLineups(t) + "</li>";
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
    document.getElementById("rosters").innerHTML = SECTIONS.filter(function (s) { return !s.hidden; }).map(function (s) {
      var list = teams.filter(function (t) { return t.competition === s.comp; });
      var body;
      if (!list.length) body = '<p class="muted">No teams yet.</p>';
      else if (s.byRegion) {
        body = REGIONS.concat(list.map(function (t) { return t.region || "Other"; }).filter(function (r, i, a) { return REGIONS.indexOf(r) < 0 && a.indexOf(r) === i; }))
          .map(function (r) {
            var inR = list.filter(function (t) { return (t.region || "Other") === r; });
            return inR.length ? '<h4 class="region">' + esc(window.Brand.region(r)) + "</h4>" + grid(inR, s.key) : "";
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
  }).then(function () { draw(); window.addEventListener("prefs", draw); window.addEventListener("logos", draw); if (window.SimClock && window.SimClock.ready) window.SimClock.ready.then(draw); })
    .catch(function () { document.getElementById("rosters").innerHTML = '<p class="error">Could not load the rosters.</p>'; });
})();
