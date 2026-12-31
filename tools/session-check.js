// KIOSK-REMOTE-SESSION-01 and KIOSK-SIGNAL-01: a phone remote opened from Church UA works on the Android app and in MSX for as long as Church UA
// names the session, and not a moment after: ended there, time up, «Новий код», unpaired, or nobody to ask for 5 minutes. A ring from Church UA
// brings a change in 1-2 s; without rings the usual questions go on. Run: node tools/session-check.js [assets/www]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), SH = process.env.SHOTS, H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const T = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2' };
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(WWW, new URL(q.url, 'http://x').pathname.replace(/^\/ekran\//, '')); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', T[path.extname(f)] || 'application/octet-stream'); r.end(fs.readFileSync(f)); });
  await new Promise(z => srv.listen(0, z)); const B = 'http://localhost:' + srv.address().port + '/ekran/';
  const b = await chromium.launch(), fail = [], ok = (c, m) => { if (!c) fail.push(m); }, rooms = {};
  let sessions, signal, down, feeds, resets = 0, sent = '';
  const CAP = 'cap-key-0123456789abcdef', caps = p => p.evaluate(() => [window.__remote.captions, sessionStorage.getItem('cuk.cap')].join('|'));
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
  const phone = async (k, extra = '') => { const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })).newPage(); p.on('pageerror', e => fail.push('phone: ' + e.message)); await p.routeWebSocket(/realtime\/v1\/websocket/, wsRoom); await p.goto(B + 'remote.html#s=' + k + extra); return p; };
  const text = p => p.evaluate(() => document.body.innerText), cover = p => p.evaluate(() => window.__S.cover);
  const wait = async (f, m, p, n = 40) => { for (let i = 0; i < n; i++) { if (await f()) return true; if (p) await tick(p, 1); else await new Promise(z => setTimeout(z, 50)); } fail.push(m); return false; };
  const key = c => c.repeat(32), dark = p => p.evaluate(() => window.__remote.send({ cmd: 'cover', c: 'dark' }));
  for (const native of [true, false]) {
    for (const k in rooms) delete rooms[k]; const w = native ? 'Android: ' : 'MSX: '; down = false; feeds = 0; signal = key('f'); sessions = [{ id: 'one', key: key('a'), left_s: 14400 }, { id: 'two', key: key('b'), left_s: 14400 }, { id: 'bad', key: 'short', left_s: 100 }, { id: 'old', key: key('e'), left_s: 0 }];
    const tv = await tvPage(native);
    await wait(() => size(key('a')) === 1 && size(key('b')) === 1 && size(key('f')) === 1, w + 'the TV did not join the rooms', tv); ok(!size('short') && !size(key('e')), w + 'a bad or finished session was opened');
    ok(!(await tv.evaluate(() => JSON.stringify(Object.assign({}, localStorage)))).includes(key('a')), w + 'a session key is kept on the TV');
    const ph = await phone(key('a'), '&c=' + CAP); await wait(() => ph.$('#cols'), w + 'the phone does not get the screen');
    ok(!ph.url().includes(key('a')) && !(await ph.evaluate(() => JSON.stringify(Object.assign({}, localStorage)))).includes(key('a')), w + 'the phone keeps the key in the address or for good');
    if (SH && native) await ph.screenshot({ path: SH + '/session-phone.png' });
    await ph.reload(); await wait(() => ph.$('#cols'), w + 'the phone loses the session on reload');
    ok(await caps(ph) === CAP + '|' + CAP && !ph.url().includes(CAP) && !(await ph.evaluate(() => JSON.stringify(Object.assign({}, localStorage)))).includes(CAP), w + 'the captions key: ' + await caps(ph));
    await dark(ph); await wait(async () => await cover(tv) === 'dark', w + 'a command from the session does nothing');
    await ph.evaluate(() => window.__remote.send({ cmd: 'cover', c: 'auto' })); await wait(async () => await cover(tv) !== 'dark', w + 'the cover does not go away');
    // a link without a captions key in the same tab forgets the earlier one
    { const q = await phone(key('7'), '&c=' + CAP); await q.goto('about:blank'); await q.goto(B + 'remote.html#s=' + key('7')); ok(await caps(q) === '|', w + 'an old captions key stays: ' + await caps(q)); await q.context().close(); }
    // a ring brings the end of a session at once; the other phone goes on
    const ph2 = await phone(key('b')); await wait(() => ph2.$('#cols'), w + 'the second phone does not get the screen');
    sessions = sessions.slice(1, 2); const f0 = feeds; for (let i = 0; i < 6; i++) for (const o of rooms['realtime:ekran-' + key('f')]) o.send(JSON.stringify({ topic: 'realtime:ekran-' + key('f'), event: 'broadcast', payload: { type: 'broadcast', event: 'k', payload: {} }, ref: null }));
    await tick(tv, 4); await wait(async () => /Сеанс завершено/.test(await text(ph)), w + 'the phone does not say that the session is over', tv); ok(await caps(ph) === '|', w + 'the captions key outlives the session: ' + await caps(ph)); ok(!sent.includes(CAP), w + 'the captions key went to the TV'); ok(feeds - f0 >= 1 && feeds - f0 <= 2, w + 'six rings asked ' + (feeds - f0) + ' times');
    if (SH && native) await ph.screenshot({ path: SH + '/session-over.png' });
    await wait(() => size(key('a')) === 0, w + 'the TV stays in the room of an ended session', tv);
    const ph1b = await phone(key('a')); await ph1b.waitForTimeout(300); await dark(ph1b); await tick(tv, 3); ok(await cover(tv) !== 'dark', w + 'an old key still controls the screen'); ok(!(await ph1b.$('#cols')), w + 'an old key still shows the remote');
    await dark(ph2); await wait(async () => await cover(tv) === 'dark', w + 'the other session was cut off too'); await ph2.evaluate(() => window.__remote.send({ cmd: 'cover', c: 'auto' })); await tick(tv, 1);
    // «Новий код» on the TV closes the session for good although Church UA still names it
    await tv.evaluate(() => { window.__S.screen = 'remote'; window.__kioskMenu && 0; }); await tv.evaluate(() => { window.__kioskMenu(); document.querySelector('.menu [data-arg="remote"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); }); await tick(tv, 1);
    ok(/Відкрито з Church UA/.test(await text(tv)), w + 'the TV does not say that a remote is open'); if (SH) await tv.screenshot({ path: SH + '/session-tv-' + (native ? 'android' : 'msx') + '.png' });
    await tv.evaluate(() => document.querySelector('[data-act="newpin"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))); await tick(tv, 3); await wait(() => size(key('b')) === 0, w + '«Новий код» keeps the session', tv); await tick(tv, 130); ok(size(key('b')) === 0, w + 'the session came back after «Новий код»'); ok(resets === 1, w + 'Church UA was told of «Новий код» ' + resets + ' times'); resets = 0;
    // the same press with no internet: closed at once, told when the line is back, and a session opened later works
    sessions = [{ id: 'off', key: key('9'), left_s: 9000 }]; await wait(() => size(key('9')) === 1, w + 'no session after «Новий код»', tv, 70); down = true;
    await tv.evaluate(() => document.querySelector('[data-act="newpin"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))); await tick(tv, 2); await wait(() => size(key('9')) === 0, w + '«Новий код» without internet does nothing', tv); ok(resets === 0, 'reset while down');
    sessions.push({ id: 'unseen', key: key('8'), left_s: 9000 }); down = false; await wait(() => resets === 1, w + 'Church UA never hears of «Новий код»', tv, 130); ok(size(key('9')) + size(key('8')) === 0, w + 'a session from before «Новий код» opened'); resets = 0;
    // time up between two answers, and nobody to ask
    sessions = [{ id: 'short', key: key('c'), left_s: 100 }]; await wait(() => size(key('c')) === 1, w + 'a new session was not opened within a minute', tv, 70) ; down = true; await tick(tv, 125); ok(size(key('c')) === 0, w + 'the time is up and the room is open');
    down = false; sessions = [{ id: 'long', key: key('d'), left_s: 9000 }]; for (let i = 0; i < 5 && size(key('d')) !== 1; i++) await tick(tv, 30); ok(size(key('d')) === 1, w + 'no session after the outage'); down = true; await tick(tv, 200); ok(size(key('d')) === 1, w + 'a short outage closed the session'); await tick(tv, 130); ok(size(key('d')) === 0, w + 'open for over 5 minutes with nobody to ask');
    for (const p of [ph, ph1b, ph2, tv]) await p.context().close();
  }
  await b.close(); srv.close();
  if (fail.length) { console.log('session-check:\n  ' + fail.join('\n  ')); process.exit(1); } console.log('session-check: OK (remote from Church UA on Android and MSX, ended five ways; a ring brings a change at once)'); process.exit(0);
})();
