import { describe, expect, test } from 'bun:test';
import { createSpotify, parseSpotify, isShortLink, rankCandidates, searchQueryFor, SpotifyError } from '../spotify.mjs';

const ID = '4cOdK2wGLETKBW3PvgPWqT';
const ID2 = '0VjIjW4GlUZAMYd2vXMi3b';

const json = (body, status = 200, headers = {}) => ({
  ok: status >= 200 && status < 300, status, url: '',
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
  json: async () => body, text: async () => JSON.stringify(body),
});

const apiTrack = (id, name, artists, extra = {}) => ({
  type: 'track', id, name, artists: artists.map((a) => ({ name: a })), duration_ms: 200000,
  external_urls: { spotify: `https://open.spotify.com/track/${id}` },
  album: { name: 'Album', images: [{ url: 'big' }, { url: 'mid' }, { url: 'small' }] }, ...extra,
});

// A fake Spotify: routes by path, counts token requests, lets tests inject failures.
function fake({ routes = {}, tokenStatus = 200 } = {}) {
  const calls = [];
  const state = { tokens: 0, clock: 1_000_000 };
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith('https://accounts.spotify.com/api/token')) {
      state.tokens += 1;
      return tokenStatus === 200 ? json({ access_token: `tok${state.tokens}`, expires_in: 3600 }) : json({}, tokenStatus);
    }
    const u = new URL(url);
    const handler = routes[u.pathname.replace('/v1', '')];
    if (!handler) return json({}, 404);
    return typeof handler === 'function' ? handler(u, init, calls) : handler;
  };
  const sp = createSpotify({
    fetch, now: () => state.clock, sleep: async () => {},
    env: () => ({ id: 'cid', secret: 'sec', market: undefined }),
  });
  return { sp, calls, state };
}

