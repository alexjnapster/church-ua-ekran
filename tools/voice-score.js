// How well does the recogniser hear a recording? Runs the speech engine on it directly (no browser, same chunks and
// phrase breaks as voice.js), so two runs of the same code give the same numbers. Recordings and the words they hold are
// private: pass their paths, never commit them.
//   node tools/voice-score.js sound.f32 words.json        sound: 16 kHz mono float32 (ffmpeg -f f32le -ac 1 -ar 16000)
//   speed: times faster than the sound on this machine; slowestMs: the longest one piece of sound held the engine up
//   words.json: {"slides":[["line", …], …]}   CONTEXT=none|slide|wrong:<words.json>  SCORE=1.5  VERBOSE=1
const fs = require('fs'), path = require('path'), M = require('../voice/match.js');
const MODEL = process.env.MODEL || path.join(__dirname, '../voice/model');
(async () => {
  const pcm = new Float32Array(new Uint8Array(fs.readFileSync(process.argv[2])).buffer);
  const slides = JSON.parse(fs.readFileSync(process.argv[3])).slides.map(s => M.slideText(s).text);
  const read = f => { const b = fs.readFileSync(path.join(MODEL, f)); return b[0] === 0x1f && b[1] === 0x8b ? require('zlib').gunzipSync(b) : b; };
  let clock = 0;
  const x = (await WebAssembly.instantiate(read('tinyasr-relaxed.wasm'), // the engine paces its second pass by the clock: it is given the time in the recording, so runs repeat
    { env: { now: () => process.env.REAL ? performance.now() / 1000 : clock } })).instance.exports;
  const mem = () => new Uint8Array(x.memory.buffer);
  const put = b => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; };
  const cstr = s => put(new TextEncoder().encode(s + '\0'));
  const str = p => { if (!p) return ''; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); };
  const a = put(read('model.bin')), v = put(read('vad.bin')), err = x.tinyasr_alloc(512);
  const model = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 512); if (!model) throw new Error(str(err));
  const mode = process.env.CONTEXT || 'none', score = +(process.env.SCORE || 0);
  const other = mode.startsWith('wrong:') ? JSON.parse(fs.readFileSync(mode.slice(6))).slides.map(s => M.slideText(s).text) : null;
  let S = 0, words = [], open = [], at = 0, slide = 0;
  const start = () => {
    const l = cstr('uk'), e = x.tinyasr_alloc(512);
    S = x.tinyasr_session_new(model, l[0], x.tinyasr_clock(), +(process.env.BEAM || 1), +(process.env.LOWCPU || 0), e, 512); words = []; open = [];
    context();
  };
  const context = () => {
    if (!S || mode === 'none') return;
    const from = other || slides, c = cstr([from[slide], from[slide + 1] || ''].join(' '));
    x.tinyasr_session_set_context(S, 0, c[0], 0, score);
  };
  const take = r => {
    for (const e of JSON.parse(str(r) || '[]')) {
      if (e.type === 'commit') { words.push(...e.words); open = []; } else if (e.type === 'replace') { words = e.words; open = []; } else if (e.type === 'partial') open = e.open.concat(e.tail);
    }
    return words.concat(open).map(w => w.text).join(' ');
  };
  const all = [], turns = [], began = performance.now();
  let slowest = 0;
  let last = '', changed = 0, from = 0, since = [], count = 0;
  const STEP = 1365; // 4096 samples at 48 kHz
  for (let i = 0; i < pcm.length; i += STEP) {
    clock = i / 16000;
    if (!S) start();
    const part = pcm.subarray(i, i + STEP), p = x.tinyasr_alloc(part.length * 4);
    new Float32Array(x.memory.buffer, p, part.length).set(part);
    const t0 = performance.now(), text = take(x.tinyasr_session_push(S, p, part.length));
    slowest = Math.max(slowest, performance.now() - t0); x.tinyasr_dealloc(p, part.length * 4);
    at = (i + part.length) / 16000;
    if (text !== last) { last = text; changed = at; }
    // the slide turns as voice.js turns it
    const said = since.concat(text.split(/\s+/).filter(Boolean)), recent = said.slice(-15).join(' '), next = slides[slide + 1];
    if (next && at >= count && (M.begun(recent, slides[slide], next) || M.ending(recent, slides[slide], said.join(' ')))) {
      turns.push(+at.toFixed(1)); slide++; since = []; last = ''; changed = at; from = at; count = at + 1.5; x.tinyasr_session_finish(S); all.push(text); x.tinyasr_session_free(S); S = 0; continue;
    }
    if (last && (at - changed > 1.3 || at - from > 30)) {
      const full = take(x.tinyasr_session_finish(S)); x.tinyasr_session_free(S); S = 0;
      if (process.env.VERBOSE) console.log('phrase', from.toFixed(1), '-', at.toFixed(1), words.map(w => w.text + '@' + (from + w.start).toFixed(0)).join(' '));
      all.push(full); since = since.concat(full.split(/\s+/).filter(Boolean)); last = ''; from = at;
    }
  }
  if (S) all.push(take(x.tinyasr_session_finish(S)));
  // words of the slides reached, found in order among the words heard
  const norm = s => s.toLowerCase().replace(/[\u0300-\u036f](?<!\u0306|\u0308)/g, '').replace(/[’ʼ'`]/g, '').replace(/[ії]/g, 'и').replace(/є/g, 'е').replace(/ґ/g, 'г').replace(/[^0-9a-zа-щъыьэюяё]+/g, ' ').trim().split(' ').filter(Boolean);
  const want = norm(slides.slice(0, +(process.env.SLIDES || slides.length)).join(' ')), got = norm(all.join(' '));
  const row = new Array(got.length + 1).fill(0);
  for (const w of want) { let d = 0; got.forEach((g, j) => { const up = row[j + 1]; row[j + 1] = w === g ? d + 1 : Math.max(up, row[j]); d = up; }); }
  console.log(JSON.stringify({ context: mode.split(':')[0], score, right: row[got.length], of: want.length, heard: got.length, turns, speed: +(pcm.length / 16 / (performance.now() - began)).toFixed(1), slowestMs: Math.round(slowest) }));
  if (process.env.VERBOSE) console.log(all.join(' | '));
})();
