// KIOSK-SERVICE-01: the phone leads the service of Church UA: start from any item, ‹ › through verses and items, covers and songs of
// this screen keep the place, Church UA and the phone stay in step, no press is lost, nothing without the admin's switch. SHOTS=dir.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), SH = process.env.SHOTS;
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
// a stand-in for Church UA: one place for everybody, the same rules as src/lib/screens/service-remote.ts
const LY = n => [1, 2, 3].map(k => 'Куплет ' + k + '\nРядок ' + n + '.' + k + '\nдругий рядок').join('\n\n');
const IT = [['song', 'Перша пісня', null, 3], ['prayer', null, null, 0], ['scripture', null, 'Івана 3:16', 0], ['song', 'Друга пісня', null, 3], ['sermon', null, null, 0]]
  .map((x, k) => ({ id: 'i' + k, kind: x[0], title: x[1], reference: x[2], n: x[3] }));
let allow = true, mode = null, place = { index: 0, sub: 0 }, rev = 0, posts = 0, lag = 60;
const live = () => { if (!mode) return null; const it = IT[place.index], b = { rev: 'r' + rev, source: 'service', mode, kind: 'other' }; if (mode !== 'live') return b;
  return it.kind === 'song' ? { ...b, kind: 'song', title: it.title, lyrics: LY(place.index), sub_index: place.sub } : it.kind === 'scripture' ? { ...b, kind: 'scripture', reference: it.reference } : b; };
const service = c => { let moved, reason;
  if (c) { posts++; moved = true;
    if (c.type === 'item') { place = { index: IT.findIndex(x => x.id === c.id), sub: c.sub || 0 }; mode = 'live'; }
    else if (c.type === 'mode') mode = c.mode;
    else if (c.from.index !== place.index || c.from.sub !== place.sub) { moved = false; reason = 'moved'; }
    else { const n = IT[place.index].n, z = place.sub + c.delta; if (z >= 0 && z < n) place = { index: place.index, sub: z }; else if (!IT[place.index + c.delta]) { moved = false; reason = 'edge'; } else { const k = place.index + c.delta; place = { index: k, sub: c.delta < 0 ? Math.max(0, IT[k].n - 1) : 0 }; } }
    if (moved) rev++; }
  return { ok: true, allowed: allow, shown: true, moved, reason, service: allow ? { title: 'Недільне служіння', starts_at: null, mode, place: mode ? place : null, items: IT } : undefined }; };
