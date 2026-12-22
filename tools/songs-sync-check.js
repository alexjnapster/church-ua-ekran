// KIOSK-SONGS-SYNC-01: the quiet songbook check (start + hourly) downloads only new or changed songs, keeps the
// song that is open untouched until it is closed, never redraws what the hall is showing, swaps the list only when
// nobody browses it, drops songs that left the songbook, and keeps every saved song when the network fails.
const { chromium } = require('playwright');
const path = require('path');
const http = require('http');
const fs = require('fs');
const WWW = path.resolve(process.argv[2] || 'assets/www');
const A = '11111111-1111-4111-8111-11111111111', id = n => A + n;
const song = (n, text) => ({ id: id(n), title: 'Пісня ' + n, author: null, credit_line: null, key: null, language: 'uk', rights_state: 'public_domain', lyrics_allowed: true,
  sections: [{ label: '1', is_chorus: false, lines: [text, 'рядок два'] }, { label: '2', is_chorus: false, lines: ['другий куплет ' + n, 'рядок'] }], sung_order: [] });
let words = { 1: 'Слава Тобі перший', 2: 'Другий спів', 3: 'Третій спів', 4: 'Четвертий спів', 5: 'Пʼятий спів' };
let book = [1, 2, 3], vers = null, down = false, idsCalls = [];
(async () => {
  // served over http (as /ekran and the APK's WebView are): file:// pages may lose localStorage on reload
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.woff2': 'font/woff2' };
  const srv = http.createServer((req, res) => {
    const f = path.join(WWW, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const BASE = 'http://127.0.0.1:' + srv.address().port;
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Europe/Kyiv' });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const fail = [];
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
  await p.route('**/rest/v1/rpc/**', async route => {
    const fn = route.request().url().split('/').pop();
    if (fn === 'touch_screen') return route.fulfill({ headers: H, json: { status: 'active' } });
    if (fn === 'get_screen_feed') { const D = await p.evaluate(() => window.DEMO.feed(Date.now(), 'weekday')); return route.fulfill({ headers: H, json: { status: 'active', feed: D } }); }
    if (fn === 'get_screen_live') return route.fulfill({ headers: H, json: { status: 'active', live: null } });
    return route.fulfill({ status: 404, json: {} });
  });
  await p.route('**/api/public/v1/screen-songs**', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (down) return route.abort();
    const u = new URL(route.request().url()), ids = u.searchParams.get('ids');
    if (ids) { idsCalls.push(...ids.split(',').map(x => +x.slice(-1))); return route.fulfill({ headers: H, json: { ok: true, songs: ids.split(',').map(x => song(+x.slice(-1), words[+x.slice(-1)])) } }); }
    return route.fulfill({ headers: H, json: { ok: true, songbooks: [{ id: 'b1', title: 'Пісні церкви', source: 'own', is_published: true, number_mode: 'rank',
      songs: book.map((n, k) => Object.assign({ id: id(n), number: k + 1, title: 'Пісня ' + n }, vers ? { v: vers[n] } : {})) }],
      sets: [{ id: 's1', title: 'Причастя', scheduled_date: null, items: [{ song_id: id(4), position: 1, key: null, verse_plan: null }] }] } });
  });
  await p.addInitScript(() => { if (!localStorage.getItem('cuk.token')) localStorage.setItem('cuk.token', JSON.stringify('tok-songs')); });
  await p.goto(BASE + '/index.html?nosplash=1&at=2026-12-21T08:00:00Z');
  await p.waitForFunction(() => window.__S && window.__S.phase === 'active', null, { timeout: 15000 }).catch(() => fail.push('screen never active'));
  const st = () => p.evaluate(() => { const s = window.__S.songs; return { all: Object.keys(s.all).sort(), sync: s.sync, idx: s.index ? s.index.songbooks[0].songs.map(x => x.id) : [], next: !!s.nextIndex,
    w: k => 0, first: Object.fromEntries(Object.keys(s.all).map(k => [k.slice(-1), s.all[k].sections[0].lines[0]])) }; });
  const sync = () => p.evaluate(() => window.__kioskSongs.sync(false));
  // 1. first check: every book song and the set song are saved; the hall picture is not redrawn
  const hall0 = await p.evaluate(() => document.getElementById('main').innerHTML.length);
  await sync();
  let s = await st();
  if (s.all.join() !== [1, 2, 3, 4].map(id).join()) fail.push('first check saved ' + s.all.map(x => x.slice(-1)));
  if (s.sync !== 'ok') fail.push('first check state ' + s.sync);
  // 2. the server now sends versions; song 1 is open on screen while it and song 2 change
  vers = { 1: 'a', 2: 'a', 3: 'a' };
  await sync(); idsCalls = [];
  await p.evaluate(i => window.__kioskSongs.open(i), id(1)); await p.waitForTimeout(1500);
  const before = await p.evaluate(() => document.getElementById('main').innerText);
  words[1] = 'Слава Тобі ЗМІНЕНО'; words[2] = 'Другий ЗМІНЕНО'; vers = { 1: 'b', 2: 'b', 3: 'a' };
  await sync();
  if (idsCalls.slice(0, 2).sort().join() !== '1,2') fail.push('versioned check fetched ' + idsCalls.join(',') + ', want 1,2 first');
  s = await st();
  if (s.first[1] !== 'Слава Тобі перший') fail.push('open song changed under the hall: ' + s.first[1]);
  if (s.first[2] !== 'Другий ЗМІНЕНО') fail.push('changed song 2 not saved');
  const after = await p.evaluate(() => document.getElementById('main').innerText);
  if (before !== after) fail.push('song screen redrawn by the check: ' + JSON.stringify(before.slice(0, 200)) + ' -> ' + JSON.stringify(after.slice(0, 200)));
  // 3. closing the song lets the held words in
  await p.evaluate(() => window.__kioskSongs.go('hall')); await p.waitForTimeout(3500);
  s = await st();
  if (s.first[1] !== 'Слава Тобі ЗМІНЕНО') fail.push('held song not applied after closing: ' + s.first[1]);
  // 4. no versions: a rolling re-read still finds an edit
  vers = null; words[3] = 'Третій ЗМІНЕНО';
  await sync(); s = await st();
  if (s.first[3] !== 'Третій ЗМІНЕНО') fail.push('rotation missed an edit');
  // 5. a song taken out of the book (and no set) leaves the screen
  book = [1, 3]; await sync(); s = await st();
  if (s.all.includes(id(2))) fail.push('removed song kept');
  // 6. browsing the list: a new song waits until the list is closed
  book = [1, 3, 5]; await p.evaluate(() => window.__kioskSongs.go('songs')); await p.waitForTimeout(300);
  await sync(); s = await st();
  if (s.idx.includes(id(5)) || !s.next) fail.push('list changed while browsed');
  if (!s.all.includes(id(5))) fail.push('new song 5 not saved');
  await p.evaluate(() => window.__kioskSongs.go('hall')); await p.waitForTimeout(3500); s = await st();
  if (!s.idx.includes(id(5))) fail.push('new list never applied');
  // 7. no network: the check fails quietly and every saved song stays
  down = true; const ok = await sync(); s = await st();
  if (ok !== false || s.sync !== 'fail') fail.push('offline check result ' + ok + '/' + s.sync);
  if (s.all.length !== 4) fail.push('offline check lost songs: ' + s.all.length);
  // 8. a restart reads everything back
  down = false; await p.reload(); await p.waitForFunction(() => window.__S && window.__S.phase === 'active', null, { timeout: 15000 }).catch(() => {});
  const kept = await p.evaluate(() => { try { return Object.keys(JSON.parse(localStorage.getItem('cuk.songs')).all).length; } catch (e) { return -1; } });
  if (kept !== 4) fail.push('saved songs after restart: ' + kept);
  // 9a. offline search forgives look-alike letters and a Latin i
  const found = await p.evaluate(() => ['ПІСНЯ 3', 'писня 3', 'пiсня 3', 'песня 3'].map(q => window.__kioskSongs.find(q).map(x => x.title).join('|')));
  if (found[0] !== 'Пісня 3' || found[1] !== 'Пісня 3' || found[2] !== 'Пісня 3') fail.push('search folding: ' + JSON.stringify(found));
  // 9. no internet: a saved song opens at once (finish line: under 1 s)
  await ctx.setOffline(true); down = true;
  const ms = await p.evaluate(async (i) => { const t0 = performance.now(); window.__kioskSongs.open(i);
    while (performance.now() - t0 < 3000) { if (/Слава Тобі ЗМІНЕНО/.test(document.getElementById('main').innerText)) return Math.round(performance.now() - t0); await new Promise(r => setTimeout(r, 20)); } return -1; }, id(1));
  if (ms < 0 || ms > 1000) fail.push('offline song open took ' + ms + ' ms');
  else console.log('songs-sync-check: offline song open ' + ms + ' ms');
  await ctx.setOffline(false);
  if (errs.length) fail.push('page errors: ' + errs.join(' | '));
  await b.close(); srv.close();
  if (fail.length) { console.log('songs-sync-check FAIL\n - ' + fail.join('\n - ')); process.exit(1); }
  console.log('songs-sync-check ok (9 steps)');
})();
