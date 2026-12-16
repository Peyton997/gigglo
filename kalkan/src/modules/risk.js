'use strict';
const { tx } = require('../i18n');
// Risk skoru: şüpheli sinyaller birikir (yarı ömür 6 saat). Eşik aşılınca uyarı, yüksek eşikte geri alınabilir önlem.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { criticalList, rankProblem } = require('../util');

function init(ctx) {
  const { client, store } = ctx;
  const lastAlert = new Map();
  const lastContain = new Map();
  const auditSeen = new Map();
  // A moderator who bans a whole raid at 3 a.m. performs many critical actions in a row; each one must not add risk again
  // (that locked legitimate staff out exactly when the server needed them). One signal per kind per half hour.
  const firstInWindow = (key, ms = 30 * 60e3) => {
    const now = Date.now();
    if (now - (auditSeen.get(key) || 0) < ms) return false;
    auditSeen.set(key, now);
    if (auditSeen.size > 1000) for (const [k, t] of auditSeen) if (now - t > ms) auditSeen.delete(k);
    return true;
  };

  // Why nothing could be done to the account: a role-order problem is far more common than missing permissions, and it has a fix.
  const failureText = (guild, member) => {
    const why = member ? rankProblem(guild, member) : '';
    return why ? tx('Failed: {why}', { why }) : tx('Failed (the bot may lack permissions)');
  };

  const decay = (r) => (r ? Math.max(0, r.score * Math.pow(0.5, (Date.now() - r.at) / (6 * 3600e3))) : 0);

  const api = {
    current(gid, uid) {
      const m = ctx.members.get(gid, uid);
      return Math.round(decay(m && m.risk));
    },

    explain(gid, uid) {
      const m = ctx.members.get(gid, uid);
      return { score: Math.round(decay(m && m.risk)), reasons: (m && m.risk && m.risk.reasons) || [] };
    },

    async signal(guild, userId, points, reason) {
      if (!guild || !userId || (client.user && userId === client.user.id)) return 0;
      const cfg = ctx.gcfg(guild.id);
      if (!cfg.modules.risk) return 0;
      const m = ctx.members.ensure(guild.id, userId);
      const score = Math.min(100, Math.round(decay(m.risk) + points));
      m.risk = { score, at: Date.now(), reasons: [...((m.risk && m.risk.reasons) || []), reason].slice(-8) };
      store.save();

      const now = Date.now();
      if (score >= cfg.risk.containAt) {
        await api.contain(guild, userId, score, m.risk.reasons);
      } else if (score >= cfg.risk.alertAt && now - (lastAlert.get(`${guild.id}:${userId}`) || 0) > 15 * 60e3) {
        lastAlert.set(`${guild.id}:${userId}`, now);
        ctx.stat(guild.id, 'riskAlert');
        await ctx.alert({ topic: 'raids',
          guild, level: 'warn', title: tx('Suspicious behavior (risk score rose)'),
          description: tx('Risk score for <@{userId}>: **{score}/100**.', { userId, score }),
          fields: [{ name: tx('Reasons'), value: m.risk.reasons.map((r) => `• ${r}`).join('\n') }],
        });
      }
      return score;
    },

    // Geri alınabilir müdahale: 1 sa susturma + kritik rolleri alma + son mesajları silme + izlemeye alma.
    async contain(guild, userId, score, reasons) {
      const key = `${guild.id}:${userId}`;
      if (Date.now() - (lastContain.get(key) || 0) < 10 * 60e3) return;
      lastContain.set(key, Date.now());
      const cfg = ctx.gcfg(guild.id);
      const fields = [
        { name: tx('User'), value: `<@${userId}> (\`${userId}\`)`, inline: true },
        { name: tx('Risk score'), value: `${score}/100`, inline: true },
        { name: tx('Reasons'), value: reasons.map((r) => `• ${r}`).join('\n') || '-' },
      ];

      if (guild.ownerId === userId || ctx.isBotOwner(userId)) {
        await ctx.alert({ topic: 'raids',
          guild, level: 'critical', title: tx('Suspicious behavior on an owner / bot owner account'),
          description: tx('This account cannot be automatically contained. It may have been compromised. If you are not the owner, contact the owner immediately.'),
          fields, key: `risk-owner:${userId}`,
        });
        if (cfg.antinuke.ownerPanic && score >= 85 && ctx.panic) {
          await ctx.panic.activate(guild, { by: 'risk', reason: tx('High risk score on an owner account') }).catch(() => {});
        }
        return;
      }

      const actions = [];
      const member = await guild.members.fetch(userId).catch(() => null);
      if (member) {
        try {
          if (member.moderatable) {
            await member.timeout(60 * 60e3, 'Kalkan: high risk score');
            actions.push(tx('Muted for 1 hour'));
          }
        } catch { /* yetki yetersiz */ }
        const strip = member.roles.cache.filter((r) => !r.managed && r.id !== guild.id && r.editable && criticalList(r.permissions).length);
        if (strip.size) {
          try {
            await member.roles.remove([...strip.keys()], 'Kalkan: high risk score');
            ctx.members.ensure(guild.id, userId).stripped = [...strip.keys()];
            actions.push(tx('{size} critical roles were removed', { size: strip.size }));
          } catch { /* yetki yetersiz */ }
        }
      }
      const del = await ctx.msgbuf.deleteRecent(guild, userId);
      if (del) actions.push(tx('{del} messages deleted', { del }));
      if (ctx.watch) ctx.watch.add(guild.id, userId, { reason: `Automatic: risk score ${score}`, by: client.user.id, days: 3 });
      ctx.stat(guild.id, 'riskContain');
      await ctx.alert({ topic: 'raids',
        guild, level: 'critical', title: tx('Account may be compromised — automatic measures taken'),
        description: tx('All measures taken can be reverted. Staff decide: if needed, roles are returned with `/member rollback`.'),
        fields: [...fields, { name: tx('Actions taken'), value: actions.join(', ') || failureText(guild, member) }],
        key: `risk-contain:${userId}`,
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`kb:restore:${guild.id}:${userId}`).setLabel(tx('Restore the user\'s permissions')).setEmoji('🔓').setStyle(ButtonStyle.Primary),
        )],
      });
    },

    // Otomatik önlemleri geri al: roller, susturma, risk skoru. Üye sunucuda değilse null döner.
    async undo(guild, userId, actor = 'staff') {
      const mem = await guild.members.fetch(userId).catch(() => null);
      if (!mem) return null;
      const done = [];
      const n = await api.restoreRoles(guild, userId).catch(() => 0);
      if (n) done.push(tx('{n} roles returned', { n }));
      if (mem.communicationDisabledUntilTimestamp > Date.now()) {
        try { await mem.timeout(null, `Kalkan: reverted by ${actor}`); done.push(tx('timeout removed')); } catch { done.push(tx('could not remove the timeout (permissions)')); }
      }
      const m = ctx.members.get(guild.id, userId);
      if (m && m.risk && m.risk.score) { m.risk = { score: 0, at: Date.now(), reasons: [] }; store.save(); done.push(tx('risk score reset')); }
      return done;
    },

    async restoreRoles(guild, userId) {
      const m = ctx.members.get(guild.id, userId);
      const ids = (m && m.stripped) || [];
      if (!ids.length) return 0;
      const member = await guild.members.fetch(userId).catch(() => null);
      if (!member) return 0;
      const ok = ids.filter((id) => guild.roles.cache.has(id));
      await member.roles.add(ok, 'Kalkan: roles returned').catch(() => {});
      m.stripped = [];
      if (m.risk) m.risk = { score: 0, at: Date.now(), reasons: [] };
      store.save();
      return ok.length;
    },

    // Yönetici/yıkıcı denetim işlemi: olağandışı saat, yeni hesap, yeni katılan.
    async noteAudit(guild, userId, typeName) {
      if (!userId) return;
      const m = ctx.members.get(guild.id, userId);
      if (m && m.n >= 30) {
        const total = m.hours.reduce((a, b) => a + b, 0) || 1;
        if (m.hours[new Date().getUTCHours()] / total < 0.02 && firstInWindow(`${guild.id}:${userId}:hour`)) {
          await api.signal(guild, userId, 20, tx('Admin action at an unusual hour ({typeName})', { typeName }));
        }
      }
      if (m && m.createdAt && Date.now() - m.createdAt < 7 * 864e5 && firstInWindow(`${guild.id}:${userId}:newacct`)) await api.signal(guild, userId, 20, tx('Newly created account performed a critical action'));
      if (m && m.joinedAt && Date.now() - m.joinedAt < 48 * 3600e3 && firstInWindow(`${guild.id}:${userId}:newjoin`)) await api.signal(guild, userId, 20, tx('Newly joined member performed a critical action'));
    },
  };

  ctx.risk = api;
}

module.exports = { name: 'risk', init };
