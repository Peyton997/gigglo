// The "Role panels" page of the dashboard: the list of panels and an editor with a live preview that looks like Discord.
// Server side: dashboard-roles.mjs. Names from Discord are inserted as text only; colours go through the CSSOM (strict CSP).
(() => {
  'use strict';
  const { h, toast } = GUI;

  /* ------------------------------------------------------------------ words: [English, Türkçe] */
  const T = {
    new: ['New panel', 'Yeni panel'], colors: ['Colour roles', 'Renk rolleri'], pings: ['Notification roles', 'Bildirim rolleri'],
    colorsAsk: ['Create 8 colour roles with no permissions and a ready panel?', 'İzinsiz 8 renk rolü ve hazır bir panel oluşturulsun mu?'],
    pingsAsk: ['Create 4 notification roles with no permissions and a ready panel?', 'İzinsiz 4 bildirim rolü ve hazır bir panel oluşturulsun mu?'],
    create: ['Create', 'Oluştur'], emptyTitle: ['No role panels yet', 'Henüz rol paneli yok'],
    emptyText: ['Make one from scratch, or let Gigglo create colour or notification roles for you.', 'Sıfırdan bir panel yap ya da renk veya bildirim rollerini Gigglo oluştursun.'],
    botPerm: ['Gigglo needs the Manage Roles permission in your server, and its role must be above the roles it hands out.', 'Gigglo\'nun sunucuda Rolleri Yönet iznine ihtiyacı var; rolü de dağıtacağı rollerin üstünde olmalı.'],
    live: ['Live in #{ch}', '#{ch} kanalında'], liveGone: ['Published', 'Yayında'], draft: ['Draft', 'Taslak'], roles: ['{n} roles', '{n} rol'], picks: ['{n} picks', '{n} seçim'],
    back: ['All panels', 'Tüm paneller'], open: ['Open in Discord', 'Discord\'da aç'], preview: ['Live preview', 'Canlı önizleme'],
    sTexts: ['Texts', 'Yazılar'], sDesign: ['Design', 'Tasarım'], sRoles: ['Roles', 'Roller'], sRules: ['Rules', 'Kurallar'], sPublish: ['Publish', 'Yayınla'],
    name: ['Name (only staff see it)', 'Ad (sadece yetkililer görür)'], title: ['Title', 'Başlık'], text: ['Message', 'Mesaj'], footer: ['Small line under the buttons', 'Butonların altındaki küçük satır'], placeholder: ['Dropdown placeholder', 'Menü yer tutucu yazısı'],
    style: ['Style', 'Stil'], buttons: ['Buttons', 'Butonlar'], menu: ['Dropdown', 'Açılır menü'], both: ['Both', 'İkisi'],
    accent: ['Side colour', 'Kenar rengi'], custom: ['Custom', 'Özel'], noStripe: ['None', 'Yok'],
    banner: ['Banner', 'Afiş'], bAuto: ['Automatic', 'Otomatik'], bUrl: ['My image', 'Kendi görselim'], bNone: ['None', 'Yok'],
    thumb: ['Small picture', 'Küçük görsel'], thumbServer: ['Server icon', 'Sunucu simgesi'], url: ['https:// image link', 'https:// görsel bağlantısı'],
    showList: ['Role list', 'Rol listesi'], hint: ['Hint line', 'İpucu satırı'], clearBtn: ['“Remove all” button', '“Hepsini kaldır” butonu'],
    addRole: ['Add a role…', 'Rol ekle…'], noRoles: ['No roles yet. Add the first one above.', 'Henüz rol yok. Yukarıdan ilkini ekle.'],
    label: ['Button text (empty = role name)', 'Buton yazısı (boş = rol adı)'], emoji: ['Emoji', 'Emoji'], emojiPh: ['🎮 or :server_emoji:', '🎮 ya da :sunucu_emojisi:'], serverEmoji: ['Server emoji…', 'Sunucu emojisi…'],
    desc: ['Description', 'Açıklama'], color: ['Button colour', 'Buton rengi'], up: ['Move up', 'Yukarı taşı'], down: ['Move down', 'Aşağı taşı'], remove: ['Remove', 'Çıkar'], edit: ['Customise', 'Özelleştir'],
    why_managed: ['managed by an app', 'bir uygulama yönetiyor'], why_privileged: ['has staff permissions', 'yetkili izni var'], why_above: ['above Gigglo', 'Gigglo\'nun üstünde'], why_yours: ['above your highest role', 'senin rolünün üstünde'], why_gone: ['not available', 'kullanılamıyor'], why_everyone: ['@everyone', '@everyone'],
    broken: ['Hidden from members: it cannot be handed out right now.', 'Üyelere gösterilmiyor: şu an verilemiyor.'],
    tooMany: ['This style holds up to {max} roles.', 'Bu stil en fazla {max} rol alır.'], sort: ['Sort A → Z', 'A → Z sırala'],
    behavior: ['What a tap does', 'Dokununca ne olsun'],
    bh_toggle: ['Add or remove', 'Ekle / çıkar'], bh_toggle_d: ['Tap to get it, tap again to drop it', 'Dokun al, tekrar dokun bırak'],
    bh_single: ['Only one', 'Sadece bir tane'], bh_single_d: ['Picking another swaps it', 'Başkasını seçince değişir'],
    bh_verify: ['Verify', 'Doğrulama'], bh_verify_d: ['Gives the role, never takes it back', 'Rolü verir, geri almaz'],
    bh_remove: ['Remove only', 'Sadece çıkarma'], bh_remove_d: ['Members can drop roles', 'Üyeler rol bırakabilir'],
    max: ['Most roles per member', 'Üye başına en fazla rol'], noLimit: ['No limit', 'Sınır yok'], required: ['Required role to use the panel', 'Paneli kullanmak için gereken rol'], nobody: ['Anyone', 'Herkes'],
    channel: ['Channel', 'Kanal'], pickChannel: ['Choose a channel…', 'Kanal seç…'], publish: ['Publish', 'Yayınla'], move: ['Move here', 'Buraya taşı'], update: ['Update message', 'Mesajı güncelle'],
    publishHint: ['Every saved change updates the live message.', 'Kaydedilen her değişiklik yayındaki mesaja yansır.'],
    dup: ['Duplicate', 'Kopyala'], del: ['Delete panel', 'Paneli sil'], delAsk: ['The panel and its message will be removed. Members keep their roles.', 'Panel ve mesajı kaldırılır. Üyelerin rolleri kalır.'], delYes: ['Delete', 'Sil'],
    published: ['The panel is live.', 'Panel yayında.'], saved: ['Saved.', 'Kaydedildi.'], savedLive: ['Saved and updated in Discord.', 'Kaydedildi ve Discord\'da güncellendi.'], deleted: ['Panel deleted.', 'Panel silindi.'],
    noEmoji: ['An emoji could not be used, so the panel was posted without emojis.', 'Bir emoji kullanılamadı, panel emojisiz gönderildi.'],
    retry: ['Try again', 'Tekrar dene'], ownImage: ['Your image shows in Discord', 'Görselin Discord\'da görünür'],
  };
  const t = (key, vars) => {
    let s = T[key] ? T[key][GI18n.lang === 'tr' ? 1 : 0] : key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
    return s;
  };

  const ACCENTS = { none: null, lime: '#C8F135', coral: '#FF5A47', pink: '#FF8FB8', violet: '#8F7BFF', ocean: '#4CC9F0', mint: '#35D9A0', gold: '#F2C14E', snow: '#F4F4F0' };
  const BUTTONS = ['gray', 'blurple', 'green', 'red'];
  const BEHAVIORS = ['toggle', 'single', 'verify', 'remove'];
  const CUSTOM = /^<(a?):([A-Za-z0-9_]{2,32}):(\d{17,20})>$/;
  const safeCdn = (u) => (typeof u === 'string' && /^https:\/\/(?:cdn|media)\.discordapp\.(?:com|net)\//.test(u) ? u : null);
  /** A word of the Discord message itself (server's language, from the server). */
  const word = (key, n) => String(R.data.words[key] ?? '').replace('{n}', n);
  const roleHex = (r) => (r?.color ? `#${Number(r.color).toString(16).padStart(6, '0')}` : '#99aab5');

  /* ------------------------------------------------------------------ state (lives while this page is open) */
  const fresh = () => ({ gid: null, ctx: null, data: null, error: null, openId: null, draft: null, base: '', busy: false, openRole: null, closed: {}, box: null, banner: { key: '', src: '', timer: 0, seq: 0 } });
  let R = fresh();

  const snapshot = () => (R.draft ? JSON.stringify({ name: R.draft.name, data: R.draft.data }) : '');
  const changes = () => (R.draft && snapshot() !== R.base ? 1 : 0);
  const current = () => R.data?.panels.find((p) => p.id === R.openId) || null;
  const roleMap = () => new Map(R.data.roles.map((r) => [r.id, r]));
  const maxItems = (mode) => (mode === 'both' ? R.data.limits.itemsBoth : R.data.limits.items);
  const url = (path = '') => `/api/guilds/${R.gid}/panels${path}`;
  const errorText = (e) => (e.code === 'rejected' ? GI18n.pick(e.data?.message) : R.ctx.errText(e.code));

  function setDraft(p) {
    R.openId = p?.id || null;
    R.draft = p ? structuredClone({ name: p.name, data: p.data, rev: p.rev }) : null;
    R.base = snapshot();
  }
  function store(panel) {
    const i = R.data.panels.findIndex((p) => p.id === panel.id);
    if (i < 0) R.data.panels.push(panel); else R.data.panels[i] = panel;
  }
  const changed = () => R.ctx.changed();

  /* ------------------------------------------------------------------ talking to the server */
  async function load() {
    const state = R;
    try {
      const data = await state.ctx.api(url());
      if (state !== R) return;
      R.data = data; R.error = null;
    } catch (e) { if (state !== R) return; R.error = errorText(e); }
    paint();
  }
  /** Runs one request at a time and shows what went wrong. Returns the answer or null. */
  async function send(path, method, body) {
    if (R.busy) return null;
    const state = R;
    R.busy = true; R.box?.classList.add('busy');
    try {
      const out = await R.ctx.api(url(path), { method, ...(body === undefined ? {} : { body }) });
      return state === R ? out : null;
    } catch (e) {
      if (e.code !== 'login_required') toast(errorText(e), 'err', 6000);
      return null;
    } finally { state.busy = false; state.box?.classList.remove('busy'); changed(); }
  }
  async function save() {
    if (!changes()) return true;
    const out = await send(`/${R.openId}`, 'PUT', { name: R.draft.name, rev: R.draft.rev, data: R.draft.data });
    if (!out) return false;
    store(out.panel); setDraft(out.panel); paint(); changed();
    toast(out.panel.channelId ? t('savedLive') : t('saved'));
    return true;
  }
  function discard() {
    if (!R.draft) return;
    setDraft(current()); R.banner.key = ''; paint(); changed();
  }
  async function add(body) {
    const out = await send('', 'POST', body);
    if (!out) return;
    store(out.panel); setDraft(out.panel); R.openRole = null; R.banner.key = '';
    if (body.preset) { R.data = null; paint(); await load(); } else paint(); // a preset creates roles: fetch them
    window.scrollTo({ top: 0 });
  }
  async function preset(kind) {
    if (await R.ctx.confirm({ title: t(kind), text: t(`${kind}Ask`), ok: t('create') })) await add({ preset: kind });
  }
  async function publish(channelId) {
    if (!channelId) { toast(t('pickChannel'), 'err'); return; }
    if (changes() && !(await save())) return;
    const out = await send(`/${R.openId}/publish`, 'POST', { channelId });
    if (!out) return;
    store(out.panel); setDraft(out.panel); paint(); changed();
    toast(out.stripped ? t('noEmoji') : t('published'), out.stripped ? 'err' : 'ok');
  }
  async function destroy() {
    if (!(await R.ctx.confirm({ title: t('del'), text: t('delAsk'), ok: t('delYes'), danger: true }))) return;
    const id = R.openId;
    if (!(await send(`/${id}`, 'DELETE'))) return;
    R.data.panels = R.data.panels.filter((p) => p.id !== id);
    setDraft(null); paint(); changed(); toast(t('deleted'));
  }

  /* ------------------------------------------------------------------ drawing */
  function paint() {
    const box = R.box;
    if (!box) return;
    if (R.error) { box.replaceChildren(h('div', { class: 'notice err' }, R.ctx.icon('circle-alert', 20), h('div', {}, R.error)), h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { R.error = null; paint(); load(); } }, t('retry'))); return; }
    if (!R.data) { box.replaceChildren(h('div', { class: 'skeleton skel-card' }), h('div', { class: 'skeleton skel-card' })); return; }
    if (R.openId && !current()) setDraft(null);
    box.replaceChildren(...[R.data.botCanManage ? null : h('div', { class: 'notice warn' }, R.ctx.icon('triangle-alert', 20), h('div', {}, t('botPerm'))), R.draft ? editor() : list()].filter(Boolean));
    if (R.draft) scheduleBanner();
  }

  const channelName = (id) => R.ctx.channels().find((c) => c.id === id)?.name;
  const statusPill = (p) => (p.channelId
    ? h('span', { class: 'pill ok' }, channelName(p.channelId) ? t('live', { ch: channelName(p.channelId) }) : t('liveGone'))
    : h('span', { class: 'pill off' }, t('draft')));

  function starters() {
    return h('div', { class: 'rp-starters' },
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => add({}) }, R.ctx.icon('plus', 16), t('new')),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => preset('colors') }, '🎨 ', t('colors')),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => preset('pings') }, '🔔 ', t('pings')));
  }
  function list() {
    const panels = R.data.panels;
    if (!panels.length) return h('div', { class: 'card rp-empty' }, h('div', { class: 'rp-empty-mark' }, '🎭'), h('h2', {}, t('emptyTitle')), h('p', {}, t('emptyText')), starters());
    return h('div', { class: 'stack' }, starters(), h('div', { class: 'rp-grid' }, panels.map((p) => {
      const card = h('button', { class: 'card hoverable rp-card', type: 'button', onclick: () => { setDraft(p); R.openRole = null; R.banner.key = ''; paint(); changed(); window.scrollTo({ top: 0 }); } },
        h('span', { class: 'rp-stripe' }),
        h('h3', {}, p.name),
        h('p', {}, `${t(p.data.mode)} · ${t('roles', { n: p.data.items.length })} · ${t('picks', { n: p.uses })}`),
        statusPill(p));
      card.style.setProperty('--accent', p.data.accent || '#5865f2');
      return card;
    })));
  }

  /* ---------------- editor */
  const update = (fn, repaint = false) => { fn(R.draft.data); if (repaint) paint(); else refreshPreview(); changed(); };

  function field(label, control, extra) {
    const id = control.id || (control.id = `rp-${Math.random().toString(36).slice(2, 9)}`);
    return h('div', { class: 'rp-field' }, h('label', { for: id, class: 'field-label' }, label), control, extra || null);
  }
  function group(label, control) { return h('div', { class: 'rp-field', role: 'group', 'aria-label': label }, h('div', { class: 'field-label' }, label), control); }
  function input(value, max, onInput, attrs = {}) {
    const el = h('input', { class: 'input', type: 'text', maxlength: max, autocomplete: 'off', ...attrs });
    el.value = value || '';
    el.addEventListener('input', () => onInput(el.value));
    return el;
  }
  function select(options, value, onChange) {
    const el = h('select', { class: 'select' }, options.map((o) => h('option', { value: o.value, disabled: o.disabled }, o.label)));
    el.value = value;
    el.addEventListener('change', () => onChange(el.value));
    return el;
  }
  const segmented = (options, value, onPick) => h('div', { class: 'rp-seg' }, options.map((o) => h('button', { type: 'button', 'aria-pressed': String(o.value === value), onclick: () => onPick(o.value) }, o.label)));
  function toggle(label, on, onChange) {
    const el = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label });
    el.checked = on;
    el.addEventListener('change', () => onChange(el.checked));
    return h('div', { class: 'rp-toggle' }, h('span', { class: 'field-label' }, label), h('span', { class: 'switch' }, el, h('span', { class: 'track' })));
  }
  function section(id, emoji, title, ...body) {
    const closed = !!R.closed[id];
    const head = h('button', { class: 'sec-head', type: 'button', 'aria-expanded': String(!closed) }, h('span', { class: 'emoji' }, emoji), h('div', { class: 'grow' }, h('h2', {}, title)), R.ctx.icon('chevron-down', 18));
    const sec = h('section', { class: 'card sec', 'data-collapsed': String(closed), 'data-section': id }, head, h('div', { class: 'sec-body rp-body' }, ...body));
    head.addEventListener('click', () => { R.closed[id] = sec.dataset.collapsed !== 'true'; sec.dataset.collapsed = String(R.closed[id]); head.setAttribute('aria-expanded', String(!R.closed[id])); });
    return sec;
  }

  function editor() {
    const p = current(), d = R.draft.data, lim = R.data.limits;
    const top = h('div', { class: 'rp-top' },
      h('button', { class: 'back', type: 'button', onclick: async () => {
        if (changes() && !(await R.ctx.confirm({ title: R.ctx.t('leave.title'), text: R.ctx.t('leave.text'), ok: R.ctx.t('leave.ok'), cancel: R.ctx.t('leave.stay'), danger: true }))) return;
        setDraft(null); paint(); changed();
      } }, R.ctx.icon('chevron-left', 16), t('back')),
      statusPill(p),
      p.link ? h('a', { class: 'btn btn-ghost btn-sm', href: p.link, target: '_blank', rel: 'noopener' }, R.ctx.icon('external-link', 14), t('open')) : null);

    const texts = section('texts', '✏️', t('sTexts'),
      field(t('name'), input(R.draft.name, lim.name, (v) => { R.draft.name = v; refreshPreview(); changed(); })),
      field(t('title'), input(d.title, lim.title, (v) => update((x) => { x.title = v; }))),
      field(t('text'), (() => { const a = h('textarea', { class: 'input rp-area', maxlength: lim.text, rows: 4 }); a.value = d.text; a.addEventListener('input', () => update((x) => { x.text = a.value; })); return a; })()),
      field(t('footer'), input(d.footer, lim.footer, (v) => update((x) => { x.footer = v; }))),
      d.mode === 'buttons' ? null : field(t('placeholder'), input(d.placeholder, lim.placeholder, (v) => update((x) => { x.placeholder = v; }))));

    const accentKey = Object.keys(ACCENTS).find((k) => ACCENTS[k] === (d.accent || null));
    const swatches = h('div', { class: 'rp-swatches' }, Object.entries(ACCENTS).map(([k, hex]) => {
      const b = h('button', { type: 'button', class: `rp-swatch${hex ? '' : ' none'}`, 'aria-pressed': String(k === accentKey), title: hex ? k : t('noStripe'), 'aria-label': hex ? k : t('noStripe'), onclick: () => update((x) => { x.accent = hex; }, true) });
      if (hex) b.style.setProperty('--c', hex);
      return b;
    }), (() => {
      const c = h('input', { type: 'color', class: 'rp-picker', title: t('custom'), 'aria-label': t('custom'), 'aria-pressed': String(!accentKey) });
      c.value = (d.accent || '#5865f2').toLowerCase();
      c.addEventListener('input', () => update((x) => { x.accent = c.value.toUpperCase(); }));
      c.addEventListener('change', () => paint());
      return c;
    })());
    const design = section('design', '🎨', t('sDesign'),
      group(t('style'), segmented(['buttons', 'menu', 'both'].map((m) => ({ value: m, label: t(m) })), d.mode, (m) => {
        if (d.items.length > maxItems(m)) { toast(t('tooMany', { max: maxItems(m) }), 'err'); return; }
        update((x) => { x.mode = m; }, true);
      })),
      group(t('accent'), swatches),
      group(t('banner'), segmented([{ value: 'auto', label: t('bAuto') }, { value: 'url', label: t('bUrl') }, { value: 'none', label: t('bNone') }], d.banner, (v) => update((x) => { x.banner = v; }, true))),
      d.banner === 'url' ? field(t('url'), input(d.bannerUrl, lim.url, (v) => update((x) => { x.bannerUrl = v.trim(); }), { inputmode: 'url', placeholder: 'https://' })) : null,
      group(t('thumb'), segmented([{ value: 'none', label: t('bNone') }, { value: 'server', label: t('thumbServer') }, { value: 'url', label: t('bUrl') }], d.thumb, (v) => update((x) => { x.thumb = v; }, true))),
      d.thumb === 'url' ? field(t('url'), input(d.thumbUrl, lim.url, (v) => update((x) => { x.thumbUrl = v.trim(); }), { inputmode: 'url', placeholder: 'https://' })) : null,
      toggle(t('showList'), d.showList, (v) => update((x) => { x.showList = v; })),
      toggle(t('hint'), d.hint, (v) => update((x) => { x.hint = v; })),
      toggle(t('clearBtn'), d.clear, (v) => update((x) => { x.clear = v; })));

    const roles = section('roles', '🧩', `${t('sRoles')} · ${d.items.length}/${maxItems(d.mode)}`, ...rolesEditor());

    const req = [{ value: '', label: t('nobody') }, ...R.data.roles.map((r) => ({ value: r.id, label: `@${r.name}` }))];
    const maxes = [...new Set([0, 1, 2, 3, 5, 10, d.max])].sort((a, b) => a - b);
    const rules = section('rules', '⚙️', t('sRules'),
      group(t('behavior'), h('div', { class: 'rp-choices' }, BEHAVIORS.map((b) => h('button', { type: 'button', class: 'rp-choice', 'aria-pressed': String(d.behavior === b), onclick: () => update((x) => { x.behavior = b; }, true) },
        h('b', {}, t(`bh_${b}`)), h('small', {}, t(`bh_${b}_d`)))))),
      d.behavior === 'single' || d.behavior === 'remove' ? null : field(t('max'), select(maxes.map((n) => ({ value: String(n), label: n ? String(n) : t('noLimit') })), String(d.max), (v) => update((x) => { x.max = Number(v); }))),
      field(t('required'), select(req, d.required || '', (v) => update((x) => { x.required = v || null; }))));

    const channels = R.ctx.channels().filter((c) => c.kind === 'text' || c.kind === 'announcement').sort((a, b) => a.pos - b.pos);
    const where = select([{ value: '', label: t('pickChannel') }, ...channels.map((c) => ({ value: c.id, label: `# ${c.name}` }))], channels.some((c) => c.id === p.channelId) ? p.channelId : '', () => { go.textContent = goLabel(); });
    const goLabel = () => (!p.channelId ? t('publish') : where.value && where.value !== p.channelId ? t('move') : t('update'));
    const go = h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => publish(where.value) }, goLabel());
    const pub = section('publish', '📤', t('sPublish'),
      field(t('channel'), where),
      go,
      h('p', { class: 'hint' }, t('publishHint')),
      h('div', { class: 'rp-row' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => { if (changes() && !(await save())) return; await add({ from: R.openId }); } }, R.ctx.icon('layers', 14), t('dup')),
        h('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: destroy }, R.ctx.icon('trash-2', 14), t('del'))));

    return h('div', { class: 'stack' }, top,
      h('div', { class: 'rp-layout' },
        h('aside', { class: 'rp-preview' }, h('div', { class: 'rp-preview-head' }, R.ctx.icon('eye', 15), t('preview')), h('div', { class: 'rp-preview-body' }, preview())),
        h('div', { class: 'rp-form stack' }, texts, design, roles, rules, pub)));
  }

  function rolesEditor() {
    const d = R.draft.data, byId = roleMap();
    const taken = new Set(d.items.map((x) => x.role));
    const options = R.data.roles.filter((r) => !taken.has(r.id)).map((r) => {
      const why = r.issue || (r.mine ? null : 'yours');
      return { value: r.id, label: why ? `@${r.name} — ${t(`why_${why}`)}` : `@${r.name}`, disabled: !!why };
    });
    const adder = select([{ value: '', label: t('addRole') }, ...options], '', (id) => {
      if (!id) return;
      if (d.items.length >= maxItems(d.mode)) { toast(t('tooMany', { max: maxItems(d.mode) }), 'err'); adder.value = ''; return; }
      R.openRole = null;
      update((x) => { x.items.push({ role: id, label: '', emoji: '', desc: '', color: 'gray' }); }, true);
    });
    adder.setAttribute('aria-label', t('addRole'));
    const move = (i, to) => update((x) => { [x.items[i], x.items[to]] = [x.items[to], x.items[i]]; }, true);
    const iconButton = (name, label, onclick, disabled) => h('button', { type: 'button', class: 'rp-icon', title: label, 'aria-label': label, disabled, onclick }, R.ctx.icon(name, 15));

    const rows = d.items.map((x, i) => {
      const role = byId.get(x.role);
      const open = R.openRole === x.role;
      const name = role?.name || x.role;
      const dot = h('span', { class: 'rdot' });
      dot.style.setProperty('--c', roleHex(role));
      const head = h('div', { class: 'rp-role-head' },
        h('button', { type: 'button', class: 'rp-role-name', 'aria-expanded': String(open), title: t('edit'), onclick: () => { R.openRole = open ? null : x.role; paint(); } },
          dot, h('span', { class: 'rp-emoji' }, emojiNode(x.emoji)), h('span', { class: 't' }, name), x.label ? h('small', {}, x.label) : null, R.ctx.icon('sliders-horizontal', 15)),
        iconButton('chevron-down', t('down'), () => move(i, i + 1), i === d.items.length - 1),
        iconButton('chevron-down', t('up'), () => move(i, i - 1), i === 0),
        iconButton('x', t('remove'), () => { R.openRole = null; update((y) => { y.items.splice(i, 1); }, true); }));
      head.querySelectorAll('.rp-icon')[1].classList.add('flip');
      const bad = !role || role.issue;
      const body = open ? h('div', { class: 'rp-role-body' },
        field(t('label'), input(x.label, R.data.limits.label, (v) => update((y) => { y.items[i].label = v; }))),
        field(t('emoji'), input(shortEmoji(x.emoji), 60, (v) => update((y) => { y.items[i].emoji = longEmoji(v.trim()); }), { placeholder: t('emojiPh') }),
          R.data.emojis.length ? (() => { const s = select([{ value: '', label: t('serverEmoji') }, ...R.data.emojis.map((e) => ({ value: `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`, label: `:${e.name}:` }))], '', (v) => { if (v) update((y) => { y.items[i].emoji = v; }, true); }); s.setAttribute('aria-label', t('serverEmoji')); return s; })() : null),
        field(t('desc'), input(x.desc, R.data.limits.desc, (v) => update((y) => { y.items[i].desc = v; }))),
        group(t('color'), h('div', { class: 'rp-swatches' }, BUTTONS.map((c) => h('button', { type: 'button', class: `rp-swatch btn-${c}`, 'aria-pressed': String((x.color || 'gray') === c), 'aria-label': c, title: c, onclick: () => update((y) => { y.items[i].color = c; }, true) }))))) : null;
      return h('li', { class: `rp-role${open ? ' open' : ''}${bad ? ' bad' : ''}` }, head, bad ? h('div', { class: 'field-err' }, t('broken')) : null, body);
    });
    const sort = d.items.length > 1 ? h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: () => update((x) => { const key = (y) => y.label || byId.get(y.role)?.name || ''; x.items.sort((a, b) => key(a).localeCompare(key(b), GI18n.lang)); }, true) }, t('sort')) : null;
    return [adder, rows.length ? h('ul', { class: 'rp-roles' }, rows) : h('p', { class: 'none' }, t('noRoles')), sort];
  }

  /* ---------------- emojis */
  const shortEmoji = (e) => { const m = CUSTOM.exec(e || ''); return m ? `:${m[2]}:` : e || ''; };
  function longEmoji(v) {
    const m = /^:([A-Za-z0-9_]{2,32}):$/.exec(v);
    const found = m && R.data.emojis.find((e) => e.name.toLowerCase() === m[1].toLowerCase());
    return found ? `<${found.animated ? 'a' : ''}:${found.name}:${found.id}>` : v;
  }
  function emojiNode(e) {
    const m = CUSTOM.exec(e || '');
    if (!m) return document.createTextNode(e || '');
    return h('img', { class: 'rp-cemoji', src: `https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? 'gif' : 'png'}?size=48`, alt: `:${m[2]}:`, referrerpolicy: 'no-referrer' });
  }

  /* ---------------- the preview (a picture of the Discord message; nothing in it is clickable) */
  /** **bold**, role mentions and custom emojis; everything else is plain text. */
  function rich(line, byId) {
    return line.split(/(\*\*[^*]+\*\*|<@&\d{17,20}>|<a?:[A-Za-z0-9_]{2,32}:\d{17,20}>)/).filter(Boolean).map((part) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return h('b', {}, part.slice(2, -2));
      const m = /^<@&(\d{17,20})>$/.exec(part);
      if (m) { const r = byId.get(m[1]); const pill = h('span', { class: 'dc-mention' }, `@${r?.name || m[1]}`); if (r?.color) pill.style.setProperty('--c', roleHex(r)); return pill; }
      return CUSTOM.test(part) ? emojiNode(part) : document.createTextNode(part);
    });
  }
  const lines = (s, byId) => String(s || '').split('\n').map((line) => {
    const head = /^(#{1,3}) (.*)$/.exec(line);
    if (head) return h('div', { class: `dc-h dc-h${head[1].length}` }, rich(head[2], byId));
    if (line.startsWith('-# ')) return h('div', { class: 'dc-small' }, rich(line.slice(3), byId));
    return h('div', { class: 'dc-line' }, line ? rich(line, byId) : '\u00a0');
  });

  function preview() {
    const d = R.draft.data, byId = roleMap();
    const items = d.items.filter((x) => byId.has(x.role) && !byId.get(x.role).issue);
    const name = (x) => x.label || byId.get(x.role).name;
    const card = h('div', { class: `dc-card${d.accent ? ' accent' : ''}` });
    if (d.accent) card.style.setProperty('--accent', d.accent);

    if (d.banner === 'auto') card.append(R.banner.src ? h('img', { class: 'dc-banner', src: R.banner.src, alt: '' }) : h('div', { class: 'dc-banner wait' }));
    else if (d.banner === 'url' && d.bannerUrl) card.append(h('div', { class: 'dc-banner own' }, t('ownImage')));

    const head = h('div', { class: 'dc-text' }, d.title ? lines(`## ${d.title}`, byId) : null, d.text ? lines(d.text, byId) : null,
      d.showList && items.length ? h('div', { class: 'dc-list' }, items.map((x) => h('div', { class: 'dc-line' }, emojiNode(x.emoji || '▫️'), ' ', rich(`<@&${x.role}>`, byId), x.desc ? ` — ${x.desc}` : ''))) : null);
    const icon = safeCdn(R.ctx.guild()?.icon);
    const thumb = d.thumb === 'server' && icon ? h('img', { class: 'dc-thumb', src: icon, alt: '', referrerpolicy: 'no-referrer' }) : d.thumb === 'url' && d.thumbUrl ? h('div', { class: 'dc-thumb own' }, '🖼️') : null;
    card.append(h('div', { class: 'dc-head' }, head, thumb));

    if (d.mode !== 'menu' && items.length) {
      if (head.childNodes.length) card.append(h('hr'));
      for (let k = 0; k < items.length; k += 5) card.append(h('div', { class: 'dc-row' }, items.slice(k, k + 5).map((x) => h('span', { class: `dc-btn btn-${x.color || 'gray'}` }, x.emoji ? h('span', {}, emojiNode(x.emoji)) : null, name(x)))));
    }
    if (d.mode !== 'buttons' && items.length) {
      if (d.mode === 'menu' && head.childNodes.length) card.append(h('hr'));
      card.append(h('div', { class: 'dc-select' }, h('span', {}, d.placeholder || word('menu_ph')), R.ctx.icon('chevron-down', 16)));
    }
    const hintKey = d.behavior === 'toggle' ? (d.mode === 'menu' ? 'hint_toggle_m' : 'hint_toggle_b') : `hint_${d.behavior}`;
    const footer = d.footer || (d.hint && items.length ? `${word(hintKey)}${d.max > 0 && d.behavior !== 'single' && d.behavior !== 'remove' ? ` ${word('hint_max', d.max)}` : ''}` : '');
    const clear = d.clear && d.behavior !== 'verify' && items.length > 0;
    if (footer || clear) {
      card.append(h('hr'), h('div', { class: 'dc-foot' }, h('div', { class: 'dc-small' }, rich(footer || word('clear_foot'), byId)), clear ? h('span', { class: 'dc-btn btn-gray' }, word('clear')) : null));
    }
    return h('div', { class: 'dc', 'aria-hidden': 'true' },
      h('img', { class: 'dc-av', src: '/assets/img/mark-96.png', alt: '' }),
      h('div', { class: 'dc-main' }, h('div', { class: 'dc-who' }, h('b', {}, 'Gigglo'), h('span', { class: 'dc-tag' }, 'APP')), card));
  }
  function refreshPreview() {
    R.box?.querySelector('.rp-preview-body')?.replaceChildren(preview());
    scheduleBanner();
  }
  /** The automatic banner is drawn by the server, a moment after the last change that shows on it. */
  function scheduleBanner() {
    const d = R.draft?.data;
    if (!d || d.banner !== 'auto') return;
    const key = JSON.stringify([d.title, R.draft.name, d.accent, d.items.map((x) => x.role)]);
    if (key === R.banner.key) return;
    const state = R, seq = ++state.banner.seq;
    state.banner.key = key;
    clearTimeout(state.banner.timer);
    state.banner.timer = setTimeout(async () => {
      try {
        const out = await state.ctx.api(url('/preview'), { method: 'POST', body: { name: state.draft?.name, data: state.draft?.data } });
        if (state !== R || seq !== state.banner.seq || !/^data:image\/png;base64,/.test(out.banner)) return;
        state.banner.src = out.banner;
        state.box?.querySelector('.rp-preview-body')?.replaceChildren(preview());
      } catch { state.banner.key = ''; }
    }, 500);
  }

  window.GRoles = {
    /** @param ctx { gid, api, confirm, icon, errText, t, channels(), guild(), changed() } */
    mount(ctx) {
      if (R.gid !== ctx.gid) R = fresh();
      R.gid = ctx.gid; R.ctx = ctx;
      R.box = h('div', { class: 'rp stack' });
      paint();
      if (!R.data && !R.error) load();
      return R.box;
    },
    reset() { clearTimeout(R.banner.timer); R = fresh(); },
    changes, save, discard,
  };
})();
