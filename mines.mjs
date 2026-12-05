// Mines v2 — interactive Mines for every server.
// /mines bet:<n> [size:classic|hard|extreme] [mines:<n>]
//   * Click tiles on a button grid: every safe tile raises the multiplier, 💣 ends the game, 💰 Cash Out takes the win.
//   * Default grid is the classic 3×3; harder sizes (4×4, 5×4) and a custom mine count add risk and payout.
//   * Rare golden tile 🌟 (10% of games): revealing it multiplies your current payout by 1.5.
//   * Idle games cash out automatically (refund if nothing was revealed). Games live in Postgres, so they survive restarts.
// Installed by app.ts through globalThis.__loadMines (see install()).
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, SlashCommandBuilder } from 'discord.js';

/* ------------------------------------------------------------------ rules */
export const SIZES = {
  classic: { rows: 3, cols: 3, mines: 2, label: 'Classic' },
  hard: { rows: 4, cols: 4, mines: 4, label: 'Hard' },
  extreme: { rows: 4, cols: 5, mines: 6, label: 'Extreme' },
};
export const EDGE = 0.06; // house edge on every multiplier
export const MAX_MULT = 50; // payout cap (auto cash-out when reached)
export const GOLD_CHANCE = 0.1;
export const GOLD_BONUS = 1.5;
export const IDLE_SECONDS = 90;

export const totalOf = (size) => size.rows * size.cols;
export const minMines = (size) => (totalOf(size) > 9 ? 2 : 1);
export const maxMines = (size) => Math.floor(totalOf(size) * 0.6);

/** Multiplier after `safe` safe reveals: the fair odds minus the house edge, times the golden bonus. */
export function multiplier(total, mines, safe, bonus = 1) {
  if (safe <= 0) return 1;
  let m = 1;
  for (let i = 0; i < safe; i++) m *= (total - i) / (total - mines - i);
  return Math.min(MAX_MULT, m * (1 - EDGE) * bonus);
}
export const bonusOf = (g) => (g.gold >= 0 && g.revealed.includes(g.gold) ? GOLD_BONUS : 1);
export const multOf = (g) => multiplier(g.rows * g.cols, g.mines, g.revealed.length, bonusOf(g));
export const payoutOf = (g) => (g.revealed.length ? Math.max(g.bet, Math.floor(g.bet * multOf(g))) : 0);
export const nextMultOf = (g) => {
  const total = g.rows * g.cols;
  if (g.revealed.length >= total - g.mines) return null;
  return multiplier(total, g.mines, g.revealed.length + 1, bonusOf(g));
};
export const isCleared = (g) => g.revealed.length >= g.rows * g.cols - g.mines;
export const atCap = (g) => multOf(g) >= MAX_MULT;

