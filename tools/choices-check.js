// KIOSK-TEXT-SIZE-01, KIOSK-BIBLE-TR-01, KIOSK-MY-BOOK-01, KIOSK-SONG-ORDER-01 (what the owner met on his Samsung, 2026-12-24):
// settings saved in Church UA must not shrink a verse or a song; the translation is chosen on the phone and kept on the TV; the
// songbook is chosen once; songs go by number, the ones without a number last. SHOTS=dir saves pictures.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), SH = process.env.SHOTS;
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const TR = [['UBIO', 'Огієнко', true], ['UTT', 'Турконяк LXX', false, 'УБТ Рафаїла Турконяка LXX (2011)'], ['UKRK', 'Куліш', false, 'Куліш, Нечуй-Левицький, Пулюй (1903)'], ['HOM', 'Хоменко', false, 'Переклад Івана Хоменка (1963)'], ['PHIL', 'Філарет', false, 'Переклад Патріарха Філарета (2004)'], ['GYZ', 'Гижа', false, 'Олександр Гижа (2019)'], ['CUV23', 'Сучасний УБТ', false, 'Сучасний переклад УБТ (2020-2023)'], ['UMT', 'Сучасна мова', false, 'Свята Біблія: Сучасною мовою'], ['PPCH', 'Попченко (НЗ)', false, 'Новий Завіт. Юрій Попченко'], ['TUB', 'Турконяк', false, 'УБТ Рафаїла Турконяка (1997-2007)']];
const id = n => '11111111-1111-4111-8111-1111111111' + String(n).padStart(2, '0');
const row = (n, number, t) => ({ id: id(n), number, title: t || 'Пісня ' + n });
const BOOKS = [
  { id: 'b1', title: 'Пісенні заняття', source: 'global', is_published: true, number_mode: 'explicit', songs: [row(47, 47, 'Біжу в Твої обійми я'), row(45, 45, 'Бог, захисти мене!'), row(1, null, 'Боже, я хвалю Тебе'), row(58, 58, 'Боже, я молю за Україну'), row(9, 9, 'Дев’ята'), row(2, null, 'Велика Твоя вірність'), row(10, 10, 'Десята')].concat(Array.from({ length: 8 }, (_, k) => row(80 + k, 80 + k))) },
  { id: 'b2', title: 'Збірник пісень. Виноградар', source: 'global', is_published: true, number_mode: 'rank', songs: Array.from({ length: 20 }, (_, k) => row(k + 11, k + 1, 'Виноградар ' + (k + 1))) }];
const song = n => ({ id: id(n), title: 'Пісня ' + n, author: null, credit_line: null, key: null, language: 'uk', rights_state: 'public_domain', lyrics_allowed: true, sung_order: [],
  sections: [{ label: 'Куплет 1', is_chorus: false, lines: ['Моя молитва нехай лине,', 'До Тебе, наче фіміам.', 'І серце лине без зупину,', 'В чудовий Твій небесний храм.'] }, { label: 'Приспів', is_chorus: true, lines: ['Слова', 'приспіву'] }] });
