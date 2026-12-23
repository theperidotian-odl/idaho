// The Players page: every player in the Command Center, searchable, filterable and sortable. The "Eligible free agents"
// switch keeps the players born before August 18, 2004 who are not on an OWL team (commissioner, 2026-12-22); a player on a
// Contenders team is still a free agent. ?free=1 opens the page with the switch on.
(function () {
  "use strict";
  var ROLES = ["Damage", "Tank", "Support"], REGIONS = window.Brand.REGIONS;
  var COLS = [["name", "Player"], ["role", "Role"], ["nation", "Nation"], ["region", "Region"], ["age", "Age"], ["team", "Team"], ["heroes", "Signature heroes"], ["season", "First eligible season"], ["contenders", "Contenders Season 1 (2017)"], ["olympics", "Olympics (2017)"]];
  var players = [], seasons = [], roleEmoji = {};
  var state = { free: /[?&]free=1\b/.test(location.search), q: "", role: "", region: "", season: "", event: "", sort: "name", dir: 1 };
  var open = null; // the player (id) whose teams are showing
  var dir = document.getElementById("dir"), intro = document.getElementById("intro");
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  /** For searching: lower case, accents dropped. */
  function plain(s) { return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
  function day(iso) { return new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }); }

  /** Whole years on the simulation date, or null when either date is unknown. */
  function age(p, sim) {
    if (sim === null || !p.birthday) return null;
    var now = new Date(sim).toISOString().slice(0, 10);
    return +now.slice(0, 4) - +p.birthday.slice(0, 4) - (now.slice(5) < p.birthday.slice(5) ? 1 : 0);
  }
  function isFree(p) {
    var t = window.Brand.byName(p.club);
    return p.bornInTime && !(t && t.competition === "OWL");
  }

  function sortKey(p) {
    switch (state.sort) {
      case "role": return ROLES.indexOf(p.role);
      case "region": return REGIONS.indexOf(p.region);
      case "age": return p.birthday || null; // by birthday, so two players of the same age are in order too
      case "season": return p.season ? ("0" + seasons.indexOf(p.season)).slice(-2) + p.from : null;
      case "team": return p.club ? plain(p.club) : null;
      case "contenders": case "olympics": return p.birthday ? (p[state.sort] ? 0 : 1) : null; // old enough first
      case "heroes": return p.heroes.length ? plain(p.heroes.join(" ")) : null;
      default: return plain(p[state.sort]);
    }
  }
  function sorted(list) {
    var d = state.sort === "age" ? -state.dir : state.dir; // youngest first is the latest birthday first
    return list.map(function (p) { return [sortKey(p), p]; }).sort(function (a, b) {
      if (a[0] === null || b[0] === null) { if (a[0] !== b[0]) return a[0] === null ? 1 : -1; } // blanks always last
      else if (a[0] !== b[0]) return (a[0] < b[0] ? -1 : 1) * d;
      return a[1].name.localeCompare(b[1].name, undefined, { sensitivity: "base" });
    }).map(function (x) { return x[1]; });
  }

  /** Old enough for a 2017 event or not: a mark and a word, never colour alone. The event's name shows on phones only. */
  function old(p, key, name) {
    return '<td class="ev ' + key + '">' + (!p.birthday ? '<span class="none">–</span>' : p[key] ? "✓ Yes" : '<span class="none">✗ No</span>') + '<span class="evname">' + name + "</span></td>";
  }
  /** The teams a player has played official matches for, newest first (src/history.ts). Opens under their row. */
  function teamsRow(p) {
    var some = p.played && p.played.length;
    return '<tr class="det"><td colspan="' + COLS.length + '"><h3>Teams ' + esc(p.name) + " has played for</h3>" + (!some ? '<p class="none">No official matches yet.</p>' :
      '<ul class="tpf">' + p.played.map(function (t) {
        return "<li><b>" + window.Brand.label(t.team) + '</b><span class="none">' + esc(t.competition) + "</span><span>Matches " + t.won + "–" + t.lost + "</span><span>Maps " + t.mapsWon + "–" + t.mapsLost + (t.mapsDrawn ? ", " + t.mapsDrawn + " drawn" : "") + "</span></li>";
      }).join("") + "</ul>") + "</td></tr>";
  }
  function row(p, sim) {
    var a = age(p, sim), none = '<span class="none">–</span>', t = window.Brand.byName(p.club);
    return '<tr' + (t && window.Brand.isFollowed(t.id) ? ' class="followed"' : "") + '><th scope="row"><button type="button" class="pn" data-open="' + esc(p.id) + '" aria-expanded="' + (open === p.id) + '">' + esc(p.name) + "</button></th>" +
      '<td class="role"><span aria-hidden="true">' + esc(roleEmoji[p.role] || "") + "</span> " + esc(p.role) + "</td>" +
      '<td class="nation"><span aria-hidden="true">' + esc(p.flag) + "</span>&nbsp;" + esc(p.nation) + "</td>" +
      '<td class="region">' + esc(window.Brand.region(p.region)) + "</td>" +
      '<td class="age"' + (p.birthday ? ' title="Born ' + esc(day(p.birthday)) + '"' : "") + ">" + (a === null ? none : a) + "</td>" +
      '<td class="team">' + (p.club ? window.Brand.label(p.club) : '<span class="none">No team</span>') + "</td>" +
      '<td class="heroes">' + (p.heroes.length ? esc(p.heroes.join(", ")) : none) + "</td>" +
      '<td class="season">' + (p.season ? esc(p.season) + (p.from ? '<span class="from">from ' + esc(day(p.from)) + "</span>" : "") : none) + "</td>" + old(p, "contenders", "Contenders Season 1") + old(p, "olympics", "Olympics") + "</tr>" + (open === p.id ? teamsRow(p) : "");
  }

  /** Redraws the rows, the count and the sort marks. The filter bar stays as it is, so typing never loses its place. */
  function update() {
    var sim = window.SimClock ? window.SimClock.at(Date.now()) : null, q = plain(state.q.trim());
    var pool = state.free ? players.filter(isFree) : players;
    var list = sorted(pool.filter(function (p) {
      return (!q || plain(p.name).indexOf(q) >= 0) && (!state.role || p.role === state.role) && (!state.region || p.region === state.region) && (!state.season || p.season === state.season) && (!state.event || p[state.event]);
    }));
    dir.querySelector("tbody").innerHTML = list.map(function (p) { return row(p, sim); }).join("") || '<tr><td class="none" colspan="' + COLS.length + '">No players match.</td></tr>';
    dir.querySelector(".count").textContent = (list.length === pool.length ? list.length : list.length + " of " + pool.length) + (state.free ? " eligible free agents" : " players");
    dir.querySelector(".free").setAttribute("aria-checked", String(state.free));
    dir.querySelectorAll(".ptable > thead th").forEach(function (th) {
      th.setAttribute("aria-sort", th.dataset.col === state.sort ? (state.dir > 0 ? "ascending" : "descending") : "none");
    });
    document.getElementById("psort").value = state.sort;
  }

  function select(id, label, all, options, cls) {
    return "<label" + (cls ? ' class="' + cls + '"' : "") + ">" + label + ' <select id="' + id + '">' + (all ? '<option value="">' + all + "</option>" : "") +
      options.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + "</option>"; }).join("") + "</select></label>";
  }
  function same(x) { return [x, x]; }

  function build() {
    intro.textContent = "Eligible free agents were born before August 18, 2004 and are not on an Overwatch League (OWL) team. A player can join once they turn 18, during a season too. After 2023 the Overwatch Champions Series (OWCS) stands in for the league. For the 2017 events, players had to be 13: by May 9 for the Olympics, and before August 19 for Contenders Season 1. Select a player for the teams they have played for.";
    dir.innerHTML = '<div class="pfilters"><button type="button" class="free" role="switch" aria-checked="false">Eligible free agents</button>' +
      '<label class="search">Search <input type="search" id="pq" placeholder="Player name" autocomplete="off"></label>' +
      select("prole", "Role", "All roles", ROLES.map(same)) + select("pregion", "Region", "All regions", REGIONS.map(function (r) { return [r, window.Brand.region(r)]; })) +
      select("pseason", "First eligible season", "All seasons", seasons.map(same)) +
      select("pevent", "Old enough for", "Show everyone", COLS.slice(-2)) + select("psort", "Sort by", "", COLS, "sortsel") + "</div>" +
      '<p class="count" role="status"></p><div class="wrap" tabindex="0" role="region" aria-label="Player directory"><table class="ptable"><thead><tr>' +
      COLS.map(function (c) { return '<th scope="col" data-col="' + c[0] + '"><button type="button">' + c[1] + "</button></th>"; }).join("") +
      "</tr></thead><tbody></tbody></table></div>";
    dir.querySelector(".free").addEventListener("click", function () {
      state.free = !state.free;
      history.replaceState(null, "", state.free ? "?free=1" : location.pathname);
      update();
    });
    document.getElementById("pq").addEventListener("input", function (e) { state.q = e.target.value; update(); });
    [["prole", "role"], ["pregion", "region"], ["pseason", "season"], ["pevent", "event"]].forEach(function (x) {
      document.getElementById(x[0]).addEventListener("change", function (e) { state[x[1]] = e.target.value; update(); });
    });
    document.getElementById("psort").addEventListener("change", function (e) { state.sort = e.target.value; state.dir = 1; update(); });
    dir.querySelector("thead").addEventListener("click", function (e) {
      var th = e.target.closest("th");
      if (!th) return;
      if (state.sort === th.dataset.col) state.dir = -state.dir; else { state.sort = th.dataset.col; state.dir = 1; }
      update();
    });
    dir.querySelector("tbody").addEventListener("click", function (e) {
      var b = e.target.closest(".pn");
      if (!b) return;
      open = open === b.dataset.open ? null : b.dataset.open;
      var id = b.dataset.open;
      update();
      dir.querySelectorAll(".pn").forEach(function (x) { if (x.dataset.open === id) x.focus(); });
    });
    update();
  }

  Promise.all([fetch("players.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("no players.json"); return r.json(); }), window.Brand.ready]).then(function (res) {
    players = res[0].players; seasons = res[0].seasons; roleEmoji = res[0].roleEmoji;
    build();
    window.addEventListener("prefs", update);
    window.addEventListener("logos", update);
    if (window.SimClock) window.SimClock.ready.then(update);
  }).catch(function () { intro.className = "error"; intro.textContent = "Could not load the players."; });
})();
