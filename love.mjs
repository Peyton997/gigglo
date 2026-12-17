// /love — the Love Meter. Unlike /ship (a dice roll) every number here comes from what two members really did together.
//   * voice time together   → Voice Arena's per-day "who was in the channel with you" counters (voice_daily.psec)
//   * replies and @mentions → counted here, in both directions (only a number is stored, never the message)
//   * reactions             → reactions one member put on the other's messages (only counted when Discord sends the author)
//   * warm commands         → /hug, /pat, /kiss between the two of them (hooked in through globalThis.__lovePing)
//   * active days           → on how many of the last 30 days they did any of the above together
// The score is a plain formula (see computeScore) over the last 30 days. With no data at all the bot says so instead of
// inventing a number. Counters are buffered in memory and written once a minute, rows older than 90 days are deleted.
// Installed by app.ts through globalThis.__loadLove (see install()).
import { SlashCommandBuilder } from 'discord.js';
import { card } from './v2.mjs';

export const WINDOW_DAYS = 30;
export const KEEP_DAYS = 90;
export const WEIGHTS = { voice: 35, talk: 25, react: 10, warm: 15, days: 15 };
/** Minimum gap (ms) between two counted events of the same kind from one member to another, so spam cannot farm the score. */
export const GAPS = { talk: 15_000, react: 8_000, warm: 30_000 };
export const KINDS = Object.keys(GAPS);
export const MAX_TARGETS = 3; // people counted from one message
const MIN_VOICE_SEC = 60; // less than a minute together is noise
const ID = /^\d{5,25}$/;

const sat = (x, k) => 1 - Math.exp(-Math.max(0, Number(x) || 0) / k);
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
export const fromDay = (ms, days = WINDOW_DAYS) => dayKey(ms - (days - 1) * 86400_000);
/** A pair is always stored with the smaller id first. */
export const pairOf = (x, y) => (String(x) < String(y) ? [String(x), String(y)] : [String(y), String(x)]);

/* ------------------------------------------------------------------ the score (pure) */
/**
 * s = { voiceSec, talkAB, talkBA, reactAB, reactBA, warmAB, warmBA, activeDays }
 * Every part saturates (the first hours together count more than the hundredth) and the five parts add up to 100.
 * Conversation is weighed by how balanced it is: if only one side ever talks, that part is cut in half.
 */
export function computeScore(s = {}) {
  const n = (v) => Math.max(0, Number(v) || 0);
  const talk = n(s.talkAB) + n(s.talkBA), react = n(s.reactAB) + n(s.reactBA), warm = n(s.warmAB) + n(s.warmBA);
  const voiceSec = n(s.voiceSec), activeDays = Math.min(WINDOW_DAYS, n(s.activeDays));
  const hasData = voiceSec >= MIN_VOICE_SEC || talk + react + warm > 0;
  const hi = Math.max(n(s.talkAB), n(s.talkBA)), lo = Math.min(n(s.talkAB), n(s.talkBA));
  const balance = hi ? lo / hi : 0;
  const parts = {
    voice: WEIGHTS.voice * sat(voiceSec / 3600, 8),
    talk: WEIGHTS.talk * sat(talk, 40) * (0.5 + 0.5 * balance),
    react: WEIGHTS.react * sat(react, 25),
    warm: WEIGHTS.warm * sat(warm, 6),
    days: WEIGHTS.days * Math.min(1, activeDays / 12),
  };
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  return { hasData, score: hasData ? Math.max(0, Math.min(100, Math.round(total))) : null, parts };
}

/** The part with the most room to grow (relative to its weight), used for the tip. */
export function weakest(parts) {
  let best = null, gap = -1;
  for (const k of Object.keys(WEIGHTS)) { const g = 1 - parts[k] / WEIGHTS[k]; if (g > gap) { gap = g; best = k; } }
  return best;
}

export const TIERS = [[90, 'soul'], [75, 'inseparable'], [55, 'close'], [35, 'friends'], [15, 'acquaint'], [0, 'strangers']];
export const tierOf = (score) => (TIERS.find(([min]) => score >= min) || TIERS[TIERS.length - 1])[1];
export const bar = (score, width = 10) => { const f = Math.round((score / 100) * width); return '█'.repeat(f) + '░'.repeat(width - f); };

