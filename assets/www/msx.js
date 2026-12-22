/*
 * MSX-LIVE: the hall screen inside Media Station X (Samsung Tizen, LG webOS). Inactive unless the page was opened
 * as an MSX video plugin (index.html?msx=1). The UI is the same /ekran page Android and the Cast receiver run;
 * this file only turns MSX's messages into the keys app.js already understands. ES5 only (older TV browsers).
 *
 * MSX gives a video plugin no key events of its own. OK arrives through the player's `control:action`; digits and
 * the colour keys through a transparent content page laid over the player (/msx/keys.json), whose items commit
 * messages to this plugin. The layer's focus sits on an invisible OK item; its four neighbours report an arrow
 * through their selection action, and the focus goes straight back. So the remote works as on Android:
 *   arrows as on Android, OK = menu (and «next verse» in a song), 0–9 = song number, green / red = next / previous verse
 *   or slide (down / up in a menu or list), yellow = covers (back out of a menu, list or the number pad),
 *   BACK = back to Media Station X.
 */
(function () {
  "use strict";
  if (!/[?&]msx=1(&|$)/.test(location.search)) return;
  document.documentElement.className += " msx";

  function key(k, code) {
    var o = { key: k, keyCode: code, which: code, bubbles: true, cancelable: true };
    var ev;
    try { ev = new KeyboardEvent("keydown", o); } catch (e) { ev = document.createEvent("Event"); ev.initEvent("keydown", true, true); ev.key = k; ev.keyCode = code; }
    // older WebKit ignores keyCode in the constructor; app.js reads both
    try { if (!ev.keyCode) Object.defineProperty(ev, "keyCode", { get: function () { return code; } }); } catch (e) {}
    document.dispatchEvent(ev);
    if (k === "Enter") {
      // app.js turns OK on a song into «next verse» on keyup, after the matching keydown
      var up;
      try { up = new KeyboardEvent("keyup", o); } catch (e) { up = document.createEvent("Event"); up.initEvent("keyup", true, true); up.key = k; up.keyCode = code; }
      document.dispatchEvent(up);
    }
  }
  // the key layer's focus belongs on its OK item: an arrow that moved it is reported and undone at once
  function refocus() { try { TVXVideoPlugin.executeAction("focus:ok"); } catch (e) {} }
  function state() { try { return window.__kioskUi ? window.__kioskUi() : {}; } catch (e) { return {}; } }
  // what one MSX message means on the hall screen
  function onMessage(m) {
    // a trail for TV checks over DevTools, like window.__capLog
    (window.__msxLog = window.__msxLog || []).push([Date.now(), m]); if (window.__msxLog.length > 40) window.__msxLog.shift();
    var st = state(), list = st.menu || (st.screen && st.screen !== "hall" && st.screen !== "song");
    if (m === "REFOCUS" || /^DIR_/.test(m)) refocus();
    if (m === "DIR_RIGHT") return key("ArrowRight", 39);
    if (m === "DIR_LEFT") return key("ArrowLeft", 37);
    if (m === "DIR_UP") return key("ArrowUp", 38);
    if (m === "DIR_DOWN") return key("ArrowDown", 40);
    if (m === "SEEK_RIGHT") return key("ArrowRight", 39);
    if (m === "SEEK_LEFT") return key("ArrowLeft", 37);
    if (m === "SEEK_DOWN") return key("ArrowDown", 40);
    if (m === "SEEK_UP") return key("ArrowUp", 38);
    if (m === "OK") return key("Enter", 13);
    var d = /^KEY_([0-9])$/.exec(m);
    if (d) return key(d[1], 48 + Number(d[1]));
    if (m === "KEY_GREEN") return list ? key("ArrowDown", 40) : key("ArrowRight", 39);
    if (m === "KEY_RED") return list ? key("ArrowUp", 38) : key("ArrowLeft", 37);
    // BACK belongs to MSX (it leaves the player), so yellow is the way out of a menu, a list or the number pad
    if (m === "KEY_YELLOW") return st.menu || st.quick || st.dock || list ? key("Escape", 27) : key("ArrowDown", 40);
  }
  window.__msxMessage = function (m) { heard(); onMessage(m); }; // for tests over DevTools

  // Which TV this is, from the browser's own name: Samsung (Tizen) freezes MSX per model year, LG has one version.
  // MSX 0.1.140+ is needed for OK and the key layer, which a Samsung of 2015–2016 (Tizen 2.3 / 2.4) never gets
  // from its store; there the screen still runs by itself, and a short guide says how to get the remote working.
  var ua = (window.navigator && window.navigator.userAgent) || "", env = { platform: "", year: 0, oldRemote: false };
  var tz = /Tizen\s?(\d+)\.(\d+)/i.exec(ua), wo = /Web0S|webOS|NetCast/i.test(ua);
  if (tz) {
    var tv = +tz[1] + +tz[2] / 10, years = [[7, 2023], [6.5, 2022], [6, 2021], [5.5, 2020], [5, 2019], [4, 2018], [3, 2017], [2.4, 2016], [2.3, 2015]];
    for (var i = 0; i < years.length; i++) if (tv >= years[i][0]) { env.year = years[i][1]; break; }
    env.platform = "Samsung · Tizen " + tz[1] + "." + tz[2];
    env.oldRemote = tv < 3;
  } else if (wo) env.platform = "LG · webOS";
  else if (/Android/i.test(ua)) env.platform = "Android";
  else env.platform = "Браузер";
  if (/[?&]msxua=old(&|$)/.test(location.search)) { env.platform = "Samsung · Tizen 2.4"; env.year = 2016; env.oldRemote = true; } // for tests
  window.__msxEnv = env;

  var gotMessage = false, guide = null;
  function heard() { gotMessage = true; if (guide) { guide.parentNode && guide.parentNode.removeChild(guide); guide = null; } }
  function showGuide() {
    if (gotMessage || guide || !env.oldRemote) return;
    try { if (localStorage.getItem("cuk.msxGuide") === "2") return; localStorage.setItem("cuk.msxGuide", String(+(localStorage.getItem("cuk.msxGuide") || 0) + 1)); } catch (e) {}
    guide = document.createElement("div");
    guide.className = "msx-guide";
    guide.innerHTML = '<b>На цьому телевізорі пульт працює частково</b>' +
      '<span>' + (env.year ? "Samsung " + env.year : "Цей телевізор") + ' має стару версію Media Station X' + (env.msx ? " (" + env.msx + ")" : "") + ': працюють лише ◀ ▶. Для всіх кнопок: у Media Station X відкрийте Settings → Start Parameter → Setup, введіть <i>id:web</i>, OK і підтвердьте перезапуск. У новій версії так само введіть <i>churches.tools</i> із замком HTTPS.</span>' +
      '<span>Або керуйте з телефону: Church UA → Екрани → цей екран.</span>';
    document.body.appendChild(guide);
    setTimeout(function () { if (guide) { guide.parentNode && guide.parentNode.removeChild(guide); guide = null; } }, 40000);
  }
  setTimeout(showGuide, 12000);

  // MSX versions differ by TV (Samsung freezes each model year: 2015 = 0.1.114 … 2022+ = 0.1.165; LG 0.1.165).
  // The key layer needs a transparent content page (0.1.142) and the OK control action (0.1.140). Older versions
  // get the player's own keys instead: OK pauses (= OK) and ◀ ▶ seek (= arrows), which every version has.
  var LAYER_FROM = 142;
  function minor(v) { var m = /^0\.1\.(\d+)/.exec(String(v || "")); return m ? Number(m[1]) : 0; }
  window.__msxMode = "starting";
  function keysUrl() { return location.protocol + "//" + location.host + "/msx/keys.json"; }
  function Player() {
    var MID = 43200, pos = MID, self = this;
    function resume() { try { TVXVideoPlugin.executeAction("player:play"); } catch (e) {} }
    this.init = function () {};
    this.ready = function () {
      TVXVideoPlugin.startPlayback();
      TVXVideoPlugin.hidePlayer();
      var done = false;
      function decide(info) {
        if (done) return; done = true;
        var app = info && info.info && info.info.application, v = minor(app && app.version);
        // unknown (no answer): assume a current MSX, as the store versions are
        window.__msxMode = /[?&]msx_old=1(&|$)/.test(location.search) || (v && v < LAYER_FROM) ? "player" : "layer";
        env.msx = v ? "0.1." + v : ""; env.oldRemote = window.__msxMode === "player" || (!v && env.oldRemote);
        (window.__msxLog = window.__msxLog || []).push([Date.now(), "MODE_" + window.__msxMode + "_" + (v || "?")]);
        // the transparent key layer over the player: arrows, digits and the colour keys
        if (window.__msxMode === "layer") TVXVideoPlugin.executeAction("content:" + keysUrl());
      }
      try { TVXVideoPlugin.requestData("info", decide); } catch (e) { decide(null); }
      setTimeout(function () { decide(null); }, 2500);
    };
    this.play = function () {};
    // the OK key on an MSX without the control action (or the bar's play/pause button): OK, and keep «playing»
    this.pause = function () { if (window.__msxMode !== "player") return; heard(); onMessage("OK"); resume(); };
    this.stop = function () {};
    this.getDuration = function () { return 2 * MID; };
    this.getPosition = function () { return pos; };
    // a seek on an older MSX: ▶ = right, ◀ = left (down / up in a menu or list), then back to the middle
    this.setPosition = function (p) {
      var d = p - pos; pos = MID;
      if (!d || window.__msxMode !== "player") return;
      heard();
      var st = state(), list = st.menu || (st.screen && st.screen !== "hall" && st.screen !== "song");
      onMessage(list ? (d > 0 ? "SEEK_DOWN" : "SEEK_UP") : d > 0 ? "SEEK_RIGHT" : "SEEK_LEFT");
    };
    this.setVolume = function () {};
    this.getVolume = function () { return 100; };
    this.setMuted = function () {};
    this.isMuted = function () { return false; };
    this.getSpeed = function () { return 1; };
    this.setSpeed = function () {};
    this.setSize = function () {};
    this.getUpdateData = function () { return { position: pos, duration: 2 * MID, speed: 1 }; };
    this.handleEvent = function () {};
    this.handleData = function (d) { if (d && typeof d.message === "string") { heard(); onMessage(d.message); } };
    this.handleRequest = function (id, d, cb) { cb(null); };
    return self;
  }
  // the MSX plugin library comes from msx.benzac.de; a TV that starts before its Wi-Fi is up (or a slow answer) would
  // otherwise be left with no remote at all, so a failed load is tried again: 5 s, 15 s, 30 s, then every minute
  var tries = 0, started = false;
  function load() {
    var s = document.createElement("script");
    s.src = "//msx.benzac.de/js/tvx-plugin.min.js?r=" + tries;
    s.onload = function () {
      if (started || !window.TVXPluginTools || !window.TVXVideoPlugin) return;
      started = true;
      TVXPluginTools.onReady(function () { TVXVideoPlugin.setupPlayer(new Player()); TVXVideoPlugin.init(); });
    };
    s.onerror = function () {
      if (s.parentNode) s.parentNode.removeChild(s);
      var wait = [5000, 15000, 30000][tries] || 60000; tries++;
      (window.__msxLog = window.__msxLog || []).push([Date.now(), "plugin load failed, retry in " + wait]);
      setTimeout(load, wait);
    };
    document.head.appendChild(s);
  }
  load();
})();
