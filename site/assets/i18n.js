// English / Türkçe for the whole site. English text lives in the HTML; this file swaps in Turkish when it is chosen.
// Elements: data-i18n="key" (text), data-i18n-attr="placeholder:key;aria-label:key2" (attributes).
(() => {
  const KEY = 'gigglo_lang';
  const dicts = { tr: {} };
  const subs = [];
  let lang = 'en';
  const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const write = (v) => { try { localStorage.setItem(KEY, v); } catch { /* private window: fine */ } };
  const initial = () => { const s = read(); if (s === 'en' || s === 'tr') return s; return /^tr\b/i.test(navigator.language || '') ? 'tr' : 'en'; };

  function apply(root = document) {
    document.documentElement.lang = lang;
    for (const el of root.querySelectorAll('[data-i18n]')) {
      if (el.dataset.en === undefined) el.dataset.en = el.textContent;
      el.textContent = lang === 'en' ? el.dataset.en : dicts.tr[el.dataset.i18n] ?? el.dataset.en;
    }
    for (const el of root.querySelectorAll('[data-i18n-attr]')) {
      for (const pair of el.dataset.i18nAttr.split(';')) {
        const [attr, key] = pair.split(':');
        if (!attr || !key) continue;
        const k = `data-en-${attr}`;
        if (!el.hasAttribute(k)) el.setAttribute(k, el.getAttribute(attr) || '');
        el.setAttribute(attr, lang === 'en' ? el.getAttribute(k) : dicts.tr[key] ?? el.getAttribute(k));
      }
    }
    for (const b of document.querySelectorAll('[data-lang-btn]')) b.setAttribute('aria-pressed', String(b.dataset.langBtn === lang));
    const t = document.querySelector('title[data-i18n]');
    if (t) document.title = lang === 'en' ? t.dataset.en ?? t.textContent : dicts.tr[t.dataset.i18n] ?? t.dataset.en;
  }

  const api = {
    get lang() { return lang; },
    add(l, d) { Object.assign(dicts[l] ||= {}, d); },
    /** Pick the right language out of {en, tr} (module titles from the server) or look up a dictionary key. */
    pick(v) { if (v && typeof v === 'object') return v[lang] ?? v.en ?? ''; return lang === 'en' ? String(v ?? '') : dicts.tr[v] ?? String(v ?? ''); },
    t(key, fallback) { return lang === 'en' ? fallback ?? key : dicts.tr[key] ?? fallback ?? key; },
    set(l) { if (l !== 'en' && l !== 'tr') return; lang = l; write(l); apply(); for (const f of subs) f(l); },
    onChange(f) { subs.push(f); },
    apply,
    init() {
      lang = initial();
      for (const b of document.querySelectorAll('[data-lang-btn]')) b.addEventListener('click', () => api.set(b.dataset.langBtn));
      apply();
    },
  };
  window.GI18n = api;
})();
