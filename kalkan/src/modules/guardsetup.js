'use strict';
const { tx } = require('../i18n');
// Guard Setup: a guided, button-driven setup panel for the security module, opened from /help (🛡️ Guard Setup).
// One Components-V2 container per page: banner (score ring + checklist, drawn by guard-card.mjs when available), six setup steps,
// protection-level presets with a preview, alert channel, core protections, chat filters, backups and a health check.
// Only the server owner / bot owner can change things (same people who may use the sensitive /config commands, plus the
// server owner); other staff see the panel read-only. Every change is written to the audit log and the alert channel.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, UserSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType,
  ContainerBuilder, TextDisplayBuilder, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, MediaGalleryBuilder,
  MediaGalleryItemBuilder, AttachmentBuilder, MessageFlags, PermissionFlagsBits,
} = require('discord.js');
const { respond, truncate, fmtDuration } = require('../util');
const { SCHEMA, getPath, setPath, normDomain, normInviteCode } = require('./settings');

/* ------------------------------------------------------------------ presets */
// Core protections every level keeps on (the panel never offers a level that switches the safety net off).
const CORE_MODULES = ['antinuke', 'raid', 'files', 'secrets', 'roleGuard', 'risk', 'autoBackup'];
const BASE = {
  'modules.antinuke': true, 'modules.automod': true, 'modules.raid': true, 'modules.files': true, 'modules.secrets': true,
  'modules.roleGuard': true, 'modules.risk': true, 'modules.autoBackup': true,
  'antinuke.autoRestore': true, 'antinuke.autoClean': true, 'antinuke.ownerPanic': true,
  'roleGuard.mode': 'revert', 'automod.links.enabled': true, 'automod.profanity.level': 'medium',
  'risk.alertAt': 40, 'risk.containAt': 70,
};
const PRESETS = {
  gentle: {
    ...BASE,
    'automod.profanity.enabled': false, 'automod.links.blockInvites': false, 'automod.links.newMemberHours': 0, 'automod.links.smart': true,
    'automod.ads.enabled': false, 'automod.spam.enabled': false,
    'raid.minAccountAgeDays': 3, 'raid.newAccountAction': 'flag', 'raid.joinThreshold': 8,
    'antinuke.thresholds.channelDelete': 3, 'antinuke.thresholds.roleDelete': 3, 'antinuke.thresholds.ban': 3, 'antinuke.thresholds.kick': 4,
    'files.newMemberArchiveHours': 72,
  },
  balanced: {
    ...BASE,
    'automod.profanity.enabled': false, 'automod.links.blockInvites': true, 'automod.links.newMemberHours': 0, 'automod.links.smart': true,
    'automod.ads.enabled': false, 'automod.spam.enabled': true,
    'raid.minAccountAgeDays': 3, 'raid.newAccountAction': 'flag', 'raid.joinThreshold': 8,
    'antinuke.thresholds.channelDelete': 3, 'antinuke.thresholds.roleDelete': 3, 'antinuke.thresholds.ban': 3, 'antinuke.thresholds.kick': 4,
    'files.newMemberArchiveHours': 72,
  },
  strict: {
    ...BASE,
    'automod.profanity.enabled': true, 'automod.links.blockInvites': true, 'automod.links.newMemberHours': 24, 'automod.links.smart': false,
    'automod.ads.enabled': true, 'automod.spam.enabled': true,
    'raid.minAccountAgeDays': 7, 'raid.newAccountAction': 'timeout', 'raid.joinThreshold': 6,
    'antinuke.thresholds.channelDelete': 2, 'antinuke.thresholds.roleDelete': 2, 'antinuke.thresholds.ban': 2, 'antinuke.thresholds.kick': 3,
    'risk.alertAt': 35, 'risk.containAt': 60,
    'files.newMemberArchiveHours': 168,
  },
};
const PRESET_ORDER = ['gentle', 'balanced', 'strict'];
const RANK = { gentle: 0, balanced: 1, strict: 2 };

const presetName = (id) => ({ gentle: tx('Gentle'), balanced: tx('Balanced'), strict: tx('Strict'), custom: tx('Custom') }[id] || tx('Custom'));
const presetBlurb = (id) => ({
  gentle: tx('Threat protection only. Chat filters stay off. Best for small, trusted communities.'),
  balanced: tx('Threat protection plus the spam and invite-link filters. Good for most servers.'),
  strict: tx('Everything on: profanity, ads, spam and links, tight raid limits. Best for large public servers.'),
}[id]);

// Which direction is "stricter" for a setting (used to tell whether a preset loosens protection).
const ORDERED = { 'raid.newAccountAction': ['off', 'flag', 'timeout', 'kick'], 'automod.profanity.level': ['light', 'medium', 'strict'], 'roleGuard.mode': ['off', 'revert'] };
const LOWER_IS_STRICTER = (k) => k.startsWith('antinuke.thresholds.') || k === 'raid.joinThreshold' || k === 'risk.alertAt' || k === 'risk.containAt';
function strictness(key, v) {
  if (key === 'automod.links.smart') return v ? 0 : 1; // smart link check lets verified unknown links through: OFF is the stricter side
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (ORDERED[key]) return ORDERED[key].indexOf(v);
  if (typeof v === 'number') return LOWER_IS_STRICTER(key) ? -v : v;
  return 0;
}

function detectProfile(cfg) {
  for (const id of PRESET_ORDER) if (Object.entries(PRESETS[id]).every(([k, v]) => getPath(cfg, k) === v)) return id;
  return 'custom';
}
function diffPreset(cfg, id) {
  return Object.entries(PRESETS[id]).filter(([k, v]) => getPath(cfg, k) !== v).map(([key, to]) => ({ key, from: getPath(cfg, key), to }));
}
function applyPreset(cfg, id) {
  const changes = diffPreset(cfg, id);
  for (const c of changes) setPath(cfg, c.key, c.to);
  cfg.setup = cfg.setup || {};
  cfg.setup.profile = id;
  cfg.setup.at = Date.now();
  return changes;
}
const isLooser = (c) => strictness(c.key, c.to) < strictness(c.key, c.from);

/* ------------------------------------------------------------------ labels */
const MODS = () => [
  ['antinuke', tx('Anti-nuke'), tx('Stops mass deletions, bans and kicks and restores what was lost.')],
  ['raid', tx('Raid/new account'), tx('Catches join floods and very new accounts.')],
  ['files', tx('File protection'), tx('Blocks dangerous files before anyone opens them.')],
  ['secrets', tx('Token/secret protection'), tx('Deletes leaked tokens and passwords from chat.')],
  ['roleGuard', tx('Role guard'), tx('Reverts sneaky permission and role changes.')],
  ['risk', tx('Risk score'), tx('Scores suspicious members and reacts to them.')],
  ['autoBackup', tx('Automatic backup'), tx('Saves roles and channels on a schedule.')],
  ['automod', tx('Automatic moderation'), tx('Runs the chat filters you pick on the next page.')],
  ['honeypot', tx('Honeypot'), tx('A trap channel: whoever writes in it is caught.')],
  ['watchlist', tx('User watchlist'), tx('Keeps a closer eye on reported members.')],
  ['blocklist', tx('Blocklist'), tx('Acts on joiners known from other servers.')],
  ['weeklyReport', tx('Weekly report'), tx('A short security summary once a week.')],
];
const KEY_LABEL = (key) => {
  if (key.startsWith('modules.')) { const m = MODS().find((x) => x[0] === key.slice(8)); return m ? m[1] : key; }
  if (SCHEMA[key]) return tx(SCHEMA[key].label);
  if (key === 'automod.profanity.level') return tx('Profanity filter level');
  return key;
};
const showVal = (v) => (v === true ? tx('on') : v === false ? tx('off') : String(v));

