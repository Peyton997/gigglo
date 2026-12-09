import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';

const realG = globalThis.__G;

// --- fakes for everything music.mjs touches ----------------------------------------------------------
// play-dl is only used for the SoundCloud backup now
const dl = {
  soundcloud: [],
  async search() { return dl.soundcloud; },
  async getFreeClientID() { return 'scid'; },
  async setToken() {},
};
mock.module('play-dl', () => ({ default: dl }));
// YouTube lives in youtube.mjs
const yt = {
  searches: [], streams: [], fail: false, results: () => [],
  async search(q) { yt.searches.push(q); return yt.results(q); },
  async stream(url) {
    yt.streams.push(url);
    if (yt.fail) throw new Error('blocked');
    return { stream: { once() {} }, type: 'arbitrary' };
  },
};
mock.module('../youtube.mjs', () => ({ youtube: yt }));

const players = [];
class FakePlayer {
  handlers = {}; played = [];
  constructor() { players.push(this); }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); return this; }
  play(r) { this.played.push(r); }
  stop() {} pause() { this.paused = true; } unpause() { this.paused = false; }
}
mock.module('@discordjs/voice', () => ({
  joinVoiceChannel: () => ({ subscribe() {}, on() {}, destroy() {} }),
  createAudioPlayer: () => new FakePlayer(),
  createAudioResource: (stream) => ({ stream, playbackDuration: 100, volume: { setVolume() {} }, playStream: { once() {}, destroy() {} } }),
  AudioPlayerStatus: { Idle: 'idle' },
  VoiceConnectionStatus: { Ready: 'ready', Disconnected: 'disconnected', Signalling: 's', Connecting: 'c' },
  entersState: async () => {},
}));

const commands = {};
class Opt {
  setName() { return this; } setDescription() { return this; } setRequired() { return this; } setMaxLength() { return this; }
  setMinValue() { return this; } setMaxValue() { return this; } addChoices() { return this; }
}
class FakeSCB {
  setName(n) { this.name = n; return this; } setDescription() { return this; }
  addStringOption(fn) { fn(new Opt()); return this; } addIntegerOption(fn) { fn(new Opt()); return this; }
}
const embed = () => {
  const e = { data: {} };
  for (const k of ['Title', 'Description', 'Footer', 'Thumbnail']) e[`set${k}`] = (v) => { e.data[k.toLowerCase()] = v; return e; };
  return e;
};
const settings = { music_idle_minutes: 2, music_max_queue: 100, music_default_volume: 80, command_prefix: '!' };
globalThis.__G = {
  def: (o) => { commands[o.data.name] = o; },
  embed: async () => embed(),
  L: async (gid, key, vars) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
  get: async (gid, key) => settings[key],
  tup: (en) => en,
  SCB: FakeSCB,
  client: { user: { id: 'bot' } },
  SETTINGS: [], byKey: {}, CATEGORIES: {}, STR: {},
  ephemeralL: async (gid, key) => ({ content: key, ephemeral: true }),
};

