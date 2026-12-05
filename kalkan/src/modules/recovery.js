'use strict';
const { tx } = require('../i18n');
// Kurtarma: sunucu silinirse (ya da bot atılırsa) GÖNÜLLÜ KAYIT olanlara (/izin-ver ya da hesap bağlama) DM duyurusu + yedek sunucu bağlantısı.
// Kayıt olmayan üyeye toplu/izinsiz DM gönderilmez (Discord kuralları + gizlilik); izin /izni-iptal ile geri çekilebilir.
// İki anahtar: yedek sunucu hedefi değişikliği 12 saat bekler; diğer anahtar (OWNER_IDS ↔ BACKUP_OWNER_IDS) onaylayabilir ya da iptal eder.
const {
  SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle, Events, InteractionContextType, MessageFlags, ChannelType,
} = require('discord.js');
const { encrypt, decrypt, randomId } = require('../crypto');
const { respond, truncate, unixRel, fmtDuration } = require('../util');
const { LEGACY_RECOVERY_MESSAGE } = require('../defaults');

// Default announcement text (built on use so it follows the server language). `{server}` is the server-name placeholder; the old `{sunucu}` still works.
const defaultMessage = (name) => tx('**{name}** is currently unreachable. This may be a security incident.\n\nPlease join the backup server below and follow announcements there.\nDo not open links/files from anyone in the meantime. Official announcements are made only from the backup server in this message.', { name });
const messageOf = (r) => (r.message && r.message !== LEGACY_RECOVERY_MESSAGE ? String(r.message) : null);
const L = require('./links');

