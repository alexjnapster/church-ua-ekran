// KIOSK-DECK-01: a slide of «Презентація» arrives as a picture: it fills the screen whole on every shape, the next and previous
// come from the phone and the TV remote, the alert stays above it, and a picture that cannot be fetched gives way to words.
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs'), zlib = require('zlib');
const WWW = path.resolve(process.argv[2] || 'assets/www'), SH = process.env.SHOTS;
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
// a one-colour picture of any size, made here: no files and no real slides in the repository
const png = (w, h, rgb) => { const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return (~c) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([n, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]); };
const N = 4, URLS = Array.from({ length: N }, (_, i) => `https://slides.test/s${i + 1}.png?sig=a'b(${i})`);
const IT = [{ id: 'i0', kind: 'presentation', title: null, reference: null, n: N }, { id: 'i1', kind: 'prayer', title: null, reference: null, n: 0 }];
let place = { index: 0, sub: 0 }, rev = 1; const gone = 3; const asked = []; let decks = 0;
const live = () => place.index ? { rev: 'r' + rev, source: 'service', mode: 'live', kind: 'other', item_kind: 'prayer' }
  : { rev: 'r' + rev, source: 'service', mode: 'live', kind: 'slide', item_kind: 'presentation', sub_index: place.sub, count: N, image_url: URLS[place.sub], next_image_url: URLS[place.sub + 1] || null, deck_rev: 'd1', deck_id: 'p1', title: 'Слайд ' + (place.sub + 1), body: 'слова слайда' };
const service = c => { let moved, reason;
  if (c) { moved = true; const n = IT[place.index].n, z = place.sub + c.delta;
    if (c.type === 'item') place = { index: IT.findIndex(x => x.id === c.id), sub: c.sub || 0 };
    else if (c.from.index !== place.index || c.from.sub !== place.sub) { moved = false; reason = 'moved'; }
    else if (z >= 0 && z < n) place = { index: place.index, sub: z };
    else if (!IT[place.index + c.delta]) { moved = false; reason = 'edge'; }
    else { const k = place.index + c.delta; place = { index: k, sub: c.delta < 0 ? Math.max(0, IT[k].n - 1) : 0 }; }
    if (moved) rev++; }
  return { ok: true, allowed: true, shown: true, moved, reason, service: { title: 'Недільне служіння', starts_at: null, mode: 'live', place, items: IT } }; };
