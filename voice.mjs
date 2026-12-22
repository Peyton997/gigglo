// Voice Arena — makes staying in voice rewarding for every server.
//   * XP + levels for time spent with other people in voice (anti-farm rules: needs company, not deafened, not AFK, two ticks in a row)
//   * Daily streaks, daily/weekly quests, mystery coin drops, happy hours, a weekly server goal and a live board
//   * /voice me | top | quests | forget | settings (a full menu panel, see voice-panel.mjs)
// Time is counted by a 60 second tick over the voice states the bot already knows, so a restart loses at most one minute.
// Premium hooks go through G.premium (premium.mjs); while the premium system is off every feature is open to everyone.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, SlashCommandBuilder, ChannelType } from 'discord.js';
import { installPanel } from './voice-panel.mjs';
import { installClans } from './voice-clans.mjs';
import { installRooms } from './voice-rooms.mjs';
import { installGames } from './voice-games.mjs';
import { installWrapped } from './voice-wrapped.mjs';

export const TICK_MS = 60_000;

/* ------------------------------------------------------------------ config */
export const DEFAULTS = {
  enabled: true,
  xpPerMinute: 10,
  minHumans: 2,
  ignoreMuted: false,
  ignoredChannels: [],
  announceChannel: null,
  levelCoins: 25,
  rewards: [], // [{ level, roleId }]
  streakMinutes: 10,
  tzOffset: 0, // hours from UTC; decides where a "day" starts
  quests: {
    enabled: true,
    time: { target: 60, coins: 100 }, // minutes today
    friends: { target: 3, coins: 150 }, // different people today
    explore: { target: 2, coins: 75 }, // different voice channels today
    marathon: { target: 600, coins: 1000 }, // minutes this week
  },
  drops: { enabled: true, everyMin: 45, min: 50, max: 150, minUsers: 2, winners: 5 },
  happy: { mult: 1, until: 0, schedule: { on: false, hour: 20, minutes: 60, mult: 2 } },
  goal: { hours: 0, coins: 200, paidWeek: null },
  board: { channelId: null, messageId: null },
  war: { enabled: false, mode: 'auto', teams: [], championRoleId: null, coins: 300, week: null },
  rooms: { enabled: false, creatorChannelId: null, categoryId: null, name: "{user}'s room", limit: 0, maxRooms: 50 },
  games: { enabled: true },
  wrapped: { auto: false, channelId: null, lastMonth: null },
};
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
export function merge(base, over) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  if (!isObj(over)) return out;
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}
export const withDefaults = (stored) => merge(DEFAULTS, stored || {});
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));

/* ------------------------------------------------------------------ math */
/** Total XP needed to reach `level` (level 1 = 100 XP). */
export const xpFor = (level) => 50 * level * (level + 1);
export const levelOf = (xp) => Math.max(0, Math.floor((-50 + Math.sqrt(2500 + 200 * Math.max(0, xp))) / 100));

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
/** Local calendar day (server offset applied) as YYYY-MM-DD. */
export const dayKey = (now, tz = 0) => ymd(new Date(now + tz * 3600_000));
export const weekKey = (now, tz = 0) => { const d = new Date(now + tz * 3600_000); const wd = (d.getUTCDay() + 6) % 7; return ymd(new Date(d.getTime() - wd * 86400_000)); };
export const nextMonthKey = (monthStart) => { const d = new Date(`${monthStart}T00:00:00Z`); return ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))); };
export const prevMonthKey = (monthStart) => { const d = new Date(`${monthStart}T00:00:00Z`); return ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1))); };
export const monthKey = (now, tz = 0) => `${dayKey(now, tz).slice(0, 7)}-01`;
export const yesterdayOf = (day) => ymd(new Date(Date.parse(`${day}T00:00:00Z`) - 86400_000));

export const fmtDur = (sec) => {
  const m = Math.floor(sec / 60), h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
};
export const bar = (frac, n = 10) => { const f = Math.round(clamp(frac, 0, 1) * n); return '▰'.repeat(f) + '▱'.repeat(n - f); };

/** Happy hour multiplier right now (manual or scheduled, whichever is higher). */
export function happyMult(cfg, now, scheduleAllowed = true) {
  let m = 1;
  if (cfg.happy.until > now) m = Math.max(m, cfg.happy.mult);
  const s = cfg.happy.schedule;
  if (scheduleAllowed && s?.on) {
    const local = Math.floor(now / 60000 + cfg.tzOffset * 60) % 1440;
    if ((((local - s.hour * 60) % 1440) + 1440) % 1440 < s.minutes) m = Math.max(m, s.mult);
  }
  return m;
}

/**
 * Which voice channels count right now? states: [{ userId, channelId, deaf, mute, bot }].
 * Returns Map(channelId -> [userId]) containing only channels with enough eligible people.
 */
export function eligibleGroups(states, cfg, afkChannelId = null) {
  const by = new Map();
  for (const s of states) {
    if (s.bot || !s.channelId || s.channelId === afkChannelId || cfg.ignoredChannels.includes(s.channelId)) continue;
    if (s.deaf || (cfg.ignoreMuted && s.mute)) continue;
    if (!by.has(s.channelId)) by.set(s.channelId, []);
    by.get(s.channelId).push(s.userId);
  }
  for (const [ch, users] of [...by]) if (users.length < cfg.minHumans) by.delete(ch);
  return by;
}

/** Quest list for a user: [{ key, scope, cur, target, coins, done, claimed }]. */
export function questList(cfg, { dailySec = 0, peers = 0, chans = 0, weekSec = 0, claimed = [], weekClaimed = false }, extras = true) {
  const q = cfg.quests;
  if (!q.enabled) return [];
  const list = [
    { key: 'time', scope: 'daily', cur: Math.floor(dailySec / 60), target: q.time.target, coins: q.time.coins, claimed: claimed.includes('time') },
    { key: 'friends', scope: 'daily', cur: peers, target: q.friends.target, coins: q.friends.coins, claimed: claimed.includes('friends') },
  ];
  if (extras) {
    list.push({ key: 'explore', scope: 'daily', cur: chans, target: q.explore.target, coins: q.explore.coins, claimed: claimed.includes('explore') });
    list.push({ key: 'marathon', scope: 'weekly', cur: Math.floor(weekSec / 60), target: q.marathon.target, coins: q.marathon.coins, claimed: weekClaimed });
  }
  return list.map((x) => ({ ...x, done: x.cur >= x.target }));
}

