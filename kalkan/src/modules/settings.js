'use strict';
const { tx } = require('../i18n');
// /ayar: tüm ayarlar Discord içinden. Her değişiklik yalnızca canAdmin tarafından yapılır ve uyarı kanalına yazılır.
const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ChannelType, InteractionContextType } = require('discord.js');
const { respond, truncate, fmtDuration, parseDuration, criticalList } = require('../util');
const { DEFAULTS } = require('../defaults');

/* ------------------------------------------------------------------ şema: /ayar deger */
// t: int | float | bool | enum. Güvenlik açısından hassas olan recovery.* bilerek burada YOK.
const S = (label, t, o = {}) => ({ label, t, ...o });
const SCHEMA = {
  'antinuke.windowSec': S('Anti-nuke measurement window (s)', 'int', { min: 5, max: 120 }),
  'antinuke.ownerPanic': S('Lock the server if the owner account looks suspicious', 'bool'),
  'antinuke.autoRestore': S('Automatically restore deleted items', 'bool'),
  'antinuke.autoClean': S('Automatically delete channels/roles an attacker mass-created', 'bool'),
  'antinuke.thresholds.channelDelete': S('Threshold: channel deletions', 'int', { min: 1, max: 20 }),
  'antinuke.thresholds.roleDelete': S('Threshold: role deletions', 'int', { min: 1, max: 20 }),
  'antinuke.thresholds.channelCreate': S('Threshold: channel creations', 'int', { min: 2, max: 40 }),
  'antinuke.thresholds.roleCreate': S('Threshold: role creations', 'int', { min: 2, max: 40 }),
  'antinuke.thresholds.ban': S('Threshold: bans', 'int', { min: 1, max: 30 }),
  'antinuke.thresholds.kick': S('Threshold: kicks', 'int', { min: 1, max: 30 }),
  'antinuke.thresholds.webhookCreate': S('Threshold: webhook creations', 'int', { min: 1, max: 20 }),
  'antinuke.thresholds.prune': S('Threshold: member prunes', 'int', { min: 1, max: 5 }),
  'antinuke.thresholds.emojiDelete': S('Threshold: emoji deletions', 'int', { min: 2, max: 50 }),
  'antinuke.thresholds.stickerDelete': S('Threshold: sticker deletions', 'int', { min: 2, max: 50 }),
  'roleGuard.mode': S('Role guard', 'enum', { values: ['revert', 'off'] }),
  'roleGuard.timeLockHours': S('Critical role timelock (hours, 0=off)', 'int', { min: 0, max: 72 }),
  'raid.minAccountAgeDays': S('Very new account limit (days)', 'int', { min: 0, max: 30 }),
  'raid.newAccountAction': S('Action for very new accounts', 'enum', { values: ['off', 'flag', 'timeout', 'kick'] }),
  'raid.joinThreshold': S('Raid: number of joins', 'int', { min: 3, max: 60 }),
  'raid.joinWindowSec': S('Raid: measurement window (s)', 'int', { min: 5, max: 120 }),
  'raid.raidMinutes': S('Raid mode duration (min)', 'int', { min: 1, max: 240 }),
  'raid.raidTimeoutMinutes': S('Timeout length for members held during a raid (min)', 'int', { min: 1, max: 1440 }),
  'raid.impersonation': S('Staff impersonation (name similarity)', 'enum', { values: ['off', 'alert', 'timeout', 'kick'] }),
  'raid.inviteFarmCount': S('Invite farming: new accounts via the same invite', 'int', { min: 2, max: 50 }),
  'risk.alertAt': S('Risk alert threshold', 'int', { min: 10, max: 95 }),
  'risk.containAt': S('Risk auto-containment threshold', 'int', { min: 20, max: 100 }),
  'watch.autoReports': S('Auto-watch: number of distinct reporters needed', 'int', { min: 2, max: 10 }),
  'watch.defaultDays': S('Default watch duration (days)', 'int', { min: 1, max: 30 }),
  'watch.maxDays': S('Maximum watch duration (days)', 'int', { min: 1, max: 90 }),
  'blocklist.action': S('Action for blocklisted joiners', 'enum', { values: ['alert', 'timeout', 'kick', 'ban'] }),
  'backup.intervalHours': S('Automatic backup interval (hours)', 'int', { min: 1, max: 48 }),
  'backup.keep': S('Backups kept', 'int', { min: 2, max: 30 }),
  'files.trustedFree': S('Trusted people may post any file', 'bool'),
  'files.hashBlocked': S('Hash blocked files and check VirusTotal', 'bool'),
  'files.newMemberArchiveHours': S('New members cannot post archives (hours)', 'int', { min: 0, max: 720 }),
  'automod.profanity.enabled': S('Profanity filter', 'bool'),
  'automod.links.enabled': S('Link filter', 'bool'),
  'automod.links.builtinAllow': S('Allow well-known sites (GitHub, YouTube, Wikipedia, ...)', 'bool'),
  'automod.links.blockInvites': S('Block other servers\' invites', 'bool'),
  'automod.links.smart': S('Smart link check (look unknown links up instead of blocking them)', 'bool'),
  'automod.links.newMemberHours': S('New member link ban (hours, 0=off)', 'int', { min: 0, max: 168 }),
  'automod.ads.enabled': S('Advertising filter', 'bool'),
  'automod.spam.enabled': S('Spam/flood filter', 'bool'),
  'automod.spam.floodCount': S('Flood: message count', 'int', { min: 3, max: 20 }),
  'automod.spam.floodSeconds': S('Flood: window (s)', 'int', { min: 2, max: 30 }),
  'automod.spam.dupCount': S('Repeat: same message count', 'int', { min: 2, max: 10 }),
  'automod.spam.dupSeconds': S('Repeat: window (s)', 'int', { min: 10, max: 120 }),
  'automod.spam.mentionsPerMessage': S('Mentions allowed in one message', 'int', { min: 3, max: 30 }),
  'automod.spam.mentionsWindowCount': S('Mention flood: total mentions', 'int', { min: 3, max: 60 }),
  'automod.spam.mentionsWindowSeconds': S('Mention flood: window (s)', 'int', { min: 5, max: 60 }),
  'automod.spam.capsMinLetters': S('ALL CAPS: minimum letter count', 'int', { min: 8, max: 100 }),
  'automod.spam.capsRatio': S('ALL CAPS ratio (0.5-1)', 'float', { min: 0.5, max: 1 }),
  'automod.spam.emojiMax': S('Maximum emojis per message', 'int', { min: 5, max: 60 }),
  'automod.spam.linesMax': S('Maximum lines per message', 'int', { min: 5, max: 60 }),
  'automod.spam.crossChannelCount': S('Same message in many channels: channel count', 'int', { min: 2, max: 10 }),
  'automod.spam.crossChannelSeconds': S('Same message in many channels: window (s)', 'int', { min: 15, max: 300 }),
  'automod.punish.decayMinutes': S('Punishment step decay time (min)', 'int', { min: 1, max: 120 }),
  'automod.punish.softMax': S('Strictest punishment for minor rules (generic links, caps, emojis, lines)', 'enum', { values: ['warn', 'timeout:5m', 'timeout:1h'] }),
  'automod.noticeSeconds': S('How many seconds the warning message stays', 'int', { min: 0, max: 30 }),
  'oauth.enabled': S('Account linking (recovery DM) enabled', 'bool'),
};

