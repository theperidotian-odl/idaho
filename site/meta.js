// The Meta Heroes bar at the top of Live Games (commissioner 2026-12-12): the heroes in the meta for each line-up slot, from
// meta.json (built from the Hero meta tab at deploy time). Names only, in pills; wraps onto more lines on narrow screens.
// Show / Hide is remembered on this device (idaho.metaHidden).
(function () {
  "use strict";
  var KEY = "idaho.metaHidden", ICON = { Damage: "⚔️", Tank: "🛡️", Support: "💉" };
  var el = document.getElementById("metabar");
  if (!el) return;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function hidden() { try { return localStorage.getItem(KEY) === "1"; } catch (e) { return false; } }
  function setHidden(v) { try { if (v) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch (e) { /* private mode */ } }
  var slots = [];
  function draw() {
    var off = hidden();
    el.hidden = !slots.length;
    el.className = "metabar" + (off ? " off" : "");
    el.innerHTML = '<div class="mhead"><h2 id="meta-h">Meta Heroes</h2><button type="button" class="hide" aria-expanded="' + String(!off) + '" aria-controls="meta-body">' + (off ? "Show" : "Hide") + "</button></div>" +
      '<div class="mbody" id="meta-body"' + (off ? " hidden" : "") + ">" + slots.map(function (s) {
        var role = s.slot.split(" ")[0];
        return '<div class="mslot"><span class="mlabel"><span aria-hidden="true">' + (ICON[role] || "") + "</span> " + esc(s.slot) + "</span>" +
          (s.heroes.length ? s.heroes.map(function (h) { return '<span class="hero">' + esc(h) + "</span>"; }).join("") : '<span class="muted">None</span>') + "</div>";
      }).join("") + "</div>";
  }
  el.addEventListener("click", function (e) { if (e.target.closest("button.hide")) { setHidden(!hidden()); draw(); } });
  fetch("meta.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
    .then(function (j) { slots = (j && j.slots) || []; draw(); });
})();
