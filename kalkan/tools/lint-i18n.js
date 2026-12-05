'use strict';
// i18n lint: English is the source language. Checks (no network needed):
//   1. no Turkish text left inside string literals of src/**/*.js (except src/data and src/locales); add `// i18n-ok` on a line to skip it
//   2. every tx('English text', vars) / ctx.x(gid, 'English text', vars) call uses a plain string literal (no ${} interpolation, use {vars})
//   3. every such English text has a Turkish translation in src/locales/x-tr/*.js (missing = error, stale/unused = warning)
// Usage: node tools/lint-i18n.js [path-substring ...]
const fs = require('fs');
const path = require('path');
const { loadX } = require('../src/i18n');

const root = path.join(__dirname, '..', 'src');
const TR_CHARS = /[çğıöşüÇĞİÖŞÜ]/;
const TR_WORDS = /\b(sunucu|kullanıcı|kullanici|mesaj|dosya|yetkili|lütfen|lutfen|değil|degil|için|icin|tamam|başarı|hata oluştu|bulunamadı|kapalı|kapali|açık|iptal|hesap|davet|kanal|süre|hayır|hayir|evet|yeniden|başarısız|basarisiz|engellendi|eklendi|silindi)\b/i;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name === 'locales' || e.name === 'data') continue; walk(p, out); } else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

// Splits source into string literals (with line numbers), skipping comments. Good enough for lint; not a full JS parser.
function scan(src) {
  const strings = [];
  let i = 0, line = 1;
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '\n') { line++; i++; continue; }
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; } i += 2; continue; }
    if (c === '\'' || c === '"' || c === '`') {
      const q = c, start = i, startLine = line;
      const inner = [];
      i++;
      let body = '';
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') { body += src[i] + (src[i + 1] || ''); if (src[i + 1] === '\n') line++; i += 2; continue; }
        if (src[i] === '\n') { if (q !== '`') break; line++; }
        if (q === '`' && src[i] === '$' && src[i + 1] === '{') { // skip the interpolation (balanced braces), but remember it
          let depth = 1; body += '${'; i += 2;
          const innerStart = i, innerLine = line;
          while (i < n && depth) { if (src[i] === '{') depth++; else if (src[i] === '}') depth--; if (src[i] === '\n') line++; if (depth) body += src[i]; i++; }
          body += '}';
          for (const st of scan(src.slice(innerStart, i - 1))) inner.push({ ...st, start: st.start + innerStart, end: st.end + innerStart, line: st.line + innerLine - 1 }); // strings inside ${...}
          continue;
        }
        body += src[i]; i++;
      }
      i++;
      strings.push({ q, body, line: startLine, start, end: i }, ...inner);
      continue;
    }
    // regex literal: skip so quotes inside do not confuse us (heuristic: "/" after ( , = : [ ! & | ? { } ; return)
    if (c === '/') {
      let j = start0(src, i);
      if (j) { i = j; continue; }
    }
    i++;
  }
  return strings;
}
function start0(src, i) {
  let k = i - 1;
  while (k >= 0 && (src[k] === ' ' || src[k] === '\t')) k--;
  const prev = src[k];
  const word = /[a-z]/.test(prev || '') ? /([a-z]+)$/.exec(src.slice(Math.max(0, k - 10), k + 1)) : null;
  const ok = !prev || '(,=:[!&|?{};\n'.includes(prev) || (word && ['return', 'typeof'].includes(word[1]));
  if (!ok) return 0;
  let j = i + 1, cls = false;
  while (j < src.length) {
    const c = src[j];
    if (c === '\n') return 0;
    if (c === '\\') { j += 2; continue; }
    if (c === '[') cls = true; else if (c === ']') cls = false; else if (c === '/' && !cls) { j++; while (/[a-z]/.test(src[j] || '')) j++; return j; }
    j++;
  }
  return 0;
}

