/* Church UA Екран — the kiosk app. Talks to Church UA with the same anonymous hall-screen calls as churches.tools/tv
   (create_pair_code → touch_screen → get_screen_feed / get_screen_live), so a screen is added in Church UA →
   «Екрани» → «Додати екран» with the code this app shows. Everything it has seen is kept on the device and shown
   offline. ES2017 only: old TV boxes run Chrome 60-era WebViews. */
(function () {
  "use strict";
  if (window.__kioskTooOld) return;

  // ------------------------------------------------------------------ config
  var ORIGIN = "https://churches.tools";
  var SUPA_URL = "https://gjiadsltclozsvtffaay.supabase.co";
  var SUPA_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdqaWFkc2x0Y2xvenN2dGZmYWF5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg2NjYzNjQsImV4cCI6MjA5NDI0MjM2NH0.WeLdGs0ZxojCZ27Ghu4_qvo6LyWbT35uBowU4KJj9jg";
  var PAIR_POLL_MS = 5000;
  var FEED_POLL_MS = 60000;
  var LIVE_FAST_MS = 2000, LIVE_FLAGGED_MS = 10000, LIVE_IDLE_MS = 30000, LIVE_STALE_MS = 60000;
  var RETRY_MS = [5000, 10000, 20000, 40000, 60000, 120000, 300000];
  var LEAD_BEFORE_MS = 30 * 60000, AFTER_MS = 60 * 60000, DEFAULT_SERVICE_MS = 90 * 60000, MIN_SERVICE_MS = 30 * 60000;
  var SLIDE_MS = { welcome: 14000, week: 16000, events: 15000, ann: 13000, give: 15000, birthdays: 12000, prayers: 14000, newcomer: 14000, item: 15000, poll: 20000, verse: 15000, reading: 15000, guest: 16000, glance: 14000, celebrate: 14000, stream: 16000, closing: 18000 };

  var Q = (function () { var o = {}; location.search.replace(/[?&]([^=&]+)=?([^&]*)/g, function (_, k, v) { o[k] = decodeURIComponent(v); }); return o; })();
  var NATIVE = window.KioskNative || null;
  // the web copy says which release it is (publish-web.sh adds ?v= to every script)
  var WEB_VER = (function () { var l = document.getElementsByTagName("script"); for (var i = 0; i < l.length; i++) { var m = /app\.js\?v=([\d.]+)/.exec(l[i].src || ""); if (m) return m[1]; } return ""; })();
  var TIME_SHIFT = Q.at ? Date.parse(Q.at) - Date.now() : 0;
  function now() { return Date.now() + TIME_SHIFT; }

  // ------------------------------------------------------------------ small helpers
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function isObj(v) { return v && typeof v === "object" && !Array.isArray(v); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function plural(n, one, few, many) { var a = Math.abs(n) % 100, b = a % 10; if (a > 10 && a < 20) return many; if (b > 1 && b < 5) return few; if (b === 1) return one; return many; }
  function money(n) { return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " ₴"; }

  // KIOSK-BIRTHDAY-FRESH-01: names of people with a birthday are never saved on the screen, and leave it when the connection is lost:
  // somebody may have taken their permission back meanwhile. Only a fresh answer from Church UA brings them up again.
  // (written out by hand: older TV browsers have no ready copy function)
  function copyWith(o, more) { var r = {}, k; for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k]; for (k in more) r[k] = more[k]; return r; }
  function withoutFeedBirthdays(feed) {
    return isObj(feed) && Array.isArray(feed.birthdays) && feed.birthdays.length
      ? copyWith(feed, { birthdays: null }) : feed;
  }
  function birthdaysInExtras(extras) {
    return isObj(extras) && Array.isArray(extras.celebrations)
      ? extras.celebrations.filter(function (item) { return isObj(item) && item.kind === "birthday"; }) : [];
  }
  function withoutExtraBirthdays(extras) {
    if (!birthdaysInExtras(extras).length) return extras;
    return copyWith(extras, {
      celebrations: extras.celebrations.filter(function (item) { return !isObj(item) || item.kind !== "birthday"; })
    });
  }
  function safeScreenSnapshot(k, row) {
    if (!isObj(row)) return row;
    if (k === "feed") {
      var feed = withoutFeedBirthdays(row.feed);
      if (feed !== row.feed) return copyWith(row, { feed: feed });
    }
    if (k === "extras") {
      var extras = withoutExtraBirthdays(row.extras);
      if (extras !== row.extras) return copyWith(row, { extras: extras });
    }
    return row;
  }

  var store = {
    get: function (k) {
      try {
        var v = NATIVE && NATIVE.load ? NATIVE.load(k) : localStorage.getItem("cuk." + k);
        var row = v == null ? null : JSON.parse(v), safe = safeScreenSnapshot(k, row);
        if (safe !== row) store.set(k, safe);
        return safe;
      } catch (e) { return null; }
    },
    set: function (k, v) {
      var s = v == null ? null : JSON.stringify(safeScreenSnapshot(k, v));
      try { if (NATIVE && NATIVE.save) { NATIVE.save(k, s); return; } } catch (e) { /* fall through */ }
      try { if (s == null) localStorage.removeItem("cuk." + k); else localStorage.setItem("cuk." + k, s); } catch (e) { /* quota */ }
    }
  };

  // time in the congregation's zone
  // the church's time zone from Church UA; a screen can be set to another one in its settings («Часовий пояс»)
  function tz() { return (S.prefs && S.prefs.tz) || (S.feed && S.feed.congregation && S.feed.congregation.timezone) || "Europe/Kyiv"; }
  var fmtCache = {};
  function fmt(locale, opts) {
    var key = locale + JSON.stringify(opts) + tz();
    if (!fmtCache[key]) {
      var o = {}; for (var k in opts) o[k] = opts[k];
      o.timeZone = tz();
      try { fmtCache[key] = new Intl.DateTimeFormat(locale, o); } catch (e) { delete o.timeZone; fmtCache[key] = new Intl.DateTimeFormat(locale, o); }
    }
    return fmtCache[key];
  }
  function hhmm(ms) { var p = fmt("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ms)); return p.replace(/^24/, "00"); }
  function dayKey(ms) { return fmt("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms)); }
  function wdIdx(ms) { return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(fmt("en-US", { weekday: "short" }).format(new Date(ms))); }
  function dayNum(ms) { return parseInt(fmt("en-GB", { day: "numeric" }).format(new Date(ms)), 10); }
  function monthShort(ms) { return fmt("uk-UA", { month: "short" }).format(new Date(ms)).replace(/\.$/, ""); }
  function longDate(ms) { return fmt("uk-UA", { weekday: "long", day: "numeric", month: "long" }).format(new Date(ms)); }
  function minOfDay(ms) { var t = hhmm(ms).split(":"); return +t[0] * 60 + +t[1]; }
  // WEEK OFFLINE: a saved feed may be days old. Each minute, drop events that are over and recount upcoming dates and
  // other celebrations from their day and month, so a screen without internet for a week still tells the truth.
  function daysUntilDM(day, month, t) {
    var k = dayKey(t).split("-"), y = +k[0], today = Date.UTC(y, +k[1] - 1, +k[2]), d = Date.UTC(y, month - 1, day);
    if (d < today) d = Date.UTC(y + 1, month - 1, day);
    return Math.round((d - today) / 86400000);
  }
  function freshenList(list, t, keepDays) {
    if (!Array.isArray(list)) return { list: list, ch: false };
    var ch = false, out = [];
    list.forEach(function (c) {
      if (!isObj(c)) return;
      if (c.starts_at) {
        var a = Date.parse(c.starts_at), b = Date.parse(c.ends_at), end = isFinite(b) && b > a ? b : a + 3 * 3600000;
        if (isFinite(a) && end <= t) { ch = true; return; }
      } else if (c.day && c.month) {
        var du = daysUntilDM(+c.day, +c.month, t);
        if (du > keepDays) { ch = true; return; }
        if (c.days_until !== du || c.is_today !== (du === 0)) { c.days_until = du; c.is_today = du === 0; ch = true; }
      }
      out.push(c);
    });
    return { list: out, ch: ch };
  }
  function freshen(t) {
    var ch = false, f = S.feed, r;
    if (S.demo) return false;
    if (isObj(f)) {
      r = freshenList(f.events, t, 0); f.events = r.list; ch = ch || r.ch;
      r = freshenList(f.birthdays, t, 7); f.birthdays = r.list; ch = ch || r.ch;
      if (isObj(f.next_week)) { r = freshenList(f.next_week.events, t, 0); f.next_week.events = r.list; ch = ch || r.ch; }
    }
    if (isObj(S.extras)) { r = freshenList(S.extras.celebrations, t, 7); S.extras.celebrations = r.list; ch = ch || r.ch; }
    return ch;
  }
  function savedWhen(at, t) { if (dayKey(at) === dayKey(t)) return "від " + hhmm(at); var k = dayKey(at).split("-"); return k[2] + "." + k[1] + " о " + hhmm(at); }
  var MONTHS_GEN = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"];
  var WD_SHORT = ["Нд", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
  var WD_LONG = ["Неділя", "Понеділок", "Вівторок", "Середа", "Четвер", "П’ятниця", "Субота"];
  function trimTime(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ""); return m ? pad2(+m[1]) + ":" + m[2] : ""; }

  // ------------------------------------------------------------------ network
  var httpSeq = 0, httpWait = {};
  window.__nativeHttp = function (id, status, text) {
    var cb = httpWait[id]; delete httpWait[id];
    if (cb) cb({ status: status, text: text });
  };
  function http(method, url, headers, body) {
    if (NATIVE && NATIVE.http) {
      return new Promise(function (resolve) {
        var id = "h" + (++httpSeq);
        var timer = setTimeout(function () { if (httpWait[id]) { delete httpWait[id]; resolve({ status: 0, text: "" }); } }, 30000);
        httpWait[id] = function (r) { clearTimeout(timer); resolve(r); };
        NATIVE.http(id, method, url, JSON.stringify(headers || {}), body || "");
      });
    }
    if (typeof fetch !== "function") return xhr(method, url, headers, body);
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var t = ctl ? setTimeout(function () { ctl.abort(); }, 20000) : 0;
    return fetch(url, { method: method, headers: headers, body: body || undefined, cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.text().then(function (x) { clearTimeout(t); return { status: r.status, text: x }; }); })
      .catch(function () { clearTimeout(t); return { status: 0, text: "" }; });
  }
  // older TV engines (MSX on webOS 3, Tizen 3: before Chrome 42) have no fetch
  function xhr(method, url, headers, body) {
    return new Promise(function (resolve) {
      var x = new XMLHttpRequest(), done = false;
      function end(st, tx) { if (!done) { done = true; resolve({ status: st, text: tx }); } }
      try {
        x.open(method, url, true); x.timeout = 20000;
        for (var h in headers) x.setRequestHeader(h, headers[h]);
        x.onload = function () { end(x.status, x.responseText || ""); };
        x.onerror = x.ontimeout = x.onabort = function () { end(0, ""); };
        x.send(body || null);
      } catch (e) { end(0, ""); }
      setTimeout(function () { try { x.abort(); } catch (e) {} end(0, ""); }, 21000);
    });
  }
  function parse(r) { try { return JSON.parse(r.text); } catch (e) { return null; } }
  function rpc(fn, extra) {
    if (S.demo) return Promise.resolve(null);
    var body = { _token: S.token }; if (extra) for (var k in extra) body[k] = extra[k];
    return http("POST", SUPA_URL + "/rest/v1/rpc/" + fn, { apikey: SUPA_KEY, Authorization: "Bearer " + SUPA_KEY, "Content-Type": "application/json", Accept: "application/json" }, JSON.stringify(body))
      .then(function (r) { return { ok: r.status >= 200 && r.status < 300, status: r.status, net: r.status === 0, body: parse(r) }; });
  }

  // ------------------------------------------------------------------ state
  var S = {
    token: null, phase: "boot", pair: null, feed: null, feedAt: 0, lastOk: 0, offline: false, failures: 0,
    live: null, liveRev: null, liveAt: 0,
    screen: "hall", menu: false, demo: false,
    songs: { index: null, all: {}, book: store.get("book") || null, typed: "", sync: null },
    cover: null, dock: false, quick: null,
    prefs: store.get("prefs") || {}, device: null
  };
  try { S.device = NATIVE && NATIVE.info ? JSON.parse(NATIVE.info()) : null; } catch (e) { S.device = null; }
  S.demo = Q.demo === "1" || !!S.prefs.demo;

  function newToken() {
    var b = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(b);
    var s = ""; for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }

  // ------------------------------------------------------------------ pairing & feed controller
  var timers = {};
  var birthdayRevision = 0;
  var feedRequest = 0, lastFeedResponse = 0, extrasRequest = 0, lastExtrasResponse = 0;
  function later(name, fn, ms) { clearTimeout(timers[name]); timers[name] = setTimeout(fn, ms); }
  function stopAll() { for (var k in timers) clearTimeout(timers[k]); }

  // a link from Church UA («Відкрити екран тут», Cast) carries the screen's token after #t=, kept out of server logs
  function adoptToken(t) {
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(t || "")) return false;
    if (store.get("token") !== t) { store.set("token", t); store.set("feed", null); store.set("live", null); }
    return true;
  }
  // Google Cast: churches.tools/cast/receiver.html loads the CAF receiver SDK before this file. The Church UA
  // sender asks {type:"hello"} and, only for a TV with no working screen, sends {type:"screen", token} (a new link screen).
  // A first start waits for it 6 s at most, then shows the usual code as a fallback
  var CAST_NS = "urn:x-cast:ua.church.screen";
  function castBoot(go) {
    var fw = window.cast && window.cast.framework;
    if (!fw || !fw.CastReceiverContext) return false;
    var ctx = fw.CastReceiverContext.getInstance(), started = false;
    var begin = function () { if (!started) { started = true; go(); } };
    ctx.addCustomMessageListener(CAST_NS, function (ev) {
      var d = ev && ev.data;
      if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = null; } }
      if (!isObj(d)) return;
      if (d.type === "hello") {
        // the sender asks first, so a Chromecast that already shows a screen keeps it and no new screen is made
        var ok = !!store.get("token") && S.phase !== "pairing" && S.phase !== "revoked";
        try { ctx.sendCustomMessage(CAST_NS, ev.senderId, { type: "state", paired: ok, name: S.feed && S.feed.screen ? S.feed.screen.name || "" : "" }); } catch (e) {}
      } else if (d.type === "screen") {
        var was = store.get("token");
        if (!adoptToken(String(d.token || ""))) return;
        if (started && was !== d.token) { location.reload(); return; }
        begin();
      } else if (d.type === "key" && typeof d.key === "string" && started) {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: d.key, bubbles: true }));
      }
    });
    var o = new fw.CastReceiverOptions();
    o.disableIdleTimeout = true; o.skipPlayersLoad = true; o.statusText = "Church UA Екран";
    o.customNamespaces = {}; o.customNamespaces[CAST_NS] = fw.system.MessageType.JSON;
    try { ctx.start(o); } catch (e) { begin(); return true; }
    document.body.classList.add("cast");
    if (store.get("token")) begin(); else setTimeout(begin, 6000);
    return true;
  }

  function start() {
    if (S.demo) { startDemo(); return; }
    var hm = /[#&]t=([A-Za-z0-9_-]+)/.exec(location.hash || "");
    if (hm && adoptToken(hm[1])) { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {} }
    S.token = store.get("token");
    var cached = store.get("feed");
    if (S.token && cached && cached.token === S.token && cached.feed) {
      S.feed = cached.feed; S.feedAt = cached.at || 0; S.phase = "active"; S.lastOk = cached.at || 0;
      var lv = store.get("live"); if (lv && lv.token === S.token) { S.live = lv.live; S.liveAt = lv.at; }
      // Restore the church's place and non-birthday celebrations. Birthdays and live parts need a fresh response.
      var cx = store.get("extras"); if (cx && cx.token === S.token && isObj(cx.extras)) { S.extras = { v: cx.extras.v, place: cx.extras.place || null, celebrations: cx.extras.celebrations || [], stream: null, presentation: null, quiz: null }; S.extrasAt = cx.at || 0; }
      freshen(now());
      applyLook(); render();
    }
    if (!S.token) { S.token = newToken(); store.set("token", S.token); }
    if (S.phase === "active") { pollFeed(); pollLive(); }
    else touch(true);
  }

  function beginPairing() {
    S.phase = "pairing"; S.pair = null; render();
    rpc("create_pair_code").then(function (r) {
      if (S.phase !== "pairing") return;
      if (r.ok && isObj(r.body) && /^[A-Z2-9]{6}$/.test(String(r.body.code || "").toUpperCase())) {
        S.pair = { code: String(r.body.code).toUpperCase(), expiresAt: Date.parse(r.body.expires_at) || Date.now() + 600000, shownAt: Date.now() };
        S.offline = false; render();
        later("pair", touchPending, pairPoll());
        return;
      }
      var msg = isObj(r.body) && typeof r.body.message === "string" ? r.body.message : "";
      if (msg.indexOf("SCREEN_TOKEN_IN_USE") >= 0) { S.phase = "active"; pollFeed(); pollLive(); return; }
      if (msg.indexOf("SCREEN_TOKEN_INVALID") >= 0) { S.token = newToken(); store.set("token", S.token); }
      S.offline = r.net; render();
      later("pair", beginPairing, retryDelay(r.net));
    });
  }
  function retryDelay(network) { var i = Math.min(S.failures++, RETRY_MS.length - 1); return RETRY_MS[network ? i : Math.min(i + 1, RETRY_MS.length - 1)] + Math.random() * 3000; }

  // the first check: is this token already a screen?
  function touch(first) {
    rpc("touch_screen").then(function (r) {
      if (!r.ok || !isObj(r.body)) {
        if (first && S.phase !== "active") { S.offline = r.net; S.phase = S.phase === "boot" ? "pairing" : S.phase; render(); }
        later("touch", function () { touch(first); }, retryDelay(r.net)); return;
      }
      S.failures = 0;
      var st = r.body.status;
      if (st === "active") { S.phase = "active"; pollFeed(); pollLive(); }
      else if (st === "revoked") { S.phase = "revoked"; render(); }
      else if (st === "pending") { S.phase = "pairing"; beginPairing(); }
      else beginPairing();
    });
  }
  // the first 3 minutes after a code appears someone is usually scanning it: ask every 1.5 s so the TV switches
  // within a second or two of «Підключити»; after that every 5 s until the code expires
  function pairPoll() { return S.pair && S.pair.shownAt && Date.now() - S.pair.shownAt < 180000 ? 1500 : PAIR_POLL_MS; }
  function touchPending() {
    if (S.phase !== "pairing") return;
    if (S.pair && Date.now() > S.pair.expiresAt - 4000) { beginPairing(); return; }
    rpc("touch_screen").then(function (r) {
      if (S.phase !== "pairing") return;
      var st = r.ok && isObj(r.body) ? r.body.status : null;
      if (st === "active") { S.phase = "active"; S.pair = null; startTour(TOUR_MS); pollFeed(); pollLive(); setTimeout(function () { syncSongs(false); }, 8000); return; }
      if (st === "revoked") { S.phase = "revoked"; render(); return; }
      if (st === "unknown") { beginPairing(); return; }
      S.offline = r.net; renderPairTick();
      later("pair", touchPending, pairPoll());
    });
  }

  function pollFeed() {
    clearTimeout(timers.feed);
    S.feedKick = false;
    var revision = birthdayRevision, request = ++feedRequest, token = S.token;
    rpc("get_screen_feed").then(function (r) {
      if (S.phase !== "active" || token !== S.token || request < lastFeedResponse) return;
      lastFeedResponse = request;
      var b = r.ok ? r.body : null;
      if (isObj(b) && b.status === "revoked") { S.phase = "revoked"; discardBirthdays(); store.set("feed", null); render(); return; }
      if (isObj(b) && b.status === "unknown") { discardBirthdays(); S.token = newToken(); store.set("token", S.token); store.set("feed", null); S.feed = null; beginPairing(); return; }
      if (isObj(b) && b.status === "active" && isFeed(b.feed)) {
        S.failures = 0; S.netFails = 0; S.offline = false; S.serverOnly = false; S.lastOk = Date.now();
        var feed = revision === birthdayRevision ? b.feed : withoutFeedBirthdays(b.feed);
        var changed = !S.feed || S.feed.generated_at !== feed.generated_at;
        var before = (S.feed && S.feed.birthdays) || [];
        var birthdaysChanged = JSON.stringify(before) !== JSON.stringify(feed.birthdays || []);
        S.feed = feed; S.feedAt = Date.now(); relayStart(); micRoomBack(); sessionsSync(b.remote_sessions); signalStart(b.signal);
        // a service window that just began (or a first feed after start) brings the live check forward at once
        if (!S.live && liveIdleMs() < LIVE_IDLE_MS && S.liveNext && S.liveNext - Date.now() > 4500) { S.liveNext = Date.now() + 300; later("live", pollLive, 300); }
        if (changed) { store.set("feed", { token: S.token, feed: feed, at: S.feedAt }); applyRemoteSettings(feed); applyLook(); }
        if (birthdaysChanged && before.length) refreshBirthdaySlides();
        if (changed || birthdaysChanged) render();
        else renderChrome();
        later("feed", pollFeed, (sessionsOpen() ? Math.min(45000, feedInterval()) : feedInterval()) + Math.random() * 5000);
        return;
      }
      if (r.net) suspendBirthdays();
      else discardBirthdays("feed");
      // one lost request is not «no internet»: say so only after two network failures in a row, a minute and a half without news
      if (r.net) S.netFails = (S.netFails || 0) + 1;
      // an HTTP answer (500, 502…) means the internet works and only Church UA is down: say that, not «Без інтернету»
      else if (r.status) S.serverOnly = true;
      S.offline = r.net ? S.netFails >= 3 : S.offline;
      if (r.net && S.netFails >= 2) probeNet();
      renderChrome();
      // never more than 2 minutes between tries: a screen must not stay on old data long after Church UA is back
      later("feed", pollFeed, r.net && S.netFails < 3 ? (S.netFails < 2 ? 6000 : 15000) : Math.min(retryDelay(r.net), 120000));
    });
  }
  // is it the internet or only Church UA? a tiny public answer from Google says which
  function probeNet() {
    http("GET", "https://connectivitycheck.gstatic.com/generate_204", {}, "").then(function (r) { S.serverOnly = r.status === 204 || r.status === 200; renderChrome(); });
  }
  function isFeed(v) { return isObj(v) && v.v === 1 && isObj(v.screen) && Array.isArray(v.screen.tiles) && isObj(v.congregation) && typeof v.congregation.name === "string"; }

  function pollLive() {
    clearTimeout(timers.live);
    if (!timers.extras) { timers.extras = 1; setTimeout(pollExtras, 1500); setTimeout(pollGiving, 6000); }
    rpc("get_screen_live", S.liveRev ? { _rev: S.liveRev } : null).then(function (r) {
      if (S.phase !== "active") return;
      var b = r.ok ? r.body : null, next = LIVE_IDLE_MS;
      if (isObj(b) && b.status === "active") {
        // live answers come every few seconds: the first one after an outage brings the feed back at once
        if ((S.netFails || S.failures || S.offline) && !S.feedKick) { S.feedKick = true; later("feed", function () { S.feedKick = false; pollFeed(); }, 800); }
        if (b.unchanged === true) { S.liveAt = Date.now(); S.liveLost = false; }
        else {
          var lv = b.live ? parseLive(b.live) : null;
          var before = JSON.stringify(S.live);
          S.live = lv; S.liveRev = lv ? lv.rev : null; S.liveAt = Date.now(); S.liveLost = false;
          if (lv && lv.image) delete DECK.bad[lv.image]; // a new answer is a new chance for a picture that failed
          store.set("live", { token: S.token, live: lv, at: S.liveAt });
          if (JSON.stringify(lv) !== before) { S.liveCh = Date.now(); renderHall(true); if (S.phoneAt && Date.now() - S.phoneAt < 15000 || S.screen === "order" || (lv && lv.item_kind === "presentation")) { SV.at = 0; svLoad(0); } }
        }
        next = S.live ? LIVE_FAST_MS : liveIdleMs();
        if (S.live && S.live.item_kind === "presentation" && !svNow()) svLoad(5000); // also when the feed came after the first slide
      } else if (r.net && S.live && Date.now() - S.liveAt > LIVE_STALE_MS) {
        S.live = null; S.liveRev = null; S.liveLost = true; renderHall(true);
        next = 10000;
      }
      S.liveNext = Date.now() + next; later("live", pollLive, next);
    });
  }
  // KIOSK-LIVE-LAG-01: with nothing live, a song or poll the leader starts shows within ~4 s around a service
  // (from 30 min before to an hour after), 10 s when the order of service is marked live, 30 s otherwise
  function liveIdleMs() {
    var f = S.feed;
    if (f && f.order_of_service && f.order_of_service.is_live) return 4000;
    try { var ph = f ? phaseInfo(f, now()).phase : null; if (ph === "before" || ph === "during" || ph === "after") return 4000; } catch (e) {}
    return LIVE_IDLE_MS;
  }
  function parseLive(v) {
    if (!isObj(v) || typeof v.rev !== "string") return null;
    if (["song", "scripture", "silence", "slide", "poll", "other"].indexOf(v.kind) < 0) return null;
    return {
      rev: v.rev, kind: v.kind, item_kind: typeof v.item_kind === "string" ? v.item_kind.slice(0, 20) : null, mode: v.mode === "blackout" || v.mode === "logo" ? v.mode : "live",
      title: typeof v.title === "string" ? v.title.slice(0, 200) : null,
      reference: typeof v.reference === "string" ? v.reference.slice(0, 100) : null,
      lyrics: typeof v.lyrics === "string" ? v.lyrics.slice(0, 8000) : null,
      sub_index: typeof v.sub_index === "number" ? Math.max(0, Math.floor(v.sub_index)) : 0,
      verse_plan: Array.isArray(v.verse_plan) ? v.verse_plan.slice(0, 40) : null,
      body: typeof v.body === "string" ? v.body.slice(0, 1500) : null,
      poll: isObj(v.poll) ? v.poll : null,
      image: pictureUrl(v.image_url), count: typeof v.count === "number" ? Math.max(0, Math.floor(v.count)) : 0,
      next: pictureUrl(v.next_image_url), deck_rev: typeof v.deck_rev === "string" ? v.deck_rev.slice(0, 64) : null,
      deck_id: typeof v.deck_id === "string" ? v.deck_id.slice(0, 64) : ""
    };
  }

  // KIOSK-DECK-01: «Презентація» in the order of service. Church UA sends every slide as one finished picture, shown whole on any
  // screen shape. The pictures around the current one are fetched ahead; one that cannot be fetched gives way to the slide's words.
  var DECK = { img: {}, bad: {}, key: null, urls: [], holes: false, wait: 0, busy: false };
  function pictureUrl(u) { return typeof u === "string" && u.length <= 2000 && /^(https?:\/\/|data:image\/)/.test(u) ? u.replace(/["'\\\n\r]/g, function (c) { return "%" + ("0" + c.charCodeAt(0).toString(16)).slice(-2); }) : null; }
  function deckOn(lv) { return !!(lv && lv.kind === "slide" && lv.mode === "live" && lv.image); }
  function deckLoad(u) {
    if (!u || DECK.img[u] || DECK.bad[u]) return;
    var im = DECK.img[u] = new Image();
    im.onload = function () { delete DECK.bad[u]; };
    im.onerror = function () { DECK.bad[u] = 1; delete DECK.img[u]; if (S.live && S.live.image === u) renderHall(true); };
    im.src = u;
  }
  // one behind and two ahead: a talk of 200 pictures must not fill the memory of a small TV
  function deckReady(lv) {
    if (!deckOn(lv)) return;
    deckList(lv);
    var list = DECK.key === lv.deck_id + ":" + lv.deck_rev ? DECK.urls : [], i = lv.sub_index || 0, want = [lv.image, lv.next || list[i + 1], list[i + 2], list[i - 1]], u;
    for (u in DECK.img) if (want.indexOf(u) < 0) delete DECK.img[u];
    want.forEach(deckLoad);
  }

  function unpair() {
    stopAll();
    store.set("feed", null); store.set("live", null);
    S.token = newToken(); store.set("token", S.token);
    relayStop(); micRoomEnd(true); MIC.phones = {}; MIC.ask = 0; sessionsStop(true); signalStop(); store.set("rsreset", null); store.set("relay", null); // another church's phones must not follow the TV
    S.feed = null; S.live = null; S.liveRev = null; S.demo = false; S.prefs.demo = false; savePrefs();
    S.screen = "hall"; beginPairing();
  }

  function startDemo() {
    var D = window.DEMO;
    S.feed = D.feed(now(), Q.phase || "weekday"); S.phase = "active"; S.lastOk = Date.now(); S.offline = Q.offline === "1";
    S.live = Q.live ? D.live(Q.live) : null;
    S.extras = D.extras ? D.extras(now(), Q) : null; S.extrasAt = Date.now();
    if (!S.songs.index) { S.songs.index = D.songsIndex; S.songs.all = D.songs; }
    pollGiving();
    applyLook(); render();
  }

  // ------------------------------------------------------------------ autopilot (same rules as churches.tools/tv)
  function orderDurationMs(items) { var t = 0; for (var i = 0; i < items.length; i++) t += Math.max(0, items[i].duration_seconds || 0) * 1000; return t; }
  function phaseInfo(f, t) {
    var o = f && f.order_of_service;
    if (!o) return { phase: "weekday" };
    var s = Date.parse(o.starts_at); if (!isFinite(s)) return { phase: "weekday" };
    var d = orderDurationMs(o.items || []);
    var e = s + (d > 0 ? Math.max(d, MIN_SERVICE_MS) : DEFAULT_SERVICE_MS);
    if (o.is_live) return { phase: "during", start: s, end: e };
    if (t < s) return { phase: s - t <= LEAD_BEFORE_MS ? "before" : "weekday", start: s, end: e };
    if (t < e) return { phase: "during", start: s, end: e };
    if (t < e + AFTER_MS) return { phase: "after", start: s, end: e };
    return { phase: "weekday", start: s, end: e };
  }
  function nightSleep(f, t) {
    var n = f && f.screen && f.screen.night_sleep;
    if (!n || !n.enabled || !n.from || !n.to) return false;
    var a = toMin(n.from), b = toMin(n.to), m = minOfDay(t);
    if (a == null || b == null || a === b) return false;
    return a < b ? m >= a && m < b : m >= a || m < b;
  }
  function toMin(s) { var m = /^(\d{1,2}):(\d{2})/.exec(s || ""); return m ? +m[1] * 60 + +m[2] : null; }

  function allowed(f, key) { return f.screen.tiles.indexOf(key) >= 0; }
  function buildDeck(f, ph, t) {
    var deck = [];
    var lay = layout();
    if (ph.phase === "before") {
      // more than six minutes to go: the countdown takes turns with the church's announcements, then it stays alone
      var anns = (f.announcements || []).slice(0, 3);
      if (ph.start - t <= 360000 || !anns.length || lay === "lyrics") return [{ kind: "countdown", ms: 600000 }];
      var bd = [];
      anns.forEach(function (a, i) { bd.push({ kind: "countdown", ms: 20000, key: "countdown" + i }); bd.push({ kind: "ann", i: i, ms: 12000, key: "ann" + i }); });
      return bd;
    }
    if (ph.phase === "during") return [{ kind: lay === "lyrics" ? "welcome" : "order", ms: 600000, key: "during" }];
    // a hall that has little to say still breathes: the welcome trades places with a «glance» (next gathering, weather, today's reading)
    if (lay === "lyrics") return glanceOn(f, t) ? [{ kind: "welcome", ms: 30000, key: "welcome" }, { kind: "glance", ms: 15000, key: "glance" }] : [{ kind: "welcome", ms: 600000, key: "welcome" }];
    var poll = activePoll(f, t);
    if (poll) deck.push({ kind: "poll", poll: poll });
    var tiles = f.screen.tiles;
    for (var i = 0; i < tiles.length; i++) {
      var k = tiles[i];
      if (k === "verse" && f.verse) deck.push({ kind: "welcome" });
      else if (k === "next_week" && f.next_week && (f.next_week.services.length || f.next_week.events.length)) deck.push({ kind: "week" });
      else if (k === "events" && f.events && f.events.length) {
        for (var e = 0; e < Math.min(f.events.length, 6); e += 3) deck.push({ kind: "events", from: e });
      } else if (k === "announcements" && f.announcements) {
        for (var a = 0; a < Math.min(f.announcements.length, 3); a++) deck.push({ kind: "ann", i: a });
      } else if (k === "giving" && f.giving) deck.push({ kind: "give" });
      else if (k === "birthdays" && celList().length) { if (!deck.some(function (d) { return d.kind === "celebrate"; })) deck.push({ kind: "celebrate" }); }
      else if (k === "birthdays" && S.prefs.celebrations !== "off" && f.birthdays && f.birthdays.length) deck.push({ kind: "birthdays" });
      else if (k === "prayers" && f.prayers && f.prayers.length) deck.push({ kind: "prayers" });
      else if (k === "newcomer" && f.newcomer && ph.phase !== "after") deck.push({ kind: "newcomer" });
    }
    var rd = readingToday();
    if (rd && allowed(f, "verse")) deck.splice(Math.min(1, deck.length), 0, { kind: "reading" });
    if (f.congregation.slug && (allowed(f, "newcomer") || role() === "foyer")) { if (ph.phase === "after") deck.unshift({ kind: "guest" }); else deck.push({ kind: "guest" }); }
    var items = activeItems(f, ph.phase, t);
    for (var j = 0; j < items.length; j++) deck.splice(Math.min(1 + j * 2, deck.length), 0, { kind: "item", item: items[j] });
    // «Пісні й оголошення»: only what the church announces, nothing personal or about money
    if (lay === "ann") deck = deck.filter(function (x) { return /^(ann|events|week|item|poll|welcome)$/.test(x.kind); });
    if (lay === "foyer") { var g = deck.filter(function (x) { return x.kind === "guest"; }); deck = g.concat(deck.filter(function (x) { return x.kind !== "guest"; })); }
    if (celList().length && !deck.some(function (d) { return d.kind === "celebrate"; }) && lay !== "ann") deck.push({ kind: "celebrate" });
    if (ph.phase === "after" && lay !== "lyrics") deck.unshift({ kind: "closing" });
    var stx = stream();
    if (stx && streamPref() !== "off" && (stx.status === "live" || (stx.status === "upcoming" && Date.parse(stx.starts_at || "") - t < 3600000))) deck.unshift({ kind: "stream" });
    if (!deck.length) deck.push({ kind: "welcome" });
    if (deck.length < 3 && glanceOn(f, t) && lay !== "ann") deck.push({ kind: "glance" });
    for (var d = 0; d < deck.length; d++) { deck[d].ms = deck[d].ms || SLIDE_MS[deck[d].kind] || 14000; deck[d].key = deck[d].kind + (deck[d].from || deck[d].i || (deck[d].item && deck[d].item.key) || ""); }
    return deck;
  }
  function activePoll(f, t) {
    var p = f.polls; if (!isObj(p)) return null;
    if (p.status === "closed" && Date.parse(p.ends_at) + 90000 < t) return null;
    return p;
  }
  function activeItems(f, phase, t) {
    var out = [], list = f.items || [];
    for (var i = 0; i < list.length && out.length < 6; i++) {
      var it = list[i]; if (!isObj(it) || !isObj(it.payload)) continue;
      var ends = Date.parse(it.ends_at); if (isFinite(ends) && ends <= t) continue;
      if (it.kind === "celebration" && !(phase === "after" || phase === "weekday")) continue;
      if (it.kind === "volunteer" && phase === "during") continue;
      if (!ITEM_KINDS[it.kind]) continue; // a kind of a later version: no empty slide
      if (it.kind === "scripture") { out = out.concat(verseItems(it)); continue; }
      if (it.kind === "song" && !it.payload.song_id && !it.payload.title) continue;
      out.push(it);
    }
    return out;
  }
  // KIOSK-ITEM-WORD-01: «На екран» for a passage or a song. A longer passage takes several slides (4 at most), each names its own verses
  var ITEM_KINDS = { pin_event: 1, pin_announcement: 1, note: 1, celebration: 1, volunteer: 1, scripture: 1, song: 1 };
  function verseItems(it) {
    var r = parseRef(it.payload.reference); if (!r) return [];
    var v = bibleGet(r), n = v ? Math.min(4, scripturePages(v).length) : 1, l = [];
    for (var i = 0; i < n; i++) l.push({ key: (it.key || "w") + "-" + i, kind: "scripture", payload: it.payload, page: i });
    return l;
  }
  function verseItemHtml(it) {
    var r = parseRef(it.payload.reference), v = r && bibleGet(r), pg = v && scripturePages(v)[it.page || 0];
    if (!pg) return '<div class="item"><div class="eyebrow">Слово Боже</div><div class="h1">' + esc(it.payload.reference) + '</div><div class="lead" style="margin-top:28px">Відкрийте свою Біблію</div></div>';
    var a = pg[0][0], z = pg[pg.length - 1][0];
    return '<div class="scr"><div class="scr-h"><span class="eyebrow">Слово Боже</span><span class="scr-r">' + esc(bookLabel(r.book) + " " + r.chapter + ":" + a + (z !== a ? "–" + z : "")) + " <i>" + esc(trName()) + '</i></span></div><div class="scr-t" data-fit="76" data-min="44" data-h="680" data-w="1720">' +
      pg.map(function (x) { return "<sup>" + x[0] + "</sup>" + esc(typeset([x[1]])[0]); }).join(" ") + "</div></div>";
  }
  function songItemHtml(p) {
    loadSongsCache();
    var so = S.songs.all[p.song_id], m = findSong(p.song_id) || {}, st = so && so.lyrics_allowed ? stanzasOfSong(so)[0] : null, no = m.number != null ? "№ " + m.number : "";
    var ti = sc(so && so.title || m.title || p.title || "Пісня");
    if (!st) return '<div class="item"><div class="eyebrow">' + esc("Пісня" + (no ? " · " + no : "")) + '</div><div class="h1" data-fit="120" data-min="56" data-h="420">' + esc(ti) + "</div></div>";
    return '<div class="scr"><div class="scr-h"><span class="eyebrow">Пісня</span><span class="scr-r">' + esc(ti) + (no ? " <i>" + esc(no) + "</i>" : "") + '</span></div><div class="lyr" style="margin-top:auto;margin-bottom:auto" data-fit="110" data-min="44" data-h="680" data-w="1700">' + linesHtml(st.lines) + "</div></div>";
  }

  // ------------------------------------------------------------------ lyrics (words only, refrain after each verse)
  var SEC_RE = /^\s*\[?\s*(куплет|приспів|бридж|вступ|кода|заспів|припев|verse|chorus|bridge|intro|outro)\s*(\d+)?\s*\]?\s*[:.]?\s*/i;
  var CHORD_RE = /^[A-H](#|b)?(m|maj|min|sus|dim|aug|add)?\d*(\/[A-H](#|b)?)?$/;
  function wordsOnly(t) {
    if (!t) return "";
    return t.replace(/\r\n?/g, "\n").split("\n").map(function (l) { return l.replace(/\[[A-H][^\]]{0,8}\]/g, ""); })
      .filter(function (l) { var w = l.trim().split(/\s+/); return !(l.trim() && w.every(function (x) { return CHORD_RE.test(x) || x === "|"; })); }).join("\n");
  }
  function sections(text) {
    var out = [], cur = null, lines = text.split("\n");
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l) { cur = null; continue; }
      var m = l.match(SEC_RE);
      if (m && (m[0].length === l.length || /[:.]\s*$/.test(m[0]) || /^\[/.test(l))) {
        var w = m[1].toLowerCase();
        cur = { label: w.charAt(0).toUpperCase() + w.slice(1) + (m[2] ? " " + m[2] : ""), chorus: /^(приспів|припев|chorus)/i.test(w), lines: [] };
        out.push(cur); var rest = l.slice(m[0].length).trim(); if (rest) cur.lines.push(rest); continue;
      }
      if (!cur) { cur = { label: null, chorus: false, lines: [] }; out.push(cur); }
      cur.lines.push(l);
    }
    return out.filter(function (s) { return s.lines.length; });
  }
  function sungFromSections(secs, plan) {
    var n = 0, vno = secs.map(function (s) { return s.chorus ? 0 : ++n; });
    var ch = -1, chs = 0; secs.forEach(function (s, i) { if (s.chorus) { ch = i; chs++; } }); if (chs !== 1) ch = -1;
    var out = [], skipped = false;
    for (var i = 0; i < secs.length; i++) {
      var sung = !plan || !vno[i] || plan.indexOf(vno[i]) >= 0;
      if (!sung || (secs[i].chorus && skipped && ch === i)) { skipped = !secs[i].chorus; continue; }
      skipped = false; out.push(secs[i]);
      if (ch >= 0 && !secs[i].chorus && !(secs[i + 1] && secs[i + 1].chorus)) out.push(secs[ch]);
    }
    return out;
  }
  // a stanza longer than 6 lines goes on two (or more) screens, split evenly, so the words stay big
  var STANZA_MAX = 6;
  function splitLong(list) {
    var out = [];
    list.forEach(function (st) {
      var n = st.lines.length; if (n <= STANZA_MAX) { out.push(st); return; }
      // hymns are built of quatrains: split there when the stanza is made of them; otherwise into even parts (16 → 4·4, 10 → 5·5, 13 → 5·4·4)
      var parts = n % 4 === 0 ? n / 4 : Math.ceil(n / STANZA_MAX), base = Math.floor(n / parts), extra = n % parts, at = 0;
      for (var p = 0; p < parts; p++) { var len = base + (p < extra ? 1 : 0); out.push({ label: (st.label || "") + (st.label ? " · " : "") + (p + 1) + "/" + parts, chorus: st.chorus, lines: st.lines.slice(at, at + len), part: p }); at += len; }
    });
    return out;
  }
  // «Далі: Приспів» under the lyrics, only when the next screen is a different section (not the next part of the same verse)
  // each line arrives a beat after the one above it (opacity only, so wrapping and fitting stay exact)
  function linesHtml(lines) {
    return typeset(lines).map(function (l, k) { return '<span class="ln" style="animation-delay:' + (0.12 + k * 0.07).toFixed(2) + 's">' + esc(l) + "</span>"; }).join("\n");
  }
  function nextHint(st, i) {
    var a = st[i], b = st[i + 1];
    if (!b || (b.part > 0 && a.part != null && a.part === b.part - 1)) return "";
    var l = String(b.label || (b.chorus ? "Приспів" : "")).replace(/\s*·\s*\d+\/\d+$/, "");
    return l ? '<div class="song-nx">Далі: ' + esc(l) + "</div>" : "";
  }
  function stanzasOfSong(song, plan) { return splitLong(stanzasRaw(song, plan)); }
  function stanzasRaw(song, plan) {
    if (!song || !song.sections || !song.sections.length) return [];
    var secs = song.sections.map(function (s) { return { label: s.label, chorus: !!s.is_chorus, lines: s.lines || [] }; });
    // a section with no name that comes after a chorus is the bridge: name it, so the song leader always knows where they are
    var seenChorus = false;
    secs.forEach(function (x) { if (x.chorus) seenChorus = true; else if (!x.label && seenChorus) x.label = "Брідж"; });
    if (song.sung_order && song.sung_order.length && !plan) return song.sung_order.map(function (o) { return secs[o.section]; }).filter(Boolean);
    return sungFromSections(secs, plan);
  }

  // ------------------------------------------------------------------ chrome: top bar, footer, urgent, cover
  var ICON_CROSS = '<svg viewBox="0 0 48 48" fill="none"><defs><linearGradient id="gg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--gold2,#F7E2AE)"/><stop offset="1" style="stop-color:var(--gold,#D9A94F)"/></linearGradient></defs><path d="M21 6h6v11h11v6H27v19h-6V23H10v-6h11z" fill="url(#gg)"/></svg>';
  function logoHtml(cls) {
    var c = S.feed && S.feed.congregation;
    var kept = c && c.logo_url ? store.get("logo") : null, src = kept && kept.url === c.logo_url ? kept.data : c && c.logo_url;
    var img = src ? '<img src="' + esc(src) + '" alt="" onerror="this.remove()">' : "";
    return '<div class="logo ' + (cls || "") + '">' + ICON_CROSS + img + "</div>";
  }
  function churchName() { return S.feed ? S.feed.congregation.name : "Church UA"; }
  // themes: «Золото» (default) or the church's own colour from Church UA. A dark brand colour is lightened until
  // it reads on the night background (contrast 7:1, like the gold), so a church can never pick an unreadable screen.
  function hexRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function rgbHex(c) { return "#" + c.map(function (v) { var x = Math.max(0, Math.min(255, Math.round(v))).toString(16); return x.length < 2 ? "0" + x : x; }).join(""); }
  function lum(c) { var a = c.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; }
  function mixWhite(c, k) { return c.map(function (v) { return v + (255 - v) * k; }); }
  function readableOnNight(hex, ratio) {
    var c = hexRgb(hex), bg = lum([5, 7, 13]), k = 0;
    while (k < 1 && (lum(mixWhite(c, k)) + 0.05) / (bg + 0.05) < ratio) k += 0.05;
    return mixWhite(c, Math.min(k, 1));
  }
  function theme() { return S.prefs.theme === "church" ? "church" : "gold"; }
  function brandColor() { var c = S.feed && S.feed.congregation; return c && /^#[0-9a-f]{6}$/i.test(c.accent_color || "") ? c.accent_color : null; }
  function applyLook() {
    cacheLogo();
    var a = brandColor() || "#7c9cff", root = document.documentElement.style;
    root.setProperty("--accent", a);
    var b = theme() === "church" ? brandColor() : null;
    if (b) {
      var c = readableOnNight(b, 7);
      root.setProperty("--gold", rgbHex(c)); root.setProperty("--goldRgb", c.map(Math.round).join(",")); root.setProperty("--gold2", rgbHex(mixWhite(c, 0.45)));
      root.setProperty("--goldInk", lum(c) > 0.35 ? "#14110a" : "#ffffff");
    } else { root.removeProperty("--gold"); root.removeProperty("--goldRgb"); root.removeProperty("--gold2"); root.removeProperty("--goldInk"); }
    document.body.classList.toggle("lf-sans", S.prefs.lyricFont === "sans");
    var ft = farTier(); document.body.classList.toggle("far1", ft === 1); document.body.classList.toggle("far2", ft === 2);
    applyLight();
  }
  // KIOSK-DAY-THEME-01 (2.0): a bright hall (daylight, lamps) washes out a dark screen. «Світло залу»: Темний (default),
  // Світлий, or Авто = light from 09:00 to 17:00 on the screen's clock. Night dim and covers stay dark.
  function lightPref() { var l = Q.light || S.prefs.light; return l === "day" || l === "auto" ? l : "dark"; }
  function applyLight() {
    var l = lightPref(), h = minOfDay(now()) / 60, on = l === "day" || (l === "auto" && h >= 9 && h < 17);
    if (document.body.classList.contains("day") !== on) { document.body.classList.toggle("day", on); H.sig = ""; }
  }
  setInterval(applyLight, 60000);
  // KIOSK-HALL-SCALE-01 (2.0): the small hall lines (dates, captions, kinds, places) grow with the hall. From the
  // TV size and farthest row set in Church UA, secondary text should keep a cap height of about 1/400 of the
  // distance: from ~27 design px a far hall gets one step up, from ~36 two. Menus and Settings stay as they are.
  function farTier() {
    if (Q.far === "0" || Q.far === "1" || Q.far === "2") return +Q.far;
    var f = rowFloor() * 0.625;
    return f >= 36 ? 2 : f >= 27 ? 1 : 0;
  }
  // write HTML only when it differs: a rewrite per second restarts animations and costs a repaint on a TV stick
  // MSX-BACK-01: in Media Station X the «Назад» key goes one step back, as on Android (msx.js catches it). Newer Samsung
  // remotes have no digits and no colour keys, so every hint names only the arrows, OK and «Назад».
  var MSX = /[?&]msx=1(&|$)/.test(location.search);
  // flex gap arrived in Chrome 84; older TV engines get margins instead (body.nogap in app.css)
  (function () {
    var d = document.createElement("div"); d.style.cssText = "display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden";
    d.appendChild(document.createElement("div")); d.appendChild(document.createElement("div"));
    document.body.appendChild(d); var ok = d.scrollHeight === 1 && !Q.nogap; document.body.removeChild(d);
    if (!ok) document.body.classList.add("nogap");
  })();
  // the return arrow as it is printed on Samsung and LG remotes (drawn: the fonts have no such sign)
  var BACK_KEY = '<span class="key kb"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M9 5L4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  function msxHint(html) {
    html = html.replace(/<span class="key">0–9<\/span>[^<]*/g, "");
    // an MSX of 2015–2016 keeps «Назад» for itself: no promise there (its own guide points to the phone)
    if (window.__msxMode === "player") return html.replace(/<span class="key">BACK<\/span>[^<]*/g, "");
    return html.replace(/<span class="key">BACK<\/span>/g, BACK_KEY);
  }
  function setH(el, html) { if (MSX && html && el && el.id === "foot") html = msxHint(html); if (!el || el.__h === html) return false; el.innerHTML = html; el.__h = html; return true; }
  function renderChrome() {
    var t = now(), f = S.feed;
    // the song reader gives the whole screen to the words: the church name steps aside, the clock gets small
    document.body.classList.toggle("s-song", S.screen === "song");
    var liveWords = S.screen === "hall" && !S.cover && S.live && S.live.mode === "live" && S.live.kind === "song" && S.prefs.layout !== "foyer";
    document.body.classList.toggle("s-live", !!liveWords);
    var sub = f ? (f.screen.room || f.screen.name || "") : "Екран для залу";
    var offline = S.phase === "active" && !S.demo ? ((S.offline && Date.now() - (S.lastOk || 0) > 150000) || (S.lastOk && Date.now() - S.lastOk > Math.max(3 * 60000, 2 * feedInterval() + 30000))) : S.offline;
    // away from the hall the alert is one quiet line under the clock instead of a pill over the page
    var alertD = AL && AL.on && AL.level !== "yellow" && S.phase === "active" && (S.screen !== "hall" || S.menu || document.body.classList.contains("calm")) ? '<span class="net-d al"><i></i>' + esc(ALERT_KIND[AL.type] || "Повітряна тривога") + (AL.since ? " · з " + (dayKey(AL.since) === dayKey(now()) ? "" : esc(ALS.began(AL.since, now()).split(" ")[0]) + " ") + esc(hhmm(AL.since)) : "") + " · в укриття</span>" : "";
    var net = "", netD = alertD || (offline ? '<span class="net-d"><i></i>' + (S.serverOnly ? "Church UA не відповідає" : "Без інтернету") + ' · збережене ' + esc(savedWhen(S.feedAt || S.lastOk || t, t)) + "</span>" : "");
    var demo = S.demo ? '<div class="demo-pill">ДЕМО</div>' : "";
    var sl = streamLive(); if (sl && streamPref() !== "off" && S.phase === "active" && !document.body.classList.contains("s-song")) demo += '<div class="live-pill"><i></i>Наживо на YouTube</div>';
    var capQ = S.screen === "hall" && S.phase === "active" && demo.indexOf("live-pill") < 0;
    if (setH($("top"), '<div class="brand">' + logoHtml() + '<div class="brand-t"><div class="brand-n">' + esc(churchName()) + '</div><div class="brand-s">' + esc(sub) + "</div></div></div>" +
      demo + net + (capQ ? '<button class="capsule f-no' + (S.capFocus ? " focus" : "") + '" data-act="quick">♪ Пісня № <b>___</b><span class="cap-ok">OK</span></button>' : "") + '<div class="clock"><div class="clock-t" id="clk"></div><div class="clock-d">' + (netD || esc(cap(longDate(t))) + wxHtml()) + "</div></div>")) fitBrand();
    // the clock ticks by itself: the minute change rewrites only these letters, never the header (a rebuilt header
    // dropped the «Пісня №» capsule's focus on every new minute — found over DevTools on the Chromecast)
    var ck = $("clk"), ckH = hhmm(t).replace(":", '<i class="cln">:</i>'); if (ck && ck.__h !== ckH) { ck.innerHTML = ckH; ck.__h = ckH; }
    if (S.capFocus) { var cp = $("top").querySelector(".capsule"); if (cp && !cp.classList.contains("focus")) cp.classList.add("focus"); }
    renderUrgent();
    renderCover();
    renderAlert();
  }
  // a long church name shrinks to fit its place in the header (never cut with «…»); at the floor it takes two lines
  function fitBrand() { shrinkLines($("top"), ".brand-n, .brand-s"); }
  // one-line names in lists (order of service, quiz podium): shrink to 70%, then two lines, never cut
  var LINE_SEL = ".oi .t b, .oi .t span, .qz-p b, .qz-row b, .ev-t, .evc .h3, .kv b, .chm > div > b, .cl-x > b";
  function shrinkLines(root, sel) {
    var lines = root.querySelectorAll(sel || LINE_SEL);
    for (var i = 0; i < lines.length; i++) {
      var el = lines[i]; el.style.fontSize = ""; el.style.whiteSpace = ""; el.classList.remove("two");
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      var fs = parseFloat(getComputedStyle(el).fontSize), floor = Math.round(fs * 0.7);
      while (fs > floor && el.scrollWidth > el.clientWidth + 1) { fs -= 2; el.style.fontSize = fs + "px"; }
      if (el.scrollWidth > el.clientWidth + 1) {
        el.classList.add("two");
        while (fs > floor * 0.75 && el.scrollHeight > el.clientHeight + 1) { fs -= 2; el.style.fontSize = fs + "px"; }
      }
    }
  }
  // «ЖІНОЧІ ЗАНЯТТЯ» → «Жіночі заняття»: titles typed in capitals read as shouting on a big screen; short acronyms stay
  var KEEP_UP = /^(ЗСУ|ЦХ|ТЦК|США|ЄС|UA|IT|TV|ТВ|SOS|ООН|ВПО|I|II|III|IV|V|VI|VII|VIII|IX|X)$/;
  function sc(t) {
    t = String(t == null ? "" : t);
    var letters = t.replace(/[^A-Za-zА-ЯЄІЇҐа-яєіїґ]/g, "");
    if (letters.length < 4 || letters !== letters.toUpperCase()) return t;
    var first = true;
    return t.replace(/[A-Za-zА-ЯЄІЇҐа-яєіїґʼ’'\-]+/g, function (w) {
      var out = KEEP_UP.test(w) ? w : w.toLowerCase();
      if (first) { out = out.charAt(0).toUpperCase() + out.slice(1); first = false; }
      return out;
    }).replace(/([.!?]\s+|«)([а-яєіїґa-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function renderUrgent() {
    var u = S.feed && S.feed.urgent, el = $("urgent");
    var on = u && u.text && (!u.until || Date.parse(u.until) > now()) && S.screen === "hall" && !(S.live && S.live.kind === "song");
    if (!on) { if (!el.hidden) el.hidden = true; return; }
    var uc = "urgent" + (u.level === "info" ? " info" : ""); if (el.className !== uc) el.className = uc;
    setH(el, "<i>" + (u.level === "info" ? "До уваги" : "Терміново") + "</i>" + esc(u.text));
    el.hidden = false;
  }
  function renderCover() {
    var f = S.feed, el = $("cover"), t = now();
    var asleep = f && S.phase === "active" && !S.menu && !S.dock && !S.quick && autoAsleep(f, t);
    setDim(!!asleep);
    if (asleep) {
      // deep night (22:00–06:00): nothing on screen at all; by day: a drifting clock and the next gathering
      var hm = minOfDay(t); if (hm >= 22 * 60 || hm < 6 * 60) { setH(el, ""); el.style.background = "#000"; el.classList.remove("waking"); el.hidden = false; if (!document.body.classList.contains("calm")) document.body.classList.add("calm"); S.wasAsleep = true; return; }
      S.wasAsleep = true;
      var mi = Math.floor(t / 60000), nx = nextServiceText(f, t);
      setH(el, '<div class="dimc" style="transform:translate(' + ((mi * 37) % 120 - 60) + "px," + ((mi * 53) % 80 - 40) + 'px)"><div class="dim-t">' + hhmm(t) + '</div><div class="dim-n">' + esc(churchName()) + (nx ? " · " + esc(nx) : "") + "</div>" + (AL.on && AL.level !== "yellow" ? '<div class="dim-al"><i></i>' + esc(ALERT_KIND[AL.type] || ALERT_KIND.air_raid) + " · до укриття</div>" : "") + "</div>");
      el.style.background = "#000"; el.hidden = false; if (!document.body.classList.contains("calm")) document.body.classList.add("calm"); return;
    }
    var black = f && S.screen === "hall" && !S.menu && !S.dock && (S.cover === "dark" || f.screen.black || (nightSleep(f, t) && !inUse()) || (S.live && S.live.mode === "blackout"));
    var logo = f && S.screen === "hall" && !S.menu && S.live && S.live.mode === "logo";
    if (!black && !logo) {
      // morning wake: the black lifts slowly with a warm light instead of snapping on
      if (S.wasAsleep && !el.hidden) {
        S.wasAsleep = false; setH(el, '<div class="wake-g">' + esc(greeting(t)) + "</div>"); el.classList.add("waking");
        setTimeout(function () { if (el.classList.contains("waking")) { el.hidden = true; el.classList.remove("waking"); } }, 4200);
        if (document.body.classList.contains("calm")) document.body.classList.remove("calm"); return;
      }
      S.wasAsleep = false;
      if (!el.classList.contains("waking")) el.hidden = true;
      if (document.body.classList.contains("calm")) document.body.classList.remove("calm"); return;
    }
    el.classList.remove("waking");
    if (!document.body.classList.contains("calm")) document.body.classList.add("calm");
    setH(el, logo ? logoHtml("logo-big") : (nightSleep(f, t) ? '<div class="zz">' + esc(churchName()) + " · нічний режим до " + esc(f.screen.night_sleep.to) + "</div>" : ""));
    el.style.background = logo ? "radial-gradient(1200px 800px at 50% 50%, #141b33, #000 70%)" : "#000";
    el.hidden = false;
  }

  // ------------------------------------------------------------------ hall
  var H = { deck: [], idx: 0, key: null, until: 0, t: null, sig: "" };
  function refreshBirthdaySlides() {
    if (S.screen !== "hall") return;
    // These slides normally fade out. Remove old birthday content before drawing the current deck.
    var slides = $("main").querySelectorAll('.slide[data-k="birthdays"], .slide[data-k="celebrate"]');
    for (var i = 0; i < slides.length; i++) {
      if (slides[i].parentNode) slides[i].parentNode.removeChild(slides[i]);
    }
    // with no birthday page up, a forced redraw would only replay whatever is on (live words, a verse)
    if (slides.length) H.sig = "";
    renderHall(slides.length > 0, true);
  }

  function discardBirthdays(source) {
    var feed = source === "extras" ? S.feed : withoutFeedBirthdays(S.feed);
    var extras = source === "feed" ? S.extras : withoutExtraBirthdays(S.extras);
    if (feed === S.feed && extras === S.extras) return;
    S.feed = feed;
    S.extras = extras;
    refreshBirthdaySlides();
  }

  function suspendBirthdays() {
    if (S.demo) return;
    birthdayRevision++;
    discardBirthdays();
  }

  function renderHall(force, refreshBirthdays) {
    if (subText) subDraw(); // a prayer or a dark page takes the words off at once
    if (S.screen !== "hall") return;
    // KIOSK-STEADY-01: only the hall's own slides take turns. While a verse, a cover, live words or a slide of the leader is on,
    // the rotation of the slides underneath stands still (it used to push its next slide over the verse for a second)
    H.turns = false;
    var main = $("main"), f = S.feed, t = now();
    if (S.phase === "pairing" || S.phase === "boot" && !f) { renderPair(); return; }
    if (S.phase === "revoked") { renderRevoked(); return; }
    if (!f) { renderPair(); return; }
    if (tourOn()) {
      document.body.classList.remove("s-calm", "s-pres", "s-presfull", "s-quiz", "s-deck");
      renderChrome();
      if (H.sig !== "tour") { H.sig = "tour"; showSlide(tourHtml(f), "tour", true); }
      setH($("foot"), '<div class="dots"></div><div class="hint"><span class="key">OK</span>Почати</div>');
      return;
    }
    var cm = !S.live && !S.cover ? calmMoment(f, phaseInfo(f, t), t) : null;
    document.body.classList.toggle("s-calm", !!cm || S.cover === "supper" || S.cover === "prayer");
    renderChrome();
    if (S.cover && S.cover !== "dark") {
      H.sig = "cover:" + S.cover;
      var chtml = coverHtml(S.cover, f, t), ck = "cover:" + S.cover + (S.cover === "ann" && S.ann && S.ann.t != null ? ":" + S.ann.t : "");
      showSlide(chtml, ck, chtml !== H.coverHtml); H.coverHtml = chtml;
      setH($("foot"), '<div class="dots"></div>' + footHint());
      return;
    }
    if (cm) {
      H.sig = "calm:" + cm;
      var mh = cm === "supper" ? supperHtml(f) : offeringHtml(f);
      showSlide(mh, "calm:" + cm, mh !== H.coverHtml); H.coverHtml = mh;
      setH($("foot"), '<div class="dots"></div>' + footHint());
      return;
    }
    if (S.live && S.live.mode === "live" && S.live.kind !== "other" && !(role() === "kids" && (S.live.kind === "song" || S.live.kind === "scripture")) && !(layout() === "foyer" && S.live.kind === "song")) {
      H.sig = "live:" + S.live.rev;
      var lh = liveHtml(S.live);
      showSlide(lh, "live" + S.live.rev + ":" + S.live.sub_index, force || lh !== H.liveHtml); H.liveHtml = lh;
      setH($("foot"), '<div class="dots"></div>' + footHint());
      return;
    }
    var hx = hallExtra(f, t);
    var presOn = !!(hx && /^pres:/.test(hx.key));
    document.body.classList.toggle("s-pres", presOn && !S.prefs.presFull);
    document.body.classList.toggle("s-presfull", presOn && !!S.prefs.presFull);
    document.body.classList.toggle("s-quiz", !!(hx && hx.quiz));
    if (hx) {
      H.sig = "ex:" + hx.key;
      if (hx.keep) { showSlide(hx.html, hx.key, false); if (hx.quiz) patchQuiz(hx.quiz); } else { showSlide(hx.html, hx.key, force || hx.html !== H.exHtml); H.exHtml = hx.html; }
      setH($("foot"), '<div class="dots"></div>' + footHint());
      return;
    }
    var ph = phaseInfo(f, t);
    var deck = buildDeck(f, ph, t);
    var sig = ph.phase + ":" + deck.map(function (d) { return d.key; }).join(",");
    // a new deck (a minute ticked, news arrived) must not pull the slide away while the «Пісня №» capsule is in use
    if (sig !== H.sig && !refreshBirthdays && (S.capFocus || S.quick) && H.deck.length) { renderDots(); return; }
    if (sig !== H.sig) { H.sig = sig; H.deck = deck; var sy = syncedIdx(deck, t); if (Q.slide) for (var qi = 0; qi < deck.length; qi++) if (deck[qi].kind === Q.slide) sy = { idx: qi, until: t + 600000 }; H.idx = sy.idx; H.until = sy.until; force = true; }
    if (force) showSlide(slideHtml(H.deck[H.idx], ph, t), H.deck[H.idx].key, true);
    H.key = H.deck[H.idx].key; H.turns = true;
    renderDots();
  }
  function nextSlide(dir) {
    if (!H.deck.length || !H.turns || deckOn(S.live)) return;
    H.idx = (H.idx + (dir || 1) + H.deck.length) % H.deck.length;
    H.until = now() + H.deck[H.idx].ms; H.key = H.deck[H.idx].key;
    var ph = phaseInfo(S.feed, now());
    showSlide(slideHtml(H.deck[H.idx], ph, now()), H.key, true);
    renderDots();
  }
  function renderDots() {
    var n = H.deck.length, h = "";
    if (n > 1) for (var i = 0; i < n; i++) h += '<div class="dot' + (i === H.idx ? ' on"><b id="dotbar"></b>' : '">') + "</div>";
    if (setH($("foot"), '<div class="dots">' + h + "</div>" + footHint()) || H.dotKey !== H.idx + ":" + H.until) { H.dotKey = H.idx + ":" + H.until; animateDot(); }
  }
  function animateDot() {
    var b = $("dotbar"); if (!b) return;
    var d = H.deck[H.idx], left = Math.max(0, H.until - now());
    // scaleX, not width: the bar fills on the compositor without a layout per frame
    b.style.transition = "none"; b.style.transform = "scaleX(" + (1 - left / d.ms).toFixed(4) + ")";
    b.offsetWidth; // restart
    b.style.transition = "transform " + left + "ms linear"; b.style.transform = "scaleX(1)";
  }
  // KIOSK-TOUR-01: the first half-minute after pairing says which screen this is and which keys do what; any key
  // closes it, «Підказки пульта» in Налаштування shows it again. MSX also learns «Назад»
  var TOUR_MS = 25000;
  function tourOn() { return !!S.tourUntil && Date.now() < S.tourUntil; }
  function startTour(ms) {
    S.tourUntil = Date.now() + ms; S.tourMs = ms;
    clearTimeout(timers.tour); timers.tour = setTimeout(endTour, ms + 50);
    if (S.screen === "hall") renderHall(true);
  }
  function endTour() { if (!S.tourUntil) return; S.tourUntil = 0; clearTimeout(timers.tour); if (S.screen === "hall") renderHall(true); }
  function tourHtml(f) {
    var sc = f && f.screen && f.screen.name ? f.screen.name : "Екран";
    var keys = MSX
      ? [['<span class="key">OK</span>', "Меню", "розклад, збірник, налаштування"], [BACK_KEY, "Назад", "завжди на один крок"], ['<span class="key">\u25B2</span>', "Пісня за номером", "номер зі збірника"], ['<span class="key">\u25C0 \u25B6</span>', "Куплети", "у пісні: назад і вперед"]]
      : [['<span class="key">OK</span>', "Меню", "розклад, збірник, налаштування"], ['<span class="key">\u25B2</span>', "Пісня за номером", "або цифри на пульті"], ['<span class="key">\u25C0 \u25B6</span>', "Куплети", "у пісні: назад і вперед"]];
    var cells = keys.map(function (k) { return '<div><div class="tour-k">' + k[0] + "</div><b>" + k[1] + "</b><span>" + k[2] + "</span></div>"; }).join("");
    var left = Math.max(0, S.tourUntil - Date.now()), whole = S.tourMs || TOUR_MS;
    return '<div class="hello tour"><div class="hello-mark">' + ICON_CROSS + '</div><div class="eyebrow">Під’єднано до Church UA</div><div class="h1" data-fit="92" data-min="52" data-w="1500" data-h="240">' + esc(sc) + " готовий</div>" +
      '<div class="lead">Розклад, оголошення й пісні тепер приходять самі.<br>Вигляд змінюють у Church UA → Екрани.</div>' +
      '<div class="hello-row">' + cells + "</div>" +
      '<div class="tour-bar"><b style="animation-duration:' + Math.round(left) + "ms;transform:scaleX(" + (left / whole).toFixed(3) + ')"></b></div></div>';
  }
  function footHint() {
    if (S.touch) return "";
    if (S.cover === "word") return '<div class="hint"><span class="key">◀ ▶</span>Вірші<span class="key">OK</span>Книга й розділ' + '<span class="key">BACK</span>' + (S.returnSong ? "До пісні" : "До залу") + "</div>";
    if (S.cover === "ann") return '<div class="hint">' + (annAll(S.feed).length > 1 ? '<span class="key">◀ ▶</span>Інше оголошення<span class="key">OK</span>' + (annAuto() ? "Зупинити" : "Гортати самі") : "") + '<span class="key">BACK</span>' + (S.returnSong ? "До пісні" : "До залу") + "</div>";
    if (S.cover && S.returnSong) return '<div class="hint"><span class="key">BACK</span>До пісні<span class="key">▼</span>Інша обкладинка</div>';
    if (S.cover) return '<div class="hint"><span class="key">OK</span>Меню<span class="key">▼</span>Обкладинки<span class="key">BACK</span>До залу</div>';
    return '<div class="hint"><span class="key">OK</span>Меню<span class="key">▼</span>Обкладинки<span class="key">▲</span>Пісня за номером</div>';
  }
  var slideSeq = 0;
  var PAR = 0;
  function showSlide(html, key, force) {
    document.body.classList.toggle("s-presmove", /^<div class="pm /.test(html));
    document.body.classList.toggle("s-deck", /^<div class="deck"/.test(html));
    // KIOSK-SLIDE-RACE-01: the page that counts is the newest one, also in the two frames before it fades in. Looking only at the page already
    // visible put a second page of the same verse on top, and when the text came in just then, the empty one stayed on the screen.
    var main = $("main"), all = main.querySelectorAll(".slide"), cur = all.length ? all[all.length - 1] : null;
    if (cur && cur.classList.contains("off")) cur = main.querySelector(".slide.on");
    if (cur && cur.getAttribute("data-k") === key && !force) return;
    // the same page with the same words is never drawn again: a feed refresh must not make a verse or a song blink
    if (cur && cur.getAttribute("data-k") === key) { if (cur.__html !== html) cur.innerHTML = cur.__html = html; fitText(cur); return; }
    var el = document.createElement("div");
    el.className = "slide"; el.setAttribute("data-k", key); el.id = "s" + (++slideSeq); el.innerHTML = el.__html = html;
    // the next verse of the same song: the title row stays put and only the words cross-fade (300 ms, no flicker)
    var ck = cur ? cur.getAttribute("data-k") || "" : "";
    if (cur && /^song:/.test(key) && /^song:/.test(ck) && ck.split(":")[1] === key.split(":")[1]) { el.classList.add("sv"); cur.classList.add("sv"); }
    main.appendChild(el); fitText(el);
    // the background drifts a little with every new hall slide, slower than the words: a quiet parallax
    if (!/^song:/.test(key) && !document.body.classList.contains("lite")) { PAR = (PAR + 1) % 4; document.body.style.setProperty("--par", String([0, -1, -2, -1][PAR])); }
    var olds = main.querySelectorAll(".slide");
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      el.classList.add("on");
      for (var i = 0; i < olds.length; i++) if (olds[i] !== el) { olds[i].classList.remove("on"); olds[i].classList.add("off"); (function (o) { setTimeout(function () { if (o.parentNode) o.parentNode.removeChild(o); }, 1200); })(olds[i]); }
      if (!$("alert").hidden) alertAway(); // the alert makes room with the new page, not up to 2 s later
    }); });
  }
  // shrink a lyric / verse block until it fits its box
  function fitText(root) {
    var els = root.querySelectorAll("[data-fit]");
    for (var i = 0; i < els.length; i++) {
      var el = els[i], max = +el.getAttribute("data-fit"), minS = +(el.getAttribute("data-min") || 40), box = el.parentNode;
      var limH = +(el.getAttribute("data-h") || box.clientHeight * 0.86), limW = el.getAttribute("data-w") ? +el.getAttribute("data-w") : 0;
      // a portrait or narrow screen never lets the words run past its own edges
      var rw = root.clientWidth || 0, rh = root.clientHeight || 0;
      if (limW && rw) limW = Math.min(limW, rw - 24);
      var portraitWrap = /\blyr\b/.test(el.className) && rw && rh && rw < rh; if (portraitWrap) limW = rw + 1;
      if (rh && el.getAttribute("data-h")) limH = rw < rh ? rh * 0.7 : Math.min(limH, rh * 0.82);
      var s = Math.round(max * (1 + 0.1 * (+S.prefs.ts || 0)) * (S.prefs.big ? 1.12 : 1));
      if (/\b(lyr|scr-t)\b/.test(el.className)) { var need = rowFloor(); if (need > s) s = Math.min(need, Math.round(max * 1.35)); }
      // lyrics keep their own line breaks while they can: the size is the largest at which every line fits
      var keep = /\blyr\b/.test(el.className) && !(rw && rh && rw < rh);
      if (keep) { el.style.whiteSpace = "pre"; el.style.width = "max-content"; el.style.maxWidth = "none"; }
      el.style.fontSize = s + "px";
      // a wrapping block is as wide as its box, so it only counts as too wide when a word spills out of it
      if (!keep && limW) el.style.maxWidth = limW + "px";
      var guard = 0, wide = function () { return keep ? limW && el.offsetWidth > limW : el.scrollWidth > el.clientWidth + 2; };
      while (guard++ < 80 && s > minS && (el.scrollHeight > limH || wide())) { s -= 4; el.style.fontSize = s + "px"; }
      if (keep) { el.style.width = ""; el.style.maxWidth = ""; if (s <= minS) el.style.whiteSpace = ""; }
    }
    fitMoved(root);
    shrinkLines(root);
  }

  function slideHtml(d, ph, t) {
    var f = S.feed;
    switch (d.kind) {
      case "countdown": return countdownHtml(f, ph, t);
      case "order": return orderHtml(f, ph, t);
      case "week": return weekHtml(f, t);
      case "events": return eventsHtml(f.events.slice(d.from, d.from + 3), "Події", "Найближчі події");
      case "ann": return annHtml(f.announcements[d.i]) + (ph.phase === "before" && ph.start > t ? '<div class="ann-cd"><i></i>Служіння почнеться о ' + hhmm(ph.start) + " · через " + Math.max(1, Math.ceil((ph.start - t) / 60000)) + " хв</div>" : "");
      case "give": return giveHtml(f.giving, f);
      case "birthdays": return birthdaysHtml(f.birthdays);
      case "prayers": return prayersHtml(f.prayers);
      case "newcomer": return newcomerHtml(f.newcomer, f);
      case "item": return itemHtml(d.item);
      case "poll": return pollHtml(d.poll);
      case "reading": var rd = readingToday(); return rd ? readingHtml(rd) : welcomeHtml(f, ph, t);
      case "guest": return guestHtml(f) || welcomeHtml(f, ph, t);
      case "glance": return glanceHtml(f, t) || welcomeHtml(f, ph, t);
      case "closing": return closingHtml(f, t);
      case "celebrate": return celList().length ? celebrateHtml(celList()) : welcomeHtml(f, ph, t);
      case "stream": return stream() ? streamSlideHtml(stream()) : welcomeHtml(f, ph, t);
      default: return welcomeHtml(f, ph, t);
    }
  }

  function celList() { var c = S.extras && S.extras.celebrations; return Array.isArray(c) && S.prefs.celebrations !== "off" ? c : []; }
  function glanceOn(f, t) { return upcomingServices(f, t, 1).length > 0; }
  function glanceHtml(f, t) {
    var u = upcomingServices(f, t, 1)[0]; if (!u) return "";
    var when = u.d === 0 ? "Сьогодні" : u.d === 1 ? "Завтра" : cap(WD_LONG[u.s.weekday]);
    var cards = [];
    var c = city();
    if (WX && c && WX.city === c[0] && Date.now() - WX.at < 3 * 3600000) cards.push('<div class="gl-c glass"><div class="gl-k">Погода · ' + esc(c[1] || c[0]) + '</div><div class="gl-v">' + (WX.t === 0 ? "0°" : (WX.t < 0 ? "−" : "+") + Math.abs(WX.t) + "°") + '</div><div class="gl-s">' + esc(cap(wxText(WX.code))) + "</div></div>");
    var rd = readingToday();
    var rr = rd && rd.day && rd.day.refs && rd.day.refs[0];
    if (rr && rr.label) cards.push('<div class="gl-c glass"><div class="gl-k">Читаємо разом · день ' + rd.day.day + '</div><div class="gl-v sm">' + esc(rr.label) + '</div><div class="gl-s">' + esc(rd.plan || rd.group || "") + "</div></div>");
    cards.push('<div class="gl-c glass"><div class="gl-k">Сьогодні</div><div class="gl-v sm">' + esc(cap(longDate(t))) + '</div><div class="gl-s">' + esc(seasonWord(t)) + "</div></div>");
    return '<div class="glance"><div class="eyebrow">Найближче зібрання</div><div class="gl-when">' + esc(when) + " · " + esc(trimTime(u.s.start_time)) + '</div><div class="h1" data-fit="110" data-min="60" data-h="260">' + esc(sc(u.s.title)) + '</div><div class="gl-row">' + cards.join("") + "</div></div>";
  }
  // seasons only from nature, never from holidays
  function seasonWord(t) { var m = new Date(t).getMonth(); return m === 11 || m < 2 ? "Зима" : m < 5 ? "Весна" : m < 8 ? "Літо" : "Осінь"; }
  // a quiet tint of the season in the background (from nature only: frost, new leaves, sun, falling leaves)
  // the room's light follows the day and the weather outside: frost and snow, rain, fog, sun rays, night stars.
  // «Тихо живий» keeps it faint; «Кінематографічний» makes it fuller. Songs, prayer and the Supper stop it.
  function motion() { return S.prefs.motion === "cine" ? "cine" : "calm"; }
  function wxKind() {
    var c = WX && Date.now() - WX.at < 3 * 3600000 ? WX.code : null, h = minOfDay(now()) / 60, night = h < 6.5 || h >= 19;
    if (Q.wx) return Q.wx;
    if (c == null) return night ? "stars" : "";
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return "snow";
    if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95) return "rain";
    if (c === 45 || c === 48) return "fog";
    if (night) return c <= 2 ? "stars" : "";
    return c <= 1 ? "sun" : c <= 3 ? "cloud" : "";
  }
  var AMB = "";
  function applyAmbient() {
    var b = document.body, h = minOfDay(now()) / 60, tod = h < 6 ? "night" : h < 11 ? "morning" : h < 17 ? "day" : h < 21 ? "evening" : "night";
    ["morning", "day", "evening", "night"].forEach(function (x) { b.classList.toggle("tod-" + x, x === tod); });
    b.classList.toggle("motion-cine", motion() === "cine");
    var k = wxKind(), sig = k + ":" + motion() + ":" + (S.prefs.lite ? 1 : 0) + ":" + (document.body.classList.contains("fx-low") ? 1 : 0);
    if (sig === AMB) return; AMB = sig;
    var el = $("wxfx"); if (!el) return;
    // a few well-placed pieces read as weather; more only costs frames on a TV stick
    var n = { snow: 22, rain: 22, stars: 18, sun: 2, fog: 2, cloud: 2 }[k] || 0;
    if (motion() !== "cine" && k !== "sun" && k !== "fog" && k !== "cloud") n = Math.ceil(n * 0.55);
    if (document.body.classList.contains("fx-low")) n = Math.ceil(n / 2);
    var out = "";
    for (var i = 0; i < n; i++) {
      var x = (i * 41 + 7) % 100, d, dl, sz;
      if (k === "snow") { d = 14 + (i * 7) % 12; dl = -((i * 3.1) % d); sz = 4 + (i * 3) % 7; out += '<i class="sn" style="left:' + x + "%;width:" + sz + "px;height:" + sz + "px;animation-duration:" + d + "s;animation-delay:" + dl.toFixed(1) + 's"></i>'; }
      else if (k === "rain") { d = 1.1 + (i * 0.13) % 0.9; dl = -((i * 0.37) % d); out += '<i class="rn" style="left:' + x + "%;animation-duration:" + d.toFixed(2) + "s;animation-delay:" + dl.toFixed(2) + 's"></i>'; }
      else if (k === "stars") { var y = (i * 29 + 13) % 70; d = 3 + (i * 7) % 6; out += '<i class="st" style="left:' + x + "%;top:" + y + "%;animation-duration:" + d + "s;animation-delay:-" + (i % 5) + 's"></i>'; }
      else out += '<i class="' + k + i + '"></i>';
    }
    el.className = "wxfx wx-" + (k || "none");
    el.innerHTML = out;
  }
  function applySeason() { var m = new Date(now()).getMonth(), k = m === 11 || m < 2 ? "winter" : m < 5 ? "spring" : m < 8 ? "summer" : "autumn"; var b = document.body; ["winter", "spring", "summer", "autumn"].forEach(function (x) { b.classList.toggle("season-" + x, x === k); }); }
  function greeting(t) { var m = minOfDay(t); return m < 300 ? "Мир вам" : m < 720 ? "Доброго ранку" : m < 1080 ? "Доброго дня" : "Доброго вечора"; }
  // after a gathering: a warm goodbye with the next gatherings, and where to find the week's news
  function closingHtml(f, t) {
    var up = upcomingServices(f, t, 3);
    var row = up.map(function (x, k) {
      var when = x.d === 0 ? "Сьогодні" : x.d === 1 ? "Завтра" : cap(WD_LONG[x.s.weekday]);
      return '<div class="wl-c glass' + (k === 0 ? " first" : "") + '"><div class="wl-w">' + esc(when) + '</div><div class="wl-t">' + esc(trimTime(x.s.start_time)) + '</div><div class="wl-n">' + esc(sc(x.s.title)) + "</div></div>";
    }).join("");
    var url = f.congregation.slug ? ORIGIN + "/c/" + encodeURIComponent(f.congregation.slug) : null;
    return '<div class="welcome wl closing"><div class="eyebrow">Дякуємо, що були з нами</div><div class="h1">' + (minOfDay(t) >= 1080 ? "Доброго вечора й миру вам!" : "Гарного тижня!") + '</div><div class="lead" style="margin-top:20px">' +
      (up.length ? "Чекаємо на вас знову" : esc(f.congregation.name)) + "</div>" + (row ? '<div class="wl-row">' + row + "</div>" : "") +
      (url ? '<div class="cl-url"><i class="cl-qr">' + qrSvg(url, 112) + '</i><span>Розклад і новини церкви</span><b>' + esc(url.replace(/^https?:\/\//, "")) + "</b></div>" : "") + "</div>";
  }
  function welcomeHtml(f, ph, t) {
    var v = f.verse;
    var ey = ph.phase === "after" ? "Дякуємо, що були з нами" : greeting(t);
    if (v && v.text) return '<div class="welcome"><div class="eyebrow">' + esc(ey) + '</div><div class="rule"></div><div class="verse-t" data-fit="120" data-min="48" data-h="620">«' + esc(typeset([v.text])[0]) + '»</div><div class="verse-r">' + esc(v.reference) + "</div></div>";
    if (v) return '<div class="welcome"><div class="eyebrow">' + esc(ey) + '</div><div class="h1">Вірш тижня</div><div class="verse-t">' + esc(v.reference) + "</div></div>";
    var up = upcomingServices(f, t, 3);
    var row = up.length ? '<div class="wl-row">' + up.map(function (x, k) {
      var when = x.d === 0 ? "Сьогодні" : x.d === 1 ? "Завтра" : WD_LONG[x.s.weekday];
      return '<div class="wl-c glass' + (k === 0 ? " first" : "") + '"><div class="wl-w">' + esc(when) + '</div><div class="wl-t">' + esc(trimTime(x.s.start_time)) + '</div><div class="wl-n">' + esc(sc(x.s.title)) + "</div></div>";
    }).join("") + "</div>" : "";
    return '<div class="welcome wl"><div class="eyebrow">' + esc(ey) + '</div><div class="h1">Ласкаво просимо!</div><div class="lead" style="margin-top:20px">' + esc(f.congregation.name) + "</div>" + row + "</div>";
  }
  function upcomingServices(f, t, n) {
    var nw = f.next_week; if (!nw || !nw.services || !nw.services.length) return [];
    var today = wdIdx(t), m = minOfDay(t);
    return nw.services.map(function (s) { var d = (s.weekday - today + 7) % 7, sm = toMin(s.start_time); if (d === 0 && sm <= m) d = 7; return { k: d * 1440 + sm, s: s, d: d }; })
      .sort(function (a, b) { return a.k - b.k; }).slice(0, n);
  }
  function nextServiceText(f, t) {
    var nw = f.next_week; if (!nw || !nw.services.length) return "";
    var today = wdIdx(t), m = minOfDay(t), best = null;
    nw.services.forEach(function (s) { var d = (s.weekday - today + 7) % 7, sm = toMin(s.start_time); if (d === 0 && sm <= m) d = 7; var k = d * 1440 + sm; if (!best || k < best.k) best = { k: k, s: s, d: d }; });
    if (!best) return "";
    var when = best.d === 0 ? "Сьогодні" : best.d === 1 ? "Завтра" : WD_LONG[best.s.weekday];
    return "Наступне служіння: " + when + " о " + trimTime(best.s.start_time) + " · " + best.s.title;
  }

  function countdownHtml(f, ph, t) {
    var o = f.order_of_service, left = Math.max(0, ph.start - t), mm = Math.floor(left / 60000), ss = Math.floor(left % 60000 / 1000);
    var frac = 1 - left / LEAD_BEFORE_MS, R = 56, C = 2 * Math.PI * R;
    var items = (o.items || []).slice(0, 4).map(function (it, i) { return '<div class="oi"><div class="n">' + pad2(i + 1) + '</div><div class="t"><b>' + esc(it.title || kindLabel(it.kind)) + "</b>" + (it.subtitle ? "<span>" + esc(it.subtitle) + "</span>" : "") + "</div></div>"; }).join("");
    return '<div class="cd' + (left < 300000 ? " cd-big" : "") + '"><div class="cd-l"><div class="eyebrow">Служіння починається через</div><div class="cd-n' + (left < 60000 ? " last" : "") + (left < 300000 ? " final" : "") + '" id="cdn">' + cdFmt(left) + '</div><div class="h2">' + esc(sc(o.title)) + '</div><div class="lead" style="margin-top:18px">Початок о ' + hhmm(ph.start) + (o.communion ? " · Спомин (Вечеря Господня)" : "") + "</div></div>" +
      '<div class="cd-r glass"><div style="display:flex;align-items:center;margin-bottom:20px"><div class="ring"><svg viewBox="0 0 132 132"><circle cx="66" cy="66" r="' + R + '" stroke="rgba(255,255,255,.1)" stroke-width="8" fill="none"/><circle id="cdring" cx="66" cy="66" r="' + R + '" stroke="url(#rg)" stroke-width="8" fill="none" stroke-linecap="round" stroke-dasharray="' + C + '" stroke-dashoffset="' + (C * (1 - clamp(frac, 0, 1))) + '"/><defs><linearGradient id="rg"><stop offset="0" style="stop-color:var(--gold2,#F7E2AE)"/><stop offset="1" style="stop-color:var(--gold,#D9A94F)"/></linearGradient></defs></svg></div><div style="margin-left:28px"><div class="eyebrow soft">Порядок служіння</div><div class="h3" style="margin-top:6px">Що на нас чекає</div></div></div>' +
      '<div class="order-list" style="padding:0">' + items + "</div></div></div>";
  }
  function cdFmt(left) { return pad2(Math.floor(left / 60000)) + '<small>хв</small>' + pad2(Math.floor(left % 60000 / 1000)) + '<small>с</small>'; }
  function tickCountdown() {
    var el = $("cdn"); if (!el || !S.feed) return;
    var ph = phaseInfo(S.feed, now()); if (ph.phase !== "before") return;
    var left = Math.max(0, ph.start - now());
    el.innerHTML = cdFmt(left);
    el.className = "cd-n" + (left < 60000 ? " last" : "") + (left < 300000 ? " final" : "") + (left > 0 && left <= 10000 ? " flip" + (Math.floor(left / 1000) % 2 ? " f2" : "") : "");
    // the last five minutes: the order steps aside and the time takes the whole screen, with a soft gold glow
    var cd = el.parentNode && el.parentNode.parentNode; if (cd && cd.classList) cd.classList.toggle("cd-big", left < 300000);
    var r = $("cdring"); if (r) { var C = 2 * Math.PI * 56; r.setAttribute("stroke-dashoffset", C * (1 - clamp(1 - left / LEAD_BEFORE_MS, 0, 1))); }
  }
  var KIND_UK = { song: "Пісня", hymn: "Пісня", worship: "Хвала", scripture: "Читання", reading: "Читання", sermon: "Проповідь", prayer: "Молитва", communion: "Спомин", lords_supper: "Спомин", announcement: "Оголошення", announcements: "Оголошення", offering: "Пожертва", giving: "Пожертва", welcome: "Привітання", benediction: "Заключна молитва", testimony: "Свідчення", baptism: "Хрещення", video: "Відео", children: "Діти" };
  function kindLabel(k) { return KIND_UK[k] || ""; }
  function orderCurrent(o, ph, t) {
    var items = o.items || [], d = orderDurationMs(items);
    if (!d || t < ph.start) return -1;
    var el = t - ph.start, acc = 0;
    for (var i = 0; i < items.length; i++) { acc += (items[i].duration_seconds || 0) * 1000; if (el < acc) return i; }
    return items.length - 1;
  }
  function orderHtml(f, ph, t) {
    var o = f.order_of_service, items = o.items || [], cur = orderCurrent(o, ph, t);
    var from = Math.max(0, Math.min(cur - 1, items.length - 5)), rows = "";
    for (var i = from; i < Math.min(items.length, from + 5); i++) {
      var it = items[i];
      rows += '<div class="oi ' + (i < cur ? "done" : i === cur ? "now" : "") + '"><div class="n">' + pad2(i + 1) + '</div><div class="t"><b>' + esc(it.title || kindLabel(it.kind) || "—") + "</b>" + (it.subtitle || it.reference ? "<span>" + esc([it.subtitle, it.reference].filter(Boolean).join(" · ")) + "</span>" : "") + '</div><div class="k">' + esc(kindLabel(it.kind)) + "</div></div>";
    }
    var left = Math.max(0, Math.round((ph.end - t) / 60000));
    return '<div class="order"><div class="order-l">' + (o.is_live ? '<div><span class="livebadge"><i></i>НАЖИВО</span></div>' : '<div><span class="livebadge now"><i></i>ЗАРАЗ ІДЕ</span></div>') +
      '<div class="h1" style="font-size:80px">' + esc(sc(o.title)) + '</div><div class="lead" style="margin-top:20px">Почалося о ' + hhmm(ph.start) + "<br>" + (left > 0 ? "Ще приблизно " + left + " хв" : "Завершуємо") + "</div>" + (o.communion ? '<div class="lead gold" style="margin-top:20px">Сьогодні Спомин</div>' : "") + "</div>" +
      '<div class="order-list">' + (rows || '<div class="lead">Порядок служіння ще не додано</div>') + "</div></div>";
  }

  function weekCells(f, t) {
    var nw = f.next_week || { services: [], events: [] }, out = [];
    for (var d = 0; d < 7; d++) {
      var ms = t + d * 86400000, wi = wdIdx(ms), key = dayKey(ms), rows = [];
      nw.services.forEach(function (s) { if (s.weekday === wi) rows.push({ time: trimTime(s.start_time), title: s.title, ev: false, sort: toMin(s.start_time) }); });
      (nw.events || []).forEach(function (e) { var st = Date.parse(e.starts_at); if (dayKey(st) === key) rows.push({ time: hhmm(st), title: e.title, ev: true, sort: minOfDay(st) }); });
      rows.sort(function (a, b) { return a.sort - b.sort; });
      out.push({ wi: wi, day: dayNum(ms), today: d === 0, rows: rows });
    }
    return out;
  }
  function weekHtml(f, t) {
    var cells = weekCells(f, t).map(function (c) {
      var nowM = minOfDay(t);
      var rows = c.rows.slice(0, 3).map(function (r) {
        var st = "", dm = r.sort - nowM;
        if (c.today && dm > 0 && dm <= 180) st = '<em class="ws-in">через ' + (dm >= 60 ? Math.floor(dm / 60) + " год " + (dm % 60 ? dm % 60 + " хв" : "") : dm + " хв") + "</em>";
        else if (c.today && dm <= 0 && dm > -90) st = '<em class="ws-now"><i></i>Зараз</em>';
        return '<div class="ws' + (r.ev ? " ev" : "") + (st ? " hot" : "") + '"><b>' + esc(r.time) + "</b><span>" + esc(sc(r.title)) + "</span>" + st + "</div>";
      }).join("");
      var nr = Math.min(c.rows.length, 3);
      return '<div class="wd glass' + (c.today ? " today" : "") + (!rows && !c.today ? " mt" : "") + (nr ? " n" + nr : "") + '"><div><div class="wd-h">' + (c.today ? "Сьогодні" : WD_SHORT[c.wi]) + '</div><div class="wd-d">' + c.day + "</div></div>" + (rows || '<div class="wd-empty">Немає зібрань</div>') + "</div>";
    }).join("");
    // an optional giving QR in the free corner of the header (Налаштування → «QR пожертви на розкладі»)
    var gu = S.prefs.weekgive !== false && giveUrl(f), gv = S.prefs.weekgive === "side" || S.prefs.weekgive === "top" ? S.prefs.weekgive : "band";
    var camp = campsOf(f.giving)[0], pct = camp && camp.goal_amount ? clamp(100 * camp.current_amount / camp.goal_amount, 0, 100) : 0, gm = camp ? monthOf(camp) : null, lm = camp ? null : linkMonth();
    var campHtml = camp ? '<div class="wg-camp"><div class="wg-camp-h">' + esc(camp.title) + "<span>" + money(camp.current_amount) + (camp.goal_amount ? " / " + money(camp.goal_amount) : "") + "</span></div>" + (camp.goal_amount && S.prefs.givebar !== false ? '<div class="bar"><b style="width:' + pct.toFixed(1) + '%"></b></div>' : "") + (gm != null ? '<div class="wg-month">Зібрано цього місяця <b>' + money(gm) + "</b></div>" : "") + "</div>"
      : lm != null ? '<div class="wg-camp wg-link"><div class="wg-camp-h">Зібрано цього місяця<span>' + money(lm) + "</span></div></div>" : "";
    var gq = "";
    if (gu && gv === "top") gq = '<div class="wk-give"><div class="qr">' + qrSvg(gu, 132) + '</div><div class="wk-give-t"><b>Пожертва онлайн</b><span>Наведіть камеру телефону</span></div></div>';
    if (gu && gv === "side") gq = '<div class="wg-side glass"><div class="eyebrow">Пожертва</div><div class="wg-h">Підтримати служіння</div><div class="qr">' + qrSvg(gu, 260) + '</div><div class="wg-s">Наведіть камеру телефону</div>' + campHtml + "</div>";
    if (gu && gv === "band") gq = '<div class="wg-band glass"><div class="qr">' + qrSvg(gu, 236) + '</div><div class="wg-band-t"><div class="eyebrow">Пожертва онлайн</div><div class="wg-h">Підтримати служіння</div><div class="wg-s">Наведіть камеру телефону на код</div></div>' + (campHtml || bandWord(f)) + "</div>";
    var head = '<div class="eyebrow">Розклад</div><div class="h2">Цього тижня в церкві</div>';
    if (gv === "side" && gq) return '<div class="week wk-side"><div class="wk-main">' + head + '<div class="week-grid">' + cells + "</div></div>" + gq + "</div>";
    return '<div class="week' + (gq ? " wk-" + gv : "") + '">' + (gv === "top" ? gq : "") + head + '<div class="week-grid">' + cells + "</div>" + (gv === "band" ? gq : "") + "</div>";
  }
  // the band's right side when no campaign runs: the church's own giving note, or 2 Cor 9:7
  function bandWord(f) {
    var sub = f.giving && f.giving.subtitle;
    return '<div class="wg-word">' + (sub ? esc(sub) : "«Кожен давай, як серце твоє призволяє, не в смутку й не з примусу, бо Бог любить того, хто з радістю дає!»<span>2 Коринтян 9:7</span>") + "</div>";
  }
  var CAT_UK = { service: "Служіння", worship: "Хвала", youth: "Молодь", children: "Діти", kids: "Діти", family: "Сім’я", women: "Сестри", men: "Брати", outreach: "Євангелізація", study: "Вивчення", bible_study: "Вивчення Біблії", prayer: "Молитва", meeting: "Зустріч", conference: "Конференція", camp: "Табір", concert: "Концерт", singing: "Вечір співу" };
  // no cover: a quiet pattern tinted by kind of event (ph-d still carries the date)
  var CAT_ART = { service: "sv", worship: "sv", prayer: "sv", youth: "yo", children: "yo", kids: "yo", family: "yo", women: "fe", men: "fe", meeting: "fe", study: "st", bible_study: "st", conference: "st", outreach: "ou", camp: "ou", concert: "si", singing: "si" };
  function eventsHtml(list, ey, title) {
    var cards = list.map(function (e) {
      var st = Date.parse(e.starts_at), cat = CAT_UK[e.category] || "";
      var cv = e.cover_image_url ? '<div class="cv" style="background-image:url(\'' + esc(e.cover_image_url) + '\')"></div>' : '<div class="cv ph c-' + (CAT_ART[e.category] || "x") + '"><div class="ph-d">' + dayNum(st) + "<span>" + esc(monthShort(st)) + "</span></div></div>";
      return '<div class="evc glass">' + cv + (cat ? '<div class="cat">' + esc(cat) + "</div>" : "") + '<div class="bd"><div class="date-chip">' + (e.cover_image_url ? "<b>" + dayNum(st) + "</b><span>" + esc(monthShort(st)) + " · " : "<span>") + WD_SHORT[wdIdx(st)] + " " + hhmm(st) + "</span></div><h3 data-fit=44 data-min=30 data-h=150>" + esc(typeset([sc(e.title)])[0]) + "</h3>" + (e.location ? "<p>" + esc(e.location) + "</p>" : "") + "</div></div>";
    }).join("");
    return '<div class="events"><div class="eyebrow">' + esc(ey) + '</div><div class="h2">' + esc(title) + '</div><div class="ev-row">' + cards + "</div></div>";
  }
  function annHtml(a, pos) {
    if (!a) return "";
    return '<div class="ann">' + (a.cover_image_url ? '<div class="pic" style="background-image:url(\'' + esc(a.cover_image_url) + '\')"></div>' : "") +
      '<div class="tx"><div class="eyebrow">Оголошення' + (pos ? " · " + pos : "") + '</div><div class="h1" data-fit="96" data-min="56" data-h="380">' + esc(sc(a.title)) + "</div>" + (a.excerpt ? '<div class="lead" style="margin-top:32px">' + esc(a.excerpt) + "</div>" : "") + "</div></div>";
  }
  // SCREEN-GIVING-MONTH-01 / GIVING-LINK-JAR-01: «Зібрано цього місяця» from Church UA (get_screen_giving, screen token):
  // the month's sum of a collection with a Monobank jar, or of the jar behind the donation button when no collection has
  // one. Aggregates only; the jar balance never reaches a screen. Asked every 10 min while the giving tile is on.
  var MONTH_GEN = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"];
  var GIV = null;
  function campsOf(g) { return S.demo && Q.givlink === "1" ? [] : (g && g.campaigns) || []; }
  function monthOf(c) {
    if (!GIV || !c) return null;
    for (var i = 0; i < GIV.camps.length; i++) if (GIV.camps[i].title === c.title && GIV.camps[i].jar && typeof GIV.camps[i].month_total_uah === "number") return GIV.camps[i].month_total_uah;
    return null;
  }
  function linkMonth() { return GIV && GIV.link != null ? GIV.link : null; }
  function freshMonth(iso) { var d = new Date(Date.parse(iso || "")), n = new Date(now()); return isFinite(d) && d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear(); }
  function pollGiving() {
    clearTimeout(timers.giv);
    if (S.demo) {
      GIV = Q.giv === "1" || Q.givlink === "1" ? { camps: [{ title: "Генератор для укриття", jar: true, month_total_uah: 8450 }], link: Q.givlink === "1" ? 12350 : null } : null;
      return;
    }
    if (S.phase !== "active" || !S.feed || !S.feed.giving && !giveUrl(S.feed)) { later("giv", pollGiving, 10 * 60000); return; }
    rpc("get_screen_giving").then(function (r) {
      var b = r.ok ? r.body : null, g = isObj(b) && b.status === "active" ? b.giving : undefined, next = 10 * 60000;
      if (g === null) GIV = null; // the giving tile is off for this screen
      else if (isObj(g)) {
        var lj = isObj(g.link_jar) && typeof g.link_jar.month_total_uah === "number" && freshMonth(g.link_jar.month_start) ? g.link_jar.month_total_uah : null;
        var before = JSON.stringify(GIV);
        GIV = { camps: Array.isArray(g.campaigns) ? g.campaigns.filter(isObj) : [], link: lj };
        if (JSON.stringify(GIV) !== before) { H.sig = ""; if (S.screen === "hall") renderHall(true); }
      } else if (r.status === 404) next = 60 * 60000; // this Church UA has no get_screen_giving yet
      later("giv", pollGiving, next);
    });
  }
  function absUrl(u) { if (!u) return null; if (/^https:\/\//.test(u)) return u; if (u.charAt(0) === "/") return ORIGIN + u; return null; }
  function giveUrl(f) { return absUrl(f.giving && f.giving.url) || (f.congregation.slug ? ORIGIN + "/c/" + encodeURIComponent(f.congregation.slug) : null); }
  function giveHtml(g, f) {
    var url = giveUrl(f);
    var list = campsOf(g), lm = list.length ? null : linkMonth();
    var camps = list.slice(0, 2).map(function (c) {
      var pct = c.goal_amount ? clamp(100 * c.current_amount / c.goal_amount, 0, 100) : 0, gm = monthOf(c);
      return '<div class="camp glass"><div class="camp-h">' + esc(c.title) + "<span>" + money(c.current_amount) + (c.goal_amount ? " / " + money(c.goal_amount) : "") + "</span></div>" + (c.goal_amount && S.prefs.givebar !== false ? '<div class="bar"><b style="width:' + pct.toFixed(1) + '%"></b></div>' : "") + (gm != null ? '<div class="camp-m">Зібрано цього місяця <b>' + money(gm) + "</b></div>" : "") + (c.end_date && c.end_date >= dayKey(now()) ? "<small>До " + esc(c.end_date.split("-").reverse().join(".")) + "</small>" : "") + "</div>";
    }).join("") + (lm != null ? '<div class="camp glass"><div class="camp-h">Зібрано цього місяця<span>' + money(lm) + "</span></div><small>Від 1 " + MONTH_GEN[new Date(now()).getMonth()] + "</small></div>" : "");
    return '<div class="give"><div class="tx"><div class="eyebrow">Пожертва</div><div class="h1">' + esc(g.button_label || "Підтримати служіння") + "</div>" + (g.subtitle ? '<div class="lead" style="margin-top:24px">' + esc(g.subtitle) + "</div>" : "") + camps + "</div>" + (url ? qrBlock(url, 400) : "") + "</div>";
  }
  function initials(b) { return (b.first_name || "?").charAt(0) + (b.last_initial || ""); }
  function birthdaysHtml(list) {
    var cards = list.slice(0, 3).map(function (b) {
      return '<div class="bdc glass"><div class="av">' + esc(initials(b)) + "</div><b>" + esc(b.first_name + (b.last_initial ? " " + b.last_initial + "." : "")) + "</b><span>" + (b.is_today ? "Сьогодні!" : b.days_until === 1 ? "Завтра" : b.day + "." + pad2(b.month)) + "</span></div>";
    }).join("");
    return '<div class="people"><div class="eyebrow">Іменинники</div><div class="h1">Вітаємо з днем народження</div><div class="bd-row">' + cards + "</div></div>";
  }
  function prayersHtml(list) {
    return '<div class="people"><div class="eyebrow">Молитовні потреби</div><div class="h2">Помолимось разом</div>' + list.slice(0, 2).map(function (p, i) { return '<div class="pr glass" style="animation-delay:' + (i * 6) + 's"><b>' + esc(p.title) + "</b>" + (p.body ? "<p>" + esc(p.body.slice(0, 220)) + "</p>" : "") + "</div>"; }).join("") + "</div>";
  }
  function newcomerHtml(n, f) {
    var rows = [["Адреса", [n.address, n.city].filter(Boolean).join(", ")], ["Що взяти", n.what_to_bring], ["Чого чекати", n.expect], ["Діти", n.children], ["Парковка", n.parking], ["Одяг", n.dress]].filter(function (r) { return r[1]; }).slice(0, 4);
    var url = f.congregation.slug ? ORIGIN + "/c/" + encodeURIComponent(f.congregation.slug) : null;
    return '<div class="give"><div class="tx"><div class="eyebrow">Вперше в нас?</div><div class="h1">Раді знайомству!</div><div class="glass card nw" style="margin-top:40px">' + rows.map(function (r) { return '<div class="kv"><span>' + esc(r[0]) + "</span><b>" + esc(r[1]) + "</b></div>"; }).join("") + "</div></div>" + (url ? qrBlock(url, 340) : "") + "</div>";
  }
  function itemHtml(it) {
    var p = it.payload;
    if (it.kind === "pin_event") { var st = Date.parse(p.starts_at); return '<div class="item"><div class="eyebrow">Не пропустіть</div><div class="h1">' + esc(sc(p.title)) + "</div>" + (isFinite(st) ? '<div class="lead" style="margin-top:28px">' + esc(cap(longDate(st))) + " · " + hhmm(st) + (p.location ? " · " + esc(p.location) : "") + "</div>" : "") + "</div>"; }
    if (it.kind === "pin_announcement") return '<div class="item"><div class="eyebrow">Оголошення</div><div class="h1">' + esc(sc(p.title)) + "</div>" + (p.excerpt ? '<div class="lead" style="margin-top:28px">' + esc(p.excerpt) + "</div>" : "") + "</div>";
    if (it.kind === "scripture") return verseItemHtml(it);
    if (it.kind === "song") return songItemHtml(p);
    if (it.kind === "note") return '<div class="item"><div class="eyebrow">' + esc(p.title || "До уваги") + '</div><div class="verse-t" style="font-style:normal" data-fit="104" data-min="44" data-h="640">' + esc(p.text) + "</div></div>";
    if (it.kind === "celebration") { var c = { baptism: ["🕊", "Хрещення"], wedding: ["💍", "Весілля"], new_member: ["🤝", "Новий член церкви"] }[p.celebration] || ["✨", ""]; return '<div class="item"><div class="cel">' + c[0] + '</div><div class="eyebrow" style="margin-top:36px">' + esc(c[1]) + '</div><div class="h1">' + esc(p.name) + "</div>" + (p.line ? '<div class="lead" style="margin-top:24px">' + esc(p.line) + "</div>" : "") + "</div>"; }
    if (it.kind === "volunteer") return '<div class="give"><div class="tx"><div class="eyebrow">Потрібна допомога</div><div class="h1" data-fit="104" data-min="56" data-h="300">' + esc(p.title) + '</div><div class="lead" style="margin-top:28px">Потрібно ще</div><div class="vol-n">' + p.needed + '</div><div class="lead">' + plural(p.needed, "людина", "людини", "людей") + "</div></div>" + qrBlock(ORIGIN + "/serving", 340) + "</div>";
    return "";
  }
  function pollHtml(p) {
    var url = p.code ? ORIGIN + "/poll/" + encodeURIComponent(p.code) : null;
    var body = "";
    if (p.kind === "questions") body = (p.questions || []).slice(0, 4).map(function (q) { return '<div class="q glass"><b>' + esc(q.text) + "</b><span>+" + (q.votes || 0) + "</span></div>"; }).join("") || '<div class="lead" style="margin-top:30px">Надсилайте запитання — ведучий покаже їх тут</div>';
    else {
      // KIOSK-POLL-FIT-01: the leading answer glows gold, the rest step back; a finished poll marks the winner with ✓
      var tot = Math.max(1, p.total || 0), opts = (p.options || []).slice(0, 5), top = -1, best = 0;
      for (var oi = 0; oi < opts.length; oi++) if ((opts[oi].count || 0) > best) { best = opts[oi].count || 0; top = oi; }
      for (oi = 0; oi < opts.length; oi++) if (oi !== top && (opts[oi].count || 0) === best && best > 0) top = -1;
      body = opts.map(function (o, k) { var pc = 100 * (o.count || 0) / tot, win = k === top; return '<div class="opt' + (top < 0 ? "" : win ? " o-top" : " o-rest") + '"><div class="opt-h"><em>' + (win && p.status !== "open" ? "✓ " : "") + esc(o.label) + "</em><span>" + Math.round(pc) + '%</span></div><div class="bar"><b style="width:' + pc.toFixed(1) + '%"></b></div></div>'; }).join("");
    }
    // POLL-AUDIENCE-01: a members-only poll says so, so guests know why the phone asks them to sign in
    var who = p.audience === "members" ? (p.status === "open" ? " · голосують члени церкви" : " · голосували члени церкви") : "";
    var nq = (p.questions || []).length;
    var state = p.kind === "questions" ? (p.status === "open" ? "Запитання приймаються" : "Прийом запитань завершено") + (nq ? " · " + nq + " " + plural(nq, "запитання", "запитання", "запитань") : "") + who : p.status === "open" ? "Голосування триває · " + (p.total || 0) + " " + plural(p.total || 0, "голос", "голоси", "голосів") + who : "Голосування завершено · " + (p.total || 0) + " " + plural(p.total || 0, "голос", "голоси", "голосів") + who;
    return '<div class="poll"><div class="tx"><div class="eyebrow">' + (p.kind === "questions" ? "Запитання із залу" : "Опитування") + '</div><div class="h2">' + esc(p.title) + '</div><div class="lead" style="margin:14px 0 10px;font-size:28px">' + state + "</div>" + body + "</div>" + (url && p.status === "open" ? qrBlock(url, 360, p.kind === "questions" ? "Наведіть камеру телефону, щоб надіслати запитання" : "Наведіть камеру телефону, щоб проголосувати") : "") + "</div>";
  }
  function qrBlock(url, size, cap) {
    return '<div class="qrb"><div class="qr">' + qrSvg(url, size) + '</div><div class="qr-t"><div class="qr-url">' + esc(url.replace(/^https:\/\//, "")) + "</div>" + (cap ? '<div class="qr-cap">' + esc(cap) + "</div>" : "") + "</div></div>";
  }
  function qrSvg(text, size) {
    try {
      var q = qrcode(0, "M"); q.addData(text); q.make();
      var n = q.getModuleCount(), c = size / n, d = "";
      for (var r = 0; r < n; r++) for (var x = 0; x < n; x++) if (q.isDark(r, x)) d += "M" + (x * c).toFixed(2) + " " + (r * c).toFixed(2) + "h" + c.toFixed(2) + "v" + c.toFixed(2) + "h-" + c.toFixed(2) + "z";
      return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + " " + size + '" shape-rendering="crispEdges"><path d="' + d + '" fill="#0b1022"/></svg>';
    } catch (e) { return ""; }
  }

  // the addresses of all slides, asked for when the deck changed; they only serve to load ahead, so a refusal costs nothing.
  // One that is null (no picture yet, or its link ran out) is asked for again, and the one known before stays meanwhile.
  function deckList(lv) {
    if (S.demo || !lv.deck_rev || (lv.deck_id + ":" + lv.deck_rev === DECK.key && !DECK.holes) || DECK.busy || Date.now() < DECK.wait) return;
    DECK.busy = true; var token = S.token;
    rpc("get_screen_deck").then(function (r) {
      DECK.busy = false; var b = r.ok ? r.body : null;
      if (token !== S.token) return;
      if (!isObj(b) || !Array.isArray(b.urls) || typeof b.deck_rev !== "string") { DECK.wait = Date.now() + 60000; return; }
      var key = lv.deck_id + ":" + b.deck_rev.slice(0, 64), had = DECK.key === key ? DECK.urls : [];
      DECK.holes = false;
      DECK.urls = b.urls.slice(0, 200).map(function (u, i) { var x = pictureUrl(u); if (!x) DECK.holes = true; return x || had[i] || null; });
      DECK.key = key; DECK.wait = Date.now() + (DECK.holes ? 30000 : 5000);
      if (deckOn(S.live)) deckReady(S.live);
    });
  }

  function liveHtml(lv) {
    if (lv.kind === "song") {
      var st = sungFromSections(sections(wordsOnly(lv.lyrics || "")), lv.verse_plan);
      var i = clamp(lv.sub_index || 0, 0, Math.max(0, st.length - 1)), s = st[i];
      var pips = st.map(function (x, k) { return '<div class="pip' + (k === i ? " on" : x.chorus ? " ch" : "") + '"></div>'; }).join("");
      return '<div class="live"><div class="meta"><span class="eyebrow soft">♪ ' + esc(lv.title || "") + "</span></div>" +
        (s ? (s.label ? '<div class="lyr-l">' + esc(s.label) + "</div>" : "") + '<div class="lyr" data-fit="150" data-min="44" data-h="' + (document.body.classList.contains("s-live") ? 760 : 600) + '" data-w="1700">' + linesHtml(s.lines) + "</div>" : '<div class="h2">' + esc(lv.title || "") + "</div>") +
        '<div class="pips">' + pips + "</div></div>";
    }
    if (lv.kind === "scripture") return scriptureHtml(churchRef(lv.reference || lv.title || ""), "Читаємо Писання");
    if (lv.kind === "silence") return '<div class="live silence"><div class="glow"></div><div class="h2 serif" style="margin-top:20px;font-weight:500;font-style:italic">' + esc(lv.title || "Хвилина тиші") + "</div></div>";
    if (lv.kind === "poll" && lv.poll) return pollHtml(lv.poll);
    if (deckOn(lv)) {
      deckReady(lv);
      if (!DECK.bad[lv.image]) return '<div class="deck" style="background-image:url(\'' + esc(lv.image) + '\')"></div>';
      if (!lv.title && !lv.body) return '<div class="live"><div class="eyebrow">Презентація</div><div class="h2">Слайд ' + ((lv.sub_index || 0) + 1) + (lv.count ? " із " + lv.count : "") + "</div></div>";
    }
    return '<div class="live">' + (lv.title ? '<div class="eyebrow">' + esc(lv.title) + "</div>" : "") + '<div class="lyr" style="font-family:var(--ui);font-weight:650" data-fit="84" data-min="40" data-h="700" data-w="1700">' + esc(lv.body || "") + "</div></div>";
  }

  // ------------------------------------------------------------------ 1.2: broadcast, lobby, sermon slides, quiz, celebrations
  // One small poll (get_screen_extras) brings what changes during a service: the church's YouTube broadcast, the slide
  // a preacher is showing from Church UA, a live quiz, and the week's birthdays, baptism days and anniversaries.
  var EX_FAST_MS = 4000, EX_IDLE_MS = 30000;
  function pollExtras() {
    clearTimeout(timers.extras);
    if (S.demo) return;
    if (S.phase !== "active") { timers.extras = 0; return; }
    var revision = birthdayRevision, request = ++extrasRequest, token = S.token;
    rpc("get_screen_extras").then(function (r) {
      if (S.phase !== "active" || token !== S.token) {
        if (request === extrasRequest) timers.extras = 0;
        return;
      }
      if (request < lastExtrasResponse) return;
      lastExtrasResponse = request;
      var b = r.ok ? r.body : null, next = EX_IDLE_MS;
      if (isObj(b) && b.status === "active" && isObj(b.extras)) {
        var before = JSON.stringify(S.extras), previousBirthdays = birthdaysInExtras(S.extras);
        var extras = revision === birthdayRevision ? b.extras : withoutExtraBirthdays(b.extras);
        S.extras = extras; S.extrasAt = Date.now(); takeLangs(extras);
        if (JSON.stringify(extras) !== before) {
          store.set("extras", { token: S.token, extras: extras, at: S.extrasAt });
          if (previousBirthdays.length && JSON.stringify(previousBirthdays) !== JSON.stringify(birthdaysInExtras(extras))) refreshBirthdaySlides();
          else if (S.screen === "hall") renderHall();
          renderChrome();
        }
        next = extras.quiz && extras.quiz.state === "question" ? 2000 : extras.quiz || extras.presentation ? EX_FAST_MS : (extras.stream && extras.stream.status === "live" ? 15000 : EX_IDLE_MS);
      } else {
        discardBirthdays("extras");
        if (r.net) next = 20000;
        else if (r.status === 404) next = 10 * 60000; // this Church UA has no get_screen_extras yet: ask rarely
      }
      later("extras", pollExtras, next);
    });
  }
  function ytWatch(id) { return "https://youtu.be/" + id; }
  function ytThumb(id) { return "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"; }
  // the player page must have a web address for YouTube; the app serves it as https from inside the box
  function playerSrc(o) {
    var base = NATIVE ? "https://appassets.androidplatform.net/player.html" : "player.html";
    return base + "?" + (o.list ? "list=" + encodeURIComponent(o.list) : "v=" + encodeURIComponent(o.v)) + "&mute=" + (S.ytSound || o.sound ? 0 : 1);
  }
  function videoHtml(o, label) {
    var poster = o.v ? ' style="background-image:url(\'' + esc(ytThumb(o.v)) + '\')"' : "";
    return '<div class="yt" data-yt="' + esc(o.v || o.list) + '"' + poster + '><div class="yt-w"><i></i>Підключаємо відео…</div><iframe class="yt-f" src="' + esc(playerSrc(o)) + '" allow="autoplay; encrypted-media" referrerpolicy="strict-origin-when-cross-origin" tabindex="-1"></iframe>' +
      (label ? '<div class="yt-l"><i></i>' + esc(label) + "</div>" : "") + "</div>";
  }
  // the player page reports back: hide the poster once it plays; a video that cannot play gives way to the slides
  window.addEventListener("message", function (e) {
    var m = e.data; if (!isObj(m) || m.src !== "ekran-player") return;
    var box = $("main").querySelector(".yt"), id = box && box.getAttribute("data-yt");
    if (m.ev === "state" && m.s === 1 && box) { box.classList.add("playing"); S.ytPlaying = id; S.ytFail = 0; }
    if (m.ev === "error" && box && !box.classList.contains("playing")) { var w = box.querySelector(".yt-w"); if (w) w.innerHTML = m.code === "offline" ? "Відео недоступне без інтернету" : "Це відео зараз не відтворюється"; box.classList.add("failed"); }
    if (m.ev === "error" && (m.code === "offline" || m.code === "bad-id" || !/^PL|^UU|^OL|^RD/.test(id || ""))) { S.ytFail = Date.now(); S.ytPlaying = null; if (S.screen === "hall") renderHall(); }
  });
  function ytSound(on) {
    S.ytSound = !!on; var fr = $("main").querySelectorAll(".yt-f");
    for (var i = 0; i < fr.length; i++) try { fr[i].contentWindow.postMessage({ cmd: on ? "unmute" : "mute" }, "*"); } catch (x) { /* not ready */ }
    toast(on ? "Звук відео увімкнено" : "Звук відео вимкнено");
  }
  function ytOk() { return !S.ytFail || Date.now() - S.ytFail > 600000; }
  function stream() { var s = S.extras && S.extras.stream; return isObj(s) && s.video_id ? s : null; }
  function streamLive() { var s = stream(); return s && s.status === "live" ? s : null; }
  function streamPref() { var p = S.prefs.stream; return p === "video" || p === "off" ? p : "badge"; }
  function lobbyOn(f, t) {
    var id = S.prefs.lobby; if (!id || !/^[A-Za-z0-9_-]{12,64}$/.test(id)) return null;
    var ph = phaseInfo(f, t).phase; return ph === "before" || ph === "during" ? null : id;
  }
  // what takes the whole hall right now, above the rotating slides (a Church UA live item still comes first)
  function hallExtra(f, t) {
    var x = S.extras || {};
    var q = x.quiz;
    if (isObj(q) && q.state && (q.state !== "ended" || (S.quizEndSeen || 0) + 120000 > Date.now() || !S.quizEndSeen)) {
      if (q.state === "ended" && !S.quizEndSeen) S.quizEndSeen = Date.now();
      if (q.state !== "ended") S.quizEndSeen = 0;
      return { key: "quiz:" + q.id + ":" + q.state + ":" + q.index, html: quizHtml(q, t), keep: true, quiz: q };
    }
    var p = x.presentation;
    if (isObj(p) && p.slides && p.slides.length) return { key: "pres:" + p.id + ":" + p.index, html: presHtml(p) };
    var s = streamLive();
    if (s && streamPref() === "video" && role() !== "kids" && ytOk()) return { key: "yt:" + s.video_id, html: videoHtml({ v: s.video_id }, "Наживо · " + (s.title || "Трансляція")), keep: true };
    var lb = ytOk() ? lobbyOn(f, t) : null;
    if (lb) return { key: "lobby:" + lb, html: lobbyHtml(f, t, lb), keep: true };
    return null;
  }
  function lobbyHtml(f, t, id) {
    var next = upcomingServices(f, t, 3).map(function (u) {
      var when = u.d === 0 ? "Сьогодні" : u.d === 1 ? "Завтра" : cap(WD_LONG[u.s.weekday]);
      return '<div class="lb-s"><b>' + esc(when) + " · " + esc(trimTime(u.s.start_time)) + "</b><span>" + esc(sc(u.s.title)) + "</span></div>";
    }).join("");
    var gu = giveUrl(f);
    return '<div class="lobby"><div class="lb-v">' + videoHtml({ list: id }, "") + '</div><div class="lb-side glass"><div class="eyebrow">Найближчі зібрання</div>' + (next || '<div class="lead">Розклад з’явиться тут</div>') +
      (gu ? '<div class="lb-give"><div class="qr">' + qrSvg(gu, 190) + '</div><div><b>Підтримати служіння</b><span>Наведіть камеру телефону</span></div></div>' : "") + "</div></div>";
  }
  function streamSlideHtml(s) {
    var live = s.status === "live", st = Date.parse(s.starts_at || "");
    return '<div class="ytc"><div class="ytc-img"><div class="ytc-ph"></div><div class="ytc-pic" style="background-image:url(\'' + esc(ytThumb(s.video_id)) + '\')"></div>' + (live ? '<div class="ytc-live"><i></i>Наживо</div>' : "") + '</div><div class="ytc-t"><div class="eyebrow">' + (live ? "Трансляція зараз" : "Трансляція") + '</div><div class="h1" data-fit="96" data-min="56" data-h="300">' + esc(sc(s.title || "Служіння онлайн")) + '</div><div class="lead" style="margin-top:22px">' +
      (live ? "Дивіться з телефону — наведіть камеру на код" : isFinite(st) ? "Початок о " + hhmm(st) + (st > Date.now() && st - Date.now() < 3600000 ? " · через " + Math.max(1, Math.round((st - Date.now()) / 60000)) + " хв" : "") + " на YouTube" : "На YouTube") + "</div></div>" + qrBlock(ytWatch(s.video_id), 300) + "</div>";
  }
  // KIOSK-SLIDE-MOVE-01: text the leader moved in the Church UA slide editor. The shift is counted from the editor's own layout, so such a slide
  // is drawn the way the editor draws it (SlideRenderer.tsx): the whole screen, its letter sizes, its image place. Slides without a shift never come here.
  // Sizes are [least rem, percent of the width, most rem].
  var PM_SIZE = { sm: [[2, 3.8, 4.5], [1.15, 1.9, 2.4]], md: [[2.25, 4.7, 5.5], [1.25, 2.4, 2.5]], lg: [[2.5, 5.8, 7], [1.4, 2.5, 3]], xl: [[2.75, 7.2, 8.75], [1.6, 3.1, 3.75]] };
  function pmShift(v) {
    if (!isObj(v)) return null; var n = function (q) { return typeof q === "number" && isFinite(q) ? Math.max(-100, Math.min(100, q)) : 0; }, x = n(v.x), y = n(v.y);
    return x || y ? [x, y] : null;
  }
  var PM_LAY = /^(default|verse|song|note|image-left|image-right|full-bleed|quote|section|statement|process|metrics|comparison)$/;
  // the slide's own plain colour: #rrggbb or oklch(), which older TV browsers cannot read, so it is worked out here
  function pmColor(c) {
    c = typeof c === "string" ? c.trim() : ""; if (/^#[0-9a-f]{6}$/i.test(c)) return c;
    var m = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)(%?)\s+(-?[\d.]+)(?:deg)?\s*\)$/i.exec(c); if (!m) return "";
    var L = +m[1] / (m[2] ? 100 : 1), C = +m[3] * (m[4] ? 0.004 : 1), h = +m[5] * Math.PI / 180, a = C * Math.cos(h), b = C * Math.sin(h); if (!isFinite(L + a + b)) return "";
    var l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3), g = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3), z = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    return "rgb(" + [4.0767416621 * l - 3.3077115913 * g + 0.2309699292 * z, -1.2684380046 * l + 2.6097574011 * g - 0.3413193965 * z, -0.0041960863 * l - 0.7034186147 * g + 1.707614701 * z].map(function (v) {
      v = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return Math.round(255 * Math.max(0, Math.min(1, v))); }).join(",") + ")";
  }
  function pmLine(t) {
    return esc(polish(t.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").trim())).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>").replace(/~~|`/g, "");
  }
  function pmText(body) {
    var out = "", open = "", ls = String(body).replace(/\r/g, "").split("\n");
    function shut() { if (open) out += open === "p" ? "</p>" : "</li></" + open + ">"; open = ""; }
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i].trim(), m;
      if (!l || /^([-*_]\s*){3,}$/.test(l)) { shut(); continue; }
      if ((m = /^#{1,6}\s+(.*)$/.exec(l))) { shut(); out += '<p class="pm-h">' + pmLine(m[1]) + "</p>"; continue; }
      l = l.replace(/^>\s?/, "");
      m = /^(?:([-*+])|\d+[.)])\s+(.*)$/.exec(l);
      if (m) { var tag = m[1] ? "ul" : "ol"; if (open === tag) out += "</li><li>"; else { shut(); out += "<" + tag + "><li>"; open = tag; } out += pmLine(m[2]); continue; }
      if (open) out += "<br>"; else { out += "<p>"; open = "p"; }
      out += pmLine(l);
    }
    shut(); return out;
  }
  function pmLines(body) { return String(body).replace(/\r/g, "").split("\n").map(function (l) { return l.trim(); }).filter(Boolean); }
  // the three layouts with cards: their text stays in its cards, only the title can be moved
  function pmCards(lay, body) {
    var ls = pmLines(body), m, c = [];
    if (lay === "process") {
      c = ls.filter(function (l) { return /^\d+[.)]\s+\S/.test(l); }).map(function (l) { return l.replace(/^\d+[.)]\s+/, ""); });
      if (c.length < 2) c = ls.filter(function (l) { return l.charAt(0) !== "#"; });
      return c.length < 2 ? "" : c.map(function (t, i) { return '<div class="pm-card"><b data-s="b.8">' + (i + 1) + '</b><span data-s="b.72">' + pmLine(t) + "</span></div>"; }).join("");
    }
    if (lay === "metrics") {
      ls.forEach(function (l) {
        l = l.replace(/^[-*+]\s+/, ""); if (l.charAt(0) === "#") return;
        m = /^\*\*([^*]+)\*\*\s*[-–—:]?\s*(.*)$/.exec(l) || /^(\S+)\s*[-–—:]\s*(.+)$/.exec(l) || /^(\S*[\d%$€£₴]\S*)\s+(.+)$/.exec(l);
        if (m) c.push('<div class="pm-m"><b data-s="t1.05">' + esc(m[1].trim()) + '</b><span data-s="b.62">' + pmLine(m[2]) + "</span></div>");
      });
      return c.join("");
    }
    var parts = String(body).replace(/\r/g, "").split(/^##\s+/m).filter(function (x) { return x.trim(); }), heads = parts.length >= 2;
    if (!heads) { parts = String(body).split(/^\|\|\|\s*$/m); if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) return ""; }
    return parts.slice(0, 2).map(function (x) {
      var n = x.indexOf("\n"), h = heads ? (n < 0 ? x : x.slice(0, n)).trim() : "", t = heads ? (n < 0 ? "" : x.slice(n + 1)) : x;
      return '<div class="pm-side">' + (h ? '<b data-s="b.66">' + pmLine(h) + "</b>" : "") + '<div class="pm-b" data-s="b.78">' + pmText(t) + "</div></div>";
    }).join("");
  }
  function movedHtml(sl) {
    var st = sl.settings, mv = isObj(st) && isObj(st.move) ? st.move : null; if (!mv || sl.kind === "countdown" || sl.kind === "interlinear-passage") return "";
    var lay = PM_LAY.test(st.layout) ? st.layout : sl.kind === "verse" ? "verse" : sl.kind === "song" ? "song" : "default";
    var title = String(sl.title || "").trim(), body = String(sl.body || "").trim(), cards = /^(process|metrics|comparison)$/.test(lay) ? pmCards(lay, body) : "";
    // only what the editor lets people move: a verse's reference, a quote and the small line of a section stay where they are
    var mt = title && lay !== "verse" && lay !== "quote" ? pmShift(mv.title) : null, mb = body && !cards && !/^(quote|section|statement)$/.test(lay) ? pmShift(mv.body) : null;
    if (!mt && !mb) return "";
    var side = lay === "image-left" || lay === "image-right", serif = st.fontFamily === "serif" || st.fontFamily === "display" || (!st.fontFamily && lay === "verse");
    var at = function (m) { return m ? ' data-mv="' + m[0] + "," + m[1] + '"' : ""; }, img = sl.image_url ? "background-image:url(\'" + esc(sl.image_url) + "\')" : "";
    var tk = lay === "section" ? 1.05 : lay === "statement" ? 1.12 : cards ? 0.85 : /^(process|metrics)$/.test(lay) ? 0.85 : 1;
    var h = !title ? "" : lay === "verse" ? '<div class="pm-ref" data-s="b.62">' + esc(polish(title)) + "</div>" : '<div class="pm-t" data-s="t' + tk + '"' + at(mt) + ">" + esc(polish(title)) + "</div>";
    if (lay === "section") h += '<i class="pm-hr"></i>';
    if (cards) h += '<div class="pm-cards">' + cards + "</div>";
    else if (body) h += lay === "section" || lay === "statement" ? '<div class="pm-b" data-s="b' + (lay === "section" ? 0.62 : 0.8) + '">' + esc(polish(pmLines(body).join(" "))) + "</div>" :
      '<div class="pm-b" data-s="b' + (lay === "note" ? 0.8 : 1) + '"' + at(mb) + ">" + pmText(body) + "</div>";
    var bg = pmColor(st.background), th = st.theme === "light" || st.theme === "brand" ? st.theme : "dark";
    return '<div class="pm l-' + lay + " th-" + th + (side ? " side" : "") + (st.align === "left" && lay !== "verse" ? " left" : "") + (serif ? " ser" : "") + (st.fontFamily === "display" ? " disp" : "") + (img && !side ? " over" : "") +
      '" data-size="' + (PM_SIZE.hasOwnProperty(st.textSize) ? st.textSize : "lg") + '"' + (bg ? ' style="background:' + bg + '"' : "") + ">" + (img && !side ? '<div class="pm-bg" style="' + img + '"></div>' : "") + '<div class="pm-c">' + h + "</div>" + (img && side ? '<div class="pm-img" style="' + img + '"></div>' : "") + "</div>";
  }
  // the letters of a block, in the measures of the slide
  function pmInk(el) {
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null, false), rg = document.createRange(), b = null, n;
    while ((n = w.nextNode())) { rg.selectNodeContents(n); var rs = rg.getClientRects(); for (var i = 0; i < rs.length; i++) { var q = rs[i]; if (!q.width) continue; if (!b) b = { l: q.left, t: q.top, r: q.right, b: q.bottom }; else { b.l = Math.min(b.l, q.left); b.t = Math.min(b.t, q.top); b.r = Math.max(b.r, q.right); b.b = Math.max(b.b, q.bottom); } } }
    return b;
  }
  function fitMoved(root) {
    var pm = root.querySelector(".pm"); if (!pm) return;
    var st = $("stage"), main = $("main"), W = st.offsetWidth, Hh = st.offsetHeight, c = pm.querySelector(".pm-c"), sz = PM_SIZE[pm.getAttribute("data-size")], els = pm.querySelectorAll("[data-s]"), mv = pm.querySelectorAll("[data-mv]"), i;
    if (!W || !main.offsetWidth) return;
    var cl = function (a, pc, z) { return Math.min(z, Math.max(a, W * pc / 100)); }, pad = cl(20, 4.2, 64), gap = cl(16, 2.2, 40);
    pm.style.left = -main.offsetLeft + "px"; pm.style.top = -main.offsetTop + "px"; pm.style.width = W + "px"; pm.style.height = Hh + "px";
    c.style.padding = pad + "px"; for (i = 1; i < c.children.length; i++) c.children[i].style.marginTop = gap + "px";
    for (i = 0; i < mv.length; i++) mv[i].style.transform = "";
    // too much text: everything shrinks together, measured with every block at home
    var size = function (f) { for (var j = 0; j < els.length; j++) { var a = els[j].getAttribute("data-s"), z = sz[a.charAt(0) === "t" ? 0 : 1], k = +a.slice(1); els[j].style.fontSize = (cl(z[0] * 16 * k, z[1] * k, z[2] * 16 * k) * f).toFixed(2) + "px"; } };
    var f = 1; size(1); while (f > 0.55 && (c.scrollHeight > c.clientHeight + 4 || c.scrollWidth > c.clientWidth + 4)) { f = Math.max(0.55, f - 0.02); size(f); }
    // the letters stay 3% of the width inside every edge, as in the editor
    var fr = pm.getBoundingClientRect(), u = fr.width / W, e = fr.width * 0.03, back = function (a, b) { return (Math.max(0, a) - Math.max(0, b)) / u; }; if (!u) return;
    for (i = 0; i < mv.length; i++) {
      var o = mv[i].getAttribute("data-mv").split(","), x = o[0] * W / 100, y = o[1] * W / 100, k = pmInk(mv[i]); if (!k) continue;
      x += back(fr.left + e - k.l - x * u, k.r + x * u + e - fr.right); y += back(fr.top + e - k.t - y * u, k.b + y * u + e - fr.bottom);
      mv[i].style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px)";
    }
  }
  function presHtml(p) {
    var moved = movedHtml(p.slides[0]); if (moved) return moved + (p.slides[1] && p.slides[1].image_url ? '<link rel="prefetch" href="' + esc(p.slides[1].image_url) + '">' : "");
    var sl = p.slides[0], img = sl.image_url ? '<div class="ps-img" style="background-image:url(\'' + esc(sl.image_url) + '\')"></div>' : "";
    var body = String(sl.body || "").replace(/\r/g, "").trim();
    var bullets = body.split(/\n+/).filter(Boolean);
    var bodyHtml = bullets.length > 1 && bullets.length <= 7 ? '<ul class="ps-ul" data-fit="' + (img ? 60 : 76) + '" data-min="40" data-h="' + (sl.title ? 560 : 780) + '">' + bullets.map(function (b) { return "<li>" + esc(polish(b.replace(/^[-•*]\s*/, ""))) + "</li>"; }).join("") + "</ul>" : (body ? '<div class="ps-b" data-fit="' + (img ? 64 : 84) + '" data-min="34" data-h="' + (sl.title ? 560 : 780) + '">' + esc(polish(body)) + "</div>" : "");
    var pre = p.slides[1] && p.slides[1].image_url ? '<link rel="prefetch" href="' + esc(p.slides[1].image_url) + '">' : "";
    return '<div class="pres' + (img ? " has-img" : "") + '">' + img + '<div class="ps-t"><div class="eyebrow">' + esc(p.title || "Проповідь") + '</div>' + (sl.title ? '<div class="h1" data-fit="' + (img ? 100 : 124) + '" data-min="52" data-h="300">' + esc(polish(sl.title)) + "</div>" : "") + bodyHtml + '</div><div class="ps-n">' + (p.index + 1) + " / " + p.count + "</div>" + pre + "</div>";
  }
  var QZ_COL = ["#e5484d", "#3e63dd", "#f5a524", "#30a46c"], QZ_SH = ["▲", "◆", "●", "■"];
  function quizChoices(q) { var c = q.question && q.question.choices; if (Array.isArray(c)) return c.map(function (x) { return isObj(x) ? (x.text || x.label || "") : String(x); }); return []; }
  function quizCorrect(q) { var c = q.question && q.question.correct; if (Array.isArray(c)) return c; if (typeof c === "number") return [c]; if (isObj(c) && Array.isArray(c.indexes)) return c.indexes; return []; }
  // the quiz is a game: shapes and colours like a game show, a live «answered» counter, a ticking ring,
  // a dramatic reveal, streaks, a leaderboard that climbs and a podium with confetti
  function quizShapes() { var o = '<div class="qz-bgs" aria-hidden="true">'; for (var i = 0; i < 8; i++) o += '<i class="qs' + (i % 4) + '" style="left:' + ((i * 13 + 4) % 96) + "%;animation-delay:-" + (i * 2.3).toFixed(1) + "s;animation-duration:" + (16 + (i * 3) % 9) + 's">' + QZ_SH[i % 4] + "</i>"; return o + "</div>"; }
  function quizHtml(q, t) {
    var join = ORIGIN + "/quiz-join/" + encodeURIComponent(q.pin || "");
    if (q.state === "lobby") return '<div class="qz qz-lobby">' + quizShapes() + '<div class="tx"><div class="eyebrow">Вікторина · грайте з телефону</div><div class="h1" data-fit="110" data-min="60" data-h="260">' + esc(q.title || "Вікторина") + '</div><div class="qz-pin"><span>Код</span>' + esc(String(q.pin || "").replace(/^(\d{3})(\d{3})$/, "$1 $2")) + '</div><div class="qz-pl"><b class="bump" data-n="' + (q.players || 0) + '">' + (q.players || 0) + "</b> " + plural(q.players || 0, "гравець", "гравці", "гравців") + ' уже з нами · скануйте код камерою' + (q.audience === "anyone" ? ", можна без акаунта" : "") + '</div></div>' + qrBlock(join, 380) + "</div>";
    var ch = quizChoices(q), ok = quizCorrect(q), reveal = q.state === "reveal" || q.state === "leaderboard" || q.state === "ended";
    if (q.state === "leaderboard" || q.state === "ended") {
      var all = q.top || [];
      if (q.state === "ended") {
        var top = all.slice(0, 3).map(function (p, i) { return '<div class="qz-p p' + (i + 1) + '"><div class="qz-m">' + (i + 1) + "</div><b>" + esc(p.name) + "</b><span>" + (p.score || 0) + "</span></div>"; }).join("");
        return '<div class="qz qz-top cel">' + celFx(true) + '<div class="eyebrow">Підсумок вікторини</div><div class="h1">Вітаємо переможців!</div><div class="qz-podium">' + (top || '<div class="lead">Ще немає відповідей</div>') + "</div></div>";
      }
      var rows = all.slice(0, 5).map(function (p, i) { return '<div class="qz-r" style="animation-delay:' + (0.12 * (5 - i)).toFixed(2) + 's"><i>' + (i + 1) + "</i><b>" + esc(p.name) + "</b>" + (p.streak >= 3 ? '<em class="qz-fire">' + p.streak + " поспіль</em>" : "") + "<span>" + (p.score || 0) + "</span></div>"; }).join("");
      return '<div class="qz qz-lb">' + quizShapes() + '<div class="eyebrow">Після запитання ' + ((q.index || 0) + 1) + '</div><div class="h1">Таблиця лідерів</div><div class="qz-rows">' + (rows || '<div class="lead">Ще немає відповідей</div>') + "</div>" +
        (q.hot ? '<div class="qz-hot"><b>' + esc(q.hot.name) + "</b> відповідає правильно " + q.hot.streak + " " + plural(q.hot.streak, "раз", "рази", "разів") + " поспіль!</div>" : "") + "</div>";
    }
    var left = 0, total = q.seconds || 20, started = Date.parse(q.started_at || "");
    if (isFinite(started)) left = Math.max(0, total - (t - started) / 1000);
    var R = 54, C = 2 * Math.PI * R;
    var ring = q.state === "question" && isFinite(started) ? '<div class="qz-ring' + (left <= 5 ? " hurry" : "") + '"><svg viewBox="0 0 128 128"><circle cx="64" cy="64" r="' + R + '" stroke="rgba(255,255,255,.12)" stroke-width="10" fill="none"/><circle cx="64" cy="64" r="' + R + '" stroke="#f7e2ae" stroke-width="10" fill="none" stroke-linecap="round" stroke-dasharray="' + C.toFixed(1) + '" style="animation-duration:' + total + "s;animation-delay:-" + (total - left).toFixed(1) + 's"/></svg><b id="qzleft" data-end="' + (started + total * 1000) + '">' + Math.ceil(left) + "</b></div>" : "";
    var opts = ch.map(function (c, i) { var right = reveal && ok.indexOf(i) >= 0, dim = reveal && !right; return '<div class="qz-o' + (right ? " right" : "") + (dim ? " dim" : "") + '" style="--c:' + QZ_COL[i % 4] + ";animation-delay:" + (0.25 + i * 0.12).toFixed(2) + 's"><i>' + QZ_SH[i % 4] + "</i><span>" + esc(polish(c)) + "</span></div>"; }).join("");
    var status = reveal ? (q.right != null ? '<div class="qz-st ok">Правильно відповіли: <b>' + q.right + "</b> з " + (q.answered || 0) + "</div>" : "") :
      '<div class="qz-st">Відповіли: <b>' + (q.answered || 0) + "</b> з " + (q.players || 0) + "</div>";
    return '<div class="qz qz-q' + (reveal ? " rv" : "") + '"><div class="qz-h"><span class="eyebrow">Запитання ' + ((q.index || 0) + 1) + (q.count ? " з " + q.count : "") + "</span>" + (q.question && q.question.verse_ref ? '<span class="qz-ref">' + esc(q.question.verse_ref) + "</span>" : "") + status + "</div>" +
      '<div class="qz-mid"><div class="h1" data-fit="96" data-min="48" data-h="300">' + esc(polish((q.question && q.question.prompt) || "")) + "</div>" + ring + '</div><div class="qz-grid">' + opts + "</div></div>";
  }
  function patchQuiz(q) {
    var m = $("main"), st = m.querySelector(".slide.on .qz-st b"), pl = m.querySelector(".slide.on .qz-pl b");
    if (st && q.state === "question" && st.textContent !== String(q.answered || 0)) { st.textContent = q.answered || 0; st.parentNode.lastChild.textContent = " з " + (q.players || 0); bump(st); }
    if (pl && pl.textContent !== String(q.players || 0)) { pl.textContent = q.players || 0; bump(pl); }
  }
  function bump(el) { el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
  // the ring's number counts down every second without rebuilding the page
  setInterval(function () { var el = $("qzleft"); if (!el) return; var l = Math.max(0, Math.ceil((+el.getAttribute("data-end") - now()) / 1000)); if (String(l) !== el.textContent) { el.textContent = l; if (l <= 5) el.parentNode.classList.add("hurry"); } }, 250);
  var CEL = { birthday: ["День народження", "З днем народження!"], baptism: ["Духовний день народження", "З днем хрещення!"], wedding: ["Річниця весілля", "З річницею весілля!"] };
  function celName(c) {
    var ln = c.last_name || (c.last_initial ? c.last_initial + "." : "");
    return c.with_name ? c.first_name + " і " + c.with_name + (ln ? " " + ln : "") : c.first_name + (ln ? " " + ln : "");
  }
  function celWhen(c) { return c.is_today ? "Сьогодні" : c.days_until === 1 ? "Завтра" : c.day + " " + MONTHS_GEN[c.month - 1]; }
  function celAv(c, cls) {
    var ini = cls.indexOf("big") >= 0 && !c.with_name ? String(c.first_name || "").charAt(0).toUpperCase() : (String(c.first_name || "").charAt(0) + String(c.with_name ? c.with_name : c.last_name || c.last_initial || "").charAt(0)).toUpperCase();
    var ph = c.photo && /^https:\/\//.test(c.photo) ? '<b style="background-image:url(\'' + esc(c.photo) + '\')"></b>' : "";
    return '<div class="' + cls + " k-" + esc(c.kind) + '"><span>' + esc(ini) + "</span>" + ph + "</div>";
  }
  // a festive layer: one burst of confetti when the page arrives, then slow golden lights that keep rising
  function celFx(burst) {
    var cols = ["#f7e2ae", "#e8c27a", "#ffb3c7", "#9fd3ff", "#b9f0d4"], out = '<div class="fx" aria-hidden="true">';
    for (var i = 0; i < 26; i++) {
      var x = (i * 37 + 11) % 100, d = 9 + (i * 7) % 8, dl = -((i * 1.7) % d), sz = 6 + (i * 5) % 9;
      out += '<i class="sp" style="left:' + x + "%;width:" + sz + "px;height:" + sz + "px;animation-duration:" + d + "s;animation-delay:" + dl.toFixed(1) + 's"></i>';
    }
    if (burst) for (var j = 0; j < 30; j++) {
      var ang = j / 30 * Math.PI * 2, r = 380 + (j * 53) % 320;
      out += '<i class="cf" style="--x:' + Math.round(Math.cos(ang) * r) + "px;--y:" + Math.round(Math.sin(ang) * r * 0.6 - 120) + "px;--r:" + (j * 47 % 360) + "deg;background:" + cols[j % 5] + ";animation-delay:" + (j % 6) * 0.04 + 's"></i>';
    }
    return out + "</div>";
  }
  function celebrateHtml(list) {
    var today = list.filter(function (c) { return c.is_today; }), rest = list.filter(function (c) { return !c.is_today; });
    if (today.length) {
      var h = today[0], more = today.slice(1).concat(rest).slice(0, 4);
      var heroAv = h.photo && /^https:\/\//.test(h.photo) ? celAv(h, "cav big") : '<div class="cav big k-' + esc(h.kind) + '"><div class="ch-d"><b>' + h.day + "</b><span>" + esc(MONTHS_GEN[h.month - 1]) + "</span></div></div>";
      return '<div class="cel cel-hero">' + celFx(true) + '<div class="ch-l">' + heroAv + '</div><div class="ch-t"><div class="eyebrow">' + esc(CEL[h.kind][0]) + " · сьогодні</div>" +
        '<div class="ch-h serif">' + esc(CEL[h.kind][1]) + '</div><div class="ch-n" data-fit="120" data-min="64" data-h="300">' + esc(celName(h)) + "</div>" +
        (more.length ? '<div class="ch-more">' + more.map(function (c) { return '<div class="chm">' + celAv(c, "cav sm") + "<div><b>" + esc(celName(c)) + "</b><span>" + esc(CEL[c.kind][0]) + " · " + esc(celWhen(c)) + "</span></div></div>"; }).join("") + "</div>" : "") + "</div></div>";
    }
    var items = rest.slice(0, 6).map(function (c) {
      return '<div class="cl glass k-' + esc(c.kind) + '">' + celAv(c, "cav") + '<div class="cl-x"><div class="cl-k">' + esc(CEL[c.kind][0]) + "</div><b>" + esc(celName(c)) + "</b><span>" + esc(celWhen(c)) + "</span></div></div>";
    }).join("");
    return '<div class="people cel cel-p">' + celFx(false) + '<div class="eyebrow">Цього тижня</div><div class="h1">Радіємо разом</div><div class="cl-row n' + Math.min(rest.length, 6) + '">' + items + "</div></div>";
  }

  // ------------------------------------------------------------------ screen covers (from the home TV's «Церква» tab)
  var COVERS = [["auto", "Зал"], ["church", "Церква"], ["supper", "Спомин"], ["prayer", "Молитва"], ["word", "Писання"], ["week", "Розклад"], ["give", "Пожертва"], ["ann", "Оголошення"], ["dark", "Темно"]];
  // the church's YouTube broadcast joins the covers: «Наживо» while it runs, «Запис» afterwards
  function covers() {
    var s = stream(); if (!s || s.status === "upcoming") return COVERS;
    return COVERS.slice(0, 8).concat([["video", s.status === "live" ? "Наживо" : "Запис"]], COVERS.slice(8));
  }
  // KIOSK-ANN-01: «Оголошення» as a cover. The church's announcements from Church UA one by one, turned only by a person
  // (‹ › on the phone, ◀ ▶ on the TV and in MSX). First what a manager pinned to this screen, then the news.
  function annAll(f) {
    if (!f) return [];
    var pins = [];
    (f.items || []).forEach(function (it) {
      if (!isObj(it) || !isObj(it.payload) || Date.parse(it.ends_at) <= now()) return;
      var p = it.payload;
      if (it.kind === "pin_announcement" && p.title) pins.push(p);
      else if (it.kind === "note" && p.text) pins.push({ title: p.title || p.text, head: p.title || "", note: p.text });
    });
    // then the news, then the events the church chose for «Оголошення» (SCREEN-ANN-02); a title is shown once
    (f.announcements || []).concat(f.announcement_events || []).forEach(function (a) { if (a && a.title && !pins.some(function (p) { return p.title === a.title; })) pins.push(a); });
    return pins;
  }
  // the place is kept by the title, so a new announcement that arrives does not change the page somebody is reading
  function annAt(f) {
    var l = annAll(f), a = S.ann || (S.ann = { i: 0, t: null }), i;
    if (a.t != null && !(l[a.i] && l[a.i].title === a.t)) for (i = 0; i < l.length; i++) if (l[i].title === a.t) { a.i = i; break; }
    a.i = clamp(a.i, 0, Math.max(0, l.length - 1)); a.t = l[a.i] ? l[a.i].title : null;
    return { list: l, i: a.i };
  }
  function annGo(i) { var a = annAt(S.feed), n = a.list.length; if (!n) return; i = (i + n) % n; S.ann = { i: i, t: a.list[i].title }; S.annT = Date.now(); H.sig = ""; renderHall(true); }
  // one stands still until somebody turns it, or they take turns by themselves (the choice stays on this screen)
  // KIOSK-ANN-02: the church sets the start in Church UA (screen.ann); a press on this screen wins until the church
  // changes its setting again. annBase is what the church had when somebody pressed.
  function annSet() { var a = S.feed && S.feed.screen && S.feed.screen.ann; return isObj(a) ? a : null; }
  function annAuto() {
    var a = annSet(), p = S.prefs, base;
    if (!a) return !!p.annRotate;
    base = !!a.rotate;
    if (typeof p.annRotate !== "boolean") return base;
    if (typeof p.annBase !== "boolean") { p.annBase = base; savePrefs(); }
    else if (p.annBase !== base) { delete p.annRotate; delete p.annBase; savePrefs(); return base; }
    return p.annRotate;
  }
  function annMs() { var a = annSet(), n = a ? +a.seconds : 0; return (n >= 5 && n <= 120 ? n : 15) * 1000; }
  setInterval(function () { if (S.cover === "ann" && annAuto() && S.cover === "ann" && S.screen === "hall" && !S.menu && !S.dock && annAll(S.feed).length > 1 && Date.now() - (S.annT || 0) >= annMs()) annStep(1); }, 1000);
  function annRotate(on) { var a = annSet(); S.prefs.annRotate = on; if (a) S.prefs.annBase = !!a.rotate; else delete S.prefs.annBase; savePrefs(); S.annT = Date.now(); H.sig = ""; renderHall(true); renderChrome(); toast(on ? "Оголошення гортаються самі" : "Оголошення стоїть на місці"); }
  function annStep(d) { annGo(annAt(S.feed).i + d); }
  function annCover(f) {
    var a = annAt(f);
    if (!a.list.length) return '<div class="state"><div class="eyebrow">Оголошення</div><div class="h1">Оголошень зараз немає</div><div class="lead">Щойно в Church UA з’явиться нова новина або подія для всіх, її можна буде показати тут.</div></div>';
    var x = a.list[a.i], pos = a.list.length > 1 ? (a.i + 1) + " із " + a.list.length : "";
    if (x.note) return '<div class="item"><div class="eyebrow">' + esc(x.head || "Оголошення") + (pos ? " · " + pos : "") + '</div><div class="verse-t" style="font-style:normal" data-fit="104" data-min="44" data-h="640">' + esc(x.note) + "</div></div>";
    return annHtml(x, pos);
  }
  function coverHtml(c, f, t) {
    if (c === "week") return weekHtml(f, t);
    if (c === "give") return f.giving ? giveHtml(f.giving, f) : '<div class="give"><div class="tx"><div class="eyebrow">Пожертва</div><div class="h1">Підтримати служіння</div></div>' + (giveUrl(f) ? qrBlock(giveUrl(f), 400) : "") + "</div>";
    if (c === "video") { var sv = stream(); if (sv) return videoHtml({ v: sv.video_id, sound: sv.status !== "live" }, (sv.status === "live" ? "Наживо · " : "Запис · ") + (sv.title || "Служіння")); }
    if (c === "supper") return supperHtml(f);
    if (c === "ann") return annCover(f);
    if (c === "offering") return offeringHtml(f);
    if (c === "word") { var wr = wordRef(); return wr ? scriptureHtml(wr, S.wordRef ? "Писання" : "Текст проповіді") : '<div class="state"><div class="eyebrow">Писання</div><div class="h1">Текст ще не вибрано</div><div class="lead">Додайте посилання до проповіді в порядку служіння в Church UA або надішліть його з телефону через «Пульт».</div></div>'; }
    if (c === "prayer") return '<div class="live cov silence"><div class="glow"></div><div class="h1 serif" style="font-size:120px;font-weight:500;font-style:italic;margin-top:10px">Помолимось разом</div><div class="lead" style="margin-top:28px">Молитва</div></div>';
    var nxt = nextServiceText(f, t);
    return '<div class="live cov">' + logoHtml("logo-big") + '<div class="h1" style="margin-top:56px;font-size:104px">' + esc(f.congregation.name) + '</div><div class="lead" style="margin-top:22px">' + esc(nxt || "Ласкаво просимо!") + "</div></div>";
  }
  function openDock() {
    if (S.dock || (S.screen !== "hall" && S.screen !== "song") || S.phase !== "active") return;
    S.dock = true; document.body.classList.add("docked"); renderCover();
    // from a song (or a cover opened from one) the first button goes back to the words, at the same verse
    var inSong = S.screen === "song" || !!(S.cover && S.returnSong);
    var d = $("dock"), cur = S.screen === "song" ? "auto" : S.cover || "auto";
    // KIOSK-BIBLE-DOCK-01 (owner, 25 Dec 2026): the Bible beside the songs; the songs keep their place, one step from «Зал»
    d.innerHTML = '<div class="dock-in' + (covers().length > 9 ? " many most" : " many") + (micCan() ? " mic" : "") + '">' + micButton() + '<button class="dk f" data-act="go" data-arg="bible"><i class="ci ci-bible">' + icon("bible") + '</i>Біблія</button><button class="dk f" data-act="go" data-arg="songs"><i class="ci ci-songs">♪</i>Пісні</button><span class="dk-sep"></span>' + covers().map(function (c) { var name = c[0] === "auto" && inSong ? "Пісня" : c[1]; return '<button class="dk f' + (cur === c[0] ? " cur" : "") + '" data-act="cover" data-arg="' + c[0] + '"><i class="ci ci-' + (c[0] === "auto" && inSong ? "song" : c[0]) + '"></i>' + name + "</button>"; }).join("") +
      '<span class="dk-sep"></span><button class="dk f sm" data-act="textsize" data-arg="-1">A−</button><button class="dk f sm" data-act="textsize" data-arg="1">A+</button></div><div class="dock-h">' + (MSX ? BACK_KEY : '<span class="key">BACK</span>') + "Закрити</div>";
    d.hidden = false;
    setFocus(d.querySelector(".dk.cur") || d.querySelector(".dk"));
    dockTimer();
  }
  var dockT;
  function dockTimer() { clearTimeout(dockT); dockT = setTimeout(closeDock, 10000); }
  function closeDock() { if (!S.dock) return; S.dock = false; document.body.classList.remove("docked"); clearTimeout(dockT); $("dock").hidden = true; setFocus(null); renderCover(); }
  var coverSwapT = null;
  function coverSwap() {
    var b = document.body; b.classList.add("cv-swap"); clearTimeout(coverSwapT);
    coverSwapT = setTimeout(function () { b.classList.remove("cv-swap"); }, 1800);
  }
  function setCoverTo(c, quiet) {
    if (S.screen === "song") {
      if (c === "auto") { closeDock(); return; }
      S.returnSong = songCopy(SONG);
      S.screen = "hall"; closeMenu(true); $("urgent").hidden = true; renderChrome();
    } else if (c === "auto" && S.returnSong) { S.cover = null; closeDock(); backToSong(); return; }
    if (c === "ann" && S.cover !== "ann") { S.ann = null; S.annT = Date.now(); } // opened anew: from the first one
    // KIOSK-COVER-FADE-01 (2.0): the old page dissolves into the cover (slow crossfade) instead of cutting to empty
    S.cover = c === "auto" ? null : c; closeDock(); H.sig = ""; coverSwap(); renderHall(true);
    if (!quiet) toast(c === "auto" ? "Автопілот залу" : "Обкладинка: " + (covers().filter(function (x) { return x[0] === c; })[0] || ["", "Відео"])[1]);
  }
  function backToSong() {
    var r = S.returnSong; S.returnSong = null; S.cover = null; H.sig = "";
    if (!r || !S.songs.all[r.id] && !S.demo) { go("hall"); return; }
    SONG = songCopy(r); go("song");
  }
  function textSize(d) {
    if (S.screen === "song") { SONG.size = clamp(SONG.size + d, -3, 4); S.prefs.songSize = SONG.size; savePrefs(); renderSong(); return; }
    S.prefs.ts = clamp((+S.prefs.ts || 0) + d, -2, 2); savePrefs();
    var on = $("main").querySelector(".slide.on"); if (on) fitText(on);
    toast("Розмір тексту " + (S.prefs.ts > 0 ? "+" : "") + S.prefs.ts);
  }

  // quick number picker: digits anywhere in the hall or the song view, long-press OK in the song view
  var quickT;
  function quickOpen(digit) {
    loadSongsCache();
    S.quick = { typed: digit || "", pad: digit ? 11 : 0 }; S.capFocus = false; renderQuick(); quickTimer();
  }
  function quickTimer() {
    clearTimeout(quickT);
    quickT = setTimeout(function () {
      if (!S.quick) return;
      var m = quickMatch(); if (m) { S.quickAutoAt = Date.now(); quickGo(); } else quickClose();
    }, S.quick && S.quick.typed ? (S.quick.padUsed ? 9000 : 3200) : 15000);
  }
  function quickMatch() {
    var q = S.quick; if (!q || !q.typed) return null; var bk = books(), set = todaySet();
    var list = currentList(); var m = list.filter(function (x) { return String(x.number) === q.typed; })[0];
    for (var i = 0; i < bk.length && !m; i++) m = bk[i].songs.filter(function (x) { return String(x.number) === q.typed; })[0];
    return m || null;
  }
  function renderQuick() {
    var el = $("quick"), q = S.quick; if (!q) { el.hidden = true; return; }
    var m = quickMatch();
    var keys = PAD.map(function (k, i) { return '<b class="pk' + (i === q.pad ? " on" : "") + (k === "ok" ? " go" : k === "del" ? " del" : "") + '">' + (k === "ok" ? "Відкрити" : k === "del" ? "⌫" : k) + "</b>"; }).join("");
    var fl = m ? firstLine(m.id) : "";
    el.innerHTML = '<div class="qk-a"><div class="qk-l">♪ Пісня №</div><div class="qk-n">' + (q.typed ? esc(q.typed) : "<i>—</i>") + '<span class="caret"></span></div><div class="qk-t">' + (m ? esc(m.title) : q.typed ? "Немає такого номера" : "Виберіть цифри стрілками") + "</div>" +
      (fl && fl !== m.title ? '<div class="qk-f">' + esc(fl) + "</div>" : "") + '<div class="qk-h"><span class="key">OK</span>Ввести' + (MSX ? BACK_KEY : '<span class="key">BACK</span>') + 'Скасувати</div></div><div class="qk-pad">' + keys + "</div>";
    el.hidden = false;
  }
  var PAD = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "ok"];
  function quickPad(dir) {
    var i = S.quick.pad, r = Math.floor(i / 3), c = i % 3;
    if (dir === "left") c = (c + 2) % 3; else if (dir === "right") c = (c + 1) % 3; else if (dir === "up") r = (r + 3) % 4; else if (dir === "down") r = (r + 1) % 4;
    S.quick.pad = r * 3 + c; renderQuick(); quickTimer();
  }
  function quickPress() {
    var k = PAD[S.quick.pad]; S.quick.padUsed = true;
    if (k === "ok") { if (S.quick.typed) quickGo(); return; }
    if (k === "del") { S.quick.typed = S.quick.typed.slice(0, -1); renderQuick(); quickTimer(); return; }
    quickKey(k);
  }
  function quickKey(digit) { if (S.quick.typed.length < 4) S.quick.typed += digit; renderQuick(); quickTimer(); }
  function quickGo() {
    var m = quickMatch(); quickClose();
    // the OK that pressed «Відкрити» must not also turn the new song to its next screen
    if (m) { S.quickAutoAt = Date.now(); okDown = 0; SB.list = currentList(); openSong(m.id); } else toast("Пісні з таким номером немає");
  }
  function quickClose() { clearTimeout(quickT); S.quick = null; $("quick").hidden = true; }


  // ------------------------------------------------------------------ city, weather, air-raid alerts
  // Oblast-level alert source (free, no key): ubilling.net.ua/aerialalerts → {states: {"<oblast>": {alertnow, changed}}}.
  // The strip is deliberately calm: no sound, no flashing, no source line, shown once and left alone.
  var CITIES = [
    ["kyiv", "Київ", 50.45, 30.52, "м. Київ", /ки[їє]в/i], ["dnipro", "Дніпро", 48.46, 35.04, "Дніпропетровська область", /дніпр(?!опетровськ)|дніпро/i],
    ["kryvyirih", "Кривий Ріг", 47.91, 33.39, "Дніпропетровська область", /кривого рогу|кривий ріг|кривом/i], ["kamianske", "Кам’янське", 48.51, 34.61, "Дніпропетровська область", /кам.янськ/i],
    ["kharkiv", "Харків", 49.99, 36.23, "Харківська область", /харк/i], ["lviv", "Львів", 49.84, 24.03, "Львівська область", /льв[іо]в/i],
    ["odesa", "Одеса", 46.48, 30.72, "Одеська область", /одес/i], ["zaporizhzhia", "Запоріжжя", 47.84, 35.14, "Запорізька область", /запоріж/i],
    ["vinnytsia", "Вінниця", 49.23, 28.47, "Вінницька область", /вінниц/i], ["poltava", "Полтава", 49.59, 34.55, "Полтавська область", /полтав/i],
    ["kremenchuk", "Кременчук", 49.07, 33.42, "Полтавська область", /кременчу/i], ["cherkasy", "Черкаси", 49.44, 32.06, "Черкаська область", /черкас/i],
    ["chernihiv", "Чернігів", 51.49, 31.29, "Чернігівська область", /черніг[іо]в/i], ["chernivtsi", "Чернівці", 48.29, 25.94, "Чернівецька область", /чернівц/i],
    ["zhytomyr", "Житомир", 50.25, 28.66, "Житомирська область", /житомир/i], ["rivne", "Рівне", 50.62, 26.25, "Рівненська область", /рівн[еоу]/i],
    ["lutsk", "Луцьк", 50.75, 25.33, "Волинська область", /луцьк/i], ["uzhhorod", "Ужгород", 48.62, 22.29, "Закарпатська область", /ужгород/i],
    ["ivanofrankivsk", "Івано-Франківськ", 48.92, 24.71, "Івано-Франківська область", /франківськ/i], ["ternopil", "Тернопіль", 49.55, 25.59, "Тернопільська область", /терноп[іо]л/i],
    ["khmelnytskyi", "Хмельницький", 49.42, 26.99, "Хмельницька область", /хмельницьк/i], ["kropyvnytskyi", "Кропивницький", 48.51, 32.26, "Кіровоградська область", /кропивницьк/i],
    ["mykolaiv", "Миколаїв", 46.98, 31.99, "Миколаївська область", /микола[їє]в/i], ["kherson", "Херсон", 46.64, 32.62, "Херсонська область", /херсон/i],
    ["sumy", "Суми", 50.91, 34.8, "Сумська область", /\bсум(и|ах|ськ)/i], ["kramatorsk", "Краматорськ", 48.72, 37.56, "Донецька область", /краматорськ|слов.янськ/i],
    ["bilatserkva", "Біла Церква", 49.8, 30.12, "Київська область", /біл(а|ій) церкв/i], ["brovary", "Бровари", 50.51, 30.79, "Київська область", /бровар/i],
    ["irpin", "Ірпінь", 50.52, 30.25, "Київська область", /ірп[іе]н/i], ["boryspil", "Бориспіль", 50.35, 30.95, "Київська область", /борисп[іо]л/i]
  ];
  function cityById(id) { for (var i = 0; i < CITIES.length; i++) if (CITIES[i][0] === id) return CITIES[i]; return null; }
  function guessCity() {
    var f = S.feed; if (!f) return null;
    var n = f.newcomer || {}, txt = [n.city, n.address, f.congregation.name, f.screen.room, f.screen.name, f.congregation.city].filter(Boolean).join(" · ");
    for (var i = 0; i < CITIES.length; i++) if (CITIES[i][5].test(txt)) return CITIES[i];
    return null;
  }
  // The church's own place from its Church UA profile (address, oblast, map point): weather uses the exact point,
  // alerts use its oblast. Kept on the TV so it works offline; a city picked in the screen's settings still wins.
  var OBLAST_STEMS = [["вінниц", "Вінницька область"], ["волин", "Волинська область"], ["дніпропетров", "Дніпропетровська область"], ["донец", "Донецька область"], ["житомир", "Житомирська область"], ["закарпат", "Закарпатська область"], ["запор", "Запорізька область"], ["івано-франків", "Івано-Франківська область"], ["київськ", "Київська область"], ["кіровоград", "Кіровоградська область"], ["луган", "Луганська область"], ["львів", "Львівська область"], ["миколаїв", "Миколаївська область"], ["одес", "Одеська область"], ["полтав", "Полтавська область"], ["рівнен", "Рівненська область"], ["сум", "Сумська область"], ["терноп", "Тернопільська область"], ["харків", "Харківська область"], ["херсон", "Херсонська область"], ["хмельниц", "Хмельницька область"], ["черкас", "Черкаська область"], ["чернівец", "Чернівецька область"], ["чернігів", "Чернігівська область"]];
  function oblastOf(t) { t = String(t || "").toLowerCase(); if (/^\s*(м\.?\s*)?київ\s*$/.test(t)) return "м. Київ"; for (var i = 0; i < OBLAST_STEMS.length; i++) if (t.indexOf(OBLAST_STEMS[i][0]) >= 0) return OBLAST_STEMS[i][1]; return ""; }
  var TZ_NAMES = { "Europe/Kyiv": "Київ", "Europe/Warsaw": "Варшава", "Europe/Berlin": "Берлін", "Europe/London": "Лондон", "America/New_York": "Нью-Йорк", "America/Chicago": "Чикаго", "America/Los_Angeles": "Лос-Анджелес" };
  function placeCity() {
    var pl = (S.extras && S.extras.place) || store.get("place"); if (!isObj(pl)) return null;
    if (S.extras && S.extras.place && JSON.stringify(S.extras.place) !== JSON.stringify(store.get("place"))) store.set("place", S.extras.place);
    var txt = [pl.address, pl.region].filter(Boolean).join(" · "), named = null, near = null, best = 1e9;
    for (var i = 0; i < CITIES.length; i++) if (pl.address && CITIES[i][5].test(pl.address)) { named = CITIES[i]; break; }
    var lat = +pl.lat, lng = +pl.lng, hasPt = isFinite(lat) && isFinite(lng) && pl.lat !== null && pl.lng !== null && (lat || lng);
    if (hasPt) for (var j = 0; j < CITIES.length; j++) { var dy = CITIES[j][2] - lat, dx = (CITIES[j][3] - lng) * Math.cos(lat * Math.PI / 180), d = dx * dx + dy * dy; if (d < best) { best = d; near = CITIES[j]; } }
    var nearOk = near && Math.sqrt(best) * 111 < 30, base = named || (nearOk ? near : null);
    var obl = oblastOf(pl.region) || (base ? base[4] : "") || oblastOf(txt);
    if (!hasPt && !base) return null;
    var town = /(?:^|[,\s])(?:м\.|місто|смт\.?|с\.|село)\s*([А-ЯІЇЄҐ][А-Яа-яІіЇїЄєҐґ'’\- ]{1,30}?)(?=,|$)/.exec(pl.address || "");
    return ["place", base ? base[1] : town ? town[1] : (pl.region || ""), hasPt ? lat : base[2], hasPt ? lng : base[3], obl || (near ? near[4] : ""), null];
  }
  function city() { var p = S.prefs.city; if (p === "off") return null; return (p && cityById(p)) || placeCity() || guessCity(); }

  var WX_CODES = [[0, "ясно"], [2, "мінлива хмарність"], [3, "хмарно"], [48, "туман"], [57, "мряка"], [67, "дощ"], [77, "сніг"], [82, "злива"], [86, "снігопад"], [99, "гроза"]];
  function wxText(code) { for (var i = 0; i < WX_CODES.length; i++) if (code <= WX_CODES[i][0]) return WX_CODES[i][1]; return ""; }
  var WX = store.get("wx");
  function pollWeather() {
    clearTimeout(timers.wx);
    var c = city();
    if (S.demo) { WX = { city: c ? c[0] : "dnipro", at: Date.now(), t: -3, code: 3 }; renderChrome(); return; }
    if (!c) { WX = null; return; }
    http("GET", "https://api.open-meteo.com/v1/forecast?latitude=" + c[2] + "&longitude=" + c[3] + "&current=temperature_2m,weather_code&timezone=auto", { Accept: "application/json" }).then(function (r) {
      var b = r.status === 200 ? parse(r) : null, cur = b && b.current;
      if (cur && typeof cur.temperature_2m === "number") { WX = { city: c[0], at: Date.now(), t: Math.round(cur.temperature_2m), code: cur.weather_code }; store.set("wx", WX); renderChrome(); applyAmbient(); }
      later("wx", pollWeather, (cur ? 30 : 10) * 60000);
    });
  }
  function wxHtml() {
    var c = city(); if (!WX || !c || WX.city !== c[0] || Date.now() - WX.at > 3 * 3600000) return "";
    var t = WX.t === 0 ? "0°" : (WX.t < 0 ? "−" : "+") + Math.abs(WX.t) + "°";
    return ' · <span class="wx">' + t + " " + esc(wxText(WX.code)) + "</span>";
  }

  // KIOSK-ALERTS-SAFETY: every change of AL goes through alert-state.js (yellow ≠ alert, «Відбій» only when official)
  var ALS = window.AlertState;
  var AL = ALS.restore(store.get("alert"));
  function setAlert(input, c) { AL = ALS.next(AL, input, Date.now(), c ? c[4] : ""); store.set("alert", AL); renderChrome(); }
  // alerts follow the church's oblast; «Область тривог» in the screen's settings can pick another one or switch them off
  function alertCity() {
    var r = S.prefs.alertRegion; if (r === "off") return null;
    if (r) return ["region", r, 0, 0, r];
    return city();
  }
  // KIOSK-ALERTS-01: alerts.in.ua through Church UA (to the hromada, with the kind of threat); the public
  // oblast-only source stays as the fallback when Church UA has no token or the service is down
  var ALERT_KIND = { air_raid: "Повітряна тривога", artillery_shelling: "Загроза артобстрілу", urban_fights: "Загроза вуличних боїв", chemical: "Хімічна загроза", nuclear: "Радіаційна загроза" };
  function stem5(x) { return normWords(x).replace(/^(м|смт|с|місто|село) /, "").split(" ")[0].slice(0, 5); }
  function alertHits(a, c) {
    if (a.level === "oblast") return true;
    if (c[0] === "region") return false; // a region chosen by hand: the whole oblast only
    var cs = stem5(c[1]); if (!cs || cs.length < 4) return false;
    if (a.level === "city" || a.level === "hromada") return stem5(a.title) === cs;
    if (a.level === "raion") return stem5(a.title) === cs || (S.extras && S.extras.place && normWords(S.extras.place.address).indexOf(stem5(a.title)) >= 0);
    return false;
  }
  function applyAlertList(b, c) {
    function mine(x) { return (Array.isArray(x) ? x : []).filter(function (a) { return isObj(a) && ALERT_KIND[a.type] && alertHits(a, c); }); }
    // only a fresh and complete answer can clear an alert; "stale" or partial data keeps what is on screen
    // an answer without `complete` comes from an older Church UA: never reliable enough to end anything
    // KIOSK-ALERTS-TYPICAL-01: how long an alert usually lasts here (Church UA, median of last week); display only
    S.alTypical = typeof b.typical_min === "number" && b.typical_min >= 1 && b.typical_min <= 720 ? Math.round(b.typical_min) : 0;
    setAlert({ kind: "ain", reliable: b.status === "ok" && b.complete === true, alerts: mine(b.alerts), ended: mine(b.ended), quiet: Array.isArray(b.quiet) ? b.quiet : [] }, c);
    // KIOSK-ALERTS-DIAG-01: what the last answer said, for Налаштування → Пристрій (display only, no token)
    var rows = (Array.isArray(b.alerts) ? b.alerts : []).filter(function (a) { return isObj(a) && a.type === "air_raid"; });
    S.alDiag = { at: Date.now(), src: "Church UA", st: String(b.status) + (b.complete === true ? " · повні" : " · неповні"), n: rows.length,
      rows: rows.filter(function (a) { return alertHits(a, c); }).concat(rows.filter(function (a) { return !alertHits(a, c); })).slice(0, 6).map(function (a) {
        return [a.alert_level || "red", a.level, a.title, a.since ? String(a.since).slice(5, 16).replace("T", " ") : "?", alertHits(a, c) ? "✓" : "–"].join(" ");
      }), ended: (Array.isArray(b.ended) ? b.ended.length : 0) };
  }
  function pollAlert() {
    clearTimeout(timers.alert);
    var c = alertCity();
    if (Q.alert) {
      // test views only (?alert=…): synthetic rows, nothing is fetched
      var tp = "Тестова громада", t0 = new Date(now() - 7 * 60000).toISOString(), row = { type: "air_raid", level: "hromada", title: tp, uid: "test-1", raion: "Тестовий район", since: t0 };
      var demoRow = function (o) { var x = {}; for (var k in row) x[k] = row[k]; for (var j in o) x[j] = o[j]; return x; };
      AL = { on: false };
      if (Q.alert === "end") { AL = ALS.next(ALS.next(AL, { kind: "ain", reliable: true, alerts: [row] }, now() - 60000, tp), { kind: "ain", reliable: true, alerts: [], ended: [demoRow({ finished_at: new Date().toISOString() })] }, now(), tp); }
      else if (Q.alert === "yellow") AL = ALS.next(AL, { kind: "ain", reliable: true, alerts: [demoRow({ alert_level: "yellow", reasons: ["drones"] })] }, now(), tp);
      else if (Q.alert === "unavailable") AL = ALS.next(AL, { kind: "unavailable" }, now(), tp);
      else if (Q.alert === "stale") AL = ALS.next(ALS.next(AL, { kind: "ain", reliable: true, alerts: [row] }, now() - 60000, tp), { kind: "ain", reliable: true, alerts: [] }, now(), tp);
      else if (Q.alert === "ain" || Q.alert === "red") { S.alTypical = Q.alert === "ain" ? 29 : 0; AL = ALS.next(AL, { kind: "ain", reliable: true, alerts: [demoRow({ alert_level: "red", reasons: Q.alert === "red" ? [] : ["ballistic_missiles", "drones"] })] }, now(), tp); }
      else AL = ALS.next(AL, { kind: "public", on: true, since: now() - 12 * 60000 }, now(), c ? c[4] : tp);
      renderAlert(); renderChrome(); return;
    }
    if (S.prefs.alerts === false || !c || S.demo) { AL = { on: false }; store.set("alert", AL); renderAlert(); return; }
    if (S.token && S.phase === "active" && !(S.ainOffUntil > Date.now())) {
      var held = ALS.heldParam(AL);
      // v=2: this app reads alert levels and official ends (older apps are answered "off");
      // held: the alert on screen, so the server can look up its official end
      http("GET", ORIGIN + "/api/public/v1/screen-alerts?v=2&oblast=" + encodeURIComponent(c[4]) + (held ? "&held=" + encodeURIComponent(held) : ""), { Authorization: "Screen " + S.token, Accept: "application/json" }).then(function (r) {
        var b = r.status === 200 ? parse(r) : null;
        if (isObj(b) && (b.status === "ok" || b.status === "stale") && Array.isArray(b.alerts)) { applyAlertList(b, c); publicEnd(c); later("alert", pollAlert, 30000); return; }
        // no token in Church UA, an older Church UA, or the service is down: the public source, and ask again later
        // a passing failure (no network, the service down) asks again in 3 min; anything else (off, 404, an HTML page
        // or 406 from a Church UA without this route, a refused token) in 30 min
        S.ainOffUntil = Date.now() + ((isObj(b) && b.status === "down") || r.net || !r.status || r.status >= 500 ? 3 : 30) * 60000;
        pollPublicAlert(c);
      });
      return;
    }
    pollPublicAlert(c);
  }
  // KIOSK-ALERTS-HELD-06: an alert that came from the public source (Church UA did not answer then) and that Church UA's data does not list
  // is held until an official end. The source that raised it is asked for its own all-clear; anything else it says changes nothing.
  function publicEnd(c) {
    if (!(AL.on && AL.awaiting && AL.src === "public" && !AL.uid)) return;
    var id = AL.since;
    http("GET", "https://ubilling.net.ua/aerialalerts/", { Accept: "application/json" }).then(function (r) {
      var b = r.status === 200 ? parse(r) : null, row = b && isObj(b.states) ? b.states[c[4]] : null;
      var since = isObj(row) && row.alertnow === false ? Date.parse(String(row.changed || "").replace(" ", "T") + "+02:00") : NaN;
      if (isFinite(since) && AL.on && AL.awaiting && AL.src === "public" && !AL.uid && AL.since === id) setAlert({ kind: "public", on: false, since: since }, c);
    });
  }
  function pollPublicAlert(c) {
    http("GET", "https://ubilling.net.ua/aerialalerts/", { Accept: "application/json" }).then(function (r) {
      var b = r.status === 200 ? parse(r) : null, row = b && isObj(b.states) ? b.states[c[4]] : null;
      if (isObj(row)) {
        var since = Date.parse(String(row.changed || "").replace(" ", "T") + "+02:00");
        setAlert({ kind: "public", on: !!row.alertnow, since: isFinite(since) ? since : null }, c);
        S.alDiag = { at: Date.now(), src: "публічне", st: row.alertnow ? "тривога" : "тихо", n: row.alertnow ? 1 : 0, rows: [String(row.changed || "?")], ended: 0 };
      } else { setAlert({ kind: "unavailable" }, c); S.alDiag = { at: Date.now(), src: "публічне", st: "немає даних", n: 0, rows: [], ended: 0 }; }
      later("alert", pollAlert, AL.on ? 30000 : 60000);
    });
  }
  function shortPlace(p) { return p === "м. Київ" ? "Київ" : String(p || "").replace(" область", " обл.").replace(" територіальна громада", " громада").replace(" міська громада", " громада"); }
  function renderAlert() {
    var el = $("alert"); if (!el) return;
    var v = ALS.view(AL, now());
    // owner rule: no alert source names on any screen, the credit lives only in Налаштування (pure display change:
    // alert-state.js and its decisions are untouched; «Офіційний відбій» keeps its meaning without the name)
    if (v && v.source) v.source = String(v.source).replace(/(Дані:\s*)?alerts\.in\.ua/g, "").replace(/[\s·]+$/, "").trim();
    // «зазвичай ~N хв» on the time line of a declared air-raid alert (same hint as the Hub and Luma)
    if (v && v.tone === "red" && AL.type === "air_raid" && S.alTypical) {
      var wl = null; for (var wi = 0; wi < v.lines.length; wi++) if (v.lines[wi].cls === "when") wl = v.lines[wi];
      if (wl) wl.text += " · зазвичай ~" + S.alTypical + " хв"; else v.lines.splice(1, 0, { cls: "when", text: "зазвичай ~" + S.alTypical + " хв" });
    }
    var show = !!v && S.phase === "active" && S.screen === "hall" && !document.body.classList.contains("calm") && !S.menu;
    if (!show) { if (!el.hidden) el.hidden = true; document.body.classList.remove("al-chip"); alertRoom(0); return; }
    var compact = S.screen === "song" || (S.screen === "hall" && (S.cover || (S.live && S.live.mode === "live" && S.live.kind !== "other")));
    // KIOSK-ALERT-CHIP-01: over Scripture, live words, polls and covers the alert is one short line in the header (left of
    // the clock); a declared alert still says to go to the shelter. The full card stays on the hall's own slides.
    if (compact) {
      var red = v.tone === "red", cc = "alert compact t-" + v.tone; if (el.className !== cc) el.className = cc;
      setH(el, '<div class="al-row"><i></i><b>' + esc(v.title) + "</b>" + (red ? "<span>до укриття</span>" : v.tone === "ok" && v.place ? "<span>" + esc(shortPlace(v.place)) + "</span>" : "") + "</div>");
      el.hidden = false; alertAway(); return;
    }
    var ac = "alert t-" + v.tone; if (el.className !== ac) el.className = ac;
    var head = '<div class="al-row"><i></i><b>' + esc(v.title) + "</b>" + (v.place || v.since ? '<span>' + esc(shortPlace(v.place)) + (v.since ? " · з " + v.since : "") + "</span>" : "") + (v.source && !v.lines.length ? "<em>" + esc(v.source) + "</em>" : "") + "</div>";
    // on a card with lines the source rides on the time line (or goes last), so the head row never runs past the card
    var srcIn = v.source && v.lines.length, hasWhen = v.lines.some(function (l) { return l.cls === "when"; });
    var lines = v.lines.map(function (l) {
      return '<div class="al-ln ' + l.cls + '">' + esc(l.text) + (srcIn && l.cls === "when" ? '<small class="src">' + esc(v.source) + "</small>" : "") + "</div>";
    }).join("");
    if (srcIn && !hasWhen) lines += '<div class="al-ln src">' + esc(v.source) + "</div>";
    setH(el, head + lines);
    el.hidden = false;
    alertAway();
  }
  // KIOSK-ALERT-QR-01: the alert pill never covers a QR code (polls, giving, pairing): when the two meet, the pill
  // moves left of the code, or below it when there is no room. Checked after each render and every 2 s while shown.
  function alertAway() {
    var el = $("alert"); document.body.classList.remove("al-tight"); if (!el || el.hidden) { alertRoom(0); return; }
    if (el.style.right || el.style.top) { el.style.right = ""; el.style.top = ""; el.style.left = ""; el.style.transform = ""; }
    var a = el.getBoundingClientRect(); if (!a.width) return;
    var k = el.offsetWidth ? a.width / el.offsetWidth : 1; if (!(k > 0)) k = 1;
    var hostR = (el.offsetParent || document.body).getBoundingClientRect();
    if (alertChip(el, a, k, hostR)) { alertRoom(0); return; }
    // Portrait: the pill sits in the header band; a tall (several-line) one pushes the content down instead of covering titles.
    if (alertRoom(Math.round((a.bottom - hostR.top) / k + 20))) a = el.getBoundingClientRect();
    if (document.querySelector(".main .slide.on .pm")) { alertFree(el, a, k, hostR); return; }
    var qs = document.querySelectorAll(".main .qr, .main .qr-t, .main .qr-url, .main .mini-qr, .main .scr-r, .main .cl-qr"), hit = null;
    for (var i = 0; i < qs.length; i++) {
      // a code on the page that is just leaving does not count: the alert would jump over the next page's title
      var pg = qs[i]; while (pg && !(pg.classList && pg.classList.contains("slide"))) pg = pg.parentNode;
      if (pg && pg.classList.contains("off")) continue;
      var r = qs[i].getBoundingClientRect();
      if (r.width && r.left < a.right + 8 && r.right > a.left - 8 && r.top < a.bottom + 8 && r.bottom > a.top - 8) { hit = r; break; }
    }
    if (!hit) return;
    var host = (el.offsetParent || document.body).getBoundingClientRect();
    var room = hit.left - host.left - 32 * k;
    if (room >= a.width) {
      el.style.left = "auto"; el.style.transform = "none";
      el.style.right = Math.round((host.right - hit.left) / k + 24) + "px";
      // a full page (giving with two campaigns) reaches up to the alert: it gives up its small text, and the title moves clear
      var b = el.getBoundingClientRect(), hd = document.querySelector(".main .slide.on .give .h1");
      if (hd) { var h = hd.getBoundingClientRect(); if (h.top < b.bottom + 6 * k && h.right > b.left) document.body.classList.add("al-tight"); }
    } else {
      el.style.top = Math.round((hit.bottom - host.top) / k + 16) + "px";
    }
  }
  // a slide with moved text can have its words anywhere: the alert keeps its place if that is free, else takes the first free place
  // from the top along the right edge, the left one or the middle. With no free place it stays where it is, over the words: the alert always wins.
  function alertFree(el, a, k, host) {
    var bl = document.querySelectorAll(".main .slide.on .pm-c > *"), ink = [], i, W = host.width / k, Hh = host.height / k, w = a.width / k, h = a.height / k;
    for (i = 0; i < bl.length; i++) { var b = pmInk(bl[i]); if (b) ink.push(b); }
    var free = function (x, y) { for (var j = 0; j < ink.length; j++) { var q = ink[j]; if ((q.l - host.left) / k < x + w + 16 && (q.r - host.left) / k > x - 16 && (q.t - host.top) / k < y + h + 12 && (q.b - host.top) / k > y - 12) return false; } return true; };
    if (free((a.left - host.left) / k, (a.top - host.top) / k)) return;
    var xs = [W - w - 64, 64, (W - w) / 2], y;
    for (i = 0; i < 3; i++) for (y = 48; y <= Hh - h - 48; y += 24) if (free(xs[i], y)) { el.style.right = "auto"; el.style.transform = "none"; el.style.left = Math.round(xs[i]) + "px"; el.style.top = y + "px"; return; }
  }
  // the one-line alert sits in the header, left of the clock, where the «Пісня №» capsule waits (it steps aside meanwhile).
  // A long church name or a focused capsule in the way: false, and the chip goes under the clock like the full card.
  function alertChip(el, a, k, host) {
    var body = document.body, clock = document.querySelector("#top .clock"), st = document.querySelector(".stage");
    var ok = el.classList.contains("compact") && clock && !st.classList.contains("portrait") && !S.capFocus && !S.quick;
    if (ok) {
      var rg = document.createRange(); rg.selectNodeContents(clock.querySelector(".clock-t")); // the digits themselves: their box is as wide as the date
      var t = rg.getBoundingClientRect(), live = body.classList.contains("s-live"), top = $("top").getBoundingClientRect();
      // live words keep the song title in the middle and hide the church name: the chip takes the free left corner
      var left = live ? top.left : t.left - 40 * k - a.width, near = document.querySelectorAll(live ? ".main .slide.on .eyebrow, .main .live .eyebrow" : "#top .brand-t, #top .live-pill");
      for (var i = 0; i < near.length && ok; i++) {
        var cs = getComputedStyle(near[i]), r = near[i].getBoundingClientRect();
        if (r.width && cs.visibility !== "hidden" && r.top < t.bottom && (live ? r.left < left + a.width + 24 * k : r.right > left - 24 * k)) ok = false;
      }
      if (ok) {
        if (live) { el.style.left = Math.round((left - host.left) / k) + "px"; el.style.right = "auto"; }
        else el.style.right = Math.round((host.right - left - a.width) / k) + "px";
        el.style.top = Math.round(((t.top + t.bottom) / 2 - host.top) / k - el.offsetHeight / 2) + "px";
      }
    }
    if (body.classList.contains("al-chip") !== !!ok) body.classList.toggle("al-chip", !!ok);
    return !!ok;
  }
  function alertRoom(bottom) {
    var st = document.querySelector(".stage"), m = document.querySelector(".stage .main");
    if (!m) return false;
    var want = st && st.classList.contains("portrait") && bottom > 210 ? Math.min(bottom, 520) + "px" : "";
    if (m.style.top === want) return false;
    m.style.top = want; return true;
  }
  setInterval(function () { var el = $("alert"); if (el && !el.hidden) alertAway(); else alertRoom(0); }, 2000);

  // ------------------------------------------------------------------ Bible text (public Church UA Bible, the church's translation)
  var BK = window.BOOKS_UA || { names: {}, books: [] };
  function bookNorm(s) { return String(s).trim().toLowerCase().replace(/[ʼ’'`]/g, "").replace(/[\s_.\-]/g, ""); }
  function bookCode(name) {
    var k = bookNorm(name).replace(/^(від|до)/, ""); if (!k) return null;
    if (BK.names[k]) return BK.names[k];
    if (/^[1-3]?[a-z]{2,3}$/i.test(name.trim())) { var up = name.trim().toUpperCase(); for (var i = 0; i < BK.books.length; i++) if (BK.books[i][0] === up) return up; }
    var hit = null, n = 0;
    for (var key in BK.names) if (k.length >= 4 && key.slice(0, k.length >= 5 ? 5 : 4) === k.slice(0, k.length >= 5 ? 5 : 4) && BK.names[key] !== hit) { hit = BK.names[key]; n++; }
    return n === 1 ? hit : null;
  }
  function bookLabel(code) { for (var i = 0; i < BK.books.length; i++) if (BK.books[i][0] === code) return BK.books[i][1]; return code; }
  // «Івана 10:11–18», «1 Коринтян 11:23-26», «Псалом 23», «JHN 3:16»
  function parseRef(s) {
    var m = /^\s*((?:[1-3]\s*)?[^\d:]+?)\s*(\d{1,3})(?::(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?)?\s*$/.exec(String(s || "").replace(/^(євангеліє\s+)?(від|до)\s+/i, ""));
    if (!m) return null;
    var code = bookCode(m[1]); if (!code) return null;
    var from = m[3] ? +m[3] : 1, to = m[4] ? +m[4] : m[3] ? +m[3] : 0;
    return { book: code, chapter: +m[2], from: from, to: to, label: String(s).trim().replace(/-/g, "–") };
  }
  // KIOSK-BIBLE-LANGS-01: editions in the other languages a church has turned on in Church UA (extras.bible_langs: «en», «ru»). Nothing
  // turned on: the list is the Ukrainian one, as before. Texts: King James is a file on churches.tools, the rest come through Church UA's Bible proxy.
  var TR_MORE = [
    ["local-kjv", "KJV", "King James Version", "en"], ["web", "WEB", "World English Bible", "en"], ["bbe", "BBE", "Bible in Basic English", "en"],
    ["SYNOD", "Синодальный", "Синодальный перевод", "ru"], ["NRT", "НРП", "Новый русский перевод", "ru"], ["RBS2", "Современный", "Современный русский перевод (2015)", "ru"],
    ["BTI", "Кулаков", "Перевод Кулакова (2015)", "ru"], ["DESN", "Десницкий (НЗ)", "Переводы Андрея Десницкого", "ru"],
    ["JNT", "Стерн (НЗ)", "Еврейский Новый Завет, Давид Стерн", "ru"], ["TNHR", "Йосифон (СЗ)", "ТаНаХ, перевод Давида Йосифона (1975)", "ru"]
  ];
  var TR_LANGS = { uk: "Українською", en: "English", ru: "Русский" };
  function trMore(id) { for (var i = 0; i < TR_MORE.length; i++) if (TR_MORE[i][0] === id) return TR_MORE[i]; return null; }
  function trLangs() { var k = store.get("trlangs"); return S.demo ? (Q.langs || "").split(",") : k && k.token === S.token && Array.isArray(k.list) ? k.list : []; }
  function takeLangs(x) {
    var l = Array.isArray(x.bible_langs) ? x.bible_langs.filter(function (v) { return v === "en" || v === "ru"; }) : [];
    if (l.join() === trLangs().join()) return;
    store.set("trlangs", { token: S.token, list: l }); H.sig = ""; if (S.screen === "settings" && !S.menu) renderSettings();
  }
  // a language turned off in Church UA later: back to the Ukrainian default, and the choice waits in case it is turned on again
  function trId() { var id = S.prefs.bible, m = id && trMore(id); return id && (!m || trLangs().indexOf(m[3]) >= 0) ? id : (store.get("bibletr") || {}).def || "UBIO"; }
  // KIOSK-BIBLE-NUMBERS-01: the same words stand under other numbers in other editions (the Synodal Psalm 22 is Огієнко's 23). Same rules
  // as Church UA src/lib/bible/translation-numbering.ts; tools/numbering-check.js compares the two.
  var NUM = { kjv: "|local-kjv|web|bbe|", syn: "|SYNOD|NRT|RBS2|BTI|PHIL|GYZ|", sept: "|UTT|TUB|", s43: "|UKRK|PHIL|GYZ|SYNOD|NRT|RBS2|BTI|DESN|", s42: "|local-kjv|web|bbe|UMT|",
    one: "|3|4|5|6|7|8|9|12|13|18|19|20|21|22|30|31|34|36|38|39|40|41|42|44|45|46|47|48|49|53|55|56|57|58|59|61|62|63|64|65|67|68|69|70|75|76|77|80|81|83|84|85|88|89|92|102|108|140|142|", two: "|51|52|54|60|",
    joined: { HOM: { 13: 6, 83: 18, 89: 52 }, CUV23: { 13: 6 }, UMT: { 9: 19, 98: 8 } },
    syno: [["ROM", 16, 25, 27, 14, 24], ["DAN", 3, 24, 30, 3, 91], ["DAN", 4, 1, 3, 3, 98], ["DAN", 4, 4, 37, 4, 1], ["JOB", 40, 1, 5, 39, 31], ["JOB", 40, 6, 24, 40, 1], ["JOB", 41, 1, 8, 40, 20], ["JOB", 41, 9, 34, 41, 1]] };
  function inSet(k, v) { return NUM[k].indexOf("|" + v + "|") >= 0; }
  function titleShift(t, ps) { var n = inSet("two", ps) ? 2 : inSet("one", ps) ? 1 : 0; return inSet("kjv", t) || (t === "UKRK" && ps !== 60) || (t === "UMT" && ps === 108) ? n : 0; }
  function toCommon(t, b, c, v) {
    var i, x, syn = inSet("syn", t);
    if (b === "PSA") {
      x = [c, v]; var j = (NUM.joined[t] || {})[c];
      if (syn && c === 141) x = [142, v + 1];
      else if (syn || inSet("sept", t)) x = c === 9 ? (v <= 21 ? [9, v] : [10, v - 21]) : c >= 10 && c <= 112 ? [c + 1, v] : c === 113 ? (v <= 8 ? [114, v] : [115, v - 8]) : c === 114 ? [116, v] : c === 115 ? [116, v + 9] : c >= 116 && c <= 145 ? [c + 1, v] : c === 146 ? [147, v] : c === 147 ? [147, v + 11] : x;
      return [x[0], x[1] + titleShift(t, x[0]) + (j && v > j ? 1 : 0)];
    }
    if (b === "1SA" && (inSet("s43", t) || inSet("s42", t))) return c === 21 ? [21, v + 1] : c === 20 && v === 43 && inSet("s43", t) ? [21, 1] : [c, v];
    if (t === "SYNOD") {
      if (b === "DAN" && c === 3 && v >= 24 && v <= 90) return [3, 23];
      for (i = 0; i < NUM.syno.length; i++) { x = NUM.syno[i]; var w = v - x[5] + x[2]; if (x[0] === b && c === x[4] && w >= x[2] && w <= x[3]) return [x[1], w]; }
    }
    return [c, v];
  }
  function fromCommon(t, b, c, v) {
    var i, x, syn = inSet("syn", t);
    if (b === "PSA") {
      v = Math.max(1, v - titleShift(t, c)); x = [c, v];
      if (syn && c === 13) x = [12, Math.min(v, 6)];
      else if (syn && c === 116 && v === 9 && t !== "GYZ") x = [114, 8];
      else if (syn && c === 142) x = [141, Math.max(1, v - 1)];
      else if (syn || inSet("sept", t)) x = c === 10 ? [9, v + 21] : c >= 11 && c <= 113 ? [c - 1, v] : c === 114 ? [113, v] : c === 115 ? [113, v + 8] : c === 116 ? (v <= 9 ? [114, v] : [115, v - 9]) : c >= 117 && c <= 146 ? [c - 1, v] : c === 147 ? (v <= 11 ? [146, v] : [147, v - 11]) : x;
      var j = (NUM.joined[t] || {})[x[0]]; return j && x[1] > j ? [x[0], x[1] - 1] : x;
    }
    if (b === "1SA" && (inSet("s43", t) || inSet("s42", t))) return c !== 21 ? [c, v] : v > 1 ? [21, v - 1] : [20, inSet("s43", t) ? 43 : 42];
    if (b === "3JN" && v === 15 && /^(local-kjv|web|JNT)$/.test(t)) return [c, 14];
    if (t === "SYNOD") for (i = 0; i < NUM.syno.length; i++) { x = NUM.syno[i]; if (x[0] === b && c === x[1] && v >= x[2] && v <= x[3]) return [x[4], x[5] + v - x[2]]; }
    return [c, v];
  }
  function moved(from, to, b, c, v) { if (from === to) return [c, v]; var x = toCommon(from, b, c, v); return fromCommon(to, b, x[0], x[1]); }
  // a reference written for one edition, as it stands in another; a passage that would be cut by a chapter's end stops there
  function refIn(ref, from, to) {
    var r = from === to ? null : parseRef(ref); if (!r || !/^(PSA|1SA|3JN|ROM|DAN|JOB)$/.test(r.book)) return ref;
    var last = (window.BIBLE_COUNTS || {})[r.book]; last = last && last[r.chapter - 1] || 1;
    var a = moved(from, to, r.book, r.chapter, r.from), z = moved(from, to, r.book, r.chapter, r.to || last);
    if (a[0] === r.chapter && a[1] === r.from && z[0] === r.chapter && (!r.to || z[1] === r.to)) return ref;
    if (!r.to && r.book === "PSA" && !/^(9|10|113|114|115|116|146|147)$/.test(String(r.chapter))) return bookLabel(r.book) + " " + a[0];
    if (z[0] !== a[0]) { z = a; for (var v = r.from; v <= (r.to || last); v++) { var q = moved(from, to, r.book, r.chapter, v); if (q[0] !== a[0]) break; z = q; } }
    return bookLabel(r.book) + " " + a[0] + ":" + a[1] + (z[1] > a[1] ? "–" + z[1] : "");
  }
  // references from Church UA carry Огієнко's numbers; for a Ukrainian edition they are shown as they came
  function churchRef(ref) { return ref && trMore(trId()) ? refIn(ref, "UBIO", trId()) : ref; }
  function wordRef() { return S.wordRef ? S.wordFrom ? refIn(S.wordRef, S.wordFrom, trId()) : S.wordRef : churchRef(sermonRef(S.feed)); }
  // KIOSK-BIBLE-MARKS-01: some translations (CUV23) carry footnote callers as circled Latin letters (ⓐ ⓑ) beside the verse
  // number, others as [1]; the English Basic Bible puts a psalm's title in < >. Same rule as Church UA src/lib/bible/strip-note-marks.ts; verses saved by older versions are cleaned on start.
  function verseText(t) { return String(t || "").replace(/[\u24B6-\u24E9<>]|\s*\[\d+\]/g, "").replace(/\( /g, "(").replace(/ \)/g, ")").replace(/\s+([,.;:!?])/g, "$1").replace(/\s+/g, " ").trim(); }
  // the hosted King James ends a verse with margin notes in { }; braces inside it mark supplied words, which stay. Same rule as localKjvForDisplay there
  function kjvText(t) {
    t = String(t || "").replace(/ \{in yourselves\.\.\.: or, that ye have in or, for\} yourselves\}$/, "");
    for (var end = t.length; t.charAt(end - 1) === "}";) {
      var depth = 1, a = end - 1; while (a > 0 && depth) { var c = t.charAt(--a); if (c === "}") depth++; if (c === "{") depth--; }
      if (depth || t.charAt(a - 1) !== " " || !/:|\bHeb\.|\bor,|^(?:many ancient copies add |this verse is not found )/.test(t.slice(a + 1, end - 1))) break;
      end = a - 1;
    }
    return t.slice(0, end).replace(/[{}]/g, "");
  }
  var BIB = store.get("bible") || {}, bibWait = {};
  Object.keys(BIB).forEach(function (k) { if (Array.isArray(BIB[k])) BIB[k] = BIB[k].map(function (v) { return [v[0], verseText(v[1])]; }); });
  function bibKey(r) { return trId() + ":" + r.book + ":" + r.chapter + ":" + r.from + "-" + (r.to || "*"); }
  function bibleGet(r) {
    if (!r) return null;
    var k = bibKey(r); if (BIB[k]) return BIB[k];
    var whole = CHP[chapKey(r.book, r.chapter)];
    if (whole && whole.length) { var cut = whole.filter(function (v) { return v[0] >= r.from && (!r.to || v[0] <= r.to); }); if (cut.length) return cut; }
    if (S.demo && window.DEMO && window.DEMO.bible) return window.DEMO.bible(r);
    if (!bibWait[k]) {
      bibWait[k] = 1;
      var whole1 = function () {
        chapterWant(r.book, r.chapter, function (rows) {
          setTimeout(function () { delete bibWait[k]; }, rows && rows.length ? 0 : 60000);
          var got = (rows || []).filter(function (v) { return v[0] >= r.from && (!r.to || v[0] <= r.to); }); if (!got.length) return;
          bibKeep(k, got);
        });
      };
      if (trMore(trId())) { whole1(); return null; }
      var q = "translation_id=eq." + encodeURIComponent(trId()) + "&book_code=eq." + r.book + "&chapter=eq." + r.chapter + "&verse=gte." + r.from + (r.to ? "&verse=lte." + r.to : "&verse=lte." + (r.from + 40)) + "&select=verse,text&order=verse";
      http("GET", SUPA_URL + "/rest/v1/bible_verses?" + q, { apikey: SUPA_KEY, Authorization: "Bearer " + SUPA_KEY, Accept: "application/json" }).then(function (x) {
        var rows = x.status === 200 ? parse(x) : null;
        // an edition Church UA has not stored yet: its proxy reads it
        if (Array.isArray(rows) && !rows.length && bibKey(r) === k) { whole1(); return; }
        setTimeout(function () { delete bibWait[k]; }, rows && rows.length ? 0 : 60000);
        if (!Array.isArray(rows) || !rows.length) return;
        bibKeep(k, rows.map(function (v) { return [v.verse, verseText(v.text)]; }));
      });
    }
    return null;
  }
  function bibKeep(k, rows) {
    BIB[k] = rows;
    var keys = Object.keys(BIB); if (keys.length > 160) delete BIB[keys[0]];
    store.set("bible", BIB);
    if (S.screen === "hall") { H.sig = ""; renderHall(true); }
  }
  // KIOSK-BIBLE-STEP-01: the phone remote picks a book, a chapter and a verse, and steps verse by verse. The whole chapter
  // is read once and kept in memory, so the next verse is on the screen at once; its neighbours are read ahead.
  var CHP = {}, chapWait = {};
  function chapKey(book, ch) { return trId() + ":" + book + ":" + ch; }
  // done(rows): the verses, [] when this translation has no such chapter, null when there was no answer
  function chapterGet(book, ch, done) {
    var k = chapKey(book, ch), said = false;
    function say(rows) { if (!said) { said = true; if (done) done(rows); } }
    if (CHP[k]) { say(CHP[k]); return; }
    if (S.demo) { say(null); return; }
    if (done) setTimeout(function () { say(null); }, trMore(trId()) ? 9000 : 2500);
    chapterWant(book, ch, say);
  }
  function chapterWant(book, ch, say) {
    var k = chapKey(book, ch), id = trId();
    if (CHP[k]) { say(CHP[k]); return; }
    if (chapWait[k]) { chapWait[k].push(say); return; }
    chapWait[k] = [say];
    chapterRead(id, book, ch, function (rows) {
      var w = chapWait[k]; delete chapWait[k];
      if (rows) {
        var keys = Object.keys(CHP); if (keys.length > 11) delete CHP[keys[0]];
        rows = CHP[k] = rows.map(function (v) { return [v.verse, verseText(v.text)]; });
      }
      w.forEach(function (f) { f(rows); });
    });
  }
  // back(rows): [] when the edition has no such chapter, null when there was no answer
  function chapterRead(id, book, ch, back) {
    var head = { apikey: SUPA_KEY, Authorization: "Bearer " + SUPA_KEY, Accept: "application/json" };
    function verses(x) { var b = x.status === 200 ? parse(x) : null; return b && Array.isArray(b.verses) ? b.verses.filter(function (v) { return v && v.verse > 0 && v.text; }) : x.status === 404 ? [] : null; }
    function proxy() {
      head["Content-Type"] = "application/json";
      http("POST", SUPA_URL + "/functions/v1/youversion-proxy", head, JSON.stringify({ action: "chapter", translation: id, book: book, chapter: ch })).then(function (x) { back(verses(x)); });
    }
    if (id === "local-kjv") { http("GET", (location.origin === ORIGIN ? "" : ORIGIN) + "/bible/local-kjv/" + book + "/" + ch + ".json", { Accept: "application/json" }).then(function (x) { var l = verses(x); back(l && l.map(function (v) { return { verse: v.verse, text: kjvText(v.text) }; })); }); return; }
    if (id === "web" || id === "bbe") { proxy(); return; }
    http("GET", SUPA_URL + "/rest/v1/bible_verses?translation_id=eq." + encodeURIComponent(id) + "&book_code=eq." + book + "&chapter=eq." + ch + "&select=verse,text&order=verse", head).then(function (x) {
      var rows = x.status === 200 ? parse(x) : null;
      if (Array.isArray(rows) && !rows.length) proxy(); else back(Array.isArray(rows) ? rows : null);
    });
  }
  function bookAt(code) { for (var i = 0; i < BK.books.length; i++) if (BK.books[i][0] === code) return i; return -1; }
  function chapterMax(book, ch) {
    var rows = CHP[chapKey(book, ch)]; if (rows && rows.length) return rows[rows.length - 1][0];
    var c = (window.BIBLE_COUNTS || {})[book]; return c && c[ch - 1] || 1;
  }
  function refText(p) { return bookLabel(p.book) + " " + p.chapter + ":" + p.verse; }
  // the verse after (d = 1) or before (d = -1) a passage, across chapter and book ends; null at the ends of the Bible.
  // verse 0 means «the last one of that chapter» until its real length is known
  function verseBeside(r, d) {
    var bi = bookAt(r.book); if (bi < 0) return null;
    if (d > 0) {
      var max = chapterMax(r.book, r.chapter), last = r.to || max;
      if (last < max) return { book: r.book, chapter: r.chapter, verse: last + 1 };
      if (r.chapter < BK.books[bi][2]) return { book: r.book, chapter: r.chapter + 1, verse: 1 };
      return bi < BK.books.length - 1 ? { book: BK.books[bi + 1][0], chapter: 1, verse: 1 } : null;
    }
    if (r.from > 1) return { book: r.book, chapter: r.chapter, verse: r.from - 1 };
    if (r.chapter > 1) return { book: r.book, chapter: r.chapter - 1, verse: 0 };
    return bi > 0 ? { book: BK.books[bi - 1][0], chapter: BK.books[bi - 1][2], verse: 0 } : null;
  }
  function wordNow() { return S.cover === "word" ? wordRef() : S.live && S.live.kind === "scripture" ? churchRef(S.live.reference) : null; }
  function showWord(label) {
    S.wordRef = label; S.wordFrom = trId(); SCR.page = 0;
    if (S.screen === "song") S.returnSong = songCopy(SONG); // the verse is a cover too: the song waits where it stopped
    if (S.screen !== "hall") go("hall");
    if (S.cover === "word") { H.sig = ""; renderHall(true); } else setCoverTo("word", true); // no «Обкладинка» toast over the verse itself
    var r = parseRef(label); if (!r) return;
    chapterGet(r.book, r.chapter, function () {
      [1, -1].forEach(function (d) { var b = verseBeside(r, d); if (b && b.chapter !== r.chapter) chapterGet(b.book, b.chapter); });
    });
  }
  // presses faster than the network wait their turn, so five taps are always five verses
  var stepWant = 0, stepBusy = false;
  function verseStep(d) {
    stepWant += d; if (stepBusy || !stepWant) return;
    var dir = stepWant > 0 ? 1 : -1, r = parseRef(wordNow()); stepWant -= dir;
    if (!r) { stepWant = 0; return; }
    stepBusy = true;
    // the answer may come after somebody went back to the song or chose another place: an old step must not cover that
    var was = wordNow(), gone = function () { if (S.screen === "hall" && wordNow() === was) return false; stepBusy = false; if (S.screen === "hall" && wordNow()) verseStep(0); else stepWant = 0; return true; };
    chapterGet(r.book, r.chapter, function () {
      if (gone()) return;
      var p = verseBeside(r, dir);
      if (!p) { stepBusy = false; stepWant = 0; toast(dir > 0 ? "Це останній вірш Біблії" : "Це перший вірш Біблії"); return; }
      chapterGet(p.book, p.chapter, function (rows) {
        if (gone()) return;
        if (!p.verse) p.verse = chapterMax(p.book, p.chapter);
        // a verse this translation does not number: the nearest one it has in the same direction
        if (rows && rows.length) { var fit = rows.filter(function (v) { return dir > 0 ? v[0] >= p.verse : v[0] <= p.verse; }); if (fit.length) p.verse = fit[dir > 0 ? 0 : fit.length - 1][0]; }
        stepBusy = false; showWord(refText(p)); if (stepWant) verseStep(0);
      });
    });
  }
  function pickChapter(book, ch) {
    if (bookAt(book) < 0 || !(ch >= 1 && ch <= BK.books[bookAt(book)][2])) return;
    var pk = S.pick = { book: book, chapter: ch, n: chapterMax(book, ch), ready: false, missing: false, at: Date.now() };
    chapterGet(book, ch, function (rows) { pk.ready = true; pk.n = chapterMax(book, ch); pk.missing = !!rows && !rows.length; });
  }
  // KIOSK-BIBLE-TV-01: the same picker on the TV itself (Android remote and Media Station X): book, chapter, verse.
  // Arrows move, digits jump to a number, BACK goes one step up. OK on a verse shows it in the hall.
  var BP = { step: "books", book: "", chapter: 0, typed: "", typedAt: 0 };
  function openBible() {
    var r = S.screen === "hall" || S.screen === "bible" ? parseRef(wordNow()) : null;
    // the passage on the screen, else the last one shown here: the picker opens at its book, also after a restart
    var last = r || (BP.book ? null : parseRef((store.get("refs") || [])[0] || ""));
    if (last) { BP.book = last.book; BP.chapter = last.chapter; }
    if (S.screen === "song") S.returnSong = songCopy(SONG);
    BP.cur = r; BP.nt = bookAt(BP.book) >= 39; BP.step = "books"; BP.typed = "";
    closeDock(); go("bible");
  }
  function bibleGrid(n, pre, now, tall) {
    var cols = tall ? (n <= 50 ? 8 : 10) : n <= 50 ? 10 : n <= 80 ? 14 : n <= 120 ? 16 : 20, rows = Math.ceil(n / cols);
    var h = Math.min(96, Math.floor((tall ? 1330 : 596) / rows) - 10), out = "";
    for (var i = 1; i <= n; i++) out += '<button class="bc f' + (i === now ? " cur" : "") + '" data-act="bible" data-arg="' + pre + i + '" style="width:calc(' + (100 / cols).toFixed(3) + "% - 10px);height:" + h + "px;font-size:" + (h < 70 ? 30 : 36) + 'px">' + i + "</button>";
    return '<div class="bg-n">' + out + "</div>";
  }
  // the last passages shown here, one press from the list of books
  function bibleRecent() {
    var l = (store.get("refs") || []).filter(function (x) { return typeof x === "string" && parseRef(x); }).slice(0, 3), room = 42;
    l = l.filter(function (x) { room -= x.length; return room >= 0; });
    return l.length ? '<div class="bp-r"><span>Нещодавні</span>' + l.map(function (x) { return '<button class="chip f" data-act="bible" data-arg="r:' + esc(x) + '">' + esc(x) + "</button>"; }).join("") + "</div>" : "";
  }
  function renderBible(keep) {
    var tall = window.innerHeight > window.innerWidth * 1.1, fk = keep ? focusedKey() : null, bi = bookAt(BP.book), h, want = "", cur = BP.cur || {};
    if (bi < 0) BP.step = "books";
    var here = cur.book === BP.book;
    if (BP.step === "books") {
      var list = BP.nt ? BK.books.slice(39) : BK.books.slice(0, 39), cols = tall ? 3 : 5, bh = tall ? 92 : 66;
      h = '<div class="bp-h"><div><div class="eyebrow">Біблія · ' + esc(trName()) + '</div><div class="h2">Книга</div></div>' + (tall ? "" : bibleRecent()) + '<div class="bp-t"><button class="chip f' + (BP.nt ? "" : " cur") + '" data-act="bible" data-arg="ot">Старий Завіт</button><button class="chip f' + (BP.nt ? " cur" : "") + '" data-act="bible" data-arg="nt">Новий Завіт</button></div></div><div class="bg-n">' +
        list.map(function (b) { return '<button class="bc bk f' + (b[0] === BP.book ? " cur" : "") + '" data-act="bible" data-arg="b:' + b[0] + '" style="width:calc(' + (100 / cols).toFixed(3) + "% - 10px);height:" + bh + 'px">' + esc(b[1]) + "</button>"; }).join("") + "</div>";
      want = bi >= 0 && (bi >= 39) === !!BP.nt ? "b:" + BP.book : "b:" + list[0][0];
    } else if (BP.step === "chapters") {
      h = '<div class="bp-h"><div><div class="eyebrow">' + esc(bookLabel(BP.book)) + '</div><div class="h2">Розділ</div></div></div>' + bibleGrid(BK.books[bi][2], "c:", here ? cur.chapter : 0, tall);
      want = "c:" + (BP.chapter || 1);
    } else {
      var rows = CHP[chapKey(BP.book, BP.chapter)], none = rows && !rows.length;
      h = '<div class="bp-h"><div><div class="eyebrow">' + esc(bookLabel(BP.book)) + " " + BP.chapter + '</div><div class="h2">' + (none ? "Немає в перекладі" : "Вірш") + '</div></div><div class="bp-t">' + (none ? "" : '<button class="chip f" data-act="bible" data-arg="all">Весь розділ</button>') + "</div></div>" +
        (none ? '<div class="lead" style="margin-top:40px">У перекладі «' + esc(trName()) + "» цього розділу немає. Інший переклад можна вибрати в Налаштуваннях.</div>" + '<div class="btns"><button class="btn f" data-act="bible" data-arg="up">Інший розділ</button></div>' : bibleGrid(chapterMax(BP.book, BP.chapter), "v:", here && cur.chapter === BP.chapter ? cur.from : 0, tall));
      want = none ? "up" : "v:" + (here && cur.chapter === BP.chapter ? cur.from : 1);
    }
    setH($("foot"), '<div class="dots"></div><div class="hint">' + (BP.step === "books" ? "" : '<span class="key">0–9</span>Номер') + '<span class="key">OK</span>Вибрати' + '<span class="key">BACK</span>Назад</div>');
    $("main").innerHTML = '<div class="slide on" data-k="bible"><div class="bp">' + h + "</div></div>";
    if (!(fk && restoreFocus(fk)) && !restoreFocus("bible|" + want + "|")) focusFirst();
  }
  function bibleAct(a) {
    var v = String(a).split(":"); BP.typed = "";
    if (a === "ot" || a === "nt") { BP.nt = a === "nt"; renderBible(true); return; }
    if (a === "up") { bibleUp(); return; }
    if (v[0] === "r") { S.quickAutoAt = Date.now(); pickWord(String(a).slice(2)); return; }
    if (v[0] === "b") { if (BP.book !== v[1]) BP.chapter = 0; BP.book = v[1]; if (BK.books[bookAt(BP.book)][2] > 1) { BP.step = "chapters"; renderBible(); return; } v = ["c", "1"]; }
    if (v[0] === "c") {
      BP.chapter = +v[1]; BP.step = "verses"; renderBible();
      var k = chapKey(BP.book, BP.chapter), had = chapterMax(BP.book, BP.chapter);
      if (!CHP[k]) chapterGet(BP.book, BP.chapter, function (rows) { if (S.screen === "bible" && BP.step === "verses" && chapKey(BP.book, BP.chapter) === k && rows && (!rows.length || chapterMax(BP.book, BP.chapter) !== had)) renderBible(true); });
      return;
    }
    // the OK that picked the verse must not also open the menu over it
    S.quickAutoAt = Date.now();
    if (a === "all") pickWord(bookLabel(BP.book) + " " + BP.chapter); else if (v[0] === "v") pickWord(refText({ book: BP.book, chapter: BP.chapter, verse: +v[1] }));
  }
  function bibleUp() {
    BP.typed = "";
    if (BP.step === "verses" && BK.books[bookAt(BP.book)][2] > 1) { BP.step = "chapters"; renderBible(); }
    else if (BP.step !== "books") { BP.step = "books"; renderBible(); }
    else if (S.returnSong && !S.cover) backToSong();
    else go("hall");
  }
  // «1», «1», «9» goes to chapter 119: the digits wait for each other a moment, and OK opens what they reached
  function bibleDigit(d) {
    if (BP.step === "books") return;
    var t = Date.now(), pre = BP.step === "chapters" ? "c:" : "v:"; BP.typed = t - BP.typedAt < 2000 ? BP.typed + d : d; BP.typedAt = t;
    if (!restoreFocus("bible|" + pre + (+BP.typed) + "|")) { BP.typed = d; restoreFocus("bible|" + pre + d + "|"); }
  }
  // ‹ › on the phone and ◀ ▶ on the TV: the rest of a long passage first, then the next verse, as with the verses of a song
  function scriptureStep(d) { if (SCR.n > 1 && SCR.page + d >= 0 && SCR.page + d < SCR.n) scripturePage(d); else verseStep(d); }
  function versesText(rows) { return rows.map(function (v) { return v[1]; }).join(" "); }
  // what the phone shows as «on the screen» and «next»; the text of a verse only from what is already read
  function wordPreview(r) {
    var rows = bibleGet(r), pages = rows ? scripturePages(rows) : [], lab = function (p) { var a = p[0][0], b = p[p.length - 1][0]; return bookLabel(r.book) + " " + r.chapter + ":" + a + (a === b ? "" : "–" + b); };
    var out = { cur: pages.length ? versesText(pages[clamp(SCR.page, 0, pages.length - 1)]) : "", next: null };
    if (pages[SCR.page + 1]) { out.next = { ref: lab(pages[SCR.page + 1]), text: versesText(pages[SCR.page + 1]) }; return out; }
    if (!CHP[chapKey(r.book, r.chapter)]) peek(r.book, r.chapter);
    var b = verseBeside(r, 1); if (!b) return out;
    var ch = CHP[chapKey(b.book, b.chapter)], hit = ch ? ch.filter(function (v) { return v[0] >= b.verse; })[0] : null;
    if (!ch) peek(b.book, b.chapter);
    if (!hit && S.demo && window.DEMO && window.DEMO.bible) hit = (window.DEMO.bible({ book: b.book, chapter: b.chapter, from: b.verse, to: b.verse }) || [])[0];
    if (hit && ch) b.verse = hit[0];
    out.next = { ref: refText(b), text: hit ? hit[1] : "" };
    return out;
  }
  var peeked = {};
  function peek(book, ch) { var k = chapKey(book, ch); if (peeked[k] && Date.now() - peeked[k] < 60000) return; peeked[k] = Date.now(); chapterGet(book, ch); }
  function loadTranslations() {
    if (S.demo) return;
    http("GET", SUPA_URL + "/rest/v1/bible_translations?is_active=eq.true&select=id,short_name,name,language,is_default&order=is_default.desc,language", { apikey: SUPA_KEY, Authorization: "Bearer " + SUPA_KEY, Accept: "application/json" }).then(function (x) {
      var rows = x.status === 200 ? parse(x) : null; if (!Array.isArray(rows) || !rows.length) return;
      var list = rows.filter(function (t) { return t.language === "uk" || t.language === "ru"; }).slice(0, 12);
      var def = (rows.filter(function (t) { return t.is_default; })[0] || list[0] || rows[0]).id;
      store.set("bibletr", { def: def, list: list.map(function (t) { return [t.id, t.short_name || t.name, t.name || ""]; }) });
      if (S.screen === "settings") renderSettings();
    });
  }
  // KIOSK-BIBLE-TR-01: the translation from the phone, kept on this screen. The passage on the screen changes at once, when the
  // chapter in the new translation is here: until then the old text stays, never an empty page.
  var trWant = "";
  function trList() {
    var l = (store.get("bibletr") || {}).list || [], on = trLangs();
    return on.length ? l.concat(TR_MORE.filter(function (x) { return on.indexOf(x[3]) >= 0; })) : l;
  }
  var trAsked = 0;
  function trOffer() { var l = trList(); if (Date.now() - trAsked > (l.length && l[0].length > 2 ? 86400000 : 30000)) { trAsked = Date.now(); loadTranslations(); } return l; }
  function setTr(id) {
    if (id === trId() || !trList().some(function (x) { return x[0] === id; })) { trWant = ""; return; }
    trWant = id;
    var old = S.prefs.bible, set = false, word = wordNow(), fin = function (rows) {
      set = true; if (trWant !== id) return;
      trWant = "";
      // the words on the screen stay when an edition from the proxy does not answer
      if (word && rows === null && trMore(id)) { toast("«" + trMore(id)[1] + "» зараз не відповідає. Лишився «" + trName() + "»"); return; }
      S.prefs.bible = id; savePrefs(); SCR.page = 0; H.sig = ""; if (S.pick) S.pick = null;
      if (S.screen === "hall") renderHall(true); else if (S.screen === "settings") renderSettings(); else if (S.screen === "bible") renderBible(true);
      toast("Переклад: " + trName());
    };
    if (!parseRef(word)) { word = null; fin(); return; }
    S.prefs.bible = id; var r = parseRef(wordNow()); chapterGet(r.book, r.chapter, fin); if (!set) S.prefs.bible = old;
  }
  function trName() { var l = trList(), id = trId(); for (var i = 0; i < l.length; i++) if (l[i][0] === id) return l[i][1]; return id === "UBIO" ? "Огієнко" : id; }
  // verses → pages that stay readable from the back row
  function scripturePages(verses, limit) {
    var pages = [], cur = [], len = 0;
    for (var i = 0; i < verses.length; i++) {
      var v = verses[i];
      if (cur.length && len + v[1].length > (limit || 300)) { pages.push(cur); cur = []; len = 0; }
      cur.push(v); len += v[1].length;
    }
    if (cur.length) pages.push(cur);
    return pages;
  }
  var SCR = { key: "", page: 0, n: 1 };
  function scriptureHtml(ref, eyebrow) {
    var r = parseRef(ref), verses = r ? bibleGet(r) : null;
    if (!verses) return '<div class="live"><div class="eyebrow">' + esc(eyebrow || "Читаємо Писання") + '</div><div class="h1 serif" style="font-size:140px;margin-top:30px;font-weight:500">' + esc(ref || "") + '</div><div class="lead" style="margin-top:36px">Відкрийте свою Біблію</div></div>';
    var pages = scripturePages(verses), key = bibKey(r);
    if (SCR.key !== key) { SCR = { key: key, page: 0, n: pages.length }; }
    SCR.n = pages.length; SCR.page = clamp(SCR.page, 0, pages.length - 1);
    var pg = pages[SCR.page];
    var first = pg[0][0], last = pg[pg.length - 1][0];
    var label = bookLabel(r.book) + " " + r.chapter + ":" + first + (last !== first ? "–" + last : "");
    var body = pg.map(function (v) { return "<sup>" + v[0] + "</sup>" + esc(typeset([v[1]])[0]); }).join(" ");
    var pips = pages.length > 1 ? '<div class="pips">' + pages.map(function (x, k) { return '<div class="pip' + (k === SCR.page ? " on" : "") + '"></div>'; }).join("") + "</div>" : "";
    return '<div class="scr"><div class="scr-h"><span class="eyebrow">' + esc(eyebrow || "Читаємо Писання") + '</span><span class="scr-r">' + esc(label) + ' <i>' + esc(trName()) + '</i></span></div><div class="scr-t" data-fit="76" data-min="44" data-h="720" data-w="1720">' + body + "</div>" + pips + "</div>";
  }
  function scripturePage(d) { if (SCR.n < 2) return false; SCR.page = clamp(SCR.page + d, 0, SCR.n - 1); H.sig = ""; renderHall(true); return true; }
  // the sermon text: the order's scripture or sermon reference (the current one when the service is on)
  function sermonRef(f) {
    var o = f && f.order_of_service; if (!o) return null;
    var items = o.items || [], ph = phaseInfo(f, now()), cur = ph.phase === "during" ? orderCurrent(o, ph, now()) : -1;
    if (cur >= 0 && items[cur] && items[cur].reference && /scripture|reading|sermon/.test(items[cur].kind)) return items[cur].reference;
    for (var i = 0; i < items.length; i++) if (items[i].reference && items[i].kind === "sermon") return items[i].reference;
    for (var j = 0; j < items.length; j++) if (items[j].reference && /scripture|reading/.test(items[j].kind)) return items[j].reference;
    return null;
  }

  // ------------------------------------------------------------------ the church's Bible reading («Читаємо разом»)
  var RD = store.get("reading");
  function pollReading() {
    clearTimeout(timers.reading);
    if (S.demo) { RD = window.DEMO.reading ? window.DEMO.reading(dayKey(now())) : null; return; }
    if (S.phase !== "active" || !S.token) { later("reading", pollReading, 60000); return; }
    http("GET", ORIGIN + "/api/public/v1/screen-reading?date=" + dayKey(now()), { Authorization: "Screen " + S.token, Accept: "application/json" }).then(function (r) {
      var b = r.status === 200 ? parse(r) : null;
      if (b && b.ok) { RD = { at: Date.now(), reading: b.reading || null }; store.set("reading", RD); }
      later("reading", pollReading, b ? 6 * 3600000 : 20 * 60000);
    });
  }
  function readingToday() {
    var rd = RD && RD.reading; if (!rd || !rd.days) return null;
    var k = dayKey(now());
    for (var i = 0; i < rd.days.length; i++) if (rd.days[i].date === k) return { group: rd.group, plan: rd.plan, total: rd.days_total, day: rd.days[i] };
    return null;
  }
  function readingHtml(r) {
    var refs = r.day.refs || [], first = refs[0], verses = null, ref = null;
    if (first && first.book) { ref = { book: first.book, chapter: first.chapter, from: first.from || 1, to: first.from ? Math.min(first.to || first.from, first.from + 2) : 2 }; verses = bibleGet(ref); }
    var txt = verses ? verses.map(function (v) { return v[1]; }).join(" ") : "";
    if (txt.length > 260) txt = "";
    return '<div class="welcome rd"><div class="eyebrow">Читаємо разом · день ' + r.day.day + " із " + r.total + '</div><div class="rd-refs serif">' + refs.slice(0, 3).map(function (x) { return esc(x.label); }).join("<br>") + "</div>" +
      (txt ? '<div class="rule"></div><div class="verse-t" data-fit="80" data-min="40" data-h="420">«' + esc(txt) + '»</div><div class="verse-r">' + esc(bookLabel(ref.book) + " " + ref.chapter + ":" + verses[0][0] + (verses.length > 1 ? "–" + verses[verses.length - 1][0] : "")) + "</div>" : '<div class="lead" style="margin-top:30px">' + esc(r.day.title || r.group || r.plan) + "</div>") + "</div>";
  }

  // ------------------------------------------------------------------ guest welcome card
  function guestHtml(f) {
    var slug = f.congregation.slug; if (!slug) return "";
    var a = ORIGIN + "/visit/" + encodeURIComponent(slug), b = ORIGIN + "/c/" + encodeURIComponent(slug) + "/bible-study";
    return '<div class="guest"><div class="tx"><div class="eyebrow">Вперше в нас?</div><div class="h1">Раді, що ви тут!</div><div class="lead" style="margin-top:26px">Скануйте камерою телефону. Це займе хвилину.</div></div>' +
      '<div class="gq"><div class="qr">' + qrSvg(a, 250) + '</div><b>Залишити контакт</b><span>Ми зателефонуємо чи напишемо</span></div>' +
      '<div class="gq"><div class="qr">' + qrSvg(b, 250) + '</div><b>Вивчати Біблію</b><span>Особисто або онлайн</span></div></div>';
  }

  // ------------------------------------------------------------------ calm moments (Спомин, пожертва)
  var SUPPER_REFS = ["Матвія 26:26–29", "Луки 22:19–20", "1 Коринтян 11:23–26"];
  function supperRefs(f) {
    var o = f && f.order_of_service, own = null;
    if (o) (o.items || []).forEach(function (it) { if (!own && /communion|lords_supper/.test(it.kind) && it.reference) own = it.reference; });
    var out = own ? [own] : [];
    SUPPER_REFS.forEach(function (r) { if (out.length < 3 && (!own || bookNorm(r) !== bookNorm(own))) out.push(r); });
    return out;
  }
  function calmVerse(ref) { var r = parseRef(ref), v = r ? bibleGet(r) : null; if (!v) return ""; var t = v.map(function (x) { return x[1]; }).join(" "); return t.length <= 240 ? t : ""; }
  function supperHtml(f) {
    var refs = supperRefs(f), v = calmVerse("1 Коринтян 11:24");
    return '<div class="live cov"><div class="halo"></div><div class="eyebrow">Спомин</div><div class="h1 serif" style="font-size:124px;font-weight:500;margin-top:22px">Вечеря Господня</div>' +
      (v ? '<div class="cv serif">«' + esc(v) + '»<span>1 Коринтян 11:24</span></div>' : "") +
      '<div class="refs">' + refs.map(function (r) { return "<span>" + esc(r) + "</span>"; }).join("") + "</div></div>";
  }
  function offeringHtml(f) {
    var v = calmVerse("2 Коринтян 9:7"), url = giveUrl(f);
    return '<div class="live cov calmgive"><div class="halo"></div><div class="eyebrow">Пожертва</div><div class="h1 serif" style="font-size:112px;font-weight:500;margin-top:22px">З вдячністю Богові</div>' +
      (v ? '<div class="cv serif">«' + esc(v) + '»<span>2 Коринтян 9:7</span></div>' : "") +
      (url ? '<div class="mini-qr"><div class="qr">' + qrSvg(url, 340) + "</div><span>Пожертва онлайн · наведіть камеру</span></div>" : "") + "</div>";
  }
  // during the service, the hall follows the order: a calm screen while the church remembers the Lord or gives
  function calmMoment(f, ph, t) {
    if (S.prefs.calm === false || ph.phase !== "during" || !f.order_of_service) return null;
    var o = f.order_of_service, i = orderCurrent(o, ph, t), it = i >= 0 ? o.items[i] : null;
    if (!it) return null;
    if (/communion|lords_supper/.test(it.kind)) return "supper";
    if (/offering|giving/.test(it.kind)) return "offering";
    return null;
  }

  // ------------------------------------------------------------------ auto night mode between services
  function occurrences(f, t) {
    var out = [], nw = f.next_week || { services: [], events: [] }, today = wdIdx(t), m = minOfDay(t);
    (nw.services || []).forEach(function (s) {
      var st = toMin(s.start_time); if (st == null) return;
      var en = toMin(s.end_time); if (en == null || en <= st) en = st + 120;
      for (var d = -1; d <= 1; d++) {
        if ((today + d + 7) % 7 !== s.weekday) continue;
        out.push([t + (d * 1440 + st - m) * 60000, t + (d * 1440 + en - m) * 60000]);
      }
    });
    (f.events || []).concat(nw.events || []).forEach(function (e) { var a = Date.parse(e.starts_at); if (!isFinite(a)) return; var b = Date.parse(e.ends_at); out.push([a, isFinite(b) && b > a ? b : a + 2 * 3600000]); });
    var o = f.order_of_service; if (o) { var ph = phaseInfo(f, t); if (ph.start) out.push([ph.start, ph.end]); }
    return out;
  }
  function autoAsleep(f, t) {
    if (Q.sleep === "1") return true;
    if (S.demo && Q.demosleep !== "1") return false; // demosleep=1: the soak check runs real day/night sleep
    if (S.prefs.autosleep === false || !f || S.screen !== "hall" || S.cover || S.live || inUse()) return false;
    if (phaseInfo(f, t).phase !== "weekday") return false;
    var occ = occurrences(f, t);
    for (var i = 0; i < occ.length; i++) if (t >= occ[i][0] - 60 * 60000 && t <= occ[i][1] + 60 * 60000) return false;
    return true;
  }
  // KIOSK-AWAKE-01: anyone using the screen (a key, the phone remote) keeps it on for an hour after the last touch, and an
  // open phone remote keeps it on while it is open. It was 15 min, and a key even cut short the hour given at opening, so
  // on a weekday evening the screen went black under a person's hands.
  var AWAKE_MS = 60 * 60000;
  function inUse() { return !!(S.wakeUntil && Date.now() < S.wakeUntil) || !!(S.phoneAt && Date.now() - S.phoneAt < 5 * 60000) || !!(S.lastKey && Date.now() - S.lastKey < AWAKE_MS); }
  function wake() { S.wakeUntil = Date.now() + AWAKE_MS; if (document.body.classList.contains("dim")) { renderCover(); renderHall(true); } }
  function setDim(on) { if (S.dimOn === on) return; var was = S.dimOn; S.dimOn = on; document.body.classList.toggle("dim", on);
    // waking: the hall was display:none, build the current slide again so its text is fitted to the real box
    if (was && !on) setTimeout(function () { if (!S.dimOn && S.screen === "hall" && S.feed) renderHall(true); }, 0); try { if (NATIVE && NATIVE.setDim) NATIVE.setDim(on); } catch (e) { /* old app */ } }

  // ------------------------------------------------------------------ screens in step: the deck follows the wall clock
  // Every screen of a church gets the same feed, so with the same tiles they build the same deck; placing it on
  // the wall clock puts hall, foyer and children's room on the same slide at the same moment.
  function syncedIdx(deck, t) {
    var total = 0; for (var i = 0; i < deck.length; i++) total += deck[i].ms;
    if (!total) return { idx: 0, until: t };
    var pos = t % total, acc = 0;
    for (var j = 0; j < deck.length; j++) { acc += deck[j].ms; if (pos < acc) return { idx: j, until: t + (acc - pos) }; }
    return { idx: 0, until: t + deck[0].ms };
  }
  var ROLES = [["hall", "Зал"], ["foyer", "Фойє"], ["kids", "Дитяча кімната"]];
  function role() { return S.prefs.role || "hall"; }
  var LAYOUTS = [["full", "Усе разом"], ["lyrics", "Лише пісні й Писання"], ["ann", "Пісні й оголошення"], ["foyer", "Фойє: гості й події"]];
  function layout() { var l = S.prefs.layout; return l === "lyrics" || l === "ann" || l === "foyer" ? l : "full"; }
  function layoutName() { for (var i = 0; i < LAYOUTS.length; i++) if (LAYOUTS[i][0] === layout()) return LAYOUTS[i][1]; return LAYOUTS[0][1]; }
  function roleName() { for (var i = 0; i < ROLES.length; i++) if (ROLES[i][0] === role()) return ROLES[i][1]; return "Зал"; }

  // ------------------------------------------------------------------ phone remote and song leader view
  // The Android app serves remote.html on the church Wi-Fi (PIN in the QR). The page reads __kioskState and sends
  // commands to __kioskRemote; the same page with ?view=leader is the song leader's screen.
  var NOTE_UK = { C: "до", D: "ре", E: "мі", F: "фа", G: "соль", A: "ля", B: "сі", H: "сі" };
  function keyInfo(k) {
    var m = /^\s*([A-H])([#b♯♭]?)\s*(m|min|moll)?/i.exec(k || ""); if (!m) return null;
    var L = m[1].toUpperCase(), acc = m[2] === "#" || m[2] === "♯" ? "♯" : m[2] === "b" || m[2] === "♭" ? "♭" : "";
    return { key: L + acc + (m[3] ? "m" : ""), note: NOTE_UK[L] + (acc === "♯" ? "-дієз" : acc === "♭" ? "-бемоль" : "") + (m[3] ? " мінор" : " мажор"), tonic: L === "H" ? "B" : L, acc: acc };
  }
  function songKey(id) {
    var set = todaySet(); if (set) for (var i = 0; i < set.items.length; i++) if (set.items[i].song_id === id && set.items[i].key) return set.items[i].key;
    var s = S.songs.all[id]; return s && s.key || null;
  }
  function stanzaOut(s) { return s ? { label: s.label || null, chorus: !!s.chorus, lines: s.lines.slice(0, 12) } : null; }
  // what the hall sees, in two or three words, under the live picture on the phone
  function nowTitle() {
    if (S.dimOn) return "Екран спить";
    if (S.screen !== "hall") return SCREENS[S.screen] || "";
    if (S.cover) { var cv = covers().filter(function (x) { return x[0] === S.cover; })[0]; return cv ? cv[1] : ""; }
    return "Автопілот залу";
  }
  function kioskState() {
    var f = S.feed, out = { church: churchName(), screen: S.screen, role: role(), cover: S.cover || "auto", covers: covers(), time: hhmm(now()), alert: AL.on ? shortPlace(AL.place) : null, song: null, live: null, scripture: null, controlled: false };
    if (S.screen === "song" && S.songs.all[SONG.id]) {
      var song = S.songs.all[SONG.id], st = stanzasOfSong(song, SONG.plan), meta = findSong(SONG.id) || {}, ki = keyInfo(songKey(SONG.id));
      out.song = { id: SONG.id, no: meta.number != null ? meta.number : null, title: song.title, i: SONG.i, n: st.length, cur: stanzaOut(st[SONG.i]), next: stanzaOut(st[SONG.i + 1]), key: ki };
    } else if (S.live && S.live.kind === "song" && S.live.mode === "live" && !(svLed() && !svHere())) {
      var lst = sungFromSections(sections(wordsOnly(S.live.lyrics || "")), S.live.verse_plan), li = clamp(S.live.sub_index || 0, 0, Math.max(0, lst.length - 1));
      out.song = { id: null, no: null, title: S.live.title, i: li, n: lst.length, cur: stanzaOut(lst[li]), next: stanzaOut(lst[li + 1]), key: null }; out.controlled = true;
    }
    if (S.live) out.live = { kind: S.live.kind, title: S.live.title || S.live.reference || "" };
    var sref = S.screen === "hall" && S.cover !== "ann" ? wordNow() : null;
    if (sref) {
      out.scripture = { ref: sref, page: SCR.page, pages: SCR.n };
      var sr = parseRef(sref);
      if (sr) {
        var nb = function (d) { var b = verseBeside(sr, d); if (!b) return null; if (!b.verse) b.verse = chapterMax(b.book, b.chapter); return refText(b); };
        out.scripture.book = sr.book; out.scripture.chapter = sr.chapter; out.scripture.from = sr.from; out.scripture.to = sr.to;
        out.scripture.prev = nb(-1); out.scripture.next = nb(1);
        var wp = wordPreview(sr); out.scripture.cur = wp.cur; out.scripture.nx = wp.next;
      }
    }
    out.tr = trName(); out.trid = trWant || trId(); out.trs = trOffer(); var mb = myBook(); if (mb) out.book = { id: mb.id, title: mb.title }; out.title = nowTitle();
    if (S.pick && Date.now() - S.pick.at < 300000) out.pick = S.pick;
    if (S.sendBooks) { S.sendBooks = false; out.books = BK.books; }
    out.sermon = churchRef(sermonRef(f));
    out.subs = 1; // this screen can show subtitles (never their text)
    out.sings = 1; // this screen can say which song begins with given words
    if (subHush()) out.hush = 1; // and the phone must not send any now
    if (micCan()) out.mics = 1; // this screen has «Слухати»: a phone with a microphone may tell about itself
    if (MIC.ask && Date.now() - MIC.ask < 120000) out.mic = { ask: MIC.ask, on: MIC.want ? 1 : 0, to: MIC.to };
    var an = annAll(f); if (S.screen === "hall" && S.cover === "ann") out.ann = { i: annAt(f).i, rotate: annAuto(), list: an.map(function (x) { return String(x.title).slice(0, 90); }) };
    var hold = S.screen === "song" ? null : S.returnSong || (S.held && Date.now() - S.held.at < 3 * 3600000 ? S.held : null), col = S.screen === "song" ? SONG.col : hold && hold.col;
    if (hold) { var hm = findSong(hold.id) || {}, hso = S.songs.all[hold.id] || {}; out.hold = { no: hm.number != null ? hm.number : null, title: hso.title || hm.title || "Пісня", i: hold.i, n: hold.n || 1 }; }
    if (col) out.col = { id: col.id, title: col.title, pos: col.pos, n: col.ids.length, song: col.ids[col.pos], set: isSet(col.id) };
    out.svc = svState();
    if (S.sendSv) { S.sendSv = false; var sl = svNow(); if (sl) out.service = { title: sl.title || "Служіння", items: sl.items.map(function (x) { var l = svLabel(x), k = SV_KIND[x.kind] || ""; return [x.id, null, l, k === l ? "" : k]; }) }; }
    if (S.sendLists) {
      S.sendLists = false; loadSongsCache(); var td = todaySet();
      out.lists = (td ? [["today", td.title || "Збірка", td.items.length, 1]] : []).concat(otherSets().map(function (x) { return ["set:" + x.id, x.title || "Збірка", x.items.length, 1]; }), books().map(function (b) { return [b.id, b.title, b.songs.length, 0]; }));
    }
    if (S.sendList) { var lb = S.sendList; S.sendList = null; loadSongsCache(); out.list = { id: lb, title: colTitle(lb), songs: colRows(lb).map(function (x) { return [x.id, x.number != null ? x.number : null, x.title, x.tag || ""]; }) }; }
    out.recent = recentSongs().slice(0, 6).map(function (x) { return [x.id, x.number != null ? x.number : null, x.title]; }); out.refs = (store.get("refs") || []).slice(0, 6);
    var set = todaySet(); out.set = set ? currentListFor("today").slice(0, 12) : [];
    if (S.found && Date.now() - S.found.at < 120000) out.found = S.found;
    if ($("main").querySelector(".yt-f")) out.video = { sound: !!S.ytSound };
    if ($("main").querySelector(".pres")) out.pres = { full: !!S.prefs.presFull };
    return out;
  }
  // Songs that may begin with words a phone heard sung: those sharing at least two of them (by their first four letters)
  // with the title or the first words. The phone, which knows how mistakes sound, picks among these.
  // Each song's beginning is prepared once: during a sermon the phone asks after every phrase, and old TVs are slow.
  var HEADS = {};
  function stems(s) { return songNorm(s).split(" ").filter(function (w) { return w.length >= 3; }).map(function (w) { return w.slice(0, 4); }); }
  function songHead(m) {
    var so = S.songs.all[m.id], c = HEADS[m.id], open = "";
    if (c && c.so === so && c.ti === m.title) return c;
    if (so && so.lyrics_allowed) { var sec = so.sections || []; for (var i = 0; i < sec.length && open.length < 160; i++) open += (sec[i].lines || []).join(" ") + " "; }
    open = open.replace(/\s+/g, " ").trim().slice(0, 160);
    return (HEADS[m.id] = { so: so, ti: m.title, open: open, w: stems(open).slice(0, 10).concat(stems(m.title)) });
  }
  function findSung(q) {
    loadSongsCache();
    var heard = stems(q).slice(0, 30).filter(function (w, k, l) { return l.indexOf(w) === k; }), seen = {}, out = [], bk = books();
    if (heard.length < 2) return [];
    for (var b = 0; b < bk.length; b++) for (var j = 0; j < bk[b].songs.length; j++) {
      var m = bk[b].songs[j]; if (seen[m.id]) continue; seen[m.id] = 1;
      var hd = songHead(m), n = 0; for (var k = 0; k < heard.length; k++) if (hd.w.indexOf(heard[k]) >= 0) n++;
      if (n >= 2) out.push({ id: m.id, no: m.number, title: m.title, open: hd.open, n: n });
    }
    out.sort(function (a, b) { return b.n - a.n || (a.no || 9999) - (b.no || 9999); });
    return out.slice(0, 20).map(function (x) { delete x.n; return x; });
  }
  // the phone remote finds a song by any words of its title or lyrics (offline, in the songs this screen keeps)
  // search folds look-alike letters, so a title is found from a Russian keyboard or a hurried spelling too
  // (ґ/г, ї/і/и/ы, є/е/э/ё; ъ and apostrophes dropped): «пятий», «пʼятий» and «п'ятий» all match
  var FOLD = { "ґ": "г", "ї": "и", "і": "и", "ы": "и", "є": "е", "э": "е", "ё": "е", "ъ": "" };
  function normWords(x) { return String(x || "").toLowerCase().replace(/[’ʼ'`]/g, "").replace(/[^a-zа-яєіїґёыэъ0-9]+/g, " ").trim(); }
  // a Latin i typed inside a Cyrillic word (a common slip on phone keyboards) counts as і
  function songNorm(x) { return normWords(String(x || "").replace(/([а-яєіїґА-ЯЄІЇҐ])[iI]/g, "$1і").replace(/[iI]([а-яєіїґА-ЯЄІЇҐ])/g, "і$1")).replace(/[ґїіыэєёъ]/g, function (c) { return FOLD[c]; }); }
  // `pref`: the songbook this phone has chosen; the same number or words found there come first
  function findSongs(q, pref) {
    loadSongsCache();
    var nq = songNorm(q);
    if (/^\d{1,4}$/.test(nq)) {
      var byNo = [], bk0 = books();
      for (var b0 = 0; b0 < bk0.length; b0++) for (var j0 = 0; j0 < bk0[b0].songs.length; j0++) { var s0 = bk0[b0].songs[j0]; if (String(s0.number || "").indexOf(nq) === 0) byNo.push({ id: s0.id, no: s0.number, title: s0.title, line: firstLine(s0.id), book: bk0[b0].title, o: bk0[b0].id === pref ? 0 : 1 }); }
      byNo.sort(function (a, b) { return String(a.no).length - String(b.no).length || a.no - b.no || a.o - b.o; });
      return byNo.slice(0, 8).map(function (x) { delete x.o; return x; });
    }
    if (nq.length < 2) return [];
    var words = nq.split(" "), seen = {}, out = [], bk = books().slice().sort(function (a, b) { return (a.id === pref ? 0 : 1) - (b.id === pref ? 0 : 1); });
    for (var b = 0; b < bk.length; b++) for (var j = 0; j < bk[b].songs.length; j++) {
      var m = bk[b].songs[j]; if (seen[m.id]) continue;
      var sb = songBlob(m), t = sb.t, body = sb.b;
      var all = t + " " + body, ok = true; for (var w = 0; w < words.length; w++) if (all.indexOf(words[w]) < 0) { ok = false; break; }
      if (!ok) continue;
      seen[m.id] = 1;
      var score = (t.indexOf(nq) === 0 ? 0 : t.indexOf(nq) >= 0 ? 1 : body.indexOf(nq) >= 0 ? 2 : 3);
      out.push({ id: m.id, no: m.number, title: m.title, line: firstLine(m.id), book: bk[b].title, s: score });
    }
    out.sort(function (a, b) { return a.s - b.s || (a.no || 9999) - (b.no || 9999); });
    return out.slice(0, 10).map(function (x) { delete x.s; return x; });
  }
  // search text per song, built once and rebuilt only when the song or its title changes (fast typing on slow TVs)
  var BLOB = {};
  function songBlob(m) {
    var so = S.songs.all[m.id], c = BLOB[m.id];
    if (c && c.so === so && c.ti === m.title) return c;
    c = { so: so, ti: m.title, t: songNorm(m.title), b: so && so.lyrics_allowed && so.sections ? songNorm(so.sections.map(function (x) { return (x.lines || []).join(" ") || x.text || ""; }).join(" ")) : "" };
    BLOB[m.id] = c; return c;
  }
  function currentListFor(sel) { var keep = S.songs.book; S.songs.book = sel; var l = currentList(); S.songs.book = keep; return l.map(function (x) { return { id: x.id, no: x.number, title: x.title, key: x.tag || "" }; }); }
  // what the phone offers again in one tap: passages somebody chose (not every step), songs that were opened
  function pickWord(l) { keepRef(l); showWord(l); }
  function keepRef(l) { var a = (store.get("refs") || []).filter(function (x) { return x !== l; }); a.unshift(l); store.set("refs", a.slice(0, 8)); }
  function recentSongs() { return (store.get("recent") || []).map(function (id) { var m = findSong(id); return m ? { id: id, number: m.number, title: m.title, tag: "" } : null; }).filter(Boolean); }
  // KIOSK-SUBS-01: live subtitles, the words a phone remote hears. Only in the strip under the page, so they never lie
  // over a verse or an alert card; not on songs or while a menu is open. Kept nowhere and left out of kioskState.
  // Never during prayer or silence, or while the page is dark: people pray aloud about others.
  // Church UA leads the service and calls the item on now only «other», or a poll drawn over it. Words show only when it says which one (item_kind, or the service
  // list read after that item began) and it is one where nobody prays aloud; «Інше», the Supper and a lost connection count as a prayer.
  function subHush() {
    var f = S.feed, l = S.live, v = svLed(), it = v && v.items[v.place.index];
    if (l && (l.item_kind || (l.kind !== "song" && l.kind !== "scripture"))) { var k = l.item_kind || (it && SV.got > (S.liveCh || 0) ? it.kind : ""); if (!/^(sermon|announcement|presentation)$/.test(k)) return true; }
    if (!S.demo && (S.liveLost || (l && Date.now() - S.liveAt > 20000))) return true;
    return !!(S.cover === "prayer" || S.cover === "dark" || S.dimOn || (f && f.screen && f.screen.black) || (l && (l.kind === "silence" || l.mode === "blackout" || l.mode === "logo")) || (it && it.kind === "prayer"));
  }
  var subText = "", subT = 0, subTick = 0;
  function subtitle(t) {
    subText = String(t || "").slice(-240).replace(/\s+/g, " ").replace(/^ | $/g, "");
    clearTimeout(subT); clearInterval(subTick);
    // a quiet or lost phone: the words leave by themselves
    if (subText) { subT = setTimeout(function () { subtitle(""); }, 7000); subTick = setInterval(subDraw, 500); }
    subDraw();
  }
  function subDraw() {
    var el = $("sub"); if (!el) return;
    if (subText && subHush()) subText = ""; // forgotten, so they do not come back after the prayer
    var on = !!subText && S.screen === "hall" && !S.menu && !S.dock && !S.quick && $("alert").hidden && !(S.live && S.live.kind === "song" && S.live.mode === "live");
    if (el.hidden === on) el.hidden = !on;
    if (document.body.classList.contains("subbed") !== on) document.body.classList.toggle("subbed", on);
    if (!on) { el.removeAttribute("data-t"); return; }
    if (el.getAttribute("data-t") === subText) return;
    el.setAttribute("data-t", subText);
    // the newest words: earlier ones drop off the front until the rest fits the strip
    var words = subText.split(" "), box = el.firstChild || el.appendChild(document.createElement("span"));
    box.textContent = subText;
    while (words.length > 1 && box.offsetHeight > el.clientHeight) { words.shift(); box.textContent = words.join(" "); }
  }
  function remoteCmd(c) {
    if (!isObj(c)) return;
    if (c.cmd === "mic") { micHello(c); return; } // told every 20 s: it must not keep the screen awake
    if (c.cmd === "sung") return; // a phone asks which song begins with words it hears: answered below, nothing changes on the screen
    wake();
    if (c.cmd === "sub") { subtitle(c.t); return; }
    if (c.cmd === "next" || c.cmd === "prev") {
      var d = c.cmd === "next" ? 1 : -1;
      if (S.screen === "song") songStep(d);
      else if (S.screen === "hall" && S.cover === "ann") annStep(d);
      else if (svHere()) svStep(d);
      else if (S.screen === "hall" && wordNow()) scriptureStep(d);
      else if (S.screen === "hall") nextSlide(d);
    } else if (c.cmd === "stanza" && svHere()) { var sv = svLed(); svSend({ type: "item", id: sv.items[sv.place.index].id, sub: +c.i || 0 }); }
    else if (c.cmd === "stanza" && S.screen === "song") { SONG.i = clamp(+c.i || 0, 0, Math.max(0, (SONG.n || 1) - 1)); renderSong(); }
    else if (c.cmd === "sound") ytSound(!S.ytSound);
    else if (c.cmd === "presfull") { S.prefs.presFull = !S.prefs.presFull; savePrefs(); if (S.screen === "hall") renderHall(true); toast(S.prefs.presFull ? "Слайди на весь екран" : "Слайди із заголовком"); }
    else if (c.cmd === "find") { S.found = { q: String(c.q || "").slice(0, 40), at: Date.now(), list: findSongs(String(c.q || ""), c.b) }; }
    else if (c.cmd === "song") {
      loadSongsCache();
      var hit = null, no = String(c.no || "").trim();
      if (c.id) hit = { id: String(c.id) };
      else { hit = c.b ? colRows(String(c.b)).filter(function (x) { return String(x.number) === no; })[0] : null; if (!hit) { S.quick = { typed: no }; hit = quickMatch(); S.quick = null; } }
      if (hit) { closeMenu(true); SB.list = currentList(); openSong(hit.id, c.plan || null); } else toast("Пісні № " + no + " немає у збірнику");
    } else if (c.cmd === "cover") { if (S.screen !== "hall" && S.screen !== "song") go("hall"); setCoverTo(String(c.c || "auto")); }
    else if (c.cmd === "annrotate") annRotate(!!c.on);
    else if (c.cmd === "ann") { if (S.cover !== "ann" || S.screen !== "hall") { if (S.screen !== "hall" && S.screen !== "song") go("hall"); setCoverTo("ann", true); } annGo(Math.max(0, Math.round(+c.i || 0))); }
    else if (c.cmd === "verse") verseStep(+c.d < 0 ? -1 : 1);
    else if (c.cmd === "books") S.sendBooks = true;
    else if (c.cmd === "chapter") pickChapter(String(c.book || ""), Math.round(+c.chapter || 0));
    else if (c.cmd === "scripture") {
      var r = parseRef(c.ref);
      if (!r) { toast("Не впізнали посилання: " + String(c.ref || "").slice(0, 40)); return; }
      pickWord(r.label);
    } else if (c.cmd === "size") { if (S.screen === "song") { SONG.size = clamp(SONG.size + (+c.d || 0), -3, 4); S.prefs.songSize = SONG.size; savePrefs(); renderSong(); } else textSize(+c.d || 0); }
    else if (c.cmd === "service") { S.sendSv = true; svLoad(3000); }
    else if (c.cmd === "svitem") svItem(c.id);
    // back to the service: whatever this screen put over it goes away, Church UA's «Чорний» or logo too
    else if (c.cmd === "svback") { S.returnSong = null; S.held = null; closeMenu(true); if (S.screen !== "hall") go("hall"); if (S.cover) setCoverTo("auto", true); var sb = svLed(); if (sb && sb.mode !== "live") svSend({ type: "mode", mode: "live" }); }
    else if (c.cmd === "lists") { S.sendLists = true; if (c.b) S.sendList = String(c.b); }
    else if (c.cmd === "tr") setTr(String(c.id || ""));
    else if (c.cmd === "list") { S.sendList = String(c.b || ""); if (c.keep) setMyBook(S.sendList); }
    else if (c.cmd === "play") {
      loadSongsCache(); var pc = colOf(String(c.b || ""), String(c.id || ""), +c.pos);
      if (pc) { closeMenu(true); S.cover = null; openSong(pc.ids[pc.pos], null, pc); } else toast("Цієї пісні вже немає у збірнику");
    }
    else if (c.cmd === "resume") { var hs = S.screen !== "song" && (S.returnSong || S.held); if (hs) { S.returnSong = hs; closeMenu(true); backToSong(); S.held = null; } }
    // «До залу» leaves the song, but the phone can still go back to its place
    else if (c.cmd === "hall") { var hd = S.screen === "song" ? songCopy(SONG) : S.returnSong || S.held; S.returnSong = null; closeMenu(true); go("hall"); setCoverTo("auto"); if (hd) { hd.at = Date.now(); S.held = hd; } }
    else if (c.cmd === "black") { if (S.screen !== "hall") go("hall"); setCoverTo(S.cover === "dark" ? "auto" : "dark"); }
  }
  // `phone`: asked by a phone remote (not by the song leader's second display, which asks all day)
  window.__kioskState = function (phone) { if (phone) { S.phoneAt = Date.now(); svLoad(20000); if (S.dimOn) { renderCover(); renderHall(true); } } try { return JSON.stringify(kioskState()); } catch (e) { return "{}"; } };
  window.__kioskRemote = function (json) {
    var c = null; try { c = typeof json === "string" ? JSON.parse(json) : json; remoteCmd(c); } catch (e) { /* ignore a bad command */ }
    // subtitles come about once a second while someone speaks, a microphone tells about itself every 20 s: no screen state goes back for each
    if (isObj(c) && c.cmd === "sung") { try { return JSON.stringify({ sung: findSung(String(c.q || "").slice(0, 200)) }); } catch (e) { return "{}"; } }
    return isObj(c) && (c.cmd === "sub" || c.cmd === "mic") ? "{}" : window.__kioskState();
  };
  function remoteInfo() { try { return NATIVE && NATIVE.remoteInfo ? JSON.parse(NATIVE.remoteInfo()) : (S.demo || Q.remote ? { on: true, url: "http://192.168.1.24:8765/?k=481937", pin: "481937", host: "192.168.1.24:8765" } : null); } catch (e) { return null; } }
  // KIOSK-REMOTE-WEB-01: a screen that is only a web page meets the phone in a room of Church UA's live channel (relay.js)
  var RL = null;
  var WEB_REMOTE = !NATIVE && !Q.remote && !!window.KioskRelay;
  function relayOn() { return WEB_REMOTE && (MSX || !S.demo); }
  function relayKey(make) {
    var r = store.get("relay"); if (r && r.k) return r.k;
    if (!make) return null;
    var k = window.KioskRelay.newKey(); if (k) store.set("relay", { k: k, at: Date.now() }); return k;
  }
  function relayUrl(k) { return ORIGIN + "/ekran/remote.html#r=" + k; }
  function relayStart(make) {
    if (!relayOn() || S.phase !== "active" || RL) return;
    var r = store.get("relay"); if (!make && (!r || !r.k || Date.now() - (r.at || 0) > 14 * 86400000)) return; // nobody uses it here: no open line
    var k = relayKey(make); if (!k) return;
    RL = phoneRoom(k, {
      onstate: function () { if (S.screen === "remote") renderRemote(); },
      onuse: function (t) { var u = store.get("relay"); if (u && t - u.at > 3600000) { u.at = t; store.set("relay", u); } } });
  }
  // one room where phones meet this TV: the QR code has one, every session opened from Church UA has its own
  function phoneRoom(key, o) {
    var seen = {}, used = 0, look = 0, last = "", dead = false, rl;
    // while a phone is looking, what changes on the TV reaches it by itself, without the phone asking every second
    function watch() {
      look = 0; if (dead || Date.now() - used > 20000) { last = ""; return; }
      look = setTimeout(watch, 600);
      var j = window.__kioskState(0); if (j === last) return; var first = !last; last = j; if (!first) rl.send({ f: "*", id: Date.now() }, JSON.parse(j));
    }
    rl = new window.KioskRelay({ url: SUPA_URL, apikey: SUPA_KEY, key: key, side: "tv", onstate: o.onstate,
      onmsg: function (m, v) {
        if (dead || S.phase !== "active" || !v || !m.f) return;
        // a repeated delivery must not turn two verses
        if (v.c && m.id <= (seen[m.f] || 0)) return; if (v.c) seen[m.f] = m.id;
        used = Date.now(); if (o.onuse) o.onuse(used);
        var a = JSON.parse(v.c ? window.__kioskRemote(v.c) : window.__kioskState(v.view === "leader" ? 0 : 1)); if (o.left) a.left = o.left();
        rl.send({ f: m.f, id: m.id }, a); if (!look) watch();
        // only the asker got this answer: the others get the next look at the TV even if it equals the one before
        if (v.c && v.c.cmd !== "sub" && v.c.cmd !== "mic") last = "?";
      } });
    return {
      up: function () { return rl.up(); },
      // from this moment no command counts; the phones hear that it is over before the line closes
      stop: function (say) { if (dead) return; dead = true; clearTimeout(look); if (say) { rl.send({ f: "*", id: Date.now() }, { ended: true }); setTimeout(rl.stop, 600); } else rl.stop(); }
    };
  }
  function relayStop() { if (RL) RL.stop(); RL = null; }
  // KIOSK-REMOTE-SESSION-01: the phone remote opened from Church UA, without the QR code. Church UA decides who may (admins and approved
  // members who manage the screens) and names the sessions in every feed answer; a session that is not named any more, whose time is up, or
  // that nobody could confirm for 5 minutes, is closed here. «Новий код» on the TV closes them too, for good.
  var SES = {}, SES_MAX = 5, SES_BLIND = 5 * 60000, sesAt = 0;
  function sessionsOpen() { return Q.ses && S.demo ? 2 : Object.keys(SES).length; }
  function sessionEnd(id, say) { var x = SES[id]; if (!x) return; delete SES[id]; x.room.stop(say); if (S.screen === "remote") renderRemote(); }
  function sessionsStop(say) { for (var id in SES) sessionEnd(id, say); }
  function sessionsSync(list) {
    sesAt = Date.now(); if (store.get("rsreset")) { sessionsReset(list); list = []; } // Church UA has not heard of «Новий код» yet
    var want = {}, off = store.get("rsoff") || {};
    if (window.KioskRelay && window.WebSocket) (Array.isArray(list) ? list : []).slice(0, SES_MAX).forEach(function (x) {
      if (!isObj(x) || typeof x.id !== "string" || !/^[0-9a-f]{32}$/.test(x.key) || !(x.left_s > 0) || off[x.id]) return;
      want[x.id] = 1; var end = Date.now() + Math.min(x.left_s, 4 * 3600) * 1000, s = SES[x.id];
      if (s && s.key !== x.key) { sessionEnd(x.id, true); s = null; }
      if (s) { s.end = end; return; }
      s = SES[x.id] = { key: x.key, end: end };
      s.room = phoneRoom(x.key, { left: function () { return Math.max(0, Math.round((s.end - Date.now()) / 1000)); } });
      if (S.screen === "remote") renderRemote();
    });
    for (var id in SES) if (!want[id]) sessionEnd(id, true);
  }
  function sessionsTick() { var t = Date.now(), blind = t - sesAt > SES_BLIND; for (var id in SES) if (blind || t >= SES[id].end || S.phase !== "active") sessionEnd(id, true); }
  setInterval(sessionsTick, 5000);
  // «Новий код» / «Новий PIN»: what was open stays closed even while Church UA still names it
  function sessionsForget() {
    var off = store.get("rsoff") || {}, t = Date.now(), k; for (k in off) if (t - off[k] > 86400000) delete off[k];
    for (k in SES) off[k] = t; store.set("rsoff", off); store.set("rsreset", t); sessionsStop(true); sessionsReset();
  }
  // Church UA ends them too. Until it has answered, no session is opened: a press without internet counts at once and is told at the next answer
  function sessionsReset(list) {
    var t = store.get("rsreset"), off = store.get("rsoff") || {};
    (Array.isArray(list) ? list : []).forEach(function (x) { if (isObj(x) && typeof x.id === "string") off[x.id] = Date.now(); }); store.set("rsoff", off);
    rpc("screen_remote_reset").then(function (r) { if (r && (r.ok || r.status === 404) && store.get("rsreset") === t) { store.set("rsreset", null); later("feed", pollFeed, 300); } }); // 404: no such remotes there
  }
  function sessionRow() { var n = sessionsOpen(); return n ? '<div class="kv"><span>Відкрито з Church UA</span><b>' + n + " " + plural(n, "пульт", "пульти", "пультів") + "</b></div>" : ""; }

  // KIOSK-SIGNAL-01: Church UA rings when something for this screen changed; the ring carries nothing, the screen then asks with its own token.
  // The usual questions go on as before, so a lost ring only costs the usual wait.
  var SIG = null, SIGT = 0, sigAt = 0;
  function signalStart(room) {
    room = typeof room === "string" && /^[0-9a-f]{32}$/.test(room) ? room : null;
    if (SIG && SIG.room === room) return;
    if (SIG) { SIG.rl.stop(); SIG = null; }
    if (!room || !window.KioskRelay || !window.WebSocket) return;
    var was = false;
    SIG = { room: room, rl: new window.KioskRelay({ url: SUPA_URL, apikey: SUPA_KEY, key: room, side: "tv", onring: ring, onmsg: function () {},
      onstate: function (up) { if (up && was) ring(); if (up) was = true; } }) }; // the line was down: a ring may have been missed
  }
  function signalStop() { if (SIG) SIG.rl.stop(); SIG = null; clearTimeout(SIGT); SIGT = 0; }
  // many rings in a row are one question; two screens never ask in the same instant
  function ring() {
    if (SIGT) return;
    SIGT = setTimeout(function () { SIGT = 0; sigAt = Date.now(); if (S.phase === "active") { pollFeed(); pollLive(); } }, Math.max(150, 2000 - (Date.now() - sigAt)) + Math.random() * 250);
  }
  // KIOSK-LISTEN-01 (owner, 31 Dec 2026): «Слухати» in the ▼ menu. The TV has no microphone of its own: a phone with the remote open listens
  // (voice/voice.js), the button starts and stops it there, and without such a phone it shows a code that opens one.
  var MIC = { phones: {}, ask: 0, want: false, to: "" }, micT = 0;
  function micCan() { return !!(window.KioskRelay && window.WebSocket) || S.demo; } // an old TV cannot meet a phone over the internet, and a microphone needs https
  function micPhones(on) { var t = Date.now(), k, a = []; for (k in MIC.phones) { if (t - MIC.phones[k].at > 50000) delete MIC.phones[k]; else if (!on || MIC.phones[k].on) a.push(k); } return a.sort(function (x, y) { return MIC.phones[y].at - MIC.phones[x].at; }); }
  function micOn() { return Q.mic === "on" && S.demo || micPhones(true).length > 0; }
  function micButton() { return micCan() ? '<button class="dk f' + (micOn() ? " on" : "") + '" id="dk-mic" data-act="mic"><i class="ci ci-mic">' + icon("mic") + "</i><span>" + "Слухати</span></button>" : ""; }
  function micLabel() { var b = $("dk-mic"), on = micOn(); if (b && b.classList.contains("on") !== on) { b.classList.toggle("on", on); } }
  setInterval(function () { if (S.dock) micLabel(); }, 1000);
  function micAsk(on, to) { MIC.ask = Math.max(Date.now(), MIC.ask + 1); MIC.want = on; MIC.to = to; clearTimeout(micT); }
  function micPress() {
    var on = micPhones(true), any = micPhones(false);
    if (on.length) { micAsk(false, on[0]); toast("Телефон перестає слухати"); closeDock(); return; }
    if (any.length) {
      micAsk(true, any[0]); toast("Вмикаємо мікрофон на телефоні…"); closeDock();
      micT = setTimeout(function () { if (!micOn()) toast("Телефон ще не слухає. Відкрийте на ньому пульт"); }, 9000); return;
    }
    // where to come back to: the verse of the song, the passage or the cover that was on
    var back = { song: S.screen === "song" ? songCopy(SONG) : null };
    micAsk(true, ""); closeDock(); micRoom(); S.micOpening = true; go("remote"); S.micOpening = false; S.micPage = back; renderRemote();
  }
  function micDone() { var b = S.micPage; S.micPage = null; if (b && b.song && (S.songs.all[b.song.id] || S.demo)) { SONG = songCopy(b.song); go("song"); } else go("hall"); }
  function micHello(c) {
    var p = String(c.p || ""); if (!/^[A-Za-z0-9_-]{4,40}$/.test(p)) return;
    var was = MIC.phones[p] || {}, ids = Object.keys(MIC.phones); if (!MIC.phones[p] && ids.length >= 20) { micPhones(false); if (Object.keys(MIC.phones).length >= 20) return; }
    var m = MIC.phones[p] = { on: !!c.on, wait: !!c.wait, at: Date.now() };
    if (m.on && !was.on) { clearTimeout(micT); MIC.ask = MIC.want ? 0 : MIC.ask; toast("Телефон слухає"); if (S.screen === "remote" && S.micPage) micDone(); }
    else if (m.wait && !was.wait) { clearTimeout(micT); toast("Натисніть «Слухати» на телефоні"); }
    if (S.micPage && S.screen === "remote") renderRemote();
    if (S.dock) micLabel();
  }
  // The Android app's own remote is a page on the church Wi-Fi, without https and so without a microphone. For listening it opens a room like the
  // one in MSX: only after this press, only for who scanned the code, for 4 hours after the last use, closed by «Новий код» or «Новий PIN».
  var MR = null, MR_KEEP = 4 * 3600000;
  function micRoomInfo() { var r = store.get("microom"); return r && r.k && Date.now() - r.at < MR_KEEP ? r : null; }
  function micRoom() {
    if (relayOn()) { relayStart(true); return relayKey(true); }
    if (!window.KioskRelay || !window.WebSocket) return null;
    var r = micRoomInfo(); if (!r) { micRoomEnd(false); r = { k: window.KioskRelay.newKey(), at: Date.now() }; if (!r.k) return null; store.set("microom", r); }
    if (!MR && S.phase === "active") MR = phoneRoom(r.k, { onstate: function () { if (S.screen === "remote") renderRemote(); },
      onuse: function (t) { var u = store.get("microom"); if (u && t - u.at > 600000) { u.at = t; store.set("microom", u); } } });
    return r.k;
  }
  function micRoomBack() { if (!relayOn() && !MR && micRoomInfo()) micRoom(); }
  function micRoomEnd(say) { if (MR) MR.stop(say); MR = null; if (store.get("microom")) store.set("microom", null); }
  setInterval(function () { if (MR && !micRoomInfo()) micRoomEnd(true); }, 60000);
  function renderMicPage() {
    var k = S.demo && !relayOn() ? "demo-listen-key-0123456789" : micRoom(), up = !!(relayOn() ? RL && RL.up() : MR && MR.up()), wait = micPhones(false).length > 0;
    setMain('<div class="give"><div class="tx"><div class="eyebrow">Голос</div><div class="h1" style="font-size:84px">Екран слухає<br>через\u00a0телефон</div><div class="lead" style="margin-top:22px">' +
      (wait ? "Телефон під’єднано. Натисніть на ньому «Слухати»." : "Наведіть камеру телефону на код і натисніть «Слухати». Тоді екран гортатиме Писання й пісні за голосом.") + "</div>" +
      '<div class="glass card" style="margin-top:34px"><div class="kv"><span>Зв’язок</span><b>' + (wait ? "Телефон під’єднано" : up || S.demo ? "Готово до роботи" : "Під’єднуємось…") + '</b></div><div class="kv"><span>Хто може керувати</span><b>Лише той, хто сканував цей код</b></div></div>' +
      '<div class="btns" style="margin-top:26px;justify-content:flex-start"><button class="btn f" data-act="' + (relayOn() ? "newpin" : "micnew") + '">Новий код</button></div></div>' +
      (k ? '<div class="qrb"><div class="qr">' + qrSvg(relayUrl(k), 380) + '</div><div class="qr-t"><div class="qr-cap">Відскануйте камерою телефону</div></div></div>' : "") + "</div>", "mic:" + k + (up ? 1 : 0) + (wait ? 1 : 0));
  }
  function renderWebRemote() {
    relayStart(true);
    var k = relayKey(true), up = !!(RL && RL.up());
    var body = k ? '<div class="give"><div class="tx"><div class="eyebrow">Пульт з телефону</div><div class="h1" style="font-size:84px">Керуйте екраном<br>з\u00a0телефону</div><div class="lead" style="margin-top:22px">Наведіть камеру телефону на код. Пісні й куплети, Біблія, обкладинки та оголошення. Телефон може бути в будь-якій мережі, потрібен лише інтернет.</div>' +
      '<div class="glass card" style="margin-top:34px"><div class="kv"><span>Зв’язок</span><b>' + (up ? "Готово до роботи" : "Під’єднуємось…") + '</b></div><div class="kv"><span>Хто може керувати</span><b>Лише той, хто сканував цей код</b></div>' + sessionRow() + '</div>' +
      '<div class="btns" style="margin-top:26px;justify-content:flex-start"><button class="btn f" data-act="newpin">Новий код</button></div></div><div class="qrb"><div class="qr">' + qrSvg(relayUrl(k), 380) + '</div><div class="qr-t"><div class="qr-cap">Відскануйте камерою телефону</div></div></div></div>'
      : '<div class="state"><div class="eyebrow">Пульт з телефону</div><div class="h1">Цей телевізор застарий для пульта</div><div class="lead">Керуйте з Church UA → Екрани → цей екран.</div></div>';
    setMain(body, "remote:" + k + (up ? 1 : 0) + sessionsOpen());
  }
  function renderRemote() {
    setH($("foot"), '<div class="dots"></div><div class="hint"><span class="key">BACK</span>Назад</div>');
    if (S.micPage) return renderMicPage();
    if (relayOn()) return renderWebRemote();
    var ri = remoteInfo();
    var body = ri && ri.on && ri.url ?
      '<div class="give"><div class="tx"><div class="eyebrow">Пульт з телефону</div><div class="h1" style="font-size:84px">Керуйте екраном<br>з\u00a0телефону</div><div class="lead" style="margin-top:22px">Телефон у тій самій мережі Wi-Fi: скануйте код.' + (sessionsOpen() ? "" : ' Куплети, номер пісні й Писання, а також екран ведучого співу з наступним куплетом і нотою.') + '</div>' +
      '<div class="glass card" style="margin-top:34px"><div class="kv"><span>Адреса</span><b>' + esc(ri.host || "") + '</b></div><div class="kv"><span>PIN</span><b class="pin">' + esc(ri.pin || "") + '</b></div><div class="kv"><span>Екран ведучого</span><b>' + esc((ri.host || "") + "/leader") + "</b></div>" + sessionRow() + "</div>" +
      '<div class="btns" style="margin-top:26px;justify-content:flex-start"><button class="btn f" data-act="newpin">Новий PIN</button></div></div>' + qrBlock(ri.url, 380) + "</div>"
      : '<div class="state"><div class="eyebrow">Пульт з телефону</div><div class="h1">' + (ri ? "Немає мережі Wi-Fi" : "Лише в застосунку Android") + '</div><div class="lead">' + (ri ? "Під’єднайте приставку до Wi-Fi церкви, і тут з’явиться код для телефону." : "Пульт працює, коли Church UA Екран встановлено на телевізор чи приставку.") + "</div></div>";
    setMain(body, "remote:" + (ri && ri.pin) + sessionsOpen());
  }

  // ------------------------------------------------------------------ typesetting and the back row
  // Short Ukrainian words stay with the next word and the last two words of a line stay together, so a line
  // never ends on «і» or leaves one word alone on the last row.
  var SHORT_W = /(^|[\s«(—–-])(і|й|в|у|з|а|о|на|до|за|по|не|ні|та|як|що|чи|ж|бо|же|без|під|над|від|при|про|для|Я|я)\s+/g;
  // screen typography: a real dash, «ялинки», a proper apostrophe, an ellipsis and ×2
  function polish(t) {
    return t.replace(/\s+[-–—]\s+/g, "\u00a0— ").replace(/^[-–—]\s+/, "— ")
      .replace(/"([^"]*)"/g, "«$1»").replace(/[\u201c\u201e\u201d]([^\u201c\u201d\u201e]*)[\u201d\u201c]/g, "«$1»")
      .replace(/([A-Za-zА-Яа-яІіЇїЄєҐґ])'(?=[A-Za-zА-Яа-яІіЇїЄєҐґ])/g, "$1\u2019").replace(/\.\.\./g, "…")
      .replace(/\(\s*[xхXХ×]\s*(\d)\s*\)/g, "(×$1)").replace(/\(\s*(\d)\s*[xхXХ×]\s*\)/g, "(×$1)").replace(/\s{2,}/g, " ");
  }
  function typeset(lines) {
    return lines.map(function (l) {
      var fix = function (m, a, w) { return a + w + "\u00a0"; }, t = polish(String(l || "")).replace(SHORT_W, fix).replace(SHORT_W, fix);
      var words = t.split(" ");
      if (words.length > 3) { var last = words.pop(); words[words.length - 1] += "\u00a0" + last; t = words.join(" "); }
      return t;
    });
  }
  // Letters tall enough for the farthest row: cap height about 1/250 of the distance (≈ 4 mm per metre).
  function rowFloor() {
    var sc = S.feed && S.feed.screen; if (!sc || !sc.tv_size_in || !sc.farthest_row_m) return 0;
    var screenMm = sc.tv_size_in * 25.4 * 0.49, capMm = sc.farthest_row_m * 1000 / 250;
    return Math.round(capMm / 0.68 / screenMm * 1080);
  }

  // ------------------------------------------------------------------ light that follows the day and the season
  // Morning warm and bright, midday clear, evening deep, night very low. Seasons tint it (cool winter, fresh
  // spring, warm summer, amber autumn). Nature's seasons only: no church calendar.
  var TOD = [[5, "#c9a46a", "#6d5fd6", .30], [10, "#e8c27a", "#4f7bd9", .24], [16, "#e39a5b", "#6a4fd1", .26], [20, "#8d6bd8", "#2f3f9a", .20], [24, "#6b5aa8", "#1f2a66", .14]];
  var SEASON = { 12: "#9ec3ff", 1: "#9ec3ff", 2: "#9ec3ff", 3: "#9fe0b8", 4: "#9fe0b8", 5: "#9fe0b8", 6: "#ffd08a", 7: "#ffd08a", 8: "#ffd08a", 9: "#e8a35c", 10: "#e8a35c", 11: "#e8a35c" };
  function ambient() {
    var t = now(), h = minOfDay(t) / 60, m = +fmt("en-GB", { month: "numeric" }).format(new Date(t)), row = TOD[TOD.length - 1];
    for (var i = 0; i < TOD.length; i++) if (h < TOD[i][0]) { row = i ? TOD[i - 1] : TOD[TOD.length - 1]; break; }
    var r = document.documentElement.style;
    r.setProperty("--amb1", row[1]); r.setProperty("--amb2", row[2]); r.setProperty("--ambA", row[3]); r.setProperty("--season", SEASON[m] || "#9ec3ff");
  }
  // cheap TV sticks: no animated light, no grain (and less GPU work)
  (function () {
    var mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4, sdk = (S.device && S.device.sdk) || 30;
    if (Q.lite === "1" || mem <= 1 || cores <= 2 || sdk < 24) document.body.classList.add("lite");
  })();

  // frame guard: watch real frames for 4 s; if the TV drops more than ~1 in 8, calm the background (fx-low),
  // and if it still struggles, turn the moving light off (lite). The level is kept for this build.
  var FXV = "fx1", fxl = store.get("fxlvl");
  if (fxl && fxl.v === FXV) { if (fxl.l >= 1) document.body.classList.add("fx-low"); if (fxl.l >= 2) document.body.classList.add("lite"); }
  function frameGuard() {
    var b = document.body; if (b.classList.contains("lite") || document.hidden || !window.requestAnimationFrame || S.dimOn || S.screen !== "hall" || S.menu || S.quick) return;
    var last = 0, d = [], end = 0;
    function step(ts) { if (!end) end = ts + 4000; if (last) d.push(ts - last); last = ts; if (ts < end) requestAnimationFrame(step); else judge(); }
    function judge() {
      if (d.length < 30 || document.hidden) return;
      var slow = 0; for (var i = 0; i < d.length; i++) if (d[i] > 26) slow++;
      S.fxSlow = Math.round(slow / d.length * 100);
      if (slow / d.length <= 0.12) { S.fxBad = 0; return; }
      // a clearly slow sample acts at once; a borderline one only when the next one agrees
      S.fxBad = (S.fxBad || 0) + 1; if (S.fxBad < 2 && slow / d.length < 0.25) { setTimeout(frameGuard, 30000); return; }
      S.fxBad = 0;
      var lvl = b.classList.contains("fx-low") ? 2 : 1;
      b.classList.add("fx-low"); if (lvl === 2) b.classList.add("lite");
      store.set("fxlvl", { v: FXV, l: lvl }); AMB = ""; applyAmbient();
      setTimeout(frameGuard, 8000);
    }
    requestAnimationFrame(step);
  }
  setTimeout(frameGuard, 15000); setInterval(frameGuard, 60000);
  // the church logo is kept on the device, so it shows without internet too
  function cacheLogo() {
    var c = S.feed && S.feed.congregation, url = c && c.logo_url; if (!url || S.demo) return;
    var kept = store.get("logo"); if (kept && kept.url === url) return;
    var img = new Image(); img.crossOrigin = "anonymous";
    img.onload = function () {
      try { var k = Math.min(1, 256 / Math.max(img.width, img.height)), cv = document.createElement("canvas"); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); store.set("logo", { url: url, data: cv.toDataURL("image/png") }); } catch (e) { /* no CORS: keep the online image */ }
    };
    img.src = url;
  }

  // ------------------------------------------------------------------ pairing / revoked pages
  function renderPair() {
    setH($("foot"), "");
    var p = S.pair, h;
    renderChrome();
    if (!S.prefs.welcomed && !S.demo) { renderWelcome(); return; }
    if (!p) {
      h = '<div class="state"><div class="eyebrow">' + (S.offline ? "Немає інтернету" : "Підключення") + '</div><div class="h1">' + (S.offline ? "Чекаємо на мережу" : "Готуємо код для екрана") + '</div><div class="lead">' + (S.offline ? "Під’єднайте пристрій до Wi‑Fi або кабелю. Збірник уже працює без інтернету." : "Кілька секунд…") + '</div><div class="btns"><button class="btn f" data-act="go" data-arg="songs">Збірник</button><button class="btn f" data-act="demo">Демо-режим</button><button class="btn f" data-act="go" data-arg="settings">Налаштування</button></div></div>';
      setMain(h, "pair0"); return;
    }
    var chars = p.code.split("").map(function (c) { return "<b>" + c + "</b>"; }).join("");
    h = '<div class="pair"><div class="tx"><div class="eyebrow">Під’єднайте цей екран</div><div class="h1">Код екрана</div><div class="code">' + chars + "</div>" +
      '<div class="steps"><div class="step"><i>1</i><span>Наведіть камеру телефону на <b>QR-код</b> праворуч</span></div><div class="step"><i>2</i><span>Увійдіть у <b>Church UA</b> і натисніть <b>Додати</b></span></div><div class="step"><i>3</i><span>Готово: розклад, пісні й оголошення з’являться самі</span></div></div>' +
      '<div class="expire">Код діє ще <span id="pairleft" style="margin-left:10px;color:var(--ink)"></span><div class="bar"><b id="pairbar"></b></div></div>' +
      '<div class="waiting"><div class="spin"></div>Чекаємо на підтвердження…</div></div>' + qrBlock(ORIGIN + "/screens/add?code=" + p.code, 420) + "</div>";
    setMain(h, "pair:" + p.code);
    setH($("foot"), '<div class="dots"></div><div class="hint"><span class="key">OK</span>Меню · збірник працює й без під’єднання</div>');
    renderPairTick();
  }
  // first run: one calm screen that says what this is, then pairing
  function renderWelcome() {
    setH($("foot"), '<div class="dots"></div><div class="hint"><span class="key">OK</span>Почати</div>');
    setMain('<div class="hello"><div class="hello-mark">' + ICON_CROSS + '</div><div class="eyebrow">Church UA Екран</div><div class="h1">Екран для вашої церкви</div>' +
      '<div class="hello-row"><div><b>Розклад і оголошення</b><span>з Church UA, самі собою</span></div><div><b>Збірник і Писання</b><span>великим шрифтом, навіть без інтернету</span></div>' + (MSX ? "<div><b>Пульт телевізора</b><span>стрілки, OK і «Назад», нічого зайвого</span></div>" : "<div><b>Пульт з телефону</b><span>для ведучого пісні</span></div>") + "</div>" +
      '<div class="btns"><button class="btn pri f" data-act="welcomed">Почати</button><button class="btn f" data-act="demo">Подивитися приклад</button></div></div>', "hello");
    clearTimeout(timers.hello); timers.hello = setTimeout(function () { if (!S.prefs.welcomed && S.phase !== "active") act("welcomed"); }, 45000);
  }
  function renderPairTick() {
    var p = S.pair, l = $("pairleft"), b = $("pairbar"); if (!p || !l) return;
    var left = Math.max(0, p.expiresAt - Date.now());
    l.textContent = Math.floor(left / 60000) + ":" + pad2(Math.floor(left % 60000 / 1000));
    if (b) b.style.width = (100 * left / 600000).toFixed(1) + "%";
  }
  function renderRevoked() {
    renderChrome();
    setH($("foot"), "");
    setMain('<div class="state"><div class="eyebrow">Екран від’єднано</div><div class="h1">Цей екран вимкнули в Church UA</div><div class="lead">Адміністратор церкви прибрав його зі списку екранів. Щоб під’єднати знову, отримайте новий код.</div><div class="btns"><button class="btn pri f" data-act="unpair">Отримати новий код</button><button class="btn f" data-act="go" data-arg="songs">Збірник</button></div></div>', "revoked");
  }
  function setMain(html, key) {
    var main = $("main"), cur = main.querySelector(".slide.on");
    if (cur && cur.getAttribute("data-k") === key) return;
    main.innerHTML = '<div class="slide on" data-k="' + esc(key) + '">' + html + "</div>";
    fitText(main);
    focusFirst();
  }

  // ------------------------------------------------------------------ songbook
  var SB = { list: [], top: 0 };
  function songsKey() { return S.prefs.songsKey || ""; }
  function loadSongsCache() {
    if (S.songs.index || S.demo) return;
    var c = store.get("songs"); if (c && c.index) { S.songs.index = c.index; S.songs.all = c.all || {}; S.songs.at = c.at; S.songs.rot = c.rot || 0; }
  }
  function saveSongsCache() { store.set("songs", { index: S.songs.index, all: S.songs.all, at: S.songs.at || Date.now(), rot: S.songs.rot || 0 }); }
  // A paired screen reads its church's songbook with its own screen token (no key needed); a songs:read key
  // typed in Налаштування still works and wins.
  function songsAuth() { return songsKey() ? "key" : (S.token && S.phase === "active" && !S.demo ? "screen" : null); }
  function songsApi(path) {
    var mode = songsAuth();
    var url = ORIGIN + (mode === "key" ? "/api/public/v1/songs" : "/api/public/v1/screen-songs") + path;
    var auth = mode === "key" ? "Bearer " + songsKey() : "Screen " + S.token;
    return http("GET", url, { Authorization: auth, Accept: "application/json" }).then(function (r) { return { status: r.status, body: parse(r) }; });
  }
  // KIOSK-SONGS-SYNC-01: the songbook changes rarely, so the screen checks quietly at start and once an hour.
  // Only new or changed songs are downloaded (the index carries each song's version `v` where the server sends it;
  // without it a rolling slice of saved songs is re-read each hour). Nothing on screen is redrawn by a quiet check,
  // and the song that is open keeps its words until it is closed: an edit never jumps the hall to another verse.
  var SONG_CHECK_MS = 3600000, SONG_ROT = 50;
  function putSong(so) {
    if (!so || !so.id) return;
    if (S.screen === "song" && SONG && SONG.id === so.id && S.songs.all[so.id]) { S.songs.held = S.songs.held || {}; S.songs.held[so.id] = so; return; }
    S.songs.all[so.id] = so;
  }
  function flushHeld() {
    var h = S.songs.held; if (!h) return;
    var n = 0;
    for (var id in h) if (!(S.screen === "song" && SONG && SONG.id === id)) { S.songs.all[id] = h[id]; delete h[id]; n++; }
    if (n) saveSongsCache();
  }
  function songPlan(idx, prevIdx) {
    var want = {}, ver = {}, old = {}, plan = { miss: [], changed: [], rot: [], drop: [] };
    (prevIdx && prevIdx.songbooks || []).forEach(function (b) { (b.songs || []).forEach(function (x) { if (x.v) old[x.id] = x.v; }); });
    (idx.songbooks || []).forEach(function (b) { (b.songs || []).forEach(function (x) { want[x.id] = 1; if (x.v) ver[x.id] = x.v; }); });
    (idx.sets || []).forEach(function (st) { (st.items || []).forEach(function (it) { if (it.song_id) want[it.song_id] = 1; }); });
    var haveV = false;
    for (var id in want) {
      var so = S.songs.all[id];
      if (!so) plan.miss.push(id);
      else if (ver[id]) { haveV = true; if ((so._v || old[id] || "") !== ver[id]) plan.changed.push(id); }
    }
    for (var k in S.songs.all) if (!want[k]) plan.drop.push(k);
    // a rolling re-read of saved songs catches an edit the version missed (fewer when versions come)
    var skip = {}; plan.changed.forEach(function (x) { skip[x] = 1; });
    var keys = Object.keys(S.songs.all).filter(function (x) { return want[x] && !skip[x]; }).sort(), n = keys.length;
    var from = n ? (S.songs.rot || 0) % n : 0;
    for (var r = 0; r < Math.min(haveV ? 20 : SONG_ROT, n); r++) plan.rot.push(keys[(from + r) % n]);
    S.songs.rot = from + plan.rot.length;
    return { plan: plan, ver: ver };
  }
  function syncSongs(manual) {
    if (!songsAuth() || S.demo || S.songs.sync === "run") return Promise.resolve(false);
    var shown = function () { if (S.screen === "settings" || (manual && S.screen === "songs")) renderScreen(); };
    S.songs.sync = "run"; S.songs.checkedAt = Date.now(); shown();
    return songsApi("").then(function (r) {
      if (r.status !== 200 || !isObj(r.body) || !Array.isArray(r.body.songbooks)) {
        S.songs.sync = r.status === 401 || r.status === 403 ? "badkey" : "fail"; shown();
        if (manual) toast(r.status === 401 || r.status === 403 ? "Ключ не підходить" : "Не вдалося оновити пісні");
        return false;
      }
      var idx = { songbooks: r.body.songbooks, sets: r.body.sets || [] };
      var pv = songPlan(idx, S.songs.index), pl = pv.plan;
      // the list on screen changes only when it is not being browsed; otherwise the new index waits for the next visit
      var browsing = S.screen === "songs" && !manual;
      if (browsing) S.songs.nextIndex = idx; else { S.songs.index = idx; S.songs.nextIndex = null; }
      pl.drop.forEach(function (id) { if (!(S.screen === "song" && SONG && SONG.id === id)) delete S.songs.all[id]; });
      S.songs.at = Date.now(); saveSongsCache();
      var ids = pl.miss.concat(pl.changed, pl.rot), i = 0, got = 0;
      function next() {
        if (i >= ids.length) {
          S.songs.sync = "ok"; S.songs.last = { miss: pl.miss.length, changed: pl.changed.length + got, at: Date.now() };
          saveSongsCache(); shown(); if (manual) toast("Пісні збережено, вони працюють без інтернету"); return true;
        }
        var chunk = ids.slice(i, i + 50); i += 50;
        return songsApi("?ids=" + chunk.join(",")).then(function (x) {
          if (x.status === 200 && isObj(x.body) && Array.isArray(x.body.songs)) x.body.songs.forEach(function (so) {
            if (!so || !so.id) return;
            var was = S.songs.all[so.id] || (S.songs.held && S.songs.held[so.id]);
            if (pv.ver[so.id]) so._v = pv.ver[so.id];
            // a rotation re-read that brings the same words changes nothing (no write, no redraw)
            var isRot = pl.changed.indexOf(so.id) < 0 && pl.miss.indexOf(so.id) < 0;
            if (was && isRot && JSON.stringify(was.sections) === JSON.stringify(so.sections) && was.title === so.title) { if (so._v && !was._v) was._v = so._v; return; }
            if (was && isRot) got++;
            putSong(so);
          });
          if (i % 250 === 0) saveSongsCache();
          S.songs.progress = Math.min(1, i / ids.length); if (S.screen === "settings") renderScreen();
          return new Promise(function (res) { setTimeout(res, manual ? 400 : 1500); }).then(next);
        }, function () { S.songs.sync = "fail"; shown(); return false; });
      }
      return next();
    }, function () { S.songs.sync = "fail"; shown(); return false; });
  }
  // KIOSK-SONG-ORDER-01: songs go by their number, the ones without a number after them as Church UA lists them (its own rule
  // for songbooks with printed numbers, compareExplicit). Sorted once per index.
  var BKS = { of: null, list: [] };
  function books() {
    var idx = S.songs.index; if (!idx) return [];
    if (BKS.of !== idx) {
      BKS = { of: idx, list: idx.songbooks.filter(function (b) { return b.songs && b.songs.length; }).map(function (b) {
        var c = {}, k; for (k in b) c[k] = b[k];
        c.songs = b.songs.map(function (x, i) { var n = x.number == null ? NaN : parseInt(x.number, 10); return { x: x, i: i, n: isNaN(n) ? Infinity : n }; })
          .sort(function (p, q) { return p.n === q.n ? p.i - q.i : p.n < q.n ? -1 : 1; }).map(function (o) { return o.x; });
        return c;
      }) };
    }
    return BKS.list;
  }
  function todaySet() {
    var idx = S.songs.index; if (!idx || !idx.sets) return null; var k = dayKey(now());
    var s = idx.sets.filter(function (x) { return x.scheduled_date === k; })[0] || null;
    return s && s.items && s.items.length ? s : null;
  }
  // every Збірка the church keeps (Причастя, Пісні хвали…), besides today's one
  function otherSets() {
    var idx = S.songs.index, today = todaySet(); if (!idx || !idx.sets) return [];
    return idx.sets.filter(function (x) { return x !== today && x.items && x.items.length && x.id; });
  }
  // «Часто співаємо»: how often a song stands in the church's Збірки, plus how often this screen opened it
  function frequentList() {
    var idx = S.songs.index, sc0 = {}, pl = store.get("plays") || {};
    ((idx && idx.sets) || []).forEach(function (x) { (x.items || []).forEach(function (it) { if (it.song_id) sc0[it.song_id] = (sc0[it.song_id] || 0) + 2; }); });
    for (var k in pl) sc0[k] = (sc0[k] || 0) + pl[k];
    return Object.keys(sc0).filter(function (id) { return sc0[id] >= 3 && findSong(id); }).sort(function (a, b) { return sc0[b] - sc0[a]; }).slice(0, 20)
      .map(function (id) { var m = findSong(id); return { id: id, number: m.number, title: m.title, tag: "" }; });
  }
  function currentList() {
    var bk = books(), sel = S.songs.book;
    if (sel === "often") { var fl = frequentList(); if (fl.length) return fl; sel = null; }
    if (sel === "recent") {
      var rl = recentSongs();
      if (rl.length) return rl;
      sel = null;
    }
    if (sel === "today" || String(sel || "").indexOf("set:") === 0) {
      var set = sel === "today" ? todaySet() : otherSets().filter(function (x) { return "set:" + x.id === sel; })[0]; if (set) return set.items.slice().sort(function (a, b) { return a.position - b.position; }).map(function (it, i) { var m = findSong(it.song_id); return { id: it.song_id, number: m ? m.number : null, title: m ? m.title : (S.songs.all[it.song_id] || {}).title || "Пісня", tag: it.key || "", plan: it.verse_plan, pos: i + 1 }; });
      sel = null;
    }
    var b = bk.filter(function (x) { return x.id === sel; })[0] || bk[0];
    if (!b) return [];
    S.songs.book = b.id;
    return b.songs.map(function (s) { return { id: s.id, number: s.number, title: s.title, tag: "" }; });
  }
  // a number typed in a set or another songbook still shows its song (and the songbook it is from)
  function anyBook(no) {
    var bk = books(); for (var i = 0; i < bk.length; i++) for (var j = 0; j < bk[i].songs.length; j++) if (String(bk[i].songs[j].number) === no) { var m = bk[i].songs[j]; return { id: m.id, number: m.number, title: m.title, book: bk[i].title }; }
    return null;
  }
  function findSong(id) { var bk = books(); for (var i = 0; i < bk.length; i++) for (var j = 0; j < bk[i].songs.length; j++) if (bk[i].songs[j].id === id) return bk[i].songs[j]; return null; }
  // the picker paints the first rows at once and the rest a moment later; typing a number only touches the number box and the list
  var SB_FIRST = 24, sbFillT;
  function songRows(list, from, to) {
    return list.slice(from, to).map(function (s, k) { var i = from + k;
      return '<button class="srow f" data-act="song" data-arg="' + esc(s.id) + '" data-i="' + i + '"><div class="no">' + (s.pos ? s.pos : (s.number != null ? s.number : "·")) + '</div><div class="ti">' + esc(sc(s.title)) + firstLineHtml(s.id) + "</div>" + (s.tag ? '<div class="tag">' + esc(s.tag) + "</div>" : "") + (!S.songs.all[s.id] && !S.demo ? '<div class="tag">онлайн</div>' : "") + "</button>";
    }).join("");
  }
  function sbFill() {
    clearTimeout(sbFillT);
    sbFillT = setTimeout(function () {
      var inner = $("slist"); if (!inner || S.screen !== "songs") return;
      var have = inner.children.length, list = SB.list || [];
      if (have < list.length && have < 600) inner.insertAdjacentHTML("beforeend", songRows(list, have, Math.min(list.length, have + 80)));
      if (inner.children.length < Math.min(list.length, 600)) sbFill();
    }, 120);
  }
  // the first sung line under a title: people remember songs by their words more than by their names
  function firstLine(id) {
    var so = S.songs.all[id]; if (!so || !so.lyrics_allowed || !so.sections || !so.sections[0]) return "";
    // the first SUNG line: voice and part labels («СОПРАНО:», «Усі:», «Тенор»…) are skipped
    var cue = /^(сопрано|альт|альти|тенор|тенори|бас|баси|усі|всі|разом|соло|хор|чоловіки|жінки|solo|all|men|women|soprano|alto|tenor|bass)[^a-zа-яєіїґ]*$/i;
    for (var si = 0; si < so.sections.length && si < 3; si++) {
      var sec = so.sections[si], ls = sec.lines && sec.lines.length ? sec.lines : String(sec.text || "").split("\n");
      for (var li = 0; li < ls.length; li++) {
        var l = String(ls[li] || "").replace(/\s+/g, " ").trim();
        if (!l || cue.test(l) || (/:$/.test(l) && l.length <= 24) || (l === l.toUpperCase() && l.length <= 14 && /[А-ЯЄІЇҐA-Z]/.test(l))) continue;
        return polish(l);
      }
    }
    return "";
  }
  function firstLineHtml(id) {
    var l = firstLine(id), so = S.songs.all[id], norm = function (x) { return String(x || "").toLowerCase().replace(/[^a-zа-яєіїґ0-9]/g, ""); };
    if (!l || (so && norm(l).indexOf(norm(so.title)) === 0 && norm(l).length - norm(so.title).length < 12)) return "";
    return "<small>" + esc(l) + "</small>";
  }
  // digits typed over today's Збірка, «Нещодавні» or «Часто співаємо» are songbook numbers: search every songbook
  function byNumber(list, typed) {
    var sel = String(S.songs.book || "");
    if (!(sel === "today" || sel === "recent" || sel === "often" || sel.indexOf("set:") === 0)) return list.filter(function (s) { return String(s.number || "").indexOf(typed) === 0; });
    var out = [], bk = books();
    for (var i = 0; i < bk.length && out.length < 200; i++) for (var j = 0; j < bk[i].songs.length; j++) { var m = bk[i].songs[j]; if (String(m.number || "").indexOf(typed) === 0) out.push({ id: m.id, number: m.number, title: m.title, tag: bk.length > 1 ? bk[i].title : "" }); }
    return out.sort(function (a, b) { return String(a.number).length - String(b.number).length || a.number - b.number; });
  }
  function matchHtml(m) { return esc(sc(m.title)) + (m.book ? "<small>Збірник «" + esc(m.book) + "»</small>" : firstLineHtml(m.id)); }
  // «Почати»: the first song of today's Збірка in one press of OK
  function startHtml() {
    var set = todaySet(); if (!set || S.songs.book !== "today" || S.songs.typed) return "";
    var first = set.items.slice().sort(function (a, b) { return a.position - b.position; })[0], m = first && findSong(first.song_id);
    return m ? '<button class="sb-go f" data-act="startset"><span>▶ Почати служіння</span><b>' + (m.number != null ? "№ " + esc(m.number) + " · " : "") + esc(sc(m.title)) + "</b></button>" : "";
  }
  // KIOSK-MY-BOOK-01: the main songbook of this screen, one choice for the TV's settings and every phone remote. Looking into another
  // songbook on the TV (a tab opens as the focus passes over it) does not change it.
  function myBook() { var id = S.prefs.songbook; if (!id) return null; loadSongsCache(); return books().filter(function (b) { return b.id === id; })[0] || null; }
  function setMyBook(id) {
    loadSongsCache(); var b = books().filter(function (x) { return x.id === id; })[0]; if (!b) return;
    S.prefs.songbook = b.id; savePrefs(); S.songs.book = b.id; store.set("book", b.id);
    if (S.screen === "settings") renderSettings();
  }
  function setBook(id) { S.songs.book = id; S.songs.typed = ""; SB.top = 0; S.songs.chosenAt = Date.now(); if (id !== "today" && id !== "often" && id !== "recent" && String(id).indexOf("set:") !== 0) store.set("book", id); }
  function renderSongs(fast) {
    var main0 = $("main"), sl = main0.querySelector('.slide[data-k="songs"]');
    if (fast && sl && $("slist")) {
      var list0 = currentList(), typed0 = S.songs.typed;
      var filt0 = typed0 ? byNumber(list0, typed0) : list0;
      var ex0 = typed0 ? list0.filter(function (s) { return String(s.number) === typed0; })[0] || anyBook(typed0) : null;
      SB.list = filt0;
      sl.querySelector(".numbox .val").innerHTML = (typed0 ? esc(typed0) : "<i>—</i>") + '<span class="caret"></span>';
      sl.querySelector(".numbox .match").innerHTML = ex0 ? matchHtml(ex0) : typed0 ? "Немає пісні з таким номером" : "Наберіть номер на пульті";
      var cs = sl.querySelectorAll(".chip"); for (var ci = 0; ci < cs.length; ci++) cs[ci].classList.toggle("cur", cs[ci].getAttribute("data-arg") === S.songs.book);
      var inner0 = $("slist"); inner0.innerHTML = songRows(filt0, 0, SB_FIRST); inner0.style.transform = "translate3d(0,0,0)"; SB.top = 0;
      if (focused && !document.body.contains(focused)) focusFirst(".srow");
      sbFill();
      return;
    }
    loadSongsCache();
    if (!todaySet() && !(S.songs.chosenAt && Date.now() - S.songs.chosenAt < 30 * 60000) && myBook()) S.songs.book = myBook().id;
    if (todaySet() && S.songs.book !== "today" && !(S.songs.chosenAt && Date.now() - S.songs.chosenAt < 30 * 60000)) { S.songs.book = "today"; prefetchSongs(todaySet().items.map(function (x) { return x.song_id; })); }
    setH($("foot"), '<div class="dots"></div><div class="hint"><span class="key">0–9</span>Номер<span class="key">OK</span>Відкрити<span class="key">BACK</span>' + (S.songs.typed ? "Стерти" : "Назад") + '</div>');
    var bk = books(), typed = S.songs.typed, list = currentList(), set = todaySet();
    var filtered = typed ? byNumber(list, typed) : list;
    var exact = typed ? list.filter(function (s) { return String(s.number) === typed; })[0] || anyBook(typed) : null;
    SB.list = filtered;
    var chips = (set ? '<button class="chip f' + (S.songs.book === "today" ? " cur" : "") + '" data-act="book" data-arg="today"><i class="dot-live"></i>Сьогодні · ' + esc(set.title) + "</button>" : "") +
      ((store.get("recent") || []).length ? '<button class="chip f' + (S.songs.book === "recent" ? " cur" : "") + '" data-act="book" data-arg="recent">Нещодавні</button>' : "") +
      (frequentList().length ? '<button class="chip f' + (S.songs.book === "often" ? " cur" : "") + '" data-act="book" data-arg="often">Часто співаємо</button>' : "") +
      bk.map(function (b) { return '<button class="chip f' + (S.songs.book === b.id ? " cur" : "") + '" data-act="book" data-arg="' + esc(b.id) + '">' + esc(b.title) + '<span class="cnt">' + b.songs.length + "</span></button>"; }).join("") +
      otherSets().map(function (x) { return '<button class="chip f set' + (S.songs.book === "set:" + x.id ? " cur" : "") + '" data-act="book" data-arg="set:' + esc(x.id) + '">♫ ' + esc(x.title) + "</button>"; }).join("");
    var rows = songRows(filtered, 0, SB_FIRST);
    var pad = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return '<button class="btn f" data-act="digit" data-arg="' + n + '">' + n + "</button>"; }).join("") +
      '<button class="btn f wide" data-act="clear">Стерти</button><button class="btn f" data-act="digit" data-arg="0">0</button><button class="btn pri f wide" data-act="opennum">Відкрити</button>';
    var empty = !bk.length ? '<div class="empty glass"><div class="h3">Збірник ще порожній</div><div class="lead">Під’єднайте екран до Church UA — пісні вашої церкви завантажаться самі й працюватимуть без інтернету. Або введіть ключ <b>songs:read</b> у <b>Налаштуваннях</b>.</div><div class="btns" style="justify-content:flex-start"><button class="btn pri f" data-act="go" data-arg="settings">Відкрити налаштування</button><button class="btn f" data-act="demo">Подивитися демо</button></div></div>' : "";
    var goH = startHtml(), html = '<div class="sb"><div class="sb-l' + (goH ? " go" : "") + '"><div class="numbox glass"><div class="lbl">Пісня №</div><div class="val">' + (typed ? esc(typed) : "<i>—</i>") + '<span class="caret"></span></div><div class="match">' + (exact ? matchHtml(exact) : typed ? "Немає пісні з таким номером" : "Наберіть номер на пульті") + '</div></div>' + goH + '<div class="pad">' + pad + "</div></div>" +
      '<div class="sb-r"><div class="chips">' + chips + '</div><div class="slist"><div class="slist-in" id="slist">' + rows + "</div></div>" + empty + "</div></div>";
    var main = $("main"), keepFocus = focusedKey();
    main.innerHTML = '<div class="slide on" data-k="songs">' + html + "</div>";
    if (!restoreFocus(keepFocus)) focusFirst(bk.length ? '.srow' : null);
    sbFill();
    var crow = main.querySelector(".chips"), ccur = crow && crow.querySelector(".chip.cur"); if (ccur) { crow.style.scrollBehavior = "auto"; chipInView(ccur); crow.style.scrollBehavior = ""; } else chipsEdge(crow);
  }
  function openSongNumber() {
    var list = currentList(), typed = S.songs.typed; if (!typed) return;
    var m = list.filter(function (s) { return String(s.number) === typed; })[0];
    if (!m) { var bk = books(); for (var i = 0; i < bk.length && !m; i++) m = bk[i].songs.filter(function (s) { return String(s.number) === typed; })[0]; }
    if (m) { S.songs.typed = ""; openSong(m.id); } else toast("Пісні № " + typed + " немає");
  }
  var SONG = { id: null, i: 0, size: 0, plan: null, col: null };
  // KIOSK-COLLECTION-01: a song opened from a collection (a songbook or a prepared set) knows its place there: past its last
  // verse comes the next song, before its first verse the previous one. The place stays while a cover is on.
  function colRows(sel) { var keep = S.songs.book; S.songs.book = sel; var l = currentList(), hit = S.songs.book === sel; S.songs.book = keep; return hit ? l : []; }
  function colTitle(sel) {
    if (sel === "often") return "Часто співаємо"; if (sel === "recent") return "Нещодавні";
    var st = sel === "today" ? todaySet() : otherSets().filter(function (x) { return "set:" + x.id === sel; })[0]; if (st) return st.title || "Збірка";
    var b = books().filter(function (x) { return x.id === sel; })[0]; return b ? b.title : "";
  }
  function isSet(sel) { return sel === "today" || String(sel || "").indexOf("set:") === 0; }
  function colOf(sel, id, pos) {
    var l = colRows(sel), k = l[pos] && l[pos].id === id ? pos : l.map(function (x) { return x.id; }).indexOf(id);
    return k < 0 ? null : { id: sel, title: colTitle(sel), pos: k, ids: l.map(function (x) { return x.id; }), plans: l.map(function (x) { return x.plan || null; }) };
  }
  function openSong(id, plan, col) {
    var it = SB.list.filter(function (s) { return s.id === id; })[0];
    // opened from today's Збірка (or another one): the last verse leads straight into the next song, in sung order
    if (!col && isSet(S.songs.book)) col = colOf(S.songs.book, id);
    if (col) it = { plan: col.plans[col.pos] };
    SONG = { id: id, i: 0, size: S.prefs.songSize || 0, plan: plan || (it && it.plan) || null, col: col || null, last: !!(col && col.last), at: Date.now() }; S.held = null; S.returnSong = null;
    var rc = (store.get("recent") || []).filter(function (x) { return x !== id; }); rc.unshift(id); store.set("recent", rc.slice(0, 12));
    var pl = store.get("plays") || {}; pl[id] = (pl[id] || 0) + 1; store.set("plays", pl);
    prefetchSongs([colNext(1), colNext(-1)]);
    if (!S.songs.all[id] && songsAuth() && !S.demo) {
      toast("Завантажуємо пісню…");
      songsApi("?ids=" + id).then(function (x) { if (x.status === 200 && x.body && x.body.songs && x.body.songs[0]) { putSong(x.body.songs[0]); saveSongsCache(); } if (SONG.id === id && !S.cover) go("song"); });
      return;
    }
    go("song");
  }
  function colNext(d) { var c = SONG.col; return c && c.ids[c.pos + d] || null; }
  function setNextId() { return colNext(1); }
  function colGo(d) {
    var c = SONG.col, id = colNext(d); if (!id) return false;
    openSong(id, null, { id: c.id, title: c.title, pos: c.pos + d, ids: c.ids, plans: c.plans, last: d < 0 }); // back over the first verse: the end of the song before it, so one step forward returns here
    return true;
  }
  // one step through the words: past the last verse of a set song comes the next song; OK alone wraps to verse 1
  function songStep(d, wrap) {
    if (!S.songs.all[SONG.id] && Date.now() - (SONG.at || 0) < 3000 && !S.demo && songsAuth()) return; // still loading: a fast press must not skip a song unseen
    var n = Math.max(1, SONG.n || 1);
    if (d > 0 && SONG.i >= n - 1) {
      // OK in a songbook starts the same song again; in a prepared set it goes on, as the set was made to be sung through
      if (!(wrap && SONG.col && !isSet(SONG.col.id)) && colGo(1)) return;
      if (wrap) { SONG.i = 0; renderSong(); } else if (SONG.col) toast("Це остання пісня");
      return;
    }
    if (d < 0 && SONG.i <= 0) { if (!colGo(-1) && SONG.col) toast("Це перша пісня"); return; }
    SONG.i = clamp(SONG.i + d, 0, n - 1); renderSong();
  }
  function songCopy(x) { return { id: x.id, i: x.i, n: x.n, size: x.size, plan: x.plan, col: x.col || null }; }
  // lyrics of the songs about to be sung are fetched ahead, so the next song opens at once (also offline)
  function prefetchSongs(ids) {
    if (!songsAuth()) return;
    var miss = (ids || []).filter(function (x) { return x && !S.songs.all[x]; }).slice(0, 40);
    if (!miss.length) return;
    songsApi("?ids=" + miss.join(",")).then(function (x) {
      if (x.status !== 200 || !x.body || !x.body.songs) return;
      x.body.songs.forEach(function (so) { if (so && so.id && !S.songs.all[so.id]) S.songs.all[so.id] = so; }); saveSongsCache();
    });
  }
  function setNextHint() {
    var nx = setNextId(); if (!nx) return "";
    var m = findSong(nx), so = S.songs.all[nx];
    return '<div class="song-nx">Далі: пісня ' + (m && m.number != null ? "№ " + m.number + " · " : "") + esc(sc((m && m.title) || (so && so.title) || "")) + "</div>";
  }
  function renderSong() {
    var song = S.songs.all[SONG.id], meta = findSong(SONG.id) || {};
    setH($("foot"), '<div class="dots"></div><div class="hint"><span class="key">◀ ▶</span>Куплети<span class="key">▲ ▼</span>' + (S.phase === "active" ? "Обкладинки й розмір" : "Розмір") + '<span class="key">0–9</span>Інша пісня<span class="key">BACK</span>Збірник</div>');
    $("urgent").hidden = true;
    var html;
    if (!song) html = '<div class="state"><div class="h1">' + esc(meta.title || "Пісня") + '</div><div class="lead">Слова ще не завантажені. Під’єднайте інтернет — і пісня збережеться й працюватиме без інтернету.</div></div>';
    else if (!song.lyrics_allowed || !song.sections.length) html = '<div class="state"><div class="eyebrow">' + (meta.number != null ? "№ " + meta.number : "") + '</div><div class="h1">' + esc(song.title) + '</div><div class="lead">Слова цієї пісні не показуються на екрані через авторські права.</div></div>';
    else {
      var st = stanzasOfSong(song, SONG.plan); SONG.n = st.length; if (SONG.last) { SONG.last = false; SONG.i = st.length - 1; } SONG.i = clamp(SONG.i, 0, st.length - 1);
      var s = st[SONG.i], base = 150 + SONG.size * 12;
      var credit = [/невідом|unknown|неизвест/i.test(song.author || "") ? "" : song.author, song.credit_line].filter(Boolean).join(" · ");
      var pips = st.map(function (x, k) { return '<div class="pip' + (k === SONG.i ? " on" : x.chorus ? " ch" : "") + '"></div>'; }).join("");
      html = '<div class="song"><div class="song-h"><span class="no">' + (meta.number != null ? "№ " + meta.number : "♪") + '</span><span class="ti">' + esc(sc(song.title)) + "</span></div>" +
        (s.label ? '<div class="lyr-l">' + esc(s.label) + "</div>" : "") + '<div class="lyr" data-fit="' + base + '" data-min="40" data-h="760" data-w="1700">' + linesHtml(s.lines) + '</div><div class="pips">' + pips + "</div>" + (nextHint(st, SONG.i) || (SONG.i === st.length - 1 ? setNextHint() : "")) +
        (credit ? '<div class="song-c">' + esc(credit) + "</div>" : "") + "</div>";
    }
    showSlide(html, "song:" + SONG.id + ":" + SONG.i + ":" + SONG.size, false);
  }

  // ------------------------------------------------------------------ schedule, events, giving, poll pages
  function renderPage(kind) {
    var f = S.feed, t = now();
    setH($("foot"), '<div class="dots"></div><div class="hint"><span class="key">BACK</span>До залу<span class="key">OK</span>Меню</div>');
    if (!f) { setMain('<div class="state"><div class="h1">Ще немає даних</div><div class="lead">Під’єднайте екран до Church UA — розклад, події й пожертви з’являться тут і залишаться доступними без інтернету.</div><div class="btns"><button class="btn pri f" data-act="go" data-arg="hall">Під’єднати</button></div></div>', kind + "0"); return; }
    var h = "";
    if (kind === "week") h = weekHtml(f, t);
    else if (kind === "events") h = f.events && f.events.length ? eventsHtml(f.events.slice(0, 3), "Події", "Найближчі події") : '<div class="state"><div class="h1">Поки без подій</div><div class="lead">Коли церква додасть події в Church UA, вони з’являться тут.</div></div>';
    else if (kind === "give") h = f.giving ? giveHtml(f.giving, f) : (giveUrl(f) ? '<div class="give"><div class="tx"><div class="eyebrow">Пожертва</div><div class="h1">Підтримати служіння</div><div class="lead" style="margin-top:24px">Скануйте код, щоб відкрити сторінку церкви</div></div>' + qrBlock(giveUrl(f), 400) + "</div>" : '<div class="state"><div class="h1">Пожертви не налаштовані</div></div>');
    else if (kind === "poll") { var p = activePoll(f, t) || (S.live && S.live.poll); h = p ? pollHtml(p) : '<div class="state"><div class="eyebrow">Опитування</div><div class="h1">Зараз немає опитування</div><div class="lead">Коли ведучий запустить опитування чи запитання із залу в Church UA, воно з’явиться тут разом із QR-кодом.</div></div>'; }
    else if (kind === "order" && svNow()) {
      setH($("foot"), '<div class="dots"></div><div class="hint"><span class="key">BACK</span>До залу<span class="key">OK</span>Показати з цього місця</div>');
      var keepSv = focusedKey(), fresh = !$("main").querySelector(".svp"); $("main").innerHTML = '<div class="slide on" data-k="order">' + svPage(svNow()) + "</div>";
      if (fresh || !restoreFocus(keepSv)) focusFirst(".srow.cur"); if (!focused) focusFirst(".srow"); return;
    }
    else if (kind === "order") { svLoad(5000); var ph = phaseInfo(f, t); h = f.order_of_service ? (ph.phase === "before" ? countdownHtml(f, ph, t) : orderHtml(f, ph.start ? ph : { start: Date.parse(f.order_of_service.starts_at), end: 0 }, t)) : '<div class="state"><div class="h1">Порядок служіння ще не додано</div></div>'; }
    setMain(h, kind + ":" + (f.generated_at || ""));
  }

  // ------------------------------------------------------------------ settings, locked with the PIN set in Church UA
  function menuPin() { var k = kioskRemote(); return k && /^\d{4}$/.test(String(k.menu_pin || "")) ? String(k.menu_pin) : ""; }
  var PIN = "";
  function renderPinPad() {
    setH($("foot"), '<div class="dots"></div><div class="hint"><span class="key">0–9</span>PIN<span class="key">BACK</span>Назад</div>');
    var dots = ""; for (var i = 0; i < 4; i++) dots += "<i" + (i < PIN.length ? ' class="on"' : "") + "></i>";
    var keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map(function (d) { return d ? '<button class="btn f" data-act="pin" data-arg="' + d + '">' + d + "</button>" : '<span class="btn ghost"></span>'; }).join("");
    $("main").innerHTML = '<div class="slide on" data-k="pin"><div class="pinpad"><div class="tx"><div class="eyebrow">Налаштування</div><div class="h1">Введіть PIN</div><div class="lead" style="margin-top:20px">PIN задає адміністратор у Church UA → Екрани. Без нього екран працює як звичайно.</div><div class="pdots">' + dots + '</div></div><div class="pad">' + keys + "</div></div></div>";
    focusFirst();
  }
  function pinKey(d) {
    if (d === "⌫") PIN = PIN.slice(0, -1); else if (PIN.length < 4) PIN += d;
    if (PIN.length === 4) { var ok = PIN === menuPin(); PIN = ""; if (ok) { S.unlockedUntil = Date.now() + 10 * 60000; renderSettings(); return; } toast("Неправильний PIN"); }
    var keep = focusedKey(); renderPinPad(); restoreFocus(keep);
  }

  // ------------------------------------------------------------------ the live service (KIOSK-SERVICE-01)
  // Church UA leads a service item by item (/worship/live) and this screen follows it. When an admin allowed it for this screen
  // («Ведення служіння з пульта»), the phone remote and the TV remote move that same service. Church UA keeps the one true place:
  // a press carries the place it was made at, and does nothing if the service has already moved on.
  var SV = { data: null, at: 0, busy: false, q: [], rev: null };
  var SV_KIND = { song: "Пісня", scripture: "Писання", sermon: "Проповідь", announcement: "Оголошення", presentation: "Презентація", communion: "Вечеря Господня", prayer: "Молитва", custom: "Інше" };
  function svAllowed() { var k = kioskRemote(); return S.phase === "active" && (S.demo ? Q.svc === "1" : !!(k && k.service === true && S.token)); }
  function svNow() { return svAllowed() && SV.data && SV.data.allowed !== false && SV.data.service && SV.data.service.items && SV.data.service.items.length ? SV.data.service : null; }
  function svLed() { var v = svNow(); return v && v.place && /^(live|blackout|logo)$/.test(v.mode || "") ? v : null; }
  // the service is what the hall shows now: no cover, song or page of this screen is over it
  function svHere() { return S.screen === "hall" && !S.cover && !S.dimOn && !!svLed() && !(S.live && (S.live.kind === "poll" || (S.live.kind === "slide" && S.live.item_kind !== "presentation"))); }
  function svLabel(it) { return it.title || it.reference || SV_KIND[it.kind] || SV_KIND.custom; }
  function svTake(r) {
    SV.at = Date.now(); if (r.status !== 200) return null;
    var b = parse(r); if (!isObj(b) || !b.ok) return null;
    var was = JSON.stringify(SV.data); SV.data = b; SV.got = SV.at;
    if (subText) subDraw();
    if (S.screen === "order" && JSON.stringify(b) !== was) render();
    return b;
  }
  function svHttp(method, body) {
    if (S.demo) return Promise.resolve({ status: 200, text: JSON.stringify(window.DEMO.service(body)) });
    var h = { Authorization: "Screen " + S.token, Accept: "application/json" }; if (body) h["Content-Type"] = "application/json";
    return http(method, ORIGIN + "/api/public/v1/screen-service", h, body ? JSON.stringify(body) : "");
  }
  function svLoad(ms) {
    if (!svAllowed() || SV.busy || SV.loading || Date.now() - SV.at < (ms || 0)) return;
    SV.loading = true; var n = SV.n; svHttp("GET").then(function (r) { SV.loading = false; if (SV.n === n) svTake(r); });
  }
  function svSend(cmd) { if (!svAllowed()) return; if (SV.q.length < 12) SV.q.push(cmd); svPump(); }
  function svPump() {
    if (SV.busy || !SV.q.length) return;
    var c = SV.q.shift(), v = svNow(), body = c;
    if (c.type === "step") { if (!v || !v.place) { SV.q = []; return; } body = { type: "step", delta: c.delta, from: v.place }; }
    SV.busy = true; SV.n = (SV.n || 0) + 1;
    svHttp("POST", body).then(function (r) {
      SV.busy = false; var b = svTake(r);
      if (!b) { SV.q = []; SV.at = 0; toast(r.status === 0 ? "Немає зв’язку з Church UA" : "Служіння зараз не відповідає"); return; }
      if (b.moved === false) {
        SV.q = [];
        toast(b.reason === "edge" ? (c.delta < 0 ? "Це початок служіння" : "Це кінець служіння") : b.reason === "no_service" ? "Служіння вже завершено" : "Служіння вже перейшло далі");
      }
      if (!S.demo) { clearTimeout(timers.live); pollLive(); }
      svPump();
    });
  }
  function svStep(d) { if (S.live && S.live.kind === "scripture" && scripturePage(d)) return; svSend({ type: "step", delta: d }); }
  function svItem(id, sub) { if (!svAllowed()) return; S.returnSong = null; S.held = null; closeMenu(true); if (S.screen !== "hall") go("hall"); if (S.cover) setCoverTo("auto", true); svSend({ type: "item", id: String(id || ""), sub: Math.max(0, Math.round(+sub || 0)) }); }
  function svState() {
    var v = svNow(); if (!v) return null;
    var p = v.mode ? v.place : null, it = p && v.items[p.index], nx = p && v.items[p.index + 1];
    return { title: v.title || "Служіння", n: v.items.length, i: p ? p.index : -1, sub: p ? p.sub : 0, slides: it && it.kind === "presentation" ? it.n || 0 : 0, on: !!svLed(), here: svHere(), off: SV.data.shown === false, now: it ? svLabel(it) : "", kind: it ? SV_KIND[it.kind] || "" : "", next: nx ? svLabel(nx) : "", mode: v.mode };
  }
  // «Порядок служіння» on the TV itself (Android and MSX): the same list, OK starts from any item
  function svPage(v) {
    var p = v.mode ? v.place : null;
    return '<div class="sb-r svp"><div class="eyebrow">' + (p ? "Служіння триває" : "Служіння сьогодні") + '</div><div class="h2">' + esc(v.title || "Порядок служіння") + '</div><div class="slist"><div class="slist-in" id="slist">' +
      v.items.map(function (it, i) { var l = svLabel(it), k = SV_KIND[it.kind] || ""; return '<button class="srow f' + (p && p.index === i ? " cur" : "") + '" data-act="svitem" data-arg="' + esc(it.id) + '" data-key="sv' + i + '"><div class="no">' + (i + 1) + '</div><div class="ti">' + esc(sc(l)) + '</div><div class="tag">' + (p && p.index === i ? "Зараз" : k === l ? "" : esc(k)) + "</div></button>"; }).join("") + "</div></div></div>";
  }

  // ------------------------------------------------------------------ settings from Church UA (screens.settings.look.kiosk)
  // A manager sets these per screen in Church UA; they win over the TV's own menu. restart_at restarts the app once.
  var REMOTE_KEYS = ["theme", "lyricFont", "start", "layout", "role", "big", "calm", "autosleep", "weekgive", "stream", "celebrations", "lobby", "motion", "presFull", "givebar", "alerts", "city", "overscan", "alertRegion", "tz"];
  function kioskRemote() { var f = S.feed, l = f && f.screen && f.screen.look; return l && isObj(l.kiosk) ? l.kiosk : null; }
  // KIOSK-TEXT-SIZE-01: `ts` in look.kiosk is the time Church UA saved the settings, not our text size of the same name. Taken for
  // the size it left every fitted line (verses, songs, titles) at the browser's 16 px. A size kept wrong by an older version goes too.
  if (S.prefs.ts != null && typeof S.prefs.ts !== "number") { delete S.prefs.ts; savePrefs(); }
  function applyRemoteSettings(f) {
    var l = f && f.screen && f.screen.look, k = l && isObj(l.kiosk) ? l.kiosk : null; if (!k) return;
    var changed = applyChurchDefaults(k); if (changed) applyLight();
    REMOTE_KEYS.forEach(function (key) { if (k[key] !== undefined && (k[key] !== null || key === "lobby") && S.prefs[key] !== k[key]) { S.prefs[key] = k[key]; changed = true; } });
    if (changed) { savePrefs(); document.body.classList.toggle("big", !!S.prefs.big); applyLook(); applyAmbient(); fit(); }
    if (k.restart_at && k.restart_at !== S.prefs.restartSeen) {
      var first = !S.prefs.restartSeen; S.prefs.restartSeen = k.restart_at; savePrefs();
      if (!first && Date.now() - Date.parse(k.restart_at) < 30 * 60000) { toast("Перезапуск за командою з Church UA"); setTimeout(restartNow, 2500); }
    }
  }
  // KIOSK-CHURCH-DEFAULT-01: what the church chooses for these is the starting point. A press on the TV or the phone wins until the
  // church changes its choice again (a plain copy would put a translation picked for tonight back within a minute)
  var CHURCH_DEFAULTS = ["bible", "songbook", "light"];
  function applyChurchDefaults(k) {
    var base = isObj(S.prefs.church) ? S.prefs.church : {}, hit = false;
    CHURCH_DEFAULTS.forEach(function (key) {
      var v = k[key]; if (typeof v !== "string" || !v || v.length > 80 || base[key] === v) return;
      base[key] = v; hit = true; S.prefs[key] = v;
      if (key === "songbook") { S.songs.book = v; store.set("book", v); }
    });
    if (hit) { S.prefs.church = base; savePrefs(); }
    return hit;
  }
  function restartNow() { if (NATIVE && NATIVE.restart) NATIVE.restart(); else location.reload(); }
  function feedInterval() {
    var f = S.feed, t = now(); if (!f) return FEED_POLL_MS;
    var ph = phaseInfo(f, t).phase; if (ph === "before" || ph === "during") return 20000;
    var occ = occurrences(f, t); for (var i = 0; i < occ.length; i++) if (t > occ[i][0] - 2 * 3600000 && t < occ[i][1] + 3600000) return 30000;
    // low data use: at night, or while the screen sleeps, a change can wait a few minutes
    var h = new Date(t).getHours(); if (h >= 23 || h < 6 || S.dimOn) return 5 * 60000;
    return FEED_POLL_MS;
  }

  // ------------------------------------------------------------------ health, updates, nightly restart
  var BOOTED = Date.now();
  // minutes an alert card has waited for its official end: a stuck one is seen in Church UA, not only in the hall
  function alertWait() { return AL.on && AL.awaiting && AL.at > 0 ? Math.max(0, Math.round((Date.now() - AL.at) / 60000)) : null; }
  function webModel() {
    var u = navigator.userAgent, tv = /Tizen/.test(u) ? "Samsung" : /Web0S|webOS/.test(u) ? "LG" : "";
    return (MSX ? "Media Station X" : /CrKey/.test(u) ? "Chromecast" : "Браузер") + (tv ? " · " + tv : "");
  }
  function reportHealth() {
    clearTimeout(timers.health);
    if (S.demo || S.phase !== "active" || !S.token) { later("health", reportHealth, 10 * 60000); return; }
    var dv = S.device || {}, us = {}; try { us = NATIVE && NATIVE.updateStatus ? JSON.parse(NATIVE.updateStatus()) : {}; } catch (e) { us = {}; }
    var body = { version: dv.version || (WEB_VER ? "web " + WEB_VER : "web"), build: dv.build || 0, www: us.www || "", model: dv.model || webModel(), android: dv.android || "", update: String(us.state || "").slice(0, 24), alert_wait_min: alertWait(), uptime_min: Math.round((Date.now() - BOOTED) / 60000), songs: Object.keys(S.songs.all || {}).length, role: role(), offline_min: S.offline ? Math.round((Date.now() - S.lastOk) / 60000) : 0 };
    http("POST", ORIGIN + "/api/public/v1/screen-health", { Authorization: "Screen " + S.token, "Content-Type": "application/json", Accept: "application/json" }, JSON.stringify(body)).then(function (r) {
      later("health", reportHealth, r.status === 200 && !AL.on ? 6 * 3600000 : 30 * 60000);
    });
  }
  window.__kioskUpdated = function () { S.updatePending = true; };
  function quietMoment() { var f = S.feed; return !S.live && !S.menu && S.screen !== "song" && (!f || ["weekday", "after"].indexOf(phaseInfo(f, now()).phase) >= 0 && !(S.cover && S.cover !== "dark")); }
  // KIOSK-ALERTS-UPDATE-01: an alert keeps updates away, but one that the source stopped listing over 30 minutes ago only waits for its end; it
  // is saved and shown again after the restart, and holding the update back kept the TV on the version with the mistake
  function alertBusy() { return !!AL.on && !(AL.awaiting && AL.at > 0 && Date.now() - AL.at > 30 * 60000); }
  function maintenance() {
    if (freshen(now()) && S.screen === "hall") renderHall();
    if (S.updatePending && quietMoment()) { S.updatePending = false; if (NATIVE && NATIVE.reloadUpdated) NATIVE.reloadUpdated(); return; }
    // a clean restart once a night (03:30–03:40) frees memory on boxes that run for weeks
    var m = minOfDay(now());
    if (m >= 210 && m < 220 && Date.now() - BOOTED > 20 * 3600000 && quietMoment() && !alertBusy()) restartNow();
  }
  setInterval(maintenance, 60000);
  // the congregation sees no remote hints: they fade 15 s after the last key, and come back on the next one
  setInterval(function () { if (S.menu && Date.now() - (S.lastKey || 0) > 90000) closeMenu(); }, 5000);
  applySeason(); setInterval(applySeason, 3600000);
  applyAmbient(); setInterval(applyAmbient, 300000);
  // tell the app shell when the room is watching, so a new app version waits for a quiet moment to install
  setInterval(function () {
    if (!window.KioskNative || !KioskNative.setBusy) return;
    var ph = S.feed && S.phase === "active" ? phaseInfo(S.feed, now()).phase : "";
    var b = S.screen !== "hall" || !!S.menu || !!S.quick || !!S.live || alertBusy() || /^(final|during|supper|offering)$/.test(ph) || document.body.classList.contains("s-pres") || document.body.classList.contains("s-presfull");
    try { KioskNative.setBusy(b); } catch (e) {}
  }, 20000);
  setInterval(function () { var q = (S.screen === "hall" || S.screen === "song") && !S.menu && Date.now() - (S.lastKey || 0) > 15000; if (document.body.classList.contains("quiet") !== q) document.body.classList.toggle("quiet", q); }, 2000);

  var ALERT_CREDIT = "<br>Дані про тривоги: alerts.in.ua";
  // KIOSK-ALERTS-DIAG-01: the last alert answer and the state on screen, so a photo of Settings explains a card
  function alertDiag() {
    var d = S.alDiag, a = AL || {};
    if (S.demo && Q.aldiag === "1") { d = { at: Date.now(), src: "Church UA", st: "ok · повні", n: 3, ended: 1, rows: ["red oblast Дніпропетровська область 12-15 08:03 ✓", "red raion Нікопольський район 12-18 16:15 –", "red hromada Марганецька територіальна громада 12-18 16:15 –"] };
      a = { on: true, src: "public", since: Date.parse("2026-12-15T08:03:00Z"), awaiting: true }; }
    var st = a.on ? "тривога з " + (a.since ? new Date(a.since).toISOString().slice(5, 16).replace("T", " ") + "Z" : "?") + " · " + (a.src || "?") + (a.uid ? " · uid " + a.uid : "") + (a.unavailable ? " · не оновлюється" : a.awaiting ? " · чекає відбою" : "") : "тривоги немає";
    var out = esc("На екрані: " + st);
    if (d) out += "<br>" + esc("Відповідь " + hhmm(d.at) + ": " + d.src + " · " + d.st + " · рядків " + d.n + (d.ended ? " · відбоїв " + d.ended : "")) +
      d.rows.map(function (r) { return "<br>· " + esc(r); }).join("");
    else out += "<br>Відповіді ще не було";
    // a focusable row, so the list scrolls to it on any screen size
    return '<button class="row f" data-act="aldiag"><span>Стан тривог<small class="al-diag">' + out + "</small></span></button>";
  }
  // MSX and a browser have no Android switches: say where the screen runs and how it updates
  // KIOSK-UPDATE-ROW-01: the newest version by hand. By itself the app waits for a quiet moment and asks once a day.
  var UPD = { until: 0 };
  function updateStat() { try { return JSON.parse(NATIVE.updateStatus()) || {}; } catch (e) { return {}; } }
  // the published version can be the older one: a TV that got the app by hand before churches.tools has it
  function laterVersion(a, b) {
    var x = String(a).split("."), y = String(b).split("."), i, d;
    for (i = 0; i < 3; i++) { d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (d) return d > 0; }
    return false;
  }
  function updateRow() {
    if (!NATIVE || !NATIVE.updateNow) return "";
    var u = updateStat(), s = String(u.state || ""), mine = (S.device || {}).version || "", newer = u.latest && laterVersion(u.latest, mine), at = u.checked ? " · перевірено о " + hhmm(u.checked) : "";
    var t = s === "load" && UPD.until > Date.now() ? "Завантажую " + esc(u.latest) + "…" : s === "ask" ? "Підтвердіть «Встановити» на телевізорі" : /^apk-fail/.test(s) ? "Не встановилося, спробуйте ще раз" : s === "error" ? "Немає зв’язку з churches.tools" + at : newer ? "Є версія " + esc(u.latest) : "Найновіша версія вже тут" + at;
    return '<button class="row f" data-act="appupdate"><span>Оновити застосунок<small>' + t + "</small></span></button>";
  }
  function updateApp() {
    if (alertBusy()) { toast("Триває тривога, оновлення зачекає"); return; }
    if (UPD.until > Date.now()) return;
    UPD.until = Date.now() + 90000; toast("Перевіряю оновлення…"); NATIVE.updateNow();
    (function look() {
      if (S.screen === "settings") renderSettings();
      if (Date.now() > UPD.until) return;
      if (/^(latest|ask|error|apk-fail)/.test(String(updateStat().state)) && Date.now() > UPD.until - 86000) { UPD.until = 0; if (S.screen === "settings") renderSettings(); return; }
      setTimeout(look, 1000);
    })();
  }
  function webDeviceCard() {
    var me = window.__msxEnv, where = MSX ? "Media Station X" + (me && me.platform ? " · " + me.platform + (me.year ? " (" + me.year + ")" : "") + (me.msx ? " · MSX " + me.msx : "") : "") : window.cast && window.cast.framework ? "Google Cast" : "Браузер";
    return '<div class="card glass"><h4>Пристрій</h4><div class="kv"><span>Де працює</span><b>' + where + '</b></div>' +
      '<div class="kv"><span>Оновлення</span><b>Саме, з churches.tools</b></div>' +
      (MSX ? '<div style="margin-top:18px;font-size:24px;color:var(--mute)">Вийти: на головному екрані натисніть «Назад» двічі. Запуск при ввімкненні телевізора налаштовують у самому MSX</div>' : "") +
      '<div class="menu-f" style="margin:18px 0 0">Church UA Екран ' + esc(WEB_VER || "web") + ALERT_CREDIT + '</div></div>';
  }
  function renderSettings() {
    if (menuPin() && !(S.unlockedUntil > Date.now())) { renderPinPad(); return; }
    S.unlockedUntil = Date.now() + 10 * 60000;
    loadSongsCache();
    setH($("foot"), '<div class="dots"></div><div class="hint"><span class="key">BACK</span>Назад</div>');
    var f = S.feed, dv = S.device || {}, sc = S.songs;
    var nSongs = sc.all ? Object.keys(sc.all).length : 0;
    var st = S.demo ? "Демо-режим" : S.phase === "active" ? (S.offline ? "Офлайн (збережені дані)" : "Під’єднано") : S.phase === "revoked" ? "Від’єднано в Church UA" : "Очікує під’єднання";
    var syncTxt = sc.sync === "run" ? "Завантаження… " + Math.round(100 * (sc.progress || 0)) + "%" : sc.sync === "badkey" ? '<span class="val-bad">Ключ не підходить</span>' : sc.sync === "fail" && !nSongs ? '<span class="val-bad">Помилка мережі</span>' : nSongs ? '<span class="val-ok">' + nSongs + " " + plural(nSongs, "пісня", "пісні", "пісень") + " офлайн</span>" + (sc.checkedAt ? '<small class="al-diag">' + (sc.sync === "fail" ? "Перевірка о " + hhmm(sc.checkedAt) + " не вдалася, працюють збережені" : "Перевірено о " + hhmm(sc.checkedAt) + (sc.last && (sc.last.miss + sc.last.changed) ? " · оновлено " + (sc.last.miss + sc.last.changed) : " · змін немає")) + " · щогодини</small>" : "") : "—";
    var col1 = '<div class="card glass"><h4>Екран</h4><div class="kv"><span>Стан</span><b>' + esc(st) + '</b></div><div class="kv"><span>Церква</span><b>' + esc(f ? f.congregation.name : "—") + '</b></div><div class="kv"><span>Назва екрана</span><b>' + esc(f ? f.screen.name : "—") + '</b></div><div class="kv"><span>Дані оновлено</span><b>' + (S.feedAt ? hhmm(S.feedAt) : "—") + "</b></div></div>" +
      '<div class="card glass"><h4>Дії</h4><button class="row f" data-act="unpair"><span>Під’єднати заново<small>Новий код для Church UA → Додати екран</small></span></button>' + (MSX ? "" : '<button class="row f" data-act="online"><span>Офіційний вигляд Church UA<small>churches.tools/tv з цим самим екраном</small></span></button>') + '<button class="row f" data-act="tour"><span>Підказки пульта<small>Які кнопки що роблять</small></span></button><button class="row f" data-act="code"><span>Презентація чи вікторина за кодом<small>Відкрити сторінку введення коду</small></span></button><button class="row f" data-act="toggle" data-arg="demo"><span>Демо-режим<small>Показати приклад без під’єднання</small></span><div class="tog' + (S.demo ? " on" : "") + '"></div></button></div>';
    var col2 = '<div class="card glass"><h4>Збірник</h4><div class="kv"><span>Пісні</span><b>' + syncTxt + '</b></div>' + (S.phase === "active" && (S.token || S.demo) ? '<div style="margin-top:18px;font-size:24px;color:var(--mute)">Пісні приходять з Church UA самі й зберігаються на екрані</div>' : '<div style="margin-top:18px;font-size:24px;color:var(--mute)">Екран ще не під’єднано. Можна ввести ключ збірника з Church UA</div><input id="keyinp" class="inp f" type="password" autocomplete="off" spellcheck="false" placeholder="Ключ збірника" value="' + esc(songsKey()) + '"><button class="row f" data-act="savekey" style="margin-top:10px"><span>Зберегти ключ і завантажити пісні</span></button>') + '<button class="row f" data-act="sync"><span>Оновити пісні зараз</span></button></div>' +
      (NATIVE ? '<div class="card glass"><h4>Пристрій</h4>' + updateRow() + '<button class="row f" data-act="toggle" data-arg="autostart"><span>Запуск при ввімкненні<small>Після вимкнення світла екран повернеться сам</small></span><div class="tog' + (dv.autostart !== false ? " on" : "") + '"></div></button><button class="row f" data-act="toggle" data-arg="home"><span>Режим кіоску (головний екран)<small>Кнопка «Додому» відкриває цей застосунок</small></span><div class="tog' + (dv.home ? " on" : "") + '"></div></button>' + secondRow() + '<button class="row f" data-act="syssettings"><span>Налаштування Android</span></button><button class="row f" data-act="exit"><span>Вийти із застосунку</span></button>' +
      '<div class="menu-f" style="margin:18px 0 0">Church UA Екран ' + esc(dv.version || "web") + (dv.model ? " · " + esc(dv.model) + " · Android " + esc(dv.android) : "") + ALERT_CREDIT + "</div></div>" : webDeviceCard());
    var trs = (store.get("bibletr") || {}).list, c = city(), startName = SCREENS[S.prefs.start || "hall"] || "Зал";
    var col1b = '<div class="card glass"><h4>Зал</h4>' +
      cycRow("start", "Перший екран", "Що показувати після ввімкнення", startName) +
      cycRow("layout", "Вигляд", "Що показувати між піснями", layoutName()) +
      cycRow("role", "Де стоїть екран", "Екрани церкви показують те саме одночасно", roleName()) +
      cycRow("city", "Місто", "Погода й тривоги області", S.prefs.city === "off" ? "Вимкнено" : c ? (c[1] || "Церква") + (S.prefs.city ? "" : c[0] === "place" ? " · з адреси церкви" : " (авто)") : "Додайте адресу в Church UA") +
      cycRow("alertRegion", "Область тривог", "Звідки брати повітряні тривоги", S.prefs.alertRegion === "off" ? "Вимкнено" : S.prefs.alertRegion ? S.prefs.alertRegion : (alertCity() ? alertCity()[4] + " · авто" : "Не знайдено")) +
      cycRow("tz", "Часовий пояс", "Годинник і розклад", S.prefs.tz ? TZ_NAMES[S.prefs.tz] || S.prefs.tz : "З профілю церкви") +
      togRow("alerts", "Повітряна тривога", "Тиха смуга без звуку, лише для вашої області", S.prefs.alerts !== false) + alertDiag() +
      togRow("calm", "Тихі моменти", "Під час Спомину й пожертви лише спокійний екран", S.prefs.calm !== false) +
      togRow("autosleep", "Автосон між служіннями", "Гасне після служіння, прокидається за годину до наступного", S.prefs.autosleep !== false) +
      cycRow("stream", "Трансляція YouTube", "Коли церква веде трансляцію в Church UA", { video: "Відео на весь екран", badge: "Значок і QR-код", off: "Не показувати" }[streamPref()]) +
      cycRow("theme", "Кольори", "Золото або колір церкви з Church UA", theme() === "church" ? (brandColor() ? "Колір церкви" : "Колір церкви (не задано)") : "Золото") +
      cycRow("lyricFont", "Шрифт пісень і Писання", "Класичний або простий без зарубок", S.prefs.lyricFont === "sans" ? "Простий" : "Класичний") +
      cycRow("light", "Світло залу", "Світлий екран для залу з денним світлом", lightPref() === "day" ? "Світлий" : lightPref() === "auto" ? "Авто: світлий 9:00–17:00" : "Темний") +
      cycRow("motion", "Рух", "Свята й погода у фоні; під час пісень фон стоїть", motion() === "cine" ? "Кінематографічний" : "Тихо живий") +
      togRow("presFull", "Слайди проповіді на весь екран", "Без заголовка й годинника. Можна перемкнути з телефону", !!S.prefs.presFull) +
      togRow("celebrations", "Дні народження й річниці", "Лише день і місяць, без року. Хто бачить — у Church UA", S.prefs.celebrations !== "off") +
      (S.prefs.lobby ? '<div class="kv" style="margin:6px 0 4px"><span>Плейлист вестибюлю</span><b>з Church UA</b></div>' : "") +
      togRow("givebar", "Смуга збору коштів", "Скільки зібрано з потрібної суми, плавно наповнюється", S.prefs.givebar !== false) +
      togRow("weekgive", "QR пожертви на розкладі", "Смуга з QR-кодом унизу сторінки «Розклад»", S.prefs.weekgive !== false) +
      togRow("big", "Великий шрифт і контраст", "Для старших братів і сестер", !!S.prefs.big) +
      cycRow("overscan", "Поля екрана", "Якщо краї обрізані на цьому телевізорі", (S.prefs.overscan || 0) + "%") +
      cycRow("bible", "Переклад Біблії", "Для Писання на екрані" + (trs ? "" : " · список з’явиться з інтернетом"), trName()) +
      (books().length > 1 ? cycRow("songbook", "Основний збірник", "Перший тут і на пульті", myBook() ? myBook().title : "Не вибрано") : "") +
      '<button class="row f" data-act="go" data-arg="remote"><span>Пульт з телефону<small>Код для телефону ведучого пісні</small></span><b class="val">›</b></button></div>';
    var di = col1.indexOf('<div class="card glass"><h4>Дії</h4>');
    col2 += col1.slice(di); col1 = col1b + col1.slice(0, di);
    // KIOSK-SET-STILL-01: a changed value is written into the page that is already there. Drawing the page anew threw it back to the top
    // and rolled it down to the row again: every press of OK made the whole page jump.
    var html = '<div class="slide on scroll" data-k="settings"><div class="set"><div class="set-col">' + col1 + '</div><div class="set-col">' + col2 + "</div></div></div>";
    var was = $("main").firstElementChild, fresh = document.createElement("div"); fresh.innerHTML = html;
    if (was && was.getAttribute("data-k") === "settings" && $("main").children.length === 1 && sameTree(was, fresh.firstElementChild)) return;
    var keep = focusedKey(), top = was && was.getAttribute("data-k") === "settings" ? was.scrollTop : 0;
    $("main").innerHTML = html;
    if (top) $("main").firstElementChild.scrollTop = top;
    if (!restoreFocus(keep)) focusFirst();
  }

  // brings `a` (on the screen) to `b` (just built) without replacing a single element; false when the two are not the same shape
  function sameShape(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName || a.childNodes.length !== b.childNodes.length) return false;
    if (a.nodeType === 1 && (a.getAttribute("data-act") !== b.getAttribute("data-act") || a.getAttribute("data-arg") !== b.getAttribute("data-arg"))) return false;
    for (var i = 0; i < a.childNodes.length; i++) if (!sameShape(a.childNodes[i], b.childNodes[i])) return false;
    return true;
  }
  function sameTree(a, b) {
    if (!sameShape(a, b)) return false;
    (function walk(x, y) {
      if (x.nodeType === 3) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; return; }
      if (x.nodeType !== 1) return;
      var c = String(y.getAttribute("class") || "") + (/(^| )focus( |$)/.test(x.getAttribute("class") || "") ? " focus" : ""); if (c !== (x.getAttribute("class") || "")) x.setAttribute("class", c);
      var st = y.getAttribute("style"); if (st != null && st !== x.getAttribute("style")) x.setAttribute("style", st);
      for (var i = 0; i < x.childNodes.length; i++) walk(x.childNodes[i], y.childNodes[i]);
    })(a, b);
    return true;
  }
  function cycRow(k, t, sub, val) { return '<button class="row f" data-act="cycle" data-arg="' + k + '"><span>' + esc(t) + "<small>" + esc(sub) + '</small></span><b class="val">' + esc(val) + "\u00a0›</b></button>"; }
  function togRow(k, t, sub, on) { return '<button class="row f" data-act="toggle" data-arg="' + k + '"><span>' + esc(t) + "<small>" + esc(sub) + '</small></span><div class="tog' + (on ? " on" : "") + '"></div></button>'; }
  function cyclePref(k) {
    function nextOf(list, cur) { var i = list.indexOf(cur); return list[(i + 1) % list.length]; }
    if (k === "start") S.prefs.start = nextOf(["hall", "songs", "week", "events", "give"], S.prefs.start || "hall");
    else if (k === "light") { S.prefs.light = nextOf(["dark", "day", "auto"], lightPref()); savePrefs(); applyLight(); renderSettings(); return; }
    else if (k === "motion") { S.prefs.motion = motion() === "cine" ? "calm" : "cine"; savePrefs(); applyAmbient(); H.sig = ""; renderSettings(); setTimeout(frameGuard, 8000); return; }
    else if (k === "stream") { S.prefs.stream = nextOf(["badge", "video", "off"], streamPref()); savePrefs(); renderSettings(); renderChrome(); return; }
    else if (k === "overscan") { S.prefs.overscan = nextOf([0, 2, 4, 6], S.prefs.overscan || 0); savePrefs(); fit(); renderSettings(); return; }
    else if (k === "theme") { S.prefs.theme = theme() === "church" ? "gold" : "church"; savePrefs(); applyLook(); H.sig = ""; renderSettings(); return; }
    else if (k === "lyricFont") { S.prefs.lyricFont = S.prefs.lyricFont === "sans" ? "serif" : "sans"; savePrefs(); applyLook(); renderSettings(); return; }
    else if (k === "layout") S.prefs.layout = nextOf(LAYOUTS.map(function (r) { return r[0]; }), layout());
    else if (k === "role") S.prefs.role = nextOf(ROLES.map(function (r) { return r[0]; }), role());
    else if (k === "alertRegion") { S.prefs.alertRegion = nextOf([""].concat(OBLAST_STEMS.map(function (o) { return o[1]; })).concat(["м. Київ", "off"]), S.prefs.alertRegion || ""); savePrefs(); AL = { on: false }; pollAlert(); renderSettings(); return; }
    else if (k === "tz") { S.prefs.tz = nextOf(["", "Europe/Kyiv", "Europe/Warsaw", "Europe/Berlin", "Europe/London", "America/New_York", "America/Chicago", "America/Los_Angeles"], S.prefs.tz || ""); savePrefs(); renderSettings(); renderChrome(); return; }
    else if (k === "city") { S.prefs.city = nextOf([""].concat(CITIES.map(function (c) { return c[0]; })).concat(["off"]), S.prefs.city || ""); WX = null; pollWeather(); pollAlert(); }
    else if (k === "bible" && trLangs().length && !S.demo) { openTrMenu(); return; }
    else if (k === "bible") { var l = ((store.get("bibletr") || {}).list || []).map(function (x) { return x[0]; }); if (!l.length) { loadTranslations(); toast("Потрібен інтернет, щоб отримати переклади"); return; } S.prefs.bible = nextOf(l, trId()); }
    else if (k === "songbook") { var bl = books().map(function (b) { return b.id; }); setMyBook(nextOf(bl, S.prefs.songbook)); return; }
    savePrefs(); renderSettings();
  }

  // ------------------------------------------------------------------ navigation
  var SCREENS = { hall: "Зал", order: "Порядок служіння", songs: "Збірник", bible: "Біблія", week: "Розклад", events: "Події", give: "Пожертва", poll: "Опитування", remote: "Пульт з телефону", settings: "Налаштування" };
  function go(screen) {
    if (screen !== "remote" || !S.micOpening) S.micPage = null;
    S.screen = screen; if (screen !== "hall") { document.body.classList.remove("s-calm"); document.body.classList.remove("s-pres"); document.body.classList.remove("s-presfull"); document.body.classList.remove("s-quiz"); document.body.classList.remove("s-deck"); } closeMenu(true);
    $("urgent").hidden = true;
    renderScreen(true);
  }
  function renderScreen(fresh) {
    renderChrome();
    if (S.screen === "hall") { if (fresh) { $("main").innerHTML = ""; H.sig = ""; } renderHall(true); }
    else if (S.screen === "songs") renderSongs();
    else if (S.screen === "song") renderSong();
    else if (S.screen === "bible") renderBible(!fresh);
    else if (S.screen === "settings") renderSettings();
    else if (S.screen === "remote") renderRemote();
    else renderPage(S.screen);
  }
  function render() { renderScreen(false); }

  var ICONS = {
    hall: '<path d="M3 5h18v11H3zM8 20h8M12 16v4"/>', order: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>', songs: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    week: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>', events: '<path d="M12 2l3 7h7l-5.5 4.5 2 7.5L12 16.5 5.5 21l2-7.5L2 9h7z"/>',
    give: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>', poll: '<path d="M18 20V10M12 20V4M6 20v-6"/>',
    bible: '<path d="M4 19.5V5a2.5 2.5 0 0 1 2.5-2.5H20v19H6.5A2.5 2.5 0 0 1 4 19.5zM4 19a2.5 2.5 0 0 1 2.5-2.5H20M12.5 5.5v7M10 8h5"/>',
    mic: '<rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7"/>',
    remote: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>', online: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>', settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
  };
  function icon(k) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[k] || "") + "</svg>"; }
  function openMenu() {
    if (S.menu) return;
    S.menu = true; renderCover();
    var hasPoll = S.feed && (activePoll(S.feed, now()) || (S.live && S.live.kind === "poll"));
    var items = ["hall", "order", "songs", "bible", "week", "events", "give"].concat(hasPoll ? ["poll"] : []).concat(MSX ? ["remote", "settings"] : ["remote", "online", "settings"]); // in MSX leaving the page would close the plugin
    var m = $("menu");
    m.innerHTML = '<div class="menu-h">' + logoHtml() + "<div><b>" + esc(churchName()) + "</b><span>Church UA Екран</span></div></div>" +
      items.map(function (k) { return '<button class="mi f' + (S.screen === k ? " cur" : "") + '" data-act="' + (k === "online" ? "online" : "go") + '" data-arg="' + k + '">' + icon(k) + (k === "online" ? "Church UA онлайн" : SCREENS[k]) + "</button>"; }).join("") +
      '<div class="sp"></div><div class="menu-f">' + (MSX ? BACK_KEY + "Закрити меню" : "◀ BACK — закрити меню") + "</div>";
    m.hidden = false;
    var scrim = document.createElement("div"); scrim.className = "scrim"; scrim.id = "scrim"; scrim.setAttribute("data-act", "closemenu");
    $("stage").insertBefore(scrim, m);
    var cur = m.querySelector(".mi.cur") || m.querySelector(".mi");
    setFocus(cur);
  }
  // with other languages on, a press per edition is too many: the whole list, a column per language
  function openTrMenu() {
    if (S.menu) return;
    var l = trList(), h = ["uk", "en", "ru"].map(function (g) {
      var x = l.filter(function (t) { return (t[3] || "uk") === g; });
      return x.length ? '<h5>' + TR_LANGS[g] + "</h5>" + x.map(function (t) { return '<button class="mi f' + (t[0] === trId() ? " cur" : "") + '" data-act="settr" data-arg="' + esc(t[0]) + '">' + esc(t[1]) + "</button>"; }).join("") : "";
    });
    S.menu = true; renderCover();
    var m = $("menu"); m.className = "menu wide";
    m.innerHTML = '<div class="h2">Переклад Біблії</div><div class="tr-c"><div>' + h[0] + "</div><div>" + h[1] + h[2] + '</div></div><div class="sp"></div><div class="menu-f">' + (MSX ? BACK_KEY + "Назад до налаштувань" : "BACK — назад до налаштувань") + "</div>";
    m.hidden = false;
    var scrim = document.createElement("div"); scrim.className = "scrim"; scrim.id = "scrim"; scrim.setAttribute("data-act", "closemenu");
    $("stage").insertBefore(scrim, m);
    setFocus(m.querySelector(".mi.cur") || m.querySelector(".mi"));
  }
  function closeMenu(silent) {
    if (!S.menu) return;
    S.menu = false; var wide = $("menu").className === "menu wide"; $("menu").hidden = true; $("menu").className = "menu"; var sc = $("scrim"); if (sc) sc.parentNode.removeChild(sc);
    if (!silent) { renderCover(); if (!(wide && restoreFocus("cycle|bible|"))) focusFirst(); }
  }

  // focus: one virtual focus that a TV remote moves by geometry
  var focused = null;
  function layer() { return S.menu ? $("menu") : S.dock ? $("dock") : $("main"); }
  function focusables() { var l = layer(); return l ? Array.prototype.slice.call(l.querySelectorAll(".slide.on .f, .menu .f, .dock .f")).filter(function (e) { return e.offsetParent !== null; }) : []; }
  var chipT;
  function chipInView(el) {
    var row = el.parentNode, k = scaleK || 1, x = (el.getBoundingClientRect().left - row.getBoundingClientRect().left) / k + row.scrollLeft, l = x - 14, r = x + el.offsetWidth + 80;
    if (el === row.firstElementChild || (el.previousElementSibling && el.previousElementSibling === row.firstElementChild && r <= row.clientWidth)) l = 0;
    if (l < row.scrollLeft) row.scrollLeft = l; else if (r > row.scrollLeft + row.clientWidth) row.scrollLeft = r - row.clientWidth;
    chipsEdge(row);
  }
  function chipsEdge(row) { if (row) { row.classList.toggle("more", row.scrollWidth - row.scrollLeft - row.clientWidth > 4); row.classList.toggle("lmore", row.scrollLeft > 4); } }
  function setFocus(el) {
    if (focused && focused !== el) focused.classList.remove("focus");
    focused = el || null;
    if (!el) return;
    el.classList.add("focus");
    // a TV keyboard opens only when OK is pressed on a field, not when the focus passes over it
    if (el.tagName === "INPUT") { if (S.touch) el.focus(); } else if (document.activeElement && document.activeElement.tagName === "INPUT") document.activeElement.blur();
    keepVisible(el);
    if (el.parentNode && el.parentNode.classList && el.parentNode.classList.contains("chips")) {
      chipInView(el);
      // a tab shows its songs as soon as it has the focus, the way TV tabs do
      clearTimeout(chipT); var arg = el.getAttribute("data-arg");
      if (!S.touch && arg && arg !== S.songs.book) chipT = setTimeout(function () { if (focused === el && S.screen === "songs") { setBook(arg); renderSongs(true); } }, 300);
    }
    var sc = el.parentNode; while (sc && sc.classList && !sc.classList.contains("scroll")) sc = sc.parentNode;
    if (sc && sc.classList && sc.classList.contains("scroll")) {
      // only this page scrolls: scrollIntoView also pushed the whole stage up by its bottom margin on the last rows
      var er = el.getBoundingClientRect(), br = sc.getBoundingClientRect(), to = Math.max(0, sc.scrollTop + (er.top + er.height / 2 - br.top - br.height / 2) / (scaleK || 1));
      try { sc.scrollTo({ top: to, behavior: "smooth" }); } catch (e2) { sc.scrollTop = to; }
    }
  }
  function focusFirst(sel) {
    var l = layer(); if (!l) return;
    var el = (sel && l.querySelector(".slide.on " + sel)) || focusables()[0];
    setFocus(el || null);
  }
  function focusedKey() { return focused && focused.parentNode ? (focused.getAttribute("data-act") || "") + "|" + (focused.getAttribute("data-arg") || "") + "|" + (focused.id || "") : null; }
  function restoreFocus(k) {
    if (!k) return false; var p = k.split("|"), list = focusables();
    for (var i = 0; i < list.length; i++) if ((list[i].getAttribute("data-act") || "") === p[0] && (list[i].getAttribute("data-arg") || "") === p[1] && (list[i].id || "") === p[2]) { setFocus(list[i]); return true; }
    return false;
  }
  function keepVisible(el) {
    var inner = $("slist"); if (!inner || !inner.contains(el)) return;
    var box = inner.parentNode.getBoundingClientRect(), r = el.getBoundingClientRect(), k = scaleK || 1;
    var cur = SB.top || 0;
    if (r.bottom > box.bottom - 8) cur += (r.bottom - box.bottom) / k + 120;
    else if (r.top < box.top + 8) cur -= (box.top - r.top) / k + 120;
    SB.top = Math.max(0, cur); inner.style.transform = "translate3d(0," + (-SB.top) + "px,0)";
  }
  function move(dir) {
    var list = focusables(); if (!list.length) return false;
    if (!focused || list.indexOf(focused) < 0) { setFocus(list[0]); return true; }
    var a = focused.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2, best = null, bs = 1e9;
    for (var i = 0; i < list.length; i++) {
      var e = list[i]; if (e === focused) continue;
      var b = e.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2, dx = bx - ax, dy = by - ay, main, off;
      if (dir === "up") { if (b.bottom > a.top + 4) continue; main = -dy; off = Math.abs(dx); }
      else if (dir === "down") { if (b.top < a.bottom - 4) continue; main = dy; off = Math.abs(dx); }
      else if (dir === "left") { if (b.right > a.left + 4) continue; main = -dx; off = Math.abs(dy); }
      else { if (b.left < a.right - 4) continue; main = dx; off = Math.abs(dy); }
      var sc = main + off * 2.2; if (sc < bs) { bs = sc; best = e; }
    }
    if (best) { setFocus(best); return true; }
    // nothing more to focus that way (an info card below the last button): scroll the page itself so it can be read
    var sc0 = focused.closest ? focused.closest(".slide.scroll") : null;
    if (sc0 && (dir === "down" || dir === "up")) { var before = sc0.scrollTop; sc0.scrollTop += dir === "down" ? 420 : -420; return sc0.scrollTop !== before; }
    return false;
  }

  // ------------------------------------------------------------------ actions
  function act(name, arg, el) {
    if (name === "go") { if (arg === "bible") openBible(); else go(arg); }
    else if (name === "bible") bibleAct(arg);
    else if (name === "svitem") svItem(arg);
    else if (name === "closemenu") closeMenu();
    // «Писання» with a text already on the screen, or with none to show, is a wish to choose one
    else if (name === "cover" && arg === "word" && (S.cover === "word" || !(S.wordRef || sermonRef(S.feed)))) openBible();
    else if (name === "cover") setCoverTo(arg);
    else if (name === "mic") micPress();
    else if (name === "quick") quickOpen("");
    else if (name === "textsize") { textSize(+arg); dockTimer(); }
    else if (name === "song") openSong(arg, null, S.screen === "songs" && !S.songs.typed && el && el.getAttribute("data-i") != null ? colOf(S.songs.book, arg, +el.getAttribute("data-i")) : null);
    else if (name === "book") { setBook(arg); renderSongs(true); }
    else if (name === "digit") { if (S.songs.typed.length < 4) S.songs.typed += arg; SB.top = 0; renderSongs(true); }
    else if (name === "clear") { S.songs.typed = ""; renderSongs(true); }
    else if (name === "opennum") openSongNumber();
    else if (name === "startset") { var l0 = currentList(); SB.list = l0; if (l0[0]) openSong(l0[0].id); }
    else if (name === "unpair") { S.demo = false; S.prefs.demo = false; savePrefs(); unpair(); go("hall"); }
    else if (name === "tour") { go("hall"); startTour(TOUR_MS); }
    else if (name === "demo") { S.prefs.demo = true; savePrefs(); stopAll(); S.demo = true; startDemo(); go("hall"); toast("Демо-режим · вимкнути в Налаштуваннях"); }
    else if (name === "online") openOnline();
    else if (name === "code") openUrl(ORIGIN + "/screen?view=code");
    else if (name === "savekey") { var v = ($("keyinp") || {}).value || ""; v = v.trim(); S.prefs.songsKey = v; savePrefs(); S.songs.all = {}; S.songs.index = null; S.songs.sync = null; if (v) syncSongs(true); else { store.set("songs", null); renderSettings(); } }
    else if (name === "sync") syncSongs(true);
    else if (name === "cycle") cyclePref(arg);
    else if (name === "settr") { closeMenu(); setTr(arg); }
    else if (name === "welcomed") { S.prefs.welcomed = true; savePrefs(); renderPair(); }
    else if (name === "pin") { pinKey(arg); }
    else if (name === "micnew") { micRoomEnd(true); renderRemote(); toast("Новий код: старі телефони від’єднано"); }
    else if (name === "newpin" && relayOn()) { sessionsForget(); relayStop(); store.set("relay", null); relayKey(true); renderRemote(); toast("Новий код: старі телефони від’єднано"); }
    else if (name === "newpin") { sessionsForget(); micRoomEnd(true); if (NATIVE && NATIVE.remoteRotate) NATIVE.remoteRotate(); renderRemote(); toast("Новий PIN: старі телефони від’єднано"); }
    else if (name === "aldiag") { pollAlert(); setTimeout(renderSettings, 1500); }
    else if (name === "appupdate") { if (NATIVE && NATIVE.updateNow) updateApp(); }
    else if (name === "syssettings") { if (NATIVE && NATIVE.openSettings) NATIVE.openSettings(); }
    else if (name === "exit") { if (NATIVE && NATIVE.exit) NATIVE.exit(); else toast("Лише в застосунку Android"); }
    else if (name === "toggle") {
      if (arg === "demo") { if (S.demo) { S.prefs.demo = false; savePrefs(); S.demo = false; S.feed = null; S.live = null; stopAll(); start(); toast("Демо вимкнено"); } else act("demo"); renderSettings(); return; }
      if (arg === "alerts" || arg === "calm" || arg === "autosleep" || arg === "weekgive" || arg === "givebar") { S.prefs[arg] = S.prefs[arg] === false; savePrefs(); if (arg === "alerts") pollAlert(); renderSettings(); return; }
      if (arg === "presFull") { S.prefs.presFull = !S.prefs.presFull; savePrefs(); renderSettings(); return; }
      if (arg === "celebrations") { S.prefs.celebrations = S.prefs.celebrations === "off" ? "all" : "off"; savePrefs(); H.sig = ""; renderSettings(); return; }
      if (arg === "big") { S.prefs.big = !S.prefs.big; savePrefs(); document.body.classList.toggle("big", S.prefs.big); renderSettings(); return; }
      if (!NATIVE) { toast("Лише в застосунку Android"); return; }
      if (arg === "autostart") { var on = !(S.device.autostart !== false); NATIVE.setAutostart(on); S.device.autostart = on; if (on && S.device.overlay === false) toast("Дозвольте «Показ поверх інших застосунків» — тоді екран стартує сам"); }
      if (arg === "second") { var si = secondInfo(); NATIVE.setSecond(!si.on); toast(!si.on ? (si.present ? "Другий екран показує ведучого співу" : "Під’єднайте другий екран до HDMI") : "Другий екран повторює зал"); }
      if (arg === "home") { S.device.home = NATIVE.setHome(!S.device.home); if (S.device.home) toast("Виберіть «Church UA Екран» як головний застосунок"); }
      renderSettings();
    }
  }
  function secondInfo() { try { return NATIVE && NATIVE.secondInfo ? JSON.parse(NATIVE.secondInfo()) : null; } catch (e) { return null; } }
  function secondRow() {
    var si = secondInfo(); if (!si) return "";
    return '<button class="row f" data-act="toggle" data-arg="second"><span>Другий екран для ведучого співу<small>' + (si.present ? "Під’єднано: наступний куплет і початкова нота" : "Якщо до приставки під’єднано другий монітор") + '</small></span><div class="tog' + (si.on ? " on" : "") + '"></div></button>';
  }
  function openUrl(u) { if (NATIVE && NATIVE.openWeb) NATIVE.openWeb(u); else window.open(u, "_blank"); }
  function openOnline() {
    closeMenu(true);
    if (S.demo || !S.token) { openUrl(ORIGIN + "/tv"); return; }
    openUrl(ORIGIN + "/tv#t=" + S.token);
  }
  function savePrefs() { store.set("prefs", S.prefs); }
  var toastT;
  function toast(msg) { var t = $("toast"); t.textContent = msg; t.hidden = false; t.style.animation = "none"; t.offsetWidth; t.style.animation = ""; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200); }

  // ------------------------------------------------------------------ keys, remote, touch
  var okDown = 0, okLong = false;
  document.addEventListener("keyup", function (e) {
    if ((e.key === "Enter" || e.keyCode === 13 || e.keyCode === 23) && S.screen === "song" && !S.menu && !S.quick && !okLong && okDown && !(S.quickAutoAt && Date.now() - S.quickAutoAt < 1500)) { songStep(1, true); }
    if (e.key === "Enter" || e.keyCode === 13) { okDown = 0; okLong = false; }
  });
  var capT;
  function capFocus(on, why) {
    // a trail for TV checks over DevTools (window.__capLog): who turned the capsule focus on or off, and when
    (window.__capLog = window.__capLog || []).push([Date.now(), on, why || ""]); if (window.__capLog.length > 40) window.__capLog.shift();
    S.capFocus = on; S.capAt = on ? Date.now() : 0; clearTimeout(capT);
    var c = $("top").querySelector(".capsule"); if (c) c.classList.toggle("focus", on);
    if (on) capT = setTimeout(function () { capFocus(false, "timeout"); }, 12000);
  }
  function back() {
    if (S.quick) { quickClose(); return; }
    if (S.capFocus) { capFocus(false, "back"); return; }
    if (S.dock) { closeDock(); return; }
    if (S.menu) { closeMenu(); return; }
    if (S.screen === "hall" && S.cover && S.returnSong) { backToSong(); return; }
    if (S.screen === "hall" && S.cover) { setCoverTo("auto"); return; }
    if (S.screen === "song") { go("songs"); return; }
    if (S.screen === "bible") { bibleUp(); return; }
    if (S.screen === "songs" && S.songs.typed) { S.songs.typed = ""; renderSongs(true); return; }
    if (S.screen === "remote" && S.micPage) { micDone(); return; }
    if (S.screen !== "hall") { go("hall"); return; }
    // opened from Luma's «Церква» or the TV's app row: Back twice returns there; a hall kiosk keeps its menu on Back
    var leave = false; try { leave = !!(NATIVE && NATIVE.canLeave && NATIVE.canLeave()); } catch (e) {}
    if (leave) {
      if (S.leaveAt && Date.now() - S.leaveAt < 4000) { S.leaveAt = 0; try { NATIVE.exit(); } catch (e) {} return; }
      S.leaveAt = Date.now(); toast("Натисніть «Назад» ще раз, щоб вийти"); return;
    }
    // Media Station X: twice «Назад» on the main screen leaves (one press only says so, never by accident in a service)
    if (MSX && window.__msxExit) {
      if (S.leaveAt && Date.now() - S.leaveAt < 4000) { S.leaveAt = 0; window.__msxExit(); return; }
      S.leaveAt = Date.now(); toast("Натисніть «Назад» ще раз, щоб вийти"); return;
    }
    openMenu();
  }
  window.__kioskBack = back;
  window.__kioskMenu = function () { if (S.menu) closeMenu(); else openMenu(); };
  window.__kioskPing = function () { return "ok"; };
  // MSX-LIVE: msx.js picks what a colour key means from this (a list or menu open, or the hall).
  // Not __kioskState: that one is the phone remote's JSON string.
  window.__kioskData = function () { return { feed: S.feed, extras: S.extras }; }; // tests and adb inspection only
  window.__kioskUi = function () { return { screen: S.screen, menu: !!S.menu, quick: !!S.quick, dock: !!S.dock }; };
  window.__kioskResume = function () { render(); };
  // MSX: the TV came back from standby or the network returned: fresh content now, not at the next poll
  window.__kioskFresh = function () { if (S.phase === "active" && !S.demo) { later("feed", pollFeed, 300); later("live", pollLive, 100); } render(); };
  window.__kioskCover = function (c) { setCoverTo(c); };

  document.addEventListener("keydown", function (e) {
    var k = e.key, code = e.keyCode;
    S.lastKey = Date.now(); document.body.classList.remove("quiet");
    if (S.dimOn) { e.preventDefault(); wake(); return; }
    if (tourOn() && S.screen === "hall" && !S.menu) { e.preventDefault(); if (!e.repeat) endTour(); return; }
    var inInput = document.activeElement && document.activeElement.tagName === "INPUT";
    if (k === "Escape" || k === "GoBack" || k === "BrowserBack" || code === 4) { e.preventDefault(); back(); return; }
    if (k === "ContextMenu" || code === 82 || (k === "m" && !inInput)) { e.preventDefault(); window.__kioskMenu(); return; }
    var dir = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Up: "up", Down: "down", Left: "left", Right: "right" }[k] || { 38: "up", 40: "down", 37: "left", 39: "right" }[code];
    var isOk = k === "Enter" || code === 13 || code === 23;
    // the song opened itself a moment ago: an OK pressed «to confirm» must not also act on the next screen
    if (isOk && !S.dock && S.quickAutoAt && Date.now() - S.quickAutoAt < 1500) { e.preventDefault(); okDown = 0; return; }
    var digit = /^[0-9]$/.test(k) ? k : (code >= 48 && code <= 57 ? String(code - 48) : code >= 96 && code <= 105 ? String(code - 96) : null);
    if (S.quick) {
      e.preventDefault();
      if (digit) { S.quick.pad = 11; quickKey(digit); } else if (dir) quickPad(dir); else if (isOk && !e.repeat) quickPress(); else if (k === "Backspace" || k === "Delete") { S.quick.typed = S.quick.typed.slice(0, -1); renderQuick(); quickTimer(); }
      return;
    }
    if (S.dock) {
      if (digit) { closeDock(); }
      else {
        e.preventDefault(); dockTimer();
        if (dir === "left" || dir === "right") { move(dir); return; }
        if (dir === "up") { closeDock(); return; }
        if (isOk && !e.repeat && focused) activate(focused);
        return;
      }
    }
    if (inInput) { if (isOk) { e.preventDefault(); act("savekey"); } else if (dir === "up" || dir === "down") { e.preventDefault(); move(dir); } return; }

    if (!S.menu && S.screen === "song") {
      if (dir === "left" || dir === "right") { e.preventDefault(); songStep(dir === "right" ? 1 : -1); return; }
      // ▲▼ open the covers (Церква, Молитва, Темно…) with A−/A+ for the words; BACK on a cover returns to this verse
      if (dir === "up" || dir === "down") { e.preventDefault(); if (S.phase === "active") openDock(); else { SONG.size = clamp(SONG.size + (dir === "up" ? 1 : -1), -3, 4); S.prefs.songSize = SONG.size; savePrefs(); renderSong(); } return; }
      if (isOk) {
        e.preventDefault();
        if (!e.repeat) { okDown = Date.now(); okLong = false; }
        else if (!okLong && Date.now() - okDown > 600) { okLong = true; quickOpen(""); }
        return;
      }
      if (digit) { e.preventDefault(); quickOpen(digit); return; }
    }
    if (!S.menu && S.screen === "hall" && S.phase === "active") {
      if (dir === "left" || dir === "right") { e.preventDefault(); var dd = dir === "right" ? 1 : -1; if (S.cover === "word" && wordNow()) { scriptureStep(dd); return; } if (S.cover === "ann") { annStep(dd); return; } if (svHere()) { svStep(dd); return; } if (S.live && S.live.kind === "scripture" && !S.cover && scripturePage(dd)) return; nextSlide(dd); return; }
      if (digit) { e.preventDefault(); quickOpen(digit); return; }
      // ▲ reaches the «Пісня №» capsule by the clock; OK there opens the number pad, ▼ leaves it
      if (dir === "up" && !S.capFocus && $("top").querySelector(".capsule")) { e.preventDefault(); capFocus(true, "up"); return; }
      if (S.capFocus && (dir === "down" || dir === "up")) { e.preventDefault(); if (e.repeat || Date.now() - S.capAt < 500) return; capFocus(false, "key-" + dir + (e.repeat ? "-repeat" : "")); return; }
      if ((S.capFocus || (S.capAt && Date.now() - S.capAt < 12000)) && isOk && !e.repeat) { e.preventDefault(); S.capAt = 0; quickOpen(""); return; }
      if (dir === "down") { e.preventDefault(); openDock(); return; }
      // over Scripture OK chooses the next passage; the menu stays one BACK away
      if (isOk && !e.repeat && S.cover === "word") { e.preventDefault(); openBible(); return; }
      if (isOk && !e.repeat && S.cover === "ann" && annAll(S.feed).length > 1) { e.preventDefault(); annRotate(!annAuto()); return; }
      if (isOk && !e.repeat) { e.preventDefault(); openMenu(); return; }
    }
    // «OK Меню» holds on every page with nothing to choose (Розклад, Події, Пожертва), not only in the hall
    if (!S.menu && isOk && !e.repeat && !focused) { e.preventDefault(); openMenu(); return; }
    if (!S.menu && S.screen === "bible" && digit) { e.preventDefault(); bibleDigit(digit); return; }
    if (!S.menu && S.screen === "songs" && digit) { e.preventDefault(); act("digit", digit); return; }
    if (!S.menu && S.screen === "settings" && digit && $("main").querySelector('[data-k="pin"]')) { e.preventDefault(); pinKey(digit); return; }
    if (dir) { e.preventDefault(); move(dir); return; }
    if (isOk) { e.preventDefault(); if (!e.repeat && focused) { okDown = 0; activate(focused); } return; }
  });
  function activate(el) { var a = el.getAttribute("data-act"); if (a) act(a, el.getAttribute("data-arg"), el); else if (el.tagName === "INPUT") el.focus(); }

  document.addEventListener("click", function (e) {
    // Android TV turns OK into a click on whatever the WebView itself focused; the remote is handled on keydown
    if (e.detail === 0 && !S.touch) { e.preventDefault(); return; }
    var el = e.target; while (el && el !== document && !el.getAttribute("data-act")) el = el.parentNode;
    if (el && el !== document) { e.preventDefault(); if (el.classList.contains("f")) setFocus(el); activate(el); return; }
    if (S.screen === "song") { var x = e.clientX / window.innerWidth; songStep(x > 0.5 ? 1 : -1); return; }
    if (S.screen === "hall" && !S.menu) { var x2 = e.clientX / window.innerWidth; if (x2 < 0.2) nextSlide(-1); else if (x2 > 0.8) nextSlide(1); }
  });
  var fabT;
  function touched() {
    if (S.dimOn) wake();
    if (!S.touch) { S.touch = true; document.body.classList.add("touch"); render(); }
    var fab = $("fab"); fab.hidden = false; fab.classList.remove("dim"); clearTimeout(fabT); fabT = setTimeout(function () { fab.classList.add("dim"); }, 5000);
  }
  document.addEventListener("touchstart", touched, { passive: true });
  var mx = -1, my = -1;
  document.addEventListener("mousemove", function (e) { if (mx >= 0 && (Math.abs(e.clientX - mx) > 4 || Math.abs(e.clientY - my) > 4) && !S.touch) touched(); mx = e.clientX; my = e.clientY; });
  $("fab").addEventListener("click", function (e) { e.stopPropagation(); window.__kioskMenu(); });
  // touch swipes on the song presenter and the hall
  var sx = 0, sy = 0;
  document.addEventListener("touchstart", function (e) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  document.addEventListener("touchend", function (e) {
    var dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy)) return;
    if (S.screen === "song") songStep(dx < 0 ? 1 : -1);
    else if (S.screen === "hall") nextSlide(dx < 0 ? 1 : -1);
  }, { passive: true });

  // ------------------------------------------------------------------ scale & clock
  var scaleK = 1;
  function fit() {
    var W = window.innerWidth, Hh = window.innerHeight, portrait = Hh > W * 1.1, st = $("stage");
    st.classList.toggle("portrait", portrait);
    var sw = portrait ? 1080 : 1920, sh = portrait ? 1920 : 1080;
    scaleK = Math.min(W / sw, Hh / sh) * (1 - 2 * (S.prefs.overscan || 0) / 100);
    st.style.transform = "translate(" + ((W - sw * scaleK) / 2) + "px," + ((Hh - sh * scaleK) / 2) + "px) scale(" + scaleK + ")";
  }
  window.addEventListener("resize", function () { fit(); fitText($("main")); fitBrand(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { fitBrand(); });
  window.addEventListener("offline", suspendBirthdays);
  window.addEventListener("online", function () { if (S.phase === "active") { later("feed", pollFeed, 1500 + Math.random() * 3000); later("live", pollLive, 2000); } else if (S.phase === "pairing" && !S.pair) later("pair", beginPairing, 1500); });

  var lastMin = -1;
  setInterval(function () {
    var t = now();
    if (S.screen === "hall" && S.phase === "active" && S.feed && !S.menu) {
      tickCountdown();
      // asleep: the hall is hidden under the black cover (display:none), so nothing is built or measured there
      if (!S.dimOn && !(S.live && S.live.mode === "live" && S.live.kind !== "other")) {
        var deckSig = H.sig; renderHall(false);
        // the slides wait while the «Пісня №» capsule or its number pad is in use
        if ((S.capFocus || S.quick) && t >= H.until - 1000) H.until = t + 1500;
        if (H.turns && H.deck.length > 1 && t >= H.until && H.sig === deckSig) { var sy = syncedIdx(H.deck, t + 50); if (sy.idx === H.idx) sy = { idx: (H.idx + 1) % H.deck.length, until: t + H.deck[(H.idx + 1) % H.deck.length].ms }; H.idx = sy.idx; H.until = sy.until; H.key = H.deck[H.idx].key; showSlide(slideHtml(H.deck[H.idx], phaseInfo(S.feed, t), t), H.key, true); renderDots(); }
      }
      if (S.dimOn || autoAsleep(S.feed, t) !== !!S.dimOn) { renderCover(); renderAlert(); }
      if (!AL.on && AL.endedAt && now() - AL.endedAt > 89000 && now() - AL.endedAt < 92000) renderAlert();
    }
    if (S.phase === "pairing") renderPairTick();
    var m = Math.floor(t / 60000);
    if (m !== lastMin) { lastMin = m; renderChrome(); if (AL && (AL.on || AL.warn)) renderAlert(); if (S.screen === "hall" && S.feed && phaseInfo(S.feed, t).phase === "during") { var on = $("main").querySelector(".slide.on"); if (on && /^order/.test(on.getAttribute("data-k") || "")) showSlide(slideHtml(H.deck[H.idx], phaseInfo(S.feed, t), t), H.key, true); } }
  }, 1000);
  // songs refresh: once a day while the app runs
  setInterval(function () { if (songsAuth() && !S.demo) syncSongs(false); }, SONG_CHECK_MS);
  // what a quiet check held back lands as soon as nobody is looking at it
  setInterval(function () {
    flushHeld();
    if (S.songs.nextIndex && S.screen !== "songs") { S.songs.index = S.songs.nextIndex; S.songs.nextIndex = null; }
    // the clock entering a service window shortens the live check without waiting out a 30 s one
    if (S.phase === "active" && !S.demo && !S.live && S.liveNext && S.liveNext - Date.now() > 4500 && liveIdleMs() < LIVE_IDLE_MS) { S.liveNext = Date.now() + 300; later("live", pollLive, 300); }
  }, 3000);

  // ------------------------------------------------------------------ boot
  fit();
  var splash = document.createElement("div");
  splash.className = "splash";
  splash.innerHTML = '<svg class="mark" viewBox="0 0 48 48"><defs><linearGradient id="sg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F7E2AE"/><stop offset="1" stop-color="#D9A94F"/></linearGradient></defs><path d="M21 6h6v11h11v6H27v19h-6V23H10v-6h11z" fill="url(#sg)"/></svg><b>Church UA Екран</b><span>для вашої церкви</span>';
  $("stage").appendChild(splash);
  if (Q.big === "1") S.prefs.big = true;
  if (Q.layout) S.prefs.layout = Q.layout;
  if (Q.theme) S.prefs.theme = Q.theme;
  if (Q.lf) S.prefs.lyricFont = Q.lf;
  if (Q.weekgive) S.prefs.weekgive = Q.weekgive;
  if (Q.ex === "lobby") S.prefs.lobby = "PLdemoLobbyPlaylist01";
  if (Q.tour) setTimeout(function () { startTour(3600000); }, 0);
  if (Q.stream) S.prefs.stream = Q.stream;
  if (Q.presfull) S.prefs.presFull = true;
  if (Q.motion) S.prefs.motion = Q.motion;
  if (S.prefs.big) document.body.classList.add("big");
  if (Q.screen) S.screen = Q.screen;
  else if (S.prefs.start && S.prefs.start !== "hall" && SCREENS[S.prefs.start]) S.screen = S.prefs.start;
  if (S.demo && Q.refs === "1") store.set("refs", ["2 Коринтян 13:11–13", "Псалми 119:105–112", "1 Солунян 5:16–18"]);
  if (Q.screen === "bible") { BP.book = Q.book || ""; BP.chapter = +Q.ch || 0; BP.nt = Q.nt === "1"; BP.step = Q.ch ? "verses" : Q.book ? "chapters" : "books"; }
  if (Q.songs === "0") { S.songs.index = null; S.songs.all = {}; }
  // opened by a person: awake before the first frame, or the night clock and a dark backlight flash for a moment
  try { if (NATIVE && NATIVE.canLeave && NATIVE.canLeave()) S.wakeUntil = Date.now() + 60 * 60000; } catch (e) {}
  if (!castBoot(start)) start();
  // a person opened the app (Luma «Церква», the app row): show the hall at once, not the night clock, for an hour
  window.__kioskWake = function () { S.wakeUntil = Date.now() + AWAKE_MS; if (document.body.classList.contains("dim") || S.dimOn) { renderCover(); renderHall(true); } };
  try { if (NATIVE && NATIVE.canLeave && NATIVE.canLeave()) setTimeout(window.__kioskWake, 0); } catch (e) {}
  if (S.feed) applyRemoteSettings(S.feed);
  ambient(); setInterval(ambient, 10 * 60000);
  pollWeather(); pollAlert(); setTimeout(pollReading, S.demo ? 0 : 6000); setTimeout(loadTranslations, 12000); setTimeout(reportHealth, 30000);
  if (S.demo) pollReading();
  if (!S.demo) { loadSongsCache(); setTimeout(function () { if (songsAuth()) syncSongs(false); }, 20000); }
  if (Q.screen === "song") { SB.list = currentList(); SONG = { id: Q.song || (SB.list[0] && SB.list[0].id), i: +(Q.i || 0), size: 0 }; }
  if (Q.typed) S.songs.typed = Q.typed;
  if (Q.screen) renderScreen(true);
  if (Q.menu === "1") openMenu();
  // web fonts arrive after the first fit: measure again with the real letters so nothing is ever cut at the edges
  if (document.fonts) {
    var refit = function () { var on = $("main").querySelectorAll(".slide"); for (var i = 0; i < on.length; i++) fitText(on[i]); };
    if (document.fonts.ready) document.fonts.ready.then(refit);
    if (document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", refit);
  }
  if (Q.cover) { S.cover = Q.cover; renderHall(true); }
  if (Q.dock === "1") openDock();
  if (Q.mic === "code") micPress();
  if (Q.sub) setTimeout(function () { subtitle("бо так Бог полюбив світ, що дав Сина Свого Однородженого, щоб кожен, хто вірує в Нього, не згинув, але мав життя вічне, і про це ми сьогодні поговоримо докладніше"); clearTimeout(subT); }, Q.sub === "late" ? 3000 : 400);
  if (Q.quick) { quickOpen(Q.quick); clearTimeout(quickT); }
  // the splash leaves as soon as the first screen is drawn with its real fonts (at most 900 ms), not after a fixed wait
  var splashGone = false, hideSplash = function () { if (splashGone) return; splashGone = true; splash.classList.add("gone"); setTimeout(function () { if (splash.parentNode) splash.parentNode.removeChild(splash); }, 700); };
  if (!Q.nosplash) { if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { setTimeout(hideSplash, 120); }); setTimeout(hideSplash, 900); }
  if (Q.nosplash && splash.parentNode) splash.parentNode.removeChild(splash);
  // KIOSK-OFFLINE-START-01: on the web (/ekran: MSX, browsers) a small worker keeps this page, so a TV switched on
  // during an outage still opens the screen with its saved week. The APK has its files on the device already.
  if (!NATIVE && Q.sw !== "0" && /\/ekran\/[^\/]*$/.test(location.pathname) && (location.protocol === "https:" || location.hostname === "localhost")) {
    setTimeout(function () {
      try { if (navigator.serviceWorker) navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(function () {}); } catch (e) {}
    }, S.demo ? 1500 : 8000);
  }
  window.__S = S;
  window.__kioskSongs = { sync: syncSongs, open: openSong, go: go, find: findSongs };
})();
