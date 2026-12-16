'use strict';
const { tx } = require('../i18n');
// Owner alerts: the serious security alerts (attacks, dangerous bots, raids, scams, backup trouble) that used to reach only the bot
// owner by direct message can now also reach the SERVER OWNER, but only if the owner agrees.
//   * One request message per server (sent to the current server owner): "Yes, send me alerts" / "Customize first" / "No thanks".
//   * The owner picks how much detail (mini / medium / full) and which topics to hear about; every alert DM has buttons to open
//     these settings or to mute its topic. The same panel is reachable from /help → Guard Setup → Owner alerts.
//   * Nothing is sent without a "yes", only about the owner's own server, never message content. If the owner changes, the new owner is asked again.
//   * Guards against floods: the same alert is not repeated within hours (remembered across restarts, so a redeploy does not repeat it),
//     and there is an hourly cap per server.
// Alerts get here through ctx.notice.deliver(), called by alerts.js for every ctx.alert({ ..., topic }).
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ContainerBuilder, TextDisplayBuilder, SectionBuilder, SeparatorBuilder,
  SeparatorSpacingSize, MediaGalleryBuilder, MediaGalleryItemBuilder, AttachmentBuilder, EmbedBuilder, MessageFlags, Events,
} = require('discord.js');
const { respond, truncate, resolveMentions } = require('../util');
const { COLORS, ICONS } = require('../alerts');

/* ------------------------------------------------------------------ definitions */
const RANK = { info: 0, ok: 0, warn: 1, high: 2, critical: 3 };
/** `min` = the lowest alert level of that topic that is worth a message to the owner. */
const TOPICS = [
  { id: 'attacks', emoji: '🚨', min: 'high', label: () => tx('Attacks & panic'), desc: () => tx('Mass deletions, bans or kicks, panic mode, the trap channel and vanity URL or ownership changes.') },
  { id: 'bots', emoji: '🤖', min: 'high', label: () => tx('Bots & permissions'), desc: () => tx('Unauthorized bots, dangerous permissions and bots I cannot stop.') },
  { id: 'raids', emoji: '👥', min: 'high', label: () => tx('Raids & risky accounts'), desc: () => tx('Join floods, impersonators, blocklisted and watched accounts.') },
  { id: 'scams', emoji: '🪤', min: 'high', label: () => tx('Scams & files'), desc: () => tx('Scam links and dangerous files the guard caught.') },
  { id: 'health', emoji: '🩺', min: 'warn', label: () => tx('Backups & health'), desc: () => tx('A skipped backup or a protection that is not working.') },
];
const TOPIC = Object.fromEntries(TOPICS.map((t) => [t.id, t]));
const LEVELS = [
  { id: 'mini', label: () => tx('Mini'), desc: () => tx('Mini: the title and one short line.') },
  { id: 'normal', label: () => tx('Medium'), desc: () => tx('Medium: a short summary with the key facts.') },
  { id: 'full', label: () => tx('Full'), desc: () => tx('Full: everything, the same text the bot owner gets.') },
];
const LEVEL = Object.fromEntries(LEVELS.map((l) => [l.id, l]));
const HOUR = 3600e3;
const CAP = { normal: 8, critical: 20 }; // messages per server per hour
const GAP = { normal: 6 * HOUR, critical: 10 * 60e3 }; // the same alert is not repeated within this time
const SENT_KEEP = 40;
const ASK_DELAY = 3 * 60e3; // after start
const ASK_JOIN_DELAY = 60e3; // after the bot joins a server
const ID = /^\d{15,25}$/;

const defaultTopics = () => Object.fromEntries(TOPICS.map((t) => [t.id, true]));