const FILTERS = () => [
  ['profanity', tx('Profanity filter'), tx('Removes swear words and insults.')],
  ['links', tx('Link filter'), tx('Blocks scam links and unknown sites.')],
  ['invites', tx('Block other servers\' invites'), tx('Deletes Discord invites that are not yours.')],
  ['ads', tx('Advertising filter'), tx('Removes server and shop advertising.')],
  ['spam', tx('Spam/flood filter'), tx('Stops floods, repeats, mention spam and caps.')],
];
const FILTER_PATH = { profanity: 'automod.profanity.enabled', links: 'automod.links.enabled', invites: 'automod.links.blockInvites', ads: 'automod.ads.enabled', spam: 'automod.spam.enabled' };
const filterOn = (cfg, id) => !!getPath(cfg, FILTER_PATH[id]);

const TEXTY = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const PAGES = ['home', 'level', 'chan', 'core', 'filters', 'backup', 'health', 'ex', 'exr', 'exc', 'exl', 'exf', 'ext'];
// Exemption limits (same caps as the /config commands) and the channel types a staff member can exempt (a category covers all channels in it).
const EX_MAX = { roles: 20, channels: 20, trusted: 15, linkRoles: 20, linkChannels: 20, fileRoles: 20, fileChannels: 20, domains: 200, ext: 30 };
const EX_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildVoice, ChannelType.GuildStageVoice, ChannelType.GuildCategory];
// Link types a "may post links" role/channel is allowed to post. Scam, executable, IP and look-alike links stay blocked for everybody.
const mention = { role: (id) => `<@&${id}>`, channel: (id) => `<#${id}>`, user: (id) => `<@${id}>` };
const listOf = (ids, kind, max = 4) => (ids.length ? `${ids.slice(0, max).map(mention[kind]).join(' ')}${ids.length > max ? ` +${ids.length - max}` : ''}` : '—');

