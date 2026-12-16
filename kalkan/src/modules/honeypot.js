'use strict';
const { tx } = require('../i18n');
// Tuzak kanalı: normal üyeler asla yazmaz; her kanala toplu mesaj atan ele geçirilmiş hesap/bot buraya da yazar.
const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, InteractionContextType } = require('discord.js');
const { respond, code } = require('../util');

function init(ctx) {
  const { client } = ctx;

  ctx.honeypot = {
    async hit(message, member) {
      const guild = message.guild;
      const uid = member.id;
      await message.delete().catch(() => {});
      ctx.stat(guild.id, 'honeypot');

      // Sunucu sahibi/bot sahibi tuzağa yazdıysa hesabı ele geçirilmiş olabilir; otomatik müdahale edilemez.
      if (guild.ownerId === uid || ctx.isBotOwner(uid)) {
        await ctx.alert({ topic: 'attacks',
          guild, level: 'critical', title: tx('A message was sent to the trap channel from the SERVER OWNER\'s account'),
          description: tx('<@{uid}> wrote in the trap channel. A normal user never does this; the account may have been compromised, or this was a test.', { uid }),
          key: `honeypot-owner:${uid}`,
        });
        return;
      }
      const actions = [];
      try {
        if (member.moderatable) {
          await member.timeout(24 * 60 * 60e3, 'Kalkan: wrote in the trap channel');
          actions.push(tx('Timed out for 24 hours'));
        }
      } catch { /* yetki yetersiz */ }
      const del = await ctx.msgbuf.deleteRecent(guild, uid, 15 * 60e3);
      if (del) actions.push(tx('{del} messages deleted', { del }));
      if (ctx.risk) await ctx.risk.signal(guild, uid, 50, tx('Wrote in the trap channel'));
      if (ctx.watch) ctx.watch.add(guild.id, uid, { reason: tx('Wrote in the trap channel'), by: client.user.id, days: 3 });
      await ctx.alert({ topic: 'attacks',
        guild, level: 'high', title: tx('Trap channel triggered'),
        description: tx('<@{uid}> ({code}) wrote in the trap channel.\nActions taken: {v}\n\nIf this is a genuine user, you can release them with `/member rollback` and by removing the timeout.', { uid, code: code(uid), v: actions.join(', ') || tx('failed (the bot may lack permissions)') }),
        key: `honeypot:${uid}`,
      });
    },
  };

  ctx.router.add(
    new SlashCommandBuilder()
      .setName('honeypot')
      .setDescription('Trap channel management')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('setup').setDescription('Create the trap channel automatically'))
      .addSubcommand((s) => s.setName('remove').setDescription('Remove the trap channel record (the channel is not deleted)')),
    async (i) => {
      if (!ctx.canAdmin(i.guild, i.user.id)) return respond(i, tx('🔒 Only bot owners can change this setting.'));
      const cfg = ctx.gcfg(i.guildId);
      if (i.options.getSubcommand() === 'remove') {
        cfg.channels.honeypot = [];
        ctx.save();
        return respond(i, tx('✅ Trap channel record removed.'));
      }
      await i.deferReply({ flags: 64 });
      try {
        const ch = await i.guild.channels.create({
          name: 'yazmayin-otomatik-koruma',
          type: ChannelType.GuildText,
          topic: tx('WARNING: Do not write in this channel! Any account that writes here is automatically timed out for security.'),
          reason: 'Kalkan: trap channel',
        });
        await ch.send({
          embeds: [new EmbedBuilder().setColor(0xe74c3c).setTitle(tx('🍯 DO NOT write in this channel')).setDescription(
            tx('This channel is a security trap. Any account that writes here is **automatically timed out for 24 hours**.\nUse the other channels for normal chat.'),
          )],
        }).catch(() => {});
        if (!cfg.channels.honeypot.includes(ch.id)) cfg.channels.honeypot.push(ch.id);
        ctx.save();
        return respond(i, tx('✅ Trap channel set up: <#{chId}>\nTip: move the channel to the **very bottom** of the channel list. The channel must stay visible to everyone so compromised accounts can see it too.', { chId: ch.id }));
      } catch (e) {
        return respond(i, tx('❌ Could not create the channel: {message}', { message: e.message }));
      }
    },
  );
}

module.exports = { name: 'honeypot', init };
