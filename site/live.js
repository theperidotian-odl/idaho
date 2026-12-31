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
  // Match pages (commissioner 2026-12-18: the schedule's 🎥 "pulls up the final results and stats"): live.html?match=<schedule
  // id> shows one finished match's card as it stood at the end (final score, every map, the player scoreboard).
  var MATCH = (function () { var m = /[?&]match=([A-Za-z0-9-]+)/.exec(location.search); return m ? m[1] : ""; })();
  // A match of a finished competition (the Archive): its own copy, with the teams and records as they were.
  var ARCH = (function () { var m = /[?&]archive=([a-z0-9-]+)/.exec(location.search); return m && MATCH ? m[1] : ""; })();
  function now() { return MATCH ? (data && data.matches[0] ? data.matches[0].e : 0) : NOW ? NOW + (Date.now() - started) : Date.now(); }

  // Hero icons (commissioner 2026-12-16): heroes.json lists the icons copied from Drive at deploy, by key ("soldier76").
  var heroIcons = {}, heroPortraits = {};
  function heroKey(h) { return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  function hero(h) {
    if (!h) return "";
    var k = heroKey(h);
    if (Object.prototype.hasOwnProperty.call(heroIcons, k)) return '<img class="hicon" src="heroes/' + k + ".png?v=" + encodeURIComponent(heroIcons[k]) + '" alt="' + esc(h) + '" title="' + esc(h) + '" width="20" height="20">';
    // No icon yet: a short tag the size of an icon (Mercy -> Mer, Junker Queen -> JQ, Soldier 76 -> S76), full name on hover.
    var w = String(h).split(/\s+/), ab = w.length > 1 ? w.map(function (x) { return /^\d+$/.test(x) ? x : x.charAt(0).toUpperCase(); }).join("") : String(h).slice(0, 3);
    return '<abbr class="hpill" title="' + esc(h) + '" aria-label="' + esc(h) + '">' + esc(ab) + "</abbr>";
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }
  function decode(text) {
    var out = ""; text = text.trim();
    for (var i = 0; i < text.length; i++) { var k = ALPHABET.indexOf(text.charAt(i)); out += k < 0 ? text.charAt(i) : ALPHABET.charAt((k - SHIFT + 64) % 64); }
    var bin = atob(out), bytes = new Uint8Array(bin.length);
    for (var j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  // Head to head (commissioner, 2026-12-09): the two teams' earlier map results on the current mode and on this very map, from
  // the Stats data (older matches) plus the finished maps in the live data. Exhibitions no longer count (commissioner 2026-12-12).
  var EXH_END = Date.UTC(2026, 11, 12, 5), pastMaps = [], statsUntil = 0;
  function loadPast() {
    return fetch((ARCH ? "archive/" + ARCH + "/" : "data/") + "stats.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) { if (s && s.maps && !(now() >= EXH_END && s.label === "Exhibitions")) { pastMaps = s.maps; statsUntil = s.until; } }).catch(function () { /* none yet */ });
  }
  function h2h(m, x, t) {
    var a = m.t1.id, b = m.t2.id, mode = [0, 0], map = [0, 0], wiped = t >= EXH_END;
    function count(id1, id2, md, mp, w) {
      if (!w || !((id1 === a && id2 === b) || (id1 === b && id2 === a))) return;
      var winA = (w === 1 ? id1 : id2) === a ? 0 : 1;
      if (md === x.mode) mode[winA]++;
      if (mp === x.map) map[winA]++;
    }
    pastMaps.forEach(function (r) { if (r[0] <= t && r[0] < (MATCH ? m.s : Infinity)) count(r[1], r[2], r[3], r[4], r[5]); });
    (data.matches || []).forEach(function (mm) {
      if (mm.s < statsUntil || (wiped && mm.label === "Exhibition")) return;
      mm.m.forEach(function (y) { if (y.e <= t && y !== x) count(mm.t1.id, mm.t2.id, y.mode, y.map, y.w); });
    });
    function rec(v) { return esc(a) + " " + v[0] + "–" + v[1] + " " + esc(b); }
    return '<p class="h2h"><b>Head to head</b> · ' + esc(x.mode) + ": " + rec(mode) + " · " + esc(x.map) + ": " + rec(map) + "</p>";
  }
  function load() {
    if (MATCH) return fetch((ARCH ? "archive/" + ARCH + "/" : "data/") + "matches/" + MATCH + ".dat?t=" + Date.now(), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("none"); return r.text(); })
      .then(function (t) { data = decode(t); loadedAt = Date.now(); lastHtml = ""; })
      .catch(function () { data = { matches: [] }; loadedAt = Date.now(); });
    loadScrims();
    return fetch("data/live.dat?t=" + Date.now(), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("none"); return r.text(); })
      .then(function (t) { data = decode(t); loadedAt = Date.now(); lastHtml = ""; }).catch(function () { data = data || { matches: [] }; loadedAt = Date.now(); });
  }
  // OWL franchise scrims (commissioner 2026-12-31: they play live on this page), in their own section under the matches,
  // never in the match feed, with a tab per franchise. scrims.dat is scrambled like data/live.dat (src/scrims.ts).
  var scrims = [], scrimTeam = "", scrimsAt = 0;
  function loadScrims() {
    scrimsAt = Date.now();
    return fetch("scrims.dat?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.text() : null; })
      .then(function (t) {
        if (!t) return;
        scrims = decode(t).scrims.map(function (s) { var m = s.live; m.scrim = s.team; return m; });
        lastHtml = ""; draw();
      }).catch(function () { /* none yet */ });
  }
  function scrimSection(t) {
    var ids = scrims.map(function (m) { return m.scrim; }).filter(function (x, i, a) { return a.indexOf(x) === i && (focusK === null || x === scrimTeam); }).sort();
    if (!ids.length) return "";
    var on = function (m) { return m.s <= t && m.e > t; };
    if (ids.indexOf(scrimTeam) < 0) scrimTeam = ids.filter(function (x) { return B.isFollowed(x); })[0] || ids[0];
    var mine = scrims.filter(function (m) { return m.scrim === scrimTeam; }).sort(function (a, b) { return a.s - b.s; });
    var cur = mine.filter(on)[0], done = mine.filter(function (m) { return m.e <= t; }).reverse(), next = mine.filter(function (m) { return m.s > t; })[0];
    var team = B.byId(scrimTeam), name = team ? team.name : scrimTeam;
    if (team) mine.forEach(function (m) { m.label = name + " · Scrim"; });
    var card = cur || (done[0] && !(next && next.s - t < 5 * 60000) ? done[0] : null);
    var h = '<h2 class="scrimhead">OWL scrims</h2><p class="muted small">Trial scrims inside each franchise, Dec 31 to Jan 2, every hour from 6 AM Eastern. Not official: no Stats, history or chemistry.</p>' +
      '<div class="scrimtabs" role="group" aria-label="Franchise">' + ids.map(function (id) {
        var live = scrims.some(function (m) { return m.scrim === id && on(m); });
        return '<button type="button" data-scrim="' + esc(id) + '" aria-pressed="' + (id === scrimTeam) + '">' + esc(id) + (live ? ' <span aria-label="playing now">●</span>' : "") + "</button>";
      }).join("") + "</div>";
    if (card) h += liveGame(card, t);
    if (next) h += '<p class="next">Next ' + esc(name) + " scrim · " + esc(clockZ(next.s)) + "</p>";
    var rest = done.filter(function (m) { return m !== card; });
    if (rest.length && focusK === null) h += '<h3>Earlier scrims</h3><ul class="results">' + rest.slice(0, 8).map(function (m) { return resultRow(m, t); }).join("") + "</ul>";
    return h;
  }
  function clockZ(ms) { return window.Times.clock(ms); }
  function dayClock(ms) { return window.Times.day(ms) + " · " + clockZ(ms); }
  function teamOf(side) { var t = B.byId(side.id); return { id: side.id, name: t ? t.name : side.n, emoji: t && t.emoji ? t.emoji : "" }; }
  // The sim date the match was played on (Calendar tab, via theme.js), so it reads as a moment in the league's history.
  function simDay(ms) {
    var sim = window.SimClock ? window.SimClock.at(ms) : null;
    return sim === null ? "" : ' · <span class="simday">📅 ' + esc(window.SimClock.fmt(sim, false)) + "</span>";
  }
  // Team names in engine text -> tricodes (commissioner 2026-12-21: the last-fight line uses tricodes only).
  function codesOnly(m, txt) {
    [m.t1, m.t2].forEach(function (sd) {
      [teamOf(sd).name, sd.n].forEach(function (nm) { if (nm && nm !== sd.id) txt = txt.split(nm).join(sd.id); });
    });
    return txt;
  }
  /** Team names and logos on live cards open the team's profile page in the same tab, like every other team link
   *  (commissioner 2026-12-30; was a new tab from 2026-12-28). National teams and OWL placeholders have no page yet. `quiet` = a second link to the
   *  same page (the logo square), kept out of the Tab order and hidden from screen readers. */
  function profileLink(id, html, quiet) {
    var t = B.byId(id);
    if (!t || t.competition === "Olympics" || /^OWL\d+$/.test(t.id)) return html;
    return '<a class="tlink" href="team.html#' + encodeURIComponent(t.id) + '"' +
      (quiet ? ' tabindex="-1" aria-hidden="true"' : "") + ">" + html + (quiet ? "" : '<span class="vh"> (team profile)</span>') + "</a>";
  }
  function tname(side) { return profileLink(side.id, B.label(teamOf(side).name)); }

  // What is known at time `t`: maps started, the events so far, the map score.
  function state(m, t) {
    var maps = m.m.filter(function (x) { return x.s <= t; }), s1 = 0, s2 = 0;
    maps.forEach(function (x) { if (x.e <= t) { if (x.w === 1) s1++; else if (x.w === 2) s2++; } });
    var cur = maps.length && maps[maps.length - 1].e > t ? maps[maps.length - 1] : null;
    return { maps: maps, cur: cur, s1: s1, s2: s2, done: m.e <= t };
  }

  // The match header, laid out like the OWL broadcast scoreboard (commissioner 2026-12-21): a top strip with the stage and a
  // column per map (mode icon + the map's emoji; hover or tap for the map's name), then one row per team: logo on its colour,
  // name in caps (tricode on phones), its record in this competition, each map's score (Control rounds / points taken, live while it is played) and
  // the series total. The map tiles under it are gone.
  var MODE_SVG = {
    Control: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/>',
    Escort: '<rect x="4" y="7" width="16" height="9" rx="2" fill="currentColor"/><circle cx="8" cy="18.5" r="2.2" fill="currentColor"/><circle cx="16" cy="18.5" r="2.2" fill="currentColor"/>',
    Hybrid: '<circle cx="7" cy="8" r="4.2" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="10" y="11" width="11" height="6.5" rx="1.5" fill="currentColor"/><circle cx="12.5" cy="19.5" r="1.8" fill="currentColor"/><circle cx="18.5" cy="19.5" r="1.8" fill="currentColor"/>',
    Assault: '<path d="M6 21V3.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M7 4h12l-3.5 4.5L19 13H7z" fill="currentColor"/>',
    Push: '<path d="M3 6l6 6-6 6M11 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/><rect x="19" y="5" width="2.6" height="14" rx="1.2" fill="currentColor"/>',
    Flashpoint: '<path d="M13.5 2L5 13.5h6L9.5 22 19 10h-6.2z" fill="currentColor"/>'
  };
  function modeIcon(mode) { return MODE_SVG[mode] ? '<svg class="mico" viewBox="0 0 24 24" aria-hidden="true">' + MODE_SVG[mode] + "</svg>" : ""; }
  // Each map's emoji (Claude's picks 2026-12-21; the commissioner can change them).
  var MAP_EMOJI = {
    "Colosseo": "🏛️", "Esperanca": "⛲", "New Queen Street": "🍁", "Runasapi": "🦙", "Eichenwalde": "🏰", "King's Row": "💂",
    "Midtown": "🚕", "Neon Junction": "🌃", "Circuit Royal": "🏎️", "Dorado": "🎆", "Rialto": "🛶", "Watchpoint: Gibraltar": "🚀",
    "Ilios": "🏺", "Nepal": "🏔️", "Oasis": "🌴", "Lijiang Tower": "🏮", "New Junk City": "♻️", "Suravasa": "🪷", "Aatlis": "🐚",
    "Hanamura": "🌸", "Horizon Lunar Colony": "🌙", "Temple of Anubis": "⚱️", "Volskaya Industries": "🏭", "Blizzard World": "🎢",
    "Hollywood": "🎬", "Numbani": "🤖", "Paraíso": "🎶", "Havana": "🍹", "Junkertown": "🏜️", "Route 66": "🛣️", "Shambali Monastery": "🧘"
  };
  // Records in the competition (Contenders groups + playoffs together), from the schedule's revealed results. A live match
  // shows the record going into it; once it is over, the result counts too.
  var sched = null;
  function loadSched() {
    return fetch((ARCH ? "archive/" + ARCH + "/season.json" : "data/schedule.json") + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) { return s && ARCH ? { competitions: [s.competition] } : s; }).then(function (s) { if (s) { sched = s; lastHtml = ""; } }).catch(function () { /* no records */ });
  }
  function record(m, id, done) {
    if (!sched || !/^CON-/.test(m.k || "")) return "";
    var mid = m.k.slice(4), comp = null, me = null;
    (sched.competitions || []).forEach(function (c) { (c.matches || []).forEach(function (y) { if (y.id === mid) { comp = c; me = y; } }); });
    if (!me) return "";
    var at = me.day * 100 + me.hour, w = 0, l = 0;
    comp.matches.forEach(function (y) {
      if (!y.result || (y.team1 !== id && y.team2 !== id)) return;
      var when = y.day * 100 + y.hour;
      if (when > at || (y.id === mid && !done) || (when === at && y.id !== mid)) return;
      var won = y.team1 === id ? y.result.wins1 > y.result.wins2 : y.result.wins2 > y.result.wins1;
      if (won) w++; else l++;
    });
    return w + "–" + l;
  }
  // The strip's label, split after the competition so phones can put the stage on a second line.
  function stageHtml(label) {
    var i = label.indexOf(" · ");
    return i < 0 ? esc(label) : '<span class="stc">' + esc(label.slice(0, i)) + '</span><span class="sts"><span class="sep">&nbsp;· </span>' + label.slice(i + 3).split(" · ").map(function (x, j) { return j ? '<span class="mid">' + esc(x) + "</span>" : esc(x); }).join("") + "</span>";
  }
  // The points won so far on the map being played (commissioner 2026-12-22): Control rounds, or the points and checkpoints each
  // team has taken by time `t`, time bank rounds included. The same count as the map's final score (mapPoints in src/live.ts),
  // which then adds the winner's point if the two are level.
  function pointsNow(x, t) {
    if (x.mode === "Control" || x.mode === "Flashpoint") return stateAt(x, t).r || [0, 0];
    if (x.mode === "Push") return (stateAt(x, t).pu || { b: [0, 0] }).b.map(Math.round); // metres, as in the final score
    var runs = {}, all = x.mode === "Assault" ? 2 : 3;
    x.ev.forEach(function (e) {
      var st = e.st;
      if (e.t > t || !st.a || !st.g) return;
      var key = st.a + "|" + (st.xr || 0), n = /^(Both points taken|Payload delivered|Cleared with)/.test(st.c || "") ? all : phaseOfName(x.mode, st.g.n);
      runs[key] = Math.max(runs[key] || 0, n);
    });
    return [1, 2].map(function (s) { return Object.keys(runs).reduce(function (a, k) { return a + (k.charAt(0) === String(s) ? runs[k] : 0); }, 0); });
  }
  var mapTip = {}; // match key -> the map column tapped (its name shows under the scoreboard)
  function scoreboard(m, st, t, k) {
    // A best of 7 (m.ft 4: the Olympics medal matches) shows 7 columns; maps 6 and 7 are Assault and Hybrid.
    var live = !st.done, MODES = ["Control", "Assault", "Hybrid", "Escort", "Control", "Assault", "Hybrid"];
    var n = st.done ? st.maps.length : Math.max(st.maps.length, (m.ft || 3) * 2 - 1), cols = [];
    for (var i = 0; i < n; i++) {
      var x = m.m[i] && m.m[i].s <= t ? m.m[i] : null;
      if (!x) { cols.push({ n: i + 1, mode: MODES[i] || "Control", map: "", s: null, w: 0, now: false }); continue; }
      var now = x.e > t, s = null;
      if (!now) s = x.sc || [0, 0];
      else s = pointsNow(x, t);
      cols.push({ n: x.n, mode: x.mode, map: x.map, tb: x.tb, s: s, w: now ? 0 : x.w, now: now });
    }
    var lead = st.done ? m.w : st.s1 > st.s2 ? 1 : st.s2 > st.s1 ? 2 : 0;
    function tip(c) { return "Map " + c.n + (c.tb ? " (tiebreak)" : "") + " · " + c.mode + (c.map ? " · " + c.map : " · not played yet"); }
    // 📊 Box score sits beside ⛶ / ✕ as a second pin (commissioner 2026-12-21), once a map has started.
    var h = '<div class="owwrap">' + (st.maps.length ? '<button type="button" class="boxbtn pin" data-box="' + esc(k) + '" aria-haspopup="dialog" title="Box score" aria-label="Box score">📊</button>' : "") +
      '<button type="button" class="focusbtn" data-focus="' + esc(k) + '" aria-pressed="' + String(focusK === k) + '" title="' + (focusK === k ? "Show all matches" : "Show only this match") + '" aria-label="' + (focusK === k ? "Show all matches" : "Show only this match") + '">' + (focusK === k ? "✕" : "⛶") + "</button>" + '<div class="owsb" style="--n:' + cols.length + '" role="table" aria-label="' + esc(teamOf(m.t1).name + " " + st.s1 + ", " + teamOf(m.t2).name + " " + st.s2) + '">' +
      '<div class="owr owh" role="row"><div class="owst" role="columnheader">' + stageHtml(m.label || "Match") + "</div>" +
      cols.map(function (c, j) {
        return '<div class="owc" role="columnheader"><button type="button" class="owmap' + (c.now ? " now" : "") + (c.map ? "" : " next") + '" data-maptip="' + esc(k) + '" data-i="' + j + '" title="' + esc(tip(c)) + '" aria-label="' + esc(tip(c)) + '" aria-pressed="' + String(mapTip[k] === j) + '">' +
          modeIcon(c.mode) + '<span class="memo" aria-hidden="true">' + (c.map ? MAP_EMOJI[c.map] || "🗺️" : "") + "</span></button></div>";
      }).join("") + '<div class="owc owtot" role="columnheader"><span class="vh">Maps won</span></div></div>';
    [1, 2].forEach(function (side) {
      var tm = side === 1 ? m.t1 : m.t2, team = teamOf(tm), col = B.byId(tm.id), pr = col && hx(col.primary) && col.primary.toUpperCase() !== "#5F6368" ? col.primary : "";
      var rec = record(m, tm.id, st.done), tot = side === 1 ? st.s1 : st.s2;
      h += '<div class="owr owt' + (lead === side ? " lead" : "") + (st.done && m.w === side ? " won" : "") + '" role="row">' +
        // Logo square: solid black for the home team, solid white for the away team (commissioner 2026-12-21).
        '<div class="owname" role="rowheader">' + profileLink(tm.id, '<span class="owlogo' + (side === 1 ? " home" : "") + '" style="background:' + (side === 1 ? "#000" : "#fff") + '">' + (B.mark(tm.id) || "") + "</span>", true) +
        '<span class="ownm">' + profileLink(tm.id, '<span class="full">' + esc(team.name) + '</span><span class="code">' + esc(tm.id) + "</span>") + (rec ? ' <span class="owrec">(' + rec + ")</span>" : "") + "</span></div>" +
        cols.map(function (c) {
          var v = c.s ? c.s[side - 1] : c.now ? "•" : "–";
          return '<div class="owc' + (c.now ? " now" : "") + (c.w === side ? " mwin" : c.w ? " mlose" : "") + (c.mode === "Push" && c.s ? " mtr" : "") + '" role="cell"' + (c.mode === "Push" && c.s ? ' title="' + v + ' meters pushed"' : "") + ">" + v + "</div>";
        }).join("") + '<div class="owc owtot" role="cell">' + tot + "</div></div>";
    });
    h += "</div></div>";
    var pick = mapTip[k] !== undefined && cols[mapTip[k]] ? cols[mapTip[k]] : null;
    h += '<p class="owtip" aria-live="polite">' + (pick ? modeIcon(pick.mode) + " " + esc(tip(pick)) : "") + "</p>";
    return h; // no "Live · First to 3 maps · started" line under it (commissioner 2026-12-21)
  }
  // The map's state at time t: the last event's state, moved smoothly toward the next event's state (so bars fill as it happens).
  function lerp(a, b, f) { return a + (b - a) * f; }
  function stateAt(x, t) {
    var prev = null, next = null;
    for (var i = 0; i < x.ev.length; i++) { if (x.ev[i].t <= t) prev = x.ev[i]; else { next = x.ev[i]; break; } }
    var st = prev ? JSON.parse(JSON.stringify(prev.st)) : {};
    if (!prev || !next) return st;
    var f = Math.max(0, Math.min(1, (t - prev.t) / (next.t - prev.t))), a = prev.st, b = next.st;
    // Control: a new round starts both teams at 0% (commissioner 2026-12-19), so the numbers never slide back down: they stay
    // at the round's final numbers until the next round begins.
    if (b.cp && a.cp && b.cp[0] >= a.cp[0] && b.cp[1] >= a.cp[1]) st.cp = [lerp(a.cp[0], b.cp[0], f), lerp(a.cp[1], b.cp[1], f)];
    if (a.q && b.q && a.q[0] === b.q[0]) st.q = [a.q[0], lerp(a.q[1], b.q[1], f)];
    else if (a.q && b.o === a.q[0]) st.q = [a.q[0], lerp(a.q[1], 100, f)];
    if (b.p && a.p && a.a === b.a) st.p = [lerp(a.p[0], b.p[0], f), lerp(a.p[1], b.p[1], f)];
    if (b.pu && a.pu) st.pu = { x: lerp(a.pu.x, b.pu.x, f), b: [lerp(a.pu.b[0], b.pu.b[0], f), lerp(a.pu.b[1], b.pu.b[1], f)] };
    if (b.g && a.a === b.a) {
      var from = a.g && a.g.n === b.g.n ? a.g.got : 0;
      st.g = { n: b.g.n, full: b.g.full, got: lerp(from, b.g.got, f) };
    }
    return st;
  }
  // The in-map tracker, drawn like Overwatch's objective HUD (our own shapes): Control has a capture ring between the two
  // teams' percentages; Assault has rings for points A and B, split in thirds; Escort has a track with checkpoint markers
  // and the payload; Hybrid has the point ring, then the track. The home team (Team 1) shows in its own colour, the away
  // team in its away scheme (white, edged in its colour). While Team 2 attacks, a flag marks how far Team 1 got.
  function hx(c) { return /^#[0-9a-f]{6}$/i.test(c || "") ? c : ""; }
  function sideCol(m, s) {
    var t = B.byId(s === 1 ? m.t1.id : m.t2.id), pr = t && hx(t.primary) && t.primary.toUpperCase() !== "#5F6368" ? t.primary : "";
    return s === 1 ? { fill: pr || "var(--accent)", edge: pr || "var(--accent)", ink: pr ? B.textOn(pr) : "var(--accent-ink)" }
      : { fill: "#ffffff", edge: pr || "#8a8f98", ink: "#111111" };
  }
  function mmss(sec) { sec = Math.max(0, Math.ceil(sec)); return Math.floor(sec / 60) + ":" + ("0" + (sec % 60)).slice(-2); }
  function ring(pct, col, label, size, opts) {
    opts = opts || {};
    var r = size / 2 - 5, c = 2 * Math.PI * r, done = pct >= 99.5, f = Math.max(0, Math.min(100, pct)) / 100;
    var h = '<svg class="ring" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + " " + size + '" aria-hidden="true">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" class="rbg"' + (done ? ' style="fill:' + col.fill + '"' : "") /* a full point keeps the grey track ring for both teams */ + "/>";
    // The arc is drawn twice: a wider edge-coloured stroke under the fill, so a white (away) arc still shows on a light page.
    if (!done && f > 0) [[col.edge, 9], [col.fill, 5]].forEach(function (k) { h += '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + k[0] + '" stroke-width="' + k[1] + '" stroke-dasharray="' + (f * c).toFixed(1) + " " + c.toFixed(1) + '" transform="rotate(-90 ' + size / 2 + " " + size / 2 + ')" class="rarc"/>'; });
    if (opts.thirds) [0, 1, 2].forEach(function (k) { var ang = (k / 3) * 2 * Math.PI - Math.PI / 2, x1 = size / 2 + Math.cos(ang) * (r - 6), y1 = size / 2 + Math.sin(ang) * (r - 6), x2 = size / 2 + Math.cos(ang) * (r + 5), y2 = size / 2 + Math.sin(ang) * (r + 5); h += '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" class="tick"/>'; });
    if (opts.beat !== undefined && opts.beat > 0 && opts.beat < 100) { var bg = (opts.beat / 100) * 2 * Math.PI - Math.PI / 2; h += '<circle cx="' + (size / 2 + Math.cos(bg) * r).toFixed(1) + '" cy="' + (size / 2 + Math.sin(bg) * r).toFixed(1) + '" r="5" class="beat" style="fill:' + opts.beatCol.fill + ";stroke:" + opts.beatCol.edge + '"/>'; }
    h += '<text x="50%" y="50%" class="rl' + (label === "OVERTIME" ? " word" : "") + '" dominant-baseline="central" text-anchor="middle"' + (done ? ' style="fill:' + col.ink + '"' : "") + ">" + esc(label) + "</text></svg>";
    return h;
  }
  // Where a team got to: which phase (point or leg) and how far into it (0-1).
  function phaseOfName(mode, n) {
    if (n === "Point A" || n === "The point") return 0;
    if (n === "Point B") return 1;
    var k = +(/(\d+)/.exec(n) || [0, 1])[1];
    return mode === "Hybrid" ? k : k - 1;
  }
  // How far `side` got by `t`: in the first two attacks (xr 0) or in time bank round xr.
  function reach(x, side, t, xr) {
    var best = null;
    x.ev.forEach(function (e) { if (e.t <= t && e.st.a === side && e.st.g && (e.st.xr || 0) === (xr || 0)) best = e.st; });
    if (!best) return null;
    var g = best.g, ph = phaseOfName(x.mode, g.n);
    return { ph: ph, f: g.full ? g.got / g.full : g.got / 100 };
  }
  // A position along the payload route (0-1) from a phase and how far into it.
  function routePos(x, r) {
    var d = x.d || [], tot = d.reduce(function (a, b) { return a + b; }, 0) || 1, legIdx = x.mode === "Hybrid" ? r.ph - 1 : r.ph;
    if (legIdx < 0) return 0;
    var before = 0; for (var i = 0; i < legIdx; i++) before += d[i] || 0;
    return (before + r.f * (d[legIdx] || 0)) / tot;
  }
  function track(x, pos, col, beat, beatCol, bub) {
    var d = x.d || [], tot = d.reduce(function (a, b) { return a + b; }, 0) || 1, run = 0, pc = function (v) { return (Math.max(0, Math.min(1, v)) * 100).toFixed(2) + "%"; };
    var h = '<div class="trk" aria-hidden="true"><span class="tbg"></span><span class="tfill" style="width:' + pc(pos) + ";background:" + col.fill + ";border-color:" + col.edge + '"></span>';
    d.forEach(function (len) { run += len; var at = run / tot, hit = pos >= at - 0.001; h += '<span class="cpm' + (hit ? " hit" : "") + '" style="left:' + pc(at) + (hit ? ";background:" + col.fill + ";border-color:" + col.edge : "") + '"></span>'; });
    if (beat !== null && beat > 0) h += '<span class="bflag" style="left:' + pc(beat) + ";--bf:" + beatCol.fill + ";--be:" + beatCol.edge + '"></span>';
    // The payload: 🚚, flipped to face the way it is pushed (left to right), on a disc in the attackers' colour.
    return h + '<span class="cart" style="left:' + pc(pos) + ";background:" + col.fill + ";border-color:" + col.edge + '"><span class="truck">🚚</span>' + (bub || "") + "</span></div>";
  }
  // What each team is doing right now, as two pills (Team 1 left, Team 2 right). The icon and word carry the meaning; the
  // pill's colour only repeats it.
  var ACTS = { P: ["▶️", "Pushing", "push"], K: ["▶️", "Capturing", "push"], H: ["▶️", "Holding", "push"], F: ["💥", "Fighting", "fight"], C: ["✋", "Contesting", "cont"], R: ["🔄", "Regrouping", "regr"] };
  var PAUSED = ["⏸️", "Paused", "paus"]; // the attackers while the payload waits (after a point, at a checkpoint or a door)
  // `attacker`: the team that attacks now, or next while the teams set up. `paused`: the payload is waiting.
  function actsRow(m, st, c1, c2, attacker, paused) {
    if (!st.w) return "";
    var one = function (s) {
      var a = paused && s === attacker && /[PK]/.test(st.w[s - 1]) ? PAUSED : ACTS[st.w[s - 1]], col = s === 1 ? c1 : c2, side = s === 1 ? m.t1 : m.t2;
      // Attack modes: ⚔️ on the attacking team, 🛡️ on the defending team.
      var role = attacker ? (attacker === s ? '<span class="atkdef" title="Attacking">⚔️</span> ' : '<span class="atkdef" title="Defending">🛡️</span> ') : "";
      return '<span class="act s' + s + (a ? " " + a[2] : " none") + '"><span class="chip" style="background:' + col.fill + ";border-color:" + col.edge + '"></span>' +
        role + esc(side.id) + " " + (a ? '<span aria-hidden="true">' + a[0] + "</span> <b>" + a[1] + "</b>" : '<span class="muted">–</span>') + "</span>";
    };
    return '<div class="acts">' + one(1) + one(2) + "</div>";
  }
  // How many of each team's players are on the objective: from the deaths in the live data, a player is off it from the
  // moment they die until they respawn and walk back (WALK, as in the engine; Push and Flashpoint send each death's own walk), and a regrouping team has nobody on it. Shown
  // as two bubbles, Team 1 top left and Team 2 top right of the point or the payload; hidden until both teams are in play.
  var WALK = 8;
  function bubbles(x, st, t, c1, c2) {
    if (!st.w || !st.w[0] || !st.w[1]) return "";
    var one = function (s) {
      var n = 0, col = s === 1 ? c1 : c2;
      if (st.w[s - 1] !== "R") {
        var down = {};
        (x.k || []).forEach(function (d) { if (d[0] === s && t >= x.s + d[2] * 1000 && t < x.s + (d[3] + (d[6] === undefined ? WALK : d[6])) * 1000) down[d[1]] = 1; });
        n = 6 - Object.keys(down).length;
      }
      var lu = B.logoUrl ? B.logoUrl(bubIds[s - 1]) : "";
      return '<span class="bub b' + s + (n ? "" : " zero") + (lu ? " lg" : "") + '" title="' + n + ' on the objective"' + (n ? ' style="background:' + col.fill + ";border-color:" + col.edge + ";color:" + col.ink + ";--halo:" + col.fill + '"' : "") + ">" +
        (lu ? '<img class="bublogo" src="' + esc(lu) + '" alt="" aria-hidden="true">' : "") + '<span class="bn">' + n + "</span></span>";
    };
    return one(1) + one(2);
  }
  // Fight progress: during a fight, a tug-of-war bar from who is alive on each side, with the kills so far; between fights,
  // one line on how the last fight went. Only what viewers can already see (deaths, the feed): no odds, since every fight on
  // a map has the same odds and a percentage would give the hidden ratings away (commissioner, 2026-12-10).
  // Always shown (commissioner, 2026-12-10): faded between fights with who is up right now, full during a fight.
  function fightBar(m, x, t, c1, c2) {
    var cur = (x.f || []).filter(function (f) { return t >= x.s + f[0] * 1000 && t < x.s + f[1] * 1000; })[0];
    var a = cur ? x.s + cur[0] * 1000 : 0, alive = [6, 6], kills = [0, 0];
    (x.k || []).forEach(function (d) {
      var died = x.s + d[2] * 1000, back = x.s + d[3] * 1000;
      if (t >= died && t < back) alive[d[0] - 1]--;
      if (cur && died >= a && died <= t) kills[2 - d[0]]++;
    });
    var last = null;
    if (!cur) x.ev.forEach(function (e) { if (e.t <= t && / win the fight \(/.test(e.x || "")) last = e; });
    var tot = alive[0] + alive[1], w1 = tot ? (alive[0] / tot) * 100 : 50;
    var label = cur ? "💥 Fight · " + alive[0] + " vs " + alive[1] : "No fight · " + alive[0] + " vs " + alive[1];
    var foot = cur ? '<span><span class="fkt">' + esc(m.t1.id) + " </span>" + kills[0] + " elim" + (kills[0] === 1 ? "" : "s") + '</span><span><span class="fkt">' + esc(m.t2.id) + " </span>" + kills[1] + " elim" + (kills[1] === 1 ? "" : "s") + "</span>"
      : "<span>" + (last ? "Last fight: " + esc(codesOnly(m, last.x.replace(/\.$/, ""))).replace(" win the fight (", ' win <span class="ftf">the fight </span>(') : "No fights yet") + "</span>";
    return '<div class="fbar' + (cur ? " on" : " idle") + '" role="img" aria-label="' + esc(label) + '">' +
      '<div class="fbl"><b>' + esc(m.t1.id) + " " + alive[0] + '</b><span class="fbt">' + label + '</span><b>' + alive[1] + " " + esc(m.t2.id) + "</b></div>" +
      '<div class="fbtrack"><span style="width:' + w1.toFixed(1) + "%;background:" + c1.fill + ";border-color:" + c1.edge + '"></span><span style="width:' + (100 - w1).toFixed(1) + "%;background:" + c2.fill + ";border-color:" + c2.edge + '"></span></div>' +
      '<div class="fbl small">' + foot + "</div></div>";
  }
  // Kill feed: the last few eliminations on this map (newest first, from the deaths in the live data), each with the
  // player's team and their respawn countdown, so nobody has to scroll the scoreboard to see who is down.
  // Always exactly FEED_N rows (blank rows pad it out) so the card never grows or shrinks (commissioner 2026-12-18).
  var FEED_N = 3, FEED_MS = 30000;
  function killFeed(m, x, t, c1, c2) {
    var ds = (x.k || []).filter(function (d) { var died = x.s + d[2] * 1000; return died <= t && t - died < FEED_MS; })
      .sort(function (a, b) { return b[2] - a[2]; }).slice(0, FEED_N);
    var h = '<ol class="kfeed" aria-label="Kill feed">';
    var pad = function (n) { var e = ""; for (var i = n; i < FEED_N; i++) e += '<li class="kblank" aria-hidden="true"></li>'; return e; };
    if (!ds.length) return h + '<li class="kempty muted">No elims in the last 30 s</li>' + pad(1) + "</ol>";
    // Overwatch style: killer (with "+N" assists) ⚔ victim. Older data without a killer shows only who died.
    function who(sd, i) {
      var col = sd === 1 ? c1 : c2, side = sd === 1 ? m.t1 : m.t2, name = ((sd === 1 ? x.l1 : x.l2) || [])[i] || "?", h = ((sd === 1 ? x.h1 : x.h2) || [])[i];
      return '<span class="kp"><span class="chip" style="background:' + col.fill + ";border-color:" + col.edge + '"></span><b>' + esc(side.id) + "</b> " + (h ? hero(h) + " " : "") + jn(side, name, "kj") + '<span class="kn" data-p="' + esc(name) + '">' + esc(name) + "</span></span>";
    }
    return h + ds.map(function (d) {
      var ks = 3 - d[0];
      if (d.length < 6) return '<li><span class="kx" aria-hidden="true">💀</span>' + who(d[0], d[1]) + "</li>";
      return '<li>' + who(ks, d[4]) + (d[5] > 0 ? ' <span class="kas muted" aria-label="plus ' + d[5] + " assist" + (d[5] === 1 ? "" : "s") + '">+' + d[5] + "</span>" : "") +
        ' <span class="kx" role="img" aria-label="eliminated">⚔</span> ' + who(d[0], d[1]) + "</li>";
    }).join("") + pad(ds.length) + "</ol>";
  }
  // The teams whose logos sit faintly behind the player-count bubbles (commissioner 2026-12-13), set for each progress panel.
  var bubIds = ["", ""];
  // Between two attacks on a map (sides swap, or a time bank round is about to start) nothing is played for a while. Returns the
  // attack that comes next and the finished attack's last state, or null while an attack is on (commissioner 2026-12-22).
  function nextAttack(x, t) {
    var prev = null;
    for (var i = 0; i < x.ev.length; i++) {
      var e = x.ev[i];
      if (e.t <= t) { prev = e; continue; }
      if (e.st.c === "Teams swap sides") continue; // the swap's own line, a second after the attack ends
      return prev && prev.st.g && e.st.c === "Attackers move out" ? { at: e.t, st: e.st, last: prev.st } : null;
    }
    return null;
  }
  // Control's waits: between two rounds, and from a round's start until its point unlocks. Returns the ms left and the line to
  // show, or null while the round is being played (commissioner 2026-12-22: a countdown between Control rounds too).
  function controlWait(x, t) {
    var prev = null, next = null;
    for (var i = 0; i < x.ev.length; i++) { if (x.ev[i].t <= t) prev = x.ev[i]; else { next = x.ev[i]; break; } }
    if (!prev || !next) return null;
    var n = (prev.st.r || [0, 0])[0] + (prev.st.r || [0, 0])[1] + 1, left = next.t - t;
    if (prev.st.c === "Round over") return { left: left, h: "<b>Round " + (n - 1) + " over</b> · Round " + n + " starts in " + mmss(left / 1000) };
    if (/^Point unlocks/.test(prev.st.c || "")) return { left: left, h: "<b>Round " + n + "</b> · Point unlocks in " + mmss(left / 1000) };
    return null;
  }
  // Until an objective unlocks (Push's robot, a Flashpoint point): the ms left, or null once it is open.
  function unlockWait(x, t) {
    var prev = null, next = null;
    for (var i = 0; i < x.ev.length; i++) { if (x.ev[i].t <= t) prev = x.ev[i]; else { next = x.ev[i]; break; } }
    return prev && next && / unlocks in /.test(prev.st.c || "") ? next.t - t : null;
  }
  // Push (commissioner 2026-12-23): the robot's route with the middle in the centre. Team 1 pushes to the right and Team 2 to
  // the left; each team's bar runs from the middle to its barricade, with a marker at its checkpoint. The robot (🤖) sits on a
  // disc in the colour of the team controlling it.
  function pushHud(m, x, st, t, c1, c2) {
    var pu = st.pu || { x: 0, b: [0, 0] }, d = x.d || [60, 80], tot = d[0] + d[1], own = st.o || 0, cols = [c1, c2], ids = [m.t1.id, m.t2.id];
    var at = function (v) { return (50 + Math.max(-1, Math.min(1, v / tot)) * 50).toFixed(2) + "%"; }, sg = [1, -1];
    var ck = st.ck, left = ck ? (ck.e !== undefined ? (ck.e - t) / 1000 : ck.l) : 0, wait = unlockWait(x, t);
    var clk = st.ot ? '<span class="clock ot">OVERTIME</span>' : '<span class="clock" aria-label="Time left ' + mmss(left) + '">⏱ ' + mmss(left) + "</span>";
    if (st.hu && st.hu > t) clk = '<span class="clocks">' + clk + '<span class="clock paused" role="timer" aria-label="Robot stopped, moves in ' + mmss((st.hu - t) / 1000) + '">⏸️ ' + mmss((st.hu - t) / 1000) + "</span></span>";
    var side = function (k) {
      var chip = '<span class="chip" style="background:' + cols[k].fill + ";border-color:" + cols[k].edge + '"></span>', n = '<span class="pum">' + pu.b[k].toFixed(1) + " m</span>";
      return '<span class="puside p' + (k + 1) + '">' + (k ? '<span class="pua" aria-hidden="true">←</span> ' + n + " " + chip + esc(ids[k]) : chip + esc(ids[k]) + " " + n + ' <span class="pua" aria-hidden="true">→</span>') + "</span>";
    };
    var h = '<div class="atk-top pu-top">' + side(0) + clk + side(1) + '</div><div class="trk ptrk" role="img" aria-label="' + esc(ids[0] + " pushed " + pu.b[0].toFixed(1) + " m, " + ids[1] + " pushed " + pu.b[1].toFixed(1) + " m of " + tot.toFixed(1) + " m" + (own ? "; " + ids[own - 1] + " control the robot" : "")) + '"><span class="tbg"></span>';
    [0, 1].forEach(function (k) {
      var pos = at(sg[k] * pu.b[k]), c = "background:" + cols[k].fill + ";border-color:" + cols[k].edge, hit = pu.b[k] >= d[0] - 0.01;
      if (pu.b[k] > 0) h += '<span class="tfill" style="left:' + (k ? pos : "50%") + ";right:" + (k ? "50%" : (100 - parseFloat(pos)).toFixed(2) + "%") + ";" + c + '"></span>';
      h += '<span class="cpm' + (hit ? " hit" : "") + '" style="left:' + at(sg[k] * d[0]) + (hit ? ";" + c : "") + '"></span><span class="barr b' + (k + 1) + '" style="left:' + pos + ";" + c + '"></span>';
    });
    var rc = own ? cols[own - 1] : null;
    h += '<span class="pmid"></span><span class="cart robot" style="left:' + at(pu.x) + (rc ? ";background:" + rc.fill + ";border-color:" + rc.edge : "") + '"><span class="bot">🤖</span>' + bubbles(x, st, t, c1, c2) + "</span></div>";
    var gap = Math.abs(pu.b[0] - pu.b[1]), ahead = gap < 0.05 ? "Level" : ids[pu.b[0] > pu.b[1] ? 0 : 1] + " ahead by " + gap.toFixed(1) + " m";
    return h + '<p class="seg"><b>' + (wait !== null ? "Robot unlocks in " + mmss(wait / 1000) : esc(codesOnly(m, statusWords(x, st)))) + "</b><span class=\"pusep\"> · </span><span class=\"pugap\">" + esc(ahead) + "</span></p>";
  }
  // Flashpoint's five points in the order they were played: who captured each, and which one is on now.
  function flashRow(m, st, c1, c2) {
    var fp = st.fp || [], over = st.r && Math.max(st.r[0], st.r[1]) >= 3;
    return '<ol class="fpts" aria-label="Points">' + [0, 1, 2, 3, 4].map(function (k) {
      var w = fp[k], c = w === 1 ? c1 : w === 2 ? c2 : null, on = !w && k === fp.length && !over, id = w ? (w === 1 ? m.t1 : m.t2).id : "";
      return '<li class="' + (w ? "won" : on ? "on" : "") + '"><span class="fpn"' + (c ? ' style="background:' + c.fill + ";border-color:" + c.edge + ";color:" + c.ink + '"' : "") + ">" + (k + 1) + '</span><span class="fpw">' + (w ? esc(id) : on ? "Now" : "–") + "</span></li>";
    }).join("") + "</ol>";
  }
  // The status line under the tracker, in the page's words: a fight reads the same as on the team pills, and the payload's legs
  // are named by what they lead to (checkpoint 1, 2, the end), as the diamonds on the track are.
  function legEnd(x, k) { return +k < (x.d || []).length ? "checkpoint " + k : "the end"; }
  function statusWords(x, st) {
    if (st.c === "Contested" && st.w && st.w.join("") === "FF") return "Fighting";
    return String(st.c || "").replace(/^Stopped in leg (\d)$/, function (_, k) { return "Stopped before " + legEnd(x, k); });
  }
  function goalWords(x, n) { return n.replace(/^Leg (\d)$/, function (_, k) { return "To " + legEnd(x, k); }); }
  function progress(m, x, t) {
    // While the teams set up, the finished attack stays on the tracker as it ended.
    var nx = nextAttack(x, t), st = nx ? nx.last : stateAt(x, t), c1 = sideCol(m, 1), c2 = sideCol(m, 2);
    bubIds = [m.t1.id, m.t2.id];
    var h = '<div class="cur hud"><h3>Map ' + x.n + ": " + esc(x.mode) + " · " + esc(x.map) + "</h3>" + 
      // Desktop and tablet: the fight bar sits between the two team pills; phones keep it under them (commissioner 2026-12-22).
      '<div class="frow">' + actsRow(m, st, c1, c2, nx ? nx.st.a : st.a, !!(st.hu && st.hu > t)) + fightBar(m, x, t, c1, c2) + "</div>" + killFeed(m, x, t, c1, c2);
    if (x.mode === "Push") h += pushHud(m, x, st, t, c1, c2);
    else if (x.mode === "Control" || x.mode === "Flashpoint") {
      var flash = x.mode === "Flashpoint", r = st.r || [0, 0], cp = st.cp || [0, 0], own = st.o || 0, busy = /Contested|Overtime|capturing|taking control/.test(st.c || "");
      var pips = function (s) { return '<span class="pips" aria-label="' + r[s - 1] + (flash ? " points captured" : " rounds won") + '">' + (flash ? [0, 1, 2] : [0, 1]).map(function (k) { return '<span class="pip' + (k < r[s - 1] ? " on" : "") + '" style="' + (k < r[s - 1] ? "background:" + (s === 1 ? c1 : c2).fill + ";border-color:" + (s === 1 ? c1 : c2).edge : "") + '"></span>'; }).join("") + "</span>"; };
      var sideBox = function (s) { var col = s === 1 ? c1 : c2, side = s === 1 ? m.t1 : m.t2, pct = Math.floor(cp[s - 1]); return '<div class="cside s' + s + '"><span class="chip" style="background:' + col.fill + ";border-color:" + col.edge + '"></span><span class="cid">' + esc(side.id) + "</span>" + pips(s) + '<span class="big">' + pct + "%</span></div>"; };
      // The point: in the holder's colour (empty while nobody holds it); crossed swords while it is fought over.
      var lc = own === 2 ? c2 : c1, cw = flash ? null : controlWait(x, t), uw = flash ? unlockWait(x, t) : null, mark = cw ? mmss(cw.left / 1000) : st.ot ? "OVERTIME" : busy ? "⚔" : "◆";
      if (uw !== null) cw = { left: uw, h: "<b>Point " + st.pn + "</b> · Unlocks in " + mmss(uw / 1000) };
      if (cw) mark = mmss(cw.left / 1000);
      if (flash) h += flashRow(m, st, c1, c2);
      h += '<div class="ctl-hud" role="img" aria-label="' + esc(m.t1.id) + " " + Math.floor(cp[0]) + "%, " + esc(m.t2.id) + " " + Math.floor(cp[1]) + '%">' + sideBox(1) +
        '<div class="cring' + (st.ot && !cw ? " ot" : "") + '">' + (st.q ? ring(Math.min(99, st.q[1]), st.q[0] === 2 ? c2 : c1, Math.floor(Math.min(99, st.q[1])) + "%", 92) : ring(own ? 100 : 0, lc, mark, 92)) + bubbles(x, st, t, c1, c2) + "</div>" + sideBox(2) + "</div>" +
        (cw ? '<p class="seg">' + cw.h + "</p>" : st.c ? '<p class="seg">' + (flash && !/^Point captured/.test(st.c) ? "<b>Point " + st.pn + "</b> · " + esc(codesOnly(m, statusWords(x, st))) : "<b>" + esc(statusWords(x, st)) + "</b>") + "</p>" : "");
    } else {
      var att = st.a || 1, col = att === 1 ? c1 : c2, side = att === 1 ? m.t1 : m.t2;
      var ck = st.ck, left = ck ? (ck.e !== undefined ? (ck.e - t) / 1000 : ck.l) : null;
      var mine = st.g ? { ph: phaseOfName(x.mode, st.g.n), f: st.g.full ? st.g.got / st.g.full : st.g.got / 100 } : reach(x, att, t, st.xr) || { ph: 0, f: 0 }, xr = st.xr || 0, bs = xr ? st.xf || 1 : 1, other = att !== bs ? reach(x, bs, x.e, xr) : null;
      var bc = bs === 1 ? c1 : c2, bid = (bs === 1 ? m.t1 : m.t2).id;
      if (nx) {
        // A countdown to the next attack takes the attack clock's place, with who attacks next beside it.
        var ns = nx.st.a, nc = ns === 1 ? c1 : c2, nid = esc((ns === 1 ? m.t1 : m.t2).id), nr = nx.st.xr || 0, wait = mmss((nx.at - t) / 1000);
        h += '<div class="atk-top"><span class="who"><span class="chip" style="background:' + nc.fill + ";border-color:" + nc.edge + '"></span>' + nid + ' <span class="atk">attack next</span>' + (nr ? ' <span class="xrp xrw">Time bank round ' + nr + "</span>" : "") + "</span>" +
          '<span class="clock paused" role="timer" aria-label="Next attack starts in ' + wait + '">⏳ ' + wait + "</span><span></span></div>" + (nr ? '<p class="xrn"><span class="xrp">Time bank round ' + nr + "</span></p>" : "");
      } else h += '<div class="atk-top"><span class="who"><span class="chip" style="background:' + col.fill + ";border-color:" + col.edge + '"></span>' + esc(side.id) + ' <span class="atk">attacking</span>' + (xr ? ' <span class="xrp xrw">Time bank round ' + xr + "</span>" : "") + "</span>" +
        (st.hu && st.hu > t ? '<span class="clocks">' + (st.ot ? '<span class="clock ot">OVERTIME</span>' : left !== null && left !== undefined ? '<span class="clock" aria-label="Time left ' + mmss(left) + '">⏱ ' + mmss(left) + "</span>" : "") +
          '<span class="clock paused" role="timer" aria-label="Payload paused, moves in ' + mmss((st.hu - t) / 1000) + '">⏸️ ' + mmss((st.hu - t) / 1000) + "</span></span>" : st.ot ? '<span class="clock ot">OVERTIME</span>' : left !== null && left !== undefined ? '<span class="clock" aria-label="Time left ' + mmss(left) + '">⏱ ' + mmss(left) + "</span>" : '<span class="clock muted">–:––</span>') +
        (other ? '<span class="tobeat"><span class="flag" style="background:' + bc.fill + ";border-color:" + bc.edge + '"></span>' + esc(bid) + " finish" + (!xr && x.cl && x.cl[0] !== null && x.cl[0] !== undefined ? ' <span class="tbt">(cleared, ' + mmss(x.cl[0]) + " left)</span>" : "") + "</span>" : "<span></span>") + "</div>";
      if (xr && !nx) h += '<p class="xrn"><span class="xrp">Time bank round ' + xr + "</span></p>";
      if (x.mode === "Assault") {
        h += '<div class="pts">' + [0, 1].map(function (k) {
          var pct = mine.ph > k ? 100 : mine.ph === k ? mine.f * 100 : 0;
          var bt = other ? (other.ph > k ? 100 : other.ph === k ? other.f * 100 : 0) : undefined;
          return '<div class="pt">' + '<span class="rw">' + ring(pct, col, k ? "B" : "A", 84, { thirds: true, beat: bt, beatCol: bc }) + (mine.ph === k ? bubbles(x, st, t, c1, c2) : "") + "</span>" + '<span class="ptl">' + Math.floor(pct) + "%" + (bt !== undefined ? ' <span class="muted">(' + esc(bid) + " " + Math.floor(bt) + "%)</span>" : "") + "</span></div>";
        }).join('<span class="link"></span>') + "</div>";
      } else {
        var lead0 = "";
        if (x.mode === "Hybrid") {
          var pp = mine.ph > 0 ? 100 : mine.f * 100, bp = other ? (other.ph > 0 ? 100 : other.f * 100) : undefined;
          lead0 = '<div class="pt">' + '<span class="rw">' + ring(pp, col, "A", 72, { thirds: true, beat: bp, beatCol: bc }) + (mine.ph === 0 ? bubbles(x, st, t, c1, c2) : "") + "</span>" + "</div>";
        }
        var pos = x.mode === "Hybrid" && mine.ph === 0 ? 0 : routePos(x, mine), bpos = other ? routePos(x, other) : null;
        h += '<div class="route">' + lead0 + '<div class="trkwrap">' + track(x, pos, col, bpos, bc, x.mode === "Hybrid" && mine.ph === 0 ? "" : bubbles(x, st, t, c1, c2)) + "</div></div>";
      }
      if (nx) {
        var swap = nx.st.a !== st.a, bank = nx.st.ck && nx.st.ck.e !== undefined ? mmss((nx.st.ck.e - nx.at) / 1000) : "";
        h += '<p class="seg"><b>' + (swap ? "Teams swap sides" : "Teams reset") + "</b> · " + nid + " attack" + (bank ? " with " + bank + " on the clock" : "") + "</p>";
      } else if (st.g) {
        var g = st.g, txt = g.full ? goalWords(x, g.n) + ": " + g.got.toFixed(1) + " m of " + g.full.toFixed(1) + " m" : g.n + ": " + Math.floor(g.got) + "% captured";
        h += '<p class="seg"><b>' + esc(txt) + "</b>" + (st.c ? " · " + esc(statusWords(x, st)) : "") + "</p>";
      } else if (st.c) h += '<p class="muted small">' + esc(statusWords(x, st)) + "</p>";
    }
    return h + "</div>";
  }
  // The scoreboard (Overwatch style): each player's rolled match stats, added up fight by fight as the fights happen. Elims,
  // assists and deaths come in during a fight; damage, healing and mitigation build up from one fight to the next. A player
  // who is dead has a skull, their name struck through and their respawn countdown. Buttons switch between the maps
  // played so far and the whole match. Only rolled numbers are here, never the Command Center's lines.
  var COLS = [["E", "Eliminations"], ["A", "Assists"], ["D", "Deaths"], ["DMG", "Damage"], ["H", "Healing"], ["MIT", "Mitigated"]];
  var sbMode = {};
  // A player's numbers only grow while they are alive: within each fight's window, their share comes in over the time they
  // were up (their respawn waits are skipped), and a death counts the moment it happens.
  function mapStats(x, t) {
    var out = [[], []], prev = x.s, dead = [[], []];
    for (var s = 0; s < 2; s++) for (var i = 0; i < 6; i++) { out[s].push([0, 0, 0, 0, 0, 0]); dead[s].push([]); }
    (x.k || []).forEach(function (d) { dead[d[0] - 1][d[1]].push([x.s + d[2] * 1000, x.s + d[3] * 1000]); });
    function up(s, i, from, to) { // time alive between from and to
      var u = Math.max(0, to - from);
      dead[s][i].forEach(function (w) { u -= Math.max(0, Math.min(to, w[1]) - Math.max(from, w[0])); });
      return Math.max(0, u);
    }
    function share(s, i, from, to) { // how much of this window's numbers have come in by t
      if (t >= to) return 1; if (t <= from) return 0;
      var all = up(s, i, from, to);
      return all > 0 ? up(s, i, from, t) / all : 0;
    }
    // Irregular growth (commissioner, 2026-12-10): numbers come in uneven steps, not a steady climb, so the rate gives
    // nothing away. Damage, healing and mitigation trickle in (POKE of them) between fights and land in a burst during
    // the fight; each player's steps are their own, fixed per fight so every viewer sees the same.
    var POKE = 0.25, STEPS = 7;
    function rnd(seed) { seed = (seed ^ 0x9e3779b9) >>> 0; return function () { seed = (seed + 0x6d2b79f5) >>> 0; var z = seed; z = Math.imul(z ^ (z >>> 15), z | 1); z ^= z + Math.imul(z ^ (z >>> 7), z | 61); return ((z ^ (z >>> 14)) >>> 0) / 4294967296; }; }
    function steps(seed, n, zero, pw) { // a jagged curve from 0 to 1 in n steps: some big, some nothing
      n = n || STEPS; zero = zero === undefined ? 0.3 : zero; pw = pw || 2.2;
      var r = rnd(seed), w = [], tot = 0, c = [0];
      for (var j = 0; j < n; j++) { var v = r() < zero ? 0 : Math.pow(r(), pw); w.push(v); tot += v; }
      if (tot <= 0) { w[n - 1] = 1; tot = 1; }
      w.forEach(function (v) { c.push(c[c.length - 1] + v / tot); });
      return function (u) { return u >= 1 ? 1 : c[Math.floor(u * n)]; };
    }
    (x.f || []).forEach(function (f, fi) {
      var a = x.s + f[0] * 1000, b = x.s + f[1] * 1000;
      if (t > prev) for (var p = 0; p < 12; p++) {
        var s = p < 6 ? 0 : 1, i = p % 6, seed = (x.s / 1000 | 0) * 131 + fi * 977 + p * 7919;
        // In a fight (status Contested) the numbers move about every second the player is alive, still unevenly.
        var n = Math.max(3, Math.round(up(s, i, a, b) / 1000)), fe = steps(seed, n, 0.4, 1.6)(share(s, i, a, b)),
          fp = steps(seed + 1)(share(s, i, prev, a)), fb = steps(seed + 2, n, 0.1, 1.6)(share(s, i, a, b));
        var fl = t >= b ? 1 : POKE * fp + (1 - POKE) * fb;
        for (var k = 0; k < 6; k++) {
          var v = f[2 + p * 6 + k];
          if (k === 2) { // deaths: counted when they happen
            if (t >= b) out[s][i][2] += v;
            else out[s][i][2] += dead[s][i].filter(function (w) { return w[0] >= a && w[0] <= t; }).length > 0 ? v : 0;
          } else out[s][i][k] += v * (k < 2 ? fe : fl);
        }
      }
      prev = b;
    });
    return out;
  }
  /** A player's name that opens their pop-up (site/player.js). The strip and the kill feed redraw too often to hold keyboard
   *  focus, so their names only take a tap or click; the box score has all twelve as buttons. */
  // Jersey numbers (commissioner, 2026-12-26): "#13 " before a name. Not in the Archive (frozen as it was played), and never for
  // the Olympics (national teams have no numbers). `cls` adds a class (the kill feed hides it on phones).
  function jn(side, n, cls) { var h = ARCH ? "" : B.jn(side.id, n); return h && cls ? h.replace('class="jn"', 'class="jn ' + cls + '"').replace("&nbsp;", "") : h; }
  function pbtn(n) { return '<button type="button" class="plink" data-p="' + esc(n) + '" aria-haspopup="dialog">' + esc(n) + "</button>"; }
  function sbView(m, x, t, key, done) {
    var played = m.m.filter(function (y) { return y.s <= t; });
    var mode = sbMode[key] !== undefined ? sbMode[key] : done ? "match" : "map";
    if (mode !== "match" && mode !== "map" && !played.some(function (y) { return "m" + y.n === mode; })) mode = "map";
    var shownMap = mode === "map" ? x : mode === "match" ? null : played.filter(function (y) { return "m" + y.n === mode; })[0];
    var rows = [[], []];
    function addRows(y, st) {
      [y.l1, y.l2].forEach(function (names, s) {
        var hs = (s === 0 ? y.h1 : y.h2) || [];
        names.forEach(function (n, i) {
          var r = rows[s].filter(function (q) { return q.n === n; })[0];
          if (!r) { r = { n: n, role: ROLES[i], v: [0, 0, 0, 0, 0, 0], dead: null }; rows[s].push(r); }
          if (hs[i]) r.h = hs[i]; // the hero on the latest map shown
          for (var k = 0; k < 6; k++) r.v[k] += st[s][i][k];
        });
      });
    }
    (shownMap ? [shownMap] : played).forEach(function (y) { addRows(y, mapStats(y, t)); });
    // Map rating (commissioner, 2026-12-27; site/rating.js): shown once a map has ended; Match = the average of the ended maps.
    var RT = window.Rating, rts = [{}, {}];
    if (RT) (shownMap ? [shownMap] : played).forEach(function (y) {
      if (y.e > t) return;
      var r = RT.ofMap(y, String(m.label || "").split(" · ")[0]);
      [y.l1, y.l2].forEach(function (names, s) { names.forEach(function (n, i) { (rts[s][n] = rts[s][n] || []).push(r[s][i]); }); });
    });
    function rcell(s, n) {
      var r = rts[s][n] ? RT.avg(rts[s][n]) : null;
      return '<td class="rt' + (r === null ? "" : r >= 1.15 ? " hi" : r < 0.9 ? " lo" : "") + '">' + (RT ? RT.fmt(r) : "–") + "</td>";
    }
    if (shownMap && shownMap.e > t) (shownMap.k || []).forEach(function (d) {
      var d2 = shownMap.s + d[2] * 1000, d3 = shownMap.s + d[3] * 1000; if (d2 <= t && t < d3) { var r = rows[d[0] - 1].filter(function (q) { return q.n === shownMap["l" + d[0]][d[1]]; })[0]; if (r) r.dead = Math.ceil((d3 - t) / 1000); }
    });
    var fmt = function (v, k) { v = Math.floor(v + 1e-6); return k < 3 ? String(v) : v.toLocaleString(); };
    var btns = (done ? [] : [["map", "This map"]]).concat(played.length > 1 || done ? played.map(function (y) { return ["m" + y.n, "Map " + y.n]; }) : []).concat([["match", "Match"]]);
    var h = '<div class="sbx"><div class="sbtabs" role="group" aria-label="Box score">' + btns.map(function (b) {
      return '<button type="button" data-sb="' + esc(key) + '" data-mode="' + b[0] + '" aria-pressed="' + String(mode === b[0]) + '">' + esc(b[1]) + "</button>";
    }).join("") + "</div>";
    [m.t1, m.t2].forEach(function (side, s) {
      h += '<table class="sbtab"><caption>' + tname(side) + '</caption><colgroup><col class="c-pl"><col class="c-n"><col class="c-n"><col class="c-n"><col class="c-b"><col class="c-b"><col class="c-b"><col class="c-r"></colgroup><thead><tr><th scope="col" class="pl">Player</th>' +
        COLS.map(function (c) { return '<th scope="col"><abbr title="' + c[1] + '">' + c[0] + "</abbr></th>"; }).join("") + '<th scope="col"><abbr title="Map rating, 1.00 = average for the role; shown when the map ends">RTG</abbr></th></tr></thead><tbody>' +
        rows[s].map(function (r) {
          return '<tr' + (r.dead !== null ? ' class="dead"' : "") + '><th scope="row" class="pl' + (r.n.length > 9 ? " long" : "") + '"><span class="plw"><span class="role" title="' + r.role[1] + '" aria-hidden="true">' + r.role[0] + "</span> " + (r.h ? hero(r.h) + " " : "") +
            (r.dead !== null ? '<span class="skull" role="img" aria-label="dead, back in ' + r.dead + ' seconds">💀</span> <s>' + jn(side, r.n) + pbtn(r.n) + '</s> <span class="rsp">' + r.dead + "</span>" : jn(side, r.n) + pbtn(r.n)) + "</span></th>" +
            r.v.map(function (v, k) { return "<td>" + fmt(v, k) + "</td>"; }).join("") + rcell(s, r.n) + "</tr>";
        }).join("") + "</tbody></table>";
    });
    return h + "</div>";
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
  // A team with a logo (commissioner 2026-12-13) draws its logo in the pattern instead of its emoji: defined once, then reused.
  function logoMark(id, x, y, r) { return '<use href="#' + id + '" transform="rotate(' + r + " " + x + " " + y + ") translate(" + (x - 18) + " " + (y - 18) + ')"/>'; }
  function tileOf(e1, e2, op, l1, l2) {
    var body = "", defs = "";
    if (l1) defs += '<image id="a" width="36" height="36" href="' + l1 + '"/>';
    if (l2) defs += '<image id="b" width="36" height="36" href="' + l2 + '"/>';
    CELLS.forEach(function (c) {
      var one = c[2] ? (e1 || l1 ? 1 : 2) : (e2 || l2 ? 2 : 1), e = one === 1 ? e1 : e2, l = one === 1 ? l1 : l2;
      for (var dx = -P; dx <= P; dx += P) for (var dy = -P; dy <= P; dy += P) {
        var x = c[0] + dx + U / 2, y = c[1] + dy + U / 2, r = c[2] ? -18 : 14;
        body += l ? logoMark(one === 1 ? "a" : "b", x, y, r) : e ? glyph(e, x, y, r, 44) : "";
      }
    });
    return "url(&quot;data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + P + '" height="' + P + '"><defs>' + defs + '</defs><filter id="g"><feColorMatrix type="saturate" values="0"/></filter>' +
      '<g filter="url(#g)" opacity="' + op + '" text-anchor="middle" dominant-baseline="central">' + body + "</g></svg>").replace(/'/g, "%27") + "&quot;)";
  }
  function tintStyle(m) {
    var key = m.t1.id + "|" + m.t2.id;
    if (tileCache[key] !== undefined) return tileCache[key];
    var home = B.byId(m.t1.id), away = B.byId(m.t2.id), eh = home && home.emoji, ea = away && away.emoji, st = "";
    if (home) {
      // A team with no colour in the Command Center yet takes the page's accent colour.
      st = "--tint:" + (home.primary ? esc(home.primary) : "var(--accent)");
      var lh = B.logoData ? B.logoData(m.t1.id) : "", la = B.logoData ? B.logoData(m.t2.id) : "";
      if (eh || ea || lh || la) st += ";--tile-l:" + tileOf(eh, ea, 0.2, lh, la) + ";--tile-d:" + tileOf(eh, ea, 0.08, lh, la);
    }
    return (tileCache[key] = st);
  }

  // Between maps: a 1-minute countdown to the next one.
  function breakBox(m, t) {
    var nx = m.m.filter(function (x) { return x.s > t; })[0];
    if (!nx) {
      // A finished match stays on the page until the next games start: show who won and when the next games begin.
      var w = m.w === 1 ? m.t1 : m.t2, s1 = m.m.filter(function (y) { return y.w === 1; }).length, s2 = m.m.filter(function (y) { return y.w === 2; }).length;
      var up = MATCH || m.scrim ? null : (data.matches || []).filter(function (y) { return y.s > t; }).sort(function (a, b) { return a.s - b.s; })[0];
      return '<div class="cur brk"><p class="nm">Final: ' + esc(teamOf(w).name) + " win " + Math.max(s1, s2) + "–" + Math.min(s1, s2) + "</p>" +
        (up ? '<p class="muted small">Next games start at ' + esc(clockZ(up.s)) + "</p>" : "") + "</div>";
    }
    return '<div class="cur brk"><p class="nm">Next: Map ' + nx.n + (nx.tb ? " (tiebreak)" : "") + " · " + esc(nx.mode) + " · " + esc(nx.map) + '</p><p class="cd" aria-label="Starts in ' + mmss((nx.s - t) / 1000) + '">' + mmss((nx.s - t) / 1000) + '</p><p class="muted small">Break between maps</p></div>';
  }
  // The player strip (commissioner 2026-12-21, after the OWL broadcast): each player's hero portrait with their name under it,
  // Team 1's six on the left and Team 2's on the right. A dead player's portrait is grey and dimmed with a see-through 💀 until
  // they respawn; no countdown. On the live cards, and in the focus view on desktop and tablet (WIDE; commissioner 2026-12-22); gone once the match is over.
  var WIDE = "(min-width: 701px) and (min-height: 481px)"; // desktop and tablet, not a phone either way up; same as live.css
  // The moment a player dies their portrait flashes white and fades to the dead look (commissioner 2026-12-22). The page redraws
  // about once a second, so each death flashes once, from the first draw that shows it (never for deaths over 3 s old, e.g.
  // on opening the page); a redraw during the flash carries on where it was.
  // On respawn the portrait fades from the dead look back to colour (0.5 s, commissioner 2026-12-22), by the same rule.
  var FLASH = 700, FADE = 500, seenAt = {};
  // How far into its one showing an effect is, in ms, or -1 when it is over (or was missed). `since` = match time since it began.
  function effectAge(key, since, len) {
    var real = Date.now();
    if (seenAt[key] === undefined) seenAt[key] = since < 3000 ? real : 0;
    var age = real - seenAt[key];
    return age < len ? age : -1;
  }
  // A long name may go onto a second line, best between its words ("Taro|Cook1e") or halfway ("Paint|brush"), so it is never cut off.
  function nameHtml(n) { return n.replace(/([a-z])([A-Z])/g, "$1 $2").split(" ").map(function (w) { var h = Math.ceil(w.length / 2); return w.length > 8 ? esc(w.slice(0, h)) + "<wbr>" + esc(w.slice(h)) : esc(w); }).join("<wbr>"); }
  // Seven or eight letters with no break between words: a little smaller on phones and tablets, so it stays on one line.
  function nameMid(n) { return n.replace(/([a-z])([A-Z])/g, "$1 $2").split(" ").some(function (w) { return w.length === 7 || w.length === 8; }); }
  function playerStrip(m, x, t) {
    var one = function (s) {
      var col = sideCol(m, s), side = s === 1 ? m.t1 : m.t2, hs = x["h" + s] || [], dead = {}, fl = {}, up = {};
      if (x.e > t) (x.k || []).forEach(function (d) {
        var died = x.s + d[2] * 1000, back = x.s + d[3] * 1000, key = m.k + "|" + x.n + "|" + d[0] + "|" + d[1] + "|" + d[2], age;
        if (d[0] !== s || t < died) return;
        if (t < back) {
          dead[d[1]] = 1; age = effectAge(key, t - died, FLASH);
          fl[d[1]] = age < 0 ? "" : '<span class="pfl" aria-hidden="true" style="animation-delay:-' + age + 'ms"></span>';
        } else { age = effectAge(key + "|back", t - back, FADE); if (age >= 0) up[d[1]] = age; }
      });
      return '<ul class="ps s' + s + '" style="--pf:' + col.fill + ";--pe:" + col.edge + '" aria-label="' + esc(teamOf(side).name) + ' players">' + (x["l" + s] || []).map(function (n, i) {
        var h = hs[i] || "", k = heroKey(h), has = Object.prototype.hasOwnProperty.call(heroPortraits, k);
        var rise = !dead[i] && up[i] !== undefined;
        return '<li class="' + (dead[i] ? "dead" : rise ? "back" : "") + '"' + (rise ? ' style="--fd:-' + up[i] + 'ms"' : "") + ' title="' + esc((jn(side, n) ? "#" + B.jersey(side.id, n) + " " : "") + n + (h ? " · " + h : "") + (dead[i] ? " · dead" : "")) + '"><span class="pp">' +
          (has ? '<img src="portraits/' + k + ".png?v=" + encodeURIComponent(heroPortraits[k]) + '" alt="' + esc(h) + '" width="256" height="256">' : hero(h)) +
          (dead[i] ? '<span class="psk" role="img" aria-label="dead">💀</span>' : "") + (fl[i] || "") + (rise ? '<span class="psk" aria-hidden="true">💀</span>' : "") + '</span><span class="pn' + (nameMid(n) ? " mid" : "") + '" data-p="' + esc(n) + '">' + jn(side, n) + nameHtml(n) + "</span></li>";
      }).join("") + "</ul>";
    };
    return '<div class="pstrip">' + one(1) + one(2) + "</div>";
  }
  function liveGame(m, t) {
    var st = state(m, t), x = st.cur || st.maps[st.maps.length - 1];
    var mine = B.isFollowed(m.t1.id) || B.isFollowed(m.t2.id), tint = tintStyle(m), k = m.s + "-" + m.t1.id + "-" + m.t2.id;
    return '<section class="game' + (mine ? " followed-card" : "") + (tint ? " tinted" : "") + '"' + (tint ? ' style="' + tint + '"' : "") + ' aria-label="' + esc(teamOf(m.t1).name + " vs " + teamOf(m.t2).name) + '">' +
      // Score and map results span the card (commissioner 2026-12-10); the action and the player stats sit side by side below.
      // One pane for the scoreboard and the map's progress (commissioner 2026-12-21).
      '<div class="board">' + scoreboard(m, st, t, k) + (x && !st.done && (focusK !== k || window.matchMedia(WIDE).matches) ? playerStrip(m, x, t) : "") +
      (st.cur ? progress(m, st.cur, t) : breakBox(m, t)) +
      // The match feed is gone (commissioner 2026-12-10: the card shows enough); the player scoreboard takes its column.
      // Player stats moved behind a Box score button (commissioner 2026-12-20, like the Blaseball site): it opens a pop-out.
      '</div>' + "</section>";
  }
  // The box score pop-out: the player scoreboard (This map / Map N / Match) for one match, over the page. ✕, Esc or a click
  // outside closes it. Drawn with the page, so its numbers keep ticking while it is open.
  var boxK = null;
  function boxScore(ms, t) {
    if (boxK === null) return "";
    var m = ms.filter(function (y) { return y.s + "-" + y.t1.id + "-" + y.t2.id === boxK; })[0];
    if (!m) { boxK = null; document.documentElement.classList.remove("boxopen"); return ""; }
    var st = state(m, t), x = st.cur || st.maps[st.maps.length - 1];
    if (!x) return "";
    return '<div class="boxov" data-boxclose="1"></div><div class="boxdlg" role="dialog" aria-modal="true" aria-label="Box score, ' + esc(teamOf(m.t1).name + " vs " + teamOf(m.t2).name) + '">' +
      '<div class="boxhd"><h3>📊 Box score</h3><span class="boxsc">' + tname(m.t1) + ' <b>' + st.s1 + "–" + st.s2 + "</b> " + tname(m.t2) + (st.done ? ' <span class="final">Final</span>' : ' <span class="tag-live">Live</span>') + "</span>" +
      '<button type="button" class="boxx" data-boxclose="1" aria-label="Close box score">✕</button></div>' + sbView(m, x, t, boxK, m.e <= t) +
      // Head to head lives in the box score (commissioner 2026-12-21), for the map being played (or the last one).
      (m.scrim ? "" : h2h(m, x, t)) + "</div>";
  }
  function setBox(k) {
    var opener = boxK;
    boxK = k; document.documentElement.classList.toggle("boxopen", k !== null); lastHtml = ""; draw();
    if (k !== null) { var c = view.querySelector(".boxx"); if (c) c.focus(); }
    else if (opener !== null) { var b = view.querySelector('.boxbtn[data-box="' + opener + '"]'); if (b) b.focus(); }
  }
  // A redraw replaces the pop-out too: put keyboard focus back where it was inside it.
  function keepBoxFocus() {
    var a = document.activeElement;
    if (!a || !a.closest || !a.closest(".boxdlg")) return function () {};
    var sel = a.getAttribute("data-sb") ? 'button[data-sb="' + a.getAttribute("data-sb") + '"][data-mode="' + a.getAttribute("data-mode") + '"]' : a.getAttribute("data-p") ? 'button[data-p="' + a.getAttribute("data-p").replace(/["\\]/g, "\\$&") + '"]' : ".boxx";
    return function () { var n = view.querySelector(".boxdlg " + sel); if (n) n.focus(); };
  }
  var openRes = {};
  function resultRow(m, t) {
    var st = state(m, t), k = m.s + "-" + m.t1.id + "-" + m.t2.id, last = m.m[m.m.length - 1];
    return '<li><details data-res="' + esc(k) + '"' + (openRes[k] ? " open" : "") + '><summary><span class="rtime">' + esc(dayClock(m.s)) + "</span> " + tname(m.t1) + ' <b class="rs">' + st.s1 + "–" + st.s2 + "</b> " + tname(m.t2) + ' <span class="muted small">📊 Box score</span>' + (/^CON-/.test(m.k) ? ' <a class="rcam" href="live.html?match=' + encodeURIComponent(m.k.slice(4)) + '" title="Final result and stats" aria-label="Final result and stats">🎥</a>' : "") + '</summary>' +
      (openRes[k] ? sbView(m, last, t, k, true) : "") + "</details></li>";
  }

  // The match page: one finished match's card, nothing else (no "Up next", no other results).
  function drawMatch() {
    var m = data.matches[0], h;
    if (!m) h = '<h2>Match result</h2><p class="muted">This match isn\'t available. Only finished matches have a result page. <a href="schedule.html">Back to the schedule</a></p>';
    else {
      var k = m.s + "-" + m.t1.id + "-" + m.t2.id;
      if (focusK !== null && focusK !== k) focusK = null;
      view.classList.toggle("focusing", focusK !== null);
      document.documentElement.classList.toggle("focusmode", focusK !== null);
      h = '<h2>Match result</h2><p class="muted small mfrom">' + (ARCH && /[?&]from=archive\b/.test(location.search) ? '<a href="archive.html?season=' + ARCH + "#" + MATCH.split("-")[0].toLowerCase() + '">← Archive</a>' : '<a href="schedule.html">← Schedule</a>') + '</p>' + liveGame(m, now()) + boxScore([m], now());
    }
    if (h !== lastHtml) { var sc = keepScroll(), bf = keepBoxFocus(); view.innerHTML = h; lastHtml = h; sc(); bf(); }
  }
  // The break before a playoff round (commissioner 2026-12-30): once every match being played is over and the next start is
  // a semifinal or Grand final, a card counts down to it with the round only (no teams). Its start comes from the live
  // matches it waits on (data.breaks, from the build) the moment they end, or from the match itself once the build has it.
  // Group days get no card, and nor does a first round the night before (only a start within an hour of the last end).
  var PLAYOFF = /· (Semifinal|Grand final)$/;
  function roundBreak(ms, t) {
    if (MATCH || ms.some(function (m) { return m.s <= t && m.e > t; })) return null;
    var byK = {}, c = [];
    ms.forEach(function (m) { byK[m.k] = m; });
    ms.forEach(function (m) { if (m.s > t) c.push({ s: m.s, label: m.label }); });
    (data.breaks || []).forEach(function (b) {
      var es = b.a.map(function (k) { return byK[k]; });
      if (!es.length || es.some(function (x) { return !x || x.e > t; })) return;
      var s = Math.max(b.s0, Math.max.apply(null, es.map(function (x) { return x.e; })) + b.w);
      if (s > t) c.push({ s: s, label: b.label, pending: !ms.some(function (m) { return m.s === s && m.label === b.label; }) });
    });
    if (!c.length) return null;
    var s0 = Math.min.apply(null, c.map(function (x) { return x.s; }));
    var at = c.filter(function (x) { return x.s === s0; });
    if (!at.every(function (x) { return PLAYOFF.test(x.label); })) return null;
    var lastEnd = ms.reduce(function (a, m) { return m.e <= t && m.e > a ? m.e : a; }, -Infinity);
    if (s0 - lastEnd > 3600000) return null;
    // Both semifinals of a region start together; there is one Grand final.
    var p = at[0].label.split(" · "), stage = p[p.length - 1] === "Semifinal" ? "Semifinals" : p[p.length - 1];
    return { s: s0, comp: p[0], round: p.slice(1, -1).join(" · "), stage: stage, pending: at.some(function (x) { return x.pending; }) };
  }
  function breakCard(b, t) {
    var left = mmss((b.s - t) / 1000);
    return '<section class="game rbrk" aria-label="Break between rounds"><p class="rbcomp">' + esc(b.comp) + '</p><p class="rbround">' + esc(b.round) + " · " + esc(b.stage) + "</p>" +
      '<p class="cd" role="timer" aria-label="' + esc(b.stage) + " start in " + left + '">' + left + '</p><p class="muted small">Break between rounds</p></section>';
  }
  function draw() {
    if (!data) return;
    if (MATCH) { drawMatch(); return; }
    var t = now(), ms = data.matches || [];
    // Finished matches stay on the page until the next games start (commissioner 2026-12-10): a finished match is kept
    // while no other match has started after it.
    var lastStart = ms.reduce(function (a, m) { return m.s <= t && m.s > a ? m.s : a; }, -Infinity);
    var live = ms.filter(function (m) { return m.s <= t && (m.e > t || m.s === lastStart); });
    var next = ms.filter(function (m) { return m.s > t; }).sort(function (a, b) { return a.s - b.s; })[0];
    var done = ms.filter(function (m) { return m.e <= t && live.indexOf(m) < 0; }).sort(function (a, b) { return b.s - a.s; }).slice(0, 5);
    function key(m) { return m.s + "-" + m.t1.id + "-" + m.t2.id; }
    if (focusK !== null && !live.concat(scrims).some(function (m) { return key(m) === focusK; })) focusK = null; // that match has left the page
    view.classList.toggle("focusing", focusK !== null);
    document.documentElement.classList.toggle("focusmode", focusK !== null);
    var shown = focusK !== null ? live.filter(function (m) { return key(m) === focusK; }) : live;
    var rb = focusK === null ? roundBreak(ms, t) : null;
    var inScrim = focusK !== null && !shown.length; // the focused card is a scrim
    var h = inScrim ? "" : "<h2>Live now</h2>" + (rb ? breakCard(rb, t) : "") + (shown.length ? shown.sort(function (a, b) { return a.s - b.s || (a.k < b.k ? -1 : 1); }) /* matches carried over from an earlier slot stay on top (commissioner 2026-12-10) */.map(function (m) { return liveGame(m, t); }).join("") : rb ? "" : '<p class="muted">No match is being played right now.</p>');
    // Every match in the next slot (two games start together in each Contenders hour).
    if (next) h += '<h2>Up next</h2>' + ms.filter(function (m) { return m.s === next.s; }).sort(function (a, b) { return a.k < b.k ? -1 : 1; })
      .map(function (m) { return '<p class="next">' + tname(m.t1) + " vs " + tname(m.t2) + " · " + esc(clockZ(m.s)) + "</p>"; }).join("");
    if (done.length) h += '<h2>Recent results</h2><ul class="results">' + done.map(function (m) { return resultRow(m, t); }).join("") + "</ul>";
    if (focusK === null || inScrim) h += scrimSection(t);
    h += '<p class="note">' + esc(window.Times.note) + ' Map progress is how much of the map a team got through on attack. A match can run past the hour, so two may be live at once.</p>';
    h += boxScore(live.concat(scrims), t);
    if (h !== lastHtml) { var sc = keepScroll(), bf = keepBoxFocus(); view.innerHTML = h; lastHtml = h; sc(); bf(); }
  }
  // Redrawing replaces the cards, which would throw any scrolled box (the focus view, the event feed, a wide scoreboard)
  // back to the top or left on every tick. Remember each scrolled box by its class and position among boxes of that
  // class, and put it back after the redraw.
  function keepScroll() {
    var saved = [], all = view.querySelectorAll("*"), seen = {};
    for (var i = 0; i < all.length; i++) {
      var el = all[i], k = el.tagName + "." + el.className;
      seen[k] = (seen[k] || 0) + 1;
      if (el.scrollTop || el.scrollLeft) saved.push([k, seen[k], el.scrollTop, el.scrollLeft]);
    }
    return function () {
      if (!saved.length) return;
      var now2 = view.querySelectorAll("*"), cnt = {}, map = {};
      for (var j = 0; j < now2.length; j++) { var e2 = now2[j], k2 = e2.tagName + "." + e2.className; cnt[k2] = (cnt[k2] || 0) + 1; map[k2 + "#" + cnt[k2]] = e2; }
      saved.forEach(function (s) { var el2 = map[s[0] + "#" + s[1]]; if (el2) { el2.scrollTop = s[2]; el2.scrollLeft = s[3]; } });
    };
  }

  // Focus view: the ⛶ button blows one match up to fill the window; ✕, Esc or a click on the dimmed area goes back.
  var focusK = null;
  function setFocus(k) { focusK = k; lastHtml = ""; draw(); window.scrollTo(0, 0); var b = view.querySelector(".focusbtn"); if (b) b.focus(); }
  view.addEventListener("click", function (e) {
    var sb = e.target.closest("button[data-scrim]");
    if (sb) { scrimTeam = sb.getAttribute("data-scrim"); lastHtml = ""; draw(); var f = view.querySelector('button[data-scrim="' + scrimTeam + '"]'); if (f) f.focus({ preventScroll: true }); return; }
    var bx = e.target.closest && e.target.closest("[data-boxclose]");
    if (bx) { setBox(null); return; }
    var bo = e.target.closest && e.target.closest(".boxbtn");
    if (bo) { setBox(bo.getAttribute("data-box")); return; }
    if (focusK !== null && e.target === view) { setFocus(null); return; }
    var sb = e.target.closest && e.target.closest("button[data-sb]");
    if (sb) { sbMode[sb.getAttribute("data-sb")] = sb.getAttribute("data-mode"); lastHtml = ""; draw(); var nb = view.querySelector('button[data-sb="' + sb.getAttribute("data-sb") + '"][data-mode="' + sb.getAttribute("data-mode") + '"]'); if (nb) nb.focus(); return; }
    var mt = e.target.closest && e.target.closest("button[data-maptip]");
    if (mt) {
      var mk = mt.getAttribute("data-maptip"), mi = +mt.getAttribute("data-i");
      if (mapTip[mk] === mi) delete mapTip[mk]; else mapTip[mk] = mi;
      lastHtml = ""; draw(); var nm = view.querySelector('button[data-maptip="' + mk + '"][data-i="' + mi + '"]'); if (nm) nm.focus(); return;
    }
    var b = e.target.closest && e.target.closest(".focusbtn");
    if (b) setFocus(focusK === b.getAttribute("data-focus") ? null : b.getAttribute("data-focus"));
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && boxK !== null) { setBox(null); return; }
    if (e.key === "Escape" && focusK !== null) setFocus(null);
    // Keep Tab inside the open pop-out.
    if (e.key === "Tab" && boxK !== null) {
      var f = view.querySelectorAll(".boxdlg button, .boxdlg a[href]:not([tabindex])"); if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  view.addEventListener("toggle", function (e) { var d = e.target; if (d.dataset && d.dataset.res) { var was = !!openRes[d.dataset.res]; openRes[d.dataset.res] = d.open; if (was !== d.open) { lastHtml = ""; draw(); } } }, true);
  window.addEventListener("prefs", function () { lastHtml = ""; tileCache = {}; draw(); });
  fetch("heroes.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })
    .then(function (b) { heroIcons = (b && b.icons) || {}; heroPortraits = (b && b.portraits) || {}; lastHtml = ""; draw(); });
  window.addEventListener("logos", function () { lastHtml = ""; tileCache = {}; draw(); });
  Promise.all([load(), loadPast(), loadSched()]).then(function () { return B.ready; }).then(function () {
    if (data && data.archive) B = window.Brand.frozen(data.archive, data.teams);
    if (MATCH) document.documentElement.classList.add("matchpage");
    draw();
    setInterval(function () { var rb = !MATCH && data ? roundBreak(data.matches || [], now()) : null; if (!MATCH && Date.now() - loadedAt > (rb && rb.pending ? 60000 : 10 * 60000)) { loadSched(); load().then(draw); } else draw(); if (!MATCH && Date.now() - scrimsAt > 5 * 60000) loadScrims(); }, 1000);
  });
})();
