// Role Studio. /roles builds role panels (buttons, a dropdown or both) with a full editor, posts them as Components V2
// messages and hands out the roles. The website edits the same panels through the `roles` dashboard hook below.
import {
  ActionRowBuilder, ChannelType, MessageFlags, ModalBuilder, PermissionFlagsBits as P, SlashCommandBuilder,
  TextInputBuilder, TextInputStyle,
} from 'discord.js';
import {
  ACCENTS, BANNERS, BEHAVIORS, BUTTON_COLORS, LIMITS, MODES, THUMBS, actorCanGrant, clip, legacyId, maxItems, newPanelId,
  normalizePanel, parseColor, parseEmoji, parseUrl, pgStore, planClick, roleIssue,
} from './roles-core.mjs';
import { drawRoleBanner } from './roles-card.mjs';
import { studioLang, t } from './roles-text.mjs';
import {
  buildPanel, deleteView, designView, editorView, homeView, noticeCard, publishView, quickView, resultCard, roleView, rolesView, rulesView,
} from './roles-view.mjs';

const LEGACY_ID = 'gigglo:roles:pick';
const V2 = MessageFlags.IsComponentsV2;
const EPH = MessageFlags.Ephemeral;
const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

export const QUICK = {
  colors: {
    behavior: 'single', title: 'd_colors', text: 'd_colors_t', clear: true,
    roles: [['🔴', 'Red', 'Kırmızı', 0xE74C3C], ['🟠', 'Orange', 'Turuncu', 0xE67E22], ['🟡', 'Yellow', 'Sarı', 0xF1C40F], ['🟢', 'Green', 'Yeşil', 0x2ECC71],
      ['🩵', 'Cyan', 'Turkuaz', 0x1ABC9C], ['🔵', 'Blue', 'Mavi', 0x3498DB], ['🟣', 'Purple', 'Mor', 0x9B59B6], ['🩷', 'Pink', 'Pembe', 0xFF73C6]],
  },
  pings: {
    behavior: 'toggle', title: 'd_pings', text: 'd_pings_t', clear: false,
    roles: [['📢', 'Announcements', 'Duyurular', 0x5865F2], ['🎉', 'Giveaways', 'Çekilişler', 0xF1C40F], ['🎮', 'Events', 'Etkinlikler', 0x2ECC71], ['📰', 'Updates', 'Güncellemeler', 0x4CC9F0]],
  },
};
const quickList = (kind, lang) => QUICK[kind].roles.map(([emoji, en, tr, color]) => ({ emoji, name: lang === 'tr' ? tr : en, color }));

