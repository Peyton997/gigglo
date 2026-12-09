import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';

const realG = globalThis.__G;
const realFetch = globalThis.fetch;

// --- fakes for everything music.mjs touches ----------------------------------------------------------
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

// --- fake Audius (via global fetch) ----------------------------------------------------------------------
const trk = (id, title, artist, duration = 200, extra = {}) => ({
  id, title, duration, is_streamable: true, permalink: `/${artist.toLowerCase().replace(/\W+/g, '')}/${id}`,
  user: { name: artist }, artwork: { '480x480': `https://img/${id}.jpg` }, ...extra,
});
const res = (data, status = 200) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => ({ data }), text: async () => '' });
let searchData = [];
let resolveData = null;
let playlistData = [];
let apiDown = false;
let audiusDown = false;
let jamendoData = [];
let streamFails = 0; // how many stream requests answer 500 before one works
const apiCalls = [];
const streamed = [];
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.jamendo.com') {
    apiCalls.push('jamendo');
    if (apiDown) return res(null, 503);
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ headers: { status: 'success' }, results: jamendoData }) };
  }
  if (u.hostname.endsWith('storage.jamendo.com')) {
    streamed.push(`jm${u.searchParams.get('trackid')}`);
    return { ok: true, status: 200, url: String(url), headers: { get: (k) => (k === 'content-type' ? 'audio/mpeg' : null) }, body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1])); c.close(); } }) };
  }
  apiCalls.push(u.pathname);
  if (apiDown || audiusDown) return res(null, 503);
  const m = /^\/v1\/tracks\/([^/]+)\/stream$/.exec(u.pathname);
  if (m) {
    streamed.push(m[1]);
    if (streamFails > 0) { streamFails--; return { ...res(null, 500), url: String(url) }; }
    return { ok: true, status: 200, url: 'https://node.example/a.mp3', headers: { get: (k) => (k === 'content-type' ? 'audio/mpeg' : null) }, body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1])); c.close(); } }) };
  }
  if (u.pathname === '/v1/tracks/search') return res(u.searchParams.get('query') === 'nothing here' ? [] : searchData);
  if (u.pathname === '/v1/resolve') return resolveData ? res(resolveData) : res(null, 404);
  if (/^\/v1\/playlists\/[^/]+\/tracks$/.test(u.pathname)) return res(playlistData);
  return res(null, 404);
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
const played = (id) => players.some((p) => p.played.some((r) => r.stream && streamed.includes(id)));

beforeAll(async () => { await import('../music.mjs'); });

function reset() {
  searchData = []; resolveData = null; playlistData = []; apiDown = false; audiusDown = false; jamendoData = []; delete process.env.JAMENDO_CLIENT_ID; streamFails = 0;
  apiCalls.length = 0; streamed.length = 0;
  delete process.env.OWNER_IDS;
  process.env.MUSIC_DAILY_LIMIT_USER = '0'; process.env.MUSIC_DAILY_LIMIT_GLOBAL = '0';
}
afterEach(async () => {
  await commands.stop.execute(interaction('').i);
  reset();
});

// first on purpose: the bot-wide counter starts at zero here
describe('daily limits (optional, off by default)', () => {
  test('the bot-wide cap stops everybody once it is used up', async () => {
    reset();
    process.env.MUSIC_DAILY_LIMIT_GLOBAL = '1';
    searchData = [trk('a1', 'Like Fire', 'Biometrix')];
    await play('like fire', 'ga');
    const t = await play('like fire', 'gb');
    expect(t.replies[0]).toMatch(/^mu_limit_global:\{"max":1,"reset":\d+\}$/);
  });

  test('per person: a playlist is trimmed to what is left, then the next /play is refused', async () => {
    reset();
    process.env.MUSIC_DAILY_LIMIT_USER = '2';
    resolveData = { id: 'pl', playlist_name: 'Mix' };
    playlistData = [trk('p1', 'One', 'A'), trk('p2', 'Two', 'A'), trk('p3', 'Three', 'A')];
    const first = await play('https://audius.co/u/playlist/mix', 'pa');
    await until(() => streamed.length > 0);
    expect(first.replies[0].content).toContain('mu_added_many:{"n":1}');
    expect(first.replies[0].content).toContain('mu_limit_trimmed:{"n":2}');
    searchData = [trk('s1', 'Like Fire', 'Biometrix')];
    expect((await play('like fire', 'pa')).replies[0]).toMatch(/^mu_limit_user:\{"max":2,"reset":\d+\}$/);
    expect(JSON.stringify((await play('like fire', 'pb')).replies[0])).not.toContain('mu_limit');
  });

  test('bot owners play without limits', async () => {
    reset();
    process.env.MUSIC_DAILY_LIMIT_USER = '1';
    process.env.OWNER_IDS = 'boss';
    searchData = [trk('o1', 'Like Fire', 'Biometrix')];
    for (let n = 0; n < 3; n++) expect(JSON.stringify((await play('like fire', 'boss')).replies[0])).not.toContain('mu_limit');
  });
});

