'use strict';
const { tx } = require('../i18n');
// Acil kilit: kanallarda herkesin yazmasını kapatır, davetleri durdurur, doğrulama seviyesini yükseltir.
const { SlashCommandBuilder, PermissionFlagsBits, PermissionsBitField, ChannelType, InteractionContextType, MessageFlags } = require('discord.js');
const { respond, chunk, toBig, CRIT_MASK, criticalList } = require('../util');

const LOCK_PERMS = ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'CreatePrivateThreads', 'AddReactions'];
const LOCK_FLAGS = Object.fromEntries(LOCK_PERMS.map((p) => [p, false]));
const LOCKABLE = new Set([
  ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildMedia,
  ChannelType.GuildVoice, ChannelType.GuildStageVoice,
].filter((x) => x !== undefined));

function init(ctx) {
  const api = {
    async activate(guild, { by = tx('system'), reason = '', deep = false } = {}) {
      const cfg = ctx.gcfg(guild.id);
      if (cfg.panic.active) return { already: true };
      const saved = { channels: {}, roles: {}, verification: guild.verificationLevel, invitesWereDisabled: false, invites: false };
      try { saved.invitesWereDisabled = !!(guild.features && guild.features.includes('INVITES_DISABLED')); } catch { /* yoksay */ }
      cfg.panic = { active: true, at: Date.now(), by, reason, saved };
      ctx.save();

      const targets = [...guild.channels.cache.values()].filter((c) => LOCKABLE.has(c.type) && c.permissionOverwrites);
      let locked = 0;
      let failed = 0;
      for (const group of chunk(targets, 5)) {
        await Promise.all(group.map(async (ch) => {
          try {
            const ow = ch.permissionOverwrites.cache.get(guild.id);
            saved.channels[ch.id] = { had: !!ow, allow: ow ? ow.allow.bitfield.toString() : '0', deny: ow ? ow.deny.bitfield.toString() : '0' };
            await ch.permissionOverwrites.edit(guild.roles.everyone, LOCK_FLAGS, { reason: 'Kalkan panic: lockdown' });
            locked++;
          } catch {
            delete saved.channels[ch.id];
            failed++;
          }
        }));
        ctx.save();
      }

      const extra = [];
      try {
        if (typeof guild.disableInvites === 'function') {
          await guild.disableInvites(true);
          saved.invites = true;
          extra.push(tx('invites disabled'));
        }
      } catch { /* yetki yok */ }
      try {
        if (guild.verificationLevel < 4) {
          await guild.setVerificationLevel(4, 'Kalkan panic');
          extra.push(tx('verification level raised to the highest'));
        }
      } catch { /* yetki yok */ }

      if (deep) {
        const safe = new Set(cfg.panic.safeRoleIds || []);
        let n = 0;
        for (const role of guild.roles.cache.values()) {
          if (role.id === guild.id || role.managed || !role.editable || safe.has(role.id)) continue;
          if (!criticalList(role.permissions).length) continue;
          try {
            saved.roles[role.id] = toBig(role.permissions).toString();
            await role.setPermissions(new PermissionsBitField(toBig(role.permissions) & ~CRIT_MASK), 'Kalkan panic: deep mode');
            n++;
          } catch { delete saved.roles[role.id]; }
        }
        if (n) extra.push(tx('critical permissions temporarily removed from {n} roles', { n }));
      }
      ctx.save();
      ctx.stat(guild.id, 'panic');
      await ctx.alert({ topic: 'attacks',
        guild, level: 'critical', title: tx('PANIC MODE ACTIVATED'),
        description: tx('Reason: {v}\nStarted by: {by}\n{locked} channels locked{v2}{v3}\n\nTo turn it off: `/panic off` (bot owners only).', { v: reason || '-', by, locked, v2: failed ? tx(', {failed} channels could not be locked', { failed }) : '', v3: extra.length ? `\n${extra.join(', ')}` : '' }),
        key: 'panic-on',
      });
      if (ctx.incident) ctx.incident.postBrief(guild, 1).catch(() => {});
      return { locked, failed, extra };
    },

    async deactivate(guild, by = tx('system')) {
      const cfg = ctx.gcfg(guild.id);
      if (!cfg.panic.active) return { already: true };
      const saved = cfg.panic.saved || { channels: {}, roles: {} };
      let restored = 0;
      for (const group of chunk(Object.entries(saved.channels || {}), 5)) {
        await Promise.all(group.map(async ([id, s]) => {
          const ch = guild.channels.cache.get(id);
          if (!ch || !ch.permissionOverwrites) return;
          try {
            if (!s.had) {
              await ch.permissionOverwrites.delete(guild.roles.everyone, 'Kalkan panic ended');
            } else {
              const allow = BigInt(s.allow);
              const deny = BigInt(s.deny);
              const flags = {};
              for (const p of LOCK_PERMS) {
                const bit = PermissionFlagsBits[p];
                flags[p] = (allow & bit) === bit ? true : (deny & bit) === bit ? false : null;
              }
              await ch.permissionOverwrites.edit(guild.roles.everyone, flags, { reason: 'Kalkan panic ended' });
            }
            restored++;
          } catch { /* kanal silinmiş olabilir */ }
        }));
      }
      for (const [rid, bits] of Object.entries(saved.roles || {})) {
        const role = guild.roles.cache.get(rid);
        if (role) await role.setPermissions(BigInt(bits), 'Kalkan panic ended').catch(() => {});
      }
      try { if (saved.invites && !saved.invitesWereDisabled && typeof guild.disableInvites === 'function') await guild.disableInvites(false); } catch { /* yoksay */ }
      try { if (typeof saved.verification === 'number' && guild.verificationLevel !== saved.verification) await guild.setVerificationLevel(saved.verification, 'Kalkan panic ended'); } catch { /* yoksay */ }
      cfg.panic = { active: false, at: 0, by: null, reason: null, saved: null };
      ctx.save();
      await ctx.alert({ guild, level: 'ok', title: tx('Panic mode ended'), description: tx('{restored} channels restored to their previous state. Ended by: {by}', { restored, by }) });
      return { restored };
    },
  };
  ctx.panic = api;

  ctx.router.add(
    new SlashCommandBuilder()
      .setName('panic')
      .setDescription('Emergency lockdown')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s
        .setName('on').setDescription('Lock down the server (channels, invites, verification)')
        .addBooleanOption((o) => o.setName('deep').setDescription('Also temporarily remove critical permissions from roles'))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(200)))
      .addSubcommand((s) => s.setName('off').setDescription('Lift the lockdown (bot owners only)')),
    async (i) => {
      if (i.options.getSubcommand() === 'on') {
        if (!ctx.isTrusted(i.guild, i.user.id)) return respond(i, tx('🔒 This command is for trusted users only.'));
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const r = await api.activate(i.guild, {
          by: `<@${i.user.id}>`, reason: i.options.getString('reason') || tx('Manual'), deep: !!i.options.getBoolean('deep'),
        });
        return respond(i, r.already ? tx('ℹ️ Panic mode is already on.') : tx('🛑 Panic mode is on. {locked} channels locked.', { locked: r.locked }));
      }
      if (!ctx.canAdmin(i.guild, i.user.id)) return respond(i, tx('🔒 Only bot owners can lift the lockdown.'));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const r = await api.deactivate(i.guild, `<@${i.user.id}>`);
      return respond(i, r.already ? tx('ℹ️ Panic mode is already off.') : tx('✅ Panic mode is off. {restored} channels restored to their previous state.', { restored: r.restored }));
    },
  );
}

module.exports = { name: 'panic', init, LOCK_PERMS };
