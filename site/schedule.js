// Schedule page: one tab per competition. Contenders shows a day-by-hour grid of every match (Liquipedia style), then
// each region's group tables and playoff bracket. Data: data/schedule.json (only results that have been revealed).
// Start times are kept on the league's Eastern clock and shown in the viewer's own time zone.
(function () {
  "use strict";
  var view = document.getElementById("view");
  // ARCH: the archive the competition on show is kept in ("" when it isn't); its teams and logos are then the archived ones.
  var B = window.Brand, ARCH = "", ET = "America/New_York";
  var data = null, tab = "Contenders", pick = {}, NEXT = "semifinal"; // NEXT: the round the top two of a group reach
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); } // pick: the day picked on phones, per competition (not saved)
  var NOW = (function () { var m = /[?&]now=(\d+)/.exec(location.search); return m ? +m[1] : 0; })(); // for screenshots: ?now=<ms>

  function esc(s) { return String(s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }
  function team(id) { return B.byId(id) || { id: id, name: id, emoji: "" }; }

  // Eastern wall-clock (date + hour) to a real instant, then shown in the viewer's zone.
  function offsetAt(ms) {
    var p = {}; new Intl.DateTimeFormat("en-US", { timeZone: ET, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = +x.value; });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
  }
  function instant(date, hour) {
    var d = date.split("-").map(Number), guess = Date.UTC(d[0], d[1] - 1, d[2]) + hour * 3600000;
    return guess - offsetAt(guess - offsetAt(guess));
  }
  function timeText(date, hour) { return window.Times.clock(instant(date, hour)); }
  function dayText(date) { return window.Times.day(instant(date, 12), ET); }
  function todayET() { return new Date(NOW || Date.now()).toLocaleDateString("en-CA", { timeZone: ET }); }

  function regionName(c, code) { var r = c.regions.filter(function (x) { return x.code === code; })[0]; return r ? r.name : code; }
  function won(m, side) { return m.result ? (side === 1 ? m.result.wins1 > m.result.wins2 : m.result.wins2 > m.result.wins1) : false; }
  function isMine(m) { return !!(m.team1 && B.isFollowed(m.team1)) || !!(m.team2 && B.isFollowed(m.team2)); }

  // One team in a grid cell: emoji + code, bold if it won.
  function shortFrom(from) { return String(from || "TBD").replace(/^Winner of ((Semi|Quarter)final \d)$/, "$1 winner").replace(/^Loser of (Semifinal \d)$/, "$1 loser"); }
  // A stage's name on the page: the data's "Final" is the region's Grand final, as on the live card and in Discord.
  function stageText(s) { return s === "Final" ? "Grand final" : s; }
  // The stage of a whole match day, from one of its matches.
  function dayStage(m) { return !m ? "" : m.stage.indexOf("Group") === 0 ? "Groups" : m.stage.indexOf("Quarter") === 0 ? "Quarterfinals" : m.stage.indexOf("Semi") === 0 ? "Semifinals" : / medal match$/.test(m.stage) ? "Medal matches" : "Grand final day"; }
  // One team in a grid cell, with its emoji on the side facing "vs": "HLE ⚕️ vs ☁️ C9". Bold if it won.
  function use(c) { ARCH = c && c.archive || ""; B = ARCH ? window.Brand.frozen(ARCH, c.teams) : window.Brand; }
  function chip(id, from, win, side) {
    var cls = side === 1 ? " t1" : " t2";
    if (!id) return '<span class="tbd' + cls + '">' + esc(shortFrom(from)) + "</span>";
    var t = team(id), e = B.mark(id);
    return '<span class="tm' + cls + (win ? " win" : "") + '" title="' + esc(t.name) + '">' + (side === 1 ? esc(t.id) + (e ? " " + e : "") : (e ? e + " " : "") + esc(t.id)) + "</span>";
  }
  function score(m) { return m.result ? '<span class="sc">' + m.result.wins1 + "–" + m.result.wins2 + "</span>" : '<span class="vs">vs</span>'; }

  // What one start time holds: region and stage, then its matches. Shared by the grid and the phone day view.
  function cellInner(c, ms) {
    var reg = ms[0].region, one = ms.every(function (m) { return m.stage === ms[0].stage; });
    // The Olympics has no regions: the stage is the cell's heading.
    var head = c.format === "olympics" ? (one ? esc(stageText(ms[0].stage)) : "") : esc(regionName(c, reg)) + (one ? ' <span class="gp">· ' + esc(stageText(ms[0].stage)) + "</span>" : "");
    return '<div class="rg">' + head + "</div>" + ms.map(function (m) {
      return '<div class="m' + (one ? " nost" : "") + (isMine(m) ? " followed" : "") + '">' + (one ? "" : '<span class="st">' + esc(stageText(m.stage)) + "</span>") + chip(m.team1, m.from1, won(m, 1), 1) + score(m) + chip(m.team2, m.from2, won(m, 2), 2) + "</div>";
    }).join("");
  }
  // A day with both semifinals and Grand finals (Contenders Season 1, 12/30) is "Playoffs".
  function stageName(c, d) {
    var ms = c.matches.filter(function (x) { return x.date === d; }), names = [];
    ms.forEach(function (m) { var n = dayStage(m); if (names.indexOf(n) < 0) names.push(n); });
    return names.length > 1 ? "Playoffs" : names[0] || "";
  }
  // The day a phone opens on: today if it has matches, else the next match day, else (event over) the last day.
  function defaultDay(c) {
    var t = todayET(), ds = c.dates;
    if (ds.indexOf(t) >= 0) return t;
    for (var i = 0; i < ds.length; i++) if (ds[i] > t) return ds[i];
    return ds[ds.length - 1];
  }
  // Phones and narrow windows: one day at a time, picked from a dropdown (with ◀ ▶ to step), start times stacked down the page.
  function dayView(c) {
    var ds = c.dates, d = pick[c.id] && ds.indexOf(pick[c.id]) >= 0 ? pick[c.id] : defaultDay(c), i = ds.indexOf(d), t = todayET();
    var hours = []; c.matches.forEach(function (m) { if (m.date === d && hours.indexOf(m.hour) < 0) hours.push(m.hour); });
    hours.sort(function (a, b) { return a - b; });
    var h = '<div class="dayview"><div class="daypick"><button type="button" class="step" data-step="-1" aria-label="Previous day"' + (i <= 0 ? " disabled" : "") + '>◀</button>' +
      '<label class="vh" for="daysel">Match day</label><select id="daysel">' + ds.map(function (x, j) {
        return '<option value="' + esc(x) + '"' + (x === d ? " selected" : "") + ">" + esc(dayText(x)) + " · " + esc(stageName(c, x)) + "</option>";
      }).join("") + '</select><button type="button" class="step" data-step="1" aria-label="Next day"' + (i >= ds.length - 1 ? " disabled" : "") + ">▶</button></div>" +
      // On its own line, so the menu's text is never cut off on a narrow phone.
      '<p class="muted daynote">Day ' + (i + 1) + " of " + ds.length + (d === t ? ' · <b>Today</b>' : "") + "</p>" +
      '<div class="dlist" aria-live="polite">';
    hours.forEach(function (hr) {
      var ms = c.matches.filter(function (m) { return m.date === d && m.hour === hr; });
      h += '<div class="cell r-' + esc(ms[0].region) + (d < t ? " past" : "") + '"><div class="dt">' + esc(timeText(d, hr)) + "</div>" + cellInner(c, ms) + "</div>";
    });
    if (!hours.length) h += '<p class="muted">No matches on this day.</p>';
    return h + "</div></div>";
  }

  function grid(c) {
    var hours = [], dates = c.dates.slice();
    c.matches.forEach(function (m) { if (hours.indexOf(m.hour) < 0) hours.push(m.hour); });
    hours.sort(function (a, b) { return a - b; });
    var stageOf = dates.map(function (d) { return stageName(c, d); });
    var t = todayET();
    var h = dayView(c) + '<div class="gridwrap" tabindex="0" role="region" aria-label="Match grid, scrolls sideways"><table class="sgrid"><thead><tr><th class="l" rowspan="2">Start</th>' +
      dates.map(function (d, i) { return '<th class="stage' + (d === t ? " today" : "") + '">' + esc(stageOf[i]) + "</th>"; }).join("") + "</tr><tr>" +
      dates.map(function (d) { return '<th class="day' + (d === t ? " today" : "") + '">' + esc(dayText(d)) + (d === t ? ' <span class="tag">Today</span>' : "") + "</th>"; }).join("") + "</tr></thead><tbody>";
    hours.forEach(function (hr) {
      h += '<tr><th class="l" scope="row">' + esc(timeText(dates[0], hr)) + "</th>";
      dates.forEach(function (d) {
        var ms = c.matches.filter(function (m) { return m.date === d && m.hour === hr; });
        if (!ms.length) { h += '<td class="empty"></td>'; return; }
        h += '<td class="cell r-' + esc(ms[0].region) + (d < t ? " past" : "") + '">' + cellInner(c, ms) + "</td>";
      });
      h += "</tr>";
    });
    return h + "</tbody></table></div>";
  }

  // Results by day (the Blaseball day cards): one card per day, a band per start time, Team 1 on the left. The winner is bold
  // on a tint of its colour with an edge stripe; "–" until a match is played; a Live tag links to Live Games while it's on.
  var HIDE_KEY = "idaho.hiddenDays";
  function hiddenDays() { try { return JSON.parse(localStorage.getItem(HIDE_KEY) || "{}"); } catch (e) { return {}; } }
  function setHidden(k, off) { var h = hiddenDays(); if (off) h[k] = 1; else delete h[k]; try { localStorage.setItem(HIDE_KEY, JSON.stringify(h)); } catch (e) { /* private mode */ } }
  function side(m, s) {
    var id = s === 1 ? m.team1 : m.team2, from = s === 1 ? m.from1 : m.from2, cls = s === 1 ? "t1" : "t2";
    var w = m.result ? (s === 1 ? m.result.wins1 : m.result.wins2) : null, win = won(m, s);
    var sc = '<span class="sc">' + (w === null ? "–" : w) + "</span>";
    if (!id) return '<div class="side ' + cls + ' tbd">' + (s === 1 ? '<span class="tri">' + esc(shortFrom(from)) + "</span>" + sc : sc + '<span class="tri">' + esc(shortFrom(from)) + "</span>") + "</div>";
    var t = team(id), em = B.mark(id, "em");
    var tint = win ? ' style="--tint:' + (t.primary && t.primary !== "#5F6368" ? esc(t.primary) : "var(--accent)") + '"' : "";
    var name = B.teamLink(id, '<span class="tri" title="' + esc(t.name) + '">' + esc(t.id) + "</span>");
    return '<div class="side ' + cls + (win ? " won" : "") + (B.isFollowed(id) ? " followed" : "") + '"' + tint + ">" + (s === 1 ? name + em + sc : sc + em + name) + "</div>";
  }
  function midCell(m, now) {
    var st = instant(m.date, m.hour);
    if (!m.result && now >= st && now < st + 3 * 3600000) return '<a class="cam live" href="live.html" title="Live now: watch on Live Games" aria-label="Live now: watch on Live Games"><span class="ldot" aria-hidden="true">●</span><span>Live</span></a>';
    // A finished match links to its final result and stats on Live Games (commissioner 2026-12-18). Only matches with a result are revealed.
    if (m.result) return '<a class="cam" href="live.html?match=' + encodeURIComponent(m.id) + (ARCH ? "&amp;archive=" + encodeURIComponent(ARCH) + (window.ArchivePage ? "&amp;from=archive" : "") : "") + '" title="Final result and stats" aria-label="Final result and stats: ' + esc(team(m.team1).name + " vs " + team(m.team2).name) + '">🎥</a>';
    return '<span class="cam none" aria-hidden="true">·</span>';
  }
  function dayCards(c) {
    var off = hiddenDays(), now = NOW || Date.now();
    return '<h2 id="results">Results by day</h2><div class="cards">' + c.dates.map(function (d, i) {
      var k = c.id + "|" + d, hide = !!off[k];
      var ms = c.matches.filter(function (m) { return m.date === d; });
      var hours = []; ms.forEach(function (m) { if (hours.indexOf(m.hour) < 0) hours.push(m.hour); }); hours.sort(function (a, b) { return a - b; });
      var stage = stageName(c, d);
      var body = hide ? "" : '<div class="mbody">' + hours.map(function (hr) {
        var inHr = ms.filter(function (m) { return m.hour === hr; });
        var grp = " · " + (inHr.length > 1 && inHr[0].stage.indexOf("Semi") === 0 ? "Semifinals" : stageText(inHr[0].stage));
        return '<div class="slot">' + esc(timeText(d, hr)) + (c.format === "olympics" ? "" : " · " + esc(regionName(c, inHr[0].region))) + esc(grp) + "</div>" +
          inHr.map(function (m) { return '<div class="match' + (isMine(m) ? " mine" : "") + '">' + side(m, 1) + midCell(m, now) + side(m, 2) + "</div>"; }).join("");
      }).join("") + "</div>";
      return '<section class="mday' + (hide ? " off" : "") + '" aria-label="Day ' + (i + 1) + ", " + esc(dayText(d)) + '"><header><span><b>Day ' + (i + 1) + '</b><span class="date">' + esc(dayText(d)) + " · " + esc(stage) + "</span></span>" +
        '<button type="button" class="hide" data-day="' + esc(k) + '" aria-expanded="' + String(!hide) + '">' + (hide ? "Show" : "Hide") + "</button></header>" + body + "</section>";
    }).join("") + "</div>";
  }

  // Liquipedia-style group table: rank badge (✓ in a semifinal place, ✗ out of one), change since the previous match day,
  // logo + name (code on phones), Match W–L, Maps W–L, map difference. Q / E once a place is locked in or out.
  function change(r, i) {
    if (!r.prev || r.prev === i + 1) return '<span class="chg same" aria-label="No change">–</span>';
    var up = r.prev > i + 1, n = Math.abs(r.prev - (i + 1));
    return '<span class="chg ' + (up ? "up" : "down") + '" aria-label="' + (up ? "Up " : "Down ") + n + '" title="Since the previous match day">' + (up ? "▲" : "▼") + n + "</span>";
  }
  function groupTable(g, qualify) {
    var h = '<div class="gtable"><h4>' + esc(g.name) + '</h4><table><thead><tr><th class="pos" scope="col">#</th><th class="chgc" scope="col"><span class="vh">Change</span></th>' +
      '<th class="tn" scope="col">Team</th><th scope="col"><abbr title="Matches won–lost">Match</abbr></th><th scope="col"><abbr title="Maps won–lost">Maps</abbr></th><th scope="col"><abbr title="Map difference">MD</abbr></th></tr></thead><tbody>';
    g.standings.forEach(function (r, i) {
      var t = team(r.team), zone = qualify ? (i < qualify ? "in" : "out") : "", lock = r.clinch === "Q" ? "Locked into the " + NEXT + "s" : r.clinch === "E" ? "Knocked out" : "";
      h += '<tr class="' + zone + (B.isFollowed(r.team) ? " followed" : "") + '">' +
        '<td class="pos"><span class="rank" title="' + (zone === "in" ? cap(NEXT) + " place" : zone === "out" ? "Outside the " + NEXT + " places" : "") + '">' + (i + 1) +
        (zone ? '<span class="zmark" aria-hidden="true">' + (zone === "in" ? "✓" : "✗") + "</span>" : "") + "</span>" +
        (zone ? '<span class="vh">' + (zone === "in" ? ", " + NEXT + " place" : ", outside the " + NEXT + " places") + "</span>" : "") +
        (r.coinFlip ? '<span class="coin" title="Placed by coin flip" aria-label="placed by coin flip">*</span>' : "") + "</td>" +
        '<td class="chgc">' + (qualify ? change(r, i) : '<span class="chg same" aria-label="No change">–</span>') + "</td>" +
        '<td class="tn"><div class="tcell">' + (B.isFollowed(r.team) ? '<span class="star-follow" aria-label="Your team"></span>' : "") + '<span class="tm">' + B.mark(r.team, "glogo") + "</span>" +
        B.teamLink(r.team, '<span class="full">' + esc(t.name) + '</span><span class="code" aria-hidden="true">' + esc(t.code || t.id) + "</span>") +
        (r.clinch ? ' <span class="lock ' + (r.clinch === "Q" ? "q" : "e") + '" title="' + lock + '" aria-label="' + lock + '">' + r.clinch + "</span>" : "") + "</div></td>" +
        '<td class="mw">' + r.wins + "–" + r.losses + "</td><td>" + r.mapsWon + "–" + r.mapsLost + "</td><td>" + (r.diff > 0 ? "+" : r.diff < 0 ? "−" : "") + Math.abs(r.diff) + "</td></tr>";
    });
    return h + "</tbody></table></div>";
  }
  function bteam(m, side) {
    var id = side === 1 ? m.team1 : m.team2, from = side === 1 ? m.from1 : m.from2;
    var w = m.result ? (side === 1 ? m.result.wins1 : m.result.wins2) : null, win = won(m, side), lost = m.result && !win;
    if (!id) return '<div class="bteam tbd"><span class="bn">' + esc(from || "TBD") + "</span></div>";
    return '<div class="bteam' + (win ? " won" : lost ? " lost" : "") + (B.isFollowed(id) ? " followed" : "") + '"><span class="bn">' + B.teamLink(id, B.label(team(id).name)) + "</span>" + (w !== null ? '<span class="bw">' + w + "</span>" : "") + "</div>";
  }
  function bmatch(m) {
    return '<div class="bmatch"><div class="bwhen">' + esc(stageText(m.stage)) + " · " + esc(dayText(m.date)) + ", " + esc(timeText(m.date, m.hour)) + (window.ArchivePage && m.result ? midCell(m, Date.now()) : "") + "</div>" + bteam(m, 1) + bteam(m, 2) + "</div>";
  }
  // A group's own results, in the same card as Results by day: a band per day and start time, with a Show/Hide toggle.
  function groupResults(c, r, g) {
    var k = c.id + "|" + r.code + "|" + g.name, hide = !!hiddenDays()[k], now = NOW || Date.now();
    var ms = c.matches.filter(function (m) { return m.region === r.code && m.stage === g.name; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.hour - b.hour; });
    var played = ms.filter(function (m) { return m.result; }).length, slots = [];
    ms.forEach(function (m) { var s = m.date + "|" + m.hour; if (slots.indexOf(s) < 0) slots.push(s); });
    var body = hide ? "" : '<div class="mbody">' + slots.map(function (s) {
      var d = s.split("|")[0], hr = +s.split("|")[1];
      return '<div class="slot">' + esc(dayText(d)) + " · " + esc(timeText(d, hr)) + "</div>" +
        ms.filter(function (m) { return m.date === d && m.hour === hr; }).map(function (m) { return '<div class="match' + (isMine(m) ? " mine" : "") + '">' + side(m, 1) + midCell(m, now) + side(m, 2) + "</div>"; }).join("");
    }).join("") + "</div>";
    return '<section class="mday gres' + (hide ? " off" : "") + '" aria-label="' + esc(regionName(c, r.code) + " " + g.name) + ' results"><header><span><b>Results</b><span class="date">' + played + " of " + ms.length + " played</span></span>" +
      '<button type="button" class="hide" data-day="' + esc(k) + '" aria-expanded="' + String(!hide) + '">' + (hide ? "Show" : "Hide") + "</button></header>" + body + "</section>";
  }
  function standings(c, r) {
    return '<section class="region" id="standings-' + esc(r.code) + '" aria-labelledby="sh-' + esc(r.code) + '"><h3 id="sh-' + esc(r.code) + '">' + esc(r.name) + "</h3>" +
      '<div class="groups">' + r.groups.map(function (g) { return '<div class="gcol">' + groupTable(g, g.standings.some(function (x) { return x.played > 0; }) ? 2 : 0) + groupResults(c, r, g) + "</div>"; }).join("") + "</div></section>";
  }
  function playoffs(c, r) {
    var ms = c.matches.filter(function (m) { return m.region === r.code; });
    if (c.format === "olympics") {
      var col = function (title, re) { return '<div class="bcol"><h4>' + title + '</h4><div class="bstack">' + ms.filter(function (m) { return re.test(m.stage); }).map(bmatch).join("") + "</div></div>"; };
      return '<section class="region" id="playoffs-' + esc(r.code) + '" aria-label="Knockouts"><div class="bcols oly">' + col("Quarterfinals", /^Quarter/) + col("Semifinals", /^Semi/) + col("Medal matches", /medal match$/) + "</div></section>";
    }
    var semis = ms.filter(function (m) { return m.stage.indexOf("Semi") === 0; }), fin = ms.filter(function (m) { return m.stage === "Final"; });
    return '<section class="region" id="playoffs-' + esc(r.code) + '" aria-labelledby="ph-' + esc(r.code) + '"><h3 id="ph-' + esc(r.code) + '">' + esc(r.name) + "</h3>" +
      '<div class="bcols"><div class="bcol"><h4>Semifinals</h4><div class="bstack">' + semis.map(bmatch).join("") + '</div></div><div class="bcol"><h4>Grand final</h4><div class="bstack">' + fin.map(bmatch).join("") + "</div></div></div></section>";
  }

  function draw() {
    if (!data) return;
    var comps = data.competitions || [];
    if (!comps.some(function (c) { return c.id === tab; }) && comps.length) tab = comps[0].id;
    var c = comps.filter(function (x) { return x.id === tab; })[0];
    use(c);
    NEXT = c && c.format === "olympics" ? "quarterfinal" : "semifinal";
    var h = '<h2>Schedule</h2><div class="tabs" role="group" aria-label="Competition">' + comps.map(function (x) {
      return '<button type="button" data-tab="' + esc(x.id) + '" aria-pressed="' + (x.id === tab) + '">' + esc(x.name) + "</button>";
    }).join("") + "</div>";
    if (!c || !c.matches || !c.matches.length) h += '<p class="muted">Nothing is scheduled for ' + esc(c ? c.name : "this competition") + " yet.</p>";
    else {
      h += '<p class="muted">' + (c.about ? esc(c.about.replace(/Grand Final/g, "Grand final")) : "") + "</p>" + grid(c) +
        dayCards(c) +
        '<h2 id="standings">Standings</h2>' +
        c.regions.map(function (r) { return standings(c, r); }).join("") +
        '<h2 id="playoffs">Playoffs</h2>' + c.regions.map(function (r) { return playoffs(c, r); }).join("");
    }
    // Only under a schedule: an empty tab has no times, standings or ties to explain.
    if (c && c.matches && c.matches.length) h += '<p class="note">' + esc(window.Times.note) +
      " Team 1 is on the left: the higher seed, or the home team in the groups. The top two in each group (green, ✓) reach the " + NEXT + "s; the bottom two (red, ✗) go out. Q = " + NEXT + " place locked in, E = knocked out. Arrows show the change since the previous match day. Ties: match wins, then map difference, then head-to-head, then a coin flip (*).</p>";
    var old = view.querySelector(".gridwrap"), at = old && old.dataset.tab === tab ? old.scrollLeft : null;
    view.innerHTML = h;
    // When the grid is wider than the screen (a tablet), open it on today; after that it stays where the viewer scrolled it.
    var g = view.querySelector(".gridwrap");
    if (g) { g.dataset.tab = tab; if (at !== null) g.scrollLeft = at; else showToday(g); }
  }
  function showToday(g) {
    var th = g.querySelector("th.day.today"), first = g.querySelector("th.l");
    if (th) g.scrollLeft = th.offsetLeft + th.offsetWidth / 2 - (g.clientWidth + first.offsetWidth) / 2;
  }

  function showDay(d) {
    pick[tab] = d; draw();
  }
  // The Archive page (archive.js) shows a finished competition with the same tables, cards and brackets.
  if (window.ArchivePage) {
    window.ArchivePage.parts = { use: use, groupTable: groupTable, groupResults: groupResults, bmatch: bmatch, hiddenDays: hiddenDays, setHidden: setHidden };
    return;
  }
  view.addEventListener("change", function (ev) {
    if (ev.target && ev.target.id === "daysel") { showDay(ev.target.value); var s = document.getElementById("daysel"); if (s) s.focus(); }
  });
  view.addEventListener("click", function (ev) {
    var st = ev.target.closest && ev.target.closest("button.step[data-step]");
    if (st) {
      var sel = document.getElementById("daysel"), j = sel.selectedIndex + +st.getAttribute("data-step");
      if (j >= 0 && j < sel.options.length) { showDay(sel.options[j].value); var nb = view.querySelector('button.step[data-step="' + st.getAttribute("data-step") + '"]'); if (nb && !nb.disabled) nb.focus(); else { var s2 = document.getElementById("daysel"); if (s2) s2.focus(); } }
      return;
    }
    var b = ev.target.closest && ev.target.closest("button[data-tab]");
    if (b) { tab = b.dataset.tab; draw(); return; }
    var hb = ev.target.closest && ev.target.closest("button.hide[data-day]");
    if (hb) { var k = hb.getAttribute("data-day"); setHidden(k, !hiddenDays()[k]); draw(); var nb = view.querySelector('button.hide[data-day="' + k + '"]'); if (nb) nb.focus(); }
  });
  window.addEventListener("prefs", draw);
  fetch("data/schedule.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("schedule"); return r.json(); })
    .then(function (d) { data = d; return B.ready; }).then(draw)
    .catch(function () { view.innerHTML = '<h2>Schedule</h2><p class="muted">The schedule is not published yet.</p>'; });
})();