function lint(filters = []) {
  const errors = [], warnings = [];
  const { map: XTR } = loadX();
  const used = new Set();
  for (const f of walk(root)) {
    const rel = path.relative(path.join(root, '..'), f);
    if (filters.length && !filters.some((x) => rel.includes(x))) continue;
    const src = fs.readFileSync(f, 'utf8');
    const lines = src.split('\n');
    const strings = scan(src);
    for (const s of strings) {
      const text = lines[s.line - 1] || '';
      if (/i18n-ok/.test(text)) continue;
      if ((TR_CHARS.test(s.body) || TR_WORDS.test(s.body))) errors.push(`${rel}:${s.line}: Turkish text in code, use ctx.x(...) with English source: ${JSON.stringify(s.body.slice(0, 70))}`);
    }
    // tx('text') / x(gid, 'text') / ctx.x(gid, 'text') calls: the text must be one plain string literal
    for (const { re, arg } of [{ re: /(?:^|[^\w.$])(?:ctx\.)?x\(/g, arg: 1 }, { re: /(?:^|[^\w.$])tx\(/g, arg: 0 }]) {
      let m;
      while ((m = re.exec(src))) {
        const open = m.index + m[0].length;
        let p = open;
        const line = src.slice(0, m.index).split('\n').length;
        if (arg === 1) {
          let depth = 0, k = open, inStr = null;
          for (; k < src.length; k++) {
            const c = src[k];
            if (inStr) { if (c === '\\') k++; else if (c === inStr) inStr = null; continue; }
            if (c === '\'' || c === '"' || c === '`') { inStr = c; continue; }
            if ('([{'.includes(c)) depth++;
            else if (')]}'.includes(c)) { if (depth === 0) break; depth--; }
            else if (c === ',' && depth === 0) break;
          }
          if (src[k] !== ',') continue;
          p = k + 1;
        }
        const lit = strings.find((s2) => s2.start >= p && /^\s*$/.test(src.slice(p, s2.start)));
        if (!lit) { warnings.push(`${rel}:${line}: text is not a literal (cannot be checked)`); continue; }
        if (lit.q === '`' && lit.body.includes('${')) { errors.push(`${rel}:${line}: text must not use \${} interpolation, use {name} placeholders + vars`); continue; }
        // text must be the whole argument (no concatenation)
        const after = src.slice(lit.end).match(/^\s*(.)/);
        if (after && after[1] !== ',' && after[1] !== ')') { errors.push(`${rel}:${line}: text must be one plain string literal (no concatenation)`); continue; }
        let body;
        try { body = lit.q === '`' ? lit.body.replace(/\\`/g, '`') : JSON.parse(lit.q === '"' ? `"${lit.body}"` : `"${lit.body.replace(/\\'/g, '\'').replace(/"/g, '\\"')}"`); } catch { body = lit.body; }
        used.add(body);
        if (XTR[body] === undefined) errors.push(`${rel}:${line}: missing Turkish translation in src/locales/x-tr/: ${JSON.stringify(body.slice(0, 70))}`);
        else {
          const ph = (t) => (t.match(/\{\w+\}/g) || []).sort().join();
          if (ph(body) !== ph(XTR[body])) errors.push(`${rel}:${line}: placeholders differ between English and Turkish: ${JSON.stringify(body.slice(0, 60))}`);
        }
      }
    }
  }
  // texts that are only reachable through a variable (label tables, tx(LABEL[k])) count as used when the same literal appears anywhere in the source
  if (!filters.length) for (const f of walk(root)) for (const s2 of scan(fs.readFileSync(f, 'utf8'))) used.add(s2.body.replace(/\\(n|'|`|\\)/g, (m, c) => (c === 'n' ? '\n' : c)));
  if (!filters.length) for (const k of Object.keys(XTR)) if (!used.has(k)) warnings.push(`unused Turkish translation: ${JSON.stringify(k.slice(0, 70))}`);
  return { errors, warnings };
}

module.exports = { lint, scan };

if (require.main === module) {
  const { errors, warnings } = lint(process.argv.slice(2));
  for (const w of warnings) console.log(`  ! ${w}`);
  for (const e of errors) console.log(`  ✗ ${e}`);
  console.log(errors.length ? `${errors.length} error(s), ${warnings.length} warning(s)` : `i18n OK (${warnings.length} warning(s))`);
  process.exit(errors.length ? 1 : 0);
}
