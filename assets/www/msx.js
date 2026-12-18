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
    if (m === "OK") return key("Enter", 13);
    var d = /^KEY_([0-9])$/.exec(m);
    if (d) return key(d[1], 48 + Number(d[1]));
    if (m === "KEY_GREEN") return list ? key("ArrowDown", 40) : key("ArrowRight", 39);
    if (m === "KEY_RED") return list ? key("ArrowUp", 38) : key("ArrowLeft", 37);
    // BACK belongs to MSX (it leaves the player), so yellow is the way out of a menu, a list or the number pad
    if (m === "KEY_YELLOW") return st.menu || st.quick || st.dock || list ? key("Escape", 27) : key("ArrowDown", 40);
  }
  window.__msxMessage = onMessage; // for tests over DevTools

  function keysUrl() { return location.protocol + "//" + location.host + "/msx/keys.json"; }
  function Player() {
    var pos = 0;
    this.init = function () {};
    this.ready = function () {
      TVXVideoPlugin.startPlayback();
      TVXVideoPlugin.hidePlayer();
      // the transparent key layer over the player: digits and the colour keys
      setTimeout(function () { TVXVideoPlugin.executeAction("content:" + keysUrl()); }, 800);
    };
    this.play = function () {};
    this.pause = function () {};
    this.stop = function () {};
    this.getDuration = function () { return 86400; };
    this.getPosition = function () { return pos; };
    this.setPosition = function (p) { pos = p; };
    this.setVolume = function () {};
    this.getVolume = function () { return 100; };
    this.setMuted = function () {};
    this.isMuted = function () { return false; };
    this.getSpeed = function () { return 1; };
    this.setSpeed = function () {};
    this.setSize = function () {};
    this.getUpdateData = function () { return { position: pos, duration: 86400, speed: 1 }; };
    this.handleEvent = function () {};
    this.handleData = function (d) { if (d && typeof d.message === "string") onMessage(d.message); };
    this.handleRequest = function (id, d, cb) { cb(null); };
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
