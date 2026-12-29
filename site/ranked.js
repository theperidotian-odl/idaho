// Stats > Ranked (commissioner, 2026-12-29): each region's ranked leaderboard. Every match day at 5 AM Eastern, each region's
// players queue for one hidden ranked game (src/ranked.ts); the SR it leaves is all that is shown. Everyone is listed, highest
// SR first; ties share a rank. OWL players queue in AMER until OWL Season 3. Data: data/ranked.json (SR by player ID) joined to
// players.json (name, role, region, team, first eligible season).
(function () {
  "use strict";
  var B = window.Brand, box = document.getElementById("ranked"), START = 4500, OWN_FROM = 3;
  var ROLES = ["Damage", "Tank", "Support"], ICON = { Damage: "⚔️", Tank: "🛡️", Support: "💉" };
  var data = null, list = [], region = "AMER", role = "", loaded = null;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function day(iso) { return new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }); }
  function getJson(u) { return fetch(u + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
  // The Players page's season format: the bare year, * when the 18th birthday is July 1 or later in that season.
  function season(p) {
    if (!p.season) return '<span class="none">–</span>';
    var late = p.from && p.from.slice(5) >= "07-01";
    return esc(p.season.replace(/^\D+/, "")) + (late ? '<span aria-hidden="true">*</span><span class="vh"> (from mid-season)</span>' : "");
  }
  // Only players 13 or older on the sim date play ranked and are listed (commissioner, 2026-12-29); oldEnough in src/ranked.ts.
  function oldEnough(p, sim) {
    if (sim === null || sim === undefined) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.birthday || "")) return false;
    var now = new Date(sim).toISOString().slice(0, 10);
    return +now.slice(0, 4) - +p.birthday.slice(0, 4) - (now.slice(5) < p.birthday.slice(5) ? 1 : 0) >= 13;
  }
  function isOwl(club) { var t = club && B.byName(club); return !!(t && t.competition === "OWL"); }
  var NATION_REGION = { Mexico: "AMER", Cambodia: "PAC" }; // NATION_REGION in src/ranked.ts
  function queue(p, owlAmer) { return owlAmer && isOwl(p.club) ? "AMER" : NATION_REGION[p.nation] || p.region; }

  function load() {
    return Promise.all([getJson("players.json"), getJson("data/ranked.json"), B.ready, window.SimClock ? window.SimClock.ready : null]).then(function (res) {
      var ps = (res[0] && res[0].players) || [], r = res[1] || { days: [], players: {}, owlAmer: true };
      data = r;
      var sim = window.SimClock ? window.SimClock.at(Date.now()) : null;
      list = ps.filter(function (p) { return p.id && ROLES.indexOf(p.role) >= 0 && oldEnough(p, sim); }).map(function (p) {
        var e = r.players[p.id], sr = e ? e.sr : START, prev = e ? e.prev : START;
        return { p: p, q: queue(p, r.owlAmer !== false), sr: sr, d: sr - prev };
      });
    });
  }
  function change(d) {
    if (!d) return '<td class="chg"><span class="muted" aria-label="No change">–</span></td>';
    return '<td class="chg ' + (d > 0 ? "up" : "down") + '"><span aria-hidden="true">' + (d > 0 ? "▲" : "▼") + "</span> " + Math.abs(d) + '<span class="vh">' + (d > 0 ? " up" : " down") + "</span></td>";
  }
  function draw() {
    if (!box || !data) return;
    var rows = list.filter(function (x) { return x.q === region && (!role || x.p.role === role); });
    rows.sort(function (a, b) { return b.sr - a.sr || a.p.name.localeCompare(b.p.name, undefined, { sensitivity: "base" }); });
    var last = data.days.length ? data.days[data.days.length - 1].slice(0, 10) : "";
    var h = '<p class="muted">Every match day at 5 AM Eastern, each region\'s players queue for one ranked game. A win or a loss moves a player\'s SR; everyone started at ' + START + '. Only players 13 or older play. Ranked games are not shown and count for nothing else.' +
      (data.owlAmer !== false ? " Overwatch League players queue in AMER until OWL Season " + OWN_FROM + "." : "") + "</p>" +
      '<p class="muted small">' + (last ? "Last updated after the games on " + esc(day(last)) + ". Arrows show the change since the update before." : "No ranked games yet: the first are at 5 AM Eastern on the next match day.") + "</p>" +
      '<div class="tabs" role="group" aria-label="Region">' + B.REGIONS.map(function (r) {
        return '<button type="button" data-region="' + r + '" aria-pressed="' + String(r === region) + '">' + esc(B.region(r)) + "</button>";
      }).join("") + "</div>" +
      '<div class="ctrls"><label>Role <select id="rrole"><option value="">All roles</option>' + ROLES.map(function (r) { return "<option" + (role === r ? " selected" : "") + ">" + r + "</option>"; }).join("") + "</select></label>" +
      '<span class="muted small" role="status">' + rows.length + " players</span></div>";
    if (!rows.length) { box.innerHTML = h + '<p class="muted">No players queue in ' + esc(B.region(region)) + " yet.</p>"; return; }
    h += '<div class="tw" tabindex="0" role="region" aria-label="' + esc(B.region(region)) + ' ranked leaderboard"><table class="st rk"><thead><tr><th scope="col">#</th><th scope="col" class="pl">Player</th><th scope="col">Country</th><th scope="col"><abbr title="Skill rating">SR</abbr></th><th scope="col">Change</th><th scope="col">Role</th><th scope="col">Team</th><th scope="col" title="The first OWL season they are old enough (18) for. * = turns 18 partway through it">First eligible season</th></tr></thead><tbody>';
    var rank = 0;
    rows.forEach(function (x, i) {
      if (i === 0 || x.sr !== rows[i - 1].sr) rank = i + 1;
      var p = x.p, t = p.club && B.byName(p.club);
      h += '<tr' + (t && B.isFollowed(t.id) ? ' class="followed"' : "") + '><td class="rank">' + rank + '</td><th scope="row" class="pl"><button type="button" class="plink" data-p="' + esc(p.name) + '" aria-haspopup="dialog">' + (p.club ? B.jn(p.club, p.name) : "") + esc(p.name) + "</button></th>" +
        '<td class="nat"' + (p.nation ? ' title="' + esc(p.nation) + '"' : "") + '>' + (p.nation ? (p.flag ? '<span aria-hidden="true">' + esc(p.flag) + "</span> " : "") + '<span class="nn">' + esc(p.nation) + "</span>" : '<span class="none">–</span>') + "</td>" +
        '<td class="sr">' + x.sr.toLocaleString() + "</td>" + change(x.d) +
        '<td class="role"><span aria-hidden="true">' + ICON[p.role] + '</span> <span class="rn">' + esc(p.role) + "</span></td>" +
        '<td class="team">' + (t ? B.teamLink(t.id, (B.mark(t.id) ? B.mark(t.id) + " " : "") + '<span class="tn">' + esc(t.name) + '</span><span class="tc">' + esc(t.id) + "</span>") : p.club ? esc(p.club) : '<span class="none">No team</span>') + "</td>" +
        '<td class="season"' + (p.from ? ' title="Turns 18 on ' + esc(day(p.from)) + '"' : "") + ">" + season(p) + "</td></tr>";
    });
    box.innerHTML = h + '</tbody></table></div><p class="muted small">* turns 18 partway through that season.</p>';
  }
  if (box) {
    box.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button[data-region]");
      if (!b) return;
      region = b.dataset.region; draw();
      var nb = box.querySelector('button[data-region="' + region + '"]'); if (nb) nb.focus();
    });
    box.addEventListener("change", function (e) { if (e.target.id !== "rrole") return; role = e.target.value; draw(); var el = document.getElementById("rrole"); if (el) el.focus(); });
    window.addEventListener("prefs", draw);
  }
  window.Ranked = { show: function () { if (!loaded) loaded = load().then(draw).catch(function () { box.innerHTML = '<p class="muted">The ranked leaderboard could not be loaded.</p>'; }); return loaded; } };
})();
