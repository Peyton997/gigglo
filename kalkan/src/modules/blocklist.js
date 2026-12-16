'use strict';
const { tx } = require('../i18n');
// Kara liste: bilinen kötü hesaplar (katılırken yakalanır), bilinen zararlı dosya hash'leri ve sahte alan adı listesi.
// Dış kaynaklar (BLOCKLIST_URL, SCAM_LIST_URL) isteğe bağlıdır; dış listeden gelen eşleşmeler en fazla susturma ile sonuçlanır.
const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, Events, InteractionContextType, MessageFlags } = require('discord.js');
const { respond, downloadLimited, truncate, code, unixRel } = require('../util');

const ID_RE = /^\d{17,20}$/;
const HOST_RE = /^(?=.{3,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,24}$/;
const MAX_REMOTE_IDS = 50000;
const MAX_SCAM_HOSTS = 30000;

// "id" listesi: JSON dizi / {users:[...]} / satır satır metin kabul eder.
function parseIdList(text) {
  const out = new Map();
  let data = null;
  try { data = JSON.parse(text); } catch { /* düz metin */ }
  const push = (id, reason) => {
    id = String(id || '').trim();
    if (ID_RE.test(id) && out.size < MAX_REMOTE_IDS) out.set(id, String(reason || tx('External blocklist')).slice(0, 120));
  };
  if (Array.isArray(data) || (data && Array.isArray(data.users))) {
    for (const x of Array.isArray(data) ? data : data.users) {
      if (x && typeof x === 'object') push(x.id, x.reason); else push(x);
    }
  } else {
    for (const line of String(text).split(/\r?\n/)) {
      const m = /^\s*(\d{17,20})\s*[,;#]?\s*(.*)$/.exec(line);
      if (m) push(m[1], m[2]);
    }
  }
  return out;
}

function parseHostList(text) {
  const out = new Set();
  let data = null;
  try { data = JSON.parse(text); } catch { /* düz metin */ }
  const lines = Array.isArray(data) ? data.map(String) : String(text).split(/\r?\n/);
  for (let l of lines) {
    l = l.trim().toLowerCase();
    if (!l || l.startsWith('#') || l.startsWith('!')) continue;
    l = l.replace(/^(?:0\.0\.0\.0|127\.0\.0\.1)\s+/, '').replace(/^https?:\/\//, '').replace(/^\*\./, '').replace(/^www\./, '').split(/[\/\s?#]/)[0];
    if (HOST_RE.test(l) && out.size < MAX_SCAM_HOSTS) out.add(l);
  }
  return out;
}

function init(ctx) {
  const { client, env, store, log } = ctx;
  const db = () => {
    const b = store.data.blocklist;
    b.users ||= {};
    b.hashes ||= {};
    b.remote ||= { ids: {}, at: 0 };
    return b;
  };

  const api = {
    check(uid) {
      const b = db();
      if (b.users[uid]) return { ...b.users[uid], source: 'local' };
      if (b.remote.ids[uid]) return { reason: b.remote.ids[uid], source: 'remote', by: tx('external list') };
      return null;
    },

    add(uid, { reason = '-', by = null } = {}) {
      if (!ID_RE.test(String(uid))) return false;
      db().users[uid] = { reason: String(reason).slice(0, 200), by, at: Date.now() };
      store.save();
      return true;
    },

    remove(uid) {
      const had = !!db().users[uid];
      delete db().users[uid];
      store.save();
      return had;
    },

    addHash(hash, meta = {}) {
      if (!/^[a-f0-9]{64}$/.test(String(hash))) return;
      const h = db().hashes;
      h[hash] = { ...meta, at: Date.now() };
      const keys = Object.keys(h);
      if (keys.length > 2000) for (const k of keys.slice(0, keys.length - 2000)) delete h[k];
      store.save();
    },
    hasHash: (hash) => db().hashes[hash] || null,
    counts: () => ({ users: Object.keys(db().users).length, remote: Object.keys(db().remote.ids).length, hashes: Object.keys(db().hashes).length, scam: ctx.scamSet ? ctx.scamSet.size : 0 }),

    // Üye kara listedeyse ayarlı işlemi uygular.
    async enforce(guild, member) {
      const cfg = ctx.gcfg(guild.id);
      if (!cfg.modules.blocklist) return false;
      const hit = api.check(member.id);
      if (!hit) return false;
      const trusted = ctx.isTrusted(guild, member.id);
      let action = trusted ? 'alert' : cfg.blocklist.action;
      if (hit.source === 'remote' && (action === 'kick' || action === 'ban')) action = 'timeout';
      const reason = `Kalkan: blocklist (${truncate(hit.reason, 80)})`;
      const done = [];
      try {
        if (action === 'ban') { await guild.members.ban(member.id, { reason }); done.push(tx('banned')); }
        else if (action === 'kick' && member.kickable) { await member.kick(reason); done.push(tx('kicked')); }
        else if (action === 'timeout' && member.moderatable) { await member.timeout(24 * 3600e3, reason); done.push(tx('Timed out for 24 hours')); }
      } catch { /* yetki yetersiz */ }
      ctx.stat(guild.id, 'blocklistHit');
      if (ctx.watch && action !== 'ban' && action !== 'kick') ctx.watch.add(guild.id, member.id, { reason: `Blocklist: ${hit.reason}`, by: client.user.id, days: 7 });
      await ctx.alert({ topic: 'raids',
        guild, level: 'high', title: tx('Blocklisted account detected'),
        description: tx('<@{memberId}> ({code}) is on the blocklist.\nSource: {v}\nReason: {truncate}\nAction: {v2}', { memberId: member.id, code: code(member.id), v: hit.source === 'remote' ? tx('external list') : tx('local (added by: {v})', { v: hit.by ? `<@${hit.by}>` : '-' }), truncate: truncate(hit.reason, 200), v2: done.join(', ') || (trusted ? tx('warning only because it is a trusted account') : action === 'alert' ? tx('warning only') : tx('could not be applied (the bot may lack permissions)')) }),
        key: `bl:${member.id}`,
      });
      return true;
    },

    async sweep(guild) {
      let n = 0;
      for (const m of guild.members.cache.values()) if (!m.user.bot && await api.enforce(guild, m)) n++;
      return n;
    },

    async syncRemote() {
      if (!env.blocklistUrl) return null;
      try {
        const buf = await downloadLimited(env.blocklistUrl, 5 * 1024 * 1024, { timeoutMs: 30000 });
        const ids = parseIdList(buf.toString('utf8'));
        if (!ids.size) { log.warn('BLOCKLIST_URL: no valid IDs found, keeping the current list.'); return null; }
        db().remote = { ids: Object.fromEntries(ids), at: Date.now() };
        store.save();
        log.info(`External blocklist updated: ${ids.size} IDs`);
        return ids.size;
      } catch (e) { log.warn(`Could not fetch BLOCKLIST_URL: ${e.message}`); return null; }
    },

    async syncScam() {
      if (!env.scamListUrl) return null;
      try {
        const buf = await downloadLimited(env.scamListUrl, 8 * 1024 * 1024, { timeoutMs: 30000 });
        const hosts = parseHostList(buf.toString('utf8'));
        if (!hosts.size) { log.warn('SCAM_LIST_URL: no valid domains found, keeping the current list.'); return null; }
        ctx.scamSet = hosts;
        log.info(`Scam domain list updated: ${hosts.size} domains`);
        return hosts.size;
      } catch (e) { log.warn(`Could not fetch SCAM_LIST_URL: ${e.message}`); return null; }
    },

    parseIdList,
    parseHostList,
  };
  ctx.blocklist = api;

  client.on(Events.GuildMemberAdd, (member) => {
    if (member.user.bot) return;
    api.enforce(member.guild, member).catch((e) => log.error('blocklist check error:', e));
  });

  /* ------------------------------------------------------------ komut */
  ctx.router.add(
    new SlashCommandBuilder()
      .setName('blocklist')
      .setDescription('Bad-account blocklist')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('add').setDescription('Add an account to the blocklist (blocked when it joins)')
        .addStringOption((o) => o.setName('user-id').setDescription('User ID').setRequired(true).setMaxLength(25))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(200)))
      .addSubcommand((s) => s.setName('remove').setDescription('Remove an account from the blocklist')
        .addStringOption((o) => o.setName('user-id').setDescription('User ID').setRequired(true).setMaxLength(25)))
      .addSubcommand((s) => s.setName('check').setDescription('Is this account on the blocklist?')
        .addStringOption((o) => o.setName('user-id').setDescription('User ID').setRequired(true).setMaxLength(25)))
      .addSubcommand((s) => s.setName('list').setDescription('Show the local blocklist'))
      .addSubcommand((s) => s.setName('status').setDescription('List counts and sync status')),
    async (i) => {
      const guild = i.guild;
      const sub = i.options.getSubcommand();
      const uid = i.user.id;
      const idOpt = (i.options.getString('user-id') || '').replace(/\D/g, '');
      if (sub === 'status') {
        const c = api.counts();
        return respond(i, [
          tx('**Local blocklist:** {users} accounts', { users: c.users }),
          tx('**External blocklist:** {v}', { v: env.blocklistUrl ? tx('{remote} accounts (last sync {v})', { remote: c.remote, v: db().remote.at ? unixRel(db().remote.at) : tx('not yet') }) : tx('off (BLOCKLIST_URL is not set)') }),
          tx('**Scam domain list:** {v}', { v: env.scamListUrl ? tx('{scam} domains', { scam: c.scam }) : tx('off (SCAM_LIST_URL is not set)') }),
          tx('**Malicious file hashes:** {hashes}', { hashes: c.hashes }),
          tx('**Action on match:** {action}', { action: ctx.gcfg(guild.id).blocklist.action }),
        ].join('\n'));
      }
      if (sub === 'list') {
        const rows = Object.entries(db().users).slice(-25).reverse();
        if (!rows.length) return respond(i, tx('ℹ️ The local blocklist is empty.'));
        return respond(i, rows.map(([id, v]) => `\`${id}\` — ${truncate(v.reason, 80)} (${unixRel(v.at)})`).join('\n'));
      }
      if (!ID_RE.test(idOpt)) return respond(i, tx('❌ Enter a valid user ID (a 17–20 digit number).'));
      if (sub === 'check') {
        const hit = api.check(idOpt);
        return respond(i, hit ? tx('🚫 On the blocklist ({v}): {truncate}', { v: hit.source === 'remote' ? tx('external list') : tx('local'), truncate: truncate(hit.reason, 150) }) : tx('✅ Not on the blocklist.'));
      }
      if (!ctx.isTrusted(guild, uid)) return respond(i, tx('🔒 Only trusted users can change the blocklist.'));
      if (sub === 'remove') return respond(i, api.remove(idOpt) ? tx('✅ Removed from the blocklist.') : tx('ℹ️ No such entry in the local list.'));
      // ekle
      if (ctx.isTrusted(guild, idOpt) || idOpt === client.user.id) return respond(i, tx('❌ Trusted accounts (owner, bots) cannot be added to the blocklist.'));
      api.add(idOpt, { reason: i.options.getString('reason') || 'Added manually', by: uid });
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const m = await guild.members.fetch(idOpt).catch(() => null);
      let note = '';
      if (m) { await api.enforce(guild, m); note = tx('\nThe account is currently in the server: the configured action was applied.'); }
      return respond(i, tx('✅ Added to the blocklist. If this account joins the server, **{action}** will be applied.{note}', { action: ctx.gcfg(guild.id).blocklist.action, note }));
    },
  );

  ctx.every(6 * 3600e3, async () => { await api.syncRemote(); await api.syncScam(); }, 'blocklist-sync');
}

module.exports = { name: 'blocklist', init, parseIdList, parseHostList };
