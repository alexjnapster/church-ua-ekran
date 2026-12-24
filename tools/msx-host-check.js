// MSX as a host: a small stand-in for Media Station X that runs the real /ekran page as a video plugin, with the real
// TVX plugin library (npm tvx-plugin), a content history, item focus moved by layout, «Назад», menu options and triggers
// as the MSX documentation describes them. The remote has only arrows, OK and «Назад», like a new Samsung's.
// It is a stand-in: the final word belongs to a real TV. Run: node tools/msx-host-check.js [assets/www] [tvx-plugin.js]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const WWW = path.resolve(process.argv[2] || 'assets/www'), LIB = process.argv[3] || path.join(__dirname, 'vendor-test/tvx-plugin-module.min.js');
const SHOTS = process.env.SHOTS || '';
if (!fs.existsSync(LIB)) { console.log('msx-host-check: skipped, no tvx-plugin library (npm pack tvx-plugin)'); process.exit(0); }
const HOST = `<!doctype html><body style="margin:0;background:#000"><iframe id=f style="position:fixed;left:0;top:0;width:100vw;height:100vh;border:0"></iframe><script>
var Q=new URLSearchParams(location.search), VER=Q.get('ver')||'0.1.165', NOTRAP=Q.get('notrap')==='1', TYPE=null;
var W={stack:[],focus:null,fg:true,acts:[],panel:null,out:null};
var f=document.getElementById('f');
function send(o){o.type=TYPE;o.sender='app';o.target='plugin';f.contentWindow.postMessage(o,'*');}
function msg(m){send({data:{message:m}});}
function top_(){return W.stack[W.stack.length-1];}
function sel(it){W.focus=it;if(it&&it.selection&&it.selection.action)act(it.selection.action);}
function show(){var c=top_();W.fg=!c;if(!c){W.focus=null;if(PROPS['trigger:active'])act(PROPS['trigger:active']);return;}
  var its=c.pages[0].items,i=its.filter(function(x){return x.focus})[0]||its[0]; if(NOTRAP&&i.id==='trap'){W.focus=i;return;} sel(i);}
var PROPS=${JSON.stringify({ 'trigger:active': 'player:commit:message:ACTIVE', 'control:action': 'player:commit:message:OK' })};
function act(a,data){W.acts.push(a);if(W.acts.length>400)W.acts.shift();
  if(a[0]==='['){a.slice(1,-1).split('|').forEach(function(x){act(x)});return;}
  var m;if(m=/^player:commit:message:(.*)$/.exec(a))return msg(m[1]);
  if(a==='player:commit:info')return send({data:{info:{application:{version:VER}},data:data}});
  if(a==='content:data'){setTimeout(function(){W.stack.push(JSON.parse(JSON.stringify(data)));show();},30);return;}
  if(m=/^focus:(\\w+)$/.exec(a)){var c=top_();if(c){var i=c.pages[0].items.filter(function(x){return x.id===m[1]})[0];if(i&&i!==W.focus)sel(i);}return;}
  if(a==='back'){if(W.panel){W.panel=null;return;}W.stack.pop();show();return;}
  if(a==='exit'){if(Q.get('noexit')!=='1'){W.out='exit';f.src='about:blank';}return;}
  if(a==='player:eject'){W.out=W.out||'eject';f.src='about:blank';return;}
}
window.press=function(k){
  if(k==='back')return act('back');
  if(W.fg){if(k==='ok')act(PROPS['control:action']);return;}
  if(k==='ok')return act(W.focus.action);
  if(k==='menu'){W.panel=top_().options||null;return;}
  if(/^[0-9]$|^(red|green|yellow)$/.test(k)){var ki=top_().pages[0].items.filter(function(x){return x.key===k})[0];if(ki)act(ki.action);return;}
  var p=W.focus.layout.split(',').map(Number),d={left:[-1,0],right:[1,0],up:[0,-1],down:[0,1]}[k],best=null,bd=1e9;
  top_().pages[0].items.forEach(function(it){var q=it.layout.split(',').map(Number),dx=q[0]-p[0],dy=q[1]-p[1];
    if(d[0]?(dy===0&&dx*d[0]>0):(dx===0&&dy*d[1]>0)){var n=Math.abs(dx+dy);if(n<bd){bd=n;best=it;}}});
  if(best)sel(best);
};
window.addEventListener('message',function(e){var d=e.data;if(!d||d.sender!=='plugin'||!d.action)return;TYPE=d.type;
  if(d.action==='plugin:init')return send({init:1,state:2});act(d.action,d.data);});
f.src='/ekran/index.html?msx=1&nosplash=1&demo=1&at='+encodeURIComponent('2026-12-24T10:00:00+02:00')+(Q.get('q')||'');
</script>`;
const shim = fs.readFileSync(LIB, 'utf8') + '\n;window.TVXPluginTools=tvx.PluginTools;window.TVXVideoPlugin=tvx.VideoPlugin;';
const T = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'); if (u.pathname === '/host') { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end(HOST); }
  const f = path.join(WWW, u.pathname.replace(/^\/ekran\//, '')); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.setHeader('content-type', T[path.extname(f)] || 'application/octet-stream'); r.end(fs.readFileSync(f));
});
srv.listen(0, async () => {
  const B = 'http://localhost:' + srv.address().port, fail = [], b = await chromium.launch();
  const open = async (qs, q) => {
    const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: 'Europe/Kyiv' })).newPage();
    p.on('pageerror', e => fail.push('page error: ' + e.message));
    await p.route('**/*', r => { const u = r.request().url(); return u.includes('tvx-plugin.min.js') ? r.fulfill({ contentType: 'text/javascript', body: shim }) : u.startsWith(B) ? r.continue() : r.abort(); });
    await p.goto(B + '/host?' + (qs || '') + '&q=' + encodeURIComponent(q || '')); await p.waitForTimeout(4000);
    const fr = () => p.frames().find(f => /ekran/.test(f.url()));
    return { p, ui: () => fr().evaluate(() => Object.assign(window.__kioskUi(), { cover: window.__kioskState ? JSON.parse(window.__kioskState()).cover : null, foot: document.querySelector('#foot').innerText, toast: !document.querySelector('#toast').hidden })),
      fr, press: async (k, w) => { await p.evaluate(k => window.press(k), k); await p.waitForTimeout(w === undefined ? 650 : w); }, host: () => p.evaluate(() => ({ depth: W.stack.length, focus: W.focus && W.focus.id, fg: W.fg, out: W.out, panel: !!W.panel })) };
  };
  const ok = (c, m) => { if (!c) fail.push(m); }; setTimeout(() => { console.log('msx-host-check: too long', fail); process.exit(1); }, 330000).unref();
  const run = async (label, qs) => {
    let t = await open(qs), h = await t.host();
    ok(h.depth === 2 && h.focus === 'ok', label + 'the key page is not up at the start: ' + JSON.stringify(h));
    // every page of the menu: in with arrows and OK, out with «Назад» alone
    const n = 9, seen = [];
    for (let i = 0; i < n; i++) {
      await t.press('ok'); ok((await t.ui()).menu, label + 'OK does not open the menu (round ' + i + ')');
      if (i === 0) { await t.press('back'); ok(!(await t.ui()).menu, label + '«Назад» does not close the menu'); await t.press('ok'); }
      for (let k = 0; k < i; k++) await t.press('down', 140);
      await t.press('ok', 900); let u = await t.ui(); seen.push(u.screen); ok(!u.menu, label + 'the menu stays open on ' + u.screen);
      if (u.screen !== 'hall') { const back = await t.fr().evaluate(() => !!document.querySelector('#foot .key.kb')); ok(back, label + 'no «Назад» sign on ' + u.screen); }
      if (SHOTS && !label) await t.p.screenshot({ path: SHOTS + '/msx-' + i + '-' + u.screen + '.png' });
      const cor = await t.fr().evaluate(() => { const r = [...document.querySelectorAll('#foot .hint > *, #foot .hint')].map(e => e.getBoundingClientRect()).filter(r => r.width); return Math.max(0, ...r.map(r => r.right)); }); ok(cor <= 1715, label + 'the hints on ' + u.screen + ' reach MSX\'s own corner label: ' + cor);
      for (let k = 0; k < 4 && u.screen !== 'hall'; k++) { await t.press('back', 800); u = await t.ui(); }
      ok(u.screen === 'hall', label + '«Назад» does not lead back to the hall from ' + seen[i]);
    }
    ok(new Set(seen).size >= 8, label + 'arrows did not reach every menu item: ' + seen);
    // a song: list -> song -> verse -> covers -> cover -> back to the song -> list -> hall
    await t.press('ok'); await t.press('down', 140); await t.press('down', 140); await t.press('ok', 900); await t.press('ok', 1200);
    let u = await t.ui(); ok(u.screen === 'song', label + 'the song did not open: ' + u.screen);
    const words = () => t.fr().evaluate(() => { const s = [...document.querySelectorAll('#main .slide.on')].pop() || document.querySelector('#main'); return s.innerText; }); const w0 = await words();
    await t.press('right', 900); ok(await words() !== w0, label + '▶ does not turn the verse'); await t.press('left', 900); ok(await words() === w0, label + '◀ does not turn back');
    await t.press('down'); ok((await t.ui()).dock, label + '▼ does not open the covers'); ok(await t.fr().evaluate(() => !!document.querySelector('.dock-h .key')), label + 'the covers do not say how to close');
    await t.press('back'); u = await t.ui(); ok(!u.dock && u.screen === 'song', label + '«Назад» does not close the covers');
    await t.press('down'); await t.press('right', 200); await t.press('right', 200); await t.press('ok', 1200); u = await t.ui(); ok(u.screen === 'hall', label + 'a cover over the song did not open');
    await t.press('back', 1200); u = await t.ui(); ok(u.screen === 'song' && await words() === w0, label + '«Назад» on a cover does not return to the verse');
    await t.press('back', 900); u = await t.ui(); ok(u.screen === 'songs', label + '«Назад» from a song does not open the list'); await t.press('back', 900); u = await t.ui(); ok(u.screen === 'hall', label + '«Назад» from the list does not lead to the hall');
    // the Bible: book -> chapter -> verse on the wall, ▶ next verse, ◀ back, then «Назад» out; nothing else than the four arrows, OK and «Назад»
    t.fr().evaluate(() => 0); await t.press('ok'); for (let k = 0; k < 9; k++) { if (await t.fr().evaluate(() => /Біблія/.test((document.querySelector('.menu .f.focus') || {}).innerText || ''))) break; await t.press('down', 160); }
    await t.press('ok', 900); ok((await t.ui()).screen === 'bible', label + 'the Bible did not open'); const eb = () => t.fr().evaluate(() => (document.querySelector('.bp .h2') || {}).innerText || '');
    ok(await eb() === 'Книга', label + 'the Bible does not start with the books'); await t.press('ok', 700); ok(await eb() === 'Розділ', label + 'OK on a book: ' + await eb()); await t.press('ok', 900); ok(await eb() === 'Вірш', label + 'OK on a chapter: ' + await eb());
    await t.press('back', 700); ok(await eb() === 'Розділ', label + '«Назад» from the verses: ' + await eb()); await t.press('ok', 900); await t.press('ok', 1300);
    u = await t.ui(); const v0 = await words(); ok(u.screen === 'hall' && u.cover === 'word', label + 'the verse is not on the wall: ' + JSON.stringify(u)); if (SHOTS && !label) await t.p.screenshot({ path: SHOTS + '/msx-verse.png' });
    await t.press('right', 1300); const v1 = await words(); ok(v1 !== v0, label + '▶ does not go to the next verse'); await t.press('left', 1300); ok(await words() === v0, label + '◀ does not go back a verse');
    await t.press('back', 1200); u = await t.ui(); ok(u.screen !== 'hall' || u.cover !== 'word', label + '«Назад» does not take the verse off'); for (let k = 0; k < 4 && u.screen !== 'hall'; k++) { await t.press('back', 700); u = await t.ui(); } ok(u.screen === 'hall', label + 'no way from the verse to the hall');
    // the number pad without digits on the remote
    await t.press('up'); await t.press('ok'); ok((await t.ui()).quick, label + 'the number pad does not open with ▲ and OK'); await t.press('back'); ok(!(await t.ui()).quick, label + '«Назад» does not close the number pad');
    // «Назад» fast, many times, never leaves the keys dead, and one press on the main screen does not leave
    await t.press('ok'); await t.press('down', 140); await t.press('down', 140); await t.press('ok', 900); await t.press('ok', 1000);
    await t.press('back', 170); await t.press('back', 170); await t.p.waitForTimeout(900); u = await t.ui(); h = await t.host(); ok(u.screen === 'hall' && !h.out, label + 'two quick «Назад» from a song: ' + JSON.stringify([u.screen, h]));
    await t.press('back', 5000); ok(!(await t.host()).out, label + 'one «Назад» on the main screen left MSX'); await t.press('ok'); ok((await t.ui()).menu, label + 'the keys are dead after «Назад» on the main screen'); await t.press('back');
    await t.press('back'); ok((await t.ui()).toast, label + 'the main screen does not say that «Назад» once more leaves'); await t.press('back', 2600); ok((await t.host()).out, label + '«Назад» twice does not leave');
    await t.p.close();
  };
  await run('', '');
  // fast presses: ten ▼ in a second and a half on a long list must all count
  let t = await open('', '&screen=bible'); const at = () => t.fr().evaluate(() => { const l = [...document.querySelectorAll('#main .f')]; return l.indexOf(document.querySelector('#main .f.focus')); });
  const a0 = await at(); for (let i = 0; i < 4; i++) await t.press('right', 90); await t.p.waitForTimeout(600); const a1 = await at(); ok(a1 - a0 === 4, 'four fast ▶ moved ' + (a1 - a0) + ' steps');
  for (let i = 0; i < 6; i++) await t.press('down', 90); await t.p.waitForTimeout(600); const a2 = await at(); ok(a2 - a1 === 30, 'six fast ▼ moved ' + (a2 - a1) / 5 + ' rows');
  await t.press('left', 90); await t.press('up', 500); const a3 = await at(); ok(a2 - a3 === 6, 'turning quickly from ◀ to ▲ went wrong: ' + (a2 - a3));
  // the remote's menu key: MSX's own panel in Ukrainian leads to our menu; coloured and digit keys still work
  await t.press('back', 900); await t.press('menu'); ok((await t.host()).panel, 'the menu key offers nothing'); await t.p.evaluate(() => W.panel && act(W.panel.pages[0].items[0].action)); await t.p.waitForTimeout(600); ok((await t.ui()).menu, 'the menu key does not open our menu');
  await t.press('yellow'); ok(!(await t.ui()).menu, 'yellow does not close the menu'); await t.press('2'); ok((await t.ui()).quick, 'a digit does not open the number pad'); await t.press('back');
  await t.p.close();
  // MSX that does not report the trap when it comes back: «Назад» must still get through; MSX without its own exit
  t = await open('notrap=1&noexit=1', '&screen=songs'); await t.press('back', 900); await t.press('back', 1500); let u = await t.ui(), h = await t.host();
  ok(u.screen === 'hall' && h.depth >= 1 && !h.out, 'a silent trap loses «Назад»: ' + JSON.stringify([u, h])); await t.press('ok'); ok((await t.ui()).menu, 'a silent trap leaves the keys dead'); await t.p.close();
  // MSX of 2015-2016: no key page, and no promise of a «Назад» it cannot keep
  t = await open('ver=0.1.134', '&screen=week'); h = await t.host(); ok(h.depth === 0, 'an old MSX got the key page'); ok(!(await t.fr().evaluate(() => !!document.querySelector('#foot .kb'))), 'an old MSX promises «Назад»');
  await b.close(); srv.close();
  if (fail.length) { console.log('msx-host-check:\n  ' + fail.join('\n  ')); process.exit(1); } console.log('msx-host-check: OK (arrows, OK and «Назад» only)');
});