// --- fake Spotify (via global fetch) -------------------------------------------------------------------
const TRACK = 'aaaaaaaaaaaaaaaaaaaaaa';
const ALBUM = 'bbbbbbbbbbbbbbbbbbbbbb';
const LIST = 'cccccccccccccccccccccc';
const api = (id, name, artist, sec = 200) => ({
  type: 'track', id, name, artists: [{ name: artist }], duration_ms: sec * 1000,
  external_urls: { spotify: `https://open.spotify.com/track/${id}` }, album: { name: 'Alb', images: [{ url: 'big' }, { url: 'mid' }] },
});
const res = (body, status = 200) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });
let spotifyCalls = [];
let audiusData = [];
const audiusCalls = [];
let spotifyDown = false;
let playlistOk = true;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {  // eslint-disable-line
  const u = String(url);
  if (u.includes('api-v2.soundcloud.com/resolve')) {
    return res({ kind: 'track', media: { transcodings: [{ format: { protocol: 'progressive' }, url: 'https://api-v2.soundcloud.com/media/x/stream' }] } });
  }
  if (u.includes('api-v2.soundcloud.com/media')) return res({ url: 'https://cdn.example/x.mp3' });
  if (u.includes('api.audius.co')) { audiusCalls.push(u); return res({ data: audiusData }); }
  spotifyCalls.push(u);
  if (spotifyDown) return res({}, 500);
  if (u.includes('accounts.spotify.com')) return res({ access_token: 't', expires_in: 3600 });
  const { pathname, searchParams } = new URL(u);
  if (pathname === '/v1/search') {
    const q = searchParams.get('q');
    return res({ tracks: { items: q === 'nothing here' ? [] : [api(TRACK, 'Blinding Lights', 'The Weeknd')] } });
  }
  if (pathname === `/v1/tracks/${TRACK}`) return res(api(TRACK, 'Blinding Lights', 'The Weeknd'));
  if (pathname === `/v1/albums/${ALBUM}`) {
    return res({ name: 'Album', images: [{ url: 'cover' }], tracks: { items: [api('t1', 'One', 'A'), api('t2', 'Two', 'A'), api('t3', 'Three', 'A')], next: null } });
  }
  if (pathname.startsWith(`/v1/playlists/${LIST}`)) return playlistOk ? res({ items: [{ item: api('p1', 'P1', 'B') }], next: null }) : res({}, 403);
  return res({}, 404);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(25); }
  throw new Error('timeout');
}

function interaction(query, userId = 'u1') {
  const out = { replies: [], sent: [] };
  out.i = {
    guildId: 'g1', user: { id: userId, username: 'aubi' },
    options: { getString: () => query, getInteger: () => 50 },
    member: { voice: { channelId: 'vc1', channel: { id: 'vc1', guild: { id: 'g1', voiceAdapterCreator: {} }, permissionsFor: () => ({ has: () => true }) } } },
    channel: { send: async (p) => { out.sent.push(p); } },
    deferReply: async () => {},
    editReply: async (p) => { out.replies.push(p); },
    reply: async (p) => { out.replies.push(p); },
  };
  return out;
}
const play = async (query, userId) => { const t = interaction(query, userId); await commands.play.execute(t.i); return t; };

const YT = (title, sec, extra = {}) => ({ url: `https://youtu.be/${title.replace(/\W+/g, '')}`, title, durationInSec: sec, ...extra });

beforeAll(async () => { await import('../music.mjs'); });

function reset() {
  yt.searches = []; yt.streams = []; yt.fail = false; yt.results = () => []; dl.soundcloud = [];
  spotifyCalls = []; spotifyDown = false; playlistOk = true; audiusData = []; audiusCalls.length = 0;
  process.env.SPOTIFY_CLIENT_ID = 'cid'; process.env.SPOTIFY_CLIENT_SECRET = 'sec';
  process.env.MUSIC_DAILY_LIMIT_USER = '0'; process.env.MUSIC_DAILY_LIMIT_GLOBAL = '0'; delete process.env.OWNER_IDS;
}
afterEach(async () => {
  const t = interaction('');
  await commands.stop.execute(t.i);
  reset();
});

// first on purpose: the bot-wide counter starts at zero here
describe('daily limits', () => {
  test('the bot-wide cap stops everybody once it is used up', async () => {
    reset();
    process.env.MUSIC_DAILY_LIMIT_GLOBAL = '1';
    yt.results = () => [YT('Blinding Lights', 200)];
    await play('blinding lights', 'ga');
    const t = await play('blinding lights', 'gb');
    expect(t.replies[0]).toMatch(/^mu_limit_global:\{"max":1,"reset":\d+\}$/);
  });

  test('per person: an album is trimmed to what is left, then the next /play is refused', async () => {
    reset();
    process.env.MUSIC_DAILY_LIMIT_USER = '2';
    yt.results = () => [YT('x', 200)];
    const first = await play(`https://open.spotify.com/album/${ALBUM}`, 'pa');
    await until(() => yt.streams.length > 0);
    expect(first.replies[0].content).toContain('mu_added_many:{"n":1}');
    expect(first.replies[0].content).toContain('mu_limit_trimmed:{"n":2}');
    const again = await play('blinding lights', 'pa');
    expect(again.replies[0]).toMatch(/^mu_limit_user:\{"max":2,"reset":\d+\}$/);
    expect(yt.searches.length).toBe(1);
    const other = await play('blinding lights', 'pb'); // somebody else still has songs left
    expect(JSON.stringify(other.replies[0])).not.toContain('mu_limit');
  });

  test('bot owners play without limits', async () => {
    reset();
    process.env.MUSIC_DAILY_LIMIT_USER = '1';
    process.env.OWNER_IDS = 'boss';
    yt.results = () => [YT('Blinding Lights', 200)];
    for (let n = 0; n < 3; n++) expect(JSON.stringify((await play('blinding lights', 'boss')).replies[0])).not.toContain('mu_limit');
  });
});