(async () => {
  const b = await chromium.launch(), fail = [], ok = (c, m) => { if (!c) fail.push(m); }; let slow = 0;
  const tv = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  tv.on('pageerror', e => fail.push('TV: ' + e.message));
  await tv.route('**/rest/v1/**', async r => {
    const q = r.request(), u = new URL(q.url()); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    const g = k => (u.searchParams.get(k) || '').replace(/^\w+\./, '');
    if (u.pathname.endsWith('/bible_translations')) return r.fulfill({ headers: H, json: TR.map(x => ({ id: x[0], short_name: x[1], name: x[3] || x[1] + ' (1962)', language: 'uk', is_default: !!x[2] })) });
    if (u.pathname.endsWith('/bible_verses')) {
      const t = g('translation_id'); if (slow) await new Promise(z => setTimeout(z, slow));
      return r.fulfill({ headers: H, json: t === 'PPCH' && g('book_code') === 'RUT' ? [] : Array.from({ length: 18 }, (_, i) => ({ verse: i + 1, text: `[${t}] А тепер ось Боаз, наш родич, що була ти з його служницями, ось він цієї ночі буде віяти ячмінь на току.` })).filter(v => u.searchParams.getAll('verse').every(x => { const [o, n] = x.split('.'); return o === 'gte' ? v.verse >= +n : v.verse <= +n; })) });
    }
    const fn = u.pathname.split('/').pop();
    if (fn === 'touch_screen') return r.fulfill({ headers: H, json: { status: 'active' } });
    if (fn === 'get_screen_feed') return r.fulfill({ headers: H, json: { status: 'active', feed: await tv.evaluate(() => { const f = window.DEMO.feed(Date.now(), 'weekday'); f.screen.look = { kiosk: { start: 'hall', big: false, lyricFont: 'serif', overscan: 0, ts: new Date().toISOString() } }; return f; }) } });
    if (fn === 'get_screen_live') return r.fulfill({ headers: H, json: { status: 'active', live: null } });
    return r.fulfill({ status: 404, headers: H, json: {} });
  });
  await tv.route('https://churches.tools/**', r => {
    const u = new URL(r.request().url()); if (!u.pathname.endsWith('/screen-songs')) return r.fulfill({ status: 404, headers: H, json: {} });
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    const ids = u.searchParams.get('ids'); if (ids) return r.fulfill({ headers: H, json: { ok: true, songs: ids.split(',').map(x => song(+x.slice(-2))) } });
    return r.fulfill({ headers: H, json: { ok: true, songbooks: BOOKS, sets: [{ id: 's1', title: 'Причастя', scheduled_date: null, items: [58, 1].map((n, k) => ({ song_id: id(n), position: k + 1, key: null, verse_plan: null })) }] } });
  });
  // a size an older version has already spoiled
  await tv.addInitScript(() => { localStorage.setItem('cuk.token', JSON.stringify('tok')); if (!localStorage.getItem('cuk.prefs')) localStorage.setItem('cuk.prefs', JSON.stringify({ ts: '2026-12-24T15:00:00.000Z', welcomed: true })); });
  const srv = http.createServer(async (q, r) => {
    const p = q.url.split('?')[0]; let body = ''; for await (const c of q) body += c;
    try {
      if (p === '/') { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end(fs.readFileSync(WWW + '/remote.html')); }
      if (p.startsWith('/tv/')) { const e = path.extname(p); r.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }[e] || 'application/octet-stream'); return r.end(fs.readFileSync(WWW + path.normalize(p.slice(3)))); }
      if (p.startsWith('/fonts/')) return r.end(fs.readFileSync(WWW + p));
      if (p === '/api/state' || p === '/api/cmd') { r.setHeader('content-type', 'application/json'); return r.end(await tv.evaluate(x => x ? window.__kioskRemote(x) : window.__kioskState(1), body)); }
    } catch (e) { /* closing */ }
    r.statusCode = 404; r.end();
  });
  await new Promise(z => srv.listen(0, z));
  const boot = async () => { /* a real address, like churches.tools: a file:// page can lose what it has just saved */ await tv.goto(`http://127.0.0.1:${srv.address().port}/tv/index.html?nosplash=1&msx=1`); await tv.waitForFunction(() => window.__S && window.__S.phase === 'active', null, { timeout: 15000 }); await tv.evaluate(() => window.__kioskSongs.sync(false)); await tv.waitForTimeout(700); };
  await boot();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const ph = await ctx.newPage(); ph.on('pageerror', e => fail.push('phone: ' + e.message));
  const snap = async n => { if (SH) { await ph.waitForTimeout(450); await ph.screenshot({ path: `${SH}/${n}.png` }); } }, snapTv = async n => { if (SH) { await tv.waitForTimeout(900); await tv.screenshot({ path: `${SH}/${n}.png` }); } };
  const cmd = c => tv.evaluate(x => window.__kioskRemote(x), c), st = () => tv.evaluate(() => JSON.parse(window.__kioskState()));
  const px = sel => tv.evaluate(s => { const e = [...document.querySelectorAll('.slide.on ' + s)].pop(); return e ? parseFloat(getComputedStyle(e).fontSize) : 0; }, sel);
  const main = () => tv.evaluate(() => { const e = [...document.querySelectorAll('#main .slide.on')].pop(); return e ? e.textContent : ''; });
  const on = async (re, what) => { for (let i = 0; i < 40; i++) { if (re.test(await main())) return; await tv.waitForTimeout(100); } fail.push(what + ': ' + (await main()).slice(0, 120)); };
  const big = async (sel, what) => { await tv.waitForTimeout(500); const n = await px(sel); ok(n >= 44, what + ' is ' + n + ' px'); };
  // 1. the owner's two photos: a verse and song № 58 with settings saved in Church UA
  await cmd({ cmd: 'scripture', ref: 'Рут 3:2' }); await on(/\[UBIO\] А тепер/, 'the verse'); await big('.scr-t', 'a verse'); await snapTv('t1-verse');
  await tv.evaluate(() => { window.__S.prefs.ts = undefined; }); for (const d of [1, -1, -1, 1]) await cmd({ cmd: 'size', d }); await big('.scr-t', 'a verse after A+ and A−');
  // 2. the translation: in sight on the phone, changes the verse on the screen, never an empty page, kept after a restart
  await ph.goto(`http://127.0.0.1:${srv.address().port}/?k=123456`); await ph.waitForSelector('#trb'); ok(/Огієнко/.test(await ph.textContent('#trb')), 'the current translation'); await ph.locator('#trb').scrollIntoViewIfNeeded(); await snap('p1-translations');
  const pick = async n => { await ph.tap('#trb'); await ph.waitForSelector('.sheet.low .trs'); await ph.waitForTimeout(350); await ph.tap('.trs button:has(span:text-matches("^' + n.replace(/[()]/g, '.') + '"))'); }, onRow = n => ph.waitForFunction(x => { const e = document.querySelector('#trb b'); return e && e.textContent === x; }, n, { timeout: 4000 }).catch(() => fail.push('the phone does not show the new translation: ' + n));
  await ph.tap('#trb'); await ph.waitForSelector('.sheet.low .trs'); ok(await ph.locator('.trs button').count() === 10, 'not every translation is offered'); ok(/КулішКуліш, Нечуй-Левицький, Пулюй \(1903\)/.test(await ph.textContent('.trs')), 'the full name of a translation is cut'); ok(/Огієнко/.test(await ph.textContent('.trs .cur')) && /1962/.test(await ph.textContent('.trs .cur')), 'the current one is not marked'); await snap('p1b-list');
  await ph.tap('[data-p="close"]'); await ph.waitForTimeout(400); ok(await ph.evaluate(() => document.activeElement && document.activeElement.id) === 'trb', 'the focus does not come back');
  // a redraw (a new verse came) keeps it there, without drawing a ring nobody asked for
  await cmd({ cmd: 'next' }); await on(/./, 'the next verse'); await ph.waitForTimeout(1500); const fc = await ph.evaluate(() => { const e = document.activeElement; return (e && e.id) + ' ' + (e && e.matches(':focus-visible')); }); ok(/^trb/.test(fc), 'a redraw takes the focus away: ' + fc); if (process.env.SAY) console.log('focus', fc); await cmd({ cmd: 'prev' });
  slow = 600; const seen = []; await pick('Хоменко'); for (let i = 0; i < 12; i++) { seen.push(await main()); await tv.waitForTimeout(100); } slow = 0;
  await on(/\[HOM\].*/, 'the verse in the new translation'); ok(seen.every(t => /\[(UBIO|HOM)\]/.test(t)), 'an empty page while the translation changed'); await big('.scr-t', 'a verse in another translation');
  await onRow('Хоменко');
  await ph.tap('#pick'); await ph.waitForSelector('.sheet .trh'); await ph.waitForTimeout(400); await snap('p2-picker'); await ph.tap('.trh'); await ph.waitForSelector('.sheet .trs'); await ph.tap('[data-p="back"]'); await ph.waitForSelector('.sheet .cell'); await ph.tap('.trh'); await ph.waitForSelector('.sheet .trs'); await snap('p2b-list'); await ph.tap('.trs button:has(span:text-matches("^Турконяк LXX"))'); await on(/\[UTT\]/, 'translation from the picker');
  await ph.waitForTimeout(500); ok(await ph.locator('.sheet .cell').count() >= 18, 'the verses of the picker are gone'); await ph.tap('[data-p="v5"]'); await on(/5\[UTT\]/, 'a verse after the change');
  await cmd({ cmd: 'tr', id: 'NOPE' }); ok((await st()).trid === 'UTT', 'an unknown translation'); await cmd({ cmd: 'tr', id: 'HOM' }); await cmd({ cmd: 'tr', id: 'GYZ' }); await on(/\[GYZ\]/, 'two quick changes'); ok((await st()).trid === 'GYZ', 'the last choice wins');
  await cmd({ cmd: 'hall' }); await cmd({ cmd: 'tr', id: 'UTT' }); ok((await st()).tr === 'Турконяк LXX', 'a change with no verse on');
  await boot(); ok((await st()).trid === 'UTT', 'the translation is lost after a restart ' + await tv.evaluate(() => localStorage.getItem('cuk.prefs') + JSON.stringify(window.__S.prefs))); await cmd({ cmd: 'scripture', ref: 'Рут 3:2' }); await on(/\[UTT\]/, 'after a restart'); await big('.scr-t', 'a verse after a restart');
  // 3. songs by number; the songbook once
  await ph.reload(); await ph.waitForSelector('#cols'); ok(/Збірники й збірки/.test(await ph.textContent('#cols')), 'nothing is chosen yet'); await ph.tap('#cols'); await ph.waitForSelector('.sl h3'); await snap('p3-first'); await ph.tap('.sl button:has-text("Пісенні заняття")'); await ph.waitForSelector('#flt');
  const nos = await ph.$$eval('.sl i', a => a.map(x => x.textContent)); ok(nos.join() === '9,10,45,47,58,80,81,82,83,84,85,86,87,♪,♪', 'the order: ' + nos); await snap('p4-songs');
  await ph.tap('[data-p="s4"]'); await on(/Моя молитва/, 'song № 58'); await big('.lyr', 'song № 58'); await snapTv('t2-song'); ok((await st()).col.pos === 4, 'its place'); await cmd({ cmd: 'next' }); await cmd({ cmd: 'next' }); await tv.waitForTimeout(400); ok((await st()).song.no === 80, 'the next song by number');
  await ph.reload(); await ph.waitForSelector('#cols'); ok(/Пісенні заняття/.test(await ph.textContent('#cols')), 'the choice is not on the button'); await ph.locator('#cols').scrollIntoViewIfNeeded(); await snap('p5-button');
  await ph.tap('#cols'); await ph.waitForSelector('#flt'); ok(await ph.textContent('.sheet .strip .cur') === 'Пісенні заняття', 'opens straight into the chosen songbook');
  await ph.tap('.sheet .strip .chip:has-text("Причастя")'); await ph.waitForFunction(() => /Причастя/.test(document.querySelector('.sheet h2').textContent)); await ph.tap('[data-p="close"]'); await ph.waitForTimeout(400); ok(/Пісенні заняття/.test(await ph.textContent('#cols')), 'a set list must not replace the songbook');
  // the same number lives in both songbooks: the chosen one answers, another choice changes that
  const number = async (n, re, what) => { await ph.fill('#no', String(n)); await ph.tap('#go'); for (let i = 0; i < 30; i++) { const s = await st(); if (s.song && re.test(await main() + s.song.title) && s.song.no === n) { const w = await tv.evaluate(() => JSON.parse(window.__kioskState()).song.id); return w; } await tv.waitForTimeout(100); } fail.push(what); };
  ok(await number(10, /./, '№ 10') === id(10), '№ 10 is not from the chosen songbook');
  await ph.tap('#cols'); await ph.waitForSelector('#flt'); await ph.tap('.sheet .strip .chip:has-text("Виноградар")'); await ph.waitForFunction(() => /Виноградар/.test(document.querySelector('.sheet h2').textContent)); await ph.tap('[data-p="close"]'); await ph.waitForTimeout(400);
  ok(await number(10, /./, '№ 10 again') === id(20), '№ 10 is not from the newly chosen songbook'); const f1 = await cmd({ cmd: 'find', q: '10', b: 'b2' }); ok(JSON.parse(f1).found.list[0].id === id(20), 'search does not start with the chosen songbook'); ok(JSON.parse(f1).found.list.length > 1, 'other songbooks are gone from the search');
  // the same choice in the TV's settings: one value for both, and a second phone knows it
  const key = async k => { await tv.keyboard.press(k); await tv.waitForTimeout(60); }, top = () => tv.evaluate(() => document.querySelector('.slide[data-k="settings"]').scrollTop);
  const row = a => tv.evaluate(x => { const e = document.querySelector('.row[data-arg="' + x + '"]'); return e && e.querySelector('.val') ? e.querySelector('.val').textContent.replace(/\s›/, '') : null; }, a);
  await cmd({ cmd: 'hall' }); await tv.waitForTimeout(500); await tv.keyboard.press('Enter'); await tv.waitForTimeout(500); for (let i = 0; i < 20 && !(await tv.evaluate(() => (document.querySelector('.focus') || document.body).getAttribute('data-arg') === 'settings')); i++) { await tv.keyboard.press(i < 12 ? 'ArrowDown' : 'ArrowRight'); await tv.waitForTimeout(60); } await tv.keyboard.press('Enter'); await tv.waitForTimeout(900);
  if (await tv.locator('.slide[data-k="settings"]').count() === 0) fail.push('settings did not open');
  else {
    ok(await row('songbook') === 'Збірник пісень. Виноградар', 'settings show the songbook chosen on the phone: ' + await row('songbook'));
    // KIOSK-SET-STILL-01: OK on any row that changes a value leaves the page exactly where it is, from the first frame on
    for (const a of ['bible', 'songbook', 'start', 'layout', 'role', 'tz', 'calm', 'autosleep', 'stream', 'lyricFont', 'light', 'motion', 'presFull', 'celebrations', 'givebar', 'weekgive']) {
      for (let i = 0; i < 80; i++) { if (await tv.evaluate(x => (document.querySelector('.focus') || { getAttribute() {} }).getAttribute('data-arg') === x, a)) break; await key(i < 40 ? 'ArrowDown' : 'ArrowUp'); if (i === 39) await key('ArrowRight'); }
      if (!(await tv.evaluate(x => (document.querySelector('.focus') || { getAttribute() {} }).getAttribute('data-arg') === x, a))) { fail.push('the arrows do not reach ' + a); continue; }
      await tv.waitForTimeout(300); for (let q = -1, same = 0, i = 0; i < 40 && same < 4; i++) { const n = await top(); same = n === q ? same + 1 : 0; q = n; await tv.waitForTimeout(150); } const before = await tv.evaluate(x => { const e = document.querySelector('.row[data-arg="' + x + '"]'); window.__tops = []; const sl = e.closest('.scroll'); window.__rec = setInterval(() => { const q = document.querySelector('.row[data-arg="' + x + '"]'), s2 = document.querySelector('.slide[data-k="settings"]'); window.__tops.push([s2.scrollTop, Math.round(q.getBoundingClientRect().top), q.classList.contains('focus') ? 1 : 0]); }, 8); return [sl.scrollTop, Math.round(e.getBoundingClientRect().top)]; }, a);
      const html = () => tv.evaluate(x => document.querySelector('.row[data-arg="' + x + '"]').innerHTML, a), h0 = await html(); await key('Enter'); await tv.waitForTimeout(600);
      const t = await tv.evaluate(() => { clearInterval(window.__rec); return window.__tops; }); ok(await html() !== h0, 'OK on ' + a + ' changed nothing');
      const bad = t.filter(x => x[0] !== before[0] || Math.abs(x[1] - before[1]) > 2 || !x[2]); ok(t.length > 10 && !bad.length, 'the page jumps on ' + a + ': ' + JSON.stringify(before) + ' → ' + JSON.stringify(bad[0]) + ' (' + bad.length + '/' + t.length + ')');
    }
    ok(await row('songbook') === 'Пісенні заняття', 'the songbook row: ' + await row('songbook')); await tv.screenshot({ path: (SH || '/tmp') + '/t3-settings.png' });
    const ph2 = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); await ph2.goto(`http://127.0.0.1:${srv.address().port}/?k=123456`); await ph2.waitForSelector('#cols'); ok(/Пісенні заняття/.test(await ph2.textContent('#cols')), 'a second phone does not know the songbook'); await ph2.close();
  }
  await boot(); ok(((await st()).book || {}).id === 'b1', 'the songbook is lost after a restart ' + await tv.evaluate(() => localStorage.getItem('cuk.prefs')));
  // a songbook that has left Church UA: the list opens instead
  await tv.evaluate(() => { window.__S.prefs.songbook = 'gone'; }); await ph.reload(); await ph.waitForSelector('#cols'); await ph.tap('#cols'); await ph.waitForSelector('.sl h3').catch(() => fail.push('a songbook that is gone')); await ph.tap('[data-p="close"]');
  await ph.setViewportSize({ width: 320, height: 640 }); await ph.waitForTimeout(1200); ok(!(await ph.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'sideways scroll at 320 px'); await snap('p6-320');
  await b.close(); srv.closeAllConnections(); srv.close();
  if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('choices: text size after Church UA settings, translation and songbook kept, songs by number OK');
  process.exit(0);
})().catch(e => { console.log('✗ ' + e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
