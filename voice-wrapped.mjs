// Voice Arena phase 5: Voice Wrapped. A shareable poster of your month in voice (and a matching profile card for /voice me).
// Optional monthly recap post for the whole server. Card themes beyond the first one are a premium feature (off while the premium switch is off).
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, MessageFlags } from 'discord.js';
import { THEMES, THEME_ORDER, drawProfile, drawWrapped, safeImage } from './voice-card.mjs';

const MONTHS = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
};
export const monthLabel = (monthStart, lang) => `${(MONTHS[lang] || MONTHS.en)[Number(monthStart.slice(5, 7)) - 1]} ${monthStart.slice(0, 4)}`.toUpperCase();
export const daysInMonth = (monthStart) => new Date(Date.UTC(Number(monthStart.slice(0, 4)), Number(monthStart.slice(5, 7)), 0)).getUTCDate();

const CARD = {
  en: { title: 'VOICE WRAPPED', level: 'LEVEL', hero: 'spent in voice this month', daily: 'Daily activity', days: 'active days', streak: 'Best streak', rank: 'Server rank', xp: 'XP earned', friends: 'Closest friends', nofriends: 'Nobody yet', channel: 'Favorite channel' },
  tr: { title: 'SES ÖZETİN', level: 'SEVİYE', hero: 'bu ay seste geçirdin', daily: 'Günlük aktivite', days: 'aktif gün', streak: 'En iyi seri', rank: 'Sunucu sırası', xp: 'Kazanılan XP', friends: 'En yakın arkadaşların', nofriends: 'Henüz yok', channel: 'Favori kanal' },
};
const PROFILE = {
  en: { title: 'VOICE ARENA', lv: 'LV', total: 'Total time', today: 'Today', streak: 'Streak', rank: 'Rank' },
  tr: { title: 'VOICE ARENA', lv: 'SVY', total: 'Toplam süre', today: 'Bugün', streak: 'Seri', rank: 'Sıra' },
};
const TEXT = {
  en: {
    none: 'No voice activity in {month} yet. Join a voice channel with friends!', locked: '🔒 **Premium theme.** Free servers can use the {free}. Showing the default theme instead.',
    recap_title: '🎁 Voice Wrapped • {month}', recap_total: '**{h}h** spent in voice together', recap_top: 'Top members', recap_chan: 'Busiest channels', recap_btn: 'Get my Wrapped', recap_empty: 'No activity.',
    footer: 'Press the button to get your own shareable card.', theme_label: 'Theme', month_label: 'Which month? (default: this month)',
    s_title: 'Voice Wrapped', s_desc: 'Monthly recap post and shareable cards', on: 'ON', off: 'OFF', none_set: 'not set',
    s_status: '**Monthly recap post:** {on}\n**Channel:** {channel}\n**Card themes:** {themes}\n\nEvery month the bot posts a server recap with a button, and everyone can get their own picture with `/voice wrapped`. Anyone can also open it any time.',
    b_auto: 'Monthly post', b_now: 'Post last month now', ph_channel: 'Where to post the recap', posted: 'Posted.', need_channel: 'Pick a channel first.',
  },
  tr: {
    none: '{month} ayında henüz ses aktivitesi yok. Arkadaşlarınla bir ses kanalına gir!', locked: '🔒 **Premium tema.** Ücretsiz sunucular {free} kullanabilir. Varsayılan tema gösteriliyor.',
    recap_title: '🎁 Ses Özeti • {month}', recap_total: 'Birlikte seste **{h} saat** geçirildi', recap_top: 'En aktif üyeler', recap_chan: 'En hareketli kanallar', recap_btn: 'Özetimi al', recap_empty: 'Aktivite yok.',
    footer: 'Kendi paylaşılabilir kartını almak için düğmeye bas.', theme_label: 'Tema', month_label: 'Hangi ay? (varsayılan: bu ay)',
    s_title: 'Voice Wrapped', s_desc: 'Aylık özet mesajı ve paylaşılabilir kartlar', on: 'AÇIK', off: 'KAPALI', none_set: 'ayarlı değil',
    s_status: '**Aylık özet mesajı:** {on}\n**Kanal:** {channel}\n**Kart temaları:** {themes}\n\nBot her ay düğmeli bir sunucu özeti paylaşır, herkes `/voice wrapped` ile kendi görselini alabilir. İstediğin zaman da açabilirsin.',
    b_auto: 'Aylık mesaj', b_now: 'Geçen ayı şimdi paylaş', ph_channel: 'Özet nereye paylaşılsın', posted: 'Paylaşıldı.', need_channel: 'Önce bir kanal seç.',
  },
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));
export const wt = (lang, key, vars) => fill((TEXT[lang] || TEXT.en)[key] ?? TEXT.en[key] ?? key, vars);
export { TEXT as WRAPPED_TEXT, CARD as CARD_TEXT };

