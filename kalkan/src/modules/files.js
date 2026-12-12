'use strict';
const { tx } = require('../i18n');
// Ek dosya denetimi: tehlikeli uzantılar, çift uzantı, sağdan-sola karakter hilesi, karantina kaydı.
const { EmbedBuilder } = require('discord.js');
const { downloadLimited, truncate, code } = require('../util');
const { sha256 } = require('../crypto');

const BAD_CONTENT_TYPES = [
  'application/x-msdownload', 'application/x-dosexec', 'application/java-archive', 'application/x-msdos-program',
  'application/vnd.microsoft.portable-executable', 'application/x-sh', 'application/x-bat', 'application/x-msi',
];
const DOUBLE_EXT_RE = /\.(exe|scr|bat|cmd|com|pif|msi|jar|vbs|js|ps1)\.[a-z0-9]{2,4}$/i;
const RTL_RE = /[‪-‮⁦-⁩]/;
const CDN_HOSTS = ['cdn.discordapp.com', 'media.discordapp.net'];

// Windows ignores trailing dots/spaces and invisible characters in file names ("setup.exe." still runs as setup.exe).
const INVISIBLE = /[\u00ad\u200b-\u200f\u2060\ufeff]/g;
const cleanName = (name) => String(name || '').replace(INVISIBLE, '').replace(/[\s.]+$/, '');

function extOf(name) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(cleanName(name));
  return m ? m[1].toLowerCase() : '';
}

// Always blocked on top of the server's own list (older servers saved their list before these existed). Servers can still
// allow them with allowExt / allowRoles / allowChannels. These run directly on Windows, Android, macOS or Linux when opened.
const EXTRA_BLOCKED_EXT = [
  'apk', 'msp', 'mst', 'sct', 'shs', 'ws', 'wsc', 'vb', 'ps1xml', 'psc1', 'xll', 'iqy',
  'vhd', 'vhdx', 'command', 'pkg', 'appimage', 'ocx', 'sys', 'drv',
];

// Mesajdaki eklerden bulgu listesi üretir.
// allowAll: gönderen bu dosya türlerini serbestçe atabilir (güvenilir kişi / izinli rol). İzinli kanal ve izinli
// uzantılar da burada işlenir. Sağdan-sola karakter hilesi hiçbir durumda serbest bırakılmaz.
function inspect(message, cfg, { memberAgeHours = Infinity, allowAll = false, attachments = null } = {}) {
  const out = [];
  const allowExt = new Set(cfg.files.allowExt || []);
  const open = allowAll || (cfg.files.allowChannels || []).includes(message.channelId);
  const blocked = new Set([...cfg.files.blockedExt, ...EXTRA_BLOCKED_EXT]);
  const warn = new Set(cfg.files.warnExt);
  // attachments: the caller may pass attachments from forwarded messages as well (they are not in message.attachments)
  for (const a of attachments || message.attachments.values()) {
    const name = a.name || '';
    const ext = extOf(name);
    const ct = String(a.contentType || '').toLowerCase().split(';')[0];
    const free = open || allowExt.has(ext);
    let reason = null;
    if (RTL_RE.test(name)) reason = tx('RTL-override character trick in the file name');
    else if (free) reason = null;
    else if (blocked.has(ext)) reason = tx('Blocked file type (.{ext})', { ext });
    else if (DOUBLE_EXT_RE.test(cleanName(name))) reason = tx('Double-extension trick');
    else if (BAD_CONTENT_TYPES.includes(ct)) reason = tx('Dangerous content type ({ct})', { ct });
    if (reason) {
      out.push({
        rule: ext === 'jar' ? 'jar' : 'file', severity: 'high', del: true, points: 1,
        detail: reason, minStep: 'warn', file: { name, ext, size: a.size, url: a.url },
      });
    } else if (!free && warn.has(ext) && memberAgeHours < cfg.files.newMemberArchiveHours) {
      out.push({
        rule: 'file', severity: 'low', del: true, points: 1,
        detail: tx('Archive file from a new member (.{ext})', { ext }), file: { name, ext, size: a.size, url: a.url },
      });
    }
  }
  return out;
}

async function vtLookup(env, hash) {
  if (!env.vtKey) return null;
  try {
    const res = await fetch(`https://www.virustotal.com/api/v3/files/${hash}`, {
      headers: { 'x-apikey': env.vtKey }, signal: AbortSignal.timeout(10000),
    });
    if (res.status === 404) return { found: false };
    if (!res.ok) return null;
    const j = await res.json();
    const s = j.data?.attributes?.last_analysis_stats || {};
    return { found: true, malicious: s.malicious || 0, suspicious: s.suspicious || 0, harmless: s.harmless || 0, undetected: s.undetected || 0 };
  } catch {
    return null;
  }
}

// Engellenen dosyayı çalıştırmadan indirir (yalnızca Discord CDN), hash'ler ve karantina kanalına yazar.
async function quarantine(ctx, message, findings) {
  const guild = message.guild;
  const cfg = ctx.gcfg(guild.id);
  const embed = new EmbedBuilder()
    .setColor(0xe67e22)
    .setTitle(tx('🧪 File quarantined'))
    .setDescription(tx('Sender: <@{authorId}> ({code})\nChannel: <#{channelId}>', { authorId: message.author.id, code: code(message.author.id), channelId: message.channelId }))
    .setTimestamp();
  for (const f of findings.slice(0, 5)) {
    let hash = null;
    let vt = null;
    if (cfg.files.hashBlocked && f.file.size && f.file.size <= 10 * 1024 * 1024) {
      try {
        const buf = await downloadLimited(f.file.url, 10 * 1024 * 1024, { allowHosts: CDN_HOSTS });
        hash = sha256(buf);
        vt = await vtLookup(ctx.env, hash);
        // VirusTotal'de birden çok motor zararlı buluyorsa aynı dosyayı bir daha hiçbir yerde kabul etme.
        if (vt && vt.found && vt.malicious >= 3 && ctx.blocklist) ctx.blocklist.addHash(hash, { reason: tx('VirusTotal {malicious} malicious', { malicious: vt.malicious }), by: 'auto', file: truncate(f.file.name, 60) });
      } catch { /* indirilemedi */ }
    }
    let val = tx('Reason: {detail}\nSize: {v} bytes', { detail: f.detail, v: f.file.size || '?' });
    if (hash) val += `\nSHA-256: ${code(hash)}\n[VirusTotal](https://www.virustotal.com/gui/file/${hash})`;
    if (vt) val += vt.found ? tx('\nVT: {malicious} malicious / {suspicious} suspicious', { malicious: vt.malicious, suspicious: vt.suspicious }) : tx('\nVT: no record');
    embed.addFields({ name: truncate(f.file.name, 200) || tx('file'), value: truncate(val, 1000) });
  }
  await ctx.logEmbed(guild, embed, 'quarantine');
}

module.exports = { inspect, quarantine, vtLookup, extOf, cleanName, CDN_HOSTS, EXTRA_BLOCKED_EXT };
