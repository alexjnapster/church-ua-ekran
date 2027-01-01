#!/usr/bin/env node
/* Layout check for Church UA Екран (Android TV and Media Station X share this UI).
   Renders every screen and mode at several TV sizes, with normal and very long demo texts, and fails when text
   leaves the TV safe area (overscan), is clipped by its box, overlaps other text, or a fitted block hits its minimum
   size and still does not fit.
     node tools/layout-check.js [www-dir] [--only name] [--shots dir [--all-shots]]
   Exit 0 = clean, 1 = problems (printed). Needs Playwright with Chromium. */
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const args = process.argv.slice(2);
const www = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : path.join(__dirname, '..', 'assets', 'www'));
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const allShots = args.includes('--all-shots'); // every render, not only failing ones: a contact sheet of the build

// every screen and state a hall can show (demo parameters understood by demo.js / app.js)
const SCREENS = [
  ['day-hall', 'demo=1&light=day'], ['day-before', 'demo=1&phase=before&light=day'], ['day-week', 'demo=1&ex=week&light=day'], ['day-events', 'demo=1&slide=events&light=day'], ['day-poll5', 'demo=1&live=poll&poll5=1&light=day'], ['day-alert', 'demo=1&alert=1&light=day'], ['day-song', 'demo=1&screen=song&light=day'], ['day-during', 'demo=1&phase=during&light=day'], ['day-celebrate', 'demo=1&slide=celebrate&light=day'], ['day-settings', 'demo=1&screen=settings&light=day'],
  ['far1-hall', 'demo=1&far=1'], ['far2-hall', 'demo=1&far=2'], ['far2-before', 'demo=1&phase=before&far=2'], ['far2-week', 'demo=1&ex=week&far=2'], ['far2-events', 'demo=1&slide=events&far=2'], ['far2-celebrate', 'demo=1&slide=celebrate&far=2'],
  ['far2-poll5', 'demo=1&live=poll&poll5=1&far=2'], ['far2-alert', 'demo=1&alert=1&far=2'], ['far2-poll-alert', 'demo=1&live=poll&alert=1&far=2'], ['far2-song', 'demo=1&screen=song&far=2'], ['far2-end', 'demo=1&ex=end&far=2'], ['far1-after', 'demo=1&phase=after&far=1'], ['far2-giving', 'demo=1&giv=1&far=2'],
  ['hall', 'demo=1'], ['before', 'demo=1&phase=before'], ['final', 'demo=1&phase=final'], ['during', 'demo=1&phase=during'],
  ['supper', 'demo=1&phase=supper'], ['offering', 'demo=1&phase=offering'], ['after', 'demo=1&phase=after'],
  ['week', 'demo=1&ex=week'], ['end', 'demo=1&ex=end'], ['pres', 'demo=1&ex=pres'], ['presfull', 'demo=1&ex=pres&presfull=1'], ['pm-top', 'demo=1&ex=pres&pm=top'], ['pm-left', 'demo=1&ex=pres&pm=left'], ['pm-verse', 'demo=1&ex=pres&pm=verse'], ['pm-img', 'demo=1&ex=pres&pm=img'], ['pm-side', 'demo=1&ex=pres&pm=side'], ['pm-process', 'demo=1&ex=pres&pm=process'], ['pm-zero', 'demo=1&ex=pres&pm=zero'], ['pm-day', 'demo=1&ex=pres&pm=top&light=day'], ['pm-light', 'demo=1&ex=pres&pm=top&pmth=light'], ['pm-brand', 'demo=1&ex=pres&pm=process&pmth=brand'], ['pm-long', 'demo=1&ex=pres&pm=top&pmlong=1'], ['pm-alert', 'demo=1&ex=pres&pm=left&alert=ain'],
  ['quiz', 'demo=1&ex=quiz'], ['question', 'demo=1&ex=question'], ['reveal', 'demo=1&ex=reveal'], ['top', 'demo=1&ex=top'],
  ['poll', 'demo=1&live=poll'], ['poll-members', 'demo=1&live=poll&pollmem=1'], ['poll5', 'demo=1&live=poll&poll5=1'], ['poll-end', 'demo=1&live=poll&pollend=1&poll5=1'], ['poll-q', 'demo=1&live=poll&pollq=1'], ['poll-alert', 'demo=1&live=poll&poll5=1&alert=ain'],
  ['live', 'demo=1&ex=live'], ['soon', 'demo=1&ex=soon'], ['lobby', 'demo=1&ex=lobby'],
  ['deck', 'demo=1&live=deck'], ['deck-43', 'demo=1&live=deck&deck=43'], ['deck-gone', 'demo=1&live=deck&deck=gone'], ['deck-alert', 'demo=1&live=deck&alert=ain'], ['deck-alert-red', 'demo=1&live=deck&alert=red'], ['deck-sub', 'demo=1&live=deck&sub=1'], ['deck-far2', 'demo=1&live=deck&deck=43&far=2'],
  ['cover-word', 'demo=1&cover=word'], ['cover-ann', 'demo=1&cover=ann'], ['msx-ann', 'demo=1&msx=1&cover=ann'], ['dock', 'demo=1&dock=1'], ['dock-mic', 'demo=1&dock=1&mic=on'], ['mic-code', 'demo=1&mic=code'], ['msx-mic-code', 'demo=1&msx=1&mic=code'], ['dock-video', 'demo=1&dock=1&ex=live'], ['dock-day', 'demo=1&dock=1&ex=live&light=day'], ['cover-prayer', 'demo=1&cover=prayer'], ['cover-church', 'demo=1&cover=church'], ['cover-supper', 'demo=1&cover=supper'], ['cover-week', 'demo=1&cover=week'], ['cover-give', 'demo=1&cover=give'], ['cover-give-month', 'demo=1&cover=give&giv=1'], ['cover-give-link', 'demo=1&cover=give&givlink=1'], ['week-give-month', 'demo=1&cover=week&giv=1'], ['week-give-link', 'demo=1&cover=week&givlink=1'],
  ['service-list', 'demo=1&svc=1&screen=order'], ['service-on', 'demo=1&svc=1&svcat=3&screen=order'], ['bible-ot', 'demo=1&screen=bible'], ['bible-nt', 'demo=1&screen=bible&nt=1'], ['bible-recent', 'demo=1&screen=bible&refs=1'], ['bible-recent-day', 'demo=1&screen=bible&refs=1&nt=1&light=day'], ['bible-ps', 'demo=1&screen=bible&book=PSA'], ['bible-gen', 'demo=1&screen=bible&book=GEN'], ['bible-v176', 'demo=1&screen=bible&book=PSA&ch=119'], ['bible-v26', 'demo=1&msx=1&screen=bible&book=GEN&ch=4'], ['bible-day', 'demo=1&screen=bible&light=day'],
  ['give-stale', 'demo=1&slide=give&alert=stale'], ['give-ain', 'demo=1&slide=give&alert=ain'], ['item-word', 'demo=1&slide=item&item=word'], ['item-song', 'demo=1&slide=item&item=song'], ['item-title', 'demo=1&slide=item&item=title'], ['item-song-day', 'demo=1&slide=item&item=song&light=day'],
  ['msx-song', 'demo=1&msx=1&screen=song'], ['msx-songs', 'demo=1&msx=1&screen=songs'], ['msx-remote', 'demo=1&msx=1&screen=remote'], ['remote-ses', 'demo=1&screen=remote&ses=1'], ['msx-remote-ses', 'demo=1&msx=1&screen=remote&ses=1'],
  ['song-sans', 'demo=1&screen=song&lf=sans'], ['scripture-sans', 'demo=1&phase=during&lf=sans'], ['church-dark', 'demo=1&theme=church&accent=1a237e'],
  ['sub-hall', 'demo=1&sub=1'], ['sub-word', 'demo=1&cover=word&sub=late'], ['sub-day', 'demo=1&light=day&sub=1'], ['sub-alert', 'demo=1&alert=ain&sub=1'], ['sub-far2', 'demo=1&far=2&sub=1'], ['sub-giving', 'demo=1&cover=give&giv=1&sub=1'], ['sub-prayer', 'demo=1&cover=prayer&sub=late'], ['sub-silence', 'demo=1&live=silence&sub=late'],
  ['tour', 'demo=1&tour=1'], ['msx-settings', 'demo=1&msx=1&screen=settings'], ['week-nogap', 'demo=1&ex=week&nogap=1'], ['cover-week-nogap', 'demo=1&cover=week&nogap=1'], ['before-nogap', 'demo=1&phase=before&nogap=1'], ['tour-msx', 'demo=1&tour=1&msx=1'],
  ['song', 'demo=1&screen=song'], ['song-v2', 'demo=1&screen=song&i=1'], ['song-46', 'demo=1&screen=song&song=s46'], ['song-23', 'demo=1&screen=song&song=s23&i=1'],
  ['celebrate', 'demo=1&slide=celebrate'], ['events', 'demo=1&slide=events'], ['prayers', 'demo=1&slide=prayers'], ['alert', 'demo=1&alert=1'], ['alert-ain', 'demo=1&alert=ain'], ['alert-stale', 'demo=1&alert=stale'], ['alert-yellow', 'demo=1&alert=yellow'], ['alert-na', 'demo=1&alert=unavailable'], ['alert-red', 'demo=1&alert=red'], ['alert-end', 'demo=1&alert=end'], ['word-alert', 'demo=1&cover=word&alert=ain'], ['word-alert-red', 'demo=1&cover=word&alert=red'], ['week-alert-red', 'demo=1&cover=week&alert=red'], ['live-alert-red', 'demo=1&live=song&alert=red'], ['give-alert-far2', 'demo=1&cover=give&alert=red&far=2'], ['after-alert', 'demo=1&phase=after&alert=ain'],
  ['settings', 'demo=1&screen=settings'], ['settings-aldiag', 'demo=1&screen=settings&aldiag=1'], ['msx-settings-aldiag', 'demo=1&msx=1&screen=settings&aldiag=1'], ['songs', 'demo=1&screen=songs'], ['songs-typed', 'demo=1&screen=songs&typed=46'], ['songs-other', 'demo=1&screen=songs&typed=9'], ['sleep', 'demo=1&sleep=1'], ['big', 'demo=1&big=1'],
];
const SIZES = [[1920, 1080], [1280, 720], [3840, 2160], [1366, 768]];
const PORTRAIT = [[1080, 1920]];