describe('Spotify is the front door', () => {
  test('a song name is searched on Spotify and the audio is matched by length', async () => {
    reset();
    yt.results = () => [YT('Blinding Lights (Live)', 200), YT('Blinding Lights - Official Audio', 202, { channel: { name: 'The Weeknd - Topic' } }), YT('Blinding Lights 10 hours', 36000)];
    const t = await play('blinding lights');
    await until(() => yt.streams.length > 0);
    expect(spotifyCalls.some((u) => u.includes('/v1/search'))).toBe(true);
    expect(yt.searches[0]).toBe('The Weeknd Blinding Lights');
    expect(yt.streams[0]).toBe('https://youtu.be/BlindingLightsOfficialAudio');
    const em = t.replies[0].embeds[0].data;
    expect(em.description).toContain('[Blinding Lights — The Weeknd](https://open.spotify.com/track/' + TRACK + ')');
    expect(em.description).toContain('3:20');
    expect(em.thumbnail).toBe('mid');
    expect(em.footer).toEqual({ text: 'Spotify' });
  });

  test('a Spotify track link plays that exact track', async () => {
    reset();
    yt.results = () => [YT('Blinding Lights', 200)];
    const t = await play(`https://open.spotify.com/track/${TRACK}?si=abc`);
    await until(() => yt.streams.length > 0);
    expect(spotifyCalls.some((u) => u.includes(`/v1/tracks/${TRACK}`))).toBe(true);
    expect(t.replies[0].embeds[0].data.title).toBe('mu_title');
  });

  test('an album queues every track but only looks up audio when each one is about to play', async () => {
    reset();
    yt.results = () => [YT('x', 200)];
    const t = await play(`https://open.spotify.com/album/${ALBUM}`);
    await until(() => yt.streams.length > 0);
    expect(t.replies[0].content).toContain('mu_added_many:{"n":2}');
    expect(yt.searches.length).toBe(1);
  });

  test('only Spotify links are accepted: YouTube and SoundCloud links are refused', async () => {
    reset();
    for (const link of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://soundcloud.com/a/b', 'https://example.com/song.mp3']) {
      const t = await play(link);
      expect(t.replies[0]).toBe('mu_only_spotify');
    }
    expect(spotifyCalls.length).toBe(0);
    expect(yt.searches.length).toBe(0);
  });

  test('nothing found on Spotify -> not found', async () => {
    reset();
    expect((await play('nothing here')).replies[0]).toBe('mu_not_found');
    expect(yt.searches.length).toBe(0);
  });

  test('a playlist Spotify will not let the bot read gets its own message; a readable one plays', async () => {
    reset();
    playlistOk = false;
    expect((await play(`https://open.spotify.com/playlist/${LIST}`)).replies[0]).toBe('mu_playlist_limited');
    playlistOk = true;
    yt.results = () => [YT('P1', 200)];
    const ok = await play(`https://open.spotify.com/playlist/${LIST}`);
    await until(() => yt.streams.length > 0);
    expect(ok.replies[0].embeds[0].data.description).toContain('P1');
  });
});

