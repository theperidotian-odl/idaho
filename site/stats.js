// Stats page: each player's rolled match stats from simulated matches (never the Command Center's own lines). Totals, per
// map and per 10 minutes, sortable, with team and role filters; a player's name opens their record match by match.
// data/stats.json holds the older finished matches; the newer finished ones come from data/live.dat (the live page's data),
// counted only once they have ended on the viewer's clock. Exhibitions stop counting at 3 PM Eastern on 12/15 and are then
// wiped; after that only official matches count.
(function () {
  "use strict";
  var SHIFT = 19, ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  // Exhibitions no longer count at all (commissioner 2026-12-12): the page stays blank until Contenders starts on 12/18.
  var EXH_END = Date.UTC(2026, 11, 12, 5); // EXH_STATS_END in src/livetest.ts
  var ROLE = ["Damage", "Damage", "Tank", "Tank", "Support", "Support"], ICON = { Damage: "⚔️", Tank: "🛡️", Support: "💉" };
  var COLS = [["E", "Eliminations"], ["A", "Assists"], ["D", "Deaths"], ["DMG", "Damage"], ["H", "Healing"], ["MIT", "Mitigated"]];
  var B = window.Brand, view = document.getElementById(window.ArchivePage ? "astats" : "view"); // the Archive page shows this table too
  var NOW = (function () { var m = /[?&]now=(\d+)/.exec(location.search); return m ? +m[1] : 0; })(); // for screenshots: ?now=<ms>
  var RT = window.Rating, RK = 11; // the Rating column's sort key (commissioner, 2026-12-27: sorted by it at first)
  var players = [], label = "", per = "map", sortK = RK, sortDir = -1, fTeam = "", fRole = "";

  function esc(s) { return String(s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }
  function decode(text) {
    var out = ""; text = text.trim();
    for (var i = 0; i < text.length; i++) { var k = ALPHABET.indexOf(text.charAt(i)); out += k < 0 ? text.charAt(i) : ALPHABET.charAt((k - SHIFT + 64) % 64); }
    var bin = atob(out), bytes = new Uint8Array(bin.length);
    for (var j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  function team(id) { return B.byId(id) || { id: id, name: id, emoji: "" }; }

  // The same sums as src/stats.ts recordsOf: one line per player per finished match.
  function addMatch(m, byKey) {
    var ids = [m.t1.id, m.t2.id], acc = {};
    m.m.forEach(function (x) {
      var min = (x.e - x.s) / 60000, rated = RT.ofMap(x);
      [x.l1, x.l2].forEach(function (names, s) {
        names.forEach(function (n, i) {
          var k = s + "|" + n, a = acc[k] || (acc[k] = { s: s, n: n, role: ROLE[i], maps: 0, min: 0, v: [0, 0, 0, 0, 0, 0], rt: [] });
          a.maps++; a.min += min; a.rt.push(rated[s][i]);
          (x.f || []).forEach(function (f) { for (var j = 0; j < 6; j++) a.v[j] += f[2 + (s * 6 + i) * 6 + j]; });
        });
      });
    });
    Object.keys(acc).forEach(function (k) {
      var a = acc[k], tm = ids[a.s], key = tm + "|" + a.n;
      var p = byKey[key] || (byKey[key] = { n: a.n, role: a.role, r: [] });
      p.r.push([m.s, tm, ids[1 - a.s], a.maps, Math.round(a.min * 10) / 10].concat(a.v.map(Math.round), [m.w === a.s + 1 ? 1 : 0, a.rt]));
    });
  }

  function load() {
    var t = NOW || Date.now();
    var sj = fetch((window.ArchivePage ? "archive/" + window.ArchivePage.id + "/" : "data/") + "stats.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    var lv = window.ArchivePage ? null : fetch("data/live.dat?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (x) { return x ? decode(x) : null; }).catch(function () { return null; });
    return Promise.all([sj, lv, B.ready]).then(function (res) {
      var st = res[0], live = res[1], byKey = {}, until = st ? st.until : 0, wiped = t >= EXH_END;
      label = wiped ? "Official matches" : "Exhibitions (until 3 PM ET on 12/15, then wiped)";
      if (st && !(wiped && st.label === "Exhibitions")) st.players.forEach(function (p) {
        p.r.forEach(function (r) { var key = r[1] + "|" + p.n, q = byKey[key] || (byKey[key] = { n: p.n, role: p.role, r: [] }); q.r.push(r); });
      });
      // A finished competition kept in the Archive shows its teams as they were.
      if (st && st.archive) B = window.Brand.frozen(st.archive, st.teams);
      if (live) live.matches.forEach(function (m) {
        if (m.s < until || m.e > t || (wiped && m.label === "Exhibition")) return;
        addMatch(m, byKey);
      });
      players = Object.keys(byKey).map(function (k) {
        var p = byKey[k], tot = [0, 0, 0, 0, 0, 0], maps = 0, min = 0, w = 0, rt = [];
        p.r.forEach(function (r) { maps += r[3]; min += r[4]; w += r[11]; rt = rt.concat(r[12] || []); for (var j = 0; j < 6; j++) tot[j] += r[5 + j]; });
        p.r.sort(function (a, b) { return b[0] - a[0]; });
        return { key: k, n: p.n, team: k.slice(0, k.indexOf("|")), role: p.role, r: p.r, maps: maps, min: min, gp: p.r.length, w: w, tot: tot, rating: RT.avg(rt) };
      });
    });
  }

  function val(p, j) { return per === "map" ? p.tot[j] / Math.max(1, p.maps) : per === "10" ? (p.tot[j] * 10) / Math.max(1, p.min) : p.tot[j]; }
  function fmt(v, j) {
    if (per === "tot") return Math.round(v).toLocaleString();
    return j < 3 ? v.toFixed(1) : Math.round(v).toLocaleString();
  }
  function sortVal(p, k) { return k === RK ? (p.rating === null ? -1 : p.rating) : k === 0 ? p.n.toLowerCase() : k === 1 ? p.team : k === 2 ? p.role : k === 3 ? p.maps : k === 4 ? p.w / Math.max(1, p.gp) : val(p, k - 5); }

  // A rating cell: the number, bold when it's a great map (1.15 and up), dimmed when it's a rough one (under 0.90).
  function rcell(r, tag) {
    tag = tag || "td";
    return "<" + tag + ' class="rt' + (r === null ? "" : r >= 1.15 ? " hi" : r < 0.9 ? " lo" : "") + '">' + RT.fmt(r) + "</" + tag + ">";
  }
  function detail(p) {
    var h = '<h4>' + B.label(team(p.team).name) + '</h4><div class="tw" tabindex="0" role="region" aria-label="' + esc(p.n) + ' match by match"><table class="mt"><thead><tr><th scope="col">Date</th><th scope="col">Opponent</th><th scope="col">Result</th><th scope="col">Maps</th><th scope="col">Min</th><th scope="col"><abbr title="Average map rating, 1.00 = average for the role">Rating</abbr></th><th scope="col">By map</th>' +
      COLS.map(function (c) { return '<th scope="col"><abbr title="' + c[1] + '">' + c[0] + "</abbr></th>"; }).join("") + "</tr></thead><tbody>";
    p.r.forEach(function (r) {
      var o = team(r[2]);
      h += "<tr><td>" + esc(window.Times.day(r[0]) + " · " + window.Times.clock(r[0])) + "</td><td>" + (B.mark(r[2]) ? B.mark(r[2]) + " " : "") + esc(o.id) +
        '</td><td><span class="wl ' + (r[11] ? "w" : "l") + '">' + (r[11] ? "W" : "L") + "</span></td><td>" + r[3] + "</td><td>" + Math.round(r[4]) + "</td>" + rcell(RT.avg(r[12] || [])) + '<td class="bymap">' + (r[12] || []).map(function (x, i) { return '<span title="Map ' + (i + 1) + '">' + RT.fmt(x) + "</span>"; }).join(" · ") + "</td>" +
        [5, 6, 7, 8, 9, 10].map(function (j) { return "<td>" + r[j].toLocaleString() + "</td>"; }).join("") + "</tr>";
    });
    return h + "</tbody></table></div>";
  }

  function draw() {
    var teams = {}; players.forEach(function (p) { teams[p.team] = 1; });
    var list = players.filter(function (p) { return (!fTeam || p.team === fTeam) && (!fRole || p.role === fRole); });
    list.sort(function (a, b) { var x = sortVal(a, sortK), y = sortVal(b, sortK); return (x < y ? -1 : x > y ? 1 : 0) * sortDir || a.n.localeCompare(b.n); });
    var heads = [["Player", 0], ["Team", 1], ["Role", 2], ["Maps", 3], ["Match", 4, "Matches won–lost"], ["Rating", RK, "Average map rating: 1.00 is an average map for the role"]].concat(COLS.map(function (c, j) { return [c[0], 5 + j, c[1]]; }));
    var h = "<h2>" + (window.ArchivePage ? "Player stats" : "Stats") + "</h2><p class=\"muted\">" + esc(label) + ". Rolled numbers from simulated matches; finished matches only. Select a player for their match-by-match record and chemistry.</p>" +
      '<p class="muted small rtnote"><b>Rating</b>: how a player did on each map against others in their role, from the stats per 10 minutes. 1.00 is average, 1.15 and up great, under 0.90 rough. Winning the map adds 0.05; losing takes 0.05 off.</p>' +
      '<div class="ctrls"><div class="seg" role="group" aria-label="Show">' + [["map", "Per map"], ["10", "Per 10 min"], ["tot", "Totals"]].map(function (b) {
        return '<button type="button" data-per="' + b[0] + '" aria-pressed="' + String(per === b[0]) + '">' + b[1] + "</button>";
      }).join("") + "</div>" +
      '<label>Team <select id="fteam"><option value="">All teams</option>' + Object.keys(teams).sort().map(function (id) { return '<option value="' + esc(id) + '"' + (fTeam === id ? " selected" : "") + ">" + esc(team(id).name) + "</option>"; }).join("") + "</select></label>" +
      '<label>Role <select id="frole"><option value="">All roles</option>' + ["Damage", "Tank", "Support"].map(function (r) { return '<option' + (fRole === r ? " selected" : "") + ">" + r + "</option>"; }).join("") + "</select></label></div>";
    if (!players.length) { view.innerHTML = h + '<p class="muted">No official matches yet. Stats start with Contenders Season 0 on Friday, December 18.</p>'; return; }
    h += '<div class="tw" tabindex="0" role="region" aria-label="Player stats, scrolls sideways"><table class="st"><thead><tr>' + heads.map(function (c) {
      var on = sortK === c[1], dir = on ? (sortDir < 0 ? "descending" : "ascending") : "none";
      return '<th scope="col" aria-sort="' + dir + '"' + (c[1] === 0 ? ' class="pl"' : "") + '><button type="button" data-sort="' + c[1] + '"' + (c[2] ? ' title="' + c[2] + '"' : "") + ">" + esc(c[0]) + "</button></th>";
    }).join("") + "</tr></thead><tbody>";
    list.forEach(function (p) {
      var t = team(p.team);
      h += '<tr class="' + (B.isFollowed(p.team) ? "followed" : "") + '"><th scope="row" class="pl"><button type="button" class="plink" data-p="' + esc(p.n) + '" aria-haspopup="dialog">' + esc(p.n) + "</button></th>" +
        "<td>" + (B.mark(p.team) ? B.mark(p.team) + " " : "") + esc(t.id) + '</td><td><span aria-hidden="true">' + ICON[p.role] + "</span> " + esc(p.role) + "</td><td>" + p.maps + "</td><td>" + p.w + "–" + (p.gp - p.w) + "</td>" + rcell(p.rating) +
        [0, 1, 2, 3, 4, 5].map(function (j) { return "<td>" + fmt(val(p, j), j) + "</td>"; }).join("") + "</tr>";
    });
    view.innerHTML = h + "</tbody></table></div>";
  }

  view.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button");
    if (!b) return;
    var sel = null;
    if (b.dataset.per) { per = b.dataset.per; sel = 'button[data-per="' + per + '"]'; }
    else if (b.dataset.sort) { var k = +b.dataset.sort; if (sortK === k) sortDir = -sortDir; else { sortK = k; sortDir = k <= 2 ? 1 : -1; } sel = 'button[data-sort="' + k + '"]'; }
    else return;
    draw(); var nb = sel && view.querySelector(sel); if (nb) nb.focus();
  });
  view.addEventListener("change", function (e) {
    if (e.target.id === "fteam") fTeam = e.target.value; else if (e.target.id === "frole") fRole = e.target.value; else return;
    var id = e.target.id; draw(); var el = document.getElementById(id); if (el) el.focus();
  });
  // The player pop-up shows the match-by-match record under the chemistry on this page.
  window.PlayerCard.extra = function (name) {
    var mine = players.filter(function (p) { return p.n === name; });
    return mine.length ? "<section><h3>Match by match</h3>" + mine.map(detail).join("") + "</section>" : "";
  };
  // ...and the newest map ratings (this page also counts the matches in data/live.dat), newest map first.
  window.PlayerCard.ratings = function (name) {
    var l = [];
    players.forEach(function (p) { if (p.n === name) p.r.forEach(function (r) { l.push([r[0], r[12] || []]); }); });
    if (!l.length) return null;
    l.sort(function (a, b) { return b[0] - a[0]; });
    return l.reduce(function (o, x) { return o.concat(x[1].slice().reverse()); }, []);
  };
  window.addEventListener("prefs", draw);
  if (window.ArchivePage) window.ArchivePage.stats = function (b) { B = b; return load().then(draw); };
  else load().then(draw).catch(function () { view.innerHTML = '<h2>Stats</h2><p class="muted">The stats could not be loaded.</p>'; });
})();