/* ------------------------------------------------------------------ storage */
const SQLS = {
  config: `CREATE TABLE IF NOT EXISTS voice_config (guild_id TEXT PRIMARY KEY, data JSONB NOT NULL DEFAULT '{}'::jsonb)`,
  users: `CREATE TABLE IF NOT EXISTS voice_users (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, xp BIGINT NOT NULL DEFAULT 0, seconds BIGINT NOT NULL DEFAULT 0,
    streak INT NOT NULL DEFAULT 0, best_streak INT NOT NULL DEFAULT 0, last_day TEXT, week_key TEXT, week_seconds BIGINT NOT NULL DEFAULT 0,
    week_claimed BOOLEAN NOT NULL DEFAULT false, PRIMARY KEY (guild_id, user_id))`,
  daily: `CREATE TABLE IF NOT EXISTS voice_daily (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, day TEXT NOT NULL, seconds INT NOT NULL DEFAULT 0, xp INT NOT NULL DEFAULT 0,
    peers JSONB NOT NULL DEFAULT '[]'::jsonb, chans JSONB NOT NULL DEFAULT '[]'::jsonb, claimed JSONB NOT NULL DEFAULT '[]'::jsonb, chsec JSONB NOT NULL DEFAULT '{}'::jsonb, psec JSONB NOT NULL DEFAULT '{}'::jsonb, PRIMARY KEY (guild_id, user_id, day))`,
};
const numRow = (r) => r && { ...r, xp: Number(r.xp), seconds: Number(r.seconds), streak: Number(r.streak), best_streak: Number(r.best_streak), week_seconds: Number(r.week_seconds) };
/** Add two { id: seconds } maps, keeping only the `cap` biggest entries. */
export const addMaps = (a, b, cap = 60) => {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) out[k] = (out[k] || 0) + v;
  const keys = Object.keys(out);
  if (keys.length <= cap) return out;
  return Object.fromEntries(keys.sort((x, y) => out[y] - out[x]).slice(0, cap).map((k) => [k, out[k]]));
};
const jparse = (v, d) => { if (v == null) return d; if (typeof v === 'string') { try { return JSON.parse(v); } catch { return d; } } return v; };
const dailyRow = (d) => ({ day: d.day, seconds: Number(d.seconds), xp: Number(d.xp), peers: jparse(d.peers, []), chans: jparse(d.chans, []), claimed: jparse(d.claimed, []), chsec: jparse(d.chsec, {}), psec: jparse(d.psec, {}) });
const union = (a, b, cap = 100) => [...new Set([...(a || []), ...(b || [])])].slice(0, cap);

export function pgStore(sql) {
  return {
    async init() {
      await sql.unsafe(SQLS.config); await sql.unsafe(SQLS.users); await sql.unsafe(SQLS.daily);
      await sql.unsafe("ALTER TABLE voice_daily ADD COLUMN IF NOT EXISTS chsec JSONB NOT NULL DEFAULT '{}'::jsonb");
      await sql.unsafe("ALTER TABLE voice_daily ADD COLUMN IF NOT EXISTS psec JSONB NOT NULL DEFAULT '{}'::jsonb");
      await sql.unsafe('CREATE INDEX IF NOT EXISTS voice_daily_day ON voice_daily (guild_id, day)');
      await sql.unsafe('CREATE INDEX IF NOT EXISTS voice_users_xp ON voice_users (guild_id, xp DESC)');
    },
    async getConfig(gid) { const r = (await sql`SELECT data FROM voice_config WHERE guild_id = ${gid}`)[0]; return r ? (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) : null; },
    async setConfig(gid, data) {
      await sql`INSERT INTO voice_config (guild_id, data) VALUES (${gid}, ${JSON.stringify(data)}::jsonb) ON CONFLICT (guild_id) DO UPDATE SET data = EXCLUDED.data`;
    },
    async addUsage(gid, uid, { day, week, sec, xp, peers, chans, chsec = {}, psec = {} }) {
      const u = numRow((await sql`INSERT INTO voice_users (guild_id, user_id, xp, seconds, week_key, week_seconds) VALUES (${gid}, ${uid}, ${xp}, ${sec}, ${week}, ${sec})
        ON CONFLICT (guild_id, user_id) DO UPDATE SET xp = voice_users.xp + ${xp}, seconds = voice_users.seconds + ${sec},
          week_seconds = CASE WHEN voice_users.week_key = ${week} THEN voice_users.week_seconds + ${sec} ELSE ${sec} END,
          week_claimed = CASE WHEN voice_users.week_key = ${week} THEN voice_users.week_claimed ELSE false END, week_key = ${week}
        RETURNING *`)[0]);
      const old = (await sql`SELECT peers, chans, chsec, psec FROM voice_daily WHERE guild_id = ${gid} AND user_id = ${uid} AND day = ${day}`)[0];
      const p = union(old && jparse(old.peers, []), peers), c = union(old && jparse(old.chans, []), chans);
      const cs = addMaps(old && jparse(old.chsec, {}), chsec, 30), ps = addMaps(old && jparse(old.psec, {}), psec, 60);
      const d = (await sql`INSERT INTO voice_daily (guild_id, user_id, day, seconds, xp, peers, chans, chsec, psec) VALUES (${gid}, ${uid}, ${day}, ${sec}, ${xp}, ${JSON.stringify(p)}::jsonb, ${JSON.stringify(c)}::jsonb, ${JSON.stringify(cs)}::jsonb, ${JSON.stringify(ps)}::jsonb)
        ON CONFLICT (guild_id, user_id, day) DO UPDATE SET seconds = voice_daily.seconds + ${sec}, xp = voice_daily.xp + ${xp},
          peers = ${JSON.stringify(p)}::jsonb, chans = ${JSON.stringify(c)}::jsonb, chsec = ${JSON.stringify(cs)}::jsonb, psec = ${JSON.stringify(ps)}::jsonb RETURNING *`)[0];
      return { user: u, prevXp: u.xp - xp, daily: dailyRow(d) };
    },
    async setStreak(gid, uid, streak, best, lastDay) {
      await sql`UPDATE voice_users SET streak = ${streak}, best_streak = ${best}, last_day = ${lastDay} WHERE guild_id = ${gid} AND user_id = ${uid}`;
    },
    async claimDaily(gid, uid, day, key) {
      return (await sql`UPDATE voice_daily SET claimed = claimed || ${JSON.stringify([key])}::jsonb WHERE guild_id = ${gid} AND user_id = ${uid} AND day = ${day} AND NOT (claimed ? ${key}) RETURNING user_id`).length > 0;
    },
    async claimWeekly(gid, uid, week) {
      return (await sql`UPDATE voice_users SET week_claimed = true WHERE guild_id = ${gid} AND user_id = ${uid} AND week_key = ${week} AND NOT week_claimed RETURNING user_id`).length > 0;
    },
    async getUser(gid, uid) { return numRow((await sql`SELECT * FROM voice_users WHERE guild_id = ${gid} AND user_id = ${uid}`)[0]) || null; },
    async getDaily(gid, uid, day) {
      const d = (await sql`SELECT * FROM voice_daily WHERE guild_id = ${gid} AND user_id = ${uid} AND day = ${day}`)[0];
      if (!d) return { seconds: 0, xp: 0, peers: [], chans: [], claimed: [], chsec: {}, psec: {} };
      return dailyRow(d);
    },
    async rank(gid, uid) { return Number((await sql`SELECT COUNT(*) + 1 AS r FROM voice_users WHERE guild_id = ${gid} AND xp > COALESCE((SELECT xp FROM voice_users WHERE guild_id = ${gid} AND user_id = ${uid}), 0)`)[0].r); },
    /** period: 'today' | 'week' | 'month' | 'all'; `from` is the first day key of that period. */
    async top(gid, period, from, limit = 10) {
      if (period === 'all') return (await sql`SELECT user_id, seconds, xp FROM voice_users WHERE guild_id = ${gid} AND xp > 0 ORDER BY xp DESC LIMIT ${limit}`).map((r) => ({ user_id: r.user_id, seconds: Number(r.seconds), xp: Number(r.xp) }));
      return (await sql`SELECT user_id, SUM(seconds) AS seconds, SUM(xp) AS xp FROM voice_daily WHERE guild_id = ${gid} AND day >= ${from} GROUP BY user_id ORDER BY SUM(xp) DESC LIMIT ${limit}`).map((r) => ({ user_id: r.user_id, seconds: Number(r.seconds), xp: Number(r.xp) }));
    },
    async guildSeconds(gid, from) { return Number((await sql`SELECT COALESCE(SUM(seconds), 0) AS s FROM voice_daily WHERE guild_id = ${gid} AND day >= ${from}`)[0].s); },
    async weekUsers(gid, from, minSec) { return (await sql`SELECT user_id FROM voice_daily WHERE guild_id = ${gid} AND day >= ${from} GROUP BY user_id HAVING SUM(seconds) >= ${minSec}`).map((r) => r.user_id); },
    /** Ranking between two day keys: from <= day < to. */
    async rangeTop(gid, from, to, limit = 10) {
      return (await sql`SELECT user_id, SUM(seconds) AS seconds, SUM(xp) AS xp FROM voice_daily WHERE guild_id = ${gid} AND day >= ${from} AND day < ${to} GROUP BY user_id ORDER BY SUM(xp) DESC LIMIT ${limit}`)
        .map((r) => ({ user_id: r.user_id, seconds: Number(r.seconds), xp: Number(r.xp) }));
    },
    async rangeSeconds(gid, from, to) { return Number((await sql`SELECT COALESCE(SUM(seconds), 0) AS s FROM voice_daily WHERE guild_id = ${gid} AND day >= ${from} AND day < ${to}`)[0].s); },
    async userDays(gid, uid, from, to) { return (await sql`SELECT * FROM voice_daily WHERE guild_id = ${gid} AND user_id = ${uid} AND day >= ${from} AND day < ${to} ORDER BY day`).map(dailyRow); },
    async channelTop(gid, from, to, limit = 10) {
      return (await sql`SELECT e.key AS channel_id, SUM(e.value::int) AS seconds FROM voice_daily d, jsonb_each_text(d.chsec) e WHERE d.guild_id = ${gid} AND d.day >= ${from} AND d.day < ${to} GROUP BY e.key ORDER BY SUM(e.value::int) DESC LIMIT ${limit}`)
        .map((r) => ({ channel_id: r.channel_id, seconds: Number(r.seconds) }));
    },
    async deleteUser(gid, uid) { await sql`DELETE FROM voice_users WHERE guild_id = ${gid} AND user_id = ${uid}`; await sql`DELETE FROM voice_daily WHERE guild_id = ${gid} AND user_id = ${uid}`; },
  };
}

