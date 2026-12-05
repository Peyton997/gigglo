'use strict';
// Multi-language text. English is the source language and the default; Turkish is the only translation.
// (Azerbaijani falls back to English.)
//
// Two mechanisms:
//   1) ctx.x(gid, 'English source text with {vars}', { vars })   <- use this in all modules.
//      The English literal IS the key. Turkish lives in src/locales/x-tr/<module>.js as { 'English source text': 'Türkçe metin' }.
//      All files in that folder are merged automatically, so each module owns its own file and nothing conflicts.
//      Inside handlers (router / event wrappers set the server for you) the short form tx('English text {n}', { n }) is used.
//   2) ctx.t(gid, 'err.noPerm', vars)   <- shared error / privacy messages with catalog keys (locales/en.js, locales/tr.js).
const fs = require('fs');
const { AsyncLocalStorage } = require('async_hooks');
const path = require('path');
const tr = require('./locales/tr');
const en = require('./locales/en');
const az = require('./locales/az');

const LOCALES = { en, tr, az };
const DEFAULT_LOCALE = 'en';
const SUPPORTED = ['en', 'tr'];

function format(text, vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
}

/** Loads src/locales/x-tr/*.js and merges them. The same key with two different translations is a bug and throws. */
function loadX(dir = path.join(__dirname, 'locales', 'x-tr')) {
  const out = Object.create(null);
  const from = Object.create(null);
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort(); } catch { return { map: out, from }; }
  for (const f of files) {
    const cat = require(path.join(dir, f));
    for (const [k, v] of Object.entries(cat)) {
      if (k in out && out[k] !== v) throw new Error(`i18n: "${k}" has two different Turkish translations (${from[k]} and ${f})`);
      out[k] = v;
      from[k] = f;
    }
  }
  return { map: out, from };
}
const X = loadX();

/** Normalizes anything ('tr', 'az', undefined, 'tr-TR') to a supported locale. */
const normalize = (l) => (String(l || '').toLowerCase().startsWith('tr') ? 'tr' : 'en');

/** x(locale, 'English text {n}', { n: 3 }). Missing Turkish falls back to the English source text. */
function x(locale, en, vars) {
  const text = normalize(locale) === 'tr' && X.map[en] !== undefined ? X.map[en] : en;
  return format(text, vars);
}

// Implicit locale: ctx.runIn(gid, fn) (called by the router and the event wrappers) stores the server for the whole async call chain,
// so modules can simply write tx('English text {n}', { n }) without passing a guild id around. No store = English.
const als = new AsyncLocalStorage();
const runWith = (getLocale, fn) => als.run({ getLocale }, fn);
function currentLocale() {
  const s = als.getStore();
  if (!s) return DEFAULT_LOCALE;
  try { return normalize(s.getLocale()); } catch { return DEFAULT_LOCALE; }
}
const tx = (en, vars) => x(currentLocale(), en, vars);

function t(locale, key, vars) {
  const l = normalize(locale);
  const cat = LOCALES[l] || LOCALES[DEFAULT_LOCALE];
  const text = cat[key] ?? LOCALES[DEFAULT_LOCALE][key] ?? LOCALES.tr[key] ?? key;
  return format(text, vars);
}

const has = (locale, key) => !!(LOCALES[locale] && LOCALES[locale][key] !== undefined);
const available = () => SUPPORTED.slice();

module.exports = { t, x, tx, runWith, currentLocale, has, available, format, normalize, loadX, XTR: X.map, LOCALES, DEFAULT_LOCALE, SUPPORTED };
