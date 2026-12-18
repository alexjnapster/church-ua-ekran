// (Kyiv time zone, like the TVs: the demo data counts days in local time and the app in Kyiv time.)
// Week offline: a screen that restarts with a 3-day-old saved feed and no internet must drop what is over,
// recount birthdays and celebrations, keep them across a restart, and say how old the data is.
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
  const d = await p.evaluate(() => { const k = __kioskData(); return { ev: k.feed.events.map(e => e.title), bd: k.feed.birthdays.map(b => [b.first_name, b.days_until, b.is_today]), cel: k.extras && k.extras.celebrations.map(c => [c.first_name, c.days_until]), txt: document.body.innerText }; });
  const fail = [];
  if (d.ev.includes('Минула подія')) fail.push('past event kept');
  if (JSON.stringify(d.bd) !== JSON.stringify([['Олена', 2, false]])) fail.push('birthdays ' + JSON.stringify(d.bd));
  if (JSON.stringify(d.cel) !== JSON.stringify([['Сергій', 1], ['Марія', 3]])) fail.push('celebrations ' + JSON.stringify(d.cel));
  if (!/Без інтернету · збережене \d\d\.\d\d о \d\d:\d\d/.test(d.txt)) fail.push('offline label without date');
  if (errs.length) fail.push('errors ' + errs.join(' | '));
  await b.close();
  if (fail.length) { console.log('offline-check: ' + fail.join('; ')); process.exit(1); }
  console.log('offline-check: clean');
})();
