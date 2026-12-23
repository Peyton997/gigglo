// Gigglo dashboard: log in with Discord, pick a server, then one page per module.
// Everything that comes from Discord (names, icons) is inserted as text, never as markup, and there is no inline script or style
// anywhere on the page (the CSP forbids both). Dynamic colours go through the CSSOM (el.style.setProperty).
(() => {
  'use strict';
  const { h, toast } = GUI;

  /* ------------------------------------------------------------------ text: [English, Türkçe] */
  const T = {
    'menu': ['Menu', 'Menü'],
    'login.title': ['Log in to manage Gigglo', 'Gigglo\'yu yönetmek için giriş yap'],
    'login.text': ['Sign in with Discord to set up the servers you manage. We only read your name and your server list.', 'Yönettiğin sunucuları ayarlamak için Discord ile giriş yap. Sadece adını ve sunucu listeni okuruz.'],
    'login.btn': ['Continue with Discord', 'Discord ile devam et'],
    'login.short': ['Log in', 'Giriş yap'],
    'login.safe': ['We never keep your Discord token.', 'Discord anahtarını asla saklamayız.'],
    'user.as': ['Signed in as {name}', '{name} olarak giriş yapıldı'],
    'user.servers': ['Servers', 'Sunucular'],
    'user.logout': ['Log out', 'Çıkış yap'],
    'e.not_configured': ['Login is not set up yet. The bot owner has to finish the Discord connection first.', 'Giriş henüz kurulmadı. Önce bot sahibinin Discord bağlantısını tamamlaması gerekiyor.'],
    'e.state': ['That login link expired. Please try again.', 'Giriş bağlantısının süresi doldu. Lütfen tekrar dene.'],
    'e.denied': ['You cancelled the login.', 'Girişi iptal ettin.'],
    'e.failed': ['Discord login did not work. Please try again.', 'Discord girişi olmadı. Lütfen tekrar dene.'],
    'e.exchange': ['Discord did not accept the login. Try again in a minute.', 'Discord girişi kabul etmedi. Bir dakika sonra tekrar dene.'],
    'e.profile': ['We could not read your Discord profile. Please try again.', 'Discord profilin okunamadı. Lütfen tekrar dene.'],
    'e.login_required': ['Your session ended. Please log in again.', 'Oturumun sona erdi. Lütfen tekrar giriş yap.'],
    'e.forbidden': ['You do not have permission for that.', 'Buna yetkin yok.'],
    'e.read_only': ['Only the server owner can change this.', 'Bunu yalnızca sunucu sahibi değiştirebilir.'],
    'e.slow_down': ['Slow down a little and try again.', 'Biraz yavaşla ve tekrar dene.'],
    'e.csrf': ['This page is out of date. Reload it and try again.', 'Bu sayfa eskidi. Yenileyip tekrar dene.'],
    'e.origin': ['This page is out of date. Reload it and try again.', 'Bu sayfa eskidi. Yenileyip tekrar dene.'],
    'e.network': ['Cannot reach the server. Check your connection.', 'Sunucuya ulaşılamıyor. Bağlantını kontrol et.'],
    'e.server': ['Something went wrong on our side. Please try again.', 'Bizim tarafta bir şey ters gitti. Lütfen tekrar dene.'],
    'e.default': ['Something went wrong.', 'Bir şeyler ters gitti.'],
    'fe.int': ['Enter a whole number.', 'Tam sayı gir.'],
    'fe.range': ['Use a number from {min} to {max}.', '{min} ile {max} arasında bir sayı gir.'],
    'fe.too_long': ['Too long (up to {max} characters).', 'Çok uzun (en fazla {max} karakter).'],
    'fe.too_short': ['Too short.', 'Çok kısa.'],
    'fe.pattern': ['That format is not accepted.', 'Bu biçim kabul edilmiyor.'],
    'fe.choice': ['Pick one of the options.', 'Seçeneklerden birini seç.'],
    'fe.color': ['Pick a colour.', 'Bir renk seç.'],
    'fe.id': ['Pick one from the list.', 'Listeden birini seç.'],
    'fe.missing': ['That item does not exist anymore. Pick another one.', 'Bu öğe artık yok. Başka birini seç.'],
    'fe.kind': ['That channel type does not fit here.', 'Bu kanal türü burada kullanılamaz.'],
    'fe.required': ['This is required.', 'Bu alan zorunlu.'],
    'fe.managed': ['Roles managed by an app cannot be used here.', 'Bir uygulamanın yönettiği roller burada kullanılamaz.'],
    'fe.too_many': ['Too many (up to {max}).', 'Çok fazla (en fazla {max}).'],
    'fe.unknown': ['This setting cannot be changed here.', 'Bu ayar burada değiştirilemez.'],
    'fe.default': ['That value is not accepted.', 'Bu değer kabul edilmiyor.'],
    'picker.title': ['Choose a server', 'Bir sunucu seç'],
    'picker.sub': ['Pick the server you want to set up.', 'Ayarlamak istediğin sunucuyu seç.'],
    'picker.yours': ['Servers with Gigglo', 'Gigglo olan sunucular'],
    'picker.add': ['Add Gigglo to another server', 'Gigglo\'yu başka sunucuya ekle'],
    'picker.none': ['You do not manage any server yet. You need the Manage Server permission on a server to set it up here.', 'Henüz yönettiğin bir sunucu yok. Bir sunucuyu burada ayarlamak için o sunucuda "Sunucuyu Yönet" yetkisine ihtiyacın var.'],
    'picker.hint': ['Just created or joined a server? Refresh the list.', 'Yeni bir sunucu mu açtın ya da katıldın? Listeyi yenile.'],
    'picker.refresh': ['Refresh list', 'Listeyi yenile'],
    'role.owner': ['Owner', 'Sahip'],
    'role.admin': ['Manager', 'Yönetici'],
    'role.staff': ['Bot owner', 'Bot sahibi'],
    'btn.manage': ['Manage', 'Yönet'],
    'btn.addbot': ['Add bot', 'Botu ekle'],
    'nav.overview': ['Overview', 'Genel bakış'],
    'nav.servers': ['All servers', 'Tüm sunucular'],
    'group.other': ['Other', 'Diğer'],
    'members': ['{n} members', '{n} üye'],
    'ov.sub': ['Everything Gigglo does on this server, in one place.', 'Gigglo\'nun bu sunucuda yaptığı her şey tek yerde.'],
    'ov.recent': ['Recent changes', 'Son değişiklikler'],
    'ov.recent.none': ['Nothing has been changed from the dashboard yet.', 'Panelden henüz bir şey değiştirilmedi.'],
    'ov.na': ['Not available', 'Kullanılamıyor'],
    'denied': ['You do not have permission to manage this server.', 'Bu sunucuyu yönetme yetkin yok.'],
    'notin.title': ['Gigglo is not in this server yet', 'Gigglo henüz bu sunucuda değil'],
    'notin.text': ['Add the bot first, then come back here to set it up.', 'Önce botu ekle, sonra buraya dönüp ayarla.'],
    'notfound': ['That page does not exist.', 'Böyle bir sayfa yok.'],
    'retry': ['Try again', 'Tekrar dene'],
    'fatal': ['The dashboard cannot be reached right now.', 'Panele şu an ulaşılamıyor.'],
    'ro.notice': ['You can look at these settings, but only the server owner can change them.', 'Bu ayarlara bakabilirsin ama onları yalnızca sunucu sahibi değiştirebilir.'],
    'unavail': ['This is not available right now.', 'Bu şu an kullanılamıyor.'],
    'save': ['Save changes', 'Değişiklikleri kaydet'],
    'saving': ['Saving…', 'Kaydediliyor…'],
    'discard': ['Discard', 'Vazgeç'],
    'dirty.one': ['1 unsaved change', '1 kaydedilmemiş değişiklik'],
    'dirty.many': ['{n} unsaved changes', '{n} kaydedilmemiş değişiklik'],
    'saved': ['Saved.', 'Kaydedildi.'],
    'fix': ['Fix the highlighted fields first.', 'Önce işaretli alanları düzelt.'],
    'leave.title': ['Leave without saving?', 'Kaydetmeden çıkılsın mı?'],
    'leave.text': ['Your changes on this page will be lost.', 'Bu sayfadaki değişiklikler kaybolacak.'],
    'leave.ok': ['Leave', 'Çık'],
    'leave.stay': ['Stay', 'Kal'],
    'actions': ['Actions', 'İşlemler'],
    'run': ['Run', 'Çalıştır'],
    'confirm.default': ['Are you sure?', 'Emin misin?'],
    'confirm.ok': ['Yes, do it', 'Evet, yap'],
    'cancel': ['Cancel', 'İptal'],
    'save.first': ['Save or discard your changes first.', 'Önce değişiklikleri kaydet ya da vazgeç.'],
    'done': ['Done.', 'Tamamlandı.'],
    'none': ['None', 'Yok'],
    'pick.none': ['— None —', '— Yok —'],
    'add.channel': ['Add a channel…', 'Kanal ekle…'],
    'add.role': ['Add a role…', 'Rol ekle…'],
    'unknown': ['Not available anymore', 'Artık mevcut değil'],
    'remove': ['Remove', 'Kaldır'],
    'clear': ['Clear', 'Temizle'],
    'yes': ['Yes', 'Evet'],
    'no': ['No', 'Hayır'],
    'now': ['just now', 'az önce'],
    'dirty.custom': ['Unsaved changes', 'Kaydedilmemiş değişiklikler'],
  };
  GI18n.add('tr', { 'd.title': 'Panel | Gigglo' });
  const t = (key, vars) => {
    const e = T[key];
    let s = e ? e[GI18n.lang === 'tr' ? 1 : 0] : key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
    return s;
  };

  /* ------------------------------------------------------------------ small helpers */
  const $ = (id) => document.getElementById(id);
  const icon = (name, size = 18) => GIcons.svg(name, size);
  const pick = (v) => GI18n.pick(v);
  const nullo = () => Object.create(null);
  const KIND_MARK = { text: '#', announcement: '📢', voice: '🔊', stage: '🎤', forum: '💬', category: '📁' };
  const safeImg = (u) => (typeof u === 'string' && /^https:\/\/(?:cdn|media)\.discordapp\.(?:com|net)\//.test(u) ? u : null);
  const firstChar = (s) => Array.from(String(s || '')).find((c) => c.trim()) || '';
  const initials = (name) => {
    const w = String(name || '?').trim().split(/\s+/).filter(Boolean);
    return (w.length > 1 ? firstChar(w[0]) + firstChar(w[1]) : Array.from(w[0] || '?').slice(0, 2).join('')).toUpperCase();
  };
  const notice = (kind, ...kids) => h('div', { class: kind === 'info' ? 'notice' : `notice ${kind}` }, icon(kind === 'err' ? 'circle-alert' : kind === 'warn' ? 'triangle-alert' : 'info', 20), h('div', {}, ...kids));
  const errText = (code) => (T[`e.${code}`] ? t(`e.${code}`) : t('e.default'));
  const roleColor = (r) => (r?.color ? `#${Number(r.color).toString(16).padStart(6, '0')}` : '#99aab5');
  const canon = (v) => (Array.isArray(v) ? JSON.stringify([...v].map(String).sort()) : JSON.stringify(v ?? null));
  const same = (a, b) => canon(a) === canon(b);
  const skeletons = () => h('div', { class: 'stack' }, h('div', { class: 'skeleton skel-card' }), h('div', { class: 'skeleton skel-card' }), h('div', { class: 'skeleton skel-card' }));

  function gicon(g, size = '') {
    const box = h('span', { class: `gicon ${size}`.trim() });
    const fallback = () => box.replaceChildren(document.createTextNode(initials(g?.name)));
    const src = safeImg(g?.icon);
    if (src) {
      const img = h('img', { src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', width: 72, height: 72 });
      img.addEventListener('error', fallback, { once: true });
      box.append(img);
    } else fallback();
    return box;
  }
  function ago(ms) {
    const s = Math.round((ms - Date.now()) / 1000), a = Math.abs(s);
    if (a < 45) return t('now');
    const rtf = new Intl.RelativeTimeFormat(GI18n.lang === 'tr' ? 'tr' : 'en', { numeric: 'auto' });
    if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
    if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
    return rtf.format(Math.round(s / 86400), 'day');
  }

  /* ------------------------------------------------------------------ state */
  const S = {
    me: null, screen: { name: 'boot' }, nav: 0, hash: '#/', gid: null, mid: null, note: null,
    ov: null, view: null, viewState: 'loading', viewErr: null,
    base: nullo(), draft: nullo(), errors: nullo(), insts: [], collapsed: nullo(), saving: false,
  };
  // A module with its own editor (view.custom) keeps track of its changes itself.
  const custom = () => (S.screen.name === 'guild' && S.viewState === 'ok' && S.view?.custom === 'roles' ? window.GRoles : null);
  const pending = () => (custom() ? custom().changes() : Object.keys(S.draft).length);
  const isDirty = () => pending() > 0 && S.view?.access === 'edit';
  const guildInfo = () => S.ov?.guild || S.me?.guilds?.find((x) => x.id === S.gid) || null;
  const goodHash = () => (/^#\/g\/\d{17,20}(\/[a-z][a-z0-9-]*)?$/.test(location.hash) ? location.hash : '');
  const loginHref = () => `/login?next=${encodeURIComponent(`/dashboard${goodHash()}`)}`;
  function parseHash() {
    const m = /^#\/g\/(\d{17,20})(?:\/([a-z][a-z0-9-]{0,31}))?\/?$/.exec(location.hash);
    return m ? { name: 'guild', gid: m[1], mid: m[2] || null } : { name: 'home' };
  }

  /* ------------------------------------------------------------------ talking to the server */
  async function api(path, opts = {}) {
    const o = { method: opts.method || 'GET', headers: {} };
    if (opts.body !== undefined) { o.headers['content-type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
    if (o.method !== 'GET') o.headers['x-csrf-token'] = S.me?.csrf || '';
    try { return await GUI.json(path, o); } catch (e) {
      e.code = e.status ? (e.data?.error || `http_${e.status}`) : 'network';
      if (e.status === 401 && S.me?.user) sessionLost();
      throw e;
    }
  }
  function sessionLost() {
    S.me.user = null; S.me.csrf = null; S.me.guilds = [];
    S.note = 'login_required'; S.draft = nullo(); S.ov = null; S.gid = null;
    S.screen = { name: 'login' };
    render();
  }

  /* ------------------------------------------------------------------ the page frame */
  function closeDrawer() {
    $('side')?.setAttribute('data-open', 'false');
    $('scrim').hidden = true;
    $('side-toggle').setAttribute('aria-expanded', 'false');
  }
  function toggleDrawer() {
    const side = $('side');
    if (!side) return;
    const open = side.dataset.open !== 'true';
    side.dataset.open = String(open);
    $('scrim').hidden = !open;
    $('side-toggle').setAttribute('aria-expanded', String(open));
  }
  function chrome() {
    const inGuild = S.screen.name === 'guild';
    const tog = $('side-toggle');
    tog.hidden = !inGuild;
    tog.setAttribute('aria-label', t('menu'));
    const crumb = $('crumb'), g = inGuild ? guildInfo() : null;
    crumb.replaceChildren();
    crumb.hidden = !g;
    if (g) { crumb.append(gicon(g, 'sm'), h('span', {}, g.name)); crumb.title = t('nav.servers'); crumb.setAttribute('aria-label', t('nav.servers')); }
  }
  function renderUser() {
    const slot = $('user-slot');
    slot.replaceChildren();
    const u = S.me?.user;
    if (!S.me) return;
    if (!u) { if (S.screen.name !== 'login') slot.append(h('a', { class: 'btn btn-ghost btn-sm', href: loginHref() }, icon('log-in', 16), t('login.short'))); return; }
    const av = safeImg(u.avatar), pic = h('span', { class: 'av' });
    const letter = () => pic.replaceChildren(document.createTextNode(firstChar(u.name).toUpperCase() || '?'));
    if (av) { const img = h('img', { src: av, alt: '', width: 30, height: 30, referrerpolicy: 'no-referrer' }); img.addEventListener('error', letter, { once: true }); pic.append(img); } else letter();
    const btn = h('button', { class: 'user-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, pic, h('span', {}, u.name), icon('chevron-down', 16));
    const wrap = h('div', { class: 'user' }, btn);
    btn.addEventListener('click', () => {
      const open = wrap.querySelector('.menu');
      if (open) { open.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
      wrap.append(h('div', { class: 'menu', role: 'menu' },
        h('div', { class: 'who' }, t('user.as', { name: u.name })),
        h('a', { href: '#/', role: 'menuitem' }, icon('server', 18), t('user.servers')),
        h('button', { type: 'button', role: 'menuitem', onclick: logout }, icon('log-out', 18), t('user.logout'))));
      btn.setAttribute('aria-expanded', 'true');
    });
    slot.append(wrap);
  }
  document.addEventListener('click', (e) => {
    const m = document.querySelector('.user .menu');
    if (m && !m.parentElement.contains(e.target)) { m.remove(); document.querySelector('.user-btn')?.setAttribute('aria-expanded', 'false'); }
    else if (m && e.target.closest('.menu a')) m.remove();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelector('.user .menu')?.remove();
    closeDrawer();
  });
  $('side-toggle').addEventListener('click', toggleDrawer);
  $('scrim').addEventListener('click', closeDrawer);

  function render(opts = {}) {
    const y = window.scrollY;
    renderUser();
    chrome();
    const sc = S.screen.name;
    const node = sc === 'boot' ? h('div', { class: 'boot' }, h('div', { class: 'skeleton boot-bar' }))
      : sc === 'fatal' ? fatalScreen()
        : sc === 'login' ? loginScreen()
          : sc === 'picker' ? pickerScreen()
            : guildScreen();
    $('app').replaceChildren(node);
    if (opts.keepScroll) window.scrollTo({ top: y, behavior: 'instant' });
    updateSavebar();
  }

  /* ------------------------------------------------------------------ router */
  function resetForm() {
    S.view = null; S.viewState = 'loading'; S.viewErr = null;
    window.GRoles?.reset();
    S.base = nullo(); S.draft = nullo(); S.errors = nullo(); S.insts = [];
  }
  async function route() {
    const nav = ++S.nav;
    S.hash = location.hash || '#/';
    closeDrawer();
    const r = parseHash();
    if (!S.me.user) { S.screen = { name: 'login' }; render(); return; }
    resetForm();
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (r.name === 'home') { S.gid = null; S.mid = null; S.screen = { name: 'picker' }; render(); return; }
    if (S.gid !== r.gid) { S.ov = null; S.gid = r.gid; }
    S.mid = r.mid;
    if (!S.ov) {
      S.screen = { name: 'guild', state: 'loading' };
      render();
      try { S.ov = await api(`/api/guilds/${r.gid}`); } catch (e) {
        if (nav !== S.nav) return;
        S.screen = { name: 'guild', state: e.code === 'no_such_server' ? 'notin' : e.code === 'forbidden' ? 'denied' : 'error', err: e };
        render();
        return;
      }
      if (nav !== S.nav) return;
    } else refreshOverview();
    S.screen = { name: 'guild', state: 'ok' };
    if (!S.mid) { render(); focusMain(); return; }
    if (!S.ov.modules.some((m) => m.id === S.mid)) { S.viewState = 'notfound'; render(); return; }
    render();
    try {
      const v = await api(`/api/guilds/${r.gid}/modules/${S.mid}`);
      if (nav !== S.nav) return;
      S.view = v; S.viewState = 'ok'; S.base = baseOf(v);
    } catch (e) {
      if (nav !== S.nav) return;
      S.viewState = e.code === 'no_such_module' ? 'notfound' : 'error'; S.viewErr = e;
    }
    render();
    focusMain();
  }
  const focusMain = () => $('main')?.focus({ preventScroll: true });
  const go = (hash) => { if ((location.hash || '#/') === hash) route(); else location.hash = hash; };

  let guarding = false;
  window.addEventListener('hashchange', async () => {
    if (guarding) return;
    const target = location.hash || '#/';
    if (target === S.hash) return;
    if (isDirty()) {
      guarding = true;
      history.replaceState(null, '', S.hash);
      const ok = await confirmBox({ title: t('leave.title'), text: t('leave.text'), ok: t('leave.ok'), cancel: t('leave.stay'), danger: true });
      guarding = false;
      if (!ok) return;
      S.draft = nullo(); window.GRoles?.reset();
      go(target);
      return;
    }
    route();
  });
  window.addEventListener('beforeunload', (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });
  GI18n.onChange(() => { if (S.me) render({ keepScroll: true }); });

  /* ------------------------------------------------------------------ dialogs */
  function confirmBox({ title, text, ok, cancel, danger }) {
    return new Promise((resolve) => {
      const prev = document.activeElement;
      const done = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey, true); prev?.focus?.(); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
      const cancelBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => done(false) }, cancel || t('cancel'));
      const okBtn = h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, type: 'button', onclick: () => done(true) }, ok || t('confirm.ok'));
      const wrap = h('div', { class: 'modal-wrap', onclick: (e) => { if (e.target === wrap) done(false); } },
        h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h3', {}, title), text ? h('p', {}, text) : null, h('div', { class: 'row' }, cancelBtn, okBtn)));
      document.addEventListener('keydown', onKey, true);
      document.body.append(wrap);
      cancelBtn.focus();
    });
  }

  /* ------------------------------------------------------------------ screens: login, server list */
  function fatalScreen() {
    return h('div', { class: 'login' }, h('div', { class: 'card login-card' }, h('h1', {}, 'Gigglo'), notice('err', t('fatal')),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => location.reload() }, icon('refresh-cw', 18), t('retry'))));
  }
  function loginScreen() {
    const configured = !!S.me.configured;
    const code = configured ? S.note : 'not_configured';
    return h('div', { class: 'login' },
      h('div', { class: 'hero-glow' }),
      h('div', { class: 'card login-card' },
        h('img', { src: '/assets/img/mark-512.png', alt: '', width: 84, height: 84 }),
        h('h1', {}, t('login.title')),
        h('p', {}, t('login.text')),
        code ? notice(code === 'login_required' ? 'warn' : 'err', errText(code)) : null,
        configured
          ? h('a', { class: 'btn btn-primary btn-lg', href: loginHref() }, icon('log-in', 20), t('login.btn'))
          : h('span', { class: 'btn btn-primary btn-lg', 'aria-disabled': 'true' }, icon('log-in', 20), t('login.btn')),
        h('small', { class: 'hint' }, t('login.safe'))));
  }
  function inviteFor(gid) {
    try {
      if (!S.me.inviteBase) return null;
      const u = new URL(S.me.inviteBase);
      if (u.origin !== 'https://discord.com') return null;
      u.searchParams.set('guild_id', gid);
      return u.toString();
    } catch { return null; }
  }
  function guildCard(g) {
    const who = g.staff ? t('role.staff') : g.owner ? t('role.owner') : t('role.admin');
    const href = g.botIn ? `#/g/${g.id}` : inviteFor(g.id);
    return h('div', { class: 'card guild' }, gicon(g), h('div', { class: 'grow' }, h('b', {}, g.name), h('small', {}, who)),
      g.botIn ? h('a', { class: 'btn btn-primary btn-sm', href }, t('btn.manage'))
        : href ? h('a', { class: 'btn btn-ghost btn-sm', href, target: '_blank', rel: 'noopener' }, icon('plus', 14), t('btn.addbot')) : null);
  }
  function pickerScreen() {
    const gs = S.me.guilds || [];
    const withBot = gs.filter((g) => g.botIn), without = gs.filter((g) => !g.botIn && inviteFor(g.id));
    return h('div', { class: 'picker' },
      h('div', { class: 'picker-head' }, h('h1', {}, t('picker.title')), h('p', {}, t('picker.sub'))),
      withBot.length ? [h('h2', { class: 'grp' }, t('picker.yours')), h('div', { class: 'guilds' }, withBot.map(guildCard))] : null,
      without.length ? [h('h2', { class: 'grp' }, t('picker.add')), h('div', { class: 'guilds' }, without.map(guildCard))] : null,
      !withBot.length && !without.length ? notice('info', t('picker.none')) : null,
      h('div', { class: 'picker-foot' }, h('p', { class: 'hint' }, t('picker.hint')),
        h('a', { class: 'btn btn-ghost btn-sm', href: '/login?refresh=1&next=%2Fdashboard' }, icon('refresh-cw', 16), t('picker.refresh'))));
  }

  /* ------------------------------------------------------------------ screens: a server */
  function sideItem(m) {
    const state = !m.available ? 'off' : m.summary?.state;
    return h('a', { class: `sn-item${m.available ? '' : ' off'}`, href: `#/g/${S.gid}/${m.id}`, 'aria-current': S.mid === m.id ? 'page' : null },
      icon(m.icon || 'settings'), h('span', { class: 'grow' }, pick(m.title)), m.access === 'view' ? icon('eye', 15) : null,
      state ? h('span', { class: `sdot ${state}` }) : null);
  }
  function buildSide() {
    const g = guildInfo() || { name: '…' }, ov = S.ov;
    const side = h('aside', { class: 'side', id: 'side', 'data-open': 'false', 'aria-label': t('menu') });
    side.append(h('div', { class: 'sn-head' }, gicon(g), h('div', {}, h('b', {}, g.name), h('small', {}, ov ? t('members', { n: GUI.fmt(ov.guild.members) }) : '\u00a0'))));
    side.append(h('a', { class: 'sn-item', href: `#/g/${S.gid}`, 'aria-current': !S.mid && S.screen.state === 'ok' ? 'page' : null }, icon('layout-dashboard'), h('span', { class: 'grow' }, t('nav.overview'))));
    if (ov) {
      const known = new Set(ov.groups.map((x) => x.id));
      const groups = [...ov.groups].sort((a, b) => a.order - b.order).map((x) => ({ title: pick(x.title), mods: ov.modules.filter((m) => m.group === x.id) }));
      groups.push({ title: t('group.other'), mods: ov.modules.filter((m) => !known.has(m.group)) });
      for (const gr of groups) {
        if (!gr.mods.length) continue;
        side.append(h('div', { class: 'sn-group' }, gr.title));
        for (const m of gr.mods.sort((a, b) => a.order - b.order)) side.append(sideItem(m));
      }
    }
    side.append(h('div', { class: 'sn-sep' }), h('a', { class: 'sn-item', href: '#/' }, icon('server'), h('span', { class: 'grow' }, t('nav.servers'))));
    return side;
  }
  function guildScreen() { return h('div', { class: 'shell' }, buildSide(), h('main', { class: S.mid && S.view?.custom ? 'main wide' : 'main', id: 'main', tabindex: '-1' }, mainContent())); }
  function errorView(e) {
    return h('div', { class: 'stack' }, notice('err', errText(e?.code)), h('button', { class: 'btn btn-ghost', type: 'button', onclick: route }, icon('refresh-cw', 16), t('retry')));
  }
  function mainContent() {
    const sc = S.screen;
    if (sc.state === 'loading') return skeletons();
    if (sc.state === 'notin') {
      const href = inviteFor(S.gid);
      return h('div', { class: 'stack' }, h('div', { class: 'card notin' }, h('h1', {}, t('notin.title')), h('p', {}, t('notin.text')),
        href ? h('a', { class: 'btn btn-primary', href, target: '_blank', rel: 'noopener' }, icon('plus', 16), t('btn.addbot')) : null));
    }
    if (sc.state === 'denied') return h('div', { class: 'stack' }, notice('err', t('denied')), h('a', { class: 'btn btn-ghost', href: '#/' }, t('nav.servers')));
    if (sc.state === 'error') return errorView(sc.err);
    if (!S.mid) return pageOverview();
    if (S.viewState === 'loading') return skeletons();
    if (S.viewState === 'notfound') return h('div', { class: 'stack' }, notice('warn', t('notfound')), h('a', { class: 'btn btn-ghost', href: `#/g/${S.gid}` }, t('nav.overview')));
    if (S.viewState === 'error') return errorView(S.viewErr);
    return pageModule();
  }

  /* ---- overview */
  function modCard(m) {
    const pillKind = !m.available ? 'off' : m.summary?.state === 'on' ? 'ok' : m.summary?.state === 'warn' ? 'warn' : 'off';
    const text = !m.available ? (m.reason ? pick(m.reason) : t('ov.na')) : m.summary ? pick(m.summary.text) : null;
    return h('a', { class: `card hoverable mod-card${m.available ? '' : ' off'}`, href: `#/g/${S.gid}/${m.id}` },
      h('span', { class: 'tile' }, icon(m.icon || 'settings', 22)),
      h('div', {}, h('h3', {}, pick(m.title)), h('p', {}, pick(m.desc)), text ? h('span', { class: `pill ${pillKind}` }, text) : null),
      icon('chevron-right', 18));
  }
  function pageOverview() {
    const ov = S.ov, g = ov.guild;
    const root = h('div', { class: 'stack' }, h('div', { class: 'view-head' }, gicon(g, 'lg'), h('div', {}, h('h1', {}, g.name), h('p', {}, t('ov.sub')))));
    const known = new Set(ov.groups.map((x) => x.id));
    const groups = [...ov.groups].sort((a, b) => a.order - b.order).map((x) => ({ title: pick(x.title), mods: ov.modules.filter((m) => m.group === x.id) }));
    groups.push({ title: t('group.other'), mods: ov.modules.filter((m) => !known.has(m.group)) });
    for (const gr of groups) {
      if (!gr.mods.length) continue;
      root.append(h('h2', { class: 'grp' }, gr.title), h('div', { class: 'mod-grid' }, gr.mods.sort((a, b) => a.order - b.order).map(modCard)));
    }
    const titleOf = (id) => { const m = ov.modules.find((x) => x.id === id); return m ? pick(m.title) : id; };
    root.append(h('h2', { class: 'grp' }, t('ov.recent')),
      h('div', { class: 'card recent' }, ov.recent.length
        ? h('ul', {}, ov.recent.map((e) => h('li', {}, h('div', { class: 'who' }, h('b', {}, e.user), ' ', h('span', {}, titleOf(e.module))),
          h('time', { datetime: new Date(e.at).toISOString(), title: new Date(e.at).toLocaleString(GI18n.lang === 'tr' ? 'tr-TR' : 'en-US') }, ago(e.at)),
          e.summary ? h('code', {}, e.summary) : null)))
        : h('p', { class: 'none' }, t('ov.recent.none'))));
    return root;
  }
  async function refreshOverview() {
    const gid = S.gid;
    try {
      const ov = await api(`/api/guilds/${gid}`);
      if (S.gid !== gid || S.screen.name !== 'guild' || S.screen.state !== 'ok') return;
      S.ov = ov;
      const side = $('side'), open = side?.dataset.open;
      if (side) { const fresh = buildSide(); fresh.dataset.open = open || 'false'; side.replaceWith(fresh); }
      if (!S.mid && $('main')) $('main').replaceChildren(pageOverview());
    } catch { /* the page stays as it is */ }
  }

  /* ------------------------------------------------------------------ form fields */
  function normColor(v) {
    if (typeof v === 'number') return `#${v.toString(16).padStart(6, '0').toUpperCase()}`;
    const s = String(v ?? '').trim();
    return /^#?[0-9a-f]{6}$/i.test(s) ? `#${s.replace('#', '').toUpperCase()}` : '';
  }
  function norm(f, v) {
    switch (f.type) {
      case 'bool': return !!v;
      case 'int': return v == null || v === '' ? null : Number(v);
      case 'text': return v == null ? '' : String(v);
      case 'color': return normColor(v);
      case 'channel': case 'role': return v ? String(v) : null;
      case 'channels': case 'roles': return Array.isArray(v) ? v.map(String) : [];
      default: return v;
    }
  }
  function baseOf(view) {
    const out = nullo();
    for (const s of view.sections || []) for (const f of s.fields) out[f.key] = norm(f, view.values?.[f.key]);
    return out;
  }
  const errMsg = (code, f) => (T[`fe.${code}`] ? t(`fe.${code}`, { min: f.min, max: f.max }) : t('fe.default'));

  function fillChannels(sel, kinds, cur, placeholder, exclude) {
    const want = new Set(kinds || ['text', 'announcement']);
    const all = S.ov.channels;
    sel.replaceChildren(h('option', { value: '' }, placeholder));
    const label = (c) => `${KIND_MARK[c.kind] || '#'} ${c.name}`;
    const list = all.filter((c) => want.has(c.kind) && !exclude?.has(c.id)).sort((a, b) => a.pos - b.pos);
    const cats = all.filter((c) => c.kind === 'category').sort((a, b) => a.pos - b.pos);
    const catIds = new Set(cats.map((c) => c.id));
    for (const c of list.filter((x) => !x.parent || !catIds.has(x.parent))) sel.append(h('option', { value: c.id }, label(c)));
    for (const cat of cats) {
      const kids = list.filter((c) => c.parent === cat.id);
      if (!kids.length) continue;
      const grp = h('optgroup', { label: cat.name });
      for (const c of kids) grp.append(h('option', { value: c.id }, label(c)));
      sel.append(grp);
    }
    if (cur && ![...sel.options].some((o) => o.value === cur)) sel.append(h('option', { value: cur }, `⚠ ${t('unknown')}`));
    sel.value = cur || '';
  }
  function fillRoles(sel, cur, placeholder, exclude) {
    sel.replaceChildren(h('option', { value: '' }, placeholder));
    for (const r of S.ov.roles.filter((x) => (!x.managed || x.id === cur) && !exclude?.has(x.id)).sort((a, b) => b.pos - a.pos)) sel.append(h('option', { value: r.id }, `@${r.name}`));
    if (cur && ![...sel.options].some((o) => o.value === cur)) sel.append(h('option', { value: cur }, `⚠ ${t('unknown')}`));
    sel.value = cur || '';
  }

  function multi(kind, f, id, c) {
    let ids = [];
    const max = f.max ?? 25;
    const tags = h('div', { class: 'tags' });
    const add = h('select', { class: 'select', id, 'aria-label': pick(f.label) });
    const find = (x) => (kind === 'channels' ? S.ov.channels : S.ov.roles).find((e) => e.id === x);
    const draw = () => {
      tags.replaceChildren();
      if (!ids.length) tags.append(h('span', { class: 'none' }, t('none')));
      for (const x of ids) {
        const e = find(x);
        const text = e ? (kind === 'channels' ? `${KIND_MARK[e.kind] || '#'} ${e.name}` : e.name) : t('unknown');
        const tag = h('span', { class: `tag${e ? '' : ' gone'}` });
        if (kind === 'roles' && e) { const dot = h('span', { class: 'rdot' }); dot.style.setProperty('--c', roleColor(e)); tag.append(dot); }
        tag.append(h('span', { class: 't' }, text));
        if (!c.disabled) tag.append(h('button', { type: 'button', 'aria-label': `${t('remove')}: ${text}`, onclick: () => { ids = ids.filter((y) => y !== x); draw(); c.change(); } }, icon('x', 12)));
        tags.append(tag);
      }
      add.hidden = !!c.disabled;
      if (kind === 'channels') fillChannels(add, f.kinds, '', t('add.channel'), new Set(ids)); else fillRoles(add, '', t('add.role'), new Set(ids));
      add.disabled = ids.length >= max;
    };
    add.addEventListener('change', () => {
      const v = add.value;
      if (v && !ids.includes(v) && ids.length < max) { ids = [...ids, v]; draw(); c.change(); } else add.value = '';
    });
    return { ctl: h('div', { class: 'multi' }, tags, add), read: () => [...ids], write: (v) => { ids = Array.isArray(v) ? [...v] : []; draw(); } };
  }

  const controls = {
    bool(f, id, c) {
      const input = h('input', { type: 'checkbox', role: 'switch', id, disabled: c.disabled, 'aria-label': pick(f.label) });
      input.addEventListener('change', c.change);
      return { ctl: h('span', { class: 'switch' }, input, h('span', { class: 'track' })), read: () => input.checked, write: (v) => { input.checked = !!v; } };
    },
    int(f, id, c) {
      const input = h('input', { class: 'input', id, type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 12, disabled: c.disabled });
      input.addEventListener('input', c.change);
      return {
        ctl: [input, h('div', { class: 'hint' }, `${f.min}–${f.max}`)],
        read: () => { const s = input.value.trim(); return /^-?\d{1,12}$/.test(s) ? Number(s) : s; },
        write: (v) => { input.value = v == null ? '' : String(v); },
      };
    },
    text(f, id, c) {
      const input = h('input', { class: 'input', id, type: 'text', maxlength: f.max ?? 200, autocomplete: 'off', disabled: c.disabled });
      input.addEventListener('input', c.change);
      return { ctl: input, read: () => input.value, write: (v) => { input.value = v ?? ''; } };
    },
    choice(f, id, c) {
      const sel = h('select', { class: 'select', id, disabled: c.disabled });
      f.choices.forEach((ch, i) => sel.append(h('option', { value: String(i) }, pick(ch.label))));
      sel.addEventListener('change', c.change);
      return {
        ctl: sel,
        read: () => f.choices[Number(sel.value)]?.value ?? null,
        write: (v) => {
          sel.querySelector('option[value="-1"]')?.remove();
          const i = f.choices.findIndex((x) => x.value === v);
          if (i < 0) { sel.prepend(h('option', { value: '-1' }, '—')); sel.value = '-1'; } else sel.value = String(i);
        },
      };
    },
    color(f, id, c) {
      const input = h('input', { type: 'color', id, value: '#c6ef2c', disabled: c.disabled });
      const code = h('code', {});
      let empty = false;
      const sync = () => { code.textContent = empty ? '—' : input.value.toUpperCase(); };
      input.addEventListener('input', () => { empty = false; sync(); c.change(); });
      const clear = f.allowEmpty && !c.disabled ? h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: () => { empty = true; sync(); c.change(); } }, t('clear')) : null;
      return {
        ctl: h('div', { class: 'color-row' }, input, code, clear),
        read: () => (empty ? '' : input.value.toUpperCase()),
        write: (v) => { const s = String(v || ''); empty = !s; if (s) input.value = s.toLowerCase(); sync(); },
      };
    },
    channel(f, id, c) {
      const sel = h('select', { class: 'select', id, disabled: c.disabled });
      sel.addEventListener('change', c.change);
      return { ctl: sel, read: () => sel.value || null, write: (v) => fillChannels(sel, f.kinds, v || '', t('pick.none')) };
    },
    role(f, id, c) {
      const sel = h('select', { class: 'select', id, disabled: c.disabled });
      sel.addEventListener('change', c.change);
      return { ctl: sel, read: () => sel.value || null, write: (v) => fillRoles(sel, v || '', t('pick.none')) };
    },
    channels: (f, id, c) => multi('channels', f, id, c),
    roles: (f, id, c) => multi('roles', f, id, c),
  };
  function readOnlyControl(f) {
    const span = h('span', { class: 'ro' });
    let cur = null;
    const name = (list, x) => { const e = list.find((y) => y.id === x); return e ? e.name : t('unknown'); };
    return {
      ctl: span, read: () => cur,
      write: (v) => {
        cur = v;
        let s;
        if (f.type === 'bool') s = v ? t('yes') : t('no');
        else if (f.type === 'channel') s = v ? name(S.ov.channels, v) : '—';
        else if (f.type === 'role') s = v ? name(S.ov.roles, v) : '—';
        else if (f.type === 'channels') s = v?.length ? v.map((x) => name(S.ov.channels, x)).join(', ') : '—';
        else if (f.type === 'roles') s = v?.length ? v.map((x) => name(S.ov.roles, x)).join(', ') : '—';
        else if (f.type === 'choice') { const ch = f.choices.find((x) => x.value === v); s = ch ? pick(ch.label) : String(v ?? '—'); }
        else s = v == null || v === '' ? '—' : String(v);
        span.textContent = s;
      },
    };
  }

  /** One row of a form. o: { scope, disabled, change(inst) } */
  function makeField(f, o) {
    const id = `f-${o.scope}-${f.key.replace(/[^A-Za-z0-9_]/g, '_')}`;
    const built = f.readOnly ? readOnlyControl(f) : controls[f.type](f, id, { disabled: !!o.disabled, change: () => o.change(inst) });
    const wide = !f.readOnly && (f.type === 'channels' || f.type === 'roles');
    const isLabel = !f.readOnly && f.type !== 'bool';
    const err = h('div', { class: 'field-err', role: 'alert', hidden: true });
    const txt = h('div', { class: 'txt' }, h(isLabel ? 'label' : 'div', { class: 'field-label', for: isLabel ? id : null }, pick(f.label)), f.help ? h('div', { class: 'field-help' }, pick(f.help)) : null, err);
    const row = h('div', { class: `field${f.type === 'bool' && !f.readOnly ? ' is-bool' : ''}${wide ? ' wide' : ''}` }, txt, h('div', { class: 'ctl' }, built.ctl));
    const inst = {
      f, key: f.key, row, read: built.read, write: built.write,
      setError(code) { row.classList.toggle('invalid', !!code); err.hidden = !code; err.textContent = code ? errMsg(code, f) : ''; },
      setDirty(on) { row.classList.toggle('dirty', !!on); },
    };
    return inst;
  }

  /* ------------------------------------------------------------------ a module page */
  function onFieldChange(inst) {
    const cur = inst.read();
    if (same(cur, S.base[inst.key])) delete S.draft[inst.key]; else S.draft[inst.key] = cur;
    inst.setDirty(inst.key in S.draft);
    if (S.errors[inst.key]) { delete S.errors[inst.key]; inst.setError(null); }
    updateSavebar();
  }
  function buildSection(s) {
    const key = `${S.mid}:${s.id}`;
    const closed = key in S.collapsed ? S.collapsed[key] : !!s.collapsed;
    const body = h('div', { class: 'sec-body' });
    const head = h('button', { class: 'sec-head', type: 'button', 'aria-expanded': String(!closed) },
      s.emoji ? h('span', { class: 'emoji' }, s.emoji) : null,
      h('div', { class: 'grow' }, h('h2', {}, pick(s.title)), s.desc ? h('p', {}, pick(s.desc)) : null), icon('chevron-down', 18));
    const sec = h('section', { class: 'card sec', 'data-collapsed': String(closed) }, head, body);
    head.addEventListener('click', () => {
      const now = sec.dataset.collapsed !== 'true';
      sec.dataset.collapsed = String(now); head.setAttribute('aria-expanded', String(!now)); S.collapsed[key] = now;
    });
    const disabled = S.view.access !== 'edit';
    for (const f of s.fields) {
      const inst = makeField(f, { scope: 'm', disabled, change: onFieldChange });
      inst.write(f.key in S.draft ? S.draft[f.key] : S.base[f.key]);
      inst.setDirty(f.key in S.draft);
      if (S.errors[f.key]) inst.setError(S.errors[f.key]);
      S.insts.push(inst);
      body.append(inst.row);
    }
    return sec;
  }
  function pageModule() {
    const v = S.view, meta = S.ov.modules.find((m) => m.id === v.id) || {};
    S.insts = [];
    const root = h('div', { class: 'stack' },
      h('a', { class: 'back', href: `#/g/${S.gid}` }, icon('chevron-left', 16), t('nav.overview')),
      h('div', { class: 'view-head' }, h('span', { class: 'tile' }, icon(v.icon || meta.icon || 'settings', 26)), h('div', {}, h('h1', {}, pick(v.title)), h('p', {}, pick(v.desc)))));
    if (!v.available) { root.append(notice('warn', v.reason ? pick(v.reason) : t('unavail'))); return root; }
    if (v.access !== 'edit') root.append(notice('info', t('ro.notice')));
    if (v.custom === 'roles' && window.GRoles) {
      root.append(window.GRoles.mount({
        gid: S.gid, api, t, errText, icon, confirm: confirmBox, channels: () => S.ov.channels, guild: () => S.ov?.guild, changed: updateSavebar,
      }));
      return root;
    }
    for (const s of v.sections) root.append(buildSection(s));
    if (v.actions?.length && v.access === 'edit') root.append(h('h2', { class: 'grp' }, t('actions')), h('div', { class: 'actions' }, v.actions.map(buildAction)));
    return root;
  }

  /* ---- actions (a button, optionally with a few inputs and a confirmation) */
  const defaultFor = (f) => ({ bool: false, int: f.min ?? 0, text: '', choice: f.choices?.[0]?.value, color: '#C6EF2C', channel: null, role: null, channels: [], roles: [] })[f.type];
  function buildAction(a) {
    const insts = (a.fields || []).map((f) => { const i = makeField(f, { scope: `a-${a.id}`, change: (x) => { x.setError(null); } }); i.write(defaultFor(f)); return i; });
    const btn = h('button', { class: 'btn btn-ghost', type: 'button' }, icon('zap', 16), t('run'));
    btn.addEventListener('click', () => runAction(a, insts, btn));
    return h('div', { class: 'action' }, h('div', {}, h('h3', {}, pick(a.title)), a.desc ? h('p', {}, pick(a.desc)) : null),
      insts.length ? h('div', { class: 'fields' }, insts.map((i) => i.row)) : null, btn);
  }
  async function runAction(a, insts, btn) {
    if (isDirty()) { toast(t('save.first'), 'err'); return; }
    for (const i of insts) if (i.f.type === 'int') { const v = i.read(); if (typeof v !== 'number' || v < i.f.min || v > i.f.max) { i.setError(typeof v !== 'number' ? 'int' : 'range'); return; } }
    if (a.confirm || a.fields?.length === 0) {
      const ok = await confirmBox({ title: pick(a.title), text: a.confirm ? pick(a.confirm) : t('confirm.default'), ok: t('confirm.ok') });
      if (!ok) return;
    }
    btn.setAttribute('aria-disabled', 'true');
    const gid = S.gid, mid = S.mid;
    try {
      const input = {};
      for (const i of insts) input[i.key] = i.read();
      const out = await api(`/api/guilds/${gid}/modules/${mid}/actions/${a.id}`, { method: 'POST', body: { input } });
      toast(out.message ? pick(out.message) : t('done'));
      if (out.reload && S.gid === gid && S.mid === mid) { await reloadModule(); refreshOverview(); } else refreshOverview();
    } catch (e) {
      if (e.code === 'invalid' && e.data?.errors) { for (const i of insts) i.setError(e.data.errors[i.key] || null); toast(t('fix'), 'err'); }
      else if (e.code === 'rejected') toast(pick(e.data?.message) || t('e.default'), 'err');
      else toast(errText(e.code), 'err');
    } finally { btn.removeAttribute('aria-disabled'); }
  }
  async function reloadModule() {
    const nav = S.nav;
    try {
      const v = await api(`/api/guilds/${S.gid}/modules/${S.mid}`);
      if (nav !== S.nav) return;
      S.view = v; S.base = baseOf(v); S.draft = nullo(); S.errors = nullo();
      render({ keepScroll: true });
    } catch { /* keep what is on screen */ }
  }

  /* ---- save bar */
  function updateSavebar() {
    const n = pending();
    const show = n > 0 && S.screen.name === 'guild' && S.viewState === 'ok' && S.view?.access === 'edit';
    document.body.classList.toggle('has-savebar', show);
    let bar = $('savebar');
    if (!show) { bar?.remove(); return; }
    if (!bar) {
      bar = h('div', { class: 'savebar', id: 'savebar', role: 'region' },
        h('div', { class: 'savebar-in' }, h('div', { class: 'msg' }, icon('save', 18), h('span', { id: 'savemsg' })),
          h('button', { class: 'btn btn-quiet', type: 'button', id: 'save-discard', onclick: discard }),
          h('button', { class: 'btn btn-primary', type: 'button', id: 'save-go', onclick: save })));
      document.body.append(bar);
    }
    bar.setAttribute('aria-label', t('save'));
    $('savemsg').textContent = custom() ? t('dirty.custom') : t(n === 1 ? 'dirty.one' : 'dirty.many', { n });
    $('save-discard').textContent = t('discard');
    $('save-discard').disabled = S.saving;
    const go = $('save-go');
    go.textContent = S.saving ? t('saving') : t('save');
    go.disabled = S.saving;
  }
  function discard() {
    if (custom()) { custom().discard(); return; }
    S.draft = nullo(); S.errors = nullo();
    for (const i of S.insts) { if (!i.f.readOnly) i.write(S.base[i.key]); i.setDirty(false); i.setError(null); }
    updateSavebar();
  }
  function localErrors() {
    const out = nullo();
    for (const { f, key } of S.insts) {
      if (!(key in S.draft) || f.readOnly) continue;
      const v = S.draft[key];
      if (f.type === 'int') { if (typeof v !== 'number' || !Number.isInteger(v)) out[key] = 'int'; else if (v < f.min || v > f.max) out[key] = 'range'; }
      else if (f.type === 'text') { if (v.length > (f.max ?? 200)) out[key] = 'too_long'; else if (v.trim().length < (f.minLength ?? 0)) out[key] = 'too_short'; }
      else if (f.type === 'color' && !v && !f.allowEmpty) out[key] = 'color';
      else if ((f.type === 'channel' || f.type === 'role') && f.required && !v) out[key] = 'required';
    }
    return Object.keys(out).length ? { ...out } : null;
  }
  function showErrors(map) {
    S.errors = Object.assign(nullo(), map);
    let firstBad = null;
    for (const i of S.insts) {
      const code = S.errors[i.key] || null;
      i.setError(code);
      if (code) {
        firstBad ||= i;
        const sec = i.row.closest('.sec');
        if (sec?.dataset.collapsed === 'true') { sec.dataset.collapsed = 'false'; sec.querySelector('.sec-head')?.setAttribute('aria-expanded', 'true'); }
      }
    }
    firstBad?.row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return !!firstBad;
  }
  async function save() {
    if (S.saving || !isDirty()) return;
    if (custom()) { S.saving = true; updateSavebar(); try { if (await custom().save()) refreshOverview(); } finally { S.saving = false; updateSavebar(); } return; }
    const local = localErrors();
    if (local) { showErrors(local); toast(t('fix'), 'err'); return; }
    S.saving = true; updateSavebar();
    const gid = S.gid, mid = S.mid;
    try {
      const out = await api(`/api/guilds/${gid}/modules/${mid}`, { method: 'PUT', body: { values: { ...S.draft } } });
      if (S.gid !== gid || S.mid !== mid) return;
      S.view.values = out.values; S.base = baseOf(S.view); S.draft = nullo(); S.errors = nullo();
      for (const i of S.insts) { i.write(S.base[i.key]); i.setDirty(false); i.setError(null); }
      toast(t('saved'));
      refreshOverview();
    } catch (e) {
      if (e.code === 'invalid' && e.data?.errors) { if (!showErrors(e.data.errors)) toast(t('e.default'), 'err'); else toast(t('fix'), 'err'); }
      else if (e.code === 'rejected') toast(pick(e.data?.message) || t('e.default'), 'err');
      else if (e.code !== 'login_required') toast(errText(e.code), 'err');
    } finally { S.saving = false; updateSavebar(); }
  }

  /* ------------------------------------------------------------------ sign out, start */
  async function logout() {
    try { await api('/api/logout', { method: 'POST', body: {} }); } catch { /* already gone */ }
    S.me.user = null; S.me.csrf = null; S.me.guilds = [];
    S.note = null; S.draft = nullo(); S.ov = null; S.gid = null; S.mid = null;
    history.replaceState(null, '', '/dashboard#/');
    S.hash = '#/';
    S.screen = { name: 'login' };
    render();
  }

  (async () => {
    render();
    try { S.me = await api('/api/me'); } catch { S.me = { configured: false, user: null, guilds: [] }; S.screen = { name: 'fatal' }; render(); return; }
    const q = new URLSearchParams(location.search);
    if (q.has('error')) {
      const code = q.get('error');
      S.note = /^[a-z_]{1,24}$/.test(code || '') ? code : 'failed';
      history.replaceState(null, '', `${location.pathname}${location.hash}`);
    }
    route();
  })();
})();
