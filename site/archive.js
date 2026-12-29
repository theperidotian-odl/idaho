// The Archive (commissioner, 2026-12-23): finished competitions, frozen. The champions, then one region at a time (playoffs,
// group standings with every result, rosters) or everyone's player stats. Everything comes from archive/<id>/ (data/archive in
// the repository), never from today's teams or players. The tables, result cards and brackets are the Schedule page's own
// (schedule.js), and the stats table is the Stats page's (stats.js); both see window.ArchivePage and hand their parts over.
// archive.html?season=<id>#amer opens on a region, #stats on the player stats.
window.ArchivePage = { id: "", parts: null, stats: null };
document.addEventListener("DOMContentLoaded", function () {
  "use strict";
  var A = window.ArchivePage, box = document.getElementById("arch"), stats = document.getElementById("astats");
  var ROLE = { Damage: "⚔️", Tank: "🛡️", Support: "💉" };
  var list = [], a = null, B = window.Brand, P = A.parts, show = "", statsFor = "";

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function getJson(u) { return fetch(u + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); }
  function day(iso) { return new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }); }
  function span(x, y) { return day(x) + " – " + (x.slice(0, 7) === y.slice(0, 7) ? +y.slice(8) : day(y)) + ", " + y.slice(0, 4); }

  function champions() {
    return '<ul class="champs">' + a.competition.regions.map(function (r) {
      var id = a.champions[r.code], t = B.byId(id), m = a.competition.matches.filter(function (x) { return x.region === r.code && x.stage === "Final"; })[0];
      var one = m.team1 === id, other = one ? m.team2 : m.team1, w = one ? m.result.wins1 : m.result.wins2, l = one ? m.result.wins2 : m.result.wins1;
      return '<li class="rcard' + (B.isFollowed(id) ? " followed-card" : "") + '"><div class="creg"><span aria-hidden="true">🏆</span> ' + esc(r.name) + " champion</div>" + head(t, "div") +
        '<p class="cfin">Beat ' + esc(B.byId(other).name) + " " + w + "–" + l + " in the Grand final</p></li>";
    }).join("") + "</ul>";
  }
  // A team's name bar, as on Team Rosters: the logo in its own white or black cell, on the team's colours.
  function head(t, tag) {
    return "<" + tag + ' class="rhead" style="' + B.cardStyle(t.id) + '">' + (B.isFollowed(t.id) ? '<span class="star-follow" aria-label="Your team"></span>' : "") +
      '<span class="lcell" style="background:' + (B.logoBg(t.id) || "#ffffff") + '">' + B.mark(t.id) + '</span>' + B.teamLink(t.id, '<span class="tname">' + esc(t.name) + "</span>") + ' <span class="tcode">' + esc(t.id) + "</span></" + tag + ">";
  }
  function roster(t) {
    return '<li class="rcard' + (B.isFollowed(t.id) ? " followed-card" : "") + '">' + head(t, "h5") + '<ul class="plist">' + a.rosters[t.id].map(function (p) {
      // The same line as Team Rosters: role emoji, flag, name, age (words as tooltips + for screen readers). The age is the
      // frozen one from when the competition ended, so there is no OWL-eligibility mark here.
      return '<li><span class="role" title="' + esc(p.role) + '"><span aria-hidden="true">' + ROLE[p.role] + '</span><span class="vh">' + esc(p.role) + "</span></span>" +
        '<span class="flag" title="' + esc(p.nation) + '"><span aria-hidden="true">' + esc(p.flag) + '</span><span class="vh">' + esc(p.nation) + "</span></span>" +
        '<span class="pcell"><button type="button" class="pname plink" data-p="' + esc(p.name) + '" aria-haspopup="dialog">' + esc(p.name) + "</button></span>" +
        (p.age === null ? '<span class="age"></span>' : '<span class="age" title="Age ' + p.age + '"><span class="vh">Age </span>' + p.age + "</span>") + "</li>";
    }).join("") + "</ul></li>";
  }
  function region(r) {
    // Its own id, so hiding a results card here doesn't hide it on Schedule.
    var c = { id: a.id, regions: a.competition.regions, matches: a.competition.matches };
    var ms = c.matches.filter(function (m) { return m.region === r.code; });
    var semis = ms.filter(function (m) { return /^Semi/.test(m.stage); }), fin = ms.filter(function (m) { return m.stage === "Final"; });
    var teams = a.teams.filter(function (t) { return t.region === r.code; }).sort(function (x, y) { return (B.isFollowed(y.id) - B.isFollowed(x.id)) || x.name.localeCompare(y.name); });
    return '<section class="areg" aria-labelledby="ar-h"><h3 id="ar-h">' + esc(r.name) + "</h3>" +
      '<h4 class="sec">Playoffs</h4><div class="bcols"><div class="bcol"><h5>Semifinals</h5><div class="bstack">' + semis.map(P.bmatch).join("") + '</div></div><div class="bcol"><h5>Grand final</h5><div class="bstack">' + fin.map(P.bmatch).join("") + "</div></div></div>" +
      '<h4 class="sec">Group standings and results</h4><div class="groups">' + r.groups.map(function (g) { return '<div class="gcol">' + P.groupTable(g, 2) + P.groupResults(c, r, g) + "</div>"; }).join("") + "</div>" +
      '<h4 class="sec">Rosters</h4><p class="muted small">The players who played, with their age on the first match day (' + esc(day(a.sim[0]) + ", " + a.sim[0].slice(0, 4)) + ' on the sim calendar).</p><ul class="rgrid">' + teams.map(roster).join("") + "</ul></section>";
  }

  // The address keeps the choice: #amer, #korea, #stats (a region's code works too).
  function slug(code) { return code === "stats" ? code : window.Brand.region(code).toLowerCase(); }
  function fromHash() {
    var h = location.hash.slice(1).toLowerCase();
    return h === "stats" ? h : window.Brand.REGIONS.filter(function (c) { return c.toLowerCase() === h || slug(c) === h; })[0] || "";
  }

  function draw() {
    if (!a) return;
    P.use({ archive: a.id, teams: a.teams });
    var rs = a.competition.regions;
    if (show !== "stats" && !rs.some(function (r) { return r.code === show; })) {
      // Open on the followed team's region, else the first one.
      var mine = a.teams.filter(function (t) { return B.isFollowed(t.id); })[0];
      show = mine ? mine.region : rs[0].code;
    }
    var h = list.length > 1 ? '<div class="tabs" role="group" aria-label="Competition">' + list.map(function (x) { return '<button type="button" data-season="' + esc(x.id) + '" aria-pressed="' + (x.id === a.id) + '">' + esc(x.name) + "</button>"; }).join("") + "</div>" : "";
    h += '<h3 class="aname">' + esc(a.name) + '</h3><p class="muted">' + esc(span(a.dates[0], a.dates[a.dates.length - 1])) + " · sim dates " + esc(span(a.sim[0], a.sim[1])) + " · " + a.teams.length + " teams, " + a.competition.matches.length + " matches. Kept as it was: later signings, new names and new colors don't change it.</p>" +
      champions() +
      '<div class="tabs" role="group" aria-label="Show">' + rs.map(function (r) { return [r.code, r.name]; }).concat([["stats", "Player stats"]]).map(function (x) {
        return '<button type="button" data-show="' + x[0] + '" aria-pressed="' + (x[0] === show) + '">' + esc(x[1]) + "</button>";
      }).join("") + "</div>";
    if (show !== "stats") h += region(rs.filter(function (r) { return r.code === show; })[0]) +
      '<p class="note">' + esc(window.Times.note) + " 🎥 opens a match's final card. ✓ reached the semifinals, ✗ went out. Arrows show the change on the last group day. Ties: match wins, then map difference, then head-to-head, then a coin flip (*).</p>";
    box.innerHTML = h;
    stats.hidden = show !== "stats";
    if (show === "stats" && statsFor !== a.id) { statsFor = a.id; A.stats(B).catch(function () { statsFor = ""; stats.innerHTML = '<h2>Player stats</h2><p class="muted">The stats could not be loaded.</p>'; }); }
  }
  function open(id) {
    return getJson("archive/" + id + "/season.json").then(function (d) { a = d; A.id = d.id; B = window.Brand.frozen(d.id, d.teams); draw(); });
  }
  function fail() { box.innerHTML = '<p class="muted">The archive could not be loaded. Please try again in a few minutes.</p>'; }

  box.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button"), again;
    if (!b) return;
    if (b.dataset.show) { show = b.dataset.show; try { history.replaceState(null, "", "#" + slug(show)); } catch (x) { /* a local file */ } draw(); again = '[data-show="' + show + '"]'; }
    else if (b.dataset.season) { again = '[data-season="' + b.dataset.season + '"]'; open(b.dataset.season).then(function () { box.querySelector(again).focus(); }, fail); return; }
    else if (b.dataset.day) { P.setHidden(b.dataset.day, !P.hiddenDays()[b.dataset.day]); draw(); again = '[data-day="' + b.dataset.day + '"]'; }
    var n = again && box.querySelector(again); if (n) n.focus();
  });
  window.addEventListener("hashchange", function () { show = fromHash(); draw(); });
  window.addEventListener("prefs", draw);
  window.addEventListener("logos", draw);
  show = fromHash();
  Promise.all([getJson("archive/index.json"), window.Brand.ready]).then(function (r) {
    list = r[0].archives;
    var want = (/[?&]season=([a-z0-9-]+)/.exec(location.search) || [])[1];
    var it = list.filter(function (x) { return x.id === want; })[0] || list[0];
    if (!it) { box.innerHTML = '<p class="muted">Nothing is archived yet.</p>'; return; }
    return open(it.id);
  }).catch(fail);
});
