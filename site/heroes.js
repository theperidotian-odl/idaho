// Hero icons for any page (the same small icons as the box score, from heroes/ at deploy: heroes.json). HeroIcons.html(name)
// gives the icon, or a small grey tag with the hero's short name when no icon is uploaded yet; HeroIcons.ready resolves once
// heroes.json is in. Used for signature heroes on Stats and in the player pop-up (commissioner, 2026-12-27).
(function () {
  "use strict";
  var icons = {};
  function esc(s) { return String(s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }
  function key(h) { return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  function html(h) {
    if (!h) return "";
    var k = key(h);
    if (Object.prototype.hasOwnProperty.call(icons, k)) return '<img class="hicon" src="heroes/' + k + ".png?v=" + encodeURIComponent(icons[k]) + '" alt="' + esc(h) + '" title="' + esc(h) + '" width="20" height="20">';
    var w = String(h).split(/\s+/), ab = w.length > 1 ? w.map(function (x) { return /^\d+$/.test(x) ? x : x.charAt(0).toUpperCase(); }).join("") : String(h).slice(0, 3);
    return '<abbr class="hpill" title="' + esc(h) + '" aria-label="' + esc(h) + '">' + esc(ab) + "</abbr>";
  }
  var ready = fetch("heroes.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })
    .then(function (b) { icons = (b && b.icons) || {}; });
  window.HeroIcons = { html: html, ready: ready };
})();
