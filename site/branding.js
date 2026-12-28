// Team emoji and colours, from branding.json (one entry per team: emoji, primary and secondary colour as #rrggbb). A team with
// an empty entry has no emoji and gets neutral colours. Used by the stats page and the live page.

(function () {
  "use strict";
  var byId = {}, byName = {}, logos = {};
  var HEX = /^#[0-9a-fA-F]{6}$/;

  function luminance(hex) {
    var c = [1, 3, 5].map(function (i) {
      var v = parseInt(hex.substr(i, 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  /** Black or white text, whichever has the higher contrast ratio against this colour (white backgrounds get black text). */
  function textOn(hex) {
    var l = luminance(hex);
    var withBlack = (l + 0.05) / (0.0 + 0.05), withWhite = 1.05 / (l + 0.05);
    return withBlack >= withWhite ? "#000000" : "#ffffff";
  }

  function cb() { return !!(window.Prefs && window.Prefs.colorblind()); }

  // The viewer's choices, in the page header: the team to follow and colorblind mode, saved on this device (theme.js).
  function controls() {
    var top = document.querySelector("header.top");
    if (!top || !window.Prefs || document.getElementById("prefs")) return;
    // One row per team: byId also holds each renamed team's old codes, which point at the same team.
    // The Overwatch League teams are left out of the menu for now (commissioner 2026-12-12: still placeholders), and so are
    // the Olympics teams (commissioner 2026-12-13, with their rosters hidden).
    var teams = Object.keys(byId).filter(function (k) { return byId[k].id === k && byId[k].competition !== "OWL" && byId[k].competition !== "Olympics"; }).map(function (k) { return byId[k]; }).sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); });
    var bar = document.createElement("div");
    bar.id = "prefs";
    bar.className = "prefs";
    bar.innerHTML = '<div class="tod" id="todclock" title="Simulation date"></div><div class="prefrow">' +
      '<div class="follow"><button type="button" class="pill" id="followbtn" aria-haspopup="true" aria-expanded="false" aria-controls="followmenu"></button>' +
      '<ul class="menu" id="followmenu" role="menu" hidden>' +
      '<li role="none"><button type="button" role="menuitemradio" data-id="">No team</button></li>' +
      teams.map(function (t) { return '<li role="none"><button type="button" role="menuitemradio" data-id="' + esc(t.id) + '">' + esc(t.name) + (mark(t) ? " " + mark(t) : "") + "</button></li>"; }).join("") +
      "</ul></div>" +
      // Settings (commissioner 2026-12-11): colorblind, light/dark and the emoji background, together under one ⚙️ menu.
      '<div class="follow settings"><button type="button" class="pill" id="setbtn" aria-haspopup="true" aria-expanded="false" aria-controls="setmenu" title="Settings">' +
      '<span aria-hidden="true">⚙️</span> Settings</button>' +
      '<ul class="menu setmenu" id="setmenu" role="menu" hidden>' +
      '<li role="none"><button type="button" role="menuitemcheckbox" data-set="cb">Colorblind mode</button></li>' +
      '<li role="none"><button type="button" role="menuitemcheckbox" data-set="dark">Dark mode</button></li>' +
      '<li role="none"><button type="button" role="menuitemcheckbox" data-set="emoji">Logo background</button></li>' +
      // (The ⚾ link to the Blaseball site was removed, commissioner 2026-12-13.)
      "</ul></div>" +
      // The sister league's live games (Blalorant), top right after ⚙️ Settings (commissioner 2026-12-14).
      '<a class="pill xsite" href="https://theperidotian-odl.github.io/blalorant/live.html" title="Blalorant live games" aria-label="Blalorant live games (the Blalorant site)"><span aria-hidden="true">🅱️</span></a></div>';
    // the title and these controls share the title strip, a deeper shade than the rest of the header
    var strip = document.createElement("div");
    strip.className = "titlebar";
    var h1 = top.querySelector("h1");
    top.insertBefore(strip, top.firstChild);
    if (h1) strip.appendChild(h1);
    // (Idaho has no time-of-day tracker bar; the colours still follow the time of day.)
    strip.appendChild(bar);
    if (window.Prefs && window.Prefs.tick) window.Prefs.tick();
    var btn = bar.querySelector("#followbtn"), menu = bar.querySelector("#followmenu"), sbtn = bar.querySelector("#setbtn"), smenu = bar.querySelector("#setmenu");
    function sync() {
      var t = byId[window.Prefs.followed()];
      btn.innerHTML = "Your team" + (t && mark(t) ? " " + mark(t) : "") + ' <span aria-hidden="true">▾</span>';
      btn.title = t ? "Following " + t.name : "Follow a team";
      Array.prototype.forEach.call(menu.querySelectorAll("button"), function (b) { b.setAttribute("aria-checked", String(b.getAttribute("data-id") === (t ? t.id : ""))); });
      var on = { cb: cb(), dark: !!(window.Prefs.scheme && window.Prefs.scheme() === "dark"), emoji: !window.Prefs.emojiBg || window.Prefs.emojiBg() };
      Array.prototype.forEach.call(smenu.querySelectorAll("button"), function (b) { b.setAttribute("aria-checked", String(!!on[b.getAttribute("data-set")])); });
    }
    function open(on) { menu.hidden = !on; btn.setAttribute("aria-expanded", String(on)); if (on) { var c = menu.querySelector('[aria-checked="true"]') || menu.querySelector("button"); c.focus(); } }
    btn.addEventListener("click", function () { open(menu.hidden); });
    menu.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-id]");
      if (!b) return;
      window.Prefs.setFollowed(b.getAttribute("data-id"));
      open(false); btn.focus();
    });
    menu.addEventListener("keydown", function (e) {
      var items = Array.prototype.slice.call(menu.querySelectorAll("button")), i = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); items[Math.min(items.length - 1, i + 1)].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[Math.max(0, i - 1)].focus(); }
      else if (e.key === "Escape") { open(false); btn.focus(); }
    });
    document.addEventListener("click", function (e) { if (!menu.hidden && !e.target.closest(".follow")) open(false); });
    function openSet(on) { smenu.hidden = !on; sbtn.setAttribute("aria-expanded", String(on)); if (on) smenu.querySelector("button").focus(); }
    sbtn.addEventListener("click", function () { openSet(smenu.hidden); });
    smenu.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-set]");
      if (!b) return;
      var k = b.getAttribute("data-set");
      if (k === "cb") window.Prefs.setColorblind(!cb());
      else if (k === "dark") window.Prefs.setScheme(window.Prefs.scheme() === "dark" ? "light" : "dark");
      else if (k === "emoji") window.Prefs.setEmojiBg(!window.Prefs.emojiBg());
      b.focus(); // the menu stays open so several settings can be changed at once
    });
    smenu.addEventListener("keydown", function (e) {
      var items = Array.prototype.slice.call(smenu.querySelectorAll("button")), i = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); items[Math.min(items.length - 1, i + 1)].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[Math.max(0, i - 1)].focus(); }
      else if (e.key === "Escape") { openSet(false); sbtn.focus(); }
    });
    document.addEventListener("click", function (e) { if (!smenu.hidden && !e.target.closest(".settings")) openSet(false); });
    window.addEventListener("prefs", sync);
    sync();
    if (window.Prefs.tick) window.Prefs.tick();
  }


  function esc(s) { return String(s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }

  // Team logos (Drive "Team logos" folder, copied at deploy as logos/CODE.png; logos.json lists them with a version).
  // A team without a logo keeps its emoji.
  function fetchLogos() {
    return fetch("logos.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })
      .then(function (b) { logos = (b && b.logos) || {}; });
  }
  // Small copies (64px data addresses) of the logos, for patterns drawn inside SVG (the live cards' background), where an
  // outside image can't be loaded. Made once after the page loads; a "logos" event tells pages they are ready.
  var logoData = {}, logoBg = {}, darkLogos = [];
  // White or black behind a logo, whichever it shows up on better (commissioner 2026-12-16): from the logo's own pixels, the
  // background that differs most in lightness from them on average (transparent pixels don't count).
  function pickBg(ctx) {
    var d = ctx.getImageData(0, 0, 64, 64).data, sum = 0, n = 0;
    for (var i = 0; i < d.length; i += 4) {
      var a = d[i + 3] / 255;
      if (a < 0.1) continue;
      var lum = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      sum += lum * a; n += a;
    }
    if (!n) return "#ffffff";
    return sum / n > 0.55 ? "#000000" : "#ffffff";
  }
  // A logo too dark to see on the dark mode panels, or on the black home square of the live scoreboard: under 3:1 against
  // them on average. Those get a thin white outline there (outlineDarkLogos).
  function isDark(ctx) {
    var d = ctx.getImageData(0, 0, 64, 64).data, sum = 0, n = 0;
    function lin(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    for (var i = 0; i < d.length; i += 4) if (d[i + 3] > 60) { sum += 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]); n++; }
    return n > 0 && (sum / n + 0.05) / (0.012 + 0.05) < 3;
  }
  // As style rules rather than a class, so logos already on the page get the outline without a redraw.
  function outlineDarkLogos(srcs) {
    if (!srcs.length) return;
    var is = ":is(" + srcs.map(function (u) { return '[src^="' + u + '"]'; }).join(",") + ")", st = document.createElement("style");
    st.textContent = ':root[data-scheme="dark"] img.tlogo' + is + ", .owlogo.home img.tlogo" + is +
      " { filter: drop-shadow(.7px 0 0 #fff) drop-shadow(-.7px 0 0 #fff) drop-shadow(0 .7px 0 #fff) drop-shadow(0 -.7px 0 #fff); }";
    document.head.appendChild(st);
  }
  /** Reads a logo: its small copy, the background it reads best on and whether it is dark. Null if it can't be read. */
  function readLogo(src) {
    return new Promise(function (done) {
      var img = new Image();
      img.onload = function () {
        try {
          var c = document.createElement("canvas"); c.width = c.height = 64;
          var k = Math.min(64 / img.naturalWidth, 64 / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
          var ctx = c.getContext("2d");
          ctx.drawImage(img, (64 - w) / 2, (64 - h) / 2, w, h);
          done({ data: c.toDataURL("image/png"), bg: pickBg(ctx), dark: isDark(ctx) });
        } catch (e) { done(null); /* the emoji stays */ }
      };
      img.onerror = function () { done(null); };
      img.src = src;
    });
  }
  function makeLogoData() {
    var ids = Object.keys(logos);
    if (!ids.length) return;
    Promise.all(ids.map(function (id) {
      return readLogo(logoUrl(id)).then(function (r) {
        if (!r) return;
        logoData[id] = r.data; logoBg[id] = r.bg;
        if (r.dark) darkLogos.push("logos/" + encodeURIComponent(id) + ".png");
      });
    })).then(function () { outlineDarkLogos(darkLogos); window.dispatchEvent(new Event("logos")); });
  }
  function logoUrl(id) { return Object.prototype.hasOwnProperty.call(logos, id) ? "logos/" + encodeURIComponent(id) + ".png?v=" + encodeURIComponent(logos[id]) : ""; }
  /** The team's logo (or its emoji when it has none) as decorative HTML; the name or code next to it says who the team is. */
  function mark(t, cls) {
    if (!t) return "";
    var u = logoUrl(t.id);
    if (u) return '<img class="tlogo' + (cls ? " " + cls : "") + '" src="' + esc(u) + '" alt="" aria-hidden="true">';
    return t.emoji ? '<span class="temoji' + (cls ? " " + cls : "") + '" aria-hidden="true">' + esc(t.emoji) + "</span>" : "";
  }
  function cardStyle(t) {
    if (!t || !t.primary) return "";
    if (cb()) return "background:var(--panel);color:var(--ink);box-shadow:inset 6px 0 0 " + t.primary + ",inset 12px 0 0 " + (t.secondary || t.primary) + ";padding-left:20px;--on2:var(--ink);";
    var sec = t.secondary || t.primary;
    return "background:linear-gradient(90deg," + t.primary + " 0," + t.primary + " 88%," + sec + " 88%," + sec + " 100%);color:" + textOn(t.primary) + ";--on2:" + textOn(sec) + ";";
  }
  var frozen = {};
  function freeze(archive, list) {
    var ids = {}, names = {}, data = {}, bg = {}, F = Object.create(window.Brand);
    list.forEach(function (t) { ids[t.id] = names[t.name] = { id: t.id, code: t.id, name: t.name, emoji: t.emoji || "", primary: t.primary, secondary: t.secondary, competition: t.competition, region: t.region }; });
    function url(id) { return ids[id] ? "archive/" + archive + "/logos/" + encodeURIComponent(id) + ".png" : ""; }
    F.byId = function (id) { return ids[id]; };
    F.byName = function (n) { return names[n]; };
    F.mark = function (id, cls) { return ids[id] ? '<img class="tlogo' + (cls ? " " + cls : "") + '" src="' + esc(url(id)) + '" alt="" aria-hidden="true">' : ""; };
    F.label = function (n) { var t = names[n]; return t ? F.mark(t.id) + " " + (cb() ? '<span class="abbr">' + esc(t.code) + "</span> " : "") + esc(n) : esc(n); };
    F.logoUrl = url;
    F.hasLogo = function (id) { return !!ids[id]; };
    F.logoData = function (id) { return data[id] || ""; };
    F.logoBg = function (id) { return bg[id] || ""; };
    F.cardStyle = function (id) { return cardStyle(ids[id]); };
    // The followed team is the viewer's pick from today's teams: the same code or the same name counts.
    F.isFollowed = function () {
      var f = window.Prefs ? window.Prefs.followed() : "", t = byId[f];
      return !!f && Array.prototype.some.call(arguments, function (x) { var y = ids[x] || names[x]; return !!y && (y.id === f || (!!t && y.name === t.name)); });
    };
    Promise.all(list.map(function (t) {
      return readLogo(url(t.id)).then(function (r) { if (r) { data[t.id] = r.data; bg[t.id] = r.bg; } return r && r.dark ? url(t.id) : ""; });
    })).then(function (dark) { outlineDarkLogos(dark.filter(Boolean)); window.dispatchEvent(new Event("logos")); });
    return F;
  }
  function fetchTeams() {
    return fetch("branding.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : { teams: [] }; }).catch(function () { return { teams: [] }; }).then(function (b) {
      (b.teams || []).forEach(function (t) {
        var team = { id: t.id, code: t.code || t.id, name: t.name, emoji: t.emoji || "", primary: HEX.test(t.primary || "") ? t.primary : "", secondary: HEX.test(t.secondary || "") ? t.secondary : "", competition: t.competition || "" };
        byId[t.id] = team; byName[t.name] = team;
        // A renamed team is still found by its old code and name (old links, and a team followed before the rename).
        (t.formerly || []).forEach(function (old) { byId[old] = byId[old] || team; byName[old] = byName[old] || team; if (window.Prefs && window.Prefs.followed() === old) window.Prefs.setFollowed(t.id); });
      });
    });
  }
  // Jersey numbers (commissioner, 2026-12-26): team code -> player name -> number, written at deploy from the Players tab.
  var jerseys = {};
  function fetchJerseys() {
    return fetch("jerseys.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })
      .then(function (b) { jerseys = (b && b.jerseys) || {}; });
  }
  function jerseyOf(team, player) {
    var t = byId[team] || byName[team], m = t && jerseys[t.id];
    return m && Object.prototype.hasOwnProperty.call(m, player) ? m[player] : undefined;
  }
  var refreshing = null;

  window.Brand = {
    ready: Promise.all([fetchTeams(), fetchLogos(), fetchJerseys()]).then(function () {
      makeLogoData();
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", controls); else controls();
    }),
    /** Reads branding.json again (a page left open while a team was renamed or recoloured). Resolves when done. */
    refresh: function () {
      if (!refreshing) refreshing = fetchTeams().then(function () { setTimeout(function () { refreshing = null; }, 60000); });
      return refreshing;
    },
    /** A player's jersey number on a club team (code or name), or undefined. Olympics teams never have numbers. */
    jersey: jerseyOf,
    /** "#13 " as safe HTML in front of a name (a span with class jn), or "" for a player with no number. */
    jn: function (team, player) { var n = jerseyOf(team, player); return n === undefined ? "" : '<span class="jn">#' + n + "</span>&nbsp;"; },
    byId: function (id) { return byId[id]; },
    byName: function (name) { return byName[name]; },
    /** The team's name with its emoji in front, as safe HTML. Anything that is not a team name comes back escaped as it is.
     *  In colorblind mode the team's code is added, so a team never depends on its colours to be told apart. */
    label: function (name) {
      var t = byName[name];
      if (!t) return esc(name);
      var code = cb() ? '<span class="abbr">' + esc(t.code) + "</span> " : "";
      var m = mark(t);
      return (m ? m + " " : "") + code + esc(name);
    },
    /** `html` (a team's name, logo...) as a link to the team's profile page (team.html#CODE, commissioner 2026-12-28).
     *  Takes a team code or name; anything that is not a team comes back as it is. */
    teamLink: function (team, html) {
      var t = this.byId(team) || this.byName(team);
      return t ? '<a class="tlink" href="team.html#' + encodeURIComponent(t.id) + '">' + html + "</a>" : html;
    },
    /** The team's logo, or its emoji when it has no logo yet (decorative HTML, "" if neither). Takes a team id. */
    mark: function (id, cls) { return mark(byId[id], cls); },
    /** The address of the team's logo image ("" when it has none). */
    logoUrl: logoUrl,
    /** A small copy of the team's logo as a data address ("" until it is ready, or when the team has no logo). */
    logoData: function (id) { return logoData[id] || ""; },
    /** "#ffffff" or "#000000": the cell colour a team's logo reads best on ("" until worked out, or with no logo). */
    logoBg: function (id) { return logoBg[id] || ""; },
    /** True when the team has a logo file (not just an emoji). */
    hasLogo: function (id) { return !!logoUrl(id); },
    /** Inline style that fills a card with the team's colours (primary, with a secondary stripe) and a readable text colour.
     *  In colorblind mode the card stays on the page colours and the team's colours become a stripe at its left edge. */
    cardStyle: function (id) { return cardStyle(byId[id]); },
    textOn: textOn,
    /** A trophy pill in the team's primary colour with readable text (commissioner 2026-12-27); page colours if the team has none. */
    pillStyle: function (id) { var t = byId[id]; return t && t.primary ? "background:" + t.primary + ";color:" + textOn(t.primary) + ";" : ""; },
    /** The team the viewer follows on this device ("" for none). */
    followed: function () { return window.Prefs ? window.Prefs.followed() : ""; },
    /** True when the game, row or team involves the followed team. Takes team ids or names. */
    isFollowed: function () {
      var f = window.Prefs ? window.Prefs.followed() : "";
      if (!f) return false;
      var t = byId[f];
      for (var i = 0; i < arguments.length; i++) if (arguments[i] === f || (t && arguments[i] === t.name)) return true;
      return false;
    },
    colorblind: cb,
    /** A finished competition's teams as they were (the Archive): the same functions as Brand, but names, codes, colours and
     *  logos come from the archived list, so a team renamed, recoloured or removed since changes nothing. */
    frozen: function (archive, list) { return frozen[archive] || (frozen[archive] = freeze(archive, list)); },
    /** The Contenders regions in the order they are listed (commissioner 2026-12-23), and their names (the data uses the codes KR and PAC). */
    REGIONS: ["AMER", "EMEA", "KR", "PAC"],
    region: function (code) { return { KR: "Korea", PAC: "Pacific" }[code] || code; },
    /** A favicon (SVG data address) showing the team's emoji. */
    favicon: function (id) {
      var t = byId[id];
      if (t && logoUrl(t.id)) return logoUrl(t.id);
      if (!t || !t.emoji) return "";
      return "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">' + t.emoji + "</text></svg>");
    },
  };

  // The My Team button (manager sign-in) shows only once the Settings tab has a "Manager app URL" (commissioner, 2026-12-24:
  // the code is ready, switched on later). site.json is written at deploy from that row.
  fetch("site.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }).then(function (s) {
    function add() {
      var ul = document.querySelector(".pagebar ul");
      if (!s.managerUrl || !ul || ul.querySelector('a[href="myteam.html"]')) return;
      var li = document.createElement("li");
      li.innerHTML = '<a href="myteam.html">My Team</a>';
      ul.appendChild(li);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", add); else add();
  });
})();
