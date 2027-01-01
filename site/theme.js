// Site colours by the league's time of day, plus the viewer's saved choices (followed team, colorblind mode).
//
// The colours follow the sim's own time-of-day blocks on the Eastern clock (the same blocks as the boons and banes):
//   dawn 5-7am (pink), morning 8-10am (yellow), midday 11am-1pm (sky blue), afternoon 2-4pm (orange), night 5pm-4am (purple).
// Around each change the colours fade from one block to the next over 10 minutes (5 before the hour to 5 after).
// Light or dark follows the viewer's device. Every pair used for text meets WCAG AA contrast in both (see tools/contrast.mjs).
//
// Loaded in <head> without defer on every page, so the colours are set before the page is drawn.

(function () {
  "use strict";
  var ET = "America/New_York";
  var FADE_MIN = 10;

  // bg: page, panel: cards and tables, stripe/hover: table rows, line: borders, muted: secondary text,
  // accent/accentInk: table headers, buttons, active tabs; head/headInk: the page header band; follow: a followed team's rows;
  // chip/chipInk: the Your team and Colorblind buttons, a deeper shade of the header so they stand out from the page pills.
  // One colour scheme all day (commissioner, 2026-12-28): the old Overwatch League logo's orange and black. Light mode has an
  // orange header with black accents; dark mode has black surfaces with orange accents. Text on orange is always black (white
  // on this orange is only 3.1:1). Every time-of-day block uses the same palette, so the old fades do nothing.
  var OWL = {
    light: { bg: "#faf6f2", panel: "#ffffff", stripe: "#fcf9f6", hover: "#fbe9dc", line: "#e6ddd5", muted: "#5a534d", accent: "#111111", accentInk: "#ffffff", head: "#f06a1a", headInk: "#000000", follow: "#fde3d2", focus: "#000000", chip: "#f06a1a", chipInk: "#000000" },
    dark:  { bg: "#121212", panel: "#1c1c1c", stripe: "#202020", hover: "#2a2a2a", line: "#3a3a3a", muted: "#b3aca6", accent: "#f06a1a", accentInk: "#000000", head: "#000000", headInk: "#ffffff", follow: "#3a2210", focus: "#f06a1a", chip: "#f06a1a", chipInk: "#000000" }
  };
  var PALETTES = { light: {}, dark: {} };
  ["dawn", "morning", "midday", "afternoon", "night"].forEach(function (b) { PALETTES.light[b] = OWL.light; PALETTES.dark[b] = OWL.dark; });
  var INK = { light: "#1c1f23", dark: "#e8eaed" };
  // Status colors shared by every page (League Bible, 2026-12-24): win and loss text, live text (ATTACKING, OVERTIME) and the
  // "● LIVE" pill (white on red, the same red in light and dark). Each text color passes 4.5:1 on every surface of all ten
  // palettes and their fades (tools/contrast.mjs). Colorblind mode turns the live red orange.
  // LIVE is black (commissioner, 2026-12-28), so it doesn't blend into the orange; in dark mode it flips to white so it still
  // shows on the black surfaces. Colorblind mode keeps the same: black and white read the same for everyone.
  var STATUS = {
    light: { win: "#17692a", loss: "#a3201b", liveText: "#000000", live: "#000000", liveInk: "#ffffff" },
    dark:  { win: "#7ee2a8", loss: "#ff9a9a", liveText: "#ffffff", live: "#ffffff", liveInk: "#000000" },
    cb: { light: {}, dark: {} }
  };
  var ORDER = ["night", "dawn", "morning", "midday", "afternoon"];
  var LABEL = { dawn: "Dawn", morning: "Morning", midday: "Midday", afternoon: "Afternoon", night: "Night" };
  // the hour (Eastern) each block starts
  var STARTS = [[5, "dawn"], [8, "morning"], [11, "midday"], [14, "afternoon"], [17, "night"]];

  function blockAt(hour) {
    var b = "night";
    STARTS.forEach(function (s) { if (hour >= s[0]) b = s[1]; });
    return b;
  }

  /** Seconds after midnight on the Eastern clock. */
  function easternSec(ms) {
    var p = {};
    new Intl.DateTimeFormat("en-US", { timeZone: ET, hourCycle: "h23", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = +x.value; });
    return p.hour * 3600 + p.minute * 60 + p.second;
  }

  /** The block now, and if a change is within 5 minutes, the block being faded to or from and how far (0 to 1). */
  // ?tod=midday (or dawn, morning, afternoon, night) previews a block; ?tod=10:57 previews an Eastern clock time
  var preview = (location.search.match(/[?&]tod=([\w:]+)/) || [])[1];
  if (preview === "noon") preview = "midday"; // the old name of the block

  function phaseAt(ms) {
    var sec = easternSec(ms), half = FADE_MIN * 30;
    if (preview && LABEL[preview]) return { block: preview, from: preview, to: preview, t: 0 };
    if (preview && /^\d{1,2}:\d\d$/.test(preview)) { var hm = preview.split(":"); sec = +hm[0] * 3600 + +hm[1] * 60; }
    for (var i = 0; i < STARTS.length; i++) {
      var edge = STARTS[i][0] * 3600;
      if (Math.abs(sec - edge) < half) {
        var from = blockAt(STARTS[i][0] - 1), to = STARTS[i][1];
        return { block: sec < edge ? from : to, from: from, to: to, t: (sec - (edge - half)) / (2 * half) };
      }
    }
    var b = blockAt(Math.floor(sec / 3600));
    return { block: b, from: b, to: b, t: 0 };
  }

  function hex(h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
  function mix(a, b, t) {
    if (a === b || t <= 0) return a;
    if (t >= 1) return b;
    var x = hex(a), y = hex(b);
    return "#" + x.map(function (v, i) { var n = Math.round(v + (y[i] - v) * t); return (n < 16 ? "0" : "") + n.toString(16); }).join("");
  }

  var darkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  // Light or dark: the viewer's own pick (the header's toggle, saved on this device) or else the device's setting.
  function scheme() { return prefs.theme === "dark" || prefs.theme === "light" ? prefs.theme : darkQuery && darkQuery.matches ? "dark" : "light"; }
  function applyTheme() {
    if (prefs.theme) root.setAttribute("data-theme", prefs.theme); else root.removeAttribute("data-theme");
    root.style.colorScheme = scheme();
    root.setAttribute("data-scheme", scheme()); // "light" or "dark" as shown now, for styles that differ by it
  }

  var root = document.documentElement, current = "";
  function apply() {
    var s = scheme(), ph = phaseAt(Date.now());
    var a = PALETTES[s][ph.from], b = PALETTES[s][ph.to];
    var vars = { "--ink": INK[s] };
    function css(k) { return "--" + k.replace(/[A-Z]/g, function (c) { return "-" + c.toLowerCase(); }); }
    Object.keys(a).forEach(function (k) { vars[css(k)] = mix(a[k], b[k], ph.t); });
    var st = Object.assign({}, STATUS[s], prefs.cb ? STATUS.cb[s] : {});
    Object.keys(st).forEach(function (k) { vars[css(k)] = st[k]; });
    var key = JSON.stringify(vars) + ph.block;
    clock();
    if (key === current) return;
    current = key;
    Object.keys(vars).forEach(function (k) { root.style.setProperty(k, vars[k]); });
    root.setAttribute("data-tod", ph.block);
    clock();
  }

  // Data files are only downloaded again when they have changed (commissioner 2027-01-01). versions.json (src/versions.ts,
  // written at deploy) holds a short fingerprint of every data file. It is always fetched fresh, so pages are as current as
  // before; a file whose fingerprint has not changed comes from the browser's own cache. Every copy is checked against its
  // fingerprint, and without versions.json (a local preview) files are simply fetched fresh.
  var versions = null, versionsAt = 0;
  function loadVersions() {
    if (!versions || Date.now() - versionsAt > 3000) {
      versionsAt = Date.now();
      versions = fetch("versions.json?t=" + Date.now(), { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    }
    return versions;
  }
  function matches(r, v) {
    return r.clone().arrayBuffer().then(function (b) { return window.crypto.subtle.digest("SHA-256", b); }).then(function (d) {
      return Array.prototype.map.call(new Uint8Array(d), function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join("").indexOf(v) === 0;
    });
  }
  window.Fresh = function (url) {
    function plain() { return fetch(url + "?t=" + Date.now(), { cache: "no-store" }); }
    if (!window.crypto || !window.crypto.subtle) return plain();
    return loadVersions().then(function (all) {
      var v = all && Object.prototype.hasOwnProperty.call(all, url) ? all[url] : "";
      if (!v) return plain();
      var u = url + "?v=" + v;
      return fetch(u, { cache: "force-cache" }).then(function (r) {
        return (r.ok ? matches(r, v) : Promise.resolve(false)).then(function (same) { return same ? r : fetch(u, { cache: "reload" }); });
      });
    });
  };
  // Logos and hero pictures are kept on this device (sw.js: pictures only, never pages or results).
  if (navigator.serviceWorker) navigator.serviceWorker.register("sw.js").catch(function () { /* they load as before */ });

  // The simulation calendar (commissioner, 2026-12-10): calendar.json, built from the Command Center's Calendar tab, maps
  // real time to the sim's own date. From each row's real start the sim clock runs at real speed until the next row.
  // Kept on this device too, so the header shows the sim date before the file loads.
  var cal = null;
  try { cal = JSON.parse(localStorage.getItem("idaho.cal") || "null"); } catch (e) { cal = null; }
  var SimClock = window.SimClock = {
    /** The sim moment (ms of a clock with no time zone: read it as UTC) at a real moment, or null before the calendar starts. */
    at: function (ms) {
      var rows = (cal && cal.rows) || [], row = null;
      rows.forEach(function (r) { if (r.real <= ms) row = r; });
      return row ? row.sim + (ms - row.real) : null;
    },
    /** "Sun, Jun 18, 2017", with " · 8:55 AM" when time is true. */
    fmt: function (sim, time) {
      var d = new Date(sim), o = { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" };
      return d.toLocaleDateString("en-US", o) + (time ? " · " + d.toLocaleTimeString("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }) : "");
    },
    ready: null
  };
  SimClock.ready = (window.fetch ? window.Fresh("calendar.json").then(function (r) { return r.ok ? r.json() : null; }) : Promise.resolve(null))
    .then(function (j) { if (j && j.rows) { cal = j; try { localStorage.setItem("idaho.cal", JSON.stringify(j)); } catch (e) { /* private mode */ } clock(); } })
    .catch(function () { /* keep the saved copy */ });

  // Real dates and times, written the same way on every page: "Fri, Dec 18" and "9:00 AM ET", in the viewer's own time zone
  // (Eastern, the league's clock, when the browser doesn't give one).
  var LOCAL = "";
  try { LOCAL = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { /* very old browser */ }
  if (/^(UTC|Etc\/(UTC|GMT|Unknown|Universal|Zulu))$/i.test(LOCAL)) LOCAL = "";
  window.Times = {
    clock: function (ms) {
      return new Date(ms).toLocaleTimeString("en-US", { timeZone: LOCAL || ET, hour: "numeric", minute: "2-digit", timeZoneName: "short" })
        .replace(/\b([ECMP])[SD]T$/, "$1T"); // EST / EDT -> ET, as people say it
    },
    /** `zone` is only for days that belong to the league's calendar (the match days are Eastern). */
    day: function (ms, zone) { return new Date(ms).toLocaleDateString("en-US", { timeZone: zone || LOCAL || ET, weekday: "short", month: "short", day: "numeric" }); },
    note: LOCAL ? "Times are in your time zone." : "Times are in Eastern time (the league's clock)."
  };

  // The header's clock: the sim's weekday, date and time (the page colours still follow the Eastern time of day).
  function clock() {
    var el = document.getElementById("todclock");
    if (!el || !window.SimClock) return;
    var sim = window.SimClock.at(Date.now());
    var text = sim === null ? "" : "📅 Sim date: " + window.SimClock.fmt(sim, true);
    if (el.textContent !== text) { el.textContent = text; el.title = sim === null ? "" : "Simulation date"; }
  }

  // The tracker bar (built in branding.js): how far through this block the Eastern clock is, with the next block's emoji at the end.
  var EMOJI = { dawn: "🐓", morning: "🍳", midday: "🌞", afternoon: "🫖", night: "🌛" };
  var SPAN = { dawn: [5, 8], morning: [8, 11], midday: [11, 14], afternoon: [14, 17], night: [17, 29] }; // night runs to 5am
  var NEXT = { dawn: "morning", morning: "midday", midday: "afternoon", afternoon: "night", night: "dawn" };
  function trackerAt(ms) {
    var sec = easternSec(ms);
    if (preview && /^\d{1,2}:\d\d$/.test(preview)) { var hm = preview.split(":"); sec = +hm[0] * 3600 + +hm[1] * 60; }
    var b = blockAt(Math.floor(sec / 3600));
    if (preview && LABEL[preview]) { b = preview; sec = (SPAN[b][0] + (SPAN[b][1] - SPAN[b][0]) * 0.4) * 3600 % 86400; }
    var start = SPAN[b][0] * 3600, len = (SPAN[b][1] - SPAN[b][0]) * 3600;
    var into = (sec - start + 86400) % 86400;
    return { block: b, next: NEXT[b], frac: Math.min(1, into / len), left: Math.max(0, len - into) };
  }
  function inWords(s) {
    var m = Math.ceil(s / 60);
    if (m < 60) return m + " min";
    var h = Math.floor(m / 60), r = m % 60;
    return h + " hr" + (r ? " " + r + " min" : "");
  }
  function tracker() {
    var el = document.getElementById("todbar");
    if (!el) return;
    var t = trackerAt(Date.now()), pct = (t.frac * 100).toFixed(3) + "%";
    el.querySelector(".todfill").style.width = pct;
    var now = el.querySelector(".todnow");
    now.style.left = pct;
    if (now.textContent !== EMOJI[t.block]) now.textContent = EMOJI[t.block];
    var nx = el.querySelector(".todnext");
    if (nx.textContent !== EMOJI[t.next]) nx.textContent = EMOJI[t.next];
    var words = LABEL[t.next] + " in " + inWords(t.left);
    var left = el.querySelector(".todleft");
    if (left.textContent !== words) left.textContent = words;
    var bar = el.querySelector(".todtrack");
    bar.setAttribute("aria-valuenow", String(Math.round(t.frac * 100)));
    bar.setAttribute("aria-label", LABEL[t.block] + ", " + Math.round(t.frac * 100) + "% through; " + words);
  }

  // ---- Saved choices (this device only) -----------------------------------------------------------

  function read(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function write(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* private mode: keep it for this page only */ } }
  // emoji: the team-emoji pattern behind live cards, on unless the viewer turned it off (commissioner 2026-12-11).
  var prefs = { follow: read("idaho.follow"), cb: read("idaho.colorblind") === "1", theme: read("idaho.theme"), emoji: read("idaho.noemoji") !== "1" };
  function applyCb() { root.classList.toggle("cb", prefs.cb); root.classList.toggle("noemoji", !prefs.emoji); }

  window.Prefs = {
    followed: function () { return prefs.follow; },
    setFollowed: function (id) { prefs.follow = id || ""; write("idaho.follow", prefs.follow); changed(); },
    colorblind: function () { return prefs.cb; },
    setColorblind: function (on) { prefs.cb = !!on; write("idaho.colorblind", on ? "1" : ""); applyCb(); current = ""; apply(); changed(); },
    emojiBg: function () { return prefs.emoji; },
    setEmojiBg: function (on) { prefs.emoji = !!on; write("idaho.noemoji", on ? "" : "1"); applyCb(); changed(); },
    /** "light" or "dark", as the page is showing now. */
    scheme: function () { return scheme(); },
    /** Switches between light and dark and remembers it on this device. */
    setScheme: function (s) { prefs.theme = s === "dark" || s === "light" ? s : ""; write("idaho.theme", prefs.theme); applyTheme(); current = ""; apply(); changed(); },
    block: function () { return phaseAt(Date.now()).block; },
    tick: function () { clock(); tracker(); },
    label: LABEL,
    order: ORDER,
    palettes: PALETTES,
    ink: INK,
    status: STATUS,
  };
  function changed() { window.dispatchEvent(new CustomEvent("prefs")); }

  applyCb();
  applyTheme();
  apply();
  setInterval(apply, 5000);
  setInterval(tracker, 1000); // the bar's own transition fills in between, so it glides
  if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener("change", function () { applyTheme(); current = ""; apply(); changed(); });
  document.addEventListener("DOMContentLoaded", apply);
})();
