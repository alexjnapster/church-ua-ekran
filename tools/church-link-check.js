// 2.0, the link with Church UA: the church's songbook / translation / light are a starting point (a press here wins until the church
// chooses again), the screen says what it runs (Media Station X too), and «Оновити застосунок» tells the truth at every step.
// Run: node tools/church-link-check.js [assets/www]
const { chromium } = require('playwright');
const path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
(async () => {
  const b = await chromium.launch(), fail = [], ok = (c, m) => { if (!c) fail.push(m); };
  let kiosk = {}, health = null, items = null;
  const open = async (qs, native) => {
    const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); p.on('pageerror', e => fail.push(e.message));
    await p.clock.install({ time: new Date('2026-12-30T12:00:00+02:00') });
    await p.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()); if (u.protocol === 'file:') return r.continue();
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      if (u.pathname.endsWith('/screen-health')) { health = JSON.parse(q.postData()); return r.fulfill({ headers: H, json: { ok: true } }); }
      const fn = u.pathname.split('/').pop();
      if (fn === 'get_screen_feed') { const feed = await p.evaluate(k => { const f = window.DEMO.feed(Date.now(), 'weekday'); f.generated_at = new Date().toISOString(); f.screen.look = { kiosk: k.kiosk }; if (k.items) f.items = k.items; return f; }, { kiosk, items }); return r.fulfill({ headers: H, json: { status: 'active', feed } }); }
      if (fn === 'get_screen_live') return r.fulfill({ headers: H, json: { status: 'active', live: null } });
      if (fn === 'touch_screen') return r.fulfill({ headers: H, json: { status: 'active' } });
      return u.hostname.includes('supabase') ? r.fulfill({ status: 404, headers: H, json: {} }) : r.abort();
    });
    await p.addInitScript(n => {
      localStorage.setItem('cuk.token', JSON.stringify('tok'));
      if (n) { window.__upd = { state: 'latest', latest: '9.9.9', checked: Date.now() }; window.__asked = 0; window.KioskNative = { updateStatus: () => JSON.stringify(window.__upd), updateNow: () => { window.__asked++; window.__upd.state = 'load'; }, info: () => JSON.stringify({ version: '2.0.0', build: 62, model: 'TV', android: '14' }) }; }
    }, native);
    await p.goto('file://' + WWW + '/index.html?nosplash=1' + qs); await tick(p, 12); return p;
  };
  const tick = async (p, s) => { for (let i = 0; i < s; i++) { await p.clock.fastForward(1000); await p.waitForTimeout(25); } };
  const pref = (p, k) => p.evaluate(k => window.__S.prefs[k], k);

  kiosk = { bible: 'UTT', light: 'day', songbook: 'book-a', theme: 'gold' };
  let p = await open('&msx=1');
  ok(await pref(p, 'bible') === 'UTT' && await pref(p, 'light') === 'day' && await pref(p, 'songbook') === 'book-a', 'the church\'s choice did not reach the screen');
  await p.evaluate(() => { window.__S.prefs.bible = 'UBIO'; }); await tick(p, 150);
  ok(await pref(p, 'bible') === 'UBIO', 'a translation picked on the screen was put back by the next refresh');
  kiosk = { ...kiosk, bible: 'UKRK' }; await tick(p, 150);
  ok(await pref(p, 'bible') === 'UKRK', 'a new choice of the church did not win');
  for (let i = 0; i < 40 && !health; i++) await tick(p, 30);
  ok(health && /^web/.test(health.version) && /Media Station X/.test(health.model) && health.alert_wait_min === null, 'Media Station X report: ' + JSON.stringify(health));
  await p.close();

  // «На екран»: a passage and a song are drawn, a kind this version does not know leaves no empty slide
  kiosk = {}; const at = n => ({ ends_at: null, key: n });
  const later = { ...at('z'), kind: 'later', payload: { a: 1 } };
  for (const [it, re] of [[{ ...at('w'), kind: 'scripture', payload: { reference: 'Івана 3:16' } }, /Івана 3:16/], [{ ...at('s'), kind: 'song', payload: { song_id: 'x', title: 'Тиха пісня' } }, /Тиха пісня/]]) {
    items = [it, later]; p = await open('&slide=item'); await tick(p, 5); // ?slide=item stops at the last item: an unknown kind would show there
    const h = await p.evaluate(() => { const e = document.querySelector('#main .slide:last-child'); return e ? e.textContent.trim() : ''; });
    ok(re.test(h), 'not drawn from «На екран»: ' + re + ' got «' + h.slice(0, 60) + '»'); await p.close();
  }
  items = null;


  health = null; kiosk = {}; p = await open('&screen=settings', true);
  const text = () => p.evaluate(() => { const e = document.querySelector('[data-act="appupdate"] small'); return e ? e.textContent : 'no row'; });
  const press = () => p.evaluate(() => document.querySelector('[data-act="appupdate"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })));
  await p.evaluate(() => { if (!document.querySelector('[data-act="appupdate"]')) window.__kioskMenu && window.__kioskMenu(); });
  if (await text() === 'no row') { await p.evaluate(() => { const e = document.querySelector('[data-arg="settings"]'); if (e) e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); }); await tick(p, 2); }
  ok(/Є версія 9\.9\.9/.test(await text()), 'a newer version is not named: ' + await text());
  await press(); await tick(p, 2); ok(await p.evaluate(() => window.__asked) === 1 && /Завантажую 9\.9\.9/.test(await text()), 'pressing: ' + await text());
  await press(); ok(await p.evaluate(() => window.__asked) === 1, 'two presses asked twice');
  await p.evaluate(() => { window.__upd.state = 'ask'; }); await tick(p, 6); ok(/Підтвердіть/.test(await text()), 'waiting for «Встановити»: ' + await text());
  await p.evaluate(() => { window.__upd.state = 'apk-fail 3'; }); await press(); await p.evaluate(() => { window.__upd.state = 'apk-fail 3'; }); await tick(p, 7); ok(/Не встановилося/.test(await text()), 'a failed install: ' + await text());
  await p.evaluate(() => { window.__upd = { state: 'latest', latest: '2.0.0', checked: Date.now() }; }); await press(); await p.evaluate(() => { window.__upd.state = 'latest'; }); await tick(p, 7); ok(/Найновіша/.test(await text()), 'the newest one: ' + await text());
  for (const [v, re] of [['1.2.50', /Найновіша/], ['1.9.12', /Найновіша/], ['2.0.10', /Є версія 2\.0\.10/], ['2.10.0', /Є версія 2\.10\.0/]]) {
    await p.evaluate(v => { window.__upd = { state: 'latest', latest: v, checked: Date.now() }; }, v); await press(); await p.evaluate(() => { window.__upd.state = 'latest'; }); await tick(p, 7);
    ok(re.test(await text()), 'churches.tools has ' + v + ', the TV 2.0.0: ' + await text());
  }
  await p.close(); await b.close();
  if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('link with Church UA: songbook, translation and light from the church, a press here wins, a passage and a song from «На екран», version reports (MSX too), «Оновити застосунок» OK');
})();
