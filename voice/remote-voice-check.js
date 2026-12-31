// The microphone button on the phone remote, in a browser with a stand-in TV: node voice/remote-voice-check.js
// Needs voice/model/ (see README.md) and playwright.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const sent = [];
const state = { church: 'Церква', role: 'hall', time: '10:00', title: 'Зал', covers: [], cover: 'auto', screen: 'hall', trid: 'UBIO', trs: [['UBIO', 'Огієнко'], ['HOM', 'Хоменко']] };
const list = { id: 'b', title: 'Збірник', songs: [['s1', 25, 'Знов схиляюсь і молюсь'], ['s2', 58, 'Боже, я молю за Україну']] };
const server = http.createServer((q, res) => {
  const url = q.url.split('?')[0];
  if (url.startsWith('/api/')) {
    let body = '';
    q.on('data', d => body += d);
    q.on('end', () => {
      const c = body ? JSON.parse(body) : null;
      if (c) sent.push(c);
      const extra = c && c.cmd === 'lists' ? { lists: [['b', 'Збірник']] } : c && c.cmd === 'list' ? { list } : {};
      res.writeHead(url === '/api/shot' ? 404 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ...state, ...extra }));
    });
    return;
  }
  const f = url.startsWith('/voice/') ? path.join(root, url) : url === '/voice/../books.js' ? null : path.join(root, 'assets/www', url === '/' ? 'remote.html' : url);
  if (!f || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.wasm': 'application/wasm' }[path.extname(f)];
  res.writeHead(200, { 'content-type': type || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
server.listen(0, async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['microphone'] });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { window.VOICE_MODEL = '/voice/model/'; });
  await page.goto(`http://localhost:${server.address().port}/?k=123456`);
  await page.locator('.vx-mic').waitFor();
  const card = page.locator('.vx-card');
  await page.locator('.vx-mic').click(); // first press loads the model
  await card.getByText('Готово').waitFor({ timeout: 60000 });
  const say = async (text, expect) => {
    sent.length = 0;
    await page.evaluate(t => window.__voice.heard(t), text);
    await card.locator('b', { hasText: expect }).waitFor();
  };
  const show = async () => { await card.locator('button.pri').click(); await page.waitForTimeout(300); return sent.filter(c => !/^lists?$/.test(c.cmd)); };
  await say('Івана 3.16.', 'Івана 3:16');
  assert.deepStrictEqual(sent.filter(c => c.cmd === 'scripture'), [], 'nothing reaches the screen before the tap');
  assert.deepStrictEqual(await show(), [{ cmd: 'scripture', ref: 'Івана 3:16' }]);
  const undo = async () => { sent.length = 0; await card.getByText('Повернути').click(); await page.waitForTimeout(300); return sent; };
  assert.deepStrictEqual(await undo(), [{ cmd: 'hall' }]);
  await say('Переклад Хоменка', 'Переклад: Хоменко');
  assert.deepStrictEqual(await show(), [{ cmd: 'tr', id: 'HOM' }]);
  assert.deepStrictEqual(await undo(), [{ cmd: 'tr', id: 'UBIO' }]);
  await say('Псалом 22', 'Псалми 22');
  sent.length = 0; await card.getByText('Псалми 23 (інша нумерація)').click(); await page.waitForTimeout(300);
  assert.deepStrictEqual(sent, [{ cmd: 'scripture', ref: 'Псалми 23' }]);
  await say('Боже, я молю за Україну!', '№ 58');
  if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
  assert.deepStrictEqual(await show(), [{ cmd: 'song', id: 's2' }]);
  await say('Пісня номер 25.', '№ 25');
  await say('Наступний вірш.', 'Далі');
  assert.deepStrictEqual(await show(), [{ cmd: 'next' }]);
  // hold and release with the fake microphone: the whole capture path runs, and nothing is sent by itself
  sent.length = 0;
  const box = await page.locator('.vx-mic').boundingBox();
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  assert.ok(await page.locator('.vx-mic.on').count(), 'listening while held');
  await page.mouse.up();
  await page.waitForTimeout(1500);
  assert.strictEqual(await page.locator('.vx-mic.on').count(), 0, 'stops on release');
  assert.deepStrictEqual(sent.filter(c => !/^lists?$/.test(c.cmd)), []);
  // the microphone opens after the tap has ended (every iPhone does): listening must not stop 20 s later like a held command
  await page.evaluate(() => { const md = navigator.mediaDevices, g = md.getUserMedia.bind(md); md.getUserMedia = o => new Promise(z => setTimeout(z, 400)).then(() => g(o)); });
  await page.locator('.vx-mic').click();
  await card.getByText('Слухаю проповідь').waitFor();
  await page.waitForTimeout(22000);
  assert.ok(await page.locator('.vx-mic.on').count(), 'a tap stops listening after 20 s when the microphone opens late');
  await page.locator('.vx-mic').click();
  await page.evaluate(() => localStorage.removeItem('voice.sermons'));
  await card.getByText('Закрити').click().catch(() => {});
  // a tap keeps listening: passages named in talk are offered, nothing is sent until one is touched
  sent.length = 0;
  await page.waitForTimeout(500);
  await page.locator('.vx-mic').click();
  await card.getByText('Слухаю проповідь').waitFor();
  assert.ok(await page.locator('.vx-mic.on').count(), 'listening after a tap');
  await page.evaluate(() => window.__voice.sermon('як написано в Євангелії від Івана в третьому розділі в шістнадцятому вірші'));
  await page.evaluate(() => window.__voice.sermon('апостол Павло пише у Римлян восьмий розділ'));
  await page.evaluate(() => window.__voice.sermon('двадцять восьмий вірш каже нам'));
  assert.deepStrictEqual(await card.locator('.vx-list button').allTextContents(), ['Римлян 8:28', 'Івана 3:16']);
  await page.waitForTimeout(1500);
  assert.deepStrictEqual(sent.filter(c => !/^lists?$/.test(c.cmd)), []);
  if (process.argv[3]) await page.screenshot({ path: process.argv[3] });
  await card.getByText('Івана 3:16', { exact: true }).click();
  await page.waitForTimeout(300);
  assert.deepStrictEqual(sent.filter(c => c.cmd === 'scripture'), [{ cmd: 'scripture', ref: 'Івана 3:16' }]);
  assert.ok(await page.locator('.vx-mic.on').count(), 'still listening after showing a verse');
  await card.getByText('Повернути').click();
  await card.getByText('Мова голосу: українська').click();
  await card.getByText('Мова голосу: русский').waitFor();
  await card.getByText('Зупинити').click();
  assert.strictEqual(await page.locator('.vx-mic.on').count(), 0, 'stops');
  // «Слухати» on the TV: nothing until the screen says it knows about listening phones
  const mics = () => sent.filter(c => c.cmd === 'mic'), soon = async (f, what) => { for (let i = 0; i < 100; i++) { if (await f()) return; await page.waitForTimeout(100); } assert.fail(what); };
  assert.deepStrictEqual(mics(), [], 'an older screen is told nothing');
  const on = () => page.locator('.vx-mic.on').count(), last = () => mics().slice(-1)[0] || {};
  state.mics = 1;
  await soon(() => mics().length, 'the phone does not say it is there');
  assert.ok(last().p && last().on === 0 && last().wait === 0);
  const me = last().p, ask = (n, v, to) => { state.mic = { ask: n, on: v, to: to || '' }; };
  ask(1, 1);
  await soon(async () => await on() && last().on === 1, 'the TV asks and the phone does not listen');
  ask(2, 0, me);
  await soon(async () => !await on() && last().on === 0, 'the TV asks to stop');
  ask(3, 1, 'another');
  await page.waitForTimeout(2500);
  assert.strictEqual(await on(), 0, 'a press meant for another phone');
  // a browser that wants a tap first (iPhone Safari): a large prompt, one button
  await page.evaluate(() => { const C = window.AudioContext; window.__block = true; window.AudioContext = class extends C { get state() { return window.__block ? 'suspended' : super.state; } }; });
  ask(4, 1);
  await card.getByText('Телевізор просить слухати').waitFor();
  await soon(() => last().wait === 1 && last().on === 0, 'the TV is not told that a tap is needed');
  await page.evaluate(() => { window.__block = false; });
  await card.getByRole('button', { name: 'Слухати', exact: true }).click();
  await soon(async () => await on() && last().on === 1 && last().wait === 0, 'the tap does not start listening');
  // stopped on the phone: the same press never starts it again
  await page.locator('.vx-mic').click();
  await page.waitForTimeout(2500);
  assert.strictEqual(await on(), 0, 'starts again by itself');
  assert.strictEqual(last().on, 0);
  assert.deepStrictEqual(errors, []);
  console.log('remote voice check: ok');
  await browser.close();
  server.close();
});