/* ------------------------------------------------------------------ texts */
export const TEXTS = {
  en: {
    title: '💞 Love Meter', guild_only: 'This command only works in a server.', self: 'You cannot measure your bond with yourself. Pick someone else!',
    bad_target: 'Pick a real member, not a bot.',
    tier_soul: 'Soulmates', tier_inseparable: 'Inseparable duo', tier_close: 'Close friends', tier_friends: 'Friends', tier_acquaint: 'Getting to know each other', tier_strangers: 'Strangers (so far)',
    basis: '📊 Based on the last {days} days',
    l_voice: '🎙️ Voice together: **{time}**', l_talk: '💬 Replies & mentions: **{n}** ({a} you → them · {b} them → you)',
    l_react: '✨ Reactions on each other\'s messages: **{n}**', l_warm: '🫶 Hugs, pats & kisses: **{n}**', l_days: '📅 Days active together: **{n}/{days}**',
    tip: '💡 Tip', tip_voice: 'Spend time in the same voice channel.', tip_talk: 'Reply to each other and mention each other, both ways.',
    tip_react: 'React to each other\'s messages.', tip_warm: 'Use /hug, /pat or /kiss on each other.', tip_days: 'Be active together on more different days.',
    nodata_title: 'Not enough data yet',
    nodata: 'There is no shared activity between {a} and {b} in the last {days} days, so there is no honest number to show.\nTalk, react, hang out in a voice channel or use /hug and try again.',
    nodata_note: 'Voice time comes from Voice Arena (it must be on in this server); replies, mentions and reactions are counted from the moment this feature is on.',
    footer: 'Real data, no dice • last {days} days • only counts are stored, never message content', h: 'h', m: 'min',
  },
  tr: {
    title: '💞 Sevgi Ölçer', guild_only: 'Bu komut sadece sunucuda çalışır.', self: 'Kendinle bağını ölçemezsin. Başka birini seç!',
    bad_target: 'Bir bot değil, gerçek bir üye seç.',
    tier_soul: 'Ruh eşleri', tier_inseparable: 'Ayrılmaz ikili', tier_close: 'Yakın dostlar', tier_friends: 'Arkadaşlar', tier_acquaint: 'Tanışıyorlar', tier_strangers: 'Henüz yabancılar',
    basis: '📊 Son {days} güne göre',
    l_voice: '🎙️ Birlikte ses: **{time}**', l_talk: '💬 Yanıt ve etiket: **{n}** (sen → o {a} · o → sen {b})',
    l_react: '✨ Birbirinin mesajına tepki: **{n}**', l_warm: '🫶 Sarılma, okşama ve öpücük: **{n}**', l_days: '📅 Birlikte aktif gün: **{n}/{days}**',
    tip: '💡 İpucu', tip_voice: 'Aynı ses kanalında birlikte vakit geçirin.', tip_talk: 'Birbirinize yanıt verin, etiketleyin; iki taraflı olsun.',
    tip_react: 'Birbirinizin mesajlarına tepki verin.', tip_warm: 'Birbirinize /hug, /pat veya /kiss kullanın.', tip_days: 'Daha çok farklı günde birlikte aktif olun.',
    nodata_title: 'Henüz yeterli veri yok',
    nodata: '{a} ile {b} arasında son {days} günde ortak etkileşim yok, bu yüzden göstereceğim dürüst bir sayı yok.\nSohbet edin, tepki verin, sesli kanalda takılın ya da /hug kullanın, sonra tekrar deneyin.',
    nodata_note: 'Ses süresi Voice Arena\'dan gelir (bu sunucuda açık olmalı); yanıt, etiket ve tepkiler bu özellik açıldığı andan itibaren sayılır.',
    footer: 'Gerçek veri, zar yok • son {days} gün • sadece sayılar tutulur, mesaj içeriği asla', h: 'sa', m: 'dk',
  },
};
const fill = (s, v) => (v ? String(s).replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? `{${k}}`)) : String(s));
export const t = (lang, key, vars) => fill((TEXTS[lang] || TEXTS.en)[key] ?? TEXTS.en[key] ?? key, vars);
export function fmtTime(lang, sec) {
  const m = Math.floor(Math.max(0, sec) / 60), h = Math.floor(m / 60);
  return h ? `${h} ${t(lang, 'h')} ${m % 60} ${t(lang, 'm')}` : `${m} ${t(lang, 'm')}`;
}

