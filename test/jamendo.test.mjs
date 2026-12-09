import { describe, expect, test } from 'bun:test';
import { createJamendo } from '../jamendo.mjs';

const row = (o = {}) => ({ id: 7, name: 'Song', artist_name: 'Band', duration: 190, image: 'i.jpg', shareurl: 'https://www.jamendo.com/track/7', audio: 'https://storage.jamendo.com/?trackid=7', ...o });
const reply = (results, status = 200, headers = { status: 'success' }) => async () => ({ ok: status === 200, status, json: async () => ({ headers, results }) });
const make = (fetchImpl, env = { JAMENDO_CLIENT_ID: 'key1' }) => createJamendo({ env: () => env, fetch: fetchImpl, log: () => {} });

describe('search', () => {
  test('maps tracks, sends the client id and skips rows without audio', async () => {
    let url = '';
    const j = make(async (u) => { url = String(u); return reply([row(), row({ id: 8, audio: '' }), { id: 9 }])(); });
    expect(await j.search('song band')).toEqual([{
      id: '7', title: 'Song', artist: 'Band', durSec: 190, cover: 'i.jpg', link: 'https://www.jamendo.com/track/7',
      streamUrl: 'https://storage.jamendo.com/?trackid=7', source: 'jamendo',
    }]);
    const q = new URL(url).searchParams;
    expect(url.startsWith('https://api.jamendo.com/v3.0/tracks/?')).toBe(true);
    expect(q.get('client_id')).toBe('key1');
    expect(q.get('search')).toBe('song band');
    expect(q.get('limit')).toBe('5');
  });
  test('no client id or empty query: silent and no request', async () => {
    let calls = 0;
    const f = async () => { calls++; return reply([])(); };
    expect(make(f, {}).configured()).toBe(false);
    expect(await make(f, {}).search('x')).toEqual([]);
    expect(await make(f).search('   ')).toEqual([]);
    expect(calls).toBe(0);
  });
  test('http errors and API-level errors surface', async () => {
    await expect(make(reply([], 503)).search('x')).rejects.toThrow('jamendo search 503');
    await expect(make(reply([], 200, { status: 'failed', error_message: 'invalid client_id' })).search('x')).rejects.toThrow('invalid client_id');
  });
});

describe('stream', () => {
  const resp = (o) => ({ ok: true, status: 200, url: 'https://storage.jamendo.com/a.mp3', headers: { get: () => 'audio/mpeg' }, body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array([5])); c.close(); } }), ...o });
  test('gives a readable stream, and explains failures', async () => {
    const ok = await make(async () => resp()).stream('https://storage.jamendo.com/?trackid=7');
    const bytes = [];
    for await (const c of ok.stream) bytes.push(...c);
    expect(bytes).toEqual([5]);
    await expect(make(async () => resp({ ok: false, status: 403 })).stream('x')).rejects.toThrow('HTTP 403');
  });
});
