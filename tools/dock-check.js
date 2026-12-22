// KIOSK-REMOTE-DOCK-01: ‹ › stay in reach when the phone page is scrolled, a swipe over the words is a step, recent songs and passages
// come back in one tap, and a screen that does not answer is said plainly, with no old press played later. SHOTS=dir saves pictures.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), SH = process.env.SHOTS;
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
let slow = 0, dead = false; const asked = [];
(async () => {
  const b = await chromium.launch(), fail = [], ok = (c, m) => { if (!c) fail.push(m); };
  const tv = await b.newPage({ viewport: { width: 1280, height: 720 } });
  tv.on('pageerror', e => fail.push('TV: ' + e.message));
  await tv.route('**/rest/v1/**', async r => {
    const q = r.request(), u = new URL(q.url()); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    if (u.pathname.endsWith('/bible_verses')) return new Promise(z => setTimeout(z, slow)).then(() => r.fulfill({ headers: H, json: [{ verse: 1, text: 'Вірш.' }] }));
    const fn = u.pathname.split('/').pop();
    if (fn === 'touch_screen') return r.fulfill({ headers: H, json: { status: 'active' } });
    if (fn === 'get_screen_feed') return r.fulfill({ headers: H, json: { status: 'active', feed: await tv.evaluate(() => window.DEMO.feed(Date.now(), 'weekday')) } });
    if (fn === 'get_screen_live') return r.fulfill({ headers: H, json: { status: 'active', live: null } });
    return r.fulfill({ status: 404, headers: H, json: {} });
  });
  const id = n => '11111111-1111-4111-8111-1111111111' + String(n).padStart(2, '0');
  const song = n => ({ id: id(n), title: 'Пісня ' + n, author: null, credit_line: null, key: null, language: 'uk', rights_state: 'public_domain', lyrics_allowed: true, sung_order: [],
    sections: [1, 2, 3].map(k => ({ label: String(k), is_chorus: false, lines: ['Рядок ' + n + '.' + k, 'другий рядок'] })) });
  await tv.route('https://churches.tools/**', r => {
    const u = new URL(r.request().url()); if (!u.pathname.endsWith('/screen-songs')) return r.fulfill({ status: 404, headers: H, json: {} });
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    const ids = u.searchParams.get('ids'); if (ids) return r.fulfill({ headers: H, json: { ok: true, songs: ids.split(',').map(x => song(+x.slice(-2))) } });
    return r.fulfill({ headers: H, json: { ok: true, songbooks: [{ id: 'b1', title: 'Пісні церкви', source: 'own', is_published: true, number_mode: 'rank', songs: Array.from({ length: 30 }, (_, k) => ({ id: id(k + 1), number: k + 1, title: 'Пісня ' + (k + 1) })) }],
      sets: [{ id: 's1', title: 'Причастя', scheduled_date: null, items: [7, 3, 7].map((n, k) => ({ song_id: id(n), position: k + 1, key: null, verse_plan: null })) }] } });
  });
  await tv.addInitScript(() => localStorage.setItem('cuk.token', JSON.stringify('tok')));
  await tv.goto('file://' + WWW + '/index.html?nosplash=1');
  await tv.waitForFunction(() => window.__S && window.__S.phase === 'active', null, { timeout: 15000 });
  await tv.evaluate(() => window.__kioskSongs.sync(false));
  let shots = 0;
  const srv = http.createServer(async (q, r) => {
    const p = q.url.split('?')[0]; if (dead && p.startsWith('/api')) { asked.push(p); return; } let body = ''; for await (const c of q) body += c;
    try {
      if (p === '/') { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end(fs.readFileSync(WWW + '/remote.html')); }
      if (p.startsWith('/fonts/')) return r.end(fs.readFileSync(WWW + p));
      if (p === '/api/shot') { shots++; r.setHeader('content-type', 'image/jpeg'); return r.end(await tv.screenshot({ type: 'jpeg', quality: 70 })); }
      if (p === '/api/state' || p === '/api/cmd') { r.setHeader('content-type', 'application/json'); return r.end(await tv.evaluate(x => x ? window.__kioskRemote(x) : window.__kioskState(1), body)); }
    } catch (e) { /* closing */ }
    r.statusCode = 404; r.end();
  });
  await new Promise(z => srv.listen(0, z));
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const ph = await ctx.newPage(); ph.on('pageerror', e => fail.push('phone: ' + e.message));
  const snap = async n => { if (SH) { await ph.waitForTimeout(500); await ph.screenshot({ path: `${SH}/${n}.png` }); } };
  const ref = () => tv.evaluate(() => JSON.parse(window.__kioskState()).scripture.ref);
  const until = async (want, what) => { for (let i = 0; i < 50; i++) { if (await ref() === want) return; await tv.waitForTimeout(100); } fail.push(what + ': «' + await ref() + '» instead of «' + want + '»'); };
  const st = () => tv.evaluate(() => JSON.parse(window.__kioskState()));
  const at = async (n, i, what) => { let s; for (let k = 0; k < 40; k++) { s = await st(); if (s.screen === 'song' && s.song && s.song.title === 'Пісня ' + n && s.song.i === i) return; await tv.waitForTimeout(100); } fail.push(what + ': ' + JSON.stringify([s.screen, s.cover, s.song && s.song.title, s.song && s.song.i]) + ' instead of ' + n + '/' + i); };
  const held = async (n, i, what) => { const s = await st(); ok(s.hold && s.hold.title === 'Пісня ' + n && s.hold.i === i && s.screen !== 'song', what + ': ' + JSON.stringify([s.screen, s.hold])); };
  const cmd = c => tv.evaluate(x => window.__kioskRemote(x), c), text = () => ph.textContent('body');
  const shows = async (re, what) => { await ph.waitForFunction(x => new RegExp(x).test(document.body.textContent), re, { timeout: 5000 }).catch(async () => fail.push(what)); };
  const docked = () => ph.evaluate(() => document.body.classList.contains('docked'));
  const swipe = (dx, dy) => ph.evaluate(([dx, dy]) => { const el = document.querySelector('.swp'), b = el.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + 30, T = (X, Y) => new Touch({ identifier: 1, target: el, clientX: X, clientY: Y });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [T(x, y)], changedTouches: [T(x, y)] })); el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [T(x + dx, y + dy)] })); }, [dx, dy]);
  await cmd({ cmd: 'hall' }); await ph.goto(`http://127.0.0.1:${srv.address().port}/?k=123456`); await ph.waitForSelector('#cols');
  await cmd({ cmd: 'play', b: 'b1', id: id(5), pos: 4 }); await cmd({ cmd: 'play', b: 'b1', id: id(8), pos: 7 }); await ph.waitForSelector('.swp'); await ph.waitForTimeout(300);
  await ph.evaluate(() => scrollTo(0, 0)); await ph.waitForTimeout(200); ok(!(await docked()), 'two pairs of ‹ › at once');
  await ph.evaluate(() => scrollTo(0, document.body.scrollHeight)); await ph.waitForTimeout(500); ok(await docked(), 'no ‹ › at the end of the page'); await snap('d1-dock');
  await ph.tap('#dock .pri'); await at(8, 1, 'next from the bar'); await ph.tap('#dock .d >> nth=0'); await at(8, 0, 'back from the bar');
  await ph.evaluate(() => scrollTo(0, document.body.scrollHeight)); await ph.waitForTimeout(400);
  const last = await ph.evaluate(() => { const a = [...document.querySelectorAll('.wrap .muted')].pop().getBoundingClientRect(), d = document.getElementById('dock').getBoundingClientRect(); return a.bottom <= d.top; }); ok(last, 'the bar covers the end of the page');
  await ph.focus('#no'); await ph.waitForTimeout(200); ok(!(await docked()), 'the bar stays over a field being typed in'); await ph.evaluate(() => document.activeElement.blur()); await ph.waitForTimeout(1500);
  await ph.evaluate(() => scrollTo(0, document.body.scrollHeight)); await ph.waitForTimeout(400); ok(await docked(), 'the bar did not return after typing');
  await ph.tap('#dtop'); await ph.waitForTimeout(900); ok(!(await docked()), 'the bar did not leave at the top');
  await swipe(-120, 6); await at(8, 1, 'swipe to the left'); await ph.waitForTimeout(300); await swipe(120, 6); await at(8, 0, 'swipe to the right'); await swipe(-60, 90); await swipe(-20, 0); await ph.waitForTimeout(300); await at(8, 0, 'a scroll or a tap turned a verse');
  ok(/№ 8.*№ 5/s.test(await ph.textContent('.rec')), 'recent songs: ' + await ph.textContent('.rec')); await ph.tap('.rec .chip >> nth=1'); await at(5, 0, 'a recent song');
  await cmd({ cmd: 'scripture', ref: 'Івана 3:16' }); await cmd({ cmd: 'scripture', ref: 'Псалом 23' }); await cmd({ cmd: 'resume' }); await at(5, 0, 'back to the song'); await shows('Псалом 23.*Івана 3:16', 'recent passages are not offered');
  // the screen stops answering
  dead = true; await ph.waitForFunction(() => !!document.querySelector('.lost'), null, { timeout: 25000 }).catch(() => fail.push('a dead screen is not told')); await ph.evaluate(() => scrollTo(0, 0)); await snap('d2-lost');
  await ph.tap('.big.pri'); await ph.waitForTimeout(200); await ph.tap('.big.pri'); await ph.waitForTimeout(4600); dead = false;
  await ph.waitForFunction(() => !document.querySelector('.lost'), null, { timeout: 15000 }).catch(() => fail.push('the phone did not come back by itself')); await ph.waitForTimeout(600); await at(5, 0, 'an old press was played after the return');
  await ph.setViewportSize({ width: 320, height: 640 }); await ph.evaluate(() => scrollTo(0, 700)); await ph.waitForTimeout(600); ok(!(await ph.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'sideways scroll at 320 px'); await snap('d3-320');
  await b.close(); srv.closeAllConnections(); srv.close();
  if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('remote bar: ‹ › always in reach, swipe, recent songs and passages, lost connection OK');
  process.exit(0);
})();