/** Everything the card shows, as plain data (tested without Discord). */
export function summarize(rows, voice, { callerIsA }) {
  const tot = { talkAB: 0, talkBA: 0, reactAB: 0, reactBA: 0, warmAB: 0, warmBA: 0 };
  const days = new Set();
  for (const r of rows) {
    let any = 0;
    for (const k of ['talk', 'react', 'warm']) for (const d of ['ab', 'ba']) { const v = Number(r[`${k}_${d}`]) || 0; tot[`${k}${d.toUpperCase()}`] += v; any += v; }
    if (any > 0) days.add(r.day);
  }
  // Both members' voice counters describe the same time together; the larger one is used in case one was capped or missed a day.
  const sum = (list) => list.reduce((a, r) => a + (Number(r.s) || 0), 0);
  const vA = sum(voice.a || []), vB = sum(voice.b || []);
  const src = vA >= vB ? voice.a || [] : voice.b || [];
  for (const r of src) if ((Number(r.s) || 0) >= MIN_VOICE_SEC) days.add(r.day);
  const me = callerIsA ? 'AB' : 'BA', them = callerIsA ? 'BA' : 'AB';
  const view = {
    voiceSec: Math.max(vA, vB), activeDays: days.size,
    talkMe: tot[`talk${me}`], talkThem: tot[`talk${them}`], reactMe: tot[`react${me}`], reactThem: tot[`react${them}`], warmMe: tot[`warm${me}`], warmThem: tot[`warm${them}`],
  };
  const calc = computeScore({
    voiceSec: view.voiceSec, activeDays: view.activeDays,
    talkAB: view.talkMe, talkBA: view.talkThem, reactAB: view.reactMe, reactBA: view.reactThem, warmAB: view.warmMe, warmBA: view.warmThem,
  });
  return { ...view, ...calc };
}

const loveEmoji = () => { const e = globalThis.__pack?.pick('love'); return e ? `${e}\n` : ''; };

/** The message for /love: one V2 card. */
export function renderCard(lang, { me, them, stats }) {
  const footer = t(lang, 'footer', { days: WINDOW_DAYS });
  if (!stats.hasData) {
    return card({
      title: t(lang, 'title'), accent: 0xff4d8d, footer,
      text: `${t(lang, 'nodata', { a: `<@${me}>`, b: `<@${them}>`, days: WINDOW_DAYS })}\n\n-# ${t(lang, 'nodata_note')}`,
    });
  }
  const tier = tierOf(stats.score);
  const talk = stats.talkMe + stats.talkThem, react = stats.reactMe + stats.reactThem, warm = stats.warmMe + stats.warmThem;
  const lines = [
    t(lang, 'l_voice', { time: fmtTime(lang, stats.voiceSec) }),
    t(lang, 'l_talk', { n: talk, a: stats.talkMe, b: stats.talkThem }),
    t(lang, 'l_react', { n: react }),
    t(lang, 'l_warm', { n: warm }),
    t(lang, 'l_days', { n: stats.activeDays, days: WINDOW_DAYS }),
  ];
  const fields = [{ name: t(lang, 'basis', { days: WINDOW_DAYS }), value: lines.join('\n') }];
  if (stats.score < 100) fields.push({ name: t(lang, 'tip'), value: t(lang, `tip_${weakest(stats.parts)}`) });
  return card({
    title: t(lang, 'title'), accent: 0xff4d8d, footer, fields,
    text: `${loveEmoji()}<@${me}> 💗 <@${them}>\n# ${stats.score}% · ${t(lang, `tier_${tier}`)}\n\`${bar(stats.score)}\``,
  });
}

/* ------------------------------------------------------------------ stores */
const FIELDS = ['talk_ab', 'talk_ba', 'react_ab', 'react_ba', 'warm_ab', 'warm_ba'];
const emptyRow = (gid, a, b, day) => ({ gid, a, b, day, talk_ab: 0, talk_ba: 0, react_ab: 0, react_ba: 0, warm_ab: 0, warm_ba: 0 });

