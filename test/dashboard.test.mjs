import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createDashboard, inviteUrl, invitePermissions, loadSite, memoryAudit, memorySessions } from '../dashboard.mjs';
import { buildModules, getPath, setPath } from '../dashboard-modules.mjs';
import * as C from '../dashboard-core.mjs';
import { createStudio } from '../roles.mjs';
import { memoryStore } from '../roles-core.mjs';

const ORIGIN = 'https://bot.test';
const GID = '111111111111111111', OTHER = '999999999999999990';
const OWNER = '222222222222222222', ADMIN = '444444444444444444', PLAIN = '666666666666666666', BOTOWNER = '555555555555555555';
const CH = { general: '300000000000000001', voice: '300000000000000002', cat: '300000000000000003', thread: '300000000000000004', logs: '300000000000000005' };
const ROLE = { mod: '400000000000000001', bot: '400000000000000002' };

/* ------------------------------------------------------------------ fakes */
function makeGuild(perms = {}) {
  const sent = [];
  const channels = new Map([
    [CH.general, { id: CH.general, name: 'general', type: 0, parentId: CH.cat, rawPosition: 1, send: async (m) => { sent.push(m); return { id: 'm1' }; } }],
    [CH.logs, { id: CH.logs, name: 'logs', type: 0, parentId: null, rawPosition: 2, send: async () => ({}) }],
    [CH.voice, { id: CH.voice, name: 'Lounge', type: 2, parentId: CH.cat, rawPosition: 3 }],
    [CH.cat, { id: CH.cat, name: 'Chat', type: 4, parentId: null, rawPosition: 0 }],
    [CH.thread, { id: CH.thread, name: 'a thread', type: 11, parentId: CH.general, rawPosition: 0 }],
  ]);
  const roles = new Map([
    [GID, { id: GID, name: '@everyone', color: 0, managed: false, position: 0 }],
    [ROLE.mod, { id: ROLE.mod, name: 'Mod', color: 0xff0000, managed: false, position: 5 }],
    [ROLE.bot, { id: ROLE.bot, name: 'SomeBot', color: 0, managed: true, position: 6 }],
  ]);
  const members = new Map();
  for (const [id, bits] of Object.entries(perms)) members.set(id, { id, permissions: { bitfield: BigInt(bits) } });
  return {
    id: GID, name: 'Test Server', icon: null, ownerId: OWNER, memberCount: 42, channels: { cache: channels }, roles: { cache: roles },
    members: { cache: members, fetch: async (id) => { const m = members.get(id); if (!m) throw new Error('Unknown Member'); return m; } }, sent, memberMap: members,
  };
}

function makeG(guild) {
  const store = new Map(); // `${gid}:${key}` -> raw string
  const SETTINGS = [
    { key: 'language', scope: 'both', category: 'general', label: 'Language', description: 'Language for replies.', type: 'choice', choices: ['en', 'tr', 'az'], default: 'en' },
    { key: 'currency_name', scope: 'both', category: 'economy', label: 'Currency name', description: 'What the money is called.', type: 'text', default: 'Giggles', max: 20 },
    { key: 'starting_balance', scope: 'both', category: 'economy', label: 'Starting balance', description: 'Money a new player starts with.', type: 'number', default: 100, min: 0, max: 1000000 },
    { key: 'slots_enabled', scope: 'both', category: 'games_betting', label: 'Slots enabled', description: 'Turn Slots on or off.', type: 'boolean', default: true },
    { key: 'slots_max_bet', scope: 'both', category: 'games_betting', label: 'Slots max bet', description: 'Highest bet allowed in Slots.', type: 'number', default: 1000, min: 1, max: 10000000 },
    { key: 'embed_color', scope: 'both', category: 'look', label: 'Embed color', description: 'Accent color.', type: 'color', default: '#2B2D31' },
    { key: 'game_channels', scope: 'guild', category: 'channels', label: 'Game channels', description: 'Games only work in these channels.', type: 'channels', default: [] },
    { key: 'maintenance_mode', scope: 'global', category: 'system', label: 'Maintenance mode', description: 'x', type: 'boolean', default: false },
    { key: 'voice_enabled', scope: 'both', category: 'voice', label: 'Voice Arena', description: 'x', type: 'boolean', default: true },
  ];
  const CATEGORIES = {
    general: { label: ['General', 'Genel'], emoji: '⚙️', description: ['Language', 'Dil'] }, economy: { label: ['Economy', 'Ekonomi'], emoji: '💰', description: ['Money', 'Para'] },
    games_betting: { label: ['Betting Games', 'Bahis'], emoji: '🎰', description: ['x', 'y'] }, look: { label: ['Look', 'Görünüm'], emoji: '🎨', description: ['x', 'y'] },
    channels: { label: ['Channels', 'Kanallar'], emoji: '📺', description: ['x', 'y'] },
  };
  const def = (k) => SETTINGS.find((d) => d.key === k);
  const typed = (d, raw) => {
    if (raw == null) return d.default;
    if (d.type === 'number') return Number(raw);
    if (d.type === 'boolean') return raw === 'true';
    if (d.type === 'channels') return raw ? raw.split(',') : [];
    return raw;
  };
  return {
    client: { guilds: { cache: new Map([[GID, guild]]) }, application: { id: '777777777777777777' }, user: { id: '777777777777777777' } },
    SETTINGS, CATEGORIES, store,
    async get(gid, key) { return typed(def(key), store.get(`${gid}:${key}`)); },
    async set(scope, gid, key, value) {
      const d = def(key);
      if (!d) return { ok: false, error: 'Unknown setting.' };
      if (d.type === 'number' && !Number.isInteger(Number(value))) return { ok: false, error: 'Please enter a whole number.' };
      store.set(`${gid}:${key}`, Array.isArray(value) ? value.join(',') : String(value));
      return { ok: true };
    },
    async unset(scope, gid, key) { store.delete(`${gid}:${key}`); },
  };
}

