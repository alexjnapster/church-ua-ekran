// MSX remote: drives the page with the messages Media Station X sends (OK, digits, colour keys, arrows) the way
// msx.js receives them, and checks every step lands where a person with a Samsung/LG remote expects.
// Run: node tools/msx-keys-check.js [assets/www]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const base = 'file://' + path.resolve(process.argv[2] || 'assets/www') + '/index.html?nosplash=1&msx=1&demo=1&at=' + encodeURIComponent('2026-12-18T10:00:00+02:00');
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: 'Europe/Kyiv' })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('**/*', r => r.request().url().startsWith('file:') ? r.continue() : r.abort());
  const fail = [];
  const ui = () => p.evaluate(() => window.__kioskUi());
  const send = async (m, wait) => { await p.evaluate(m => window.__msxMessage(m), m); await p.waitForTimeout(wait || 350); };
  const step = async (name, msgs, want) => {
    for (const m of [].concat(msgs)) await send(m);
    const u = await ui(), bad = Object.keys(want).filter(k => u[k] !== want[k]);
    if (bad.length) fail.push(name + ': want ' + JSON.stringify(want) + ' got ' + JSON.stringify(u));
  };
  // a first start skips the welcome only in demo; start on the hall
  await p.goto(base); await p.waitForTimeout(2500);
  await step('hall at start', [], { screen: 'hall', menu: false });
  await step('OK opens the menu', 'OK', { menu: true });
  await step('yellow closes the menu', 'KEY_YELLOW', { menu: false, screen: 'hall' });
  await step('digits open the song number', ['KEY_1', 'KEY_2'], { quick: true });
  await step('yellow leaves the number', 'KEY_YELLOW', { quick: false });
  // the song reader: green / red step verses, OK too, yellow opens covers and closes them again
  await p.goto(base + '&screen=song&song=s23'); await p.waitForTimeout(2500);
  const verse = () => p.evaluate(() => (document.querySelector('#main')).innerText.slice(0, 100));
  const v0 = await verse(); await send('KEY_GREEN', 1500); const v1 = await verse();
  if (v0 === v1) fail.push('green did not move to the next verse');
  await send('KEY_RED', 1500); const v2 = await verse();
  if (v2 !== v0) fail.push('red did not go back to the first verse');
  await step('yellow on a song goes one step back, as the hint says', 'KEY_YELLOW', { screen: 'songs' });
  // arrows from the invisible neighbour items work like Android arrows
  await p.goto(base + '&screen=songs'); await p.waitForTimeout(2500);
  await step('songs list', [], { screen: 'songs' });
  await step('arrow down keeps the list', 'DIR_DOWN', { screen: 'songs' });
  await step('yellow leaves the list', 'KEY_YELLOW', {});
  // no MSX library (the TV's Wi-Fi not up yet): msx.js must keep trying instead of leaving the remote dead
  await p.goto(base); await p.waitForTimeout(6500);
  const retried = await p.evaluate(() => (window.__msxLog || []).filter(x => /plugin load failed/.test(x[1])).length);
  if (retried < 2) fail.push('the MSX plugin library was not tried again (' + retried + ' failures logged)');
  // a long session of presses must not throw or leave the page stuck in a menu
  const all = ['OK', 'DIR_DOWN', 'DIR_UP', 'KEY_GREEN', 'KEY_RED', 'KEY_YELLOW', 'KEY_5', 'DIR_LEFT', 'DIR_RIGHT', 'REFOCUS'];
  for (let i = 0; i < 160; i++) await send(all[(i * 7) % all.length], 40);
  for (let i = 0; i < 4; i++) await send('KEY_YELLOW', 300);
  await p.waitForTimeout(800);
  const end = await ui();
  if (end.menu || end.quick) fail.push('after 160 mixed presses yellow does not get back out: ' + JSON.stringify(end));
  // a Samsung of 2015–2016 (old MSX without the key layer): a guide after 12 s, gone with the first key; never elsewhere
  await p.goto(base + '&msxua=old'); await p.waitForTimeout(13000);
  if (!(await p.$('.msx-guide'))) fail.push('no remote guide on an old Samsung');
  await send('OK'); if (await p.$('.msx-guide')) fail.push('the guide stays after a key press');
  await p.evaluate(() => localStorage.removeItem('cuk.msxGuide'));
  await p.goto(base); await p.waitForTimeout(13000);
  if (await p.$('.msx-guide')) fail.push('remote guide shown on a TV that has the key layer');
  const ctx2 = await b.newContext({ userAgent: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Version/5.0 TV Safari/537.36' });
  const p2 = await ctx2.newPage(); await p2.route('**/*', r => r.request().url().startsWith('file:') ? r.continue() : r.abort());
  await p2.goto(base); await p2.waitForTimeout(1500);
  const env = await p2.evaluate(() => window.__msxEnv);
  if (env.year !== 2019 || env.oldRemote) fail.push('Tizen 5.0 read as ' + JSON.stringify(env));
  if (errs.length) fail.push('errors ' + errs.slice(0, 3).join(' | '));
  await b.close();
  if (fail.length) { console.log('msx-keys-check: ' + fail.join('; ')); process.exit(1); }
  console.log('msx-keys-check: clean');
})();
