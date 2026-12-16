'use strict';
const { tx } = require('../i18n');
// Süreli (JIT) yönetici yetkisi: kalıcı "yönetici" yok. Gerektiğinde ikinci bir kişinin onayıyla süreli rol verilir, süre bitince otomatik alınır.
const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, InteractionContextType, MessageFlags } = require('discord.js');
const { randomId } = require('../crypto');
const { respond, parseDuration, fmtDuration, unixRel, truncate } = require('../util');

const PENDING_TTL = 30 * 60e3;

function init(ctx) {
  const { client, env, store, log } = ctx;
  const items = () => store.data.jit;
  const timers = new Map();

  const approverIds = (guild, requesterId) => {
    const cfg = ctx.gcfg(guild.id);
    const s = new Set([...cfg.jit.approvers, ...env.ownerIds]);
    if (!s.size && guild.ownerId) s.add(guild.ownerId);
    s.delete(requesterId);
    return s;
  };

  const isEligible = (guild, member) => {
    const el = ctx.gcfg(guild.id).jit.eligible;
    if (el.includes(member.id)) return true;
    if (member.roles.cache.some((r) => el.includes(r.id))) return true;
    return !el.length && ctx.isTrusted(guild, member.id);
  };

  /* ------------------------------------------------------------ süre yönetimi */
  function clear(id) {
    const t = timers.get(id);
    if (t) clearTimeout(t);
    timers.delete(id);
  }

  function arm(it) {
    clear(it.id);
    const delay = Math.max(1000, Math.min(it.until - Date.now(), 2 ** 31 - 1));
    const t = setTimeout(() => Promise.resolve(ctx.runIn(it.gid, () => expire(it.id))).catch((e) => log.error('JIT expiry error:', e)), delay);
    if (t.unref) t.unref();
    timers.set(it.id, t);
  }

  const RETRY_MS = 2 * 60e3; // a role that could not be taken away is retried every 2 minutes ...
  const MAX_TRIES = 30; // ... for an hour, then an administrator has to step in

  /** true = the member no longer holds the role (removed now, already gone, or no longer in the server). */
  async function takeRole(it, why) {
    const guild = client.guilds.cache.get(it.gid);
    if (!guild) return true;
    let m;
    try { m = await guild.members.fetch(it.uid); } catch (e) { return !!e && e.code === 10007; }
    if (!m || !m.roles.cache.has(it.rid)) return true;
    try { await m.roles.remove(it.rid, `Kalkan JIT: ${why}`); return true; } catch { return false; }
  }

  // The temporary admin role must really disappear. A failed removal (role order changed, API error, rate limit) used to be
  // swallowed while the request was marked "ended", so the admin role could stay on the account forever without anyone knowing.
  async function revoke(it, why) {
    clear(it.id);
    it.endedAt = Date.now();
    const guild = client.guilds.cache.get(it.gid);
    if (await takeRole(it, why)) {
      it.status = 'ended';
      delete it.tries;
      store.save();
      if (guild) await ctx.alert({ guild, level: 'info', title: tx('Temporary access ended'), description: `<@${it.uid}> — ${why}` });
      return;
    }
    it.status = 'removing';
    it.tries = (it.tries || 0) + 1;
    store.save();
    if (it.tries === 1 && guild) {
      await ctx.alert({ topic: 'attacks',
        guild, level: 'critical', title: tx('Temporary admin access could NOT be removed'),
        description: tx('<@{uid}> still has <@&{rid}> although the time is over ({why}). I keep trying every 2 minutes; if it keeps failing, remove the role by hand and check that my role is above it.', { uid: it.uid, rid: it.rid, why }),
      });
    }
    if (it.tries < MAX_TRIES) {
      const t = setTimeout(() => Promise.resolve(ctx.runIn(it.gid, () => revoke(it, why))).catch((e) => log.error('JIT retry error:', e)), RETRY_MS);
      if (t.unref) t.unref();
      timers.set(it.id, t);
    }
  }

  async function expire(id) {
    const it = items()[id];
    if (!it || it.status !== 'active') return;
    if (it.until > Date.now() + 5000) return arm(it);
    await revoke(it, tx('time expired'));
  }

  ctx.jit = {
    list: (gid) => Object.values(items()).filter((x) => x.gid === gid),
    restore() {
      for (const it of Object.values(items())) {
        if (it.status === 'removing') { revoke(it, tx('time expired (the bot restarted)')).catch(() => {}); continue; }
        if (it.status !== 'active') continue;
        if (it.until <= Date.now()) revoke(it, tx('time expired (the bot restarted)')).catch(() => {});
        else arm(it);
      }
    },
    async revokeAll(gid, why = tx('bulk revoke')) {
      let n = 0;
      for (const it of Object.values(items())) if (it.gid === gid && it.status === 'active') { await revoke(it, why); n++; }
      return n;
    },
  };

  /* ------------------------------------------------------------ komut */
  ctx.router.add(
    new SlashCommandBuilder()
      .setName('elevate')
      .setDescription('Time-limited admin access (with second-person approval)')
      .setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('request').setDescription('Request time-limited access')
        .addStringOption((o) => o.setName('reason').setDescription('Why is it needed?').setRequired(true).setMaxLength(200))
        .addStringOption((o) => o.setName('duration').setDescription('Duration (e.g. 30m, 2h). Default 1h').setMaxLength(20)))
      .addSubcommand((s) => s.setName('drop').setDescription('Drop your time-limited access early'))
      .addSubcommand((s) => s.setName('revoke').setDescription('Cancel a pending request or a time lock')
        .addStringOption((o) => o.setName('id').setDescription('Request or lock ID').setRequired(true).setMaxLength(80)))
      .addSubcommand((s) => s.setName('list').setDescription('Show active and pending access')),
    async (i) => {
      const guild = i.guild;
      const cfg = ctx.gcfg(guild.id);
      const sub = i.options.getSubcommand();
      const uid = i.user.id;

      if (sub === 'list') {
        if (!ctx.isTrusted(guild, uid) && !cfg.jit.approvers.includes(uid)) return respond(i, tx('🔒 This list is for trusted users only.'));
        const act = ctx.jit.list(guild.id).filter((x) => x.status === 'active' || x.status === 'pending' || x.status === 'removing');
        const locks = ctx.timelock ? ctx.timelock.list(guild.id) : [];
        const lines = [
          ...act.map((x) => `${x.status === 'active' ? '🟢' : x.status === 'removing' ? '🔴' : '🟡'} \`${x.id}\` <@${x.uid}> — ${x.status === 'active' ? tx('ends {unixRel}', { unixRel: unixRel(x.until) }) : x.status === 'removing' ? tx('role could not be removed, retrying') : tx('awaiting approval')} — ${truncate(x.reason, 60)}`),
          ...locks.map((t) => `🔒 \`${t.id}\` <@${t.uid}> → <@&${t.rid}> ${unixRel(t.at)}`),
        ];
        return respond(i, lines.length ? lines.join('\n') : tx('ℹ️ No active or pending entries.'));
      }

      if (sub === 'revoke') {
        const id = i.options.getString('id', true).trim();
        if (ctx.timelock && store.data.timelock[id]) {
          if (!ctx.isTrusted(guild, uid)) return respond(i, tx('🔒 Only trusted users can cancel a time lock.'));
          ctx.timelock.cancel(id);
          return respond(i, tx('✅ Time lock cancelled; the role will not be granted.'));
        }
        const it = items()[id];
        if (!it || it.gid !== guild.id) return respond(i, tx('❌ No such entry was found.'));
        if (it.uid !== uid && !approverIds(guild, '').has(uid)) return respond(i, tx('🔒 Only the requester or the approvers can cancel this request.'));
        if (it.status === 'active') { await revoke(it, tx('cancelled: <@{uid}>', { uid })); return respond(i, tx('✅ Access revoked.')); }
        if (it.status !== 'pending') return respond(i, tx('ℹ️ This request has already ended.'));
        it.status = 'cancelled';
        store.save();
        return respond(i, tx('✅ Request cancelled.'));
      }

      if (sub === 'drop') {
        const mine = ctx.jit.list(guild.id).find((x) => x.uid === uid && x.status === 'active');
        if (!mine) return respond(i, tx('ℹ️ You have no active time-limited access.'));
        await revoke(mine, tx('the user dropped it themselves'));
        return respond(i, tx('✅ Your access has been revoked.'));
      }

      // al
      const role = cfg.jit.roleId && guild.roles.cache.get(cfg.jit.roleId);
      if (!role) return respond(i, tx('ℹ️ Time-limited access is off: first set a role with `/config jit`.'));
      const member = i.member;
      if (!isEligible(guild, member)) return respond(i, tx('🔒 You are not allowed to request time-limited access.'));
      if (member.roles.cache.has(role.id)) return respond(i, tx('ℹ️ You already have this role.'));
      if (ctx.jit.list(guild.id).some((x) => x.uid === uid && (x.status === 'active' || (x.status === 'pending' && Date.now() - x.at < PENDING_TTL)))) {
        return respond(i, tx('ℹ️ You already have an active or pending request.'));
      }
      const approvers = approverIds(guild, uid);
      if (!approvers.size) return respond(i, tx('❌ No second person is set up to approve. Add an approver with `/config jit`.'));
      let ms = parseDuration(i.options.getString('duration') || '1sa');
      if (!ms) return respond(i, tx('❌ Couldn\'t understand the duration. Example: `30m`, `2h`.'));
      ms = Math.max(5 * 60e3, Math.min(ms, cfg.jit.maxHours * 3600e3));
      const it = { id: randomId(3), gid: guild.id, uid, rid: role.id, ms, reason: i.options.getString('reason', true), at: Date.now(), status: 'pending' };
      items()[it.id] = it;
      store.save();

      const embed = new EmbedBuilder().setColor(0xe67e22).setTitle(tx('🔑 Time-limited admin access request'))
        .setDescription(tx('<@{uid}> is requesting the **{name}** role for **{fmtDuration}**.', { uid, name: role.name, fmtDuration: fmtDuration(ms) }))
        .addFields({ name: tx('Reason'), value: truncate(it.reason, 300) }, { name: tx('Request ID'), value: `\`${it.id}\`` })
        .setFooter({ text: tx('The approver must be a different person from the requester. If the request isn\'t approved within 30 min, it expires.') });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`jit:ok:${it.id}`).setLabel(tx('Approve')).setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`jit:no:${it.id}`).setLabel(tx('Deny')).setStyle(ButtonStyle.Danger),
      );
      await ctx.sendToChannel(guild, cfg.channels.alert || cfg.channels.log, { embeds: [embed], components: [row] });
      for (const id of [...approvers].slice(0, 10)) ctx.dm(id, { embeds: [embed], components: [row] }).catch(() => {});
      return respond(i, tx('⏳ Request sent (`{itId}`). The approvers have been notified; the role is granted automatically once approved.', { itId: it.id }));
    },
  );

  ctx.router.button('jit:', async (i) => {
    const [, act, id] = i.customId.split(':');
    const it = items()[id];
    if (!it || it.status !== 'pending') return respond(i, tx('ℹ️ This request is no longer valid.'));
    if (Date.now() - it.at > PENDING_TTL) { it.status = 'expired'; store.save(); return respond(i, tx('⌛ Your request has expired. Request again.')); }
    const guild = client.guilds.cache.get(it.gid);
    if (!guild) return respond(i, tx('❌ The server is unreachable.'));
    if (!approverIds(guild, it.uid).has(i.user.id)) return respond(i, tx('🔒 You are not allowed to approve this request (a requester cannot approve their own request).'));

    if (act === 'no') {
      it.status = 'denied';
      it.by = i.user.id;
      store.save();
      ctx.dm(it.uid, tx('❌ Your time-limited access request in the server **{name}** was declined.', { name: guild.name })).catch(() => {});
      await ctx.alert({ guild, level: 'info', title: tx('Time-limited access request declined'), description: tx('<@{uid}>\'s request was declined by <@{userId}>.', { uid: it.uid, userId: i.user.id }) });
      return i.update({ content: tx('❌ Denied (<@{userId}>).', { userId: i.user.id }), embeds: [], components: [] });
    }

    const role = guild.roles.cache.get(it.rid);
    const member = await guild.members.fetch(it.uid).catch(() => null);
    if (!role || !member) return respond(i, tx('❌ Role or user not found.'));
    if (!role.editable) return respond(i, tx('❌ The bot can\'t grant this role: the bot\'s role must be above this role.'));
    try {
      await member.roles.add(role, `Kalkan JIT: approved by ${i.user.tag || i.user.id}`);
    } catch (e) {
      return respond(i, tx('❌ Could not grant the role: {message}', { message: e.message }));
    }
    it.status = 'active';
    it.by = i.user.id;
    it.until = Date.now() + it.ms;
    store.save();
    arm(it);
    ctx.stat(guild.id, 'jitGrant');
    ctx.dm(it.uid, tx('✅ **{name}**: your **{name2}** access was granted for {fmtDuration} (ends {unixRel}). When you\'re done, you can drop it early with `/elevate drop`.', { name: guild.name, name2: role.name, fmtDuration: fmtDuration(it.ms), unixRel: unixRel(it.until) })).catch(() => {});
    await ctx.alert({
      guild, level: 'warn', title: tx('Time-limited admin access granted'),
      description: tx('<@{uid}> → **{name}** ({fmtDuration})\nApprover: <@{userId}>\nReason: {truncate}', { uid: it.uid, name: role.name, fmtDuration: fmtDuration(it.ms), userId: i.user.id, truncate: truncate(it.reason, 200) }),
    });
    return i.update({ content: tx('✅ Approved (<@{userId}>). Ends: {unixRel}', { userId: i.user.id, unixRel: unixRel(it.until) }), embeds: [], components: [] });
  });

  ctx.every(10 * 60e3, () => {
    const now = Date.now();
    for (const [id, it] of Object.entries(items())) {
      if (it.status === 'pending' && now - it.at > PENDING_TTL) it.status = 'expired';
      if (['ended', 'denied', 'cancelled', 'expired'].includes(it.status) && now - (it.endedAt || it.at) > 14 * 864e5) delete items()[id];
    }
    store.save();
  }, 'jit-temizlik');
}

module.exports = { name: 'jit', init };