export const publicUrl = (env = process.env) => String(env.PUBLIC_URL || env.DASHBOARD_URL || env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');

export function createStudio({ G, store, draw = drawRoleBanner, baseUrl = publicUrl(), owners = [], logError = (...a) => console.error('[roles]', ...a) }) {
  const botOwner = (uid) => owners.includes(uid);
  const langOf = async (gid) => { try { const v = await G.get(gid, 'language'); return v === 'tr' || v === 'az' ? v : 'en'; } catch { return 'en'; } };
  const getMe = async (guild) => guild.members.me || guild.members.fetchMe();
  const getRole = async (guild, id) => guild.roles.cache.get(id) || (await guild.roles.fetch(id).catch(() => null)) || null;
  const roleColor = (r) => r.colors?.primaryColor ?? r.color ?? 0;

  /* ---------------- panels (a short cache keeps member clicks fast) */
  const cache = new Map();
  const remember = (p) => { if (p) cache.set(p.id, { at: Date.now(), p }); return p; };
  async function panelById(id) {
    const hit = cache.get(id);
    if (hit && Date.now() - hit.at < 30_000) return structuredClone(hit.p);
    const p = await store.get(id);
    remember(p);
    return p && structuredClone(p);
  }
  const listPanels = (gid) => store.list(gid);
  async function guildPanel(guildId, id) {
    const p = await panelById(id);
    return p && p.guildId === guildId ? p : null;
  }
  async function create(guild, { name, data, id = newPanelId() }) {
    if ((await listPanels(guild.id)).length >= LIMITS.panels) return null;
    const p = { id, guildId: guild.id, name: clip(String(name || 'Roles').trim() || 'Roles', LIMITS.name), data: normalizePanel(data), channelId: null, messageId: null, rev: 1, uses: 0 };
    await store.insert(p);
    return remember(p);
  }
  async function save(p) {
    p.data = normalizePanel(p.data);
    p.rev = (p.rev || 1) + 1;
    await store.save(p);
    remember(p);
    return p;
  }

  /* ---------------- roles */
  async function existingRoles(guild, ids) {
    const out = new Map();
    for (const id of ids) { const r = await getRole(guild, id); if (r) out.set(id, r); }
    return out;
  }
  /** Roles of the panel that members can actually be given now. */
  async function usableRoles(guild, p) {
    const me = await getMe(guild);
    const out = new Map();
    for (const [id, r] of await existingRoles(guild, p.data.items.map((x) => x.role))) {
      if (!roleIssue(r, me, guild.id)) out.set(id, { id, name: r.name, color: roleColor(r) });
    }
    return out;
  }
  /** Whether this person could hand out every role on the panel (needed to move it or change who may use it). */
  async function canGrantAll(guild, member, p) {
    if (botOwner(member?.id) || member?.id === guild.ownerId) return true;
    for (const r of (await existingRoles(guild, p.data.items.map((x) => x.role))).values()) if (!actorCanGrant(r, member, guild)) return false;
    return true;
  }
  /** Adds the ticked roles and removes the unticked ones; says which ticked roles were refused and why. */
  async function setRoles(guild, member, p, ids) {
    const me = await getMe(guild);
    const current = new Map(p.data.items.map((x) => [x.role, x]));
    const wanted = [...new Set(ids)];
    const refused = [];
    const items = p.data.items.filter((x) => wanted.includes(x.role));
    for (const id of wanted) {
      if (current.has(id)) continue;
      const role = await getRole(guild, id);
      const why = roleIssue(role, me, guild.id) || (actorCanGrant(role, member, guild, { botOwner: botOwner(member?.id) }) ? null : 'yours');
      if (why) refused.push({ id, why }); else items.push({ role: id, color: 'gray' });
    }
    p.data.items = items.slice(0, maxItems(p.data.mode));
    return refused;
  }

  /* ---------------- banner */
  const banners = new Map();
  async function renderBanner(guild, p) {
    const key = `${p.id}:${p.rev}`;
    if (!banners.has(key)) {
      const lang = await langOf(guild.id);
      const roles = [...(await usableRoles(guild, p)).values()];
      const job = draw({ title: p.data.title || p.name, server: guild.name, roles, accent: p.data.accent, lang: studioLang(lang) });
      banners.set(key, job);
      job.catch(() => banners.delete(key));
      if (banners.size > 60) banners.delete(banners.keys().next().value);
    }
    return banners.get(key);
  }
  async function bannerUrl(guild, p) {
    if (p.data.banner === 'url') return p.data.bannerUrl;
    if (p.data.banner !== 'auto' || !baseUrl) return '';
    try { await renderBanner(guild, p); } catch (e) { logError('banner', e?.message || e); return ''; } // drawn before Discord asks for it
    return `${baseUrl}/rolecard/${p.id}/${p.rev}.png`;
  }
  /** The automatic banner for a panel that is still being edited (website preview). */
  async function previewBanner(guild, data, name) {
    const usable = await usableRoles(guild, { data });
    return draw({ title: data.title || name || 'Roles', server: guild.name, roles: [...usable.values()], accent: data.accent, lang: studioLang(await langOf(guild.id)) });
  }
  const thumbUrl = (guild, p) => (p.data.thumb === 'server' ? guild.iconURL?.({ extension: 'png', size: 256 }) || '' : p.data.thumb === 'url' ? p.data.thumbUrl : '');
  async function render(guild, p, extra = {}) {
    const lang = await langOf(guild.id);
    return buildPanel(p, { lang, roles: await usableRoles(guild, p), bannerUrl: await bannerUrl(guild, p), thumbUrl: thumbUrl(guild, p), ...extra });
  }

  /* ---------------- the published message */
  /** The panel's message; `gone` is true only when Discord says it no longer exists (not on a missing permission). */
  async function findMessage(guild, p) {
    if (!p.channelId || !p.messageId) return { msg: null, gone: true };
    try {
      const channel = guild.channels.cache?.get(p.channelId) || (await guild.channels.fetch(p.channelId));
      const msg = (await channel?.messages?.fetch(p.messageId)) || null;
      return { msg, gone: !msg };
    } catch (e) {
      return { msg: null, gone: e?.code === 10008 || e?.code === 10003 };
    }
  }
  const editPayload = (payload) => ({ ...payload, content: null, embeds: [], flags: V2 });
  const noEmoji = (p) => ({ ...p, data: { ...p.data, items: p.data.items.map((x) => ({ ...x, emoji: '' })) } });
  /** Sends or edits. Discord refuses emojis the bot cannot use: then the panel goes out without emojis. */
  async function deliver(guild, p, send) {
    try { return { message: await send(await render(guild, p)), stripped: false }; }
    catch (e) {
      if (!/emoji/i.test(`${JSON.stringify(e?.rawError ?? '')} ${e?.message}`)) throw e;
      return { message: await send(await render(guild, noEmoji(p))), stripped: true };
    }
  }
  /** Brings the published message up to date. A deleted message turns the panel back into a draft. */
  async function refresh(guild, p) {
    if (!p.messageId) return;
    const { msg, gone } = await findMessage(guild, p);
    if (!msg) {
      if (gone) { p.channelId = null; p.messageId = null; await store.save(p); remember(p); }
      return;
    }
    try { await deliver(guild, p, (x) => msg.edit(editPayload(x))); }
    catch (e) { logError('refresh', e?.message || e); }
  }
  /** Saves and updates the published message. */
  async function change(guild, p) { await save(p); await refresh(guild, p); return p; }

  /**
   * Posts the panel in a channel (or moves it there). Returns { ok, error, stripped, link }.
   * `member` is the admin doing it: they must be able to write there themselves.
   */
  async function publish(guild, p, channelId, member) {
    const channel = guild.channels.cache?.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
    if (!channel || !TEXT_CHANNELS.includes(channel.type)) return { ok: false, error: 'pub_channel' };
    const need = [P.ViewChannel, P.SendMessages];
    if (member && !botOwner(member.id) && !channel.permissionsFor(member)?.has(need)) return { ok: false, error: 'pub_you' };
    if (!channel.permissionsFor(await getMe(guild))?.has([...need, P.ReadMessageHistory])) return { ok: false, error: 'pub_bot' };
    if (!(await usableRoles(guild, p)).size) return { ok: false, error: 'pub_noroles' };
    p.data = normalizePanel(p.data);
    p.rev = (p.rev || 1) + 1; // a fresh banner URL, so Discord fetches the current picture
    remember(p);
    const { msg: old } = await findMessage(guild, p);
    const inPlace = old && p.channelId === channelId;
    let message = null, stripped = false;
    try {
      ({ message, stripped } = await deliver(guild, p, (x) => (inPlace ? old.edit(editPayload(x)) : channel.send(x))));
    } catch (e) {
      logError('publish', e?.message || e);
      return { ok: false, error: 'pub_fail' };
    }
    if (old && !inPlace) await old.delete().catch(() => {});
    p.channelId = channel.id;
    p.messageId = message.id;
    await store.save(p);
    remember(p);
    return { ok: true, stripped, link: `https://discord.com/channels/${guild.id}/${channel.id}/${message.id}` };
  }
  async function remove(guild, p) {
    const { msg } = await findMessage(guild, p);
    if (msg) await msg.delete().catch(() => {});
    await store.remove(p.id);
    cache.delete(p.id);
  }

  /** Creates the roles of a quick start and a panel around them. */
  async function quick(guild, kind, lang) {
    const made = [];
    try {
      for (const r of quickList(kind, lang)) {
        made.push({ r, role: await guild.roles.create({ name: r.name, colors: { primaryColor: r.color }, permissions: [], mentionable: false, reason: 'Gigglo Role Studio quick start' }) });
      }
    } catch (e) {
      logError('quick', e?.message || e);
      if (!made.length) return null;
    }
    const q = QUICK[kind];
    return create(guild, { name: t(lang, q.title), data: { title: t(lang, q.title), text: t(lang, q.text), behavior: q.behavior, clear: q.clear, items: made.map(({ r, role }) => ({ role: role.id, emoji: r.emoji, color: 'gray' })) } });
  }

  /** A ready menu panel for the server setup (/setup): posted and editable in the studio afterwards. */
  async function fromSetup({ guild, channel, roles, lang }) {
    const l = studioLang(lang);
    const p = await create(guild, { name: t(l, 'd_title'), data: { title: t(l, 'd_title'), text: t(l, 'd_text'), mode: roles.length > 10 ? 'menu' : 'buttons', clear: true, items: roles.map((r) => ({ role: r.id, color: 'gray' })) } });
    if (!p) return false;
    const res = await publish(guild, p, channel.id, null);
    if (!res.ok) await remove(guild, p);
    return res.ok;
  }

  /* ---------------- members */
  const busy = new Map();
  const tooFast = (key) => {
    const now = Date.now();
    if (now - (busy.get(key) || 0) < 1200) return true;
    busy.set(key, now);
    if (busy.size > 5000) busy.clear();
    return false;
  };

  async function memberClick(i) {
    const legacy = i.customId === LEGACY_ID;
    const [kind, pid, roleId] = legacy ? ['rpm', legacyId(i.guildId)] : i.customId.split(':');
    const lang = await langOf(i.guildId);
    const p = await guildPanel(i.guildId, pid);
    if (!p) return i.reply(noticeCard(t(lang, 'r_closed')));
    const fromMenu = kind === 'rpm' && !legacy;
    // redrawing the panel puts the dropdown back to empty; if that fails the pick still counts
    if (fromMenu) await i.update(editPayload(await render(i.guild, p))).catch(() => i.deferUpdate());
    else await i.deferReply({ flags: EPH });
    const answer = (view) => (fromMenu ? i.followUp(view) : i.editReply({ ...view, flags: V2 }));
    if (tooFast(`${i.user.id}:${p.id}`)) return answer(resultCard(lang, { message: t(lang, 'r_slow') }));
    try {
      const member = i.member?.roles?.cache ? i.member : await i.guild.members.fetch(i.user.id);
      if (p.data.required && !member.roles.cache.has(p.data.required)) return answer(resultCard(lang, { message: t(lang, 'r_required', { role: p.data.required }) }));
      const usable = await usableRoles(i.guild, p);
      const ids = p.data.items.map((x) => x.role);
      const panel = { ...p.data, items: p.data.items.filter((x) => usable.has(x.role)) };
      const chosen = kind === 'rp' ? [roleId] : kind === 'rpm' ? [...(i.values || [])] : [];
      const unavailable = chosen.some((id) => !usable.has(id));
      const has = [...member.roles.cache.keys()];
      const plan = kind === 'rpx' && p.data.behavior !== 'verify'
        ? { add: [], remove: has.filter((id) => usable.has(id) && ids.includes(id)), note: null }
        : planClick(panel, chosen, has);
      if (plan.add.length) await member.roles.add(plan.add, 'Gigglo role panel');
      if (plan.remove.length) await member.roles.remove(plan.remove, 'Gigglo role panel');
      if (plan.add.length || plan.remove.length) store.used(p.id).catch(() => {});
      const mine = ids.filter((id) => usable.has(id) && ((has.includes(id) && !plan.remove.includes(id)) || plan.add.includes(id)));
      return answer(resultCard(lang, { added: plan.add, removed: plan.remove, mine, note: plan.note, max: p.data.max, unavailable }));
    } catch (e) {
      logError('member', e?.message || e);
      return answer(resultCard(lang, { message: t(lang, 'r_failed') }));
    }
  }

  /* ---------------- the studio */
  const mayManage = (i) => botOwner(i.user.id) || !!i.memberPermissions?.has(P.ManageRoles) || !!i.memberPermissions?.has(P.Administrator);
  const actor = async (i) => (i.member?.roles?.highest ? i.member : i.guild.members.fetch(i.user.id));
  const upd = (i, view) => i.editReply({ ...view, flags: V2 });

  async function editor(i, lang, p, notice) { return upd(i, editorView(lang, p, { usable: await usableRoles(i.guild, p), notice })); }
  async function rolesScreen(i, lang, p, notice) {
    return upd(i, rolesView(lang, p, { usable: await usableRoles(i.guild, p), existing: await existingRoles(i.guild, p.data.items.map((x) => x.role)), notice }));
  }
  async function rulesScreen(i, lang, p, notice) {
    const required = p.data.required && (await getRole(i.guild, p.data.required)) ? p.data.required : null; // a deleted role cannot be preselected
    return upd(i, rulesView(lang, p, { required, notice }));
  }
  const publishScreen = (i, lang, p, notice) => upd(i, publishView(lang, p, { current: i.guild.channels.cache?.has(p.channelId) ? p.channelId : null, notice }));
  async function roleScreen(i, lang, p, rid, notice) { return upd(i, roleView(lang, p, rid, { existing: await existingRoles(i.guild, [rid]), notice })); }

  const input = (id, label, { value = '', long = false, max = 100, required = false, placeholder = '' } = {}) => {
    const x = new TextInputBuilder().setCustomId(id).setLabel(clip(label, 45)).setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short).setMaxLength(max).setRequired(required);
    if (value) x.setValue(String(value).slice(0, max));
    if (placeholder) x.setPlaceholder(clip(placeholder, 100));
    return new ActionRowBuilder().addComponents(x);
  };
  const modal = (id, title, ...rows) => new ModalBuilder().setCustomId(id).setTitle(clip(title, 45)).addComponents(...rows);
  const modals = {
    new: (lang) => modal('rs:m:new', t(lang, 'm_new'), input('name', t(lang, 'f_name'), { max: LIMITS.name, required: true }),
      input('title', t(lang, 'f_title'), { max: LIMITS.title, value: t(lang, 'd_title') }), input('text', t(lang, 'f_text'), { long: true, max: LIMITS.text, value: t(lang, 'd_text') })),
    texts: (lang, p) => modal(`rs:m:texts:${p.id}`, t(lang, 'm_texts'), input('name', t(lang, 'f_name'), { max: LIMITS.name, value: p.name, required: true }),
      input('title', t(lang, 'f_title'), { max: LIMITS.title, value: p.data.title }), input('text', t(lang, 'f_text'), { long: true, max: LIMITS.text, value: p.data.text }),
      input('footer', t(lang, 'f_footer'), { max: LIMITS.footer, value: p.data.footer }), input('placeholder', t(lang, 'f_ph'), { max: LIMITS.placeholder, value: p.data.placeholder })),
    role: (lang, p, item) => modal(`rs:m:role:${p.id}:${item.role}`, t(lang, 'm_role'), input('label', t(lang, 'f_label'), { max: LIMITS.label, value: item.label }),
      input('emoji', t(lang, 'f_emoji'), { max: 60, value: item.emoji }), input('desc', t(lang, 'f_desc'), { max: LIMITS.desc, value: item.desc })),
    accent: (lang, p) => modal(`rs:m:accent:${p.id}`, t(lang, 'm_color'), input('v', t(lang, 'f_hex'), { max: 7, value: p.data.accent || '', required: true })),
    banner: (lang, p) => modal(`rs:m:banner:${p.id}`, t(lang, 'm_banner'), input('v', t(lang, 'f_url'), { max: LIMITS.url, value: p.data.bannerUrl, required: true })),
    thumb: (lang, p) => modal(`rs:m:thumb:${p.id}`, t(lang, 'm_thumb'), input('v', t(lang, 'f_url'), { max: LIMITS.url, value: p.data.thumbUrl, required: true })),
  };

  async function studioClick(i) {
    const lang = studioLang(await langOf(i.guildId));
    if (!mayManage(i)) return i.reply(noticeCard(t(lang, 'noPerm')));
    const [, action, pid, extra] = i.customId.split(':');
    const guild = i.guild;
    const home = async (notice) => upd(i, homeView(lang, await listPanels(guild.id), { notice }));

    if (action === 'new') {
      if ((await listPanels(guild.id)).length >= LIMITS.panels) return i.reply(noticeCard(t(lang, 'full', { max: LIMITS.panels })));
      return i.showModal(modals.new(lang));
    }
    if (action === 'home') { await i.deferUpdate(); return home(); }
    if (action === 'quick') { await i.deferUpdate(); return upd(i, quickView(lang, pid, quickList(pid, lang))); }
    if (action === 'quickgo') {
      await i.deferUpdate();
      if (!QUICK[pid]) return home();
      if ((await listPanels(guild.id)).length >= LIMITS.panels) return home(t(lang, 'full', { max: LIMITS.panels }));
      const made = await quick(guild, pid, lang);
      return made ? editor(i, lang, made, t(lang, 'q_done')) : home(t(lang, 'q_fail'));
    }
    const p = await guildPanel(guild.id, action === 'open' ? i.values?.[0] : pid);
    if (!p) { await i.deferUpdate(); return home(t(lang, 'gone')); }

    // screens that open a form answer with the form itself
    if (action === 'texts') return i.showModal(modals.texts(lang, p));
    if (action === 'rtext') { const item = p.data.items.find((x) => x.role === extra); if (item) return i.showModal(modals.role(lang, p, item)); }
    if (action === 'accent' && i.values?.[0] === 'custom') return i.showModal(modals.accent(lang, p));
    if (action === 'banner' && i.values?.[0] === 'url') return i.showModal(modals.banner(lang, p));
    if (action === 'thumb' && i.values?.[0] === 'url') return i.showModal(modals.thumb(lang, p));

    if (action === 'preview') {
      await i.deferReply({ flags: EPH });
      return upd(i, await render(guild, p, { preview: true }));
    }
    await i.deferUpdate();
    switch (action) {
      case 'open': case 'view': return editor(i, lang, p);
      case 'design': return upd(i, designView(lang, p));
      case 'roles': return rolesScreen(i, lang, p);
      case 'rules': return rulesScreen(i, lang, p);
      case 'publish': return publishScreen(i, lang, p);
      case 'del': return upd(i, deleteView(lang, p));
      case 'delyes': await remove(guild, p); return home(t(lang, 'deleted'));
      case 'dup': {
        const copy = await create(guild, { name: `${clip(p.name, LIMITS.name - 4)} (2)`, data: structuredClone(p.data) });
        return copy ? editor(i, lang, copy) : editor(i, lang, p, t(lang, 'full', { max: LIMITS.panels }));
      }
      case 'mode': {
        const mode = i.values?.[0];
        if (!MODES.includes(mode)) return upd(i, designView(lang, p));
        if (p.data.items.length > maxItems(mode)) return upd(i, designView(lang, p, { notice: t(lang, 'too_many', { max: maxItems(mode) }) }));
        p.data.mode = mode; await change(guild, p); return upd(i, designView(lang, p));
      }
      case 'accent': {
        const k = i.values?.[0];
        if (k in ACCENTS) { p.data.accent = ACCENTS[k]; await change(guild, p); }
        return upd(i, designView(lang, p));
      }
      case 'banner': case 'thumb': {
        const v = i.values?.[0];
        if ((action === 'banner' ? BANNERS : THUMBS).includes(v)) { p.data[action] = v; await change(guild, p); }
        return upd(i, designView(lang, p));
      }
      case 'list': case 'hint': case 'clear': {
        const key = action === 'list' ? 'showList' : action;
        p.data[key] = !p.data[key]; await change(guild, p); return upd(i, designView(lang, p));
      }
      case 'pick': {
        const refused = await setRoles(guild, await actor(i), p, i.values || []);
        await change(guild, p);
        const notice = refused.length ? t(lang, 'refused', { list: refused.map((r) => `<@&${r.id}> (${t(lang, `why_${r.why}`)})`).join(', ') }) : '';
        return rolesScreen(i, lang, p, notice);
      }
      case 'sort': {
        const names = await existingRoles(guild, p.data.items.map((x) => x.role));
        const key = (x) => x.label || names.get(x.role)?.name || '';
        p.data.items.sort((a, b) => key(a).localeCompare(key(b), lang));
        await change(guild, p); return rolesScreen(i, lang, p);
      }
      case 'one': {
        const rid = i.values?.[0];
        return p.data.items.some((x) => x.role === rid) ? roleScreen(i, lang, p, rid) : rolesScreen(i, lang, p);
      }
      case 'color': case 'up': case 'down': case 'drop': case 'rtext': {
        const at = p.data.items.findIndex((x) => x.role === extra);
        if (at < 0) return rolesScreen(i, lang, p);
        if (action === 'color' && BUTTON_COLORS.includes(i.values?.[0])) p.data.items[at].color = i.values[0];
        else if (action === 'drop') { p.data.items.splice(at, 1); await change(guild, p); return rolesScreen(i, lang, p); }
        else {
          const to = action === 'up' ? at - 1 : action === 'down' ? at + 1 : at;
          if (to >= 0 && to < p.data.items.length && to !== at) [p.data.items[at], p.data.items[to]] = [p.data.items[to], p.data.items[at]];
        }
        await change(guild, p); return roleScreen(i, lang, p, extra);
      }
      case 'behavior': {
        const b = i.values?.[0];
        if (BEHAVIORS.includes(b)) { p.data.behavior = b; await change(guild, p); }
        return rulesScreen(i, lang, p);
      }
      case 'max': p.data.max = Number(i.values?.[0]) || 0; await change(guild, p); return rulesScreen(i, lang, p);
      case 'require': {
        if (!(await canGrantAll(guild, await actor(i), p))) return rulesScreen(i, lang, p, t(lang, 'need_higher'));
        p.data.required = i.values?.[0] || null; await change(guild, p); return rulesScreen(i, lang, p);
      }
      case 'send': {
        const member = await actor(i);
        if (!(await canGrantAll(guild, member, p))) return publishScreen(i, lang, p, t(lang, 'need_higher'));
        const channelId = i.values?.[0];
        const res = await publish(guild, p, channelId, member);
        if (!res.ok) return publishScreen(i, lang, p, t(lang, res.error, { ch: channelId }));
        return editor(i, lang, p, [t(lang, 'pub_ok', { ch: channelId, link: res.link }), res.stripped ? t(lang, 'pub_noemoji') : ''].filter(Boolean).join('\n'));
      }
      case 'refresh': {
        if (!p.channelId) return editor(i, lang, p);
        const res = await publish(guild, p, p.channelId, null);
        return editor(i, lang, p, res.ok ? t(lang, 'pub_ok', { ch: p.channelId, link: res.link }) : t(lang, res.error, { ch: p.channelId }));
      }
      default: return editor(i, lang, p);
    }
  }

  async function modalSubmit(i) {
    const lang = studioLang(await langOf(i.guildId));
    if (!mayManage(i)) return i.reply(noticeCard(t(lang, 'noPerm')));
    const [, , kind, pid, rid] = i.customId.split(':');
    const value = (k) => { try { return i.fields.getTextInputValue(k); } catch { return ''; } };
    const guild = i.guild;
    if (i.isFromMessage?.() === false) await i.deferReply({ flags: EPH }); else await i.deferUpdate();
    if (kind === 'new') {
      const made = await create(guild, { name: value('name'), data: { title: value('title'), text: value('text') } });
      return made ? editor(i, lang, made) : upd(i, homeView(lang, await listPanels(guild.id), { notice: t(lang, 'full', { max: LIMITS.panels }) }));
    }
    const p = await guildPanel(guild.id, pid);
    if (!p) return upd(i, homeView(lang, await listPanels(guild.id), { notice: t(lang, 'gone') }));
    if (kind === 'texts') {
      p.name = clip(value('name').trim() || p.name, LIMITS.name);
      Object.assign(p.data, { title: value('title'), text: value('text'), footer: value('footer'), placeholder: value('placeholder') });
      await change(guild, p);
      return editor(i, lang, p);
    }
    if (kind === 'role') {
      const item = p.data.items.find((x) => x.role === rid);
      if (!item) return rolesScreen(i, lang, p);
      const emoji = parseEmoji(value('emoji'), guild.emojis?.cache);
      item.label = value('label'); item.desc = value('desc');
      if (emoji.ok) item.emoji = emoji.emoji;
      await change(guild, p);
      return roleScreen(i, lang, p, rid, emoji.ok ? '' : t(lang, 'bad_emoji'));
    }
    const raw = value('v');
    if (kind === 'accent') {
      const color = parseColor(raw);
      if (color) { p.data.accent = color; await change(guild, p); }
      return upd(i, designView(lang, p, { notice: color ? '' : t(lang, 'bad_color') }));
    }
    const url = parseUrl(raw);
    if (url) { p.data[kind] = 'url'; p.data[`${kind}Url`] = url; await change(guild, p); }
    return upd(i, designView(lang, p, { notice: url ? '' : t(lang, 'bad_url') }));
  }

  async function onInteraction(i) {
    const id = i.customId || '';
    if (!i.inGuild?.() && !i.guildId) return;
    try {
      if (id.startsWith('rsp:')) return await i.reply(noticeCard(t(await langOf(i.guildId), 'r_preview')));
      if (id === LEGACY_ID || /^(rp|rpm|rpx):/.test(id)) return await memberClick(i);
      if (id.startsWith('rs:m:')) return await modalSubmit(i);
      if (id.startsWith('rs:')) return await studioClick(i);
    } catch (e) {
      logError(e?.message || e);
      const fail = noticeCard(t(studioLang(await langOf(i.guildId)), 'pub_fail'));
      try { if (i.deferred || i.replied) await i.followUp(fail); else await i.reply(fail); } catch { /* interaction expired */ }
    }
    return undefined;
  }

  async function command(i) {
    if (!i.guild) return i.reply({ content: 'This command can only be used in a server.', flags: EPH });
    const lang = studioLang(await langOf(i.guild.id));
    if (!mayManage(i)) return i.reply(noticeCard(t(lang, 'noPerm')));
    await i.deferReply({ flags: EPH });
    const me = await getMe(i.guild);
    if (!me.permissions.has(P.ManageRoles)) return upd(i, noticeCard(t(lang, 'botPerm')));
    return upd(i, homeView(lang, await listPanels(i.guild.id)));
  }

  /* ---------------- the banner picture for Discord (served by the bot's web server) */
  function web(req) {
    const m = /^\/rolecard\/([A-Za-z0-9]{1,30})\/(\d{1,9})\.png$/.exec(new URL(req.url).pathname);
    if (!m) return null;
    return (async () => {
      try {
        const p = await panelById(m[1]);
        const guild = p && G.client.guilds.cache.get(p.guildId);
        if (!guild || p.data.banner !== 'auto') return new Response('Not found', { status: 404 });
        const png = await renderBanner(guild, p);
        return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } });
      } catch (e) {
        logError('web', e?.message || e);
        return new Response('Unavailable', { status: 503 });
      }
    })();
  }

  return {
    onInteraction, command, web, fromSetup,
    api: { fromSetup, listPanels, guildPanel, create, quick, save, change, publish, remove, setRoles, usableRoles, existingRoles, canGrantAll, render, bannerUrl, previewBanner },
  };
}

export async function install(G, opts = {}) {
  const store = opts.store || pgStore(G.sql);
  await store.init();
  try { const n = await store.importLegacy(); if (n) console.log(`[roles] moved ${n} old role panel(s) into Role Studio`); }
  catch (e) { console.error('[roles] legacy import:', e?.message || e); }
  const owners = String(process.env.OWNER_IDS || '').split(',').map((x) => x.trim()).filter(Boolean);
  const studio = createStudio({ G, store, owners, ...opts });
  const data = new SlashCommandBuilder().setName('roles').setDescription(t('en', 'cmd')).setDescriptionLocalizations({ tr: t('tr', 'cmd').slice(0, 100) })
    .setDefaultMemberPermissions(P.ManageRoles).setContexts(0);
  G.def({ data, slashOnly: true, execute: studio.command });
  G.client.on('interactionCreate', studio.onInteraction);
  globalThis.__rolesWeb = studio.web;
  (globalThis.__dashHooks ||= {}).roles = studio.api;
  return data;
}
