'use strict';
const { tx } = require('../i18n');
// Olay analizi: denetim günlüğünden zaman çizelgesi + "bunu muhtemelen kim yaptı" sıralaması (olasılıksal dille) + kanıt paketi.
const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, AttachmentBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { respond, truncate, code, toBig, CRIT_MASK } = require('../util');

const WEIGHTS = {
  ChannelDelete: 3, RoleDelete: 3, MemberBanAdd: 2, MemberKick: 2, WebhookCreate: 2, MemberPrune: 4, EmojiDelete: 1,
  BotAdd: 4, GuildUpdate: 2, RoleUpdate: 1, ChannelOverwriteUpdate: 0.5, ChannelCreate: 0.5, RoleCreate: 0.5,
  InviteCreate: 0.3, WebhookUpdate: 1, IntegrationCreate: 2, StickerDelete: 1, MemberRoleUpdate: 0.5, MemberUpdate: 0.2,
};
// Labels are built on every use so they follow the server language (tx reads it at call time).
const labels = () => ({
  ChannelDelete: tx('deleted a channel'), RoleDelete: tx('deleted a role'), MemberBanAdd: tx('banned a member'), MemberKick: tx('kicked a member'), WebhookCreate: tx('created a webhook'),
  MemberPrune: tx('pruned members'), EmojiDelete: tx('deleted an emoji'), BotAdd: tx('added a bot'), GuildUpdate: tx('changed server settings'), RoleUpdate: tx('edited a role'),
  ChannelOverwriteUpdate: tx('changed channel permissions'), ChannelCreate: tx('created a channel'), RoleCreate: tx('created a role'), InviteCreate: tx('created an invite'),
  WebhookUpdate: tx('edited a webhook'), MemberRoleUpdate: tx('changed a member\'s roles'),
});

// events: eventlog kayıtları. Dönen liste puana göre azalan sıradadır.
function rank(guild, events, { members = {}, isTrusted = () => false, riskOf = () => 0 } = {}) {
  const by = new Map();
  const total = { v: 0 };
  for (const e of events) {
    if (!e.actor || String(e.type).startsWith('WATCH_') || e.type === 'ALERT') continue;
    let w = WEIGHTS[e.type];
    if (w === undefined) continue;
    const s = by.get(e.actor) || { id: e.actor, score: 0, counts: {}, first: e.t, last: e.t, notes: new Set() };
    if (e.type === 'RoleUpdate' && e.permNew !== undefined) {
      const gained = toBig(e.permNew) & ~toBig(e.permOld) & CRIT_MASK;
      if (gained) { w += 3; s.notes.add(tx('raised the critical permissions of a role')); }
    }
    if (e.type === 'MemberRoleUpdate' && Array.isArray(e.add) && guild) {
      for (const rid of e.add) {
        const r = guild.roles && guild.roles.cache && guild.roles.cache.get(rid);
        if (r && (toBig(r.permissions) & CRIT_MASK)) { w += 3; s.notes.add(tx('gave a role with critical permissions ({name})', { name: r.name })); }
      }
    }
    s.score += w;
    s.counts[e.type] = (s.counts[e.type] || 0) + 1;
    s.first = Math.min(s.first, e.t);
    s.last = Math.max(s.last, e.t);
    by.set(e.actor, s);
  }
  for (const s of by.values()) {
    const m = members[s.id];
    if (m) {
      if (m.bot) s.notes.add(tx('a bot account'));
      if (m.createdAt && s.first - m.createdAt < 7 * 864e5) { s.score *= 1.5; s.notes.add(tx('account is under 7 days old')); }
      if (m.joinedAt && s.first - m.joinedAt < 48 * 3600e3) { s.score *= 1.5; s.notes.add(tx('joined the server less than 48 hours ago')); }
      if (m.n >= 30 && m.hours) {
        const tot = m.hours.reduce((a, b) => a + b, 0) || 1;
        if (m.hours[new Date(s.first).getUTCHours()] / tot < 0.02) { s.score *= 1.3; s.notes.add(tx('acted at an hour when they are normally inactive')); }
      }
    }
    if (isTrusted(s.id)) s.notes.add(tx('trusted account → may have been compromised'));
    const r = riskOf(s.id);
    if (r >= 40) { s.score += r / 20; s.notes.add(tx('risk score {r}', { r })); }
    total.v += s.score;
    s.notes = [...s.notes];
  }
  const list = [...by.values()].sort((a, b) => b.score - a.score);
  for (const s of list) s.share = total.v ? s.score / total.v : 0;
  return list;
}

function wording(s) {
  if (s.score < 3) return tx('no clear suspicion');
  if (s.share >= 0.6 && s.score >= 6) return tx('very likely responsible');
  if (s.share >= 0.3) return tx('possibly responsible');
  return tx('low probability / may have contributed');
}

