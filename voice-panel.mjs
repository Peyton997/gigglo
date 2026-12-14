// Voice Arena settings menu: /voice settings opens an ephemeral panel with one select menu for the sections.
// Every action re-checks the user's permission, reloads the saved config and re-renders. Premium-gated actions go through G.premium.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, MessageFlags, ModalBuilder, PermissionFlagsBits as P,
  RoleSelectMenuBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';
import { FEATURES } from './premium.mjs';

export const SECTIONS = ['general', 'xp', 'rewards', 'quests', 'drops', 'happy', 'board', 'goal'];
const EMOJI = { general: '⚙️', xp: '⚡', rewards: '🏅', quests: '🎯', drops: '🎁', happy: '🔥', board: '📊', goal: '🏁' };

const TEXT = {
  en: {
    title: '🎙️ Voice Arena settings', pick: 'Choose a section',
    general: 'General', xp: 'XP & rules', rewards: 'Level rewards', quests: 'Quests', drops: 'Mystery drops', happy: 'Happy hour', board: 'Live board', goal: 'Server goal',
    general_d: 'Turn on/off, timezone, announcements', xp_d: 'XP speed, minimum people, streaks', rewards_d: 'Roles and coins for reaching levels', quests_d: 'Daily and weekly quests',
    drops_d: 'Random coin drops in voice', happy_d: 'Bonus XP windows', board_d: 'Auto-updating message with who is in voice', goal_d: 'Everyone wins when the server reaches a weekly target',
    on: 'ON', off: 'OFF', none: 'none', not_set: 'not set',
    b_enable: 'Enabled', b_tz: 'Timezone', b_xp: 'Edit values', b_muted: 'Ignore muted users', b_lc: 'Level-up coins', b_q: 'Edit quests', b_q2: 'Explore & weekly', b_quests: 'Quests',
    b_drops: 'Drops', b_dropset: 'Edit drops', b_hstart: 'Start happy hour', b_hstop: 'Stop', b_sched: 'Daily schedule', b_schedset: 'Edit schedule', b_boardoff: 'Remove board', b_boardnow: 'Refresh now',
    b_goal: 'Set goal', b_goaloff: 'Turn off goal',
    ph_announce: 'Announcement channel (level-ups, quests)', ph_ignored: 'Voice channels that do not count', ph_role: 'Add a reward role', ph_remove: 'Remove a reward', ph_board: 'Channel for the live board',
    s_general: '**Voice Arena:** {enabled}\n**Timezone:** UTC{tz}\n**Announcements:** {announce}\n**Ignored voice channels:** {ignored}',
    s_xp: '**XP per minute:** {xp}\n**Minimum people in a channel:** {humans}\n**Streak counts after:** {streak} min/day\n**Ignore muted users:** {muted}\n\nXP only counts with company, not deafened, not in the AFK channel, and after two ticks in a row.',
    s_rewards: '**Coins per level:** {coins} × level\n**Reward roles ({n}/{max}):**\n{list}\n\nPick a role below, then type the level.',
    s_quests: '**Quests:** {enabled}\n• Time: {t} min → {tc} coins\n• Friends: {f} people → {fc} coins\n• Explore: {x} channels → {xc} coins\n• Weekly marathon: {m} min → {mc} coins',
    s_drops: '**Drops:** {enabled}\n• About every {every} min (needs {users}+ people)\n• {min}–{max} coins each, first {winners} winners',
    s_happy: '**Now:** {now}\n**Daily schedule:** {sched}',
    s_board: '**Live board:** {board}\nThe message updates every minute and shows who is in voice, today\'s top 5 and the weekly goal.',
    s_goal: '**Weekly goal:** {goal}\n**Reward:** {coins} coins for everyone with 10+ minutes this week.',
    happy_now: '{m}x until {time}', happy_none: 'none', sched_v: '{on} • {hour}:00 for {min} min • {m}x',
    lock: '🔒 **Premium feature:** {what}. Ask the bot owner about Premium for this server.',
    lock_limit: '🔒 Free servers can have up to **{n}** reward roles. Premium allows more.',
    perm: '❌ You need the **Manage Server** permission.', saved: 'Saved.', bad: '❌ Please enter valid numbers.',
    role_bad: '❌ I cannot give that role. Pick a role below my highest role that is not managed.',
    m_tz: 'Timezone', m_tz_l: 'Hours from UTC (-12 to 14)', m_xp: 'XP & rules', m_xp_a: 'XP per minute (1-100)', m_xp_b: 'Minimum people in a channel (1-10)', m_xp_c: 'Streak counts after how many minutes (1-120)',
    m_lc: 'Level-up coins', m_lc_a: 'Coins per level (0-1000)', m_q: 'Quest targets', m_q_t: 'Minutes in voice today', m_q_tc: 'Coins for it', m_q_f: 'Different people today', m_q_fc: 'Coins for it',
    m_q2: 'Explore & weekly', m_q_x: 'Different channels today', m_q_xc: 'Coins for it', m_q_m: 'Minutes this week', m_q_mc: 'Coins for it',
    m_drops: 'Mystery drops', m_d_e: 'Average minutes between drops (10-240)', m_d_a: 'Minimum coins (1-5000)', m_d_b: 'Maximum coins (1-10000)', m_d_w: 'Winners per drop (1-10)',
    m_happy: 'Start happy hour', m_h_m: 'Multiplier (1.5 - 5)', m_h_t: 'Minutes (5 - 720)', m_sched: 'Daily happy hour', m_s_h: 'Start hour, 0-23 (server time)', m_s_t: 'Minutes (5-720)', m_s_m: 'Multiplier (1.5 - 5)',
    m_goal: 'Weekly goal', m_g_h: 'Hours of voice for the whole server (0 = off)', m_g_c: 'Coins for each participant (1-5000)',
    m_level: 'Reward level', m_level_a: 'Reach which level? (1-100)',
    ok_reward: '✅ {role} will be given at level {level}.', happy_started: '🔥 Happy hour started.',
  },
  tr: {
    title: '🎙️ Voice Arena ayarları', pick: 'Bir bölüm seç',
    general: 'Genel', xp: 'XP ve kurallar', rewards: 'Seviye ödülleri', quests: 'Görevler', drops: 'Gizemli hediyeler', happy: 'Mutlu saat', board: 'Canlı pano', goal: 'Sunucu hedefi',
    general_d: 'Aç/kapat, saat dilimi, duyurular', xp_d: 'XP hızı, en az kişi, seri', rewards_d: 'Seviye için rol ve coin', quests_d: 'Günlük ve haftalık görevler',
    drops_d: 'Seste rastgele coin hediyeleri', happy_d: 'Bonus XP zamanları', board_d: 'Seste kimin olduğunu gösteren otomatik mesaj', goal_d: 'Sunucu haftalık hedefe ulaşınca herkes kazanır',
    on: 'AÇIK', off: 'KAPALI', none: 'yok', not_set: 'ayarlı değil',
    b_enable: 'Etkin', b_tz: 'Saat dilimi', b_xp: 'Değerleri düzenle', b_muted: 'Susturulmuşları sayma', b_lc: 'Seviye coini', b_q: 'Görevleri düzenle', b_q2: 'Keşif ve haftalık', b_quests: 'Görevler',
    b_drops: 'Hediyeler', b_dropset: 'Hediyeleri düzenle', b_hstart: 'Mutlu saati başlat', b_hstop: 'Durdur', b_sched: 'Günlük program', b_schedset: 'Programı düzenle', b_boardoff: 'Panoyu kaldır', b_boardnow: 'Şimdi yenile',
    b_goal: 'Hedef belirle', b_goaloff: 'Hedefi kapat',
    ph_announce: 'Duyuru kanalı (seviye, görev)', ph_ignored: 'Sayılmayacak ses kanalları', ph_role: 'Ödül rolü ekle', ph_remove: 'Bir ödülü kaldır', ph_board: 'Canlı pano kanalı',
    s_general: '**Voice Arena:** {enabled}\n**Saat dilimi:** UTC{tz}\n**Duyurular:** {announce}\n**Sayılmayan ses kanalları:** {ignored}',
    s_xp: '**Dakika başı XP:** {xp}\n**Kanalda en az kişi:** {humans}\n**Seri için gerekli süre:** günde {streak} dk\n**Susturulmuşları sayma:** {muted}\n\nXP yalnızca yanında biri varken, sağırlaştırılmamışsan, AFK kanalında değilsen ve üst üste iki dakikalık turda sayılır.',
    s_rewards: '**Seviye başı coin:** {coins} × seviye\n**Ödül rolleri ({n}/{max}):**\n{list}\n\nAşağıdan bir rol seç, sonra seviyeyi yaz.',
    s_quests: '**Görevler:** {enabled}\n• Süre: {t} dk → {tc} coin\n• Arkadaş: {f} kişi → {fc} coin\n• Keşif: {x} kanal → {xc} coin\n• Haftalık maraton: {m} dk → {mc} coin',
    s_drops: '**Hediyeler:** {enabled}\n• Yaklaşık her {every} dakikada bir ({users}+ kişi gerekir)\n• Kişi başı {min}–{max} coin, ilk {winners} kişi',
    s_happy: '**Şu an:** {now}\n**Günlük program:** {sched}',
    s_board: '**Canlı pano:** {board}\nMesaj her dakika güncellenir; seste kimler var, bugünün ilk 5\'i ve haftalık hedefi gösterir.',
    s_goal: '**Haftalık hedef:** {goal}\n**Ödül:** bu hafta 10+ dk katılan herkese {coins} coin.',
    happy_now: '{m}x, {time} saatine kadar', happy_none: 'yok', sched_v: '{on} • {hour}:00, {min} dk • {m}x',
    lock: '🔒 **Premium özellik:** {what}. Bu sunucu için Premium konusunda bot sahibiyle iletişime geç.',
    lock_limit: '🔒 Ücretsiz sunucular en fazla **{n}** ödül rolü ekleyebilir. Premium ile daha fazlası olur.',
    perm: '❌ **Sunucuyu Yönet** yetkisi gerekir.', saved: 'Kaydedildi.', bad: '❌ Lütfen geçerli sayılar gir.',
    role_bad: '❌ Bu rolü veremem. Benim en yüksek rolümün altında, bot rolü olmayan bir rol seç.',
    m_tz: 'Saat dilimi', m_tz_l: 'UTC\'den kaç saat fark (-12 ile 14)', m_xp: 'XP ve kurallar', m_xp_a: 'Dakika başı XP (1-100)', m_xp_b: 'Kanalda en az kişi (1-10)', m_xp_c: 'Seri için günlük dakika (1-120)',
    m_lc: 'Seviye coini', m_lc_a: 'Seviye başı coin (0-1000)', m_q: 'Görev hedefleri', m_q_t: 'Bugün seste kalınacak dakika', m_q_tc: 'Ödül coin', m_q_f: 'Bugün farklı kişi sayısı', m_q_fc: 'Ödül coin',
    m_q2: 'Keşif ve haftalık', m_q_x: 'Bugün farklı kanal sayısı', m_q_xc: 'Ödül coin', m_q_m: 'Bu hafta dakika', m_q_mc: 'Ödül coin',
    m_drops: 'Gizemli hediyeler', m_d_e: 'Hediyeler arası ortalama dakika (10-240)', m_d_a: 'En az coin (1-5000)', m_d_b: 'En çok coin (1-10000)', m_d_w: 'Hediye başı kazanan (1-10)',
    m_happy: 'Mutlu saati başlat', m_h_m: 'Çarpan (1.5 - 5)', m_h_t: 'Dakika (5 - 720)', m_sched: 'Günlük mutlu saat', m_s_h: 'Başlangıç saati 0-23 (sunucu saati)', m_s_t: 'Dakika (5-720)', m_s_m: 'Çarpan (1.5 - 5)',
    m_goal: 'Haftalık hedef', m_g_h: 'Tüm sunucu için ses saati (0 = kapalı)', m_g_c: 'Katılan herkese coin (1-5000)',
    m_level: 'Ödül seviyesi', m_level_a: 'Hangi seviyede verilsin? (1-100)',
    ok_reward: '✅ {role} rolü {level}. seviyede verilecek.', happy_started: '🔥 Mutlu saat başladı.',
  },
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));
export const pt = (lang, key, vars) => fill((TEXT[lang] || TEXT.en)[key] ?? TEXT.en[key] ?? key, vars);
export { TEXT as PANEL_TEXT };

