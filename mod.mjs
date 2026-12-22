// Moderation for every server: /ban /kick /mute /warn and /mod (panel, unban, unmute, history, case, unwarn, slowmode,
// lock, unlock, nick, role, config), plus two right-click menus ("Moderate" on a person, "Delete & warn" on a message).
//   * every action is a numbered case (kept in the database), optionally sent to a mod-log channel and to the person by DM
//   * results are a clean banner card with Undo / History buttons, so a moderator can fix a mistake in one tap
//   * warnings add up: at N warnings the person is muted (and optionally banned), set with /mod config
// Installed by app.ts through globalThis.__loadMod (see install()).
import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, ContainerBuilder, ContextMenuCommandBuilder,
  ApplicationCommandType, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits as P,
  SeparatorBuilder, SeparatorSpacingSize, SlashCommandBuilder, StringSelectMenuBuilder, TextDisplayBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';
import { card, payload } from './v2.mjs';
import {
  ACTIONS, MAX_TIMEOUT_S, canAct, clipReason, escalate, fmtDuration, memoryStore, parseDuration, pgStore,
} from './mod-core.mjs';

const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));

/* ------------------------------------------------------------------ text */
const TEXT = {
  en: {
    no_perm: '❌ You need the **{perm}** permission for this.',
    bot_perm: '❌ I am missing a permission for this: **{perm}**. Give my role the permission and try again.',
    self: '❌ You cannot do this to yourself.', bot_self: '❌ Nice try, but not me.', owner: '❌ The server owner cannot be moderated.',
    hierarchy: '❌ That person\'s highest role is not below yours.', bot_hierarchy: '❌ That person\'s highest role is not below mine. Move my role higher in Server Settings → Roles.',
    admin: '❌ Administrators cannot be muted (Discord does not allow it).', not_member: '❌ That person is not in this server.',
    not_banned: '❌ That person is not banned.', not_muted: '❌ That person is not muted.', no_case: '❌ No such case.',
    bad_duration: '❌ I could not read that duration. Try `10m`, `2h`, `1d` or `1w`. The most is 28 days.',
    failed: '❌ Discord refused: {err}', bad_channel: '❌ That channel type is not supported.', bad_role: '❌ I cannot give or take that role (it is managed, @everyone, or not below my highest role).',
    role_hier: '❌ That role is not below your highest role.',
    guild_only: '❌ This only works in a server.',
    w_banned: 'BANNED', w_kicked: 'KICKED', w_muted: 'MUTED', w_warned: 'WARNED', w_unbanned: 'UNBANNED', w_unmuted: 'UNMUTED', w_unwarned: 'WARNING REMOVED',
    case: 'CASE #{n}', reason: 'REASON', by: 'BY', no_reason: 'No reason given', perm_label: 'permanent',
    auto_mute: '⚡ Auto: **{who}** reached {n} warnings and is muted for **{dur}**.', auto_ban: '⚡ Auto: **{who}** reached {n} warnings and was banned.',
    auto_fail: '⚠️ The automatic punishment could not be applied: {err}',
    dm_banned: 'You were banned from **{guild}**.', dm_kicked: 'You were kicked from **{guild}**.', dm_muted: 'You were muted in **{guild}** for {dur}.',
    dm_warned: 'You received a warning in **{guild}**.', dm_reason: 'Reason: {reason}',
    undo_ban: 'Unban', undo_mute: 'Unmute', undo_warn: 'Remove warning', history: 'History',
    undone: '✅ Done: {what} (case #{n}).', hist_title: 'Case history', hist_none: 'No cases yet. A clean record.',
    hist_head: '**{user}** • active warnings: **{w}**',
    panel_title: 'Moderation panel', created: 'Account created', joined: 'Joined', roles: 'Top roles', status: 'Status',
    st_muted: '🔇 Muted until {t}', st_banned: '🔨 Banned', st_ok: '🟢 In the server', st_out: '⚪ Not in the server', warns: 'Warnings', last: 'Recent cases',
    b_warn: 'Warn', b_mute: 'Mute', b_kick: 'Kick', b_ban: 'Ban', b_unmute: 'Unmute', b_unban: 'Unban', m_for: 'Mute for…',
    d_5m: '5 minutes', d_10m: '10 minutes', d_1h: '1 hour', d_6h: '6 hours', d_1d: '1 day', d_7d: '7 days', d_28d: '28 days',
    modal_warn: 'Warn', modal_kick: 'Kick', modal_ban: 'Ban', modal_dw: 'Delete & warn', f_reason: 'Reason', f_duration: 'Ban length (empty = permanent)', f_ph_dur: 'e.g. 3d',
    dw_default: 'Rule violation', dw_gone: '❌ That message no longer exists.', dw_self: '❌ Pick a message from someone else.',
    case_title: 'Case #{n}', case_user: 'Person', case_mod: 'Moderator', case_when: 'When', case_dur: 'Length', case_status: 'Status', st_active: 'active', st_removed: 'removed',
    unwarn_need: '❌ Give a case number or a person.', unwarn_none: 'Nothing to remove.', unwarn_all: '✅ Removed {n} warning(s) from {user}.',
    slow_set: '🐢 Slowmode in {channel}: **{dur}**.', slow_off: '🐢 Slowmode is off in {channel}.',
    locked: '🔒 {channel} is locked by {mod}.', unlocked: '🔓 {channel} is unlocked by {mod}.',
    nick_set: '✏️ Nickname of {user} is now **{nick}**.', nick_reset: '✏️ Nickname of {user} was reset.',
    role_added: '➕ {role} given to {user}.', role_removed: '➖ {role} taken from {user}.',
    cfg_title: 'Moderation settings', cfg_log: 'Mod-log channel', cfg_dm: 'Message people by DM', cfg_mute: 'Mute at warnings', cfg_mute_len: 'Warning mute length',
    cfg_ban: 'Ban at warnings', none: 'none', off: 'off', on: 'on', min: 'min', cfg_saved: 'Saved.',
    log_title: '{emoji} {word} • case #{n}', log_user: 'Person', log_mod: 'Moderator', log_reason: 'Reason', log_len: 'Length',
  },
  tr: {
    no_perm: '❌ Bunun için **{perm}** yetkisine ihtiyacın var.',
    bot_perm: '❌ Bunun için botun şu yetkisi eksik: **{perm}**. Rolüme yetkiyi verip tekrar dene.',
    self: '❌ Bunu kendine yapamazsın.', bot_self: '❌ Güzel deneme ama ben olamaz.', owner: '❌ Sunucu sahibine işlem yapılamaz.',
    hierarchy: '❌ O kişinin en yüksek rolü seninkinden aşağıda değil.', bot_hierarchy: '❌ O kişinin en yüksek rolü benimkinden aşağıda değil. Sunucu Ayarları → Roller\'den rolümü yukarı taşı.',
    admin: '❌ Yöneticiler susturulamaz (Discord izin vermiyor).', not_member: '❌ Bu kişi sunucuda değil.',
    not_banned: '❌ Bu kişi yasaklı değil.', not_muted: '❌ Bu kişi susturulmuş değil.', no_case: '❌ Böyle bir kayıt yok.',
    bad_duration: '❌ Süreyi anlayamadım. `10m`, `2h`, `1d` ya da `1w` dene. En fazla 28 gün.',
    failed: '❌ Discord reddetti: {err}', bad_channel: '❌ Bu kanal türü desteklenmiyor.', bad_role: '❌ Bu rolü veremem ya da alamam (yönetilen rol, @everyone ya da en yüksek rolümün altında değil).',
    role_hier: '❌ Bu rol senin en yüksek rolünün altında değil.',
    guild_only: '❌ Bu sadece sunucuda çalışır.',
    w_banned: 'YASAKLANDI', w_kicked: 'ATILDI', w_muted: 'SUSTURULDU', w_warned: 'UYARILDI', w_unbanned: 'YASAK KALKTI', w_unmuted: 'SUSTURMA KALKTI', w_unwarned: 'UYARI SİLİNDİ',
    case: 'KAYIT #{n}', reason: 'SEBEP', by: 'YETKİLİ', no_reason: 'Sebep yazılmadı', perm_label: 'süresiz',
    auto_mute: '⚡ Otomatik: **{who}** {n} uyarıya ulaştı ve **{dur}** susturuldu.', auto_ban: '⚡ Otomatik: **{who}** {n} uyarıya ulaştı ve yasaklandı.',
    auto_fail: '⚠️ Otomatik ceza uygulanamadı: {err}',
    dm_banned: '**{guild}** sunucusundan yasaklandın.', dm_kicked: '**{guild}** sunucusundan atıldın.', dm_muted: '**{guild}** sunucusunda {dur} susturuldun.',
    dm_warned: '**{guild}** sunucusunda uyarı aldın.', dm_reason: 'Sebep: {reason}',
    undo_ban: 'Yasağı kaldır', undo_mute: 'Susturmayı kaldır', undo_warn: 'Uyarıyı sil', history: 'Geçmiş',
    undone: '✅ Tamam: {what} (kayıt #{n}).', hist_title: 'Ceza geçmişi', hist_none: 'Henüz kayıt yok. Temiz sicil.',
    hist_head: '**{user}** • aktif uyarı: **{w}**',
    panel_title: 'Moderasyon paneli', created: 'Hesap açılışı', joined: 'Katılım', roles: 'Üst roller', status: 'Durum',
    st_muted: '🔇 {t} tarihine kadar susturuldu', st_banned: '🔨 Yasaklı', st_ok: '🟢 Sunucuda', st_out: '⚪ Sunucuda değil', warns: 'Uyarılar', last: 'Son kayıtlar',
    b_warn: 'Uyar', b_mute: 'Sustur', b_kick: 'At', b_ban: 'Yasakla', b_unmute: 'Susturmayı kaldır', b_unban: 'Yasağı kaldır', m_for: 'Şu kadar sustur…',
    d_5m: '5 dakika', d_10m: '10 dakika', d_1h: '1 saat', d_6h: '6 saat', d_1d: '1 gün', d_7d: '7 gün', d_28d: '28 gün',
    modal_warn: 'Uyar', modal_kick: 'At', modal_ban: 'Yasakla', modal_dw: 'Sil ve uyar', f_reason: 'Sebep', f_duration: 'Yasak süresi (boş = süresiz)', f_ph_dur: 'örn. 3d',
    dw_default: 'Kural ihlali', dw_gone: '❌ Bu mesaj artık yok.', dw_self: '❌ Başka birinin mesajını seç.',
    case_title: 'Kayıt #{n}', case_user: 'Kişi', case_mod: 'Yetkili', case_when: 'Zaman', case_dur: 'Süre', case_status: 'Durum', st_active: 'aktif', st_removed: 'silindi',
    unwarn_need: '❌ Bir kayıt numarası ya da kişi ver.', unwarn_none: 'Silinecek bir şey yok.', unwarn_all: '✅ {user} kişisinin {n} uyarısı silindi.',
    slow_set: '🐢 {channel} yavaş modu: **{dur}**.', slow_off: '🐢 {channel} kanalında yavaş mod kapalı.',
    locked: '🔒 {channel}, {mod} tarafından kilitlendi.', unlocked: '🔓 {channel} kilidi {mod} tarafından açıldı.',
    nick_set: '✏️ {user} kişisinin takma adı artık **{nick}**.', nick_reset: '✏️ {user} kişisinin takma adı sıfırlandı.',
    role_added: '➕ {role} rolü {user} kişisine verildi.', role_removed: '➖ {role} rolü {user} kişisinden alındı.',
    cfg_title: 'Moderasyon ayarları', cfg_log: 'Mod-log kanalı', cfg_dm: 'Kişiye DM at', cfg_mute: 'Susturma uyarı sayısı', cfg_mute_len: 'Uyarı susturma süresi',
    cfg_ban: 'Yasak uyarı sayısı', none: 'yok', off: 'kapalı', on: 'açık', min: 'dk', cfg_saved: 'Kaydedildi.',
    log_title: '{emoji} {word} • kayıt #{n}', log_user: 'Kişi', log_mod: 'Yetkili', log_reason: 'Sebep', log_len: 'Süre',
  },
};
export const t = (lang, key, vars) => fill((TEXT[lang] || TEXT.en)[key] ?? TEXT.en[key] ?? key, vars);
const PERM_NAME = {
  en: { ban: 'Ban Members', kick: 'Kick Members', mod: 'Timeout Members', channels: 'Manage Channels', nick: 'Manage Nicknames', roles: 'Manage Roles', guild: 'Manage Server', msgs: 'Manage Messages' },
  tr: { ban: 'Üyeleri Yasakla', kick: 'Üyeleri At', mod: 'Üyelere Zaman Aşımı Uygula', channels: 'Kanalları Yönet', nick: 'Takma Adları Yönet', roles: 'Rolleri Yönet', guild: 'Sunucuyu Yönet', msgs: 'Mesajları Yönet' },
};
const PERM_BIT = { ban: P.BanMembers, kick: P.KickMembers, mod: P.ModerateMembers, channels: P.ManageChannels, nick: P.ManageNicknames, roles: P.ManageRoles, guild: P.ManageGuild, msgs: P.ManageMessages };
const WORD = { warn: 'w_warned', mute: 'w_muted', unmute: 'w_unmuted', kick: 'w_kicked', ban: 'w_banned', unban: 'w_unbanned', unwarn: 'w_unwarned' };
const DM_KEY = { warn: 'dm_warned', mute: 'dm_muted', kick: 'dm_kicked', ban: 'dm_banned' };
const NEEDS = { warn: 'mod', mute: 'mod', unmute: 'mod', unwarn: 'mod', kick: 'kick', ban: 'ban', unban: 'ban' };
const BOT_NEEDS = { mute: 'mod', unmute: 'mod', kick: 'kick', ban: 'ban', unban: 'ban' }; // what the BOT must be allowed to do
export const MENU_NAMES = ['Moderate', 'Delete & warn'];
const DURATIONS = [['5m', 'd_5m'], ['10m', 'd_10m'], ['1h', 'd_1h'], ['6h', 'd_6h'], ['1d', 'd_1d'], ['7d', 'd_7d'], ['28d', 'd_28d']];
const ephemeral = (content, extra = {}) => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] }, ...extra });
const ts = (d) => Math.floor(new Date(d).getTime() / 1000);
const esc = (s) => String(s ?? '').replace(/[`*_~|>\\]/g, '');
const td = (s) => new TextDisplayBuilder().setContent(String(s).slice(0, 1900));
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

/* ------------------------------------------------------------------ install */
export async function install(G, opts = {}) {
  const { client } = G;
  const env = opts.env || process.env;
  const owners = () => (env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  let store = opts.store;
  if (!store) {
    store = G.sql ? pgStore(G.sql) : memoryStore();
    try { await store.init(); } catch (e) { console.error('[mod] database unavailable, cases are kept in memory only:', e?.message || e); store = memoryStore(); }
  }
  // AI Server Setup: point the mod log at a channel it just built.
  (globalThis.__setupHooks ||= {}).modlog = {
    async apply({ guild, params, ref }) {
      const ch = ref.channel(params.channel);
      if (!ch) return { ok: false, detail: 'no channel' };
      await store.setCfg(guild.id, { log_channel: ch.id });
      return { ok: true, detail: `<#${ch.id}>` };
    },
  };
  // Website dashboard (dashboard-modules.mjs): the same settings as /mod config.
  (globalThis.__dashHooks ||= {}).mod = { cfg: (gid) => store.cfg(gid), setCfg: (gid, patch) => store.setCfg(gid, patch) };
  const getLang = async (gid) => { try { return (await G.get(gid, 'language')) === 'tr' ? 'tr' : 'en'; } catch { return 'en'; } };
  const drawCard = opts.draw || (async (d) => (await import('./mod-card.mjs')).drawModCard(d));
  const getAvatar = opts.avatar || (async (user) => {
    const url = user.displayAvatarURL?.({ extension: 'png', size: 128 });
    if (!url) return null;
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 2500);
    try { const r = await fetch(url, { signal: ctl.signal }); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; } catch { return null; } finally { clearTimeout(timer); }
  });

  /* ---- permission helpers */
  const hasPerm = (i, key) => !!(i.memberPermissions?.has(PERM_BIT[key]) || i.memberPermissions?.has(P.Administrator));
  const needPerm = (i, lang, key) => (hasPerm(i, key) ? null : ephemeral(t(lang, 'no_perm', { perm: PERM_NAME[lang][key] })));
  const botHas = (guild, key) => !!guild.members?.me?.permissions?.has(PERM_BIT[key]);
  const pos = (m) => m?.roles?.highest?.position ?? -1;
  const whyText = (lang, why, extra = {}) => ephemeral(t(lang, why, extra));

  /* ---- the one function every action goes through */
  async function perform({ guild, modMember, target, member = null, action, reason = null, seconds = null, deleteSeconds = 0, lang = 'en', caseNo = null, auto = false }) {
    const gid = guild.id;
    const cfg = await store.cfg(gid);
    const me = guild.members?.me;
    const need = BOT_NEEDS[action];
    if (need && !botHas(guild, need)) return { ok: false, why: 'bot_perm', perm: PERM_NAME[lang][need] };
    if (action !== 'unban' && action !== 'unwarn') {
      const chk = canAct({
        ownerId: guild.ownerId, actor: { id: modMember.id, pos: pos(modMember) }, target: { id: target.id, pos: member ? pos(member) : -1 },
        bot: { id: me?.id ?? client.user?.id, pos: action === 'warn' ? Infinity : pos(me) },
      });
      if (!chk.ok && !(auto && (chk.why === 'self' || chk.why === 'hierarchy'))) return { ok: false, why: chk.why };
    }
    if (['mute', 'unmute', 'kick'].includes(action) && !member) return { ok: false, why: 'not_member' };
    if (action === 'mute' && member.permissions?.has?.(P.Administrator)) return { ok: false, why: 'admin' };
    reason = clipReason(reason);
    const audit = `[${modMember.user?.username || modMember.id}] ${reason || '-'}`.slice(0, 480);
    const guildName = esc(guild.name);
    let dmSent = false;
    const dm = async () => {
      if (!cfg.dm_users || !DM_KEY[action] || target.bot) return;
      const lines = [t(lang, DM_KEY[action], { guild: guildName, dur: fmtDuration(seconds || 0, lang) })];
      if (reason) lines.push(t(lang, 'dm_reason', { reason }));
      try { await target.send({ content: lines.join('\n'), allowedMentions: { parse: [] } }); dmSent = true; } catch { /* DMs closed */ }
    };
    try {
      if (action === 'ban' || action === 'kick') await dm();
      if (action === 'ban') {
        await guild.members.ban(target.id, { reason: audit, deleteMessageSeconds: Math.min(604800, Math.max(0, deleteSeconds | 0)) });
        if (seconds) await store.addTask(gid, target.id, Date.now() + seconds * 1000); else await store.dropTasks(gid, target.id);
      } else if (action === 'kick') await member.kick(audit);
      else if (action === 'mute') {
        seconds = Math.min(MAX_TIMEOUT_S, Math.max(10, seconds | 0));
        await member.timeout(seconds * 1000, audit);
      } else if (action === 'unmute') await member.timeout(null, audit);
      else if (action === 'unban') {
        try { await guild.bans.remove(target.id, audit); } catch (e) { if (e?.code === 10026) return { ok: false, why: 'not_banned' }; throw e; }
        await store.dropTasks(gid, target.id);
      }
    } catch (e) {
      if (e?.code === 50013) return { ok: false, why: 'bot_perm', perm: PERM_NAME[lang][need || 'mod'] };
      if (e?.code === 10007) return { ok: false, why: 'not_member' };
      return { ok: false, why: 'failed', err: String(e?.message || e).slice(0, 180) };
    }
    if (action === 'warn') await dm(); else if (action === 'mute') await dm();
    const c = await store.addCase(gid, { userId: target.id, modId: modMember.id, action, reason, durationS: seconds || null });
    const out = { ok: true, c, dmSent, extra: [] };
    postLog({ guild, cfg, c, target, modId: modMember.id, lang }).catch(() => {});
    if (action === 'warn' && !auto) {
      const n = await store.countWarns(gid, target.id);
      const esc_ = escalate(n, cfg);
      if (esc_) {
        const who = esc(target.username || target.id);
        const sub = await perform({ guild, modMember: me || modMember, target, member, action: esc_.action, reason: `Auto: ${n} warnings`, seconds: esc_.seconds, lang, auto: true });
        if (sub.ok) { out.auto = sub.c; out.extra.push(t(lang, esc_.action === 'ban' ? 'auto_ban' : 'auto_mute', { who, n, dur: fmtDuration(esc_.seconds || 0, lang) })); }
        else out.extra.push(t(lang, 'auto_fail', { err: sub.err || sub.why }));
      }
    }
    return out;
  }

  async function postLog({ guild, cfg, c, target, modId, lang }) {
    if (!cfg.log_channel) return;
    const ch = guild.channels?.cache?.get(cfg.log_channel);
    if (!ch?.isTextBased?.() || !ch.send) return;
    const a = ACTIONS[c.action] || { emoji: '•' };
    const lines = [`**${esc(target.username || target.id)}** (<@${target.id}>, \`${target.id}\`)`, `${t(lang, 'log_mod')}: <@${modId}>`];
    if (c.duration_s) lines.push(`${t(lang, 'log_len')}: **${fmtDuration(c.duration_s, lang)}**`);
    lines.push(`${t(lang, 'log_reason')}: ${c.reason ? esc(c.reason) : `*${t(lang, 'no_reason')}*`}`);
    await ch.send(card({ title: t(lang, 'log_title', { emoji: a.emoji, word: t(lang, WORD[c.action]), n: c.case_no }), text: lines.join('\n'), thumb: target.displayAvatarURL?.({ size: 128 }) }));
  }

  /* ---- result banner */
  async function resultPayload({ lang, r, target, modUser, action }) {
    const c = r.c;
    const a = ACTIONS[action] || ACTIONS.warn;
    let png = null;
    try {
      let timer;
      try {
        const avatar = await getAvatar(target).catch(() => null);
        png = await Promise.race([drawCard({
          action, color: a.color, label: t(lang, WORD[action]), userName: target.globalName || target.username || target.id, avatar,
          caseLabel: t(lang, 'case', { n: c.case_no }), chip: c.duration_s ? fmtDuration(c.duration_s, lang) : (action === 'ban' ? t(lang, 'perm_label') : ''),
          reasonLabel: t(lang, 'reason'), reason: c.reason || t(lang, 'no_reason'), byLabel: t(lang, 'by'), byName: modUser.globalName || modUser.username,
        }), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), 6000); timer.unref?.(); })]);
      } finally { clearTimeout(timer); }
    } catch (e) { console.error('[mod] card failed:', e?.message || e); png = null; }
    const box = new ContainerBuilder();
    if (png) box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://mod.png')));
    else box.addTextDisplayComponents(td(`## ${a.emoji} ${t(lang, WORD[action])} • ${t(lang, 'case', { n: c.case_no })}\n<@${target.id}>\n${t(lang, 'reason')}: ${c.reason ? esc(c.reason) : t(lang, 'no_reason')}`));
    const notes = [...(r.extra || [])];
    if (notes.length) box.addSeparatorComponents(sep()).addTextDisplayComponents(td(notes.join('\n')));
    const btns = [];
    const undoLabel = { ban: 'undo_ban', mute: 'undo_mute', warn: 'undo_warn' }[action];
    if (undoLabel) btns.push(new ButtonBuilder().setCustomId(`mod:undo:${c.case_no}`).setStyle(ButtonStyle.Secondary).setLabel(t(lang, undoLabel)).setEmoji('↩️'));
    btns.push(new ButtonBuilder().setCustomId(`mod:hist:${target.id}`).setStyle(ButtonStyle.Secondary).setLabel(t(lang, 'history')).setEmoji(globalThis.__pack?.obj?.('fev_rules') || '📜'));
    box.addSeparatorComponents(sep()).addActionRowComponents(new ActionRowBuilder().addComponents(...btns));
    const out = payload(box, false);
    if (png) out.files = [new AttachmentBuilder(png, { name: 'mod.png' })];
    return out;
  }

    /** An error line only the moderator sees (also when the reply was already deferred publicly). */
  async function err(i, content) {
    if (i.deferred && !i.replied) { try { await i.deleteReply(); } catch { /* ignore */ } return i.followUp(ephemeral(content)); }
    return i.reply(ephemeral(content));
  }

  /** Does the work and answers the interaction (a banner on success, a private line on failure). */
  async function run(i, lang, o) {
    const r = await perform({ guild: i.guild, modMember: i.member, lang, ...o });
    if (!r.ok) return err(i, t(lang, r.why, { perm: r.perm, err: r.err }));
    const body = await resultPayload({ lang, r, target: o.target, modUser: i.user, action: o.action });
    return i.deferred && !i.replied ? i.editReply(body) : i.reply(body);
  }

  const memberOf = async (guild, id) => guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null));
  const requireGuild = (i, lang) => (i.inGuild?.() && i.guild ? null : ephemeral(t(lang, 'guild_only')));

  /* ---- shared pieces: history, panel */
  const ACT_EMOJI = (a) => (ACTIONS[a] || {}).emoji || '•';
  const caseLine = (lang, c, withUser = false) => {
    const bits = [`**#${c.case_no}** ${ACT_EMOJI(c.action)} ${t(lang, WORD[c.action]).toLowerCase()}`];
    if (c.duration_s) bits.push(fmtDuration(c.duration_s, lang));
    if (c.action === 'warn' && c.active === false) bits.push(`~~${t(lang, 'st_removed')}~~`);
    bits.push(`<t:${ts(c.at)}:R>`, `<@${c.mod_id}>`);
    if (withUser) bits.push(`<@${c.user_id}>`);
    return `${bits.join(' • ')}${c.reason ? `\n> ${esc(c.reason).slice(0, 160)}` : ''}`;
  };
  async function historyPayload(lang, guild, user) {
    const [cases, warns] = await Promise.all([store.listCases(guild.id, { userId: user.id, limit: 12 }), store.countWarns(guild.id, user.id)]);
    const text = cases.length ? `${t(lang, 'hist_head', { user: esc(user.globalName || user.username || user.id), w: warns })}\n\n${cases.map((c) => caseLine(lang, c)).join('\n')}` : t(lang, 'hist_none');
    return card({ title: `📜 ${t(lang, 'hist_title')}`, text, thumb: user.displayAvatarURL?.({ size: 128 }), ephemeral: true });
  }
  async function panelPayload(i, lang, user, member) {
    const guild = i.guild;
    const [cases, warns] = await Promise.all([store.listCases(guild.id, { userId: user.id, limit: 3 }), store.countWarns(guild.id, user.id)]);
    let banned = false;
    if (!member && guild.bans?.fetch) banned = !!(await guild.bans.fetch({ user: user.id, force: true }).catch(() => null));
    const until = member?.communicationDisabledUntilTimestamp;
    const muted = !!(until && until > Date.now());
    const status = muted ? t(lang, 'st_muted', { t: `<t:${Math.floor(until / 1000)}:R>` }) : banned ? t(lang, 'st_banned') : member ? t(lang, 'st_ok') : t(lang, 'st_out');
    const lines = [
      `<@${user.id}> • \`${user.id}\``, `${t(lang, 'status')}: ${status}`,
      `${t(lang, 'created')}: <t:${ts(user.createdTimestamp ?? user.createdAt)}:R>`,
    ];
    if (member?.joinedTimestamp) lines.push(`${t(lang, 'joined')}: <t:${Math.floor(member.joinedTimestamp / 1000)}:R>`);
    const roles = member ? [...member.roles.cache.values()].filter((r) => r.id !== guild.id).sort((a, b) => b.position - a.position).slice(0, 4).map((r) => `<@&${r.id}>`) : [];
    if (roles.length) lines.push(`${t(lang, 'roles')}: ${roles.join(' ')}`);
    lines.push(`${t(lang, 'warns')}: **${warns}**`);
    const fields = cases.length ? [{ name: t(lang, 'last'), value: cases.map((c) => caseLine(lang, c)).join('\n') }] : [];
    const rows = [];
    const b1 = [];
    const B = (id, label, style, emoji) => new ButtonBuilder().setCustomId(id).setStyle(style).setLabel(label).setEmoji(emoji);
    const E = (key, fallback) => globalThis.__pack?.obj?.(key) || fallback;
    if (hasPerm(i, 'mod') && member) b1.push(B(`mod:p:warn:${user.id}`, t(lang, 'b_warn'), ButtonStyle.Secondary, E('fev_report', '⚠️')));
    if (hasPerm(i, 'kick') && member) b1.push(B(`mod:p:kick:${user.id}`, t(lang, 'b_kick'), ButtonStyle.Secondary, '👢'));
    if (hasPerm(i, 'ban')) b1.push(B(`mod:p:ban:${user.id}`, t(lang, 'b_ban'), ButtonStyle.Danger, '🔨'));
    if (muted && hasPerm(i, 'mod')) b1.push(B(`mod:p:unmute:${user.id}`, t(lang, 'b_unmute'), ButtonStyle.Success, '🔊'));
    if (banned && hasPerm(i, 'ban')) b1.push(B(`mod:p:unban:${user.id}`, t(lang, 'b_unban'), ButtonStyle.Success, '🕊️'));
    b1.push(B(`mod:hist:${user.id}`, t(lang, 'history'), ButtonStyle.Secondary, E('fev_rules', '📜')));
    rows.push(new ActionRowBuilder().addComponents(...b1.slice(0, 5)));
    if (hasPerm(i, 'mod') && member && !muted) {
      rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`mod:ms:${user.id}`).setPlaceholder(t(lang, 'm_for'))
        .addOptions(DURATIONS.map(([v, k]) => ({ label: t(lang, k), value: String(parseDuration(v)) })))));
    }
    return card({ title: `🛡️ ${t(lang, 'panel_title')}`, text: lines.join('\n'), thumb: (member || user).displayAvatarURL?.({ size: 256 }), fields, rows, ephemeral: true });
  }

  const reasonModal = (lang, id, title, { duration = false, value = '' } = {}) => {
    const m = new ModalBuilder().setCustomId(id).setTitle(title);
    m.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('reason').setLabel(t(lang, 'f_reason')).setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(400).setValue(value)));
    if (duration) m.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('duration').setLabel(t(lang, 'f_duration')).setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(12).setPlaceholder(t(lang, 'f_ph_dur'))));
    return m;
  };

  /* ---- slash commands */
  const reasonOpt = (o) => o.setName('reason').setDescription('Why (saved in the case and sent to the person)').setMaxLength(400);
  const durOpt = (o, desc) => o.setName('duration').setDescription(desc).setAutocomplete(true).setMaxLength(12);

  G.def({
    data: new SlashCommandBuilder().setName('ban').setDescription('Ban someone (optionally for a limited time)').setDefaultMemberPermissions(P.BanMembers).setContexts(0)
      .addUserOption((o) => o.setName('user').setDescription('Who to ban (they can be outside the server)').setRequired(true))
      .addStringOption(reasonOpt)
      .addStringOption((o) => durOpt(o, 'How long (e.g. 3d). Empty = permanent'))
      .addStringOption((o) => o.setName('delete_messages').setDescription('Delete their recent messages').addChoices({ name: 'Keep their messages', value: '0' }, { name: 'Last hour', value: '3600' }, { name: 'Last 24 hours', value: '86400' }, { name: 'Last 7 days', value: '604800' })),
    slashOnly: true, usage: '<user> [reason]',
    async execute(i) {
      const lang = await getLang(i.guildId);
      const g = requireGuild(i, lang) || needPerm(i, lang, 'ban'); if (g) return i.reply(g);
      const user = i.options.getUser('user', true);
      const dur = (i.options.getString('duration') || '').trim();
      const seconds = dur ? parseDuration(dur) : null;
      if (dur && !seconds) return i.reply(whyText(lang, 'bad_duration'));
      await i.deferReply();
      return run(i, lang, { target: user, member: await memberOf(i.guild, user.id), action: 'ban', reason: i.options.getString('reason'), seconds, deleteSeconds: Number(i.options.getString('delete_messages') || 0) });
    },
  });
  G.def({
    data: new SlashCommandBuilder().setName('kick').setDescription('Kick someone from the server').setDefaultMemberPermissions(P.KickMembers).setContexts(0)
      .addUserOption((o) => o.setName('user').setDescription('Who to kick').setRequired(true)).addStringOption(reasonOpt),
    slashOnly: true, usage: '<user> [reason]',
    async execute(i) {
      const lang = await getLang(i.guildId);
      const g = requireGuild(i, lang) || needPerm(i, lang, 'kick'); if (g) return i.reply(g);
      const user = i.options.getUser('user', true);
      await i.deferReply();
      return run(i, lang, { target: user, member: await memberOf(i.guild, user.id), action: 'kick', reason: i.options.getString('reason') });
    },
  });
  G.def({
    data: new SlashCommandBuilder().setName('mute').setDescription('Mute (timeout) someone so they cannot talk').setDefaultMemberPermissions(P.ModerateMembers).setContexts(0)
      .addUserOption((o) => o.setName('user').setDescription('Who to mute').setRequired(true))
      .addStringOption((o) => durOpt(o, 'How long (e.g. 10m, 2h, 1d). Default 10m, max 28d'))
      .addStringOption(reasonOpt),
    slashOnly: true, usage: '<user> [duration] [reason]',
    async execute(i) {
      const lang = await getLang(i.guildId);
      const g = requireGuild(i, lang) || needPerm(i, lang, 'mod'); if (g) return i.reply(g);
      const user = i.options.getUser('user', true);
      const dur = (i.options.getString('duration') || '10m').trim();
      const seconds = parseDuration(dur);
      if (!seconds || seconds > MAX_TIMEOUT_S) return i.reply(whyText(lang, 'bad_duration'));
      await i.deferReply();
      return run(i, lang, { target: user, member: await memberOf(i.guild, user.id), action: 'mute', reason: i.options.getString('reason'), seconds });
    },
  });
  G.def({
    data: new SlashCommandBuilder().setName('warn').setDescription('Warn someone (warnings add up to an automatic mute)').setDefaultMemberPermissions(P.ModerateMembers).setContexts(0)
      .addUserOption((o) => o.setName('user').setDescription('Who to warn').setRequired(true)).addStringOption(reasonOpt),
    slashOnly: true, usage: '<user> [reason]',
    async execute(i) {
      const lang = await getLang(i.guildId);
      const g = requireGuild(i, lang) || needPerm(i, lang, 'mod'); if (g) return i.reply(g);
      const user = i.options.getUser('user', true);
      await i.deferReply();
      return run(i, lang, { target: user, member: await memberOf(i.guild, user.id), action: 'warn', reason: i.options.getString('reason') });
    },
  });

  const sub = (n, d, f) => (s) => f(s.setName(n).setDescription(d));
  const modData = new SlashCommandBuilder().setName('mod').setDescription('Moderator tools: panel, history, cases, channels and settings').setDefaultMemberPermissions(P.ModerateMembers).setContexts(0)
    .addSubcommand(sub('user', 'Open the quick moderation panel for someone', (s) => s.addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true))))
    .addSubcommand(sub('unban', 'Unban someone', (s) => s.addUserOption((o) => o.setName('user').setDescription('Who (pick them by ID or name)').setRequired(true)).addStringOption(reasonOpt)))
    .addSubcommand(sub('unmute', 'Remove someone\'s mute', (s) => s.addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true)).addStringOption(reasonOpt)))
    .addSubcommand(sub('history', 'See all cases and warnings of someone', (s) => s.addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true))))
    .addSubcommand(sub('case', 'Look up one case by its number', (s) => s.addIntegerOption((o) => o.setName('number').setDescription('Case number').setRequired(true).setMinValue(1))))
    .addSubcommand(sub('unwarn', 'Remove one warning (case number) or all warnings of someone', (s) => s.addIntegerOption((o) => o.setName('case').setDescription('Case number of the warning').setMinValue(1)).addUserOption((o) => o.setName('user').setDescription('Remove ALL warnings of this person'))))
    .addSubcommand(sub('slowmode', 'Set the slowmode of a channel', (s) => s.addIntegerOption((o) => o.setName('seconds').setDescription('Seconds between messages (0 = off, max 21600)').setRequired(true).setMinValue(0).setMaxValue(21600)).addChannelOption((o) => o.setName('channel').setDescription('Channel (default: this one)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread, ChannelType.PrivateThread))))
    .addSubcommand(sub('lock', 'Stop everyone from writing in a channel', (s) => s.addChannelOption((o) => o.setName('channel').setDescription('Channel (default: this one)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))))
    .addSubcommand(sub('unlock', 'Let everyone write in a channel again', (s) => s.addChannelOption((o) => o.setName('channel').setDescription('Channel (default: this one)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))))
    .addSubcommand(sub('nick', 'Change or reset someone\'s nickname', (s) => s.addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true)).addStringOption((o) => o.setName('nickname').setDescription('New nickname (empty = reset)').setMaxLength(32))))
    .addSubcommand(sub('role', 'Give or take a role (toggles)', (s) => s.addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true)).addRoleOption((o) => o.setName('role').setDescription('Which role').setRequired(true))))
    .addSubcommand(sub('config', 'Moderation settings: mod-log, DMs and automatic punishment for warnings', (s) => s
      .addChannelOption((o) => o.setName('log_channel').setDescription('Where every case is posted').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addBooleanOption((o) => o.setName('dm_users').setDescription('Message people by DM when they are punished'))
      .addIntegerOption((o) => o.setName('mute_at').setDescription('Mute after this many warnings (0 = never)').setMinValue(0).setMaxValue(50))
      .addIntegerOption((o) => o.setName('mute_minutes').setDescription('How long that mute lasts, in minutes').setMinValue(1).setMaxValue(40320))
      .addIntegerOption((o) => o.setName('ban_at').setDescription('Ban at this many warnings (0 = never)').setMinValue(0).setMaxValue(50))
      .addBooleanOption((o) => o.setName('clear_log').setDescription('Turn the mod-log channel off'))));

  const chanOf = (i) => i.options.getChannel('channel') || i.channel;
  const fmtCfg = (lang, c, guild) => [
    `${t(lang, 'cfg_log')}: ${c.log_channel ? `<#${c.log_channel}>` : t(lang, 'none')}`,
    `${t(lang, 'cfg_dm')}: ${c.dm_users ? t(lang, 'on') : t(lang, 'off')}`,
    `${t(lang, 'cfg_mute')}: ${c.warn_mute_at || t(lang, 'off')}`,
    `${t(lang, 'cfg_mute_len')}: ${c.warn_mute_min} ${t(lang, 'min')}`,
    `${t(lang, 'cfg_ban')}: ${c.warn_ban_at || t(lang, 'off')}`,
  ].join('\n');

  G.def({
    data: modData, slashOnly: true, usage: 'user|history|...',
    async execute(i) {
      const lang = await getLang(i.guildId);
      const g = requireGuild(i, lang); if (g) return i.reply(g);
      const sc = i.options.getSubcommand();
      const gid = i.guildId;
      const eph = (c) => i.reply(c);
      if (['user', 'history', 'case'].includes(sc)) {
        const p = needPerm(i, lang, 'mod'); if (p) return eph(p);
      }
      if (sc === 'user') {
        const user = i.options.getUser('user', true);
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        return i.editReply(await panelPayload(i, lang, user, await memberOf(i.guild, user.id)));
      }
      if (sc === 'history') { const user = i.options.getUser('user', true); return i.reply(await historyPayload(lang, i.guild, user)); }
      if (sc === 'case') {
        const c = await store.getCase(gid, i.options.getInteger('number', true));
        if (!c) return eph(whyText(lang, 'no_case'));
        const lines = [`${t(lang, 'case_user')}: <@${c.user_id}>`, `${t(lang, 'case_mod')}: <@${c.mod_id}>`, `${t(lang, 'case_when')}: <t:${ts(c.at)}:F>`];
        if (c.duration_s) lines.push(`${t(lang, 'case_dur')}: ${fmtDuration(c.duration_s, lang)}`);
        if (c.action === 'warn') lines.push(`${t(lang, 'case_status')}: ${c.active ? t(lang, 'st_active') : t(lang, 'st_removed')}`);
        lines.push(`${t(lang, 'reason')}: ${c.reason ? esc(c.reason) : t(lang, 'no_reason')}`);
        return i.reply(card({ title: `${ACT_EMOJI(c.action)} ${t(lang, 'case_title', { n: c.case_no })} • ${t(lang, WORD[c.action])}`, text: lines.join('\n'), ephemeral: true }));
      }
      if (sc === 'unban' || sc === 'unmute') {
        const p = needPerm(i, lang, sc === 'unban' ? 'ban' : 'mod'); if (p) return eph(p);
        const user = i.options.getUser('user', true);
        await i.deferReply();
        const member = await memberOf(i.guild, user.id);
        if (sc === 'unmute' && !(member?.communicationDisabledUntilTimestamp > Date.now())) return err(i, t(lang, 'not_muted'));
        return run(i, lang, { target: user, member, action: sc, reason: i.options.getString('reason') });
      }
      if (sc === 'unwarn') {
        const p = needPerm(i, lang, 'mod'); if (p) return eph(p);
        const no = i.options.getInteger('case'); const user = i.options.getUser('user');
        if (!no && !user) return eph(whyText(lang, 'unwarn_need'));
        if (no) {
          const c = await store.getCase(gid, no);
          if (!c || c.action !== 'warn') return eph(whyText(lang, 'no_case'));
          if (!(await store.deactivate(gid, no))) return eph(ephemeral(t(lang, 'unwarn_none')));
          await store.addCase(gid, { userId: c.user_id, modId: i.user.id, action: 'unwarn', reason: `#${no}` });
          return eph(ephemeral(t(lang, 'undone', { what: t(lang, 'w_unwarned').toLowerCase(), n: no })));
        }
        const n = await store.clearWarns(gid, user.id);
        if (!n) return eph(ephemeral(t(lang, 'unwarn_none')));
        await store.addCase(gid, { userId: user.id, modId: i.user.id, action: 'unwarn', reason: `x${n}` });
        return eph(ephemeral(t(lang, 'unwarn_all', { n, user: `<@${user.id}>` })));
      }
      if (sc === 'slowmode' || sc === 'lock' || sc === 'unlock') {
        const p = needPerm(i, lang, 'channels'); if (p) return eph(p);
        const ch = chanOf(i);
        if (!ch || (sc !== 'slowmode' && ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(ch.type))) return eph(whyText(lang, 'bad_channel'));
        if (!i.guild.members.me?.permissionsIn?.(ch)?.has?.(P.ManageChannels) && !botHas(i.guild, 'channels')) return eph(whyText(lang, 'bot_perm', { perm: PERM_NAME[lang].channels }));
        const audit = `[${i.user.username}] /mod ${sc}`;
        try {
          if (sc === 'slowmode') {
            const s = i.options.getInteger('seconds', true);
            await ch.setRateLimitPerUser(s, audit);
            return i.reply({ ...card({ text: s ? t(lang, 'slow_set', { channel: `<#${ch.id}>`, dur: fmtDuration(s, lang) }) : t(lang, 'slow_off', { channel: `<#${ch.id}>` }) }) });
          }
          await ch.permissionOverwrites.edit(i.guild.roles.everyone, { SendMessages: sc === 'lock' ? false : null, SendMessagesInThreads: sc === 'lock' ? false : null }, { reason: audit });
          return i.reply(card({ text: t(lang, sc === 'lock' ? 'locked' : 'unlocked', { channel: `<#${ch.id}>`, mod: `<@${i.user.id}>` }) }));
        } catch (e) { return eph(whyText(lang, e?.code === 50013 ? 'bot_perm' : 'failed', { perm: PERM_NAME[lang].channels, err: String(e?.message || e).slice(0, 160) })); }
      }
      if (sc === 'nick' || sc === 'role') {
        const p = needPerm(i, lang, sc === 'nick' ? 'nick' : 'roles'); if (p) return eph(p);
        const user = i.options.getUser('user', true);
        const member = await memberOf(i.guild, user.id);
        if (!member) return eph(whyText(lang, 'not_member'));
        const me = i.guild.members.me;
        if (user.id !== i.user.id || sc === 'role') {
          const chk = canAct({ ownerId: i.guild.ownerId, actor: { id: i.user.id, pos: pos(i.member) }, target: { id: user.id, pos: pos(member) }, bot: { id: me?.id, pos: pos(me) } });
          if (!chk.ok && !(chk.why === 'self' && sc === 'role')) return eph(whyText(lang, chk.why));
        }
        if (!botHas(i.guild, sc === 'nick' ? 'nick' : 'roles')) return eph(whyText(lang, 'bot_perm', { perm: PERM_NAME[lang][sc === 'nick' ? 'nick' : 'roles'] }));
        try {
          const audit = `[${i.user.username}] /mod ${sc}`;
          if (sc === 'nick') {
            const nick = (i.options.getString('nickname') || '').trim();
            await member.setNickname(nick || null, audit);
            return i.reply({ ...card({ text: nick ? t(lang, 'nick_set', { user: `<@${user.id}>`, nick: esc(nick) }) : t(lang, 'nick_reset', { user: `<@${user.id}>` }) }) });
          }
          const role = i.options.getRole('role', true);
          if (role.managed || role.id === i.guild.id || role.position >= pos(me)) return eph(whyText(lang, 'bad_role'));
          if (i.user.id !== i.guild.ownerId && role.position >= pos(i.member)) return eph(whyText(lang, 'role_hier'));
          const has = member.roles.cache.has(role.id);
          if (has) await member.roles.remove(role.id, audit); else await member.roles.add(role.id, audit);
          return i.reply(card({ text: t(lang, has ? 'role_removed' : 'role_added', { role: `<@&${role.id}>`, user: `<@${user.id}>` }) }));
        } catch (e) { return eph(whyText(lang, e?.code === 50013 ? 'bot_perm' : 'failed', { perm: PERM_NAME[lang].roles, err: String(e?.message || e).slice(0, 160) })); }
      }
      if (sc === 'config') {
        const p = needPerm(i, lang, 'guild'); if (p) return eph(p);
        const patch = {};
        const lc = i.options.getChannel('log_channel'); if (lc) patch.log_channel = lc.id;
        if (i.options.getBoolean('clear_log')) patch.log_channel = null;
        const dmu = i.options.getBoolean('dm_users'); if (dmu != null) patch.dm_users = dmu;
        for (const [opt, key] of [['mute_at', 'warn_mute_at'], ['mute_minutes', 'warn_mute_min'], ['ban_at', 'warn_ban_at']]) { const v = i.options.getInteger(opt); if (v != null) patch[key] = v; }
        const cfg = Object.keys(patch).length ? await store.setCfg(gid, patch) : await store.cfg(gid);
        return i.reply(card({ title: `⚙️ ${t(lang, 'cfg_title')}`, text: fmtCfg(lang, cfg, i.guild), footer: Object.keys(patch).length ? t(lang, 'cfg_saved') : undefined, ephemeral: true }));
      }
    },
  });

  /* ---- context menus (registered next to the other commands, answered here) */
  const menus = [
    new ContextMenuCommandBuilder().setName('Moderate').setType(ApplicationCommandType.User).setDefaultMemberPermissions(P.ModerateMembers).setContexts(0).setIntegrationTypes(0),
    new ContextMenuCommandBuilder().setName('Delete & warn').setType(ApplicationCommandType.Message).setDefaultMemberPermissions(P.ModerateMembers).setContexts(0).setIntegrationTypes(0),
  ];
  globalThis.__extraCmds = [...(globalThis.__extraCmds || []).filter((j) => !MENU_NAMES.includes(j.name)), ...menus.map((m) => m.toJSON())];

  /* ---- buttons, menus, modals, autocomplete */
  async function onInteraction(i) {
    if (i.isAutocomplete?.()) {
      if (!['mute', 'ban'].includes(i.commandName)) return;
      const lang = i.guildId ? await getLang(i.guildId) : 'en';
      const typed = String(i.options.getFocused() || '').trim();
      const list = DURATIONS.map(([v, k]) => ({ name: `${v} • ${t(lang, k)}`, value: v }));
      const own = typed && parseDuration(typed) ? [{ name: `${typed} • ${fmtDuration(parseDuration(typed), lang)}`, value: typed.slice(0, 12) }] : [];
      return void await i.respond([...own, ...list.filter((x) => !typed || x.value.startsWith(typed))].slice(0, 25));
    }
    const menu = i.isUserContextMenuCommand?.() || i.isMessageContextMenuCommand?.();
    if (menu && MENU_NAMES.includes(i.commandName)) {
      const lang = await getLang(i.guildId);
      const g = requireGuild(i, lang); if (g) return void await i.reply(g);
      if (i.isUserContextMenuCommand()) {
        const p = needPerm(i, lang, 'mod'); if (p) return void await i.reply(p);
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const user = i.targetUser;
        return void await i.editReply(await panelPayload(i, lang, user, await memberOf(i.guild, user.id)));
      }
      const p = needPerm(i, lang, 'mod') || needPerm(i, lang, 'msgs'); if (p) return void await i.reply(p);
      const m = i.targetMessage;
      if (!m?.author || m.author.id === i.user.id) return void await i.reply(whyText(lang, 'dw_self'));
      return void await i.showModal(reasonModal(lang, `mod:dw:${m.channelId}:${m.id}`, t(lang, 'modal_dw'), { value: t(lang, 'dw_default') }));
    }
    const id = i.customId || '';
    if (!id.startsWith('mod:')) return;
    const parts = id.split(':');
    const lang = await getLang(i.guildId);
    const g = requireGuild(i, lang); if (g) return void await i.reply(g);
    if (i.isButton?.()) {
      if (parts[1] === 'hist') {
        const p = needPerm(i, lang, 'mod'); if (p) return void await i.reply(p);
        const user = await client.users.fetch(parts[2]).catch(() => null);
        return void await i.reply(await historyPayload(lang, i.guild, user || { id: parts[2] }));
      }
      if (parts[1] === 'undo') {
        const c = await store.getCase(i.guildId, Number(parts[2]));
        if (!c) return void await i.reply(whyText(lang, 'no_case'));
        const inv = { ban: ['unban', 'ban'], mute: ['unmute', 'mod'], warn: ['unwarn', 'mod'] }[c.action];
        if (!inv) return void await i.reply(whyText(lang, 'no_case'));
        const p = needPerm(i, lang, inv[1]); if (p) return void await i.reply(p);
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        if (c.action === 'warn') {
          if (!(await store.deactivate(i.guildId, c.case_no))) return void await i.editReply({ content: t(lang, 'unwarn_none') });
          await store.addCase(i.guildId, { userId: c.user_id, modId: i.user.id, action: 'unwarn', reason: `#${c.case_no}` });
          return void await i.editReply({ content: t(lang, 'undone', { what: t(lang, 'w_unwarned').toLowerCase(), n: c.case_no }) });
        }
        const user = await client.users.fetch(c.user_id).catch(() => ({ id: c.user_id, username: c.user_id }));
        const member = c.action === 'mute' ? await memberOf(i.guild, c.user_id) : null;
        const r = await perform({ guild: i.guild, modMember: i.member, target: user, member, action: inv[0], reason: `#${c.case_no}`, lang });
        return void await i.editReply({ content: r.ok ? t(lang, 'undone', { what: t(lang, WORD[inv[0]]).toLowerCase(), n: c.case_no }) : t(lang, r.why, { perm: r.perm, err: r.err }) });
      }
      if (parts[1] === 'p') {
        const [, , act, uid] = parts;
        const need = NEEDS[act];
        const p = needPerm(i, lang, need); if (p) return void await i.reply(p);
        if (['warn', 'kick', 'ban'].includes(act)) return void await i.showModal(reasonModal(lang, `mod:m:${act}:${uid}`, t(lang, `modal_${act}`), { duration: act === 'ban' }));
        const user = await client.users.fetch(uid).catch(() => null);
        if (!user) return void await i.reply(whyText(lang, 'not_member'));
        await i.deferReply();
        const member = await memberOf(i.guild, uid);
        if (act === 'unmute' && !(member?.communicationDisabledUntilTimestamp > Date.now())) return void await err(i, t(lang, 'not_muted'));
        return void await run(i, lang, { target: user, member, action: act });
      }
    }
    if (i.isStringSelectMenu?.() && parts[1] === 'ms') {
      const p = needPerm(i, lang, 'mod'); if (p) return void await i.reply(p);
      const seconds = Number(i.values?.[0]);
      if (!seconds || seconds > MAX_TIMEOUT_S) return void await i.reply(whyText(lang, 'bad_duration'));
      const user = await client.users.fetch(parts[2]).catch(() => null);
      if (!user) return void await i.reply(whyText(lang, 'not_member'));
      await i.deferReply();
      return void await run(i, lang, { target: user, member: await memberOf(i.guild, parts[2]), action: 'mute', seconds });
    }
    if (i.isModalSubmit?.()) {
      const reason = i.fields.getTextInputValue('reason');
      if (parts[1] === 'm') {
        const [, , act, uid] = parts;
        const p = needPerm(i, lang, NEEDS[act]); if (p) return void await i.reply(p);
        let seconds = null;
        if (act === 'ban') {
          let d = ''; try { d = i.fields.getTextInputValue('duration').trim(); } catch { /* none */ }
          if (d) { seconds = parseDuration(d); if (!seconds) return void await i.reply(whyText(lang, 'bad_duration')); }
        }
        const user = await client.users.fetch(uid).catch(() => null);
        if (!user) return void await i.reply(whyText(lang, 'not_member'));
        await i.deferReply();
        return void await run(i, lang, { target: user, member: await memberOf(i.guild, uid), action: act, reason, seconds });
      }
      if (parts[1] === 'dw') {
        const p = needPerm(i, lang, 'mod') || needPerm(i, lang, 'msgs'); if (p) return void await i.reply(p);
        const ch = i.guild.channels.cache.get(parts[2]);
        const msg = await ch?.messages?.fetch(parts[3]).catch(() => null);
        if (!msg) return void await i.reply(whyText(lang, 'dw_gone'));
        const user = msg.author;
        await i.deferReply();
        const r = await perform({ guild: i.guild, modMember: i.member, target: user, member: await memberOf(i.guild, user.id), action: 'warn', reason, lang });
        if (!r.ok) return void await err(i, t(lang, r.why, { perm: r.perm, err: r.err }));
        await msg.delete().catch(() => {}); // only after the checks passed
        return void await i.editReply(await resultPayload({ lang, r, target: user, modUser: i.user, action: 'warn' }));
      }
    }
  }
  client.on('interactionCreate', (i) => { onInteraction(i).catch((e) => { console.error('[mod] interaction failed:', e?.message || e); if (i.isRepliable?.() && !i.replied && !i.deferred) i.reply(ephemeral('❌ Something went wrong.')).catch(() => {}); }); });

  /* ---- temporary bans end by themselves */
  async function sweep(now = Date.now()) {
    let due = [];
    try { due = await store.dueTasks(now); } catch { return 0; }
    let n = 0;
    for (const tk of due) {
      try {
        const guild = client.guilds.cache.get(tk.guild_id);
        if (guild) {
          try { await guild.bans.remove(tk.user_id, 'Temporary ban ended'); } catch (e) { if (e?.code !== 10026) throw e; }
          const c = await store.addCase(guild.id, { userId: tk.user_id, modId: client.user?.id || '0', action: 'unban', reason: 'Temporary ban ended' });
          const user = await client.users.fetch(tk.user_id).catch(() => ({ id: tk.user_id }));
          postLog({ guild, cfg: await store.cfg(guild.id), c, target: user, modId: c.mod_id, lang: await getLang(guild.id) }).catch(() => {});
        }
        await store.doneTask(tk.id); n++;
      } catch (e) { console.error('[mod] could not end a temporary ban:', e?.message || e); }
    }
    return n;
  }
  if (!opts.noTimers) {
    const first = setTimeout(() => sweep(), 20000); first.unref?.();
    const timer = setInterval(() => sweep(), 60000); timer.unref?.();
  }
  console.log('[mod] moderation ready');
  return { perform, store, sweep, resultPayload, panelPayload, historyPayload, onInteraction };
}
