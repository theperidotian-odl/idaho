// Player map rating (commissioner, 2026-12-27): how a player did on one map, where 1.00 is an average map for their role.
// A PUBLIC formula from the published stats only (never the Command Center's role weights or ratings), so anyone can work it
// out from the box score. Each stat per 10 minutes is divided by the role's average (Contenders Season 0, all 214 maps), so a
// support's healing counts as much as a damage player's elims; deaths count the other way (fewer is better). Each part is
// capped at 2.5 times average, the parts are added with the role's weights, and the map's winners get +0.05 and its losers
// -0.05 (a drawn map: nothing), so the average stays 1.00.
// Each competition is rated against its own averages (commissioner, 2026-12-28), so 1.00 stays an average map even when the
// game gets faster or slower: Contenders Season 0 keeps the fixed averages below; a later competition gets its own from its
// finished official maps (src/rating.ts adds them to this file on every deploy). Until a competition has many maps, its
// averages lean on Season 0's (as if it had 20 Season 0 maps too), so the first maps don't swing. Once a competition ends,
// its averages stop changing, so its ratings are fixed for good.
// (Before 2026-12-28: the Season 0 averages were used for every competition.) Used by the Stats, Live Games and Archive pages,
// the player pop-up, and by src/rating.ts for the stats data and the Discord posts (one copy of the formula).
(function (root) {
  "use strict";
  var ROLE = ["Damage", "Damage", "Tank", "Tank", "Support", "Support"];
  // Per 10 minutes: elims, assists, deaths, damage, healing, mitigated.
  var AVG = {
    Damage: [15.6, 9.0, 5.7, 7995, 1435, 2914],
    Tank: [15.6, 11.1, 6.0, 7051, 846, 13196],
    Support: [11.1, 9.4, 5.6, 4021, 8331, 1313]
  };
  // How much each stat counts for the role (each row adds up to 1).
  var WEIGHT = {
    Damage: [0.30, 0.10, 0.20, 0.30, 0.05, 0.05],
    Tank: [0.20, 0.15, 0.20, 0.15, 0.00, 0.30],
    Support: [0.15, 0.20, 0.20, 0.10, 0.35, 0.00]
  };
  var CAP = 2.5, WIN = 0.05;
  // A competition's own averages, by its name ("Contenders Season 1"); a competition not listed uses AVG.
  var BASE = {};
  function base(comp) { return (comp && BASE[comp]) || AVG; }
  function setBase(b) { BASE = b || {}; }

  /** One player's rating from their map totals [E, A, D, damage, healing, mitigated], the map's minutes and the result
   *  (1 won, -1 lost, 0 drawn), against the competition's averages. Rounded to two decimals. */
  function rate(role, v, minutes, result, comp) {
    var a = base(comp)[role], w = WEIGHT[role], t = 0, per = 10 / Math.max(1, minutes);
    for (var k = 0; k < 6; k++) {
      var q = k === 2 ? 2 - (v[2] * per) / a[2] : (v[k] * per) / a[k];
      t += w[k] * Math.min(CAP, Math.max(0, q));
    }
    t += WIN * result;
    return Math.round(Math.max(0, t) * 100) / 100;
  }
  /** Every player's rating on a finished map of a competition: [team 1's six, team 2's six], in line-up order. */
  function ofMap(x, comp) {
    var min = (x.e - x.s) / 60000, out = [[], []];
    for (var s = 0; s < 2; s++) for (var i = 0; i < 6; i++) {
      var v = [0, 0, 0, 0, 0, 0];
      (x.f || []).forEach(function (f) { for (var k = 0; k < 6; k++) v[k] += f[2 + (s * 6 + i) * 6 + k]; });
      out[s].push(rate(ROLE[i], v, min, x.w === 0 ? 0 : x.w === s + 1 ? 1 : -1, comp));
    }
    return out;
  }
  /** The average of some ratings, to two decimals (null when there are none). */
  function avg(list) {
    if (!list.length) return null;
    var t = 0; list.forEach(function (r) { t += r; });
    return Math.round((t / list.length) * 100) / 100;
  }
  function fmt(r) { return r === null || r === undefined ? "–" : r.toFixed(2); }
  /** A short "good / average / rough" word for screen readers and colorblind viewers. */
  function word(r) { return r >= 1.15 ? "great" : r >= 0.9 ? "average" : "rough"; }
  root.Rating = { ROLE: ROLE, AVG: AVG, base: base, setBase: setBase, WEIGHT: WEIGHT, CAP: CAP, WIN: WIN, rate: rate, ofMap: ofMap, avg: avg, fmt: fmt, word: word };
})(typeof window !== "undefined" ? window : globalThis);
