// KIOSK-AWAKE-01: on a weekday evening (22 Dec 2026, a red alert held) the screen never goes black under a person's hands:
// Scripture from the phone stays, an open phone remote keeps the hall on, a key gives an hour, and only then it sleeps.
const { chromium } = require('playwright'); const path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www');
(async () => {
  const b = await chromium.launch(), fail = [];
  async function firstBlack(mode, start, minutes) {
    const p = await b.newPage({ viewport: { width: 960, height: 540 } });
    p.on('pageerror', e => fail.push(mode + ': ' + e.message));
    await p.clock.install({ time: new Date(start) });
    await p.goto('file://' + WWW + '/index.html?nosplash=1&demo=1&demosleep=1&alert=red');
    await p.clock.runFor(2000);
    if (mode === 'scripture') await p.evaluate(() => window.__kioskRemote({ cmd: 'scripture', ref: 'Ісаї 41:10' }));
    if (mode === 'key') await p.keyboard.press('ArrowRight');
    let at = 0;
    for (let i = 1; i <= minutes && !at; i++) {
      if (mode === 'phone') await p.evaluate(() => { window.__kioskState(1); });
      await p.clock.fastForward(60000);
      if (await p.evaluate(() => !document.getElementById('cover').hidden)) at = i;
    }
    if (mode === 'key' && at && !(await p.$('.dim-al'))) fail.push('asleep: the declared alert is not on the clock page');
    await p.close(); return at;
  }
  const T = '2026-12-22T17:00:00Z';
  const [scr, phone, key] = await Promise.all([firstBlack('scripture', T, 150), firstBlack('phone', T, 150), firstBlack('key', T, 90)]);
  if (scr) fail.push('Scripture from the phone went black after ' + scr + ' min');
  if (phone) fail.push('went black after ' + phone + ' min with the phone remote open');
  if (key < 58 || key > 63) fail.push('after a key it should sleep in about an hour, got ' + (key || 'never'));
  await b.close();
  if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('awake check: Scripture and an open phone keep the screen on; an untouched hall sleeps after ' + key + ' min');
})();
