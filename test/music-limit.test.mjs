import { describe, expect, test } from 'bun:test';
import { createLimiter, memoryStore, pgStore, dayKey, nextReset, DEFAULT_USER_LIMIT, DEFAULT_GLOBAL_LIMIT } from '../music-limit.mjs';

const T0 = Date.parse('2026-12-09T10:00:00Z');
const limiter = (env = {}, opts = {}) => {
  const clock = { t: T0 };
  const l = createLimiter({ now: () => clock.t, env: () => env, ...opts });
  return { l, clock };
};

describe('days', () => {
  test('day key and reset time are UTC midnight', () => {
    expect(dayKey(T0)).toBe('2026-12-09');
    expect(nextReset(T0)).toBe(Date.parse('2026-12-10T00:00:00Z') / 1000);
    expect(nextReset(Date.parse('2026-12-09T23:59:59Z'))).toBe(Date.parse('2026-12-10T00:00:00Z') / 1000);
  });
});

describe('limits', () => {
  test('defaults', async () => {
    const { l } = limiter();
    expect(l.limits()).toEqual({ user: DEFAULT_USER_LIMIT, global: DEFAULT_GLOBAL_LIMIT });
  });
  test('per person: allows up to the limit, trims a bigger request, then refuses', async () => {
    const { l } = limiter({ MUSIC_DAILY_LIMIT_USER: '5', MUSIC_DAILY_LIMIT_GLOBAL: '0' });
    expect(await l.check('a', 3)).toMatchObject({ allowed: 3, reason: null });
    await l.commit('a', 3);
    expect(await l.check('a', 4)).toMatchObject({ allowed: 2, reason: 'user', max: 5 });
    await l.commit('a', 2);
    expect(await l.check('a', 1)).toMatchObject({ allowed: 0, reason: 'user', max: 5 });
    expect(await l.check('b', 5)).toMatchObject({ allowed: 5, reason: null });
  });
  test('the whole bot has a cap too, and it is the one reported when both are hit', async () => {
    const { l } = limiter({ MUSIC_DAILY_LIMIT_USER: '3', MUSIC_DAILY_LIMIT_GLOBAL: '4' });
    await l.commit('a', 3);
    expect(await l.check('b', 3)).toMatchObject({ allowed: 1, reason: 'global', max: 4 });
    await l.commit('b', 1);
    expect(await l.check('c', 1)).toMatchObject({ allowed: 0, reason: 'global' });
    expect(await l.check('a', 1)).toMatchObject({ allowed: 0, reason: 'global' });
  });
  test('0 means unlimited', async () => {
    const { l } = limiter({ MUSIC_DAILY_LIMIT_USER: '0', MUSIC_DAILY_LIMIT_GLOBAL: '0' });
    await l.commit('a', 5000);
    expect(await l.check('a', 100)).toMatchObject({ allowed: 100, reason: null });
  });
  test('bad values fall back to the defaults', () => {
    const { l } = limiter({ MUSIC_DAILY_LIMIT_USER: 'lots', MUSIC_DAILY_LIMIT_GLOBAL: '-3' });
    expect(l.limits()).toEqual({ user: DEFAULT_USER_LIMIT, global: DEFAULT_GLOBAL_LIMIT });
  });
  test('bot owners are never limited and never counted', async () => {
    const { l } = limiter({ MUSIC_DAILY_LIMIT_USER: '1', MUSIC_DAILY_LIMIT_GLOBAL: '1', OWNER_IDS: '111, 222' });
    await l.commit('222', 50);
    expect(await l.check('222', 20)).toMatchObject({ allowed: 20, reason: null });
    expect(await l.check('999', 1)).toMatchObject({ allowed: 1 }); // owner songs did not eat the global cap
  });
  test('a new UTC day starts fresh', async () => {
    const { l, clock } = limiter({ MUSIC_DAILY_LIMIT_USER: '2', MUSIC_DAILY_LIMIT_GLOBAL: '0' });
    await l.commit('a', 2);
    expect((await l.check('a', 1)).allowed).toBe(0);
    clock.t += 14 * 3600 * 1000;
    expect((await l.check('a', 2)).allowed).toBe(2);
  });
  test('old days are pruned', async () => {
    const store = memoryStore();
    await store.add('2026-11-01', 'a', 3);
    await store.add('2026-12-09', 'a', 1);
    const { l } = limiter({}, { store });
    await l.commit('a', 1);
    await new Promise((r) => setTimeout(r, 5));
    expect(await store.total('2026-11-01')).toBe(0);
    expect(await store.total('2026-12-09')).toBe(2);
  });
});

// A tiny stand-in for the postgres tagged template: understands only the queries pgStore sends.
function fakeSql() {
  const rows = new Map();
  const log = [];
  const sql = async (strings, ...v) => {
    const q = strings.join('?').replace(/\s+/g, ' ').trim();
    log.push(q);
    if (q.startsWith('CREATE TABLE')) return [];
    if (q.startsWith('SELECT n')) { const n = rows.get(`${v[0]}|${v[1]}`); return n === undefined ? [] : [{ n }]; }
    if (q.startsWith('SELECT COALESCE')) { let t = 0; for (const [k, n] of rows) if (k.startsWith(`${v[0]}|`)) t += n; return [{ t }]; }
    if (q.startsWith('INSERT INTO music_usage')) { rows.set(`${v[0]}|${v[1]}`, (rows.get(`${v[0]}|${v[1]}`) || 0) + v[2]); return []; }
    if (q.startsWith('DELETE')) { for (const k of [...rows.keys()]) if (k.split('|')[0] < v[0]) rows.delete(k); return []; }
    throw new Error('unexpected query: ' + q);
  };
  return { sql, rows, log };
}

describe('postgres store', () => {
  test('counts per person and per day through the real queries', async () => {
    const f = fakeSql();
    const { l } = limiter({ MUSIC_DAILY_LIMIT_USER: '3', MUSIC_DAILY_LIMIT_GLOBAL: '6' }, { store: pgStore(f.sql) });
    await l.commit('a', 2);
    await l.commit('b', 2);
    expect(await l.check('a', 5)).toMatchObject({ allowed: 1, reason: 'user' });
    expect(await l.check('c', 5)).toMatchObject({ allowed: 2, reason: 'global' });
    expect(f.log.filter((q) => q.startsWith('CREATE TABLE')).length).toBe(1);
  });
  test('a failing database makes check() throw so the caller can fail open', async () => {
    const { l } = limiter({}, { store: pgStore(async () => { throw new Error('db down'); }) });
    await expect(l.check('a', 1)).rejects.toThrow('db down');
  });
});
