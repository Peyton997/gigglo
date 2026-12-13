'use strict';
const { tx } = require('../i18n');
// /durum, /guvenlik (güvenlik duruşu puanı), /audit, /uye + haftalık rapor.
const os = require('os');
const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, InteractionContextType, PermissionsBitField, MessageFlags } = require('discord.js');
const { respond, truncate, code, fmtDuration, weekKey, toBig, CRIT_MASK, outrankingBots } = require('../util');

// Built on every use so the labels follow the server language.
const needed = () => [
  ['ViewAuditLog', tx('View audit log')], ['ManageRoles', tx('Manage roles')], ['ManageChannels', tx('Manage channels')],
  ['KickMembers', tx('Kick members')], ['BanMembers', tx('Ban members')], ['ModerateMembers', tx('Timeout members')],
  ['ManageMessages', tx('Manage messages')], ['ManageGuild', tx('Manage server (invites)')],
  ['ViewChannel', tx('View channels')], ['SendMessages', tx('Send messages')], ['EmbedLinks', tx('Embed links')], ['AttachFiles', tx('Attach files')],
];

const statLabels = () => ({
  blocked: tx('Blocked messages'), antinukeTrigger: tx('Anti-nuke triggers'), panic: tx('Panic mode'), raid: tx('Raid mode'), raidJoin: tx('Members held during a raid'),
  youngAccount: tx('Young-account actions'), impersonation: tx('Impersonation alerts'), honeypot: tx('Honeypot catches'), riskAlert: tx('Risk alerts'), riskContain: tx('Automatic interventions'),
  roleGuardRevert: tx('Reverted role changes'), botKick: tx('Unauthorized bots kicked'), blocklistHit: tx('Blocklist matches'), watchAdd: tx('Watchlist additions'), watchRisky: tx('Risky files from watched users'),
  reports: tx('User reports'), verified: tx('Members verified'), backup: tx('Backups taken'), jitGrant: tx('Time-limited access granted'),
});

