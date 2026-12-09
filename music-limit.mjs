// Daily music limits. Every song that streams through YouTube costs the bot owner proxy traffic, so
// each person gets a number of songs per day and the whole bot has a daily cap too.
//   MUSIC_DAILY_LIMIT_USER    songs per person per day (default 10, 0 = unlimited)
//   MUSIC_DAILY_LIMIT_GLOBAL  songs per day across all servers (default 150, 0 = unlimited)
// Bot owners (OWNER_IDS) are not limited. Days run on UTC time; counts are kept in Postgres so a
// restart does not hand out new songs.

export const DEFAULT_USER_LIMIT = 10;
export const DEFAULT_GLOBAL_LIMIT = 150;

const num = (v, d) => { const n = Number(v); return v === undefined || v === '' || !Number.isFinite(n) || n < 0 ? d : Math.floor(n); };

export const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
/** Unix seconds of the next UTC midnight (used for Discord's <t:...> timestamps). */
export const nextReset = (ms) => Math.floor((Date.parse(dayKey(ms)) + 86400000) / 1000);

export function memoryStore() {
  const rows = new Map(); // `${day}|${user}` -> n
  return {
    async used(day, user) { return rows.get(`${day}|${user}`) || 0; },
    async total(day) { let t = 0; for (const [k, n] of rows) if (k.startsWith(`${day}|`)) t += n; return t; },
    async add(day, user, n) { rows.set(`${day}|${user}`, (rows.get(`${day}|${user}`) || 0) + n); },
    async prune(before) { for (const k of [...rows.keys()]) if (k.split('|')[0] < before) rows.delete(k); },
  };
}

export function pgStore(sql) {
  let ready = null;
  const init = () => (ready ||= sql`CREATE TABLE IF NOT EXISTS music_usage (day TEXT NOT NULL, user_id TEXT NOT NULL, n INT NOT NULL DEFAULT 0, PRIMARY KEY (day, user_id))`.catch((e) => { ready = null; throw e; }));
  return {
    async used(day, user) { await init(); return Number((await sql`SELECT n FROM music_usage WHERE day = ${day} AND user_id = ${user}`)[0]?.n || 0); },
    async total(day) { await init(); return Number((await sql`SELECT COALESCE(SUM(n), 0) AS t FROM music_usage WHERE day = ${day}`)[0]?.t || 0); },
    async add(day, user, n) {
      await init();
      await sql`INSERT INTO music_usage (day, user_id, n) VALUES (${day}, ${user}, ${n}) ON CONFLICT (day, user_id) DO UPDATE SET n = music_usage.n + ${n}`;
    },
    async prune(before) { await init(); await sql`DELETE FROM music_usage WHERE day < ${before}`; },
  };
}

/**
 * @param {{ store?: ReturnType<typeof memoryStore>, now?: () => number,
 *           env?: () => Record<string, string | undefined> }} [opts]
 */
export function createLimiter(opts = {}) {
  const store = opts.store || memoryStore();
  const now = opts.now || Date.now;
  const env = opts.env || (() => process.env);
  let pruned = '';

  const limits = () => {
    const e = env();
    return { user: num(e.MUSIC_DAILY_LIMIT_USER, DEFAULT_USER_LIMIT), global: num(e.MUSIC_DAILY_LIMIT_GLOBAL, DEFAULT_GLOBAL_LIMIT) };
  };
  const isOwner = (id) => (env().OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean).includes(String(id));

  /**
   * How many of `wanted` songs this person may still queue today.
   * @returns {Promise<{ allowed: number, reason: null | 'user' | 'global', max: number, reset: number }>}
   */
  async function check(userId, wanted) {
    const t = now();
    const day = dayKey(t);
    const reset = nextReset(t);
    const lim = limits();
    if (isOwner(userId)) return { allowed: wanted, reason: null, max: 0, reset };
    const [mine, all] = await Promise.all([store.used(day, userId), store.total(day)]);
    const userLeft = lim.user ? Math.max(0, lim.user - mine) : Infinity;
    const globalLeft = lim.global ? Math.max(0, lim.global - all) : Infinity;
    const allowed = Math.min(wanted, userLeft, globalLeft);
    if (allowed >= wanted) return { allowed: wanted, reason: null, max: lim.user, reset };
    // global is reported first: it is the one nobody can fix by waiting for their own quota
    const reason = globalLeft <= userLeft ? 'global' : 'user';
    return { allowed, reason, max: reason === 'user' ? lim.user : lim.global, reset };
  }

  /** Count songs that were really queued. */
  async function commit(userId, n) {
    if (!n || isOwner(userId)) return;
    const day = dayKey(now());
    await store.add(day, userId, n);
    if (pruned !== day) { pruned = day; store.prune(dayKey(now() - 7 * 86400000)).catch(() => {}); }
  }

  return { check, commit, limits };
}