export function memoryStore() {
  const cfg = new Map(), users = new Map(), daily = new Map();
  const uk = (g, u) => `${g}:${u}`, dk = (g, u, d) => `${g}:${u}:${d}`;
  return {
    async init() {},
    async getConfig(gid) { return cfg.has(gid) ? JSON.parse(JSON.stringify(cfg.get(gid))) : null; },
    async setConfig(gid, data) { cfg.set(gid, JSON.parse(JSON.stringify(data))); },
    async addUsage(gid, uid, { day, week, sec, xp, peers, chans, chsec = {}, psec = {} }) {
      const u = users.get(uk(gid, uid)) || { guild_id: gid, user_id: uid, xp: 0, seconds: 0, streak: 0, best_streak: 0, last_day: null, week_key: null, week_seconds: 0, week_claimed: false };
      u.xp += xp; u.seconds += sec;
      if (u.week_key === week) u.week_seconds += sec; else { u.week_seconds = sec; u.week_claimed = false; u.week_key = week; }
      users.set(uk(gid, uid), u);
      const d = daily.get(dk(gid, uid, day)) || { guild_id: gid, user_id: uid, day, seconds: 0, xp: 0, peers: [], chans: [], claimed: [], chsec: {}, psec: {} };
      d.seconds += sec; d.xp += xp; d.peers = union(d.peers, peers); d.chans = union(d.chans, chans); d.chsec = addMaps(d.chsec, chsec, 30); d.psec = addMaps(d.psec, psec, 60);
      daily.set(dk(gid, uid, day), d);
      return { user: { ...u }, prevXp: u.xp - xp, daily: JSON.parse(JSON.stringify(d)) };
    },
    async setStreak(gid, uid, streak, best, lastDay) { const u = users.get(uk(gid, uid)); if (u) Object.assign(u, { streak, best_streak: best, last_day: lastDay }); },
    async claimDaily(gid, uid, day, key) { const d = daily.get(dk(gid, uid, day)); if (!d || d.claimed.includes(key)) return false; d.claimed.push(key); return true; },
    async claimWeekly(gid, uid, week) { const u = users.get(uk(gid, uid)); if (!u || u.week_key !== week || u.week_claimed) return false; u.week_claimed = true; return true; },
    async getUser(gid, uid) { const u = users.get(uk(gid, uid)); return u ? { ...u } : null; },
    async getDaily(gid, uid, day) { const d = daily.get(dk(gid, uid, day)); return d ? JSON.parse(JSON.stringify(d)) : { seconds: 0, xp: 0, peers: [], chans: [], claimed: [], chsec: {}, psec: {} }; },
    async rank(gid, uid) { const me = users.get(uk(gid, uid))?.xp || 0; return [...users.values()].filter((u) => u.guild_id === gid && u.xp > me).length + 1; },
    async top(gid, period, from, limit = 10) {
      if (period === 'all') return [...users.values()].filter((u) => u.guild_id === gid && u.xp > 0).sort((a, b) => b.xp - a.xp).slice(0, limit).map((u) => ({ user_id: u.user_id, seconds: u.seconds, xp: u.xp }));
      const sums = new Map();
      for (const d of daily.values()) if (d.guild_id === gid && d.day >= from) { const s = sums.get(d.user_id) || { user_id: d.user_id, seconds: 0, xp: 0 }; s.seconds += d.seconds; s.xp += d.xp; sums.set(d.user_id, s); }
      return [...sums.values()].sort((a, b) => b.xp - a.xp).slice(0, limit);
    },
    async guildSeconds(gid, from) { let s = 0; for (const d of daily.values()) if (d.guild_id === gid && d.day >= from) s += d.seconds; return s; },
    async weekUsers(gid, from, minSec) {
      const sums = new Map(); for (const d of daily.values()) if (d.guild_id === gid && d.day >= from) sums.set(d.user_id, (sums.get(d.user_id) || 0) + d.seconds);
      return [...sums].filter(([, s]) => s >= minSec).map(([u]) => u);
    },
    async rangeTop(gid, from, to, limit = 10) {
      const sums = new Map();
      for (const d of daily.values()) if (d.guild_id === gid && d.day >= from && d.day < to) { const s = sums.get(d.user_id) || { user_id: d.user_id, seconds: 0, xp: 0 }; s.seconds += d.seconds; s.xp += d.xp; sums.set(d.user_id, s); }
      return [...sums.values()].sort((a, b) => b.xp - a.xp).slice(0, limit);
    },
    async rangeSeconds(gid, from, to) { let s = 0; for (const d of daily.values()) if (d.guild_id === gid && d.day >= from && d.day < to) s += d.seconds; return s; },
    async userDays(gid, uid, from, to) { return [...daily.values()].filter((d) => d.guild_id === gid && d.user_id === uid && d.day >= from && d.day < to).sort((a, b) => (a.day < b.day ? -1 : 1)).map((d) => JSON.parse(JSON.stringify(d))); },
    async channelTop(gid, from, to, limit = 10) {
      const sums = {};
      for (const d of daily.values()) if (d.guild_id === gid && d.day >= from && d.day < to) for (const [k, v] of Object.entries(d.chsec || {})) sums[k] = (sums[k] || 0) + v;
      return Object.entries(sums).map(([channel_id, seconds]) => ({ channel_id, seconds })).sort((a, b) => b.seconds - a.seconds).slice(0, limit);
    },
    async deleteUser(gid, uid) { users.delete(uk(gid, uid)); for (const k of [...daily.keys()]) if (k.startsWith(`${gid}:${uid}:`)) daily.delete(k); },
  };
}