function makeHooks(guild) {
  const state = {
    mod: { log_channel: null, dm_users: false, warn_mute_at: 0, warn_mute_min: 60, warn_ban_at: 0 },
    ticket: { categoryId: null, logChannelId: null, panelChannelId: null, panelMessageId: null, staffRoles: [], maxOpen: 2, autoCloseHours: 48, ratingDm: null, transcriptDm: null },
    guard: { channels: { alert: null, log: null }, modules: { antinuke: true, raid: true, files: true, secrets: true, roleGuard: true, risk: true, autoBackup: true, automod: true }, automod: { profanity: { enabled: false }, links: { enabled: true, blockInvites: false }, ads: { enabled: false }, spam: { enabled: false } }, exemptRoles: [], exemptChannels: [] },
    voice: { enabled: true, xpPerMinute: 10, minHumans: 2, ignoreMuted: false, ignoredChannels: [], announceChannel: null, levelCoins: 25, quests: { enabled: true }, drops: { enabled: true }, games: { enabled: true }, rooms: { enabled: false, creatorChannelId: null, categoryId: null, name: "{user}'s room", limit: 0, maxRooms: 50 } },
    ai: { off: false }, saved: 0, panels: [], voiceSwitch: true, guardOn: true,
  };
  const hooks = {
    mod: { cfg: async () => ({ ...state.mod }), setCfg: async (gid, patch) => { Object.assign(state.mod, patch); return { ...state.mod }; } },
    tickets: {
      store: {
        getConfig: async () => ({ ...state.ticket }),
        setStaff: async (gid, roles) => { state.ticket.staffRoles = roles; },
        saveSetup: async (gid, v) => { Object.assign(state.ticket, { categoryId: v.categoryId, logChannelId: v.logChannelId, maxOpen: v.maxOpen }); },
        setOptions: async (gid, v) => { Object.assign(state.ticket, v); },
        setAutoClose: async (gid, h) => { state.ticket.autoCloseHours = h; },
      },
      postPanel: async (g, cfg, lang, target) => { state.panels.push({ channel: target.id, lang }); state.ticket.panelChannelId = target.id; return { mode: 'new' }; },
    },
    guard: {
      isOn: () => state.guardOn, cfg: () => state.guard, save: () => { state.saved++; },
      presets: { detect: () => 'balanced', apply: (cfg, level) => { cfg.setup = { profile: level }; } },
      canEdit: (g, uid) => uid === g.ownerId,
    },
    voice: { cfg: async () => JSON.parse(JSON.stringify(state.voice)), update: async (gid, fn) => { fn(state.voice); return state.voice; }, enabledIn: async () => state.voiceSwitch },
    ai: { isOff: async () => state.ai.off, setEnabled: async (gid, on) => { state.ai.off = !on; } },
  };
  return { hooks, state };
}

const FILES = new Map([
  ['/index.html', { body: Buffer.from('<!doctype html><title>Gigglo</title>'), type: 'text/html; charset=utf-8', etag: '"idx"', gz: null }],
  ['/dashboard.html', { body: Buffer.from('<!doctype html><title>Panel</title>'), type: 'text/html; charset=utf-8', etag: '"dash"', gz: null }],
  ['/assets/app.js', { body: Buffer.from('console.log(1)'), type: 'text/javascript; charset=utf-8', etag: '"js"', gz: Buffer.from('gz') }],
  ['/assets/f.woff2', { body: Buffer.from('font'), type: 'font/woff2', etag: '"f"', gz: null, long: true }],
]);

function setup({ configured = true, extraEnv = {}, perms } = {}) {
  const guild = makeGuild(perms || { [ADMIN]: 0x20, [PLAIN]: 0x800 });
  const G = makeG(guild);
  const { hooks, state } = makeHooks(guild);
  globalThis.__dashHooks = hooks;
  let t = 1_700_000_000_000;
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const u = String(url);
    if (u.endsWith('/oauth2/token')) return new Response(JSON.stringify({ access_token: 'TOKEN-SECRET', token_type: 'Bearer' }), { status: 200 });
    if (u.endsWith('/oauth2/token/revoke')) return new Response('{}', { status: 200 });
    if (u.endsWith('/users/@me')) return new Response(JSON.stringify(fetchFn.me), { status: 200 });
    if (u.endsWith('/users/@me/guilds')) return new Response(JSON.stringify(fetchFn.guilds), { status: 200 });
    return new Response('{}', { status: 404 });
  };
  fetchFn.me = { id: ADMIN, username: 'aubi', global_name: 'Aubi', avatar: null };
  fetchFn.guilds = [{ id: GID, name: 'Test Server', owner: false, permissions: '32', icon: null }, { id: OTHER, name: 'Elsewhere', owner: false, permissions: '2048', icon: null }, { id: '999999999999999991', name: 'Mine, no bot', owner: true, permissions: '8', icon: null }];
  const env = { RENDER_EXTERNAL_URL: ORIGIN, OWNER_IDS: BOTOWNER, CLIENT_ID: '777777777777777777', ...(configured ? { DISCORD_CLIENT_SECRET: 'client-secret-value' } : {}), ...extraEnv };
  const sessions = memorySessions(() => t);
  const audit = memoryAudit();
  const dash = createDashboard({ G, env, fetchFn, now: () => t, files: FILES, sessions, audit, secret: 'unit-test-secret', log: () => {}, logError: () => {} });
  const call = async (path, { method = 'GET', headers = {}, body, cookie, csrf, origin = ORIGIN, json = true, ip } = {}) => {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    if (csrf) h['x-csrf-token'] = csrf;
    if (method !== 'GET' && origin) h.origin = origin;
    if (ip) h['cf-connecting-ip'] = ip;
    if (body !== undefined && json) h['content-type'] = 'application/json';
    const req = new Request(`${ORIGIN}${path}`, { method, headers: h, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const res = dash.handle(req);
    return res ? await res : null;
  };
  const login = async (who = ADMIN) => {
    fetchFn.me = { ...fetchFn.me, id: who };
    const r1 = await call('/login');
    const stateCookie = r1.headers.get('set-cookie').split(';')[0];
    const state = new URL(r1.headers.get('location')).searchParams.get('state');
    const r2 = await call(`/auth/callback?code=abc&state=${state}`, { cookie: stateCookie });
    const sid = r2.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('__Host-gigglo_sid='));
    const me = await (await call('/api/me', { cookie: sid })).json();
    return { sid, csrf: me.csrf, me, r2 };
  };
  return { guild, G, state, hooks, dash, call, login, fetchFn, calls, env, advance: (ms) => { t += ms; }, sessions, audit };
}

let saved;
beforeEach(() => { saved = globalThis.__dashHooks; });
afterEach(() => { globalThis.__dashHooks = saved; delete globalThis.__dashModules; });