const BOOL_TRUE = ['yes', 'y', 'on', 'enable', 'enabled', 'true', '1', 'evet', 'acik', 'açık', 'ac', 'aç', 'e']; // Turkish words still accepted // i18n-ok
const BOOL_FALSE = ['no', 'n', 'off', 'disable', 'disabled', 'false', '0', 'hayir', 'hayır', 'kapali', 'kapalı', 'kapat', 'h']; // i18n-ok

// Dönüş: { ok:true, value } | { ok:false, error }
function parseValue(def, raw) {
  const s = String(raw ?? '').trim().toLowerCase().replace(',', '.');
  if (def.t === 'bool') {
    if (BOOL_TRUE.includes(s)) return { ok: true, value: true };
    if (BOOL_FALSE.includes(s)) return { ok: true, value: false };
    return { ok: false, error: tx('Value must be `yes` or `no`.') };
  }
  if (def.t === 'enum') {
    if (def.values.includes(s)) return { ok: true, value: s };
    return { ok: false, error: tx('Value must be one of: {join}.', { join: def.values.join(', ') }) };
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false, error: tx('Value must be a number.') };
  const n = def.t === 'int' ? Math.round(Number(s)) : Number(s);
  if (def.t === 'int' && !Number.isInteger(Number(s))) return { ok: false, error: tx('Value must be a whole number.') };
  if (n < def.min || n > def.max) return { ok: false, error: tx('Value must be between {min} and {max}.', { min: def.min, max: def.max }) };
  return { ok: true, value: n };
}

const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function setPath(o, p, v) {
  const ks = p.split('.');
  const last = ks.pop();
  const t = ks.reduce((a, k) => a[k], o);
  t[last] = v;
}

// Çapraz doğrulama: birbirine bağlı ayarlar tutarsız kalmasın.
function crossCheck(cfg, key, value) {
  if (key === 'risk.containAt' && value <= cfg.risk.alertAt) return tx('The containment threshold must be higher than the alert threshold.');
  if (key === 'risk.alertAt' && value >= cfg.risk.containAt) return tx('The alert threshold must be lower than the containment threshold.');
  if (key === 'watch.defaultDays' && value > cfg.watch.maxDays) return tx('The default duration cannot be longer than the maximum duration.');
  if (key === 'watch.maxDays' && value < cfg.watch.defaultDays) return tx('The maximum duration cannot be shorter than the default duration.');
  return null;
}

