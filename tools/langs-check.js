// KIOSK-BIBLE-LANGS-01: a church with other languages on in Church UA picks their editions on the phone and in the TV's settings;
// a church without them sees the list it had. SHOTS=dir saves pictures.   node tools/langs-check.js assets/www
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), SH = process.env.SHOTS, H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const UK = [['UBIO', 'Огієнко'], ['UTT', 'Турконяк LXX'], ['UKRK', 'Куліш'], ['HOM', 'Хоменко'], ['PHIL', 'Філарет'], ['GYZ', 'Гижа'], ['CUV23', 'Сучасний УБТ'], ['UMT', 'Сучасна мова'], ['PPCH', 'Попченко (НЗ)'], ['TUB', 'Турконяк']];
(async () => {
  const b = await chromium.launch(), fail = [], ok = (c, m) => { if (!c) fail.push(m); }; let langs = ['en', 'ru'], down = false; const asked = [];
  const tv = await b.newPage({ viewport: { width: 1920, height: 1080 } }); tv.on('pageerror', e => fail.push('TV: ' + e.message));
  const text = (t, c, v) => `[${t} ${c}] Господь ${v}`;
  await tv.route('**/rest/v1/**', async r => {
    const q = r.request(), u = new URL(q.url()); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    const g = k => (u.searchParams.get(k) || '').replace(/^\w+\./, ''), fn = u.pathname.split('/').pop(), json = j => r.fulfill({ headers: H, json: j });
    if (fn === 'bible_translations') return json(UK.map((x, i) => ({ id: x[0], short_name: x[1], name: x[1], language: 'uk', is_default: !i })));
    if (fn === 'bible_verses') { const t = g('translation_id'); return json(['UBIO', 'HOM'].includes(t) ? Array.from({ length: 36 }, (_, i) => ({ verse: i + 1, text: text(t, g('chapter'), i + 1) })).filter(v => u.searchParams.getAll('verse').every(x => x.startsWith('gte') ? v.verse >= +x.slice(4) : v.verse <= +x.slice(4))) : []); }
    if (fn === 'touch_screen') return json({ status: 'active' });
    if (fn === 'get_screen_feed') return json({ status: 'active', feed: await tv.evaluate(() => window.DEMO.feed(Date.now(), 'weekday')) });
    if (fn === 'get_screen_live') return json({ status: 'active', live: null });
    if (fn === 'get_screen_extras') return json({ status: 'active', extras: Object.assign({ v: 1, celebrations: [] }, langs ? { bible_langs: langs } : {}) });
    return r.fulfill({ status: 404, headers: H, json: {} });
  });
  const verses = (t, c, n) => ({ verses: Array.from({ length: n }, (_, i) => ({ verse: i + 1, text: '<' + text(t, c, i + 1) + '>[2]' })) });
  await tv.route('**/functions/v1/youversion-proxy', r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    const q = r.request().postDataJSON(); asked.push(q); if (down) return r.fulfill({ status: 503, headers: H, json: { error: 'upstream_unavailable' } });
    return q.translation === 'JNT' && q.book === 'PSA' ? r.fulfill({ status: 404, headers: H, json: {} }) : r.fulfill({ headers: H, json: verses(q.translation, q.chapter, 36) });
  });
  await tv.route('https://churches.tools/**', r => { const m = /local-kjv\/(\w+)\/(\d+)\.json/.exec(r.request().url()); return m ? r.fulfill({ headers: H, json: { verses: verses('KJV', m[2], 36).verses.map(v => ({ verse: v.verse, text: v.text + ' {of} old {old: or, past}' })) } }) : r.fulfill({ status: 404, headers: H, json: {} }); });
  await tv.addInitScript(() => { localStorage.setItem('cuk.token', JSON.stringify('tok')); if (!localStorage.getItem('cuk.prefs')) localStorage.setItem('cuk.prefs', JSON.stringify({ welcomed: true })); });
  const srv = http.createServer(async (q, r) => {
    const p = q.url.split('?')[0]; let body = ''; for await (const c of q) body += c;
    try {
      if (p === '/') { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end(fs.readFileSync(WWW + '/remote.html')); }
      if (p.startsWith('/tv/')) { const e = path.extname(p); r.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }[e] || 'application/octet-stream'); return r.end(fs.readFileSync(WWW + path.normalize(p.slice(3)))); }
      if (p.startsWith('/fonts/')) return r.end(fs.readFileSync(WWW + p));
      if (p.startsWith('/api/')) { r.setHeader('content-type', 'application/json'); return r.end(await tv.evaluate(x => x ? window.__kioskRemote(x) : window.__kioskState(1), body)); }
    } catch (e) { /* closing */ }
    r.statusCode = 404; r.end();
  });
  await new Promise(z => srv.listen(0, z)); const at = 'http://127.0.0.1:' + srv.address().port;
  const cmd = c => tv.evaluate(x => window.__kioskRemote(x), c), st = () => tv.evaluate(() => JSON.parse(window.__kioskState()));
  const main = () => tv.evaluate(() => { const e = [...document.querySelectorAll('#main .slide.on')].pop(); return e ? e.textContent : ''; });
  const on = async (re, what) => { for (let i = 0; i < 50; i++) { if (re.test(await main())) return; await tv.waitForTimeout(100); } fail.push(what + ': ' + (await main()).slice(0, 140)); };
  const snap = async (p, n) => { if (SH) { await p.waitForTimeout(700); await p.screenshot({ path: `${SH}/${n}.png` }); } };
  const boot = async n => { await tv.goto(at + '/tv/index.html'); for (let i = 0; i < 80 && ((await st().catch(() => ({}))).trs || []).length !== n; i++) await tv.waitForTimeout(250); };
  await boot(20); let s = await st(); ok(s.trs.length === 20, 'the list with both languages: ' + s.trs.length); ok(s.trid === 'UBIO', 'the default has changed');
  const ph = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage(); ph.on('pageerror', e => fail.push('phone: ' + e.message));
  // the phone: three groups, and the words of the same psalm under the edition's own number
  await cmd({ cmd: 'scripture', ref: 'Псалом 23:1' }); await on(/UBIO 23\] Господь\s1/, 'the psalm in Огієнко');
  await ph.goto(at + '/?k=123456'); await ph.waitForSelector('#trb'); await ph.tap('#trb'); await ph.waitForSelector('.trs button');
  ok((await ph.$$eval('.trs h3', a => a.map(x => x.textContent))).join() === 'Українською,English,Русский', 'the groups on the phone'); await snap(ph, 'l1-phone');
  await ph.locator('.trs button:has-text("Синодальный")').scrollIntoViewIfNeeded(); await snap(ph, 'l2-phone'); await ph.tap('.trs button:has-text("Синодальный")');
  await on(/22:1.*Синодальный.*\[SYNOD 22\] Господь\s1$/, 'the same psalm in the Synodal edition'); await tv.waitForTimeout(2500); await snap(tv, 'l3-tv');
  await cmd({ cmd: 'tr', id: 'local-kjv' }); await on(/23:1.*KJV.*\[KJV 23\]/, 'King James from churches.tools'); ok(!/[<>{}]|\[2\]|or, past/.test(await main()), 'marks of an edition on the screen: ' + await main());
  await cmd({ cmd: 'tr', id: 'GYZ' }); await on(/22:1.*Гижа.*\[GYZ 22\]/, 'a Ukrainian edition Church UA has not stored');
  // an edition that does not answer leaves the words on the screen
  await cmd({ cmd: 'tr', id: 'UBIO' }); await on(/UBIO 23/, 'back to Огієнко'); down = true; await cmd({ cmd: 'tr', id: 'NRT' }); await tv.waitForTimeout(700); s = await st();
  ok(s.trid === 'UBIO' && /UBIO 23/.test(await main()), 'an edition that does not answer took the words away'); ok(/НРП.*не відповідає/.test(await tv.textContent('#toast')), 'nobody is told'); down = false;
  // the TV's settings: the whole list at once, OK picks, the page stays on its row
  await cmd({ cmd: 'hall' }); await tv.evaluate(() => { window.__S.screen = 'settings'; }); await cmd({ cmd: 'hall' });
  const press = async k => { await tv.keyboard.press(k); await tv.waitForTimeout(90); }, foc = () => tv.evaluate(() => { const e = document.querySelector('.focus'); return e ? e.getAttribute('data-act') + '|' + e.getAttribute('data-arg') : ''; });
  await tv.waitForTimeout(400); await press('Enter'); await tv.waitForTimeout(400); for (let i = 0; i < 20 && await foc() !== 'go|settings'; i++) await press('ArrowDown'); await press('Enter'); await tv.waitForTimeout(700);
  for (let i = 0; i < 70 && await foc() !== 'cycle|bible'; i++) await press(i < 35 ? 'ArrowDown' : 'ArrowUp'); ok(await foc() === 'cycle|bible', 'the row in settings is not reached: ' + await foc());
  await press('Enter'); await tv.waitForTimeout(600); ok(await foc() === 'settr|UBIO', 'the list does not open on the current edition: ' + await foc()); await snap(tv, 'l4-settings');
  const out = await tv.evaluate(() => { const m = document.querySelector('#menu').getBoundingClientRect(); if (Math.abs(m.top) > 1) return ['the whole page moved by ' + m.top + ' ' + [...document.querySelectorAll('*')].filter(e => e.scrollTop).map(e => e.id + '.' + e.className + e.scrollTop)]; return [...document.querySelectorAll('#menu .mi, #menu .menu-f')].filter(e => { const r = e.getBoundingClientRect(); return r.bottom > m.bottom - 8 || r.right > m.right || e.scrollWidth > e.clientWidth + 1; }).map(e => e.textContent); }); ok(!out.length, 'cut in the list: ' + out);
  await press('ArrowRight'); const f1 = await foc(); ok(/settr\|(local-kjv|web|bbe)/.test(f1), 'right goes to ' + f1); for (let i = 0; i < 12 && await foc() !== 'settr|SYNOD'; i++) await press('ArrowDown'); await press('Enter'); await tv.waitForTimeout(700);
  s = await st(); ok(s.trid === 'SYNOD' && s.screen === 'settings', 'OK in the list: ' + s.trid + ' ' + s.screen); ok(await foc() === 'cycle|bible', 'the focus after a choice: ' + await foc()); await snap(tv, 'l5-settings');
  await press('Enter'); await tv.waitForTimeout(300); await press('Escape'); await tv.waitForTimeout(300); ok(await foc() === 'cycle|bible' && (await st()).screen === 'settings', 'BACK from the list');
  await tv.setViewportSize({ width: 1080, height: 1920 }); await press('Enter'); await tv.waitForTimeout(600); await snap(tv, 'l6-portrait'); await press('Escape'); await tv.setViewportSize({ width: 1920, height: 1080 });
  // kept after a restart; the church turns Russian off: the Ukrainian default, and no languages at all: today's list
  await boot(20); ok((await st()).trid === 'SYNOD', 'the choice is lost after a restart'); langs = ['en']; await tv.evaluate(() => localStorage.removeItem('cuk.trlangs')); await boot(13); s = await st(); ok(s.trs.length === 13 && s.trid === 'UBIO', 'Russian turned off: ' + s.trs.length + ' ' + s.trid);
  langs = null; await boot(10); s = await st(); ok(s.trs.length === 10 && s.trs.every(x => x.length === 3), 'a church without other languages: ' + s.trs.length);
  await ph.goto(at + '/?k=123456'); await ph.waitForSelector('#trb'); await ph.tap('#trb'); await ph.waitForSelector('.trs button'); ok(await ph.locator('.trs h3').count() === 0 && await ph.locator('.trs button').count() === 10, 'the phone of a church without other languages');
  await b.close(); srv.closeAllConnections(); srv.close();
  if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('bible languages: phone, TV settings, psalm numbers, an edition that is down, languages turned off OK'); process.exit(0);
})().catch(e => { console.log('✗ ' + e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