function init(ctx) {
  const { env, store } = ctx;
  const briefAt = new Map();

  function build(guild, hours) {
    const since = Date.now() - hours * 3600e3;
    const events = ctx.events.read(guild.id, { since, limit: 8000 });
    const members = store.data.members[guild.id] || {};
    const suspects = rank(guild, events, {
      members, isTrusted: (id) => ctx.isTrusted(guild, id), riskOf: (id) => (ctx.risk ? ctx.risk.current(guild.id, id) : 0),
    });
    const counts = {};
    for (const e of events) if (e.type !== 'ALERT' && !String(e.type).startsWith('WATCH_')) counts[e.type] = (counts[e.type] || 0) + 1;
    const alerts = events.filter((e) => e.type === 'ALERT' && (e.level === 'high' || e.level === 'critical'));
    return { since, events, suspects, counts, alerts };
  }

  function suspectLines(list, n = 5) {
    return list.slice(0, n).map((s, idx) => {
      const acts = Object.entries(s.counts).map(([t, c]) => `${c}× ${labels()[t] || t}`).join(', ');
      return `**${idx + 1}.** <@${s.id}> (${code(s.id)}) — ${tx('{wording} ({percent}% share)', { wording: wording(s), percent: Math.round(s.share * 100) })}\n${acts}${s.notes.length ? `\n_${s.notes.join('; ')}_` : ''}`;
    }).join('\n\n');
  }

  function toMarkdown(guild, hours, r) {
    const L = [tx('# Incident report — {name}', { name: guild.name }), '', tx('Period: last {hours} hours • Created: {toISOString}', { hours, toISOString: new Date().toISOString() }), '',
      tx('> This analysis is a heuristic based on the audit log. It is not a verdict; a human makes the final decision.'), '', tx('## Event counts')];
    for (const [t, c] of Object.entries(r.counts)) L.push(`- ${labels()[t] || t}: ${c}`);
    L.push('', tx('## Suspect ranking'));
    r.suspects.slice(0, 10).forEach((s, i) => {
      L.push(`${i + 1}. ${s.id} — ${wording(s)} (%${Math.round(s.share * 100)}) — puan ${s.score.toFixed(1)}`);
      L.push(`   - ${Object.entries(s.counts).map(([t, c]) => `${c}× ${labels()[t] || t}`).join(', ')}`);
      if (s.notes.length) L.push(tx('   - notes: {join}', { join: s.notes.join('; ') }));
    });
    L.push('', tx('## Timeline'));
    for (const e of r.events.filter((x) => !String(x.type).startsWith('WATCH_')).slice(-300)) {
      L.push(`- ${new Date(e.t).toISOString()} ${e.type}${e.actor ? tx(' actor={actor}', { actor: e.actor }) : ''}${e.target ? ` hedef=${e.target}` : ''}${e.name ? ` ${String(e.name).replace(/\n/g, ' ')}` : ''}`);
    }
    return L.join('\n');
  }

  // İsteğe bağlı: olay özetini Anthropic API ile Türkçe doğal dile çevirir. Yalnızca olay türleri/kimlikler gönderilir; mesaj içeriği asla.
  async function llmSummary(guild, hours, r) {
    if (!env.anthropicKey) return null;
    const lines = r.events.filter((x) => !String(x.type).startsWith('WATCH_')).slice(-120)
      .map((e) => tx('{slice} {type} actor={v} target={v2} {v3}', { slice: new Date(e.t).toISOString().slice(11, 19), type: e.type, v: e.actor || '-', v2: e.target || '-', v3: e.name || '' })).join('\n');
    const language = ctx.localeOf(guild.id) === 'tr' ? 'Turkish' : 'English';
    const prompt = `Below is the last ${hours} hours of a Discord server's audit log. In ${language}, briefly (at most 8 sentences) and based only on the data, summarize what happened. `
      + 'Do not state who did it as if it were certain; use the language of probability. Do not invent anything that is not in the data.\n\n'
      + `Suspect ranking (heuristic): ${r.suspects.slice(0, 3).map((s) => `${s.id} score=${s.score.toFixed(1)}`).join(', ') || 'none'}\n\nEvents:\n${lines}`;
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': env.anthropicKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: env.anthropicModel, max_tokens: 600, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) return null;
      const j = await res.json();
      return (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim() || null;
    } catch { return null; }
  }

  ctx.incident = {
    rank, build,
    // Kötü bir olaydan hemen sonra uyarı kanalına kısa "kim yapmış olabilir" özeti bırakır.
    async postBrief(guild, hours = 1) {
      try {
        const last = briefAt.get(guild.id) || 0;
        if (Date.now() - last < 120e3) return; // aynı olay için iki kez özet gönderme
        briefAt.set(guild.id, Date.now());
        const r = build(guild, hours);
        if (!r.suspects.length || r.suspects[0].score < 3) return;
        const embed = new EmbedBuilder().setColor(0xe74c3c).setTitle(tx('🔎 Automatic incident summary (preliminary analysis)'))
          .setDescription(tx('Likely culprits based on the audit records of the last {hours} hours:\n\n{truncate}', { hours, truncate: truncate(suspectLines(r.suspects, 3), 3500) }))
          .setFooter({ text: tx('This is a heuristic estimate, not a verdict. Details: /incident report') }).setTimestamp();
        await ctx.logEmbed(guild, embed, 'alert');
      } catch { /* analiz başarısız olsa da koruma akışı etkilenmesin */ }
    },
  };

  ctx.router.add(
    new SlashCommandBuilder()
      .setName('incident')
      .setDescription('Incident analysis: what happened, who might have done it?')
      .setDefaultMemberPermissions(PermissionFlagsBits.ViewAuditLog)
      .setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('report').setDescription('Timeline, likely suspects and an evidence file')
        .addIntegerOption((o) => o.setName('hours').setDescription('How many hours back? (default 24)').setMinValue(1).setMaxValue(168))
        .addBooleanOption((o) => o.setName('summary').setDescription('Add a natural-language AI summary (requires ANTHROPIC_API_KEY)')))
      .addSubcommand((s) => s.setName('user').setDescription('Show a person\'s recent events')
        .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
        .addIntegerOption((o) => o.setName('hours').setDescription('How many hours back? (default 72)').setMinValue(1).setMaxValue(720))),
    async (i) => {
      if (!ctx.isTrusted(i.guild, i.user.id) && !i.memberPermissions.has(PermissionFlagsBits.ViewAuditLog)) return respond(i, tx('🔒 This command is for staff only.'));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const guild = i.guild;
      if (i.options.getSubcommand() === 'user') {
        const u = i.options.getUser('user', true);
        const hours = i.options.getInteger('hours') || 72;
        const ev = ctx.events.read(guild.id, { since: Date.now() - hours * 3600e3, limit: 8000 }).filter((e) => e.actor === u.id || e.target === u.id);
        if (!ev.length) return respond(i, tx('ℹ️ No records about this person in this period.'));
        const lines = ev.slice(-25).map((e) => `<t:${Math.floor(e.t / 1000)}:t> ${e.actor === u.id ? '→' : '←'} ${String(e.type).replace('WATCH_', '👁 ')} ${truncate(e.name || '', 60)}`);
        return respond(i, tx('**<@{uId}> — last {hours} hours ({length} records)**\n{truncate}', { uId: u.id, hours, length: ev.length, truncate: truncate(lines.join('\n'), 1800) }));
      }
      const hours = i.options.getInteger('hours') || 24;
      const r = build(guild, hours);
      const embed = new EmbedBuilder().setColor(r.suspects[0] && r.suspects[0].score >= 6 ? 0xe74c3c : 0x3498db)
        .setTitle(tx('🔎 Incident report — last {hours} hours', { hours })).setTimestamp()
        .setFooter({ text: tx('This is a heuristic analysis, not a verdict. Evaluate it with human judgment.') });
      const countLine = Object.entries(r.counts).map(([t, c]) => `${labels()[t] || t}: **${c}**`).join(' • ');
      embed.setDescription(countLine || tx('No destructive/administrative actions recorded in this period.'));
      if (r.suspects.length) embed.addFields({ name: tx('Likely suspects'), value: truncate(suspectLines(r.suspects), 1000) });
      if (r.alerts.length) embed.addFields({ name: tx('Rising alerts'), value: truncate(r.alerts.slice(-6).map((a) => `<t:${Math.floor(a.t / 1000)}:t> ${truncate(a.name || '', 80)}`).join('\n'), 1000) });
      if (i.options.getBoolean('summary')) {
        const text = await llmSummary(guild, hours, r);
        embed.addFields({ name: tx('🤖 Natural-language summary'), value: truncate(text || (env.anthropicKey ? tx('Could not get a summary.') : tx('ANTHROPIC_API_KEY is not set.')), 1000) });
      }
      const files = [
        new AttachmentBuilder(Buffer.from(toMarkdown(guild, hours, r), 'utf8'), { name: `incident-report-${guild.id}.md` }),
        new AttachmentBuilder(Buffer.from(JSON.stringify({ guild: guild.id, hours, suspects: r.suspects, counts: r.counts, events: r.events.slice(-3000) }, null, 1), 'utf8'), { name: `incident-evidence-${guild.id}.json` }),
      ];
      return respond(i, { embeds: [embed], files });
    },
  );
}

module.exports = { name: 'incident', init, rank, wording, get TR() { return labels(); } };