(async () => {
  const b = await chromium.launch(), fail = [], ok = (c, m) => { if (!c) fail.push(m); };
  const tv = await b.newPage({ viewport: { width: 1280, height: 720 } });
  tv.on('pageerror', e => fail.push('TV: ' + e.message));
  await tv.route('**/rest/v1/**', async r => {
    const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    const fn = new URL(q.url()).pathname.split('/').pop();
    if (fn === 'touch_screen') return r.fulfill({ headers: H, json: { status: 'active' } });
    if (fn === 'get_screen_feed') return r.fulfill({ headers: H, json: { status: 'active', feed: await tv.evaluate(() => { const f = window.DEMO.feed(Date.now(), 'weekday'); f.screen.look = Object.assign({}, f.screen.look, { kiosk: { service: true } }); return f; }) } });
    if (fn === 'get_screen_live') return r.fulfill({ headers: H, json: { status: 'active', live: live() } });
    if (fn === 'get_screen_deck') { decks++; return r.fulfill({ headers: H, json: { status: 'active', deck_rev: 'd1', urls: URLS.map((u, i) => i === 2 && decks === 1 ? null : u) } }); }
    return r.fulfill({ status: 404, headers: H, json: {} });
  });
  await tv.route('https://churches.tools/**', r => {
    const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    if (!new URL(q.url()).pathname.endsWith('/screen-service')) return r.fulfill({ status: 404, headers: H, json: {} });
    const c = q.postData(); return r.fulfill({ headers: H, json: service(c ? JSON.parse(c) : null) });
  });
  await tv.route('https://slides.test/**', r => { const i = +/s(\d)\.png/.exec(r.request().url())[1] - 1; asked.push(i); return i === gone ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ contentType: 'image/png', body: png(160, 90, [20 + i * 60, 60, 120]) }); });
  await tv.addInitScript(() => localStorage.setItem('cuk.token', JSON.stringify('tok')));
  await tv.goto('file://' + WWW + '/index.html?nosplash=1');
  let step = 0; const on = i => { const n = ++step; return tv.waitForFunction(x => { const d = document.querySelector('.slide.on .deck'); return d && d.style.backgroundImage.indexOf('s' + x + '.png') > 0; }, i + 1, { timeout: 15000 }).catch(async () => fail.push('check ' + n + ': not on slide ' + (i + 1) + ', Church UA ' + JSON.stringify(place) + ', ' + JSON.stringify(await tv.evaluate(() => JSON.parse(window.__kioskState()))).slice(0, 600))); };
  const st = () => tv.evaluate(() => JSON.parse(window.__kioskState(1))), cmd = c => tv.evaluate(x => window.__kioskRemote(x), c);
  await on(0); await tv.waitForTimeout(700);
  ok(asked.includes(1), 'the next slide is not fetched ahead'); ok(decks === 1, 'the list of slides was asked for ' + decks + ' times');
  const box = await tv.evaluate(() => { const r = document.querySelector('.slide.on .deck').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(); return [r.left - s.left, r.top - s.top, s.width - r.width, s.height - r.height]; });
  ok(box.every(v => Math.abs(v) < 1.5), 'the picture does not fill the screen: ' + box);
  ok(await tv.evaluate(() => getComputedStyle(document.getElementById('top')).opacity === '0'), 'the header lies over the slide');
  // the TV remote works by itself: no phone has asked for anything (the state read here, without the phone flag, asks for nothing)
  await tv.waitForFunction(() => { const x = JSON.parse(window.__kioskState()).svc; return x && x.here; }, null, { timeout: 12000 }).catch(() => fail.push('the TV remote never learns the service')); await tv.keyboard.press('ArrowRight'); await on(1); await tv.waitForTimeout(500); await tv.keyboard.press('ArrowLeft'); await on(0);
  let s; for (let k = 0; k < 40; k++) { s = await st(); if (s.svc && s.svc.here && s.svc.sub === 0) break; await tv.waitForTimeout(150); } ok(s.svc && s.svc.here && s.svc.slides === N && s.svc.sub === 0, 'the phone does not know the slide: ' + JSON.stringify(s.svc));
  await cmd({ cmd: 'next' }); await on(1); await cmd({ cmd: 'next' }); await on(2); await cmd({ cmd: 'prev' }); await on(1);
  await tv.keyboard.press('ArrowRight'); await on(2); await tv.keyboard.press('ArrowLeft'); await on(1);
  if (SH) await tv.screenshot({ path: SH + '/deck-tv.png' });
  // one address came back null: the list is asked for again half a minute later, at the next turn of a slide
  await tv.waitForTimeout(31000); await cmd({ cmd: 'prev' }); await on(0); await cmd({ cmd: 'next' }); await on(1); await tv.waitForTimeout(800);
  ok(decks === 2, 'a list with a null address was asked for ' + decks + ' times');
  // a picture that cannot be fetched: the words of the slide, never a black hall
  await cmd({ cmd: 'next' }); await on(2); await cmd({ cmd: 'next' });
  await tv.waitForFunction(() => /слова слайда/.test((document.querySelector('.slide.on') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => fail.push('a missing picture leaves no words'));
  // and after the last slide the service goes on to its next item, without the full-screen mode
  await cmd({ cmd: 'next' }); await tv.waitForFunction(() => !document.body.classList.contains('s-deck'), null, { timeout: 15000 }).catch(() => fail.push('the slide mode stays after the presentation'));
  await b.close();
  if (fail.length) { console.log(fail.join('\n')); process.exit(1); }
  console.log('presentation check ok');
})();
