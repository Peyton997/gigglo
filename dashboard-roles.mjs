// The "Role panels" page of the website. It edits the same panels as /roles through the `roles` dashboard hook (roles.mjs)
// and applies the same rules: Manage Roles is needed, and nobody can hand out a role above their own.
import { PermissionFlagsBits as P } from 'discord.js';
import { LIMITS, actorCanGrant, clip, maxItems, normalizePanel, parseColor, parseEmoji, parseUrl, roleIssue } from './roles-core.mjs';
import { studioLang, t } from './roles-text.mjs';

const tr = (key, vars) => ({ en: t('en', key, vars), tr: t('tr', key, vars) });
const PANEL_ID = /^[A-Za-z0-9]{1,30}$/;
/** The words Gigglo itself puts on a panel, so the preview shows them in the server's language. */
const MESSAGE_WORDS = ['menu_ph', 'clear', 'clear_foot', 'hint_toggle_b', 'hint_toggle_m', 'hint_single', 'hint_verify', 'hint_remove', 'hint_max'];
const messageWords = (lang) => Object.fromEntries(MESSAGE_WORDS.map((k) => [k, t(lang, k, { n: '{n}' })]));

/** @param {() => object} H feature hooks @param {{L: Function, UserError: Function}} kit from dashboard-modules.mjs */
export function rolePanelsModule(H, { L, UserError }) {
  const studio = () => H().roles;
  const fail = (key, vars) => new UserError(tr(key, vars));
  const plain = (en, turkish) => new UserError({ en, tr: turkish });

  /** The person doing it, as a guild member (the bot owner may not be one). */
  const memberOf = async (guild, uid) => guild.members.cache?.get?.(uid)?.roles ? guild.members.cache.get(uid) : (await guild.members.fetch(uid).catch(() => null)) || { id: uid };
  const meOf = async (guild) => guild.members.me || guild.members.fetchMe();

  const view = async (guild, p) => {
    const usable = await studio().usableRoles(guild, p);
    return {
      id: p.id, name: p.name, data: p.data, rev: p.rev, uses: p.uses, channelId: p.channelId, messageId: p.messageId,
      link: p.channelId ? `https://discord.com/channels/${guild.id}/${p.channelId}/${p.messageId}` : null,
      broken: p.data.items.map((x) => x.role).filter((id) => !usable.has(id)),
    };
  };
  const panelOf = async (guild, id) => {
    const p = PANEL_ID.test(String(id)) ? await studio().guildPanel(guild.id, id) : null;
    if (!p) throw plain('This panel no longer exists. Reload the page.', 'Bu panel artık yok. Sayfayı yenile.');
    return p;
  };

  /** Cleans what the browser sent; anything it asked for that cannot be done is refused with a message, never silently dropped. */
  async function cleaned(guild, ctx, current, body) {
    const raw = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
    const data = raw.data && typeof raw.data === 'object' ? raw.data : {};
    const items = Array.isArray(data.items) ? data.items.filter((x) => x && typeof x === 'object') : [];
    if (items.length > maxItems(data.mode)) throw fail('too_many', { max: maxItems(data.mode) });
    if (data.accent && !parseColor(data.accent)) throw fail('bad_color');
    for (const k of ['banner', 'thumb']) if (data[k] === 'url' && !parseUrl(data[`${k}Url`])) throw fail('bad_url');
    const withEmoji = items.map((x) => {
      const e = parseEmoji(x.emoji, guild.emojis?.cache);
      if (!e.ok) throw fail('bad_emoji');
      return { ...x, emoji: e.emoji };
    });

    // roles that are new on this panel must be ones this person could hand out, exactly as in Discord
    const probe = { ...current, data: { ...current.data, mode: data.mode, items: [...current.data.items] } };
    const member = await memberOf(guild, ctx.uid);
    const refused = await studio().setRoles(guild, member, probe, withEmoji.map((x) => String(x.role)));
    if (refused.length) {
      const names = (lang) => refused.map((r) => `${guild.roles.cache.get(r.id)?.name || r.id} (${t(lang, `why_${r.why}`)})`).join(', ');
      throw new UserError({ en: t('en', 'refused', { list: names('en') }), tr: t('tr', 'refused', { list: names('tr') }) });
    }
    const out = normalizePanel({ ...data, items: withEmoji });
    if (out.required && out.required !== current.data.required && !guild.roles.cache.get(out.required)) throw fail('gone');
    if (out.required !== current.data.required && !(await studio().canGrantAll(guild, member, { ...current, data: out }))) throw fail('need_higher');
    return { name: clip(String(raw.name ?? '').trim() || current.name, LIMITS.name), data: out };
  }

  return {
    id: 'roles', icon: 'users', group: 'community', order: 5, custom: 'roles',
    title: L('Role panels', 'Rol panelleri'),
    desc: L('Buttons and menus members use to pick their own roles.', 'Üyelerin rollerini kendisinin seçtiği butonlar ve menüler.'),
    available: () => !!studio(),
    access(guild, uid, level) {
      if (level === 'owner' || level === 'bot-owner' || guild.ownerId === uid) return 'edit';
      const perms = guild.members.cache?.get(uid)?.permissions;
      const bits = BigInt(perms?.bitfield ?? perms ?? 0);
      return (bits & (P.ManageRoles | P.Administrator)) !== 0n ? 'edit' : 'none';
    },
    sections: [],
    async get() { return {}; },
    async summary(guild) {
      const list = await studio().listPanels(guild.id);
      const live = list.filter((p) => p.channelId).length;
      return list.length ? { state: live ? 'on' : 'off', text: L(`${list.length} panel(s), ${live} live`, `${list.length} panel, ${live} yayında`) } : { state: 'off', text: L('No panel yet', 'Henüz panel yok') };
    },

    /* ---- used by /api/guilds/:id/panels */
    panels: {
      async list(guild, ctx) {
        const me = await meOf(guild);
        const member = await memberOf(guild, ctx.uid);
        const roles = [...guild.roles.cache.values()].filter((r) => r.id !== guild.id).sort((a, b) => (b.position ?? 0) - (a.position ?? 0)).slice(0, 300)
          .map((r) => ({ id: r.id, name: String(r.name), color: r.colors?.primaryColor ?? r.color ?? 0, issue: roleIssue(r, me, guild.id), mine: actorCanGrant(r, member, guild, { botOwner: ctx.level === 'bot-owner' }) }));
        const panels = [];
        for (const p of await studio().listPanels(guild.id)) panels.push(await view(guild, p));
        const emojis = [...(guild.emojis?.cache?.values?.() || [])].slice(0, 250).map((e) => ({ id: e.id, name: String(e.name), animated: !!e.animated }));
        return { panels, roles, emojis, limits: LIMITS, words: messageWords(studioLang(ctx.lang)), botCanManage: !!me?.permissions?.has?.(P.ManageRoles) };
      },

      async create(guild, ctx, body) {
        const lang = studioLang(ctx.lang);
        let made;
        if (body?.from) {
          const src = await panelOf(guild, body.from);
          made = await studio().create(guild, { name: `${clip(src.name, LIMITS.name - 4)} (2)`, data: structuredClone(src.data) });
        } else if (body?.preset === 'colors' || body?.preset === 'pings') {
          if ((await studio().listPanels(guild.id)).length >= LIMITS.panels) throw fail('full', { max: LIMITS.panels });
          made = await studio().quick(guild, body.preset, lang);
          if (!made) throw fail('q_fail');
        } else {
          made = await studio().create(guild, { name: t(lang, 'd_title'), data: { title: t(lang, 'd_title'), text: t(lang, 'd_text') } });
        }
        if (!made) throw fail('full', { max: LIMITS.panels });
        return { panel: await view(guild, made) };
      },

      async save(guild, ctx, id, body) {
        const p = await panelOf(guild, id);
        if (Number(body?.rev) !== p.rev) throw plain('This panel was changed somewhere else. Reload the page and try again.', 'Bu panel başka bir yerden değiştirildi. Sayfayı yenileyip tekrar dene.');
        const next = await cleaned(guild, ctx, p, body);
        p.name = next.name;
        p.data = next.data;
        await studio().change(guild, p);
        return { panel: await view(guild, p) };
      },

      async publish(guild, ctx, id, body) {
        const p = await panelOf(guild, id);
        const member = await memberOf(guild, ctx.uid);
        if (!(await studio().canGrantAll(guild, member, p))) throw fail('need_higher');
        const channelId = String(body?.channelId || '');
        const res = await studio().publish(guild, p, channelId, ctx.level === 'bot-owner' && !member.roles ? null : member);
        if (!res.ok) {
          const clean = (lang) => t(lang, res.error, { ch: channelId }).replace(/<#\d+>/g, `#${guild.channels.cache.get(channelId)?.name || '?'}`).replaceAll('**', '');
          throw new UserError({ en: clean('en'), tr: clean('tr') });
        }
        return { panel: await view(guild, p), stripped: res.stripped };
      },

      async remove(guild, ctx, id) {
        const p = await panelOf(guild, id);
        await studio().remove(guild, p);
        return { ok: true };
      },

      /** The automatic banner of an unsaved panel, as a data: URL. */
      async preview(guild, ctx, body) {
        const data = normalizePanel(body?.data);
        const png = await studio().previewBanner(guild, data, clip(String(body?.name || ''), LIMITS.name));
        return { banner: `data:image/png;base64,${Buffer.from(png).toString('base64')}` };
      },
    },
  };
}
