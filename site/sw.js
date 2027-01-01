// Keeps logos and hero pictures on the viewer's device (commissioner 2027-01-01), so they are downloaded once and again only
// when replaced (their address carries a fingerprint, ?v=). It touches nothing else: pages, results and data always come from
// the network as usual, and the site does not work offline.
"use strict";
var CACHE = "idaho-pictures-1", PICTURE = /\/(logos|heroes|portraits)\/[^/]+\.png$/;

function hex(b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join(""); }

// Start on the first visit, so the pictures it loads are already kept for the next one.
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url), v = url.searchParams.get("v");
  if (e.request.method !== "GET" || url.origin !== self.location.origin || !v || !PICTURE.test(url.pathname)) return;
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(url.href).then(function (hit) {
      if (hit) return hit;
      return fetch(e.request).then(function (res) {
        if (!res.ok) return res;
        var copy = res.clone();
        // Kept only if it really is the picture that fingerprint names (a deploy can be half way out); older copies go.
        e.waitUntil(copy.clone().arrayBuffer().then(function (b) { return crypto.subtle.digest("SHA-256", b); }).then(function (d) {
          if (hex(d).indexOf(v) !== 0) return;
          return cache.keys().then(function (keys) {
            return Promise.all(keys.filter(function (k) { return new URL(k.url).pathname === url.pathname; }).map(function (k) { return cache.delete(k); }));
          }).then(function () { return cache.put(url.href, copy); });
        }).catch(function () { /* storage full or blocked: nothing is kept */ }));
        return res;
      });
    });
  }).catch(function () { return fetch(e.request); }));
});
