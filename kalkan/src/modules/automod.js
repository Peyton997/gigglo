'use strict';
const { tx } = require('../i18n');
// Otomatik moderasyon: akıllı link filtresi (GIF serbest), dosya, gizli anahtar, küfür, spam/flood, reklam.
const { Events, EmbedBuilder } = require('discord.js');
const L = require('./links');
const files = require('./files');
const { checkProfanity } = require('./profanity');
const { findSecret, socScore, AD_PATTERNS } = require('../data/patterns');
const { truncate, defang, parseDuration, fmtDuration, code } = require('../util');

const state = {
  flood: new Map(), dup: new Map(), mention: new Map(), strikes: new Map(), notice: new Map(),
};

// Lazy (getters) so the text follows the language of the server being handled.
const RULE_TEXT = {
  get link() { return tx('links are not allowed in this server (GIFs are fine).'); },
  get invite() { return tx('server invites / advertising are not allowed.'); },
  get scam() { return tx('a suspicious / fake link was detected.'); },
  get executable() { return tx('executable file links are blocked.'); },
  get file() { return tx('this file type is blocked for security reasons.'); },
  get jar() { return tx('sharing mod/plugin files is not allowed. Use /scan-file for a safe check.'); },
  get secret() { return tx('your message contained a secret key/token and was deleted. Rotate it immediately!'); },
  get profanity() { return tx('profanity / insults are not allowed.'); },
  get flood() { return tx('you are sending messages too fast.'); },
  get duplicate() { return tx('don\'t repeat the same message.'); },
  get crosschannel() { return tx('don\'t send the same message to many channels.'); },
  get mention() { return tx('don\'t use too many mentions.'); },
  get caps() { return tx('don\'t write in ALL CAPS.'); },
  get emoji() { return tx('don\'t use too many emojis.'); },
  get lines() { return tx('don\'t send very long / line-filled messages.'); },
  get ads() { return tx('advertising is not allowed.'); },
};

const RISK_DEFAULT = { invite: 8, executable: 25, file: 15, jar: 25, flood: 6, mention: 10, scam: 35, crosschannel: 45 };

function push(map, key, entry, windowMs, now) {
  const arr = (map.get(key) || []).filter((e) => now - e.t < windowMs);
  arr.push({ t: now, ...entry });
  map.set(key, arr);
  return arr;
}

const stepRank = (s) => (s && s.startsWith('timeout:') ? parseDuration(s.slice(8)) || 0 : 0);

// Forwarded messages keep their text and files in messageSnapshots, polls keep theirs in the poll object:
// message.content alone is empty for them, so every filter must also look here (otherwise forwarding bypasses all rules).
const valuesOf = (c) => (!c ? [] : typeof c.values === 'function' ? [...c.values()] : Array.isArray(c) ? c : []);
function pollText(message) {
  const p = message.poll;
  if (!p) return '';
  const out = [];
  if (p.question && p.question.text) out.push(p.question.text);
  for (const a of valuesOf(p.answers)) if (a && a.text) out.push(a.text);
  return out.join('\n');
}
/** Everything a member put into the channel with this message: own text + forwarded text + poll text, all attachments. */
function messageParts(message) {
  const snaps = valuesOf(message.messageSnapshots);
  const texts = [String(message.content || '')];
  for (const sn of snaps) if (sn && sn.content) texts.push(String(sn.content));
  const poll = pollText(message);
  if (poll) texts.push(poll);
  const attachments = valuesOf(message.attachments);
  for (const sn of snaps) attachments.push(...valuesOf(sn && sn.attachments));
  return { text: texts.join('\n').slice(0, 8000), attachments, forwarded: snaps.length > 0 };
}

const MAX_RESOLVE = 3; // short links resolved per message (each one is an outbound request)
const MAX_ASSESS = 3; // unknown links looked up per message (reputation checks are outbound requests too)

/**
 * Mesajı değerlendirir, yan etki yapmaz (yalnızca sayaçları günceller).
 * Dönüş: { findings, urls, hasLink, soc }
 */