export async function installWrapped(api, { fmtDur, dayKey, monthKey, nextMonthKey, prevMonthKey, levelOf, xpFor }) {
  void dayKey;
  const { G, premium } = api;
  const { client } = G;
  const loadImg = api.loadImage; // tests may inject; undefined = real loader

  const nameOf = async (guild, id) => guild.members?.cache?.get?.(id)?.displayName || client.users?.cache?.get?.(id)?.username || (await client.users?.fetch?.(id).then((u) => u.username).catch(() => null)) || 'User';
  const avatarOf = (guild, id) => { const m = guild.members?.cache?.get?.(id); const u = m?.user || client.users?.cache?.get?.(id); return m?.displayAvatarURL?.({ extension: 'png', size: 256 }) || u?.displayAvatarURL?.({ extension: 'png', size: 256 }) || null; };
  const themesFor = async (gid) => THEME_ORDER.slice(0, Math.max(1, await premium.value(gid, 'voice_wrapped_themes')));

  /** Everything the Wrapped poster needs for one person and month, or null when there is no activity. */
  async function buildData(guild, user, monthStart, lang) {
    const gid = guild.id; const uid = user.id;
    const to = nextMonthKey(monthStart);
    const rows = await api.store.userDays(gid, uid, monthStart, to);
    const totalSec = rows.reduce((a, r) => a + r.seconds, 0);
    if (!totalSec) return null;
    const friendsSec = {}; const chanSec = {};
    for (const r of rows) {
      for (const [k, v] of Object.entries(r.psec || {})) friendsSec[k] = (friendsSec[k] || 0) + v;
      for (const [k, v] of Object.entries(r.chsec || {})) chanSec[k] = (chanSec[k] || 0) + v;
    }
    const topFriends = Object.entries(friendsSec).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const friends = await Promise.all(topFriends.map(async ([id, sec]) => ({ name: await nameOf(guild, id), avatar: await safeImage(avatarOf(guild, id), loadImg), sec })));
    const topChan = Object.entries(chanSec).sort((a, b) => b[1] - a[1])[0];
    const ranking = await api.store.rangeTop(gid, monthStart, to, 1000);
    const idx = ranking.findIndex((r) => r.user_id === uid);
    const total = await api.store.getUser(gid, uid);
    return {
      monthLabel: monthLabel(monthStart, lang), name: user.displayName || user.username || 'User', avatar: await safeImage(avatarOf(guild, uid) || user.displayAvatarURL?.({ extension: 'png', size: 256 }), loadImg),
      level: levelOf(total?.xp || 0), totalSec, xp: rows.reduce((a, r) => a + r.xp, 0), activeDays: rows.filter((r) => r.seconds >= 60).length, bestStreak: total?.best_streak || 0,
      rank: idx >= 0 ? idx + 1 : ranking.length + 1, daysInMonth: daysInMonth(monthStart), days: rows.map((r) => ({ d: Number(r.day.slice(8)), sec: r.seconds })),
      friends, channel: topChan ? { name: guild.channels?.cache?.get?.(topChan[0])?.name || 'voice', sec: topChan[1] } : null, labels: CARD[lang] || CARD.en, lang,
    };
  }
  api.wrappedData = buildData;

  async function wrappedPayload(guild, user, monthStart, themeId, lang) {
    const data = await buildData(guild, user, monthStart, lang);
    if (!data) return { content: wt(lang, 'none', { month: monthLabel(monthStart, lang) }) };
    const allowed = await themesFor(guild.id);
    let content = '';
    let theme = themeId && THEMES[themeId] ? themeId : allowed[0];
    if (!allowed.includes(theme)) { content = wt(lang, 'locked', { free: allowed.map((x) => THEMES[x].name).join(', ') }); theme = allowed[0]; }
    try {
      const buf = await drawWrapped(data, theme);
      return { content: content || undefined, files: [new AttachmentBuilder(buf, { name: 'voice-wrapped.png' })] };
    } catch (e) {
      console.error('[voice] wrapped card', e?.message || e);
      return { content: `${content}\n**${data.monthLabel}** • ${fmtDur(data.totalSec)} • #${data.rank}`.trim() };
    }
  }
  api.wrappedPayload = wrappedPayload;

  api.registerSub('wrapped', {
    build: (s) => s.setDescription('Your month in voice as a shareable picture')
      .addUserOption((o) => o.setName('user').setDescription('Someone else (default: you)'))
      .addStringOption((o) => o.setName('month').setDescription('Which month? (default: this month)').addChoices({ name: 'This month', value: 'this' }, { name: 'Last month', value: 'last' }))
      .addStringOption((o) => o.setName('theme').setDescription('Card theme').addChoices(...THEME_ORDER.map((id) => ({ name: THEMES[id].name, value: id })))),
    async run(i, lang) {
      await i.deferReply();
      const gid = i.guildId; const guild = i.guild || client.guilds.cache.get(gid);
      const cfg = await api.cfg(gid);
      const thisMonth = monthKey(api.now(), cfg.tzOffset);
      const month = i.options.getString('month') === 'last' ? prevMonthKey(thisMonth) : thisMonth;
      const user = i.options.getMember?.('user') || i.options.getUser('user') || i.user;
      return i.editReply(await wrappedPayload(guild, user, month, i.options.getString('theme'), lang));
    },
  });

  /* ------------------------------ /voice me profile card ------------------------------ */
  api.profileCard = async (guild, user, lang) => {
    const gid = guild.id;
    const cfg = await api.cfg(gid);
    const u = await api.store.getUser(gid, user.id);
    if (!u) return null;
    const d = await api.store.getDaily(gid, user.id, api.guildDay(cfg));
    const lv = levelOf(u.xp), lo = xpFor(lv), hi = xpFor(lv + 1);
    try {
      const buf = await drawProfile({
        name: user.displayName || user.username || 'User', avatar: await safeImage(avatarOf(guild, user.id) || user.displayAvatarURL?.({ extension: 'png', size: 256 }), loadImg), level: lv, xp: u.xp, xpInto: u.xp - lo, xpNeed: hi - lo,
        totalSec: u.seconds, todaySec: d.seconds, streak: u.streak, bestStreak: u.best_streak, rank: await api.store.rank(gid, user.id), labels: PROFILE[lang] || PROFILE.en, lang,
      }, THEME_ORDER[0]);
      return { files: [new AttachmentBuilder(buf, { name: 'voice-profile.png' })] };
    } catch (e) { console.error('[voice] profile card', e?.message || e); return null; }
  };

  /* ------------------------------ monthly recap ------------------------------ */
  async function recapPayload(guild, monthStart, lang) {
    const gid = guild.id; const to = nextMonthKey(monthStart);
    const total = await api.store.rangeSeconds(gid, monthStart, to);
    if (!total) return null;
    const top = await api.store.rangeTop(gid, monthStart, to, 5);
    const chans = await api.store.channelTop(gid, monthStart, to, 3);
    const medals = ['🥇', '🥈', '🥉', '4.', '5.'];
    const e = (await G.embed(gid)).setTitle(wt(lang, 'recap_title', { month: monthLabel(monthStart, lang) }))
      .setDescription(wt(lang, 'recap_total', { h: Math.floor(total / 3600).toLocaleString('en-US') }))
      .addFields(
        { name: wt(lang, 'recap_top'), value: top.map((r, k) => `${medals[k]} <@${r.user_id}> • ${fmtDur(r.seconds)}`).join('\n') || wt(lang, 'recap_empty') },
        { name: wt(lang, 'recap_chan'), value: chans.map((c) => `<#${c.channel_id}> • ${fmtDur(c.seconds)}`).join('\n') || wt(lang, 'recap_empty') },
      ).setFooter({ text: wt(lang, 'footer') });
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`vw:me:${monthStart}`).setStyle(ButtonStyle.Primary).setEmoji('🎁').setLabel(wt(lang, 'recap_btn')));
    return { embeds: [e], components: [row], allowedMentions: { parse: [] } };
  }
  api.recapPayload = recapPayload;

  async function postRecap(guild, cfg, lang, monthStart) {
    const ch = cfg.wrapped.channelId && guild.channels.cache.get(cfg.wrapped.channelId);
    if (!ch?.isTextBased?.()) return false;
    const payload = await recapPayload(guild, monthStart, lang);
    if (!payload) return false;
    await ch.send(payload);
    return true;
  }

  async function wrappedTick(ctx) {
    if (ctx.tickCount % 5 !== 0) return;
    const { guild, gid, lang } = ctx; const cfg = ctx.cfg;
    if (!cfg.wrapped.auto || !cfg.wrapped.channelId) return;
    const prevStart = prevMonthKey(monthKey(api.now(), cfg.tzOffset));
    if (cfg.wrapped.lastMonth === prevStart) return;
    await api.update(gid, (c) => { c.wrapped.lastMonth = prevStart; }); // claim first so it posts only once
    await postRecap(guild, cfg, lang, prevStart);
  }
  api.hooks.tick.push(wrappedTick);

  client.on('interactionCreate', async (i) => {
    if (!i.isButton?.() || !i.customId?.startsWith('vw:me:')) return;
    try {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const lang = await api.getLang(i.guildId);
      const guild = i.guild || client.guilds.cache.get(i.guildId);
      return void await i.editReply(await wrappedPayload(guild, i.member || i.user, i.customId.split(':')[2], null, lang));
    } catch (e) { console.error('[voice] wrapped button', e?.message || e); }
  });

  /* ------------------------------ settings section ------------------------------ */
  api.registerSection({
    id: 'wrapped', emoji: '🎁',
    label: { en: TEXT.en.s_title, tr: TEXT.tr.s_title }, desc: { en: TEXT.en.s_desc, tr: TEXT.tr.s_desc },
    async text(lang, cfg, ctx) {
      const allowed = await themesFor(ctx.gid);
      return wt(lang, 's_status', { on: wt(lang, cfg.wrapped.auto ? 'on' : 'off'), channel: cfg.wrapped.channelId ? `<#${cfg.wrapped.channelId}>` : wt(lang, 'none_set'), themes: THEME_ORDER.map((id) => `${allowed.includes(id) ? '' : '🔒 '}${THEMES[id].name}`).join(' • ') });
    },
    async components(lang, cfg) {
      const sel = new ChannelSelectMenuBuilder().setCustomId('vs:xx:wrapped:channel').setPlaceholder(wt(lang, 'ph_channel')).setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(0).setMaxValues(1);
      if (cfg.wrapped.channelId) sel.setDefaultChannels(cfg.wrapped.channelId);
      return [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('vs:xx:wrapped:toggle').setLabel(`${wt(lang, 'b_auto')}: ${wt(lang, cfg.wrapped.auto ? 'on' : 'off')}`).setStyle(cfg.wrapped.auto ? ButtonStyle.Success : ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId('vs:xx:wrapped:now').setLabel(wt(lang, 'b_now')).setStyle(ButtonStyle.Primary).setEmoji('🎁')),
        new ActionRowBuilder().addComponents(sel),
      ];
    },
    actions: {
      toggle: { run: async (ctx) => { await ctx.update((c) => { c.wrapped.auto = !c.wrapped.auto; if (c.wrapped.auto) c.wrapped.lastMonth = prevMonthKey(monthKey(api.now(), c.tzOffset)); }); } },
      channel: { run: async (ctx) => { await ctx.update((c) => { c.wrapped.channelId = ctx.values[0] || null; }); } },
      now: {
        async run(ctx) {
          const cfg = await ctx.cfg();
          if (!cfg.wrapped.channelId) return wt(ctx.lang, 'need_channel');
          const ok = await postRecap(ctx.guild, cfg, ctx.lang, prevMonthKey(monthKey(api.now(), cfg.tzOffset)));
          return ok ? wt(ctx.lang, 'posted') : wt(ctx.lang, 'none', { month: monthLabel(prevMonthKey(monthKey(api.now(), cfg.tzOffset)), ctx.lang) });
        },
      },
    },
  });
}
