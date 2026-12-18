// Soak: a hall screen runs for weeks without a restart. Fast-forwards the demo screen through 48 hours (fake clock,
// every slide, night dim, morning, covers and songs opened and closed) and fails when the page grows: DOM nodes,
// live timers, JS heap after GC, or a JS error. Prints the numbers per 6 hours.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const url = 'file://' + path.resolve(process.argv[2] || 'assets/www') + '/index.html?nosplash=1&demo=1&demosleep=1';
  const b = await chromium.launch({ args: ['--js-flags=--expose-gc', '--enable-precise-memory-info'] });
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: 'Europe/Kyiv' })).newPage();
  await p.clock.install({ time: new Date('2026-12-17T08:00:00+02:00') });
  await p.addInitScript(() => {
    // count live timers: an interval or a timeout that is never cleared and keeps being re-armed shows up here
    const live = new Set(), si = setInterval, ci = clearInterval, st = setTimeout, ct = clearTimeout;
    window.__timers = () => live.size;
    window.setInterval = function () { const id = si.apply(this, arguments); live.add('i' + id); return id; };
    window.clearInterval = function (id) { live.delete('i' + id); return ci.call(this, id); };
    window.setTimeout = function (fn) { const a = [].slice.call(arguments); let id; a[0] = function () { live.delete('t' + id); return typeof fn === 'function' ? fn.apply(this, arguments) : undefined; }; id = st.apply(this, a); live.add('t' + id); return id; };
    window.clearTimeout = function (id) { live.delete('t' + id); return ct.call(this, id); };
  });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('**/*', r => r.request().url().startsWith('file:') ? r.continue() : r.abort());
  await p.goto(url);
  await p.clock.runFor(60000);
  const cdp = await p.context().newCDPSession(p);
  const sample = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    const hu = await cdp.send('Runtime.getHeapUsage');
    const d = await p.evaluate(() => { const on = document.querySelector('#main .slide.on'), dim = document.body.classList.contains('dim'); return { nodes: document.getElementsByTagName('*').length, timers: window.__timers(), slides: document.querySelectorAll('#main .slide').length, dim, shown: dim || !!(on && on.offsetHeight > 0 && on.textContent.trim()) }; });
    d.heap = Math.round(hu.usedSize / 1048576 * 10) / 10; return d;
  };
  const rows = [], keys = ['Enter', 'ArrowDown', 'ArrowDown', 'Escape', 'ArrowUp', 'Digit4', 'Digit6', 'Enter', 'ArrowRight', 'ArrowRight', 'Escape', 'Escape'];
  rows.push(Object.assign({ h: 0 }, await sample()));
  for (let h = 1; h <= 48; h++) {
    // an hour in 30-second jumps: every slide change and poll fires (animation frames are skipped, they hold no state)
    for (let m = 0; m < 120; m++) await p.clock.fastForward(30000);
    // somebody uses the remote now and then: menu, covers, a song by number, back out
    if (h % 3 === 1) for (const k of keys) { await p.keyboard.press(k); await p.clock.fastForward(1500); }
    if (h % 6 === 0) { rows.push(Object.assign({ h }, await sample())); if (process.env.SOAK_LOG) console.log(JSON.stringify(rows[rows.length - 1])); }
  }
  await b.close();
  rows.forEach(r => console.log(`soak-check: ${String(r.h).padStart(2)} h · ${r.nodes} nodes · ${r.timers} timers · ${r.heap} MB · ${r.dim ? 'asleep' : r.slides + ' slides'}`));
  // compare the second day with the first (the first hours warm caches, fonts and lazy data)
  const d1 = rows.find(r => r.h === 24), d2 = rows[rows.length - 1], base = rows.find(r => r.h === 6);
  const fail = [];
  if (d2.nodes > Math.max(d1.nodes, base.nodes) * 1.15 + 50) fail.push('DOM grows ' + base.nodes + ' → ' + d1.nodes + ' → ' + d2.nodes);
  if (d2.timers > Math.max(d1.timers, base.timers) + 5) fail.push('timers grow ' + base.timers + ' → ' + d1.timers + ' → ' + d2.timers);
  if (d2.heap > Math.max(d1.heap, base.heap) * 1.25 + 2) fail.push('heap grows ' + base.heap + ' → ' + d1.heap + ' → ' + d2.heap + ' MB');
  // awake (not under the night cover) the hall must show a real slide: waking rebuilds what was hidden while asleep
  rows.filter(r => r.h && !r.shown).forEach(r => fail.push('hall empty at ' + r.h + ' h'));
  if (rows.filter(r => r.dim).length === 0) fail.push('never went to sleep: the night cover was not exercised');
  if (errs.length) fail.push('errors ' + [...new Set(errs)].slice(0, 3).join(' | '));
  if (fail.length) { console.log('soak-check: ' + fail.join('; ')); process.exit(1); }
  console.log('soak-check: clean (48 h)');
})();
