// KIOSK-LIVE-LAG-01: a song or poll the leader starts reaches the hall screen within 5 s around a service
// (finish line of the 2027.1 plan, row 8 (c)); on an ordinary weekday the screen asks every 30 s at most.
const { chromium } = require('playwright');
const path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www');
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
async function run(b, phase) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  let liveFrom = Infinity, calls = [];
  await p.route('**/rest/v1/rpc/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const fn = route.request().url().split('/').pop();
    if (fn === 'touch_screen') return route.fulfill({ headers: H, json: { status: 'active' } });
    if (fn === 'get_screen_feed') { const D = await p.evaluate(ph => window.DEMO.feed(Date.now(), ph), phase); return route.fulfill({ headers: H, json: { status: 'active', feed: D } }); }
    if (fn === 'get_screen_live') {
      calls.push(Date.now());
      const live = Date.now() >= liveFrom ? { rev: 'r1', kind: 'song', mode: 'live', title: 'Пісня наживо', reference: null, lyrics: 'ЖИВИЙ РЯДОК ПЕРШИЙ\nрядок два', sub_index: 0, verse_plan: null, body: null, poll: null } : null;
      return route.fulfill({ headers: H, json: { status: 'active', live } });
    }
    return route.fulfill({ status: 404, headers: H, json: {} });
  });
  await p.addInitScript(() => { if (!localStorage.getItem('cuk.token')) localStorage.setItem('cuk.token', JSON.stringify('tok-live')); });
  await p.goto('file://' + WWW + '/index.html?nosplash=1');
  await p.waitForFunction(() => window.__S && window.__S.phase === 'active', null, { timeout: 15000 });
  await p.waitForTimeout(phase === 'weekday' ? 4000 : 9000);
  liveFrom = Date.now();
  const t0 = Date.now();
  await p.waitForFunction(() => /ЖИВИЙ РЯДОК/i.test(document.getElementById('main').innerText), null, { timeout: 40000 }).catch(() => {});
  const lag = Date.now() - t0;
  await p.close();
  return { lag, errs };
}
(async () => {
  const b = await chromium.launch(); const fail = [];
  const svc = await run(b, 'before');
  if (svc.lag > 5000) fail.push('around a service a live song took ' + svc.lag + ' ms (limit 5000)');
  const wk = await run(b, 'weekday');
  if (wk.lag > 32000) fail.push('weekday live song took ' + wk.lag + ' ms (limit 32000)');
  [svc, wk].forEach(r => r.errs.length && fail.push('page errors: ' + r.errs.join(' | ')));
  await b.close();
  if (fail.length) { console.log('live-lag-check FAIL\n - ' + fail.join('\n - ')); process.exit(1); }
  console.log('live-lag-check: clean (service ' + svc.lag + ' ms, weekday ' + wk.lag + ' ms)');
})();