(async () => {
  const b = await chromium.launch(), fail = [], ok = (c, m) => { if (!c) fail.push(m); };
  const tv = await b.newPage({ viewport: { width: 1280, height: 720 } });
  tv.on('pageerror', e => fail.push('TV: ' + e.message));
  await tv.route('**/rest/v1/**', async r => {
    const q = r.request(), u = new URL(q.url()); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    if (u.pathname.endsWith('/bible_verses')) return r.fulfill({ headers: H, json: [{ verse: +(/verse=gte\.(\d+)/.exec(u.search) || [0, 1])[1], text: 'Вірш.' }] });
    const fn = u.pathname.split('/').pop();
    if (fn === 'touch_screen') return r.fulfill({ headers: H, json: { status: 'active' } });
    if (fn === 'get_screen_feed') return r.fulfill({ headers: H, json: { status: 'active', feed: await tv.evaluate(on => { const f = window.DEMO.feed(Date.now(), 'weekday'); f.screen.look = Object.assign({}, f.screen.look, { kiosk: { service: on } }); return f; }, allow) } });
    if (fn === 'get_screen_live') return r.fulfill({ headers: H, json: { status: 'active', live: live() } });
    return r.fulfill({ status: 404, headers: H, json: {} });
  });
  const id = n => '11111111-1111-4111-8111-1111111111' + String(n).padStart(2, '0');
  const song = n => ({ id: id(n), title: 'Пісня ' + n, author: null, credit_line: null, key: null, language: 'uk', rights_state: 'public_domain', lyrics_allowed: true, sung_order: [],
    sections: [1, 2, 3].map(k => ({ label: String(k), is_chorus: false, lines: ['Рядок ' + n + '.' + k, 'другий рядок'] })) });
  await tv.route('https://churches.tools/**', r => {
    const u = new URL(r.request().url()); if (u.pathname.endsWith('/screen-service')) { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H }); const c = r.request().postData(); return new Promise(z => setTimeout(z, lag)).then(() => r.fulfill({ headers: H, json: service(c ? JSON.parse(c) : null) })); }
    if (!u.pathname.endsWith('/screen-songs')) return r.fulfill({ status: 404, headers: H, json: {} });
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
  const st = () => tv.evaluate(() => JSON.parse(window.__kioskState(1))), cmd = c => tv.evaluate(x => window.__kioskRemote(x), c);
  const at = async (i, sub, what) => { let v; for (let k = 0; k < 60; k++) { v = await st(); if (place.index === i && place.sub === sub && v.svc && v.svc.i === i && v.svc.sub === sub) return v; await tv.waitForTimeout(80); } fail.push(what + ': Church UA ' + JSON.stringify(place) + ', phone ' + JSON.stringify(v.svc)); return v; };
  const hall = async (re, what) => tv.waitForFunction(x => new RegExp(x).test(document.getElementById('main').textContent), re, { timeout: 6000 }).catch(() => fail.push(what));
  const shows = async (re, what) => ph.waitForFunction(x => new RegExp(x).test(document.body.textContent), re, { timeout: 6000 }).catch(() => fail.push(what));
  await cmd({ cmd: 'hall' }); await ph.goto(`http://127.0.0.1:${srv.address().port}/?k=123456`);
  await shows('Недільне служіння.*Пунктів: 5', 'the service is not offered before its start'); await snap('v1-before');
  await ph.tap('#svc'); await ph.waitForSelector('[data-p="s4"]'); await snap('v2-list');
  await ph.tap('[data-p="s0"]'); await at(0, 0, 'start from the first item'); await hall('Рядок 0\\.1', 'the hall does not show the song'); await shows('Служіння триває', 'the phone does not show the service'); await ph.waitForTimeout(1500); await snap('v3-song');
  // four quick taps are four steps
  for (let i = 0; i < 4; i++) await ph.tap('.big.pri'); await at(2, 0, 'four quick taps'); await hall('Івана 3:16.*Вірш', 'the hall does not show the verse');
  await ph.waitForTimeout(1300); await ph.tap('.big >> nth=0'); await at(1, 0, 'one back'); await ph.waitForTimeout(1300); await ph.tap('.big >> nth=0'); await at(0, 2, 'back to the last verse of the song'); await hall('Рядок 0\\.3', 'the hall is not on the last verse');
  await ph.waitForTimeout(1300); await ph.tap('.pip >> nth=1'); await at(0, 1, 'a verse by its number');
  // covers and a song of this screen: the service stays where it was
  const p0 = posts; await cmd({ cmd: 'cover', c: 'prayer' }); await cmd({ cmd: 'next' }); await tv.waitForTimeout(400); ok(posts === p0, 'a press under a cover moved the service'); await shows('Служіння чекає.*Повернутися до служіння', 'no way back from a cover'); await snap('v4-cover');
  ok(await ph.locator('.big').count() === 0, '‹ › are offered under a cover'); await ph.reload(); await ph.waitForSelector('.back'); await ph.waitForTimeout(400); await ph.tap('.back'); await at(0, 1, 'after a cover and a reload'); await hall('Рядок 0\\.2', 'the hall did not return to the verse');
  await cmd({ cmd: 'play', b: 'b1', id: id(5), pos: 4 }); await cmd({ cmd: 'next' }); await tv.waitForTimeout(300); let s = await st(); ok(s.screen === 'song' && s.song.i === 1 && posts === p0, 'a song of this screen moved the service');
  await cmd({ cmd: 'svback' }); await at(0, 1, 'after a song of this screen'); await hall('Рядок 0\\.2', 'the hall did not return from the song');
  await cmd({ cmd: 'scripture', ref: 'Псалом 23:1' }); await cmd({ cmd: 'next' }); await tv.waitForTimeout(300); ok(posts === p0, 'a verse step moved the service'); await cmd({ cmd: 'svback' }); await at(0, 1, 'after Scripture');
  // Church UA moves it: the phone follows, and a press made at the old place does nothing
  place = { index: 3, sub: 1 }; rev++; await at(3, 1, 'the phone does not follow Church UA'); await hall('Рядок 3\\.2', 'the hall does not follow Church UA');
  await tv.evaluate(() => { window.__kioskRemote({ cmd: 'next' }); }); await at(3, 2, 'a step after Church UA'); place = { index: 1, sub: 0 }; rev++; await tv.evaluate(() => window.__kioskRemote({ cmd: 'next' })); await tv.waitForTimeout(500); ok(place.index === 1 && place.sub === 0, 'an old press moved the service: ' + JSON.stringify(place)); await at(1, 0, 'after an old press');
  // «Чорний» in Church UA and back; both ends
  mode = 'blackout'; rev++; for (let k = 0; k < 60 && ((await st()).svc || {}).mode !== 'blackout'; k++) await tv.waitForTimeout(100); await shows('Служіння чекає', 'no «waiting» under «Чорний»'); await cmd({ cmd: 'svback' }); await tv.waitForTimeout(400); ok(mode === 'live' && place.index === 1, 'back from «Чорний»');
  await cmd({ cmd: 'svitem', id: 'i4' }); await at(4, 0, 'jump to the last item'); await cmd({ cmd: 'next' }); await tv.waitForTimeout(400); await at(4, 0, 'after the last item');
  // the TV remote and MSX
  await tv.keyboard.press('ArrowLeft'); await at(3, 2, 'TV ◀'); await tv.keyboard.press('ArrowRight'); await at(4, 0, 'TV ▶');
  await tv.evaluate(() => window.__kioskSongs.go('order')); await tv.waitForSelector('.svp .srow'); ok(await tv.evaluate(() => document.querySelector('.srow.focus') === document.querySelector('.srow.cur')), 'the TV list does not open on the current item');
  await tv.keyboard.press('ArrowUp'); await tv.keyboard.press('ArrowUp'); await tv.keyboard.press('Enter'); await at(2, 0, 'TV list'); await hall('Читаємо Писання', 'the TV list did not return to the hall');
  await ph.setViewportSize({ width: 320, height: 640 }); await ph.waitForTimeout(1200); ok(!(await ph.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'sideways scroll at 320 px'); await snap('v5-320');
  // switched off in Church UA: gone from the phone, nothing is sent
  allow = false; await tv.evaluate(() => { window.__S.feed.screen.look.kiosk.service = false; }); const p1 = posts; s = await st(); ok(!s.svc, 'the service is offered without permission'); await cmd({ cmd: 'next' }); await cmd({ cmd: 'svitem', id: 'i0' }); await tv.waitForTimeout(400); ok(posts === p1, 'a command went out without permission');
  await b.close(); srv.close();
  if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('service: start anywhere, steps, covers, both controllers in step, TV list, permission OK');
  process.exit(0);
})();
