'use strict';
const { tx } = require('../i18n');
// Denetim günlüğü hattı: her olayı diske yedekler; anti-nuke sayaçları, rol koruması, bot ekleme koruması, süreli yetki kilidi.
const {
  Events, AuditLogEvent: A, SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, MessageFlags,
  ActionRowBuilder, ButtonBuilder, ButtonStyle,
} = require('discord.js');
const { criticalList, toBig, CRIT_MASK, code, respond, rankProblem, outrankingBots } = require('../util');

const COUNT_MAP = {
  [A.ChannelDelete]: 'channelDelete',
  [A.ChannelCreate]: 'channelCreate',
  [A.RoleDelete]: 'roleDelete',
  [A.RoleCreate]: 'roleCreate',
  [A.MemberBanAdd]: 'ban',
  [A.MemberKick]: 'kick',
  [A.WebhookCreate]: 'webhookCreate',
  [A.MemberPrune]: 'prune',
  [A.EmojiDelete]: 'emojiDelete',
  [A.StickerDelete]: 'stickerDelete',
};
const DESTRUCTIVE = new Set(['channelDelete', 'roleDelete', 'ban', 'kick', 'webhookCreate', 'prune', 'emojiDelete', 'stickerDelete']);
const LABEL = {
  channelDelete: 'channel deletion', roleDelete: 'role deletion', channelCreate: 'channel creation', roleCreate: 'role creation',
  ban: 'mass ban', kick: 'mass kick', webhookCreate: 'webhook creation', prune: 'member prune', emojiDelete: 'emoji deletion',
  stickerDelete: 'sticker deletion',
};
// Plain English labels (used in reasons/logs); labelTx() localizes them for the viewer.
const labelTx = (kind) => tx(LABEL[kind]);
const NOISY = new Set([A.MessageDelete, A.MessagePin, A.MessageUnpin, A.MemberMove, A.MemberDisconnect].filter((x) => x !== undefined));

const counters = new Map();
const bursts = new Map();
const flagged = new Map();
const restoreTimers = new Map();
const made = new Map(); // gid:id → { exec, at, kind } channels/roles someone else created (never "restore" what the attacker built; clean it up instead)
const restoredIds = new Map(); // gid:id → at: things our own restore created (if the attacker deletes them again we must not recreate them in a loop)
const restoreBudget = new Map(); // gid → { at, ch, ro } how much one attack may restore
const cleanTimers = new Map();
const hierSeen = new Map(); // gid → last time the "a bot I cannot stop" warning was sent
const MADE_TTL = 6 * 3600e3;
const BUDGET_MS = 15 * 60e3;
const BUDGET_CH = 80;
const BUDGET_RO = 40;
const botAddSeen = new Map(); // gid:yapan:bot → son ekleme zamanı (aynı botu tekrar eklemek risk puanını katlamasın)

function describe(entry, typeName) {
  const ch = entry.changes || [];
  const nameCh = ch.find((c) => c.key === 'name');
  const name = nameCh ? (nameCh.old ?? nameCh.new) : entry.target && entry.target.name;
  const rec = { type: typeName, actor: entry.executorId || null, target: entry.targetId || null };
  if (name) rec.name = String(name).slice(0, 80);
  if (entry.action === A.MemberRoleUpdate) {
    rec.add = (ch.find((c) => c.key === '$add')?.new || []).map((r) => r.id);
    rec.rem = (ch.find((c) => c.key === '$remove')?.new || []).map((r) => r.id);
  }
  if (entry.action === A.RoleUpdate) {
    const p = ch.find((c) => c.key === 'permissions');
    if (p) { rec.permOld = String(p.old ?? '0'); rec.permNew = String(p.new ?? '0'); }
  }
  if (entry.reason) rec.reason = String(entry.reason).slice(0, 100);
  return rec;
}

