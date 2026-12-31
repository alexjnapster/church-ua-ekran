/*
 * KIOSK-REMOTE-WEB-01: the phone remote for screens that are only a web page (Media Station X on Samsung and LG, a
 * browser, Cast). The Android app serves the remote itself on the church Wi-Fi; a web page cannot, so here the TV and the
 * phone meet in a broadcast room of Church UA's own live channel (Supabase Realtime). Nothing is stored there.
 * The room's name is a random 128-bit key which only the QR code on the TV carries (after the #, so no server sees it in
 * an address). A message: { a: "tv" | "ph", f: phone, id, i, n, s } where s is a piece of JSON. ES5 only.
 */
(function () {
  "use strict";
  var EV = "k", PIECE = 30000, BEAT = 25000;
  function Relay(o) {
    var self = this, ws = null, ref = 0, joined = false, stopped = false, tries = 0, beatT = 0, reT = 0, joinT = 0, beatRef = null, parts = {}, wait = [];
    var topic = "realtime:ekran-" + o.key;
    function raw(t, ev, p) { if (!ws || ws.readyState !== 1) return false; try { ws.send(JSON.stringify({ topic: t, event: ev, payload: p, ref: String(++ref) })); return true; } catch (e) { return false; } }
    function drop() {
      clearInterval(beatT); clearTimeout(joinT); var w = ws; ws = null; beatRef = null;
      if (w) { w.onopen = w.onmessage = w.onclose = w.onerror = null; try { w.close(); } catch (e) {} }
      if (joined) { joined = false; if (o.onstate) o.onstate(false); }
    }
    function again() { drop(); if (stopped) return; clearTimeout(reT); reT = setTimeout(open, ([1000, 2000, 5000, 10000, 20000][tries] || 30000) * (0.8 + Math.random() * 0.4)); tries++; }
    function open() {
      if (stopped || ws) return;
      try { ws = new WebSocket(o.url.replace(/^http/, "ws") + "/realtime/v1/websocket?apikey=" + encodeURIComponent(o.apikey) + "&vsn=1.0.0"); } catch (e) { ws = null; return again(); }
      joinT = setTimeout(again, 10000);
      ws.onopen = function () { raw(topic, "phx_join", { config: { broadcast: { ack: false, self: false }, presence: { key: "" }, postgres_changes: [], "private": false } }); };
      ws.onclose = ws.onerror = again;
      ws.onmessage = function (e) {
        var m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.topic === "phoenix") { if (m.ref === beatRef) beatRef = null; return; }
        if (m.topic !== topic) return;
        if (m.event === "phx_reply" && !joined) {
          if (!m.payload || m.payload.status !== "ok") return again();
          clearTimeout(joinT); joined = true; tries = 0; clearInterval(beatT);
          beatT = setInterval(function () { if (beatRef) return again(); if (raw("phoenix", "heartbeat", {})) beatRef = String(ref); }, BEAT);
          if (o.onstate) o.onstate(true);
          var q = wait; wait = []; q.forEach(function (x) { if (Date.now() - x.t < 4000) self.send(x.m, x.v); });
          return;
        }
        if (m.event === "phx_error" || m.event === "phx_close") return again();
        if (m.event === "broadcast" && m.payload && m.payload.event === EV) { if (o.onring) o.onring(); else take(m.payload.payload); }
      };
    }
    function take(p) {
      if (!p || typeof p.s !== "string" || p.a === o.side) return;
      var s = p.s, n = p.n | 0;
      if (n > 1) {
        if (n > 60) return;
        var k = p.a + p.f + ":" + p.id, b = parts[k] || (parts[k] = { t: Date.now(), c: 0, l: [] });
        if (b.l[p.i] === undefined) { b.l[p.i] = s; b.c++; }
        for (var x in parts) if (Date.now() - parts[x].t > 15000) delete parts[x];
        if (b.c < n) return; delete parts[k]; s = b.l.join("");
      }
      var v; try { v = JSON.parse(s); } catch (e) { return; }
      o.onmsg(p, v);
    }
    // m: { f, id }; v: any JSON value, cut into pieces that fit one message
    this.send = function (m, v) {
      if (!joined) { if (wait.length < 20) wait.push({ t: Date.now(), m: m, v: v }); return; }
      var s = JSON.stringify(v), n = Math.max(1, Math.ceil(s.length / PIECE));
      for (var i = 0; i < n; i++) raw(topic, "broadcast", { type: "broadcast", event: EV, payload: { a: o.side, f: m.f, id: m.id, i: i, n: n, s: s.slice(i * PIECE, (i + 1) * PIECE) } });
    };
    this.up = function () { return joined; };
    // the phone was unlocked, or the network is back: do not sit out the rest of a long wait
    this.kick = function () { if (!stopped && !joined) { tries = 0; clearTimeout(reT); if (!ws) open(); } };
    this.stop = function () { stopped = true; clearTimeout(reT); drop(); };
    open();
  }
  window.KioskRelay = Relay;
  // Church UA's public address and public (anon) key, the same as in app.js
  Relay.url = "https://gjiadsltclozsvtffaay.supabase.co";
  Relay.apikey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdqaWFkc2x0Y2xvenN2dGZmYWF5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg2NjYzNjQsImV4cCI6MjA5NDI0MjM2NH0.WeLdGs0ZxojCZ27Ghu4_qvo6LyWbT35uBowU4KJj9jg";
  window.KioskRelay.newKey = function () {
    var c = window.crypto || window.msCrypto; if (!c || !c.getRandomValues || !window.Uint8Array || !window.WebSocket) return null;
    var a = new Uint8Array(16), s = ""; c.getRandomValues(a); for (var i = 0; i < 16; i++) s += (a[i] < 16 ? "0" : "") + a[i].toString(16); return s;
  };
})();