/** In-memory store for tests. `voiceData` = { 'gid|userId|peerId': [{ day, s }] }. */
export function memoryStore(voiceData = {}) {
  const rows = new Map();
  return {
    rows,
    async init() {},
    async add(list) {
      for (const r of list) {
        const key = `${r.gid}|${r.a}|${r.b}|${r.day}`;
        const cur = rows.get(key) || emptyRow(r.gid, r.a, r.b, r.day);
        for (const f of FIELDS) cur[f] += r[f] || 0;
        rows.set(key, cur);
      }
    },
    async pairRows(gid, a, b, from) { return [...rows.values()].filter((r) => r.gid === gid && r.a === a && r.b === b && r.day >= from).map((r) => ({ ...r })); },
    async voicePair(gid, x, y, from) {
      const pick = (u, p) => (voiceData[`${gid}|${u}|${p}`] || []).filter((r) => r.day >= from);
      return { a: pick(x, y), b: pick(y, x) };
    },
    async prune(before) { for (const [k, r] of rows) if (r.day < before) rows.delete(k); },
  };
}

export function pgStore(sql) {
  return {
    async init() {
      await sql`CREATE TABLE IF NOT EXISTS love_daily (
        guild_id TEXT NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, day TEXT NOT NULL,
        talk_ab INT NOT NULL DEFAULT 0, talk_ba INT NOT NULL DEFAULT 0, react_ab INT NOT NULL DEFAULT 0, react_ba INT NOT NULL DEFAULT 0,
        warm_ab INT NOT NULL DEFAULT 0, warm_ba INT NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, a, b, day))`;
    },
    async add(list) {
      for (const r of list) {
        await sql`INSERT INTO love_daily (guild_id, a, b, day, talk_ab, talk_ba, react_ab, react_ba, warm_ab, warm_ba)
          VALUES (${r.gid}, ${r.a}, ${r.b}, ${r.day}, ${r.talk_ab}, ${r.talk_ba}, ${r.react_ab}, ${r.react_ba}, ${r.warm_ab}, ${r.warm_ba})
          ON CONFLICT (guild_id, a, b, day) DO UPDATE SET talk_ab = love_daily.talk_ab + EXCLUDED.talk_ab, talk_ba = love_daily.talk_ba + EXCLUDED.talk_ba,
            react_ab = love_daily.react_ab + EXCLUDED.react_ab, react_ba = love_daily.react_ba + EXCLUDED.react_ba,
            warm_ab = love_daily.warm_ab + EXCLUDED.warm_ab, warm_ba = love_daily.warm_ba + EXCLUDED.warm_ba`;
      }
    },
    async pairRows(gid, a, b, from) {
      return (await sql`SELECT day, talk_ab, talk_ba, react_ab, react_ba, warm_ab, warm_ba FROM love_daily WHERE guild_id = ${gid} AND a = ${a} AND b = ${b} AND day >= ${from}`)
        .map((r) => ({ ...r, talk_ab: Number(r.talk_ab), talk_ba: Number(r.talk_ba), react_ab: Number(r.react_ab), react_ba: Number(r.react_ba), warm_ab: Number(r.warm_ab), warm_ba: Number(r.warm_ba) }));
    },
    /** Seconds each of the two spent with the other in voice, per day, from Voice Arena's own counters. */
    async voicePair(gid, x, y, from) {
      const one = async (u, p) => {
        try {
          return (await sql`SELECT day, (psec ->> ${p})::int AS s FROM voice_daily WHERE guild_id = ${gid} AND user_id = ${u} AND day >= ${from} AND psec ->> ${p} IS NOT NULL`)
            .map((r) => ({ day: r.day, s: Number(r.s) }));
        } catch { return []; } // Voice Arena never ran in this database
      };
      return { a: await one(x, y), b: await one(y, x) };
    },
    async prune(before) { await sql`DELETE FROM love_daily WHERE day < ${before}`; },
  };
}

