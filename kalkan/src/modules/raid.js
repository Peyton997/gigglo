'use strict';
const { tx } = require('../i18n');
// Baskın (raid) koruması: yeni hesap kapısı, toplu giriş tespiti, doğrulama kapısı, davet takibi, taklit hesap uyarısı.
const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  Events, InteractionContextType, MessageFlags,
} = require('discord.js');
const { respond, chunk, code, fmtDuration, parseDuration, unixRel, sleep } = require('../util');

/* ------------------------------------------------------------ isim benzerliği (taklit tespiti) */
const CONFUSABLE = {
  '0': 'o', '1': 'i', 'l': 'i', '|': 'i', '!': 'i', 'ı': 'i', 'і': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', // i18n-ok (detection data)
  'о': 'o', 'а': 'a', 'е': 'e', 'р': 'p', 'с': 'c', 'х': 'x', 'у': 'y', 'ѕ': 's', 'ј': 'j',
  // Kiril ve Yunan'dan Latin'e benzeyen ek harfler (küçük harfe çevrildikten sonra)
  'ԁ': 'd', 'ԛ': 'q', 'ԝ': 'w', 'ɡ': 'g', 'һ': 'h', 'к': 'k', 'м': 'm', 'н': 'h', 'т': 't', 'в': 'b', 'ѵ': 'v',
  'α': 'a', 'β': 'b', 'ε': 'e', 'ζ': 'z', 'η': 'n', 'ι': 'i', 'κ': 'k', 'μ': 'm', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x', 'γ': 'y',
};

// "Ad_min", "adm1n", "Аdmin" (Kiril A) gibi yazımları aynı biçime indirger.
function normName(s) {
  const base = String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  let out = '';
  for (const ch of base) out += CONFUSABLE[ch] ?? ch;
  return out.replace(/[^a-z0-9]/g, '');
}

const ACTIONS_NEW = new Set(['off', 'flag', 'timeout', 'kick']);

