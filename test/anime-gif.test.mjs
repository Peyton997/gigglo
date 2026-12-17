import { describe, expect, test } from 'bun:test';
import { createGifSource } from '../anime-gif.mjs';

const gif = (n, anime = 'Toradora!') => ({ anime_name: anime, url: `https://nekos.best/api/v2/slap/${n}.gif`, dimensions: { width: 1, height: 1 } });
const api = (list, calls = []) => async (url) => { calls.push(String(url)); return { ok: true, json: async () => ({ results: list }) }; };

describe('createGifSource', () => {
  test('hands out every GIF once (no repeats), with the anime name, and tops the pool up', async () => {
    const calls = []; let batch = 0;
    const f = async (url) => { calls.push(String(url)); const b = batch++; return { ok: true, json: async () => ({ results: Array.from({ length: 6 }, (_, i) => gif(b * 10 + i, b ? 'Naruto' : 'Toradora!')) }) }; };
    const src = createGifSource({ fetchImpl: f, rng: () => 0 });
    const got = [];
    for (let k = 0; k < 6; k++) got.push((await src.get('slap')).url);
    expect(new Set(got).size).toBe(6);
    await new Promise((r) => setTimeout(r, 5)); // background top-up
    const next = await src.get('slap');
    expect(next.anime).toBe('Naruto');
    expect(got).not.toContain(next.url);
    expect(calls.every((c) => c.startsWith('https://nekos.best/api/v2/slap?amount='))).toBe(true);
  });

  test('recently shown GIFs are not queued again when the API returns them again', async () => {
    const src = createGifSource({ fetchImpl: api([gif(1), gif(2)]), rng: () => 0 });
    const a = await src.get('slap'); const b = await src.get('slap');
    expect(a.url).not.toBe(b.url);
    expect(await src.get('slap')).toBeNull(); // everything was just shown -> nothing new (caller shows the text only)
  });

  test('only https GIFs from nekos.best / waifu.pics are accepted', async () => {
    const bad = [{ url: 'http://nekos.best/a.gif' }, { url: 'https://evil.example/a.gif' }, { url: 'https://nekos.best/a.png' }, { url: 'javascript:alert(1)' }, { url: 'https://nekos.best.evil.com/a.gif' }, gif(9)];
    const src = createGifSource({ fetchImpl: api(bad), rng: () => 0 });
    expect((await src.get('slap')).url).toContain('/9.gif');
    expect(await src.get('slap')).toBeNull();
  });

  test('falls back to waifu.pics, then to nothing; unknown kinds are refused; errors never throw', async () => {
    const seen = [];
    const f = async (url) => {
      seen.push(String(url));
      if (String(url).includes('nekos.best')) throw new Error('down');
      return { ok: true, json: async () => ({ url: 'https://i.waifu.pics/x.gif' }) };
    };
    const src = createGifSource({ fetchImpl: f });
    expect(await src.get('slap')).toEqual({ url: 'https://i.waifu.pics/x.gif', anime: '' });
    expect(seen[0]).toContain('nekos.best');
    expect(seen[1]).toContain('api.waifu.pics/sfw/slap');
    expect(await src.get('../etc/passwd')).toBeNull();
    const dead = createGifSource({ fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
    expect(await dead.get('slap')).toBeNull();
    const hang = createGifSource({ timeoutMs: 20, fetchImpl: (u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))) });
    expect(await hang.get('slap')).toBeNull();
  });

  test('kill and lick come from waifu.pics (30 at once by POST), with the single GIF as the back-up; unknown kinds stay null', async () => {
    const calls = [];
    const f = async (url, init) => {
      calls.push({ url: String(url), method: init?.method, ct: init?.headers?.['content-type'] });
      return { ok: true, json: async () => ({ files: ['https://i.waifu.pics/a.gif', 'https://i.waifu.pics/b.gif', 'https://evil.example/c.gif', 'https://i.waifu.pics/d.png'] }) };
    };
    const src = createGifSource({ fetchImpl: f, rng: () => 0 });
    expect((await src.get('kill')).url).toBe('https://i.waifu.pics/a.gif');
    expect((await src.get('kill')).url).toBe('https://i.waifu.pics/b.gif');
    expect(calls[0]).toEqual({ url: 'https://api.waifu.pics/many/sfw/kill', method: 'POST', ct: 'application/json' });
    expect(await src.get('lick')).toBeTruthy();
    expect(await src.get('dance2')).toBeNull();
    const down = createGifSource({ fetchImpl: async (u) => (String(u).includes('/many/') ? { ok: false, status: 500 } : { ok: true, json: async () => ({ url: 'https://i.waifu.pics/x.gif' }) }) });
    expect((await down.get('lick')).url).toBe('https://i.waifu.pics/x.gif');
  });
});
