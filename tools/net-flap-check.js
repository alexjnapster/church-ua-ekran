// Network flapping: a paired screen runs 3 hours (fake clock) while the internet drops and returns 12 times,
// with the server answering 500 now and then. Checks that the screen comes back to «online» every time, never
// shows the offline label while the network is up, keeps its request rate bounded (no timers piling up)
// and throws no errors. Run: node tools/net-flap-check.js [assets/www]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const url = 'file://' + path.resolve(process.argv[2] || 'assets/www') + '/index.html?nosplash=1';
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: 'Europe/Kyiv' })).newPage();
  await p.clock.install({ time: new Date('2026-12-20T08:00:00+02:00') });
  // a second page only makes the answers (DEMO data for the screen's current time)
  const h = await b.newPage(); await h.goto(url.replace('?', '?demo=1&'));
  const at = () => p.evaluate(() => Date.now()).catch(() => Date.now());
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  let net = 'up', calls = 0, perFn = {};
  await p.route('**/*', async r => {
    const u = r.request().url();
    if (u.startsWith('file:')) return r.continue();
    calls++;
    if (net === 'down') return r.abort('internetdisconnected');
    const fn = (/\/rpc\/([a-z_]+)/.exec(u) || [])[1] || (/generate_204/.test(u) ? '204' : 'other');
    perFn[fn] = (perFn[fn] || 0) + 1;
    if (net === 'err' && fn !== '204') return r.fulfill({ status: 500, body: '{}' });
    if (fn === '204') return r.fulfill({ status: 204, body: '' });
    if (fn === 'touch_screen') return r.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"active"}' });
    if (fn === 'get_screen_feed') {
      const t = await at(), f = await h.evaluate(t => DEMO.feed(t, 'weekday'), t);
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'active', feed: f }) });
    }
    if (fn === 'get_screen_extras') {
      const t = await at(), x = await h.evaluate(t => DEMO.extras(t, {}), t);
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'active', extras: x }) });
    }
    if (fn === 'get_screen_live') return r.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"active","live":null}' });
    return r.fulfill({ status: 404, body: '' });
  });
  await p.goto(url);
  await p.evaluate(() => { localStorage.setItem('cuk.token', JSON.stringify('tok-flap')); localStorage.setItem('cuk.prefs', JSON.stringify({ welcomed: true })); });
  await p.goto(url);
  const offLabel = () => p.evaluate(() => /Без інтернету/.test(document.body.innerText));
  const fail = [];
  await p.clock.runFor(60000);
  if (await offLabel()) fail.push('offline label at start');
  const rates = [];
  for (let round = 0; round < 12; round++) {
    net = round % 4 === 3 ? 'err' : 'down';
    await p.clock.runFor((3 + round % 5) * 60000);
    // the internet works and only Church UA answers 500: the screen must not claim «Без інтернету»
    if (net === 'err' && await offLabel()) fail.push('round ' + round + ': «Без інтернету» while only the server failed');
    net = 'up';
    const t0 = calls;
    // back online: the screen must notice within 3 minutes
    let back = false;
    for (let s = 0; s < 18 && !back; s++) { await p.clock.runFor(10000); back = !(await offLabel()); }
    if (!back) fail.push('round ' + round + ': still offline 3 min after the network returned');
    await p.clock.runFor(5 * 60000);
    rates.push(calls - t0);
  }
  // a steady hour online: the request count must not grow round after round (timers piling up)
  const first = rates.slice(0, 3).reduce((a, x) => a + x, 0) / 3, last = rates.slice(-3).reduce((a, x) => a + x, 0) / 3;
  if (last > first * 1.6 + 6) fail.push('requests per online window grew ' + Math.round(first) + ' → ' + Math.round(last));
  if (errs.length) fail.push('errors ' + errs.slice(0, 3).join(' | '));
  await b.close();
  console.log('net-flap-check: windows ' + rates.join(',') + ' · by call ' + JSON.stringify(perFn));
  if (fail.length) { console.log('net-flap-check: ' + fail.join('; ')); process.exit(1); }
  console.log('net-flap-check: clean');
})();