// TV safe area in stage units (1920x1080): 3% sides, 3.5% top/bottom. Overscan on most TVs stays inside this.
const SAFE = { landscape: { x0: 58, y0: 38, x1: 1862, y1: 1042 }, portrait: { x0: 38, y0: 58, x1: 1042, y1: 1862 } };

async function probe(page, safe) {
  return page.evaluate((safe) => {
    const st = document.getElementById('stage'), sr = st.getBoundingClientRect(), k = sr.width / st.offsetWidth;
    const toStage = r => ({ x0: (r.left - sr.left) / k, y0: (r.top - sr.top) / k, x1: (r.right - sr.left) / k, y1: (r.bottom - sr.top) / k });
    const shown = el => { let o = 1; for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return 0; o *= +cs.opacity; if (e.classList && e.classList.contains('slide') && !e.classList.contains('on')) return 0; } return o; };
    const name = el => (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : el.tagName.toLowerCase());
    const out = [], boxes = [];
    const walker = document.createTreeWalker(st, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) {
      if (!n.textContent.trim()) continue;
      const el = n.parentElement; if (shown(el) < 0.2) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      const rects = [...rg.getClientRects()].filter(r => r.width > 1 && r.height > 1);
      const fsz = parseFloat(getComputedStyle(el).fontSize) * k;
      for (const r0 of rects) {
        // a text box carries the font's line gap above and below the letters; judge the letters, not the gap
        const trim = Math.max(0, (r0.height - fsz * 1.08) / 2), r = { left: r0.left, right: r0.right, top: r0.top + trim, bottom: r0.bottom - trim };
        // text scrolled fully out of a list (settings, pickers) is not on screen at all
        let hidden = false;
        for (let a = el.parentElement; a && a !== st; a = a.parentElement) {
          const cs = getComputedStyle(a);
          if (/(hidden|clip|auto|scroll)/.test(cs.overflow + cs.overflowX + cs.overflowY)) { const ar = a.getBoundingClientRect(); if (r.bottom <= ar.top || r.top >= ar.bottom || r.right <= ar.left || r.left >= ar.right) { hidden = true; break; }
            // a scrolling list fades its edge rows in and out: only rows fully inside it count
            if (a.scrollHeight > a.clientHeight + 20 && (r.top < ar.top - 2 || r.bottom > ar.bottom + 2)) { hidden = true; break; }
            // a sideways chip row (songbooks) scrolls the same way: a chip half past its edge is still off screen
            if (a.scrollWidth > a.clientWidth + 20 && (r.left < ar.left - 2 || r.right > ar.right + 2)) { hidden = true; break; } }
        }
        if (hidden) continue;
        // text under an opaque layer (sleep screen, full-screen menu) is not seen
        const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
        if (cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) {
          for (const h of document.elementsFromPoint(cx, cy)) {
            if (h === el || el.contains(h) || h.contains(el)) break;
            const bg = getComputedStyle(h).backgroundColor.match(/[\d.]+/g);
            if (bg && (bg.length < 4 || +bg[3] >= 0.9) && !(bg.length >= 4 && +bg[3] === 0) && shown(h) > 0.9) { hidden = true; break; }
          }
          if (hidden) continue;
        }
        const s = toStage(r), t = n.textContent.trim().slice(0, 40);
        if (s.x0 < safe.x0 - 1 || s.y0 < safe.y0 - 1 || s.x1 > safe.x1 + 1 || s.y1 > safe.y1 + 1)
          out.push({ kind: 'outside-safe-area', el: name(el), text: t, box: [s.x0, s.y0, s.x1, s.y1].map(Math.round) });
        // clipped by an ancestor that hides overflow
        for (let a = el; a && a !== st; a = a.parentElement) {
          const cs = getComputedStyle(a);
          if (/(hidden|clip)/.test(cs.overflow + cs.overflowX + cs.overflowY)) {
            const ar = a.getBoundingClientRect();
            const tol = Math.max(2 * k, fsz * 0.12); if (r.left < ar.left - 2 * k || r.right > ar.right + 2 * k || r.top < ar.top - tol || r.bottom > ar.bottom + tol) { out.push({ kind: 'clipped', el: name(el), by: name(a), text: t }); break; }
          }
        }
        boxes.push({ el, s, t });
      }
      if (getComputedStyle(el).textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.push({ kind: 'ellipsis', el: name(el), text: n.textContent.trim().slice(0, 40) });
    }
    // text on top of other text
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i], B = boxes[j];
      if (A.el === B.el || A.el.contains(B.el) || B.el.contains(A.el)) continue;
      const ox = Math.min(A.s.x1, B.s.x1) - Math.max(A.s.x0, B.s.x0), oy = Math.min(A.s.y1, B.s.y1) - Math.max(A.s.y0, B.s.y0);
      if (ox > 6 && oy > Math.min(A.s.y1 - A.s.y0, B.s.y1 - B.s.y0) * 0.35) out.push({ kind: 'overlap', el: name(A.el) + ' × ' + name(B.el), text: A.t + ' × ' + B.t });
    }
    // fitted blocks that reached their floor and still overflow
    for (const el of st.querySelectorAll('[data-fit]')) {
      if (!shown(el)) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize), min = +(el.getAttribute('data-min') || 40);
      if (fs <= min && (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2)) out.push({ kind: 'does-not-fit', el: name(el), text: el.textContent.trim().slice(0, 40), fs });
    }
    return out;
  }, safe);
}