/* ------------------------------------------------------------------ pure helpers */
const lines = (text) => String(text || '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
function firstSentence(text, max) {
  const flat = lines(text).join(' ').replace(/\s+/g, ' ').trim();
  const m = /^.*?[.!?](?=\s|$)/.exec(flat);
  return truncate(m ? m[0] : flat, max);
}

/** The embed (and mute button topic) one alert turns into for a detail level. */
function shape(level, a, guild, { test = false } = {}) {
  const lv = LEVEL[level] ? level : 'normal';
  const sev = COLORS[a.level] !== undefined ? a.level : 'warn';
  const desc = resolveMentions(a.description, guild);
  let body;
  if (lv === 'mini') body = firstSentence(desc, 160);
  else if (lv === 'normal') body = truncate(lines(desc).slice(0, 4).join('\n'), 700);
  else body = truncate(desc, 3800);
  const embed = new EmbedBuilder()
    .setColor(COLORS[sev])
    .setTitle(truncate(`${test ? '🧪 ' : ''}${ICONS[sev] || ''} ${a.title}`, 250))
    .setDescription(body || '​')
    .setFooter({ text: `Gigglo Security 🛡️ · ${LEVEL[lv].label()}${test ? ` · ${tx('Test message')}` : ''}` })
    .setTimestamp();
  if (guild && guild.name) {
    const icon = typeof guild.iconURL === 'function' ? guild.iconURL() : null;
    embed.setAuthor({ name: truncate(guild.name, 200), ...(icon ? { iconURL: icon } : {}) });
  }
  if (lv === 'full') for (const f of (a.fields || []).slice(0, 10)) embed.addFields({ name: truncate(String(f.name || '​'), 250), value: truncate(resolveMentions(String(f.value ?? '-') || '-', guild), 1000), inline: !!f.inline });
  return embed;
}

/* ------------------------------------------------------------------ UI builders */
const td = (s) => new TextDisplayBuilder().setContent(truncate(String(s), 1800));
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const btn = (id, label, style = ButtonStyle.Secondary, o = {}) => {
  const b = new ButtonBuilder().setCustomId(id).setStyle(style);
  if (label) b.setLabel(label);
  if (o.emoji) b.setEmoji(o.emoji);
  if (o.disabled) b.setDisabled(true);
  return b;
};
const row = (...c) => new ActionRowBuilder().addComponents(...c);

function init(ctx) {
  const { client, log } = ctx;
  const hourly = new Map(); // guildId -> [timestamps]
  const askEnabled = process.env.OWNER_NOTICE_ASK !== '0'; // OWNER_NOTICE_ASK=0 stops the one-time request messages

  const nc = (guild) => ctx.gcfg(guild.id).notice;
  const allowed = (guild, uid) => !!guild && (guild.ownerId === uid || ctx.canAdmin(guild, uid));
  const stateOf = (n) => (n.state === 'on' ? 'on' : n.state === 'pending' ? 'wait' : 'off');

  /* ---------------------------------------------------------------- banner */
  async function banner(guild, n) {
    const f = globalThis.__noticeCard;
    if (typeof f !== 'function') return null;
    let timer;
    try {
      const state = stateOf(n);
      const sub = state === 'on' ? tx('Delivered to you by direct message') : state === 'wait' ? tx('Waiting for your answer') : tx('Switched off, nothing will be sent');
      const data = {
        kicker: tx('OWNER ALERTS'), headline: tx('Security alerts, your way'), sub, guildName: guild.name,
        status: { state, label: state === 'on' ? tx('ON') : state === 'wait' ? tx('WAITING') : tx('OFF') },
        levelsLabel: tx('DETAIL'), levels: LEVELS.map((l) => ({ label: l.label(), active: l.id === n.level })),
        topicsLabel: tx('ALERTS FOR'), topics: TOPICS.map((t) => ({ label: t.label(), on: !!n.topics[t.id] })),
      };
      const buf = await Promise.race([f(data), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), 6000); if (timer.unref) timer.unref(); })]);
      return Buffer.isBuffer(buf) ? buf : null;
    } catch (e) {
      log.warn('notice card failed:', e && e.message);
      return null;
    } finally { clearTimeout(timer); }
  }

  /* ---------------------------------------------------------------- the panel and the request */
  /** mode 'ask' = the first request (yes / customize / no); 'panel' = settings. back = id of a "Back" button (when opened from Guard Setup). */
  async function render(guild, { mode = 'panel', note = null, back = null } = {}) {
    const n = nc(guild);
    const g = guild.id;
    const png = await banner(guild, n);
    const c = new ContainerBuilder();
    if (png) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://notice.png')));
    else c.addTextDisplayComponents(td(`## 🔔 ${tx('Owner alerts')}`));

    if (mode === 'ask') {
      c.addTextDisplayComponents(td(tx('**{server}** is protected by Gigglo. Want me to message you when something serious happens, like an attack attempt, a dangerous bot or a raid?', { server: guild.name })));
      c.addTextDisplayComponents(td(`-# ${tx('Only about this server, only serious events, never message content. You choose how much detail and which topics, and you can stop at any time.')}`));
    } else {
      const status = n.state === 'on' ? tx('✅ **On.** Serious alerts for this server are sent to you by direct message.')
        : n.blocked ? tx('🚫 **Blocked.** I could not send you a direct message. Allow direct messages from this server, then turn alerts on here.')
        : n.state === 'pending' ? tx('⏳ **Waiting for your answer.** Nothing is sent until you turn it on.')
        : tx('🔕 **Off.** Nothing is sent. You can turn it on at any time.');
      c.addTextDisplayComponents(td(status));
      if (ctx.isBotOwner(guild.ownerId)) c.addTextDisplayComponents(td(`-# ${tx('ℹ️ You are also the bot owner, so you already receive every high and critical alert by direct message.')}`));
    }
    if (note) c.addTextDisplayComponents(td(`> ${note}`));
    c.addSeparatorComponents(sep());

    c.addTextDisplayComponents(td(`**${tx('Detail level')}**\n-# ${LEVEL[n.level].desc()}`));
    c.addActionRowComponents(row(...LEVELS.map((l) => btn(`nt:lvl:${g}:${l.id}`, l.label(), l.id === n.level ? ButtonStyle.Success : ButtonStyle.Secondary))));
    c.addSeparatorComponents(sep());

    c.addTextDisplayComponents(td(`**${tx('What to be alerted about')}**\n${TOPICS.map((t) => `${n.topics[t.id] ? '✅' : '⬜'} ${t.emoji} **${t.label()}**\n-# ${t.desc()}`).join('\n')}`));
    c.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(`nt:top:${g}`).setPlaceholder(tx('Choose alert topics')).setMinValues(0).setMaxValues(TOPICS.length)
      .addOptions(TOPICS.map((t) => ({ label: t.label(), value: t.id, description: truncate(t.desc(), 100), emoji: t.emoji, default: !!n.topics[t.id] })))));
    c.addSeparatorComponents(sep());

    const actions = [];
    if (mode === 'ask') {
      actions.push(btn(`nt:yes:${g}`, tx('Yes, send me alerts'), ButtonStyle.Success, { emoji: '🔔' }));
      actions.push(btn(`nt:no:${g}`, tx('No thanks'), ButtonStyle.Secondary, { emoji: '🔕' }));
    } else {
      actions.push(n.state === 'on' ? btn(`nt:tog:${g}`, tx('Turn off'), ButtonStyle.Secondary, { emoji: '🔕' }) : btn(`nt:tog:${g}`, tx('Turn on'), ButtonStyle.Success, { emoji: '🔔' }));
      actions.push(btn(`nt:test:${g}`, tx('Send test alert'), ButtonStyle.Primary, { emoji: '📨' }));
      if (back) actions.push(btn(back, tx('Back'), ButtonStyle.Secondary, { emoji: '↩️' }));
    }
    c.addActionRowComponents(row(...actions));
    return {
      components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] },
      files: png ? [new AttachmentBuilder(png, { name: 'notice.png' })] : [], attachments: [],
    };
  }

  function askPayload(guild) { return render(guild, { mode: 'ask' }); }

  /* ---------------------------------------------------------------- asking */
  /** Sends the one-time request to the current server owner. Returns what happened. */
  async function ask(guild, { force = false } = {}) {
    if (!guild) return 'skip';
    const n = nc(guild);
    if (n.to && n.to !== guild.ownerId && n.state !== 'unasked') { n.state = 'unasked'; n.to = null; n.blocked = false; n.fails = 0; ctx.save(); } // the server changed hands
    if (n.state !== 'unasked' && !force) return 'skip';
    const owner = await guild.fetchOwner().catch(() => null);
    if (!owner || !owner.user || owner.user.bot) return 'skip';
    n.to = owner.id;
    if (ctx.isBotOwner(owner.id)) { n.state = 'off'; ctx.save(); return 'botowner'; } // already receives every high / critical alert
    n.state = 'pending'; n.blocked = false; // so the banner shows "waiting"
    const ok = await ctx.dm(owner.id, await askPayload(guild));
    n.askedAt = Date.now();
    if (!ok) { n.state = 'off'; n.blocked = true; }
    ctx.save();
    return ok ? 'asked' : 'blocked';
  }

  async function askAll() {
    if (!askEnabled) return;
    for (const g of [...client.guilds.cache.values()]) {
      try { await ctx.runIn(g.id, () => ask(g)); } catch (e) { log.warn('owner alert request failed:', e && e.message); }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (askEnabled) {
    const t = setTimeout(() => { askAll().catch(() => {}); }, ASK_DELAY);
    if (t.unref) t.unref();
    client.on(Events.GuildCreate, (g) => { const t2 = setTimeout(() => { ctx.runIn(g.id, () => ask(g)).catch(() => {}); }, ASK_JOIN_DELAY); if (t2.unref) t2.unref(); });
  }

  /* ---------------------------------------------------------------- delivery */
  /** Called by alerts.js for every alert. Returns true when a direct message was sent to the server owner. */
  async function deliver(a) {
    const guild = a && a.guild;
    const T = a && TOPIC[a.topic];
    if (!guild || !T) return false;
    const lvl = RANK[a.level];
    if (lvl === undefined || lvl < RANK[T.min]) return false;
    const n = nc(guild);
    if (n.state !== 'on' || !n.topics[T.id]) return false;
    if (n.to !== guild.ownerId) { n.state = 'unasked'; n.to = null; ctx.save(); return false; } // new owner: ask again, never send to the old one
    if (ctx.isBotOwner(n.to)) return false; // the bot owner already gets these
    const now = Date.now();
    const crit = a.level === 'critical';
    const dk = `${T.id}:${a.key || a.title}`;
    if (now - (n.sent[dk] || 0) < (crit ? GAP.critical : GAP.normal)) return false;
    const stamps = (hourly.get(guild.id) || []).filter((x) => now - x < HOUR);
    if (stamps.length >= (crit ? CAP.critical : CAP.normal)) { hourly.set(guild.id, stamps); return false; }
    stamps.push(now); hourly.set(guild.id, stamps);
    n.sent[dk] = now;
    const keys = Object.keys(n.sent);
    if (keys.length > SENT_KEEP) for (const k of keys.sort((x, y) => n.sent[x] - n.sent[y]).slice(0, keys.length - SENT_KEEP)) delete n.sent[k];
    const embed = shape(n.level, a, guild);
    const g = guild.id;
    const ok = await ctx.dm(n.to, {
      embeds: [embed],
      components: [row(btn(`nt:open:${g}`, tx('Alert settings'), ButtonStyle.Secondary, { emoji: '⚙️' }), btn(`nt:mute:${g}:${T.id}`, tx('Mute: {topic}', { topic: T.label() }), ButtonStyle.Secondary, { emoji: '🔕' }))],
    });
    if (ok) n.fails = 0;
    else {
      n.fails = (n.fails || 0) + 1;
      if (n.fails >= 3) { n.state = 'off'; n.blocked = true; }
    }
    ctx.save();
    return !!ok;
  }

  function sample(guild) {
    return {
      guild, level: 'high', title: tx('Bots I cannot stop'),
      description: tx('These bots have dangerous permissions, but their top role is the same as or higher than mine. If one of them is hacked or its token leaks, I cannot kick it or take its roles away.\n• **ExampleBot** — its top role "Bots" is above mine\nFix: Server Settings → Roles → drag my role above these bots\' roles.'),
      fields: [{ name: tx('Example'), value: tx('This is only a test message, nothing is wrong.') }],
    };
  }

  /* ---------------------------------------------------------------- buttons */
  async function handle(i) {
    const [, act, gid, arg] = String(i.customId).split(':');
    const guild = ID.test(gid || '') ? client.guilds.cache.get(gid) : null;
    if (!guild) return respond(i, tx('❌ I can no longer reach that server.'));
    if (!allowed(guild, i.user.id)) return respond(i, tx('🔒 Only the server owner can manage these alerts.'));
    const n = nc(guild);
    const back = arg === 'gs' ? `gs:go:${i.user.id}:home` : null;
    const view = (o = {}) => render(guild, { back, ...o });

    if (act === 'mute') {
      const T = TOPIC[arg];
      if (!T) return respond(i, tx('❌ Unknown topic.'));
      n.topics[T.id] = false; ctx.save();
      return respond(i, tx('🔕 Muted **{topic}**. You can turn it back on in the alert settings.', { topic: T.label() }));
    }
    await i.deferUpdate();
    let note = null, mode = 'panel';
    if (act === 'yes') {
      n.state = 'on'; n.to = guild.ownerId; n.blocked = false; n.fails = 0; n.answeredAt = Date.now(); ctx.save();
      note = tx('✅ Alerts are on. I will message you when something serious happens.');
    } else if (act === 'no') {
      n.state = 'off'; n.to = guild.ownerId; n.answeredAt = Date.now(); ctx.save();
      note = tx('🔕 Alerts are off. I will not message you. You can turn them on at any time from /help → Guard Setup → Owner alerts.');
    } else if (act === 'tog') {
      if (n.state === 'on') { n.state = 'off'; note = tx('🔕 Alerts are off. I will not message you.'); } else { n.state = 'on'; n.to = guild.ownerId; n.blocked = false; n.fails = 0; note = tx('✅ Alerts are on. I will message you when something serious happens.'); }
      n.answeredAt = Date.now(); ctx.save();
    } else if (act === 'lvl') {
      if (LEVEL[arg]) { n.level = arg; ctx.save(); note = tx('✅ Detail level: **{level}**.', { level: LEVEL[arg].label() }); }
    } else if (act === 'top') {
      const picked = new Set(i.values || []);
      for (const t of TOPICS) n.topics[t.id] = picked.has(t.id);
      ctx.save(); note = tx('✅ Topics updated.');
    } else if (act === 'test') {
      const ok = await ctx.dm(i.user.id, { embeds: [shape(n.level, sample(guild), guild, { test: true })], components: [] });
      note = ok ? tx('📨 Test alert sent. Check your direct messages.') : tx('❌ I could not send the test. Check that you allow direct messages from this server.');
    } else if (act === 'open') {
      if (n.state === 'pending') mode = 'ask'; // came from the request message: keep the yes / no buttons
    }
    if (n.state === 'pending' && act !== 'yes' && act !== 'no') mode = 'ask';
    return i.editReply(await view({ mode, note }));
  }
  ctx.router.button('nt:', (i) => handle(i), { dm: true });
  ctx.router.select('nt:', (i) => handle(i), { dm: true });

  ctx.notice = { deliver, ask, askAll, shape, render, sample, config: nc };
}

module.exports = { name: 'ownernotice', init, TOPICS, LEVELS, RANK, GAP, CAP, defaultTopics, resolveMentions, shape, firstSentence };
