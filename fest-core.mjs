// Winter Fest — the rules of the New Year festival, as pure functions (no Discord, no database), so they are easy to test.
// SP ("snow points") is the festival currency: it makes the festival level, feeds the team race and builds the giant snowman.

/* ------------------------------------------------------------------ season */
export const SEASON_START = process.env.FEST_START || '2026-12-01';
export const SEASON_END = process.env.FEST_END || '2027-01-10';
export const NEW_YEAR_DAY = '2027-01-01';
export const NEW_YEAR_LABEL = '2027';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
/** Calendar day (YYYY-MM-DD) in a server whose clock is `tz` hours from UTC. */
export const dayKey = (now, tz = 3) => ymd(new Date(now + tz * 3600_000));
export const inSeason = (now, tz = 3, force = process.env.FEST_FORCE) => force === 'on' || (force !== 'off' && dayKey(now, tz) >= SEASON_START && dayKey(now, tz) <= SEASON_END);
/** The instant (ms) the new year starts on a server clock `tz` hours from UTC. */
export const newYearAt = (tz = 3) => Date.parse(`${NEW_YEAR_DAY}T00:00:00Z`) - tz * 3600_000;
/** Advent door number for a day: Dec 1..31 = 1..31, Jan 1 = 32, anything else = 0. */
export function doorOf(day) {
  if (day === NEW_YEAR_DAY) return 32;
  const m = /^2026-12-(\d\d)$/.exec(day);
  return m ? Number(m[1]) : 0;
}
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));
export const bar = (frac, n = 10) => { const f = Math.round(clamp(frac, 0, 1) * n); return '▰'.repeat(f) + '▱'.repeat(n - f); };
export const num = (n) => Number(n || 0).toLocaleString('en-US');
const hash = (s) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const pickOf = (arr, rng) => arr[Math.floor(rng() * arr.length) % arr.length];
const between = (lo, hi, rng) => lo + Math.floor(rng() * (hi - lo + 1));

/* ------------------------------------------------------------------ festival level */
export const MAX_LEVEL = 40;
/** Total SP needed to reach `level` (level 1 = 100, every next level asks 25 more than the one before). */
export const spFor = (level) => (level <= 0 ? 0 : 100 * level + (25 * level * (level - 1)) / 2);
export function levelOf(sp) {
  let l = 0;
  while (l < MAX_LEVEL && sp >= spFor(l + 1)) l++;
  return l;
}
export function progress(sp) {
  const level = levelOf(sp), max = level >= MAX_LEVEL;
  const from = spFor(level), to = max ? from : spFor(level + 1);
  return { level, max, into: sp - from, need: max ? 0 : to - from, frac: max ? 1 : (sp - from) / (to - from), next: max ? null : to };
}
export const levelCoins = (level) => 50 * level;

// [from level, emoji, en, tr]
export const TITLES = [
  [0, '🌨️', 'Cold Visitor', 'Üşüyen Ziyaretçi'],
  [1, '❄️', 'Snowflake', 'Kar Tanesi'],
  [5, '⚪', 'Snowball', 'Kartopu'],
  [10, '🧝', 'Elf', 'Elf'],
  [15, '🍪', 'Gingerbread', 'Zencefilli Kurabiye'],
  [20, '🦌', 'Reindeer', 'Ren Geyiği'],
  [25, '⛄', 'Snowman', 'Kardan Adam'],
  [30, '🎅', "Santa's Helper", "Noel Baba'nın Yardımcısı"],
  [35, '👑', 'Frost King', 'Buz Kralı'],
  [40, '🎆', 'New Year Legend', 'Yılbaşı Efsanesi'],
];
export function titleOf(level, lang = 'en') {
  let t = TITLES[0];
  for (const x of TITLES) if (level >= x[0]) t = x;
  return { emoji: t[1], name: lang === 'tr' ? t[3] : t[2], from: t[0] };
}

/* ------------------------------------------------------------------ teams */
export const TEAMS = {
  santa: { emoji: '🎅', en: 'Team Santa', tr: 'Noel Baba Takımı', color: 0xe5484d },
  elf: { emoji: '🧝', en: 'Team Elf', tr: 'Elf Takımı', color: 0x3ddc84 },
  frost: { emoji: '⛄', en: 'Team Frost', tr: 'Buz Takımı', color: 0x5aa9ff },
};
export const TEAM_KEYS = Object.keys(TEAMS);
export const teamName = (k, lang) => (TEAMS[k] ? `${TEAMS[k].emoji} ${lang === 'tr' ? TEAMS[k].tr : TEAMS[k].en}` : '—');
export const SWITCH_COOLDOWN_MS = 24 * 3600_000;

/* ------------------------------------------------------------------ earning SP */
export const CHAT = { cooldownMs: 45_000, min: 4, max: 8, dailyCap: 400 };
export const chatReward = (rng = Math.random) => between(CHAT.min, CHAT.max, rng);

