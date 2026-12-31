// KIOSK-REMOTE-WEB-01: the phone remote of a screen that is only a web page (MSX, browser). A TV page inside «MSX» and two
// phones meet through a stand-in of Supabase Realtime (phx_join, heartbeat, broadcast to the others in the room).
// SHOTS=dir saves pictures. Run: node tools/web-remote-check.js [assets/www]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), SH = process.env.SHOTS;
const T = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2' };
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(WWW, new URL(q.url, 'http://x').pathname.replace(/^\/ekran\//, '')); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', T[path.extname(f)] || 'application/octet-stream'); r.end(fs.readFileSync(f)); });
  await new Promise(z => srv.listen(0, z)); const B = 'http://localhost:' + srv.address().port + '/ekran/';
  const b = await chromium.launch(), fail = [], ok = (c, m) => { if (!c) fail.push(m); };
  const rooms = {}, all = new Set(); let dead = false, sent = 0, biggest = 0, stars = 0;
  const page = async (opt) => {
    const c = await b.newContext(opt), p = await c.newPage(); p.on('pageerror', e => fail.push('page error: ' + e.message));
    await p.route('**/*', r => r.request().url().startsWith(B) ? r.continue() : r.abort());
    await p.routeWebSocket(/realtime\/v1\/websocket/, ws => {
      if (dead) { ws.close(); return; } all.add(ws); let room = null;
      ws.onMessage(t => {
        const m = JSON.parse(t); if (m.event === 'phx_join') { ok(m.payload.config.private === false, 'the room must be public'); room = m.topic; (rooms[room] = rooms[room] || new Set()).add(ws); }
        if (m.event === 'broadcast') { sent++; if (m.payload.payload && m.payload.payload.f === '*') stars++; biggest = Math.max(biggest, t.length); for (const o of rooms[room] || []) if (o !== ws) o.send(JSON.stringify({ topic: room, event: 'broadcast', payload: m.payload, ref: null })); return; }
        ws.send(JSON.stringify({ topic: m.topic, event: 'phx_reply', payload: { status: 'ok', response: {} }, ref: m.ref }));
      });
      ws.onClose(() => { all.delete(ws); if (room) rooms[room].delete(ws); });
    });
    return p;
  };
  const tv = await page({ viewport: { width: 1920, height: 1080 }, timezoneId: 'Europe/Kyiv' });
  await tv.goto(B + 'index.html?msx=1&nosplash=1&demo=1&screen=remote&at=' + encodeURIComponent('2026-12-24T10:00:00+02:00'));
  await tv.waitForFunction(() => /Готово до роботи/.test(document.getElementById('main').innerText), null, { timeout: 8000 }).catch(() => fail.push('the TV never says the remote is ready'));
  if (SH) { await tv.waitForTimeout(700); await tv.screenshot({ path: SH + '/web-remote-tv.png' }); }
  const key = await tv.evaluate(() => JSON.parse(localStorage.getItem('cuk.relay')).k); ok(/^[0-9a-f]{32}$/.test(key), 'the key is not 128 random bits: ' + key);
  const phone = async (hash) => { const p = await page({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }); await p.goto(B + 'remote.html' + hash); return p; };
  const ph = await phone('#r=' + key); await ph.waitForSelector('#cols', { timeout: 8000 }).catch(() => fail.push('the phone never got the screen'));
  if (SH) { await ph.waitForTimeout(500); await ph.screenshot({ path: SH + '/web-remote-phone.png' }); }
  const st = () => tv.evaluate(() => JSON.parse(window.__kioskState())), until = async (f, m) => { for (let i = 0; i < 60; i++) { if (f(await st())) return; await tv.waitForTimeout(100); } fail.push(m + ': ' + JSON.stringify(await st()).slice(0, 200)); };
  // songbooks -> a song -> next verse, quickly
  await ph.tap('#cols'); await ph.waitForSelector('[data-p^="s"], [data-p^="l"]'); if (await ph.$('[data-p="l0"]')) { await ph.tap('[data-p="l0"]'); await ph.waitForSelector('[data-p="s0"]'); }
  await ph.tap('[data-p="s0"]'); await until(s => s.song, 'a song from the phone does not open'); await ph.waitForSelector('.pips');
  const t0 = Date.now(); await ph.tap('.row .big.pri'); await until(s => s.song && s.song.i === 1, '› does not turn the verse'); const lag = Date.now() - t0; ok(lag < 1200, '› takes ' + lag + ' ms');
  for (let i = 0; i < 2; i++) await ph.tap('.row .big.pri', { delay: 5 }); await until(s => s.song && s.song.i === 3 || s.song && s.song.i === s.song.n - 1, 'two quick › do not both count');
  if (SH) { await ph.waitForTimeout(500); await ph.screenshot({ path: SH + '/web-remote-song.png' }); }
  // a second phone; the first one sees what the second does without asking
  const ph2 = await phone('#r=' + key); await ph2.waitForSelector('.pips'); await ph2.tap('.row .big:not(.pri)'); const i2 = (await st()).song.i;
  await ph.waitForFunction(i => document.querySelector('.pip.on') && +document.querySelector('.pip.on').textContent === i + 1, (await st()).song.i, { timeout: 3000 }).catch(() => fail.push('the first phone does not follow the second (' + i2 + ')'));
  // the Bible picker and a cover
  await ph.tap('#pick'); await ph.waitForSelector('.bk'); await ph.tap('.bk >> nth=0'); await ph.waitForSelector('[data-p="c1"]'); await ph.tap('[data-p="c1"]'); await ph.waitForSelector('[data-p="v2"]', { timeout: 6000 }).catch(() => fail.push('no verses in the picker'));
  if (await ph.$('[data-p="v2"]')) { await ph.tap('[data-p="v2"]'); await until(s => s.scripture && s.scripture.ref === 'Буття 1:2', 'the verse is not on the TV'); } else await ph.tap('[data-p="close"]');
  // the line drops for a while: the phone says so, and both come back by themselves
  dead = true; for (const w of [...all]) await w.close(); await ph.waitForFunction(() => /Немає зв’язку/.test(document.body.innerText), null, { timeout: 25000 }).catch(() => fail.push('the phone does not say that the TV is gone'));
  dead = false; await ph.waitForFunction(() => !/Немає зв’язку з екраном/.test(document.getElementById('app').innerText), null, { timeout: 45000 }).catch(() => fail.push('the phone does not come back after an outage'));
  await ph.tap('[data-c*="\\"hall\\""]'); await until(s => s.screen === 'hall' && s.cover === 'auto', '«До залу» after the outage');
  // a stranger's key opens nothing; no key asks to scan
  const ph3 = await phone('#r=' + 'a'.repeat(32)); await ph3.waitForTimeout(3000); ok(!(await ph3.$('#cols')), 'a wrong key shows the screen');
  const ph4 = await phone(''); ok(/Відскануйте код/.test(await ph4.evaluate(() => document.body.innerText)), 'without a key the page does not say what to do');
  // «Новий код» cuts the old phones off
  await tv.waitForTimeout(1000); await tv.evaluate(() => { window.__kioskMenu(); document.querySelector('.menu [data-arg="remote"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); }); await tv.waitForSelector('[data-act="newpin"]'); await tv.click('[data-act="newpin"]'); await tv.waitForTimeout(1200);
  const k2 = await tv.evaluate(() => JSON.parse(localStorage.getItem('cuk.relay')).k); ok(k2 && k2 !== key, 'no new key'); const c0 = (await st()).cover; await ph2.tap('[data-c*="\\"dark\\""]').catch(() => {}); await tv.waitForTimeout(1500); ok((await st()).cover === c0, 'an old phone still controls the TV');
  // subtitles from a phone: ten of them answer only that phone and send the screen state to nobody
  const k0 = await tv.evaluate(() => JSON.parse(localStorage.getItem('cuk.relay')).k);
  {
    const p = await phone('#r=' + k0); await p.waitForSelector('#cols');
    const s = t => p.evaluate(t => window.__remote.api('/api/cmd', { cmd: 'sub', t }), t);
    await s('раз'); await tv.waitForTimeout(1500); const n0 = stars; for (let i = 0; i < 10; i++) { const a = await s('слово ' + i); ok(Object.keys(a).filter(x => x !== 'left').length === 0, 'a subtitle answers with the screen: ' + JSON.stringify(a).slice(0, 80)); await tv.waitForTimeout(300); }
    ok(stars - n0 <= 2, 'ten subtitles send ' + (stars - n0) + ' screen states to all phones'); await p.context().close();
  }
  // idle: an open phone costs little, a closed one nothing
  await ph.context().close(); await ph2.context().close(); await ph3.context().close(); await tv.waitForTimeout(500); const ph5 = await phone('#r=' + k2); await ph5.waitForSelector('#cols'); await tv.waitForTimeout(1500); const s0 = sent; await tv.waitForTimeout(16000); ok(sent - s0 <= 8, 'an idle phone sends too much: ' + (sent - s0) + ' messages in 16 s'); ok(biggest < 100000, 'a message of ' + biggest + ' bytes');
  await b.close(); srv.close();
  if (fail.length) { console.log('web-remote-check:\n  ' + fail.join('\n  ')); process.exit(1); } console.log('web-remote-check: OK (verse in ' + lag + ' ms, biggest message ' + Math.round(biggest / 1024) + ' KB)'); process.exit(0);
})();
