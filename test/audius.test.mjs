import { describe, expect, test } from 'bun:test';
import { createAudius, matchesSong, isAudiusUrl } from '../audius.mjs';

const want = { name: 'Blinding Lights', artists: ['The Weeknd'], durSec: 200 };
const c = (title, durationInSec, channel = '') => ({ title, durationInSec, channel: { name: channel } });

describe('matchesSong', () => {
  test('the real song matches (artist in the uploader name or in the title)', () => {
    expect(matchesSong(c('Blinding Lights', 201, 'The Weeknd'), want)).toBe(true);
    expect(matchesSong(c('The Weeknd - Blinding Lights (Official Audio)', 199), want)).toBe(true);
    expect(matchesSong(c('BLINDING LIGHTS!', 200, 'the weeknd'), want)).toBe(true);
  });
  test('wrong artist, wrong song or wrong length do not match', () => {
    expect(matchesSong(c('Blinding Lights', 200, 'Cover Band'), want)).toBe(false);
    expect(matchesSong(c('Dracula', 200, 'The Weeknd'), want)).toBe(false);
    expect(matchesSong(c('Blinding Lights', 320, 'The Weeknd'), want)).toBe(false);
    expect(matchesSong(c('Blinding', 200, 'The Weeknd'), want)).toBe(false);
  });
  test('accents and brackets in the Spotify name are ignored; unknown length passes', () => {
    expect(matchesSong(c('Cafe del Mar', 0, 'Energy 52'), { name: 'Café del Mar (Remastered)', artists: ['Energy 52'], durSec: 300 })).toBe(true);
  });
  test('plain name searches have nothing to compare and are accepted', () => {
    expect(matchesSong(c('anything', 10), { name: undefined })).toBe(true);
    expect(matchesSong(c('anything', 10), {})).toBe(true);
  });
  test('uses durSec for SoundCloud style results too', () => {
    expect(matchesSong({ title: 'Blinding Lights', durSec: 200, channel: { name: 'The Weeknd' } }, want)).toBe(true);
    expect(matchesSong({ title: 'Blinding Lights', durSec: 500, channel: { name: 'The Weeknd' } }, want)).toBe(false);
  });
});

describe('search', () => {
  const api = (data, status = 200) => async () => ({ ok: status === 200, status, json: async () => ({ data }) });
  test('maps streamable tracks and skips deleted / blocked ones', async () => {
    const urls = [];
    const a = createAudius({ env: () => ({}), fetch: async (u) => { urls.push(String(u)); return { ok: true, json: async () => ({ data: [
      { id: 'a1', title: 'One', duration: 180, user: { name: 'Artist' }, is_streamable: true },
      { id: 'a2', title: 'Gone', duration: 1, is_delete: true },
      { id: 'a3', title: 'Locked', duration: 1, access: { stream: false } },
      { id: 'a4', title: 'No stream', duration: 1, is_streamable: false },
      { title: 'No id' },
    ] }) }; } });
    const r = await a.search('one artist');
    expect(r).toEqual([{ id: 'a1', url: 'https://api.audius.co/v1/tracks/a1/stream?app_name=Gigglo', title: 'One', durationInSec: 180, channel: { name: 'Artist' }, source: 'audius' }]);
    expect(urls[0]).toContain('https://api.audius.co/v1/tracks/search?query=one+artist&app_name=Gigglo');
    expect(isAudiusUrl(r[0].url)).toBe(true);
    expect(isAudiusUrl('https://youtu.be/x')).toBe(false);
  });
  test('errors, empty queries and the off switch', async () => {
    await expect(createAudius({ env: () => ({}), fetch: api([], 503) }).search('x')).rejects.toThrow('audius search 503');
    let called = 0;
    const off = createAudius({ env: () => ({ AUDIUS: 'off' }), fetch: async () => { called++; return api([])(); } });
    expect(await off.search('x')).toEqual([]);
    expect(await createAudius({ env: () => ({}), fetch: async () => { called++; } }).search('  ')).toEqual([]);
    expect(called).toBe(0);
  });
  test('AUDIUS_API changes the host', async () => {
    let seen = '';
    const a = createAudius({ env: () => ({ AUDIUS_API: 'https://node.example/v1/' }), fetch: async (u) => { seen = String(u); return api([])(); } });
    await a.search('x');
    expect(seen.startsWith('https://node.example/v1/tracks/search?')).toBe(true);
  });
});
