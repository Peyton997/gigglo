// /purge — advanced chat cleaning for every server.
//   /purge amount:<1-500> [filter] [user] [contains] [channel]
// Filters: all, humans, bots, links, invites, attachments, embeds, mentions. Combine with a user and/or a text snippet.
// Messages older than 14 days (Discord limit) and pinned messages are skipped. Big cleanups (over 100 messages) ask for confirmation first.
// Installed by app.ts through globalThis.__loadPurge (see install()).
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, MessageFlags, PermissionFlagsBits as P, SlashCommandBuilder,
} from 'discord.js';

export const MAX_AMOUNT = 500;
export const SCAN_LIMIT = 1000; // newest messages looked at while searching for matches
export const CONFIRM_ABOVE = 100;
export const MAX_AGE_MS = 14 * 24 * 3600 * 1000 - 60 * 1000; // bulk delete only works on messages younger than 14 days
const CONFIRM_MS = 60 * 1000;

const LINK = /https?:\/\/|www\.\S+\.\S+|discord\.gg\//i;
const INVITE = /(discord\.gg|discord(?:app)?\.com\/invite)\/[\w-]+/i;
export const FILTERS = ['all', 'humans', 'bots', 'links', 'invites', 'attachments', 'embeds', 'mentions'];

/** Does a message match the chosen filters? All given conditions must hold. */
export function matches(m, { filter = 'all', userId = null, contains = null } = {}) {
  if (m.pinned) return false;
  if (userId && m.author?.id !== userId) return false;
  if (contains && !String(m.content || '').toLowerCase().includes(contains.toLowerCase())) return false;
  const text = String(m.content || '');
  switch (filter) {
    case 'humans': return !m.author?.bot;
    case 'bots': return !!m.author?.bot;
    case 'links': return LINK.test(text);
    case 'invites': return INVITE.test(text);
    case 'attachments': return (m.attachments?.size ?? 0) > 0;
    case 'embeds': return (m.embeds?.length ?? 0) > 0;
    case 'mentions': return (m.mentions?.users?.size ?? 0) + (m.mentions?.roles?.size ?? 0) > 0 || !!m.mentions?.everyone;
    default: return true;
  }
}

/** Walk back through the channel (newest first) and collect up to `amount` matching, deletable messages. */
export async function collect(channel, f, amount, { skipId = null, now = Date.now() } = {}) {
  const found = [];
  let scanned = 0, pinned = 0, before;
  outer: while (scanned < SCAN_LIMIT && found.length < amount) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch.size) break;
    for (const m of batch.values()) {
      scanned++;
      before = m.id;
      if (now - m.createdTimestamp > MAX_AGE_MS) break outer; // everything after this is older still
      if (m.id === skipId) continue;
      if (m.pinned) { pinned++; continue; }
      if (matches(m, f)) { found.push(m); if (found.length >= amount) break outer; }
    }
    if (batch.size < 100) break;
  }
  return { found, scanned, pinned };
}