function init(ctx) {
  const { client, log, store } = ctx;
  const joinLog = new Map(); // gid -> [{ t, id }]
  const inviteCache = new Map(); // gid -> Map(code -> { uses, inviterId })
  const farm = new Map(); // gid:code -> [{ t, young }]
  const staffCache = new Map(); // gid -> { at, map }
  const verifyCool = new Map();

  const isRaid = (gid) => {
    const r = ctx.gcfg(gid).raid;
    return !!(r.active && r.until > Date.now());
  };

  /* ------------------------------------------------------------ davet takibi */
  async function snapshotInvites(guild) {
    try {
      const invs = await guild.invites.fetch();
      const m = new Map();
      for (const inv of invs.values()) m.set(inv.code, { uses: inv.uses || 0, inviterId: inv.inviterId || (inv.inviter && inv.inviter.id) || null });
      inviteCache.set(guild.id, m);
      return m;
    } catch {
      return null; // "Sunucuyu Yönet" yetkisi yok
    }
  }

  async function detectInvite(guild) {
    const before = inviteCache.get(guild.id);
    const after = await snapshotInvites(guild);
    if (!before || !after) return null;
    for (const [c, v] of after) {
      const b = before.get(c);
      if ((b ? b.uses : 0) < v.uses) return { code: c, inviterId: v.inviterId };
    }
    const gone = [...before.entries()].filter(([c]) => !after.has(c));
    if (gone.length === 1) return { code: gone[0][0], inviterId: gone[0][1].inviterId, gone: true };
    return null;
  }

  /* ------------------------------------------------------------ yetkili isimleri */
  function staffNames(guild) {
    const hit = staffCache.get(guild.id);
    if (hit && Date.now() - hit.at < 5 * 60e3) return hit.map;
    const map = new Map();
    const add = (m) => {
      for (const n of [m.user.username, m.user.globalName, m.displayName]) {
        const k = normName(n);
        if (k.length >= 4 && !map.has(k)) map.set(k, m.id);
      }
    };
    const owner = guild.members.cache.get(guild.ownerId);
    if (owner) add(owner);
    for (const m of guild.members.cache.values()) {
      if (m.user.bot) continue;
      if (ctx.isTrusted(guild, m.id) || m.permissions.has(PermissionFlagsBits.ManageGuild)) add(m);
    }
    staffCache.set(guild.id, { at: Date.now(), map });
    return map;
  }

  async function checkImpersonation(member) {
    const guild = member.guild;
    const cfg = ctx.gcfg(guild.id);
    if (cfg.raid.impersonation === 'off' || member.user.bot || ctx.isExempt(guild, member)) return;
    const staff = staffNames(guild);
    let hitId = null;
    let hitName = null;
    for (const n of [member.user.username, member.user.globalName, member.displayName]) {
      const k = normName(n);
      const sid = k.length >= 4 ? staff.get(k) : null;
      if (sid && sid !== member.id) { hitId = sid; hitName = n; break; }
    }
    if (!hitId) return;
    const actions = [];
    if (cfg.raid.impersonation === 'timeout' && member.moderatable) {
      await member.timeout(60 * 60e3, 'Kalkan: staff impersonation').then(() => actions.push(tx('Timed out for 1 hour'))).catch(() => {});
    } else if (cfg.raid.impersonation === 'kick' && member.kickable) {
      await member.kick('Kalkan: staff impersonation').then(() => actions.push(tx('kicked from the server'))).catch(() => {});
    }
    if (ctx.risk) await ctx.risk.signal(guild, member.id, 25, tx('Impersonating a staff member\'s name'));
    ctx.stat(guild.id, 'impersonation');
    await ctx.alert({ topic: 'raids',
      guild, level: 'high', title: tx('Possible staff impersonation'),
      description: tx('<@{memberId}> (`{hitName}`)\'s name is very similar to the name of staff member <@{hitId}>.{v}\nVerify through **another channel** whether they really are staff.', { memberId: member.id, hitName, hitId, v: actions.length ? tx('\nAction taken: {join}', { join: actions.join(', ') }) : '' }),
      key: `imp:${member.id}`,
    });
  }

  /* ------------------------------------------------------------ baskın modu */
  const raidApi = {
    isRaid,
    async activate(guild, reason, minutes) {
      const cfg = ctx.gcfg(guild.id);
      const was = isRaid(guild.id);
      const mins = Math.max(1, Math.min(minutes || cfg.raid.raidMinutes, 720));
      cfg.raid.active = true;
      cfg.raid.until = Math.max(cfg.raid.until || 0, Date.now() + mins * 60e3);
      ctx.save();
      if (was) return { already: true };
      ctx.stat(guild.id, 'raid');
      const actions = [];
      // Son pencere içinde katılanları geriye dönük tut.
      const recent = (joinLog.get(guild.id) || []).filter((j) => Date.now() - j.t < cfg.raid.joinWindowSec * 1000 * 2);
      let held = 0;
      for (const grp of chunk(recent, 5)) {
        await Promise.all(grp.map(async (j) => {
          const m = guild.members.cache.get(j.id) || await guild.members.fetch(j.id).catch(() => null);
          if (m && await hold(guild, m)) held++;
        }));
      }
      if (held) actions.push(tx('{held} new members timed out for {raidTimeoutMinutes} min', { held, raidTimeoutMinutes: cfg.raid.raidTimeoutMinutes }));
      await ctx.alert({ topic: 'raids',
        guild, level: 'high', title: tx('RAID MODE ACTIVATED'),
        description: tx('Reason: {reason}\nDuration: {fmtDuration}\nEveryone who joins during this time is timed out for {raidTimeoutMinutes} min.{v}\n\nWhen it\'s over: `/raid release` (frees genuine members) or `/raid kick` (kicks everyone).', { reason, fmtDuration: fmtDuration(mins * 60e3), raidTimeoutMinutes: cfg.raid.raidTimeoutMinutes, v: actions.length ? `\n${actions.join('\n')}` : '' }),
        key: 'raid-on',
      });
      return { held };
    },
    async deactivate(guild, by = tx('time expired')) {
      const cfg = ctx.gcfg(guild.id);
      if (!cfg.raid.active) return false;
      cfg.raid.active = false;
      cfg.raid.until = 0;
      ctx.save();
      await ctx.alert({
        guild, level: 'ok', title: tx('Raid mode ended'),
        description: tx('Ended by: {by}\nMembers held: **{length}** — use `/raid release` to free genuine members or `/raid kick` to kick them all.', { by, length: cfg.raid.held.length }),
      });
      return true;
    },
    async markVerified(guild, userId, via = 'button') {
      const cfg = ctx.gcfg(guild.id);
      const member = await guild.members.fetch(userId).catch(() => null);
      if (!member) return false;
      let changed = false;
      const un = cfg.raid.unverifiedRoleId;
      if (un && member.roles.cache.has(un)) {
        await member.roles.remove(un, `Kalkan: verified (${via})`).catch(() => {});
        changed = true;
      }
      const ver = cfg.raid.verifiedRoleId;
      if (ver && guild.roles.cache.has(ver) && !member.roles.cache.has(ver)) {
        await member.roles.add(ver, `Kalkan: verified (${via})`).catch(() => {});
        changed = true;
      }
      const reg = ctx.members.ensure(guild.id, userId);
      if (!reg.verified) { reg.verified = { at: Date.now(), via }; changed = true; }
      store.save();
      if (changed) ctx.stat(guild.id, 'verified');
      return changed;
    },
    refreshInvites: (guild) => snapshotInvites(guild),
    normName,
  };
  ctx.raid = raidApi;

  // Baskın sırasında gelen üyeyi tutar (susturur ve listeye yazar).
  async function hold(guild, member) {
    const cfg = ctx.gcfg(guild.id);
    if (member.user.bot || ctx.isTrusted(guild, member.id)) return false;
    let ok = false;
    try {
      if (member.moderatable) {
        await member.timeout(cfg.raid.raidTimeoutMinutes * 60e3, 'Kalkan: raid mode');
        ok = true;
      }
    } catch { /* yetki yetersiz */ }
    if (!cfg.raid.held.includes(member.id)) {
      cfg.raid.held.push(member.id);
      while (cfg.raid.held.length > 500) cfg.raid.held.shift();
      ctx.save();
    }
    return ok;
  }

  /* ------------------------------------------------------------ katılma */
  async function onJoin(member) {
    const guild = member.guild;
    const cfg = ctx.gcfg(guild.id);
    const reg = ctx.members.upsert(member);
    if (member.user.bot || !cfg.modules.raid) return;

    const now = Date.now();
    const list = (joinLog.get(guild.id) || []).filter((j) => now - j.t < 5 * 60e3);
    list.push({ t: now, id: member.id });
    joinLog.set(guild.id, list);

    // Davet takibi (aşırı yoğunlukta atlanır: her katılma 1 API isteği demek)
    let inv = null;
    if (list.filter((j) => now - j.t < 10e3).length <= 5) inv = await detectInvite(guild).catch(() => null);
    if (inv) {
      reg.inviter = inv.inviterId;
      reg.invite = inv.code;
      store.save();
    }

    const ageDays = (now - member.user.createdTimestamp) / 864e5;
    const young = ageDays < cfg.raid.minAccountAgeDays;

    // Doğrulama kapısı
    if (cfg.raid.unverifiedRoleId && guild.roles.cache.has(cfg.raid.unverifiedRoleId)) {
      await member.roles.add(cfg.raid.unverifiedRoleId, 'Kalkan: awaiting verification').catch(() => {});
    }

    // Baskın tespiti
    let th = cfg.raid.joinThreshold;
    if (ctx.isNight(guild.id)) th = Math.max(3, Math.floor(th / 2));
    const inWindow = list.filter((j) => now - j.t < cfg.raid.joinWindowSec * 1000).length;
    if (!isRaid(guild.id) && inWindow >= th) {
      await raidApi.activate(guild, tx('{inWindow} people joined within {joinWindowSec} s', { inWindow, joinWindowSec: cfg.raid.joinWindowSec }));
    }
    if (isRaid(guild.id)) {
      await hold(guild, member);
      ctx.stat(guild.id, 'raidJoin');
    }

    // Yeni hesap kapısı
    if (young && cfg.raid.newAccountAction !== 'off' && !isRaid(guild.id)) {
      const act = cfg.raid.newAccountAction;
      const label = tx('{v} account', { v: ageDays < 1 ? tx('{max}-hour-old', { max: Math.max(1, Math.round(ageDays * 24)) }) : tx('{floor}-day-old', { floor: Math.floor(ageDays) }) });
      if (act === 'timeout' && member.moderatable) {
        await member.timeout(60 * 60e3, 'Kalkan: account too new').catch(() => {});
      } else if (act === 'kick' && member.kickable) {
        await Promise.race([
          ctx.dm(member.id, tx('You can\'t join **{name}** yet: your account is newer than {minAccountAgeDays} days. You can try again in a few days.', { name: guild.name, minAccountAgeDays: cfg.raid.minAccountAgeDays })),
          sleep(4000),
        ]);
        await member.kick('Kalkan: account too new').catch(() => {});
      }
      if (ctx.risk) await ctx.risk.signal(guild, member.id, 15, tx('Account too new ({label})', { label }));
      ctx.stat(guild.id, 'youngAccount');
      await ctx.logEmbed(guild, new EmbedBuilder().setColor(0xf1c40f).setTitle(tx('New account joined'))
        .setDescription(tx('<@{memberId}> ({code}) — {label}\nAction: {v}', { memberId: member.id, code: code(member.user.username), label, v: act === 'flag' ? tx('flagged only') : act })));
    }

    // Davet çiftliği: aynı davetle çok sayıda yeni hesap
    if (inv) {
      const k = `${guild.id}:${inv.code}`;
      const arr = (farm.get(k) || []).filter((x) => now - x.t < 15 * 60e3);
      arr.push({ t: now, young: ageDays < 7 });
      farm.set(k, arr);
      const youngCount = arr.filter((x) => x.young).length;
      if (youngCount >= cfg.raid.inviteFarmCount) {
        await ctx.alert({ topic: 'raids',
          guild, level: 'warn', title: tx('Invite farming suspected'),
          description: tx('The `{code}` invite brought in **{youngCount}** new accounts (under 7 days old) within 15 min.{v}', { code: inv.code, youngCount, v: inv.inviterId ? tx('\nInvite created by: <@{inviterId}>', { inviterId: inv.inviterId }) : '' }),
          key: `farm:${inv.code}`,
        });
      }
    }

    await checkImpersonation(member);
  }

  client.on(Events.GuildMemberAdd, (m) => { onJoin(m).catch((e) => log.error('join handling error:', e)); });
  client.on(Events.GuildMemberUpdate, (oldM, newM) => {
    if (oldM.displayName === newM.displayName && oldM.user.username === newM.user.username) return;
    staffCache.delete(newM.guild.id);
    if (ctx.gcfg(newM.guild.id).modules.raid) checkImpersonation(newM).catch(() => {});
  });
  client.on(Events.InviteCreate, (inv) => { if (inv.guild && client.guilds.cache.get(inv.guild.id)) snapshotInvites(client.guilds.cache.get(inv.guild.id)); });
  client.on(Events.InviteDelete, (inv) => { if (inv.guild && client.guilds.cache.get(inv.guild.id)) snapshotInvites(client.guilds.cache.get(inv.guild.id)); });

  // Doğrulama kapısı açıkken yeni açılan kanallar da kapalı olsun.
  client.on(Events.ChannelCreate, (ch) => {
    try {
      if (!ch.guild || !ch.permissionOverwrites) return;
      const cfg = ctx.gcfg(ch.guild.id);
      const rid = cfg.raid.unverifiedRoleId;
      if (!rid || ch.id === cfg.raid.verifyChannelId || !ch.guild.roles.cache.has(rid)) return;
      ch.permissionOverwrites.edit(rid, { ViewChannel: false }, { reason: 'Kalkan: verification gate' }).catch(() => {});
    } catch { /* yoksay */ }
  });

  ctx.every(30e3, async () => {
    for (const guild of client.guilds.cache.values()) {
      const r = ctx.gcfg(guild.id).raid;
      if (r.active && r.until <= Date.now()) await ctx.runIn(guild.id, () => raidApi.deactivate(guild));
    }
    const now = Date.now();
    for (const [gid, arr] of joinLog) {
      const kept = arr.filter((j) => now - j.t < 5 * 60e3);
      if (kept.length) joinLog.set(gid, kept); else joinLog.delete(gid);
    }
    for (const [k, arr] of farm) {
      const kept = arr.filter((x) => now - x.t < 15 * 60e3);
      if (kept.length) farm.set(k, kept); else farm.delete(k);
    }
    for (const [k, t] of verifyCool) if (now - t > 60e3) verifyCool.delete(k);
  }, 'raid');

  /* ------------------------------------------------------------ doğrulama düğmesi */
  ctx.router.button('verify:', async (i) => {
    if (!i.guild) return;
    if (i.customId === 'verify:oauth') {
      const link = ctx.oauth && ctx.oauth.personalLink ? ctx.oauth.personalLink(i.guildId, i.user.id) : null;
      if (!link) return respond(i, tx('ℹ️ Account verification is currently off. Please use the **Verify** button.'));
      return respond(i, [
        tx('🔐 **Verify with your account**'),
        tx('1) Open this link and grant access: {link}', { link }),
        ctx.oauth.mode() === 'manual' ? tx('2) Copy the **code** shown on the page and paste it into `/account code` in this server.') : tx('2) Once that\'s done you\'ll be verified automatically.'),
        tx('Your password is never requested and your messages are never read. You can delete your data any time with `/account unlink`.'),
      ].join('\n'));
    }
    if (i.customId !== 'verify:basic') return;
    const now = Date.now();
    if (now - (verifyCool.get(i.user.id) || 0) < 3000) return respond(i, tx('⏳ Slow down a little :)'));
    verifyCool.set(i.user.id, now);
    if (isRaid(i.guildId)) {
      return respond(i, tx('🛡️ The server is currently under raid protection; verification is temporarily paused. Please try again in a few minutes.'));
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const changed = await raidApi.markVerified(i.guild, i.user.id, 'button');
    return respond(i, changed ? tx('✅ You\'re verified, welcome!') : tx('✅ You\'re already verified.'));
  });

  /* ------------------------------------------------------------ komutlar */
  ctx.router.add(
    new SlashCommandBuilder()
      .setName('raid')
      .setDescription('Raid protection')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('status').setDescription('Show raid protection status'))
      .addSubcommand((s) => s.setName('on').setDescription('Turn raid mode on manually')
        .addStringOption((o) => o.setName('duration').setDescription('Duration (e.g. 30m, 2h). Default: the configured duration').setMaxLength(20)))
      .addSubcommand((s) => s.setName('off').setDescription('Turn raid mode off'))
      .addSubcommand((s) => s.setName('release').setDescription('Remove the timeout from members held during the raid'))
      .addSubcommand((s) => s.setName('kick').setDescription('Kick every member held during the raid (bot owners only)')),
    async (i) => {
      const sub = i.options.getSubcommand();
      const guild = i.guild;
      const cfg = ctx.gcfg(guild.id);
      if (sub === 'status') {
        const active = isRaid(guild.id);
        const recent = (joinLog.get(guild.id) || []).filter((j) => Date.now() - j.t < 60e3).length;
        const e = new EmbedBuilder().setColor(active ? 0xe74c3c : 0x2ecc71).setTitle(active ? tx('🚨 Raid mode is ON') : tx('🛡️ Raid mode is off'))
          .addFields(
            { name: tx('Joins in the last minute'), value: String(recent), inline: true },
            { name: tx('Members held'), value: String(cfg.raid.held.length), inline: true },
            { name: tx('Ends'), value: active ? unixRel(cfg.raid.until) : '-', inline: true },
            { name: tx('Threshold'), value: tx('{joinThreshold} joins within {joinWindowSec} s{v}', { joinThreshold: cfg.raid.joinThreshold, joinWindowSec: cfg.raid.joinWindowSec, v: ctx.isNight(guild.id) ? tx(' (night mode: half)') : '' }), inline: false },
            { name: tx('New-account gate'), value: tx('Younger than {minAccountAgeDays} days → {newAccountAction}', { minAccountAgeDays: cfg.raid.minAccountAgeDays, newAccountAction: cfg.raid.newAccountAction }), inline: false },
            { name: tx('Verification gate'), value: cfg.raid.unverifiedRoleId ? tx('On (<@&{unverifiedRoleId}>)', { unverifiedRoleId: cfg.raid.unverifiedRoleId }) : tx('Off (`/verification setup`)'), inline: false },
          );
        return respond(i, { embeds: [e] });
      }
      if (!ctx.isTrusted(guild, i.user.id)) return respond(i, tx('🔒 This action is for trusted users only.'));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      if (sub === 'on') {
        const raw = i.options.getString('duration');
        const ms = raw ? parseDuration(raw) : cfg.raid.raidMinutes * 60e3;
        if (!ms) return respond(i, tx('❌ Couldn\'t understand the duration. Example: `30m`, `2h`.'));
        const r = await raidApi.activate(guild, tx('Turned on manually (<@{userId}>)', { userId: i.user.id }), Math.round(ms / 60e3));
        return respond(i, r.already ? tx('ℹ️ Raid mode was already on; the duration has been extended.') : tx('🚨 Raid mode is on.'));
      }
      if (sub === 'off') {
        const ok = await raidApi.deactivate(guild, `<@${i.user.id}>`);
        return respond(i, ok ? tx('✅ Raid mode is off.') : tx('ℹ️ Raid mode was already off.'));
      }
      if (sub === 'release') {
        let n = 0;
        for (const grp of chunk([...cfg.raid.held], 5)) {
          await Promise.all(grp.map(async (id) => {
            const m = await guild.members.fetch(id).catch(() => null);
            if (m) { await m.timeout(null, 'Kalkan: released after raid').then(() => { n++; }).catch(() => {}); }
          }));
        }
        const total = cfg.raid.held.length;
        cfg.raid.held = [];
        ctx.save();
        return respond(i, tx('✅ Removed the timeout from {n} of the {total} people on the list.', { n, total }));
      }
      if (!ctx.canAdmin(guild, i.user.id)) return respond(i, tx('🔒 Mass kick is for bot owners only.'));
      let n = 0;
      for (const grp of chunk([...cfg.raid.held], 5)) {
        await Promise.all(grp.map(async (id) => {
          const m = await guild.members.fetch(id).catch(() => null);
          if (m && m.kickable && !ctx.isTrusted(guild, id)) await m.kick('Kalkan: raid').then(() => { n++; }).catch(() => {});
        }));
      }
      cfg.raid.held = [];
      ctx.save();
      return respond(i, tx('👢 {n} members kicked from the server.', { n }));
    },
  );

  ctx.router.add(
    new SlashCommandBuilder()
      .setName('verification')
      .setDescription('Verification gate for new members')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('setup').setDescription('Set up the verification gate (new members only see the verification channel)')
        .addChannelOption((o) => o.setName('channel').setDescription('Channel for the verification message (created if empty)').addChannelTypes(ChannelType.GuildText)))
      .addSubcommand((s) => s.setName('status').setDescription('Verification gate status'))
      .addSubcommand((s) => s.setName('remove').setDescription('Remove the verification gate')),
    async (i) => {
      if (!ctx.canAdmin(i.guild, i.user.id)) return respond(i, tx('🔒 Only bot owners can change this setting.'));
      const guild = i.guild;
      const cfg = ctx.gcfg(guild.id);
      const sub = i.options.getSubcommand();
      if (sub === 'status') {
        const role = cfg.raid.unverifiedRoleId && guild.roles.cache.get(cfg.raid.unverifiedRoleId);
        if (!role) return respond(i, tx('ℹ️ The verification gate isn\'t set up. Use `/verification setup` to set it up.'));
        return respond(i, tx('✅ Set up.\nRole: <@&{roleId}> ({size} members)\nChannel: {v}', { roleId: role.id, size: role.members.size, v: cfg.raid.verifyChannelId ? `<#${cfg.raid.verifyChannelId}>` : '-' }));
      }
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      if (sub === 'remove') {
        const role = cfg.raid.unverifiedRoleId && guild.roles.cache.get(cfg.raid.unverifiedRoleId);
        if (role) await role.delete('Kalkan: verification gate removed').catch(() => {});
        if (cfg.raid.verifyCreatedChannel && cfg.raid.verifyChannelId) {
          const ch = guild.channels.cache.get(cfg.raid.verifyChannelId);
          if (ch) await ch.delete('Kalkan: verification gate removed').catch(() => {});
        }
        cfg.raid.unverifiedRoleId = null;
        cfg.raid.verifyChannelId = null;
        cfg.raid.verifyCreatedChannel = false;
        ctx.save();
        return respond(i, tx('✅ Verification gate removed. The role was deleted; members who had it can now see all channels.'));
      }
      // kur
      let role = cfg.raid.unverifiedRoleId ? guild.roles.cache.get(cfg.raid.unverifiedRoleId) : null;
      try {
        if (!role) {
          role = await guild.roles.create({ name: 'Unverified', permissions: [], mentionable: false, reason: 'Kalkan: verification gate' });
        }
        let ch = i.options.getChannel('channel');
        let created = false;
        if (!ch) {
          ch = await guild.channels.create({ name: 'verification', type: ChannelType.GuildText, reason: 'Kalkan: verification gate' });
          created = true;
        }
        cfg.raid.unverifiedRoleId = role.id;
        cfg.raid.verifyChannelId = ch.id;
        cfg.raid.verifyCreatedChannel = created;
        ctx.save();

        let done = 0;
        let failed = 0;
        const targets = [...guild.channels.cache.values()].filter((c) => c.permissionOverwrites && !c.isThread() && c.id !== ch.id);
        for (const grp of chunk(targets, 5)) {
          await Promise.all(grp.map((c) => c.permissionOverwrites.edit(role, { ViewChannel: false }, { reason: 'Kalkan: verification gate' })
            .then(() => { done++; }).catch(() => { failed++; })));
        }
        await ch.permissionOverwrites.edit(role, {
          ViewChannel: true, ReadMessageHistory: true, SendMessages: false, AddReactions: false,
        }, { reason: 'Kalkan: verification gate' }).catch(() => {});
        if (created) await ch.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: false }, { reason: 'Kalkan: verification gate' }).catch(() => {});

        const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('verify:basic').setLabel(tx('Verify')).setEmoji('✅').setStyle(ButtonStyle.Success));
        const oauthMode = ctx.oauth && ctx.oauth.mode ? ctx.oauth.mode() : 'off';
        const oauthUrl = oauthMode === 'server' ? ctx.oauth.verifyUrl(guild.id) : null;
        if (oauthUrl) row.addComponents(new ButtonBuilder().setLabel(tx('Verify with your account (recommended)')).setEmoji('🔐').setStyle(ButtonStyle.Link).setURL(oauthUrl));
        else if (oauthMode === 'manual') row.addComponents(new ButtonBuilder().setCustomId('verify:oauth').setLabel(tx('Verify with your account (recommended)')).setEmoji('🔐').setStyle(ButtonStyle.Primary));
        const embed = new EmbedBuilder().setColor(0x2ecc71).setTitle(tx('✅ Welcome to the server!'))
          .setDescription([
            tx('Press the button below to see the server.'),
            oauthMode !== 'off' ? tx('\n🔐 **Verify with your account**: you sign in with your Discord account. If the server is ever attacked, we can move you quickly to the backup server. Your password is never requested; you can delete your data any time with `/account unlink`.') : null,
            tx('\n⚠️ Don\'t open files (.jar, .exe, .zip) or links from anyone outside this channel. Staff will never ask you to run a file.'),
          ].filter(Boolean).join('\n'));
        await ch.send({ embeds: [embed], components: [row] });
        return respond(i, tx('✅ Verification gate set up: <#{chId}>\n{done} channels closed to new members{v}.\nExisting members are not affected; only people who join from now on start with the <@&{roleId}> role.', { chId: ch.id, done, v: failed ? tx(', {failed} channels had permission errors (move the bot\'s role up)', { failed }) : '', roleId: role.id }));
      } catch (e) {
        return respond(i, tx('❌ Setup failed: {message}\nThe bot needs the "Manage Roles" and "Manage Channels" permissions.', { message: e.message }));
      }
    },
  );
}

module.exports = { name: 'raid', init, normName, ACTIONS_NEW };
