// The hello page's team grid: one card per team in branding.json, in the team's colours (a stripe in colorblind mode),
// with the followed team outlined and listed first.
(function () {
  "use strict";
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var teams = [];
  function draw() {
    var el = document.getElementById("teams");
    var list = teams.slice().sort(function (a, b) {
      var fa = window.Brand.isFollowed(a.id) ? 0 : 1, fb = window.Brand.isFollowed(b.id) ? 0 : 1;
      return fa - fb || a.name.localeCompare(b.name, undefined, { numeric: true });
    });
    el.innerHTML = list.map(function (t) {
      var f = window.Brand.isFollowed(t.id);
      return '<li class="teamcard' + (f ? " followed-card" : "") + '" style="' + window.Brand.cardStyle(t.id) + '">' +
        '<span class="tname">' + (f ? '<span class="star-follow" aria-label="Your team"></span>' : "") + window.Brand.label(t.name) + "</span>" +
        '<span class="tcode">' + esc(t.id) + "</span></li>";
    }).join("");
  }
  fetch("branding.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (b) {
    teams = b.teams || [];
    return window.Brand.ready;
  }).then(function () { draw(); window.addEventListener("prefs", draw); })
    .catch(function () { document.getElementById("teams").innerHTML = '<li class="error">Could not load the teams.</li>'; });
})();