async function evaluate(ctx, message, member, { edited = false } = {}) {
  const guild = message.guild;
  const cfg = ctx.gcfg(guild.id);
  const am = cfg.automod;
  const parts = messageParts(message);
  const content = parts.text;
  const chan = { id: message.channelId, parentId: message.channel && message.channel.parentId };
  const exempt = ctx.isExemptIn(guild, member, chan);
  // Staff roles / channels that may post links: only the link rules are lifted (scam, executable, IP and look-alike links stay blocked).
  const hasRole = (list) => (list || []).some((r) => member.roles && member.roles.cache && member.roles.cache.has(r));
  const linkFree = hasRole(am.links.allowRoles) || (am.links.allowChannels || []).some((c) => c === chan.id || c === chan.parentId);
  const ageHours = member.joinedTimestamp ? (Date.now() - member.joinedTimestamp) / 3600e3 : Infinity;
  const findings = [];
  const add = (f) => findings.push({ del: true, points: 1, severity: 'low', ...f });
  const urls = L.extract(content);

  // 1) Dosyalar (herkes için)
  const roleFree = (cfg.files.allowRoles || []).some((r) => member.roles && member.roles.cache && member.roles.cache.has(r));
  const fileFree = (cfg.files.trustedFree !== false && ctx.isTrusted(guild, member.id)) || roleFree;
  if (cfg.modules.files && parts.attachments.length) {
    const fileFindings = files.inspect(message, cfg, { memberAgeHours: ageHours, allowAll: fileFree, attachments: parts.attachments });
    for (const f of fileFindings) add(f);
    // Attachments the extension rules allow: still refuse a file whose hash is already known to be malicious.
    if (!fileFindings.length && !exempt && am.links.smart !== false && ctx.reputation) {
      const left = parts.attachments.filter((a) => !fileFindings.some((f) => f.file && f.file.url === a.url));
      for (const f of await require('./reputation').scanAttachments(ctx, left, cfg, { skip: fileFree })) add(f);
    }
  }

  // 2) Gizli anahtar sızıntısı (herkes için; mağdur cezalandırılmaz)
  if (cfg.modules.secrets) {
    const s = findSecret(content);
    if (s) add({ rule: 'secret', severity: 'high', detail: s, victim: true });
  }

  if (cfg.modules.automod) {
    // 3) Bağlantılar
    const linkOpts = {
      allowDomains: am.links.allowDomains,
      builtinAllow: am.links.builtinAllow !== false,
      blockInvites: am.links.blockInvites,
      allowInviteCodes: am.links.allowInviteCodes,
      scamHosts: am.links.scamHosts,
      scamSet: ctx.scamSet || null,
      // Sunucunun açıkça izin verdiği rol / kanal / uzantı için linkler de (ör. GitHub release .jar) engellenmez.
      // Güvenilir kişi muafiyeti linklere uygulanmaz: ele geçirilmiş güvenilir hesap link ile zararlı dosya yaymasın.
      blockedExt: (roleFree || (cfg.files.allowChannels || []).includes(message.channelId))
        ? new Set()
        : new Set([...cfg.files.blockedExt, ...files.EXTRA_BLOCKED_EXT].filter((e) => !(cfg.files.allowExt || []).includes(e))),
    };
    const resolver = ctx.linkResolver || L.resolveShortener;
    let resolved = 0;
    let assessed = 0;
    for (const info of urls) {
      let target = info;
      let c = L.classify(info, linkOpts);
      if (c.action === 'resolve' && ++resolved > MAX_RESOLVE) {
        c = { action: 'block', type: 'shortener', detail: tx('Too many short links in one message') };
      } else if (c.action === 'resolve') {
        const final = await resolver(info.url);
        const fi = final ? L.parse(final) : null;
        if (!fi) c = { action: 'block', type: 'shortener', detail: tx('Short link could not be resolved') };
        else {
          target = fi;
          c = L.classify(fi, linkOpts);
          if (c.action === 'resolve') c = { action: 'block', type: 'shortener', detail: tx('Nested short link') };
        }
      }
      // Smart link check: an unknown address is looked up (threat feeds, domain age, lookalike, VirusTotal / Safe Browsing)
      // instead of being blocked blindly. Only positive evidence ("clean") lets it through; "unknown" stays blocked.
      if (c.action === 'block' && (c.type === 'unknown' || c.type === 'unknown-media') && ctx.reputation && am.links.smart !== false
        && !exempt && !linkFree && am.links.enabled && ++assessed <= MAX_ASSESS) {
        const r = await ctx.reputation.assess(target);
        if (r.verdict === 'bad') c = { action: 'block', type: 'scam', detail: ctx.reputation.describe(r), severity: 'high' };
        else if (r.verdict === 'suspicious') c = { ...c, detail: ctx.reputation.describe(r) };
        else if (r.verdict === 'clean') c = { action: 'allow', type: 'verified-link' };
      }
      const shown = defang(`${info.hostBare}${info.path}`).slice(0, 80);
      if (c.action === 'allow') {
        if ((c.type === 'allowed-domain' || c.type === 'verified-link') && !exempt && !linkFree && am.links.newMemberHours > 0 && ageHours < am.links.newMemberHours) {
          add({ rule: 'link', soft: true, detail: tx('New members cannot post links: {shown}', { shown }) });
        }
        continue;
      }
      if (c.action !== 'block') continue;
      if (['scam', 'executable', 'ip', 'punycode'].includes(c.type)) {
        const isExec = c.type === 'executable';
        add({
          rule: isExec ? 'executable' : 'scam', severity: 'high',
          detail: `${c.detail}: ${shown}`, minStep: isExec ? 'warn' : 'timeout:1h',
        });
      } else if (!exempt && !linkFree && am.links.enabled) {
        add({ rule: c.type === 'invite' ? 'invite' : 'link', soft: c.type !== 'invite', detail: `${c.detail}: ${shown}` });
      }
    }
    // Gizlenmiş davet kodları (örn. "discord . gg / abc")
    if (!exempt && !linkFree && am.links.enabled && am.links.blockInvites && !findings.some((f) => f.rule === 'invite')) {
      const own = (am.links.allowInviteCodes || []).map((x) => x.toLowerCase());
      if (L.inviteCodes(content).some((c) => !own.includes(c))) add({ rule: 'invite', detail: tx('Obfuscated Discord invite') });
    }

    // 4) Reklam
    if (!exempt && am.ads.enabled) {
      const lower = content.toLowerCase();
      const self = (am.ads.selfDomains || []).map((s) => String(s).toLowerCase()).filter(Boolean);
      if (!self.some((s) => lower.includes(s)) && AD_PATTERNS.some((re) => re.test(content))) {
        add({ rule: 'ads', detail: tx('Advertising pattern') });
      }
    }

    // 5) Küfür
    if (!exempt && am.profanity.enabled && content) {
      const p = checkProfanity(content, { level: am.profanity.level, custom: am.profanity.custom, allow: am.profanity.allow });
      if (p) add({ rule: 'profanity', detail: tx('Profanity / insults') });
    }

    // 6) Spam / flood (düzenlemelerde sayılmaz)
    if (!exempt && am.spam.enabled && !edited) {
      const sp = am.spam;
      const now = Date.now();
      const key = `${guild.id}:${message.author.id}`;

      const fl = push(state.flood, key, {}, sp.floodSeconds * 1000, now);
      if (fl.length >= sp.floodCount) add({ rule: 'flood', detail: tx('{length} messages in {floodSeconds} s', { length: fl.length, floodSeconds: sp.floodSeconds }), purge: sp.floodSeconds * 1000 });

      const norm = content.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
      if (norm.length >= 4) {
        const win = Math.max(sp.dupSeconds, sp.crossChannelSeconds) * 1000;
        const hist = push(state.dup, key, { h: norm, ch: message.channelId }, win, now).filter((e) => e.h === norm);
        const dupN = hist.filter((e) => now - e.t < sp.dupSeconds * 1000).length;
        if (dupN >= sp.dupCount) add({ rule: 'duplicate', detail: tx('Same message {dupN} times', { dupN }), purge: sp.dupSeconds * 1000 });
        const chans = new Set(hist.filter((e) => now - e.t < sp.crossChannelSeconds * 1000).map((e) => e.ch));
        if (chans.size >= sp.crossChannelCount) {
          add({ rule: 'crosschannel', severity: 'high', detail: tx('Same message in {size} channels', { size: chans.size }), minStep: 'timeout:1h', purge: 10 * 60e3 });
        }
      }

      const mc = ((message.mentions && message.mentions.users && message.mentions.users.size) || 0)
        + ((message.mentions && message.mentions.roles && message.mentions.roles.size) || 0)
        + (message.mentions && message.mentions.everyone ? 1 : 0);
      if (mc >= sp.mentionsPerMessage) {
        add({ rule: 'mention', detail: tx('{n} mentions', { n: mc }), purge: 60e3 });
      } else if (mc > 0) {
        const mp = push(state.mention, key, { n: mc }, sp.mentionsWindowSeconds * 1000, now);
        const total = mp.reduce((a, e) => a + e.n, 0);
        if (total >= sp.mentionsWindowCount) add({ rule: 'mention', detail: tx('{total} mentions / {mentionsWindowSeconds} s', { total, mentionsWindowSeconds: sp.mentionsWindowSeconds }) });
      }

      const letters = content.match(/\p{L}/gu) || [];
      if (letters.length >= sp.capsMinLetters) {
        const up = letters.filter((ch) => ch !== ch.toLowerCase()).length;
        if (up / letters.length >= sp.capsRatio) add({ rule: 'caps', soft: true, detail: tx('Excessive capital letters') });
      }
      const emojiCount = (content.match(/<a?:\w+:\d+>/g) || []).length + (content.match(/\p{Extended_Pictographic}/gu) || []).length;
      if (emojiCount >= sp.emojiMax) add({ rule: 'emoji', soft: true, detail: tx('{n} emojis', { n: emojiCount }) });
      if (content.split('\n').length > sp.linesMax) add({ rule: 'lines', soft: true, detail: tx('Too many lines') });
    }
  }

  return { findings, urls, hasLink: urls.length > 0, hasFile: parts.attachments.length > 0, soc: socScore(content) };
}