function init(ctx) {
  const { client, log, store } = ctx;

  /* ---------------------------------------------------------- süreli yetki kilidi (time-lock) */
  const tlTimers = new Map();
  const timelock = {
    list(gid) { return Object.values(store.data.timelock).filter((t) => !gid || t.gid === gid); },
    schedule(item) {
      store.data.timelock[item.id] = item;
      store.save();
      timelock._arm(item);
    },
    _arm(item) {
      const delay = Math.max(1000, Math.min(item.at - Date.now(), 2 ** 31 - 1));
      const t = setTimeout(() => Promise.resolve(ctx.runIn(item.gid, () => timelock._fire(item.id))).catch((e) => log.error('timelock:', e)), delay);
      if (t.unref) t.unref();
      tlTimers.set(item.id, t);
    },
    async _fire(id) {
      const item = store.data.timelock[id];
      if (!item) return;
      if (item.at > Date.now() + 5000) return timelock._arm(item);
      delete store.data.timelock[id];
      store.save();
      const guild = client.guilds.cache.get(item.gid);
      if (!guild) return;
      const member = await guild.members.fetch(item.uid).catch(() => null);
      const role = guild.roles.cache.get(item.rid);
      if (member && role) {
        await member.roles.add(role.id, 'Kalkan: permission timelock expired').catch(() => {});
        await ctx.alert({ guild, level: 'info', title: tx('Permission timelock expired'), description: tx('Role **{name}** was given to <@{uid}>.', { name: role.name, uid: item.uid }) });
      }
    },
    cancel(id) {
      const had = !!store.data.timelock[id];
      delete store.data.timelock[id];
      const t = tlTimers.get(id);
      if (t) clearTimeout(t);
      tlTimers.delete(id);
      store.save();
      return had;
    },
    restore() { for (const item of Object.values(store.data.timelock)) timelock._arm(item); },
  };
  ctx.timelock = timelock;

  /* ---------------------------------------------------------- yardımcılar */
  const gcMade = () => {
    const now = Date.now();
    for (const [k, v] of made) if (now - v.at > MADE_TTL) made.delete(k);
    for (const [k, at] of restoredIds) if (now - at > MADE_TTL) restoredIds.delete(k);
    while (made.size > 4000) made.delete(made.keys().next().value);
    while (restoredIds.size > 4000) restoredIds.delete(restoredIds.keys().next().value);
  };

  // A deleted channel/role is only worth bringing back if it existed before the attack. Whatever the attacker created itself
  // (the flood of "spam" channels it deleted again, or that an earlier run left behind) and whatever our own restore created
  // (the attacker deleting the restored copy again must not start a create/delete loop) stays dead.
  const isJunk = (guildId, id, exec) => {
    const m = made.get(`${guildId}:${id}`);
    return !!((m && m.exec === exec) || restoredIds.has(`${guildId}:${id}`));
  };

  async function restoreBurst(guild, key) {
    const b = bursts.get(key);
    if (!b || !ctx.backup) return null;
    const exec = key.slice(guild.id.length + 1);
    const wantC = [...b.channels];
    const wantR = [...b.roles];
    b.channels.clear();
    b.roles.clear();
    if (!wantC.length && !wantR.length) return null;
    const channels = wantC.filter((id) => !isJunk(guild.id, id, exec));
    const roles = wantR.filter((id) => !isJunk(guild.id, id, exec));
    let skipped = (wantC.length - channels.length) + (wantR.length - roles.length);
    const now = Date.now();
    let bud = restoreBudget.get(guild.id);
    if (!bud || now - bud.at > BUDGET_MS) { bud = { at: now, ch: 0, ro: 0 }; restoreBudget.set(guild.id, bud); }
    const maxChannels = Math.max(0, BUDGET_CH - bud.ch);
    const maxRoles = Math.max(0, BUDGET_RO - bud.ro);
    if (!channels.length && !roles.length) return skipped ? { channels: 0, roles: 0, skipped } : null;
    const r = await ctx.backup.restoreDeleted(guild, { channels, roles, maxChannels, maxRoles }).catch((e) => { log.error('automatic restore:', e); return null; });
    if (!r) return skipped ? { channels: 0, roles: 0, skipped } : null;
    bud.ch += r.channels || 0;
    bud.ro += r.roles || 0;
    for (const id of r.channelIds || []) restoredIds.set(`${guild.id}:${id}`, now);
    for (const id of r.roleIds || []) restoredIds.set(`${guild.id}:${id}`, now);
    skipped += r.skipped || 0;
    return { ...r, skipped };
  }

  // Delete what a flagged (non-owner) executor built during its create flood: spam channels and roles. Only things it created
  // in the last half hour and that still exist; never for the owner, trusted staff or an allowed bot.
  function cleanTargets(guild, cfg, exec) {
    if (cfg.antinuke.autoClean === false) return { channels: [], roles: [] };
    if (guild.ownerId === exec || ctx.isBotOwner(exec) || ctx.isTrusted(guild, exec) || (cfg.allowedBots || []).includes(exec)) return { channels: [], roles: [] };
    const now = Date.now();
    const channels = [];
    const roles = [];
    for (const [k, v] of made) {
      if (v.exec !== exec || now - v.at > 30 * 60e3 || !k.startsWith(`${guild.id}:`)) continue;
      const id = k.slice(guild.id.length + 1);
      if (v.kind === 'channelCreate' && guild.channels.cache.has(id)) channels.push(id);
      if (v.kind === 'roleCreate') {
        const role = guild.roles.cache.get(id);
        if (role && !role.managed && role.id !== guild.id) roles.push(id);
      }
    }
    return { channels: channels.slice(0, 300), roles: roles.slice(0, 100) };
  }

  async function runCleanup(guild, targets) {
    let ch = 0;
    let ro = 0;
    for (const id of targets.channels) {
      const ok = await guild.channels.delete(id, 'Kalkan: anti-nuke cleanup (created during the attack)').then(() => true).catch(() => false);
      if (ok) ch++;
    }
    for (const id of targets.roles) {
      const role = guild.roles.cache.get(id);
      if (!role) continue;
      const ok = await role.delete('Kalkan: anti-nuke cleanup (created during the attack)').then(() => true).catch(() => false);
      if (ok) ro++;
    }
    return { ch, ro };
  }

  // Dangerous permissions of a bot that cannot be kicked: take away what can still be taken (roles below mine, its own integration role).
  async function neutralizeBot(guild, member) {
    const out = [];
    const strip = member.roles.cache.filter((r) => !r.managed && r.id !== guild.id && r.editable && criticalList(r.permissions).length);
    if (strip.size) {
      try { await member.roles.remove([...strip.keys()], 'Kalkan anti-nuke'); out.push(tx('{size} critical roles were removed', { size: strip.size })); } catch { /* yetki yetersiz */ }
    }
    for (const r of member.roles.cache.values()) {
      if (!r.managed || !r.editable || !criticalList(r.permissions).length || typeof r.setPermissions !== 'function') continue;
      try { await r.setPermissions(0n, 'Kalkan anti-nuke'); out.push(tx('Permissions of the bot role "{name}" were removed', { name: r.name })); } catch { /* yetki yetersiz */ }
    }
    return out;
  }

  async function onTrigger(guild, cfg, exec, kind, count, key, isOwnerTier) {
    ctx.stat(guild.id, 'antinukeTrigger');
    const actions = [];
    if (isOwnerTier) {
      actions.push(tx('Owner/trusted account, so no action was taken against the account'));
      if (cfg.antinuke.ownerPanic && ctx.panic) {
        const r = await ctx.panic.activate(guild, { by: 'anti-nuke', reason: `${LABEL[kind]} ×${count} (owner/trusted account)` }).catch(() => null);
        if (r && !r.already) actions.push(tx('Server locked down (panic)'));
      }
      actions.push(tx('To restore deleted items: /backup restore'));
    } else {
      const member = await guild.members.fetch(exec).catch(() => null);
      if (member) {
        if (member.user.bot) {
          try { await member.kick('Kalkan anti-nuke'); actions.push(tx('Bot was kicked from the server')); } catch {
            const why = rankProblem(guild, member);
            actions.push(why ? tx('Could not kick the bot: {why}', { why }) : tx('Could not kick the bot (check role order)'));
            actions.push(...await neutralizeBot(guild, member));
          }
        } else {
          const strip = member.roles.cache.filter((r) => !r.managed && r.id !== guild.id && r.editable && criticalList(r.permissions).length);
          if (strip.size) {
            try {
              await member.roles.remove([...strip.keys()], 'Kalkan anti-nuke');
              ctx.members.ensure(guild.id, exec).stripped = [...strip.keys()];
              actions.push(tx('{size} critical roles were removed', { size: strip.size }));
            } catch { actions.push(tx('Could not remove roles')); }
          }
          try {
            if (member.moderatable) { await member.timeout(60 * 60e3, 'Kalkan anti-nuke'); actions.push(tx('Muted for 1 hour')); }
          } catch { /* yetki yetersiz */ }
        }
      } else {
        actions.push(tx('Member is not in the server / could not be fetched'));
      }
      if (ctx.risk) await ctx.risk.signal(guild, exec, 40, tx('Anti-nuke: {label} ×{count}', { label: labelTx(kind), count }));
      if (ctx.watch) ctx.watch.add(guild.id, exec, { reason: `Anti-nuke: ${LABEL[kind]} ×${count}`, by: client.user.id, days: 7 });
      if (kind === 'channelCreate' || kind === 'roleCreate') {
        // A create flood has nothing to restore; the junk it left is what needs to go.
        const t = cleanTargets(guild, cfg, exec);
        if (t.channels.length || t.roles.length) {
          actions.push(tx('Deleting what the attacker created: {v} channels, {v2} roles', { v: t.channels.length, v2: t.roles.length }));
          Promise.resolve(runCleanup(guild, t)).catch((e) => log.error('anti-nuke cleanup:', e));
        }
      } else if (cfg.antinuke.autoRestore && (kind === 'channelDelete' || kind === 'roleDelete')) {
        const r = await restoreBurst(guild, key);
        if (r && (r.channels || r.roles)) actions.push(tx('Restored: {v} channels, {v2} roles', { v: r.channels || 0, v2: r.roles || 0 }));
        else if (r && r.skipped) actions.push(tx('Nothing to restore: the deleted items were created by the attacker or already restored ({n})', { n: r.skipped }));
        else actions.push(tx('Could not restore (no backup?)'));
        if (r && (r.channels || r.roles) && r.skipped) actions.push(tx('Skipped {n} items the attacker had created itself', { n: r.skipped }));
      }
    }
    await ctx.alert({ topic: 'attacks',
      guild, level: 'critical', title: tx('ANTI-NUKE: mass destructive action detected'),
      description: tx('<@{exec}> ({code}) performed **{v} ×{count}** in a short time.', { exec, code: code(exec), v: labelTx(kind), count }),
      fields: [{ name: tx('Actions taken'), value: actions.map((a) => `• ${a}`).join('\n') }],
      key: `nuke:${exec}:${kind}`,
    });
    if (ctx.incident) ctx.incident.postBrief(guild, 1).catch(() => {});
  }

  async function countAndAct(entry, guild, cfg, kind) {
    const exec = entry.executorId;
    const now = Date.now();
    const key = `${guild.id}:${exec}`;
    const windowMs = cfg.antinuke.windowSec * 1000;

    if (kind === 'channelDelete' || kind === 'roleDelete') {
      let b = bursts.get(key);
      if (!b || now - b.at > 120e3) { b = { channels: new Set(), roles: new Set(), at: now }; bursts.set(key, b); }
      (kind === 'channelDelete' ? b.channels : b.roles).add(entry.targetId);
      b.at = now;
    }
    if ((kind === 'channelCreate' || kind === 'roleCreate') && entry.targetId) {
      made.set(`${guild.id}:${entry.targetId}`, { exec, at: now, kind });
      if (made.size > 4000) gcMade();
    }
    const ck = `${key}:${kind}`;
    const arr = (counters.get(ck) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    counters.set(ck, arr);

    const isOwnerTier = guild.ownerId === exec || ctx.isBotOwner(exec);
    // A bot the owner explicitly allowed (ticket and moderation bots close channels / ban spammers in bursts) gets 3x the room.
    // A leaked bot token still trips this within seconds of a real nuke.
    const allowedBot = !isOwnerTier && (cfg.allowedBots || []).includes(exec);
    let threshold = cfg.antinuke.thresholds[kind] ?? 5;
    if (ctx.isNight(guild.id)) threshold = Math.max(1, Math.floor(threshold / 2));
    if (isOwnerTier) threshold *= 2;
    else if (allowedBot) threshold *= 3;

    // Every kind of action is flagged on its own. With one flag per executor, an attacker who had tripped "channel deletion"
    // was invisible for the next ten minutes, so a following mass ban or webhook spree raised no alarm at all.
    const fk = `${key}:${kind}`;
    const already = (flagged.get(fk) || 0) > now;
    if (!already) {
      if (arr.length < threshold) return;
      flagged.set(fk, now + 10 * 60e3);
      await onTrigger(guild, cfg, exec, kind, arr.length, key, isOwnerTier);
    } else if (!isOwnerTier && cfg.antinuke.autoRestore && (kind === 'channelDelete' || kind === 'roleDelete')) {
      clearTimeout(restoreTimers.get(key));
      const t = setTimeout(() => Promise.resolve(ctx.runIn(guild.id, () => restoreBurst(guild, key))).catch((e) => log.error('restore burst:', e)), 3000);
      if (t.unref) t.unref();
      restoreTimers.set(key, t);
    } else if (!isOwnerTier && (kind === 'channelCreate' || kind === 'roleCreate')) {
      // The flood goes on after the alarm (the executor could not be removed): keep sweeping up its leftovers.
      clearTimeout(cleanTimers.get(key));
      const t = setTimeout(() => Promise.resolve(ctx.runIn(guild.id, async () => {
        const targets = cleanTargets(guild, cfg, exec);
        if (targets.channels.length || targets.roles.length) await runCleanup(guild, targets);
      })).catch((e) => log.error('cleanup sweep:', e)), 4000);
      if (t.unref) t.unref();
      cleanTimers.set(key, t);
    }
  }

  async function guardMemberRoles(entry, guild, cfg) {
    const added = (entry.changes || []).find((c) => c.key === '$add')?.new || [];
    if (!added.length || cfg.roleGuard.mode === 'off') return;
    const exec = entry.executorId;
    const targetId = entry.targetId;
    const night = ctx.isNight(guild.id);
    for (const r of added) {
      const role = guild.roles.cache.get(r.id);
      if (!role || role.managed) continue;
      const crit = criticalList(role.permissions);
      if (!crit.length) continue;
      const execTrusted = ctx.isTrusted(guild, exec);
      const allowedTarget = cfg.roleGuard.allowAdminIds.includes(targetId);
      const lockH = cfg.roleGuard.timeLockHours;
      let verdict = 'allow';
      if (allowedTarget) verdict = 'allow';
      else if (!execTrusted) verdict = 'revert';
      else if (night && !ctx.isBotOwner(exec)) verdict = 'revert';
      else if (lockH > 0) verdict = 'timelock';

      const member = await guild.members.fetch(targetId).catch(() => null);
      const info = `<@${exec}> → <@${targetId}>: **${role.name}** (${crit.join(', ')})`;
      if (verdict === 'allow') {
        await ctx.alert({ topic: 'bots', guild, level: 'info', title: tx('Role with critical permissions was given'), description: info });
      } else if (verdict === 'revert') {
        if (member) await member.roles.remove(role.id, 'Kalkan: unauthorized critical role').catch(() => {});
        ctx.stat(guild.id, 'roleGuardRevert');
        if (ctx.risk) await ctx.risk.signal(guild, exec, 40, tx('Gave an unauthorized critical role ({name})', { name: role.name }));
        await ctx.alert({ topic: 'bots',
          guild, level: 'high', title: tx('Unauthorized critical role was reverted'),
          description: tx('{info}\n{v}, the role was reverted.', { info, v: night ? tx('Because night mode is on') : tx('Because the executor is not on the trusted list') }),
          key: `roleguard:${exec}:${targetId}`,
        });
      } else {
        if (member) await member.roles.remove(role.id, 'Kalkan: permission timelock').catch(() => {});
        const id = `${guild.id}-${targetId}-${role.id}-${Date.now().toString(36)}`;
        timelock.schedule({ id, gid: guild.id, uid: targetId, rid: role.id, at: Date.now() + lockH * 3600e3, by: exec });
        await ctx.alert({ topic: 'bots',
          guild, level: 'warn', title: tx('Permission timelock: put on hold for {lockH} hours', { lockH }),
          description: tx('{info}\nThe role will be given automatically after {lockH} hours. To cancel: `/elevate revoke id:{id}`', { info, lockH, id }),
        });
      }
    }
  }

  async function guardRoleUpdate(entry, guild, cfg) {
    if (cfg.roleGuard.mode === 'off') return;
    const p = (entry.changes || []).find((c) => c.key === 'permissions');
    if (!p) return;
    const oldP = toBig(p.old ?? 0);
    const newP = toBig(p.new ?? 0);
    const gained = newP & ~oldP & CRIT_MASK;
    if (!gained) return;
    const exec = entry.executorId;
    const role = guild.roles.cache.get(entry.targetId);
    if (!role) return;
    const ok = ctx.isTrusted(guild, exec) && !(ctx.isNight(guild.id) && !ctx.isBotOwner(exec));
    if (ok) {
      await ctx.alert({ topic: 'bots', guild, level: 'info', title: tx('The role\'s critical permissions were increased'), description: `<@${exec}> → **${role.name}**: ${criticalList(gained).join(', ')}` });
      return;
    }
    try { await role.setPermissions(oldP, 'Kalkan: unauthorized permission escalation'); } catch { /* rol sırası yetersiz */ }
    ctx.stat(guild.id, 'roleGuardRevert');
    if (ctx.risk) await ctx.risk.signal(guild, exec, 40, tx('Escalated role permissions ({name})', { name: role.name }));
    await ctx.alert({ topic: 'bots',
      guild, level: 'high', title: tx('Unauthorized permission escalation was reverted'),
      description: tx('<@{exec}> added critical permissions to role **{name}** ({join}). Reverted.', { exec, name: role.name, join: criticalList(gained).join(', ') }),
      key: `roleup:${exec}:${role.id}`,
    });
  }

  function botRow(gid, botId, execId) {
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`kb:allow:${gid}:${botId}`).setLabel(tx('Allow this bot')).setEmoji('✅').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`kb:restore:${gid}:${execId}`).setLabel(tx('Restore the user\'s permissions')).setEmoji('🔓').setStyle(ButtonStyle.Primary),
    );
  }

  async function guardBotAdd(entry, guild) {
    const botId = entry.targetId;
    const exec = entry.executorId;
    const cfg = ctx.gcfg(guild.id);
    const member = await guild.members.fetch(botId).catch(() => null);
    const perms = member ? criticalList(member.permissions) : [];
    const allowedBot = (cfg.allowedBots || []).includes(botId);
    const trusted = ctx.isTrusted(guild, exec) && !(ctx.isNight(guild.id) && !ctx.isBotOwner(exec));
    if (!trusted && !allowedBot) {
      let action = tx('detected');
      if (member) {
        try { await member.kick('Kalkan: unauthorized bot addition'); action = tx('bot was kicked from the server'); } catch {
          const why = rankProblem(guild, member);
          action = why ? tx('could not kick the bot: {why}', { why }) : tx('could not kick the bot (check role order)');
        }
      }
      const seenKey = `${guild.id}:${exec}:${botId}`;
      const repeat = Date.now() - (botAddSeen.get(seenKey) || 0) < 30 * 60e3;
      botAddSeen.set(seenKey, Date.now());
      if (botAddSeen.size > 500) for (const [k, t] of botAddSeen) if (Date.now() - t > 30 * 60e3) botAddSeen.delete(k);
      if (ctx.risk && !repeat) await ctx.risk.signal(guild, exec, 40, tx('Added an unauthorized bot'));
      ctx.stat(guild.id, 'botKick');
      await ctx.alert({ topic: 'bots',
        guild, level: 'high', title: tx('Unauthorized bot addition'),
        description: tx('<@{exec}> added bot <@{botId}> to the server → {action}.\nBot\'s critical permissions: {v}{v2}\n\nIf you trust this bot, allow it below; then it can be added again.', { exec, botId, action, v: perms.join(', ') || tx('none'), v2: repeat ? tx('\nThe same bot was also added a short while ago; the risk score was not raised again.') : '' }),
        key: `botadd:${botId}`,
        components: [botRow(guild.id, botId, exec)],
      });
    } else {
      if (member && perms.length) hierarchyWarn(guild).catch(() => {});
      await ctx.alert({ topic: 'bots',
        guild, level: perms.length ? 'warn' : 'info', title: allowedBot && !trusted ? tx('Allowed bot was added') : tx('New bot was added'),
        description: tx('<@{exec}> → <@{botId}>\nCritical permissions: {perms}{note}', { exec, botId, perms: perms.join(', ') || tx('none'), note: perms.length ? tx('\nCheck whether the bot really needs these permissions.') : '' }),
      });
    }
  }

  // A bot with dangerous permissions that sits on the same top role as Gigglo (e.g. both were given one shared "Administrators"
  // role) or above it cannot be kicked or stripped by Gigglo: Discord's role order beats the Administrator permission. Say so
  // before an attack, not after. At most one warning per server per day.
  async function hierarchyWarn(guild, { force = false } = {}) {
    const cfg = ctx.gcfg(guild.id);
    if (!cfg.modules.antinuke) return [];
    if (!guild.members.me) return [];
    const list = outrankingBots(guild, client.user && client.user.id).filter((x) => !(cfg.allowedBots || []).includes(x.member.id) || force);
    if (!list.length) return [];
    const now = Date.now();
    if (!force && now - (hierSeen.get(guild.id) || 0) < 24 * 3600e3) return list;
    hierSeen.set(guild.id, now);
    const lines = list.slice(0, 6).map((x) => `• <@${x.member.id}> — ${x.why === 'tie' ? tx('same top role as mine: "{name}"', { name: x.role ? x.role.name : '?' }) : tx('its top role "{name}" is above mine', { name: x.role ? x.role.name : '?' })}`);
    await ctx.alert({ topic: 'bots',
      guild, level: 'high', title: tx('Bots I cannot stop'),
      description: tx('These bots have dangerous permissions, but their top role is the same as or higher than mine. If one of them is hacked or its token leaks, I cannot kick it or take its roles away; Discord does not allow it, even with Administrator.\n\n{lines}\n\nFix: Server Settings → Roles → drag my role above these bots\' roles, and do not give two bots the same role.', { lines: lines.join('\n') }),
      key: `hier:${guild.id}`,
    });
    return list;
  }
  ctx.hierarchy = { check: hierarchyWarn };
  const hierTimer = setTimeout(() => {
    for (const g of client.guilds.cache.values()) Promise.resolve(ctx.runIn(g.id, () => hierarchyWarn(g))).catch((e) => log.error('hierarchy check:', e));
  }, 2 * 60e3);
  if (hierTimer.unref) hierTimer.unref();
  ctx.every(6 * 3600e3, async () => {
    for (const g of client.guilds.cache.values()) await ctx.runIn(g.id, () => hierarchyWarn(g)).catch((e) => log.error('hierarchy check:', e));
  }, 'antinuke-hierarchy');

  // Düğmeler (sunucu kanalında ve bot sahibine giden DM'de çalışır; kimlik düğmenin içinde taşınır).
  ctx.router.button('kb:', async (i) => {
    const [, act, gid, id] = i.customId.split(':');
    const guild = client.guilds.cache.get(gid);
    if (!guild) return respond(i, tx('❌ Cannot access the server.'));
    const admin = ctx.canAdmin(guild, i.user.id);
    if (act === 'allow') {
      if (!admin) return respond(i, tx('🔒 Allowing bots is for the bot owner only.'));
      const cfg = ctx.gcfg(gid);
      cfg.allowedBots = cfg.allowedBots || [];
      if (!cfg.allowedBots.includes(id)) cfg.allowedBots.push(id);
      ctx.save();
      ctx.events.append(gid, { type: 'BOT_ALLOW', actor: i.user.id, target: id });
      await ctx.alert({ guild, level: 'info', title: tx('Bot added to the allow list'), description: tx('<@{userId}> allowed bot <@{id}>. It will no longer be kicked when added; it can be added again.', { userId: i.user.id, id }) });
      try {
        const row = ActionRowBuilder.from(i.message.components[0]);
        for (const b of row.components) if (b.data.custom_id === i.customId) b.setDisabled(true).setLabel(tx('Allowed')).setStyle(ButtonStyle.Secondary);
        return await i.update({ components: [row] });
      } catch {
        return respond(i, tx('✅ Bot added to the allow list. You can add it again now.'));
      }
    }
    if (act === 'restore') {
      if (!admin && !ctx.isTrusted(guild, i.user.id)) return respond(i, tx('🔒 This action is for trusted staff only.'));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const done = ctx.risk ? await ctx.risk.undo(guild, id, i.user.username) : [];
      if (done === null) return respond(i, tx('ℹ️ Member is not in the server.'));
      ctx.events.append(gid, { type: 'UNDO', actor: i.user.id, target: id });
      await ctx.alert({ guild, level: 'info', title: tx('Measures reverted'), description: tx('<@{userId}> reverted the automatic measures for <@{id}>.\n{v}', { userId: i.user.id, id, v: done.join(', ') || tx('There was nothing to revert.') }) });
      return respond(i, done.length ? `✅ ${done.join(', ')}.` : tx('ℹ️ There was nothing to revert.'));
    }
  }, { dm: true });

  ctx.router.add(
    new SlashCommandBuilder().setName('bot-allow').setDescription('Bots that will not be kicked when added (trusted)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('add').setDescription('Allow a bot (bot ID)')
        .addStringOption((o) => o.setName('id').setDescription('The bot\'s user ID').setRequired(true)))
      .addSubcommand((s) => s.setName('remove').setDescription('Remove a bot\'s allowance')
        .addStringOption((o) => o.setName('id').setDescription('The bot\'s user ID').setRequired(true)))
      .addSubcommand((s) => s.setName('list').setDescription('Show allowed bots')),
    async (i) => {
      const cfg = ctx.gcfg(i.guild.id);
      cfg.allowedBots = cfg.allowedBots || [];
      const sub = i.options.getSubcommand();
      if (sub === 'list') {
        return respond(i, cfg.allowedBots.length ? tx('✅ Allowed bots:\n{join}', { join: cfg.allowedBots.map((b) => `• <@${b}> (${code(b)})`).join('\n') }) : tx('ℹ️ No allowed bots. Bots added without permission are kicked.'));
      }
      const id = (i.options.getString('id', true).match(/\d{15,25}/) || [])[0];
      if (!id) return respond(i, tx('❌ Enter a valid user ID (15-25 digit number).'));
      if (sub === 'add') {
        if (!cfg.allowedBots.includes(id)) cfg.allowedBots.push(id);
        ctx.save();
        ctx.events.append(i.guild.id, { type: 'BOT_ALLOW', actor: i.user.id, target: id });
        return respond(i, tx('✅ <@{id}> ({code}) is allowed. The bot will not be kicked if added now.', { id, code: code(id) }));
      }
      cfg.allowedBots = cfg.allowedBots.filter((b) => b !== id);
      ctx.save();
      return respond(i, tx('✅ <@{id}> is no longer allowed.', { id }));
    },
    { access: 'admin' },
  );

  async function handleEntry(entry, guild) {
    const cfg = ctx.gcfg(guild.id);
    const typeName = A[entry.action] || String(entry.action);
    if (!NOISY.has(entry.action)) ctx.events.append(guild.id, describe(entry, typeName));
    const exec = entry.executorId;
    if (!exec || (client.user && exec === client.user.id)) return;

    const kind = COUNT_MAP[entry.action];
    if (kind && DESTRUCTIVE.has(kind) && ctx.risk) ctx.risk.noteAudit(guild, exec, typeName).catch(() => {});
    if (cfg.modules.antinuke && kind) await countAndAct(entry, guild, cfg, kind);
    if (cfg.modules.roleGuard) {
      if (entry.action === A.MemberRoleUpdate) await guardMemberRoles(entry, guild, cfg);
      else if (entry.action === A.RoleUpdate) await guardRoleUpdate(entry, guild, cfg);
    }
    if (entry.action === A.BotAdd && cfg.modules.antinuke) await guardBotAdd(entry, guild);
    if (entry.action === A.GuildUpdate) {
      const keys = (entry.changes || []).map((c) => c.key);
      if (keys.includes('vanity_url_code') || keys.includes('owner_id')) {
        await ctx.alert({ topic: 'attacks',
          guild, level: 'high', title: tx('Server vanity URL / ownership changed'),
          description: tx('<@{exec}> changed these settings: {join}', { exec, join: keys.join(', ') }), key: `guildupdate:${exec}`,
        });
      }
    }
  }

  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
    handleEntry(entry, guild).catch((e) => log.error('audit log processing error:', e));
  });

  ctx.every(10 * 60e3, () => {
    const now = Date.now();
    for (const [k, v] of flagged) if (v < now) flagged.delete(k);
    for (const [k, arr] of counters) { const kept = arr.filter((t) => now - t < 120e3); if (kept.length) counters.set(k, kept); else counters.delete(k); }
    for (const [k, b] of bursts) if (now - b.at > 300e3) bursts.delete(k);
    gcMade();
  }, 'antinuke-gc');
}

module.exports = { name: 'antinuke', init, COUNT_MAP, describe, _internals: { counters, bursts, flagged, made, restoredIds } };
