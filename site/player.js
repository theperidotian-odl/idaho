// The player pop-up (commissioner, 2026-12-23): select a player's name anywhere on the site for who they are, the teams they
// have played for, and their chemistry map: a web of the players they have shared a team with, thicker lines for stronger
// chemistry. Selecting a name in the web moves to that player; "Whole team" shows their current team together.
// Any element with data-p="<player name>" opens it. Data: players.json and chemistry.json (src/chemistry.ts), read on first use.
// A page can add its own section through PlayerCard.extra (the Stats page's match-by-match record).
window.PlayerCard = { extra: null };
(function () {
  "use strict";
  var RING = 8; // the most teammates drawn around a player; the list beside the web has everyone
  var data = null, dlg = null, name = "", mode = "player", opener = null;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  function get(u) { return fetch(u + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); }
  function load() {
    if (!data) data = Promise.all([get("players.json"), window.HeroIcons ? window.HeroIcons.ready : null, get("chemistry.json").catch(function () { return { ids: {}, names: {}, pairs: [] }; }), window.Brand.ready,
      get("trophies.json").catch(function () { return { teams: {}, players: {} }; }),
      get("data/stats.json").catch(function () { return { players: [] }; }),
      get("signings.json").catch(function () { return { players: {} }; })]).then(function (r) {
      var byId = {}, byName = {}, ties = {};
      r[0].players.forEach(function (p) { byId[p.id] = p; byName[p.name] = p; });
      r.splice(1, 1); r[1].pairs.forEach(function (x) {
        [[x[0], x[1]], [x[1], x[0]]].forEach(function (y) { (ties[y[0]] = ties[y[0]] || []).push({ id: y[1], c: x[2], n: x[3], w: x[4], l: x[5] }); });
      });
      // Map ratings (site/rating.js) from the Stats page's data, newest map first. A page with fresher numbers (Stats) gives its own.
      var rated = {};
      (r[4].players || []).forEach(function (p) { (p.r || []).forEach(function (x) { (rated[p.n] = rated[p.n] || []).push([x[0], x[12] || []]); }); });
      Object.keys(rated).forEach(function (n) { rated[n] = rated[n].sort(function (a, b) { return b[0] - a[0]; }).reduce(function (l, x) { return l.concat(x[1].slice().reverse()); }, []); });
      return { rated: rated, players: r[0].players, emoji: r[0].roleEmoji, byId: byId, byName: byName, ties: ties, ids: r[1].ids, names: r[1].names, trophies: r[3].players || {}, signed: r[5].players || {} };
    });
    data.catch(function () { data = null; }); // try again on the next click
    return data;
  }
  function nameOf(d, id) { return d.byId[id] ? d.byId[id].name : d.names[id] || id; }
  /** A player by the name shown: today's name, or one they played under before. */
  function find(d, n) { var p = d.byName[n] || d.byId[d.ids[n]]; return p || { id: d.ids[n] || n, name: n, club: "", played: [], heroes: [] }; }
  function age(p) {
    var sim = window.SimClock ? window.SimClock.at(Date.now()) : null;
    if (sim === null || !p.birthday) return null;
    var now = new Date(sim).toISOString().slice(0, 10);
    return +now.slice(0, 4) - +p.birthday.slice(0, 4) - (now.slice(5) < p.birthday.slice(5) ? 1 : 0);
  }
  function tie(d, a, b) { return (d.ties[a] || []).filter(function (t) { return t.id === b; })[0]; }
  function strongest(a, b) { return b.c - a.c || b.n - a.n; }
  function num(c) { return Math.round(c); }

  /** The web: `ids` around an oval, `me` (or nobody) in the middle. */
  function web(d, ids, me) {
    var at = {}, lines = "", scores = "", turn = ids.length % 2 ? 0 : Math.PI / ids.length;
    ids.forEach(function (id, i) { var a = -Math.PI / 2 + turn + (2 * Math.PI * i) / ids.length; at[id] = [50 + 36 * Math.cos(a), 50 + 41 * Math.sin(a)]; });
    if (me) at[me] = [50, 50];
    function line(a, b, t, mine) {
      return '<line x1="' + at[a][0] + '" y1="' + at[a][1] + '" x2="' + at[b][0] + '" y2="' + at[b][1] + '" stroke-width="' + (1 + t.c * 0.14).toFixed(1) + '"' + (mine ? ' class="mine"' : "") + "/>";
    }
    ids.forEach(function (a, i) { ids.slice(i + 1).forEach(function (b) { var t = tie(d, a, b); if (t) lines += line(a, b, t, !me); }); });
    if (me) ids.forEach(function (id) {
      var t = tie(d, me, id), k = 0.56;
      lines += line(me, id, t, true);
      scores += '<span class="score" style="left:' + (50 + (at[id][0] - 50) * k) + "%;top:" + (50 + (at[id][1] - 50) * k) + '%">' + num(t.c) + "</span>";
    });
    function node(id) {
      var pos = ' style="left:' + at[id][0] + "%;top:" + at[id][1] + '%"', n = esc(nameOf(d, id));
      return id === me ? '<span class="node me"' + pos + ">" + n + "</span>" : '<button type="button" class="node" data-p="' + n + '"' + pos + ">" + n + "</button>";
    }
    return '<div class="web" role="group" aria-label="Chemistry map; the table has the same scores"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' + lines + "</svg>" + scores + (me ? node(me) : "") + ids.map(node).join("") + "</div>";
  }
  function table(head, rows) {
    return '<table class="ties"><thead><tr><th scope="col">' + head + '</th><th scope="col">Chemistry</th><th scope="col">Matches</th></tr></thead><tbody>' + rows.map(function (r) {
      return "<tr><th scope=\"row\">" + r[0] + '</th><td class="chem">' + num(r[1].c) + "</td><td>" + r[1].w + "–" + r[1].l + "</td></tr>";
    }).join("") + "</tbody></table>";
  }
  function link(d, id) { var n = esc(nameOf(d, id)); return '<button type="button" class="plink" data-p="' + n + '">' + n + "</button>"; }

  function chem(d, p) {
    var mine = (d.ties[p.id] || []).slice().sort(strongest);
    var squad = p.club ? d.players.filter(function (q) { return q.club === p.club && d.ties[q.id]; }).map(function (q) { return q.id; }) : [];
    var h = "<section><h3>Chemistry</h3>";
    if (!mine.length) return h + '<p class="muted">No official matches yet, so no chemistry to show.</p></section>';
    h += '<p class="muted small">How much two players want to stay together, from 0 to 100. It grows with every official match on the same team, and most of all with wins.</p>';
    if (squad.length < 2) mode = "player";
    else h += '<div class="pctabs" role="group" aria-label="Chemistry map">' + [["player", esc(p.name)], ["team", "Whole team"]].map(function (x) { return '<button type="button" data-mode="' + x[0] + '" aria-pressed="' + (mode === x[0]) + '">' + x[1] + "</button>"; }).join("") + "</div>";
    if (mode === "player") return h + '<div class="pcmap">' + web(d, mine.slice(0, RING).map(function (t) { return t.id; }), p.id) + table("Teammate", mine.map(function (t) { return [link(d, t.id), t]; })) + "</div></section>";
    var pairs = [];
    squad.forEach(function (a, i) { squad.slice(i + 1).forEach(function (b) { var t = tie(d, a, b); if (t) pairs.push([a, b, t]); }); });
    pairs.sort(function (a, b) { return strongest(a[2], b[2]); });
    return h + '<div class="pcmap">' + web(d, squad, "") + table(window.Brand.label(p.club), pairs.map(function (x) { return [link(d, x[0]) + " and " + link(d, x[1]), x[2]]; })) + "</div></section>";
  }
  function teams(p) {
    return "<section><h3>Teams played for</h3>" + (!(p.played && p.played.length) ? '<p class="muted">No official matches yet.</p>' : '<ul class="tpf">' + p.played.map(function (t) {
      return "<li><b>" + window.Brand.teamLink(t.team, window.Brand.label(t.team)) + '</b><span class="muted">' + esc(t.competition) + "</span><span>Matches " + t.won + "–" + t.lost + "</span><span>Maps " + t.mapsWon + "–" + t.mapsLost + (t.mapsDrawn ? ", " + t.mapsDrawn + " drawn" : "") + "</span></li>";
    }).join("") + "</ul>") + "</section>";
  }
  /** The Grand Finals this player won (src/trophies.ts), one 🏆 each; no section when there are none (commissioner 2026-12-26). */
  function trophies(d, p) {
    var t = d.trophies[p.id] || [];
    return t.length ? '<section><h3>Trophies</h3><ul class="trophies">' + t.map(function (x) { return '<li><span class="tpill" style="' + window.Brand.pillStyle(x.team) + '"><span aria-hidden="true">🏆</span> ' + esc(x.title) + "</span></li>"; }).join("") + "</ul></section>" : "";
  }
  /** Signed to OWL from a managed team (src/signings.ts, commissioner 2026-12-27): the manager and the team as it was branded
   *  that day, with its logo of the day (or its emoji). */
  /** Black or white text, whichever reads better on the team colour (WCAG AA). */
  function ink(hex) {
    var c = [1, 3, 5].map(function (i) { var v = parseInt(hex.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    var L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? "#111111" : "#ffffff";
  }
  function signedFrom(d, p) {
    var list = d.signed[p.id] || [];
    return list.map(function (x) {
      var f = x.from, logo = f.logo ? '<img src="signlogos/' + encodeURIComponent(f.logo) + '" alt="" aria-hidden="true">' : f.emoji ? '<span aria-hidden="true">' + esc(f.emoji) + "</span>" : "";
      var chip = '<span class="tpill sfteam"' + (f.primary ? ' style="background:' + esc(f.primary) + ";color:" + ink(f.primary) + '"' : "") + ">" + logo + esc(f.name) + "</span>";
      return '<p class="signed-from"><span aria-hidden="true">💫</span> Signed to OWL from <b>' + esc(x.manager) + "</b> · " + chip + "</p>";
    }).join("");
  }
  /** The player's map rating (commissioner, 2026-12-27): their average, and their last few maps, newest first. */
  function rating(d, p) {
    var R = window.Rating; if (!R) return "";
    var list = (window.PlayerCard.ratings ? window.PlayerCard.ratings(p.name) : null) || d.rated[p.name] || [];
    if (!list.length) return "";
    var a = R.avg(list), cls = function (r) { return "rt" + (r >= 1.15 ? " hi" : r < 0.9 ? " lo" : ""); };
    return '<section><h3>Map rating</h3><p class="pcrt"><b class="' + cls(a) + '">' + R.fmt(a) + '</b> <span class="muted">average over ' + list.length + " official map" + (list.length === 1 ? "" : "s") + ". 1.00 is an average map for the role.</span></p>" +
      '<p class="small">Last maps: ' + list.slice(0, 5).map(function (r) { return '<span class="' + cls(r) + '">' + R.fmt(r) + "</span>"; }).join(" · ") + "</p></section>";
  }
  /** Signature heroes (public), with the box score's small icons (commissioner, 2026-12-27). */
  function sig(p) {
    if (!(p.heroes && p.heroes.length)) return "";
    var H = window.HeroIcons;
    return '<p class="pcsig"><span class="muted">Signature heroes</span> ' + p.heroes.map(function (h) { return '<span class="sig">' + (H ? H.html(h) : "") + esc(h) + "</span>"; }).join(" ") + "</p>";
  }
  function body(d) {
    var p = find(d, name), a = age(p), facts = [];
    if (p.role) facts.push('<span><span aria-hidden="true">' + esc(d.emoji[p.role] || "") + "</span> " + esc(p.role) + "</span>");
    if (p.nation) facts.push('<span><span aria-hidden="true">' + esc(p.flag) + "</span> " + esc(p.nation) + "</span>");
    if (a !== null) facts.push("<span>Age " + a + "</span>");
    facts.push("<span>" + (p.club ? window.Brand.teamLink(p.club, window.Brand.label(p.club)) : "No team") + "</span>");
    return '<h2 id="pch" tabindex="-1">' + (p.club ? window.Brand.jn(p.club, p.name) : "") + esc(p.name) + '</h2><p class="pcfacts">' + facts.join("") + "</p>" + signedFrom(d, p) + sig(p) + rating(d, p) + trophies(d, p) + teams(p) + chem(d, p) + (window.PlayerCard.extra ? window.PlayerCard.extra(p.name) : "");
  }
  function show(focus) {
    var close = '<button type="button" class="pcx" data-close="1" aria-label="Close">✕</button>', want = name;
    if (!dlg.innerHTML) dlg.innerHTML = '<h2 id="pch" tabindex="-1">' + esc(name) + '</h2><p class="muted">Loading…</p>' + close;
    load().then(function (d) { return body(d); }).catch(function () { return '<h2 id="pch" tabindex="-1">' + esc(want) + '</h2><p class="error">Could not load this player. Please try again in a few minutes.</p>'; }).then(function (h) {
      if (name !== want || !dlg.open) return;
      dlg.innerHTML = h + close;
      var f = dlg.querySelector(focus || "#pch"); if (f) f.focus({ preventScroll: true });
      if (!focus) dlg.scrollTop = 0;
    });
  }
  function open(n) {
    name = n; mode = "player";
    if (!dlg) make();
    if (!dlg.open) { opener = n; dlg.innerHTML = ""; dlg.showModal(); }
    show();
  }
  function make() {
    dlg = document.createElement("dialog");
    dlg.className = "pcard"; dlg.setAttribute("aria-labelledby", "pch");
    document.body.appendChild(dlg);
    dlg.addEventListener("click", function (e) {
      var b = e.target.closest("[data-mode]");
      if (e.target === dlg || e.target.closest("[data-close]")) dlg.close(); // the dimmed page around it counts as the dialog itself
      else if (b) { mode = b.dataset.mode; show('[data-mode="' + mode + '"]'); }
    });
    // Escape closes this pop-up only, not the box score or the focus view under it.
    dlg.addEventListener("keydown", function (e) { if (e.key === "Escape") e.stopPropagation(); });
    dlg.addEventListener("close", function () {
      // The Live page may have redrawn meanwhile: put the focus on the same name again.
      var on = document.activeElement;
      if (on && on !== document.body && !dlg.contains(on)) return;
      var b = Array.prototype.filter.call(document.querySelectorAll("button[data-p]"), function (x) { return x.dataset.p === opener && !dlg.contains(x); })[0];
      if (b) b.focus({ preventScroll: true });
    });
  }

  // The live cards redraw every second, so the name pressed can be gone by the time the click lands: remember the press.
  var press = null;
  document.addEventListener("pointerdown", function (e) { var n = e.target.closest && e.target.closest("[data-p]"); press = n ? { n: n.dataset.p, el: n, t: Date.now() } : null; });
  document.addEventListener("click", function (e) {
    var n = e.target.closest && e.target.closest("[data-p]"), who = n ? n.dataset.p : press && !press.el.isConnected && Date.now() - press.t < 700 ? press.n : "";
    press = null;
    if (who) open(who);
  });
})();