/* ------------------------------------------------------------------ text */
const TEXT = {
  en: {
    no_perm: '❌ You need the **Manage Messages** permission to use this.',
    bot_perm: '❌ I need **View Channel**, **Read Message History** and **Manage Messages** in {channel}.',
    user_perm: '❌ You need **View Channel**, **Read Message History** and **Manage Messages** in {channel}.',
    bad_channel: '❌ I can only clean text channels, announcement channels and threads.',
    nothing: 'Nothing to delete: no matching messages from the last 14 days{pinned}.',
    done: '🧹 Deleted **{n}** message(s) in {channel}.',
    filters: 'Filters', none: 'none (latest messages)',
    pinned: ' (pinned messages are always kept)', skipped_pinned: 'Pinned messages kept: {n}',
    short: 'Only {n} matching message(s) were found in the last 14 days (Discord cannot bulk delete older ones).',
    confirm: '⚠️ **{n}** message(s) match in {channel}. Delete them? This cannot be undone.',
    yes: 'Delete', no: 'Cancel', cancelled: 'Cancelled. Nothing was deleted.', expired: 'This confirmation expired. Run /purge again.',
    notyours: 'Only the person who ran the command can use these buttons.',
    user: 'user {user}', contains: 'contains "{text}"', failed: '❌ Something went wrong while deleting: {err}',
  },
  tr: {
    no_perm: '❌ Bunu kullanmak için **Mesajları Yönet** yetkisine ihtiyacın var.',
    bot_perm: '❌ {channel} kanalında **Kanalı Gör**, **Mesaj Geçmişini Oku** ve **Mesajları Yönet** yetkilerine ihtiyacım var.',
    user_perm: '❌ {channel} kanalında **Kanalı Gör**, **Mesaj Geçmişini Oku** ve **Mesajları Yönet** yetkilerine ihtiyacın var.',
    bad_channel: '❌ Sadece yazı kanallarını, duyuru kanallarını ve alt başlıkları temizleyebilirim.',
    nothing: 'Silinecek bir şey yok: son 14 günde eşleşen mesaj bulunamadı{pinned}.',
    done: '🧹 {channel} kanalında **{n}** mesaj silindi.',
    filters: 'Filtreler', none: 'yok (son mesajlar)',
    pinned: ' (sabitlenmiş mesajlar her zaman korunur)', skipped_pinned: 'Korunan sabit mesaj: {n}',
    short: 'Son 14 günde sadece {n} eşleşen mesaj bulundu (Discord daha eskileri toplu silemez).',
    confirm: '⚠️ {channel} kanalında **{n}** mesaj eşleşti. Silinsin mi? Bu geri alınamaz.',
    yes: 'Sil', no: 'İptal', cancelled: 'İptal edildi. Hiçbir şey silinmedi.', expired: 'Bu onayın süresi doldu. /purge komutunu tekrar çalıştır.',
    notyours: 'Bu düğmeleri sadece komutu çalıştıran kişi kullanabilir.',
    user: 'kullanıcı {user}', contains: '"{text}" içeriyor', failed: '❌ Silerken bir sorun oluştu: {err}',
  },
};
const FILTER_NAME = {
  en: { all: 'all messages', humans: 'humans only', bots: 'bots only', links: 'with links', invites: 'with invites', attachments: 'with attachments', embeds: 'with embeds', mentions: 'with mentions' },
  tr: { all: 'tüm mesajlar', humans: 'sadece insanlar', bots: 'sadece botlar', links: 'linkli', invites: 'davetli', attachments: 'dosyalı', embeds: 'embed içeren', mentions: 'etiketli' },
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));
export const t = (lang, key, vars) => fill((TEXT[lang] || TEXT.en)[key] ?? TEXT.en[key] ?? key, vars);
const ephemeral = (content, extra = {}) => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] }, ...extra });

