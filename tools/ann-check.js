// KIOSK-ANN-01: «Оголошення» from the phone, the TV remote and MSX: the church's announcements one by one, only a person turns
// them, a new one does not change the page, a held song comes back. SHOTS=dir saves pictures.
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
  const news = (...t) => tv.evaluate(t => { window.__S.feed.announcements = t.map(x => ({ title: x, excerpt: 'Подробиці: ' + x, published_at: null, cover_image_url: null })); window.__kioskRemote({ cmd: 'size', d: 0 }); }, t);
  const main = () => tv.evaluate(() => { const e = [...document.querySelectorAll('#main .slide.on')].pop(); return e ? e.textContent : ''; });
  const on = async (re, what) => { for (let i = 0; i < 40; i++) { if (re.test(await main())) return; await tv.waitForTimeout(100); } fail.push(what + ': ' + (await main()).slice(0, 120)); };
  const press = async k => { await tv.keyboard.press(k); await tv.waitForTimeout(200); };
  await cmd({ cmd: 'hall' }); await news(); await ph.goto(`http://127.0.0.1:${srv.address().port}/?k=123456`); await ph.waitForSelector('#cols');
  const chip = '.chip:text-is("Оголошення")';
  await ph.tap(chip); await on(/Оголошень зараз немає/, 'empty hall'); await shows('Зараз немає жодного', 'empty phone');
  await cmd({ cmd: 'hall' }); await news('Перше', 'Друге', 'Третє');
  await cmd({ cmd: 'play', b: 'b1', id: id(5), pos: 4 }); await cmd({ cmd: 'next' }); await at(5, 1, 'song before'); await ph.waitForTimeout(1500);
  await ph.tap(chip); await on(/1 із 3Перше/, 'the button on the phone'); await ph.waitForSelector('.annl'); await ph.evaluate(() => scrollTo(0, 0)); await snap('a1-ann');
  await ph.tap('.big.pri'); await on(/2 із 3Друге/, 'phone ›'); await ph.tap('.big >> nth=0'); await on(/1 із 3Перше/, 'phone ‹'); await ph.tap('.annl button >> nth=2'); await on(/3 із 3Третє/, 'a tap in the list');
  await press('ArrowRight'); await on(/1 із 3Перше/, 'TV ▶ after the last'); await press('ArrowRight'); await on(/2 із 3Друге/, 'TV ▶'); await press('ArrowLeft'); await press('ArrowRight'); await on(/2 із 3Друге/, 'TV ◀ ▶');
  await news('Нове', 'Перше', 'Друге', 'Третє'); await tv.waitForTimeout(1500); await on(/3 із 4Друге/, 'a new announcement changed the page');
  await tv.waitForTimeout(16000); await on(/3 із 4Друге/, 'the page turned by itself');
  await ph.tap('.chip:text-is("Гортаються самі")'); await tv.waitForTimeout(12000); await on(/3 із 4Друге/, 'turned too early'); await tv.waitForTimeout(3500); await on(/4 із 4Третє/, 'does not turn by itself');
  await press('Enter'); ok((await st()).ann.rotate === false, 'OK does not stop it'); await tv.waitForTimeout(16000); await on(/4 із 4Третє/, 'turned after a stop');
  await press('Escape'); await at(5, 1, 'back to the song');
  await cmd({ cmd: 'cover', c: 'ann' }); await on(/1 із 4Нове/, 'opened anew'); await cmd({ cmd: 'hall' }); await news('Одне');
  await cmd({ cmd: 'cover', c: 'ann' }); await on(/ОголошенняОдне/, 'one announcement'); const s1 = await st(); ok(s1.ann && s1.ann.list.length === 1 && s1.cover === 'ann', 'state: ' + JSON.stringify(s1.ann));
  await press('Escape'); ok((await st()).cover === 'auto', 'BACK leaves the announcements');
  await tv.evaluate(() => { window.__S.feed.items = [{ key: 'n', kind: 'note', payload: { text: 'Чай після зібрання' }, ends_at: null }, { key: 'p', kind: 'pin_announcement', payload: { title: 'Прибирання', excerpt: 'Субота, 10:00' }, ends_at: null }, { key: 'x', kind: 'note', payload: { text: 'Старе' }, ends_at: '2020-01-01T00:00:00Z' }]; });
  await cmd({ cmd: 'cover', c: 'ann' }); await on(/1 із 3Чай після зібрання/, 'a note for this screen'); await cmd({ cmd: 'next' }); await on(/2 із 3Прибирання/, 'a pinned announcement');
  // Church UA's own settings: events after the news, one title once, rotate and seconds; a press wins until the church changes its mind
  const church = (rotate, seconds) => tv.evaluate(a => { const f = window.__S.feed; f.items = []; f.screen.ann = a; f.announcements = [{ title: 'Новина' }, null]; f.announcement_events = [{ title: 'Новина' }, { title: 'Подія', excerpt: 'Субота' }, { title: 'Подія' }]; window.__kioskRemote({ cmd: 'size', d: 0 }); }, { rotate, seconds });
  const rot = async (v, what) => { const s = await st(); ok(s.ann && s.ann.rotate === v, what + ': ' + JSON.stringify(s.ann)); };
  await cmd({ cmd: 'hall' }); await church(true, 10); await cmd({ cmd: 'cover', c: 'ann' });
  await rot(false, 'an older press on this screen must stay'); await church(false, 10); await rot(false, 'church: stand still');
  await church(true, 10); await rot(true, 'church: rotate'); ok((await st()).ann.list.join() === 'Новина,Подія', 'news and events: ' + (await st()).ann.list);
  await cmd({ cmd: 'ann', i: 0 }); await on(/1 із 2Новина/, 'the news come first'); await tv.waitForTimeout(8000); await on(/1 із 2Новина/, 'turned before 10 s'); await tv.waitForTimeout(3500); await on(/2 із 2Подія/, '10 s from Church UA');
  await press('Enter'); await rot(false, 'OK stops it'); await church(true, 30); await rot(false, 'a press must win over the same setting'); await tv.waitForTimeout(11500); await on(/2 із 2Подія/, 'turned after OK');
  await church(false, 30); await rot(false, 'church stopped it'); await church(true, 10); await rot(true, 'a new choice in Church UA wins');
  await tv.evaluate(() => { const f = window.__S.feed; f.screen.ann = { rotate: 'x', seconds: 'y' }; f.announcement_events = null; }); await on(/Новина/, 'odd values');
  await cmd({ cmd: 'cover', c: 'prayer' }); await on(/Помолимось разом/, 'prayer words');
  await b.close(); srv.closeAllConnections(); srv.close();
  if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('announcements: phone button, list, ‹ ›, TV arrows, empty state, place kept, back to the song, events and settings from Church UA OK');
  process.exit(0);
})();
