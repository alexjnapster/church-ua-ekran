// Voice on the phone remote against the real hall page: what a tap shows, and that «Повернути» puts the screen back
// (the song at its verse, the passage, the hall, the translation). Needs voice/model/: node voice/undo-check.js
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), WWW = path.join(root, 'assets/www'), SH = process.env.SHOTS;
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }), fail = [], ok = (c, m) => { if (!c) fail.push(m); };
  const tv = await b.newPage({ viewport: { width: 1280, height: 720 } });
  tv.on('pageerror', e => fail.push('TV: ' + e.message));
  await tv.route('**/rest/v1/**', async r => {
    const q = r.request(), u = new URL(q.url()); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    if (u.pathname.endsWith('/bible_verses')) {
      let rows = u.searchParams.get('book_code') === 'eq.GEN' ? ['На початку Бог створив небо та землю.', 'А земля була пуста та порожня, і темрява була над безоднею.', 'І сказав Бог: Хай станеться світло! І сталося світло.'].map((text, i) => ({ verse: i + 1, text })) : [{ verse: 1, text: 'Вірш.' }];
      u.searchParams.getAll('verse').forEach(x => { const [o, v] = x.split('.'); rows = rows.filter(z => o === 'gte' ? z.verse >= +v : z.verse <= +v); });
      return r.fulfill({ headers: H, json: rows });
    }
    if (u.pathname.endsWith('/bible_translations')) return r.fulfill({ headers: H, json: [{ id: 'UBIO', short_name: 'Огієнко', name: 'Огієнко', language: 'uk', is_default: true }, { id: 'HOM', short_name: 'Хоменко', name: 'Хоменко', language: 'uk' }] });
    const fn = u.pathname.split('/').pop();
    if (fn === 'touch_screen') return r.fulfill({ headers: H, json: { status: 'active' } });
    if (fn === 'get_screen_feed') return r.fulfill({ headers: H, json: { status: 'active', feed: await tv.evaluate(() => window.DEMO.feed(Date.now(), 'weekday')) } });
    if (fn === 'get_screen_live') return r.fulfill({ headers: H, json: { status: 'active', live: null } });
    return r.fulfill({ status: 404, headers: H, json: {} });
  });
  const id = n => '11111111-1111-4111-8111-1111111111' + String(n).padStart(2, '0');
  const song = n => ({ id: id(n), title: 'Пісня ' + n, author: null, credit_line: null, key: null, language: 'uk', rights_state: 'public_domain', lyrics_allowed: true, sung_order: [],
    sections: n === 9 ? [{ label: '1', is_chorus: false, lines: ['Тиха ріка несе мене додому,', 'де чекає мир'] }] : n === 12 ? ['Чиста криниця чекає мандрівника (вся пісня двічі)', 'Золоте колосся гнеться до землі'].map((l, k) => ({ label: String(k + 1), is_chorus: false, lines: [l] })) : n === 11 ? ['Веселий струмок біжить у долину (х2)', 'Високі гори стоять навколо села', 'Доросла береза шумить край дороги'].map((l, k) => ({ label: String(k + 1), is_chorus: false, lines: [l] })) : [['Ранкове світло', 'ласка нова щодня'], ['Вечірня тиша', 'мир серцю даруєш'], ['Довіку славлю', 'Тебе мій Боже']].map((lines, k) => ({ label: String(k + 1), is_chorus: false, lines })) });
  await tv.route('https://churches.tools/**', r => {
    const u = new URL(r.request().url()); if (!u.pathname.endsWith('/screen-songs')) return r.fulfill({ status: 404, headers: H, json: {} });
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    const ids = u.searchParams.get('ids'); if (ids) return r.fulfill({ headers: H, json: { ok: true, songs: ids.split(',').map(x => song(+x.slice(-2))) } });
    return r.fulfill({ headers: H, json: { ok: true, songbooks: [{ id: 'b1', title: 'Пісні церкви', source: 'own', is_published: true, number_mode: 'rank', songs: Array.from({ length: 30 }, (_, k) => ({ id: id(k + 1), number: k + 1, title: 'Пісня ' + (k + 1) })) }],
      sets: [{ id: 's1', title: 'Причастя', scheduled_date: null, items: [7, 3, 7].map((n, k) => ({ song_id: id(n), position: k + 1, key: null, verse_plan: null })) }] } });
  });
  await tv.addInitScript(() => localStorage.setItem('cuk.token', JSON.stringify('tok')));
  await tv.goto('file://' + WWW + '/index.html?nosplash=1');
  await tv.waitForFunction(() => window.__S && window.__S.phase === 'active', null, { timeout: 15000 });
  await tv.evaluate(() => window.__kioskSongs.sync(false));
  let shots = 0, subSent = 0;
  // a stand-in for Church UA's caption route: every request is noted, `cap.reply` answers the next ones
  const cap = { got: [], reply: {} };
  const srv = http.createServer(async (q, r) => {
    const p = q.url.split('?')[0]; let body = ''; for await (const c of q) body += c;
    try {
      if (p === '/') { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end(fs.readFileSync(WWW + '/remote.html')); }
      if (p.startsWith('/voice/')) { r.setHeader('content-type', p.endsWith('.js') ? 'text/javascript' : p.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream'); return r.end(fs.readFileSync(root + p)); }
      if (p === '/captions') { const m = JSON.parse(body); cap.got.push(m); r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify(Object.assign({ run: 'r1', sent: true }, m.op === 'start' ? {} : cap.reply))); }
      if (p === '/books.js') return r.end(fs.readFileSync(WWW + p));
      if (p.startsWith('/fonts/')) return r.end(fs.readFileSync(WWW + p));
      if (p === '/api/shot') { shots++; r.setHeader('content-type', 'image/jpeg'); return r.end(await tv.screenshot({ type: 'jpeg', quality: 70 })); }
      if (p === '/api/cmd' && /"cmd":"sub"/.test(body)) subSent++;
      if (p === '/api/state' || p === '/api/cmd') { r.setHeader('content-type', 'application/json'); return r.end(await tv.evaluate(x => x ? window.__kioskRemote(x) : window.__kioskState(1), body)); }
    } catch (e) { /* closing */ }
    r.statusCode = 404; r.end();
  });
  await new Promise(z => srv.listen(0, z));
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, permissions: ['microphone', 'clipboard-read', 'clipboard-write'] });
  const ph = await ctx.newPage(); await ph.addInitScript(() => { window.VOICE_MODEL = '/voice/model/'; window.VOICE_CAPTIONS = '/captions'; });
  ph.on('pageerror', e => fail.push('phone: ' + e.message));
  const snap = async n => { if (SH) { await ph.waitForTimeout(500); await ph.screenshot({ path: `${SH}/${n}.png` }); } };
  const tvState = () => tv.evaluate(() => JSON.parse(window.__kioskState()));
  const where = s => s.screen === 'song' && s.song ? 'song ' + s.song.no + ' verse ' + s.song.i : s.scripture ? s.scripture.ref : s.screen + ' ' + s.cover;
  const until = async (want, what) => { let got; for (let i = 0; i < 50; i++) { got = where(await tvState()); if (got === want) return; await tv.waitForTimeout(100); } fail.push(what + ': «' + got + '» instead of «' + want + '»'); };
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'hall' }));
  await ph.route('**/rest/v1/bible_verses**', r => {
    const word = n => 'к' + String.fromCharCode(1072 + n % 31, 1072 + (n / 31 | 0) % 31) + 'ат';
    const rows = Array.from({ length: 900 }, (_, i) => ({ book_code: 'GEN', chapter: 1, verse: i + 1, text: [0, 1, 2, 3].map(k => word(i * 4 + k)).join(' ') }));
    rows.push({ book_code: 'MAT', chapter: 7, verse: 9, text: 'Садівник посадив молоду яблуню біля старого колодязя' });
    return r.fulfill({ headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: r.request().method() === 'OPTIONS' ? {} : rows });
  });
  await ph.goto(`http://localhost:${srv.address().port}/?k=123456`);
  await ph.locator('.vx-mic').waitFor();
  const card = ph.locator('.vx-card');
  await ph.locator('.vx-mic').tap();
  await card.getByText('Готово').waitFor({ timeout: 60000 });
  const show = async text => { await ph.waitForTimeout(2600); await ph.evaluate(t => window.__voice.heard(t), text); await card.getByText('Почув: ' + text).waitFor();
    // a phrase that names a song by its number is carried out at once; everything else waits for the tap
    if (!/^Пісня номер/.test(text)) await card.locator('button.pri').click();
    await card.getByText('Повернути').waitFor(); };
  const back = async () => { await ph.waitForTimeout(600); await card.getByText('Повернути').click(); };
  await show('Пісня номер 5'); await until('song 5 verse 0', 'song by voice');
  await back(); await until('hall auto', 'undo back to the hall');
  await show('Пісня номер 5'); await tv.evaluate(() => window.__kioskRemote({ cmd: 'next' })); await until('song 5 verse 1', 'next verse');
  await show('Івана 3:16'); await until('Івана 3:16', 'verse over a song');
  await back(); await until('song 5 verse 1', 'undo back to the song');
  await show('Пісня номер 7'); await until('song 7 verse 0', 'another song');
  await back(); await until('song 5 verse 1', 'undo back to the earlier song');
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'scripture', ref: 'Буття 1:1' }));
  await show('Івана 3:16'); await until('Івана 3:16', 'verse over a verse');
  await back(); await until('Буття 1:1', 'undo back to the passage');
  await show('Переклад Хоменка');
  for (let i = 0; i < 30 && (await tvState()).trid !== 'HOM'; i++) await tv.waitForTimeout(100);
  ok((await tvState()).trid === 'HOM', 'translation by voice');
  if (SH) await ph.screenshot({ path: SH + '/voice-tr.png' });
  await back();
  for (let i = 0; i < 30 && (await tvState()).trid !== 'UBIO'; i++) await tv.waitForTimeout(100);
  ok((await tvState()).trid === 'UBIO', 'undo of the translation');
  // following a reading: the screen turns when the end of the verse is heard, and a hand on the remote wins
  const card2 = ph.locator('.vx-card');
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'scripture', ref: 'Буття 1:1' }));
  await ph.waitForTimeout(3000);
  await ph.locator('.vx-mic').tap();
  await card2.getByText('Слухаю проповідь').waitFor();
  const hear = t => ph.evaluate(x => window.__voice.sermon(x), t);
  await hear('дорогі друзі відкриймо книгу');
  await until('Буття 1:1', 'talk does not turn the page');
  await hear('на початку бог створив небо та землю');
  await until('Буття 1:2', 'the reading turned the verse');
  await card2.getByText('Погортав за голосом').waitFor();
  await ph.waitForTimeout(3000);
  if (SH) await ph.screenshot({ path: SH + '/voice-read.png' });
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'prev' }));
  await ph.waitForTimeout(3000);
  await hear('на початку бог створив небо та землю');
  await until('Буття 1:1', 'the voice waits after a hand moved the screen');
  // live subtitles: off until asked, then the words reach the hall screen and leave when the mic stops
  const strip = () => tv.evaluate(() => { const e = document.getElementById('sub'); return e.hidden ? '' : e.textContent; });
  await hear('бо так бог полюбив світ');
  await ph.waitForTimeout(1500);
  ok(await strip() === '', 'subtitles are off until switched on');
  // phone only: the words are shown here and nothing at all goes to the screen
  const place = n => card2.getByRole('button', { name: n, exact: true }).click(), words = () => ph.locator('.vx-sub').textContent();
  await place('Телефон');
  subSent = 0;
  await hear('на телефоні бачу слова');
  await ph.waitForTimeout(1500);
  ok(/бачу слова/.test(await words()) && await strip() === '' && subSent === 0, 'phone only: «' + await words() + '», sent ' + subSent);
  if (SH) await ph.screenshot({ path: SH + '/voice-subs-phone.png' });
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'cover', c: 'prayer' }));
  await ph.waitForTimeout(2600);
  await hear('тихо молимось');
  ok(await words() === '', 'the prayer shows on the phone: «' + await words() + '»');
  // leaving the cover goes back to the song under it: the strip is for the hall
  await tv.evaluate(() => { window.__kioskRemote({ cmd: 'cover', c: 'auto' }); window.__kioskRemote({ cmd: 'hall' }); });
  await ph.waitForTimeout(2600);
  await place('Екран')
  await hear('дорогі друзі мир вам');
  for (let i = 0; i < 30 && !/мир вам/.test(await strip()); i++) await tv.waitForTimeout(100);
  ok(/мир вам/.test(await strip()), 'subtitles on the hall screen: «' + await strip() + '»');
  ok(!/мир вам/.test(await tv.evaluate(() => window.__kioskState() + JSON.stringify(localStorage))), 'subtitle words are not kept or passed to phones');
  if (SH) await tv.screenshot({ path: SH + '/voice-subs.png' });
  await card2.getByText('Зупинити').click();
  for (let i = 0; i < 30 && await strip(); i++) await tv.waitForTimeout(100);
  ok(await strip() === '', 'subtitles leave when the microphone stops');
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'sub', t: 'ще слова' }));
  await tv.waitForTimeout(7600);
  ok(await strip() === '', 'subtitles leave by themselves when the phone goes quiet');
  // prayer, silence and a dark screen: the words never reach it, and the phone is told not to send
  for (const c of ['prayer', 'dark']) {
    await tv.evaluate(c => { window.__kioskRemote({ cmd: 'cover', c }); window.__kioskRemote({ cmd: 'sub', t: 'молимось за людину' }); }, c);
    ok(await strip() === '' && (await tvState()).hush === 1, 'subtitles during the ' + c + ' cover');
  }
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'cover', c: 'auto' }));
  ok(await strip() === '' && !(await tvState()).hush, 'the words of the prayer come back afterwards');
  for (const [q, what] of [['live=silence', 'silence'], ['live=song&svc=1&svcat=1', 'a service']]) {
    const x = await b.newPage(); await x.goto('file://' + WWW + '/index.html?nosplash=1&demo=1&' + q); await x.waitForTimeout(1500);
    if (what === 'a service') { await x.evaluate(() => window.__kioskRemote({ cmd: 'service' })); await x.waitForTimeout(800); await x.evaluate(() => window.__kioskRemote({ cmd: 'svitem', id: 'sv1' })); await x.waitForTimeout(800); }
    const got = await x.evaluate(() => { window.__kioskRemote({ cmd: 'sub', t: 'тихі слова' }); return [document.getElementById('sub').hidden, JSON.parse(window.__kioskState()).hush]; });
    ok(got[0] && got[1] === 1, 'subtitles during ' + (what === 'silence' ? 'silence' : 'the prayer of a service') + ': ' + JSON.stringify(got));
    await x.close();
  }
  await ph.locator('.vx-mic').tap();
  await card2.getByText('Слухаю проповідь').waitFor();
  // the singing: the song's next verse comes when the end of this one is heard
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'song', no: '5' }));
  await ph.waitForTimeout(3000);
  await hear('дорогі друзі заспіваємо');
  await ph.waitForTimeout(6000);
  await hear('ранкове світло ласка нова щодня');
  await until('song 5 verse 1', 'the singing turned the verse');
  // spoken phrases while listening: a whole phrase moves the screen, the same words inside talk do not
  const say = async (t, want) => { await ph.waitForTimeout(700); await hear(t); await until(want, '«' + t + '»'); };
  await say('ще раз', 'song 5 verse 0');
  await say('наступний куплет', 'song 5 verse 1');
  await card2.getByText('Повернути').click();
  await until('song 5 verse 0', 'undo of a phrase');
  await hear('брати наступний куплет ми заспіваємо стоячи');
  await ph.waitForTimeout(1500);
  ok((await tvState()).song.i === 0, 'words inside talk moved the screen');
  await say('відкрий пісню 7', 'song 7 verse 0');
  await say('наступна пісня', 'song 8 verse 0');
  // songs switched off: singing does not turn, a phrase still does; the choice is kept on the phone
  await card2.getByRole('button', { name: 'Пісні: так' }).click();
  await ph.waitForTimeout(6000);
  await hear('ранкове світло ласка нова щодня');
  await ph.waitForTimeout(2000);
  ok((await tvState()).song.i === 0, 'turned with songs switched off');
  ok(/"songs":false/.test(await ph.evaluate(() => localStorage.getItem('voice.opts'))), 'the choice is not kept');
  await card2.getByRole('button', { name: 'Авто' }).click();
  await card2.getByRole('button', { name: 'Пісні: так' }).waitFor();
  // «Вірші одразу»: a passage named in the sermon goes up without a tap, and can be taken back
  await card2.getByRole('button', { name: 'Вірші одразу: ні' }).click();
  const before = where(await tvState());
  await say('як написано в євангелії від івана третій розділ шістнадцятий вірш', before);
  ok(before !== 'Івана 3:16', 'the mention check starts on the passage it names');
  await say('відкриймо євангелію від івана третій розділ шістнадцятий вірш', 'Івана 3:16');
  await card2.getByRole('button', { name: 'Вірші одразу: так' }).click();
  await card2.getByText('Повернути').click();
  await say('відкрий пісню 5', 'song 5 verse 0');
  // a passage the preacher comes back to goes up again
  await card2.getByRole('button', { name: 'Вірші одразу: ні' }).click();
  await say('від івана третій розділ шістнадцятий вірш', 'Івана 3:16');
  await say('до римлян восьмий розділ двадцять восьмий вірш', 'Римлян 8:28');
  await say('знову від івана третій розділ шістнадцятий вірш', 'Івана 3:16');
  await card2.getByRole('button', { name: 'Вірші одразу: так' }).click();
  // singing: a line written «х2» turns the slide only after the second time, and going back is followed
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'song', no: 11 }));
  await until('song 11 verse 0', 'the repeated song');
  await ph.waitForTimeout(6000);
  await hear('веселий струмок біжить у долину');
  ok(where(await tvState()) === 'song 11 verse 0', 'turned after the first time of a line sung twice');
  await ph.waitForTimeout(3500);
  await hear('веселий струмок біжить у долину');
  await until('song 11 verse 1', 'the second time turns');
  await ph.waitForTimeout(6000);
  await hear('високі гори стоять навколо села');
  await until('song 11 verse 2', 'the next verse');
  await ph.waitForTimeout(6000);
  await hear('веселий струмок біжить');
  await until('song 11 verse 0', 'the beginning sung again');
  // «вся пісня двічі»: after the last slide the first one comes back, once
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'song', no: 12 }));
  await until('song 12 verse 0', 'the song sung twice');
  await ph.waitForTimeout(6000);
  await hear('чиста криниця чекає мандрівника');
  await until('song 12 verse 1', 'its second slide');
  await ph.waitForTimeout(6000);
  await hear('золоте колосся гнеться до землі');
  await until('song 12 verse 0', 'from the beginning again');
  // somebody begins to sing with no song on the screen: the song is offered, one touch opens it
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'hall' }));
  await ph.waitForTimeout(3000);
  await say('сьогодні ми поговоримо про інше', 'hall auto');
  ok(await card2.getByText('Відкрити пісню?').count() === 0, 'talk offers a song');
  await hear('тиха ріка несе мене додому де чекає мир');
  await card2.getByText('Схоже, співають. Відкрити пісню?').waitFor();
  ok(where(await tvState()) === 'hall auto', 'a sung line opened a song by itself');
  await card2.getByRole('button', { name: '№ 9 · Пісня 9' }).click();
  await until('song 9 verse 0', 'the offered song');
  // «Пісню одразу»: one clear match goes up by itself
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'hall' }));
  await card2.getByRole('button', { name: 'Пісню одразу: ні' }).click();
  await ph.waitForTimeout(3000);
  await say('тиха ріка несе мене додому де чекає мир', 'song 9 verse 0');
  await card2.getByRole('button', { name: 'Пісню одразу: так' }).click();
  // a verse quoted without its reference is offered, never put up by itself
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'hall' }));
  await ph.waitForTimeout(3000);
  await card2.getByRole('button', { name: 'Вірші одразу: ні' }).click();
  await hear('садівник посадив молоду яблуню біля старого колодязя');
  await card2.getByText('Схоже на цитату: Матвія 7:9').waitFor();
  await ph.waitForTimeout(1500);
  ok(where(await tvState()) === 'hall auto', 'a quote went up by itself');
  await card2.getByRole('button', { name: 'Вірші одразу: так' }).click();
  // folded, the card keeps its buttons and hides the settings
  await card2.getByRole('button', { name: 'Згорнути' }).click();
  ok(!(await card2.getByRole('button', { name: 'Авто' }).isVisible()) && await card2.getByRole('button', { name: 'Зупинити' }).isVisible(), 'folded card');
  if (SH) await ph.screenshot({ path: SH + '/voice-folded.png' });
  await card2.getByRole('button', { name: 'Налаштування' }).click();
  await card2.getByRole('button', { name: 'Авто' }).waitFor();
  await say('відкрий пісню 5', 'song 5 verse 0');
  // captions in the app: nothing without the key from Church UA, then only while the server takes words
  const ops = () => cap.got.map(m => m.op), texts = () => cap.got.filter(m => m.op === 'text').map(m => m.text);
  ok(await card2.getByText('Субтитри в застосунку').count() === 0, 'the app choice shows without a caption key');
  await ph.evaluate(() => { window.__remote.captions = 'key1'; });
  await hear('перед увімкненням прочитаємо марка 1 1'); // a passage redraws the card
  await card2.getByText('Субтитри в застосунку').waitFor();
  ok(cap.got.length === 0, 'something was sent before the app was chosen');
  await card2.getByRole('button', { name: 'Так', exact: true }).click();
  await ph.waitForTimeout(500);
  await hear('дорогі друзі сьогодні про надію');
  await ph.waitForTimeout(2600);
  ok(ops()[0] === 'start' && cap.got[0].c === 'key1' && /про надію/.test(texts().join('|')) && !/перед увімкненням/.test(texts().join('|')), 'captions start: ' + JSON.stringify(cap.got));
  // one tap pauses; words said meanwhile are never sent
  await card2.getByRole('button', { name: 'Пауза', exact: true }).click();
  await hear('це не для застосунку');
  await ph.waitForTimeout(2600);
  await card2.getByRole('button', { name: 'Продовжити', exact: true }).click();
  await hear('а це вже знову');
  await ph.waitForTimeout(2600);
  ok(ops().includes('pause') && ops().includes('resume') && !/не для застосунку/.test(texts().join('|')) && /знову/.test(texts().join('|')), 'pause: ' + JSON.stringify(cap.got));
  // the server stops taking words (a song, a prayer): the phone only asks, then goes on
  cap.reply = { sent: false, reason: 'item', retry_s: 2 };
  await hear('останнє перед піснею');
  await ph.waitForTimeout(2600);
  const n = texts().length;
  await hear('слова під час пісні');
  await ph.waitForTimeout(2600);
  cap.reply = { open: true };
  await ph.waitForTimeout(4500);
  await hear('проповідь триває далі');
  await ph.waitForTimeout(2600);
  ok(ops().includes('check') && !/під час пісні/.test(texts().join('|')) && texts().length === n + 1 && /триває далі/.test(texts()[n]), 'waiting for the item: ' + JSON.stringify(cap.got.slice(-6)));
  cap.reply = {};
  // the server asks to start again, once; a late «stale» answer changes nothing
  const starts = () => ops().filter(o => o === 'start').length, checks = () => ops().filter(o => o === 'check').length, s0 = starts(), c0 = checks();
  cap.reply = { sent: false, reason: 'restart' };
  await hear('перед новим початком');
  for (let i = 0; i < 40 && starts() === s0; i++) await ph.waitForTimeout(100);
  cap.reply = { sent: false, reason: 'stale' };
  await hear('запізніла відповідь');
  await ph.waitForTimeout(2600);
  cap.reply = {};
  await hear('і знову все гаразд');
  await ph.waitForTimeout(2600);
  ok(starts() === s0 + 1 && checks() === c0 && /знову все гаразд/.test(texts().join('|')), 'restart and stale: ' + JSON.stringify(cap.got.slice(-6)));
  await card2.getByRole('button', { name: 'Ні', exact: true }).last().click();
  await ph.waitForTimeout(500);
  ok(ops()[ops().length - 1] === 'stop', 'no stop: ' + ops().join(','));
  await ph.evaluate(() => { window.__remote.captions = ''; });
  // the sermon as text: what was said, the passages named, nothing from a prayer
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'cover', c: 'prayer' }));
  await ph.waitForTimeout(2600);
  await hear('молимось за сестру олену');
  await tv.evaluate(() => window.__kioskRemote({ cmd: 'cover', c: 'auto' }));
  await ph.waitForTimeout(2600);
  // Church UA leads and does not say what is on: the screen only says «hush», and nothing is written down
  await ph.evaluate(() => { const st = window.__remote.state; window.__remote.state = () => Object.assign({}, st(), { hush: 1, cover: 'auto' }); window.__unhush = () => { window.__remote.state = st; }; });
  await hear('молимось за петра');
  await ph.evaluate(() => window.__unhush());
  await hear('амінь');
  await hear('прочитаємо римлянам 8 28 разом');
  await card2.getByRole('button', { name: 'Римлян 8:28', exact: true }).click();
  await card2.getByText('Зупинити').click();
  await card2.getByText('Текст проповіді ·', { exact: false }).waitFor();
  await ph.evaluate(() => window.__voice.sermon('і на цьому закінчимо'));
  await snap('voice-transcript');
  await card2.getByText('Скопіювати').click();
  await card2.getByText('Скопійовано').waitFor();
  const copied = await ph.evaluate(() => navigator.clipboard.readText());
  ok(/Місця з Біблії:\n(.*\n)*• Римлян 8:28 \(було на екрані\)/.test(copied) && /дорогі друзі/.test(copied) && /на цьому закінчимо/.test(copied), 'the transcript: ' + copied);
  ok(!/петра/.test(copied), 'words said while the screen says hush are written down');
  ok(!/олену/.test(copied) && !/олену/.test(await ph.evaluate(() => JSON.stringify(localStorage))), 'a prayer is written down');
  const [file] = await Promise.all([ph.waitForEvent('download'), card2.getByText('Зберегти файл').click()]);
  ok(/^propovid-\d{4}-\d\d-\d\d\.txt$/.test(file.suggestedFilename()) && /Римлян 8:28/.test(fs.readFileSync(await file.path(), 'utf8')), 'the saved file');
  // it is still there after the page is opened again, and goes only when deleted
  await ph.reload();
  await ph.locator('.vx-mic').waitFor();
  await ph.locator('.vx-mic').tap();
  await card2.getByText('Текст проповіді', { exact: true }).click();
  await card2.getByText('Видалити').click();
  await card2.getByText('Так, видалити').click();
  ok(await ph.evaluate(() => localStorage.getItem('voice.sermons')) === '[]', 'the transcript is not deleted');
  await b.close(); srv.close();
  if (fail.length) { console.log('FAIL\n' + fail.join('\n')); process.exit(1); }
  console.log('voice undo check: ok');
})();
