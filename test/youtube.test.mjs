import { describe, expect, test } from 'bun:test';
import { createYoutube, videoId, proxiedFetch, CLIENTS } from '../youtube.mjs';

const video = (id, title, seconds, author = 'Chan') => ({ type: 'Video', video_id: id, title: { text: title }, duration: { seconds }, author: { name: author } });
const webStream = (bytes = [1, 2, 3]) => new ReadableStream({ start(c) { c.enqueue(new Uint8Array(bytes)); c.close(); } });
const quiet = () => {};

describe('videoId', () => {
  test('urls, short links and bare ids', () => {
    expect(videoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5')).toBe('dQw4w9WgXcQ');
    expect(videoId('https://youtu.be/dQw4w9WgXcQ?si=x')).toBe('dQw4w9WgXcQ');
    expect(videoId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(videoId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(videoId('https://example.com/nothing')).toBeNull();
    expect(videoId('')).toBeNull();
  });
});

describe('search', () => {
  test('maps videos, skips live streams / other result types and honours the limit', async () => {
    const yt = createYoutube({ log: quiet, create: async () => ({ search: async () => ({ results: [
      video('aaaaaaaaaaa', 'One', 200, 'A - Topic'), { type: 'Channel' }, video('bbbbbbbbbbb', 'Live now', 0), video('ccccccccccc', 'Two', 180), video('ddddddddddd', 'Three', 170),
    ] }) }) });
    const r = await yt.search('song', 2);
    expect(r).toEqual([
      { id: 'aaaaaaaaaaa', url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', title: 'One', durationInSec: 200, channel: { name: 'A - Topic' } },
      { id: 'ccccccccccc', url: 'https://www.youtube.com/watch?v=ccccccccccc', title: 'Two', durationInSec: 180, channel: { name: 'Chan' } },
    ]);
  });
  test('empty query never creates a session', async () => {
    let created = 0;
    const yt = createYoutube({ log: quiet, create: async () => { created++; return {}; } });
    expect(await yt.search('  ')).toEqual([]);
    expect(created).toBe(0);
  });
  test('the session is reused, and recreated after a failure', async () => {
    let created = 0; let fail = true;
    const yt = createYoutube({ log: quiet, create: async () => { created++; return { search: async () => { if (fail) throw new Error('parse error'); return { results: [] }; } }; } });
    await expect(yt.search('x')).rejects.toThrow('parse error');
    fail = false;
    await yt.search('x');
    await yt.search('y');
    expect(created).toBe(2);
  });
  test('a session that cannot be created is retried next time', async () => {
    let created = 0;
    const yt = createYoutube({ log: quiet, create: async () => { created++; if (created === 1) throw new Error('offline'); return { search: async () => ({ results: [] }) }; } });
    await expect(yt.search('x')).rejects.toThrow('offline');
    expect(await yt.search('x')).toEqual([]);
  });
});

describe('stream', () => {
  test('returns a readable Node stream of the audio', async () => {
    const calls = [];
    const yt = createYoutube({ log: quiet, create: async () => ({ download: async (id, o) => { calls.push({ id, o }); return webStream([7, 8]); } }) });
    const r = await yt.stream('https://youtu.be/dQw4w9WgXcQ');
    expect(r.type).toBe('arbitrary');
    expect(calls[0]).toEqual({ id: 'dQw4w9WgXcQ', o: { type: 'audio', quality: 'best', client: CLIENTS[0] } });
    const chunks = [];
    for await (const c of r.stream) chunks.push(...c);
    expect(chunks).toEqual([7, 8]);
  });
  test('falls through the clients until one works', async () => {
    const tried = []; const logs = [];
    const yt = createYoutube({ log: (...a) => logs.push(a.join(' ')), create: async () => ({ download: async (id, o) => { tried.push(o.client); if (tried.length < 3) throw new Error('forbidden'); return webStream(); } }) });
    const r = await yt.stream('dQw4w9WgXcQ');
    expect(tried).toEqual(CLIENTS.slice(0, 3));
    expect(r.client).toBe(CLIENTS[2]);
    expect(logs.length).toBe(2);
    expect(logs[0]).toContain(CLIENTS[0]);
  });
  test('all clients failing throws the last error and starts a fresh session next time', async () => {
    let created = 0;
    const yt = createYoutube({ log: quiet, create: async () => { created++; return { download: async () => { throw new Error('sign in to confirm'); } }; } });
    await expect(yt.stream('dQw4w9WgXcQ')).rejects.toThrow('sign in to confirm');
    await expect(yt.stream('dQw4w9WgXcQ')).rejects.toThrow('sign in to confirm');
    expect(created).toBe(2);
  });
  test('rejects things that are not a video', async () => {
    const yt = createYoutube({ log: quiet, create: async () => ({}) });
    await expect(yt.stream('https://example.com/x')).rejects.toThrow('not a youtube video');
  });
});

describe('proxiedFetch', () => {
  test('adds the proxy to every request and keeps the other options', async () => {
    const seen = [];
    const f = proxiedFetch('http://u:p@proxy.example:8080', async (input, init) => { seen.push({ input, init }); return 'ok'; });
    expect(await f('https://www.youtube.com/x', { method: 'POST', headers: { a: '1' } })).toBe('ok');
    expect(seen[0]).toEqual({ input: 'https://www.youtube.com/x', init: { method: 'POST', headers: { a: '1' }, proxy: 'http://u:p@proxy.example:8080' } });
    await f('https://www.youtube.com/y');
    expect(seen[1].init).toEqual({ proxy: 'http://u:p@proxy.example:8080' });
  });
});
