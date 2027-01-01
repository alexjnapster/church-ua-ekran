// KIOSK-STEADY-01: what a person put on the screen stays there. A verse (or another cover, live words, a calm cover) is watched
// for 10 minutes of screen time while the feed refreshes, an alert is held and the phone remote opens and closes: no other
// slide may ever appear in its place. Run: node tools/steady-check.js [assets/www]
const { chromium } = require('playwright');
const path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
(async () => {
  const b = await chromium.launch(), fail = [];
  const run = async (name, qs, start, keep, keys) => {
    const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', e => fail.push(name + ': ' + e.message));
    await p.clock.install({ time: new Date('2026-12-22T20:38:00+02:00') });
    let polls = 0;
    await p.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()); if (u.protocol === 'file:') return r.continue();
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      if (u.pathname.endsWith('/bible_verses')) return r.fulfill({ headers: H, json: Array.from({ length: 26 }, (_, i) => ({ verse: i + 1, text: 'Вірш ' + (i + 1) })).filter(v => !u.searchParams.has('verse') || v.verse === 15) });
      const fn = u.pathname.split('/').pop();
      if (fn === 'get_screen_feed') { polls++; const feed = await p.evaluate(() => { const f = window.DEMO.feed(Date.now(), 'weekday'); f.generated_at = new Date().toISOString(); return f; }); return r.fulfill({ headers: H, json: { status: 'active', feed } }); }
      if (fn === 'get_screen_live') return r.fulfill({ headers: H, json: { status: 'active', live: /live=/.test(qs) ? { rev: 'r1', kind: 'song', mode: 'live', title: 'Пісня', lyrics: 'Перший куплет\nСвітло над містом\n\nДругий куплет\nСпівайте Господу', sub_index: 0, updated: Date.now() } : null } });
      if (fn === 'touch_screen') return r.fulfill({ headers: H, json: { status: 'active' } });
      return u.hostname.includes('supabase') ? r.fulfill({ status: 404, headers: H, json: {} }) : r.abort();
    });
    await p.addInitScript(() => localStorage.setItem('cuk.token', JSON.stringify('tok')));
    await p.goto('file://' + WWW + '/index.html?nosplash=1' + qs); for (let i = 0; i < 10; i++) { await p.clock.fastForward(1000); await p.waitForTimeout(60); }
    await p.evaluate(start); for (const k of keys || []) { if (k[0] === '=') { const a = k.slice(1); await p.waitForFunction(a => !!document.querySelector('[data-arg="' + a + '"]'), a, { timeout: 8000 }).catch(() => fail.push(name + ': no ' + a)); await p.evaluate(a => { const e = document.querySelector('[data-arg="' + a + '"]'); if (e) e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); }, a); } else await p.keyboard.press(k); await p.clock.fastForward(400); await p.waitForTimeout(80); }
    for (let i = 0; i < 5; i++) { await p.clock.fastForward(1000); await p.waitForTimeout(60); }
    await p.evaluate(() => { window.__seen = {}; new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (m.target.classList.contains('slide')) window.__seen['redraw ' + m.target.getAttribute('data-k')] = (window.__seen['redraw ' + m.target.getAttribute('data-k')] || 0) + 1; else if (n.classList && n.classList.contains('slide')) { const k = n.getAttribute('data-k'); window.__seen[k] = (window.__seen[k] || 0) + 1; } }))).observe(document.getElementById('main'), { childList: true, subtree: true }); });
    for (let i = 0; i < 600; i++) { await p.clock.fastForward(1000); if (i < 300) await p.evaluate(() => { window.__kioskState(1); }); if (i % 20 === 0) await p.waitForTimeout(30); }
    const r = await p.evaluate(() => ({ seen: window.__seen, main: document.getElementById('main').textContent, dim: document.body.classList.contains('dim') }));
    const n = Object.keys(r.seen).reduce((a, k) => a + r.seen[k], 0);
    if (n) fail.push(name + ': the picture was replaced ' + n + ' times in 10 minutes: ' + JSON.stringify(r.seen).slice(0, 300));
    if (!keep.test(r.main) || r.dim) fail.push(name + ': not on the screen after 10 minutes');
    if (!/demo/.test(qs) && polls < 3) fail.push(name + ': the feed did not refresh (' + polls + ')');
    await p.unrouteAll({ behavior: 'ignoreErrors' }); // a feed request may still be on its way
    await p.close();
  };
  const word = () => window.__kioskRemote({ cmd: 'scripture', ref: 'Буття 4:15' });
  await run('verse from the phone', '', word, /Вірш 15/);
  // the same from the ▼ menu, with the TV remote and inside Media Station X
  const pick = ['ArrowLeft', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'Enter', '=ot', '=b:GEN', '=c:4', '=v:15'];
  await run('verse from the ▼ menu', '', () => {}, /Вірш 15/, pick);
  await run('verse from the ▼ menu in MSX', '&msx=1', () => {}, /Вірш 15/, pick);
  await run('verse with a red alert', '&demo=1&alert=red', word, /15/);
  await run('prayer cover', '', () => window.__kioskRemote({ cmd: 'cover', c: 'prayer' }), /Помолимось разом/);
  await run('schedule cover', '', () => window.__kioskRemote({ cmd: 'cover', c: 'week' }), /./);
  await run('live words', '&x=live=', () => {}, /Світло над містом|Перший куплет/);
  await run('song', '&demo=1&screen=song&song=s23', () => {}, /./);
  await b.close();
  if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('steady screen: a verse and the covers stay in place for 10 minutes (feed refresh, alert, phone open and closed), live words and songs too');
})();