const lx = (o, lang) => (typeof o === 'string' ? o : o?.[lang] ?? o?.en ?? '');
const num = (v) => { const n = Number(String(v ?? '').trim().replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const int = (v, lo, hi) => { const n = num(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
const flt = (v, lo, hi) => { const n = num(v); return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 10) / 10 : null; };
const race = (p, ms, dflt) => Promise.race([p, new Promise((r) => { const t = setTimeout(() => r(dflt), ms); t.unref?.(); })]);

export function installPanel(G, api, { t }) {
  const { client, premium } = G;
  const owners = () => (Bun.env.OWNER_IDS || process.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const canManage = (i) => owners().includes(i.user.id) || !!i.memberPermissions?.has(P.ManageGuild) || !!i.memberPermissions?.has(P.Administrator);
  const onoff = (lang, v) => pt(lang, v ? 'on' : 'off');
  const mention = (id) => (id ? `<#${id}>` : null);

  /** Is this feature usable on this server right now? (always true while the premium system is off) */
  const allowed = (gid, f) => race(premium.has(gid, f), 1500, true);
  const lockMsg = (lang, f) => pt(lang, 'lock', { what: FEATURES[f].label });

  /* ------------------------------ rendering ------------------------------ */
  function sectionText(lang, cfg, sec, extra) {
    const q = cfg.quests, d = cfg.drops, h = cfg.happy, s = h.schedule;
    const sign = cfg.tzOffset >= 0 ? `+${cfg.tzOffset}` : `${cfg.tzOffset}`;
    switch (sec) {
      case 'general': return pt(lang, 's_general', { enabled: onoff(lang, cfg.enabled), tz: sign, announce: mention(cfg.announceChannel) || pt(lang, 'not_set'), ignored: cfg.ignoredChannels.map(mention).join(' ') || pt(lang, 'none') });
      case 'xp': return pt(lang, 's_xp', { xp: cfg.xpPerMinute, humans: cfg.minHumans, streak: cfg.streakMinutes, muted: onoff(lang, cfg.ignoreMuted) });
      case 'rewards': return pt(lang, 's_rewards', { coins: cfg.levelCoins, n: cfg.rewards.length, max: extra.maxRoles, list: [...cfg.rewards].sort((a, b) => a.level - b.level).map((r) => `• Lv **${r.level}** → <@&${r.roleId}>`).join('\n') || pt(lang, 'none') });
      case 'quests': return pt(lang, 's_quests', { enabled: onoff(lang, q.enabled), t: q.time.target, tc: q.time.coins, f: q.friends.target, fc: q.friends.coins, x: q.explore.target, xc: q.explore.coins, m: q.marathon.target, mc: q.marathon.coins });
      case 'drops': return pt(lang, 's_drops', { enabled: onoff(lang, d.enabled), every: d.everyMin, users: d.minUsers, min: d.min, max: d.max, winners: d.winners });
      case 'happy': {
        const active = h.until > api.now();
        return pt(lang, 's_happy', {
          now: active ? pt(lang, 'happy_now', { m: h.mult, time: `<t:${Math.floor(h.until / 1000)}:t>` }) : pt(lang, 'happy_none'),
          sched: pt(lang, 'sched_v', { on: onoff(lang, s.on), hour: s.hour, min: s.minutes, m: s.mult }),
        });
      }
      case 'board': return pt(lang, 's_board', { board: mention(cfg.board.channelId) || pt(lang, 'off') });
      case 'goal': return pt(lang, 's_goal', { goal: cfg.goal.hours ? `${cfg.goal.hours} h` : pt(lang, 'off'), coins: cfg.goal.coins });
      default: return '';
    }
  }

  const btn = (id, label, style = ButtonStyle.Secondary, disabled = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
  const toggleBtn = (id, label, on) => btn(id, label, on ? ButtonStyle.Success : ButtonStyle.Secondary);
  const row = (...c) => new ActionRowBuilder().addComponents(...c);

  async function render(gid, sec, lang) {
    const cfg = await api.cfg(gid);
    const maxRoles = await premium.value(gid, 'voice_reward_roles');
    const ext = api.sections.find((x) => x.id === sec);
    const rctx = { gid, lang, api, premium, guild: client.guilds.cache.get(gid), value: (f) => premium.value(gid, f), has: (f) => premium.has(gid, f) };
    const e = (await G.embed(gid)).setTitle(`${ext ? ext.emoji : EMOJI[sec]} ${pt(lang, 'title')} • ${ext ? lx(ext.label, lang) : pt(lang, sec)}`)
      .setDescription(ext ? await ext.text(lang, cfg, rctx) : sectionText(lang, cfg, sec, { maxRoles }));
    const menu = new StringSelectMenuBuilder().setCustomId('vs:sec').setPlaceholder(pt(lang, 'pick'))
      .addOptions([
        ...SECTIONS.map((s) => ({ label: pt(lang, s), description: pt(lang, `${s}_d`), value: s, emoji: EMOJI[s], default: s === sec })),
        ...api.sections.map((x) => ({ label: lx(x.label, lang), description: lx(x.desc, lang).slice(0, 100), value: x.id, emoji: x.emoji, default: x.id === sec })),
      ]);
    const rows = [row(menu)];
    if (ext) { rows.push(...(await ext.components(lang, cfg, rctx))); return { embeds: [e], components: rows, allowedMentions: { parse: [] } }; }
    const PRIMARY = ButtonStyle.Primary;
    if (sec === 'general') {
      rows.push(row(toggleBtn('vs:tg:enabled', `${pt(lang, 'b_enable')}: ${onoff(lang, cfg.enabled)}`, cfg.enabled), btn('vs:md:tz', pt(lang, 'b_tz'))));
      const a = new ChannelSelectMenuBuilder().setCustomId('vs:ch:announce').setPlaceholder(pt(lang, 'ph_announce')).setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(0).setMaxValues(1);
      if (cfg.announceChannel) a.setDefaultChannels(cfg.announceChannel);
      rows.push(row(a));
      const ig = new ChannelSelectMenuBuilder().setCustomId('vs:ch:ignored').setPlaceholder(pt(lang, 'ph_ignored')).setChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice).setMinValues(0).setMaxValues(25);
      if (cfg.ignoredChannels.length) ig.setDefaultChannels(cfg.ignoredChannels.slice(0, 25));
      rows.push(row(ig));
    } else if (sec === 'xp') {
      rows.push(row(btn('vs:md:xp', pt(lang, 'b_xp'), PRIMARY), toggleBtn('vs:tg:ignoreMuted', `${pt(lang, 'b_muted')}: ${onoff(lang, cfg.ignoreMuted)}`, cfg.ignoreMuted)));
    } else if (sec === 'rewards') {
      rows.push(row(new RoleSelectMenuBuilder().setCustomId('vs:role:add').setPlaceholder(pt(lang, 'ph_role')).setMinValues(1).setMaxValues(1)));
      if (cfg.rewards.length) {
        rows.push(row(new StringSelectMenuBuilder().setCustomId('vs:rw:del').setPlaceholder(pt(lang, 'ph_remove'))
          .addOptions([...cfg.rewards].sort((a, b) => a.level - b.level).slice(0, 25).map((r) => ({ label: `Lv ${r.level}`, description: `role ${r.roleId}`.slice(0, 100), value: String(r.level) })))));
      }
      rows.push(row(btn('vs:md:lc', pt(lang, 'b_lc'))));
    } else if (sec === 'quests') {
      rows.push(row(toggleBtn('vs:tg:quests', `${pt(lang, 'b_quests')}: ${onoff(lang, cfg.quests.enabled)}`, cfg.quests.enabled), btn('vs:md:q1', pt(lang, 'b_q'), PRIMARY), btn('vs:md:q2', pt(lang, 'b_q2'), PRIMARY)));
    } else if (sec === 'drops') {
      rows.push(row(toggleBtn('vs:tg:drops', `${pt(lang, 'b_drops')}: ${onoff(lang, cfg.drops.enabled)}`, cfg.drops.enabled), btn('vs:md:drops', pt(lang, 'b_dropset'), PRIMARY)));
    } else if (sec === 'happy') {
      rows.push(row(btn('vs:md:happy', pt(lang, 'b_hstart'), PRIMARY), btn('vs:ha:stop', pt(lang, 'b_hstop')),
        toggleBtn('vs:tg:sched', `${pt(lang, 'b_sched')}: ${onoff(lang, cfg.happy.schedule.on)}`, cfg.happy.schedule.on), btn('vs:md:sched', pt(lang, 'b_schedset'))));
    } else if (sec === 'board') {
      const c = new ChannelSelectMenuBuilder().setCustomId('vs:ch:board').setPlaceholder(pt(lang, 'ph_board')).setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1);
      if (cfg.board.channelId) c.setDefaultChannels(cfg.board.channelId);
      rows.push(row(c), row(btn('vs:bd:now', pt(lang, 'b_boardnow'), PRIMARY, !cfg.board.channelId), btn('vs:bd:off', pt(lang, 'b_boardoff'), ButtonStyle.Danger, !cfg.board.channelId)));
    } else if (sec === 'goal') {
      rows.push(row(btn('vs:md:goal', pt(lang, 'b_goal'), PRIMARY), btn('vs:goal:off', pt(lang, 'b_goaloff'), ButtonStyle.Danger, !cfg.goal.hours)));
    }
    return { embeds: [e], components: rows, allowedMentions: { parse: [] } };
  }
  api.renderPanel = render;

  api.openPanel = async (i, lang) => {
    if (!canManage(i)) return i.reply({ content: pt(lang, 'perm'), flags: MessageFlags.Ephemeral });
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    return i.editReply(await render(i.guildId, 'general', lang));
  };

  /* ------------------------------ modals ------------------------------ */
  const input = (id, label, value, max = 6) => new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label.slice(0, 45)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(max).setValue(String(value)));
  const modal = (id, title, ...inputs) => new ModalBuilder().setCustomId(id).setTitle(title.slice(0, 45)).addComponents(...inputs);

  const MODALS = {
    tz: { section: 'general', gate: null, build: (l, c) => modal('vs:ms:tz', pt(l, 'm_tz'), input('a', pt(l, 'm_tz_l'), c.tzOffset, 4)) },
    xp: { section: 'xp', gate: null, build: (l, c) => modal('vs:ms:xp', pt(l, 'm_xp'), input('a', pt(l, 'm_xp_a'), c.xpPerMinute, 3), input('b', pt(l, 'm_xp_b'), c.minHumans, 2), input('c', pt(l, 'm_xp_c'), c.streakMinutes, 3)) },
    lc: { section: 'rewards', gate: null, build: (l, c) => modal('vs:ms:lc', pt(l, 'm_lc'), input('a', pt(l, 'm_lc_a'), c.levelCoins, 4)) },
    q1: { section: 'quests', gate: 'voice_extra_quests', build: (l, c) => modal('vs:ms:q1', pt(l, 'm_q'), input('a', pt(l, 'm_q_t'), c.quests.time.target, 4), input('b', pt(l, 'm_q_tc'), c.quests.time.coins, 5), input('c', pt(l, 'm_q_f'), c.quests.friends.target, 3), input('d', pt(l, 'm_q_fc'), c.quests.friends.coins, 5)) },
    q2: { section: 'quests', gate: 'voice_extra_quests', build: (l, c) => modal('vs:ms:q2', pt(l, 'm_q2'), input('a', pt(l, 'm_q_x'), c.quests.explore.target, 3), input('b', pt(l, 'm_q_xc'), c.quests.explore.coins, 5), input('c', pt(l, 'm_q_m'), c.quests.marathon.target, 5), input('d', pt(l, 'm_q_mc'), c.quests.marathon.coins, 5)) },
    drops: { section: 'drops', gate: 'voice_drop_custom', build: (l, c) => modal('vs:ms:drops', pt(l, 'm_drops'), input('a', pt(l, 'm_d_e'), c.drops.everyMin, 3), input('b', pt(l, 'm_d_a'), c.drops.min, 4), input('c', pt(l, 'm_d_b'), c.drops.max, 5), input('d', pt(l, 'm_d_w'), c.drops.winners, 2)) },
    happy: { section: 'happy', gate: null, build: (l) => modal('vs:ms:happy', pt(l, 'm_happy'), input('a', pt(l, 'm_h_m'), 2, 4), input('b', pt(l, 'm_h_t'), 60, 3)) },
    sched: { section: 'happy', gate: 'voice_happy_schedule', build: (l, c) => modal('vs:ms:sched', pt(l, 'm_sched'), input('a', pt(l, 'm_s_h'), c.happy.schedule.hour, 2), input('b', pt(l, 'm_s_t'), c.happy.schedule.minutes, 3), input('c', pt(l, 'm_s_m'), c.happy.schedule.mult, 4)) },
    goal: { section: 'goal', gate: null, build: (l, c) => modal('vs:ms:goal', pt(l, 'm_goal'), input('a', pt(l, 'm_g_h'), c.goal.hours, 4), input('b', pt(l, 'm_g_c'), c.goal.coins, 5)) },
  };

  /** Apply a submitted modal to the config. Returns an error key ('bad') or null. */
  function applyModal(kind, cfg, v, extra = {}) {
    const g = (k) => v[k];
    if (kind === 'tz') { const n = flt(g('a'), -12, 14); if (n == null) return 'bad'; cfg.tzOffset = n; return null; }
    if (kind === 'xp') { const a = int(g('a'), 1, 100), b = int(g('b'), 1, 10), c = int(g('c'), 1, 120); if (a == null || b == null || c == null) return 'bad'; Object.assign(cfg, { xpPerMinute: a, minHumans: b, streakMinutes: c }); return null; }
    if (kind === 'lc') { const a = int(g('a'), 0, 1000); if (a == null) return 'bad'; cfg.levelCoins = a; return null; }
    if (kind === 'q1') { const a = int(g('a'), 1, 1440), b = int(g('b'), 0, 10000), c = int(g('c'), 1, 50), d = int(g('d'), 0, 10000); if ([a, b, c, d].includes(null)) return 'bad'; cfg.quests.time = { target: a, coins: b }; cfg.quests.friends = { target: c, coins: d }; return null; }
    if (kind === 'q2') { const a = int(g('a'), 1, 20), b = int(g('b'), 0, 10000), c = int(g('c'), 1, 10080), d = int(g('d'), 0, 50000); if ([a, b, c, d].includes(null)) return 'bad'; cfg.quests.explore = { target: a, coins: b }; cfg.quests.marathon = { target: c, coins: d }; return null; }
    if (kind === 'drops') { const a = int(g('a'), 10, 240), b = int(g('b'), 1, 5000), c = int(g('c'), 1, 10000), d = int(g('d'), 1, 10); if ([a, b, c, d].includes(null) || c < b) return 'bad'; Object.assign(cfg.drops, { everyMin: a, min: b, max: c, winners: d }); return null; }
    if (kind === 'sched') { const a = int(g('a'), 0, 23), b = int(g('b'), 5, 720), c = flt(g('c'), 1.5, 5); if ([a, b, c].includes(null)) return 'bad'; Object.assign(cfg.happy.schedule, { hour: a, minutes: b, mult: c }); return null; }
    if (kind === 'goal') { const a = int(g('a'), 0, 1000), b = int(g('b'), 1, 5000); if (a == null || b == null) return 'bad'; cfg.goal.hours = a; cfg.goal.coins = b; if (!a) cfg.goal.paidWeek = null; return null; }
    if (kind === 'happy') { const m = flt(g('a'), 1.5, 5), min = int(g('b'), 5, 720); if (m == null || min == null) return 'bad'; cfg.happy.mult = m; cfg.happy.until = api.now() + min * 60000; extra.minutes = min; return null; }
    if (kind.startsWith('rw:')) {
      const lv = int(g('a'), 1, 100); if (lv == null) return 'bad';
      cfg.rewards = cfg.rewards.filter((r) => r.level !== lv && r.roleId !== kind.slice(3)); cfg.rewards.push({ level: lv, roleId: kind.slice(3) }); extra.level = lv; return null;
    }
    return 'bad';
  }
  api.applyModal = applyModal;

  /* ------------------------------ interactions ------------------------------ */
  async function handle(i) {
    const id = i.customId;
    const gid = i.guildId;
    const lang = await api.getLang(gid);
    const eph = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });
    if (!canManage(i)) return eph(pt(lang, 'perm'));
    const [, kind, arg, extra] = id.split(':');
    if (kind === 'open') return void await api.openPanel(i, lang); // 🎙️ Voice Setup button on the /help Voice Arena page

    // ---- sections registered by other modules (clan war, rooms, games, wrapped)
    const mkCtx = (extra = {}) => ({
      i, gid, lang, api, premium, guild: i.guild || client.guilds.cache.get(gid), cfg: () => api.cfg(gid), update: (fn) => api.update(gid, fn),
      values: [...(i.values || [])], role: i.roles?.first?.() || null, allowed: (f) => allowed(gid, f), value: (f) => premium.value(gid, f), lock: (f) => lockMsg(lang, f), ...extra,
    });
    if (kind === 'xx') {
      const [, , secId, action, ...rest] = id.split(':');
      const ext = api.sections.find((x) => x.id === secId); const act = ext?.actions?.[action];
      if (!act) return;
      const arg1 = rest.join(':');
      if (act.modal) { const r = await act.run(mkCtx(), arg1); if (typeof r === 'string') return eph(r); return r ? i.showModal(r) : undefined; }
      await i.deferUpdate();
      const r = await act.run(mkCtx(), arg1);
      if (typeof r === 'string') await i.followUp({ content: r, flags: MessageFlags.Ephemeral });
      return void await i.editReply(await render(gid, secId, lang));
    }
    if (kind === 'xm' && i.isModalSubmit?.()) {
      const [, , secId, mkind, ...rest] = id.split(':');
      const ext = api.sections.find((x) => x.id === secId);
      if (!ext?.submit) return;
      const vals = {}; for (const k of ['a', 'b', 'c', 'd', 'e']) { try { vals[k] = i.fields.getTextInputValue(k); } catch { /* not in this modal */ } }
      await i.deferUpdate();
      const r = await ext.submit(mkCtx(), mkind, rest.join(':'), vals);
      if (typeof r === 'string') await i.followUp({ content: r === 'bad' ? pt(lang, 'bad') : r, flags: MessageFlags.Ephemeral });
      return void await i.editReply(await render(gid, secId, lang));
    }

    // ---- modal submits
    if (i.isModalSubmit?.()) {
      const vals = {}; for (const k of ['a', 'b', 'c', 'd']) { try { vals[k] = i.fields.getTextInputValue(k); } catch { /* field not in this modal */ } }
      const key = kind === 'ms' ? (arg === 'rw' ? `rw:${extra}` : arg) : null;
      const section = key?.startsWith('rw:') ? 'rewards' : MODALS[key]?.section;
      if (!section) return;
      await i.deferUpdate();
      const gate = MODALS[key]?.gate;
      if (gate && !(await premium.has(gid, gate))) return void await i.followUp({ content: lockMsg(lang, gate), flags: MessageFlags.Ephemeral });
      if (key.startsWith('rw:')) {
        const max = await premium.value(gid, 'voice_reward_roles');
        const cur = await api.cfg(gid);
        const lv = int(vals.a, 1, 100);
        const others = cur.rewards.filter((r) => r.level !== lv && r.roleId !== extra).length;
        if (lv != null && others >= max) return void await i.followUp({ content: pt(lang, 'lock_limit', { n: max }), flags: MessageFlags.Ephemeral });
      }
      let err = null; const info = {};
      await api.update(gid, (c) => { err = applyModal(key, c, vals, info); });
      if (err) return void await i.followUp({ content: pt(lang, 'bad'), flags: MessageFlags.Ephemeral });
      if (key === 'happy') {
        const c = await api.cfg(gid);
        await api.announce(i.guild, c, { msg: { content: t(lang, 'happy_on', { m: c.happy.mult, min: info.minutes }) } });
      }
      return void await i.editReply(await render(gid, section, lang));
    }

    // ---- section switch
    if (kind === 'sec') { await i.deferUpdate(); return void await i.editReply(await render(gid, [...SECTIONS, ...api.sections.map((x) => x.id)].includes(i.values[0]) ? i.values[0] : 'general', lang)); }

    // ---- open a modal (must answer within 3 s, so no deferring and no slow work before showModal)
    if (kind === 'md') {
      const m = MODALS[arg]; if (!m) return;
      if (m.gate && !(await allowed(gid, m.gate))) return eph(lockMsg(lang, m.gate));
      return i.showModal(m.build(lang, await api.cfg(gid)));
    }
    if (kind === 'role' && arg === 'add') {
      const role = i.roles?.first?.() || i.guild?.roles?.cache?.get(i.values?.[0]);
      const me = i.guild?.members?.me;
      if (!role || role.id === gid || role.managed || (me && role.comparePositionTo?.(me.roles.highest) >= 0)) return eph(pt(lang, 'role_bad'));
      const max = await race(premium.value(gid, 'voice_reward_roles'), 1500, 3);
      const cur = await api.cfg(gid);
      if (cur.rewards.filter((r) => r.roleId !== role.id).length >= max) return eph(pt(lang, 'lock_limit', { n: max }));
      return i.showModal(modal(`vs:ms:rw:${role.id}`, pt(lang, 'm_level'), input('a', pt(lang, 'm_level_a'), (cur.rewards.length ? Math.max(...cur.rewards.map((r) => r.level)) : 0) + 5, 3)));
    }

    // ---- everything else: defer first, change the config, re-render
    await i.deferUpdate();
    let section = 'general';
    if (kind === 'tg') {
      if (arg === 'sched' && !(await premium.has(gid, 'voice_happy_schedule'))) return void await i.followUp({ content: lockMsg(lang, 'voice_happy_schedule'), flags: MessageFlags.Ephemeral });
      await api.update(gid, (c) => {
        if (arg === 'enabled') c.enabled = !c.enabled;
        else if (arg === 'ignoreMuted') c.ignoreMuted = !c.ignoreMuted;
        else if (arg === 'quests') c.quests.enabled = !c.quests.enabled;
        else if (arg === 'drops') c.drops.enabled = !c.drops.enabled;
        else if (arg === 'sched') c.happy.schedule.on = !c.happy.schedule.on;
      });
      section = { enabled: 'general', ignoreMuted: 'xp', quests: 'quests', drops: 'drops', sched: 'happy' }[arg] || 'general';
    } else if (kind === 'ch') {
      const ids = [...(i.values || [])];
      await api.update(gid, (c) => {
        if (arg === 'announce') c.announceChannel = ids[0] || null;
        else if (arg === 'ignored') c.ignoredChannels = ids;
        else if (arg === 'board') { c.board.channelId = ids[0] || null; c.board.messageId = null; }
      });
      section = arg === 'board' ? 'board' : 'general';
      if (arg === 'board' && ids[0]) await api.updateBoard(i.guild).catch(() => {});
    } else if (kind === 'rw' && arg === 'del') {
      const lv = Number(i.values?.[0]);
      await api.update(gid, (c) => { c.rewards = c.rewards.filter((r) => r.level !== lv); });
      section = 'rewards';
    } else if (kind === 'ha' && arg === 'stop') {
      await api.update(gid, (c) => { c.happy.until = 0; c.happy.mult = 1; });
      section = 'happy';
    } else if (kind === 'bd') {
      section = 'board';
      if (arg === 'off') {
        const c0 = await api.cfg(gid);
        if (c0.board.channelId && c0.board.messageId) { try { const ch = i.guild.channels.cache.get(c0.board.channelId); await (await ch.messages.fetch(c0.board.messageId)).delete(); } catch { /* already gone */ } }
        await api.update(gid, (c) => { c.board = { channelId: null, messageId: null }; });
      } else if (arg === 'now') await api.updateBoard(i.guild).catch(() => {});
    } else if (kind === 'goal' && arg === 'off') {
      await api.update(gid, (c) => { c.goal.hours = 0; });
      section = 'goal';
    } else return;
    return void await i.editReply(await render(gid, section, lang));
  }

  client.on('interactionCreate', async (i) => {
    if (!i.customId?.startsWith?.('vs:')) return;
    try { await handle(i); } catch (e) {
      console.error('[voice-panel]', e?.message || e);
      try { if (!i.replied && !i.deferred) await i.reply({ content: '❌ Error', flags: MessageFlags.Ephemeral }); } catch { /* ignore */ }
    }
  });
  api.panelHandle = handle;
}
