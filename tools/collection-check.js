// KIOSK-COLLECTION-01: the phone opens a songbook or a prepared set, starts from any song, walks on into the next and back into
// the previous one; covers, Scripture, «До залу» and a reloaded phone page all keep the song and the verse. SHOTS=dir saves pictures.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), SH = process.env.SHOTS;
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
let slow = 0;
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
    const p = q.url.split('?')[0]; let body = ''; for await (const c of q) body += c;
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
  await cmd({ cmd: 'hall' }); await ph.goto(`http://127.0.0.1:${srv.address().port}/?k=123456`);
  await ph.waitForSelector('#cols'); await ph.tap('#cols'); await ph.waitForSelector('[data-p="l0"]'); await snap('c1-lists');
  ok(/Збірки.*Причастя.*Збірники.*Пісні церкви.*30/s.test(await ph.textContent('#sheet')), 'collections: ' + await ph.textContent('#sheet'));
  await ph.tap('[data-p="l1"]'); await ph.waitForSelector('[data-p="s29"]'); await snap('c2-songs');
  await ph.fill('#flt', '12'); ok(await ph.locator('.sl button').count() === 1, 'number filter'); await ph.fill('#flt', 'пісня 5'); ok(/Пісня 5/.test(await ph.textContent('#sl')), 'title filter');
  await ph.tap('[data-p="s4"]'); await at(5, 0, 'start from the picked song'); await shows('Пісні церкви.*5 із 30', 'no place on the phone'); await ph.waitForTimeout(1500); await snap('c3-song');
  for (let i = 0; i < 3; i++) await cmd({ cmd: 'next' }); await at(6, 0, 'over the end into the next song');
  await cmd({ cmd: 'prev' }); await at(5, 2, 'back into the end of the previous song');
  await cmd({ cmd: 'prev' }); await at(5, 1, 'one verse back');
  // a cover keeps the place; the phone says where; ‹ › are off; taking it off returns
  await cmd({ cmd: 'cover', c: 'prayer' }); await held(5, 1, 'prayer cover'); await shows('Пісня чекає.*5 із 30.*2 із 3', 'the phone does not show the waiting song'); await snap('c4-cover');
  await cmd({ cmd: 'next' }); await held(5, 1, 'next under a cover');
  await ph.reload(); await ph.waitForSelector('.back'); await ph.waitForTimeout(400); await ph.tap('.back'); await at(5, 1, 'return after a reload');
  await cmd({ cmd: 'cover', c: 'dark' }); await cmd({ cmd: 'cover', c: 'auto' }); await at(5, 1, 'cover taken off');
  // from cover to cover, and Scripture with its own steps
  await cmd({ cmd: 'cover', c: 'prayer' }); await cmd({ cmd: 'scripture', ref: 'Буття 1:1' }); await cmd({ cmd: 'next' }); await cmd({ cmd: 'next' }); await cmd({ cmd: 'cover', c: 'dark' }); await held(5, 1, 'prayer, Scripture, dark'); await cmd({ cmd: 'resume' }); await at(5, 1, 'return after Scripture');
  slow = 500; await cmd({ cmd: 'scripture', ref: 'Марка 3:1' }); await cmd({ cmd: 'next' }); await cmd({ cmd: 'next' }); await cmd({ cmd: 'resume' }); await tv.waitForTimeout(1500); await at(5, 1, 'a late verse covered the song'); slow = 0;
  await cmd({ cmd: 'hall' }); await held(5, 1, 'hall'); await ph.waitForTimeout(1500); ok(await ph.locator('.big').count() === 2, '‹ › for the hall slides are gone while a song waits'); await cmd({ cmd: 'resume' }); await at(5, 1, 'return from the hall');
  await cmd({ cmd: 'next' }); await cmd({ cmd: 'next' }); await at(6, 0, 'the collection goes on after a return');
  // the ends, and a set with the same song twice
  await cmd({ cmd: 'play', b: 'b1', id: id(1), pos: 0 }); await cmd({ cmd: 'prev' }); await at(1, 0, 'before the first song');
  await cmd({ cmd: 'play', b: 'b1', id: id(30), pos: 29 }); for (let i = 0; i < 4; i++) await cmd({ cmd: 'next' }); await at(30, 2, 'after the last song');
  await cmd({ cmd: 'play', b: 'set:s1', id: id(7), pos: 2 }); let s = await st(); ok(s.col && s.col.pos === 2 && s.col.set, 'the second time of a repeated song: ' + JSON.stringify(s.col));
  await cmd({ cmd: 'prev' }); await at(3, 2, 'back in the set'); await cmd({ cmd: 'play', b: 'b1', id: 'gone', pos: 99 }); await at(3, 2, 'a song that left the songbook');
  // the list opens on the song that is on
  await cmd({ cmd: 'play', b: 'b1', id: id(25), pos: 24 }); await shows('25 із 30', 'place after a jump'); await ph.waitForTimeout(400); await ph.tap('.col'); await ph.waitForSelector('.sl .cur'); await ph.waitForTimeout(300); await snap('c5-current');
  ok(await ph.evaluate(() => { const c = document.querySelector('.sl .cur').getBoundingClientRect(); return c.top > 0 && c.bottom < innerHeight; }), 'the current song is out of sight in the list'); await ph.tap('[data-p="close"]');
  // the TV remote and MSX: a song opened from the songbook list goes on the same way
  await cmd({ cmd: 'hall' }); await tv.evaluate(() => { window.__S.songs.book = 'b1'; window.__kioskSongs.go('songs'); }); await tv.waitForTimeout(300);
  await tv.evaluate(() => document.querySelectorAll('.srow')[2].dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))); await at(3, 0, 'TV list'); for (let i = 0; i < 3; i++) await tv.keyboard.press('ArrowRight'); await at(4, 0, 'TV ▶ into the next song'); await tv.keyboard.press('ArrowLeft'); await at(3, 2, 'TV ◀ back');
  await ph.setViewportSize({ width: 320, height: 640 }); await ph.waitForTimeout(1200); ok(!(await ph.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'sideways scroll at 320 px'); await snap('c6-320');
  await b.close(); srv.close();
  if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('collections: any song first, next and previous over the ends, covers and reloads keep the place OK');
  process.exit(0);
})();
