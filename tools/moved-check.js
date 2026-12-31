// KIOSK-SLIDE-MOVE-01: slide text moved in the Church UA editor stands in the same place on the hall screen, stays inside its edges, and slides
// without a shift look exactly as before. Run: node tools/moved-check.js [assets/www]
const { chromium } = require('playwright'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www');
(async () => {
  const b = await chromium.launch(), fail = [], ok = (c, m) => { if (!c) fail.push(m); }, near = (a, z, d, m) => ok(Math.abs(a - z) <= d, m + ': ' + a.toFixed(1) + ', expected ' + z.toFixed(1));
  const open = async (q, w = 1920, h = 1080) => { const p = await b.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', e => fail.push(q + ': ' + e.message)); await p.goto('file://' + WWW + '/index.html?nosplash=1&demo=1&ex=pres' + q); await p.waitForSelector('.slide.on .pres, .slide.on .pm'); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(1500); return p; };
  // the letters of the title and the text, in percent of the width
  const read = p => p.evaluate(() => { const o = {}, W = document.getElementById('stage').getBoundingClientRect(); for (const [k, s] of [['t', '.pm-t'], ['b', '.pm-b']]) { const el = document.querySelector('.slide.on ' + s); if (!el) continue; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), r = document.createRange(); let n, x = [1e9, 1e9, -1e9, -1e9]; while ((n = w.nextNode())) { r.selectNodeContents(n); for (const q of r.getClientRects()) x = [Math.min(x[0], q.left), Math.min(x[1], q.top), Math.max(x[2], q.right), Math.max(x[3], q.bottom)]; } o[k] = [x[0] - W.left, x[1] - W.top, x[2] - W.left, x[3] - W.top].map(v => v / W.width * 100); o[k + 's'] = parseFloat(getComputedStyle(el).fontSize); } o.head = getComputedStyle(document.getElementById('top')).opacity; return o; });
  for (const [w, h] of [[1920, 1080], [1280, 720]]) {
    const p = await open('&pm=top', w, h), a = await read(p);
    // the same slide with every block at home, measured by taking the shift away
    const home = await p.evaluate(() => { document.querySelectorAll('.pm [data-mv]').forEach(e => { e.style.transform = 'none'; }); }).then(() => read(p));
    const at = w + ': ';
    near(a.t[0] - home.t[0], -10, .1, at + 'title x'); near(a.t[1] - home.t[1], -12, .1, at + 'title y'); near(a.b[0] - home.b[0], 0, .1, at + 'text x'); near(a.b[1] - home.b[1], 5, .1, at + 'text y');
    // the editor centres both, and the pair stands in the middle of the slide
    near((home.t[0] + home.t[2]) / 2, 50, .3, at + 'the title starts from the middle'); near((home.b[0] + home.b[2]) / 2, 50, .3, at + 'the text starts from the middle');
    near(a.ts, 5.8 * 19.2, 1, at + 'title size'); near(a.bs, 48, .6, at + 'text size'); ok(+a.head === 0, at + 'the header covers the slide'); await p.close();
  }
  const e = await open('&pm=edge'), x = await read(e); near(x.t[2], 97, .15, 'the title past the right edge'); near(x.t[1], 3, .15, 'the title past the top'); near(x.b[0], 3, .15, 'the text past the left edge'); near(x.b[3], 56.25 - 3, .15, 'the text past the bottom');
  // a cover over a moved slide brings the header back
  await e.evaluate(() => window.__kioskCover('word')); await e.waitForTimeout(1200); ok(await e.evaluate(() => getComputedStyle(document.getElementById('top')).opacity) === '1', 'the header is gone on the next page'); await e.close();
  // no shift, a zero shift, broken values: today's slide
  const plain = await open(''), want = await plain.evaluate(() => document.querySelector('.slide.on').innerHTML);
  const same = async (st, m) => { const got = await plain.evaluate(st => { const s = window.__S.extras.presentation.slides[0]; s.settings = st; window.__kioskResume(); return document.querySelector('.slide.on').innerHTML; }, st); ok(got === want, m); };
  for (const st of [undefined, null, 'x', {}, { layout: 'song', align: 'left' }, { move: null }, { move: {} }, { move: { title: { x: 0, y: 0 } } }, { move: { title: { x: 'a', y: '9' }, body: 7 } }, { layout: 'quote', move: { title: { x: 5, y: 5 } } }]) await same(st, 'a slide without moved text changed: ' + JSON.stringify(st));
  // the slide's colours, also oklch() for old browsers; anything else than a plain colour is ignored
  const paint = st => plain.evaluate(st => { const s = window.__S.extras.presentation.slides[0]; s.settings = Object.assign({ move: { title: { x: 1, y: 1 } } }, st); window.__kioskResume(); const q = document.querySelector('.slide.on .pm'), c = getComputedStyle(q); return [c.backgroundColor, c.color, /url/.test(q.getAttribute('style') || '')].join(' '); }, st);
  for (const [st, want] of [[{}, 'rgb(0, 0, 0) rgb(255, 255, 255) false'], [{ theme: 'light' }, 'rgb(255, 255, 255) rgb(23, 23, 23) false'], [{ background: '#123456' }, 'rgb(18, 52, 86) rgb(255, 255, 255) false'], [{ background: 'oklch(0.628 0.2577 29.23)' }, 'rgb(255, 0, 0) rgb(255, 255, 255) false'], [{ background: 'url(//x)' }, 'rgb(0, 0, 0) rgb(255, 255, 255) false'], [{ background: 'red;color:red' }, 'rgb(0, 0, 0) rgb(255, 255, 255) false']]) { const got = await paint(st); ok(got === want, 'colours of ' + JSON.stringify(st) + ': ' + got); }
  // the picture stands on the side its layout names, the text on the other
  for (const lay of ['image-left', 'image-right']) {
    const q = await plain.evaluate(lay => { const s = window.__S.extras.presentation.slides[0], keep = s.image_url; s.image_url = 'icon.png'; s.settings = { layout: lay, move: { title: { x: 1, y: 1 } } }; window.__kioskResume(); s.image_url = keep; const W = document.getElementById('stage').getBoundingClientRect(), f = c => { const r = document.querySelector('.slide.on ' + c).getBoundingClientRect(); return [r.left - W.left, r.right - W.left].map(v => Math.round(v / W.width * 100)).join('-'); }; return f('.pm-img') + ' ' + f('.pm-c'); }, lay);
    ok(q === (lay === 'image-left' ? '0-50 50-100' : '50-100 0-50'), lay + ': picture and text at ' + q);
  }
  // unsafe text stays text
  const bad = await plain.evaluate(() => { const s = window.__S.extras.presentation.slides[0]; s.title = '<img src=x onerror=window.__bad=1>'; s.body = '**<script>1</script>** <b>x</b>'; s.settings = { layout: '"><img src=x>', textSize: 'constructor', move: { title: { x: 1, y: 1 } } }; window.__kioskResume(); return [document.querySelectorAll('.pm').length, document.querySelectorAll('.pm img, .pm script, .pm b').length, window.__bad || 0].join(); });
  ok(bad === '1,0,0', 'markup in a slide: ' + bad); await plain.close();
  await b.close(); if (fail.length) { console.log('moved-check:\n  ' + fail.join('\n  ')); process.exit(1); } console.log('moved-check: OK (moved slide text: same shift at two sizes, held 3% inside every edge, header back afterwards, other slides untouched)');
})();