/* ------------------------------------------------------------------ yardımcılar */
function normDomain(input) {
  let s = String(input || '').trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0].replace(/\.+$/, '');
  return /^(?=.{3,100}$)([a-z0-9-]+\.)+[a-z]{2,24}$/.test(s) ? s : null;
}
function normInviteCode(input) {
  const s = String(input || '').trim();
  const m = s.match(/(?:discord\.gg|discord(?:app)?\.com\/invite)\/([A-Za-z0-9-]{2,32})/i);
  const code = m ? m[1] : s;
  return /^[A-Za-z0-9-]{2,32}$/.test(code) ? code : null;
}
function normWord(input) {
  const s = String(input || '').trim().toLowerCase();
  return /^[\p{L}\p{N}*_-]{2,30}$/u.test(s) ? s : null;
}
// "warn, 5m, 1h" (or Turkish "uyari, 5dk, 1sa") -> ['warn','timeout:300s','timeout:3600s']
function parseSteps(input) {
  const parts = String(input || '').split(/[,;\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!parts.length || parts.length > 6) return { ok: false, error: tx('Enter 1 to 6 steps (e.g. `warn, 5m, 1h, 6h`).') };
  const steps = [];
  for (const p of parts) {
    if (['warn', 'warning', 'uyari', 'uyarı'].includes(p)) { steps.push('warn'); continue; } // i18n-ok
    const ms = parseDuration(p);
    if (!ms || ms < 5000 || ms > 28 * 864e5) return { ok: false, error: tx('Invalid step: `{truncate}`. Duration must be between 5 s and 28 days (e.g. 5m, 1h, 2d).', { truncate: truncate(p, 20) }) };
    steps.push(`timeout:${Math.round(ms / 1000)}s`);
  }
  return { ok: true, steps };
}
const stepLabel = (s) => (s === 'warn' ? tx('warning') : tx('{fmtDuration} timeout', { fmtDuration: fmtDuration(parseDuration(s.slice(8))) }));

const MODULE_LABELS = {
  antinuke: 'Anti-nuke', automod: 'Automatic moderation', files: 'File protection', secrets: 'Token/secret protection', honeypot: 'Honeypot',
  raid: 'Raid/new account', roleGuard: 'Role guard', risk: 'Risk score', watchlist: 'User watchlist', blocklist: 'Blocklist',
  autoBackup: 'Automatic backup', weeklyReport: 'Weekly report',
};

const list = (arr, fmt = (x) => x, max = 12) => (arr.length ? truncate(arr.slice(0, max).map(fmt).join(', ') + (arr.length > max ? ` … +${arr.length - max}` : ''), 900) : '—');

function init(ctx) {
  const lock = () => tx('🔒 Only the bot owner (OWNER_IDS) or the server owner can change this setting.');

  async function commit(i, title, detail, level = 'warn') {
    ctx.save();
    ctx.events.append(i.guild.id, { type: 'SETTINGS', actor: i.user.id, name: truncate(`${title}: ${detail}`, 90) });
    await ctx.alert({ guild: i.guild, level, title: tx('Setting changed: {title}', { title }), description: `<@${i.user.id}> → ${detail}` });
    return respond(i, `✅ **${title}** — ${detail}`);
  }

  const builder = new SlashCommandBuilder()
    .setName('config').setDescription('Manage Kalkan settings')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('show').setDescription('Summary of the current settings'))
    .addSubcommand((s) => s.setName('channel').setDescription('Set the log / alert / quarantine / watch channel')
      .addStringOption((o) => o.setName('type').setDescription('Which channel?').setRequired(true).addChoices(
        { name: 'Log channel', value: 'log' }, { name: 'Alert channel', value: 'alert' },
        { name: 'Quarantine (file) channel', value: 'quarantine' }, { name: 'Watch channel', value: 'watch' }))
      .addChannelOption((o) => o.setName('channel').setDescription('Leave empty to clear the setting').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand((s) => s.setName('trusted').setDescription('Add/remove a trusted person (anti-nuke exemption)')
      .addStringOption((o) => o.setName('action').setDescription('What to do?').setRequired(true).addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }))
      .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true)))
    .addSubcommand((s) => s.setName('exempt-role').setDescription('Add/remove a role exempt from automatic moderation')
      .addStringOption((o) => o.setName('action').setDescription('What to do?').setRequired(true).addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }))
      .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)))
    .addSubcommand((s) => s.setName('file-allow').setDescription('File protection: which extensions, roles and channels may post blocked files?')
      .addStringOption((o) => o.setName('type').setDescription('List').setRequired(true).addChoices(
        { name: 'Free extension (for everyone, e.g. jar)', value: 'extension' }, { name: 'Allowed role (e.g. Developer)', value: 'role' }, { name: 'Allowed channel (e.g. #plugin-sharing)', value: 'channel' }))
      .addStringOption((o) => o.setName('action').setDescription('What to do?').setRequired(true).addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }))
      .addStringOption((o) => o.setName('extension').setDescription('Extension (for type=extension): jar, sh, ps1 …').setMaxLength(10))
      .addRoleOption((o) => o.setName('role').setDescription('Role (for type=role)'))
      .addChannelOption((o) => o.setName('channel').setDescription('Channel (for type=channel)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread, ChannelType.GuildForum)))
    .addSubcommand((s) => s.setName('module').setDescription('Turn a protection module on/off')
      .addStringOption((o) => o.setName('name').setDescription('Module').setRequired(true).addChoices(...Object.entries(MODULE_LABELS).map(([value, name]) => ({ name, value }))))
      .addBooleanOption((o) => o.setName('enabled').setDescription('Enabled?').setRequired(true)))
    .addSubcommand((s) => s.setName('link-allow').setDescription('Link allow lists: domain / invite code / scam domain')
      .addStringOption((o) => o.setName('type').setDescription('List').setRequired(true).addChoices(
        { name: 'Allowed domain', value: 'domain' }, { name: 'Allowed invite code', value: 'invite' }, { name: 'Scam domain (block)', value: 'scam' }))
      .addStringOption((o) => o.setName('action').setDescription('What to do?').setRequired(true).addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }))
      .addStringOption((o) => o.setName('value').setDescription('Domain (e.g. youtube.com) or invite code').setRequired(true).setMaxLength(100)))
    .addSubcommand((s) => s.setName('profanity-level').setDescription('Profanity filter level')
      .addStringOption((o) => o.setName('level').setDescription('Level').setRequired(true).addChoices(
        { name: 'Off', value: 'off' }, { name: 'Light (severe profanity only)', value: 'light' }, { name: 'Medium (recommended)', value: 'medium' }, { name: 'Strict (includes insults)', value: 'strict' })))
    .addSubcommand((s) => s.setName('profanity-word').setDescription('Add/remove a custom word for the profanity filter')
      .addStringOption((o) => o.setName('list').setDescription('List').setRequired(true).addChoices({ name: 'Blocked word', value: 'block' }, { name: 'Allowed word (false alarm)', value: 'allow' }))
      .addStringOption((o) => o.setName('action').setDescription('What to do?').setRequired(true).addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }))
      .addStringOption((o) => o.setName('word').setDescription('Word (add * at the end to match as a prefix)').setRequired(true).setMaxLength(30)))
    .addSubcommand((s) => s.setName('night-mode').setDescription('Night mode: critical actions are stricter at night')
      .addBooleanOption((o) => o.setName('enabled').setDescription('Enabled?'))
      .addStringOption((o) => o.setName('start').setDescription('Start time (HH:MM)').setMaxLength(5))
      .addStringOption((o) => o.setName('end').setDescription('End time (HH:MM)').setMaxLength(5))
      .addStringOption((o) => o.setName('timezone').setDescription('Time zone (e.g. Europe/Istanbul, Asia/Baku)').setMaxLength(40)))
    .addSubcommand((s) => s.setName('verification-role').setDescription('Role given to verified members (optional)')
      .addRoleOption((o) => o.setName('role').setDescription('Role (leave empty to remove)')))
    .addSubcommand((s) => s.setName('jit').setDescription('Temporary elevation (/elevate) settings')
      .addRoleOption((o) => o.setName('role').setDescription('Staff role to give temporarily'))
      .addUserOption((o) => o.setName('approver').setDescription('Add/remove an approver'))
      .addRoleOption((o) => o.setName('eligible-role').setDescription('Add/remove a role allowed to request temporary elevation'))
      .addStringOption((o) => o.setName('action').setDescription('Action for the approver / eligible role').addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }))
      .addIntegerOption((o) => o.setName('max-hours').setDescription('Maximum duration (hours)').setMinValue(1).setMaxValue(24)))
    .addSubcommand((s) => s.setName('quiz-role').setDescription('Role given to those who pass the security quiz')
      .addRoleOption((o) => o.setName('role').setDescription('Role (leave empty to remove)')))
    .addSubcommand((s) => s.setName('punishment').setDescription('Automatic moderation punishment steps')
      .addStringOption((o) => o.setName('steps').setDescription('E.g. warn, 5m, 1h, 6h (max 6 steps)').setRequired(true).setMaxLength(100)))
    .addSubcommand((s) => s.setName('value').setDescription('All other numeric/on-off settings (thresholds, durations…)')
      .addStringOption((o) => o.setName('key').setDescription('Setting').setRequired(true).setAutocomplete(true).setMaxLength(60))
      .addStringOption((o) => o.setName('value').setDescription('New value').setRequired(true).setAutocomplete(true).setMaxLength(20)));

  ctx.router.add(builder, async (i) => {
    const guild = i.guild;
    const cfg = ctx.gcfg(guild.id);
    const sub = i.options.getSubcommand();

    if (sub === 'show') {
      if (!i.memberPermissions.has(PermissionFlagsBits.ManageGuild) && !ctx.isTrusted(guild, i.user.id)) return respond(i, tx('🔒 You are not authorized.'));
      const ch = (k) => (cfg.channels[k] ? `<#${cfg.channels[k]}>` : '—');
      const embed = new EmbedBuilder().setColor(0x3498db).setTitle(tx('⚙️ {botName} settings', { botName: ctx.env.botName })).setTimestamp()
        .addFields(
          { name: tx('Channels'), value: tx('Log: {ch}\nAlert: {ch2}\nQuarantine: {ch3}\nWatch: {ch4}\nHoneypot: {list}', { ch: ch('log'), ch2: ch('alert'), ch3: ch('quarantine'), ch4: ch('watch'), list: list(cfg.channels.honeypot, (id) => `<#${id}>`) }) },
          { name: tx('Modules'), value: Object.entries(MODULE_LABELS).map(([k, t]) => `${cfg.modules[k] ? '🟢' : '🔴'} ${tx(t)}`).join('\n') },
          { name: tx('Moderation'), value: tx('Profanity: {v} (+{length} custom, {length2} allowed)\nLinks: {v2} • allowed domains: {list}\nAllowed invites: {list2}\nPunishment: {join}', { v: cfg.automod.profanity.enabled ? cfg.automod.profanity.level : tx('off'), length: cfg.automod.profanity.custom.length, length2: cfg.automod.profanity.allow.length, v2: cfg.automod.links.enabled ? tx('on') : tx('off'), list: list(cfg.automod.links.allowDomains), list2: list(cfg.automod.links.allowInviteCodes), join: cfg.automod.punish.steps.map(stepLabel).join(' → ') }) },
          { name: tx('File permissions'), value: tx('Trusted people allowed: {v}\nFree extensions: {list}\nAllowed roles: {list2}\nAllowed channels: {list3}', { v: cfg.files.trustedFree !== false ? tx('yes') : tx('no'), list: list(cfg.files.allowExt || [], (x) => `.${x}`), list2: list(cfg.files.allowRoles || [], (id) => `<@&${id}>`), list3: list(cfg.files.allowChannels || [], (id) => `<#${id}>`) }) },
          { name: 'Anti-nuke', value: tx('Window {windowSec} s • Channel delete {channelDelete} • Role delete {roleDelete} • Ban {ban} • Kick {kick}\nOwner panic: {v} • Auto restore: {v2}', { windowSec: cfg.antinuke.windowSec, channelDelete: cfg.antinuke.thresholds.channelDelete, roleDelete: cfg.antinuke.thresholds.roleDelete, ban: cfg.antinuke.thresholds.ban, kick: cfg.antinuke.thresholds.kick, v: cfg.antinuke.ownerPanic ? tx('on') : tx('off'), v2: cfg.antinuke.autoRestore ? tx('on') : tx('off') }) },
          { name: tx('Raid / accounts'), value: tx('New account: <{minAccountAgeDays} days → {newAccountAction}\nRaid: {joinThreshold} people / {joinWindowSec} s\nVerification: {v}', { minAccountAgeDays: cfg.raid.minAccountAgeDays, newAccountAction: cfg.raid.newAccountAction, joinThreshold: cfg.raid.joinThreshold, joinWindowSec: cfg.raid.joinWindowSec, v: cfg.raid.unverifiedRoleId ? tx('set up') : tx('off') }) },
          { name: tx('Other'), value: tx('Night mode: {v}\nRisk: alert {alertAt} / containment {containAt}\nBackups: every {intervalHours} h, {keep} kept\nTrusted: {list}\nExempt roles: {list2}\nTemporary elevation role: {v2} • Quiz role: {v3}', { v: cfg.night.enabled ? `${cfg.night.start}–${cfg.night.end} (${cfg.night.tz})` : tx('off'), alertAt: cfg.risk.alertAt, containAt: cfg.risk.containAt, intervalHours: cfg.backup.intervalHours, keep: cfg.backup.keep, list: list(cfg.trusted, (id) => `<@${id}>`), list2: list(cfg.exemptRoles, (id) => `<@&${id}>`), v2: cfg.jit.roleId ? `<@&${cfg.jit.roleId}>` : '—', v3: cfg.quiz.roleId ? `<@&${cfg.quiz.roleId}>` : '—' }) },
        )
        .setFooter({ text: tx('Recovery settings: /recovery status • Other thresholds: /config value') });
      return respond(i, { embeds: [embed] });
    }

    if (!ctx.canAdmin(guild, i.user.id)) return respond(i, lock());

    if (sub === 'channel') {
      const type = i.options.getString('type', true);
      const ch = i.options.getChannel('channel');
      const names = { log: 'Log', alert: tx('Alert'), quarantine: tx('Quarantine'), watch: tx('Watch') };
      if (!ch) { cfg.channels[type] = null; return commit(i, tx('{v} channel', { v: names[type] }), tx('cleared')); }
      const me = guild.members.me;
      const perms = ch.permissionsFor(me);
      if (!perms || !perms.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) return respond(i, tx('❌ The bot cannot send messages/embeds in <#{chId}>. Fix the channel permissions first.', { chId: ch.id }));
      cfg.channels[type] = ch.id;
      return commit(i, tx('{v} channel', { v: names[type] }), `<#${ch.id}>`, 'info');
    }

    if (sub === 'trusted') {
      const u = i.options.getUser('user', true);
      const add = i.options.getString('action', true) === 'add';
      if (add) {
        if (u.bot) return respond(i, tx('❌ Bots cannot be added to the trusted list.'));
        if (cfg.trusted.includes(u.id)) return respond(i, tx('ℹ️ Already on the list.'));
        if (cfg.trusted.length >= 15) return respond(i, tx('❌ The trusted list can have at most 15 people (each one is an anti-nuke exemption).'));
        cfg.trusted.push(u.id);
        return commit(i, tx('Trusted list'), tx('<@{uId}> added (exempt from anti-nuke and moderation)', { uId: u.id }), 'high');
      }
      if (!cfg.trusted.includes(u.id)) return respond(i, tx('ℹ️ Already not on the list.'));
      cfg.trusted = cfg.trusted.filter((x) => x !== u.id);
      return commit(i, tx('Trusted list'), tx('<@{uId}> removed', { uId: u.id }), 'info');
    }

    if (sub === 'exempt-role') {
      const r = i.options.getRole('role', true);
      const add = i.options.getString('action', true) === 'add';
      if (r.id === guild.id) return respond(i, tx('❌ @everyone cannot be exempted.'));
      if (add) {
        if (cfg.exemptRoles.includes(r.id)) return respond(i, tx('ℹ️ Already exempt.'));
        if (cfg.exemptRoles.length >= 20) return respond(i, tx('❌ At most 20 exempt roles.'));
        cfg.exemptRoles.push(r.id);
        return commit(i, tx('Exempt role'), tx('<@&{rId}> added', { rId: r.id }), 'high');
      }
      cfg.exemptRoles = cfg.exemptRoles.filter((x) => x !== r.id);
      return commit(i, tx('Exempt role'), tx('<@&{rId}> removed', { rId: r.id }), 'info');
    }

    if (sub === 'file-allow') {
      const type = i.options.getString('type', true);
      const add = i.options.getString('action', true) === 'add';
      const key = { extension: 'allowExt', role: 'allowRoles', channel: 'allowChannels' }[type];
      const arr = (cfg.files[key] ||= []);
      let id; let shown; let max;
      if (type === 'extension') {
        id = String(i.options.getString('extension') || '').trim().toLowerCase().replace(/^\./, '');
        if (!/^[a-z0-9]{1,8}$/.test(id)) return respond(i, tx('❌ Enter the extension (e.g. `jar`). Letters/digits, at most 8 characters.'));
        shown = `.${id}`; max = 30;
      } else if (type === 'role') {
        const r = i.options.getRole('role');
        if (!r) return respond(i, tx('❌ Pick a role.'));
        if (r.id === guild.id) return respond(i, tx('❌ @everyone cannot be picked: use a free extension to open it to everyone.'));
        id = r.id; shown = `<@&${r.id}>`; max = 20;
      } else {
        const c = i.options.getChannel('channel');
        if (!c) return respond(i, tx('❌ Pick a channel.'));
        id = c.id; shown = `<#${c.id}>`; max = 20;
      }
      const names = { extension: tx('Free file extension'), role: tx('File-allowed role'), channel: tx('File-allowed channel') };
      if (add) {
        if (arr.includes(id)) return respond(i, tx('ℹ️ Already on the list.'));
        if (arr.length >= max) return respond(i, tx('❌ This list can hold at most {max} entries.', { max }));
        arr.push(id);
        return commit(i, names[type], tx('{shown} added (blocked file types are allowed in this scope and not scanned)', { shown }), 'high');
      }
      if (!arr.includes(id)) return respond(i, tx('ℹ️ Already not on the list.'));
      cfg.files[key] = arr.filter((x) => x !== id);
      return commit(i, names[type], tx('{shown} removed', { shown }), 'info');
    }

    if (sub === 'module') {
      const k = i.options.getString('name', true);
      const on = i.options.getBoolean('enabled', true);
      if (!(k in cfg.modules)) return respond(i, tx('❌ Unknown module.'));
      if (cfg.modules[k] === on) return respond(i, tx('ℹ️ {v} is already {v2}.', { v: tx(MODULE_LABELS[k]), v2: on ? tx('on') : tx('off') }));
      cfg.modules[k] = on;
      return commit(i, tx(MODULE_LABELS[k]), on ? tx('enabled') : tx('DISABLED'), on ? 'info' : 'high');
    }

    if (sub === 'link-allow') {
      const type = i.options.getString('type', true);
      const add = i.options.getString('action', true) === 'add';
      const raw = i.options.getString('value', true);
      const links = cfg.automod.links;
      const [arr, label, val] = type === 'invite'
        ? [links.allowInviteCodes, tx('Allowed invite code'), normInviteCode(raw)]
        : type === 'scam' ? [links.scamHosts, tx('Scam domain'), normDomain(raw)] : [links.allowDomains, tx('Allowed domain'), normDomain(raw)];
      if (!val) return respond(i, type === 'invite' ? tx('❌ Enter a valid invite code (e.g. `abc123` or `discord.gg/abc123`).') : tx('❌ Enter a valid domain (e.g. `youtube.com`).'));
      if (add) {
        if (arr.includes(val)) return respond(i, tx('ℹ️ Already on the list.'));
        if (arr.length >= 200) return respond(i, tx('❌ The list is full (200).'));
        arr.push(val);
        return commit(i, label, tx('`{val}` added', { val }), type === 'scam' ? 'info' : 'warn');
      }
      const idx = arr.indexOf(val);
      if (idx < 0) return respond(i, tx('ℹ️ Not on the list.'));
      arr.splice(idx, 1);
      return commit(i, label, tx('`{val}` removed', { val }), 'info');
    }

    if (sub === 'profanity-level') {
      const v = i.options.getString('level', true);
      if (v === 'off') { cfg.automod.profanity.enabled = false; return commit(i, 'Profanity filter', tx('DISABLED'), 'high'); }
      cfg.automod.profanity.enabled = true;
      cfg.automod.profanity.level = v;
      return commit(i, 'Profanity filter', tx('level: {v}', { v }), 'info');
    }

    if (sub === 'profanity-word') {
      const key = i.options.getString('list', true) === 'allow' ? 'allow' : 'custom';
      const add = i.options.getString('action', true) === 'add';
      const w = normWord(i.options.getString('word', true));
      if (!w) return respond(i, tx('❌ The word must be 2-30 characters; use only letters, digits, `*`, `_`, `-`.'));
      const arr = cfg.automod.profanity[key];
      if (add) {
        if (arr.includes(w)) return respond(i, tx('ℹ️ Already on the list.'));
        if (arr.length >= 300) return respond(i, tx('❌ The list is full (300).'));
        arr.push(w);
      } else {
        const idx = arr.indexOf(w);
        if (idx < 0) return respond(i, tx('ℹ️ Not on the list.'));
        arr.splice(idx, 1);
      }
      return commit(i, key === 'allow' ? tx('Profanity allow list') : tx('Custom blocked word'), `\`${w}\` ${add ? tx('added') : tx('removed')}`, 'info');
    }

    if (sub === 'night-mode') {
      const on = i.options.getBoolean('enabled');
      const st = i.options.getString('start');
      const en = i.options.getString('end');
      const tz = i.options.getString('timezone');
      const hhmm = /^([01]?\d|2[0-3]):[0-5]\d$/;
      const pad = (t) => t.padStart(5, '0');
      if (st && !hhmm.test(st)) return respond(i, tx('❌ The start time must be in `HH:MM` format (e.g. 01:00).'));
      if (en && !hhmm.test(en)) return respond(i, tx('❌ The end time must be in `HH:MM` format (e.g. 07:00).'));
      if (tz) { try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { return respond(i, tx('❌ Invalid time zone (e.g. `Europe/Istanbul`, `Asia/Baku`).')); } }
      if (on === null && !st && !en && !tz) return respond(i, tx('ℹ️ Enter at least one option.'));
      if (on !== null) cfg.night.enabled = on;
      if (st) cfg.night.start = pad(st);
      if (en) cfg.night.end = pad(en);
      if (tz) cfg.night.tz = tz;
      return commit(i, tx('Night mode'), cfg.night.enabled ? tx('on ({start}–{end}, {tz})', { start: cfg.night.start, end: cfg.night.end, tz: cfg.night.tz }) : tx('off'), cfg.night.enabled ? 'info' : 'warn');
    }

    if (sub === 'verification-role' || sub === 'quiz-role') {
      const r = i.options.getRole('role');
      const field = sub === 'quiz-role' ? ['quiz', 'roleId', tx('Quiz role')] : ['raid', 'verifiedRoleId', tx('Verified role')];
      if (!r) { cfg[field[0]][field[1]] = null; return commit(i, field[2], tx('unset')); }
      if (r.id === guild.id || r.managed) return respond(i, tx('❌ This role cannot be picked (@everyone or a bot/integration role).'));
      const crit = criticalList(r.permissions);
      if (crit.length) return respond(i, tx('❌ This role has critical permissions ({join}). Only ordinary staff roles can be picked so it cannot become a privilege-escalation path.', { join: crit.slice(0, 3).join(', ') }));
      if (!r.editable) return respond(i, tx('❌ This role is above the bot\'s role; the bot cannot give it. Move the bot\'s role up.'));
      cfg[field[0]][field[1]] = r.id;
      return commit(i, field[2], `<@&${r.id}>`, 'info');
    }

    if (sub === 'jit') {
      const role = i.options.getRole('role');
      const who = i.options.getUser('approver');
      const elig = i.options.getRole('eligible-role');
      const op = i.options.getString('action');
      const max = i.options.getInteger('max-hours');
      if (!role && !who && !elig && !max) return respond(i, tx('ℹ️ Enter at least one option.'));
      if ((who || elig) && !op) return respond(i, tx('❌ Pick an `action` (add/remove) for the approver/eligible role.'));
      const out = [];
      if (role) {
        if (role.id === guild.id || role.managed) return respond(i, tx('❌ This role cannot be picked.'));
        if (!role.editable) return respond(i, tx('❌ This role is above the bot\'s role; the bot cannot give/remove it.'));
        cfg.jit.roleId = role.id; out.push(tx('role <@&{roleId}>', { roleId: role.id }));
      }
      if (max) { cfg.jit.maxHours = max; out.push(tx('max {max} h', { max })); }
      if (who) {
        if (who.bot) return respond(i, tx('❌ A bot cannot be an approver.'));
        if (op === 'add') { if (!cfg.jit.approvers.includes(who.id)) cfg.jit.approvers.push(who.id); } else cfg.jit.approvers = cfg.jit.approvers.filter((x) => x !== who.id);
        out.push(tx('approver <@{whoId}> {v}', { whoId: who.id, v: op === 'add' ? tx('added') : tx('removed') }));
      }
      if (elig) {
        if (op === 'add') { if (!cfg.jit.eligible.includes(elig.id)) cfg.jit.eligible.push(elig.id); } else cfg.jit.eligible = cfg.jit.eligible.filter((x) => x !== elig.id);
        out.push(tx('eligible role <@&{eligId}> {v}', { eligId: elig.id, v: op === 'add' ? tx('added') : tx('removed') }));
      }
      return commit(i, tx('Temporary elevation'), out.join(', '), 'high');
    }

    if (sub === 'punishment') {
      const r = parseSteps(i.options.getString('steps', true));
      if (!r.ok) return respond(i, `❌ ${r.error}`);
      cfg.automod.punish.steps = r.steps;
      return commit(i, tx('Punishment steps'), r.steps.map(stepLabel).join(' → '), 'info');
    }

    if (sub === 'value') {
      const key = i.options.getString('key', true);
      const def = SCHEMA[key];
      if (!def) return respond(i, tx('❌ Unknown setting. Start typing to pick from the list (autocomplete will appear).'));
      const parsed = parseValue(def, i.options.getString('value', true));
      if (!parsed.ok) return respond(i, `❌ ${parsed.error}`);
      const cross = crossCheck(cfg, key, parsed.value);
      if (cross) return respond(i, `❌ ${cross}`);
      const before = getPath(cfg, key);
      if (before === parsed.value) return respond(i, tx('ℹ️ The value is already this.'));
      setPath(cfg, key, parsed.value);
      // Güvenliği gevşeten değişiklikler daha yüksek öncelikle bildirilir.
      const loosening = (def.t === 'bool' && parsed.value === false) || (def.t === 'enum' && key !== 'blocklist.action' && parsed.value === 'off');
      return commit(i, tx(def.label), `${String(before)} → **${String(parsed.value)}**`, loosening ? 'high' : 'warn');
    }
    return respond(i, tx('❌ Unknown subcommand.'));
  });

  ctx.router.autocomplete('config', async (i) => {
    const f = i.options.getFocused(true);
    const q = String(f.value || '').toLowerCase();
    if (f.name === 'key') {
      return Object.entries(SCHEMA)
        .filter(([k, d]) => !q || k.toLowerCase().includes(q) || tx(d.label).toLowerCase().includes(q))
        .map(([k, d]) => ({ name: truncate(`${tx(d.label)} — ${k}`, 100), value: k }));
    }
    if (f.name === 'value') {
      const def = SCHEMA[i.options.getString('key')];
      if (!def) return [];
      if (def.t === 'bool') return [{ name: tx('yes (enable)'), value: 'yes' }, { name: tx('no (disable)'), value: 'no' }];
      if (def.t === 'enum') return def.values.map((v) => ({ name: v, value: v }));
      return [{ name: tx('type a number between {min} and {max}', { min: def.min, max: def.max }), value: String(q && /^[\d.]+$/.test(q) ? q : def.min) }];
    }
    return [];
  });
}

module.exports = { name: 'settings', init, SCHEMA, parseValue, parseSteps, normDomain, normInviteCode, normWord, crossCheck, getPath, setPath, DEFAULTS };
