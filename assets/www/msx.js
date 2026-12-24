/*
 * MSX-LIVE: the hall screen inside Media Station X (Samsung Tizen, LG webOS). Inactive unless the page was opened
 * as an MSX video plugin (index.html?msx=1). The UI is the same /ekran page Android and the Cast receiver run;
 * this file only turns MSX's messages into the keys app.js already understands. ES5 only (older TV browsers).
 *
 * MSX gives a video plugin no key events of its own. OK arrives through the player's `control:action`; everything else
 * through transparent MSX content pages laid over the player, whose items commit messages to this plugin:
 *
 *   MSX-FIELD-01  the arrows. A field of invisible items lies past the right edge; each reports its place when the focus
 *     lands on it, and the step between two places is the arrow that was pressed. The focus is brought back to the middle
 *     when the presses pause or reach the edge, so fast presses and a held arrow are not lost.
 *   MSX-BACK-01  «Назад» is one step back, as on Android. The field lies on a second page (the trap). «Назад» closes the
 *     field, the trap reports that, and the field is laid again at once. Should MSX skip the trap and fall back to the
 *     player itself, `trigger:active` in /msx/content.json reports the same. Twice on the main screen leaves MSX.
 *
 * Digits and the colour keys still work where a remote has them (green / red = next / previous, yellow = covers or one
 * step back), but nothing needs them: newer Samsung remotes have only arrows, OK and «Назад».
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
  function run(action, data) { try { TVXVideoPlugin.executeAction(action, data); } catch (e) {} }
  function log(x) { (window.__msxLog = window.__msxLog || []).push([Date.now(), x]); if (window.__msxLog.length > 60) window.__msxLog.shift(); }

  // ---- the field and the trap
  var CX = 6, CY = 3, REACH = 2; // the middle of the field, and how far from it a press may still land safely
  var at = [CX, CY], homing = false, homeT = 0, layerUp = false, lastBack = 0;
  function tile(x, y, extra) {
    var o = { title: "", color: "transparent", layout: x + "," + y + ",1,1", offset: "11,0,0,0", round: false,
      action: "player:commit:message:OK", selection: { action: "player:commit:message:AT_" + x + "_" + y } };
    for (var k in extra) o[k] = extra[k];
    return o;
  }
  // the menu key of a remote (or a tap on MSX's own «menu» label) offers the same few things in Ukrainian
  function options() {
    function b(y, icon, label, action) { return { type: "button", layout: "0," + y + ",8,1", icon: icon, label: label, action: action }; }
    return { headline: "Church UA Екран", caption: " ", captionUnderlay: 0, pages: [{ items: [
      b(0, "menu", "Меню екрана", "[back|player:commit:message:MENU]"),
      b(1, "refresh", "Відкрити екран заново", "[back|player:commit:message:RELOAD]"),
      b(2, "exit-to-app", "Вийти", "[back|player:commit:message:EXIT]")] }] };
  }
  function field() {
    var items = [], keys = [], i, x, y;
    for (y = 0; y < 6; y++) for (x = 4; x <= 8; x++) items.push(tile(x, y, x === CX && y === CY ? { id: "ok", focus: true } : {}));
    for (i = 0; i <= 9; i++) keys.push([String(i), "KEY_" + i]);
    keys.push(["red", "KEY_RED"], ["green", "KEY_GREEN"], ["yellow", "KEY_YELLOW"]);
    // beside the field; an arrow that still lands on one reports its place like any other
    for (i = 0; i < keys.length; i++) items.push(tile(i < 6 ? 10 : i < 12 ? 11 : 2, i % 6, { key: keys[i][0], action: "player:commit:message:" + keys[i][1] }));
    return page(items, options());
  }
  function trap() { return page([tile(CX, CY, { id: "trap", focus: true, action: "player:commit:message:TRAP_OK", selection: { action: "player:commit:message:TRAP" } })], null); }
  function page(items, opt) {
    var c = { type: "list", headline: " ", transparent: 1, cache: false, reuse: false, restore: false, captionUnderlay: 0, pages: [{ items: items }] };
    if (opt) c.options = opt;
    return c;
  }
  function layField() { homing = true; at = [CX, CY]; run("content:data", field()); }
  function layLayer() {
    layerUp = false; run("content:data", trap());
    // should the trap not report itself on a first showing, the field goes over it all the same
    setTimeout(function () { if (!layerUp && !leaving) { log("TRAP_SILENT"); layerUp = true; layField(); } }, 1200);
  }
  function home() { clearTimeout(homeT); if (at[0] === CX && at[1] === CY) return; homing = true; run("focus:ok"); }
  function onAt(x, y) {
    if (x === CX && y === CY && homing) { homing = false; at = [x, y]; return; }
    var dx = x - at[0], dy = y - at[1]; at = [x, y];
    if (!dx && !dy) return;
    clearTimeout(homeT);
    if (Math.abs(x - CX) >= REACH || Math.abs(y - CY) >= REACH) home(); else homeT = setTimeout(home, 350);
    if (Math.abs(dx) >= Math.abs(dy)) key(dx > 0 ? "ArrowRight" : "ArrowLeft", dx > 0 ? 39 : 37);
    else key(dy > 0 ? "ArrowDown" : "ArrowUp", dy > 0 ? 40 : 38);
  }
  function pressBack() {
    // the trap and the player may both report one press
    if (Date.now() - lastBack < 120) return;
    lastBack = Date.now(); key("Escape", 27);
  }
  // twice «Назад» on the main screen (app.js asks first)
  window.__msxExit = function () {
    log("EXIT"); layerUp = false; leaving = true;
    run("exit");
    // a platform without its own exit: stop the screen, MSX then shows its page with the «Відкрити екран» tile
    setTimeout(function () { run("player:eject"); }, 1500);
  };
  var leaving = false;
  function state() { try { return window.__kioskUi ? window.__kioskUi() : {}; } catch (e) { return {}; } }
  // what one MSX message means on the hall screen
  function onMessage(m) {
    // a trail for TV checks over DevTools, like window.__capLog
    log(m);
    if (leaving) return;
    var xy = /^AT_(\d+)_(\d+)$/.exec(m);
    if (xy) return onAt(+xy[1], +xy[2]);
    // the trap is showing: on the first start the field goes over it; later it means «Назад» closed the field
    if (m === "TRAP") { var back = layerUp; layerUp = true; if (back) pressBack(); if (!leaving) layField(); return; }
    // MSX fell back to the player itself: lay both pages again; that press was «Назад» too
    if (m === "ACTIVE") { if (!layerUp) return; pressBack(); if (!leaving) layLayer(); return; }
    if (m === "TRAP_OK") { layerUp = true; layField(); return key("Enter", 13); }
    if (m === "MENU") { if (window.__kioskMenu) window.__kioskMenu(); return; }
    if (m === "RELOAD") { location.reload(); return; }
    if (m === "EXIT") return window.__msxExit();
    var st = state(), list = st.menu || (st.screen && st.screen !== "hall" && st.screen !== "song");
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
    if (m === "BACK") return key("Escape", 27);
    // yellow: one step back wherever something is open, the covers on the main screen
    if (m === "KEY_YELLOW") return st.menu || st.quick || st.dock || list || st.screen === "song" ? key("Escape", 27) : key("ArrowDown", 40);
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
      '<span>' + (env.year ? "Samsung " + env.year : "Цей телевізор") + ' має стару версію Media Station X' + (env.msx ? " (" + env.msx + ")" : "") + ': працюють лише ◀ ▶. Для всіх кнопок: у Media Station X відкрийте Settings → Start Parameter → Setup, введіть <i>id:web</i>, OK і підтвердьте перезапуск. У новій версії так само введіть <i>msx.rescueukraine.com</i> і ввімкніть замок.</span>' +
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
        log("MODE_" + window.__msxMode + "_" + (v || "?"));
        if (window.__kioskResume) window.__kioskResume(); // the hints now know whether «Назад» reaches this page
        if (window.__msxMode !== "layer") return;
        layLayer();
        // MSX-AWAKE-01: since 0.1.160 MSX closes a player nobody has touched for 4 hours (a setting of its own), and the
        // hall would be left with MSX's page. «awake» restarts that count; older versions have neither.
        if (v >= 160) setInterval(function () { if (!leaving) run("awake"); }, 20 * 60000);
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
    // back from the TV's standby, or the network returned: fresh content at once, and the key pages if MSX dropped them
    this.handleEvent = function (d) {
      var ev = d && d.event;
      if (ev === "app:resume" || ev === "app:connect") { log(ev); if (window.__kioskFresh) window.__kioskFresh(); }
    };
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
      if (started) return;
      // something else answered in its place (a Wi-Fi sign-in page): try again like a failed load
      if (!window.TVXPluginTools || !window.TVXVideoPlugin) return s.onerror();
      started = true;
      TVXPluginTools.onReady(function () { TVXVideoPlugin.setupPlayer(new Player()); TVXVideoPlugin.init(); });
    };
    s.onerror = function () {
      if (s.parentNode) s.parentNode.removeChild(s);
      var wait = [5000, 15000, 30000][tries] || 60000; tries++;
      log("plugin load failed, retry in " + wait);
      setTimeout(load, wait);
    };
    document.head.appendChild(s);
  }
  load();
})();
