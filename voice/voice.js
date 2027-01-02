/* The microphone button on the phone remote: hold and speak a command, or tap to follow the sermon (every passage
   named is offered until the next tap). What was heard is only suggested; one tap puts it on the screen. Loaded by
   remote.html through window.__remote. */
(function () {
  'use strict';
  var R = window.__remote;
  if (!R || !navigator.mediaDevices || !window.Worker || !window.DecompressionStream) return;
  var BASE = (document.currentScript && document.currentScript.src || 'voice/voice.js').replace(/[^/]*$/, '');
  // The 37 MB model lives on GitHub Pages (.github/workflows/voice-model.yml), not in Church UA; the check points it at a local copy.
  var MODEL = window.VOICE_MODEL || 'https://alexjnapster.github.io/church-ua-ekran/model/';
  var CACHE = 'voice-model-1'; // a kept file whose size is no longer in SIZES is fetched again
  var SIZES = { 'tinyasr.wasm': 1087561, 'tinyasr-relaxed.wasm': 1082719, 'model.bin': 33400935, 'vad.bin': 1936861 };
  var worker = null, ready = false, loading = null, rec = null, songs = null, ids = 0, sermon = null;

  var css = document.createElement('style');
  css.textContent = '.vx-mic{position:fixed;z-index:9;right:max(16px,calc(50% - 262px));bottom:calc(18px + env(safe-area-inset-bottom));width:66px;height:66px;border-radius:50%;' +
    'background:#1c2340;border:1px solid rgba(255,255,255,.18);box-shadow:0 10px 30px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;' +
    'touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}' +
    '.vx-mic svg{width:28px;height:28px}.vx-mic.on{background:#c0392b;border-color:#ff8a7a}body.docked .vx-mic{bottom:calc(100px + env(safe-area-inset-bottom))}' +
    '.vx-card{position:fixed;z-index:9;left:14px;right:14px;max-width:532px;margin:0 auto;bottom:calc(96px + env(safe-area-inset-bottom));max-height:68vh;overflow-y:auto;padding:14px;border-radius:20px;' +
    'background:#141a30;border:1px solid rgba(255,255,255,.14);box-shadow:0 14px 40px rgba(0,0,0,.6)}body.docked .vx-card{bottom:calc(178px + env(safe-area-inset-bottom))}' +
    '.vx-card small{display:block;color:rgba(245,241,232,.6);font-size:13px}.vx-card b{display:block;font-size:21px;margin-top:2px}' +
    '.vx-card div{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}.vx-card button{flex:1;min-height:48px;padding:8px 14px;border-radius:14px;background:rgba(255,255,255,.09)}' +
    '.vx-card div.vx-list{display:block}.vx-list button{display:block;width:100%;margin-top:8px;text-align:left;font-size:19px;font-weight:700}' +
    '.vx-card button.vx-lang{display:block;width:100%;min-height:36px;margin-top:8px;background:none;font-size:13px;opacity:.7}' +
    '.vx-card b.vx-sub{margin-top:10px;min-height:96px;font-size:22px;line-height:1.35;font-weight:600}' +
    '.vx-card button.pri{background:#e8c27a;color:#2a1d05;font-weight:800}.wrap{padding-bottom:110px}body.picking .vx-mic,body.picking .vx-card{display:none}';
  document.head.appendChild(css);
  var mic = document.createElement('button');
  mic.className = 'vx-mic';
  mic.setAttribute('aria-label', 'Голос: утримуйте й кажіть, торкніться, щоб слухати проповідь');
  mic.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  var card = document.createElement('div');
  card.className = 'vx-card';
  card.hidden = true;
  card.setAttribute('role', 'status');
  document.body.appendChild(card);
  document.body.appendChild(mic);

  function el(tag, text) { var e = document.createElement(tag); e.textContent = text; return e; }
  // The recogniser listens for one language at a time; the choice is kept on this phone.
  var LANGS = [['uk', 'українська'], ['ru', 'русский'], ['en', 'English']], lang = 0;
  try { LANGS.forEach(function (l, i) { if (localStorage.getItem('voice.lang') === l[0]) lang = i; }); } catch (e) { /* private window */ }
  function langButton() {
    var b = el('button', 'Мова голосу: ' + LANGS[lang][1]);
    b.className = 'vx-lang';
    b.onclick = function () {
      lang = (lang + 1) % LANGS.length;
      try { localStorage.setItem('voice.lang', LANGS[lang][0]); } catch (e) { /* private window */ }
      if (worker) worker.postMessage({ type: 'lang', lang: LANGS[lang][0] });
      b.textContent = 'Мова голосу: ' + LANGS[lang][1];
    };
    return b;
  }

  // ------------------------------------------------ the sermon as text, with the passages used. Kept on this phone only.
  var TKEY = 'voice.sermons', doc = null, tail = null, prayed = false, showing = false;
  function docs() { try { return JSON.parse(localStorage.getItem(TKEY)) || []; } catch (e) { return []; } }
  function keep(d, gone) {
    var all = docs().filter(function (x) { return x.at !== d.at; });
    if (!gone && d.lines.length) all.push(d);
    try { localStorage.setItem(TKEY, JSON.stringify(all.slice(-4))); } catch (e) { /* private window or full */ }
  }
  // What is said in prayer or silence is never written down. `hush`: the screen cannot be sure it is not a prayer (a service
  // led from Church UA); a hall darkened by hand says nothing about that.
  function praying() {
    var s = R.state() || {};
    if (!(s.cover === 'prayer' || (s.live && s.live.kind === 'silence') || (s.svc && s.svc.on && s.svc.kind === 'Молитва') || (s.hush && s.cover !== 'dark'))) return false;
    prayed = true;
    return true;
  }
  // «Івана 3» gives way to «Івана 3:16»; `shown`: it was put on the screen
  function used(d, label, shown) {
    var i, x;
    for (i = 0; i < d.refs.length; i++) {
      x = d.refs[i];
      if (x.ref === label || x.ref.indexOf(label + ':') === 0) { x.shown = x.shown || shown; return; }
      if (label.indexOf(x.ref + ':') === 0) { x.ref = label; x.shown = x.shown || shown; return; }
    }
    d.refs.push({ ref: label, shown: !!shown });
  }
  function pick(d, label) { used(d, label, true); keep(d); }
  // a finished phrase joins the text
  function jot(d, text, found) {
    praying();
    var skip = prayed; // true also for a phrase that began in prayer
    prayed = false;
    if (skip || !text) return;
    d.lines.push(text);
    found.forEach(function (r) { used(d, r.label); });
    d.end = Date.now();
    keep(d);
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function day(d) { var t = new Date(d.at); return two(t.getDate()) + '.' + two(t.getMonth() + 1) + '.' + t.getFullYear() + ', ' + two(t.getHours()) + ':' + two(t.getMinutes()); }
  function written(d) {
    var paragraphs = [''];
    d.lines.forEach(function (l) {
      var i = paragraphs.length - 1;
      if (paragraphs[i].length > 500) paragraphs.push(l);
      else paragraphs[i] += (paragraphs[i] ? ' ' : '') + l;
    });
    var verses = d.refs.map(function (x) { return '• ' + x.ref + (x.shown ? ' (було на екрані)' : ''); }).join('\n');
    return 'Проповідь, ' + day(d) + '\n\nМісця з Біблії:\n' + (verses || 'не названо') + '\n\nТекст (записано з голосу, можливі помилки):\n\n' + paragraphs.join('\n\n') + '\n';
  }
  function transcript(note) {
    var d = docs().pop();
    if (!d) { card.hidden = true; return; }
    say(note || 'Текст проповіді · ' + day(d), 'Слів: ' + d.lines.join(' ').split(/\s+/).length + ' · місць з Біблії: ' + d.refs.length, [
      ['Скопіювати', function () {
        navigator.clipboard.writeText(written(d)).then(function () { transcript('Скопійовано'); }, function () { transcript('Не вдалося скопіювати. Збережіть файлом.'); });
      }, true, true],
      ['Зберегти файл', function () {
        var a = el('a', ''), t = new Date(d.at);
        a.href = URL.createObjectURL(new Blob(['\ufeff' + written(d)], { type: 'text/plain;charset=utf-8' }));
        a.download = 'propovid-' + t.getFullYear() + '-' + two(t.getMonth() + 1) + '-' + two(t.getDate()) + '.txt';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
      }, false, true],
      ['Видалити', function () {
        say('Видалити текст проповіді від ' + day(d) + '?', '', [['Так, видалити', function () { keep(d, true); tail = null; }]]);
      }, false, true]
    ], true);
    showing = true;
  }

  // buttons: [label, action, primary, keep the card open]
  function say(small, big, buttons, isText) {
    showing = false;
    card.textContent = '';
    card.hidden = false;
    card.appendChild(el('small', small));
    if (big) card.appendChild(el('b', big));
    var row = el('div', '');
    (buttons || []).concat([['Закрити', null]]).forEach(function (x) {
      var b = el('button', x[0]);
      if (x[2]) b.className = 'pri';
      b.onclick = function () { card.hidden = !x[3]; if (x[1]) x[1](); };
      row.appendChild(b);
    });
    card.appendChild(row);
    if (!isText && docs().length) {
      var text = el('button', 'Текст проповіді');
      text.className = 'vx-lang';
      text.onclick = function () { transcript(); };
      card.appendChild(text);
    }
    card.appendChild(langButton());
    // GPL-3.0-or-later (tinyasr): whoever gets the voice code is told where its source is.
    var src = el('a', 'Вихідний код (GPL-3.0)');
    src.href = 'https://github.com/alexjnapster/church-ua-ekran';
    src.target = '_blank';
    src.rel = 'noopener';
    src.style.cssText = 'display:block;margin-top:8px;font-size:12px;color:inherit;opacity:.5';
    card.appendChild(src);
  }

  function script(src) {
    return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  }
  // Downloaded once, then kept in the browser's cache. step(n) reports the bytes received.
  function bytes(name, step) {
    var url = MODEL + name;
    var store = window.caches ? caches.open(CACHE).catch(function () { return null; }) : Promise.resolve(null);
    return store.then(function (c) {
      return (c ? c.match(url) : Promise.resolve(null)).then(function (hit) {
        return (hit ? hit.arrayBuffer() : Promise.resolve(null)).then(function (b) {
          if (b && b.byteLength === SIZES[name]) { step(b.byteLength); return b; }
          return download();
        });
        function download() { return fetch(url, { cache: 'no-cache' }).then(function (r) {
          if (!r.ok) throw new Error(name + ' ' + r.status);
          var reader = r.body.getReader(), parts = [];
          return reader.read().then(function next(x) {
            if (!x.done) { parts.push(x.value); step(x.value.byteLength); return reader.read().then(next); }
            var blob = new Blob(parts);
            if (c && blob.size === SIZES[name]) c.put(url, new Response(blob)).catch(function () {});
            return blob.arrayBuffer();
          });
        }); }
      });
    });
  }
  function unzip(buf) {
    var b = new Uint8Array(buf, 0, 2);
    if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
    return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  // The speech model (37 MB) is fetched on the first press, not when the remote opens.
  function load() {
    if (loading) return loading;
    say('Голос', 'Завантажую мовну модель (37 МБ)…');
    loading = (window.BOOKS_UA ? Promise.resolve() : script(BASE + '../books.js'))
      .then(function () { return script(BASE + 'books-more.js'); })
      .then(function () { return script(BASE + 'match.js'); })
      .then(function () {
        var got = 0, shown = -1, total = 0, name;
        for (name in SIZES) total += SIZES[name];
        function step(n) {
          got += n;
          var pct = Math.min(100, Math.floor(got * 100 / total));
          if (pct !== shown) { shown = pct; say('Голос', 'Завантажую мовну модель (37 МБ)… ' + pct + '%'); }
        }
        function file(n) { return bytes(n, step); }
        return Promise.all([file('tinyasr.wasm'), file('tinyasr-relaxed.wasm'), file('model.bin').then(unzip), file('vad.bin').then(unzip)]);
      }).then(function (f) {
        return new Promise(function (ok, no) {
          worker = new Worker(BASE + 'asr-worker.js');
          worker.onmessage = function (ev) {
            var m = ev.data;
            if (m.type === 'ready') { ready = true; say('Голос', 'Готово. Утримуйте й кажіть команду або торкніться, щоб слухати проповідь.'); ok(); }
            else if (m.type === 'text') partial(m);
            else if (m.type === 'phrase') { if (m.id === commandId) heard(m.text); else follow(m.text); }
            else if (m.type === 'error') { say('Голос', 'Не вийшло: ' + m.text); no(new Error(m.text)); }
          };
          worker.postMessage({ type: 'init', plain: f[0], relaxed: f[1], model: f[2], vad: f[3] }, f);
          worker.postMessage({ type: 'lang', lang: LANGS[lang][0] });
        });
      }).catch(function (e) { loading = null; say('Голос', 'Не вдалося завантажити модель. Перевірте інтернет.'); throw e; });
    return loading;
  }

  // The screen's own songbooks, asked once: titles are matched on the phone, so a misheard word still finds the song.
  var asking = null;
  function loadSongs() {
    if (songs) return Promise.resolve(songs);
    if (asking) return asking;
    asking = askSongs().then(function (l) { asking = null; return l; }, function (e) { asking = null; throw e; });
    return asking;
  }
  function askSongs() {
    var all = [], seen = {};
    function add(list) { (list && list.songs || []).forEach(function (x) { if (!seen[x[0]]) { seen[x[0]] = 1; all.push({ id: x[0], n: x[1], title: x[2] }); } }); }
    return R.api('/api/cmd', { cmd: 'lists' }).then(function (s) {
      return (s.lists || []).reduce(function (chain, l) {
        return chain.then(function () { return R.api('/api/cmd', { cmd: 'list', b: l[0] }); }).then(function (got) { add(got.list); });
      }, Promise.resolve());
    }).then(function () { if (all.length) songs = all; return all; }, function () { return all; });
  }

  function songName(s) { return (s.n != null ? '№ ' + s.n + ' · ' : '') + s.title; }
  function stepName(r) { return r.type === 'next' ? 'Далі' : 'Назад'; }

  // What puts the screen back the way it was before `cmds`, told from the screen's state at that moment.
  function undoFor(was, cmds) {
    var out = [];
    cmds.forEach(function (c) { if (c.cmd === 'tr' && was.trid) out.push({ cmd: 'tr', id: was.trid }); });
    var shows = cmds.filter(function (c) { return c.cmd === 'scripture' || c.cmd === 'song'; });
    if (!shows.length) {
      cmds.slice().reverse().forEach(function (c) { if (c.cmd === 'next' || c.cmd === 'prev') out.push({ cmd: c.cmd === 'next' ? 'prev' : 'next' }); });
    } else if (was.screen === 'song' && was.song && was.song.id) {
      var col = was.col;
      // a verse shown over a song keeps the song's place; another song does not, so it is opened again
      if (shows.every(function (c) { return c.cmd === 'scripture'; })) out.push({ cmd: 'resume' });
      else out.push(col ? { cmd: 'play', b: col.id, id: col.song, pos: col.pos } : { cmd: 'song', id: was.song.id }, { cmd: 'stanza', i: was.song.i });
    } else if (was.scripture) out.push({ cmd: 'scripture', ref: was.scripture.ref });
    else if (was.screen === 'hall' && was.cover && was.cover !== 'auto') out.push({ cmd: 'cover', c: was.cover });
    else out.push({ cmd: 'hall' });
    return out;
  }

  function heard(text) {
    text = String(text || '').trim();
    if (!text) { say('Голос', 'Нічого не почув. Утримуйте мікрофон і кажіть.'); return; }
    var numbered = /^(пісн\S*|песн\S*|song|hymn)\s+(номер\s+|number\s+)?/i.test(text) || /^(номер|number)\s+/i.test(text);
    loadSongs().then(function (list) {
      var st = R.state() || {};
      var c = window.VoiceMatch.command(text, { songs: list, hold: true });
      if (c && held(c, st, text)) return;
      var found = window.VoiceMatch.parseAll(text, { books: window.BOOKS_UA, counts: window.BIBLE_COUNTS, songs: list, translations: st.trs });
      var head = 'Почув: ' + text;
      if (found.length) { offer(head, found); return; }
      if (numbered) { say(head, 'Такого номера немає'); return; }
      bySinging([text]).then(function (hits) {
        if (hits.length) offer(head, [{ type: 'song', matches: hits }]);
        else say(head, 'Не впізнав');
      });
    });
  }

  // The microphone was held, so this is surely a command; only «Повернути» is left on the card.
  function held(c, st, text) {
    var song = st.screen === 'song' && st.song, moves = song || st.scripture || (st.screen === 'hall' && st.cover === 'ann') || !!(st.svc && st.svc.on && st.svc.kind === 'Презентація');
    function done(cmds, name, back) {
      back = back || undoFor(st, cmds);
      cmds.forEach(function (x) { R.send(x); });
      say('Почув: ' + text, name, [['Повернути', function () { back.forEach(R.send); card.hidden = true; }, true]]);
      return true;
    }
    if (c.type === 'song') return c.sure ? done([{ cmd: 'song', id: c.matches[0].song.id }], songName(c.matches[0].song)) : false;
    if ((c.type === 'next' || c.type === 'prev') && moves) return done([{ cmd: c.type }], c.type === 'next' ? 'Далі' : 'Назад');
    if (c.type === 'again' && moves) return done([{ cmd: 'prev' }], 'Ще раз');
    if (c.type === 'restart' && song) return done([{ cmd: 'stanza', i: 0 }], 'Спочатку', [{ cmd: 'stanza', i: song.i }]);
    if (c.type === 'chorus' && song && song.next && song.next.chorus) return done([{ cmd: 'next' }], 'Приспів');
    if ((c.type === 'nextsong' || c.type === 'prevsong') && song) {
      neighbour(c.type === 'nextsong' ? 1 : -1, st).then(function (cmd) {
        if (!cmd) { say('Почув: ' + text, 'Далі пісні немає'); return; }
        var name = cmd.name; delete cmd.name;
        done([cmd], name);
      }, function () {});
      return true;
    }
    return false;
  }

  // One button for each thing heard. After a tap the card offers to put the screen back.
  function offer(head, found) {
    var tr = found[0].type === 'tr' ? found.shift() : null, st = R.state() || {};
    var many = found.length > 1, items = [];
    var first = tr ? [{ cmd: 'tr', id: tr.id }] : [], trLabel = tr ? 'Переклад: ' + tr.label : '';
    function add(label, button, cmds) { items.push({ label: label, button: button, cmds: cmds }); }
    if (tr && !found.length) add(trLabel, 'Змінити', first);
    found.forEach(function (r) {
      if (r.type === 'verse') {
        var label = r.label + (tr ? ' · ' + tr.label : '');
        add(label, many ? r.label : 'Показати', first.concat({ cmd: 'scripture', ref: r.label }));
        var other = r.book === 'PSA' && !many && window.VoiceMatch.otherPsalm(r.chapter, /^(UTT|TUB)$/.test(tr ? tr.id : st.trid));
        if (other) {
          var alt = r.label.replace(' ' + r.chapter, ' ' + other);
          add(alt, alt + ' (інша нумерація)', first.concat({ cmd: 'scripture', ref: alt }));
        }
      } else if (r.type === 'song') (many ? r.matches.slice(0, 1) : r.matches).forEach(function (m, i) {
        add(songName(m.song), many || i ? songName(m.song) : 'Показати', first.concat({ cmd: 'song', id: m.song.id }));
      });
      else add(stepName(r), many ? stepName(r) : 'Виконати', first.concat({ cmd: r.type }));
    });
    var before = null, done = [];
    function draw(shown) {
      var buttons = items.map(function (it, i) {
        return [it.button, function () {
          before = before || R.state() || {};
          it.cmds.forEach(function (c) { done.push(c); R.send(c); });
          draw(it.label);
        }, !i && !shown, true];
      });
      // one command: once it is on the screen, only the way back is left
      if (shown && !many) buttons = [];
      if (shown) buttons.unshift(['Повернути', function () { undoFor(before, done).forEach(R.send); }, true]);
      say(shown ? 'Надіслано на екран' : head, shown || (many ? '' : items[0].label), buttons);
    }
    draw();
  }

  // ------------------------------------------------ following the sermon: the microphone stays on
  var commandId = 0;
  // what the voice may do by itself; each choice is kept on this phone
  var VERSES = { open: 'після «відкрийте»', all: 'усі названі', off: 'ні' };
  var opts = { bible: true, songs: true, phrases: true, verses: 'open', songNow: false, precise: false, small: false };
  try { var kept = JSON.parse(localStorage.getItem('voice.opts')); for (var kk in opts) if (kept && typeof kept[kk] === 'boolean') opts[kk] = kept[kk]; } catch (e) { /* private window */ }
  function setOpt(changes) {
    for (var k in changes) opts[k] = changes[k];
    try { localStorage.setItem('voice.opts', JSON.stringify(opts)); } catch (e) { /* private window */ }
    read.paused = false; read.shown = '';
    quiet();
  }
  var heardLine = null;
  function drawHeard() { if (heardLine) heardLine.textContent = sermon && sermon.heard ? 'Чую: ' + sermon.heard.split(/\s+/).slice(-9).join(' ') : ''; }
  function quiet() {
    if (!sermon) return;
    var list = sermon.list, box = el('div', '');
    card.textContent = '';
    card.hidden = false;
    card.appendChild(el('small', sermon.said ? sermon.said : sermon.sent ? 'Надіслано на екран: ' + sermon.sent : list.length ? 'Слухаю проповідь. Торкніться, щоб показати' : 'Слухаю проповідь…'));
    heardLine = el('small', '');
    card.appendChild(heardLine);
    drawHeard();
    box.className = 'vx-list';
    list.forEach(function (r, i) {
      function add(label, ref) {
        var b = el('button', label);
        if (!i && label === r.label && sermon.sent !== label) b.className = 'pri';
        b.onclick = function () { showRef(ref); quiet(); };
        box.appendChild(b);
      }
      add(r.label, r.label);
      var other = r.book === 'PSA' && window.VoiceMatch.otherPsalm(r.chapter, /^(UTT|TUB)$/.test((R.state() || {}).trid));
      if (other) { var alt = r.label.replace(' ' + r.chapter, ' ' + other); add(alt + ' (інша нумерація)', alt); }
    });
    card.appendChild(box);
    if (sermon.choose) {
      var pickBox = el('div', '');
      pickBox.className = 'vx-list';
      sermon.choose.forEach(function (m) {
        var b = el('button', songName(m.song));
        b.onclick = function () { sermon.choose = null; act([{ cmd: 'song', id: m.song.id }], songName(m.song)); };
        pickBox.appendChild(b);
      });
      card.appendChild(pickBox);
    }
    var row = el('div', '');
    function action(label, fn) { var b = el('button', label); b.onclick = fn; row.appendChild(b); }
    if (sermon.undo) action('Повернути', function () {
      sermon.undo.forEach(R.send);
      sermon.sent = sermon.undo = null;
      sermon.said = '';
      quiet();
    });
    if (read.paused) action('Гортати далі', function () { read.paused = false; quiet(); });
    action('Зупинити', stop);
    action(opts.small ? 'Налаштування' : 'Згорнути', function () {
      opts.small = !opts.small;
      try { localStorage.setItem('voice.opts', JSON.stringify(opts)); } catch (e) { /* private window */ }
      quiet();
    });
    card.appendChild(row);
    var fold = card.children.length;
    if (read.shown) card.appendChild(el('small', 'Погортав за голосом: ' + read.shown));
    card.appendChild(el('small', 'Гортати за голосом'));
    var turns = el('div', '');
    function toggle(row, label, on, fn) { var b = el('button', label); if (on) b.className = 'pri'; b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.onclick = fn; row.appendChild(b); }
    var auto = opts.bible && opts.songs && opts.phrases && !read.paused;
    toggle(turns, 'Біблія: ' + (opts.bible ? 'так' : 'ні'), opts.bible, function () { setOpt({ bible: !opts.bible }); });
    toggle(turns, 'Пісні: ' + (opts.songs ? 'так' : 'ні'), opts.songs, function () { setOpt({ songs: !opts.songs }); });
    toggle(turns, 'Авто', auto, function () { setOpt({ bible: !auto, songs: !auto, phrases: !auto }); });
    card.appendChild(turns);
    var more = el('div', '');
    toggle(more, 'Фрази: ' + (opts.phrases ? 'так' : 'ні'), opts.phrases, function () { setOpt({ phrases: !opts.phrases }); });
    // which named passages go up without a tap: those the speaker opens, every one named, or none
    toggle(more, 'Вірші самі: ' + VERSES[opts.verses], opts.verses !== 'off', function () { setOpt({ verses: { open: 'all', all: 'off', off: 'open' }[opts.verses] }); });
    toggle(more, 'Пісню одразу: ' + (opts.songNow ? 'так' : 'ні'), opts.songNow, function () { setOpt({ songNow: !opts.songNow }); });
    toggle(more, 'Точніше: ' + (opts.precise ? 'так' : 'ні'), opts.precise, function () { setOpt({ precise: !opts.precise }); leanOn(page(), true); });
    card.appendChild(more);
    var screen = !!(R.state() || {}).subs; // an older screen app cannot show them; the phone always can
    card.appendChild(el('small', 'Субтитри'));
    var choice = el('div', '');
    WHERE.forEach(function (w) {
      if (!screen && (w[0] === 'hall' || w[0] === 'both')) return;
      var c = el('button', w[1]);
      if (cap.mode === w[0]) c.className = 'pri';
      c.onclick = function () { capture(w[0]); quiet(); };
      choice.appendChild(c);
    });
    card.appendChild(choice);
    if (onPhone()) {
      var view = el('b', '');
      view.className = 'vx-sub';
      card.appendChild(view);
      drawPhone();
    }
    if (onHall()) card.appendChild(el('small', 'Почуте бачать усі на екрані. Під час молитви й тиші не показується.'));
    if (R.captions) appRows();
    card.appendChild(el('small', 'Текст проповіді зберігається на цьому телефоні. Молитву, позначену на екрані, не записуємо.'));
    card.appendChild(langButton());
    // folded: only what is heard, the passages, the buttons and the subtitles on this phone
    if (opts.small) for (var i = fold; i < card.children.length; i++) if (card.children[i].className !== 'vx-sub') card.children[i].style.display = 'none';
  }

  // ------------------------------------------------ live subtitles: off until a place is chosen, each time the mic is
  var WHERE = [['', 'Ні'], ['hall', 'Екран'], ['phone', 'Телефон'], ['both', 'Обидва']];
  var cap = { mode: '', prev: '', now: '', sent: '', busy: false, t: null, skip: false };
  // the words on this phone follow the screen's prayer and silence rule; only a hall darkened by hand does not hide them
  var mine = { prev: '', now: '', skip: false, at: 0 };
  function onHall() { return cap.mode === 'hall' || cap.mode === 'both'; }
  function onPhone() { return cap.mode === 'phone' || cap.mode === 'both'; }
  function mineHush() {
    if (!praying()) return false;
    mine.skip = true;
    mine.prev = mine.now = '';
    return true;
  }
  function drawPhone() {
    var view = card.querySelector('.vx-sub');
    if (!view) return;
    mineHush();
    if (Date.now() - mine.at > 7000) mine.prev = mine.now = ''; // as on the screen: silence takes the words away
    view.textContent = (mine.prev + ' ' + mine.now).trim().slice(-200);
  }
  // prayer, silence, a dark page: nothing is sent, and a phrase begun then stays unsent to its end
  function hush() {
    if (!(R.state() || {}).hush) return false;
    cap.skip = true;
    cap.prev = cap.now = cap.sent = '';
    return true;
  }
  function capture(mode) {
    if (mode === cap.mode) return;
    var was = onHall();
    cap.mode = mode;
    if (!mode) mine.prev = mine.now = '';
    if (was === onHall() && cap.t && mode) return;
    clearInterval(cap.t);
    cap.t = null;
    if (was !== onHall()) {
      cap.prev = cap.now = cap.sent = '';
      cap.skip = false;
      if (was) R.api('/api/cmd', { cmd: 'sub', t: '' }).catch(function () {});
    }
    if (mode) cap.t = setInterval(function () { if (onPhone()) drawPhone(); if (onHall()) capSend(); }, 900);
  }
  // the newest words, at most one message in flight; a silence sends nothing and the screen clears itself
  function capSend() {
    if (hush()) return;
    var t = (cap.prev + ' ' + cap.now).trim().slice(-200);
    if (cap.busy || !t || t === cap.sent) return;
    cap.busy = true;
    cap.sent = t;
    R.api('/api/cmd', { cmd: 'sub', t: t }).then(function () { cap.busy = false; }, function () { cap.busy = false; cap.sent = ''; });
  }
  // a phrase has ended: it stays in front of the next one for continuity
  function capPhrase(text) {
    appWords(text, true);
    if (mineHush() || mine.skip) mine.skip = mineHush();
    else if (text) { mine.prev = String(text).slice(-200); mine.now = ''; mine.at = Date.now(); }
    if (onPhone()) drawPhone();
    if (hush() || cap.skip) { cap.skip = hush(); return; }
    if (text) { cap.prev = String(text).slice(-200); cap.now = ''; }
  }
  // the phrase still being said
  function capNow(text) {
    appWords(text, false);
    if (!mineHush() && !mine.skip) { mine.now = text; mine.at = Date.now(); if (onPhone()) drawPhone(); }
    if (!hush() && !cap.skip) cap.now = text;
  }

  // ------------------------------------------------ captions for members' phones, through Church UA (text only, not stored)
  // Only a remote opened from Church UA holds the caption key (window.__remote.captions); without it nothing of this shows.
  // The server says when it takes words: during a sermon, an announcement or a presentation. The microphone never stops for it.
  var CAPTIONS = window.VOICE_CAPTIONS || 'https://churches.tools/api/public/v1/captions';
  var app = { on: false, run: null, seq: 0, paused: false, closed: false, check: 0, text: '', sent: '', at: 0, skip: false, busy: false, t: null, note: '' };
  function appPost(op, more) {
    // read at the moment of sending: it empties as soon as the session ends
    if (!R.captions) { appOff('Трансляцію субтитрів завершено.'); return Promise.resolve(null); }
    var body = { c: R.captions, op: op }, k;
    if (app.run) body.run = app.run;
    for (k in more) body[k] = more[k];
    return fetch(CAPTIONS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: op === 'stop' }).then(function (r) {
      if (r.status === 404) { appOff('Трансляцію субтитрів завершено.'); return null; }
      if (r.status === 409) { appOff('Субтитри вже надсилає інший телефон.'); return null; }
      return r.ok ? r.json() : null;
    });
  }
  // what the server said about taking words
  function appHear(j) {
    if (!j || j.reason === 'stale') return; // an old message arrived late: nothing changes
    // begin again, but never in a loop: a second «restart» within 10 s waits like any other «not now»
    if (j.sent === false && j.reason === 'restart' && Date.now() - (app.restarted || 0) > 10000) { appRestart(); return; }
    if (j.run) app.run = j.run;
    var was = app.paused + '/' + app.closed;
    if (j.sent === false && j.reason === 'paused') app.paused = true;
    else if (j.sent === false) { app.closed = true; app.check = Date.now() + (j.retry_s || 10) * 1000; }
    else if (j.open === true && app.closed) { app.closed = false; appDrop(); }
    if (was !== app.paused + '/' + app.closed) quiet();
  }
  // the server asks to begin again; the person's pause stays
  function appRestart() {
    var mine = app.turn;
    app.restarted = Date.now();
    app.run = null; app.seq = 0; app.closed = false; appDrop();
    appPost('start').then(function (j) {
      if (!app.on || app.turn !== mine || !j || !j.run) return;
      appHear(j);
      if (app.paused) appCall('pause');
    }, function () { appOff('Немає зв’язку з Church UA.'); });
  }
  // words said while nothing was being sent are never sent later: only a phrase begun from now on
  function appDrop() { app.skip = !!(rec && rec.last); app.text = app.sent = ''; }
  function appCall(op, more) {
    app.busy = true;
    return appPost(op, more).then(function (j) { app.busy = false; appHear(j); return j; }, function () { app.busy = false; app.sent = ''; return null; });
  }
  function appTick() {
    if (!app.on || app.busy || !app.run || app.paused) return;
    if (app.closed) { if (Date.now() >= app.check) { app.check = Date.now() + 10000; appCall('check'); } return; }
    if (appHush()) { app.skip = true; app.text = ''; if (!app.sent) return; }
    var text = app.text.slice(-200);
    if (text === app.sent) return;
    app.sent = text;
    appCall('text', { seq: ++app.seq, text: text, age_ms: Math.max(0, Date.now() - app.at) });
  }
  // nothing leaves the phone while the screen says hush, or in a prayer
  function appHush() { return praying() || !!(R.state() || {}).hush; }
  // the current phrase; `ended`: it is complete
  function appWords(text, ended) {
    if (!app.on || app.paused || app.closed) return;
    if (appHush()) { app.skip = true; app.text = ''; }
    else if (!app.skip && text) { app.text = String(text); app.at = Date.now(); }
    if (ended) app.skip = appHush();
  }
  function appOn() {
    app.on = true; app.run = null; app.seq = 0; app.paused = app.closed = false; app.note = ''; appDrop();
    var mine = app.turn = (app.turn || 0) + 1;
    appPost('start').then(function (j) {
      // switched off before the answer came: close what was just opened
      if (!app.on || app.turn !== mine) { if (j && j.run) { app.run = j.run; appPost('stop'); app.run = null; } return; }
      if (!j || !j.run) { appOff('Не вдалося почати субтитри в застосунку.'); return; }
      appHear(j);
    }, function () { appOff('Немає зв’язку з Church UA.'); });
    app.t = setInterval(appTick, 2000); // Church UA takes one message every two seconds
  }
  function appOff(note) {
    if (!app.on) return;
    app.on = false;
    clearInterval(app.t);
    app.note = note || '';
    app.text = app.sent = '';
    if (!note && app.run) appPost('stop').catch(function () {});
    app.run = null;
    if (note) quiet();
  }
  function appRows() {
    card.appendChild(el('small', 'Субтитри в застосунку'));
    var row = el('div', '');
    function button(label, on, fn) { var b = el('button', label); if (on) b.className = 'pri'; b.onclick = function () { fn(); quiet(); }; row.appendChild(b); }
    button('Ні', !app.on, function () { appOff(); });
    button('Так', app.on && !app.paused, function () { if (!app.on) appOn(); });
    if (app.on) button(app.paused ? 'Продовжити' : 'Пауза', app.paused, function () {
      app.paused = !app.paused;
      appDrop();
      if (app.run) appCall(app.paused ? 'pause' : 'resume');
    });
    card.appendChild(row);
    var say = app.note || (app.on && app.closed ? 'Church UA зараз не приймає текст: він іде лише під час проповіді, оголошень чи презентації.' :
      app.on ? 'Текст іде через Church UA на телефони схвалених членів церкви й не зберігається.' : '');
    if (say) card.appendChild(el('small', say));
  }

  // ------------------------------------------------ following a reading or the singing: the screen turns with the voice
  var read = {};
  // What is on the screen and what ‹ › would bring next: a passage, or a verse of a song this screen leads itself.
  function page() {
    var st = R.state() || {}, sc = st.scripture, song = st.screen === 'song' && st.song;
    if (sc && sc.cur && sc.nx && sc.nx.text) return { key: sc.ref + '|' + sc.cur, cur: sc.cur, next: sc.nx.text, label: sc.nx.ref };
    if (song && song.id && song.cur) return songPage(song);
    return null;
  }
  // The slide of a song as it is sung, and the slides seen so far: going back needs their words.
  function songPage(song) {
    var M = window.VoiceMatch, mine = read.song && read.song.id === song.id ? read.song : (read.song = { id: song.id, slides: {}, twice: false, again: false });
    var cur = M.slideText(song.cur.lines), next = song.next ? M.slideText(song.next.lines) : null;
    mine.slides[song.i] = cur.text;
    if (cur.whole || (next && next.whole)) mine.twice = true;
    var p = { key: song.id + '|' + song.i, i: song.i, n: song.n, cur: cur.text, times: cur.times, slides: mine.slides, sung: true, next: next ? next.text : '', cmd: { cmd: 'next' }, label: 'куплет ' + (song.i + 2) + ' з ' + song.n };
    // «вся пісня двічі»: after the last slide, once, from the beginning
    if (!next && mine.twice && !mine.again && mine.slides[0] && song.i) { p.next = mine.slides[0]; p.cmd = { cmd: 'stanza', i: 0 }; p.label = 'пісня спочатку'; p.last = true; }
    return p;
  }
  // What the words call for on a sung slide: the next one, an earlier one, or nothing yet.
  function sungStep(heard, p, at) {
    var M = window.VoiceMatch;
    if (p.next) {
      if (M.begun(heard, p.cur, p.next)) return p;
      if (p.times && M.ending(heard, p.cur, read.since.concat(read.now).join(' '))) {
        if (read.count.key !== p.key) read.count = { key: p.key, n: 0 };
        return ++read.count.n >= p.times ? p : 'again';
      }
    }
    var j = M.backTo(heard, p.i, p.slides, p.cur, p.next);
    return j < 0 ? null : { cmd: { cmd: 'stanza', i: j }, label: 'куплет ' + (j + 1) + ' з ' + p.n };
  }
  // «Точніше»: the recogniser is told which words are on the screen and which come next
  var leaning = '';
  function leanOn(p, now) {
    var text = p && opts.precise ? p.cur + ' ' + (p.next || '') : '', mark = (opts.precise ? '1' : '0') + text;
    if (!worker || (!now && mark === leaning)) return;
    leaning = mark;
    worker.postMessage({ type: 'context', precise: opts.precise, text: text });
  }
  function reader(text, at, ended) {
    var p = page(), words = String(text || '').split(/\s+/).filter(Boolean);
    leanOn(p);
    if (p) {
      if (p.key !== read.key) {
        // a hand on ‹ › or another passage: it wins, what was heard before it is forgotten and the voice waits a little
        if (read.key && read.sent !== read.key) { read.skip = words.length; read.tail = []; read.wait = at + 5; read.shown = ''; quiet(); }
        // a slide come back to is turned again like any other
        read.key = p.key;
        read.sent = '';
        read.count = {};
        read.since = [];
      }
      // turning by voice is off or stopped: what is said meanwhile must not turn anything when it comes back
      if (!(p.sung ? opts.songs : opts.bible) || read.paused) { read.skip = words.length; read.tail = []; }
      var heard = read.tail.concat(words.slice(read.skip));
      read.now = words.slice(read.skip);
      var step = null;
      if ((p.sung ? opts.songs : opts.bible) && !read.paused && p.key !== read.sent && at >= read.wait) {
        if (p.sung) step = sungStep(heard.join(' '), p, at);
        else if (window.VoiceMatch.begun(heard.join(' '), p.cur, p.next) || window.VoiceMatch.ending(heard.join(' '), p.cur, read.since.concat(read.now).join(' '))) step = { cmd: { cmd: 'next' }, label: p.label };
      }
      // sung once, and written to be sung again: wait for the next time through
      if (step === 'again') { read.skip = words.length; read.tail = []; read.since = []; read.now = []; read.wait = at + 3; step = null; }
      if (step) {
        // «ще раз» was said for this verse: stay once, and turn when it ends the second time
        if (read.stay === p.key) { read.stay = ''; read.skip = words.length; read.tail = []; read.wait = at + 5; return; }
        read.turned = Date.now();
        read.sent = p.key;
        read.skip = words.length;
        read.tail = [];
        read.wait = at + 1.5;
        read.shown = step.label;
        if (p.last && step === p) read.song.again = true;
        R.send(step.cmd);
        quiet();
      }
    } else read.key = '';
    // the next phrase goes on from the end of this one
    if (ended) { read.since = read.since.concat(words.slice(read.skip)).slice(-80); read.now = []; read.tail = p && (!(p.sung ? opts.songs : opts.bible) || read.paused) ? [] : read.tail.concat(words.slice(read.skip)).slice(-6); read.skip = 0; }
  }
  // ------------------------------------------------ a quoted verse: found in the translation on the screen
  // The whole translation is fetched once (about 2 MB on the way) and kept on the phone; nothing said leaves it.
  var SUPA = 'https://gjiadsltclozsvtffaay.supabase.co/rest/v1/bible_verses', SUPA_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdqaWFkc2x0Y2xvenN2dGZmYWF5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg2NjYzNjQsImV4cCI6MjA5NDI0MjM2NH0.WeLdGs0ZxojCZ27Ghu4_qvo6LyWbT35uBowU4KJj9jg';
  var bible = { id: '', index: null, loading: '' };
  // people speak Ukrainian: with an English or Russian edition on the screen the quotation is looked for in Огієнко
  function otherLang() { var s = R.state() || {}; return (s.trs || []).some(function (x) { return x[0] === s.trid && x[3]; }); }
  function translation() { return otherLang() ? 'UBIO' : (R.state() || {}).trid || 'UBIO'; }
  function loadBible() {
    var id = translation(), name = '/voice-bible/' + id;
    if (bible.id === id || bible.loading === id || !opts.bible) return;
    bible.loading = id;
    var kept = window.caches ? caches.open('voice-bible') : Promise.resolve(null);
    kept.then(function (cache) {
      return (cache ? cache.match(name) : Promise.resolve(null)).then(function (hit) {
        if (hit) return hit.json();
        var rows = [];
        function page(from) {
          return fetch(SUPA + '?translation_id=eq.' + encodeURIComponent(id) + '&select=book_code,chapter,verse,text&order=book_code,chapter,verse&limit=1000&offset=' + from,
            { headers: { apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY } }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (got) {
              got.forEach(function (v) { rows.push([v.book_code, v.chapter, v.verse, v.text]); });
              return got.length < 1000 ? rows : page(from + 1000);
            });
        }
        return page(0).then(function (all) { if (cache && all.length) cache.put(name, new Response(JSON.stringify(all))).catch(function () {}); return all; });
      });
    }).then(function (rows) {
      bible = { id: id, index: rows.length ? window.VoiceMatch.quoteIndex(rows) : null, loading: '' };
    }).catch(function () { bible.loading = ''; });
  }
  // Only ever offered: a tap puts it up, whatever «Вірші одразу» says.
  function quoted(text) {
    if (!opts.bible || praying() || (R.state() || {}).screen === 'song') return;
    loadBible();
    var now = Date.now(), had = sermon.said_before && now - sermon.said_before.at < 8000 ? sermon.said_before.text + ' ' : '';
    sermon.said_before = { text: text, at: now };
    if (!bible.index || bible.id !== translation()) return;
    var hit = window.VoiceMatch.findQuote(had + text, bible.index)[0];
    if (!hit || (hit.book === 'PSA' && otherLang())) return; // the psalms are numbered otherwise there
    var r = window.VoiceMatch.passage(hit.book, [hit.chapter, hit.verse], window.BOOKS_UA, window.BIBLE_COUNTS), sc = (R.state() || {}).scripture;
    if (!r || (sc && sc.ref === r.label)) return;
    if (note(r)) { sermon.said = 'Схоже на цитату: ' + r.label; quiet(); }
  }
  // ------------------------------------------------ spoken phrases, and what goes on the screen without a tap
  function showRef(ref) {
    sermon.undo = undoFor(R.state() || {}, [{ cmd: 'scripture' }]);
    sermon.sent = ref;
    sermon.said = '';
    if (doc) pick(doc, ref);
    R.send({ cmd: 'scripture', ref: ref });
  }
  // «Вірші самі»: a passage the speaker opens («відкриймо», «читаємо», or the reference alone) goes up by itself,
  // except in a prayer or while the screen says hush. One mentioned in passing stays a suggestion.
  function atOnce(r, text) {
    // «Відкриймо.» … «Івана 3:16»: the opening word may come a phrase earlier
    var open = opts.verses === 'all' || window.VoiceMatch.opens(text, window.BOOKS_UA) || Date.now() - (sermon.openedAt || 0) < 12000;
    if (opts.verses !== 'off' && r && open && r.label !== sermon.shownNow && !appHush()) {
      sermon.openedAt = 0; sermon.shownNow = r.label; showRef(r.label); }
  }
  function act(cmds, name, back) {
    var was = R.state() || {};
    sermon.undo = back || undoFor(was, cmds);
    sermon.sent = null;
    sermon.choose = null;
    sermon.said = 'Виконано: ' + name;
    cmds.forEach(function (c) { R.send(c); });
    quiet();
  }
  function tellCard(text) { sermon.said = text; quiet(); }
  // The next or previous song: the collection's order when one is open, otherwise the songbook's numbers.
  function neighbour(d, was) {
    var col = was.col, song = was.song;
    if (col) return R.api('/api/cmd', { cmd: 'list', b: col.id }).then(function (s) {
      var x = s.list && s.list.songs && s.list.songs[col.pos + d];
      return x ? { cmd: 'play', b: col.id, id: x[0], pos: col.pos + d, name: x[2] } : null;
    });
    return loadSongs().then(function (list) {
      var x = song && song.no != null && list.filter(function (s) { return +s.n === +song.no + d; })[0];
      return x ? { cmd: 'song', id: x.id, name: songName(x) } : null;
    });
  }
  // Does what the phrase asks, if it makes sense for what is on the screen; false: it was not a command after all.
  function run(c) {
    var st = R.state() || {}, song = st.screen === 'song' && st.song, moves = song || st.scripture || (st.screen === 'hall' && st.cover === 'ann') || !!(st.svc && st.svc.on && st.svc.kind === 'Презентація');
    if (c.type === 'quit') { stop(); return true; }
    if (c.type === 'nosong') { tellCard('Такої пісні в збірнику немає'); return true; }
    if (c.type === 'song') {
      if (c.sure) { sermon.choose = null; act([{ cmd: 'song', id: c.matches[0].song.id }], songName(c.matches[0].song)); }
      else { sermon.choose = c.matches; tellCard('Яку пісню відкрити?'); }
      return true;
    }
    if (c.type === 'stop') { if (!moves) return false; read.paused = true; tellCard('Гортання за голосом зупинено'); return true; }
    if (c.type === 'next' || c.type === 'prev') { if (!moves) return false; act([{ cmd: c.type }], c.type === 'next' ? 'Далі' : 'Назад'); return true; }
    if (c.type === 'nextsong' || c.type === 'prevsong') {
      if (!song) return false;
      neighbour(c.type === 'nextsong' ? 1 : -1, st).then(function (cmd) {
        if (!sermon) return;
        if (!cmd) { tellCard('Далі пісні немає'); return; }
        var name = cmd.name; delete cmd.name;
        act([cmd], name);
      }, function () {});
      return true;
    }
    if (c.type === 'again') {
      if (!moves) return false;
      // just turned by the voice: go back to sing or read it again; otherwise do not turn at its first end
      if (read.turned && Date.now() - read.turned < 25000) { read.turned = 0; read.sent = read.key = ''; read.tail = []; act([{ cmd: 'prev' }], 'Ще раз'); }
      else { var p = page(); if (p) read.stay = p.key; tellCard('Ще раз: не гортаю'); }
      return true;
    }
    if (!song) return false;
    if (c.type === 'restart') { read.sent = ''; act([{ cmd: 'stanza', i: 0 }], 'Спочатку', [{ cmd: 'stanza', i: song.i }]); return true; }
    if (c.type === 'chorus') {
      if (song.next && song.next.chorus) act([{ cmd: 'next' }], 'Приспів');
      else if (!(song.cur && song.cur.chorus)) tellCard('Приспів не поруч: гортайте ‹ ›');
      return true;
    }
    return false;
  }
  // ------------------------------------------------ the first line, sung: offers the song (or opens it, if chosen)
  // Asks the screen, which holds the lyrics, and keeps what really begins with the words heard. Best first.
  function bySinging(texts) {
    var found = {};
    function take(id, no, title, open) {
      texts.forEach(function (text) {
        var score = Math.max(window.VoiceMatch.openingScore(text, open || ''), window.VoiceMatch.openingScore(text, title));
        if (score && (!found[id] || found[id].score < score)) found[id] = { song: { id: id, n: no, title: title }, score: score };
      });
    }
    (songs || []).forEach(function (s) { take(s.id, s.n, s.title); });
    // the screen has the lyrics; an older one cannot be asked quietly, then only titles are compared
    var ask = (R.state() || {}).sings ? R.api('/api/cmd', { cmd: 'sung', q: texts[0].slice(0, 200) }) : Promise.resolve(null);
    return ask.then(function (s) { (s && s.sung || []).forEach(function (m) { take(m.id, m.no, m.title, m.open); }); }).catch(function () {}).then(function () {
      return Object.keys(found).map(function (k) { return found[k]; }).sort(function (a, b) { return b.score - a.score || (a.song.n || 9999) - (b.song.n || 9999); }).slice(0, 3);
    });
  }
  // The first line comes in pieces, with breaths between them: the last three phrases close together, joined, longest first.
  // The phrase still being said (`partly`) is looked at but not kept.
  function sungSoFar(text, partly) {
    var now = Date.now(), had = (sermon.sung || []).filter(function (x) { return now - x.at < 25000; });
    var all = had.concat({ text: text, at: now }).slice(-3);
    if (!partly) sermon.sung = all;
    return all.map(function (x, i) { return all.slice(i).map(function (y) { return y.text; }).join(' '); });
  }
  // only while no song is on the screen, and not for words of the passage that is there
  function singing(texts) {
    var st = R.state() || {};
    if (!opts.songs || !sermon || st.screen === 'song' || praying()) return;
    if (st.scripture && window.VoiceMatch.inText(texts[texts.length - 1], [st.scripture.cur || ''])) return;
    var mine = sermon;
    if (mine.searching) { mine.later = texts; return; } // the newest words are looked up after these
    mine.searching = true;
    bySinging(texts).then(function (hits) {
      mine.searching = false;
      var later = mine.later;
      mine.later = null;
      if (later && sermon === mine && !hits.length) singing(later);
      var now = R.state() || {};
      if (sermon !== mine || !hits.length || now.screen === 'song' || praying()) return;
      mine.sung = [];
      // at once only when five words fit one song and no other comes close
      var sure = hits[0].score >= 5 && (!hits[1] || hits[0].score - hits[1].score >= 1);
      if (opts.songNow && sure && !appHush()) { sermon.choose = null; act([{ cmd: 'song', id: hits[0].song.id }], songName(hits[0].song)); }
      else { sermon.choose = hits; tellCard('Схоже, співають. Відкрити пісню?'); }
    });
  }
  // a whole phrase on its own, not words of the open verse or song
  function phrase(text) {
    if (!songs) loadSongs().catch(function () {});
    if (!opts.phrases || !text) return false;
    var c = window.VoiceMatch.command(text, { songs: songs || [] }), p = page();
    if (!c || (p && window.VoiceMatch.inText(text, p.cur + ' ' + p.next))) return false;
    return run(c);
  }

  // newest first; «Івана 3» gives way to «Івана 3:16» said a moment later
  function note(r) {
    var list = sermon.list;
    if (list.some(function (x) { return x.label === r.label || x.label.indexOf(r.label + ':') === 0; })) return false;
    sermon.list = [r].concat(list.filter(function (x) { return r.label.indexOf(x.label + ':') !== 0; })).slice(0, 3);
    return true;
  }
  function passages(text) { return window.VoiceMatch.findVerses(text, { books: window.BOOKS_UA, counts: window.BIBLE_COUNTS }, sermon.context); }
  // a phrase has ended: keep its passages and remember the last one for «вірш 17»
  function follow(text) {
    // the last phrase arrives after the microphone is off
    if (!sermon) {
      if (tail && text) { jot(tail, text, window.VoiceMatch.findVerses(text, { books: window.BOOKS_UA, counts: window.BIBLE_COUNTS }, null)); if (showing) transcript(); }
      return;
    }
    capPhrase(text);
    // a phrase cut by the half-minute limit is a piece of a sentence, never a command
    var cut = rec && rec.cut;
    if (rec) rec.cut = false;
    sermon.heard = text || sermon.heard;
    drawHeard();
    if (!cut && phrase(text)) { jot(doc, text, []); read.skip = 0; read.tail = []; return; }
    var found = passages(text || ''), added = false;
    jot(doc, text, found);
    found.forEach(function (r) { added = note(r) || added; });
    if (found.length) sermon.context = found[found.length - 1];
    // the passage named last, also when it was already on the list (the preacher came back to it)
    if (found.length) atOnce(found[found.length - 1], text);
    else if (window.VoiceMatch.asksToOpen(text)) sermon.openedAt = Date.now();
    sermon.shownNow = ''; // «once» is for one phrase only: naming it again later shows it again
    if (added || found.length) quiet();
    reader(text, rec ? rec.clock : 0, true);
    if (!found.length && text) quoted(text);
    // words sung with a song on the screen are no part of the next song's beginning
    if (!found.length && text && (R.state() || {}).screen !== 'song') singing(sungSoFar(text));
    else sermon.sung = [];
  }
  function listenOn() {
    var r = rec;
    r.live = true;
    r.from = r.clock;
    r.pending = {};
    clearTimeout(r.limit);
    r.limit = setTimeout(stop, 2 * 3600000); // nobody listens for two hours by intention
    sermon = { list: [], context: null, sent: null, undo: null, said: '', heard: '', choose: null, shownNow: '' };
    loadSongs().catch(function () {});
    loadBible();
    leaning = '';
    leanOn(page());
    // stopped and started again within half an hour: the same sermon goes on
    var last = docs().pop();
    doc = last && Date.now() - last.end < 30 * 60000 ? last : { at: Date.now(), end: Date.now(), lines: [], refs: [] };
    tail = null;
    prayed = false;
    read = { key: '', sent: '', skip: 0, tail: [], wait: 0, shown: '', paused: false, stay: '', turned: 0, count: {}, song: null, since: [], now: [] };
    // a remote session that has ended has no state any more
    r.watch = setInterval(function () { if (R.state() === null) stop(); }, 1000);
    wake();
    quiet();
    waiting = false;
    tell();
  }

  // ------------------------------------------------ «Слухати» on the TV asks a phone to listen
  // state.mics: this screen knows about listening phones. state.mic = {ask, on, to}: somebody pressed the button.
  var ME = Math.random().toString(36).slice(2, 10), waiting = false, wanted = 0, told = 0, asked = null;
  try { asked = sessionStorage.getItem('voice.ask'); } catch (e) { /* private window */ }
  function following() { return !!(rec && rec.live); }
  function tell() {
    var st = R.state();
    if (!st || !st.mics) return;
    told = Date.now();
    R.api('/api/cmd', { cmd: 'mic', p: ME, on: following() ? 1 : 0, wait: waiting ? 1 : 0 }).catch(function () {});
  }
  function askForTap() {
    waiting = true;
    card.textContent = '';
    card.hidden = false;
    card.appendChild(el('b', 'Телевізор просить слухати'));
    var row = el('div', ''), b = el('button', 'Слухати');
    b.className = 'pri';
    b.onclick = function () { if (!rec) startFollowing(); }; // inside the tap: the sound may start now
    row.appendChild(b);
    card.appendChild(row);
    tell();
  }
  function startFollowing(made) {
    start(made);
    rec.down = false;
    listenOn();
  }
  // start without a tap where the browser lets the sound run; otherwise ask for one (iPhone Safari)
  function listenAsked() {
    var n = ++wanted;
    load().then(function () {
      if (n !== wanted || rec) return;
      var Ctx = window.AudioContext || window.webkitAudioContext, ctx = new Ctx();
      ctx.resume().catch(function () {});
      setTimeout(function () {
        if (n !== wanted || rec || ctx.state !== 'running') { ctx.close(); if (n === wanted && !rec) askForTap(); return; }
        startFollowing(ctx);
        rec.asked = true;
      }, 500);
    }).catch(function () {});
  }
  setInterval(function () {
    var st = R.state();
    if (!st || !st.mics) return;
    var m = st.mic;
    if (m && String(m.ask) !== asked && (!m.to || m.to === ME)) {
      asked = String(m.ask);
      try { sessionStorage.setItem('voice.ask', asked); } catch (e) { /* private window */ }
      if (m.on) { if (!following()) { if (rec) stop(); listenAsked(); } }
      else { wanted++; if (waiting) { waiting = false; card.hidden = true; tell(); } else if (rec) stop(); }
    }
    if (Date.now() - told >= 20000 && (following() || document.visibilityState === 'visible')) tell();
  }, 1000);
  // the screen must not sleep, or the phone stops hearing
  var lock = null;
  function wake() { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { if (rec && rec.live) lock = l; else l.release(); }, function () {}); }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && rec && rec.live) { wake(); rec.ctx.resume(); } });

  function live(m) {
    if (m.at <= rec.from) return; // an answer about the phrase just closed
    if (m.text !== rec.last) { rec.last = m.text; rec.changed = m.at; capNow(m.text); if (m.text) { sermon.heard = m.text; drawHeard(); } }
    // a passage is offered while the preacher is still talking, once it has stopped changing
    var seen = {}, added = false;
    passages(m.text).forEach(function (r) {
      var since = rec.pending[r.label] === undefined ? m.at : rec.pending[r.label];
      seen[r.label] = since;
      if (m.at - since > 1.2) added = note(r) || added;
    });
    rec.pending = seen;
    var count = m.text ? m.text.split(/\s+/).length : 0;
    if (count >= (rec.looked ? rec.looked + 3 : 4) && !Object.keys(seen).length && (R.state() || {}).screen !== 'song') { rec.looked = count; singing(sungSoFar(m.text, true)); }
    if (added) { atOnce(sermon.list[0], m.text); quiet(); }
    reader(m.text, m.at, false);
    // a pause closes the phrase; so does half a minute without one, to keep the recogniser quick
    if (rec.last && (m.at - rec.changed > 1.3 || m.at - rec.from > 30)) {
      if (m.at - rec.changed <= 1.3) rec.cut = rec.cutNext = true; else { rec.cut = !!rec.cutNext; rec.cutNext = false; }
      rec.from = rec.clock;
      rec.last = '';
      rec.looked = 0;
      rec.pending = {};
      worker.postMessage({ type: 'end', id: ++ids });
    }
  }

  function partial(m) {
    if (!rec) return;
    if (rec.live) { live(m); return; }
    if (m.text !== rec.last) { rec.last = m.text; rec.changed = m.at; if (m.text) say('Слухаю…', m.text); }
  }

  function start(made) {
    var Ctx = window.AudioContext || window.webkitAudioContext, ctx = made || new Ctx(); // made inside the press: iOS needs that
    var r = rec = { ctx: ctx, down: true, at: Date.now(), last: '', changed: 0, clock: 0, pend: [], n: 0 };
    mic.classList.add('on');
    say('Зачекайте…', '');
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      if (rec !== r) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      var node = ctx.createScriptProcessor(4096, 1, 1);
      r.stream = stream;
      r.node = node;
      node.onaudioprocess = function (e) {
        if (rec !== r) return;
        if (!r.open) { r.open = true; if (!r.live) say('Слухаю…', 'Кажіть'); }
        feed(r, e.inputBuffer.getChannelData(0), ctx.sampleRate);
      };
      ctx.createMediaStreamSource(stream).connect(node);
      node.connect(ctx.destination);
      ctx.resume();
      // a spoken command ends by itself; a tap that was already released keeps listening (listenOn set its own limit)
      if (!r.live) r.limit = setTimeout(function () { if (rec === r) stop(); }, 20000);
    }).catch(function (e) {
      if (rec !== r) return;
      var byAsk = r.asked;
      rec = null; mic.classList.remove('on'); ctx.close();
      clearTimeout(r.limit); clearInterval(r.watch);
      if (r.live) { if (lock) { lock.release(); lock = null; } sermon = null; capture(''); appOff(); tell(); }
      // asked from the TV without a tap: a tap may be all the browser needs
      if (byAsk) askForTap(); else say('Голос', 'Мікрофон недоступний (' + e.name + '). Дозвольте його в браузері.');
    });
  }
  function feed(r, input, rate) {
    var step = rate / 16000, out = new Float32Array(Math.floor(input.length / step));
    for (var i = 0; i < out.length; i++) {
      var a = Math.floor(i * step), z = Math.max(a + 1, Math.floor((i + 1) * step)), s = 0;
      for (var j = a; j < z; j++) s += input[j] || 0;
      out[i] = s / (z - a);
    }
    r.clock += out.length / 16000;
    worker.postMessage({ type: 'audio', pcm: out, at: r.clock }, [out.buffer]);
  }
  function stop() {
    var r = rec;
    if (!r) return;
    rec = null;
    mic.classList.remove('on');
    clearTimeout(r.limit);
    if (r.node) r.node.disconnect();
    if (r.stream) r.stream.getTracks().forEach(function (t) { t.stop(); });
    r.ctx.close();
    if (r.live) {
      clearInterval(r.watch);
      if (lock) { lock.release(); lock = null; }
      sermon = null;
      capture('');
      appOff();
      card.hidden = true;
      tail = doc;
      if (doc.lines.length) transcript();
      tell();
    } else commandId = ids + 1;
    worker.postMessage({ type: 'end', id: ++ids });
  }

  mic.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    if (!ready) { load().catch(function () {}); return; }
    wanted++;
    if (waiting) { waiting = false; tell(); }
    if (rec) { stop(); return; }
    try { mic.setPointerCapture(e.pointerId); } catch (x) {}
    start();
  });
  function release() {
    if (!rec) return;
    var r = rec;
    r.down = false;
    if (Date.now() - r.at > 500) setTimeout(function () { if (rec === r) stop(); }, 300); // held: ends on release, after the last syllable
    else listenOn(); // a tap: listen until the next tap
  }
  mic.addEventListener('pointerup', release);
  mic.addEventListener('pointercancel', release);
  mic.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  window.__voice = { heard: function (t) { return load().then(function () { heard(t); }); }, sermon: follow }; // for the browser checks
})();
