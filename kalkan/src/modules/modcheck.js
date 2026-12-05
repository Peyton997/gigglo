'use strict';
const { tx } = require('../i18n');
// /modkontrol: dosyayı ÇALIŞTIRMADAN hash'ler, Modrinth + VirusTotal'e sorar, jar içini statik tarar.
const { SlashCommandBuilder, EmbedBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const AdmZip = require('adm-zip');
const L = require('./links');
const { sha256, sha1 } = require('../crypto');
const { downloadLimited, truncate, code, respond } = require('../util');
const { JAR_INDICATORS, LOADER_FILES, EMBEDDED_EXEC_RE } = require('../data/patterns');
const { vtLookup, CDN_HOSTS } = require('./files');

const MAX_BYTES = 25 * 1024 * 1024;
const UA = { 'User-Agent': 'kalkan-bot/1.0 (discord security bot)' };

// Statik tarama: yalnızca dosya adları ve ham bayt içinde metin arar; hiçbir şey çalıştırılmaz.
function scanJar(buf) {
  const out = { isZip: false, entries: 0, loaders: [], embedded: [], indicators: [], score: 0, notes: [] };
  let zip;
  try { zip = new AdmZip(buf); } catch { out.notes.push(tx('Could not be opened as a ZIP/JAR')); return out; }
  out.isZip = true;
  let entries;
  try { entries = zip.getEntries(); } catch { out.notes.push(tx('Archive could not be read')); return out; }
  out.entries = entries.length;
  if (entries.length > 20000) { out.notes.push(tx('Contains too many files, scan skipped')); out.score += 2; return out; }

  const names = entries.map((e) => e.entryName);
  out.loaders = LOADER_FILES.filter((f) => names.includes(f));
  if (!out.loaders.length) { out.score += 1; out.notes.push(tx('No known mod/plugin descriptor file')); }
  out.embedded = names.filter((n) => EMBEDDED_EXEC_RE.test(n)).slice(0, 10);
  if (out.embedded.length) out.score += 4;

  const found = new Map();
  let total = 0;
  for (const e of entries) {
    if (e.isDirectory) continue;
    if (!/\.(class|json|yml|toml|properties|txt|xml|cfg)$/i.test(e.entryName)) continue;
    const size = e.header.size;
    if (size > 5 * 1024 * 1024) continue;
    if (e.header.compressedSize > 0 && size / e.header.compressedSize > 300) { out.notes.push(tx('A highly compressed file was skipped')); continue; }
    total += size;
    if (total > 60 * 1024 * 1024) { out.notes.push(tx('Scan stopped at the size limit')); break; }
    let data;
    try { data = e.getData(); } catch { continue; }
    for (const ind of JAR_INDICATORS) {
      if (!found.has(ind.name) && data.includes(ind.needle)) found.set(ind.name, ind);
    }
  }
  for (const ind of found.values()) { out.indicators.push(ind.name); out.score += ind.w; }
  return out;
}

const verdict = (score) => (score >= 6 ? { label: tx('HIGH RISK'), color: 0xe74c3c } : score >= 3 ? { label: tx('MEDIUM RISK'), color: 0xe67e22 } : { label: tx('Low indicators'), color: 0x2ecc71 });

async function modrinthLookup(sha1hex) {
  try {
    const res = await fetch(`https://api.modrinth.com/v2/version_file/${sha1hex}?algorithm=sha1`, { headers: UA, signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return { found: false };
    if (!res.ok) return null;
    const v = await res.json();
    let title = v.project_id;
    let downloads = null;
    try {
      const pr = await fetch(`https://api.modrinth.com/v2/project/${v.project_id}`, { headers: UA, signal: AbortSignal.timeout(8000) });
      if (pr.ok) { const p = await pr.json(); title = p.title || title; downloads = p.downloads; }
    } catch { /* proje adı alınamadı */ }
    return { found: true, project: title, version: v.version_number, downloads, url: `https://modrinth.com/project/${v.project_id}` };
  } catch {
    return null;
  }
}

async function vtUrlLookup(env, url) {
  if (!env.vtKey) return null;
  try {
    const id = Buffer.from(url).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const res = await fetch(`https://www.virustotal.com/api/v3/urls/${id}`, { headers: { 'x-apikey': env.vtKey }, signal: AbortSignal.timeout(10000) });
    if (res.status === 404) return { found: false };
    if (!res.ok) return null;
    const j = await res.json();
    const s = j.data?.attributes?.last_analysis_stats || {};
    return { found: true, malicious: s.malicious || 0, suspicious: s.suspicious || 0 };
  } catch {
    return null;
  }
}

function init(ctx) {
  const last = new Map();
  const tooFast = (uid) => {
    const now = Date.now();
    if (now - (last.get(uid) || 0) < 10000) return true;
    last.set(uid, now);
    return false;
  };

  ctx.router.add(
    new SlashCommandBuilder()
      .setName('scan-file')
      .setDescription('Run a security check on a mod/plugin file without executing it')
      .addAttachmentOption((o) => o.setName('file').setDescription('The .jar / .zip file to check').setRequired(true))
      .setContexts(InteractionContextType.Guild),
    async (i) => {
      if (tooFast(i.user.id)) return respond(i, tx('⏳ Please wait a few seconds and try again.'));
      const att = i.options.getAttachment('file', true);
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      if (att.size > MAX_BYTES) return respond(i, tx('❌ The file is too large (25 MB max).'));
      let buf;
      try { buf = await downloadLimited(att.url, MAX_BYTES, { allowHosts: CDN_HOSTS }); } catch (e) { return respond(i, tx('❌ Could not download the file: {message}', { message: e.message })); }

      const h256 = sha256(buf);
      const h1 = sha1(buf);
      const [mr, vt] = await Promise.all([modrinthLookup(h1), vtLookup(ctx.env, h256)]);
      const scan = scanJar(buf);
      let score = scan.score;
      const notes = [];
      if (mr && mr.found) { notes.push(tx('Identical to the official file registered on Modrinth')); score = Math.max(0, score - 3); }
      else if (mr && !mr.found) { notes.push(tx('NOT registered on Modrinth')); score += 1; }
      if (vt && vt.found && (vt.malicious >= 3)) { score += 8; notes.push(tx('VirusTotal: {malicious} engines flagged it as malicious', { malicious: vt.malicious })); }
      else if (vt && vt.found && vt.malicious + vt.suspicious > 0) { score += 3; }
      const known = ctx.blocklist && ctx.blocklist.hasHash(h256);
      if (known) { score += 10; notes.push(tx('This file\'s hash is on the blocklist ({v})', { v: known.reason || tx('no reason given') })); }
      const v = verdict(score);

      const embed = new EmbedBuilder()
        .setColor(v.color)
        .setTitle(tx('🔎 File check: {label}', { label: v.label }))
        .setDescription(`**${truncate(att.name, 100)}** — ${(att.size / 1024).toFixed(1)} KB`)
        .addFields(
          { name: 'SHA-256', value: code(h256) },
          { name: 'Modrinth', value: mr == null ? tx('Could not be queried') : mr.found ? `✅ ${mr.project} ${mr.version || ''}\n${mr.url}` : tx('❌ Not registered (it may not have been downloaded from the official source)'), inline: false },
          { name: 'VirusTotal', value: !ctx.env.vtKey ? tx('No API key configured') : vt == null ? tx('Could not be queried') : vt.found ? tx('{malicious} malicious / {suspicious} suspicious\nhttps://www.virustotal.com/gui/file/{h256}', { malicious: vt.malicious, suspicious: vt.suspicious, h256 }) : tx('No record (the file has never been scanned)'), inline: false },
          {
            name: tx('Static scan'),
            value: scan.isZip
              ? truncate([
                tx('Files: {entries}', { entries: scan.entries }),
                tx('Descriptor file: {v}', { v: scan.loaders.length ? scan.loaders.join(', ') : tx('none') }),
                scan.embedded.length ? tx('⚠️ Contains executable files: {join}', { join: scan.embedded.join(', ') }) : null,
                scan.indicators.length ? tx('⚠️ Indicators:\n{join}', { join: scan.indicators.map((x) => `• ${x}`).join('\n') }) : tx('No known malicious indicators found'),
                ...scan.notes.map((n) => `ℹ️ ${n}`),
              ].filter(Boolean).join('\n'), 1000)
              : tx('Not a ZIP/JAR. {join}', { join: scan.notes.join(' ') }),
          },
        )
        .setFooter({ text: tx('"Low indicators" does NOT mean safe. If you\'re unsure, don\'t run it; download it from the official source (Modrinth/CurseForge).') });
      if (notes.length) embed.addFields({ name: tx('Notes'), value: notes.map((n) => `• ${n}`).join('\n') });
      return respond(i, { embeds: [embed] });
    },
  );

  ctx.router.add(
    new SlashCommandBuilder()
      .setName('scan-link')
      .setDescription('Check a link WITHOUT opening it')
      .addStringOption((o) => o.setName('url').setDescription('The link to check').setRequired(true).setMaxLength(500))
      .setContexts(InteractionContextType.Guild),
    async (i) => {
      if (tooFast(i.user.id)) return respond(i, tx('⏳ Please wait a few seconds and try again.'));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const info = L.parse(i.options.getString('url', true));
      if (!info) return respond(i, tx('❌ Not a valid link.'));
      const cfg = ctx.gcfg(i.guildId);
      const opts = {
        allowDomains: cfg.automod.links.allowDomains, blockInvites: cfg.automod.links.blockInvites,
        allowInviteCodes: cfg.automod.links.allowInviteCodes, scamHosts: cfg.automod.links.scamHosts, scamSet: ctx.scamSet || null,
        blockedExt: new Set(cfg.files.blockedExt),
      };
      let c = L.classify(info, opts);
      let final = null;
      if (c.action === 'resolve') {
        final = await L.resolveShortener(info.url);
        const fi = final ? L.parse(final) : null;
        c = fi ? L.classify(fi, opts) : { action: 'block', type: 'shortener', detail: tx('Could not resolve the shortened link') };
      }
      const vt = await vtUrlLookup(ctx.env, final || info.url);
      const ok = c.action === 'allow';
      const embed = new EmbedBuilder()
        .setColor(ok ? 0x2ecc71 : 0xe74c3c)
        .setTitle(ok ? tx('✅ Link type allowed on this server') : tx('🚫 Link that would be blocked on this server'))
        .addFields(
          { name: tx('Domain'), value: code(info.hostBare) },
          { name: tx('Type'), value: `${c.type}${c.detail ? ` — ${c.detail}` : ''}` },
        );
      if (final) embed.addFields({ name: tx('Destination of the shortened link'), value: code(truncate(final, 200).replace(/^http/, 'hxxp')) });
      if (vt) embed.addFields({ name: 'VirusTotal', value: vt.found ? tx('{malicious} malicious / {suspicious} suspicious', { malicious: vt.malicious, suspicious: vt.suspicious }) : tx('No record') });
      embed.setFooter({ text: tx('The link was not opened. "Allowed" = complies with the server\'s rules; it does not guarantee it is safe.') });
      return respond(i, { embeds: [embed] });
    },
  );
}

module.exports = { name: 'modcheck', init, scanJar, modrinthLookup, verdict };
