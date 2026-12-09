// The hello page's team grid: one section per competition (OWL, Contenders, World Cup), one card per team in the team's
// colours (a stripe in colorblind mode), with the followed team outlined and listed first in its section.
(function () {
  "use strict";
  var ORDER = ["OWL", "Contenders", "World Cup"];
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var teams = [];
  function card(t) {
    var f = window.Brand.isFollowed(t.id);
    return '<li class="teamcard' + (f ? " followed-card" : "") + '" style="' + window.Brand.cardStyle(t.id) + '">' +
      '<span class="tname">' + (f ? '<span class="star-follow" aria-label="Your team"></span>' : "") + window.Brand.label(t.name) + "</span>" +
      '<span class="tcode">' + esc(t.id) + (t.region ? " · " + esc(t.region) : "") + "</span></li>";
  }
  function draw() {
    var groups = {};
    teams.forEach(function (t) { var c = t.competition || "Teams"; (groups[c] = groups[c] || []).push(t); });
    var names = Object.keys(groups).sort(function (a, b) {
      var ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || (a < b ? -1 : 1);
    });
    document.getElementById("teams").innerHTML = names.map(function (c) {
      var list = groups[c].slice().sort(function (a, b) {
        var fa = window.Brand.isFollowed(a.id) ? 0 : 1, fb = window.Brand.isFollowed(b.id) ? 0 : 1;
        return fa - fb || a.name.localeCompare(b.name, undefined, { numeric: true });
      });
      return '<section class="comp" aria-labelledby="comp-' + esc(c).replace(/\W+/g, "-") + '"><h3 id="comp-' + esc(c).replace(/\W+/g, "-") + '">' + esc(c) +
        ' <span class="muted">(' + list.length + ")</span></h3><ul class=\"teamgrid\">" + list.map(card).join("") + "</ul></section>";
    }).join("");
  }
  fetch("branding.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (b) {
    teams = b.teams || [];
    return window.Brand.ready;
  }).then(function () { draw(); window.addEventListener("prefs", draw); })
    .catch(function () { document.getElementById("teams").innerHTML = '<p class="error">Could not load the teams.</p>'; });
})();
