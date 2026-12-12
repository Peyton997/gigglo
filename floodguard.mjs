// /floodguard — per-channel flood protection for every server (a moderator command).
// A moderator picks channels (wallpapers, fan art, memes …) and a rule: "N messages within S seconds → mute for M minutes".
//   * By default only text-only messages count, so people can still post as many images as they like in a media channel;
//     messages that are only links never count either. "count: every message" turns it into a plain rate limit.
//   * The flood messages are deleted (optional), the member gets a Discord timeout, a short notice appears in the channel
//     (and disappears again) and the action is written to an optional log channel.
//   * Moderators (Manage Messages / Moderate Members / Manage Server / Administrator) and bots are never touched.
//   * Rules live in one small table (floodguard_cfg), loaded once at start, so chat events cost nothing for other channels.
// Installed by app.ts through globalThis.__loadFloodGuard (see install()).
import { ChannelType, MessageFlags, PermissionFlagsBits as P, SlashCommandBuilder } from 'discord.js';
import { card, plain } from './v2.mjs';

export const DEFAULTS = { n: 4, sec: 10, mute: 10, mode: 'text', del: true };
export const LIMITS = { n: [2, 20], sec: [3, 120], mute: [1, 40320] }; // 40320 min = 28 days, Discord's maximum timeout
export const MAX_RULES = 25;
export const HOLD_MS = 30_000; // after a trigger the same member is ignored for a moment (they are muted, or the mute failed)
export const EXEMPT_HOLD_MS = 10 * 60_000; // moderators are re-checked only every 10 minutes
export const NOTICE_MS = 10_000;
const RULE_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildMedia];
const LOG_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const EXEMPT = [P.ManageMessages, P.ModerateMembers, P.ManageGuild, P.Administrator];

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const clamp = (v, [lo, hi], d) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/* ------------------------------------------------------------------ pure helpers */
/** Clean up a rule (also used for data loaded from the database). */
export function normRule(r) {
  r = r && typeof r === 'object' ? r : {};
  return {
    n: clamp(r.n, LIMITS.n, DEFAULTS.n), sec: clamp(r.sec, LIMITS.sec, DEFAULTS.sec), mute: clamp(r.mute, LIMITS.mute, DEFAULTS.mute),
    mode: r.mode === 'all' ? 'all' : 'text', del: r.del !== false, by: r.by ? String(r.by) : null, at: Number(r.at) || 0,
  };
}
export function normCfg(c) {
  c = c && typeof c === 'object' ? c : {};
  const channels = {};
  for (const [id, r] of Object.entries(c.channels || {})) if (/^\d{5,25}$/.test(id)) channels[id] = normRule(r);
  return { channels, log: /^\d{5,25}$/.test(String(c.log || '')) ? String(c.log) : null };
}

const URL_RE = /https?:\/\/\S+/gi;
/** A message made of words: no attachment, sticker or forward, and more than just links. */
export function isTextOnly(m) {
  if (m.attachments?.size || m.stickers?.size || m.messageSnapshots?.size) return false;
  return String(m.content || '').replace(URL_RE, '').trim().length > 0;
}

/** Sliding-window counter. hit() returns the ids of the flood messages once the rule is reached, otherwise null. */
export function createTracker() {
  const hits = new Map(); // key -> [{ id, at }]
  const busy = new Map(); // key -> ignore until
  return {
    hit(key, id, now, { n, sec }, holdMs = HOLD_MS) {
      const b = busy.get(key);
      if (b != null) { if (b > now) return null; busy.delete(key); }
      let a = hits.get(key);
      if (!a) hits.set(key, a = []);
      a.push({ id, at: now });
      const from = now - sec * 1000;
      while (a.length && a[0].at < from) a.shift();
      if (a.length >= n) { hits.delete(key); busy.set(key, now + holdMs); return a.map((x) => x.id); }
      if (a.length > 40) a.splice(0, a.length - 40);
      return null;
    },
    hold(key, until) { hits.delete(key); busy.set(key, until); },
    sweep(now, maxAge = 120_000) {
      for (const [k, a] of hits) if (!a.length || now - a[a.length - 1].at > maxAge) hits.delete(k);
      for (const [k, until] of busy) if (until <= now) busy.delete(k);
    },
    size: () => hits.size + busy.size,
  };
}

