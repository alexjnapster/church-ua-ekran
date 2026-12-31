// Live subtitles while Church UA leads the service: shown only when the screen knows that the item on now is not a prayer.
// Run: node tools/subs-check.js [assets/www]
const { chromium } = require('playwright'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
(async () => {
  const b = await chromium.launch(), fail = []; let live = null;
  // a fresh screen per case: after several restarts without alert data the «unavailable» card shows, and it rightly hides the strip
  const open = async () => { const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', e => fail.push(e.message));
  await p.route('**/*', async r => { const q = r.request(), u = new URL(q.url()); if (u.protocol === 'file:') return r.continue(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    const fn = u.pathname.split('/').pop(), ok = json => r.fulfill({ headers: H, json });
    if (fn === 'get_screen_feed') return ok({ status: 'active', feed: await p.evaluate(() => window.DEMO.feed(Date.now(), 'weekday')) });
    if (fn === 'get_screen_live') return ok({ status: 'active', live }); if (fn === 'touch_screen') return ok({ status: 'active' });
    return u.hostname.includes('supabase') ? r.fulfill({ status: 404, headers: H, json: {} }) : r.abort(); });
  await p.addInitScript(() => localStorage.setItem('cuk.token', JSON.stringify('tok'))); return p; };
  const at = (rev, x) => Object.assign({ rev, source: 'service', mode: 'live', kind: 'other' }, x);
  for (const [name, l, shown] of [['no service', null, true], ['an item Church UA does not name', at('1'), false], ['a prayer', at('2', { item_kind: 'prayer' }), false], ['a sermon', at('3', { item_kind: 'sermon' }), true], ['«Інше»', at('5', { item_kind: 'custom' }), false], ['a passage', at('8', { kind: 'scripture', reference: 'Івана 3:16', body: 'Бо так полюбив' }), true], ['a poll over a prayer', at('9', { kind: 'poll', item_kind: 'prayer' }), false], ['a poll over an item not named', at('10', { kind: 'poll' }), false], ['the Supper', at('6', { item_kind: 'communion' }), false], ['silence', at('4', { kind: 'silence' }), false], ['a sermon, connection lost', at('7', { item_kind: 'sermon' }), false]]) {
    live = l; const p = await open(); await p.goto('file://' + WWW + '/index.html?nosplash=1'); await p.waitForFunction(l => window.__S.phase === 'active' && window.__S.liveAt && (window.__S.live && window.__S.live.rev || null) === l, l && l.rev, { timeout: 15000 }).catch(() => fail.push(name + ': the live item did not arrive'));
    if (/lost/.test(name)) await p.evaluate(() => { window.__S.liveAt -= 21000; });
    const got = await p.evaluate(() => { window.__kioskRemote({ cmd: 'sub', t: 'слова' }); return { on: !document.getElementById('sub').hidden, hush: JSON.parse(window.__kioskState()).hush }; });
    if (got.on !== shown || !!got.hush === shown) fail.push(name + ': ' + JSON.stringify(got));
    await p.close();
  }
  await b.close(); if (fail.length) { console.log('subs-check:\n  ' + fail.join('\n  ')); process.exit(1); } console.log('subs-check: OK (never in a prayer, in silence, or when Church UA does not say what is on)');
})();
