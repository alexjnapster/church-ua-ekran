// KIOSK-BIRTHDAY-FRESH-01: birthdays are shown from a fresh answer only: never saved, gone when the connection is lost, back with the next answer.
// Run: node tools/birthday-check.js [assets/www]
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Europe/Kyiv' })).newPage(), fail = [], ok = (c, m) => { if (!c) fail.push(m); }, H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  p.on('pageerror', e => fail.push(e.message)); await p.clock.install({ time: new Date('2026-12-17T10:00:00+02:00') }); let mode = 'ok';
  await p.route('**/*', async r => {
    const q = r.request(); if (q.url().startsWith('file:')) return r.continue(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H }); if (mode === 'down') return r.abort();
    const fn = new URL(q.url()).pathname.split('/').pop();
    if (fn === 'get_screen_feed') return r.fulfill({ headers: H, json: { status: 'active', feed: await p.evaluate(() => Object.assign(DEMO.feed(Date.now(), 'weekday'), { generated_at: 'same' })) } });
    if (fn === 'get_screen_extras') return r.fulfill({ headers: H, json: { status: 'active', extras: await p.evaluate(none => { const x = DEMO.extras(Date.now(), {}); if (none) x.celebrations = x.celebrations.filter(c => c.kind !== 'birthday'); return x; }, mode === 'none') } });
    return r.fulfill({ headers: H, json: { status: 'active', live: null } });
  });
  await p.addInitScript(() => localStorage.setItem('cuk.token', JSON.stringify('tok'))); await p.goto('file://' + path.resolve(process.argv[2] || 'assets/www') + '/index.html?nosplash=1');
  const tick = async s => { for (let i = 0; i < s; i++) { await p.clock.fastForward(1000); await p.waitForTimeout(15); } };
  const see = () => p.evaluate(() => { const k = __kioskData(), c = (k.extras && k.extras.celebrations) || []; return { bd: ((k.feed && k.feed.birthdays) || []).length, cel: c.filter(x => x.kind === 'birthday').length, other: c.filter(x => x.kind !== 'birthday').length, saved: /"kind":"birthday"|"birthdays":\[\{/.test((localStorage.getItem('cuk.feed') || '') + (localStorage.getItem('cuk.extras') || '')), kept: /"kind":"wedding"/.test(localStorage.getItem('cuk.extras') || '') }; });
  // a TV browser that says it is offline although answers come (some do) still shows them
  await p.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => false })); await tick(75); let s = await see(); ok(s.bd > 0 && s.cel > 0, 'a fresh answer does not show birthdays: ' + JSON.stringify(s)); ok(!s.saved, 'birthdays are saved'); ok(s.kept, 'anniversaries are not kept');
  mode = 'none'; await tick(40); s = await see(); ok(!s.cel && s.other, 'a removed birthday stays'); mode = 'ok'; await tick(40); ok((await see()).cel > 0, 'a birthday does not come back');
  mode = 'down'; await p.evaluate(() => dispatchEvent(new Event('offline'))); s = await see(); ok(!s.bd && !s.cel && s.other, 'birthdays stay without a connection: ' + JSON.stringify(s));
  mode = 'ok'; await p.evaluate(() => dispatchEvent(new Event('online'))); await tick(90); s = await see(); ok(s.bd > 0 && s.cel > 0, 'birthdays do not come back with the connection: ' + JSON.stringify(s));
  await b.close(); if (fail.length) { console.log('birthday-check:\n  ' + fail.join('\n  ')); process.exit(1); } console.log('birthday-check: OK (fresh answers only, never saved, gone offline, back online)');
})();