function init(ctx) {
  const { client, env, store, log } = ctx;
  const startedAt = Date.now();

  /* ------------------------------------------------------------ güvenlik duruşu */
  // Her madde: { w: ağırlık, ok: true|false|null(uygulanamaz), msg: öneri }
  async function posture(guild) {
    const cfg = ctx.gcfg(guild.id);
    const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
    const checks = [];
    const add = (name, w, ok, tip) => checks.push({ name, w, ok, tip });

    // Bot yetkileri ve rol sırası
    const perms = me ? me.permissions : new PermissionsBitField();
    const admin = perms.has(PermissionFlagsBits.Administrator);
    const missing = needed().filter(([p]) => !admin && !perms.has(PermissionFlagsBits[p])).map(([, t]) => t);
    add(tx('Bot permissions'), 12, !missing.length, tx('The bot is missing permissions: {join}.', { join: missing.join(', ') }));
    if (me) {
      const above = guild.roles.cache.filter((r) => r.position > me.roles.highest.position && !r.managed && r.id !== guild.id);
      const strong = above.filter((r) => toBig(r.permissions) & CRIT_MASK);
      add(tx('Bot role is high enough'), 8, strong.size === 0,
        tx('{size} roles with strong permissions are above the bot\'s role ({v}…). Drag the bot\'s role near the top; otherwise it can\'t act on these roles.', { size: strong.size, v: strong.first() ? strong.first().name : '' }));
    }

    // @everyone ve yönetici sayısı
    const everyoneCrit = toBig(guild.roles.everyone.permissions) & CRIT_MASK;
    add(tx('@everyone has no dangerous permissions'), 10, !everyoneCrit, tx('The @everyone role has critical permissions (administrator, manage roles/channels, kick/ban…). Remove them right away.'));
    const adminHumans = guild.members.cache.filter((m) => !m.user.bot && m.permissions.has(PermissionFlagsBits.Administrator) && m.id !== guild.ownerId);
    add(tx('Reasonable number of administrators'), 6, adminHumans.size <= 3, tx('{size} people have the Administrator permission. Limit it to those who really need it, and use time-limited access (/elevate) for the rest.', { size: adminHumans.size }));
    const adminBots = guild.members.cache.filter((m) => m.user.bot && m.id !== client.user.id && m.permissions.has(PermissionFlagsBits.Administrator));
    const peers = me ? outrankingBots(guild, client.user.id) : [];
    if (me) {
      add(tx('No dangerous bot on par with or above me'), 8, peers.length === 0,
        tx('{size} bots with dangerous permissions have the same top role as mine or a higher one ({join}). I cannot kick them or take their roles away; drag my role above them and do not give two bots one shared role.', { size: peers.length, join: peers.map((x) => x.member.user.username).slice(0, 3).join(', ') }));
    }
    add(tx('No other bots have Administrator'), 6, adminBots.size === 0, tx('{size} bots have the Administrator permission ({join}). Replace it with only the permissions they need.', { size: adminBots.size, join: adminBots.map((m) => m.user.username).slice(0, 3).join(', ') }));

    // Sunucu ayarları
    add(tx('2FA required for staff actions'), 8, guild.mfaLevel === 1, tx('Server Settings → Safety Setup: turn on "Require 2FA for moderator actions" (only the server owner can turn it on).'));
    add(tx('Verification level'), 4, guild.verificationLevel >= 2, tx('Set the verification level to at least "Medium".'));
    add(tx('Explicit content filter'), 3, guild.explicitContentFilter >= 2, tx('Turn on the option to scan media from all members.'));

    // Kalkan ayarları
    add(tx('Alert/log channel'), 8, !!(cfg.channels.alert || cfg.channels.log), tx('No alert channel: set one with /config channel (a channel only staff can see).'));
    add(tx('Anti-nuke is on'), 8, !!cfg.modules.antinuke, tx('Anti-nuke is off: turn it on with /config module.'));
    add(tx('Role protection is on'), 4, !!cfg.modules.roleGuard, tx('Role protection is off.'));
    const last = ctx.backup ? ctx.backup.list(guild.id).slice(-1)[0] : null;
    add(tx('Recent backup'), 7, !!last && Date.now() - last.at < Math.max(cfg.backup.intervalHours, 1) * 3 * 3600e3, last ? tx('The last backup was {fmtDuration} ago. Refresh it with /backup create.', { fmtDuration: fmtDuration(Date.now() - last.at) }) : tx('There are no backups. Run /backup create.'));
    add(tx('Honeypot channel'), 3, cfg.channels.honeypot.length > 0, tx('No honeypot channel: set one up with /honeypot (a fake channel; whoever writes in it is caught automatically).'));
    add(tx('Verification gate'), 4, !!cfg.raid.unverifiedRoleId, tx('Send new members to the verification channel with /verification setup.'));
    add(tx('Trusted list is small'), 3, cfg.trusted.length <= 5, tx('There are {length} people on the trusted list; these accounts are exempt from anti-nuke. Reduce the number.', { length: cfg.trusted.length }));

    // İki anahtarlı kurtarma
    add(tx('Backup owner(s) defined'), 6, env.backupOwnerIds.length > 0, tx('There is no BACKUP_OWNER_IDS in .env: without a second key, recovery depends on a single account.'));
    add(tx('Backup server defined'), 6, !!cfg.recovery.backupGuildId, tx('There is no backup server: add one with /recovery target (members are notified there if the server is deleted).'));

    const total = checks.reduce((a, c) => a + c.w, 0);
    const got = checks.reduce((a, c) => a + (c.ok ? c.w : 0), 0);
    return { score: Math.round((got / total) * 100), checks };
  }

  function grade(score) {
    if (score >= 90) return { label: tx('Very strong'), color: 0x2ecc71, icon: '🟢' };
    if (score >= 75) return { label: tx('Good'), color: 0x2ecc71, icon: '🟢' };
    if (score >= 55) return { label: tx('Medium'), color: 0xf1c40f, icon: '🟡' };
    return { label: tx('Weak'), color: 0xe74c3c, icon: '🔴' };
  }

  /* ------------------------------------------------------------ haftalık rapor */
  async function weekly(guild, force = false) {
    const cfg = ctx.gcfg(guild.id);
    if (!force && (!cfg.modules.weeklyReport || Date.now() - (cfg.report.lastAt || 0) < 7 * 864e5 - 3600e3)) return false;
    const all = store.data.stats[guild.id] || {};
    const keys = Object.keys(all).sort();
    const cur = weekKey();
    const wk = force ? (all[cur] ? cur : keys[keys.length - 1]) : [...keys].reverse().find((k) => k !== cur);
    const stats = (wk && all[wk]) || {};
    const lines = Object.entries(stats).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
      const [base, sub] = k.split(':');
      return `• ${statLabels()[base] || base}${sub ? ` (${sub})` : ''}: **${v}**`;
    });
    const p = await posture(guild).catch(() => null);
    const embed = new EmbedBuilder().setColor(0x3498db).setTitle(tx('📊 Weekly security report{v}', { v: wk ? ` — ${wk}` : '' })).setTimestamp()
      .setDescription(lines.length ? truncate(lines.join('\n'), 3500) : tx('Nothing noteworthy happened this week. 🎉'));
    if (p) embed.addFields({ name: tx('Security posture'), value: tx('{icon} **{score}/100** — {label}\nSee the details with `/security`.', { icon: grade(p.score).icon, score: p.score, label: grade(p.score).label }) });
    await ctx.logEmbed(guild, embed, 'log');
    cfg.report.lastAt = Date.now();
    ctx.save();
    return true;
  }

  ctx.status = { posture, weekly };
  ctx.every(6 * 3600e3, async () => {
    for (const g of client.guilds.cache.values()) await Promise.resolve(ctx.runIn(g.id, () => weekly(g))).catch((e) => log.error('weekly report:', e));
  }, 'weekly-report');

  /* ------------------------------------------------------------ /durum */
  const modulesList = () => [
    ['members', tx('Member record')], ['risk', tx('Risk score')], ['antinuke', 'Anti-nuke'], ['panic', tx('Panic')], ['raid', tx('Raid/verification')], ['backup', tx('Backups')],
    ['recovery', tx('Recovery')], ['oauth', tx('Account linking')], ['jit', tx('Time-limited access')], ['watch', tx('Watching')], ['blocklist', tx('Blocklist')], ['incident', tx('Incident analysis')],
  ];

  ctx.router.add(
    new SlashCommandBuilder().setName('status').setDescription('Bot status and modules')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).setContexts(InteractionContextType.Guild),
    async (i) => {
      const guild = i.guild;
      const cfg = ctx.gcfg(guild.id);
      const me = guild.members.me;
      const mem = process.memoryUsage();
      const mods = modulesList().map(([k, t]) => `${ctx[k] ? '✅' : '❌'} ${t}`).join('\n');
      const last = ctx.backup ? ctx.backup.list(guild.id).slice(-1)[0] : null;
      const miss = me ? needed().filter(([p]) => !me.permissions.has(PermissionFlagsBits[p]) && !me.permissions.has(PermissionFlagsBits.Administrator)).map(([, t]) => t) : [];
      const embed = new EmbedBuilder().setColor(miss.length ? 0xf1c40f : 0x2ecc71).setTitle(tx('🛡️ {name} status', { name: env.botName })).setTimestamp()
        .addFields(
          { name: tx('Runtime'), value: tx('Uptime: {fmtDuration}\nLatency: {round} ms\nMemory: {toFixed} MB • Node {node}\nSystem: {platform} {arch}', { fmtDuration: fmtDuration(Date.now() - startedAt), round: Math.round(client.ws.ping), toFixed: (mem.rss / 1048576).toFixed(0), node: process.versions.node, platform: os.platform(), arch: os.arch() }), inline: true },
          { name: tx('Records'), value: tx('Servers: {size}\nMember records: {v}\nLinked accounts (OAuth): {v2}\nWatched: {v3}\nBlocklist: {v4} people', { size: client.guilds.cache.size, v: ctx.members ? ctx.members.count(guild.id) : 0, v2: ctx.oauth ? ctx.oauth.count(guild.id) : 0, v3: ctx.watch ? ctx.watch.list(guild.id).length : 0, v4: ctx.blocklist ? ctx.blocklist.counts().users : 0 }), inline: true },
          { name: tx('Status'), value: tx('Panic: {v}\nRaid: {v2}\nLast backup: {v3}\nNight mode: {v4}', { v: cfg.panic.active ? tx('🛑 ON') : tx('off'), v2: ctx.raid && ctx.raid.isRaid(guild.id) ? tx('🚨 ACTIVE') : tx('none'), v3: last ? `<t:${Math.floor(last.at / 1000)}:R>` : tx('none'), v4: cfg.night.enabled ? tx('on') : tx('off') }), inline: true },
          { name: tx('Modules'), value: mods, inline: false },
        );
      if (miss.length) embed.addFields({ name: tx('⚠️ Missing bot permissions'), value: truncate(miss.join(', '), 1000) });
      return respond(i, { embeds: [embed] });
    },
  );

  /* ------------------------------------------------------------ /guvenlik */
  ctx.router.add(
    new SlashCommandBuilder().setName('security').setDescription('The server\'s security posture: score and recommendations')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).setContexts(InteractionContextType.Guild),
    async (i) => {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const p = await posture(i.guild);
      const g = grade(p.score);
      const bad = p.checks.filter((c) => !c.ok).sort((a, b) => b.w - a.w);
      const good = p.checks.filter((c) => c.ok);
      const embed = new EmbedBuilder().setColor(g.color).setTitle(tx('{icon} Security score: {score}/100 — {label}', { icon: g.icon, score: p.score, label: g.label })).setTimestamp();
      embed.setDescription(bad.length
        ? truncate(bad.slice(0, 8).map((c) => tx('❌ **{name}** _(severity {w})_\n{tip}', { name: c.name, w: c.w, tip: c.tip })).join('\n\n'), 3800)
        : tx('Everything I checked looks fine. 🎉'));
      if (good.length) embed.addFields({ name: tx('OK ({length})', { length: good.length }), value: truncate(good.map((c) => `✅ ${c.name}`).join('\n'), 1000) });
      embed.setFooter({ text: tx('The score is based only on settings the bot can see; it does not measure risks outside Discord (device security, mods/files).') });
      return respond(i, { embeds: [embed] });
    },
  );

  /* ------------------------------------------------------------ /audit */
  ctx.router.add(
    new SlashCommandBuilder().setName('audit').setDescription('Kalkan event log')
      .setDefaultMemberPermissions(PermissionFlagsBits.ViewAuditLog).setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('recent').setDescription('Show recent records')
        .addIntegerOption((o) => o.setName('count').setDescription('How many records? (default 15)').setMinValue(1).setMaxValue(30))
        .addUserOption((o) => o.setName('user').setDescription('Only about this person'))),
    async (i) => {
      const n = i.options.getInteger('count') || 15;
      const u = i.options.getUser('user');
      let ev = ctx.events.read(i.guild.id, { since: Date.now() - 7 * 864e5, limit: 4000 }).filter((e) => !String(e.type).startsWith('WATCH_'));
      if (u) ev = ev.filter((e) => e.actor === u.id || e.target === u.id);
      ev = ev.slice(-n).reverse();
      if (!ev.length) return respond(i, tx('ℹ️ No records found.'));
      const lines = ev.map((e) => `<t:${Math.floor(e.t / 1000)}:R> **${e.type}**${e.actor ? ` <@${e.actor}>` : ''}${e.target && e.target !== e.actor ? ` → ${code(e.target)}` : ''}${e.name ? ` ${truncate(String(e.name).replace(/\n/g, ' '), 50)}` : ''}`);
      return respond(i, truncate(lines.join('\n'), 1950));
    },
  );

  /* ------------------------------------------------------------ /uye */
  ctx.router.add(
    new SlashCommandBuilder().setName('member').setDescription('Member record and rollback')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers).setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('info').setDescription('Show a member\'s Kalkan record')
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)))
      .addSubcommand((s) => s.setName('rollback').setDescription('Undo automatic measures (roles, timeout, risk score)')
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))),
    async (i) => {
      const guild = i.guild;
      const sub = i.options.getSubcommand();
      const u = i.options.getUser('user', true);
      const m = ctx.members.get(guild.id, u.id);
      if (sub === 'info') {
        const risk = ctx.risk ? ctx.risk.explain(guild.id, u.id) : { score: 0, reasons: [] };
        const mem = guild.members.cache.get(u.id) || (await guild.members.fetch(u.id).catch(() => null));
        const embed = new EmbedBuilder().setColor(risk.score >= 40 ? 0xe67e22 : 0x3498db).setTitle(`👤 ${truncate(u.username, 60)}`).setThumbnail(u.displayAvatarURL({ size: 128 }))
          .addFields(
            { name: tx('Identity'), value: `${code(u.id)}${u.bot ? ' • 🤖 bot' : ''}`, inline: true },
            { name: tx('Account age'), value: `<t:${Math.floor(u.createdTimestamp / 1000)}:R>`, inline: true },
            { name: tx('Joined the server'), value: mem && mem.joinedTimestamp ? `<t:${Math.floor(mem.joinedTimestamp / 1000)}:R>` : m && m.left ? tx('Left <t:{floor}:R>', { floor: Math.floor(m.left / 1000) }) : tx('unknown'), inline: true },
            { name: tx('Activity'), value: m ? tx('{msgs} messages • {links} links • {files} files', { msgs: m.msgs, links: m.links, files: m.files }) : tx('no record'), inline: true },
            { name: tx('Risk score'), value: `${risk.score}/100${risk.reasons.length ? `\n${truncate(risk.reasons.slice(-4).map((r) => `• ${r}`).join('\n'), 400)}` : ''}`, inline: true },
            { name: tx('Status'), value: [
              ctx.watch && ctx.watch.isActive(guild.id, u.id) ? tx('👁 watched') : null,
              ctx.blocklist && ctx.blocklist.check(u.id) ? tx('⛔ on the blocklist') : null,
              ctx.oauth && ctx.oauth.has(u.id) ? tx('🔗 account linked') : null,
              m && m.verified ? tx('✅ verified') : null,
              mem && mem.communicationDisabledUntilTimestamp > Date.now() ? tx('🔇 timed out') : null,
              m && m.stripped && m.stripped.length ? tx('🔒 {length} roles taken away', { length: m.stripped.length }) : null,
            ].filter(Boolean).join('\n') || 'normal', inline: true },
          );
        return respond(i, { embeds: [embed] });
      }
      // geri-al
      if (!ctx.isTrusted(guild, i.user.id)) return respond(i, tx('🔒 This action is for trusted staff only.'));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const done = ctx.risk ? await ctx.risk.undo(guild, u.id, i.user.username) : [];
      if (done === null) return respond(i, tx('ℹ️ The member is not in the server.'));
      ctx.events.append(guild.id, { type: 'UNDO', actor: i.user.id, target: u.id });
      await ctx.alert({ guild, level: 'info', title: tx('Measures undone'), description: tx('<@{userId}> undid the automatic measures for <@{uId}>.\n{v}', { userId: i.user.id, uId: u.id, v: done.join(', ') || tx('There was nothing to undo.') }) });
      return respond(i, done.length ? `✅ ${done.join(', ')}.` : tx('ℹ️ There was nothing to undo.'));
    },
  );
}

module.exports = { name: 'status', init, get NEEDED() { return needed(); }, get STAT_LABELS() { return statLabels(); } };
