// KIOSK-LISTEN-01: «Слухати» in the ▼ menu, on the Android app and in MSX. Without a phone it shows a code that opens an https remote; with one it
// starts and stops the listening there, once per press; the menu says what is going on; nobody's old code works after «Новий код».
// Run: node tools/listen-check.js [assets/www]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const T = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2' };
let voiceOn = false;
(async () => {
  const srv = http.createServer((q, r) => { const u = new URL(q.url, 'http://x').pathname.replace(/^\/ekran\//, ''), f = path.join(voiceOn && u.startsWith('voice/') ? path.join(__dirname, '..') : WWW, u); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', T[path.extname(f)] || 'application/octet-stream'); r.end(fs.readFileSync(f)); });
  await new Promise(z => srv.listen(0, z)); const B = 'http://localhost:' + srv.address().port + '/ekran/';
  const b = await chromium.launch(), vb = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }), fail = [], ok = (c, m) => { if (!c) fail.push(m); }, rooms = {};
  let sessions = [], signal = null, down, feeds = 0, resets = 0, sent = '';
  const wsRoom = ws => { let room; ws.onMessage(t => { sent += t; const m = JSON.parse(t); if (m.event === 'phx_join') { room = m.topic; (rooms[room] = rooms[room] || new Set()).add(ws); }
    if (m.event === 'broadcast') { for (const o of rooms[room] || []) if (o !== ws) o.send(JSON.stringify({ topic: room, event: 'broadcast', payload: m.payload, ref: null })); return; }
    ws.send(JSON.stringify({ topic: m.topic, event: 'phx_reply', payload: { status: 'ok', response: {} }, ref: m.ref })); }); ws.onClose(() => { if (room && rooms[room]) rooms[room].delete(ws); }); };
  const size = k => (rooms['realtime:ekran-' + k] || new Set()).size;
  const tvPage = async (native) => {
    const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: 'Europe/Kyiv' })).newPage(); p.on('pageerror', e => fail.push('TV: ' + e.message));
    await p.clock.install({ time: new Date('2026-12-30T12:00:00+02:00') });
    await p.routeWebSocket(/realtime\/v1\/websocket/, wsRoom);
    await p.route('**/*', async r => { const q = r.request(), u = new URL(q.url()); if (q.url().startsWith(B)) return r.continue();
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H }); if (down) return r.abort(); const fn = u.pathname.split('/').pop();
      if (fn === 'get_screen_feed') { feeds++; const feed = await p.evaluate(() => { const f = window.DEMO.feed(Date.now(), 'weekday'); f.generated_at = new Date().toISOString(); return f; }); return r.fulfill({ headers: H, json: { status: 'active', feed, signal, remote_sessions: sessions } }); }
      if (fn === 'get_screen_live') return r.fulfill({ headers: H, json: { status: 'active', live: null } });
      if (fn === 'screen_remote_reset') { resets++; ok(/tok/.test(q.postData()), 'the reset has no screen token'); sessions = []; return r.fulfill({ status: 204, headers: H }); }
      if (fn === 'touch_screen') return r.fulfill({ headers: H, json: { status: 'active' } });
      return u.hostname.includes('supabase') ? r.fulfill({ status: 404, headers: H, json: {} }) : r.abort(); });
    await p.addInitScript(n => { localStorage.setItem('cuk.token', JSON.stringify('tok')); if (n) window.KioskNative = { remoteInfo: () => JSON.stringify({ on: true, url: 'http://10.0.0.2:8765/?k=111111', pin: '111111', host: '10.0.0.2:8765' }), remoteRotate: () => {} }; }, native);
    await p.goto(B + 'index.html?nosplash=1' + (native ? '' : '&msx=1')); await tick(p, 8); return p;
  };
  const tick = async (p, s) => { for (let i = 0; i < s; i++) { await p.clock.fastForward(1000); await p.waitForTimeout(20); } };
  const text = p => p.evaluate(() => document.body.innerText);
  const wait = async (f, m, p, n = 40) => { for (let i = 0; i < n; i++) { if (await f()) return true; if (p) await tick(p, 1); else await new Promise(z => setTimeout(z, 50)); } fail.push(m); return false; };
  const press = async (tv, k) => { await tv.keyboard.press(k); await tick(tv, 1); };
  const label = async tv => { for (let i = 0; i < 3 && !(await tv.evaluate(() => window.__S.dock)); i++) await press(tv, 'ArrowDown'); return tv.evaluate(() => { const b = document.getElementById('dk-mic'); return b ? b.innerText.trim() + (b.classList.contains('on') ? ' *' : '') : 'none'; }); };
  const listen = async tv => { for (let i = 0; i < 3 && !(await tv.evaluate(() => window.__S.dock)); i++) await press(tv, 'ArrowDown'); // the first press may only close the tips
    for (let i = 0; i < 3; i++) await press(tv, 'ArrowLeft'); await press(tv, 'Enter'); };
  const phone = async (url) => { const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); p.on('pageerror', e => fail.push('phone: ' + e.message)); await p.routeWebSocket(/realtime\/v1\/websocket/, wsRoom); await p.goto(url); return p; };
  const say = (p, o) => p.evaluate(o => window.__remote.api('/api/cmd', Object.assign({ cmd: 'mic', p: 'phone-one' }, o)), o);
  const roomKey = tv => tv.evaluate(() => (JSON.parse(localStorage.getItem('cuk.relay') || localStorage.getItem('cuk.microom') || '{}') || {}).k);
  for (const native of [true, false]) {
    for (const k in rooms) delete rooms[k]; const w = native ? 'Android: ' : 'MSX: '; const tv = await tvPage(native);
    if (native) ok(!(await roomKey(tv)), w + 'a room is open before anybody pressed');
    ok(await label(tv) === 'Слухати', w + 'the button: ' + await label(tv));
    await listen(tv); ok(/через телефон/.test((await text(tv)).replace(/\s+/g, ' ')) && !!(await tv.$('.qr svg')), w + 'no code without a phone');
    const k1 = await roomKey(tv); await wait(() => k1 && size(k1) === 1, w + 'the TV does not wait in its room', tv);
    const ph = await phone(B + 'remote.html#r=' + k1); await wait(() => ph.$('#cols'), w + 'the phone does not get the screen');
    let st = JSON.parse(await tv.evaluate(() => window.__kioskState())); ok(st.mic && st.mic.on === 1 && st.mic.to === '', w + 'a phone that came with the code is not asked: ' + JSON.stringify(st.mic));
    ok(JSON.stringify(await say(ph, { on: 0 })) === '{}', w + 'a word about the microphone brings the whole state'); ok(st.mics === 1, w + 'the phone does not know that this screen has the button'); await say(ph, { on: 0, wait: 1 }); await tick(tv, 1); ok(/Натисніть на ньому/.test(await text(tv)), w + 'the TV does not say to press on the phone');
    await say(ph, { on: 1 }); await tick(tv, 1); ok(await tv.evaluate(() => window.__S.screen) === 'hall', w + 'the TV stays on the code while the phone listens');
    ok(!JSON.parse(await tv.evaluate(() => window.__kioskState())).mic, w + 'the ask stays after the phone began');
    ok(await label(tv) === 'Слухати *', w + 'the menu does not say that it listens');
    await listen(tv); st = JSON.parse(await tv.evaluate(() => window.__kioskState())); ok(st.mic && st.mic.on === 0 && st.mic.to === 'phone-one', w + 'the press does not stop the phone: ' + JSON.stringify(st.mic));
    await say(ph, { on: 0 }); await tick(tv, 1); ok(await label(tv) === 'Слухати', w + 'the menu still says that it listens'); await press(tv, 'Escape');
    await listen(tv); const a2 = JSON.parse(await tv.evaluate(() => window.__kioskState())).mic; ok(a2 && a2.on === 1 && a2.to === 'phone-one' && a2.ask > st.mic.ask, w + 'the press does not start the phone: ' + JSON.stringify(a2)); ok(await tv.evaluate(() => window.__S.screen) === 'hall', w + 'the code shows although a phone is there');
    await tick(tv, 125); ok(!JSON.parse(await tv.evaluate(() => window.__kioskState())).mic, w + 'an old ask is still given to phones');
    // a phone that went away is forgotten, also one that was listening
    await say(ph, { on: 1 }); await tick(tv, 55); ok(await label(tv) === 'Слухати', w + 'a phone that is gone still listens'); await press(tv, 'Escape');
    // telling about itself does not wake a sleeping screen
    await tv.evaluate(() => { window.__idle = window.__S.wakeUntil; }); await say(ph, { on: 0 }); ok(await tv.evaluate(() => window.__idle === window.__S.wakeUntil), w + 'the phone keeps the screen awake');
    if (native) {
      await tv.reload(); await tick(tv, 8); await wait(() => size(k1) >= 1 && tv.evaluate(() => window.__S.phase === 'active'), w + 'a restart forgets the room', tv);
      await tick(tv, 55); await listen(tv); await tv.evaluate(() => document.querySelector('[data-act="micnew"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))); await tick(tv, 3);
      const k2 = await roomKey(tv); ok(k2 && k2 !== k1, w + '«Новий код» keeps the code'); const cov = await tv.evaluate(() => window.__S.cover);
      await ph.evaluate(() => { window.__remote.api('/api/cmd', { cmd: 'cover', c: 'dark' }).catch(() => {}); }); await tick(tv, 3); ok(await tv.evaluate(() => window.__S.cover) === cov, w + 'the old code still controls the screen');
      await press(tv, 'Escape'); ok(await tv.evaluate(() => window.__S.screen) === 'hall', w + 'BACK does not leave the code');
      await tick(tv, 1); await tv.clock.fastForward(4 * 3600000 + 120000); await tick(tv, 3); ok(!(await roomKey(tv)), w + 'the room is open 4 hours after the last use');
    }
    for (const p of [ph, tv]) await p.context().close();
  }
  // the real microphone script of the phone (voice/voice.js) with a stand-in speech model: the press on the TV starts it, the next one stops it
  voiceOn = true; const zlib = require('zlib');
  for (const free of [true, false]) {
    for (const k in rooms) delete rooms[k]; const w = free ? 'voice: ' : 'voice, a browser that wants a tap: ', tv = await tvPage(false); await listen(tv);
    const cx = await vb.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] }), ph = await cx.newPage(); ph.on('pageerror', e => fail.push(w + e.message)); await ph.routeWebSocket(/realtime\/v1\/websocket/, wsRoom);
    await ph.route(/\.(wasm|bin)(\?|$)/, r => r.fulfill({ headers: H, body: zlib.gzipSync(Buffer.from('x')) }));
    await ph.route(/asr-worker\.js/, r => r.fulfill({ contentType: 'text/javascript', body: 'onmessage = e => { if (e.data.type === "init") postMessage({ type: "ready" }); };' }));
    // Safari: the sound only runs after a tap
    if (!free) await ph.addInitScript(() => { const A = window.AudioContext, go = A.prototype.resume; let tapped = false; addEventListener('click', () => { tapped = true; }, true); A.prototype.resume = function () { return tapped ? go.call(this) : new Promise(() => {}); }; Object.defineProperty(A.prototype, 'state', { get() { return tapped ? 'running' : 'suspended'; } }); });
    await ph.goto(B + 'remote.html#r=' + await roomKey(tv)); await wait(() => ph.$('#cols'), w + 'no screen on the phone');
    const card = () => ph.evaluate(() => { const c = document.querySelector('.vx-card'); return c && !c.hidden ? c.innerText : ''; }), until = async (f, m) => { for (let i = 0; i < 60; i++) { if (await f()) return; await tick(tv, 1); await ph.waitForTimeout(180); } fail.push(w + m + ' | phone: ' + JSON.stringify(await card())); };
    const lab = async () => { const t = await label(tv); await press(tv, 'Escape'); return t; };
    if (!free) { await until(async () => /Телевізор просить слухати/.test(await card()), 'the phone does not ask for a tap'); await until(async () => /Натисніть на ньому/.test(await text(tv)), 'the TV does not say that the phone waits'); await ph.click('.vx-card button.pri'); }
    await until(async () => await tv.evaluate(() => window.__S.screen) === 'hall', 'listening does not start'); ok(await lab() === 'Слухати *', w + 'the menu does not say that it listens');
    await listen(tv); await until(async () => await lab() === 'Слухати', 'listening does not stop');
    await cx.close(); await tv.context().close();
  }
  await vb.close();
  await b.close(); srv.close();
  if (fail.length) { console.log('listen-check:\n  ' + fail.join('\n  ')); process.exit(1); } console.log('listen-check: OK («Слухати» on Android and MSX: code, start, stop, state, a phone that left, «Новий код», 4 hours; with the real microphone script of the phone)'); process.exit(0);
})();