/** A fresh board: random mine positions and (sometimes) one golden safe tile. */
export function newBoard({ rows, cols, mines }, rng = Math.random) {
  const total = rows * cols;
  const idx = Array.from({ length: total }, (_, i) => i);
  for (let i = total - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const mineSet = idx.slice(0, mines).sort((a, b) => a - b);
  const safe = idx.slice(mines);
  const gold = rng() < GOLD_CHANCE ? safe[Math.floor(rng() * safe.length)] : -1;
  return { mineSet, gold };
}

/* ------------------------------------------------------------------ text */
const TEXT = {
  en: {
    title: '💣 Mines • {size} {cols}×{rows}',
    pick: '{user} pick a tile and avoid the **{mines}** 💣. Cash out any time!',
    bet: 'Bet', mines: 'Mines', cash_now: 'Cash out now', next: 'Next tile', balance: 'Balance',
    win: '💰 {user} cashed out at **{mult}x**!', lose: '💥 **Boom!** {user} hit a mine and lost the bet.',
    cleared: '🎉 {user} cleared the whole board!', cap: '🏆 {user} reached the **{mult}x** maximum and cashed out!',
    idle: '⏰ {user} was idle — cashed out automatically.', idle_refund: '⏰ {user} was idle — your bet was refunded.',
    profit: 'Profit', lost: 'Lost',
    gold: '🌟 **Golden tile!** Your payout got a ×{bonus} bonus.',
    cash_btn: 'Cash Out', already: '❌ You already have a Mines game running. Finish it first.',
    notyours: '❌ This is not your game. Start your own with `/mines`.', ended: 'This game has already ended.',
    mines_range: '❌ For {size} you can use {min}–{max} mines.',
  },
  tr: {
    title: '💣 Mayınlar • {size} {cols}×{rows}',
    pick: '{user} bir kare seç ve **{mines}** 💣 mayından kaç. İstediğin an çekebilirsin!',
    bet: 'Bahis', mines: 'Mayın', cash_now: 'Şimdi çek', next: 'Sonraki kare', balance: 'Bakiye',
    win: '💰 {user} **{mult}x** ile çekti!', lose: '💥 **Bum!** {user} mayına bastı ve bahsi kaybetti.',
    cleared: '🎉 {user} tüm tahtayı temizledi!', cap: '🏆 {user} **{mult}x** üst sınırına ulaştı ve çekti!',
    idle: '⏰ {user} işlem yapmadı — otomatik çekildi.', idle_refund: '⏰ {user} işlem yapmadı — bahsin iade edildi.',
    profit: 'Kâr', lost: 'Kayıp',
    gold: '🌟 **Altın kare!** Ödemene ×{bonus} bonus eklendi.',
    cash_btn: 'Çek', already: '❌ Zaten devam eden bir Mayınlar oyunun var. Önce onu bitir.',
    notyours: '❌ Bu senin oyunun değil. Kendi oyununu `/mines` ile başlat.', ended: 'Bu oyun zaten bitti.',
    mines_range: '❌ {size} için {min}–{max} arası mayın seçebilirsin.',
  },
};
const SIZE_TR = { classic: 'Klasik', hard: 'Zor', extreme: 'Ekstrem' };
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));
export const t = (lang, key, vars) => fill((TEXT[lang] || TEXT.en)[key] ?? TEXT.en[key] ?? key, vars);
const sizeName = (lang, key) => (lang === 'tr' ? SIZE_TR[key] : SIZES[key].label);
const fmtX = (m) => (m >= 100 ? m.toFixed(0) : m.toFixed(2));
const num = (n) => Number(n).toLocaleString('en-US');

/* ------------------------------------------------------------------ rendering */
const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

/**
 * state: 'play' | 'boom' (only the hit tile shown, short animation frame) | 'lose' | 'win' | 'cleared' | 'cap' | 'idle' | 'idle_refund'
 * hit: index of the mine that was clicked (lose / boom).
 */
export async function render(G, g, lang, state = 'play', { hit = -1, note = '' } = {}) {
  const total = g.rows * g.cols;
  const live = state === 'play';
  const over = !live;
  const rows = [];
  for (let r = 0; r < g.rows; r++) {
    const row = new ActionRowBuilder();
    for (let c = 0; c < g.cols; c++) {
      const i = r * g.cols + c;
      const b = new ButtonBuilder().setCustomId(`mines:${g.id}:${i}`);
      const opened = g.revealed.includes(i);
      const isMine = g.mineSet.includes(i);
      if (opened) {
        b.setEmoji(i === g.gold ? '🌟' : '💎').setStyle(i === g.gold ? ButtonStyle.Primary : ButtonStyle.Success).setDisabled(true);
      } else if (i === hit) {
        b.setEmoji('💥').setStyle(ButtonStyle.Danger).setDisabled(true);
      } else if (over && state !== 'boom') {
        b.setEmoji(isMine ? '💣' : i === g.gold ? '🌟' : '💎').setStyle(ButtonStyle.Secondary).setDisabled(true);
      } else if (state === 'boom') {
        b.setLabel('?').setStyle(ButtonStyle.Secondary).setDisabled(true);
      } else {
        b.setLabel('?').setStyle(ButtonStyle.Secondary);
      }
      row.addComponents(b);
    }
    rows.push(row);
  }
  const payout = payoutOf(g);
  const cash = new ButtonBuilder().setCustomId(`mines:${g.id}:cash`).setStyle(ButtonStyle.Success).setEmoji('💰')
    .setLabel(g.revealed.length ? `${t(lang, 'cash_btn')} ${num(payout)}` : t(lang, 'cash_btn'))
    .setDisabled(!live || g.revealed.length === 0);
  rows.push(new ActionRowBuilder().addComponents(cash));

  const user = `<@${g.user_id}>`;
  const vars = { user, mines: g.mines, mult: fmtX(multOf(g)), bonus: GOLD_BONUS };
  const e = (await G.embed(g.guild_id)).setTitle(t(lang, 'title', { size: sizeName(lang, g.size_key), cols: g.cols, rows: g.rows }));
  let desc;
  if (state === 'play' || state === 'boom') desc = t(lang, 'pick', vars);
  else desc = t(lang, state === 'lose' ? 'lose' : state, vars);
  if (note) desc += `\n${note}`;
  e.setDescription(desc);
  if (state === 'win' || state === 'cleared' || state === 'cap' || state === 'idle') e.setColor(0x57f287);
  if (state === 'lose' || state === 'boom') e.setColor(0xed4245);
  const fields = [
    { name: t(lang, 'bet'), value: await G.money(g.guild_id, g.bet), inline: true },
    { name: t(lang, 'mines'), value: `💣 ${g.mines}`, inline: true },
  ];
  if (live) {
    fields.push({ name: t(lang, 'cash_now'), value: `${num(payout)} (${fmtX(multOf(g))}x)`, inline: true });
    const nx = nextMultOf(g);
    if (nx != null) fields.push({ name: t(lang, 'next'), value: `${num(Math.max(g.bet, Math.floor(g.bet * nx)))} (${fmtX(nx)}x)`, inline: true });
  } else if (state !== 'boom' && state !== 'idle_refund') {
    const net = state === 'lose' ? -g.bet : payout - g.bet;
    fields.push({ name: net < 0 ? t(lang, 'lost') : t(lang, 'profit'), value: await G.money(g.guild_id, Math.abs(net)), inline: true });
  }
  e.addFields(fields);
  return { embeds: [e], components: rows, allowedMentions: { users: [g.user_id] } };
}

