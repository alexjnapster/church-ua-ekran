// KIOSK-BIBLE-TV-01: a book, a chapter and a verse picked on the TV itself, with the Android remote and with the messages
// Media Station X sends; next / previous verse on the arrows; a chapter the translation does not have. Run: node tools/bible-tv-check.js [assets/www]
const { chromium } = require('playwright');
const path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
(async () => {
  const b = await chromium.launch(), fail = [];
  for (const msx of [false, true]) {
    const tag = msx ? 'MSX: ' : 'Android: ', p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
    p.on('pageerror', e => fail.push(tag + e.message));
    await p.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()); if (u.protocol === 'file:') return r.continue();
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      if (u.pathname.endsWith('/bible_verses')) {
        const g = k => u.searchParams.getAll(k).map(x => x.replace(/^\w+\./, '')), ch = +g('chapter')[0], bk = g('book_code')[0];
        let rows = bk === 'GEN' && ch === 7 ? [] : Array.from({ length: bk === 'GEN' && ch === 4 ? 26 : 30 }, (_, i) => ({ verse: i + 1, text: `ⓐ ${bk} ${ch}:${i + 1}.` }));
        u.searchParams.getAll('verse').forEach(x => { const [o, v] = x.split('.'); rows = rows.filter(z => o === 'gte' ? z.verse >= +v : z.verse <= +v); });
        return r.fulfill({ headers: H, json: rows });
      }
      const fn = u.pathname.split('/').pop();
      if (fn === 'get_screen_feed') return r.fulfill({ headers: H, json: { status: 'active', feed: await p.evaluate(() => window.DEMO.feed(Date.now(), 'weekday')) } });
      if (fn === 'touch_screen' || fn === 'get_screen_live') return r.fulfill({ headers: H, json: { status: 'active', live: null } });
      return u.hostname.includes('supabase') ? r.fulfill({ status: 404, headers: H, json: {} }) : r.abort();
    });
    await p.addInitScript(() => { localStorage.setItem('cuk.token', JSON.stringify('tok')); });
    await p.goto('file://' + WWW + '/index.html?nosplash=1' + (msx ? '&msx=1' : '')); await p.waitForFunction(() => window.__S && window.__S.phase === 'active', null, { timeout: 15000 }); await p.waitForTimeout(800);
    const M = { ok: 'OK', right: 'DIR_RIGHT', left: 'DIR_LEFT', down: 'DIR_DOWN', up: 'DIR_UP', back: 'KEY_YELLOW' }, A = { ok: 'Enter', right: 'ArrowRight', left: 'ArrowLeft', down: 'ArrowDown', up: 'ArrowUp', back: 'Escape' };
    const key = async k => { if (msx) await p.evaluate(m => window.__msxMessage(m), M[k] || 'KEY_' + k); else await p.keyboard.press(A[k] || k); await p.waitForTimeout(180); };
    const at = () => p.evaluate(() => { const f = document.querySelector('.f.focus'); return f && f.getAttribute('data-arg'); });
    const want = async (exp, what) => { const g = await at(); if (g !== exp) fail.push(tag + what + ': focus on ' + g + ' instead of ' + exp); };
    const ref = async (exp, what) => { for (let i = 0; i < 30; i++) { const s = await p.evaluate(() => JSON.parse(window.__kioskState()).scripture); if (s && s.ref === exp) return; await p.waitForTimeout(100); } fail.push(tag + what + ': not at ' + exp); };
    await p.evaluate(() => { window.__kioskRemote({ cmd: 'hall' }); }); await p.waitForTimeout(400); await key('ok'); if (!(await p.evaluate(() => window.__kioskUi().menu))) await key('ok');
    // OK → menu, down to «Біблія», OK
    for (let i = 0; i < 9 && await at() !== 'bible'; i++) await key('down'); await want('bible', 'the menu has no Bible'); await key('ok');
    await want('b:GEN', 'books'); await key('right'); await want('b:EXO', 'arrow over the books'); await key('left'); await key('ok');
    await want('c:1', 'chapters'); await key('4'); await want('c:4', 'a digit jumps to the chapter'); await key('ok'); await p.waitForTimeout(400);
    await want('v:1', 'verses'); if (await p.$('[data-arg="v:27"]')) fail.push(tag + 'Genesis 4 has more than 26 verses');
    await key('1'); await key('5'); await want('v:15', 'two digits make one number'); await key('ok'); await ref('Буття 4:15', 'picked');
    await p.waitForFunction(() => /GEN 4:15\./.test(document.getElementById('main').textContent), null, { timeout: 3000 }).catch(() => fail.push(tag + 'the verse text is not in the hall'));
    if (await p.evaluate(() => /[\u24B6-\u24E9]/.test(document.body.textContent))) fail.push(tag + 'footnote letters in the hall');
    await p.waitForTimeout(1600);
    await key('right'); await ref('Буття 4:16', 'next verse'); await key('left'); await key('left'); await ref('Буття 4:14', 'previous verse');
    // OK over the verse opens the picker at the same book; a chapter this translation lacks says so
    await key('ok'); await want('b:GEN', 'OK over a verse'); await key('ok'); await want('c:4', 'the chapter on the screen'); await key('7'); await key('ok'); await p.waitForTimeout(400);
    if (!/немає/.test(await p.textContent('#main'))) fail.push(tag + 'a missing chapter is not explained');
    await key('back'); await want('c:7', 'one step back'); await key('back'); await want('b:GEN', 'two steps back'); await key('back'); await ref('Буття 4:14', 'back to the verse');
    await p.close();
  }
  await b.close();
  if (fail.length) { console.log('✗ ' + fail.join('\n✗ ')); process.exit(1); }
  console.log('Bible picker on the TV: books, chapters, verses, digits, back, next/previous verse OK (Android remote and MSX)');
})();