/* ------------------------------------------------------------------ text */
const TEXT = {
  en: {
    me_title: '🎙️ Voice profile • {name}', level: 'Level', xp: 'XP', time: 'Total time', today: 'Today', streak: 'Streak', rank: 'Server rank',
    streak_v: '{n} day(s) • best {best}', quests_h: 'Quests today', none: 'No voice activity yet. Join a voice channel with friends!',
    top_title: '🏆 Voice leaderboard • {period}', today_p: 'Today', week_p: 'This week', month_p: 'This month', all_p: 'All time', empty: 'Nobody has voice activity here yet.',
    quests_title: '🎯 Your voice quests', daily: 'Daily', weekly: 'Weekly', off: 'Voice quests are turned off on this server.',
    q_time: 'Stay {n} minutes in voice', q_friends: 'Share voice with {n} different people', q_explore: 'Visit {n} different voice channels', q_marathon: 'Stay {n} minutes this week',
    claimed: 'done ✅', reward: '+{n} coins',
    forget_ok: '✅ Your voice stats on this server were deleted.',
    disabled: 'Voice Arena is turned off on this server.',
    perm: '❌ You need the **Manage Server** permission to change these settings.',
    levelup: '🎉 {user} reached voice level **{level}**!{coins}', levelup_coins: ' (+{n} coins)',
    quest_done: '🎯 {user} completed a voice quest: **{quest}** (+{n} coins)',
    drop_title: '🎁 Mystery Drop!', drop_body: 'Be in **{channel}** and press the button within {s} seconds. First **{n}** win coins!',
    drop_btn: 'Claim', drop_ended: 'Drop ended. {winners}', drop_nobody: 'Nobody claimed it.', drop_won: '{user} +{n}',
    drop_not_in: 'You must be in that voice channel to claim.', drop_already: 'You already claimed this drop.', drop_late: 'This drop is over.', drop_win: '🎉 You got **{n}** coins!',
    goal_done: '🎊 **Weekly voice goal reached!** Everyone who took part this week gets **{n}** coins.',
    happy_on: '🔥 **Happy hour!** {m}x voice XP for {min} minutes.',
    chan_title: '📡 Busiest voice channels • {period}', chan_empty: 'No voice activity yet.',
    board_title: '🎙️ Live voice board', board_now: 'In voice now', board_top: 'Top today', board_goal: 'Weekly goal', board_empty: 'Nobody is in voice right now.', board_none: 'No activity yet today.',
  },
  tr: {
    me_title: '🎙️ Ses profili • {name}', level: 'Seviye', xp: 'XP', time: 'Toplam süre', today: 'Bugün', streak: 'Seri', rank: 'Sunucu sırası',
    streak_v: '{n} gün • en iyi {best}', quests_h: 'Bugünkü görevler', none: 'Henüz ses aktivitesi yok. Arkadaşlarınla bir ses kanalına gir!',
    top_title: '🏆 Ses sıralaması • {period}', today_p: 'Bugün', week_p: 'Bu hafta', month_p: 'Bu ay', all_p: 'Tüm zamanlar', empty: 'Burada henüz kimsenin ses aktivitesi yok.',
    quests_title: '🎯 Ses görevlerin', daily: 'Günlük', weekly: 'Haftalık', off: 'Bu sunucuda ses görevleri kapalı.',
    q_time: 'Seste {n} dakika kal', q_friends: '{n} farklı kişiyle seste ol', q_explore: '{n} farklı ses kanalına gir', q_marathon: 'Bu hafta {n} dakika seste kal',
    claimed: 'tamam ✅', reward: '+{n} coin',
    forget_ok: '✅ Bu sunucudaki ses istatistiklerin silindi.',
    disabled: 'Voice Arena bu sunucuda kapalı.',
    perm: '❌ Bu ayarları değiştirmek için **Sunucuyu Yönet** yetkisi gerekir.',
    levelup: '🎉 {user} ses seviyesi **{level}** oldu!{coins}', levelup_coins: ' (+{n} coin)',
    quest_done: '🎯 {user} bir ses görevini tamamladı: **{quest}** (+{n} coin)',
    drop_title: '🎁 Gizemli Hediye!', drop_body: '**{channel}** kanalında ol ve {s} saniye içinde düğmeye bas. İlk **{n}** kişi coin kazanır!',
    drop_btn: 'Al', drop_ended: 'Hediye bitti. {winners}', drop_nobody: 'Kimse almadı.', drop_won: '{user} +{n}',
    drop_not_in: 'Almak için o ses kanalında olmalısın.', drop_already: 'Bu hediyeyi zaten aldın.', drop_late: 'Bu hediye bitti.', drop_win: '🎉 **{n}** coin kazandın!',
    goal_done: '🎊 **Haftalık ses hedefi tamam!** Bu hafta katılan herkes **{n}** coin kazandı.',
    happy_on: '🔥 **Mutlu saat!** {min} dakika boyunca {m}x ses XP.',
    chan_title: '📡 En hareketli ses kanalları • {period}', chan_empty: 'Henüz ses aktivitesi yok.',
    board_title: '🎙️ Canlı ses panosu', board_now: 'Şu an seste', board_top: 'Bugünün lideri', board_goal: 'Haftalık hedef', board_empty: 'Şu an seste kimse yok.', board_none: 'Bugün henüz aktivite yok.',
  },
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));
export const t = (lang, key, vars) => fill((TEXT[lang] || TEXT.en)[key] ?? TEXT.en[key] ?? key, vars);
export { TEXT };

