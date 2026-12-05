'use strict';
const { tx } = require('../i18n');
// Gizlilik katmanı: gönüllü kayıt (kurtarma bildirimi izni), veri dökümü, indirme, silme, saklama süresi ve yetkili erişim kaydı.
//
// İlke: Kalkan kullanıcıları gizlice izlemez; hangi verinin neden saklandığı /privacy ile açıklanır, her üye kendi verisini
// /verilerim ile görür, /veri-indir ile indirir, /verilerimi-sil ile siler, /izni-iptal ile izinlerini geri çeker.
// Diğer modüller kendi verilerini ctx.privacy.provider(...) ile buraya tanıtır; böylece döküm/indirme/silme tek yerden yürür.
const { SlashCommandBuilder, AttachmentBuilder, InteractionContextType, PermissionFlagsBits } = require('discord.js');
const { respond, truncate, unixFull } = require('../util');
const { hmac } = require('../crypto');
const ui = require('../ui');

const ACCESS_CAP = 500;

function init(ctx) {
  const { store, client, events, log } = ctx;
  ui.ensure(ctx);
  const consent = () => store.data.consent;
  const providers = new Map();
  const aliasOf = (uid) => `erased-${hmac(`erase:${uid}`).slice(0, 8)}`;

  const api = {
    /* ------------------------------------------------------------ gönüllü kayıt (opt-in) */
    consentGrant(gid, uid, via = 'command') {
      const g = (consent()[gid] ||= {});
      if (g[uid]) return false;
      g[uid] = { at: Date.now(), via };
      ctx.save();
      return true;
    },
    // gid verilmezse tüm sunucular için geri çeker. Silinen kayıt sayısını döndürür.
    consentRevoke(uid, gid = null) {
      let n = 0;
      for (const g of Object.keys(consent())) {
        if (gid && g !== gid) continue;
        if (consent()[g][uid]) { delete consent()[g][uid]; n++; }
        if (!Object.keys(consent()[g]).length) delete consent()[g];
      }
      if (n) ctx.save();
      return n;
    },
    consentHas: (gid, uid) => !!(consent()[gid] && consent()[gid][uid]),
    consentCount: (gid) => Object.keys(consent()[gid] || {}).length,
    // Kurtarma DM'i alacak kişiler: YALNIZCA gönüllü kayıt olanlar (bot ve sunucudan ayrılanlar hariç).
    audience(gid) {
      const reg = store.data.members[gid] || {};
      return Object.keys(consent()[gid] || {}).filter((uid) => !(reg[uid] && (reg[uid].bot || reg[uid].left)));
    },

    /* ------------------------------------------------------------ yetkili erişim kaydı */
    // Bir yetkili, kullanıcıya ait kişisel/güvenlik verisine baktığında çağrılır.
    logAccess(gid, by, kind, target = null, note = '') {
      const list = (store.data.access[gid] ||= []);
      list.push({ t: Date.now(), by, kind, target, note: truncate(note, 120) });
      while (list.length > ACCESS_CAP) list.shift();
      ctx.save();
    },
    accessLog(gid, { target = null, limit = 100 } = {}) {
      const list = store.data.access[gid] || [];
      return (target ? list.filter((a) => a.target === target) : list).slice(-limit).reverse();
    },

    /* ------------------------------------------------------------ veri sağlayıcıları */
    // { title, describe, summary(uid)→string|null, export(uid)→object|null, erase(uid)→number|string|null }
    provider(name, p) { providers.set(name, p); },
    providers: () => [...providers.entries()],

    exportUser(uid) {
      const out = { createdAt: new Date().toISOString(), userId: uid, sources: {} };
      for (const [name, p] of providers) {
        if (!p.export) continue;
        try { const d = p.export(uid); if (d !== null && d !== undefined) out.sources[name] = d; } catch (e) { log.warn(`data export (${name}):`, e.message); }
      }
      out.not = tx('Security investigation records (watchlist, risk score, incident analysis) and moderation cases are not in this export; their existence is described in /privacy.');
      return out;
    },

    async eraseUser(uid) {
      const result = {};
      for (const [name, p] of providers) {
        if (!p.erase) continue;
        try { result[name] = await p.erase(uid); } catch (e) { log.warn(`veri silme (${name}):`, e.message); result[name] = 'error'; }
      }
      result.olayKayitlari = events.anonymizeUser(uid, aliasOf(uid));
      return result;
    },

    // Saklama süresi dolan verileri siler (günlük çalışır).
    purgeExpired() {
      let ev = 0;
      let acc = 0;
      let cs = 0;
      const now = Date.now();
      const days = Object.keys(store.data.guilds).map((g) => ctx.gcfg(g).privacy);
      const maxOf = (k, d) => Math.max(d, ...days.map((p) => (p && p[k]) || d));
      ev = events.purgeOlderThan(maxOf('eventDays', 90));
      for (const [gid, list] of Object.entries(store.data.access)) {
        const cut = now - ((ctx.gcfg(gid).privacy.accessDays || 180) * 864e5);
        const kept = list.filter((a) => a.t >= cut);
        acc += list.length - kept.length;
        if (kept.length) store.data.access[gid] = kept; else delete store.data.access[gid];
      }
      for (const [gid, list] of Object.entries(store.data.cases)) {
        if (!Array.isArray(list)) continue;
        const cut = now - ((ctx.gcfg(gid).privacy.caseDays || 365) * 864e5);
        const kept = list.filter((c) => c.at >= cut);
        cs += list.length - kept.length;
        store.data.cases[gid] = kept;
      }
      for (const [, p] of providers) { try { if (p.purge) p.purge(); } catch (e) { log.warn('retention cleanup:', e.message); } }
      if (ev || acc || cs) { ctx.save(); log.info(`Retention cleanup: removed ${ev} events, ${acc} access records, ${cs} cases.`); }
      return { ev, acc, cs };
    },
  };
  ctx.privacy = api;

  /* ---------------------------------------------------------------- yerleşik sağlayıcılar */
  api.provider('uyelik', {
    get title() { return tx('Member record'); },
    get describe() { return tx('User ID, username, server nickname, account/join dates, roles, message/link/file COUNTERS and the hourly activity distribution. Message content is not stored. Purpose: detecting raids and account takeovers and investigating incidents. Records of members who leave are deleted after 30 days.'); },
    summary(uid) {
      const n = Object.values(store.data.members).filter((r) => r[uid]).length;
      return n ? tx('You have a member record in {n} servers (identity, roles, activity counters)', { n }) : null;
    },
    export(uid) {
      const out = {};
      for (const [gid, reg] of Object.entries(store.data.members)) if (reg[uid]) out[gid] = reg[uid];
      return Object.keys(out).length ? out : null;
    },
    erase(uid) {
      let n = 0;
      for (const gid of Object.keys(store.data.members)) if (store.data.members[gid][uid]) { ctx.members.remove(gid, uid); n++; }
      return n;
    },
  });

  api.provider('izin', {
    get title() { return tx('Recovery notice consent'); },
    get describe() { return tx('The consent you gave voluntarily (which server, when, how). It is used only to DM you the backup-server announcement if access to a server is lost. If you haven\'t opted in, you will not receive mass DMs.'); },
    summary(uid) {
      const n = Object.values(consent()).filter((g) => g[uid]).length;
      return n ? tx('You gave recovery-notice consent in {n} servers', { n }) : null;
    },
    export(uid) {
      const out = {};
      for (const [gid, g] of Object.entries(consent())) if (g[uid]) out[gid] = g[uid];
      return Object.keys(out).length ? out : null;
    },
    erase(uid) { return api.consentRevoke(uid); },
  });

  api.provider('hesapBaglantisi', {
    get title() { return tx('Account link (OAuth)'); },
    get describe() { return tx('Optional account linking: only the "identify" scope and, if needed, "guilds"/"guilds.join". Your access token is encrypted with AES-256-GCM; your password is never requested. You can revoke it at any time.'); },
    summary(uid) { return store.data.oauth[uid] ? tx('Account linked (scopes: {join})', { join: String(store.data.oauth[uid].scope || '').split(' ').join(', ') }) : null; },
    export(uid) {
      const r = store.data.oauth[uid];
      return r ? { baglandi: r.at || null, kapsam: r.scope || null, sunucular: r.gids || [] } : null; // anahtarlar asla dışarı verilmez
    },
    erase: async (uid) => { const had = ctx.oauth ? ctx.oauth.has(uid) : false; if (had) await ctx.oauth.remove(uid); return had ? 1 : 0; },
  });

  api.provider('olayKayitlari', {
    get title() { return tx('Security event log'); },
    get describe() { return tx('Administrative events in the server (channel/role changes, bans/kicks, bot additions…) are kept together with user IDs for security review. They are deleted automatically when the retention period ends. When you request deletion, your identity in the records is replaced with a pseudonym.'); },
  });

  api.provider('moderasyon', {
    get title() { return tx('Moderation cases'); },
    get describe() { return tx('Warning, timeout, kick and ban records (case number, reason, moderator, date). They are kept until the retention period (365 days by default) ends, for accountability, and are not removed by a deletion request.'); },
    summary(uid) {
      let n = 0;
      for (const list of Object.values(store.data.cases)) if (Array.isArray(list)) n += list.filter((c) => c.uid === uid).length;
      return n ? tx('{n} moderation cases', { n }) : null;
    },
    export(uid) {
      const out = [];
      for (const [gid, list] of Object.entries(store.data.cases)) {
        if (!Array.isArray(list)) continue;
        for (const c of list) if (c.uid === uid) out.push({ sunucu: gid, vaka: c.n, tur: c.type, sebep: c.reason, tarih: new Date(c.at).toISOString() });
      }
      return out.length ? out : null;
    },
  });

  api.provider('guvenlikKayitlari', {
    get title() { return tx('Security investigation records'); },
    get describe() { return tx('Risk scores, the watchlist and report records are created only when suspicious behavior (e.g. a malicious file) is seen; only an evidence summary (hash, link) is kept, never message content. Only trusted staff can access these records and every access is written to the audit log.'); },
  });

  /* ---------------------------------------------------------------- komutlar */
  const gcfgOf = (i) => (i.guildId ? ctx.gcfg(i.guildId) : null);

  ctx.router.add(
    new SlashCommandBuilder().setName('privacy').setDescription('Learn what data is kept, why, and what your rights are').setContexts(InteractionContextType.Guild),
    async (i) => {
      const pv = gcfgOf(i).privacy;
      const e = ui.embed('info', tx('🔒 Privacy and data protection'), [
        tx('Kalkan works to **protect** the server; it does not secretly watch anyone. Message content is not archived. Below is what is kept and why.'),
      ].join('\n'));
      for (const [, p] of providers) e.addFields({ name: p.title, value: truncate(p.describe, 1000) });
      e.addFields(
        { name: tx('Retention periods'), value: tx('Event log: {eventDays} days • Moderation case: {caseDays} days • Staff access record: {accessDays} days • Ticket: {ticketDays} days. Expired data is deleted automatically.', { eventDays: pv.eventDays, caseDays: pv.caseDays, accessDays: pv.accessDays, ticketDays: pv.ticketDays }) },
        { name: tx('Who can access your data?'), value: tx('Only staff, for security/moderation purposes. Every look at personal data is written to the **access log** (admins can audit it with `/access-log`).') },
        { name: tx('Use your rights'), value: tx('`/my-data` — what is stored\n`/export-data` — download everything as JSON\n`/delete-my-data` — delete what can be deleted\n`/opt-in` • `/opt-out` — recovery notice consent\nKalkan **never asks for your Discord password or user token.**') },
      );
      return respond(i, { embeds: [e] });
    },
  );

  ctx.router.add(
    new SlashCommandBuilder().setName('my-data').setDescription('What do you store about me?').setContexts(InteractionContextType.Guild),
    async (i) => {
      const lines = [];
      for (const [, p] of providers) {
        if (!p.summary) continue;
        const s = p.summary(i.user.id);
        if (s) lines.push(`• **${p.title}:** ${s}`);
      }
      const e = ui.embed('info', tx('📂 Your data'), lines.length ? lines.join('\n') : tx('There is no data stored under your name.'));
      e.addFields({ name: tx('Continued'), value: tx('`/export-data` gives you everything as a file. `/delete-my-data` deletes what can be deleted.') });
      return respond(i, { embeds: [e] });
    },
  );

  ctx.router.add(
    new SlashCommandBuilder().setName('export-data').setDescription('Download the data stored about you as a JSON file').setContexts(InteractionContextType.Guild),
    async (i) => {
      const data = api.exportUser(i.user.id);
      const file = new AttachmentBuilder(Buffer.from(JSON.stringify(data, null, 2), 'utf8'), { name: `kalkan-my-data-${i.user.id}.json` });
      return respond(i, { content: tx('📥 Your data is attached. Your access tokens are left out of the export for security.'), files: [file] });
    },
  );

  ctx.router.add(
    new SlashCommandBuilder().setName('delete-my-data').setDescription('Delete the data stored about you (asks for confirmation)').setContexts(InteractionContextType.Guild),
    async (i) => ui.confirm(ctx, i, {
      text: [
        tx('⚠️ **You are about to delete your data.** What will be deleted: your member record, your recovery-notice consent, your account link (also revoked on Discord\'s side), your community data (levels, birthday, etc.) and your identity in the event logs (replaced with a pseudonym).'),
        tx('What will not be deleted: moderation cases (until the retention period ends) and, if there is an open security investigation, the related records.'),
        tx('Do you want to continue?'),
      ].join('\n'),
      yes: tx('Yes, delete'),
      onYes: async (b) => {
        await b.deferUpdate();
        const r = await api.eraseUser(i.user.id);
        const parts = Object.entries(r).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
        return b.editReply({ content: `${tx('✅ Deleted.')}${parts.length ? `\n${parts.map((x) => `• ${x}`).join('\n')}` : tx('\nNo records to delete were found.')}`, components: [] });
      },
    }),
  );

  ctx.router.add(
    new SlashCommandBuilder().setName('opt-in').setDescription('Agree to receive the backup-server announcement by DM if the server is lost (optional)').setContexts(InteractionContextType.Guild),
    async (i) => {
      api.consentGrant(i.guildId, i.user.id, 'command');
      return respond(i, ctx.t(i.guildId, 'priv.consentOn'));
    },
  );

  ctx.router.add(
    new SlashCommandBuilder().setName('opt-out').setDescription('Withdraw your recovery-notice consent and account link').setContexts(InteractionContextType.Guild),
    async (i) => {
      const n = api.consentRevoke(i.user.id);
      const had = ctx.oauth && ctx.oauth.has(i.user.id);
      if (had) await ctx.oauth.remove(i.user.id);
      return respond(i, `${ctx.t(i.guildId, 'priv.consentOff')}${had ? tx('\n🔌 Your account link has also been removed (revoked on Discord\'s side).') : ''}${!n && !had ? tx('\nYou had no consent on record.') : ''}`);
    },
  );

  ctx.router.add(
    new SlashCommandBuilder().setName('access-log').setDescription('Staff access records for personal data (audit)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).setContexts(InteractionContextType.Guild)
      .addUserOption((o) => o.setName('user').setDescription('Only records where this person was looked up')),
    async (i) => {
      const target = i.options.getUser('user');
      api.logAccess(i.guildId, i.user.id, 'access-log', target ? target.id : null, 'access log viewed');
      const rows = api.accessLog(i.guildId, { target: target ? target.id : null, limit: 200 });
      const lines = rows.map((a) => `${unixFull(a.t)} • <@${a.by}> → ${a.target ? `<@${a.target}>` : '—'} • \`${a.kind}\`${a.note ? ` • ${truncate(a.note, 60)}` : ''}`);
      return ui.paginate(ctx, i, ui.pagesFromLines(lines, { title: tx('🕵️ Data access records'), perPage: 8, empty: tx('No records.') }));
    },
    { access: 'trusted' },
  );

  // Herhangi bir panelden kullanılabilen gönüllü kayıt düğmeleri.
  ctx.router.button('priv:', async (i) => {
    const act = i.customId.split(':')[1];
    if (!i.guildId) return;
    if (act === 'optin') { api.consentGrant(i.guildId, i.user.id, 'button'); return respond(i, ctx.t(i.guildId, 'priv.consentOn')); }
    if (act === 'optout') { api.consentRevoke(i.user.id); return respond(i, ctx.t(i.guildId, 'priv.consentOff')); }
  });

  // Sunucudan ayrılan üyenin izni de geçersiz sayılır (audience zaten 'left' olanları dışlar); kayıt kalırsa geri dönüşte yeniden geçerli olur.
}

module.exports = { name: 'privacy', init };