function normalizeInvite(s) {
  const m = /^(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/([A-Za-z0-9-]{2,32})\/?$/i.exec(String(s || '').trim());
  return m ? { code: m[1], url: `https://discord.gg/${m[1]}` } : null;
}

const hasLink = (text) => L.extract(text).length > 0 || /discord\.gg|discord(?:app)?\.com\/invite/i.test(text);

function init(ctx) {
  const { client, env, store, log } = ctx;
  const jobs = () => (store.data.meta.recoveryJobs ||= {});
  const running = new Set();
  const joinCool = new Map();

  const keyOf = (uid) => (ctx.isBackupOwner(uid) && !ctx.isBotOwner(uid) ? 'backup' : 'main');
  const ownerIdsFor = (cfg) => {
    const ids = new Set([...env.ownerIds, ...env.backupOwnerIds]);
    if (!ids.size && cfg.recovery.ownerId) ids.add(cfg.recovery.ownerId);
    return [...ids];
  };
  const canManage = (gid, uid) => {
    const cfg = ctx.gcfg(gid);
    if (env.ownerIds.length) return ctx.isBotOwner(uid);
    return !!uid && uid === cfg.recovery.ownerId;
  };
  const canConfirm = (gid, uid) => canManage(gid, uid) || ctx.isBackupOwner(uid);

  /* ------------------------------------------------------------ duyuru içeriği */
  function currentLinkEnc(cfg) { return cfg.recovery.linkEnc || null; }

  async function makeInvite(cfg) {
    const bg = cfg.recovery.backupGuildId && client.guilds.cache.get(cfg.recovery.backupGuildId);
    if (!bg) return null;
    const me = bg.members.me;
    const pick = [bg.systemChannel, bg.rulesChannel, ...bg.channels.cache.values()]
      .find((c) => c && c.type === ChannelType.GuildText && me && c.permissionsFor(me).has(PermissionFlagsBits.CreateInstantInvite));
    if (!pick) return null;
    try {
      const inv = await pick.createInvite({ maxAge: 0, maxUses: 0, unique: false, reason: 'Kalkan: recovery announcement' });
      return `https://discord.gg/${inv.code}`;
    } catch { return null; }
  }

  // Duyuru alıcıları: yalnızca gönüllü kayıtlılar (ctx.privacy.audience).
  const audienceOf = (gid) => (ctx.privacy ? ctx.privacy.audience(gid) : []);

  function buildPayload(job, uid) {
    const cfg = ctx.gcfg(job.gid);
    const r = cfg.recovery;
    const name = job.name || tx('Server');
    const text = messageOf(r) ? messageOf(r).replaceAll('{server}', name).replaceAll('{sunucu}', name) /* i18n-ok */ : defaultMessage(name);
    const embed = new EmbedBuilder().setColor(job.drill ? 0xf1c40f : 0xe74c3c)
      .setTitle(tx('{v}{truncate} — important announcement', { v: job.drill ? tx('🧪 DRILL — ') : '⚠️ ', truncate: truncate(name, 80) }))
      .setDescription(truncate(text, 3500))
      .setFooter({ text: job.drill ? tx('This is a drill; it is not a real announcement.') : tx('Sent automatically by {botName}', { botName: env.botName }) });
    const row = new ActionRowBuilder();
    let url = null;
    try { url = job.linkEnc ? decrypt(job.linkEnc) : null; } catch { url = null; }
    if (url) row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(tx('Join the backup server')).setEmoji('🔗').setURL(url));
    if (r.backupGuildId && ctx.oauth && ctx.oauth.has(uid)) {
      row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Success).setCustomId(`rec:join:${job.gid}`).setLabel(tx('Add me automatically')).setEmoji('⚡'));
    }
    return row.components.length ? { embeds: [embed], components: [row] } : { embeds: [embed] };
  }

  /* ------------------------------------------------------------ toplu gönderim */
  async function runJob(job) {
    if (running.has(job.id)) return;
    running.add(job.id);
    try {
      while (job.idx < job.queue.length && !job.closed) {
        const uid = job.queue[job.idx];
        // Kuyruk oluştuktan sonra izni geri çeken kişiye gönderme.
        if (!job.drill && ctx.privacy && !ctx.privacy.consentHas(job.gid, uid)) { job.skipped = (job.skipped || 0) + 1; job.idx++; continue; }
        const ok = await ctx.dm(uid, buildPayload(job, uid), { bulk: true });
        if (ok) job.sent++; else job.failed++;
        job.idx++;
        if (job.idx % 20 === 0) store.save();
      }
      const stopped = job.closed && job.idx < job.queue.length;
      job.closed = true;
      job.endedAt = Date.now();
      store.save();
      if (!job.drill) {
        ctx.gcfg(job.gid).recovery.lastBroadcast = { at: job.endedAt, sent: job.sent, failed: job.failed, total: job.queue.length };
        store.save();
      }
      await ctx.alert({
        guildId: job.gid, level: 'ok', title: job.drill ? tx('Drill DM sent') : (stopped ? tx('Recovery announcement stopped') : tx('Recovery announcement completed')),
        description: tx('Sent: **{sent}** • Could not send (DMs closed, etc.): **{failed}** • Withdrew consent (skipped): **{v}** • Total: {length}', { sent: job.sent, failed: job.failed, v: job.skipped || 0, length: job.queue.length }),
      });
    } catch (e) {
      log.error('recovery announcement error:', e);
    } finally {
      running.delete(job.id);
    }
  }

  async function startBroadcast(gid, { by = 'auto', drillUid = null } = {}) {
    const cfg = ctx.gcfg(gid);
    if (!drillUid) {
      const open = Object.values(jobs()).find((j) => j.gid === gid && !j.closed && !j.drill);
      if (open) return { already: true, job: open };
    }
    const queue = drillUid ? [drillUid] : audienceOf(gid);
    if (!queue.length) return { empty: true };
    let linkEnc = currentLinkEnc(cfg);
    if (!linkEnc) { const u = await makeInvite(cfg); if (u) linkEnc = encrypt(u); }
    const job = {
      id: randomId(4), gid, name: cfg.recovery.name || tx('Server'), by, startedAt: Date.now(), queue, idx: 0, sent: 0, failed: 0,
      closed: false, drill: !!drillUid, linkEnc,
    };
    jobs()[job.id] = job;
    store.save();
    runJob(job);
    return { job };
  }

  /* ------------------------------------------------------------ sunucu kaybı */
  async function askOwners(gid, name, members, verdict) {
    const cfg = ctx.gcfg(gid);
    const embed = new EmbedBuilder().setColor(0xe74c3c).setTitle(tx('🛑 Access to {truncate} has been lost', { truncate: truncate(name, 60) }))
      .setDescription([
        tx('The server may have been **deleted** or the bot may have been **kicked**; it could not be told apart automatically ({v} verified members were checked).', { v: verdict.checked || 0 }),
        tx('Members who agreed to receive the announcement (voluntarily registered): **{members}**. Send the DMs?', { members }),
        tx('Backup server: {v}', { v: cfg.recovery.backupGuildId ? `\`${cfg.recovery.backupGuildId}\`` : tx('not set') }),
        tx('Sending is done at roughly 1-second intervals (to avoid rate limits).'),
      ].join('\n'));
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`rec:send:${gid}`).setLabel(tx('Send the announcement')).setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`rec:skip:${gid}`).setLabel(tx('Don\'t send')).setStyle(ButtonStyle.Secondary),
    );
    for (const id of ownerIdsFor(cfg)) ctx.dm(id, { embeds: [embed], components: [row] }).catch(() => {});
  }

  async function handleGuildGone(guild) {
    if (guild.available === false) return;
    const gid = guild.id;
    const cfg = ctx.gcfg(gid);
    if (guild.name) cfg.recovery.name = guild.name;
    if (guild.ownerId) cfg.recovery.ownerId = guild.ownerId;
    ctx.save();
    const name = cfg.recovery.name || gid;
    const members = audienceOf(gid).length;
    await ctx.alert({
      guildId: gid, level: 'critical', title: tx('Access to the server was lost: {name}', { name }),
      description: tx('The server may have been deleted or the bot may have been kicked. Checking the status…'), key: `gone:${gid}`,
    });
    if (members < 1) {
      await ctx.alert({ guildId: gid, level: 'warn', title: tx('No voluntary registrations to send the announcement to: {name}', { name }), description: tx('Nobody has registered for the recovery notice; no DMs were sent. In the future, encourage members to use `/opt-in` or link their account.') });
      return;
    }
    // Aynı olay için üyelere ikinci kez DM yağmasın (yinelenen GuildDelete olayı ya da bot yeniden eklenip çıkarılırsa).
    const lb = cfg.recovery.lastBroadcast;
    if (lb && Date.now() - lb.at < 24 * 3600e3) {
      await ctx.alert({ guildId: gid, level: 'warn', title: tx('Announcement not re-sent: {name}', { name }), description: tx('An announcement was already sent to {sent} people in the last 24 hours. If needed, send it manually: `/recovery announce`.', { sent: lb.sent }) });
      return;
    }
    let verdict = { verdict: 'unknown', checked: 0 };
    try { verdict = await ctx.oauth.checkGuildGone(gid); } catch (e) { log.warn('could not check server status:', e.message); }
    if (verdict.verdict === 'exists') {
      await ctx.alert({ guildId: gid, level: 'critical', title: tx('The bot was kicked from the server: {name}', { name }), description: tx('The server still exists (it appears in the verified members\' server lists). The announcement was NOT sent. Re-add the bot and investigate why it was kicked.') });
      return;
    }
    if (verdict.verdict === 'gone' && cfg.recovery.autoBroadcast) {
      await ctx.alert({ guildId: gid, level: 'critical', title: tx('The server was confirmed DELETED: {name}', { name }), description: tx('It is no longer in the server lists of {checked} verified members. Starting the announcement for {members} voluntarily registered people.', { checked: verdict.checked, members }) });
      await startBroadcast(gid, { by: 'auto' });
      return;
    }
    await askOwners(gid, name, members, verdict);
  }

  client.on(Events.GuildDelete, (guild) => { handleGuildGone(guild).catch((e) => log.error('GuildDelete handling error:', e)); });
  client.on(Events.GuildUpdate, (_o, g) => {
    const r = ctx.gcfg(g.id).recovery;
    if (r.name !== g.name || r.ownerId !== g.ownerId) { r.name = g.name; r.ownerId = g.ownerId; ctx.save(); }
  });
  // Bot geri eklendiyse açık duyuruyu durdur.
  client.on(Events.GuildCreate, (g) => {
    for (const j of Object.values(jobs())) if (j.gid === g.id && !j.closed && !j.drill) { j.closed = true; store.save(); }
  });

  /* ------------------------------------------------------------ iki anahtarlı hedef değişikliği */
  async function applyPending(gid, how) {
    const cfg = ctx.gcfg(gid);
    const p = cfg.recovery.pending;
    if (!p) return false;
    cfg.recovery.backupGuildId = p.backupGuildId;
    cfg.recovery.linkEnc = p.linkEnc;
    cfg.recovery.pending = null;
    ctx.save();
    const g = client.guilds.cache.get(gid);
    await ctx.alert({
      guild: g || undefined, guildId: gid, level: 'high', title: tx('Recovery target (backup server) updated'),
      description: tx('New backup server: `{v}`{v2}\nSuggested by: <@{by}> • {how}', { v: p.backupGuildId || '-', v2: p.linkEnc ? tx(' • invite link set') : '', by: p.by, how }),
    });
    return true;
  }

  async function notifyProposal(gid, p, name) {
    const cfg = ctx.gcfg(gid);
    const approvers = (p.key === 'main' ? env.backupOwnerIds : env.ownerIds).filter((id) => id !== p.by);
    const informed = (p.key === 'main' ? env.ownerIds : env.backupOwnerIds).filter((id) => id !== p.by);
    const embed = new EmbedBuilder().setColor(0xe67e22).setTitle(tx('Recovery target change proposed'))
      .setDescription([
        tx('Server: **{truncate}**', { truncate: truncate(name, 60) }),
        tx('Proposed by: <@{by}>', { by: p.by }),
        tx('New backup server: `{v}`{v2}', { v: p.backupGuildId || '-', v2: p.linkEnc ? tx(' • new invite link') : '' }),
        tx('Applies automatically: {unixRel} ({fmtDuration} delay)', { unixRel: unixRel(p.applyAt), fmtDuration: fmtDuration(cfg.recovery.delayHours * 3600e3) }),
        tx('If **you did not make this change, cancel it right away**: the account may have been compromised.'),
      ].join('\n'));
    const rowFor = (canApprove) => {
      const row = new ActionRowBuilder();
      if (canApprove) row.addComponents(new ButtonBuilder().setCustomId(`rec:ok:${p.id}`).setLabel(tx('Approve (apply now)')).setStyle(ButtonStyle.Success));
      row.addComponents(new ButtonBuilder().setCustomId(`rec:cancel:${p.id}`).setLabel(tx('Cancel the change')).setStyle(ButtonStyle.Danger));
      return row;
    };
    for (const id of approvers) ctx.dm(id, { embeds: [embed], components: [rowFor(true)] }).catch(() => {});
    for (const id of informed) ctx.dm(id, { embeds: [embed], components: [rowFor(false)] }).catch(() => {});
  }

  /* ------------------------------------------------------------ düğmeler */
  ctx.router.button('rec:', async (i) => {
    const [, act, arg] = i.customId.split(':');

    if (act === 'join') {
      const now = Date.now();
      if (now - (joinCool.get(i.user.id) || 0) < 5000) return respond(i, tx('⏳ Wait a moment.'));
      joinCool.set(i.user.id, now);
      const cfg = ctx.gcfg(arg);
      const bg = cfg.recovery.backupGuildId;
      if (!bg) return respond(i, tx('ℹ️ The backup server hasn\'t been set yet. Wait for the admins\' announcement.'));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const r = await ctx.oauth.addToGuild(i.user.id, bg);
      if (r.ok) return respond(i, r.already ? tx('✅ You\'re already in the backup server.') : tx('✅ You\'ve been added to the backup server! Open Discord and check.'));
      return respond(i, tx('⚠️ Could not add you automatically. Use the **Join the backup server** link in the message.'));
    }

    if (act === 'ok' || act === 'cancel') {
      const found = Object.keys(store.data.guilds).map((g) => [g, ctx.gcfg(g).recovery.pending]).find(([, p]) => p && p.id === arg);
      if (!found) return respond(i, tx('ℹ️ This request is no longer valid (it has been applied or cancelled).'));
      const [gid, p] = found;
      const isOwner = ctx.isBotOwner(i.user.id) || ctx.isBackupOwner(i.user.id);
      if (!isOwner) return respond(i, tx('🔒 This button isn\'t yours.'));
      if (act === 'cancel') {
        ctx.gcfg(gid).recovery.pending = null;
        ctx.save();
        await ctx.alert({ guildId: gid, level: 'high', title: tx('Recovery target change CANCELLED'), description: tx('Cancelled by: <@{userId}> • Proposed by: <@{by}>', { userId: i.user.id, by: p.by }) });
        return i.update({ content: tx('❌ The change was cancelled.'), embeds: [], components: [] });
      }
      const otherKey = p.key === 'main' ? ctx.isBackupOwner(i.user.id) && !ctx.isBotOwner(i.user.id) : ctx.isBotOwner(i.user.id);
      if (!otherKey || i.user.id === p.by) return respond(i, tx('🔒 Only the **other key** holder can approve the change.'));
      await applyPending(gid, `onaylayan: <@${i.user.id}>`);
      return i.update({ content: tx('✅ Approved and applied.'), embeds: [], components: [] });
    }

    if (act === 'send' || act === 'skip') {
      if (!canConfirm(arg, i.user.id)) return respond(i, tx('🔒 This button isn\'t yours.'));
      if (act === 'skip') return i.update({ content: tx('👍 The announcement will not be sent.'), embeds: [], components: [] });
      await i.update({ content: tx('⏳ Starting the announcement…'), embeds: [], components: [] });
      const r = await startBroadcast(arg, { by: `<@${i.user.id}>` });
      return i.editReply({ content: r.already ? tx('ℹ️ An announcement is already in progress.') : r.empty ? tx('ℹ️ Nobody has registered voluntarily; no DMs were sent.') : tx('📨 Announcement started: {length} voluntarily registered people. I\'ll let you know when it\'s done.', { length: r.job.queue.length }) });
    }
  });

  /* ------------------------------------------------------------ komutlar */
  ctx.router.add(
    new SlashCommandBuilder()
      .setName('recovery')
      .setDescription('Announcement and backup server for members if the server is lost')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('status').setDescription('Show the recovery settings'))
      .addSubcommand((s) => s.setName('target').setDescription('Set the backup server / invite link (needs a 12-hour wait)')
        .addStringOption((o) => o.setName('server-id').setDescription('ID of the backup server (the bot must be there too)').setMaxLength(25))
        .addStringOption((o) => o.setName('invite').setDescription('Permanent Discord invite (discord.gg/...)').setMaxLength(100)))
      .addSubcommand((s) => s.setName('clear-target').setDescription('Cancel a pending target change'))
      .addSubcommand((s) => s.setName('set-text').setDescription('Change the announcement text'))
      .addSubcommand((s) => s.setName('drill').setDescription('Try the announcement by sending it only to yourself'))
      .addSubcommand((s) => s.setName('announce').setDescription('Send the announcement now to voluntarily registered members'))
      .addSubcommand((s) => s.setName('stop').setDescription('Stop the announcement in progress'))
      .addSubcommand((s) => s.setName('auto').setDescription('Start the announcement automatically when the server is deleted')
        .addBooleanOption((o) => o.setName('enabled').setDescription('Enabled?').setRequired(true))),
    async (i) => {
      const sub = i.options.getSubcommand();
      const gid = i.guildId;
      const cfg = ctx.gcfg(gid);
      const r = cfg.recovery;
      const uid = i.user.id;
      const isMgr = ctx.canAdmin(i.guild, uid);
      const isAny = isMgr || ctx.isBackupOwner(uid);

      if (sub === 'status') {
        if (!isAny) return respond(i, tx('🔒 This information is for bot owners only.'));
        const alive = audienceOf(gid).length;
        const bg = r.backupGuildId && client.guilds.cache.get(r.backupGuildId);
        const e = new EmbedBuilder().setColor(0x3498db).setTitle(tx('🆘 Recovery status')).addFields(
          { name: tx('Voluntarily registered (will get the DM)'), value: tx('{alive} (linked their account: {count})', { alive, count: ctx.oauth.count(gid) }), inline: true },
          { name: tx('Auto-announce'), value: r.autoBroadcast ? tx('On') : tx('Off'), inline: true },
          { name: tx('Backup server'), value: r.backupGuildId ? `${bg ? `**${bg.name}**` : tx('the bot isn\'t there!')} (\`${r.backupGuildId}\`)` : tx('not set'), inline: false },
          { name: tx('Invite link'), value: r.linkEnc ? tx('set (stored encrypted)') : (r.backupGuildId ? tx('none — the bot creates a new invite at announcement time') : tx('none')), inline: false },
          { name: tx('Pending change'), value: r.pending ? tx('Proposed by <@{by}> • takes effect {unixRel}', { by: r.pending.by, unixRel: unixRel(r.pending.applyAt) }) : tx('none'), inline: false },
          { name: tx('Last announcement'), value: r.lastBroadcast ? tx('{sent}/{total} sent • <t:{floor}:R>', { sent: r.lastBroadcast.sent, total: r.lastBroadcast.total, floor: Math.floor(r.lastBroadcast.at / 1000) }) : tx('none'), inline: false },
          { name: tx('Keys'), value: tx('Primary: {length} people • Backup: {length2} people{v}', { length: env.ownerIds.length, length2: env.backupOwnerIds.length, v: env.backupOwnerIds.length ? '' : tx(' ⚠️ (no second key)') }), inline: false },
        );
        return respond(i, { embeds: [e] });
      }

      if (sub === 'target' || sub === 'clear-target') {
        if (!isAny) return respond(i, tx('🔒 Only the primary or backup key holder can do this.'));
        if (sub === 'clear-target') {
          if (!r.pending) return respond(i, tx('ℹ️ There is no pending change.'));
          r.pending = null;
          ctx.save();
          await ctx.alert({ guild: i.guild, level: 'high', title: tx('Recovery target change cancelled'), description: tx('Cancelled by: <@{uid}>', { uid }) });
          return respond(i, tx('✅ The pending change was cancelled.'));
        }
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        let newGuild = (i.options.getString('server-id') || '').replace(/\D/g, '') || null;
        const invOpt = i.options.getString('invite');
        if (!newGuild && !invOpt) return respond(i, tx('❌ Provide at least one: `server-id` or `invite`.'));
        let linkEnc = r.pending ? r.pending.linkEnc : r.linkEnc;
        if (invOpt) {
          const inv = normalizeInvite(invOpt);
          if (!inv) return respond(i, tx('❌ Only a Discord invite of the form `discord.gg/...` is accepted.'));
          const fetched = await client.fetchInvite(inv.code).catch(() => null);
          if (!fetched) return respond(i, tx('❌ The invite is invalid or has expired.'));
          if (fetched.expiresTimestamp) return respond(i, tx('❌ This invite has an expiry. Create a permanent (never-expiring) invite.'));
          if (newGuild && fetched.guild && fetched.guild.id !== newGuild) return respond(i, tx('❌ This invite doesn\'t belong to the server ID you gave.'));
          if (!newGuild && fetched.guild) newGuild = fetched.guild.id;
          linkEnc = encrypt(inv.url);
        }
        newGuild ||= r.backupGuildId;
        if (newGuild === gid) return respond(i, tx('❌ The backup server cannot be the protected server itself.'));
        if (!newGuild || !client.guilds.cache.has(newGuild)) return respond(i, tx('❌ The bot isn\'t in the backup server. Add the bot to that server first (the bot\'s "Public" setting must be off).'));
        const first = !r.backupGuildId && !r.linkEnc;
        const p = { id: randomId(4), by: uid, key: keyOf(uid), at: Date.now(), applyAt: Date.now() + r.delayHours * 3600e3, backupGuildId: newGuild, linkEnc };
        r.pending = p;
        ctx.save();
        if (first) {
          await applyPending(gid, tx('initial setup (no waiting period)'));
          return respond(i, tx('✅ Backup server set: `{newGuild}`.', { newGuild }));
        }
        await notifyProposal(gid, p, r.name || i.guild.name);
        await ctx.alert({
          guild: i.guild, level: 'warn', title: tx('Recovery target change proposed'),
          description: tx('<@{uid}> proposed changing the backup server to `{newGuild}`. It will be applied {unixRel}; the other key holder can approve or cancel it.', { uid, newGuild, unixRel: unixRel(p.applyAt) }),
        });
        return respond(i, tx('⏳ The change will be applied in {fmtDuration}. The other key holder has been notified; if they approve it applies immediately, if they cancel it is never applied.', { fmtDuration: fmtDuration(r.delayHours * 3600e3) }));
      }

      if (!isMgr) return respond(i, tx('🔒 This action is only for the primary key holder (the bot owner).'));

      if (sub === 'auto') {
        r.autoBroadcast = i.options.getBoolean('enabled', true);
        ctx.save();
        return respond(i, r.autoBroadcast ? tx('✅ If the server is confirmed deleted, the announcement will start automatically.') : tx('✅ Automatic announcement turned off; you\'ll be asked first if the server is lost.'));
      }

      if (sub === 'set-text') {
        const modal = new ModalBuilder().setCustomId('rec:msg').setTitle(tx('Recovery announcement text'))
          .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
            .setCustomId('text').setLabel(tx('Text ({token} = server name). No links.', { token: '{server}' })).setStyle(TextInputStyle.Paragraph)
            .setMaxLength(1500).setRequired(true).setValue((messageOf(r) || defaultMessage('{server}')).slice(0, 1500))));
        return i.showModal(modal);
      }

      if (sub === 'drill') {
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const out = await startBroadcast(gid, { by: `<@${uid}>`, drillUid: uid });
        return respond(i, out.job ? tx('🧪 Drill DM sent. Check your DMs (if they\'re closed, open them and try again).') : tx('❌ Could not be started.'));
      }

      if (sub === 'stop') {
        const open = Object.values(jobs()).filter((j) => j.gid === gid && !j.closed);
        for (const j of open) j.closed = true;
        ctx.save();
        return respond(i, open.length ? tx('⏹️ {length} announcements stopped.', { length: open.length }) : tx('ℹ️ There is no announcement in progress.'));
      }

      // duyur
      const alive = audienceOf(gid).length;
      if (!alive) return respond(i, tx('ℹ️ Nobody has registered voluntarily; there is nobody to send DMs to. Members can register with `/opt-in`.'));
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`rec:send:${gid}`).setLabel(tx('Yes, send to {alive} volunteers', { alive })).setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`rec:skip:${gid}`).setLabel(tx('Cancel')).setStyle(ButtonStyle.Secondary),
      );
      return respond(i, { content: tx('⚠️ This sends a private message to **{alive} members** who gave consent. Use it only for a real crisis. Try the content first with `/recovery drill`.', { alive }), components: [row] });
    },
  );

  ctx.router.modal('rec:msg', async (i) => {
    if (!i.guild || !ctx.canAdmin(i.guild, i.user.id)) return respond(i, tx('🔒 This action is only for the primary key holder.'));
    const text = i.fields.getTextInputValue('text').trim();
    if (!text) return respond(i, tx('❌ The text cannot be empty.'));
    if (hasLink(text)) return respond(i, tx('❌ The text cannot contain links (to prevent phishing). The backup server link is added automatically as a button.'));
    ctx.gcfg(i.guildId).recovery.message = text;
    ctx.save();
    await ctx.alert({ guild: i.guild, level: 'info', title: tx('Recovery announcement text changed'), description: tx('Changed by: <@{userId}>', { userId: i.user.id }) });
    return respond(i, tx('✅ Text saved. See how it looks with `/recovery drill`.'));
  });

  /* ------------------------------------------------------------ yaşam döngüsü */
  const api = {
    startBroadcast,
    normalizeInvite,
    touch(guild) {
      const r = ctx.gcfg(guild.id).recovery;
      if (r.name !== guild.name || r.ownerId !== guild.ownerId) { r.name = guild.name; r.ownerId = guild.ownerId; ctx.save(); }
    },
    // Yeniden başlatmada yarım kalan duyuruları sürdür.
    resume() {
      for (const job of Object.values(jobs())) {
        if (!job.closed && job.idx < job.queue.length) { log.info(`resuming recovery announcement: ${job.id} (${job.idx}/${job.queue.length})`); runJob(job); }
      }
    },
  };
  ctx.recovery = api;

  ctx.every(60e3, async () => {
    for (const gid of Object.keys(store.data.guilds)) {
      const p = ctx.gcfg(gid).recovery.pending;
      if (p && p.applyAt <= Date.now()) await ctx.runIn(gid, () => applyPending(gid, tx('waiting period elapsed')));
    }
  }, 'recovery-pending');
  ctx.every(6 * 3600e3, () => {
    const cut = Date.now() - 30 * 864e5;
    for (const [id, j] of Object.entries(jobs())) if (j.closed && (j.endedAt || j.startedAt) < cut) delete jobs()[id];
    store.save();
  }, 'recovery-gc');
}

module.exports = { name: 'recovery', init, normalizeInvite, hasLink };