async function enforce(ctx, message, member, findings) {
  const guild = message.guild;
  const cfg = ctx.gcfg(guild.id);
  const am = cfg.automod;
  const uid = message.author.id;
  const now = Date.now();
  const high = findings.some((f) => f.severity === 'high');

  if (findings.some((f) => f.del !== false)) await message.delete().catch(() => {});
  const purge = Math.max(0, ...findings.map((f) => f.purge || 0));
  if (purge) await ctx.msgbuf.deleteRecent(guild, uid, purge).catch(() => 0);

  const fileFindings = findings.filter((f) => f.file);
  if (fileFindings.length) files.quarantine(ctx, message, fileFindings).catch(() => {});

  for (const f of findings) {
    ctx.stat(guild.id, `blocked:${f.rule}`);
    const pts = f.riskPoints ?? RISK_DEFAULT[f.rule] ?? 0;
    if (pts && !f.victim && ctx.risk) await ctx.risk.signal(guild, uid, pts, tx('Automatic moderation: {rule} ({detail})', { rule: f.rule, detail: f.detail }));
  }
  ctx.stat(guild.id, 'blocked');

  // Gizli anahtar paylaşan kişi mağdurdur: ceza yok, özel mesajla uyar.
  const victimOnly = findings.every((f) => f.victim);
  let action = tx('Message deleted');
  if (victimOnly) {
    ctx.dm(uid, tx('🔐 Your message contained a secret key/token and was deleted. Rotate it / change your password immediately; others may have seen it.')).catch(() => {});
  } else {
    const key = `${guild.id}:${uid}`;
    const arr = (state.strikes.get(key) || []).filter((t) => now - t < am.punish.decayMinutes * 60e3);
    arr.push(now);
    state.strikes.set(key, arr);
    const steps = am.punish.steps && am.punish.steps.length ? am.punish.steps : ['warn'];
    let step = steps[Math.min(arr.length - 1, steps.length - 1)];
    for (const f of findings) if (f.minStep && stepRank(f.minStep) > stepRank(step)) step = f.minStep;
    // Findings flagged soft:true (generic link filter, caps, emojis, lines) only express server taste, not abuse:
    // when nothing but those was broken, never punish harder than automod.punish.softMax (default: warn).
    if (findings.every((f) => f.soft)) {
      const softMax = typeof am.punish.softMax === 'string' && /^(warn|timeout:\d+[smhd])$/.test(am.punish.softMax) ? am.punish.softMax : 'warn';
      if (stepRank(step) > stepRank(softMax)) step = softMax;
    }

    action = tx('Warning');
    let timedOut = false;
    if (step.startsWith('timeout:')) {
      const ms = parseDuration(step.slice(8));
      if (ms && member.moderatable) {
        try {
          await member.timeout(Math.min(ms, 28 * 864e5), 'Kalkan automatic moderation');
          action = tx('{duration} timeout', { duration: fmtDuration(ms) }); timedOut = true;
        } catch { action = tx('Warning (could not time out)'); }
      } else {
        action = tx('Warning (could not time out)');
      }
    }

    if (now - (state.notice.get(key) || 0) > 8000 && message.channel && message.channel.send) {
      state.notice.set(key, now);
      const reason = RULE_TEXT[findings[0].rule] || tx('rule violation.');
      try {
        const sent = await message.channel.send({
          content: `⚠️ <@${uid}>, ${reason}${timedOut ? ` (${action})` : ''}`,
          allowedMentions: { users: [uid] },
        });
        const t = setTimeout(() => sent.delete().catch(() => {}), (am.noticeSeconds || 6) * 1000);
        if (t.unref) t.unref();
      } catch { /* kanal yazma yetkisi yok */ }
    }
  }

  const embed = new EmbedBuilder()
    .setColor(high ? 0xe74c3c : 0xf1c40f)
    .setTitle(tx('🛡️ Automatic moderation'))
    .setDescription(tx('User: <@{uid}> ({code})\nChannel: <#{channelId}>\nAction: **{action}**', { uid, code: code(uid), channelId: message.channelId, action }))
    .addFields({ name: tx('Rules'), value: truncate(findings.map((f) => `• **${f.rule}** — ${f.detail}`).join('\n'), 1000) })
    .setTimestamp();
  const snippet = String(message.content || '').replace(/https?:\/\/\S+/gi, (u) => defang(u)).replace(/`/g, "'");
  if (snippet && !victimOnly) embed.addFields({ name: tx('Content (links defanged)'), value: '```' + truncate(snippet, 300) + '```' });
  await ctx.logEmbed(guild, embed);
  return { action };
}

/**
 * Webhook messages have no member to judge, and servers use legitimate webhooks (GitHub, RSS, announcements) that post links,
 * so only the clear-cut threat is checked: known scam / lookalike domains. A leaked webhook URL is a classic way to spam them.
 */
async function handleWebhook(ctx, message) {
  const guild = message.guild;
  const cfg = ctx.gcfg(guild.id);
  if (!cfg.modules.automod) return;
  const am = cfg.automod;
  const { text } = messageParts(message);
  const hits = [];
  for (const info of L.extract(text)) {
    const c = L.classify(info, { allowDomains: am.links.allowDomains, scamHosts: am.links.scamHosts, scamSet: ctx.scamSet || null, blockInvites: false });
    if (c.action === 'block' && c.type === 'scam') hits.push(defang(`${info.hostBare}${info.path}`).slice(0, 80));
  }
  if (!hits.length) return;
  await message.delete().catch(() => {});
  ctx.stat(guild.id, 'blocked:webhookScam');
  const name = (message.author && message.author.username) || 'webhook';
  await ctx.alert({ topic: 'scams',
    guild, level: 'high', title: tx('Scam link posted through a webhook'),
    description: tx('A webhook (**{name}**, ID {webhookId}) posted a fake / scam link in <#{channelId}>; the message was deleted.\nLinks: {hits}\nIf you do not know this webhook, delete it or regenerate its URL (Channel settings → Integrations → Webhooks): its URL may have leaked.', { name, webhookId: message.webhookId, channelId: message.channelId, hits: hits.join(', ') }),
    key: `webhookscam:${message.webhookId}`,
  });
}

async function handle(ctx, message, { edited = false } = {}) {
  if (!message.guild || message.system) return;
  if (message.partial) {
    try { message = await message.fetch(); } catch { return; }
  }
  if (message.webhookId) return handleWebhook(ctx, message);
  if (!message.author || message.author.bot) return;
  const guild = message.guild;
  const cfg = ctx.gcfg(guild.id);
  const member = message.member || (await guild.members.fetch(message.author.id).catch(() => null));
  if (!member) return;

  if (!edited) ctx.msgbuf.push(guild.id, member.id, { id: message.id, channelId: message.channelId });

  if (!edited && cfg.modules.honeypot && cfg.channels.honeypot.includes(message.channelId) && ctx.honeypot) {
    await ctx.honeypot.hit(message, member);
    return;
  }
  if (!cfg.modules.automod && !cfg.modules.files && !cfg.modules.secrets) return;

  const prior = ctx.members.get(guild.id, member.id);
  const established = !!prior && prior.msgs >= 50 && prior.links === 0;
  const res = await evaluate(ctx, message, member, { edited });
  if (!edited) ctx.members.activity(guild.id, member.id, { link: res.hasLink, file: res.hasFile });

  if (res.soc >= 3 && ctx.risk) {
    await ctx.risk.signal(guild, member.id, 12, tx('Message resembling a file/cheat/remote-access bait pattern'));
    if (res.hasLink || res.hasFile) {
      await ctx.risk.signal(guild, member.id, 10, tx('Bait pattern + link/file together'));
    }
  }
  if (res.findings.length) {
    if (established && res.findings.some((f) => ['link', 'scam', 'invite', 'executable'].includes(f.rule)) && ctx.risk) {
      await ctx.risk.signal(guild, member.id, 12, tx('Established member sent a link for the first time'));
    }
    await enforce(ctx, message, member, res.findings);
  } else if (ctx.aiguard && !edited) {
    // Kurallara takılmayan ama şüpheli görünen mesaj / dosya: AI koruma (kapalıysa hemen döner)
    ctx.aiguard.inspect(message, member, res).catch((e) => ctx.log.error('aiguard:', e));
  }
}

function init(ctx) {
  const { client, log } = ctx;
  client.on(Events.MessageCreate, (m) => { handle(ctx, m).catch((e) => log.error('automod:', e)); });
  client.on(Events.MessageUpdate, (o, n) => {
    if (o && !o.partial && !n.partial && o.content === n.content) return;
    handle(ctx, n, { edited: true }).catch((e) => log.error('automod (edit):', e));
  });
  ctx.every(5 * 60e3, () => {
    const now = Date.now();
    for (const map of [state.flood, state.dup, state.mention, state.strikes, state.notice]) {
      for (const [k, v] of map) {
        const last = Array.isArray(v) ? (v.length ? v[v.length - 1].t ?? v[v.length - 1] : 0) : v;
        if (!last || now - last > 10 * 60e3) map.delete(k);
      }
    }
    ctx.msgbuf.gc();
  }, 'automod-gc');
}

module.exports = { name: 'automod', init, evaluate, enforce, handle, handleWebhook, messageParts, state, RULE_TEXT };
