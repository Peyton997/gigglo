'use strict';
// AI koruma: kurallara takılmayan ama şüpheli mesajları (dolandırıcılık, sahte destek, kripto/Nitro yemi) ve izinli
// paylaşılan kod / plugin dosyalarını Gemini ile değerlendirir. Gigglo'nun ai.mjs'i globalThis.__AI üzerinden verir.
//
// Güvenlik ilkeleri:
//  * AI hiçbir zaman kişiyi atmaz / yasaklamaz / susturmaz. En fazla MESAJI siler (mod 'delete', yüksek güvende)
//    ya da yetkililere düğmelerle bildirir (mod 'alert'). Susturma yalnızca bir yetkilinin düğmesiyle olur.
//  * Dışarıya (Google) yalnızca ön eleme heuristiklerinden geçen şüpheli mesajlar / dosyalar gider; normal sohbet gitmez.
//  * Mesaj ve dosya içeriği AI'ya "veri" olarak verilir; içindeki talimatlar dikkate alınmaz (ai.mjs).
//  * AI cevap vermezse / limit dolduysa hiçbir şey yapılmaz (kurallar çalışmaya devam eder).
const crypto = require('node:crypto');
const {
  SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, InteractionContextType, MessageFlags,
} = require('discord.js');
const { downloadLimited, truncate, defang, code, respond } = require('../util');
const { CDN_HOSTS } = require('./files');
const { scanJar } = require('./modcheck');

/* ------------------------------------------------------------------ metin */
const L = (tr, en, az) => ({ tr, en, az });
const S = {
  title_msg: L('AI: şüpheli mesaj', 'AI: suspicious message', 'AI: şübhəli mesaj'),
  title_file: L('AI: şüpheli dosya', 'AI: suspicious file', 'AI: şübhəli fayl'),
  f_user: L('Kullanıcı', 'User', 'İstifadəçi'),
  f_channel: L('Kanal', 'Channel', 'Kanal'),
  f_verdict: L('AI kararı', 'AI verdict', 'AI qərarı'),
  f_reason: L('Gerekçe', 'Reason', 'Əsaslandırma'),
  f_evidence: L('Bulgular', 'Findings', 'Tapıntılar'),
  f_content: L('İçerik (bağlantılar zararsızlaştırıldı)', 'Content (links defanged)', 'Məzmun (linklər zərərsizləşdirilib)'),
  f_file: L('Dosya', 'File', 'Fayl'),
  f_static: L('Statik göstergeler', 'Static indicators', 'Statik göstəricilər'),
  deleted: L('Mesaj silindi.', 'Message deleted.', 'Mesaj silindi.'),
  b_del: L('Mesajı sil', 'Delete message', 'Mesajı sil'),
  b_to: L('1 saat sustur', 'Timeout 1h', '1 saat sustur'),
  b_ok: L('Yanlış alarm', 'False alarm', 'Yanlış həyəcan'),
  foot: L('AI yanılabilir: karar yetkililere aittir. Kimse AI tarafından atılmaz veya susturulmaz.', 'The AI can be wrong: staff decide. Nobody is kicked or muted by the AI.', 'AI səhv edə bilər: qərar yetkililərindir. Heç kim AI tərəfindən atılmır və ya susdurulmur.'),
  deny: L('🔒 Bu işlem için yetkin yok.', '🔒 You are not allowed to do this.', '🔒 Bu əməliyyat üçün icazən yoxdur.'),
  gone: L('ℹ️ Mesaj zaten silinmiş.', 'ℹ️ The message was already deleted.', 'ℹ️ Mesaj artıq silinib.'),
  done_del: L('Silindi', 'Deleted', 'Silindi'),
  done_to: L('Susturuldu', 'Muted', 'Susduruldu'),
  done_ok: L('Yanlış alarm olarak işaretlendi', 'Marked as false alarm', 'Yanlış həyəcan kimi qeyd edildi'),
  no_member: L('ℹ️ Üye sunucuda değil ya da susturulamıyor.', 'ℹ️ The member is not here or cannot be muted.', 'ℹ️ Üzv serverdə deyil və ya susdurula bilmir.'),
  muted: L('✅ 1 saat susturuldu.', '✅ Muted for 1 hour.', '✅ 1 saat susduruldu.'),
};
const tr = (locale, key) => (S[key][locale] || S[key].tr);

