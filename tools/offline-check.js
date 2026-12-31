// (Kyiv time zone, like the TVs: the demo data counts days in local time and the app in Kyiv time.)
// Week offline: a screen that restarts with a 3-day-old saved feed and no internet must drop what is over,
// recount anniversaries and baptism days and keep them across a restart, forget birthdays (only a fresh answer shows them), and say how old the data is.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const url = 'file://' + path.resolve(process.argv[2] || 'assets/www') + '/index.html?nosplash=1';
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: 'Europe/Kyiv' })).newPage();
  // a fixed day: the demo birthdays are fixed dates (14, 16, 19 Dec), so the expected counts hold on any build day
  await p.clock.install({ time: new Date('2026-12-17T10:00:00+02:00') });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('**/*', r => r.request().url().startsWith('file:') ? r.continue() : r.abort());
  await p.goto(url);
  await p.evaluate(() => {
    const DAY = 86400000, old = Date.now() - 3 * DAY;
    const f = DEMO.feed(old, 'weekday'), x = DEMO.extras(old, {});
    f.events.push({ title: 'Минула подія', starts_at: new Date(old).toISOString(), ends_at: null, location: '', category: 'family', cover_image_url: null });
    localStorage.setItem('cuk.token', JSON.stringify('tok-offline'));
    localStorage.setItem('cuk.feed', JSON.stringify({ token: 'tok-offline', feed: f, at: old }));
    localStorage.setItem('cuk.extras', JSON.stringify({ token: 'tok-offline', extras: x, at: old }));
  });
  await p.goto(url);
  await p.waitForTimeout(2000);
  const d = await p.evaluate(() => { const k = __kioskData(); return { ev: k.feed.events.map(e => e.title), bd: (k.feed.birthdays || []).length, saved: /"kind":"birthday"|"birthdays":\[\{/.test(localStorage.getItem("cuk.feed") + localStorage.getItem("cuk.extras")), cel: k.extras && k.extras.celebrations.map(c => [c.first_name, c.days_until]), txt: document.body.innerText }; });
  const fail = [];
  if (d.ev.includes('Минула подія')) fail.push('past event kept');
  if (d.bd) fail.push('birthdays from an old answer are shown');
  if (d.saved) fail.push('birthdays stay saved on the screen');
  if (JSON.stringify(d.cel) !== JSON.stringify([['Сергій', 1]])) fail.push('celebrations ' + JSON.stringify(d.cel));
  if (!/Без інтернету · збережене \d\d\.\d\d о \d\d:\d\d/.test(d.txt)) fail.push('offline label without date');
  // the TVs of 2015 have none of these, and the ES5 check does not see them
  for (const f of ['app.js', 'msx.js', 'relay.js', 'alert-state.js']) { const m = /Object\.(assign|entries|values)\b|\bnew (Set|URLSearchParams)\b|Array\.from\b|\.(includes|padStart|flatMap|replaceAll)\(/.exec(require('fs').readFileSync(path.join(process.argv[2] || 'assets/www', f), 'utf8')); if (m) fail.push(f + ' uses ' + m[0] + ', which old TVs do not have'); }
  if (errs.length) fail.push('errors ' + errs.join(' | '));
  await b.close();
  if (fail.length) { console.log('offline-check: ' + fail.join('; ')); process.exit(1); }
  console.log('offline-check: clean');
})();
