// KIOSK-OFFLINE-START-01: a web screen (/ekran: MSX, browsers) switched on during an outage must still open, from
// the page kept by assets/www/sw.js, and show its saved week with «Без інтернету». Also: a 5xx from the site and a
// very slow site fall back to the kept page, a new release reaches the screen at once when the network is fine,
// and nothing outside /ekran/ is touched by the worker.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.woff2': 'font/woff2' };
let mode = 'ok', extra = '', libHits = 0, open = 0;
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost'); open++; res.on('close', () => { open--; });
  if (/^msx\.benzac\.de/.test(req.headers.host || '')) { libHits++; res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.TVXVideoPlugin={init:function(){},executeAction:function(){},setupPlayer:function(){window.__lib=1;}};window.TVXPluginTools={onReady:function(f){f();}};'); }
  if (mode === '500') { res.writeHead(503); return res.end('down'); }
  const send = () => {
    if (!u.pathname.startsWith('/ekran/')) { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('other'); }
    const f = path.join(WWW, decodeURIComponent(u.pathname.slice(7)) || 'index.html');
    if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    let body = fs.readFileSync(f);
    if (extra && f.endsWith('app.js')) body = Buffer.concat([body, Buffer.from('\n' + extra)]);
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  };
  if (mode === 'slow') setTimeout(send, 7000); else send();
});
(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/ekran/index.html';
  const b = await chromium.launch({ args: ['--host-resolver-rules=MAP msx.benzac.de:80 127.0.0.1:' + srv.address().port] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: 'Europe/Kyiv' });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const fail = [];
  const drawn = () => p.evaluate(() => !!document.querySelector('#main .slide') && !!window.__S);
  // 1. first visit online: the worker installs, keeps the page and takes control
  await p.goto(base + '?demo=1&nosplash=1');
  await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => fail.push('worker never took control'));
  const kept = await p.evaluate(() => caches.open('cuk-ekran-v1').then(c => c.keys()).then(k => k.map(r => new URL(r.url).pathname)));
  if (kept.length < 14) fail.push('kept only ' + kept.length + ' files: ' + kept.join(','));
  if (kept.some(k => /\?/.test(k))) fail.push('cache keys carry a query');
  // a paired screen with a saved feed
  await p.evaluate(() => {
    const at = Date.now() - 3600000;
    localStorage.setItem('cuk.token', JSON.stringify('tok-offline'));
    localStorage.setItem('cuk.feed', JSON.stringify({ token: 'tok-offline', feed: DEMO.feed(at, 'weekday'), at }));
    localStorage.setItem('cuk.extras', JSON.stringify({ token: 'tok-offline', extras: DEMO.extras(at, {}), at }));
  });
  // MSX: its library is kept too, so the TV remote works after an offline start; an MSX start twice online, then without internet
  for (let i = 0; i < 2; i++) { await p.goto(base + '?demo=1&nosplash=1&msx=1'); await p.waitForTimeout(1500); }
  if (!libHits || !(await p.evaluate(() => window.__lib === 1))) fail.push('the MSX library did not load online');
  await ctx.setOffline(true); await p.goto(base + '?demo=1&nosplash=1&msx=1').catch(() => {}); await p.waitForTimeout(2500);
  if (!(await p.evaluate(() => window.__lib === 1).catch(() => false))) fail.push('no MSX library after an offline start: the TV remote would be dead');
  await ctx.setOffline(false);
  // 2. TV switched on with no internet at all
  await ctx.setOffline(true);
  await p.goto(base + '?nosplash=1').catch(e => fail.push('offline start: ' + e.message.split('\n')[0]));
  await p.waitForTimeout(2500);
  if (!(await drawn().catch(() => false))) fail.push('offline start: screen not drawn');
  const txt = await p.evaluate(() => document.body.innerText).catch(() => '');
  if (!/Без інтернету/.test(txt)) fail.push('offline start: no «Без інтернету»');
  // nothing outside /ekran/ comes from the worker
  const other = await p.evaluate(() => fetch('/other.txt').then(r => 'got ' + r.status, () => 'failed'));
  if (other !== 'failed') fail.push('worker answered outside /ekran/: ' + other);
  await ctx.setOffline(false);
  // 3. the site answers 503
  mode = '500';
  await p.goto(base + '?demo=1&nosplash=1').catch(e => fail.push('503 start: ' + e.message.split('\n')[0]));
  await p.waitForTimeout(2000);
  if (!(await drawn().catch(() => false))) fail.push('503 start: screen not drawn');
  // 4. the site takes 7 s: the kept page appears within about 4 s
  mode = 'slow';
  const t0 = Date.now();
  await p.goto(base + '?demo=1&nosplash=1', { waitUntil: 'commit', timeout: 20000 }).catch(e => fail.push('slow start: ' + e.message.split('\n')[0]));
  const slowMs = Date.now() - t0;
  if (slowMs > 5500) fail.push('slow start took ' + slowMs + ' ms');
  // let every slow answer finish before the next step: the browser asks for 6 files at a time, so they come in waves of 7 s
  // and one still on its way would hold step 5 back past the worker's 4 s
  await p.waitForTimeout(9000); if (process.env.DEBUG) console.log('still open after 9 s:', open);
  for (let quiet = 0, n = 0; quiet < 5 && n < 200; n++) { quiet = open ? 0 : quiet + 1; await p.waitForTimeout(200); }
  if (open) fail.push('slow answers never finished: ' + open);
  // 5. a new release is used at once when the network is fine
  mode = 'ok'; extra = 'window.__swFresh = 1;';
  await p.goto(base + '?demo=1&nosplash=1');
  await p.waitForTimeout(1500);
  if (!(await p.evaluate(() => window.__swFresh === 1))) fail.push('new app.js not used online');
  const realErrs = errs.filter(e => !/Failed to fetch|NetworkError|net::/.test(e));
  if (realErrs.length) fail.push('errors ' + realErrs.join(' | '));
  await b.close(); srv.close();
  if (fail.length) { console.log('offline-start-check: ' + fail.join('; ')); process.exit(1); }
  console.log('offline-start-check: clean (kept ' + kept.length + ' files, slow site ' + slowMs + ' ms)');
})();
