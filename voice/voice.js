/* The microphone button on the phone remote: hold and speak a command, or tap and say one phrase. What was heard is
   only suggested; one tap puts it on the screen. Loaded by remote.html through window.__remote. */
(function () {
  'use strict';
  var R = window.__remote;
  if (!R || !navigator.mediaDevices || !window.Worker || !window.DecompressionStream) return;
  var BASE = (document.currentScript && document.currentScript.src || 'voice/voice.js').replace(/[^/]*$/, '');
  // The 37 MB model lives on GitHub Pages (.github/workflows/voice-model.yml), not in Church UA; the check points it at a local copy.
  var MODEL = window.VOICE_MODEL || 'https://alexjnapster.github.io/church-ua-ekran/model/';
  var CACHE = 'voice-model-1'; // change when the model files change
  var SIZES = { 'tinyasr.wasm': 885977, 'tinyasr-relaxed.wasm': 881201, 'model.bin': 33400935, 'vad.bin': 1936861 };
  var worker = null, ready = false, loading = null, rec = null, songs = null, ids = 0;

  var css = document.createElement('style');
  css.textContent = '.vx-mic{position:fixed;z-index:9;right:max(16px,calc(50% - 262px));bottom:calc(18px + env(safe-area-inset-bottom));width:66px;height:66px;border-radius:50%;' +
    'background:#1c2340;border:1px solid rgba(255,255,255,.18);box-shadow:0 10px 30px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;' +
    'touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}' +
    '.vx-mic svg{width:28px;height:28px}.vx-mic.on{background:#c0392b;border-color:#ff8a7a}body.docked .vx-mic{bottom:calc(100px + env(safe-area-inset-bottom))}' +
    '.vx-card{position:fixed;z-index:9;left:14px;right:14px;max-width:532px;margin:0 auto;bottom:calc(96px + env(safe-area-inset-bottom));padding:14px;border-radius:20px;' +
    'background:#141a30;border:1px solid rgba(255,255,255,.14);box-shadow:0 14px 40px rgba(0,0,0,.6)}body.docked .vx-card{bottom:calc(178px + env(safe-area-inset-bottom))}' +
    '.vx-card small{display:block;color:rgba(245,241,232,.6);font-size:13px}.vx-card b{display:block;font-size:21px;margin-top:2px}' +
    '.vx-card div{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}.vx-card button{flex:1;min-height:48px;padding:8px 14px;border-radius:14px;background:rgba(255,255,255,.09)}' +
    '.vx-card button.pri{background:#e8c27a;color:#2a1d05;font-weight:800}.wrap{padding-bottom:110px}body.picking .vx-mic,body.picking .vx-card{display:none}';
  document.head.appendChild(css);
  var mic = document.createElement('button');
  mic.className = 'vx-mic';
  mic.setAttribute('aria-label', 'Голос: утримуйте й кажіть');
  mic.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  var card = document.createElement('div');
  card.className = 'vx-card';
  card.hidden = true;
  card.setAttribute('role', 'status');
  document.body.appendChild(card);
  document.body.appendChild(mic);

  function el(tag, text) { var e = document.createElement(tag); e.textContent = text; return e; }
  // buttons: [label, action, primary, keep the card open]
  function say(small, big, buttons) {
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
        if (hit) return hit.arrayBuffer().then(function (b) { step(b.byteLength); return b; });
        return fetch(url).then(function (r) {
          if (!r.ok) throw new Error(name + ' ' + r.status);
          var reader = r.body.getReader(), parts = [];
          return reader.read().then(function next(x) {
            if (!x.done) { parts.push(x.value); step(x.value.byteLength); return reader.read().then(next); }
            var blob = new Blob(parts);
            if (c && blob.size === SIZES[name]) c.put(url, new Response(blob)).catch(function () {});
            return blob.arrayBuffer();
          });
        });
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
            if (m.type === 'ready') { ready = true; say('Голос', 'Готово. Утримуйте мікрофон і кажіть.'); ok(); }
            else if (m.type === 'text') partial(m);
            else if (m.type === 'phrase') heard(m.text);
            else if (m.type === 'error') { say('Голос', 'Не вийшло: ' + m.text); no(new Error(m.text)); }
          };
          worker.postMessage({ type: 'init', plain: f[0], relaxed: f[1], model: f[2], vad: f[3] }, f);
        });
      }).catch(function (e) { loading = null; say('Голос', 'Не вдалося завантажити модель. Перевірте інтернет.'); throw e; });
    return loading;
  }

  // The screen's own songbooks, asked once: titles are matched on the phone, so a misheard word still finds the song.
  function loadSongs() {
    if (songs) return Promise.resolve(songs);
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
      var found = window.VoiceMatch.parseAll(text, { books: window.BOOKS_UA, counts: window.BIBLE_COUNTS, songs: list, translations: st.trs });
      var head = 'Почув: ' + text;
      if (!found.length) { say(head, numbered ? 'Такого номера немає' : 'Не впізнав'); return; }
      offer(head, found);
    });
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

  function partial(m) {
    if (!rec) return;
    if (m.text !== rec.last) { rec.last = m.text; rec.changed = m.at; if (m.text) say('Слухаю…', m.text); }
    // A tap listens for one phrase; a held button listens until it is let go.
    else if (!rec.down && rec.last && m.at - rec.changed > 1.3) stop();
  }

  function start() {
    var Ctx = window.AudioContext || window.webkitAudioContext, ctx = new Ctx(); // made inside the press: iOS needs that
    var r = rec = { ctx: ctx, down: true, at: Date.now(), last: '', changed: 0, clock: 0, pend: [], n: 0 };
    mic.classList.add('on');
    say('Слухаю…', '');
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      if (rec !== r) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      var node = ctx.createScriptProcessor(4096, 1, 1);
      r.stream = stream;
      r.node = node;
      node.onaudioprocess = function (e) { if (rec === r) feed(r, e.inputBuffer.getChannelData(0), ctx.sampleRate); };
      ctx.createMediaStreamSource(stream).connect(node);
      node.connect(ctx.destination);
      ctx.resume();
      r.limit = setTimeout(function () { if (rec === r) stop(); }, 20000);
    }).catch(function (e) {
      if (rec === r) { rec = null; mic.classList.remove('on'); ctx.close(); say('Голос', 'Мікрофон недоступний (' + e.name + '). Дозвольте його в браузері.'); }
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
    worker.postMessage({ type: 'end', id: ++ids });
  }

  mic.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    if (!ready) { load().catch(function () {}); return; }
    if (rec) { stop(); return; }
    try { mic.setPointerCapture(e.pointerId); } catch (x) {}
    start();
  });
  function release() {
    if (!rec) return;
    var r = rec;
    r.down = false;
    if (Date.now() - r.at > 500) setTimeout(function () { if (rec === r) stop(); }, 300); // held: ends on release, after the last syllable
  }
  mic.addEventListener('pointerup', release);
  mic.addEventListener('pointercancel', release);
  mic.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  window.__voice = { heard: function (t) { return load().then(function () { heard(t); }); } }; // for the browser check
})();