describe('parseSpotify', () => {
  test('links, uris and share urls', () => {
    expect(parseSpotify(`https://open.spotify.com/track/${ID}?si=abc`)).toEqual({ type: 'track', id: ID });
    expect(parseSpotify(`https://open.spotify.com/intl-tr/album/${ID}`)).toEqual({ type: 'album', id: ID });
    expect(parseSpotify(`https://open.spotify.com/intl-pt-br/playlist/${ID}?si=x#y`)).toEqual({ type: 'playlist', id: ID });
    expect(parseSpotify(`https://open.spotify.com/embed/track/${ID}`)).toEqual({ type: 'track', id: ID });
    expect(parseSpotify(`spotify:track:${ID}`)).toEqual({ type: 'track', id: ID });
    expect(parseSpotify(`  https://open.spotify.com/artist/${ID}  `)).toEqual({ type: 'artist', id: ID });
  });
  test('everything else is null', () => {
    expect(parseSpotify('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseSpotify('blinding lights')).toBeNull();
    expect(parseSpotify('https://open.spotify.com/track/short')).toBeNull();
    expect(parseSpotify('https://evil.example/open.spotify.com/track/' + ID)).toBeNull();
    expect(parseSpotify('')).toBeNull();
    expect(parseSpotify(undefined)).toBeNull();
  });
  test('short links from the mobile app', () => {
    expect(isShortLink('https://spotify.link/AbCdEf')).toBe(true);
    expect(isShortLink('https://spotify.app.link/xyz?_p=1')).toBe(true);
    expect(isShortLink('https://spotify.link.evil.example/x')).toBe(false);
    expect(isShortLink('hello')).toBe(false);
  });
});

describe('client credentials', () => {
  test('token request uses Basic auth, is cached and refreshed after expiry', async () => {
    const { sp, calls, state } = fake({ routes: { '/search': json({ tracks: { items: [] } }) } });
    await sp.search('a');
    await sp.search('b');
    expect(state.tokens).toBe(1);
    const tokenCall = calls.find((c) => c.url.includes('accounts.spotify.com'));
    expect(tokenCall.init.headers.Authorization).toBe(`Basic ${Buffer.from('cid:sec').toString('base64')}`);
    expect(tokenCall.init.body).toBe('grant_type=client_credentials');
    state.clock += 3600 * 1000;
    await sp.search('c');
    expect(state.tokens).toBe(2);
  });
  test('concurrent requests share one token request', async () => {
    const { sp, state } = fake({ routes: { '/search': json({ tracks: { items: [] } }) } });
    await Promise.all([sp.search('a'), sp.search('b'), sp.search('c')]);
    expect(state.tokens).toBe(1);
  });
  test('a 401 fetches a fresh token and retries once', async () => {
    let first = true;
    const { sp, state } = fake({ routes: { '/search': () => { if (first) { first = false; return json({}, 401); } return json({ tracks: { items: [apiTrack(ID, 'X', ['Y'])] } }); } } });
    const res = await sp.search('x');
    expect(res.length).toBe(1);
    expect(state.tokens).toBe(2);
  });
  test('bad credentials -> auth error', async () => {
    const { sp } = fake({ tokenStatus: 400 });
    await expect(sp.search('x')).rejects.toMatchObject({ code: 'auth' });
  });
  test('missing keys -> configured() false and a no-keys error', async () => {
    const sp = createSpotify({ fetch: async () => json({}), env: () => ({}) });
    expect(sp.configured()).toBe(false);
    await expect(sp.search('x')).rejects.toMatchObject({ code: 'no-keys' });
    expect(createSpotify({ env: () => ({ id: 'a', secret: 'b' }) }).configured()).toBe(true);
  });
  test('rate limit: short Retry-After is waited out once, long one fails', async () => {
    let n = 0;
    const a = fake({ routes: { '/search': () => (n++ === 0 ? json({}, 429, { 'retry-after': '2' }) : json({ tracks: { items: [] } })) } });
    expect(await a.sp.search('x')).toEqual([]);
    const b = fake({ routes: { '/search': json({}, 429, { 'retry-after': '3600' }) } });
    await expect(b.sp.search('x')).rejects.toMatchObject({ code: 'rate-limit' });
  });
});

describe('search / track', () => {
  test('search maps tracks, caps the limit at 10 and sends the market', async () => {
    const { sp, calls } = fake({ routes: { '/search': json({ tracks: { items: [apiTrack(ID, 'Blinding Lights', ['The Weeknd']), null, { type: 'track' }] } }) } });
    const res = await sp.search('blinding lights', 50);
    expect(res).toEqual([{
      id: ID, name: 'Blinding Lights', artists: ['The Weeknd'], title: 'Blinding Lights — The Weeknd', album: 'Album',
      durationMs: 200000, cover: 'mid', link: `https://open.spotify.com/track/${ID}`,
    }]);
    const url = new URL(calls.find((c) => c.url.includes('/search')).url);
    expect(url.searchParams.get('limit')).toBe('10');
    expect(url.searchParams.get('type')).toBe('track');
    expect(url.searchParams.get('market')).toBe('US');
    expect(url.searchParams.get('q')).toBe('blinding lights');
  });
  test('empty query never hits the API', async () => {
    const { sp, calls } = fake();
    expect(await sp.search('   ')).toEqual([]);
    expect(calls.length).toBe(0);
  });
  test('track: found / not found', async () => {
    const { sp } = fake({ routes: { [`/tracks/${ID}`]: json(apiTrack(ID, 'Song', ['A', 'B'])) } });
    expect((await sp.track(ID)).title).toBe('Song — A, B');
    await expect(sp.track(ID2)).rejects.toMatchObject({ code: 'not-found' });
  });
});

describe('album', () => {
  test('tracks get the album cover and follow paging up to the cap', async () => {
    const page = (from, n, next) => ({ items: Array.from({ length: n }, (_, i) => ({ type: 'track', id: `t${from + i}`, name: `Song ${from + i}`, artists: [{ name: 'Art' }], duration_ms: 1000 })), next });
    const { sp } = fake({ routes: {
      [`/albums/${ID}`]: json({ name: 'Rec', images: [{ url: 'cover' }], tracks: page(0, 50, 'more') }),
      [`/albums/${ID}/tracks`]: (u) => json(page(Number(u.searchParams.get('offset')), 30, null)),
    } });
    const a = await sp.album(ID);
    expect(a.name).toBe('Rec');
    expect(a.tracks.length).toBe(80);
    expect(a.tracks[0].cover).toBe('cover');
    expect(a.tracks[79].name).toBe('Song 79');
    expect((await sp.album(ID, 60)).tracks.length).toBe(60);
  });
});

describe('playlist', () => {
  test('reads /items (dev mode shape: item) and skips episodes / removed tracks', async () => {
    const { sp } = fake({ routes: { [`/playlists/${ID}/items`]: json({ items: [{ item: apiTrack('a1', 'One', ['X']) }, { item: null }, { item: { type: 'episode', name: 'Pod' } }, { item: apiTrack('a2', 'Two', ['Y']) }], next: null }) } });
    expect((await sp.playlist(ID)).map((t) => t.name)).toEqual(['One', 'Two']);
  });
  test('falls back to /tracks (older shape: track) when /items is not allowed', async () => {
    const { sp } = fake({ routes: {
      [`/playlists/${ID}/items`]: json({}, 403),
      [`/playlists/${ID}/tracks`]: json({ items: [{ track: apiTrack('b1', 'Old', ['Z']) }], next: null }),
    } });
    expect((await sp.playlist(ID)).map((t) => t.name)).toEqual(['Old']);
  });
  test('unreadable or empty playlists -> playlist-unavailable', async () => {
    const forbidden = fake({ routes: { [`/playlists/${ID}/items`]: json({}, 403), [`/playlists/${ID}/tracks`]: json({}, 403) } });
    await expect(forbidden.sp.playlist(ID)).rejects.toMatchObject({ code: 'playlist-unavailable' });
    const empty = fake({ routes: { [`/playlists/${ID}/items`]: json({ items: [], next: null }), [`/playlists/${ID}/tracks`]: json({ items: [], next: null }) } });
    await expect(empty.sp.playlist(ID)).rejects.toBeInstanceOf(SpotifyError);
  });
  test('stops at the cap', async () => {
    const mk = (o) => ({ items: Array.from({ length: 50 }, (_, i) => ({ item: apiTrack(`p${o + i}`, `S${o + i}`, ['A']) })), next: 'x' });
    const { sp } = fake({ routes: { [`/playlists/${ID}/items`]: (u) => json(mk(Number(u.searchParams.get('offset')))) } });
    expect((await sp.playlist(ID)).length).toBe(100);
  });
});

describe('short links', () => {
  test('follows the redirect to the open.spotify.com url', async () => {
    const sp = createSpotify({ env: () => ({ id: 'a', secret: 'b' }), fetch: async () => ({ url: `https://open.spotify.com/track/${ID}?si=1`, text: async () => '' }) });
    expect(await sp.resolveShortLink('https://spotify.link/abc')).toEqual({ type: 'track', id: ID });
  });
  test('falls back to the link inside the page', async () => {
    const sp = createSpotify({ env: () => ({ id: 'a', secret: 'b' }), fetch: async () => ({ url: 'https://spotify.link/abc', text: async () => `<meta content="https://open.spotify.com/intl-tr/album/${ID2}">` }) });
    expect(await sp.resolveShortLink('https://spotify.link/abc')).toEqual({ type: 'album', id: ID2 });
    const none = createSpotify({ env: () => ({}), fetch: async () => ({ url: 'https://x', text: async () => 'nothing' }) });
    expect(await none.resolveShortLink('https://spotify.link/abc')).toBeNull();
  });
});

describe('audio matching', () => {
  const c = (title, durationInSec, extra = {}) => ({ url: `https://y/${title}`, title, durationInSec, ...extra });
  const want = { durSec: 200, name: 'Blinding Lights', artists: ['The Weeknd'] };

  test('query uses the first two artists and the song name', () => {
    expect(searchQueryFor({ name: 'Song', artists: ['A', 'B', 'C'] })).toBe('A B Song');
    expect(searchQueryFor({ name: 'Song', artists: [] })).toBe('Song');
  });
  test('closest length wins over search order', () => {
    const r = rankCandidates([c('long loop', 600), c('radio edit', 188), c('exact', 201)], want);
    expect(r[0].title).toBe('exact');
    expect(r.map((x) => x.title)).not.toContain('long loop');
  });
  test('live / cover / remix versions lose unless the song itself is one', () => {
    const r = rankCandidates([c('Blinding Lights (Live at Wembley)', 200), c('Blinding Lights cover', 200), c('Blinding Lights - Official Audio', 203)], want);
    expect(r[0].title).toContain('Official Audio');
    const live = rankCandidates([c('Live Forever', 200), c('Live Forever (Remix)', 200)], { durSec: 200, name: 'Live Forever', artists: ['Oasis'] });
    expect(live[0].title).toBe('Live Forever');
    const remixed = rankCandidates([c('Song', 200), c('Song (Remix)', 200)], { durSec: 200, name: 'Song (Remix)', artists: [] });
    expect(remixed.length).toBe(2);
  });
  test('topic and VEVO channels get a small edge', () => {
    const r = rankCandidates([c('Blinding Lights', 200), c('Blinding Lights', 200, { channel: { name: 'The Weeknd - Topic' } })], want);
    expect(r[0].channel?.name).toBe('The Weeknd - Topic');
  });
  test('when nothing is close in length the order of the source is kept', () => {
    const r = rankCandidates([c('a', 900), c('b', 1000)], want);
    expect(r.map((x) => x.title)).toEqual(['a', 'b']);
  });
  test('no known length: first non-penalised result', () => {
    const r = rankCandidates([c('x karaoke', 0), c('x', 0)], { name: 'x', artists: [] });
    expect(r[0].title).toBe('x');
    expect(rankCandidates([], want)).toEqual([]);
    expect(rankCandidates([{ title: 'no url' }, null], want)).toEqual([]);
  });
});

describe('error details for the logs', () => {
  const failing = (status, body) => {
    const sp = createSpotify({
      env: () => ({ id: 'a', secret: 'b' }), sleep: async () => {},
      fetch: async (url) => (String(url).includes('accounts.spotify.com')
        ? json({ access_token: 't', expires_in: 3600 })
        : { ...json(body, status), text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) }),
    });
    return sp.search('x');
  };
  test('403 keeps the reason Spotify gives', async () => {
    await expect(failing(403, { error: { status: 403, message: 'Active premium subscription required for the owner of the app' } }))
      .rejects.toMatchObject({ code: 'forbidden', message: 'spotify 403: Active premium subscription required for the owner of the app' });
  });
  test('other statuses and non-json bodies', async () => {
    await expect(failing(500, 'oops')).rejects.toMatchObject({ code: 'http', message: 'spotify 500: oops' });
    await expect(failing(403, {})).rejects.toMatchObject({ code: 'forbidden', message: 'spotify 403' });
  });
  test('a rejected token says why', async () => {
    const sp = createSpotify({ env: () => ({ id: 'a', secret: 'b' }), fetch: async () => ({ ...json({ error: 'invalid_client', error_description: 'Invalid client secret' }, 400), text: async () => JSON.stringify({ error: 'invalid_client', error_description: 'Invalid client secret' }) }) });
    await expect(sp.search('x')).rejects.toMatchObject({ code: 'auth', message: 'spotify token 400: Invalid client secret' });
  });
});
