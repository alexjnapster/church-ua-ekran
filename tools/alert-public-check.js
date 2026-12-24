// KIOSK-ALERTS-HELD-06: Church UA does not answer for a moment, the public source reports the oblast alert; Church UA is back without such an
// alert. It must stay (nothing official ended it) and end on the public source's own later all-clear, never on its silence or an older time.
const { chromium } = require('playwright'); const path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
(async () => {
  const b = await chromium.launch(), fail = [], ok = (c, m) => { if (!c) fail.push(m); };
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: 'Europe/Kyiv' })).newPage(); p.on('pageerror', e => fail.push(e.message));
  let up = false, pub = { alertnow: true, changed: '2026-12-24 14:03:00' }, asked = 0; const PL = 'Дніпропетровська область';
  await p.clock.install({ time: new Date('2026-12-24T14:20:00+02:00') });
  await p.route('**/rest/v1/rpc/*', async r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H }); const fn = r.request().url().split('/').pop();
    if (fn === 'touch_screen') return r.fulfill({ headers: H, json: { status: 'active' } });
    if (fn === 'get_screen_feed') return r.fulfill({ headers: H, json: { status: 'active', feed: await p.evaluate(() => window.DEMO.feed(Date.now(), 'weekday')) } });
    return r.fulfill({ headers: H, json: { status: 'active', live: null } });
  });
  await p.route('https://churches.tools/**', r => r.request().url().includes('/screen-alerts') && r.request().method() !== 'OPTIONS' ? (up ? r.fulfill({ headers: H, json: { ok: true, status: 'ok', complete: true, alerts: [], ended: [], typical_min: null } }) : r.fulfill({ status: 503, headers: H, json: {} })) : r.fulfill({ status: r.request().method() === 'OPTIONS' ? 204 : 404, headers: H }));
  await p.route('https://ubilling.net.ua/**', r => { asked++; return pub ? r.fulfill({ headers: H, json: { states: { [PL]: pub } } }) : r.fulfill({ status: 500, headers: H }); });
  await p.addInitScript(() => { localStorage.setItem('cuk.token', JSON.stringify('tok')); localStorage.setItem('cuk.prefs', JSON.stringify({ welcomed: true, autosleep: false, alertRegion: 'Дніпропетровська область' })); });
  await p.goto('file://' + WWW + '/index.html?nosplash=1&msx=1'); const run = async s => { for (let i = 0; i < s; i += 5) { await p.clock.runFor(5000); await p.waitForTimeout(15); } };
  const st = () => p.evaluate(() => JSON.parse(localStorage.getItem('cuk.alert') || '{}')), text = () => p.evaluate(() => document.getElementById('alert').textContent);
  await run(40); let s = await st(); ok(s.on && s.src === 'public', 'the public alert: ' + JSON.stringify(s)); ok(/з 14:03/.test(await text()), 'its time: ' + await text());
  up = true; await run(260); s = await st(); ok(s.on && s.awaiting, 'a missing row must not end it: ' + JSON.stringify(s));
  pub = { alertnow: false, changed: '2026-12-24 13:00:00' }; await run(70); ok((await st()).on, 'an older quiet time must not end it');
  pub = null; await run(70); ok((await st()).on, 'silence must not end it');
  await p.clock.setSystemTime(new Date('2026-12-25T09:00:00+02:00')); await run(70); ok(/24\.12, 14:03/.test(await text()), 'the day of an old alert: ' + await text());
  pub = { alertnow: false, changed: '2026-12-24 14:47:00' }; await run(40); s = await st(); ok(!s.on && s.endedAt, 'its own all-clear ends it: ' + JSON.stringify(s)); ok(/Відбій/.test(await text()), 'the words: ' + await text());
  const n = asked; await run(120); ok(asked === n, 'the public source is asked without a reason');
  await b.close(); if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('alert from the public source: held without it, ended by its own all-clear, day shown OK');
})().catch(e => { console.log('✗ ' + e.message.split('\n')[0]); process.exit(1); });