const UNITS = {
  en: [['day', 1440], ['hour', 60], ['minute', 1]],
  tr: [['gün', 1440], ['saat', 60], ['dakika', 1]],
};
/** 10 -> "10 minutes", 90 -> "1 hour 30 minutes" */
export function fmtDur(lang, minutes) {
  const tr = lang === 'tr';
  let left = Math.max(1, Math.trunc(minutes)); const out = [];
  for (const [name, size] of UNITS[tr ? 'tr' : 'en']) {
    const k = Math.floor(left / size);
    if (k) { out.push(tr ? `${k} ${name}` : `${k} ${name}${k === 1 ? '' : 's'}`); left -= k * size; }
  }
  return out.join(' ');
}

/* ------------------------------------------------------------------ text */
export const TEXTS = {
  en: {
    guild_only: '❌ This only works in a server.',
    no_perm: '❌ You need the **Timeout Members** permission to use this.',
    bad_channel: '❌ Pick a text, announcement, forum or media channel.',
    bad_log: '❌ The log channel must be a text or announcement channel.',
    title: 'Flood guard', title_list: 'Flood guard • protected channels',
    added: '✅ Flood guard is **on** in {channel}.', updated: '✅ Flood guard **updated** in {channel}.',
    removed: '✅ Flood guard is **off** in {channel}.', not_set: 'ℹ️ Flood guard is not set up in {channel}.',
    too_many: '❌ You can protect at most {max} channels per server. Remove one first with `/floodguard remove`.',
    rule: '**{n}** messages within **{sec}** s → mute for **{dur}**',
    mode_text: 'Counts: text-only messages (posts with images and link-only messages never count)', mode_all: 'Counts: every message',
    del_on: 'Flood messages are deleted', del_off: 'Flood messages are kept',
    list_empty: 'No channels are protected yet. Add one with `/floodguard add`.',
    log_line: 'Log channel: {log}', log_off: 'Log channel: off (set one with `/floodguard log`)',
    log_on: '✅ Flood guard actions will be logged in {channel}.', log_none: '✅ Logging is off.',
    warn_mod: '⚠️ I am missing the **Timeout Members** permission, so I cannot mute anyone yet.',
    warn_del: '⚠️ I am missing **Manage Messages** in {channel}, so I cannot delete flood messages there.',
    warn_log: '⚠️ I cannot send messages in {channel}.',
    footer: 'Moderators and bots are never muted.',
    notice: '🔇 {user} was muted for **{dur}** for flooding this channel ({n} messages in {sec} s).',
    log_muted: '🔇 {user} was muted for **{dur}** in {channel}: {n} messages in {sec} s.',
    log_cant: '⚠️ {user} flooded {channel} ({n} messages in {sec} s) but I could not mute them. My role must be above theirs and I need **Timeout Members**.',
    log_already: 'ℹ️ {user} flooded {channel} ({n} messages in {sec} s) but is already muted.',
    log_deleted: 'Deleted messages: {k}',
    reason: 'Flood guard: {n} messages in {sec} s in #{channel}',
    fail: '❌ Something went wrong. Nothing was changed.',
  },
  tr: {
    guild_only: '❌ Bu sadece sunucuda çalışır.',
    no_perm: '❌ Bunu kullanmak için **Üyelere Zaman Aşımı Uygula** yetkisine ihtiyacın var.',
    bad_channel: '❌ Bir yazı, duyuru, forum veya medya kanalı seç.',
    bad_log: '❌ Kayıt kanalı bir yazı veya duyuru kanalı olmalı.',
    title: 'Flood koruması', title_list: 'Flood koruması • korunan kanallar',
    added: '✅ {channel} kanalında flood koruması **açıldı**.', updated: '✅ {channel} kanalında flood koruması **güncellendi**.',
    removed: '✅ {channel} kanalında flood koruması **kapatıldı**.', not_set: 'ℹ️ {channel} kanalında flood koruması zaten kurulu değil.',
    too_many: '❌ Bir sunucuda en fazla {max} kanal korunabilir. Önce `/floodguard remove` ile birini kaldır.',
    rule: '**{sec}** sn içinde **{n}** mesaj → **{dur}** susturma',
    mode_text: 'Sayılan: sadece yazı mesajları (resimli mesajlar ve sadece link olan mesajlar sayılmaz)', mode_all: 'Sayılan: her mesaj',
    del_on: 'Flood mesajları silinir', del_off: 'Flood mesajları silinmez',
    list_empty: 'Henüz korunan kanal yok. `/floodguard add` ile ekleyebilirsin.',
    log_line: 'Kayıt kanalı: {log}', log_off: 'Kayıt kanalı: kapalı (`/floodguard log` ile ayarla)',
    log_on: '✅ Flood koruması işlemleri {channel} kanalına kaydedilecek.', log_none: '✅ Kayıt kapatıldı.',
    warn_mod: '⚠️ **Üyelere Zaman Aşımı Uygula** yetkim yok, bu yüzden henüz kimseyi susturamam.',
    warn_del: '⚠️ {channel} kanalında **Mesajları Yönet** yetkim yok, bu yüzden flood mesajlarını silemem.',
    warn_log: '⚠️ {channel} kanalına mesaj gönderemem.',
    footer: 'Moderatörler ve botlar asla susturulmaz.',
    notice: '🔇 {user}, bu kanalı doldurduğu için **{dur}** susturuldu ({sec} sn içinde {n} mesaj).',
    log_muted: '🔇 {user}, {channel} kanalında **{dur}** susturuldu: {sec} sn içinde {n} mesaj.',
    log_cant: '⚠️ {user}, {channel} kanalını doldurdu ({sec} sn içinde {n} mesaj) ama susturamadım. Rolüm onunkinden yukarıda olmalı ve **Üyelere Zaman Aşımı Uygula** yetkim olmalı.',
    log_already: 'ℹ️ {user}, {channel} kanalını doldurdu ({sec} sn içinde {n} mesaj) ama zaten susturulmuş.',
    log_deleted: 'Silinen mesaj: {k}',
    reason: 'Flood koruması: #{channel} kanalında {sec} sn içinde {n} mesaj',
    fail: '❌ Bir sorun oluştu. Hiçbir şey değiştirilmedi.',
  },
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));
export const t = (lang, key, vars) => fill((TEXTS[lang] || TEXTS.en)[key] ?? TEXTS.en[key] ?? key, vars);

