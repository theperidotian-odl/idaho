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
  function team(id, b) { return (b || B).byId(id) || { id: id, name: id, emoji: "" }; }

  // The same sums as src/stats.ts recordsOf: one line per player per finished match.
  function addMatch(m, byKey) {
    var ids = [m.t1.id, m.t2.id], acc = {};
    m.m.forEach(function (x) {
      var min = (x.e - x.s) / 60000, rated = RT.ofMap(x, compOf(m.label));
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
      p.r.push([m.s, tm, ids[1 - a.s], a.maps, Math.round(a.min * 10) / 10].concat(a.v.map(Math.round), [m.w === a.s + 1 ? 1 : 0, a.rt, compOf(m.label), m.k]));
    });
  }

  // Competitions (commissioner, 2026-12-27): every official competition, newest first, plus "All competitions" (one row per
  // player). Each match line says its competition (r[13]); the current one comes from data/stats.json + data/live.dat, finished
  // ones from the Archive (archive/<id>/stats.json). The page opens on the competition that started a match last.
  var ALL = "*", lines = [], comps = [], fComp = "", frozenB = {}, sigs = {}, nats = {}, NK = 12; // NK: the Nation column's sort key
  // Signature heroes (public), from players.json, shown as the box score's small icons right of Role (commissioner, 2026-12-27).
  var sigLoad = fetch("players.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
    .then(function (d) { ((d && d.players) || []).forEach(function (p) { if (p.heroes && p.heroes.length) sigs[p.name] = p.heroes; if (p.nation) nats[p.name] = { n: p.nation, f: p.flag || "" }; }); return window.HeroIcons ? window.HeroIcons.ready : null; });
  // Nationality (commissioner, 2026-12-27): flag emoji + nation, from players.json.
  function natCell(n) { var x = nats[n]; return '<td class="nat">' + (x ? (x.f ? '<span aria-hidden="true">' + x.f + "</span> " : "") + esc(x.n) : '<span class="muted">–</span>') + "</td>"; }
  function sigCell(n) { var h = sigs[n] || []; return '<td class="sig">' + (h.length && window.HeroIcons ? h.map(window.HeroIcons.html).join("") : '<span class="muted">–</span>') + "</td>"; }
  function getJson(u) { return fetch(u + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
  function compOf(label) { return String(label || "").split(" · ")[0]; }
  function load() {
    var t = NOW || Date.now();
    if (window.ArchivePage) {
      return Promise.all([getJson("archive/" + window.ArchivePage.id + "/stats.json"), B.ready, sigLoad]).then(function (res) {
        var st = res[0]; label = "Official matches";
        lines = []; comps = [];
        if (st) st.players.forEach(function (p) { p.r.forEach(function (r) { lines.push({ n: p.n, role: p.role, r: r, c: r[13] || window.ArchivePage.id, arch: window.ArchivePage.id }); }); });
        fComp = ALL; build();
      });
    }
    var sj = getJson("data/stats.json"), ai = getJson("archive/index.json");
    var lv = fetch("data/live.dat?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (x) { return x ? decode(x) : null; }).catch(function () { return null; });
    return Promise.all([sj, lv, ai, B.ready, sigLoad]).then(function (res) {
      var st = res[0], live = res[1], idx = res[2], until = st ? st.until : 0, wiped = t >= EXH_END, seen = {}, started = {};
      label = wiped ? "Official matches" : "Exhibitions (until 3 PM ET on 12/15, then wiped)";
      lines = [];
      if (st && !(wiped && st.label === "Exhibitions")) st.players.forEach(function (p) {
        p.r.forEach(function (r) { var c = r[13] || "Contenders Season 0"; seen[c] = 1; lines.push({ n: p.n, role: p.role, r: r, c: c, arch: st.archive || "" }); });
      });
      // A finished competition kept in the Archive shows its teams as they were.
      if (st && st.archive) frozenB[st.archive] = window.Brand.frozen(st.archive, st.teams);
      if (live) live.matches.forEach(function (m) {
        if (m.label === "Exhibition") return;
        if (m.s <= t) started[compOf(m.label)] = Math.max(started[compOf(m.label)] || 0, m.s);
        if (m.s < until || m.e > t) return;
        var byKey = {}; addMatch(m, byKey);
        Object.keys(byKey).forEach(function (k) { byKey[k].r.forEach(function (r) { seen[r[13]] = 1; lines.push({ n: byKey[k].n, role: byKey[k].role, r: r, c: r[13], arch: "" }); }); });
      });
      // Finished competitions not already in data/stats.json come from the Archive.
      var more = ((idx && idx.archives) || []).filter(function (a) { return !seen[a.name]; });
      return Promise.all(more.map(function (a) { return Promise.all([getJson("archive/" + a.id + "/stats.json"), getJson("archive/" + a.id + "/season.json")]); })).then(function (sts) {
        sts.forEach(function (pair, i) {
          var x = pair[0], a = more[i];
          if (!x) return;
          frozenB[a.id] = window.Brand.frozen(a.id, (pair[1] && pair[1].teams) || []);
          x.players.forEach(function (p) { p.r.forEach(function (r) { lines.push({ n: p.n, role: p.role, r: r, c: r[13] || a.name, arch: a.id }); }); });
        });
        var last = {};
        lines.forEach(function (l) { last[l.c] = Math.max(last[l.c] || 0, l.r[0]); });
        Object.keys(started).forEach(function (c) { last[c] = Math.max(last[c] || 0, started[c]); });
        comps = Object.keys(last).sort(function (a, b) { return last[b] - last[a]; });
        if (!fComp || (fComp !== ALL && comps.indexOf(fComp) < 0)) fComp = comps[0] || ALL;
        build();
      });
    });
  }
  // The team as it was in that competition (an archived one keeps its old name and logo).
  function brandOf(l) { return window.ArchivePage ? B : l.arch && frozenB[l.arch] ? frozenB[l.arch] : window.Brand; }
  /** Rows for the chosen competition: one per player and team, or in All competitions one per player (their latest team). */
  function build() {
    var byKey = {}, one = fComp === ALL && !window.ArchivePage;
    lines.forEach(function (l) {
      if (fComp !== ALL && l.c !== fComp) return;
      if (one && fTeam && l.r[1] !== fTeam) return; // a team picked in All: only that team's matches count
      var key = one ? l.n : l.r[1] + "|" + l.n, p = byKey[key] || (byKey[key] = { n: l.n, role: l.role, r: [], last: -1, team: l.r[1], arch: l.arch });
      p.r.push(l.r);
      if (l.r[0] > p.last) { p.last = l.r[0]; p.team = l.r[1]; p.role = l.role; p.arch = l.arch; }
    });
    players = Object.keys(byKey).map(function (k) {
      var p = byKey[k], tot = [0, 0, 0, 0, 0, 0], maps = 0, min = 0, w = 0, rt = [];
      p.r.forEach(function (r) { maps += r[3]; min += r[4]; w += r[11]; rt = rt.concat(r[12] || []); for (var j = 0; j < 6; j++) tot[j] += r[5 + j]; });
      p.r.sort(function (a, b) { return b[0] - a[0]; });
      return { key: k, n: p.n, team: p.team, arch: p.arch, role: p.role, r: p.r, maps: maps, min: min, gp: p.r.length, w: w, tot: tot, rating: RT.avg(rt) };
    });
  }

  function val(p, j) { return per === "map" ? p.tot[j] / Math.max(1, p.maps) : per === "10" ? (p.tot[j] * 10) / Math.max(1, p.min) : p.tot[j]; }
  function fmt(v, j) {
    if (per === "tot") return Math.round(v).toLocaleString();
    return j < 3 ? v.toFixed(1) : Math.round(v).toLocaleString();
  }
  function sortVal(p, k) { return k === NK ? (nats[p.n] ? nats[p.n].n : "~") : k === RK ? (p.rating === null ? -1 : p.rating) : k === 0 ? p.n.toLowerCase() : k === 1 ? p.team : k === 2 ? p.role : k === 3 ? p.maps : k === 4 ? p.w / Math.max(1, p.gp) : val(p, k - 5); }

  // A rating cell: the number, bold when it's a great map (1.15 and up), dimmed when it's a rough one (under 0.90).
  function rcell(r, tag) {
    tag = tag || "td";
    return "<" + tag + ' class="rt' + (r === null ? "" : r >= 1.15 ? " hi" : r < 0.9 ? " lo" : "") + '">' + RT.fmt(r) + "</" + tag + ">";
  }
  /** One table of the pop-up's Match by match: a player's matches for one team in one competition, newest first, each with a
   *  🎥 Recap link to its match page (commissioner, 2026-12-27). */
  function detail(g) {
    var b = brandOf(g), h = "<h4>" + b.label(team(g.team, b).name) + (window.ArchivePage ? "" : ' <span class="muted small">· ' + esc(g.c) + "</span>") + '</h4><div class="tw" tabindex="0" role="region" aria-label="' + esc(g.n) + " match by match, " + esc(g.c) + '"><table class="mt"><thead><tr><th scope="col">Date</th><th scope="col">Opponent</th><th scope="col">Result</th><th scope="col">Recap</th><th scope="col">Maps</th><th scope="col">Min</th><th scope="col"><abbr title="Average map rating, 1.00 = average for the role">Rating</abbr></th><th scope="col">By map</th>' +
      COLS.map(function (c) { return '<th scope="col"><abbr title="' + c[1] + '">' + c[0] + "</abbr></th>"; }).join("") + "</tr></thead><tbody>";
    g.r.forEach(function (r) {
      var o = team(r[2], b), id = /^CON-/.test(r[14] || "") ? r[14].slice(4) : "";
      var recap = id ? '<a class="cam" href="live.html?match=' + encodeURIComponent(id) + (g.arch ? "&amp;archive=" + encodeURIComponent(g.arch) + (window.ArchivePage ? "&amp;from=archive" : "") : "") +
        '" title="Recap: final result and box score" aria-label="Recap: ' + esc(team(r[1], b).name + " vs " + o.name + ", " + window.Times.day(r[0])) + '">🎥</a>' : "";
      h += "<tr><td>" + esc(window.Times.day(r[0]) + " · " + window.Times.clock(r[0])) + "</td><td>" + (b.mark(r[2]) ? b.mark(r[2]) + " " : "") + esc(o.id) +
        '</td><td><span class="wl ' + (r[11] ? "w" : "l") + '">' + (r[11] ? "W" : "L") + '</span></td><td class="rc">' + recap + "</td><td>" + r[3] + "</td><td>" + Math.round(r[4]) + "</td>" + rcell(RT.avg(r[12] || [])) + '<td class="bymap">' + (r[12] || []).map(function (x, i) { return '<span title="Map ' + (i + 1) + '">' + RT.fmt(x) + "</span>"; }).join(" · ") + "</td>" +
        [5, 6, 7, 8, 9, 10].map(function (j) { return "<td>" + r[j].toLocaleString() + "</td>"; }).join("") + "</tr>";
    });
    return h + "</tbody></table></div>";
  }

  function draw() {
    var teams = {};
    lines.forEach(function (l) { if (fComp === ALL || l.c === fComp) teams[l.r[1]] = teams[l.r[1]] || brandOf(l); });
    var list = players.filter(function (p) { return (!fTeam || p.team === fTeam) && (!fRole || p.role === fRole); });
    list.sort(function (a, b) { var x = sortVal(a, sortK), y = sortVal(b, sortK); return (x < y ? -1 : x > y ? 1 : 0) * sortDir || a.n.localeCompare(b.n); });
    var heads = [["Player", 0], ["Team", 1], ["Role", 2], ["Nation", NK], ["Maps", 3], ["Match", 4, "Matches won–lost"], ["Rating", RK, "Average map rating: 1.00 is an average map for the role"]].concat(COLS.map(function (c, j) { return [c[0], 5 + j, c[1]]; }));
    var h = "<h2>" + (window.ArchivePage ? "Player stats" : "Stats") + "</h2><p class=\"muted\">" + esc(label) + ". Rolled numbers from simulated matches; finished matches only. Select a player for their match-by-match record and chemistry.</p>" +
      '<p class="muted small rtnote"><b>Rating</b>: how a player did on each map against others in their role, from the stats per 10 minutes. 1.00 is average, 1.15 and up great, under 0.90 rough. Winning the map adds 0.05; losing takes 0.05 off.</p>' +
      '<div class="ctrls"><div class="seg" role="group" aria-label="Show">' + [["map", "Per map"], ["10", "Per 10 min"], ["tot", "Totals"]].map(function (b) {
        return '<button type="button" data-per="' + b[0] + '" aria-pressed="' + String(per === b[0]) + '">' + b[1] + "</button>";
      }).join("") + "</div>" +
      (window.ArchivePage ? "" : '<label>Competition <select id="fcomp">' + comps.map(function (c) { return "<option" + (fComp === c ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") +
        '<option value="' + ALL + '"' + (fComp === ALL ? " selected" : "") + ">All competitions</option></select></label>") +
      '<label>Team <select id="fteam"><option value="">All teams</option>' + Object.keys(teams).sort().map(function (id) { return '<option value="' + esc(id) + '"' + (fTeam === id ? " selected" : "") + ">" + esc(team(id, teams[id]).name) + "</option>"; }).join("") + "</select></label>" +
      '<label>Role <select id="frole"><option value="">All roles</option>' + ["Damage", "Tank", "Support"].map(function (r) { return '<option' + (fRole === r ? " selected" : "") + ">" + r + "</option>"; }).join("") + "</select></label></div>";
    if (!players.length) { view.innerHTML = h + '<p class="muted">' + (lines.length ? "No finished matches in " + esc(fComp === ALL ? "any competition" : fComp) + " yet." : "No official matches yet.") + "</p>"; return; }
    h += '<div class="tw" tabindex="0" role="region" aria-label="Player stats, scrolls sideways"><table class="st"><thead><tr>' + heads.map(function (c) {
      var on = sortK === c[1], dir = on ? (sortDir < 0 ? "descending" : "ascending") : "none";
      return (c[1] === 3 ? '<th scope="col" class="sigh">Heroes</th>' : "") + '<th scope="col" aria-sort="' + dir + '"' + (c[1] === 0 ? ' class="pl"' : "") + '><button type="button" data-sort="' + c[1] + '"' + (c[2] ? ' title="' + c[2] + '"' : "") + ">" + esc(c[0]) + "</button></th>";
    }).join("") + "</tr></thead><tbody>";
    list.forEach(function (p) {
      var b = brandOf(p), t = team(p.team, b);
      h += '<tr class="' + (window.Brand.isFollowed(p.team) ? "followed" : "") + '"><th scope="row" class="pl"><button type="button" class="plink" data-p="' + esc(p.n) + '" aria-haspopup="dialog">' + esc(p.n) + "</button></th>" +
        "<td>" + (b.mark(p.team) ? b.mark(p.team) + " " : "") + esc(t.id) + '</td><td><span aria-hidden="true">' + ICON[p.role] + "</span> " + esc(p.role) + "</td>" + natCell(p.n) + sigCell(p.n) + "<td>" + p.maps + "</td><td>" + p.w + "–" + (p.gp - p.w) + "</td>" + rcell(p.rating) +
        [0, 1, 2, 3, 4, 5].map(function (j) { return "<td>" + fmt(val(p, j), j) + "</td>"; }).join("") + "</tr>";
    });
    view.innerHTML = h + "</tbody></table></div>";
  }

  view.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button");
    if (!b) return;
    var sel = null;
    if (b.dataset.per) { per = b.dataset.per; sel = 'button[data-per="' + per + '"]'; }
    else if (b.dataset.sort) { var k = +b.dataset.sort; if (sortK === k) sortDir = -sortDir; else { sortK = k; sortDir = k <= 2 || k === NK ? 1 : -1; } sel = 'button[data-sort="' + k + '"]'; }
    else return;
    draw(); var nb = sel && view.querySelector(sel); if (nb) nb.focus();
  });
  view.addEventListener("change", function (e) {
    if (e.target.id === "fcomp") { fComp = e.target.value; fTeam = ""; }
    else if (e.target.id === "fteam") fTeam = e.target.value; else if (e.target.id === "frole") fRole = e.target.value; else return;
    var id = e.target.id; build(); draw(); var el = document.getElementById(id); if (el) el.focus();
  });
  // The player pop-up shows the match-by-match record under the chemistry on this page.
  window.PlayerCard.extra = function (name) {
    var groups = {}, mine = [];
    lines.forEach(function (l) {
      if (l.n !== name) return;
      var k = l.c + "|" + l.r[1], g = groups[k] || (groups[k] = { n: l.n, c: l.c, team: l.r[1], arch: l.arch, r: [], last: 0 });
      g.r.push(l.r); g.last = Math.max(g.last, l.r[0]);
    });
    Object.keys(groups).forEach(function (k) { groups[k].r.sort(function (a, b) { return b[0] - a[0]; }); mine.push(groups[k]); });
    mine.sort(function (a, b) { return b.last - a.last; });
    return mine.length ? "<section><h3>Match by match</h3>" + mine.map(detail).join("") + "</section>" : "";
  };
  // ...and the newest map ratings (this page also counts the matches in data/live.dat), newest map first.
  window.PlayerCard.ratings = function (name) {
    var l = [];
    lines.forEach(function (x) { if (x.n === name) l.push([x.r[0], x.r[12] || []]); });
    if (!l.length) return null;
    l.sort(function (a, b) { return b[0] - a[0]; });
    return l.reduce(function (o, x) { return o.concat(x[1].slice().reverse()); }, []);
  };
  window.addEventListener("prefs", draw);
  if (window.ArchivePage) window.ArchivePage.stats = function (b) { B = b; return load().then(draw); };
  else load().then(draw).catch(function () { view.innerHTML = '<h2>Stats</h2><p class="muted">The stats could not be loaded.</p>'; });
})();