(async () => {
  const b = await chromium.launch();
  // a fixed daytime clock (10:00 Kyiv today): at night every hall screen would render as the night-dim page and hide real layout bugs
  const day = new Date(); day.setUTCHours(8, 0, 0, 0);
  const url = 'file://' + www + '/index.html?nosplash=1&at=' + encodeURIComponent(day.toISOString()) + '&';
  let total = 0, runs = 0;
  const seen = new Set(), jobs = [];
  for (const [nm, qs] of SCREENS) {
    if (only && nm !== only) continue;
    for (const long of [0, 1]) for (const [w, h] of SIZES.concat(nm === 'hall' || nm === 'song' || nm === 'week' || nm === 'tour' || nm === 'far2-hall' || nm === 'before' || nm === 'day-before' ? PORTRAIT : [])) jobs.push({ nm, qs, long, w, h });
  }
  const lines = [];
  async function run(j) {
    const { nm, qs, long, w, h } = j;
    const ctx = await b.newContext({ viewport: { width: w, height: h } }), p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(url + qs + (long ? '&long=1' : ''));
    await p.waitForTimeout(3200);
    const probs = await probe(p, h > w ? SAFE.portrait : SAFE.landscape);
    errs.forEach(e => probs.push({ kind: 'js-error', el: '', text: e.slice(0, 120) }));
    runs++;
    for (const pr of probs) {
      const key = nm + '|' + pr.kind + '|' + pr.el + '|' + long;
      if (seen.has(key)) continue; seen.add(key); total++;
      lines.push(`✗ ${nm}${long ? ' (long texts)' : ''} ${w}x${h}: ${pr.kind} ${pr.el}${pr.by ? ' in ' + pr.by : ''} «${pr.text}»${pr.box ? ' ' + pr.box.join(',') : ''}${pr.fs ? ' ' + pr.fs + 'px' : ''}`);
    }
    if (shots && (probs.length || (allShots && !long))) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${nm}${long ? '-long' : ''}-${w}x${h}.png`) }); }
    await ctx.close();
  }
  const N = +(process.env.LAYOUT_JOBS || 8);
  await Promise.all(Array.from({ length: N }, async () => { while (jobs.length) await run(jobs.shift()); }));
  lines.sort().forEach(l => console.log(l));
  await b.close();
  console.log(total ? `layout-check: ${total} problem(s) in ${runs} renders` : `layout-check: clean (${runs} renders)`);
  process.exit(total ? 1 : 0);
})();