/* ------------------------------------------------------------------ stores */
export function memoryStore() {
  const m = new Map();
  return {
    async init() {},
    async loadAll() { return [...m].map(([g, v]) => [g, clone(v)]); },
    async save(gid, cfg) { m.set(gid, clone(cfg)); },
    async drop(gid) { m.delete(gid); },
  };
}
export function pgStore(sql) {
  return {
    async init() {
      await sql`CREATE TABLE IF NOT EXISTS floodguard_cfg (
        guild_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
    },
    async loadAll() { return (await sql`SELECT guild_id, data FROM floodguard_cfg`).map((r) => [r.guild_id, JSON.parse(r.data)]); },
    async save(gid, cfg) {
      const data = JSON.stringify(cfg);
      await sql`INSERT INTO floodguard_cfg (guild_id, data) VALUES (${gid}, ${data})
        ON CONFLICT (guild_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
    },
    async drop(gid) { await sql`DELETE FROM floodguard_cfg WHERE guild_id = ${gid}`; },
  };
}

/* ------------------------------------------------------------------ install */
export async function install(G, { store: injected, now: clock = () => Date.now(), noticeMs = NOTICE_MS, sweepMs = 60_000, owners } = {}) {
  const { client } = G;
  const store = injected || pgStore(G.sql);
  await store.init();
  const ownerIds = owners || (() => (process.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const getLang = async (gid) => { try { return (await G.get(gid, 'language')) === 'tr' ? 'tr' : 'en'; } catch { return 'en'; } };
  const cfgs = new Map(); // guild -> { channels: { channelId: rule }, log }  (only guilds that have something set)
  for (const [gid, raw] of await store.loadAll()) {
    const c = normCfg(raw);
    if (Object.keys(c.channels).length || c.log) cfgs.set(gid, c);
  }
  const tracker = createTracker();
  if (sweepMs > 0) setInterval(() => tracker.sweep(clock()), sweepMs).unref?.();

  const canManage = (i) => ownerIds().includes(i.user.id) || EXEMPT.slice(1).some((p) => i.memberPermissions?.has?.(p));
  const eph = (text) => card({ text, ephemeral: true }); // before deferReply
  const say = (o) => card(o); // after deferReply({ ephemeral }) the message is private already
  const isExempt = (member) => EXEMPT.some((p) => member.permissions?.has?.(p));

  async function persist(gid) {
    const c = cfgs.get(gid);
    if (!c || (!Object.keys(c.channels).length && !c.log)) { cfgs.delete(gid); await store.drop(gid); return; }
    await store.save(gid, c);
  }
  const ensure = (gid) => { let c = cfgs.get(gid); if (!c) cfgs.set(gid, c = { channels: {}, log: null }); return c; };

  /** What the bot is still missing for a rule to work, in words. */
  function warnings(lang, guild, channel, rule) {
    const out = [];
    const me = guild?.members?.me;
    if (!me) return out;
    if (!me.permissions?.has?.(P.ModerateMembers)) out.push(t(lang, 'warn_mod'));
    const cp = channel?.permissionsFor?.(me);
    if (cp && rule?.del && !cp.has(P.ManageMessages)) out.push(t(lang, 'warn_del', { channel: `<#${channel.id}>` }));
    return out;
  }
  const ruleLines = (lang, r) => [
    t(lang, 'rule', { n: r.n, sec: r.sec, dur: fmtDur(lang, r.mute) }),
    t(lang, r.mode === 'all' ? 'mode_all' : 'mode_text'),
    t(lang, r.del ? 'del_on' : 'del_off'),
  ].join('\n');

  /* ---------------------------------------------------------------- the command */
  const data = new SlashCommandBuilder().setName('floodguard').setDescription('Auto-mute people who flood chosen channels with messages')
    .setDefaultMemberPermissions(P.ModerateMembers)
    .addSubcommand((s) => s.setName('add').setDescription('Protect a channel, or change its rule')
      .addChannelOption((o) => o.setName('channel').setDescription('Channel to protect (default: this one)').addChannelTypes(...RULE_TYPES))
      .addIntegerOption((o) => o.setName('messages').setDescription(`How many messages in a row trigger it (default ${DEFAULTS.n})`).setMinValue(LIMITS.n[0]).setMaxValue(LIMITS.n[1]))
      .addIntegerOption((o) => o.setName('seconds').setDescription(`...within this many seconds (default ${DEFAULTS.sec})`).setMinValue(LIMITS.sec[0]).setMaxValue(LIMITS.sec[1]))
      .addIntegerOption((o) => o.setName('mute').setDescription(`Mute length in minutes (default ${DEFAULTS.mute})`).setMinValue(LIMITS.mute[0]).setMaxValue(LIMITS.mute[1]))
      .addStringOption((o) => o.setName('count').setDescription('What counts as a flood message (default: text only)')
        .addChoices({ name: 'Text-only messages (posts with images or only links never count)', value: 'text' }, { name: 'Every message', value: 'all' }))
      .addBooleanOption((o) => o.setName('delete').setDescription('Delete the flood messages (default: yes)')))
    .addSubcommand((s) => s.setName('remove').setDescription('Stop protecting a channel')
      .addChannelOption((o) => o.setName('channel').setDescription('Channel (default: this one)').addChannelTypes(...RULE_TYPES)))
    .addSubcommand((s) => s.setName('list').setDescription('Show the protected channels and their rules'))
    .addSubcommand((s) => s.setName('log').setDescription('Choose where flood guard actions are logged')
      .addChannelOption((o) => o.setName('channel').setDescription('Log channel (leave empty to turn logging off)').addChannelTypes(...LOG_TYPES)));

  /** Threads belong to their parent: a rule on a forum or text channel covers its posts and threads. */
  const ruleChannel = (ch) => (ch?.isThread?.() ? ch.parent || (ch.parentId ? { id: ch.parentId, type: ChannelType.GuildText } : null) : ch);

  G.def({
    data,
    slashOnly: true,
    async execute(i) {
      const gid = i.guildId, lang = await getLang(gid);
      if (!gid || !i.guild) return i.reply(eph(t(lang, 'guild_only')));
      if (!canManage(i)) return i.reply(eph(t(lang, 'no_perm')));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const sub = i.options.getSubcommand();
      const reply = (o) => i.editReply(o);
      try {
        if (sub === 'list') {
          const c = cfgs.get(gid);
          const ids = c ? Object.keys(c.channels) : [];
          if (!ids.length) return reply(say({ title: t(lang, 'title_list'), text: t(lang, 'list_empty') }));
          const fields = ids.map((id) => {
            const ch = i.guild.channels?.cache?.get?.(id);
            const warn = warnings(lang, i.guild, ch, c.channels[id]);
            return { name: `<#${id}>`, value: [ruleLines(lang, c.channels[id]), ...warn].join('\n') };
          });
          return reply(say({ title: t(lang, 'title_list'), text: c.log ? t(lang, 'log_line', { log: `<#${c.log}>` }) : t(lang, 'log_off'), fields, footer: t(lang, 'footer') }));
        }

        if (sub === 'log') {
          const ch = i.options.getChannel('channel');
          if (ch && !LOG_TYPES.includes(ch.type)) return reply(say({ text: t(lang, 'bad_log') }));
          const c = ensure(gid);
          c.log = ch ? ch.id : null;
          await persist(gid);
          const me = i.guild.members?.me;
          const cant = ch && me && ch.permissionsFor?.(me) && !ch.permissionsFor(me).has(P.SendMessages);
          return reply(say({ text: [ch ? t(lang, 'log_on', { channel: `<#${ch.id}>` }) : t(lang, 'log_none'), cant ? t(lang, 'warn_log', { channel: `<#${ch.id}>` }) : ''].filter(Boolean).join('\n') }));
        }

        const target = ruleChannel(i.options.getChannel('channel') || i.channel);
        if (!target || !RULE_TYPES.includes(target.type)) return reply(say({ text: t(lang, 'bad_channel') }));
        const mention = `<#${target.id}>`;

        if (sub === 'remove') {
          const c = cfgs.get(gid);
          if (!c?.channels[target.id]) return reply(say({ text: t(lang, 'not_set', { channel: mention }) }));
          delete c.channels[target.id];
          await persist(gid);
          return reply(say({ text: t(lang, 'removed', { channel: mention }) }));
        }

        // add (also updates: options that are left out keep their previous value)
        const c = ensure(gid);
        const prev = c.channels[target.id];
        if (!prev && Object.keys(c.channels).length >= MAX_RULES) return reply(say({ text: t(lang, 'too_many', { max: MAX_RULES }) }));
        const base = prev || DEFAULTS;
        const rule = normRule({
          n: i.options.getInteger('messages') ?? base.n, sec: i.options.getInteger('seconds') ?? base.sec, mute: i.options.getInteger('mute') ?? base.mute,
          mode: i.options.getString('count') ?? base.mode, del: i.options.getBoolean('delete') ?? base.del, by: i.user.id, at: clock(),
        });
        c.channels[target.id] = rule;
        await persist(gid);
        const channel = i.guild.channels?.cache?.get?.(target.id) || target;
        return reply(say({
          title: t(lang, 'title'),
          text: [t(lang, prev ? 'updated' : 'added', { channel: mention }), '', ruleLines(lang, rule), ...warnings(lang, i.guild, channel, rule)].join('\n'),
          footer: t(lang, 'footer'),
        }));
      } catch (e) {
        console.error('[floodguard] command', e?.message || e);
        return reply(say({ text: t(lang, 'fail') })).catch(() => {});
      }
    },
  });

  /* ---------------------------------------------------------------- the guard */
  async function toLog(guild, c, text, lang) {
    if (!c?.log) return;
    try {
      const ch = guild.channels?.cache?.get?.(c.log) || (await guild.channels?.fetch?.(c.log).catch(() => null));
      await ch?.send?.(card({ title: t(lang, 'title'), text }));
    } catch { /* ignore */ }
  }

  async function punish(m, rule, ids, key) {
    const gid = m.guildId, uid = m.author.id;
    const member = m.member || (await m.guild?.members?.fetch?.(uid).catch(() => null));
    if (!member || isExempt(member)) { tracker.hold(key, clock() + EXEMPT_HOLD_MS); return; }
    const lang = await getLang(gid);
    const c = cfgs.get(gid);
    const user = `<@${uid}>`, channel = `<#${m.channelId}>`;
    let muted = false, already = false, deleted = 0;

    if (member.isCommunicationDisabled?.()) already = true;
    else if (member.moderatable) {
      try { await member.timeout(rule.mute * 60_000, t(lang, 'reason', { n: ids.length, sec: rule.sec, channel: m.channel?.name || m.channelId }).slice(0, 500)); muted = true; } catch { /* handled below */ }
    }
    if (rule.del) {
      try { const r = await m.channel.bulkDelete(ids, true); deleted = r?.size ?? ids.length; } catch { /* missing permission */ }
    }

    const vars = { user, channel, n: ids.length, sec: rule.sec, dur: fmtDur(lang, rule.mute) };
    if (muted) {
      try {
        const sent = await m.channel.send(plain(t(lang, 'notice', vars)));
        if (noticeMs > 0) setTimeout(() => { sent?.delete?.().catch(() => {}); }, noticeMs).unref?.();
      } catch { /* ignore */ }
    }
    const line = t(lang, muted ? 'log_muted' : already ? 'log_already' : 'log_cant', vars);
    await toLog(m.guild, c, [line, deleted ? t(lang, 'log_deleted', { k: deleted }) : ''].filter(Boolean).join('\n'), lang);
  }

  client.on('messageCreate', async (m) => {
    try {
      if (!m.guildId || !m.author || m.author.bot || m.webhookId || m.system) return;
      const c = cfgs.get(m.guildId);
      if (!c) return;
      const ch = m.channel;
      const rule = c.channels[m.channelId] || (ch?.isThread?.() && ch.parentId ? c.channels[ch.parentId] : null);
      if (!rule) return;
      if (rule.mode !== 'all' && !isTextOnly(m)) return;
      const key = `${m.guildId}:${m.channelId}:${m.author.id}`;
      const ids = tracker.hit(key, m.id, clock(), rule);
      if (ids) await punish(m, rule, ids, key);
    } catch (e) { console.error('[floodguard]', e?.message || e); }
  });

  // a deleted channel loses its rule (or log setting)
  client.on('channelDelete', async (ch) => {
    try {
      const c = cfgs.get(ch.guildId);
      if (!c) return;
      let changed = false;
      if (c.channels[ch.id]) { delete c.channels[ch.id]; changed = true; }
      if (c.log === ch.id) { c.log = null; changed = true; }
      if (changed) await persist(ch.guildId);
    } catch (e) { console.error('[floodguard] channelDelete', e?.message || e); }
  });

  return { cfgs, tracker, store };
}
