#!/usr/bin/env node
// Older TV browsers (webOS 3, Tizen 3 and older: Chrome before 49) drop every declaration that uses var(), so the
// words would fall back to black on a dark screen. This puts a plain copy in front of each such declaration, with
// the :root defaults filled in («color: #f5f1e8; color: var(--ink)»). New engines read the second one and still
// follow themes; old ones keep the first. Declarations whose variable has no :root default stay as they are.
//   node tools/css-fallback.js in.css out.css      (build.sh and publish-web.sh run it on a copy, never the source)
'use strict';
const fs = require('fs');

function rootVars(css) {
  const vars = {};
  const m = /(^|\})\s*:root\s*\{([^}]*)\}/.exec(css);
  if (!m) return vars;
  m[2].replace(/(--[\w-]+)\s*:\s*([^;]+)/g, (_, k, v) => { vars[k] = v.trim(); });
  return vars;
}

// replaces var(--x) / var(--x, fallback) from the inside out; null when a variable has no value
function resolve(value, vars, depth) {
  if (depth > 8) return null;
  let out = value, guard = 0;
  while (out.indexOf('var(') >= 0 && guard++ < 50) {
    const i = out.lastIndexOf('var(');
    let j = i + 4, lvl = 1;
    for (; j < out.length && lvl; j++) { if (out[j] === '(') lvl++; else if (out[j] === ')') lvl--; }
    if (lvl) return null;
    const inner = out.slice(i + 4, j - 1), c = inner.indexOf(',');
    const name = (c < 0 ? inner : inner.slice(0, c)).trim(), fb = c < 0 ? null : inner.slice(c + 1).trim();
    let v = vars[name] != null ? resolve(vars[name], vars, depth + 1) : fb != null ? fb : null;
    if (v == null) return null;
    out = out.slice(0, i) + v + out.slice(j);
  }
  return out;
}

function addFallbacks(css) {
  const vars = rootVars(css);
  let added = 0;
  const out = css.replace(/([;{]\s*)([a-z-]+)(\s*:\s*)([^;{}]*var\(--[^;{}]*?)(\s*)(?=[;}])/g, (all, pre, prop, colon, value, ws) => {
    const r = resolve(value, vars, 0);
    if (r == null || r === value) return all;
    added++;
    return pre + prop + colon + r + '; ' + prop + colon + value + ws;
  });
  return { css: out, added };
}

if (require.main === module) {
  const [src, dst] = process.argv.slice(2);
  if (!src || !dst) { console.error('usage: css-fallback.js in.css out.css'); process.exit(2); }
  const r = addFallbacks(fs.readFileSync(src, 'utf8'));
  fs.writeFileSync(dst, r.css);
  console.log(`css-fallback: ${r.added} declarations got a plain copy for older TVs`);
}
module.exports = { addFallbacks, resolve, rootVars };
