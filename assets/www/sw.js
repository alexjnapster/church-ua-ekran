/* Church UA Екран: offline start for /ekran/ (browser, MSX, Cast receiver page).
   KIOSK-OFFLINE-START-01. The screen already keeps a week of data in localStorage; this worker keeps the page itself,
   so a TV that is switched on while the internet is down still opens the screen instead of an MSX load error.
   Scope is /ekran/ only, never the Church UA app (its own /sw.js). Network first: the cache is used only when the
   network fails, answers 5xx, or is slower than 4 s on a page that is already cached. ES5, no async/await. */
var CACHE = "cuk-ekran-v1";
var BASE = self.location.pathname.replace(/[^\/]*$/, "");
var FILES = ["index.html", "app.js", "app.css", "qrcode.js", "books.js", "demo.js", "alert-state.js", "msx.js",
  "fonts/manrope-cyrillic-wght-normal.woff2", "fonts/manrope-latin-wght-normal.woff2",
  "fonts/lora-cyrillic-wght-normal.woff2", "fonts/lora-latin-wght-normal.woff2",
  "fonts/lora-cyrillic-wght-italic.woff2", "fonts/lora-latin-wght-italic.woff2"];
var SLOW_MS = 4000;

function keyOf(url) { var u = new URL(url, self.location.href); return u.origin + u.pathname; }
function keep(key, r) {
  if (!r || !r.ok || r.type !== "basic") return;
  var c = r.clone();
  caches.open(CACHE).then(function (cache) { return cache.put(key, c); }).catch(function () {});
}
function cached(key) {
  return caches.open(CACHE).then(function (cache) { return cache.match(key); }).catch(function () { return null; });
}

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (cache) {
    // one file failing (a font on a flaky link) must not stop the rest from being kept
    return Promise.all(FILES.map(function (f) {
      var url = BASE + f;
      return fetch(new Request(url, { cache: "reload" })).then(function (r) {
        if (r.ok) return cache.put(keyOf(url), r);
      }).catch(function () {});
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.filter(function (n) { return /^cuk-ekran-/.test(n) && n !== CACHE; })
      .map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (e) {
  var req = e.request, u = new URL(req.url);
  if (req.method !== "GET" || u.origin !== self.location.origin || u.pathname.indexOf(BASE) !== 0) return;
  if (u.pathname === BASE + "sw.js") return;
  var key = u.origin + u.pathname;
  e.respondWith(new Promise(function (resolve) {
    var done = false;
    function give(r) { if (!done && r) { done = true; resolve(r); } }
    function fallback(r) { cached(key).then(function (c) { give(c || r || Response.error()); }); }
    fetch(req).then(function (r) {
      if (r.status >= 500) return fallback(r);
      keep(key, r);
      give(r);
    }, function () { fallback(null); });
    setTimeout(function () { if (!done) cached(key).then(function (c) { if (c) give(c); }); }, SLOW_MS);
  }));
});