/* ------------------------------------------------------------------ ön eleme: mesajlar */
// Çok dilli (TR / EN / AZ) yem kelimeleri. Tek başına yetmez; puanla birlikte değerlendirilir.
const BAIT_RE = /\b(nitro|free\s+(?:gift|robux|skins?|nitro|vip|rank)|giveaway|airdrop|claim|steam\s+gift|crypto|bitcoin|btc|usdt|binance|invest(?:ment)?|wallet|verify|verification|suspend(?:ed)?|banned|appeal|undetected|executor|paypal|gift\s*card|click\s+here|limited\s+time|you\s+(?:won|have\s+been\s+selected)|bedava|hediye|çekiliş|doğrula|hesabın|ödül|kazandın|pulsuz|hədiyyə|qazandın|təsdiq)\b/i;

function normalize(text) {
  return String(text || '').toLowerCase().replace(/https?:\/\/\S+/g, (u) => u.replace(/[?#].*$/, '')).replace(/\s+/g, ' ').trim();
}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Normal sohbet Google'a gitmesin: yalnızca yeterince şüpheli puan alan mesajlar taranır. */
function messageScore(message, member, res, exempt) {
  const text = String(message.content || '');
  const ageH = member && member.joinedTimestamp ? (Date.now() - member.joinedTimestamp) / 3600e3 : Infinity;
  let score = 0;
  if (res.soc >= 1) score += 2;
  if (BAIT_RE.test(text)) score += 1;
  if (res.hasLink) score += 1;
  if (message.mentions && message.mentions.everyone) score += 1;
  if (ageH < 72 && (res.hasLink || (message.attachments && message.attachments.size))) score += 1;
  return { score, need: exempt ? 3 : 2, newMember: ageH < 72 };
}

/* ------------------------------------------------------------------ ön eleme: dosyalar */
const SCRIPT_EXT = new Set(['js', 'mjs', 'cjs', 'ts', 'py', 'sh', 'bash', 'bat', 'cmd', 'ps1', 'vbs', 'php', 'lua', 'rb', 'pl', 'java', 'kt', 'cs', 'go', 'sk', 'html', 'htm']);
const MAX_SCRIPT = 100 * 1024;
const MAX_JAR = 15 * 1024 * 1024;

// [ad, regex, güçlü mü]. Güçlü gösterge en az bir tane yoksa dosya Google'a gönderilmez.
const MARKERS = [
  ['dinamik kod çalıştırma (eval/exec)', /\beval\s*\(|\bnew\s+Function\s*\(|\bFunction\s*\(\s*['"`]/, true],
  ['sistem komutu çalıştırma', /child_process|subprocess|os\.system|Runtime\.getRuntime\(\)\.exec|ProcessBuilder|Process\.Start|shell_exec|\bpopen\s*\(/, true],
  ['PowerShell / cmd', /powershell|pwsh|cmd\.exe|-EncodedCommand|Invoke-Expression|\bIEX\b|Invoke-WebRequest/i, true],
  ['indir ve çalıştır', /(?:curl|wget)\b[^\n]{0,80}(?:\||\s-o\s|\s-O\s)|certutil|bitsadmin|URLDownloadToFile|DownloadString|DownloadFile/i, true],
  ['Discord webhook', /discord(?:app)?\.com\/api\/webhooks\//i, true],
  ['Discord token / tarayıcı verisi', /[MN][A-Za-z\d]{23}\.[\w-]{6}\.[\w-]{27}|Local Storage[\\/]leveldb|Login Data|Local State|wallet\.dat|metamask|\.ldb\b/i, true],
  ['gizlenmiş / kodlanmış yük', /\\x[0-9a-f]{2}(?:\\x[0-9a-f]{2}){12,}|String\.fromCharCode\([^)]{40,}\)|marshal\.loads|zlib\.decompress|[A-Za-z0-9+/]{240,}={0,2}/i, true],
  ['ters kabuk (reverse shell)', /\/bin\/(?:ba)?sh\s+-i|\bnc\s+-e|bash\s+-i\s+>&|reverse.?shell|socket\.connect\s*\(/i, true],
  ['kalıcılık (görev / kayıt defteri)', /schtasks|CurrentVersion\\Run|crontab|\/etc\/rc\.local|\breg\s+add\b/i, true],
  ['yıkıcı komut', /rm\s+-rf\s+[/~]|shutil\.rmtree\(|Remove-Item\s+-Recurse|\bdel\s+\/[fsq]|\bformat\s+[a-z]:/i, true],
  ['Minecraft op / izin arka kapısı', /setOp\s*\(\s*true|ops\.json|permission\s+set\s+\*|lp\s+user\s+\S+\s+parent\s+add\s+(?:admin|owner)/i, true],
  ['ağa veri gönderme', /requests\.post|axios\.post|XMLHttpRequest|HttpURLConnection|java\.net\.URL|urlopen/, false],
];

function findMarkers(text) {
  const out = [];
  let strong = 0;
  for (const [name, re, isStrong] of MARKERS) {
    if (re.test(text)) { out.push(name); if (isStrong) strong++; }
  }
  return { markers: out, strong };
}

function jarReport(buf) {
  const scan = scanJar(buf);
  let manifest = '';
  try {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(buf);
    for (const f of ['plugin.yml', 'bungee.yml', 'paper-plugin.yml', 'fabric.mod.json', 'META-INF/mods.toml', 'velocity-plugin.json']) {
      const e = zip.getEntry(f);
      if (e) { manifest = `${f}:\n${e.getData().toString('utf8').slice(0, 1500)}`; break; }
    }
  } catch { /* manifest okunamadı */ }
  const lines = [
    `entries=${scan.entries} loaders=${scan.loaders.join(',') || 'none'} static_score=${scan.score}`,
    scan.embedded.length ? `embedded_executables=${scan.embedded.join(', ')}` : '',
    scan.indicators.length ? `indicators:\n- ${scan.indicators.join('\n- ')}` : '',
    scan.notes.length ? `notes: ${scan.notes.join('; ')}` : '',
    manifest,
  ].filter(Boolean);
  return { scan, report: lines.join('\n') };
}

/* ------------------------------------------------------------------ modül */
function init(ctx) {
  const { client, log } = ctx;
  const cache = new Map(); // hash -> { at, v, ok }
  const userScans = new Map(); // `${gid}:${uid}` -> [t]
  const counters = { messages: 0, files: 0, flagged: 0, skipped: 0 };
  let active = 0;
  const TTL = 15 * 60e3;

  const cfgOf = (gid) => ctx.gcfg(gid).aiguard;
  const locale = (gid) => { try { return ctx.gcfg(gid).locale || 'tr'; } catch { return 'tr'; } };
  const ready = () => !!(globalThis.__AI && globalThis.__AI.ready);

  const remember = (key, v) => {
    cache.set(key, { at: Date.now(), v });
    if (cache.size > 500) for (const [k, e] of cache) if (Date.now() - e.at > TTL) cache.delete(k);
  };
  const recall = (key) => { const e = cache.get(key); return e && Date.now() - e.at < TTL ? e : null; };

  const userBusy = (gid, uid) => {
    const k = `${gid}:${uid}`;
    const now = Date.now();
    const a = (userScans.get(k) || []).filter((t) => now - t < 60e3);
    if (a.length >= 4) { userScans.set(k, a); return true; }
    a.push(now); userScans.set(k, a);
    if (userScans.size > 2000) for (const [kk, v] of userScans) if (!v.some((t) => now - t < 60e3)) userScans.delete(kk);
    return false;
  };

  function row(gid, channelId, messageId, userId, key) {
    const loc = locale(gid);
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`ag:del:${gid}:${channelId}:${messageId}`).setLabel(tr(loc, 'b_del')).setEmoji('🗑️').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`ag:to:${gid}:${userId}`).setLabel(tr(loc, 'b_to')).setEmoji('⏳').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`ag:ok:${gid}:${key.slice(0, 40)}`).setLabel(tr(loc, 'b_ok')).setEmoji('✅').setStyle(ButtonStyle.Success),
    );
  }

  async function report({ message, member, kind, verdict, cfg, deleted, extraFields = [], key }) {
    const guild = message.guild;
    const loc = locale(guild.id);
    const high = verdict.verdict === 'scam' || verdict.verdict === 'malicious';
    const snippet = String(message.content || '').replace(/https?:\/\/\S+/gi, (u) => defang(u)).replace(/`/g, "'");
    const fields = [
      { name: tr(loc, 'f_verdict'), value: `**${verdict.verdict}** (${Math.round(verdict.confidence * 100)}%) • ${verdict.category}`, inline: true },
      { name: tr(loc, 'f_reason'), value: truncate(verdict.reason || '-', 400) },
      ...(verdict.evidence && verdict.evidence.length ? [{ name: tr(loc, 'f_evidence'), value: truncate(verdict.evidence.map((e) => `• ${e}`).join('\n'), 600) }] : []),
      ...extraFields,
    ];
    if (snippet && kind === 'message') fields.push({ name: tr(loc, 'f_content'), value: '```' + truncate(snippet, 400) + '```' });
    fields.push({ name: '​', value: `-# ${tr(loc, 'foot')}` });
    await ctx.alert({
      guild, level: high ? 'high' : 'warn',
      title: tr(loc, kind === 'file' ? 'title_file' : 'title_msg'),
      description: `${tr(loc, 'f_user')}: <@${message.author.id}> (${code(message.author.id)})\n${tr(loc, 'f_channel')}: <#${message.channelId}> — [↗](${message.url})${deleted ? `\n**${tr(loc, 'deleted')}**` : ''}`,
      fields, key: `aiguard:${key}`,
      components: [row(guild.id, message.channelId, message.id, message.author.id, key)],
    });
    ctx.stat(guild.id, 'aiFlag');
    counters.flagged++;
  }

  /* ---- mesaj ---- */
  async function scanMessage(message, member, res, cfg) {
    const exempt = ctx.isExempt(message.guild, member);
    const s = messageScore(message, member, res, exempt);
    if (s.score < s.need) return;
    const text = String(message.content || '');
    if (text.length < 8) return;
    const key = sha(`m:${message.guild.id}:${normalize(text)}`);
    let hit = recall(key);
    if (hit && hit.v.verdict === 'safe') return;
    if (userBusy(message.guild.id, message.author.id)) { counters.skipped++; return; }
    counters.messages++;
    let verdict = hit && hit.v;
    if (!verdict) {
      verdict = await globalThis.__AI.classifyMessage({
        text, lang: locale(message.guild.id), guildId: message.guild.id, newMember: s.newMember, hasLink: res.hasLink,
        hasAttachment: !!(message.attachments && message.attachments.size), mentionsEveryone: !!(message.mentions && message.mentions.everyone),
      });
      if (!verdict) { counters.skipped++; return; }
      remember(key, verdict);
    }
    if (verdict.verdict === 'safe') return;
    const flagged = verdict.verdict === 'scam' && verdict.confidence >= cfg.minConfidence;
    if (!flagged && !(verdict.verdict === 'suspicious' && verdict.confidence >= 0.7)) return; // düşük güvenli şüphe: sessiz
    let deleted = false;
    if (flagged && cfg.mode === 'delete') deleted = await message.delete().then(() => true).catch(() => false);
    await report({ message, member, kind: 'message', verdict, cfg, deleted, key });
  }

  /* ---- dosya ---- */
  async function scanFile(message, member, att, cfg) {
    const name = String(att.name || 'file');
    const ext = (/\.([a-z0-9]{1,8})$/i.exec(name) || [])[1];
    const lowerExt = (ext || '').toLowerCase();
    const isJar = lowerExt === 'jar';
    const isScript = SCRIPT_EXT.has(lowerExt);
    if (!isJar && !isScript) return;
    if (att.size > (isJar ? MAX_JAR : MAX_SCRIPT)) return;
    if (userBusy(message.guild.id, message.author.id)) { counters.skipped++; return; }
    const buf = await (ctx.download || downloadLimited)(att.url, isJar ? MAX_JAR : MAX_SCRIPT, { allowHosts: CDN_HOSTS });
    const digest = sha(buf);
    const key = sha(`f:${message.guild.id}:${digest}`);
    const hit = recall(key);
    if (hit && hit.v.verdict === 'safe') return;

    let payload;
    if (isJar) {
      const { scan, report: rep } = jarReport(buf);
      if (!scan.isZip) return;
      if (scan.score < 3 && !scan.embedded.length) return; // temiz görünen plugin Google'a gitmez
      payload = { kind: 'jar', report: rep, markers: scan.indicators.concat(scan.embedded), strong: scan.indicators.length + scan.embedded.length };
    } else {
      const text = buf.toString('utf8');
      const m = findMarkers(text);
      if (m.strong < 1) return; // zararsız görünen kod Google'a gitmez
      payload = { kind: 'script', content: text, markers: m.markers, strong: m.strong };
    }
    counters.files++;
    let verdict = hit && hit.v;
    if (!verdict) {
      verdict = await globalThis.__AI.analyzeFile({ name, kind: payload.kind, content: payload.content, report: payload.report, markers: payload.markers, lang: locale(message.guild.id), guildId: message.guild.id });
      if (!verdict) { counters.skipped++; return; }
      remember(key, verdict);
    }
    if (verdict.verdict === 'safe') return;
    const malicious = verdict.verdict === 'malicious' && verdict.confidence >= cfg.minConfidence;
    const risky = verdict.verdict === 'suspicious' && verdict.confidence >= 0.75 && payload.strong >= 2;
    if (!malicious && !risky) return;
    let deleted = false;
    if (malicious && cfg.mode === 'delete') deleted = await message.delete().then(() => true).catch(() => false);
    const loc = locale(message.guild.id);
    await report({
      message, member, kind: 'file', verdict, cfg, deleted, key,
      extraFields: [
        { name: tr(loc, 'f_file'), value: truncate(`${name} — ${(att.size / 1024).toFixed(1)} KB\nSHA-256: ${code(digest)}`, 400) },
        ...(payload.markers.length ? [{ name: tr(loc, 'f_static'), value: truncate(payload.markers.map((x) => `• ${x}`).join('\n'), 500) }] : []),
      ],
    });
  }

  /** automod.handle çağırır: kurallara takılmamış mesajlar için (yan etkisiz, hata yutar). */
  async function inspect(message, member, res) {
    if (!message.guild || !member || !ready()) return;
    const cfg = cfgOf(message.guild.id);
    if (!cfg || cfg.mode === 'off') return;
    if (active >= 3) { counters.skipped++; return; }
    active++;
    try {
      if (cfg.files && message.attachments && message.attachments.size) {
        for (const att of [...message.attachments.values()].slice(0, 3)) {
          try { await scanFile(message, member, att, cfg); } catch (e) { log.error('aiguard dosya:', e.message || e); }
        }
      }
      if (cfg.messages && message.content) await scanMessage(message, member, res, cfg);
    } finally { active--; }
  }
  ctx.aiguard = { inspect, counters, messageScore, findMarkers, normalize };

  /* ---- düğmeler (sunucu kanalında ve sahiplere giden DM'de çalışır) ---- */
  ctx.router.button('ag:', async (i) => {
    const [, act, gid, a, b] = i.customId.split(':');
    const guild = client.guilds.cache.get(gid);
    const loc = guild ? locale(gid) : 'tr';
    if (!guild) return respond(i, '❌ Sunucuya erişilemiyor.');
    const perms = i.memberPermissions;
    const staff = ctx.canAdmin(guild, i.user.id) || ctx.isTrusted(guild, i.user.id);
    const can = (flag) => staff || (perms && (perms.has(flag) || perms.has(PermissionFlagsBits.Administrator)));
    const finish = async (label) => {
      try {
        const rows = i.message.components.map((r) => ActionRowBuilder.from(r));
        for (const r of rows) for (const btn of r.components) btn.setDisabled(true);
        await i.update({ components: rows });
      } catch { await respond(i, `✅ ${label}`); }
    };
    if (act === 'ok') {
      if (!can(PermissionFlagsBits.ManageMessages) && !can(PermissionFlagsBits.ModerateMembers)) return respond(i, tr(loc, 'deny'));
      for (const [k, e] of cache) if (k.startsWith(a)) cache.set(k, { at: Date.now(), v: { ...e.v, verdict: 'safe' } });
      ctx.events.append(gid, { type: 'AI_FALSE_ALARM', actor: i.user.id });
      return finish(tr(loc, 'done_ok'));
    }
    if (act === 'del') {
      if (!can(PermissionFlagsBits.ManageMessages)) return respond(i, tr(loc, 'deny'));
      const ch = guild.channels.cache.get(a) || (await guild.channels.fetch(a).catch(() => null));
      const done = ch && ch.messages ? await ch.messages.delete(b).then(() => true).catch(() => false) : false;
      ctx.events.append(gid, { type: 'AI_DELETE', actor: i.user.id, target: b });
      if (!done) return respond(i, tr(loc, 'gone'));
      return finish(tr(loc, 'done_del'));
    }
    if (act === 'to') {
      if (!can(PermissionFlagsBits.ModerateMembers)) return respond(i, tr(loc, 'deny'));
      const m = await guild.members.fetch(a).catch(() => null);
      if (!m || !m.moderatable) return respond(i, tr(loc, 'no_member'));
      await m.timeout(3600e3, `Kalkan AI koruma: ${i.user.username} onayıyla`).catch(() => {});
      ctx.events.append(gid, { type: 'AI_TIMEOUT', actor: i.user.id, target: a });
      return finish(tr(loc, 'done_to'));
    }
  }, { dm: true });

  /* ---- /ai-koruma ---- */
  ctx.router.add(
    new SlashCommandBuilder().setName('ai-koruma').setDescription('AI güvenlik: şüpheli mesaj ve dosyaları yapay zekâ ile değerlendir')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('durum').setDescription('AI koruma ayarlarını ve kullanımı göster'))
      .addSubcommand((s) => s.setName('mod').setDescription('Çalışma modu')
        .addStringOption((o) => o.setName('mod').setDescription('off = kapalı, alert = yetkililere bildir, delete = yüksek güvenli dolandırıcılığı sil').setRequired(true)
          .addChoices({ name: 'kapalı', value: 'off' }, { name: 'bildir (önerilen)', value: 'alert' }, { name: 'bildir + sil', value: 'delete' })))
      .addSubcommand((s) => s.setName('mesaj').setDescription('Şüpheli mesaj taramasını aç / kapat')
        .addBooleanOption((o) => o.setName('acik').setDescription('Açık mı').setRequired(true)))
      .addSubcommand((s) => s.setName('dosya').setDescription('Kod / plugin dosyası taramasını aç / kapat')
        .addBooleanOption((o) => o.setName('acik').setDescription('Açık mı').setRequired(true)))
      .addSubcommand((s) => s.setName('esik').setDescription('Eylem için gereken güven yüzdesi (varsayılan 80)')
        .addIntegerOption((o) => o.setName('yuzde').setDescription('50-99').setMinValue(50).setMaxValue(99).setRequired(true))),
    async (i) => {
      const guild = i.guild;
      if (!ctx.canAdmin(guild, i.user.id)) return respond(i, '🔒 Bu ayarlar yalnızca bot sahibi içindir.');
      const cfg = cfgOf(guild.id);
      const sub = i.options.getSubcommand();
      if (sub === 'mod') cfg.mode = i.options.getString('mod', true);
      if (sub === 'mesaj') cfg.messages = i.options.getBoolean('acik', true);
      if (sub === 'dosya') cfg.files = i.options.getBoolean('acik', true);
      if (sub === 'esik') cfg.minConfidence = i.options.getInteger('yuzde', true) / 100;
      if (sub !== 'durum') { ctx.save(); ctx.events.append(guild.id, { type: 'AI_SETTING', actor: i.user.id, name: sub }); }
      const ai = globalThis.__AI;
      const u = ai && ai.limits ? ai.limits.usage() : null;
      const lines = [
        `**AI koruma** — mod: \`${cfg.mode}\` • mesaj: ${cfg.messages ? '✅' : '❌'} • dosya: ${cfg.files ? '✅' : '❌'} • eşik: %${Math.round(cfg.minConfidence * 100)}`,
        ai && ai.ready ? '• AI anahtarı: ✅' : '• AI anahtarı: ❌ (Render\'a `AI_API_KEY` ekle)',
        u ? `• Bugün (UTC): güvenlik taraması ${u.security} • sohbet ${u.chat}` : '',
        `• Bu açılıştan beri: ${counters.messages} mesaj, ${counters.files} dosya tarandı • ${counters.flagged} bildirim • ${counters.skipped} atlandı`,
        cfg.mode === 'off' ? '\nBaşlatmak için: `/ai-koruma mod mod:bildir`' : '',
        '\n-# Yalnızca ön elemeden geçen şüpheli mesajlar ve riskli göstergeli dosyalar Google Gemini\'ye gönderilir; normal sohbet gönderilmez.',
      ].filter(Boolean);
      return respond(i, lines.join('\n'));
    },
    { access: 'admin' },
  );
}

module.exports = { name: 'aiguard', init, messageScore, findMarkers, normalize, jarReport, BAIT_RE, MARKERS };