/* ------------------------------------------------------------------ install */
export async function install(G, { store: injected, now: clock = () => Date.now(), flushMs = 60_000 } = {}) {
  const { client } = G;
  const store = injected || pgStore(G.sql);
  await store.init();
  const getLang = async (gid) => { try { return (await G.get(gid, 'language')) === 'tr' ? 'tr' : 'en'; } catch { return 'en'; } };
  const enabled = async (gid) => { try { return (await G.get(gid, 'love_enabled')) !== false; } catch { return true; } };

  const buffer = new Map(); // key -> row waiting to be written
  const last = new Map(); // "gid|from|to|kind" -> time of the last counted event
  let pruned = 0;

  /** Count one event. Returns true when it was counted. */
  async function bump(gid, from, to, kind) {
    if (!ID.test(String(gid)) || !ID.test(String(from)) || !ID.test(String(to)) || String(from) === String(to) || !GAPS[kind]) return false;
    const now = clock(), lk = `${gid}|${from}|${to}|${kind}`;
    if (now - (last.get(lk) || 0) < GAPS[kind]) return false;
    if (!(await enabled(gid))) return false;
    last.set(lk, now);
    if (last.size > 20_000) for (const [k, at] of last) if (now - at > 60_000) last.delete(k);
    const [a, b] = pairOf(from, to), day = dayKey(now), key = `${gid}|${a}|${b}|${day}`;
    const row = buffer.get(key) || emptyRow(String(gid), a, b, day);
    row[`${kind}_${String(from) === a ? 'ab' : 'ba'}`] += 1;
    buffer.set(key, row);
    return true;
  }

  async function flush() {
    if (buffer.size) {
      const list = [...buffer.values()];
      buffer.clear();
      try { await store.add(list); } catch (e) {
        for (const r of list) { // keep the numbers for the next try
          const key = `${r.gid}|${r.a}|${r.b}|${r.day}`, cur = buffer.get(key) || emptyRow(r.gid, r.a, r.b, r.day);
          for (const f of FIELDS) cur[f] += r[f];
          buffer.set(key, cur);
        }
        console.error('[love] flush failed:', e?.message || e);
      }
    }
    if (clock() - pruned > 6 * 3600_000) { pruned = clock(); try { await store.prune(dayKey(clock() - KEEP_DAYS * 86400_000)); } catch { /* next time */ } }
  }
  if (flushMs > 0) setInterval(() => { flush().catch(() => {}); }, flushMs).unref?.();

  /* ---- listeners ---- */
  client.on('messageCreate', async (m) => {
    try {
      if (!m.guildId || !m.author || m.author.bot || m.webhookId || m.system) return;
      const targets = new Set();
      const rep = m.mentions?.repliedUser;
      if (rep) targets.add(rep);
      for (const u of m.mentions?.users?.values?.() || []) targets.add(u);
      let n = 0;
      for (const u of targets) {
        if (!u || u.bot || u.id === m.author.id) continue;
        if (++n > MAX_TARGETS) break;
        await bump(m.guildId, m.author.id, u.id, 'talk');
      }
    } catch { /* counting must never break chat */ }
  });
  client.on('messageReactionAdd', async (reaction, user) => {
    try {
      const msg = reaction?.message, author = msg?.author; // a partial message has no author: skipped, never fetched
      if (!msg?.guildId || !author || !user || user.bot || author.bot || user.id === author.id) return;
      await bump(msg.guildId, user.id, author.id, 'react');
    } catch { /* ignore */ }
  });
  /** Called by /hug, /pat and /kiss: globalThis.__lovePing(guildId, fromId, toId, 'warm'). */
  globalThis.__lovePing = (gid, from, to, kind = 'warm') => { const known = G.client?.guilds?.cache; if (!gid || (known && !known.has(gid))) return; bump(gid, from, to, kind).catch(() => {}); };

  /* ---- the command ---- */
  const data = new SlashCommandBuilder().setName('love').setDescription('Measure your bond with someone, from real activity (not luck)')
    .addUserOption((o) => o.setName('user').setDescription('Who to measure your bond with').setRequired(true));

  async function stats(gid, me, them) {
    await flush();
    const [a, b] = pairOf(me, them), from = fromDay(clock());
    const [rows, voice] = await Promise.all([store.pairRows(gid, a, b, from), store.voicePair(gid, a, b, from)]);
    return summarize(rows, voice, { callerIsA: me === a });
  }

  G.def({
    data,
    slashOnly: true,
    enabledKey: 'love_enabled',
    async execute(i) {
      const gid = i.guildId, lang = await getLang(gid);
      const eph = (text) => card({ text, ephemeral: true });
      if (!gid) return i.reply(eph(t(lang, 'guild_only')));
      const target = i.options.getUser('user');
      if (!target || target.bot) return i.reply(eph(t(lang, 'bad_target')));
      if (target.id === i.user.id) return i.reply(eph(t(lang, 'self')));
      await i.deferReply();
      const s = await stats(gid, i.user.id, target.id);
      return i.editReply(renderCard(lang, { me: i.user.id, them: target.id, stats: s }));
    },
  });

  return { bump, flush, stats, store, buffer };
}
