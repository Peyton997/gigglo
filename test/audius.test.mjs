import { describe, expect, test } from 'bun:test';
import { createAudius, isAudiusLink, pickBest, AudiusError } from '../audius.mjs';

const api = (t) => ({
  id: 'abc', title: 'Like Fire', duration: 185, is_streamable: true, permalink: '/biometrix/like-fire',
  user: { name: 'Biometrix', handle: 'biometrix' }, artwork: { '150x150': 'small.jpg', '480x480': 'big.jpg' }, ...t,
});
const json = (data, status = 200) => ({ ok: status < 300, status, json: async () => ({ data }) });
const noLog = () => {};
const make = (routes, env = {}) => {
  const calls = [];
  const a = createAudius({ env: () => env, log: noLog, fetch: async (url, init) => {
    calls.push(String(url));
    const u = new URL(url);
    const h = routes[u.pathname.replace('/v1', '')];
    return h ? (typeof h === 'function' ? h(u, init) : h) : json(null, 404);
  } });
  return { a, calls };
};

describe('links and ranking', () => {
  test('audius.co links', () => {
    expect(isAudiusLink('https://audius.co/biometrix/like-fire')).toBe(true);
    expect(isAudiusLink('http://www.audius.co/a/b?x=1')).toBe(true);
    expect(isAudiusLink('https://audius.co.evil.example/a/b')).toBe(false);
    expect(isAudiusLink('https://youtube.com/watch?v=1')).toBe(false);
    expect(isAudiusLink('like fire')).toBe(false);
  });
  test('pickBest prefers a result that has every query word, else the first', () => {
    const t = (title, artist) => ({ title, artist });
    const list = [t('Something else', 'X'), t('Like Fire (Remix)', 'Biometrix'), t('Fire', 'Y')];
    expect(pickBest('like fire', list)).toBe(list[1]);
    expect(pickBest('biometrix fire', list)).toBe(list[1]);
    expect(pickBest('nothing matches', list)).toBe(list[0]);
    expect(pickBest('x', [])).toBeNull();
    expect(pickBest('x', undefined)).toBeNull();
  });
});

describe('search', () => {
  test('maps tracks and skips deleted / locked / non-streamable ones', async () => {
    const { a, calls } = make({ '/tracks/search': json([
      api(), api({ id: 'd', is_delete: true }), api({ id: 'l', access: { stream: false } }), api({ id: 'n', is_streamable: false }), { title: 'no id' },
    ]) });
    const r = await a.search('like fire');
    expect(r).toEqual([{
      id: 'abc', title: 'Like Fire', artist: 'Biometrix', durSec: 185, cover: 'big.jpg', link: 'https://audius.co/biometrix/like-fire',
      source: 'audius',
      streamUrl: 'https://api.audius.co/v1/tracks/abc/stream?app_name=Gigglo',
    }]);
    expect(calls[0]).toBe('https://api.audius.co/v1/tracks/search?query=like+fire&limit=5&app_name=Gigglo');
  });
  test('empty query never calls the API; errors surface; AUDIUS_API changes the host', async () => {
    const { a, calls } = make({ '/tracks/search': json(null, 503) }, { AUDIUS_API: 'https://node.example/v1/' });
    expect(await a.search('   ')).toEqual([]);
    expect(calls.length).toBe(0);
    await expect(a.search('x')).rejects.toMatchObject({ code: 'http' });
    expect(calls[0].startsWith('https://node.example/v1/tracks/search?')).toBe(true);
  });
});

describe('resolve (audius.co links)', () => {
  test('a track link', async () => {
    const { a, calls } = make({ '/resolve': json(api()) });
    const r = await a.resolve('https://audius.co/biometrix/like-fire');
    expect(r.length).toBe(1);
    expect(r[0].title).toBe('Like Fire');
    expect(calls[0]).toContain('url=https%3A%2F%2Faudius.co%2Fbiometrix%2Flike-fire');
  });
  test('a playlist link returns its tracks', async () => {
    const { a } = make({
      '/resolve': json({ id: 'pl1', playlist_name: 'Mix' }),
      '/playlists/pl1/tracks': json([api({ id: 't1' }), api({ id: 't2', is_delete: true }), api({ id: 't3' })]),
    });
    expect((await a.resolve('https://audius.co/u/playlist/mix')).map((t) => t.id)).toEqual(['t1', 't3']);
  });
  test('unknown link -> not-found', async () => {
    const { a } = make({});
    await expect(a.resolve('https://audius.co/u/nothing')).rejects.toBeInstanceOf(AudiusError);
    await expect(a.resolve('https://audius.co/u/nothing')).rejects.toMatchObject({ code: 'not-found' });
  });
});

describe('stream', () => {
  const body = () => new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1, 2])); c.close(); } });
  const resp = (o) => ({ ok: true, status: 200, url: 'https://node.audius.example/x.mp3', headers: { get: (k) => (k === 'content-type' ? 'audio/mpeg' : null) }, body: body(), ...o });
  const run = (fetchImpl) => createAudius({ env: () => ({}), log: noLog, fetch: fetchImpl }).stream('https://api.audius.co/v1/tracks/abc/stream');

  test('follows redirects and returns a readable stream', async () => {
    let init;
    const r = await run(async (u, i) => { init = i; return resp(); });
    expect(init.redirect).toBe('follow');
    const bytes = [];
    for await (const c of r.stream) bytes.push(...c);
    expect(bytes).toEqual([1, 2]);
    expect(r.type).toBe('arbitrary');
  });
  test('failures say why: status, content type, no body, no answer', async () => {
    await expect(run(async () => resp({ ok: false, status: 404 }))).rejects.toThrow('HTTP 404');
    await expect(run(async () => resp({ headers: { get: () => 'text/html' } }))).rejects.toThrow('unexpected content type "text/html"');
    await expect(run(async () => resp({ body: null }))).rejects.toThrow('empty body');
    await expect(run(async () => { throw new Error('ECONNRESET'); })).rejects.toThrow('audio stream: ECONNRESET');
  });
  test('a hanging answer is cut off', async () => {
    const a = createAudius({ env: () => ({}), log: noLog, fetch: (u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))) });
    const real = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...r) => real(fn, ms > 1000 ? 5 : ms, ...r); // do not wait 12 real seconds
    try { await expect(a.stream('https://x/y')).rejects.toThrow('no answer in 12s'); } finally { globalThis.setTimeout = real; }
  });
});