describe('Audius', () => {
  test('a song name plays the best Audius match and the card shows cover, link and source', async () => {
    reset();
    searchData = [trk('x1', 'Something Else', 'Other'), trk('x2', 'Like Fire (Remix)', 'Biometrix', 185)];
    const t = await play('like fire');
    await until(() => streamed.includes('x2'));
    const em = t.replies[0].embeds[0].data;
    expect(em.description).toContain('[Like Fire (Remix) — Biometrix](https://audius.co/biometrix/x2)');
    expect(em.description).toContain('3:05');
    expect(em.thumbnail).toBe('https://img/x2.jpg');
    expect(em.footer).toEqual({ text: 'Audius' });
    expect(played('x2')).toBe(true);
  });

  test('an audius.co track link plays that track', async () => {
    reset();
    resolveData = trk('t9', 'Linked', 'Someone');
    await play('https://audius.co/someone/linked');
    await until(() => streamed.includes('t9'));
    expect(apiCalls).toContain('/v1/resolve');
  });

  test('a playlist link queues every track but only streams the first one', async () => {
    reset();
    resolveData = { id: 'pl', playlist_name: 'Mix' };
    playlistData = [trk('q1', 'One', 'A'), trk('q2', 'Two', 'A'), trk('q3', 'Three', 'A')];
    const t = await play('https://audius.co/u/playlist/mix');
    await until(() => streamed.length > 0);
    expect(t.replies[0].content).toContain('mu_added_many:{"n":2}');
    expect(streamed).toEqual(['q1']);
  });

  test('only song names and audius.co links are accepted', async () => {
    reset();
    for (const link of ['https://open.spotify.com/track/abc', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://soundcloud.com/a/b']) {
      expect((await play(link)).replies[0]).toBe('mu_only_audius');
    }
    expect(apiCalls.length).toBe(0);
  });

  test('nothing found, or an audius link that does not exist -> not found', async () => {
    reset();
    expect((await play('nothing here')).replies[0]).toBe('mu_not_found');
    expect((await play('https://audius.co/nobody/nothing')).replies[0]).toBe('mu_not_found');
  });

  test('Audius down -> says so instead of hanging', async () => {
    reset();
    apiDown = true;
    expect((await play('like fire')).replies[0]).toBe('mu_sources_fail');
    expect((await play('https://audius.co/a/b')).replies[0]).toBe('mu_sources_fail');
  });

  test('a stream that fails once is retried and plays', async () => {
    reset();
    searchData = [trk('r1', 'Retry Me', 'Band')];
    streamFails = 1;
    await play('retry me');
    await until(() => players.some((p) => p.played.length > 0) && streamed.length >= 2);
    expect(streamed).toEqual(['r1', 'r1']);
  });

  test('a stream that keeps failing is skipped with a message', async () => {
    reset();
    searchData = [trk('f1', 'Broken', 'Band')];
    streamFails = 5;
    const t = await play('broken');
    await until(() => t.sent.some((m) => String(m.content || '').includes('mu_play_error')));
    expect(streamed.length).toBe(2);
  });
});

describe('Jamendo (second source, needs JAMENDO_CLIENT_ID)', () => {
  const jm = (id, name, artist, duration = 200) => ({ id, name, artist_name: artist, duration, image: `https://jm/${id}.jpg`, shareurl: `https://www.jamendo.com/track/${id}`, audio: `https://prod-1.storage.jamendo.com/?trackid=${id}&format=mp32` });

  test('without a client id Jamendo is never asked', async () => {
    reset();
    searchData = [trk('a1', 'Like Fire', 'Biometrix')];
    jamendoData = [jm('77', 'Like Fire', 'Someone')];
    await play('like fire');
    await until(() => streamed.includes('a1'));
    expect(apiCalls).not.toContain('jamendo');
  });

  test('a result that has every word of the query beats Audius order, and the card says Jamendo', async () => {
    reset();
    process.env.JAMENDO_CLIENT_ID = 'k';
    searchData = [trk('a1', 'Totally Unrelated', 'Nobody')];
    jamendoData = [jm('77', 'Last Christmas', 'Some Band')];
    const t = await play('last christmas');
    await until(() => streamed.includes('jm77'));
    const em = t.replies[0].embeds[0].data;
    expect(em.footer).toEqual({ text: 'Jamendo' });
    expect(em.description).toContain('[Last Christmas — Some Band](https://www.jamendo.com/track/77)');
    expect(em.thumbnail).toBe('https://jm/77.jpg');
  });

  test('Audius down but Jamendo up: still plays', async () => {
    reset();
    process.env.JAMENDO_CLIENT_ID = 'k';
    audiusDown = true;
    jamendoData = [jm('88', 'Like Fire', 'Band')];
    await play('like fire');
    await until(() => streamed.includes('jm88'));
  });

  test('both down -> sources message', async () => {
    reset();
    process.env.JAMENDO_CLIENT_ID = 'k';
    apiDown = true;
    expect((await play('like fire')).replies[0]).toBe('mu_sources_fail');
  });
});

describe('guards', () => {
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
});

afterAll(() => {
  // this file stubs globals; leave them as other test files expect to find them
  globalThis.fetch = realFetch;
  globalThis.__G = realG;
});
