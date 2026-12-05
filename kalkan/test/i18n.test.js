'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { x, t, loadX, normalize } = require('../src/i18n');
const { lint, scan } = require('../tools/lint-i18n');
const { makeCtx } = require('./helpers');

test('x(): English is the source, Turkish comes from the catalog, placeholders are filled', () => {
  assert.equal(x('en', 'Hello {name}', { name: 'Ali' }), 'Hello Ali');
  assert.equal(x('tr', 'Hello {name}', { name: 'Ali' }), 'Hello Ali', 'no Turkish entry yet: falls back to the English source');
  assert.equal(normalize('tr-TR'), 'tr');
  assert.equal(normalize('az'), 'en');
  assert.equal(normalize(undefined), 'en');
});

test('ctx.x / ctx.t follow the server language; English is the default', () => {
  const h = makeCtx({ locale: 'en' });
  try {
    const gid = '800000000000000001';
    assert.equal(h.ctx.localeOf(gid), 'en');
    assert.match(h.ctx.t(gid, 'err.noPerm'), /not allowed/);
    h.ctx.gcfg(gid).locale = 'tr';
    assert.equal(h.ctx.localeOf(gid), 'tr');
    assert.match(h.ctx.t(gid, 'err.noPerm'), /yetkin yok/);
    assert.equal(h.ctx.x('tr', 'plain {a}', { a: 1 }), 'plain 1');
    assert.equal(h.ctx.x(gid, 'plain {a}', { a: 1 }), 'plain 1');
    h.ctx.gcfg(gid).locale = 'az';
    assert.match(h.ctx.t(gid, 'err.noPerm'), /not allowed/, 'Azerbaijani falls back to English');
  } finally { h.cleanup(); }
});

test('every catalog key exists in English and Turkish with the same placeholders', () => {
  const en = require('../src/locales/en');
  const tr = require('../src/locales/tr');
  const ph = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join();
  for (const k of Object.keys(en)) { assert.ok(tr[k] !== undefined, `tr missing: ${k}`); assert.equal(ph(en[k]), ph(tr[k]), k); }
  for (const k of Object.keys(tr)) assert.ok(en[k] !== undefined, `en missing: ${k}`);
});

test('loadX merges the per-module files and rejects conflicting duplicates', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtr-'));
  fs.writeFileSync(path.join(dir, 'a.js'), "module.exports = { 'Hi': 'Selam', 'Same': 'Aynı' };");
  fs.writeFileSync(path.join(dir, 'b.js'), "module.exports = { 'Same': 'Aynı', 'Bye': 'Hoşça kal' };");
  assert.deepEqual({ ...loadX(dir).map }, { Hi: 'Selam', Same: 'Aynı', Bye: 'Hoşça kal' });
  fs.writeFileSync(path.join(dir, 'c.js'), "module.exports = { 'Hi': 'Merhaba' };");
  assert.throws(() => loadX(dir), /two different Turkish translations/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('lint scanner: finds string literals, skips comments and regex literals', () => {
  const src = "const a = 'x'; // 'yorum'\n/* 'blok' */ const r = /['\"]ç/; const b = `t ${a} şu`;\n";
  const s = scan(src);
  assert.deepEqual(s.map((x) => x.body), ['x', 't ${a} şu']);
  assert.deepEqual(s.map((x) => x.line), [1, 2]);
});

test('the whole source tree passes the i18n lint (no Turkish left in code, every x() text has a Turkish translation)', () => {
  const { errors } = lint();
  assert.deepEqual(errors, []);
});