export function describeFilters(lang, f) {
  const parts = [];
  if (f.filter && f.filter !== 'all') parts.push((FILTER_NAME[lang] || FILTER_NAME.en)[f.filter]);
  if (f.userId) parts.push(t(lang, 'user', { user: `<@${f.userId}>` }));
  if (f.contains) parts.push(t(lang, 'contains', { text: f.contains.replace(/[`*_~|>]/g, '') }));
  return parts.length ? parts.join(' • ') : t(lang, 'none');
}

const TYPES = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread, ChannelType.PrivateThread, ChannelType.AnnouncementThread, ChannelType.GuildVoice, ChannelType.GuildStageVoice]);

/* ------------------------------------------------------------------ install */
export async function install(G, { confirmMs = CONFIRM_MS, pause = 400 } = {}) {
  const { client } = G;
  const pending = new Map();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const getLang = async (gid) => { try { return (await G.get(gid, 'language')) === 'tr' ? 'tr' : 'en'; } catch { return 'en'; } };
  const owners = () => (Bun.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const canUse = (i) => owners().includes(i.user.id) || i.memberPermissions?.has(P.ManageMessages) || i.memberPermissions?.has(P.Administrator);

  async function remove(channel, messages) {
    let n = 0;
    for (let k = 0; k < messages.length; k += 100) {
      const chunk = messages.slice(k, k + 100);
      const res = chunk.length === 1 ? (await chunk[0].delete().then(() => [1], () => [])) : await channel.bulkDelete(chunk, true);
      n += res.size ?? res.length ?? 0;
      if (k + 100 < messages.length) await sleep(pause);
    }
    return n;
  }
  async function summary(lang, channel, f, n, pinned, wanted) {
    const lines = [t(lang, 'done', { n, channel: `<#${channel.id}>` })];
    lines.push(`${t(lang, 'filters')}: ${describeFilters(lang, f)}`);
    if (wanted != null && n < wanted) lines.push(t(lang, 'short', { n }));
    if (pinned) lines.push(t(lang, 'skipped_pinned', { n: pinned }));
    return lines.join('\n');
  }

  G.def({
    data: new SlashCommandBuilder().setName('purge').setDescription('Clean up chat: delete recent messages with smart filters')
      .setDefaultMemberPermissions(P.ManageMessages)
      .addIntegerOption((o) => o.setName('amount').setDescription('How many matching messages to delete (1-500)').setRequired(true).setMinValue(1).setMaxValue(MAX_AMOUNT))
      .addStringOption((o) => o.setName('filter').setDescription('Which messages to delete (default: all)')
        .addChoices(...[['All messages', 'all'], ['Humans only', 'humans'], ['Bots only', 'bots'], ['Messages with links', 'links'],
          ['Messages with invites', 'invites'], ['Messages with attachments', 'attachments'], ['Messages with embeds', 'embeds'], ['Messages with mentions', 'mentions']]
          .map(([name, value]) => ({ name, value }))))
      .addUserOption((o) => o.setName('user').setDescription('Only messages from this user'))
      .addStringOption((o) => o.setName('contains').setDescription('Only messages containing this text').setMaxLength(100))
      .addChannelOption((o) => o.setName('channel').setDescription('Channel to clean (default: this one)')),
    slashOnly: true,
    usage: '<amount>',
    async execute(i) {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const gid = i.guildId;
      const lang = await getLang(gid);
      const edit = (content, extra = {}) => i.editReply({ content, allowedMentions: { parse: [] }, ...extra });
      if (!canUse(i)) return edit(t(lang, 'no_perm'));
      const channel = i.options.getChannel('channel') || i.channel;
      if (!channel || !TYPES.has(channel.type) || !channel.messages) return edit(t(lang, 'bad_channel'));
      // canUse() only looks at the invoker's permissions in the channel the command was typed in, but the target can be any
      // channel. Without this check a moderator could clean (or probe with "contains") channels they cannot even see.
      if (!owners().includes(i.user.id)) {
        const mine = i.member && channel.permissionsFor?.(i.member);
        if (!mine?.has([P.ViewChannel, P.ReadMessageHistory, P.ManageMessages])) return edit(t(lang, 'user_perm', { channel: `<#${channel.id}>` }));
      }
      const me = i.guild?.members?.me;
      const perms = me && channel.permissionsFor?.(me);
      if (!perms?.has([P.ViewChannel, P.ReadMessageHistory, P.ManageMessages])) return edit(t(lang, 'bot_perm', { channel: `<#${channel.id}>` }));

      const amount = i.options.getInteger('amount', true);
      const f = {
        filter: i.options.getString('filter') || 'all',
        userId: i.options.getUser('user')?.id || null,
        contains: (i.options.getString('contains') || '').trim() || null,
      };
      const { found, pinned } = await collect(channel, f, amount, { skipId: null });
      if (!found.length) return edit(t(lang, 'nothing', { pinned: pinned ? t(lang, 'pinned') : '' }));

      if (found.length > CONFIRM_ABOVE) {
        const token = Math.random().toString(36).slice(2, 10);
        pending.set(token, { user: i.user.id, channel, found, f, pinned, amount, lang, until: Date.now() + confirmMs });
        setTimeout(() => pending.delete(token), confirmMs + 1000).unref?.();
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`purge:${token}:yes`).setStyle(ButtonStyle.Danger).setLabel(t(lang, 'yes')),
          new ButtonBuilder().setCustomId(`purge:${token}:no`).setStyle(ButtonStyle.Secondary).setLabel(t(lang, 'no')));
        return edit(`${t(lang, 'confirm', { n: found.length, channel: `<#${channel.id}>` })}\n${t(lang, 'filters')}: ${describeFilters(lang, f)}`, { components: [row] });
      }
      try {
        const n = await remove(channel, found);
        return edit(await summary(lang, channel, f, n, pinned, amount));
      } catch (e) { return edit(t(lang, 'failed', { err: String(e?.message || e).slice(0, 200) })); }
    },
  });

  client.on('interactionCreate', async (i) => {
    try {
      if (!i.isButton?.() || !i.customId.startsWith('purge:')) return;
      const [, token, act] = i.customId.split(':');
      const p = pending.get(token);
      if (!p || Date.now() > p.until) { pending.delete(token); return void await i.update({ content: t(await getLang(i.guildId), 'expired'), components: [] }); }
      if (p.user !== i.user.id) return void await i.reply(ephemeral(t(p.lang, 'notyours')));
      pending.delete(token);
      if (act !== 'yes') return void await i.update({ content: t(p.lang, 'cancelled'), components: [] });
      await i.update({ content: '🧹 …', components: [] });
      try {
        const n = await remove(p.channel, p.found);
        await i.editReply({ content: await summary(p.lang, p.channel, p.f, n, p.pinned, p.amount), allowedMentions: { parse: [] } });
      } catch (e) { await i.editReply({ content: t(p.lang, 'failed', { err: String(e?.message || e).slice(0, 200) }) }); }
    } catch (e) { console.error('[purge]', e); }
  });
  return { pending };
}
