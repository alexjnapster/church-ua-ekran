#!/usr/bin/env node
/* Readability check for Church UA Екран: a hall screen is read from the back row, often on a 720p TV.
   Renders every screen of tools/layout-check.js at 1280x720 (the smallest common TV) and fails when visible text
   is too small to read from a distance, or has too little contrast against what is really behind it.
     node tools/readability-check.js [www-dir] [--report]   (--report prints every finding, no exit code)
   Rules (stage units = 1920x1080 design pixels):
   - nothing smaller than MIN_PX (a hard floor: secondary lines like the clock date may sit near it, content never)
   - contrast below 4.5:1 for text under 36 px, below 3:1 for larger text (WCAG AA), measured against the first
     opaque background behind the text, mixing in semi-transparent layers on the way. Text over a photo or
     gradient is not measured yet. The night sleep page is dim on purpose and single symbols (■) are decoration.
   - a round element (border-radius 50%) stretched into an ellipse (an avatar caught by a flex:1 rule, 1.2.21). */
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const args = process.argv.slice(2);
const www = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : path.join(__dirname, '..', 'assets', 'www'));
const report = args.includes('--report');
const src = fs.readFileSync(path.join(__dirname, 'layout-check.js'), 'utf8');
const SCREENS = eval(src.slice(src.indexOf('const SCREENS = ') + 16, src.indexOf('];', src.indexOf('const SCREENS = ')) + 1));
const MIN_PX = 18;

async function probe(page) {
  return page.evaluate(() => {
    const st = document.getElementById('stage'), sr = st.getBoundingClientRect(), k = sr.width / st.offsetWidth;
    const shown = el => { let o = 1; for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return 0; o *= +cs.opacity; if (e.classList && e.classList.contains('slide') && !e.classList.contains('on')) return 0; } return o; };
    const name = el => (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : el.tagName.toLowerCase());
    const rgba = s => { const m = (s || '').match(/[\d.]+/g); return m ? [+m[0], +m[1], +m[2], m.length > 3 ? +m[3] : 1] : null; };
    const out = [], seen = new Set();
    const walker = document.createTreeWalker(st, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) {
      if (!n.textContent.trim()) continue;
      const el = n.parentElement, op = shown(el); if (op < 0.2 || seen.has(el)) continue; seen.add(el);
      const rg = document.createRange(); rg.selectNodeContents(n);
      const r = [...rg.getClientRects()].find(x => x.width > 1 && x.height > 1); if (!r) continue;
      if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) continue;
      const cs = getComputedStyle(el), fs = parseFloat(cs.fontSize) / (st.offsetWidth / 1920) * 1; // stage px
      const fg = rgba(cs.color);
      // background: walk up, blending semi-transparent layers, until an opaque colour; an image/gradient = unknown
      let bg = null, layers = [], unknown = false;
      for (let e = el; e; e = e.parentElement) {
        const c = getComputedStyle(e);
        if (c.backgroundImage && c.backgroundImage !== 'none') { unknown = true; break; }
        const b = rgba(c.backgroundColor);
        if (b && b[3] > 0) { if (b[3] >= 0.99) { bg = b; break; } layers.push(b); }
      }
      if (!bg && !unknown) bg = [0, 0, 0, 1];
      out.push({ el: name(el), text: n.textContent.trim().slice(0, 40), fs: Math.round(fs * 10) / 10, fg, op, bg, layers, unknown,
        box: [r.left, r.top, r.width, r.height].map(Math.round), weight: +cs.fontWeight, shadow: cs.textShadow !== 'none' });
    }
    // round things (avatars, dates, dots) must stay round: a flex rule that stretches one turns it into an ellipse
    for (const el of st.querySelectorAll('*')) {
      const c = getComputedStyle(el); if (c.borderTopLeftRadius !== '50%' || shown(el) < 0.2) continue;
      const w = el.offsetWidth, h = el.offsetHeight;
      if (w > 20 && h > 20 && Math.abs(w - h) > Math.max(2, 0.04 * Math.min(w, h))) out.push({ shape: true, el: name(el), text: w + 'x' + h });
    }
    return out;
  });
}
const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const over = (top, under, a) => [0, 1, 2].map(i => top[i] * a + under[i] * (1 - a));

(async () => {
  const b = await chromium.launch();
  const day = new Date(); day.setUTCHours(8, 0, 0, 0);
  const url = 'file://' + www + '/index.html?nosplash=1&at=' + encodeURIComponent(day.toISOString()) + '&';
  const lines = new Map(); let runs = 0;
  const jobs = SCREENS.slice();
  async function run([nm, qs]) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } }), p = await ctx.newPage();
    await p.goto(url + qs); await p.waitForTimeout(3200);
    const items = await probe(p); runs++;
    for (const t of items) {
      if (t.shape) { lines.set(`${nm}|shape|${t.el}`, `✗ ${nm}: circle stretched to ${t.text} ${t.el}`); continue; }
      if (t.fs < MIN_PX - 0.5 && !/demo-pill/.test(t.el)) lines.set(`${nm}|size|${t.el}`, `✗ ${nm}: small ${t.fs}px (min ${MIN_PX}) ${t.el} «${t.text}»`);
      if (nm === 'sleep' || t.text.length <= 1) continue;
      let bg = t.bg;
      if (t.unknown || !bg) continue;
      for (let i = t.layers.length - 1; i >= 0; i--) bg = over(t.layers[i], bg, t.layers[i][3]);
      const fg = over(t.fg, bg, t.fg[3] * t.op);
      const cr = ratio(fg, bg), need = t.fs >= 36 || (t.fs >= 28 && t.weight >= 700) ? 3 : 4.5;
      if (cr < need - 0.05) lines.set(`${nm}|contrast|${t.el}`, `✗ ${nm}: contrast ${cr.toFixed(2)} (need ${need}) ${t.fs}px ${t.el} «${t.text}»`);
    }
    await ctx.close();
  }
  await Promise.all(Array.from({ length: 6 }, async () => { while (jobs.length) await run(jobs.shift()); }));
  await b.close();
  const all = [...lines.values()].sort(); all.forEach(l => console.log(l));
  console.log(all.length ? `readability-check: ${all.length} problem(s) in ${runs} screens` : `readability-check: clean (${runs} screens)`);
  process.exit(all.length && !report ? 1 : 0);
})();
