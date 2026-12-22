// The phone remote end to end: remote.html on a phone-size page talks to the real hall page, as it does through the
// Android app. Picks Genesis 4:26 by taps, steps over a chapter and a book end in both directions, keeps every tap,
// tells pages from verses, and shows the live picture. SHOTS=dir also saves pictures.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), SH = process.env.SHOTS;
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const LEN = { 'GEN:3': 24, 'GEN:4': 26, 'GEN:5': 32, 'GEN:50': 26, 'EXO:1': 22, 'PSA:119': 176 };
(async () => {
  const b = await chromium.launch(), fail = [], ok = (c, m) => { if (!c) fail.push(m); };
  const tv = await b.newPage({ viewport: { width: 1280, height: 720 } });
  tv.on('pageerror', e => fail.push('TV: ' + e.message));
  await tv.route('**/rest/v1/**', async r => {
    const q = r.request(), u = new URL(q.url()); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    if (u.pathname.endsWith('/bible_verses')) {
      const g = k => (u.searchParams.getAll(k).map(x => x.replace(/^\w+\./, ''))); const book = g('book_code')[0], ch = +g('chapter')[0], n = LEN[book + ':' + ch] || 0;
      let rows = Array.from({ length: n }, (_, i) => ({ verse: i + 1, text: `${String.fromCharCode(0x24D0 + i % 26)} ${i % 3 ? '' : 'ⓩ '}Вірш ${ch}:${i + 1}. ` + 'І сталося так, як сказав Господь. '.repeat(3) }));
      u.searchParams.getAll('verse').forEach(x => { const [o, v] = x.split('.'); rows = rows.filter(z => o === 'gte' ? z.verse >= +v : z.verse <= +v); });
      await new Promise(z => setTimeout(z, 120)); return r.fulfill({ headers: H, json: rows });
    }
    const fn = u.pathname.split('/').pop();
    if (fn === 'touch_screen') return r.fulfill({ headers: H, json: { status: 'active' } });
    if (fn === 'get_screen_feed') return r.fulfill({ headers: H, json: { status: 'active', feed: await tv.evaluate(() => window.DEMO.feed(Date.now(), 'weekday')) } });
    if (fn === 'get_screen_live') return r.fulfill({ headers: H, json: { status: 'active', live: null } });
    return r.fulfill({ status: 404, headers: H, json: {} });
  });
  await tv.route('https://churches.tools/**', r => r.fulfill({ status: 404, headers: H, json: {} }));
  await tv.addInitScript(() => localStorage.setItem('cuk.token', JSON.stringify('tok')));
  await tv.goto('file://' + WWW + '/index.html?nosplash=1');
  await tv.waitForFunction(() => window.__S && window.__S.phase === 'active', null, { timeout: 15000 });
  // every book name must read back as its own book, or the picker could open another one
  const bad = await tv.evaluate(() => window.BOOKS_UA.books.filter(x => { window.__kioskRemote({ cmd: 'scripture', ref: x[1] + ' 1:1' }); return JSON.parse(window.__kioskState()).scripture.book !== x[0]; }).map(x => x[1]));
  ok(!bad.length, 'book names not read back: ' + bad.join(', '));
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
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'hall' }));
  await ph.goto(`http://127.0.0.1:${srv.address().port}/?k=123456`);
  await ph.waitForSelector('#pv img.in', { timeout: 8000 }).catch(() => fail.push('no live picture'));
  await snap('r1-hall');
  await ph.tap('#pick'); await ph.waitForSelector('.bk'); await snap('r2-books');
  await ph.tap('.bk >> nth=0'); await ph.waitForSelector('[data-p="c4"]'); await snap('r3-chapters');
  await ph.tap('[data-p="c4"]'); await ph.waitForSelector('[data-p="v26"]'); await snap('r4-verses');
  ok(!(await ph.$('[data-p="v27"]')), 'Genesis 4 has more than 26 verses in the picker');
  await ph.tap('[data-p="v26"]'); await until('Буття 4:26', 'picked by taps');
  ok(/Вірш 4:26/.test(await tv.evaluate(() => document.getElementById('main').textContent)) || await tv.waitForFunction(() => /Вірш 4:26/.test(document.getElementById('main').textContent), null, { timeout: 3000 }).then(() => true, () => false), 'the verse text is not on the TV');
  await ph.waitForSelector('.nx.vt'); await ph.waitForTimeout(2600); await snap('r5-verse');
  // KIOSK-BIBLE-MARKS-01: footnote letters never reach the screen, the phone or the saved verses
  const marks = /[\u24B6-\u24E9]/;
  ok(!marks.test(await tv.evaluate(() => document.body.textContent + (localStorage.getItem('cuk.bible') || ''))), 'footnote letters on the TV');
  ok(!marks.test(await ph.evaluate(() => document.body.textContent)), 'footnote letters on the phone');
  ok(/Далі: Буття 5:1\s+Вірш 5:1/.test(await ph.textContent('.nx.vt')), 'the next verse is not previewed: ' + await ph.textContent('.nx.vt'));
  ok(/Вірш 4:26/.test(await ph.textContent('.now.vt')), 'the verse on the screen is not on the phone');
  await ph.tap('.big.pri'); await until('Буття 5:1', 'next over a chapter end');
  await ph.waitForTimeout(1500); await ph.tap('.big >> nth=0'); await until('Буття 4:26', 'back over a chapter start');
  // five fast presses are five verses
  await tv.evaluate(() => { for (let i = 0; i < 5; i++) window.__kioskRemote({ cmd: 'verse', d: -1 }); }); await until('Буття 4:21', 'five fast presses');
  await tv.evaluate(() => { window.__kioskRemote({ cmd: 'scripture', ref: 'Буття 50:26' }); window.__kioskRemote({ cmd: 'verse', d: 1 }); }); await until('Вихід 1:1', 'next over a book end');
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'verse', d: -1 })); await until('Буття 50:26', 'back over a book start');
  await tv.evaluate(() => { window.__kioskRemote({ cmd: 'scripture', ref: 'Буття 1:1' }); window.__kioskRemote({ cmd: 'verse', d: -1 }); }); await tv.waitForTimeout(600); await until('Буття 1:1', 'before the first verse');
  await tv.evaluate(() => { window.__kioskRemote({ cmd: 'scripture', ref: "Об'явлення 22:21" }); window.__kioskRemote({ cmd: 'verse', d: 1 }); }); await tv.waitForTimeout(600); await until("Об'явлення 22:21", 'after the last verse');
  // a passage: pages turn inside it, the next verse goes after its end
  await ph.waitForTimeout(1400); await ph.tap('#pick'); await ph.waitForSelector('[data-p="back"]'); await ph.tap('[data-p="back"]'); await ph.tap('[data-p="back"]'); await ph.tap('[data-p="ot"]');
  await ph.tap('.bk >> nth=0'); await ph.tap('[data-p="c4"]'); await ph.waitForSelector('[data-p="v26"]'); await ph.tap('[data-p="range"]'); await ph.tap('[data-p="v2"]'); await snap('r6-range'); await ph.tap('[data-p="v11"]');
  await until('Буття 4:2–11', 'several verses');
  await ph.waitForFunction(() => /Вірш 4:2\./.test((document.querySelector('.now.vt') || {}).textContent), null, { timeout: 5000 });
  const pages = await tv.evaluate(() => JSON.parse(window.__kioskState()).scripture.pages); ok(pages > 1, 'the passage has one page');
  for (let i = 1; i < pages; i++) { await ph.tap('.big.pri'); await ph.waitForTimeout(700); } ok(await tv.evaluate(() => { const s = JSON.parse(window.__kioskState()).scripture; return s.page === s.pages - 1; }), 'the next button did not go through the pages'); await ph.waitForTimeout(1500); await snap('r7-pages');
  ok(await ref() === 'Буття 4:2–11', 'a page turn moved the passage');
  await ph.tap('.big.pri'); await until('Буття 4:12', 'next after a passage');
  const wide = await ph.evaluate(() => document.documentElement.scrollWidth > innerWidth); ok(!wide, 'the remote scrolls sideways');
  const n0 = shots; await ph.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); }); await ph.waitForTimeout(2500); const n1 = shots; await ph.waitForTimeout(5000);
  ok(shots === n1, 'a hidden phone page still asks for pictures'); ok(n0 > 3, 'the live picture does not refresh');
  // the narrowest phones
  await ph.setViewportSize({ width: 320, height: 640 }); await ph.waitForTimeout(300); ok(!(await ph.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'sideways scroll at 320 px'); await snap('r8-320');
  await b.close(); srv.close();
  if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('phone remote: picker, verse steps over chapter and book ends, pages, live picture OK');
  process.exit(0);
})();