/* ------------------------------------------------------------------ builders */
const td = (s) => new TextDisplayBuilder().setContent(truncate(String(s), 1800));
const sep = (big = false) => new SeparatorBuilder().setDivider(true).setSpacing(big ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
const btn = (id, label, style = ButtonStyle.Secondary, o = {}) => {
  const b = new ButtonBuilder().setCustomId(id).setStyle(style);
  if (label) b.setLabel(label);
  if (o.emoji) b.setEmoji(o.emoji);
  if (o.disabled) b.setDisabled(true);
  return b;
};
const row = (...c) => new ActionRowBuilder().addComponents(...c);

function init(ctx) {
  const { log } = ctx;

  /* ---------------------------------------------------------------- permissions */
  const canEdit = (i) => !!i.guild && (i.guild.ownerId === i.user.id || ctx.canAdmin(i.guild, i.user.id));
  const canView = (i) => canEdit(i) || ctx.isTrusted(i.guild, i.user.id) || !!(i.memberPermissions && i.memberPermissions.has(PermissionFlagsBits.ManageGuild));

  /* ---------------------------------------------------------------- state */
  async function steps(guild, cfg) {
    const p = ctx.status ? await ctx.status.posture(guild).catch(() => null) : null;
    const last = ctx.backup ? ctx.backup.list(guild.id).slice(-1)[0] : null;
    const prof = detectProfile(cfg);
    const coreOn = CORE_MODULES.filter((m) => cfg.modules[m]).length;
    const filtersOn = FILTERS().filter(([id]) => filterOn(cfg, id)).length;
    const chanId = cfg.channels.alert || cfg.channels.log;
    const recent = !!last && Date.now() - last.at < Math.max(cfg.backup.intervalHours, 1) * 3 * 3600e3;
    const list = [
      { id: 'level', label: tx('Protection level'), done: !!(cfg.setup && cfg.setup.profile), detail: cfg.setup && cfg.setup.profile ? (prof === 'custom' ? tx('Custom (changed after setup)') : presetName(prof)) : tx('Not chosen yet') },
      { id: 'chan', label: tx('Alert channel'), done: !!chanId, detail: chanId ? `<#${chanId}>` : tx('No private channel for alerts yet') },
      { id: 'core', label: tx('Core protections'), done: coreOn === CORE_MODULES.length, detail: tx('{on} of {total} on', { on: coreOn, total: CORE_MODULES.length }) },
      { id: 'filters', label: tx('Chat filters'), done: filtersOn > 0, detail: filtersOn ? tx('{n} of {total} filters on', { n: filtersOn, total: FILTERS().length }) : tx('All filters off') },
      { id: 'backup', label: tx('Backups'), done: recent, detail: last ? tx('Last backup {ago} ago', { ago: fmtDuration(Date.now() - last.at) }) : tx('No backup yet') },
      { id: 'health', label: tx('Health check'), done: !!p && p.score >= 75, detail: p ? tx('Score {score}/100', { score: p.score }) : tx('Not checked') },
    ];
    return { list, posture: p, profile: prof, doneCount: list.filter((s) => s.done).length };
  }
  const gradeOf = (s) => (s >= 90 ? 'strong' : s >= 75 ? 'good' : s >= 55 ? 'medium' : 'weak');
  const headlineOf = (g) => ({ strong: tx('Fortress mode'), good: tx('Well protected'), medium: tx('Getting there'), weak: tx('Needs attention') }[g]);

  async function banner(guild, st) {
    const f = globalThis.__guardCard;
    if (typeof f !== 'function' || !st.posture) return null;
    let timer;
    try {
      const g = gradeOf(st.posture.score);
      const data = {
        score: st.posture.score, grade: g, headline: headlineOf(g),
        sub: tx('{done} of {total} setup steps done', { done: st.doneCount, total: st.list.length }),
        kicker: tx('GUARD SETUP'), scoreLabel: tx('SECURITY SCORE'), levelLabel: tx('PROTECTION LEVEL'),
        level: presetName(st.profile), guildName: guild.name, steps: st.list.map((s) => ({ label: s.label, done: s.done })),
      };
      const buf = await Promise.race([f(data), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), 6000); if (timer.unref) timer.unref(); })]);
      return Buffer.isBuffer(buf) ? buf : null;
    } catch (e) {
      log.warn('guard card failed:', e && e.message);
      return null;
    } finally { clearTimeout(timer); }
  }

  /* ---------------------------------------------------------------- pages */
  const nav = (uid, ...extra) => row(btn(`gs:go:${uid}:home`, tx('Overview'), ButtonStyle.Secondary, { emoji: '🏠' }), ...extra);
  const notice = (n) => (n ? td(`> ${n}`) : null);

  function frame(parts, { image = false } = {}) {
    const c = new ContainerBuilder();
    if (image) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://guard.png')));
    for (const p of parts.filter(Boolean)) {
      if (p instanceof TextDisplayBuilder) c.addTextDisplayComponents(p);
      else if (p instanceof SeparatorBuilder) c.addSeparatorComponents(p);
      else if (p instanceof SectionBuilder) c.addSectionComponents(p);
      else if (p instanceof ActionRowBuilder) c.addActionRowComponents(p);
    }
    return c;
  }

  async function pageHome(i, st, o, hasImage) {
    const uid = i.user.id;
    const parts = [];
    if (!hasImage) parts.push(td(`## 🛡️ ${tx('Guard Setup')}\n${st.posture ? tx('Security score **{score}/100** — {done} of {total} steps done.', { score: st.posture.score, done: st.doneCount, total: st.list.length }) : tx('{done} of {total} steps done.', { done: st.doneCount, total: st.list.length })}`));
    parts.push(notice(o.notice));
    if (!o.edit) parts.push(td(`> ${tx('🔒 View only. The server owner (or the bot owner) can change these settings.')}`));
    parts.push(td(`-# ${tx('Tap a step to set it up. Everything can be changed again at any time.')}`), sep());
    for (const s of st.list) {
      const label = s.id === 'health' ? tx('Run') : s.done ? tx('Edit') : tx('Set up');
      parts.push(new SectionBuilder()
        .addTextDisplayComponents(td(`${s.done ? '✅' : '⬜'} **${s.label}**\n-# ${s.detail}`))
        .setButtonAccessory(btn(`gs:go:${uid}:${s.id}`, label, s.done ? ButtonStyle.Secondary : ButtonStyle.Primary)));
    }
    parts.push(sep(), new SectionBuilder()
      .addTextDisplayComponents(td(`🎟️ **${tx('Exemptions')}**\n-# ${tx('Let staff, channels, links and files through, without switching a filter off.')}`))
      .setButtonAccessory(btn(`gs:exo:${uid}`, tx('Open'), ButtonStyle.Secondary)));
    if (ctx.notice && o.edit) {
      parts.push(sep(), new SectionBuilder()
        .addTextDisplayComponents(td(`🔔 **${tx('Owner alerts')}**\n-# ${tx('Get security alerts by direct message: choose detail and topics.')}`))
        .setButtonAccessory(btn(`nt:open:${i.guild.id}:gs`, tx('Open'), ButtonStyle.Secondary)));
    }
    parts.push(sep(), row(btn(`gh:h:${uid}`, tx('Back to /help'), ButtonStyle.Secondary, { emoji: '↩️' })));
    return frame(parts, { image: hasImage });
  }

  function pageLevel(i, st, o) {
    const uid = i.user.id;
    const cfg = ctx.gcfg(i.guild.id);
    const cur = st.profile;
    const parts = [td(`## 🎚️ ${tx('Protection level')}`), notice(o.notice)];
    if (o.preview) {
      const changes = diffPreset(cfg, o.preview);
      const loosen = changes.some(isLooser);
      const lines = changes.slice(0, 12).map((c) => `${isLooser(c) ? '🔻' : '🔺'} **${truncate(KEY_LABEL(c.key), 48)}**: ${showVal(c.from)} → **${showVal(c.to)}**`);
      parts.push(
        td(`**${presetName(o.preview)}** — ${presetBlurb(o.preview)}`), sep(),
        td(changes.length
          ? `${tx('{n} settings will change:', { n: changes.length })}\n${lines.join('\n')}${changes.length > 12 ? `\n… +${changes.length - 12}` : ''}${loosen ? `\n\n${tx('⚠️ Some of these settings make protection looser.')}` : ''}`
          : tx('Nothing to change: your settings already match this level.')),
        sep(),
        row(
          btn(`gs:lvlok:${uid}:${o.preview}`, changes.length ? tx('Apply') : tx('Mark as chosen'), ButtonStyle.Success, { disabled: !o.edit }),
          btn(`gs:go:${uid}:level`, tx('Cancel'), ButtonStyle.Secondary),
        ));
      return frame(parts);
    }
    parts.push(td(`${tx('Current level: **{level}**', { level: presetName(cur) })}${cur === 'custom' ? `\n-# ${tx('You changed individual settings, so no preset matches exactly.')}` : ''}`), sep());
    for (const id of PRESET_ORDER) parts.push(td(`${id === cur ? '🟢' : '⚪'} **${presetName(id)}**${id === 'balanced' ? ` ${tx('(recommended)')}` : ''}\n-# ${presetBlurb(id)}`));
    parts.push(sep(), row(new StringSelectMenuBuilder().setCustomId(`gs:lvl:${uid}`).setPlaceholder(tx('Pick a level to preview…')).setDisabled(!o.edit)
      .addOptions(PRESET_ORDER.map((id) => ({ label: presetName(id), value: id, description: truncate(presetBlurb(id), 100), default: id === cur })))), nav(uid));
    return frame(parts);
  }

  function pageChan(i, st, o) {
    const uid = i.user.id;
    const cfg = ctx.gcfg(i.guild.id);
    const cur = cfg.channels.alert || cfg.channels.log;
    const sel = new ChannelSelectMenuBuilder().setCustomId(`gs:ch:${uid}`).setPlaceholder(tx('Pick an existing channel…'))
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(1).setMaxValues(1).setDisabled(!o.edit);
    const curCh = cur && i.guild.channels.cache.get(cur);
    if (curCh && TEXTY.includes(curCh.type)) sel.setDefaultChannels(cur); // a deleted / wrong-type default would make Discord reject the whole message
    return frame([
      td(`## 📣 ${tx('Alert channel')}`), notice(o.notice),
      td(`${tx('Raids, nukes and blocked threats are reported here. Pick a channel that **only staff can see**.')}\n${cur ? tx('Now: <#{id}>', { id: cur }) : tx('Now: not set')}`), sep(),
      row(sel),
      row(
        btn(`gs:mkch:${uid}`, tx('Create private #guard-logs'), ButtonStyle.Success, { emoji: '✨', disabled: !o.edit }),
        btn(`gs:chx:${uid}`, tx('Clear'), ButtonStyle.Danger, { disabled: !o.edit || !cur }),
        btn(`gs:go:${uid}:home`, tx('Overview'), ButtonStyle.Secondary, { emoji: '🏠' }),
      ),
    ]);
  }

  function pageCore(i, st, o) {
    const uid = i.user.id;
    const cfg = ctx.gcfg(i.guild.id);
    const mods = MODS();
    const lines = mods.map(([k, label, what]) => `${cfg.modules[k] ? '🟢' : '🔴'} **${label}** — ${what}`);
    const sel = new StringSelectMenuBuilder().setCustomId(`gs:mod:${uid}`).setPlaceholder(tx('Choose what stays on…')).setMinValues(0).setMaxValues(mods.length).setDisabled(!o.edit)
      .addOptions(mods.map(([k, label]) => ({ label, value: k, default: !!cfg.modules[k] })));
    return frame([
      td(`## 🧱 ${tx('Core protections')}`), notice(o.notice),
      td(lines.join('\n')), sep(),
      row(sel),
      row(btn(`gs:coreon:${uid}`, tx('Turn all core protections on'), ButtonStyle.Success, { disabled: !o.edit || CORE_MODULES.every((m) => cfg.modules[m]) }), btn(`gs:go:${uid}:home`, tx('Overview'), ButtonStyle.Secondary, { emoji: '🏠' })),
    ]);
  }

  function pageFilters(i, st, o) {
    const uid = i.user.id;
    const cfg = ctx.gcfg(i.guild.id);
    const fl = FILTERS();
    const lines = fl.map(([id, label, what]) => `${filterOn(cfg, id) ? '🟢' : '⚪'} **${label}** — ${what}`);
    const sel = new StringSelectMenuBuilder().setCustomId(`gs:flt:${uid}`).setPlaceholder(tx('Choose the filters to run…')).setMinValues(0).setMaxValues(fl.length).setDisabled(!o.edit)
      .addOptions(fl.map(([id, label]) => ({ label, value: id, default: filterOn(cfg, id) })));
    const lvl = cfg.automod.profanity.level;
    const prof = new StringSelectMenuBuilder().setCustomId(`gs:prof:${uid}`).setPlaceholder(tx('Profanity strength…')).setDisabled(!o.edit)
      .addOptions([['light', tx('Light: severe profanity only')], ['medium', tx('Medium: recommended')], ['strict', tx('Strict: includes insults')]].map(([v, l]) => ({ label: l, value: v, default: v === lvl })));
    return frame([
      td(`## 🧹 ${tx('Chat filters')}`), notice(o.notice),
      td(`${lines.join('\n')}\n-# ${tx('Warnings and punishments follow /config punishment. Staff and trusted people are never filtered.')}`), sep(),
      row(sel), row(prof), nav(uid),
    ]);
  }

  function pageBackup(i, st, o) {
    const uid = i.user.id;
    const cfg = ctx.gcfg(i.guild.id);
    const list = ctx.backup ? ctx.backup.list(i.guild.id) : [];
    const last = list.slice(-1)[0];
    const body = last
      ? tx('Last backup: <t:{at}:R> — {roles} roles, {channels} channels.\n{n} kept • automatic: {auto}', { at: Math.floor(last.at / 1000), roles: last.roles, channels: last.channels, n: list.length, auto: cfg.modules.autoBackup ? tx('every {h} h', { h: cfg.backup.intervalHours }) : tx('off') })
      : tx('There is no backup yet. A backup lets Gigglo rebuild your roles and channels after an attack.');
    return frame([
      td(`## 💾 ${tx('Backups')}`), notice(o.notice), td(body), sep(),
      row(btn(`gs:bk:${uid}`, tx('Back up now'), ButtonStyle.Success, { emoji: '💾', disabled: !o.edit || !ctx.backup }), btn(`gs:go:${uid}:home`, tx('Overview'), ButtonStyle.Secondary, { emoji: '🏠' })),
    ]);
  }

  function pageHealth(i, st, o) {
    const uid = i.user.id;
    const p = st.posture;
    const g = p ? gradeOf(p.score) : 'weak';
    const bad = p ? p.checks.filter((c) => !c.ok).sort((a, b) => b.w - a.w) : [];
    const head = p ? tx('Security score **{score}/100** — {label}', { score: p.score, label: headlineOf(g) }) : tx('The health check could not run right now.');
    const body = p
      ? (bad.length ? bad.slice(0, 5).map((c) => `❌ **${truncate(c.name, 60)}**\n-# ${truncate(c.tip, 220)}`).join('\n') : tx('Everything I checked looks fine. 🎉'))
      : '';
    return frame([
      td(`## 🩺 ${tx('Health check')}`), notice(o.notice), td(head), sep(), td(body || '—'),
      bad.length > 5 ? td(`-# ${tx('{n} more findings — see /security for the full list.', { n: bad.length - 5 })}`) : null, sep(),
      row(btn(`gs:chk:${uid}`, tx('Check again'), ButtonStyle.Primary, { emoji: '🔄' }), btn(`gs:go:${uid}:home`, tx('Overview'), ButtonStyle.Secondary, { emoji: '🏠' })),
    ]);
  }

  /* ---------------------------------------------------------------- exemptions */
  const exState = (cfg) => ({
    roles: cfg.exemptRoles || [], channels: cfg.exemptChannels || [],
    linkRoles: cfg.automod.links.allowRoles || [], linkChannels: cfg.automod.links.allowChannels || [],
    domains: cfg.automod.links.allowDomains || [], invites: cfg.automod.links.allowInviteCodes || [],
    fileRoles: cfg.files.allowRoles || [], fileChannels: cfg.files.allowChannels || [], fileExt: cfg.files.allowExt || [],
    trusted: cfg.trusted || [],
  });

  async function exBanner(guild, cfg) {
    const f = globalThis.__exemptCard;
    if (typeof f !== 'function') return null;
    const e = exState(cfg);
    let timer;
    try {
      const data = {
        kicker: tx('EXEMPTIONS'), headline: tx('Who skips which filter'), sub: tx('Roles, channels, links and files you let through'),
        guildName: guild.name, always: tx('Scam links, executable files and leaked tokens are always caught'),
        tiles: [
          { key: 'roles', label: tx('Roles'), count: e.roles.length },
          { key: 'channels', label: tx('Channels'), count: e.channels.length },
          { key: 'links', label: tx('Links'), count: e.linkRoles.length + e.linkChannels.length + e.domains.length + e.invites.length },
          { key: 'files', label: tx('Files'), count: e.fileRoles.length + e.fileChannels.length + e.fileExt.length },
          { key: 'trusted', label: tx('Trusted'), count: e.trusted.length },
        ],
      };
      const buf = await Promise.race([f(data), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), 6000); if (timer.unref) timer.unref(); })]);
      return Buffer.isBuffer(buf) ? buf : null;
    } catch (e2) {
      log.warn('exemption card failed:', e2 && e2.message);
      return null;
    } finally { clearTimeout(timer); }
  }

  const exBack = (uid, ...extra) => row(...extra, btn(`gs:go:${uid}:ex`, tx('Exemptions'), ButtonStyle.Secondary, { emoji: '🎟️' }));
  const exSection = (uid, page, emoji, title, body, label) => new SectionBuilder()
    .addTextDisplayComponents(td(`${emoji} **${title}**\n${body}`))
    .setButtonAccessory(btn(`gs:go:${uid}:${page}`, label, ButtonStyle.Secondary));
  const onOff = (v) => (v ? tx('on') : tx('off'));

  function pageEx(i, st, o, hasImage) {
    const uid = i.user.id;
    const e = exState(ctx.gcfg(i.guild.id));
    const parts = [];
    if (!hasImage) parts.push(td(`## 🎟️ ${tx('Exemptions')}`));
    parts.push(notice(o.notice));
    if (!o.edit) parts.push(td(`> ${LOCK()}`));
    parts.push(
      td(`${tx('Pick who and where Gigglo looks the other way. Nothing here switches a protection off for everybody.')}\n-# ${tx('Scam links, executable files and leaked tokens are caught even for exempt members.')}`), sep(),
      exSection(uid, 'exr', '🎭', tx('Exempt roles'), `${listOf(e.roles, 'role')}\n-# ${tx('Skip every chat filter (links, invites, ads, profanity, spam).')}`, tx('Edit')),
      exSection(uid, 'exc', '📍', tx('Exempt channels'), `${listOf(e.channels, 'channel')}\n-# ${tx('No chat filters in these channels or categories.')}`, tx('Edit')),
      exSection(uid, 'exl', '🔗', tx('Link permissions'), `${tx('{roles} roles • {channels} channels • {domains} sites • {invites} invites', { roles: e.linkRoles.length, channels: e.linkChannels.length, domains: e.domains.length, invites: e.invites.length })}\n-# ${tx('May post links, but every other filter still applies.')}`, tx('Edit')),
      exSection(uid, 'exf', '📎', tx('File permissions'), `${tx('{roles} roles • {channels} channels • {ext} file types', { roles: e.fileRoles.length, channels: e.fileChannels.length, ext: e.fileExt.length })}\n-# ${tx('May post file types that are normally blocked.')}`, tx('Edit')),
      exSection(uid, 'ext', '⭐', tx('Trusted people'), `${listOf(e.trusted, 'user')}\n-# ${tx('Skip all filters and anti-nuke. Keep this list tiny.')}`, tx('Edit')),
      sep(), nav(uid, btn(`gh:h:${uid}`, tx('Back to /help'), ButtonStyle.Secondary, { emoji: '↩️' })));
    return frame(parts, { image: hasImage });
  }

  function pageExr(i, st, o) {
    const uid = i.user.id;
    const cfg = ctx.gcfg(i.guild.id);
    const ids = (cfg.exemptRoles || []).filter((r) => i.guild.roles.cache.has(r));
    const sel = new RoleSelectMenuBuilder().setCustomId(`gs:exr:${uid}`).setPlaceholder(tx('Pick the exempt roles…')).setMinValues(0).setMaxValues(EX_MAX.roles).setDisabled(!o.edit);
    if (ids.length) sel.setDefaultRoles(...ids.slice(0, EX_MAX.roles));
    return frame([
      td(`## 🎭 ${tx('Exempt roles')}`), notice(o.notice),
      td(`${tx('Members with one of these roles skip the chat filters (links, invites, ads, profanity, spam) and the AI guard. Good for moderators.')}\n${tx('Now: {list}', { list: listOf(cfg.exemptRoles || [], 'role', 8) })}\n-# ${tx('Pick up to {n}. Scam links, executable files and leaked tokens are still caught.', { n: EX_MAX.roles })}`), sep(),
      row(sel), exBack(uid),
    ]);
  }

  function chanSelect(i, id, ids, placeholder, max, o) {
    const sel = new ChannelSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).setChannelTypes(...EX_CHANNEL_TYPES).setMinValues(0).setMaxValues(max).setDisabled(!o.edit);
    // a deleted / wrong-type default would make Discord reject the whole message
    const ok = ids.filter((c) => { const ch = i.guild.channels.cache.get(c); return ch && EX_CHANNEL_TYPES.includes(ch.type); }).slice(0, max);
    if (ok.length) sel.setDefaultChannels(...ok);
    return sel;
  }

  function pageExc(i, st, o) {
    const uid = i.user.id;
    const cfg = ctx.gcfg(i.guild.id);
    return frame([
      td(`## 📍 ${tx('Exempt channels')}`), notice(o.notice),
      td(`${tx('The chat filters are off in these channels. Pick a category to cover every channel in it, threads included.')}\n${tx('Now: {list}', { list: listOf(cfg.exemptChannels || [], 'channel', 8) })}\n-# ${tx('Pick up to {n}. Scam links, executable files and leaked tokens are still caught. File rules have their own channel list.', { n: EX_MAX.channels })}`), sep(),
      row(chanSelect(i, `gs:exc:${uid}`, cfg.exemptChannels || [], tx('Pick the exempt channels…'), EX_MAX.channels, o)), exBack(uid),
    ]);
  }

  function pageExl(i, st, o) {
    const uid = i.user.id;
    const cfg = ctx.gcfg(i.guild.id);
    const e = exState(cfg);
    const lk = cfg.automod.links;
    const roles = e.linkRoles.filter((r) => i.guild.roles.cache.has(r));
    const rsel = new RoleSelectMenuBuilder().setCustomId(`gs:lkrole:${uid}`).setPlaceholder(tx('Roles that may post links…')).setMinValues(0).setMaxValues(EX_MAX.linkRoles).setDisabled(!o.edit);
    if (roles.length) rsel.setDefaultRoles(...roles.slice(0, EX_MAX.linkRoles));
    const entries = [...e.domains.map((d) => ({ label: truncate(d, 90), value: `d:${d}`, description: tx('Allowed site') })), ...e.invites.map((c) => ({ label: truncate(c, 90), value: `i:${c}`, description: tx('Allowed invite code') }))].slice(0, 25);
    const parts = [
      td(`## 🔗 ${tx('Link permissions')}`), notice(o.notice),
      td(`${tx('Staff roles and channels that may post links. Every other filter (profanity, spam, ads) still applies to them.')}\n${tx('Roles: {list}', { list: listOf(e.linkRoles, 'role', 8) })}\n${tx('Channels: {list}', { list: listOf(e.linkChannels, 'channel', 8) })}`),
      td(`${tx('Allowed sites: {list}', { list: e.domains.length ? truncate(e.domains.slice(0, 8).map((d) => `\`${d}\``).join(' ') + (e.domains.length > 8 ? ` +${e.domains.length - 8}` : ''), 400) : '—' })}\n${tx('Allowed invites: {list}', { list: e.invites.length ? truncate(e.invites.slice(0, 8).map((d) => `\`${d}\``).join(' ') + (e.invites.length > 8 ? ` +${e.invites.length - 8}` : ''), 400) : '—' })}\n-# ${tx('Well-known sites: {a} • Smart link check: {b}', { a: onOff(lk.builtinAllow !== false), b: onOff(lk.smart !== false) })}`), sep(),
      row(rsel),
      row(chanSelect(i, `gs:lkchan:${uid}`, e.linkChannels, tx('Channels where links are fine…'), EX_MAX.linkChannels, o)),
    ];
    if (entries.length) parts.push(row(new StringSelectMenuBuilder().setCustomId(`gs:lkdel:${uid}`).setPlaceholder(tx('Remove a site or invite…')).setDisabled(!o.edit).addOptions(entries)));
    parts.push(row(
      btn(`gs:lkadd:${uid}:domain`, tx('Add site'), ButtonStyle.Success, { emoji: '➕', disabled: !o.edit }),
      btn(`gs:lkadd:${uid}:invite`, tx('Add invite'), ButtonStyle.Success, { emoji: '✉️', disabled: !o.edit }),
      btn(`gs:lkbi:${uid}`, tx('Well-known sites'), lk.builtinAllow !== false ? ButtonStyle.Primary : ButtonStyle.Secondary, { disabled: !o.edit }),
      btn(`gs:lksm:${uid}`, tx('Smart check'), lk.smart !== false ? ButtonStyle.Primary : ButtonStyle.Secondary, { disabled: !o.edit }),
      btn(`gs:go:${uid}:ex`, tx('Exemptions'), ButtonStyle.Secondary, { emoji: '🎟️' }),
    ));
    return frame(parts);
  }

  function pageExf(i, st, o) {
    const uid = i.user.id;
    const cfg = ctx.gcfg(i.guild.id);
    const e = exState(cfg);
    const roles = e.fileRoles.filter((r) => i.guild.roles.cache.has(r));
    const rsel = new RoleSelectMenuBuilder().setCustomId(`gs:fkrole:${uid}`).setPlaceholder(tx('Roles that may post any file…')).setMinValues(0).setMaxValues(EX_MAX.fileRoles).setDisabled(!o.edit);
    if (roles.length) rsel.setDefaultRoles(...roles.slice(0, EX_MAX.fileRoles));
    const parts = [
      td(`## 📎 ${tx('File permissions')}`), notice(o.notice),
      td(`${tx('Who may post file types that are normally blocked (for example .jar for plugin developers). These files are not scanned, so keep the lists short.')}\n${tx('Roles: {list}', { list: listOf(e.fileRoles, 'role', 8) })}\n${tx('Channels: {list}', { list: listOf(e.fileChannels, 'channel', 8) })}\n${tx('Free file types: {list}', { list: e.fileExt.length ? e.fileExt.slice(0, 12).map((x) => `\`.${x}\``).join(' ') + (e.fileExt.length > 12 ? ` +${e.fileExt.length - 12}` : '') : '—' })}\n-# ${tx('Trusted people may post any file: {v}', { v: onOff(cfg.files.trustedFree !== false) })}`), sep(),
      row(rsel),
      row(chanSelect(i, `gs:fkchan:${uid}`, e.fileChannels, tx('Channels where any file is fine…'), EX_MAX.fileChannels, o)),
    ];
    if (e.fileExt.length) parts.push(row(new StringSelectMenuBuilder().setCustomId(`gs:fkdel:${uid}`).setPlaceholder(tx('Remove a free file type…')).setDisabled(!o.edit).addOptions(e.fileExt.slice(0, 25).map((x) => ({ label: `.${x}`, value: x })))));
    parts.push(row(
      btn(`gs:fkadd:${uid}`, tx('Add file type'), ButtonStyle.Success, { emoji: '➕', disabled: !o.edit }),
      btn(`gs:fktf:${uid}`, tx('Trusted: any file'), cfg.files.trustedFree !== false ? ButtonStyle.Primary : ButtonStyle.Secondary, { disabled: !o.edit }),
      btn(`gs:go:${uid}:ex`, tx('Exemptions'), ButtonStyle.Secondary, { emoji: '🎟️' }),
    ));
    return frame(parts);
  }

  function pageExt(i, st, o) {
    const uid = i.user.id;
    const cfg = ctx.gcfg(i.guild.id);
    const sel = new UserSelectMenuBuilder().setCustomId(`gs:trs:${uid}`).setPlaceholder(tx('Pick the trusted people…')).setMinValues(0).setMaxValues(EX_MAX.trusted).setDisabled(!o.edit);
    if ((cfg.trusted || []).length) sel.setDefaultUsers(...cfg.trusted.slice(0, EX_MAX.trusted));
    return frame([
      td(`## ⭐ ${tx('Trusted people')}`), notice(o.notice),
      td(`${tx('Trusted people skip every filter and are never stopped by anti-nuke. The server owner and the bot are always trusted.')}\n${tx('Now: {list}', { list: listOf(cfg.trusted || [], 'user', 8) })}\n> ⚠️ ${tx('A trusted account that gets hacked can wreck the server. Only add people you would hand the server keys to. For moderators, use exempt roles instead.')}\n-# ${tx('Up to {n} people, no bots.', { n: EX_MAX.trusted })}`), sep(),
      row(sel), exBack(uid),
    ]);
  }

  /* ---------------------------------------------------------------- render */
  async function render(i, page, o = {}) {
    if (!PAGES.includes(page)) page = 'home';
    const cfg = ctx.gcfg(i.guild.id);
    const st = await steps(i.guild, cfg);
    const opts = { edit: canEdit(i), ...o };
    let png = null;
    if (page === 'home') png = await banner(i.guild, st);
    else if (page === 'ex') png = await exBanner(i.guild, cfg);
    let c;
    if (page === 'home') c = await pageHome(i, st, opts, !!png);
    else if (page === 'ex') c = pageEx(i, st, opts, !!png);
    else if (page === 'exr') c = pageExr(i, st, opts);
    else if (page === 'exc') c = pageExc(i, st, opts);
    else if (page === 'exl') c = pageExl(i, st, opts);
    else if (page === 'exf') c = pageExf(i, st, opts);
    else if (page === 'ext') c = pageExt(i, st, opts);
    else if (page === 'level') c = pageLevel(i, st, opts);
    else if (page === 'chan') c = pageChan(i, st, opts);
    else if (page === 'core') c = pageCore(i, st, opts);
    else if (page === 'filters') c = pageFilters(i, st, opts);
    else if (page === 'backup') c = pageBackup(i, st, opts);
    else c = pageHealth(i, st, opts);
    return {
      components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] },
      files: png ? [new AttachmentBuilder(png, { name: 'guard.png' })] : [], attachments: [],
    };
  }

  /* ---------------------------------------------------------------- changes */
  async function commit(i, title, detail, level = 'warn') {
    ctx.save();
    ctx.events.append(i.guild.id, { type: 'SETTINGS', actor: i.user.id, name: truncate(`${title}: ${detail}`, 90) });
    await ctx.alert({ guild: i.guild, level, title: tx('Setting changed: {title}', { title }), description: `<@${i.user.id}> → ${detail}` });
  }

  const LOCK = () => tx('🔒 View only. The server owner (or the bot owner) can change these settings.');

  async function setChannel(i, id) {
    const guild = i.guild;
    const cfg = ctx.gcfg(guild.id);
    const ch = guild.channels.cache.get(id) || await guild.channels.fetch(id).catch(() => null);
    if (!ch || !TEXTY.includes(ch.type)) return tx('❌ I cannot find that channel.');
    const me = guild.members.me;
    const perms = me && ch.permissionsFor ? ch.permissionsFor(me) : null;
    if (!perms || !perms.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) return tx('❌ The bot cannot send messages/embeds in <#{chId}>. Fix the channel permissions first.', { chId: ch.id });
    const prev = cfg.channels.alert;
    cfg.channels.alert = ch.id;
    if (!cfg.channels.log || cfg.channels.log === prev) cfg.channels.log = ch.id;
    await commit(i, tx('Alert channel'), `<#${ch.id}>`, 'info');
    return tx('✅ Alerts and the security log now go to <#{id}>.', { id: ch.id });
  }

  async function createChannel(i) {
    const guild = i.guild;
    const cfg = ctx.gcfg(guild.id);
    const me = guild.members.me;
    if (!me || !me.permissions.has(PermissionFlagsBits.ManageChannels) && !me.permissions.has(PermissionFlagsBits.Administrator)) return tx('❌ I need the **Manage Channels** permission to create a channel.');
    const adminRoles = [...guild.roles.cache.values()].filter((r) => r.id !== guild.id && !r.managed && r.permissions.has(PermissionFlagsBits.Administrator)).slice(0, 5);
    const view = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];
    const overwrites = [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: me.id, allow: [...view, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles] },
      { id: i.user.id, allow: view },
      ...adminRoles.map((r) => ({ id: r.id, allow: view })),
    ];
    const ch = await guild.channels.create({
      name: 'guard-logs', type: ChannelType.GuildText, permissionOverwrites: overwrites,
      topic: tx('Gigglo Guard alerts and security log. Keep this channel staff-only.'), reason: `Guard Setup by ${i.user.id}`,
    });
    const prev = cfg.channels.alert;
    cfg.channels.alert = ch.id;
    if (!cfg.channels.log || cfg.channels.log === prev) cfg.channels.log = ch.id;
    await commit(i, tx('Alert channel'), tx('created <#{id}>', { id: ch.id }), 'info');
    if (typeof ch.send === 'function') await ch.send({ content: tx('🛡️ Gigglo Guard alerts will appear here. Only the staff you allowed can see this channel.'), allowedMentions: { parse: [] } }).catch(() => {});
    return tx('✅ Created private <#{id}>. Alerts and the security log go there now.', { id: ch.id });
  }

  async function applyModules(i, selected) {
    const cfg = ctx.gcfg(i.guild.id);
    const turnedOff = [];
    const turnedOn = [];
    for (const [k, label] of MODS()) {
      const on = selected.includes(k);
      if (!!cfg.modules[k] === on) continue;
      cfg.modules[k] = on;
      (on ? turnedOn : turnedOff).push(label);
    }
    if (!turnedOff.length && !turnedOn.length) return tx('ℹ️ Nothing changed.');
    const parts = [];
    if (turnedOn.length) parts.push(tx('on: {list}', { list: turnedOn.join(', ') }));
    if (turnedOff.length) parts.push(tx('OFF: {list}', { list: turnedOff.join(', ') }));
    await commit(i, tx('Core protections'), parts.join(' • '), turnedOff.length ? 'high' : 'info');
    return tx('✅ Saved: {v}', { v: parts.join(' • ') });
  }

  async function applyFilters(i, selected) {
    const cfg = ctx.gcfg(i.guild.id);
    const on = [];
    const off = [];
    for (const [id, label] of FILTERS()) {
      const want = selected.includes(id);
      if (filterOn(cfg, id) === want) continue;
      setPath(cfg, FILTER_PATH[id], want);
      (want ? on : off).push(label);
    }
    if (!on.length && !off.length) return tx('ℹ️ Nothing changed.');
    const parts = [];
    if (on.length) parts.push(tx('on: {list}', { list: on.join(', ') }));
    if (off.length) parts.push(tx('OFF: {list}', { list: off.join(', ') }));
    await commit(i, tx('Chat filters'), parts.join(' • '), off.length ? 'high' : 'info');
    return tx('✅ Saved: {v}', { v: parts.join(' • ') });
  }

  /** Replaces a list with the picked ids (validated, capped), logs the change and returns the note to show. */
  async function applyIds(i, { title, arr, set, max, ids, high }) {
    const next = [...new Set((ids || []).map(String))].slice(0, max);
    const added = next.filter((x) => !arr.includes(x));
    const removed = arr.filter((x) => !next.includes(x));
    if (!added.length && !removed.length) return tx('ℹ️ Nothing changed.');
    set(next);
    const bits = [];
    if (added.length) bits.push(tx('{n} added', { n: added.length }));
    if (removed.length) bits.push(tx('{n} removed', { n: removed.length }));
    await commit(i, title, bits.join(' • '), added.length && high ? 'high' : 'info');
    return tx('✅ {title}: {v}', { title, v: bits.join(' • ') });
  }

  const validRole = (guild, id) => id !== guild.id && guild.roles.cache.has(id);
  const validChannel = (guild, id) => { const c = guild.channels.cache.get(id); return !!c && EX_CHANNEL_TYPES.includes(c.type); };

  async function applyExemption(i, act, cfg) {
    const g = i.guild;
    const vals = i.values || [];
    const roles = () => vals.filter((id) => validRole(g, id));
    const chans = () => vals.filter((id) => validChannel(g, id));
    switch (act) {
      case 'exr': return applyIds(i, { title: tx('Exempt roles'), arr: cfg.exemptRoles, set: (v) => { cfg.exemptRoles = v; }, max: EX_MAX.roles, ids: roles(), high: true });
      case 'exc': return applyIds(i, { title: tx('Exempt channels'), arr: (cfg.exemptChannels ||= []), set: (v) => { cfg.exemptChannels = v; }, max: EX_MAX.channels, ids: chans(), high: true });
      case 'lkrole': return applyIds(i, { title: tx('Link permission: roles'), arr: (cfg.automod.links.allowRoles ||= []), set: (v) => { cfg.automod.links.allowRoles = v; }, max: EX_MAX.linkRoles, ids: roles(), high: true });
      case 'lkchan': return applyIds(i, { title: tx('Link permission: channels'), arr: (cfg.automod.links.allowChannels ||= []), set: (v) => { cfg.automod.links.allowChannels = v; }, max: EX_MAX.linkChannels, ids: chans(), high: true });
      case 'fkrole': return applyIds(i, { title: tx('File permission: roles'), arr: (cfg.files.allowRoles ||= []), set: (v) => { cfg.files.allowRoles = v; }, max: EX_MAX.fileRoles, ids: roles(), high: true });
      case 'fkchan': return applyIds(i, { title: tx('File permission: channels'), arr: (cfg.files.allowChannels ||= []), set: (v) => { cfg.files.allowChannels = v; }, max: EX_MAX.fileChannels, ids: chans(), high: true });
      case 'trs': {
        const bots = new Set([...(i.users ? i.users.values() : [])].filter((u) => u && u.bot).map((u) => u.id));
        return applyIds(i, { title: tx('Trusted list'), arr: cfg.trusted, set: (v) => { cfg.trusted = v; }, max: EX_MAX.trusted, ids: vals.filter((id) => !bots.has(id) && /^\d{17,20}$/.test(id)), high: true });
      }
      default: return null;
    }
  }

  async function removeEntry(i, act, cfg) {
    const v = String((i.values || [])[0] || '');
    if (act === 'fkdel') {
      cfg.files.allowExt = (cfg.files.allowExt || []).filter((x) => x !== v);
      await commit(i, tx('Free file extension'), tx('`.{v}` removed', { v }), 'info');
      return tx('✅ Removed `.{v}`.', { v });
    }
    const [kind, ...rest] = v.split(':');
    const val = rest.join(':');
    const arr = kind === 'i' ? cfg.automod.links.allowInviteCodes : cfg.automod.links.allowDomains;
    const at = arr.indexOf(val);
    if (at < 0) return tx('ℹ️ Not on the list.');
    arr.splice(at, 1);
    await commit(i, kind === 'i' ? tx('Allowed invite code') : tx('Allowed domain'), tx('`{val}` removed', { val }), 'info');
    return tx('✅ Removed `{val}`.', { val });
  }

  async function addFromModal(i, kind, cfg) {
    const raw = String(i.fields.getTextInputValue('v') || '').trim();
    if (kind === 'ext') {
      const id = raw.toLowerCase().replace(/^\./, '');
      if (!/^[a-z0-9]{1,8}$/.test(id)) return tx('❌ Enter the extension (e.g. `jar`). Letters/digits, at most 8 characters.');
      const arr = (cfg.files.allowExt ||= []);
      if (arr.includes(id)) return tx('ℹ️ Already on the list.');
      if (arr.length >= EX_MAX.ext) return tx('❌ This list can hold at most {max} entries.', { max: EX_MAX.ext });
      arr.push(id);
      await commit(i, tx('Free file extension'), tx('`.{v}` added (blocked file types are allowed in this scope and not scanned)', { v: id }), 'high');
      return tx('✅ Added `.{v}`.', { v: id });
    }
    const invite = kind === 'invite';
    const val = invite ? normInviteCode(raw) : normDomain(raw);
    if (!val) return invite ? tx('❌ Enter a valid invite code (e.g. `abc123` or `discord.gg/abc123`).') : tx('❌ Enter a valid domain (e.g. `youtube.com`).');
    const arr = invite ? cfg.automod.links.allowInviteCodes : cfg.automod.links.allowDomains;
    if (arr.includes(val)) return tx('ℹ️ Already on the list.');
    if (arr.length >= EX_MAX.domains) return tx('❌ The list is full ({max}).', { max: EX_MAX.domains });
    arr.push(val);
    await commit(i, invite ? tx('Allowed invite code') : tx('Allowed domain'), tx('`{val}` added', { val }), 'warn');
    return tx('✅ Added `{val}`.', { val });
  }

  function addModal(uid, kind) {
    const m = {
      domain: [tx('Allow a site'), tx('Domain'), 'youtube.com'],
      invite: [tx('Allow an invite'), tx('Invite code or link'), 'discord.gg/abc123'],
      ext: [tx('Allow a file type'), tx('File extension'), 'jar'],
    }[kind];
    return new ModalBuilder().setCustomId(`gs:madd:${uid}:${kind}`).setTitle(m[0]).addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('v').setLabel(m[1]).setStyle(TextInputStyle.Short).setMinLength(1).setMaxLength(100).setRequired(true).setPlaceholder(m[2])));
  }

  /* ---------------------------------------------------------------- interaction handler */
  async function handle(i) {
    const [, act, uid, arg] = String(i.customId).split(':');
    if (!i.guild) return respond(i, tx('This panel only works inside a server.'));
    if (i.user.id !== uid) return respond(i, tx('🔒 This panel belongs to someone else. Open your own from /help.'));
    if (!canView(i)) return respond(i, tx('🔒 You are not authorized.'));
    const edit = canEdit(i);
    const cfg = ctx.gcfg(i.guild.id);
    // Buttons that open a text box must answer with the modal itself (no deferUpdate first).
    if (act === 'lkadd' || act === 'fkadd') {
      if (!edit) return respond(i, LOCK());
      return i.showModal(addModal(uid, act === 'fkadd' ? 'ext' : arg));
    }
    await i.deferUpdate();

    let page = 'home';
    let note = null;
    let preview = null;
    const mutating = !['open', 'go', 'lvl', 'chk', 'exo'].includes(act);
    if (mutating && !edit) {
      note = LOCK();
      page = { lvlok: 'level', mkch: 'chan', chx: 'chan', ch: 'chan', coreon: 'core', mod: 'core', flt: 'filters', prof: 'filters', bk: 'backup',
        exr: 'exr', exc: 'exc', lkrole: 'exl', lkchan: 'exl', lkdel: 'exl', lkbi: 'exl', lksm: 'exl', madd: 'ex', fkrole: 'exf', fkchan: 'exf', fkdel: 'exf', fktf: 'exf', trs: 'ext' }[act] || 'home';
    } else if (act === 'exo') {
      page = 'ex';
    } else if (['exr', 'exc', 'lkrole', 'lkchan', 'fkrole', 'fkchan', 'trs'].includes(act)) {
      page = { exr: 'exr', exc: 'exc', lkrole: 'exl', lkchan: 'exl', fkrole: 'exf', fkchan: 'exf', trs: 'ext' }[act];
      note = await applyExemption(i, act, cfg);
    } else if (act === 'lkdel' || act === 'fkdel') {
      page = act === 'lkdel' ? 'exl' : 'exf';
      note = await removeEntry(i, act, cfg);
    } else if (act === 'madd') {
      page = arg === 'ext' ? 'exf' : 'exl';
      note = await addFromModal(i, arg, cfg);
    } else if (act === 'lkbi' || act === 'lksm' || act === 'fktf') {
      page = act === 'fktf' ? 'exf' : 'exl';
      const [obj, key, label] = act === 'lkbi' ? [cfg.automod.links, 'builtinAllow', tx('Well-known sites')] : act === 'lksm' ? [cfg.automod.links, 'smart', tx('Smart link check')] : [cfg.files, 'trustedFree', tx('Trusted people may post any file')];
      obj[key] = obj[key] === false;
      await commit(i, label, obj[key] ? tx('on') : tx('OFF'), obj[key] ? 'info' : 'high');
      note = tx('✅ {label}: {v}', { label, v: obj[key] ? tx('on') : tx('off') });
    } else if (act === 'go') {
      page = arg;
    } else if (act === 'lvl') {
      page = 'level';
      preview = PRESETS[i.values && i.values[0]] ? i.values[0] : null;
    } else if (act === 'lvlok') {
      page = 'level';
      if (!PRESETS[arg]) note = tx('❌ Unknown level.');
      else {
        const from = detectProfile(cfg);
        const changes = applyPreset(cfg, arg);
        const loosen = changes.some(isLooser) || (from !== 'custom' && RANK[arg] < RANK[from]);
        await commit(i, tx('Protection level'), tx('{from} → **{to}** ({n} settings changed)', { from: presetName(from), to: presetName(arg), n: changes.length }), loosen ? 'high' : 'warn');
        note = tx('✅ Protection level set to **{level}**.', { level: presetName(arg) });
        page = 'home';
      }
    } else if (act === 'ch') {
      page = 'chan';
      note = await setChannel(i, i.values && i.values[0]);
    } else if (act === 'mkch') {
      page = 'chan';
      try { note = await createChannel(i); } catch (e) { log.warn('guard setup: channel create failed:', e && e.message); note = tx('❌ I could not create the channel. Check my permissions and try again.'); }
    } else if (act === 'chx') {
      page = 'chan';
      if (cfg.channels.log === cfg.channels.alert) cfg.channels.log = null;
      cfg.channels.alert = null;
      await commit(i, tx('Alert channel'), tx('cleared'), 'high');
      note = tx('✅ Alert channel cleared.');
    } else if (act === 'mod') {
      page = 'core';
      note = await applyModules(i, i.values || []);
    } else if (act === 'coreon') {
      page = 'core';
      const want = new Set([...MODS().filter(([k]) => cfg.modules[k]).map(([k]) => k), ...CORE_MODULES]);
      note = await applyModules(i, [...want]);
    } else if (act === 'flt') {
      page = 'filters';
      note = await applyFilters(i, i.values || []);
    } else if (act === 'prof') {
      page = 'filters';
      const v = i.values && i.values[0];
      if (!['light', 'medium', 'strict'].includes(v)) note = tx('❌ Unknown level.');
      else if (cfg.automod.profanity.level === v) note = tx('ℹ️ Nothing changed.');
      else { cfg.automod.profanity.level = v; await commit(i, tx('Profanity filter'), tx('level: {v}', { v }), 'info'); note = tx('✅ Profanity strength set to **{v}**.', { v }); }
    } else if (act === 'bk') {
      page = 'backup';
      try {
        const meta = ctx.backup ? await ctx.backup.snapshot(i.guild, { by: i.user.id }) : null;
        if (meta) {
          ctx.events.append(i.guild.id, { type: 'BACKUP', actor: i.user.id, name: 'guard setup' });
          note = tx('✅ Backup saved: {roles} roles, {channels} channels.', { roles: meta.roles, channels: meta.channels });
        } else note = tx('❌ The backup could not be saved.');
      } catch (e) { log.warn('guard setup: backup failed:', e && e.message); note = tx('❌ The backup could not be saved.'); }
    } else if (act === 'chk') {
      page = 'health';
    }
    return i.editReply(await render(i, page, { edit, notice: note, preview }));
  }

  // Opening the panel from /help is just "go home" (the help message is replaced in place).
  ctx.router.button('gs:', (i) => handle(i));
  ctx.router.select('gs:', (i) => handle(i));
  ctx.router.modal('gs:', (i) => handle(i));

  ctx.guardSetup = { PRESETS, PRESET_ORDER, CORE_MODULES, detectProfile, diffPreset, applyPreset, steps, render, canEdit, canView };
}

module.exports = { name: 'guardsetup', init, PRESETS, PRESET_ORDER, CORE_MODULES, detectProfile, diffPreset, applyPreset };