/* ------------------------------------------------------------------ storage */
const COLS = ['id', 'guild_id', 'user_id', 'channel_id', 'message_id', 'bet', 'cols', 'rows', 'mines', 'mine_set', 'gold', 'revealed', 'size_key'];
const fromRow = (r) => r && ({
  ...r, bet: Number(r.bet), cols: Number(r.cols), rows: Number(r.rows), mines: Number(r.mines), gold: Number(r.gold),
  mineSet: JSON.parse(r.mine_set), revealed: JSON.parse(r.revealed),
});

export function pgStore(sql) {
  return {
    async init() {
      await sql`CREATE TABLE IF NOT EXISTS mines_games (
        id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, channel_id TEXT, message_id TEXT,
        bet BIGINT NOT NULL, cols INT NOT NULL, rows INT NOT NULL, mines INT NOT NULL, mine_set TEXT NOT NULL,
        gold INT NOT NULL DEFAULT -1, revealed TEXT NOT NULL DEFAULT '[]', size_key TEXT NOT NULL DEFAULT 'classic',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE INDEX IF NOT EXISTS mines_games_user ON mines_games (guild_id, user_id)`;
    },
    async insert(g) {
      await sql`INSERT INTO mines_games (id, guild_id, user_id, channel_id, message_id, bet, cols, rows, mines, mine_set, gold, revealed, size_key)
        VALUES (${g.id}, ${g.guild_id}, ${g.user_id}, ${g.channel_id}, ${g.message_id}, ${g.bet}, ${g.cols}, ${g.rows}, ${g.mines},
                ${JSON.stringify(g.mineSet)}, ${g.gold}, ${JSON.stringify(g.revealed)}, ${g.size_key})`;
    },
    async get(id) { return fromRow((await sql`SELECT * FROM mines_games WHERE id = ${id}`)[0]); },
    async active(gid, uid) { return fromRow((await sql`SELECT * FROM mines_games WHERE guild_id = ${gid} AND user_id = ${uid} LIMIT 1`)[0]); },
    async setMessage(id, channelId, messageId) { await sql`UPDATE mines_games SET channel_id = ${channelId}, message_id = ${messageId} WHERE id = ${id}`; },
    async setRevealed(id, revealed) {
      return (await sql`UPDATE mines_games SET revealed = ${JSON.stringify(revealed)}, updated_at = now() WHERE id = ${id} RETURNING id`).length > 0;
    },
    /** Atomic: only the caller that really removes the row may pay out. */
    async take(id) { return fromRow((await sql`DELETE FROM mines_games WHERE id = ${id} RETURNING *`)[0]); },
    async stale(seconds) {
      return (await sql`SELECT * FROM mines_games WHERE updated_at < now() - make_interval(secs => ${seconds}) LIMIT 50`).map(fromRow);
    },
  };
}

