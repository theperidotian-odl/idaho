// The Team Rosters page: the teams with a manager first, then one section per competition (Overwatch League, Contenders with
// a tab per region, National Teams by Olympics group). One card per team in the team's colours, listing each player's role, name and nation. A managed
// team is shown twice, at the top and in its region's tab (commissioner 2026-12-23). The followed team is outlined and first.
(function () {
  "use strict";
  // Three league tabs (commissioner 2026-12-26). Only the first 12 OWL rows of the Teams tab are shown (the league has 12
  // franchises), in the tab's order, each with its operating partner. National Teams shows the four Olympics groups down one
  // page, A to Z within a group; a managed nation says so on its card only (commissioner 2027-01-01).
  // Managed teams sit at the top of the Contenders tab.
  var SECTIONS = [
    { id: "owl", comp: "OWL", title: "Overwatch League", key: "club", limit: 12, sheetOrder: true, partner: true },
    { id: "contenders", comp: "Contenders", title: "Contenders", key: "club", byRegion: true, managed: true },
    { id: "national", comp: "Olympics", title: "National Teams", key: "olympics", byGroup: true }
  ];
  var REGIONS = window.Brand.REGIONS;
  var ROLE_ORDER = { Damage: 0, Tank: 1, Support: 2 };
  var teams = [], players = [], roleEmoji = {}, lineups = {}, trophies = {}, signed = {}, invites = {}, scrimLog = {}, groups = [];
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-"); }

  // Age and OWL eligibility (18 or older) on the current sim date (commissioner, 2026-12-10). Birthdays are public.
  function simToday() { var s = window.SimClock ? window.SimClock.at(Date.now()) : null; return s === null ? null : new Date(s); }
  /** Age and the OWL mark: ✅ when 18 or older, otherwise a red count of days until 18 (the date is in the tooltip and read out). */
  function ageCells(p) {
    var now = simToday(), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.birthday || "");
    if (!now || !m) return '<span class="age"></span><span class="owl"></span><span class="elig"></span>';
    var by = +m[1], bm = +m[2] - 1, bd = +m[3];
    var age = now.getUTCFullYear() - by - ((now.getUTCMonth() < bm || (now.getUTCMonth() === bm && now.getUTCDate() < bd)) ? 1 : 0);
    var at18 = Date.UTC(by + 18, bm, bd), elig;
    if (age >= 18) elig = '<span class="elig yes" title="OWL eligible"><span aria-hidden="true">✅</span><span class="vh">OWL eligible</span></span>';
    else {
      var days = Math.ceil((at18 - now.getTime()) / 86400000);
      var when = "OWL eligible in " + days + (days === 1 ? " day" : " days") + " (" + new Date(at18).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }) + ")";
      elig = '<span class="elig no" title="' + esc(when) + '"><span aria-hidden="true">' + days + '</span><span class="vh">' + esc(when) + "</span></span>";
    }
    return '<span class="age" title="Age ' + age + '"><span class="vh">Age </span>' + age + "</span>" +
      '<span class="owl" aria-hidden="true" title="Overwatch League">🦉</span>' + elig;
  }
  /** Who runs the team, from the Teams tab's Manager column. "NPC" means nobody manages it, as on the Blalorant site. OWL teams
   *  never have a manager, so their header leaves the line out. */
  function managerLine(t) { return t.competition === "OWL" ? "" : '<span class="mgr">Manager: ' + esc(t.manager || "NPC") + (t.manager ? starsOf(t.manager) : "") + "</span>"; }
  /** The manager's stars for players signed to OWL from their teams (src/signings.ts, commissioner 2026-12-27): 💫 each, three
   *  make a ⭐, then 🌟, 🌠 and 🌌. They follow the manager, not the team. */
  function starsOf(m) {
    var x = signed[m];
    if (!x || !x.n) return "";
    var words = x.n + (x.n === 1 ? " player" : " players") + " signed to the Overwatch League";
    return ' <span class="mstars" title="' + esc(words) + '"><span aria-hidden="true">' + esc(x.stars) + '</span><span class="vh">' + esc(words) + "</span></span>";
  }
  /** An OWL franchise's operating partner (Teams tab "Operating partner" + "Partner logo"), with a square kept for its logo. */
  function partnerRow(t) {
    var u = t.partnerLogo ? window.Brand.logoUrl(t.partnerLogo) : "";
    return '<div class="partner"><span class="plogo' + (u ? "" : " none") + '">' + (u ? '<img src="' + esc(u) + '" alt="" aria-hidden="true">' : "") + "</span>" +
      '<span class="ptext"><span class="plabel">Operating partner</span><span class="pval' + (t.partner ? "" : " muted") + '">' + esc(t.partner || "To be announced") + "</span></span></div>";
  }
  /** On national cards, the logo of the player's club team right after their name, linking to its profile
   *  (commissioner 2027-01-01). 🆓 for a free agent; nothing for a club with no logo. */
  function orgLogo(p) {
    if (!p.club) return '<span class="orgfa" title="Free agent"><span aria-hidden="true">🆓</span><span class="vh">, free agent</span></span>';
    var t = window.Brand.byName(p.club);
    if (!t || !window.Brand.hasLogo(t.id)) return "";
    return '<span class="orgl" title="' + esc(t.name) + '" style="background:' + (window.Brand.logoBg(t.id) || "#ffffff") + '">' +
      window.Brand.teamLink(t.id, window.Brand.mark(t.id) + '<span class="vh">, ' + esc(t.name) + "</span>") + "</span>";
  }
  /** `idPrefix` keeps the two copies of a managed team apart. */
  /** The team's Grand Final wins (src/trophies.ts), one 🏆 each; no row when there are none (commissioner 2026-12-26). */
  function trophyRow(t) {
    var list = trophies[t.id] || [];
    return list.length ? '<div class="trophies"><span class="plabel">Trophies</span><ul>' + list.map(function (x) {
      return '<li><span class="tpill" style="' + window.Brand.pillStyle(x.team) + '"><span aria-hidden="true">🏆</span> ' + esc(x.title) + "</span></li>";
    }).join("") + "</ul></div>" : "";
  }
  function card(t, key, idPrefix, withPartner, level) {
    var h = level || "h4";
    var f = window.Brand.isFollowed(t.id);
    var list = players.filter(function (p) { return p[key] === t.name; }).sort(function (a, b) {
      return (ROLE_ORDER[a.role] - ROLE_ORDER[b.role]) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
    var rows = list.length ? '<ul class="plist">' + list.map(function (p) {
      var tr = t.competition === "Contenders" && key === "club" ? trialsOf(p.name) : [];
      var trialMark = tr.length ? '<span class="vh">, trialing with ' + esc(tr.join(", ")) + "</span>" : "";
      // One line (commissioner 2026-12-27): role emoji, flag, name, age, 🦉, ✅ or red days until 18. Words stay as tooltips + for screen readers.
      return '<li' + (tr.length ? ' class="trialing" title="Trialing with ' + esc(tr.join(", ")) + '"' : "") + '><span class="role" title="' + esc(p.role) + '"><span aria-hidden="true">' + esc(roleEmoji[p.role] || "") + '</span><span class="vh">' + esc(p.role) + "</span></span>" +
        '<span class="flag" title="' + esc(p.nation) + '"><span aria-hidden="true">' + esc(p.flag) + '</span><span class="vh">' + esc(p.nation) + "</span></span>" +
        // Jersey numbers on club teams only: the Olympics never use them (commissioner, 2026-12-26).
        '<span class="pcell"><button type="button" class="pname plink" data-p="' + esc(p.name) + '" aria-haspopup="dialog">' + (key === "club" ? window.Brand.jn(t.id, p.name) : "") + esc(p.name) + "</button>" + (key === "olympics" ? orgLogo(p) : "") +
        // An auto-sub, filling in after an OWL signing (src/autosub.ts, commissioner 2026-12-27).
        trialMark + (p.sub && key === "club" ? '<span class="asub" title="Auto-sub"><span aria-hidden="true">Ⓢ</span><span class="vh">Auto-sub</span></span>' : "") + "</span>" +
        ageCells(p) + "</li>";
    }).join("") + "</ul>" : '<p class="muted empty">No players yet.</p>';
    return '<li class="rcard' + (f ? " followed-card" : "") + '" id="' + (idPrefix || "team-") + slug(t.id) + '">' +
      '<' + h + ' class="rhead" style="' + window.Brand.cardStyle(t.id) + '">' + (f ? '<span class="star-follow" aria-label="Your team"></span>' : "") +
      // The logo sits in its own white or black cell (commissioner 2026-12-16); no player count.
      (window.Brand.hasLogo(t.id) ? '<span class="lcell" style="background:' + (window.Brand.logoBg(t.id) || "#ffffff") + '">' + window.Brand.mark(t.id) + "</span>" +
        '<span class="tinfo">' + window.Brand.teamLink(t.id, '<span class="tname">' + esc(t.name) + "</span>") : '<span class="tinfo">' + window.Brand.teamLink(t.id, window.Brand.label(t.name))) + ' <span class="tcode">' + esc(t.id) + "</span>" + managerLine(t) + "</span></" + h + ">" + (withPartner ? partnerRow(t) : "") + trophyRow(t) + rows + (t.competition === "OWL" ? trialList(t) : "") +
      // National sides are exactly six, so there is no bench to show a map line-up for.
      (key === "olympics" ? "" : mapLineups(t)) + "</li>";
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
  /** Followed team first, then A to Z, or the Teams tab's order with `sheetOrder` (OWL: the order the franchises were awarded). */
  function ordered(list, sheetOrder) {
    return list.map(function (t, i) { return { t: t, i: i }; }).sort(function (a, b) {
      var fa = window.Brand.isFollowed(a.t.id) ? 0 : 1, fb = window.Brand.isFollowed(b.t.id) ? 0 : 1;
      return fa - fb || (sheetOrder ? a.i - b.i : a.t.name.localeCompare(b.t.name, undefined, { numeric: true }));
    }).map(function (x) { return x.t; });
  }
  /** A row of team buttons (logo + code) that jump to each card below, the followed team first (League Bible, 2026-12-24). */
  function jumpRow(list, idPrefix, sheetOrder) {
    return '<nav class="jump" aria-label="Jump to a team">' + ordered(list, sheetOrder).map(function (t) {
      var f = window.Brand.isFollowed(t.id);
      return '<button type="button" class="jbtn' + (f ? " mine" : "") + '" data-jump="' + (idPrefix || "team-") + slug(t.id) + '" title="' + esc(t.name) + '">' +
        (f ? '<span class="star-follow" aria-hidden="true"></span>' : "") +
        (window.Brand.hasLogo(t.id) ? '<span class="jlogo" style="background:' + (window.Brand.logoBg(t.id) || "#ffffff") + '">' + window.Brand.mark(t.id) + "</span>" : window.Brand.mark(t.id) + " ") +
        '<span class="jcode">' + esc(t.id) + '</span><span class="sr">' + esc(t.name) + "</span></button>";
    }).join("") + "</nav>";
  }
  function grid(list, key, idPrefix, s) {
    list = ordered(list, s && s.sheetOrder);
    return '<ul class="rgrid">' + list.map(function (t) { return card(t, key, idPrefix, s && s.partner); }).join("") + "</ul>";
  }
  // The region tab being shown: the one tapped (also kept in the address, so a link can open it: rosters.html#korea), else the
  // followed team's region, else the first.
  var picked = "", pickedRegion = "";
  function regionSlug(r) { return slug(window.Brand.region(r)); }
  function regionTabs(list, key) {
    var regions = REGIONS.concat(list.map(function (t) { return t.region || "Other"; })).filter(function (r, i, a) {
      return a.indexOf(r) === i && list.some(function (t) { return (t.region || "Other") === r; });
    });
    var mine = list.filter(function (t) { return window.Brand.isFollowed(t.id); })[0];
    var now = regions.filter(function (r) { return regionSlug(r) === pickedRegion; })[0] || (mine ? mine.region || "Other" : regions[0]);
    return '<div class="tabs" role="group" aria-label="Region">' + regions.map(function (r) {
      return '<button type="button" data-region="' + esc(regionSlug(r)) + '" aria-pressed="' + (r === now) + '">' + esc(window.Brand.region(r)) + "</button>";
    }).join("") + "</div>" + (function (here) { return jumpRow(here) + grid(here, key); })(list.filter(function (t) { return (t.region || "Other") === now; }));
  }
  /** Every managed team of a competition, in one grid, above that competition's region tabs. */
  function managedSection(s) {
    var list = teams.filter(function (t) { return t.competition === s.comp && t.manager; });
    return '<section class="managed" id="managed" aria-labelledby="managed-h"><h4 id="managed-h" class="subh">Managed teams <span class="muted">(' + list.length + (list.length === 1 ? " team" : " teams") + ")</span></h4>" +
      (list.length ? grid(list, s.key, "managed-") : '<p class="muted">No team has a manager yet.</p>') + "</section>";
  }
  function teamsOf(s) {
    var list = teams.filter(function (t) { return t.competition === s.comp; });
    return s.limit ? list.slice(0, s.limit) : list;
  }
  /** National teams under their Olympics group (from the schedule's group tables), A to Z in each. Until the groups are
   *  drawn, or for a team in none of them, one plain list. */
  function groupSections(list, key) {
    var left = list.slice();
    var blocks = groups.map(function (g) {
      var codes = g.standings.map(function (r) { return r.team; });
      var here = left.filter(function (t) { return codes.indexOf(t.id) >= 0; });
      left = left.filter(function (t) { return codes.indexOf(t.id) < 0; });
      return here.length ? { name: g.name, teams: here } : null;
    }).filter(Boolean);
    if (left.length) blocks.push({ name: blocks.length ? "Other teams" : "", teams: left });
    return jumpRow(list) + blocks.map(function (b) {
      var id = "group-" + slug(b.name || "all");
      return (b.name ? '<section class="ogroup" aria-labelledby="' + id + '"><h4 id="' + id + '" class="subh">' + esc(b.name) + "</h4>" : "<section>") +
        '<ul class="rgrid">' + ordered(b.teams).map(function (t) { return card(t, key, "", false, b.name ? "h5" : "h4"); }).join("") + "</ul></section>";
    }).join("");
  }
  /** The league tab being shown: the one tapped or named in the address (rosters.html#owl), else the followed team's league,
   *  else Contenders. A region in the address (rosters.html#korea) opens Contenders on that region. */
  function currentLeague() {
    var byId = SECTIONS.filter(function (s) { return s.id === picked; })[0];
    if (byId) return byId;
    if (REGIONS.some(function (r) { return regionSlug(r) === picked; })) return SECTIONS[1];
    var mine = SECTIONS.filter(function (s) { return teamsOf(s).some(function (t) { return window.Brand.isFollowed(t.id); }); })[0];
    return mine || SECTIONS[1];
  }
  function draw() {
    var s = currentLeague(), list = teamsOf(s), body;
    pickedRegion = s.byRegion && SECTIONS.every(function (x) { return x.id !== picked; }) ? picked : "";
    if (!list.length) body = '<p class="muted">No teams yet.</p>';
    else if (s.byRegion) body = regionTabs(list, s.key);
    else if (s.byGroup) body = groupSections(list, s.key);
    else body = jumpRow(list, "", s.sheetOrder) + grid(list, s.key, "", s);
    document.getElementById("rosters").innerHTML =
      '<div class="tabs league" role="group" aria-label="League">' + SECTIONS.map(function (x) {
        return '<button type="button" data-league="' + x.id + '" aria-pressed="' + (x === s) + '">' + esc(x.title) + "</button>";
      }).join("") + "</div>" +
      '<section class="comp" id="' + s.id + '" aria-labelledby="' + s.id + '-h"><h3 id="' + s.id + '-h">' + esc(s.title) +
      ' <span class="muted">(' + list.length + " teams)</span></h3>" + (s.managed ? managedSection(s) : "") + body + "</section>";
  }
  function pickFromAddress() { picked = location.hash.slice(1); }
  pickFromAddress();
  window.addEventListener("hashchange", function () { pickFromAddress(); if (teams.length) draw(); });
  document.getElementById("rosters").addEventListener("click", function (e) {
    var j = e.target.closest("button[data-jump]");
    if (j) {
      var card = document.getElementById(j.getAttribute("data-jump"));
      if (card) { card.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); card.setAttribute("tabindex", "-1"); card.focus({ preventScroll: true }); }
      return;
    }
    var b = e.target.closest("button[data-region], button[data-league]");
    if (!b) return;
    var attr = b.hasAttribute("data-league") ? "data-league" : "data-region";
    picked = b.getAttribute(attr);
    history.replaceState(null, "", "#" + picked);
    draw();
    document.querySelector("button[" + attr + '="' + picked + '"]').focus({ preventScroll: true });
  });
  /** OWL trial invites (data/owl/invites.json, drawn at 4 PM ET each scrim day, commissioner 2026-12-30): who each franchise
   *  invited, and which teams each player is trialing with (their Contenders row turns orange). */
  /** A trial invitee's scrims with this team (src/scrims.ts, commissioner 2026-12-30): " · 3 scrims, 2-1". */
  function scrimText(team, name) {
    var x = (scrimLog[team] || {})[name];
    return x && x.s ? " · " + x.s + (x.s === 1 ? " scrim, " : " scrims, ") + x.w + "-" + x.l : "";
  }
  /** Each invitee's finished scrims per team, from scrimrec.dat (who played and who won, scrambled like
   *  data/live.dat). Scrims still being played are not counted. */
  function scrimRecords() {
    var A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", SHIFT = 19; // LIVE_SHIFT in src/live.ts
    return window.Fresh("scrimrec.dat").then(function (r) { return r.ok ? r.text() : ""; }).then(function (text) {
      var log = {};
      if (!text) return log;
      var bin = atob(text.trim().replace(/[A-Za-z0-9+\/]/g, function (c) { return A.charAt((A.indexOf(c) - SHIFT + 64) % 64); }));
      var f = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, function (c) { return c.charCodeAt(0); })));
      f.scrims.forEach(function (s) {
        if (s.e > Date.now()) return;
        var t = (log[s.team] = log[s.team] || {}), w = s.w;
        [s.a, s.b].forEach(function (names, side) {
          names.forEach(function (n) { var x = (t[n] = t[n] || { s: 0, w: 0, l: 0 }); x.s++; if (w === side + 1) x.w++; else x.l++; });
        });
      });
      return log;
    }).catch(function () { return {}; });
  }
  function trialsOf(name) { return Object.keys(invites).filter(function (c) { return invites[c].some(function (p) { return p.name === name; }); }); }
  function trialList(t) {
    var list = (invites[t.id] || []).slice().sort(function (a, b) {
      return (ROLE_ORDER[a.role] - ROLE_ORDER[b.role]) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
    // Franchises whose list isn't drawn yet, once the first lists are out (commissioner 2026-12-30).
    if (!list.length) return Object.keys(invites).length ? '<p class="trials-wait">Not trialing yet!</p>' : "";
    return '<details class="trials" open><summary>Trial invites <span class="muted">(' + list.length + ")</span></summary>" +
      '<ul class="plist">' + list.map(function (p) {
        var full = players.filter(function (x) { return x.name === p.name; })[0] || p;
        return '<li><span class="role" title="' + esc(p.role) + '"><span aria-hidden="true">' + esc(roleEmoji[p.role] || "") + '</span><span class="vh">' + esc(p.role) + "</span></span>" +
          '<span class="flag" title="' + esc(p.nation) + '"><span aria-hidden="true">' + esc(p.flag) + '</span><span class="vh">' + esc(p.nation) + "</span></span>" +
          '<span class="pcell"><button type="button" class="pname plink" data-p="' + esc(p.name) + '" aria-haspopup="dialog">' + esc(p.name) + "</button>" +
          '<span class="tclub muted">' + esc(full.club || "Free agent") + scrimText(t.id, p.name) + "</span></span>" + ageCells(Object.assign({}, p, full)) + "</li>";
      }).join("") + "</ul></details>";
  }
  function getJson(u) { return window.Fresh(u).then(function (r) { return r.ok ? r.json() : {}; }); }
  Promise.all([getJson("branding.json"), getJson("rosters.json"), getJson("lineups.json"), getJson("trophies.json"), getJson("signings.json"), getJson("invites.json"), scrimRecords(), getJson("data/schedule.json").catch(function () { return {}; })]).then(function (res) {
    var oly = ((res[7] && res[7].competitions) || []).filter(function (c) { return c.id === "Olympics"; })[0];
    groups = (oly && oly.regions && oly.regions[0].groups) || [];
    invites = (res[5] && res[5].teams) || {};
    scrimLog = res[6] || {};
    signed = (res[4] && res[4].managers) || {};
    trophies = (res[3] && res[3].teams) || {};
    lineups = (res[2] && res[2].competitions) || {};
    teams = res[0].teams || [];
    players = res[1].players || [];
    roleEmoji = res[1].roleEmoji || { Tank: "🛡️", Damage: "⚔️", Support: "💉" };
    return window.Brand.ready;
  }).then(function () { draw(); window.addEventListener("prefs", draw); window.addEventListener("logos", draw); if (window.SimClock && window.SimClock.ready) window.SimClock.ready.then(draw); })
    .catch(function () { document.getElementById("rosters").innerHTML = '<p class="error">Could not load the rosters.</p>'; });
})();