/* ------------------------------------------------------------------ advent calendar */
/** Reward for opening a door. Christmas Eve, Christmas, New Year's Eve and New Year's Day are the big ones. */
export function adventReward(door) {
  const mult = { 24: 2, 25: 3, 31: 3, 32: 5 }[door] || 1;
  return { coins: (100 + 20 * door) * mult, sp: (40 + 4 * door) * mult, big: mult > 1 };
}
/** Extra coins/SP for opening doors on consecutive days. */
export const adventStreakBonus = (streak) => (streak >= 3 ? { coins: Math.min(500, streak * 25), sp: Math.min(150, streak * 8) } : { coins: 0, sp: 0 });

/* ------------------------------------------------------------------ daily quests */
export const QUESTS = {
  chat: { target: 25, coins: 120, sp: 40, emoji: '💬' },
  snow: { target: 3, coins: 100, sp: 40, emoji: '❄️' },
  drop: { target: 1, coins: 100, sp: 40, emoji: '🎁' },
  advent: { target: 1, coins: 80, sp: 30, emoji: '🗓️' },
  wish: { target: 1, coins: 80, sp: 30, emoji: '🌟' },
  gift: { target: 1, coins: 120, sp: 50, emoji: '💝' },
};
export const MEGA = { coins: 250, sp: 120 };
/** Three quests for a day: chatting is always one, the other two rotate (the same for everyone on the same day). */
export function dailyQuests(day) {
  const rest = Object.keys(QUESTS).filter((k) => k !== 'chat');
  const a = hash(day) % rest.length;
  let b = hash(`${day}!`) % rest.length;
  if (b === a) b = (b + 1) % rest.length;
  return ['chat', rest[a], rest[b]];
}

/* ------------------------------------------------------------------ snowballs */
export const SNOWBALL = { cooldownMs: 25_000, dailySpCap: 200 };
// Chances add up to 1: hit, crit (double), miss, dodge, boomerang (hits yourself), grinch (steals the ball)
const ODDS = [['hit', 0.52], ['crit', 0.1], ['miss', 0.18], ['dodge', 0.1], ['boomerang', 0.06], ['grinch', 0.04]];
export const SNOW_SP = { hit: 6, crit: 15, miss: 1, dodge: 2, boomerang: 0, grinch: 0 };
export function throwOutcome(rng = Math.random) {
  let r = rng();
  for (const [k, p] of ODDS) { if (r < p) return k; r -= p; }
  return 'hit';
}

/* ------------------------------------------------------------------ gift drops */
export const DROP = { everyMin: 40, jitter: 0.25, windowMs: 10 * 60_000, minMessages: 6, minUsers: 2, lifeMs: 3 * 60_000 };
export function rollDrop(rng = Math.random) {
  const r = rng();
  if (r < 0.03) return { rarity: 'legendary', coins: between(500, 1000, rng), sp: 200 };
  if (r < 0.2) return { rarity: 'rare', coins: between(150, 300, rng), sp: 60 };
  return { rarity: 'common', coins: between(30, 80, rng), sp: 20 };
}
export const RARITY = { common: { emoji: '🎁', en: 'Gift', tr: 'Hediye' }, rare: { emoji: '💎', en: 'Rare gift', tr: 'Nadir hediye' }, legendary: { emoji: '🌟', en: 'LEGENDARY gift', tr: 'EFSANE hediye' } };
/** Next drop time: every `everyMin` minutes, a little random so it cannot be timed. */
export const nextDropAt = (now, everyMin = DROP.everyMin, rng = Math.random) => now + everyMin * 60_000 * (1 - DROP.jitter + rng() * 2 * DROP.jitter);

/* ------------------------------------------------------------------ giant snowman (a goal for the whole server) */
// Every 10 SP anyone earns is 1 snow. Each part is built when the server reaches the number; everyone who took part gets coins.
export const SNOWMAN = [
  { snow: 100, emoji: '⚪', en: 'the base', tr: 'gövde', coins: 60 },
  { snow: 300, emoji: '⚪', en: 'the belly', tr: 'karın', coins: 90 },
  { snow: 700, emoji: '⛄', en: 'the head', tr: 'kafa', coins: 120 },
  { snow: 1300, emoji: '🎩', en: 'a top hat', tr: 'silindir şapka', coins: 160 },
  { snow: 2000, emoji: '🥕', en: 'a carrot nose', tr: 'havuç burun', coins: 220 },
  { snow: 3000, emoji: '🧣', en: 'a scarf', tr: 'atkı', coins: 300 },
  { snow: 4500, emoji: '🎆', en: 'fireworks on top', tr: 'tepesinde havai fişek', coins: 500 },
];
export const snowOf = (rawSp) => Math.floor(rawSp / 10);
export const stagesDone = (snow) => SNOWMAN.filter((s) => snow >= s.snow).length;
export function nextStage(snow) { return SNOWMAN.find((s) => snow < s.snow) || null; }

/* ------------------------------------------------------------------ new year fireworks */
export const FIREWORKS = { durationMs: 20 * 60_000, perUserCooldownMs: 20_000, sp: 10, lateGraceMs: 6 * 3600_000, bonusTop: [150, 100, 60] };

/* ------------------------------------------------------------------ wishes */
export const WISH = { maxLen: 140, likeSp: 5, likeCapPerWish: 20 };