/* ------------------------------------------------------------------ install */
export async function install(G, { store: injected, now = () => Date.now(), rng = Math.random, tickMs = TICK_MS, autoStart = true } = {}) {
  const { client } = G;
  const store = injected || pgStore(G.sql);
  await store.init();
  const premium = G.premium;
  if (!premium) throw new Error('voice: premium module must be installed first');
  G.CATEGORIES.voice = G.CATEGORIES.voice || { label: G.tup('Voice', 'Ses'), emoji: '🎙️', description: G.tup('Voice Arena: XP, quests, drops and leaderboards for voice channels', 'Voice Arena: ses kanalları için XP, görev, hediye ve sıralama') };
  const sw = { key: 'voice_enabled', category: 'voice', label: 'Voice Arena', description: 'Turn the Voice Arena (voice XP, quests, drops, leaderboards) on or off.', type: 'boolean', default: true, scope: 'both' };
  if (!G.byKey[sw.key]) { G.SETTINGS.push(sw); G.byKey[sw.key] = sw; }

  const getLang = async (gid) => { try { return (await G.get(gid, 'language')) === 'tr' ? 'tr' : 'en'; } catch { return 'en'; } };
  const cfgCache = new Map();
  const api = {
    store, premium, G, rng, now, getLang,
    async cfg(gid) { if (!cfgCache.has(gid)) cfgCache.set(gid, withDefaults(await store.getConfig(gid))); return cfgCache.get(gid); },
    async update(gid, fn) { const c = JSON.parse(JSON.stringify(await api.cfg(gid))); fn(c); cfgCache.set(gid, c); await store.setConfig(gid, c); return c; },
    async enabledIn(gid) { try { const v = await G.get(gid, 'voice_enabled'); return !(v === false || v === 'false'); } catch { return true; } },
    /** Effective drop settings (custom values are a premium feature). */
    async dropCfg(gid) { const c = await api.cfg(gid); return (await premium.has(gid, 'voice_drop_custom')) ? c.drops : { ...c.drops, everyMin: DEFAULTS.drops.everyMin, min: DEFAULTS.drops.min, max: DEFAULTS.drops.max }; },
    async questCfg(gid) { const c = await api.cfg(gid); const extras = await premium.has(gid, 'voice_extra_quests'); return { cfg: extras ? c : merge(c, { quests: { time: DEFAULTS.quests.time, friends: DEFAULTS.quests.friends } }), extras }; },
    guildDay: (c) => dayKey(now(), c.tzOffset), guildWeek: (c) => weekKey(now(), c.tzOffset),
    pg: !injected,
    /** Extension points used by the clan war, rooms, games and wrapped modules. */
    hooks: { tick: [] },
    forgetHooks: [], // extensions add (gid, uid) => Promise to wipe their own per-user data
    stops: [],
    subs: new Map(),
    sections: [],
    registerSub(name, def) { api.subs.set(name, def); },
    registerSection(sec) { api.sections.push(sec); },
  };

  const statesOf = (guild) => [...guild.voiceStates.cache.values()].map((vs) => ({
    userId: vs.id, channelId: vs.channelId, deaf: !!(vs.selfDeaf || vs.serverDeaf), mute: !!(vs.selfMute || vs.serverMute),
    bot: !!(vs.member?.user?.bot ?? client.users?.cache?.get(vs.id)?.bot),
  }));
  api.statesOf = statesOf;

  const announce = async (guild, cfg, payload) => {
    const ch = cfg.announceChannel && guild.channels.cache.get(cfg.announceChannel);
    if (ch?.isTextBased?.()) await ch.send({ allowedMentions: { users: payload.users || [] }, ...payload.msg }).catch(() => {});
  };
  api.announce = announce;

  /* ---------------- engine ---------------- */
  let prev = new Map(); // `${gid}:${uid}:${channelId}` -> true (eligible on the previous tick)
  let lastTick = now() - tickMs;
  let tickCount = 0;
  const drops = new Map();

  async function creditUser(guild, cfg, lang, uid, channelId, peers, dt, mult) {
    const gid = guild.id;
    const u0 = await store.getUser(gid, uid);
    const cap = await premium.value(gid, 'voice_streak_cap');
    const streakBonus = Math.min(cap, (u0?.streak || 0) * 2) / 100;
    const sec = Math.round(dt);
    const xp = Math.max(1, Math.round((sec / 60) * cfg.xpPerMinute * mult * (1 + streakBonus)));
    const day = api.guildDay(cfg), week = api.guildWeek(cfg);
    const res = await store.addUsage(gid, uid, { day, week, sec, xp, peers, chans: [channelId], chsec: { [channelId]: sec }, psec: Object.fromEntries(peers.map((p) => [p, sec])) });

    // daily streak: the day counts once the user passes streakMinutes
    const before = res.daily.seconds - sec;
    if (before < cfg.streakMinutes * 60 && res.daily.seconds >= cfg.streakMinutes * 60) {
      const last = res.user.last_day;
      const streak = last === day ? res.user.streak : last === yesterdayOf(day) ? res.user.streak + 1 : 1;
      await store.setStreak(gid, uid, streak, Math.max(streak, res.user.best_streak), day);
      res.user.streak = streak;
    }

    // level ups
    const lv0 = levelOf(res.prevXp), lv1 = levelOf(res.user.xp);
    if (lv1 > lv0) {
      let coins = 0;
      for (let l = lv0 + 1; l <= lv1; l++) coins += cfg.levelCoins * l;
      if (coins > 0) await G.pay(gid, uid, coins);
      for (const r of cfg.rewards) if (r.level > lv0 && r.level <= lv1) {
        try { const m = await guild.members.fetch(uid); await m.roles.add(r.roleId, 'Voice level reward'); } catch { /* missing permission or role */ }
      }
      await announce(guild, cfg, { users: [uid], msg: { content: t(lang, 'levelup', { user: `<@${uid}>`, level: lv1, coins: coins ? t(lang, 'levelup_coins', { n: coins }) : '' }) } });
    }

    // quests
    const { cfg: qcfg, extras } = await api.questCfg(gid);
    const list = questList(qcfg, { dailySec: res.daily.seconds, peers: res.daily.peers.length, chans: res.daily.chans.length, weekSec: res.user.week_seconds, claimed: res.daily.claimed, weekClaimed: res.user.week_claimed }, extras);
    for (const q of list) {
      if (!q.done || q.claimed) continue;
      const ok = q.scope === 'weekly' ? await store.claimWeekly(gid, uid, week) : await store.claimDaily(gid, uid, day, q.key);
      if (!ok) continue;
      await G.pay(gid, uid, q.coins);
      await announce(guild, cfg, { users: [uid], msg: { content: t(lang, 'quest_done', { user: `<@${uid}>`, quest: t(lang, `q_${q.key}`, { n: q.target }), n: q.coins }) } });
    }
  }

  async function tickGuild(guild, dt, nowMs, nextPrev) {
    const gid = guild.id;
    if (!(await api.enabledIn(gid))) return;
    const cfg = await api.cfg(gid);
    if (!cfg.enabled) return;
    const lang = await getLang(gid);
    const groups = guild.voiceStates?.cache?.size ? eligibleGroups(statesOf(guild), cfg, guild.afkChannelId) : new Map();
    if (groups.size) {
      const mult = happyMult(cfg, nowMs, await premium.has(gid, 'voice_happy_schedule'));
      for (const [channelId, users] of groups) {
        for (const uid of users) {
          const key = `${gid}:${uid}:${channelId}`;
          nextPrev.set(key, true);
          if (!prev.has(key)) continue; // must have been eligible on two ticks in a row
          try { await creditUser(guild, cfg, lang, uid, channelId, users.filter((x) => x !== uid), dt, mult); } catch (e) { console.error('[voice] credit', e?.message || e); }
        }
      }
      // mystery drop
      const dc = await api.dropCfg(gid);
      if (cfg.drops.enabled) {
        const best = [...groups].sort((a, b) => b[1].length - a[1].length)[0];
        if (best[1].length >= dc.minUsers && rng() < (dt / 60) / dc.everyMin) await spawnDrop(guild, cfg, lang, dc, best[0]);
      }
    }
    if (tickCount % 5 === 0) await checkGoal(guild, cfg, lang);
    if (cfg.board.channelId) await updateBoard(guild, cfg, lang, groups).catch(() => {});
    // clan war, duels, rooms, wrapped ...
    const ctx = { guild, gid, cfg: await api.cfg(gid), lang, groups, dt, nowMs, tickCount };
    for (const h of api.hooks.tick) { try { await h(ctx); } catch (e) { console.error('[voice] hook', e?.message || e); } }
  }

  async function tick(nowMs = now()) {
    const dt = Math.min(120, Math.max(30, (nowMs - lastTick) / 1000));
    lastTick = nowMs; tickCount++;
    const nextPrev = new Map();
    for (const guild of client.guilds.cache.values()) {
      try { await tickGuild(guild, dt, nowMs, nextPrev); } catch (e) { console.error('[voice] tick', guild.id, e?.message || e); }
    }
    prev = nextPrev;
  }

  /* ---------------- mystery drops ---------------- */
  async function spawnDrop(guild, cfg, lang, dc, channelId) {
    const channel = guild.channels.cache.get(channelId);
    const target = (cfg.announceChannel && guild.channels.cache.get(cfg.announceChannel)) || channel;
    if (!target?.isTextBased?.()) return;
    const id = Math.random().toString(36).slice(2, 10);
    const secs = 60;
    const e = (await G.embed(guild.id)).setTitle(t(lang, 'drop_title')).setDescription(t(lang, 'drop_body', { channel: `<#${channelId}>`, s: secs, n: cfg.drops.winners }));
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`vd:${id}`).setStyle(ButtonStyle.Success).setEmoji('🎁').setLabel(t(lang, 'drop_btn')));
    let msg;
    try { msg = await target.send({ embeds: [e], components: [row] }); } catch { return; }
    const drop = { id, gid: guild.id, channelId, won: new Map(), min: dc.min, max: dc.max, winners: cfg.drops.winners, until: now() + secs * 1000, lang };
    drops.set(id, drop);
    const timer = setTimeout(async () => {
      drops.delete(id);
      const winners = [...drop.won].map(([u, n]) => t(lang, 'drop_won', { user: `<@${u}>`, n })).join(', ') || t(lang, 'drop_nobody');
      const done = (await G.embed(guild.id)).setTitle(t(lang, 'drop_title')).setDescription(t(lang, 'drop_ended', { winners }));
      await msg.edit({ embeds: [done], components: [], allowedMentions: { parse: [] } }).catch(() => {});
    }, secs * 1000);
    timer.unref?.();
    drop.timer = timer;
  }
  api.spawnDrop = spawnDrop; api.drops = drops;

  async function claimDrop(i) {
    const id = i.customId.split(':')[1];
    const d = drops.get(id);
    const lang = await getLang(i.guildId);
    const eph = (c) => i.reply({ content: c, flags: MessageFlags.Ephemeral });
    if (!d || now() > d.until || d.won.size >= d.winners) return eph(t(lang, 'drop_late'));
    if (d.won.has(i.user.id)) return eph(t(lang, 'drop_already'));
    const guild = client.guilds.cache.get(d.gid);
    const vs = guild?.voiceStates?.cache?.get(i.user.id);
    if (!vs || vs.channelId !== d.channelId) return eph(t(lang, 'drop_not_in'));
    const amount = d.min + Math.floor(rng() * (d.max - d.min + 1));
    d.won.set(i.user.id, amount);
    await G.pay(d.gid, i.user.id, amount);
    return eph(t(lang, 'drop_win', { n: amount }));
  }

  /* ---------------- weekly goal ---------------- */
  async function checkGoal(guild, cfg, lang) {
    if (!cfg.goal.hours) return;
    const week = api.guildWeek(cfg);
    if (cfg.goal.paidWeek === week) return;
    const total = await store.guildSeconds(guild.id, week);
    if (total < cfg.goal.hours * 3600) return;
    await api.update(guild.id, (c) => { c.goal.paidWeek = week; });
    for (const uid of await store.weekUsers(guild.id, week, 600)) await G.pay(guild.id, uid, cfg.goal.coins).catch(() => {});
    await announce(guild, cfg, { msg: { content: t(lang, 'goal_done', { n: cfg.goal.coins }) } });
  }

  /* ---------------- live board ---------------- */
  const boardHash = new Map();
  async function boardPayload(guild, cfg, lang, groups) {
    const gid = guild.id;
    const nowLines = [...groups].sort((a, b) => b[1].length - a[1].length).slice(0, 8)
      .map(([ch, users]) => `🔊 **${guild.channels.cache.get(ch)?.name || ch}** • ${users.length}\n${users.slice(0, 6).map((u) => `<@${u}>`).join(' ')}`);
    const top = await store.top(gid, 'today', api.guildDay(cfg), 5);
    const e = (await G.embed(gid)).setTitle(t(lang, 'board_title'))
      .addFields(
        { name: t(lang, 'board_now'), value: nowLines.join('\n') || t(lang, 'board_empty') },
        { name: t(lang, 'board_top'), value: top.map((r, k) => `${k + 1}. <@${r.user_id}> • ${fmtDur(r.seconds)}`).join('\n') || t(lang, 'board_none') },
      );
    if (cfg.goal.hours) {
      const done = await store.guildSeconds(gid, api.guildWeek(cfg));
      e.addFields({ name: t(lang, 'board_goal'), value: `${bar(done / (cfg.goal.hours * 3600))} ${Math.floor(done / 3600)}/${cfg.goal.hours} h` });
    }
    return { embeds: [e], allowedMentions: { parse: [] } };
  }
  async function updateBoard(guild, cfg, lang, groups) {
    const b = cfg.board;
    if (!b.channelId) return;
    const ch = guild.channels.cache.get(b.channelId);
    if (!ch?.isTextBased?.()) return;
    const payload = await boardPayload(guild, cfg, lang, groups ?? eligibleGroups(statesOf(guild), cfg, guild.afkChannelId));
    const hash = JSON.stringify(payload.embeds[0].toJSON());
    if (b.messageId && boardHash.get(guild.id) === hash) return;
    let msg = null;
    if (b.messageId) msg = await ch.messages.fetch(b.messageId).catch(() => null);
    if (msg) await msg.edit(payload).catch(() => {});
    else { const sent = await ch.send(payload).catch(() => null); if (sent) await api.update(guild.id, (c) => { c.board.messageId = sent.id; }); }
    boardHash.set(guild.id, hash);
  }
  api.updateBoard = async (guild) => { const cfg = await api.cfg(guild.id); boardHash.delete(guild.id); await updateBoard(guild, cfg, await getLang(guild.id)); };

  /* ---------------- commands ---------------- */
  const periodFrom = (cfg, period) => ({ today: api.guildDay(cfg), week: api.guildWeek(cfg), month: monthKey(now(), cfg.tzOffset), all: '' })[period];

  async function topPayload(gid, period, lang) {
    const cfg = await api.cfg(gid);
    const rows = await store.top(gid, period, periodFrom(cfg, period), 10);
    const medals = ['🥇', '🥈', '🥉'];
    const e = (await G.embed(gid)).setTitle(t(lang, 'top_title', { period: t(lang, `${period}_p`) }))
      .setDescription(rows.map((r, k) => `${medals[k] || `**${k + 1}.**`} <@${r.user_id}> • ${fmtDur(r.seconds)} • ${r.xp.toLocaleString('en-US')} XP`).join('\n') || t(lang, 'empty'));
    const row = new ActionRowBuilder().addComponents(['today', 'week', 'month', 'all'].map((p) =>
      new ButtonBuilder().setCustomId(`vt:${p}`).setStyle(p === period ? ButtonStyle.Primary : ButtonStyle.Secondary).setLabel(t(lang, `${p}_p`)).setDisabled(p === period)));
    return { embeds: [e], components: [row], allowedMentions: { parse: [] } };
  }

  async function questsEmbed(gid, uid, lang) {
    const { cfg, extras } = await api.questCfg(gid);
    if (!cfg.quests.enabled) return { content: t(lang, 'off') };
    const day = api.guildDay(cfg), week = api.guildWeek(cfg);
    const d = await store.getDaily(gid, uid, day);
    const u = await store.getUser(gid, uid);
    const list = questList(cfg, { dailySec: d.seconds, peers: d.peers.length, chans: d.chans.length, weekSec: u?.week_key === week ? u.week_seconds : 0, claimed: d.claimed, weekClaimed: !!(u?.week_key === week && u.week_claimed) }, extras);
    const line = (q) => `${q.claimed ? '✅' : q.done ? '🎁' : '▫️'} ${t(lang, `q_${q.key}`, { n: q.target })}\n${bar(q.cur / q.target)} ${Math.min(q.cur, q.target)}/${q.target} • ${q.claimed ? t(lang, 'claimed') : t(lang, 'reward', { n: q.coins })}`;
    const e = (await G.embed(gid)).setTitle(t(lang, 'quests_title'))
      .addFields({ name: t(lang, 'daily'), value: list.filter((q) => q.scope === 'daily').map(line).join('\n\n') || '—' });
    const weekly = list.filter((q) => q.scope === 'weekly');
    if (weekly.length) e.addFields({ name: t(lang, 'weekly'), value: weekly.map(line).join('\n\n') });
    return { embeds: [e] };
  }

  async function meEmbed(gid, user, lang) {
    const cfg = await api.cfg(gid);
    const u = await store.getUser(gid, user.id);
    if (!u) return { content: t(lang, 'none'), flags: MessageFlags.Ephemeral };
    const d = await store.getDaily(gid, user.id, api.guildDay(cfg));
    const lv = levelOf(u.xp), lo = xpFor(lv), hi = xpFor(lv + 1);
    const { cfg: qcfg, extras } = await api.questCfg(gid);
    const week = api.guildWeek(cfg);
    const ql = questList(qcfg, { dailySec: d.seconds, peers: d.peers.length, chans: d.chans.length, weekSec: u.week_key === week ? u.week_seconds : 0, claimed: d.claimed, weekClaimed: u.week_key === week && u.week_claimed }, extras);
    const e = (await G.embed(gid)).setTitle(t(lang, 'me_title', { name: user.displayName || user.username }))
      .setThumbnail(user.displayAvatarURL?.() || null)
      .addFields(
        { name: t(lang, 'level'), value: `**${lv}**\n${bar((u.xp - lo) / (hi - lo))} ${(u.xp - lo).toLocaleString('en-US')}/${(hi - lo).toLocaleString('en-US')} XP`, inline: false },
        { name: t(lang, 'xp'), value: u.xp.toLocaleString('en-US'), inline: true },
        { name: t(lang, 'time'), value: fmtDur(u.seconds), inline: true },
        { name: t(lang, 'today'), value: fmtDur(d.seconds), inline: true },
        { name: t(lang, 'streak'), value: `🔥 ${t(lang, 'streak_v', { n: u.streak, best: u.best_streak })}`, inline: true },
        { name: t(lang, 'rank'), value: `#${await store.rank(gid, user.id)}`, inline: true },
      );
    if (ql.length) e.addFields({ name: t(lang, 'quests_h'), value: `${ql.filter((q) => q.scope === 'daily' && (q.claimed || q.done)).length}/${ql.filter((q) => q.scope === 'daily').length}`, inline: true });
    return { embeds: [e], allowedMentions: { parse: [] } };
  }

  async function channelsEmbed(gid, lang) {
    const cfg = await api.cfg(gid);
    const rows = await store.channelTop(gid, api.guildWeek(cfg), '9999-12-31', 8);
    const guild = client.guilds.cache.get(gid);
    const max = rows[0]?.seconds || 1;
    const e = (await G.embed(gid)).setTitle(t(lang, 'chan_title', { period: t(lang, 'week_p') }))
      .setDescription(rows.map((r, k) => `**${k + 1}.** <#${r.channel_id}> • ${fmtDur(r.seconds)}\n${bar(r.seconds / max, 12)}`).join('\n\n') || t(lang, 'chan_empty'));
    void guild;
    return { embeds: [e] };
  }
  api.channelsEmbed = channelsEmbed;

  // extension modules add their own subcommands, settings sections and tick hooks
  await installClans(api, { t, fmtDur, bar, dayKey, weekKey, nextMonthKey, monthKey, levelOf, merge });
  // Website dashboard (dashboard-modules.mjs): the same settings as /voice setup.
  (globalThis.__dashHooks ||= {}).voice = { cfg: (gid) => api.cfg(gid), update: (gid, fn) => api.update(gid, fn), enabledIn: (gid) => api.enabledIn(gid) };
  await installRooms(api, { fmtDur, bar });
  await installGames(api, { fmtDur });
  await installWrapped(api, { fmtDur, bar, dayKey, monthKey, nextMonthKey, prevMonthKey, levelOf, xpFor });

  const builder = new SlashCommandBuilder().setName('voice').setDescription('Voice Arena: levels, streaks, quests, clan wars, rooms and games for voice channels')
    .addSubcommand((s) => s.setName('me').setDescription('Your voice profile card').addUserOption((o) => o.setName('user').setDescription('Look at someone else')))
    .addSubcommand((s) => s.setName('top').setDescription('Voice leaderboard').addStringOption((o) => o.setName('period').setDescription('Time range (default: this week)')
      .addChoices({ name: 'Today', value: 'today' }, { name: 'This week', value: 'week' }, { name: 'This month', value: 'month' }, { name: 'All time', value: 'all' })))
    .addSubcommand((s) => s.setName('channels').setDescription('The busiest voice channels this week'))
    .addSubcommand((s) => s.setName('quests').setDescription('Your daily and weekly voice quests'));
  for (const [name, def] of api.subs) builder.addSubcommand((s) => def.build(s.setName(name)));
  builder.addSubcommand((s) => s.setName('settings').setDescription('Admins: open the Voice Arena settings menu'))
    .addSubcommand((s) => s.setName('forget').setDescription('Delete your voice stats on this server'));

  G.def({
    data: builder,
    slashOnly: true,
    async execute(i) {
      const sub = i.options.getSubcommand();
      const gid = i.guildId;
      if (!gid) return;
      const lang = await getLang(gid);
      if (sub === 'settings') return api.openPanel(i, lang);
      if (api.subs.has(sub)) return api.subs.get(sub).run(i, lang);
      await i.deferReply({ flags: sub === 'forget' ? MessageFlags.Ephemeral : undefined });
      if (!(await api.enabledIn(gid)) || !(await api.cfg(gid)).enabled) return i.editReply(t(lang, 'disabled'));
      if (sub === 'me') {
        const u = i.options.getUser('user') || i.user; const m = i.options.getMember?.('user');
        const card = await api.profileCard?.(i.guild || client.guilds.cache.get(gid), m || u, lang);
        if (card) return i.editReply(card);
        return i.editReply(await meEmbed(gid, m || u, lang).then((p) => { delete p.flags; return p; }));
      }
      if (sub === 'top') return i.editReply(await topPayload(gid, i.options.getString('period') || 'week', lang));
      if (sub === 'channels') return i.editReply(await channelsEmbed(gid, lang));
      if (sub === 'quests') return i.editReply(await questsEmbed(gid, i.user.id, lang));
      if (sub === 'forget') { await store.deleteUser(gid, i.user.id); for (const h of api.forgetHooks) await Promise.resolve(h(gid, i.user.id)).catch(() => {}); return i.editReply(t(lang, 'forget_ok')); }
    },
  });

  installPanel(G, api, { t, TEXT, DEFAULTS, clamp });

  client.on('interactionCreate', async (i) => {
    try {
      if (i.isButton?.() && i.customId.startsWith('vt:')) {
        await i.deferUpdate();
        return void await i.editReply(await topPayload(i.guildId, i.customId.split(':')[1], await getLang(i.guildId)));
      }
      if (i.isButton?.() && i.customId.startsWith('vd:')) return void await claimDrop(i);
    } catch (e) { console.error('[voice]', e); }
  });

  let timer = null;
  api.tick = tick;
  api.start = () => { timer = setInterval(() => { tick().catch((e) => console.error('[voice] tick', e)); }, tickMs); timer.unref?.(); };
  api.stop = () => { if (timer) clearInterval(timer); for (const d of drops.values()) clearTimeout(d.timer); for (const f of api.stops) { try { f(); } catch { /* ignore */ } } };
  api.meEmbed = meEmbed; api.questsEmbed = questsEmbed; api.topPayload = topPayload; api.claimDrop = claimDrop; api.checkGoal = checkGoal;
  if (autoStart) api.start();
  return api;
}
