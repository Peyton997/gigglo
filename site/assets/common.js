// Shared by every page: icons, language, the mobile menu, scroll reveal, toasts and the small "who am I" call for the header.
(() => {
  GI18n.add('tr', {
    'nav.features': 'Özellikler', 'nav.security': 'Güvenlik', 'nav.commands': 'Komutlar', 'nav.dashboard': 'Panel', 'nav.add': 'Discord\'a ekle', 'nav.add.short': 'Ekle',
    'nav.menu': 'Menü', 'foot.line': 'Eğlence, müzik, ticket, moderasyon ve koruma tek botta.', 'foot.commands': 'Komutlar', 'foot.dashboard': 'Panel', 'foot.terms': 'Kullanım Şartları',
    'foot.privacy': 'Gizlilik', 'foot.support': 'Destek', 'foot.note': 'Gigglo, Discord ile bağlantılı veya Discord tarafından onaylanmış değildir.',
  });

  const toasts = document.createElement('div');
  toasts.className = 'toasts';
  toasts.setAttribute('role', 'status');
  toasts.setAttribute('aria-live', 'polite');
  document.body.append(toasts);

  window.GUI = {
    toast(message, kind = 'ok', ms = 3800) {
      const el = document.createElement('div');
      el.className = `toast ${kind}`;
      el.append(GIcons.svg(kind === 'ok' ? 'check' : 'circle-alert', 18), document.createTextNode(String(message)));
      toasts.append(el);
      setTimeout(() => el.remove(), ms);
    },
    /** Build an element: h('div', {class: 'x'}, child, 'text'). Text is always inserted as text, never as markup. */
    h(tag, attrs, ...kids) {
      const el = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs || {})) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else el.setAttribute(k, v === true ? '' : v);
      }
      for (const kid of kids.flat()) { if (kid == null || kid === false) continue; el.append(kid instanceof Node ? kid : document.createTextNode(String(kid))); }
      return el;
    },
    async json(url, opts) {
      const r = await fetch(url, { credentials: 'same-origin', ...opts });
      let data = null;
      try { data = await r.json(); } catch { /* not json */ }
      if (!r.ok) { const e = new Error(data?.error || `http_${r.status}`); e.status = r.status; e.data = data; throw e; }
      return data;
    },
    fmt(n) { try { return new Intl.NumberFormat(GI18n.lang === 'tr' ? 'tr-TR' : 'en-US', { notation: n >= 100000 ? 'compact' : 'standard' }).format(n); } catch { return String(n); } },
  };

  const nav = document.querySelector('.nav');
  const burger = document.querySelector('.nav-burger');
  burger?.addEventListener('click', () => {
    const open = nav.dataset.open !== 'true';
    nav.dataset.open = String(open);
    burger.setAttribute('aria-expanded', String(open));
  });
  document.querySelectorAll('.drawer a').forEach((a) => a.addEventListener('click', () => { nav.dataset.open = 'false'; burger?.setAttribute('aria-expanded', 'false'); }));

  GIcons.hydrate();
  GI18n.init();

  const items = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => { for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }, { threshold: 0.12 });
    items.forEach((el) => io.observe(el));
  } else items.forEach((el) => el.classList.add('in'));

  // Header: show the Support link only when the owner configured one.
  if (document.querySelector('[data-support]')) {
    GUI.json('/api/me').then((me) => { if (me.support) document.querySelectorAll('[data-support]').forEach((a) => { a.href = me.support; a.hidden = false; }); }).catch(() => {});
  }
})();