export function memoryStore() {
  const m = new Map();
  const clone = (g) => g && JSON.parse(JSON.stringify(g));
  return {
    async init() {},
    async insert(g) { m.set(g.id, { ...clone(g), updated: Date.now() }); },
    async get(id) { return clone(m.get(id)); },
    async active(gid, uid) { return clone([...m.values()].find((g) => g.guild_id === gid && g.user_id === uid)); },
    async setMessage(id, channelId, messageId) { const g = m.get(id); if (g) { g.channel_id = channelId; g.message_id = messageId; } },
    async setRevealed(id, revealed) { const g = m.get(id); if (!g) return false; g.revealed = [...revealed]; g.updated = Date.now(); return true; },
    async take(id) { const g = m.get(id); if (!g) return null; m.delete(id); return clone(g); },
    async stale(seconds) { return [...m.values()].filter((g) => Date.now() - g.updated > seconds * 1000).map(clone); },
    _age(id, ms) { const g = m.get(id); if (g) g.updated -= ms; },
  };
}

/* ------------------------------------------------------------------ install */
export async function install(G, { store: injected, rng = Math.random, sweepEvery = 20000, animationMs = 900 } = {}) {
  const { client } = G;
  const store = injected || pgStore(G.sql);
  await store.init();
  const busy = new Set();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const getLang = async (gid) => { try { return (await G.get(gid, 'language')) === 'tr' ? 'tr' : 'en'; } catch { return 'en'; } };
  const newId = () => Math.random().toString(36).slice(2, 10);

  G.def({
    data: new SlashCommandBuilder().setName('mines').setDescription('Click tiles, dodge the mines and cash out before it blows')
      .addIntegerOption((o) => o.setName('bet').setDescription('How much to bet').setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName('size').setDescription('Board size / difficulty (default: Classic 3×3)')
        .addChoices({ name: 'Classic 3×3', value: 'classic' }, { name: 'Hard 4×4', value: 'hard' }, { name: 'Extreme 5×4', value: 'extreme' }))
      .addIntegerOption((o) => o.setName('mines').setDescription('Number of mines (more mines = more risk and more payout)').setMinValue(1).setMaxValue(12)),
    enabledKey: 'mines_enabled',
    channelLock: true,
    slashOnly: true,
    usage: '<bet>',
    async execute(i) {
      // Acknowledge at once: the database lookups below can take longer than Discord's 3 second limit (cold Neon, latency).
      await i.deferReply();
      const fail = async (content) => { await i.deleteReply().catch(() => {}); await i.followUp(ephemeral(content)); };
      const gid = i.guildId, uid = i.user.id;
      const lang = await getLang(gid);
      const key = i.options.getString('size') || 'classic';
      const size = SIZES[key] || SIZES.classic;
      const mines = i.options.getInteger('mines') ?? size.mines;
      if (mines < minMines(size) || mines > maxMines(size)) {
        return fail(t(lang, 'mines_range', { size: sizeName(lang, key), min: minMines(size), max: maxMines(size) }));
      }
      if (await store.active(gid, uid)) return fail(t(lang, 'already'));
      const bet = await G.bet(i, 'mines');
      if (!bet.ok) return fail(`❌ ${bet.error}`);

      const { mineSet, gold } = newBoard({ rows: size.rows, cols: size.cols, mines }, rng);
      const game = {
        id: newId(), guild_id: gid, user_id: uid, channel_id: i.channelId, message_id: null, bet: bet.bet,
        rows: size.rows, cols: size.cols, mines, mineSet, gold, revealed: [], size_key: key,
      };
      try { await store.insert(game); } catch (e) { await G.pay(gid, uid, bet.bet); throw e; }
      let payload;
      try { payload = await render(G, game, lang); } catch (e) { await store.take(game.id); await G.pay(gid, uid, bet.bet); throw e; }
      const m = await i.editReply(payload);
      try { await store.setMessage(game.id, m?.channelId ?? i.channelId, m?.id ?? (await i.fetchReply()).id); } catch { /* idle sweep needs the message; ignore */ }
    },
  });

  /** Finish a game (pays out once). Returns the finished game + payout, or null if someone else already finished it. */
  async function settle(id, kind) {
    const g = await store.take(id);
    if (!g) return null;
    let payout = kind === 'lose' ? 0 : payoutOf(g);
    if (kind === 'idle_refund') payout = g.bet;
    if (payout > 0) await G.pay(g.guild_id, g.user_id, payout);
    if (kind === 'win' || kind === 'cleared' || kind === 'cap') { try { await G.xp(g.guild_id, g.user_id, 8); } catch { /* ignore */ } }
    return { g, payout };
  }

  client.on('interactionCreate', async (i) => {
    try {
      if (!i.isButton?.() || !i.customId.startsWith('mines:')) return;
      const [, id, act] = i.customId.split(':');
      await i.deferUpdate(); // acknowledge at once (database work below may take a moment); everything else edits the message
      const g = await store.get(id);
      const lang = await getLang(i.guildId);
      if (!g) return void await i.followUp(ephemeral(t(lang, 'ended')));
      if (g.user_id !== i.user.id) return void await i.followUp(ephemeral(t(lang, 'notyours')));
      if (busy.has(id)) return;
      busy.add(id);
      try {
        if (act === 'cash') {
          if (!g.revealed.length) return;
          const done = await settle(id, 'win');
          if (!done) return void await i.followUp(ephemeral(t(lang, 'ended')));
          return void await i.editReply(await render(G, done.g, lang, 'win'));
        }
        const idx = Number(act);
        if (!Number.isInteger(idx) || idx < 0 || idx >= g.rows * g.cols || g.revealed.includes(idx)) return;
        if (g.mineSet.includes(idx)) {
          const done = await settle(id, 'lose');
          if (!done) return void await i.followUp(ephemeral(t(lang, 'ended')));
          await i.editReply(await render(G, done.g, lang, 'boom', { hit: idx }));
          await sleep(animationMs);
          return void await i.editReply(await render(G, done.g, lang, 'lose', { hit: idx }));
        }
        g.revealed.push(idx);
        if (!(await store.setRevealed(id, g.revealed))) return void await i.followUp(ephemeral(t(lang, 'ended')));
        const note = idx === g.gold ? t(lang, 'gold', { bonus: GOLD_BONUS }) : '';
        if (isCleared(g) || atCap(g)) {
          const done = await settle(id, isCleared(g) ? 'cleared' : 'cap');
          if (!done) return void await i.followUp(ephemeral(t(lang, 'ended')));
          return void await i.editReply(await render(G, done.g, lang, isCleared(g) ? 'cleared' : 'cap', { note }));
        }
        return void await i.editReply(await render(G, g, lang, 'play', { note }));
      } finally { busy.delete(id); }
    } catch (e) {
      console.error('[mines]', e);
      try { if (!i.replied && !i.deferred) await i.followUp(ephemeral('Something went wrong. Please try again.')); } catch { /* ignore */ }
    }
  });

  /** Idle games: cash out what was won (or refund when nothing was revealed) and update the message. */
  async function sweep() {
    let rows = [];
    try { rows = await store.stale(IDLE_SECONDS); } catch (e) { console.error('[mines] sweep', e?.message || e); return; }
    for (const row of rows) {
      if (busy.has(row.id)) continue;
      try {
        const kind = row.revealed.length ? 'idle' : 'idle_refund';
        const done = await settle(row.id, kind);
        if (!done || !done.g.channel_id || !done.g.message_id) continue;
        const lang = await getLang(done.g.guild_id);
        const ch = await client.channels.fetch(done.g.channel_id);
        const msg = await ch.messages.fetch(done.g.message_id);
        await msg.edit(await render(G, done.g, lang, kind));
      } catch (e) { console.error('[mines] idle settle', e?.message || e); }
    }
  }
  const timer = setInterval(() => { sweep().catch(() => {}); }, sweepEvery);
  timer.unref?.();
  setTimeout(() => { sweep().catch(() => {}); }, 5000).unref?.();
  return { store, sweep, settle, stop: () => clearInterval(timer) };
}
