// Live games: matches as they "happen". data/live.dat holds every map and event with the moment it happens; this page shows
// an event only once its time has come on the viewer's clock. The data is scrambled with a simple shift cipher (casual
// reading only). Shows: matches live now (scoreline, the current map's progress, line-ups, the event feed), the next start,
// and recent results.
(function () {
  "use strict";
  var SHIFT = 19; // LIVE_SHIFT in src/live.ts
  var ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var ROLES = [["⚔️", "Damage"], ["⚔️", "Damage"], ["🛡️", "Tank"], ["🛡️", "Tank"], ["💉", "Support"], ["💉", "Support"]];
  var B = window.Brand, view = document.getElementById("view");
  var data = null, lastHtml = "", loadedAt = 0;
  var NOW = (function () { var m = /[?&]now=(\d+)/.exec(location.search); return m ? +m[1] : 0; })(); // for screenshots: ?now=<ms>
  var started = Date.now();
  function now() { return NOW ? NOW + (Date.now() - started) : Date.now(); }

  function esc(s) { return String(s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }
  function decode(text) {
    var out = ""; text = text.trim();
    for (var i = 0; i < text.length; i++) { var k = ALPHABET.indexOf(text.charAt(i)); out += k < 0 ? text.charAt(i) : ALPHABET.charAt((k - SHIFT + 64) % 64); }
    var bin = atob(out), bytes = new Uint8Array(bin.length);
    for (var j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  function load() {
    return fetch("data/live.dat?t=" + Date.now(), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("none"); return r.text(); })
      .then(function (t) { data = decode(t); loadedAt = Date.now(); lastHtml = ""; }).catch(function () { data = data || { matches: [] }; loadedAt = Date.now(); });
  }
  function clock(ms) { return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
  function clockZ(ms) { return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" }); }
  function teamOf(side) { var t = B.byId(side.id); return { id: side.id, name: t ? t.name : side.n, emoji: t && t.emoji ? t.emoji : "" }; }
  function tname(side) { return B.label(teamOf(side).name); }

  // What is known at time `t`: maps started, the events so far, the map score.
  function state(m, t) {
    var maps = m.m.filter(function (x) { return x.s <= t; }), s1 = 0, s2 = 0;
    maps.forEach(function (x) { if (x.e <= t) { if (x.w === 1) s1++; else if (x.w === 2) s2++; } });
    var cur = maps.length && maps[maps.length - 1].e > t ? maps[maps.length - 1] : null;
    return { maps: maps, cur: cur, s1: s1, s2: s2, done: m.e <= t };
  }

  function scoreboard(m, st) {
    var a = teamOf(m.t1), b = teamOf(m.t2), live = !st.done;
    var w1 = st.done && m.w === 1, w2 = st.done && m.w === 2;
    return '<div class="sb"><div class="sbt' + (w1 ? " won" : "") + '"><span class="tn">' + tname(m.t1) + "</span></div>" +
      '<div class="sbs" aria-label="Maps ' + st.s1 + " to " + st.s2 + '"><span>' + st.s1 + '</span><span class="dash">–</span><span>' + st.s2 + "</span></div>" +
      '<div class="sbt r' + (w2 ? " won" : "") + '"><span class="tn">' + tname(m.t2) + "</span></div></div>" +
      '<p class="sbmeta">' + (live ? '<span class="tag-live">Live</span> · ' : '<span class="final">Final</span> · ') + esc(m.label ? m.label + " · " : "") + "First to 3 maps · started " + esc(clock(m.s)) + "</p>";
  }
  function mapStrip(m, st, t) {
    var MODES = ["Control", "Assault", "Hybrid", "Escort", "Control"];
    var shown = st.maps.length, n = Math.max(shown, st.done ? shown : 5);
    var h = '<ol class="maps">';
    for (var i = 0; i < n; i++) {
      var x = m.m[i] && m.m[i].s <= t ? m.m[i] : null;
      if (!x) { h += '<li class="mp next"><span class="mn">Map ' + (i + 1) + '</span><span class="mm">' + esc(MODES[i] || "Control") + "</span></li>"; continue; }
      var sc = "";
      if (x.sc) { var hi = x.w === 2 ? 1 : 0; sc = '<span class="msc"><span class="' + (x.w ? "b" : "") + '">' + x.sc[hi] + "</span>–<span>" + x.sc[1 - hi] + "</span></span>"; }
      var res = x.e > t ? '<span class="mw live">Now</span>' : '<span class="mw">' + (x.w ? esc((x.w === 1 ? m.t1 : m.t2).id) + " wins " : "Draw ") + sc + "</span>";
      h += '<li class="mp' + (x.e > t ? " now" : "") + '"><span class="mn">Map ' + x.n + (x.tb ? " · Tiebreak" : "") + '</span><span class="mm">' + esc(x.mode) + " · " + esc(x.map) + "</span>" + res + "</li>";
    }
    return h + "</ol>";
  }
  // The map's state at time t: the last event's state, moved smoothly toward the next event's state (so bars fill as it happens).
  function lerp(a, b, f) { return a + (b - a) * f; }
  function stateAt(x, t) {
    var prev = null, next = null;
    for (var i = 0; i < x.ev.length; i++) { if (x.ev[i].t <= t) prev = x.ev[i]; else { next = x.ev[i]; break; } }
    var st = prev ? JSON.parse(JSON.stringify(prev.st)) : {};
    if (!prev || !next) return st;
    var f = Math.max(0, Math.min(1, (t - prev.t) / (next.t - prev.t))), a = prev.st, b = next.st;
    if (b.cp && a.cp) st.cp = [lerp(a.cp[0], b.cp[0], f), lerp(a.cp[1], b.cp[1], f)];
    if (b.p && a.p && a.a === b.a) st.p = [lerp(a.p[0], b.p[0], f), lerp(a.p[1], b.p[1], f)];
    if (b.g && a.a === b.a) {
      var from = a.g && a.g.n === b.g.n ? a.g.got : 0;
      st.g = { n: b.g.n, full: b.g.full, got: lerp(from, b.g.got, f) };
      var moving = b.g.got > from;
      st.c = moving ? (b.g.full ? "Pushing the payload" : "Capturing " + (b.g.n === "The point" ? "the point" : b.g.n)) : (a.c || b.c);
    }
    return st;
  }
  function progress(m, x, t) {
    var st = stateAt(x, t);
    var h = '<div class="cur"><h3>Map ' + x.n + ": " + esc(x.mode) + " · " + esc(x.map) + "</h3>";
    if (x.mode === "Control") {
      var r = st.r || [0, 0], cp = st.cp || [0, 0];
      h += '<div class="rounds">' + [1, 2].map(function (s) {
        var won = r[s - 1], side = s === 1 ? m.t1 : m.t2, pct = Math.floor(cp[s - 1]);
        return '<div class="bar ctl"><span class="rt">' + esc(side.id) + ' <span class="pips" aria-label="' + won + ' rounds won">' + [0, 1].map(function (k) { return '<span class="pip' + (k < won ? " on" : "") + '"></span>'; }).join("") +
          '</span></span><span class="track" role="img" aria-label="' + pct + '% captured this round"><span class="fill" style="width:' + pct + '%"></span></span><span class="pct">' + pct + "%</span></div>";
      }).join("") + '<p class="muted small">Best of 3 rounds · round ' + Math.min(r[0] + r[1] + 1, 3) + " · capture % this round</p></div>";
    } else {
      var p = st.p || [0, 0];
      h += [1, 2].map(function (s) {
        var side = s === 1 ? m.t1 : m.t2, pct = Math.floor((p[s - 1] || 0) * 100), att = st.a === s;
        return '<div class="bar' + (att ? " att" : "") + '"><span class="rt">' + esc(side.id) + (att ? ' <span class="atk">attacking</span>' : "") + '</span><span class="track" role="img" aria-label="' + pct + '% of the map"><span class="fill" style="width:' + pct + '%"></span></span><span class="pct">' + pct + "%</span></div>";
      }).join("");
      if (st.g) {
        var g = st.g, txt = g.full ? g.n + ": " + g.got.toFixed(1) + " m of " + g.full.toFixed(1) + " m" : g.n + ": " + Math.floor(g.got) + "% captured";
        h += '<p class="seg"><b>' + esc(txt) + "</b>" + (st.c ? " · " + esc(st.c) : "") + "</p>";
      } else if (st.c) h += '<p class="muted small">' + esc(st.c) + "</p>";
    }
    return h + "</div>";
  }
  function lineups(m, x) {
    function col(side, names) {
      return '<div class="lu"><h4>' + tname(side) + '</h4><ul>' + names.map(function (n, i) { return '<li><span class="role" title="' + ROLES[i][1] + '"><span aria-hidden="true">' + ROLES[i][0] + "</span> " + ROLES[i][1] + "</span> " + esc(n) + "</li>"; }).join("") + "</ul></div>";
    }
    return '<div class="lus">' + col(m.t1, x.l1) + col(m.t2, x.l2) + "</div>";
  }
  function feed(m, t) {
    var items = [];
    m.m.forEach(function (x) { x.ev.forEach(function (e) { if (e.t <= t && e.x) items.push({ t: e.t, x: e.x, end: e === x.ev[x.ev.length - 1] && x.e <= t }); }); });
    items.reverse();
    return '<ul class="feed" aria-label="Events, newest first">' + items.map(function (e) { return '<li class="' + (e.end ? "mapend" : "") + '"><span class="ft">' + esc(clock(e.t)) + "</span> " + esc(e.x) + "</li>"; }).join("") + "</ul>";
  }
  // The card is tinted with the home team's colour (Team 1: the higher seed, listed first) for the whole match, and both
  // teams' emoji sit faintly behind the panels in an askew grey checkerboard (the Blaseball site's pattern: a square lattice
  // tilted about 18 degrees, steps (3,1) and (-1,3) x 25px, so it repeats seamlessly on a 250px tile).
  var U = 25, P = 10 * U, CELLS = [], tileCache = {};
  for (var ci = -4; ci <= 4; ci++) for (var cj = -4; cj <= 4; cj++) {
    var px = ((3 * ci - cj) * U % P + P) % P, py = ((ci + 3 * cj) * U % P + P) % P;
    if (!CELLS.some(function (c) { return c[0] === px && c[1] === py; })) CELLS.push([px, py, ((ci + cj) % 2 + 2) % 2]);
  }
  function glyph(e, x, y, r, z) { return '<text x="' + x + '" y="' + y + '" font-size="' + z + '" transform="rotate(' + r + " " + x + " " + y + ')">' + e + "</text>"; }
  function tileOf(e1, e2, op) {
    var body = "";
    CELLS.forEach(function (c) {
      var e = c[2] ? e1 || e2 : e2 || e1;
      for (var dx = -P; dx <= P; dx += P) for (var dy = -P; dy <= P; dy += P) body += glyph(e, c[0] + dx + U / 2, c[1] + dy + U / 2, c[2] ? -18 : 14, 44);
    });
    return "url(&quot;data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + P + '" height="' + P + '"><filter id="g"><feColorMatrix type="saturate" values="0"/></filter>' +
      '<g filter="url(#g)" opacity="' + op + '" text-anchor="middle" dominant-baseline="central">' + body + "</g></svg>").replace(/'/g, "%27") + "&quot;)";
  }
  function tintStyle(m) {
    var key = m.t1.id + "|" + m.t2.id;
    if (tileCache[key] !== undefined) return tileCache[key];
    var home = B.byId(m.t1.id), away = B.byId(m.t2.id), eh = home && home.emoji, ea = away && away.emoji, st = "";
    if (home) {
      // A team with no colour in the Command Center yet takes the page's accent colour.
      st = "--tint:" + (home.primary ? esc(home.primary) : "var(--accent)");
      if (eh || ea) st += ";--tile-l:" + tileOf(eh, ea, 0.2) + ";--tile-d:" + tileOf(eh, ea, 0.08);
    }
    return (tileCache[key] = st);
  }

  function liveGame(m, t) {
    var st = state(m, t), x = st.cur || st.maps[st.maps.length - 1];
    var mine = B.isFollowed(m.t1.id) || B.isFollowed(m.t2.id), tint = tintStyle(m), k = m.s + "-" + m.t1.id + "-" + m.t2.id;
    return '<section class="game' + (mine ? " followed-card" : "") + (tint ? " tinted" : "") + '"' + (tint ? ' style="' + tint + '"' : "") + ' aria-label="' + esc(teamOf(m.t1).name + " vs " + teamOf(m.t2).name) + '">' +
      '<button type="button" class="focusbtn" data-focus="' + esc(k) + '" aria-pressed="' + String(focusK === k) + '" title="' + (focusK === k ? "Show all matches" : "Show only this match") + '">' + (focusK === k ? "✕" : "⛶") + "</button>" +
      '<div class="board">' + scoreboard(m, st) + mapStrip(m, st, t) +
      (st.cur ? progress(m, st.cur, t) : '<div class="cur"><p class="muted">Between maps. The next map starts soon.</p></div>') +
      (x ? lineups(m, x) : "") + '</div><div class="plays"><h3 class="fh">Match feed</h3>' + feed(m, t) + "</div></section>";
  }
  function resultRow(m, t) {
    var st = state(m, t);
    return '<li><span class="rtime">' + esc(clock(m.s)) + "</span> " + tname(m.t1) + ' <b class="rs">' + st.s1 + "–" + st.s2 + "</b> " + tname(m.t2) + "</li>";
  }

  function draw() {
    if (!data) return;
    var t = now(), ms = data.matches || [];
    var live = ms.filter(function (m) { return m.s <= t && m.e > t; });
    var next = ms.filter(function (m) { return m.s > t; }).sort(function (a, b) { return a.s - b.s; })[0];
    var done = ms.filter(function (m) { return m.e <= t; }).sort(function (a, b) { return b.s - a.s; }).slice(0, 5);
    function key(m) { return m.s + "-" + m.t1.id + "-" + m.t2.id; }
    if (focusK !== null && !live.some(function (m) { return key(m) === focusK; })) focusK = null; // that match has ended
    view.classList.toggle("focusing", focusK !== null);
    document.documentElement.classList.toggle("focusmode", focusK !== null);
    var shown = focusK !== null ? live.filter(function (m) { return key(m) === focusK; }) : live;
    var h = "<h2>Live now</h2>" + (shown.length ? shown.sort(function (a, b) { return b.s - a.s; }).map(function (m) { return liveGame(m, t); }).join("") : '<p class="muted">No match is being played right now.</p>');
    if (next) h += '<h2>Up next</h2><p class="next">' + tname(next.t1) + " vs " + tname(next.t2) + " · " + esc(clockZ(next.s)) + "</p>";
    if (done.length) h += '<h2>Recent results</h2><ul class="results">' + done.map(function (m) { return resultRow(m, t); }).join("") + "</ul>";
    h += '<p class="note">Times are in your time zone. Map progress is how much of the map a team got through on attack. A match can run past the hour, so two may be live at once.</p>';
    if (h !== lastHtml) { view.innerHTML = h; lastHtml = h; }
  }

  // Focus view: the ⛶ button blows one match up to fill the window; ✕, Esc or a click on the dimmed area goes back.
  var focusK = null;
  function setFocus(k) { focusK = k; lastHtml = ""; draw(); window.scrollTo(0, 0); var b = view.querySelector(".focusbtn"); if (b) b.focus(); }
  view.addEventListener("click", function (e) {
    if (focusK !== null && e.target === view) { setFocus(null); return; }
    var b = e.target.closest && e.target.closest(".focusbtn");
    if (b) setFocus(focusK === b.getAttribute("data-focus") ? null : b.getAttribute("data-focus"));
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && focusK !== null) setFocus(null); });
  window.addEventListener("prefs", function () { lastHtml = ""; tileCache = {}; draw(); });
  load().then(function () { return B.ready; }).then(function () {
    draw();
    setInterval(function () { if (Date.now() - loadedAt > 10 * 60000) load().then(draw); else draw(); }, 1000);
  });
})();