describe('without keys, or when Spotify is down', () => {
  test('no keys: song names still play through the audio sources', async () => {
    reset();
    delete process.env.SPOTIFY_CLIENT_ID; delete process.env.SPOTIFY_CLIENT_SECRET;
    yt.results = () => [YT('Some Song', 180)];
    await play('some song');
    await until(() => yt.streams.length > 0);
    expect(yt.searches[0]).toBe('some song');
    expect(spotifyCalls.length).toBe(0);
  });

  test('no keys: a Spotify link says Spotify is unavailable', async () => {
    reset();
    delete process.env.SPOTIFY_CLIENT_ID; delete process.env.SPOTIFY_CLIENT_SECRET;
    expect((await play(`https://open.spotify.com/track/${TRACK}`)).replies[0]).toBe('mu_spotify_fail');
  });

  test('Spotify errors: names fall back to the audio search, links report the problem', async () => {
    reset();
    spotifyDown = true;
    yt.results = () => [YT('Blinding Lights', 200)];
    await play('blinding lights');
    await until(() => yt.streams.length > 0);
    expect(yt.searches[0]).toBe('blinding lights');
    expect((await play(`https://open.spotify.com/track/${TRACK}`)).replies[0]).toBe('mu_spotify_fail');
  });
});

describe('playback', () => {
  test('commands that need a voice channel / a session are still guarded', async () => {
    reset();
    const t = interaction('x');
    t.i.member.voice.channel = null;
    await commands.play.execute(t.i);
    expect(t.replies[0]).toMatchObject({ content: 'mu_need_voice' });
    const s = interaction('');
    await commands.skip.execute(s.i);
    expect(s.replies[0]).toMatchObject({ content: 'mu_nothing' });
  });

  test('YouTube blocked: the song still plays from SoundCloud (kept last: it trips the 10 min YouTube pause)', async () => {
    reset();
    yt.fail = true;
    yt.results = () => [YT('Blinding Lights', 200), YT('Blinding Lights 2', 201)];
    dl.soundcloud = [
      { permalink: 'https://soundcloud.com/someone/blinding-lights-remix', name: 'Totally Different Song', user: { name: 'Someone' }, durationInMs: 200000 },
      { permalink: 'https://soundcloud.com/the-weeknd/blinding-lights', name: 'Blinding Lights', user: { name: 'The Weeknd' }, durationInMs: 200000 },
    ];
    const t = await play('blinding lights');
    await until(() => players.some((p) => p.played.some((r) => r.stream === 'https://cdn.example/x.mp3')));
    expect(yt.streams.length).toBe(2);
    expect(t.sent.some((m) => String(m.content || '').includes('mu_play_error'))).toBe(false);
  });
});

describe('Audius backup (YouTube is already paused by the test above)', () => {
  const au = (id, title, user, duration) => ({ id, title, duration, is_streamable: true, user: { name: user } });

  test('plays the matching Audius track when YouTube is down', async () => {
    reset();
    yt.fail = true;
    audiusData = [au('zz1', 'Blinding Lights (Remix)', 'Random Dj', 200), au('zz2', 'Blinding Lights', 'The Weeknd Fan', 201)];
    yt.results = () => [];
    await play('blinding lights');
    await until(() => players.some((p) => p.played.some((r) => String(r.stream).includes('/tracks/zz2/stream'))));
    expect(audiusCalls[0]).toContain('query=The+Weeknd+Blinding+Lights');
  });

  test('a look-alike by someone else is never played', async () => {
    reset();
    yt.fail = true;
    audiusData = [au('no1', 'Blinding Lights', 'Some Cover Band', 200), au('no2', 'Dracula', 'Tame Impala', 200)];
    dl.soundcloud = [];
    const t = await play('blinding lights');
    await until(() => t.sent.some((m) => String(m.content || '').includes('mu_play_error')));
    expect(players.some((p) => p.played.some((r) => String(r.stream).includes('/tracks/no')))).toBe(false);
  });
});

afterAll(() => {
  // this file stubs globals; leave them as other test files expect to find them
  globalThis.fetch = realFetch;
  globalThis.__G = realG;
});
