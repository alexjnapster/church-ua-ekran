// KIOSK-BIBLE-NUMBERS-01: the same words under another edition's numbers. With CHURCHUA=path-to-the-Church-UA-repo (and bun) every
// verse is also compared with its src/lib/bible/translation-numbering.ts.   node tools/numbering-check.js assets/www
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const WWW = path.resolve(process.argv[2] || 'assets/www'), src = fs.readFileSync(WWW + '/app.js', 'utf8');
global.window = global; eval(fs.readFileSync(WWW + '/books.js', 'utf8'));
const moved = new Function(src.slice(src.indexOf('  var NUM = {'), src.indexOf('  // a reference written for one edition')) + '; return moved;')();
const fail = [], is = (f, t, b, c, v, want) => { const g = moved(f, t, b, c, v).join(':'); if (g !== want) fail.push(`${f} ${b} ${c}:${v} → ${t}: ${g}, not ${want}`); };
is('UBIO', 'SYNOD', 'PSA', 23, 1, '22:1'); is('UBIO', 'NRT', 'PSA', 119, 105, '118:105'); is('UBIO', 'local-kjv', 'PSA', 51, 3, '51:1'); is('UBIO', 'web', 'PSA', 22, 2, '22:1');
is('SYNOD', 'UBIO', 'PSA', 22, 1, '23:1'); is('SYNOD', 'local-kjv', 'PSA', 50, 3, '51:1'); is('UBIO', 'SYNOD', 'ROM', 16, 25, '14:24'); is('UBIO', 'local-kjv', 'JHN', 3, 16, '3:16'); is('UBIO', 'TNHR', 'PSA', 22, 1, '22:1');
const kjv = new Function(src.slice(src.indexOf('  function kjvText('), src.indexOf("  var BIB = store.get")) + '; return kjvText;')();
if (kjv('A {good} word. {word: or, saying} {good: Heb. fair}') !== 'A good word.') fail.push('the margin notes of King James');
if (process.env.CHURCHUA) {
  const g = process.env.CHURCHUA + '/kjv-compare.tmp.ts', all = []; for (const b of Object.keys(window.BIBLE_COUNTS)) for (const f of fs.readdirSync(process.env.CHURCHUA + '/public/bible/local-kjv/' + b)) all.push(JSON.parse(fs.readFileSync(process.env.CHURCHUA + '/public/bible/local-kjv/' + b + '/' + f)));
  fs.writeFileSync('/tmp/kjv.json', JSON.stringify(all)); fs.writeFileSync(g, `import { localKjvForDisplay } from "./src/lib/bible/strip-note-marks"; import { readFileSync } from "fs"; console.log(JSON.stringify(JSON.parse(readFileSync("/tmp/kjv.json","utf8")).map((c: any) => localKjvForDisplay(c).verses.map((v: any) => v.text))))`);
  let k; try { k = JSON.parse(execFileSync('bun', [g], { maxBuffer: 1e9 })); } finally { fs.unlinkSync(g); }
  let n = 0; all.forEach((c, i) => c.verses.forEach((v, j) => { n++; if (kjv(v.text) !== k[i][j]) fail.push('King James ' + c.book + ' ' + c.chapter + ':' + v.verse + ' ' + kjv(v.text)); })); console.log('King James verses compared ' + n);
  const list = []; for (const t of ['SYNOD', 'local-kjv', 'web', 'bbe', 'UTT', 'PHIL', 'GYZ', 'UKRK', 'UMT']) for (const b of ['PSA', '1SA', '3JN', 'ROM', 'DAN', 'JOB', 'JHN']) { if (t === 'UTT' && b !== 'PSA') continue; window.BIBLE_COUNTS[b].forEach((n, c) => { for (let v = 1; v <= n; v++) list.push(['UBIO', t, b, c + 1, v], [t, 'UBIO', b, c + 1, v]); }); }
  fs.writeFileSync('/tmp/num.json', JSON.stringify(list));
  const f = process.env.CHURCHUA + '/num-compare.tmp.ts'; let out;
  fs.writeFileSync(f, `import { convertPassage } from "./src/lib/bible/translation-numbering"; import { readFileSync } from "fs"; console.log(JSON.stringify(JSON.parse(readFileSync("/tmp/num.json","utf8")).map((x: any) => { const p = convertPassage(x[0], x[1], x[2], { chapter: x[3], verse: x[4] }); return p.chapter + ":" + p.verse; })))`);
  try { out = JSON.parse(execFileSync('bun', [f], { maxBuffer: 1e8 })); } finally { fs.unlinkSync(f); }
  list.forEach((x, i) => is(...x, out[i])); console.log('compared ' + list.length);
}
if (fail.length) { console.log('✗ ' + fail.length + '\n✗ ' + fail.slice(0, 25).join('\n✗ ')); process.exit(1); }
console.log('numbering: psalms and moved verses in other editions OK');
