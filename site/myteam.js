// My Team: a manager enters their team's private code, the manager sign-in (apps-script/Managers.gs, on the Command Center)
// checks it, and the page shows that team's players. For now a manager sees age and signature heroes only (commissioner,
// 2026-12-23). The code stays in this tab, or on this device when "Remember on this device" is ticked.
(function () {
  "use strict";
  var KEY = "idaho.mgrcode"; // "idaho." because every league's site shares this address's storage
  var ROLE_ORDER = { Damage: 0, Tank: 1, Support: 2 }, ROLE_EMOJI = { Tank: "🛡️", Damage: "⚔️", Support: "💉" };
  var box = document.getElementById("myteam"), url = "", team = null, busy = false, msg = "";
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  function saved() { try { return sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function forget() { try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); } catch (e) { /* private mode */ } }
  function keep(code, remember) {
    forget();
    try { (remember ? localStorage : sessionStorage).setItem(KEY, code); } catch (e) { /* private mode: signed in until the page closes */ }
  }

  // text/plain keeps this a "simple" request, so the browser sends it to Apps Script without asking first (CORS).
  function ask(code) {
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 30000);
    return fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "team", code: code }), signal: stop.signal })
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, error: "Couldn't reach the sign-in service. Try again in a minute." }; })
      .then(function (r) { clearTimeout(timer); return r; });
  }
  /** `remember` is the manager's choice on the form. Signing in with a saved code leaves it out, so what is saved stays as it is. */
  function signIn(code, remember) {
    busy = true; msg = ""; draw();
    ask(code).then(function (r) {
      busy = false;
      if (r.ok) { team = r.team; if (remember !== undefined) keep(code, remember); }
      else { msg = r.error; if (r.signedOut && remember === undefined) { forget(); msg = "Your saved code no longer works. Ask the commissioner for a new one."; } }
      draw();
      var next = document.getElementById(team ? "mgrteam" : "mgrcode");
      if (next && remember !== undefined) next.focus();
    });
  }

  /** Whole years on the simulation date, or null when either date is unknown. */
  function age(birthday) {
    var sim = window.SimClock ? window.SimClock.at(Date.now()) : null;
    if (sim === null || !/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return null;
    var now = new Date(sim).toISOString().slice(0, 10);
    return +now.slice(0, 4) - +birthday.slice(0, 4) - (now.slice(5) < birthday.slice(5) ? 1 : 0);
  }

  function form() {
    return '<form class="mgr-form" id="mgrform"><label class="mgr-code">Manager code <input id="mgrcode" autocomplete="off" autocapitalize="characters" spellcheck="false" required' +
      (msg ? ' aria-describedby="mgrmsg"' : "") + "></label>" +
      '<label class="mgr-rem"><input type="checkbox" id="mgrrem"> Remember on this device</label>' +
      '<button type="submit" class="btn">Sign in</button></form>' +
      (msg ? '<p class="error" id="mgrmsg" role="alert">' + esc(msg) + "</p>" : "") +
      '<p class="muted">Managers of Contenders and national teams get a private code from the commissioner. Don\'t tick “Remember on this device” on a shared computer.</p>';
  }
  function view() {
    var none = '<span class="muted">–</span>', B = window.Brand;
    var list = team.players.slice().sort(function (a, b) { return (ROLE_ORDER[a.role] - ROLE_ORDER[b.role]) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }); });
    return '<section class="mgr-team" aria-labelledby="mgrteam"><div class="mgr-head" style="' + B.cardStyle(team.id) + '">' +
      (B.hasLogo(team.id) ? '<span class="lcell" style="background:' + (B.logoBg(team.id) || "#ffffff") + '">' + B.mark(team.id) + "</span>" : B.mark(team.id)) +
      '<h3 id="mgrteam" tabindex="-1">' + esc(team.name) + '</h3><span class="tcode">' + esc(team.id) + "</span></div>" +
      '<table class="mgr-table"><thead><tr><th scope="col">Player</th><th scope="col">Role</th><th scope="col">Age</th><th scope="col">Signature heroes</th></tr></thead><tbody>' +
      (list.map(function (p) {
        var a = age(p.birthday);
        return '<tr><th scope="row">' + esc(p.name) + '</th><td class="role"><span aria-hidden="true">' + esc(ROLE_EMOJI[p.role] || "") + "</span> " + esc(p.role) + "</td><td>" + (a === null ? none : a) +
          '</td><td class="heroes">' + (p.heroes.length ? esc(p.heroes.join(", ")) : none) + "</td></tr>";
      }).join("") || '<tr><td colspan="4" class="muted">No players yet.</td></tr>') + "</tbody></table></section>" +
      '<p class="muted">To sign a player, ask the commissioner in Discord.</p><p><button type="button" class="btn" id="mgrout">Sign out</button></p>';
  }

  function draw() {
    if (!url) { box.innerHTML = '<p class="muted">Manager sign-in isn\'t switched on yet.</p>'; return; }
    if (busy) { box.innerHTML = '<p class="muted" role="status">Signing in…</p>'; return; }
    box.innerHTML = team ? view() : form();
    if (team) document.getElementById("mgrout").addEventListener("click", function () { forget(); team = null; msg = ""; draw(); document.getElementById("mgrcode").focus(); });
    else document.getElementById("mgrform").addEventListener("submit", function (e) {
      e.preventDefault();
      var code = document.getElementById("mgrcode").value.trim();
      if (code) signIn(code, document.getElementById("mgrrem").checked);
    });
  }
  function redraw() { if (team) draw(); } // never while the form is being filled in

  Promise.all([fetch("site.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }), window.Brand.ready]).then(function (res) {
    url = res[0].managerUrl || "";
    var code = saved();
    if (url && code) signIn(code); else draw();
    window.addEventListener("prefs", redraw);
    window.addEventListener("logos", redraw);
    if (window.SimClock) window.SimClock.ready.then(redraw);
  });
})();
