/* tinyasr in a worker (the model files are in model/, GPL-3.0-or-later). Messages: init, lang, audio, end. */
let x, M = 0, S = 0;
const mem = () => new Uint8Array(x.memory.buffer);
const str = p => { if (!p) return ''; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); };
const put = b => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; };
let words = [], open = [], lang = 'uk';
// «Точніше»: a wider second pass that also leans towards the words on the screen (context), at some cost in speed
let beam = 1, context = '';
function lean() {
  if (!S || !x.tinyasr_session_set_context) return;
  const c = context ? put(new TextEncoder().encode(context + '\0')) : null;
  x.tinyasr_session_set_context(S, 0, c ? c[0] : 0, 0, 3);
  if (c) x.tinyasr_dealloc(c[0], c[1]);
}
function take(r) {
  for (const e of JSON.parse(str(r) || '[]')) {
    if (e.type === 'commit') { words.push(...e.words); open = []; }
    else if (e.type === 'replace') { words = e.words; open = []; }
    else if (e.type === 'partial') open = e.open.concat(e.tail);
  }
  return words.concat(open).map(w => w.text).join(' ');
}
function start() {
  const l = put(new TextEncoder().encode(lang + '\0')), err = x.tinyasr_alloc(512);
  S = x.tinyasr_session_new(M, l[0], x.tinyasr_clock(), beam, 0, err, 512);
  if (!S) throw new Error(str(err));
  x.tinyasr_dealloc(l[0], l[1]); x.tinyasr_dealloc(err, 512); words = []; open = [];
  if (context) lean();
}
function push(a) {
  const p = x.tinyasr_alloc(a.length * 4);
  new Float32Array(x.memory.buffer, p, a.length).set(a);
  const t = take(x.tinyasr_session_push(S, p, a.length));
  x.tinyasr_dealloc(p, a.length * 4); return t;
}
function finish() {
  if (!S) return '';
  const t = take(x.tinyasr_session_finish(S)); x.tinyasr_session_free(S); S = 0; return t;
}
onmessage = async ev => {
  const m = ev.data;
  try {
    if (m.type === 'init') {
      const wasm = WebAssembly.validate(m.relaxed) ? m.relaxed : m.plain;
      x = (await WebAssembly.instantiate(wasm, { env: { now: () => performance.now() / 1000 } })).instance.exports;
      const a = put(new Uint8Array(m.model)), v = put(new Uint8Array(m.vad)), err = x.tinyasr_alloc(512);
      M = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 512);
      if (!M) throw new Error(str(err));
      x.tinyasr_dealloc(a[0], a[1]); x.tinyasr_dealloc(v[0], v[1]); x.tinyasr_dealloc(err, 512);
      postMessage({ type: 'ready' });
    } else if (m.type === 'context') {
      const b = m.precise ? 4 : 1;
      context = m.precise ? String(m.text || '').slice(0, 600) : '';
      if (b !== beam) { beam = b; finish(); } else lean();
    } else if (m.type === 'lang') {
      finish(); lang = m.lang;
    } else if (m.type === 'audio') {
      if (!S) start();
      postMessage({ type: 'text', text: push(m.pcm), at: m.at });
    } else if (m.type === 'end') {
      const text = finish();
      postMessage({ type: 'phrase', text, id: m.id });
    }
  } catch (e) { postMessage({ type: 'error', text: String(e && e.message || e) }); }
};
