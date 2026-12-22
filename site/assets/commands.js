// Command list page: searchable, grouped like /help.
GI18n.add('tr', {
  'cmd.title': 'Komutlar | Gigglo', 'cmd.eyebrow': 'Komut listesi', 'cmd.h1': 'Gigglo\'nun yapabildiği her şey',
  'cmd.p': 'Hangisini kullanmak istersen Discord\'da / yaz. Komutlar, sunucu hangi dili konuşursa konuşsun her yerde aynıdır.',
  'cmd.search': 'Komut ara', 'cmd.empty': 'Bu aramaya uyan komut yok.', 'cmd.all': 'Hepsi', 'cmd.staff': 'Yetkili', 'cmd.more': 'daha',
});
GI18n.apply();

(() => {
  const { h } = GUI;
  const list = document.getElementById('list');
  const chips = document.getElementById('chips');
  const input = document.getElementById('q');
  const emptyEl = document.getElementById('empty');
  let cats = [];
  let active = 'all';

  const norm = (s) => String(s || '').toLocaleLowerCase(GI18n.lang === 'tr' ? 'tr' : 'en');
  const matches = (c, q) => !q || norm(c.name).includes(q) || norm(c.description).includes(q) || c.subs.some((s) => norm(s).includes(q));

  function card(c) {
    const MAX = 10;
    const subs = c.subs.slice(0, MAX).map((s) => h('span', null, s));
    if (c.subs.length > MAX) subs.push(h('span', null, `+${c.subs.length - MAX} ${GI18n.t('cmd.more', 'more')}`));
    return h('article', { class: 'cmd' },
      h('div', { class: 'cmd-top' }, h('code', null, `/${c.name}`), c.locked ? h('span', { class: 'pill warn' }, GIcons.svg('lock', 12), GI18n.t('cmd.staff', 'Staff')) : null),
      c.description ? h('p', null, c.description) : null,
      subs.length ? h('div', { class: 'subs' }, subs) : null);
  }

  function render() {
    const q = norm(input.value.trim());
    chips.replaceChildren(
      h('button', { class: 'chip', type: 'button', 'aria-pressed': String(active === 'all'), onclick: () => { active = 'all'; render(); } }, GI18n.t('cmd.all', 'All')),
      ...cats.map((c) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(active === c.id), onclick: () => { active = c.id; render(); } }, `${c.emoji} ${GI18n.pick(c.name)}`, h('small', null, String(c.commands.length)))));
    const out = [];
    for (const c of cats) {
      if (active !== 'all' && active !== c.id) continue;
      const found = c.commands.filter((x) => matches(x, q));
      if (!found.length) continue;
      out.push(h('section', { class: 'cat' },
        h('div', { class: 'cat-head' }, h('h2', null, `${c.emoji} ${GI18n.pick(c.name)}`), h('p', null, GI18n.pick(c.desc))),
        h('div', { class: 'cmd-grid' }, found.map(card))));
    }
    list.replaceChildren(...out);
    emptyEl.hidden = out.length > 0;
  }

  input.addEventListener('input', render);
  GI18n.onChange(render);
  GUI.json('/api/public/commands').then((d) => { cats = d.categories || []; render(); }).catch(() => { list.replaceChildren(); emptyEl.hidden = false; });
})();
