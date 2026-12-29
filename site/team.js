// Team profiles (commissioner, 2026-12-28): team.html#CODE shows one team: its name bar, record, trophies, team stats, best
// chemistry pairs, every competition it played (where it finished and each match), head to head, and a player timeline.
// team.html with no team shows the list of every team. Data: teams.json (src/teampages.ts, written at deploy), chemistry.json
// and trophies.json. Official matches only. Any element with data-p="<player name>" opens the player pop-up (player.js).
document.addEventListener("DOMContentLoaded", function () {
  "use strict";
  var box = document.getElementById("team"), B = window.Brand;
  var ROLE = { Damage: "⚔️", Tank: "🛡️", Support: "💉" };
  var MODE = { Control: "🎯", Escort: "🚚", Hybrid: "🔀", Assault: "🚩", Push: "🤖", Flashpoint: "⚡" };
  var data = null, chem = { ids: {}, names: {}, pairs: [] }, trophies = { teams: {} }, statsFor = "";

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function get(u, dflt) { return fetch(u + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }).catch(function () { return dflt; }); }
  function day(ms) { return window.Times ? window.Times.day(ms) : new Date(ms).toDateString(); }
  function pct(w, l) { return w + l ? Math.round((100 * w) / (w + l)) + "%" : "–"; }
  function num(v) { return v >= 1000 ? Math.round(v).toLocaleString("en-US") : (Math.round(v * 10) / 10).toFixed(1); }
  function rec(m) { return m[0] + "–" + m[1]; }
  function maps(m) { return m[0] + "–" + m[1] + (m[2] ? "–" + m[2] : ""); }
  function ord(n) { return n + (n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"); }

  function profile(id) { return data.teams.filter(function (t) { return t.id === id; })[0]; }
  function nameOf(id) { var t = B.byId(id); return t ? t.name : data.names[id] ? data.names[id].name : id; }
  /** A team's logo (today's, or the Archive's copy for a team that folded), else its emoji. */
  function mark(id, cls) {
    var t = B.byId(id);
    if (t) return B.mark(id, cls);
    var n = data.names[id];
    return n && n.archive ? '<img class="tlogo' + (cls ? " " + cls : "") + '" src="archive/' + esc(n.archive) + "/logos/" + encodeURIComponent(id) + '.png" alt="" aria-hidden="true">' : "";
  }
  /** A link to a team's profile: logo, then the name (the code in colorblind mode, as everywhere else). */
  function teamLink(id, short) {
    var has = !!profile(id), body = mark(id) + " " + (B.colorblind() ? '<span class="abbr">' + esc(id) + "</span> " : "") + '<span class="' + (short ? "tn-long" : "") + '">' + esc(nameOf(id)) + "</span>" + (short ? '<span class="tn-short">' + esc(id) + "</span>" : "");
    return has ? '<a class="tlink" href="team.html#' + encodeURIComponent(id) + '">' + body + "</a>" : "<span>" + body + "</span>";
  }
  function cardStyle(t) {
    if (B.byId(t.id)) return B.cardStyle(t.id);
    if (!t.primary) return "";
    if (B.colorblind()) return "background:var(--panel);color:var(--ink);box-shadow:inset 6px 0 0 " + t.primary + ",inset 12px 0 0 " + (t.secondary || t.primary) + ";padding-left:20px;";
    var sec = t.secondary || t.primary;
    return "background:linear-gradient(90deg," + t.primary + " 0," + t.primary + " 88%," + sec + " 88%," + sec + " 100%);color:" + B.textOn(t.primary) + ";";
  }
  /** A trophy pill in the winning team's primary colour, also for a team that is only in the Archive now. */
  function pill(id) { var p = profile(id); return B.byId(id) ? B.pillStyle(id) : p && p.primary ? "background:" + p.primary + ";color:" + B.textOn(p.primary) + ";" : ""; }
  function league(t) { return t.competition === "OWL" ? "Overwatch League" : t.competition === "Olympics" ? "National team" : "Contenders · " + B.region(t.region || ""); }

  // ---- The list of teams (team.html with no team) -------------------------------------------------------------------------
  function list() {
    document.title = "Teams · InterDimensional Association of Historic Overwatch - Δ Delta Dimension Δ";
    var groups = [["Overwatch League", function (t) { return t.active && t.competition === "OWL"; }]];
    B.REGIONS.forEach(function (r) { groups.push(["Contenders · " + B.region(r), function (t) { return t.active && t.competition === "Contenders" && t.region === r; }]); });
    groups.push(["Inactive teams", function (t) { return !t.active; }]);
    box.innerHTML = "<h2>Teams</h2><p class=\"muted\">Pick a team for its records, results and player timeline.</p>" + groups.map(function (g) {
      // OWL franchises in the Teams tab's order (the order they were awarded, as on Team Rosters); the rest A to Z.
      var ts = data.teams.filter(g[1]);
      if (g[0] !== "Overwatch League") ts.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }); });
      return ts.length ? "<h3>" + esc(g[0]) + '</h3><ul class="tlist">' + ts.map(function (t) {
        return '<li><a class="jbtn" href="team.html#' + encodeURIComponent(t.id) + '"><span class="jlogo" style="background:' + (B.logoBg(t.id) || "#ffffff") + '">' + mark(t.id) + "</span>" + esc(t.name) + "</a></li>";
      }).join("") + "</ul>" : "";
    }).join("");
  }

  // ---- One team -----------------------------------------------------------------------------------------------------------
  function head(t) {
    var sub = [esc(league(t))];
    if (t.competition !== "OWL" && t.active) sub.push("Manager: " + esc(t.manager || "NPC"));
    if (t.partner) sub.push("Operating partner: " + esc(t.partner));
    if (t.formerly.length) sub.push("Formerly " + t.formerly.map(esc).join(", "));
    if (!t.active) sub.push("Inactive");
    return '<h2 class="rhead thead" style="' + cardStyle(t) + '">' + (B.isFollowed(t.id) ? '<span class="star-follow" aria-label="Your team"></span>' : "") +
      '<span class="lcell" style="background:' + (B.logoBg(t.id) || "#ffffff") + '">' + mark(t.id) + '</span><span class="tinfo"><span class="tname">' + esc(t.name) + '</span> <span class="tcode">' + esc(t.id) + '</span><span class="mgr">' + sub.join(" · ") + "</span></span></h2>";
  }
  function summary(t) {
    var tr = (trophies.teams[t.id] || []), titles = t.comps.filter(function (c) { return c.finish === "Champions"; }).length;
    var tiles = [["Matches", rec(t.rec.m), t.rec.m[0] + t.rec.m[1] ? pct(t.rec.m[0], t.rec.m[1]) + " won" : "no matches yet"], ["Maps", maps(t.rec.maps), "won–lost" + (t.rec.maps[2] ? "–drawn" : "")],
      ["Competitions", String(t.comps.filter(function (c) { return c.matches.length; }).length), titles ? titles + (titles === 1 ? " title" : " titles") : "no titles yet"]];
    return '<div class="tiles">' + tiles.map(function (x) { return '<div class="tile"><span class="tl">' + x[0] + '</span><span class="tv">' + x[1] + '</span><span class="ts">' + x[2] + "</span></div>"; }).join("") + "</div>" +
      (tr.length ? '<div class="trow"><span class="plabel">Trophies</span><ul class="trophies">' + tr.map(function (x) { return '<li><span class="tpill" style="' + pill(x.team) + '"><span aria-hidden="true">🏆</span> ' + esc(x.title) + "</span></li>"; }).join("") + "</ul></div>" : "");
  }
  function stats(t) {
    if (!t.stats.length) return "";
    var s = t.stats.filter(function (x) { return x.name === statsFor; })[0] || t.stats[t.stats.length - 1];
    var pills = t.stats.length > 1 ? '<div class="tabs" role="group" aria-label="Stats for">' + t.stats.map(function (x) { return '<button type="button" data-stats="' + esc(x.name) + '" aria-pressed="' + (x === s) + '">' + esc(x.name === "All" ? "All competitions" : x.name) + "</button>"; }).join("") + "</div>" : "";
    var per = ["Elims", "Assists", "Deaths", "Damage", "Healing", "Mitigated"];
    return '<section class="tsec"><h3>Team stats</h3>' + pills + '<p class="muted small">' + s.maps + " maps, " + s.minutes + " minutes played" + (t.stats.length > 1 ? "" : " in " + esc(s.name)) + ". Team totals per 10 minutes.</p>" +
      '<div class="tiles small">' + per.map(function (p, i) { return '<div class="tile"><span class="tl">' + p + '</span><span class="tv">' + num(s.per10[i]) + "</span></div>"; }).join("") + "</div>" +
      '<h4>Maps by mode</h4><div class="tw narrow" tabindex="0" role="region" aria-label="Maps by mode"><table class="ttab"><thead><tr><th scope="col" class="l">Mode</th><th scope="col">Won</th><th scope="col">Lost</th><th scope="col">Drawn</th><th scope="col">Win %</th></tr></thead><tbody>' +
      s.modes.map(function (m) { return '<tr><td class="l"><span aria-hidden="true">' + (MODE[m[0]] || "") + "</span> " + esc(m[0]) + "</td><td>" + m[1] + "</td><td>" + m[2] + "</td><td>" + m[3] + "</td><td>" + pct(m[1], m[2] + m[3]) + "</td></tr>"; }).join("") + "</tbody></table></div></section>";
  }
  /** Player ratings (commissioner, 2026-12-28): every player in the team's latest competition, grouped by role, best first. */
  function ratings(t) {
    var R = t.ratings;
    if (!R || !R.rows.length) return "";
    var role = "", body = R.rows.map(function (r) {
      var grp = r.role !== role ? '<tr class="rgrp"><th scope="rowgroup" colspan="7" class="l"><span aria-hidden="true">' + (ROLE[r.role] || "") + "</span> " + esc(r.role) + "</th></tr>" : "";
      role = r.role;
      var none = '<span aria-hidden="true">–</span><span class="vh">No maps yet</span>';
      return grp + '<tr><th scope="row" class="l"><span aria-hidden="true">' + esc(r.flag) + '</span> <button type="button" class="plink" data-p="' + esc(r.name) + '" aria-haspopup="dialog">' + esc(r.name) + "</button></th>" +
        '<td class="rt">' + (r.rating === null ? none : r.rating.toFixed(2)) + "</td><td>" + r.maps + "</td>" +
        r.per10.map(function (v) { return "<td>" + (r.maps ? num(v) : none) + "</td>"; }).join("") + "</tr>";
    }).join("");
    return '<section class="tsec"><h3>Player ratings</h3><p class="muted small">' + esc(R.comp) + (R.current ? "" : ", the team’s latest competition") + ". Average map rating (1.00 is an average map for the role) and stats per 10 minutes.</p>" +
      '<div class="tw" tabindex="0" role="region" aria-label="Player ratings"><table class="ttab prt"><thead><tr><th scope="col" class="l">Player</th><th scope="col">Rating</th><th scope="col">Maps</th><th scope="col"><abbr title="Eliminations per 10 minutes">Elims</abbr></th><th scope="col"><abbr title="Deaths per 10 minutes">Deaths</abbr></th><th scope="col"><abbr title="Damage per 10 minutes">Damage</abbr></th><th scope="col"><abbr title="Healing per 10 minutes">Healing</abbr></th></tr></thead><tbody>' +
      body + "</tbody></table></div></section>";
  }
  function chemistry(t) {
    var here = t.timeline.rows.filter(function (r) { return r.now === "here" && r.id; }).map(function (r) { return r.id; });
    if (here.length < 2) { // a team with no roster today: the players of its last competition
      var last = t.timeline.cols.length - 1;
      while (last >= 0 && !t.timeline.rows.some(function (r) { return r.maps[last]; })) last--;
      here = last < 0 ? [] : t.timeline.rows.filter(function (r) { return r.maps[last] && r.id; }).map(function (r) { return r.id; });
    }
    var pairs = chem.pairs.filter(function (x) { return here.indexOf(x[0]) >= 0 && here.indexOf(x[1]) >= 0; }).sort(function (a, b) { return b[2] - a[2]; }).slice(0, 3);
    if (!pairs.length) return "";
    function pn(id) { var n = esc(chem.names[id] || id); return '<button type="button" class="plink" data-p="' + n + '" aria-haspopup="dialog">' + n + "</button>"; }
    return '<section class="tsec"><h3>Best chemistry pairs</h3><ol class="pairs">' + pairs.map(function (x) {
      return '<li><span class="cv">' + Math.round(x[2]) + "</span> " + pn(x[0]) + " and " + pn(x[1]) + ' <span class="muted small">' + x[3] + (x[3] === 1 ? " match" : " matches") + " together, " + x[4] + "–" + x[5] + "</span></li>";
    }).join("") + '</ol><p class="muted small">Chemistry runs from 0 to 100 and grows with every match played together, most when they win.</p></section>';
  }
  function finish(c) {
    if (c.finish === "Champions") return '<span class="fin gold"><span aria-hidden="true">🏆</span> Champions</span>';
    if (c.finish === "Grand final") return '<span class="fin silver">Lost in the Grand final</span>';
    if (c.finish === "Semifinal") return '<span class="fin">Lost in the semifinal</span>';
    if (c.finish === "Group stage") return '<span class="fin">Out in the group stage</span>';
    return c.matches.length || c.place ? '<span class="fin live">In progress</span>' : '<span class="fin live">Not started</span>';
  }
  function matchRow(m) {
    var cam = '<a class="cam" href="live.html?match=' + encodeURIComponent(m.id) + (m.archive ? "&amp;archive=" + encodeURIComponent(m.archive) : "") + '" title="Final result and stats" aria-label="Final result and stats">🎥</a>';
    var mp = m.maps.map(function (x) {
      return '<li class="mchip ' + (x[4] > 0 ? "w" : x[4] < 0 ? "l" : "d") + '" title="' + esc(x[0] + ": " + x[1]) + '"><span aria-hidden="true">' + (MODE[x[0]] || "") + '</span><span class="mn">' + esc(x[1]) + "</span> " + x[2] + "–" + x[3] + '<span class="vh"> ' + (x[4] > 0 ? "won" : x[4] < 0 ? "lost" : "drawn") + "</span></li>";
    }).join("");
    return '<li class="mrow"><span class="mwhen">' + esc(day(m.start)) + '<span class="muted"> · ' + esc(m.stage) + '</span></span><span class="mres ' + (m.w ? "w" : "l") + '"><abbr title="' + (m.w ? "Won" : "Lost") + '">' + (m.w ? "W" : "L") + "</abbr> " + m.s[0] + "–" + m.s[1] + '</span><span class="mopp">vs ' + teamLink(m.opp, true) + "</span>" + cam + '<ul class="mmaps">' + mp + "</ul></li>";
  }
  function comps(t) {
    var cs = t.comps.slice().reverse();
    if (!cs.length) return '<section class="tsec"><h3>Competitions</h3><p class="muted">No official matches yet.</p></section>';
    return '<section class="tsec"><h3>Competitions</h3>' + cs.map(function (c) {
      var played = c.groupRec[0] + c.groupRec[1];
      var where = c.group ? esc(c.region) + " · " + esc(c.group) + (played ? ", " + ord(c.place) + " of " + c.of + " · " + c.groupRec[0] + "–" + c.groupRec[1] + ", maps " + c.groupRec[2] + "–" + c.groupRec[3] : "") : "";
      var link = c.archive ? ' <a class="small" href="archive.html?season=' + encodeURIComponent(c.archive) + '">Archive</a>' : ' <a class="small" href="schedule.html">Schedule</a>';
      return '<article class="ccard"><header><h4>' + esc(c.name) + "</h4>" + finish(c) + "</header>" + (where ? '<p class="muted small">Group stage: ' + where + link + "</p>" : "") +
        (c.matches.length ? '<ol class="mlist">' + c.matches.map(matchRow).join("") + "</ol>" : '<p class="muted small">No matches played yet.</p>') + "</article>";
    }).join("") + "</section>";
  }
  function h2h(t) {
    if (!t.h2h.length) return "";
    return '<section class="tsec"><h3>Head to head</h3><div class="tw" tabindex="0" role="region" aria-label="Head to head"><table class="ttab"><thead><tr><th scope="col" class="l">Team</th><th scope="col">Matches</th><th scope="col">Maps</th><th scope="col">Win %</th></tr></thead><tbody>' +
      t.h2h.map(function (h) { return '<tr><td class="l">' + teamLink(h.opp, true) + "</td><td>" + rec(h.m) + "</td><td>" + maps(h.maps) + "</td><td>" + pct(h.m[0], h.m[1]) + "</td></tr>"; }).join("") +
      '</tbody></table></div><p class="muted small">Maps are won–lost, then drawn when there were any.</p></section>';
  }
  function timeline(t) {
    var tl = t.timeline;
    if (!tl.rows.length) return '<section class="tsec"><h3>Player timeline</h3><p class="muted">No players yet.</p></section>';
    var cols = tl.cols.map(function (c, i) { var p = t.comps[i]; return { name: c, live: !p.finish }; });
    var fill = t.primary || "var(--accent)", ink = t.primary ? B.textOn(t.primary) : "var(--accent-ink)";
    function now(r) {
      if (r.now === "here") return '<span class="now here">On the roster</span>';
      if (r.now === "fa") return '<span class="now">No team</span>';
      if (r.now) return '<span class="now"><span aria-hidden="true">→</span><span class="vh">Now with</span> ' + teamLink(r.now, true) + "</span>";
      return '<span class="now muted">–</span>';
    }
    var head = '<tr><th scope="col" class="l first">Player</th>' + cols.map(function (c) { return '<th scope="col">' + esc(c.name.replace(/^Contenders /, "")) + "</th>"; }).join("") + '<th scope="col" class="l">Now</th></tr>';
    var body = tl.rows.map(function (r) {
      var cells = r.maps.map(function (n, i) {
        var on = n > 0, roster = !on && cols[i].live && r.now === "here";
        // The bar joins the cells either side when the player was on the team in both.
        var prev = i > 0 && (r.maps[i - 1] > 0), next = i < r.maps.length - 1 && (r.maps[i + 1] > 0 || (cols[i + 1].live && r.now === "here"));
        return "<td>" + (on ? '<span class="bar' + (prev ? " jl" : "") + (next ? " jr" : "") + '" style="background:' + fill + ";color:" + ink + '">' + n + (n === 1 ? " map" : " maps") + "</span>"
          : roster ? '<span class="bar ros' + (prev ? " jl" : "") + '" style="border-color:' + fill + '">On roster</span>' : '<span class="vh">Did not play</span>') + "</td>";
      }).join("");
      return '<tr class="' + (r.now === "here" ? "cur" : "past") + '"><th scope="row" class="l first"><span aria-hidden="true">' + (ROLE[r.role] || "") + " " + esc(r.flag) + '</span><span class="vh">' + esc(r.role) + "</span> " +
        '<button type="button" class="plink" data-p="' + esc(r.name) + '" aria-haspopup="dialog">' + esc(r.name) + "</button></th>" + cells + '<td class="l">' + now(r) + "</td></tr>";
    }).join("");
    return '<section class="tsec"><h3>Player timeline</h3><p class="muted small">Maps each player played for ' + esc(t.name) + " in each competition, and where they are now.</p>" +
      '<div class="tw" tabindex="0" role="region" aria-label="Player timeline"><table class="ttab tline"><thead>' + head + "</thead><tbody>" + body + "</tbody></table></div></section>";
  }

  function draw() {
    var id = decodeURIComponent(location.hash.slice(1)), t = id ? profile(id) || profile((B.byId(id) || {}).id) : null;
    if (!t) { list(); if (id) box.insertAdjacentHTML("afterbegin", '<p class="error">There is no team called “' + esc(id) + "”.</p>"); return; }
    document.title = t.name + " · InterDimensional Association of Historic Overwatch - Δ Delta Dimension Δ";
    box.innerHTML = '<p class="back"><a href="team.html">← All teams</a></p>' + head(t) + summary(t) + ratings(t) + stats(t) + chemistry(t) + comps(t) + h2h(t) + timeline(t);
  }
  box.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-stats]");
    if (!b) return;
    statsFor = b.getAttribute("data-stats"); draw();
    var again = box.querySelector('button[data-stats="' + CSS.escape(statsFor) + '"]'); if (again) again.focus();
  });
  window.addEventListener("hashchange", function () { statsFor = ""; draw(); window.scrollTo(0, 0); });
  window.addEventListener("prefs", function () { if (data) draw(); });
  window.addEventListener("logos", function () { if (data) draw(); });

  Promise.all([get("teams.json", null), get("chemistry.json", chem), get("trophies.json", trophies), B.ready]).then(function (r) {
    if (!r[0]) { box.innerHTML = '<p class="muted">Team profiles are not published yet.</p>'; return; }
    data = r[0]; chem = r[1] || chem; trophies = r[2] || trophies;
    draw();
  });
});