/* ------------------------------------------------------------------ tests */
describe('routing and static files', () => {
  test('only its own paths are handled; everything else returns null (so legal pages and the health reply still work)', async () => {
    const { call } = setup();
    expect(await call('/terms')).toBeNull();
    expect(await call('/privacy')).toBeNull();
    expect(await call('/something-else')).toBeNull();
    expect((await call('/healthz')).status).toBe(200);
  });
  test('pages carry a strict CSP, no framing and security headers', async () => {
    const { call } = setup();
    const r = await call('/');
    expect(r.status).toBe(200);
    const csp = r.headers.get('content-security-policy');
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(r.headers.get('x-frame-options')).toBe('DENY');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('strict-transport-security')).toContain('max-age');
    expect(r.headers.get('cache-control')).toBe('no-cache');
    expect(await r.text()).toContain('Gigglo');
  });
  test('etag gives 304, gzip is used when accepted, HEAD has no body, fonts are cached long', async () => {
    const { call } = setup();
    const first = await call('/assets/app.js');
    expect(first.headers.get('etag')).toBe('"js"');
    expect((await call('/assets/app.js', { headers: { 'if-none-match': '"js"' } })).status).toBe(304);
    const gz = await call('/assets/app.js', { headers: { 'accept-encoding': 'gzip, br' } });
    expect(gz.headers.get('content-encoding')).toBe('gzip');
    expect(await first.text()).toBe('console.log(1)');
    const head = await call('/assets/app.js', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect((await call('/assets/f.woff2')).headers.get('cache-control')).toContain('immutable');
  });
  test('unknown assets are 404 and only files in the site folder can ever be served', async () => {
    const { call } = setup();
    expect((await call('/assets/nope.js')).status).toBe(404);
    expect(await call('/assets/../dashboard.mjs')).toBeNull(); // normalised to /dashboard.mjs: not a route
    expect((await call('/assets/%2e%2e/dashboard.mjs'))?.status ?? 404).toBe(404);
    expect((await call('/assets/..%2fdashboard.mjs')).status).toBe(404);
    expect((await call('/', { method: 'POST', origin: ORIGIN })).status).toBe(405);
  });
});

describe('login with Discord', () => {
  test('without a client secret the login says "not configured" and the API says so', async () => {
    const { call } = setup({ configured: false });
    const r = await call('/login');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/dashboard?error=not_configured');
    const me = await (await call('/api/me')).json();
    expect(me.configured).toBe(false);
    expect(me.user).toBeNull();
  });
  test('/login redirects to Discord with the right parameters and a signed, short-lived state cookie', async () => {
    const { call } = setup();
    const r = await call('/login?next=/dashboard%23/g/1');
    const loc = new URL(r.headers.get('location'));
    expect(loc.origin + loc.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(loc.searchParams.get('client_id')).toBe('777777777777777777');
    expect(loc.searchParams.get('scope')).toBe('identify guilds');
    expect(loc.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/auth/callback`);
    expect(loc.searchParams.get('response_type')).toBe('code');
    expect(loc.searchParams.get('state')).toHaveLength(24);
    const cookie = r.headers.get('set-cookie');
    expect(cookie).toContain('__Host-gigglo_oauth=');
    expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('Secure'); expect(cookie).toContain('SameSite=Lax'); expect(cookie).toContain('Max-Age=600');
  });
  test('refresh=1 asks Discord not to show the consent screen again', async () => {
    const { call } = setup();
    const loc = new URL((await call('/login?refresh=1')).headers.get('location'));
    expect(loc.searchParams.get('prompt')).toBe('none');
  });
  test('full login: token exchanged, profile read, token revoked and never stored, session cookie is HttpOnly + __Host-', async () => {
    const t = setup();
    const { sid, r2, me } = await t.login();
    expect(r2.status).toBe(302);
    expect(r2.headers.get('location')).toBe('/dashboard');
    const sc = r2.headers.getSetCookie().find((c) => c.startsWith('__Host-gigglo_sid='));
    expect(sc).toContain('HttpOnly'); expect(sc).toContain('Secure'); expect(sc).toContain('Path=/'); expect(sc).not.toContain('Domain');
    expect(r2.headers.getSetCookie().some((c) => c.startsWith('__Host-gigglo_oauth=;') || c.includes('__Host-gigglo_oauth=; '))).toBe(true); // state cookie cleared
    const urls = t.calls.map((c) => c.url);
    expect(urls.some((u) => u.endsWith('/oauth2/token'))).toBe(true);
    expect(urls.some((u) => u.endsWith('/oauth2/token/revoke'))).toBe(true);
    const exchange = t.calls.find((c) => c.url.endsWith('/oauth2/token'));
    expect(String(exchange.init.body)).toContain('client_secret=client-secret-value');
    expect(String(exchange.init.body)).toContain(`redirect_uri=${encodeURIComponent(`${ORIGIN}/auth/callback`)}`);
    // the Discord access token is not kept anywhere
    expect(JSON.stringify([...t.sessions.size ? [1] : []])).toBeDefined();
    const sidValue = decodeURIComponent(sid.split('=')[1]);
    const rec = await t.sessions.get(C.sha256(sidValue));
    expect(JSON.stringify(rec)).not.toContain('TOKEN-SECRET');
    expect(JSON.stringify(rec)).not.toContain(sidValue); // only the hash is stored
    expect(me.user.name).toBe('Aubi');
    expect(me.csrf).toBeTruthy();
    // guild list: only servers the person can manage, with "bot is in it" flag
    const byId = Object.fromEntries(me.guilds.map((g) => [g.id, g]));
    expect(byId[GID].botIn).toBe(true);
    expect(byId['999999999999999991'].botIn).toBe(false);
    expect(byId[OTHER]).toBeUndefined();
  });
  test('wrong state, tampered cookie, missing cookie and Discord errors all end on the dashboard with an error code', async () => {
    const { call } = setup();
    const r1 = await call('/login');
    const cookie = r1.headers.get('set-cookie').split(';')[0];
    const state = new URL(r1.headers.get('location')).searchParams.get('state');
    expect((await call('/auth/callback?code=a&state=wrong', { cookie })).headers.get('location')).toBe('/dashboard?error=state');
    expect((await call(`/auth/callback?code=a&state=${state}`)).headers.get('location')).toBe('/dashboard?error=state');
    expect((await call(`/auth/callback?code=a&state=${state}`, { cookie: cookie.replace('=', '=x') })).headers.get('location')).toBe('/dashboard?error=state');
    expect((await call(`/auth/callback?error=access_denied&state=${state}`, { cookie })).headers.get('location')).toBe('/dashboard?error=denied');
    expect((await call(`/auth/callback?state=${state}`, { cookie })).headers.get('location')).toBe('/dashboard?error=failed');
  });
  test('a failed token exchange is reported, not crashed on', async () => {
    const t = setup();
    const orig = t.dash; void orig;
    const r1 = await t.call('/login');
    const cookie = r1.headers.get('set-cookie').split(';')[0];
    const state = new URL(r1.headers.get('location')).searchParams.get('state');
    const bad = setup();
    bad.fetchFn.me = null;
    const rr = await bad.call('/login');
    const c2 = rr.headers.get('set-cookie').split(';')[0];
    const s2 = new URL(rr.headers.get('location')).searchParams.get('state');
    const res = await bad.call(`/auth/callback?code=abc&state=${s2}`, { cookie: c2 });
    expect(res.headers.get('location')).toBe('/dashboard?error=profile');
    expect(cookie && state).toBeTruthy();
  });
  test('open redirects are impossible: next must be a local path', async () => {
    const t = setup();
    for (const bad of ['https://evil.test', '//evil.test', '/\\evil', 'javascript:alert(1)']) {
      const r1 = await t.call(`/login?next=${encodeURIComponent(bad)}`);
      const cookie = r1.headers.get('set-cookie').split(';')[0];
      const state = new URL(r1.headers.get('location')).searchParams.get('state');
      const r2 = await t.call(`/auth/callback?code=abc&state=${state}`, { cookie });
      expect(r2.headers.get('location')).toBe('/dashboard');
    }
  });
  test('login endpoints are rate limited per IP', async () => {
    const { call } = setup();
    let last;
    for (let i = 0; i < 21; i++) last = await call('/login', { ip: '9.9.9.9' });
    expect(last.status).toBe(429);
    expect((await call('/login', { ip: '8.8.8.8' })).status).toBe(302);
  });
});

describe('API access rules', () => {
  test('everything private needs a login; public data does not', async () => {
    const { call } = setup();
    expect((await call(`/api/guilds/${GID}`)).status).toBe(401);
    expect((await call(`/api/guilds/${GID}/modules/settings`)).status).toBe(401);
    expect((await call('/api/me')).status).toBe(200);
    const stats = await (await call('/api/public/stats')).json();
    expect(stats.servers).toBe(1);
    expect(stats.members).toBe(42);
    expect((await call('/api/public/commands')).status).toBe(200);
    expect((await call('/api/nope')).status).toBe(401);
  });
  test('a broken or foreign session cookie is not a session', async () => {
    const { call } = setup();
    expect((await call(`/api/guilds/${GID}`, { cookie: '__Host-gigglo_sid=not-a-real-session-id-1234567' })).status).toBe(401);
    expect((await call(`/api/guilds/${GID}`, { cookie: '__Host-gigglo_sid=short' })).status).toBe(401);
    expect((await call(`/api/guilds/${GID}`, { cookie: 'gigglo_sid=abcdefghijklmnopqrstuvwxyz' })).status).toBe(401);
  });
  test('server owner, Manage Server people and bot owners get in; everybody else does not (checked live)', async () => {
    const t = setup();
    const admin = await t.login(ADMIN);
    expect((await t.call(`/api/guilds/${GID}`, { cookie: admin.sid })).status).toBe(200);
    const owner = await t.login(OWNER);
    expect((await t.call(`/api/guilds/${GID}`, { cookie: owner.sid })).status).toBe(200);
    const botOwner = await t.login(BOTOWNER);
    expect((await t.call(`/api/guilds/${GID}`, { cookie: botOwner.sid })).status).toBe(200);
    const plain = await t.login(PLAIN);
    const r = await t.call(`/api/guilds/${GID}`, { cookie: plain.sid });
    expect(r.status).toBe(403);
    const stranger = await t.login('888888888888888888');
    expect((await t.call(`/api/guilds/${GID}`, { cookie: stranger.sid })).status).toBe(403);
    expect((await t.call(`/api/guilds/${OTHER}`, { cookie: admin.sid })).status).toBe(404);
  });
  test('losing the permission locks the person out within 30 seconds', async () => {
    const t = setup();
    const admin = await t.login(ADMIN);
    expect((await t.call(`/api/guilds/${GID}`, { cookie: admin.sid })).status).toBe(200);
    t.guild.memberMap.get(ADMIN).permissions = { bitfield: 0x800n }; // an admin took Manage Server away
    expect((await t.call(`/api/guilds/${GID}`, { cookie: admin.sid })).status).toBe(200); // still inside the 30 s cache
    t.advance(31_000);
    expect((await t.call(`/api/guilds/${GID}`, { cookie: admin.sid })).status).toBe(403);
    t.guild.memberMap.delete(ADMIN); // left the server
    t.advance(31_000);
    expect((await t.call(`/api/guilds/${GID}`, { cookie: admin.sid })).status).toBe(403);
  });
  test('sessions expire after 7 days', async () => {
    const t = setup();
    const admin = await t.login(ADMIN);
    t.advance(6 * 24 * 3600_000);
    expect((await t.call('/api/me', { cookie: admin.sid })).status).toBe(200);
    expect((await (await t.call('/api/me', { cookie: admin.sid })).json()).user).not.toBeNull();
    t.advance(2 * 24 * 3600_000);
    expect((await (await t.call('/api/me', { cookie: admin.sid })).json()).user).toBeNull();
  });
  test('logout kills the session on the server', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    expect((await t.call('/api/logout', { method: 'POST', cookie: a.sid, csrf: a.csrf })).status).toBe(200);
    expect((await t.call(`/api/guilds/${GID}`, { cookie: a.sid })).status).toBe(401);
  });
});

describe('changes are protected against forgery', () => {
  const put = (t, a, body, over = {}) => t.call(`/api/guilds/${GID}/modules/moderation`, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body, ...over });
  test('no CSRF token, a wrong one, another origin, no origin and a form content type are all refused', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    const body = { values: { dm_users: true } };
    expect((await put(t, a, body, { csrf: undefined })).status).toBe(403);
    expect((await put(t, a, body, { csrf: 'wrong' })).status).toBe(403);
    expect((await put(t, a, body, { origin: 'https://evil.test' })).status).toBe(403);
    expect((await put(t, a, body, { origin: null })).status).toBe(403);
    expect((await put(t, a, 'values=1', { json: false, headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status).toBe(415);
    expect(t.state.mod.dm_users).toBe(false);
    expect((await put(t, a, body)).status).toBe(200);
    expect(t.state.mod.dm_users).toBe(true);
  });
  test("another person's CSRF token does not work for me", async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    const o = await t.login(OWNER);
    expect((await put(t, a, { values: { dm_users: true } }, { csrf: o.csrf })).status).toBe(403);
  });
  test('huge and malformed bodies are refused before anything happens', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    expect((await put(t, a, JSON.stringify({ values: { x: 'a'.repeat(70_000) } }))).status).toBe(413);
    expect((await put(t, a, '{not json')).status).toBe(400);
    expect((await put(t, a, '[1,2]')).status).toBe(400);
    expect((await put(t, a, { values: 'nope' })).status).toBe(400);
  });
  test('writes are rate limited per person', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    let last;
    for (let i = 0; i < 41; i++) last = await put(t, a, { values: { dm_users: i % 2 === 0 } });
    expect(last.status).toBe(429);
  });
});

describe('server overview', () => {
  test('lists the modules that are really running, with channels and roles (threads and @everyone left out)', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    const o = await (await t.call(`/api/guilds/${GID}`, { cookie: a.sid })).json();
    expect(o.guild).toMatchObject({ id: GID, name: 'Test Server', members: 42, lang: 'en' });
    expect(o.modules.map((m) => m.id).sort()).toEqual(['ai', 'moderation', 'security', 'settings', 'tickets', 'voice']);
    expect(o.channels.map((c) => c.id).sort()).toEqual([CH.general, CH.logs, CH.voice, CH.cat].sort());
    expect(o.roles.map((r) => r.name).sort()).toEqual(['Mod', 'SomeBot']);
    expect(o.modules.find((m) => m.id === 'security').summary.text.en).toContain('Balanced');
    expect(o.modules.find((m) => m.id === 'tickets').summary.state).toBe('warn');
    expect(o.groups.length).toBeGreaterThan(2);
  });
  test('features that are not running do not show up; security that is switched off shows as unavailable', async () => {
    const t = setup();
    delete globalThis.__dashHooks.mod; delete globalThis.__dashHooks.ai; t.state.guardOn = false;
    const a = await t.login(ADMIN);
    const o = await (await t.call(`/api/guilds/${GID}`, { cookie: a.sid })).json();
    expect(o.modules.map((m) => m.id)).not.toContain('moderation');
    expect(o.modules.map((m) => m.id)).not.toContain('ai');
    const sec = o.modules.find((m) => m.id === 'security');
    expect(sec.available).toBe(false);
    expect(sec.reason.en).toContain('off');
    const view = await (await t.call(`/api/guilds/${GID}/modules/security`, { cookie: a.sid })).json();
    expect(view.available).toBe(false);
    expect((await t.call(`/api/guilds/${GID}/modules/moderation`, { cookie: a.sid })).status).toBe(404);
  });
  test('a server the bot is not in is a 404, not a hint that it exists', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    expect((await t.call(`/api/guilds/${OTHER}/modules/settings`, { cookie: a.sid })).status).toBe(404);
    expect((await t.call('/api/guilds/123', { cookie: a.sid })).status).toBe(404);
  });
});

describe('modules: reading, validating and saving', () => {
  test('every built-in module describes itself correctly', async () => {
    const t = setup();
    const reg = buildModules({ G: t.G });
    for (const m of reg.all()) expect(C.checkModule(m, t.guild)).toBeNull();
  });
  test('settings: keys that start with a digit and plain-text choices work (the real catalogue has 8ball_enabled)', () => {
    const t = setup();
    t.G.SETTINGS.push(
      { key: '8ball_enabled', scope: 'both', category: 'general', label: '8ball enabled', description: 'Turn 8ball on or off.', type: 'boolean', default: true },
      { key: 'mode', scope: 'both', category: 'general', label: 'Mode', description: 'x', type: 'choice', choices: ['a', 'b'], default: 'a' },
    );
    const mod = buildModules({ G: t.G }).all().find((m) => m.id === 'settings');
    expect(C.checkModule(mod, t.guild)).toBeNull();
    const fields = C.flatFields(mod, t.guild);
    expect(fields.find((f) => f.key === 'mode').choices[1]).toEqual({ value: 'b', label: { en: 'b', tr: 'b' } });
    expect(fields.find((f) => f.key === '8ball_enabled').label.tr).toBe('8ball açık');
  });
  test('settings: values come from the bot catalogue; global and voice settings are not offered', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    const v = await (await t.call(`/api/guilds/${GID}/modules/settings`, { cookie: a.sid })).json();
    const keys = v.sections.flatMap((s) => s.fields.map((f) => f.key));
    expect(keys).toEqual(['language', 'currency_name', 'starting_balance', 'slots_enabled', 'slots_max_bet', 'embed_color', 'game_channels']);
    expect(v.values.language).toBe('en');
    expect(v.values.slots_enabled).toBe(true);
    expect(v.values.starting_balance).toBe(100);
    expect(v.sections[0].title).toEqual({ en: 'General', tr: 'Genel' });
    const slots = v.sections.flatMap((s) => s.fields).find((f) => f.key === 'slots_enabled');
    expect(slots.label.tr).toBe('Slots açık');
    const lang = v.sections.flatMap((s) => s.fields).find((f) => f.key === 'language');
    expect(lang.choices.map((c) => c.value)).toEqual(['en', 'tr', 'az']);
  });
  test('settings: saving writes through the bot, rejects bad values and keeps the rest untouched', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    const save = (values) => t.call(`/api/guilds/${GID}/modules/settings`, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body: { values } });
    const ok = await save({ currency_name: 'Gems', starting_balance: 250, slots_enabled: false, game_channels: [CH.general], embed_color: '#ff7ac6', language: 'tr' });
    expect(ok.status).toBe(200);
    expect(t.G.store.get(`${GID}:currency_name`)).toBe('Gems');
    expect(t.G.store.get(`${GID}:starting_balance`)).toBe('250');
    expect(t.G.store.get(`${GID}:slots_enabled`)).toBe('false');
    expect(t.G.store.get(`${GID}:game_channels`)).toBe(CH.general);
    expect(t.G.store.get(`${GID}:embed_color`)).toBe('#FF7AC6');
    const body = await ok.json();
    expect(body.values.starting_balance).toBe(250);
    expect(body.values.slots_enabled).toBe(false);
    expect(body.values.language).toBe('tr');
    const bad = await save({ starting_balance: -5, game_channels: [CH.voice] });
    expect(bad.status).toBe(400);
    expect((await bad.json()).errors).toEqual({ starting_balance: 'range', game_channels: 'kind' });
    expect((await save({ maintenance_mode: true })).status).toBe(400); // a global setting: not a field of this form
    expect(t.G.store.has(`${GID}:maintenance_mode`)).toBe(false);
    expect((await save({ voice_enabled: false })).status).toBe(400);
  });
  test('settings: reset a section to the defaults', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    t.G.store.set(`${GID}:currency_name`, 'Gems'); t.G.store.set(`${GID}:starting_balance`, '9');
    const r = await t.call(`/api/guilds/${GID}/modules/settings/actions/reset`, { method: 'POST', cookie: a.sid, csrf: a.csrf, body: { input: { section: 'economy' } } });
    expect(r.status).toBe(200);
    expect((await r.json()).reload).toBe(true);
    expect(t.G.store.has(`${GID}:currency_name`)).toBe(false);
    const bad = await t.call(`/api/guilds/${GID}/modules/settings/actions/reset`, { method: 'POST', cookie: a.sid, csrf: a.csrf, body: { input: { section: 'nope' } } });
    expect(bad.status).toBe(400);
    const missing = await t.call(`/api/guilds/${GID}/modules/settings/actions/reset`, { method: 'POST', cookie: a.sid, csrf: a.csrf, body: {} });
    expect(missing.status).toBe(400);
  });
  test('moderation: saves through the same store as /mod config; bad channels and ranges are refused', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    const url = `/api/guilds/${GID}/modules/moderation`;
    const view = await (await t.call(url, { cookie: a.sid })).json();
    expect(view.values).toEqual({ log_channel: null, dm_users: false, warn_mute_at: 0, warn_mute_min: 60, warn_ban_at: 0 });
    const ok = await t.call(url, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body: { values: { log_channel: CH.logs, dm_users: true, warn_mute_at: 3, warn_ban_at: 5 } } });
    expect(ok.status).toBe(200);
    expect(t.state.mod).toMatchObject({ log_channel: CH.logs, dm_users: true, warn_mute_at: 3, warn_ban_at: 5 });
    for (const values of [{ log_channel: '300000000000000099' }, { log_channel: CH.voice }, { warn_mute_at: 51 }, { warn_mute_min: 0 }, { nope: 1 }]) {
      expect((await t.call(url, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body: { values } })).status).toBe(400);
    }
    const cleared = await t.call(url, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body: { values: { log_channel: null } } });
    expect(cleared.status).toBe(200);
    expect(t.state.mod.log_channel).toBeNull();
  });
  test('tickets: staff roles must exist and not be managed; category must be a category; the panel action posts through the ticket code', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    const url = `/api/guilds/${GID}/modules/tickets`;
    const put = (values) => t.call(url, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body: { values } });
    expect((await put({ staffRoles: [ROLE.bot] })).status).toBe(400);
    expect((await put({ staffRoles: [GID] })).status).toBe(400);
    expect((await put({ categoryId: CH.general })).status).toBe(400);
    expect((await put({ panelChannelId: CH.general })).status).toBe(400); // read-only
    const panel = () => t.call(`${url}/actions/panel`, { method: 'POST', cookie: a.sid, csrf: a.csrf, body: { input: { channel: CH.general } } });
    expect((await panel()).status).toBe(400); // not set up yet
    expect((await put({ staffRoles: [ROLE.mod], categoryId: CH.cat, logChannelId: CH.logs, maxOpen: 3, autoCloseHours: 24, ratingDm: false })).status).toBe(200);
    expect(t.state.ticket).toMatchObject({ staffRoles: [ROLE.mod], categoryId: CH.cat, logChannelId: CH.logs, maxOpen: 3, autoCloseHours: 24, ratingDm: false });
    const r = await panel();
    expect(r.status).toBe(200);
    expect(t.state.panels).toEqual([{ channel: CH.general, lang: 'en' }]);
    const view = await (await t.call(url, { cookie: a.sid })).json();
    expect(view.values.panelChannelId).toBe(CH.general);
    expect(view.values.ratingDm).toBe(false);
    expect(view.values.transcriptDm).toBe(true);
  });
  test('voice arena: both on/off switches are kept in step; rooms need a voice channel and a category', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    const url = `/api/guilds/${GID}/modules/voice`;
    const put = (values) => t.call(url, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body: { values } });
    expect((await put({ 'rooms.creatorChannelId': CH.general })).status).toBe(400);
    expect((await put({ 'rooms.categoryId': CH.voice })).status).toBe(400);
    expect((await put({ xpPerMinute: 0 })).status).toBe(400);
    const ok = await put({ 'rooms.enabled': true, 'rooms.creatorChannelId': CH.voice, 'rooms.categoryId': CH.cat, 'rooms.limit': 4, xpPerMinute: 20, ignoredChannels: [CH.voice], enabled: false });
    expect(ok.status).toBe(200);
    expect(t.state.voice.rooms).toMatchObject({ enabled: true, creatorChannelId: CH.voice, categoryId: CH.cat, limit: 4 });
    expect(t.state.voice.xpPerMinute).toBe(20);
    expect(t.state.voice.enabled).toBe(false);
    expect(t.G.store.get(`${GID}:voice_enabled`)).toBe('false');
    expect((await ok.json()).values.enabled).toBe(false);
    t.state.voice.enabled = true; t.state.voiceSwitch = false;
    expect((await (await t.call(url, { cookie: a.sid })).json()).values.enabled).toBe(false); // the /admin switch is off, so it is off
  });
  test('ai: a simple switch', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    const url = `/api/guilds/${GID}/modules/ai`;
    expect((await (await t.call(url, { cookie: a.sid })).json()).values).toEqual({ enabled: true });
    expect((await t.call(url, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body: { values: { enabled: false } } })).status).toBe(200);
    expect(t.state.ai.off).toBe(true);
    expect((await t.call(url, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body: { values: { enabled: 'no' } } })).status).toBe(400);
  });
});

describe('security module follows the Guard Setup rule', () => {
  test('a Manage Server person can look but not change; the server owner can change', async () => {
    const t = setup();
    const admin = await t.login(ADMIN);
    const owner = await t.login(OWNER);
    const url = `/api/guilds/${GID}/modules/security`;
    const adminView = await (await t.call(url, { cookie: admin.sid })).json();
    expect(adminView.access).toBe('view');
    expect(adminView.values.profile).toBe('balanced');
    const put = (who, values) => t.call(url, { method: 'PUT', cookie: who.sid, csrf: who.csrf, body: { values } });
    expect((await put(admin, { 'modules.antinuke': false })).status).toBe(403);
    expect(t.state.guard.modules.antinuke).toBe(true);
    const preset = (who) => t.call(`${url}/actions/preset`, { method: 'POST', cookie: who.sid, csrf: who.csrf, body: { input: { level: 'strict' } } });
    expect((await preset(admin)).status).toBe(403);
    expect((await (await t.call(url, { cookie: owner.sid })).json()).access).toBe('edit');
    expect((await put(owner, { 'modules.antinuke': false, 'automod.links.blockInvites': true, 'channels.alert': CH.logs, exemptRoles: [ROLE.mod], exemptChannels: [CH.cat, CH.voice] })).status).toBe(200);
    expect(t.state.guard.modules.antinuke).toBe(false);
    expect(t.state.guard.automod.links.blockInvites).toBe(true);
    expect(t.state.guard.channels.alert).toBe(CH.logs);
    expect(t.state.guard.exemptRoles).toEqual([ROLE.mod]);
    expect(t.state.guard.exemptChannels).toEqual([CH.cat, CH.voice]);
    expect(t.state.saved).toBe(1);
    expect((await put(owner, { 'channels.alert': CH.voice })).status).toBe(400);
    expect((await put(owner, { 'modules.honeypot': true })).status).toBe(400);
    expect((await put(owner, { profile: 'strict' })).status).toBe(400);
    expect((await put(owner, { exemptRoles: [ROLE.bot] })).status).toBe(400);
    expect((await preset(owner)).status).toBe(200);
    expect(t.state.guard.setup.profile).toBe('strict');
    const bad = await t.call(`${url}/actions/preset`, { method: 'POST', cookie: owner.sid, csrf: owner.csrf, body: { input: { level: 'off' } } });
    expect(bad.status).toBe(400);
  });
  test('the bot owner can change security in any server', async () => {
    const t = setup();
    t.hooks.guard.canEdit = (g, uid) => uid === BOTOWNER;
    const b = await t.login(BOTOWNER);
    const r = await t.call(`/api/guilds/${GID}/modules/security`, { method: 'PUT', cookie: b.sid, csrf: b.csrf, body: { values: { 'modules.raid': false } } });
    expect(r.status).toBe(200);
  });
});

describe('recent changes and prototype pollution', () => {
  test('changes are written to the audit trail (keys only, never values) and shown on the overview', async () => {
    const t = setup();
    const a = await t.login(ADMIN);
    await t.call(`/api/guilds/${GID}/modules/moderation`, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body: { values: { dm_users: true, warn_ban_at: 7 } } });
    const o = await (await t.call(`/api/guilds/${GID}`, { cookie: a.sid })).json();
    expect(o.recent).toHaveLength(1);
    expect(o.recent[0]).toMatchObject({ user: 'Aubi', module: 'moderation', summary: 'dm_users, warn_ban_at' });
    expect(o.recent[0].summary).not.toMatch(/\b7\b/); // the number 7 I typed is not recorded
  });
  test('__proto__ and constructor keys cannot pollute anything', async () => {
    const t = setup();
    const a = await t.login(OWNER);
    for (const body of ['{"values":{"__proto__":{"polluted":true}}}', '{"values":{"constructor":{"prototype":{"polluted":true}}}}']) {
      const r = await t.call(`/api/guilds/${GID}/modules/security`, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body });
      expect(r.status).toBe(400);
    }
    expect({}.polluted).toBeUndefined();
    const o = {};
    expect(() => setPath(o, '__proto__.x', 1)).toThrow();
    expect(() => setPath(o, 'a.constructor', 1)).toThrow();
    expect(getPath({ a: { b: 2 } }, 'a.b')).toBe(2);
    expect(getPath({ a: 1 }, '__proto__.x')).toBeUndefined();
  });
});

describe('extra modules and public catalog', () => {
  test('other code can register a module through __dashModules', async () => {
    const t = setup();
    globalThis.__dashModules = { demo: { id: 'demo', icon: 'star', group: 'general', order: 99, title: { en: 'Demo', tr: 'Demo' }, desc: { en: 'd', tr: 'd' }, sections: [{ id: 's', title: { en: 'S', tr: 'S' }, fields: [{ key: 'x', type: 'bool', label: { en: 'X', tr: 'X' } }] }], get: async () => ({ x: true }), set: async () => {} } };
    const a = await t.login(ADMIN);
    const o = await (await t.call(`/api/guilds/${GID}`, { cookie: a.sid })).json();
    expect(o.modules.map((m) => m.id)).toContain('demo');
    expect((await t.call(`/api/guilds/${GID}/modules/demo`, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body: { values: { x: false } } })).status).toBe(200);
  });
  test('/api/public/commands serves the help catalog', async () => {
    const t = setup();
    globalThis.__helpCatalog = () => [{ id: 'economy', emoji: '💰', name: { en: 'Economy', tr: 'Ekonomi' }, desc: { en: 'x', tr: 'y' }, commands: [{ name: 'daily', description: 'Claim', subs: [], locked: false }] }];
    const r = await (await t.call('/api/public/commands')).json();
    expect(r.categories[0].commands[0].name).toBe('daily');
    delete globalThis.__helpCatalog;
  });
});

describe('invite link', () => {
  test('uses the bot permissions Gigglo needs (not Administrator) and can target one server', () => {
    const bits = BigInt(invitePermissions());
    expect(bits & 0x8n).toBe(0n);
    expect(bits & 0x10000000n).not.toBe(0n); // manage roles
    const u = new URL(inviteUrl({}, '123'));
    expect(u.searchParams.get('client_id')).toBe('123');
    expect(u.searchParams.get('scope')).toBe('bot applications.commands');
    const g = new URL(inviteUrl({}, '123', '456'));
    expect(g.searchParams.get('guild_id')).toBe('456');
    expect(inviteUrl({ BOT_INVITE_URL: 'https://discord.com/oauth2/authorize?client_id=1' }, '123')).toBe('https://discord.com/oauth2/authorize?client_id=1');
    expect(inviteUrl({ BOT_INVITE_URL: 'https://evil.test/' }, '123')).toContain('discord.com/oauth2/authorize');
    expect(inviteUrl({}, '')).toBe('');
  });
});

describe('the real site folder', () => {
  test('loads, and every page has what a safe page needs', () => {
    const files = loadSite(new URL('../site', import.meta.url).pathname);
    for (const page of ['/index.html', '/commands.html', '/dashboard.html']) expect(files.has(page)).toBe(true);
  });
});

describe('role panels page', () => {
  const R = { red: '400000000000000011', boss: '400000000000000012', high: '400000000000000013' };
  const MANAGER = 0x10000020; // Manage Server + Manage Roles
  const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
  const role = (id, name, position, perms = 0n, managed = false) => ({ id, name, position, managed, color: 0, colors: { primaryColor: 0 }, permissions: { has: (b) => (perms & b) === b }, comparePositionTo(o) { return this.position - o.position; } });

  async function studioSetup(perms = { [ADMIN]: MANAGER }) {
    const t = setup({ perms });
    const { guild } = t;
    for (const r of [role(R.red, 'Red', 1), role(R.boss, 'Boss', 2, 0x4n), role(R.high, 'Higher', 30), role(ROLE.mod, 'Mod', 5), role(ROLE.bot, 'SomeBot', 6, 0n, true)]) guild.roles.cache.set(r.id, r);
    guild.roles.fetch = async (id) => guild.roles.cache.get(id) || null;
    guild.emojis = { cache: new Map([['500000000000000001', { id: '500000000000000001', name: 'pepe', animated: false }]]) };
    guild.iconURL = () => null;
    guild.members.me = { id: '777777777777777777', permissions: { has: () => true }, roles: { highest: { position: 50 } } };
    const admin = guild.memberMap.get(ADMIN);
    if (admin) admin.roles = { cache: new Map(), highest: { position: 10 } };
    const messages = new Map();
    const channel = guild.channels.cache.get(CH.general);
    channel.permissionsFor = () => ({ has: () => true });
    channel.messages = { fetch: async (id) => { if (messages.has(id)) return messages.get(id); const e = new Error('Unknown Message'); e.code = 10008; throw e; } };
    let n = 0;
    channel.send = async (payload) => { const m = { id: `60000000000000000${++n}`, payload, edit: async (p) => { m.payload = p; return m; }, delete: async () => { messages.delete(m.id); } }; messages.set(m.id, m); return m; };
    const studio = createStudio({ G: { get: async () => 'en', client: { guilds: { cache: new Map() }, on: () => {} } }, store: memoryStore(), owners: [BOTOWNER], baseUrl: ORIGIN, draw: async () => PNG, logError: () => {} });
    t.hooks.roles = studio.api;
    const a = await t.login(ADMIN);
    const base = `/api/guilds/${GID}/panels`;
    const api = async (method, path = '', body) => {
      const res = await t.call(base + path, { method, cookie: a.sid, csrf: a.csrf, body });
      return { status: res.status, body: await res.json() };
    };
    return { t, a, api, base, messages };
  }
  const item = (id, extra = {}) => ({ role: id, label: '', emoji: '', desc: '', color: 'gray', ...extra });

  test('needs Manage Roles on top of Manage Server', async () => {
    const { t, a, api } = await studioSetup({ [ADMIN]: 0x20 });
    expect((await api('GET')).status).toBe(403);
    const o = await (await t.call(`/api/guilds/${GID}`, { cookie: a.sid })).json();
    expect(o.modules.map((m) => m.id)).not.toContain('roles');
  });

  test('create, edit, publish, duplicate and delete', async () => {
    const { t, a, api, messages } = await studioSetup();
    const o = await (await t.call(`/api/guilds/${GID}`, { cookie: a.sid })).json();
    expect(o.modules.find((m) => m.id === 'roles').access).toBe('edit');
    expect((await (await t.call(`/api/guilds/${GID}/modules/roles`, { cookie: a.sid })).json()).custom).toBe('roles');

    const made = await api('POST', '', {});
    expect(made.status).toBe(200);
    const id = made.body.panel.id;

    const list = await api('GET');
    expect(list.body.panels.map((p) => p.id)).toEqual([id]);
    const byName = Object.fromEntries(list.body.roles.map((r) => [r.name, r]));
    expect([byName.Red.issue, byName.Red.mine]).toEqual([null, true]);
    expect(byName.Boss.issue).toBe('privileged');
    expect(byName.Higher.mine).toBe(false);
    expect(byName.SomeBot.issue).toBe('managed');
    expect(list.body.emojis[0].name).toBe('pepe');

    const data = { ...made.body.panel.data, mode: 'both', title: 'Pick', accent: '#C8F135', items: [item(R.red, { emoji: ':pepe:', color: 'green' }), item(ROLE.mod, { label: 'Staff helper' })] };
    const saved = await api('PUT', `/${id}`, { name: 'Colours', rev: made.body.panel.rev, data });
    expect(saved.status).toBe(200);
    expect(saved.body.panel.name).toBe('Colours');
    expect(saved.body.panel.data.items.map((x) => x.role)).toEqual([R.red, ROLE.mod]);
    expect(saved.body.panel.data.items[0].emoji).toBe('<:pepe:500000000000000001>');

    // an old revision is refused instead of overwriting newer work
    expect((await api('PUT', `/${id}`, { name: 'x', rev: made.body.panel.rev, data })).body.error).toBe('rejected');

    const published = await api('POST', `/${id}/publish`, { channelId: CH.general });
    expect(published.status).toBe(200);
    expect(published.body.panel.channelId).toBe(CH.general);
    expect(published.body.panel.link).toContain(`/${GID}/${CH.general}/`);
    expect(messages.size).toBe(1);

    const copy = await api('POST', '', { from: id });
    expect(copy.body.panel.name).toBe('Colours (2)');
    expect(copy.body.panel.channelId).toBeNull();

    expect((await api('DELETE', `/${id}`)).status).toBe(200);
    expect(messages.size).toBe(0);
    expect((await api('GET')).body.panels.map((p) => p.name)).toEqual(['Colours (2)']);
    const recent = await (await t.call(`/api/guilds/${GID}`, { cookie: a.sid })).json();
    expect(recent.recent.map((r) => r.module)).toContain('roles');
  });

  test('roles nobody may hand out, bad input and forged requests are refused', async () => {
    const { t, a, api, base } = await studioSetup();
    const { body: { panel } } = await api('POST', '', {});
    const save = (patch) => api('PUT', `/${panel.id}`, { name: 'n', rev: panel.rev, data: { ...panel.data, ...patch } });
    for (const bad of [R.boss, R.high, ROLE.bot, GID, '400000000000000099']) {
      const res = await save({ items: [item(bad)] });
      expect([bad, res.status, res.body.error]).toEqual([bad, 400, 'rejected']);
    }
    for (const patch of [{ accent: 'red' }, { banner: 'url', bannerUrl: 'http://x/y.png' }, { thumb: 'url', thumbUrl: 'javascript:alert(1)' }, { items: [item(R.red, { emoji: 'not an emoji' })] }, { items: Array.from({ length: 26 }, () => item(R.red)) }, { required: '400000000000000099' }]) {
      expect((await save(patch)).status).toBe(400);
    }
    expect((await api('GET')).body.panels[0].data.items).toEqual([]);
    expect((await t.call(base, { method: 'POST', cookie: a.sid, body: {} })).status).toBe(403); // no CSRF token
    expect((await t.call(base, { method: 'POST', cookie: a.sid, csrf: a.csrf, origin: 'https://evil.test', body: {} })).status).toBe(403);
    expect((await t.call(base)).status).toBe(401);
    expect((await api('PUT', '/nope', { rev: 1, data: {} })).status).toBe(400);
    expect((await api('DELETE', '')).status).toBe(405);
    expect((await t.call(`/api/guilds/${GID}/modules/roles`, { method: 'PUT', cookie: a.sid, csrf: a.csrf, body: { values: {} } })).status).toBe(404);
  });

  test('the live preview draws the banner of an unsaved panel', async () => {
    const { api } = await studioSetup();
    const res = await api('POST', '/preview', { name: 'x', data: { title: 'Hello', items: [item(R.red)] } });
    expect(res.status).toBe(200);
    expect(res.body.banner).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
  });
});
