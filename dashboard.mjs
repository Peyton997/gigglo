// Gigglo website + dashboard: the public site (/, /commands), "Login with Discord" (OAuth2) and the server control panel (/dashboard)
// with its JSON API (/api/...). It runs inside the bot's own web server (app.ts puts it in front of the legal pages), so there is
// nothing else to host. Pure helpers live in dashboard-core.mjs, the forms in dashboard-modules.mjs, the pages in site/.
//
// Security in one place:
//  * Discord OAuth2 code flow with scopes identify + guilds. The access token is used once, then revoked and thrown away.
//  * The browser only holds a random session id (HttpOnly, Secure, SameSite=Lax, __Host- prefix). The server keeps only its hash.
//  * Every change needs the same origin AND a per-session CSRF token AND a JSON content type.
//  * Every server request re-checks live that the person can still manage that server (server owner / Manage Server / bot owner).
//  * Every value is validated against the form description (ids must exist in that server, numbers in range) before a module sees it.
//  * Strict CSP (no inline scripts), rate limits, body size cap, no secrets in logs or in the repo.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from './dashboard-core.mjs';
import { GROUPS, L, UserError, buildModules } from './dashboard-modules.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DISCORD_API = 'https://discord.com/api/v10';
const UA = 'GiggloDashboard (https://github.com/Peyton997/gigglo, 1)';
const SESSION_MS = 7 * 24 * 3600_000;
const MAX_BODY = 64 * 1024;

/* ------------------------------------------------------------------ invite link */
// Gigglo needs these to do its jobs (security, tickets, voice rooms, music, moderation). Not Administrator on purpose.
const INVITE_BITS = [0, 1, 2, 4, 5, 6, 7, 10, 11, 13, 14, 15, 16, 18, 20, 21, 24, 28, 29, 31, 35, 38, 40];
export const invitePermissions = () => INVITE_BITS.reduce((n, b) => n | (1n << BigInt(b)), 0n).toString();
export function inviteUrl(env, clientId, guildId) {
  const custom = String(env.BOT_INVITE_URL || '').trim();
  const okCustom = /^https:\/\/(?:discord\.com|discordapp\.com)\//i.test(custom);
  if (!guildId && okCustom) return custom;
  if (!clientId) return okCustom ? custom : '';
  const u = new URL('https://discord.com/oauth2/authorize');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('permissions', invitePermissions());
  u.searchParams.set('scope', 'bot applications.commands');
  if (guildId) { u.searchParams.set('guild_id', guildId); u.searchParams.set('disable_guild_select', 'true'); }
  return u.toString();
}

/* ------------------------------------------------------------------ static site */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.webmanifest': 'application/manifest+json',
};
const TEXTY = new Set(['.html', '.css', '.js', '.json', '.svg', '.txt', '.xml', '.webmanifest']);
const PAGES = { '/': '/index.html', '/commands': '/commands.html', '/dashboard': '/dashboard.html' };
const ROOT_FILES = new Set(['/favicon.ico', '/robots.txt', '/site.webmanifest']);

/** Read the whole site folder once. Requests are answered from this map only, so a path can never leave the folder. */
export function loadSite(dir) {
  const files = new Map();
  if (!existsSync(dir)) return files;
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name), st = statSync(p);
      if (st.isDirectory()) { walk(p); continue; }
      const ext = extname(name).toLowerCase();
      if (!st.isFile() || !MIME[ext]) continue;
      const body = readFileSync(p);
      // Pages may carry the address of the site as __ORIGIN__ (link previews need absolute URLs); it is filled in when the page is served.
      const tpl = ext === '.html' && body.includes('__ORIGIN__');
      files.set(`/${relative(dir, p).split(sep).join('/')}`, {
        body, type: MIME[ext], etag: `"${C.sha256(body).slice(0, 20)}"`, long: ext === '.woff2',
        gz: TEXTY.has(ext) && body.length > 800 ? gzipSync(body, { level: 9 }) : null,
        ...(tpl ? { tpl: true, text: body.toString('utf8'), variants: new Map() } : {}),
      });
    }
  };
  walk(dir);
  return files;
}

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "connect-src 'self'",
  "img-src 'self' data: https://cdn.discordapp.com https://media.discordapp.net", "base-uri 'none'", "object-src 'none'",
  "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

/* ------------------------------------------------------------------ session + audit stores */
export function memorySessions(now = Date.now) {
  const m = new Map();
  return {
    async init() {},
    async get(h) { const r = m.get(h); if (!r) return null; if (r.exp <= now()) { m.delete(h); return null; } return r; },
    async put(h, r) { m.set(h, r); },
    async del(h) { m.delete(h); },
    async purge() { for (const [k, v] of m) if (v.exp <= now()) m.delete(k); },
    size: () => m.size,
  };
}
export function pgSessions(sql, now = Date.now) {
  const mem = memorySessions(now);
  let ready = null;
  const init = () => (ready ||= (async () => {
    await sql`CREATE TABLE IF NOT EXISTS web_sessions (sid TEXT PRIMARY KEY, user_id TEXT NOT NULL, data JSONB NOT NULL, created_at BIGINT NOT NULL, expires_at BIGINT NOT NULL)`;
    await sql`CREATE INDEX IF NOT EXISTS web_sessions_user_idx ON web_sessions (user_id, created_at)`;
  })());
  return {
    init,
    async get(h) {
      const hit = await mem.get(h);
      if (hit) return hit;
      try {
        await init();
        const [r] = await sql`SELECT data, expires_at FROM web_sessions WHERE sid = ${h}`;
        if (!r || Number(r.expires_at) <= now()) return null;
        const rec = { ...(typeof r.data === 'string' ? JSON.parse(r.data) : r.data), exp: Number(r.expires_at) };
        await mem.put(h, rec);
        return rec;
      } catch (e) { console.error('[web] session lookup failed:', e?.message || e); return null; }
    },
    async put(h, rec) {
      await mem.put(h, rec);
      try {
        await init();
        const { exp, ...data } = rec;
        await sql`INSERT INTO web_sessions (sid, user_id, data, created_at, expires_at) VALUES (${h}, ${rec.user.id}, ${JSON.stringify(data)}::jsonb, ${rec.created}, ${exp})
          ON CONFLICT (sid) DO UPDATE SET data = EXCLUDED.data, expires_at = EXCLUDED.expires_at`;
        await sql`DELETE FROM web_sessions WHERE user_id = ${rec.user.id} AND sid NOT IN (SELECT sid FROM web_sessions WHERE user_id = ${rec.user.id} ORDER BY created_at DESC LIMIT 5)`;
      } catch (e) { console.error('[web] session save failed (kept in memory only):', e?.message || e); }
    },
    async del(h) { await mem.del(h); try { await init(); await sql`DELETE FROM web_sessions WHERE sid = ${h}`; } catch { /* ignore */ } },
    async purge() { await mem.purge(); try { await init(); await sql`DELETE FROM web_sessions WHERE expires_at < ${now()}`; } catch { /* ignore */ } },
    size: () => mem.size(),
  };
}
export function memoryAudit() {
  const m = new Map();
  return {
    async init() {},
    async add(e) { const l = m.get(e.gid) || []; l.unshift(e); m.set(e.gid, l.slice(0, 50)); },
    async list(gid, n = 15) { return (m.get(gid) || []).slice(0, n); },
  };
}
export function pgAudit(sql) {
  const mem = memoryAudit();
  let ready = null;
  const init = () => (ready ||= (async () => {
    await sql`CREATE TABLE IF NOT EXISTS web_audit (id BIGSERIAL PRIMARY KEY, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, user_name TEXT, module TEXT NOT NULL, summary TEXT NOT NULL, at BIGINT NOT NULL)`;
    await sql`CREATE INDEX IF NOT EXISTS web_audit_guild_idx ON web_audit (guild_id, at DESC)`;
  })());
  return {
    init,
    async add(e) {
      await mem.add(e);
      try { await init(); await sql`INSERT INTO web_audit (guild_id, user_id, user_name, module, summary, at) VALUES (${e.gid}, ${e.uid}, ${e.name}, ${e.module}, ${e.summary}, ${e.at})`; } catch (err) { console.error('[web] audit save failed:', err?.message || err); }
    },
    async list(gid, n = 15) {
      try {
        await init();
        const rows = await sql`SELECT user_id, user_name, module, summary, at FROM web_audit WHERE guild_id = ${gid} ORDER BY at DESC LIMIT ${n}`;
        return rows.map((r) => ({ gid, uid: r.user_id, name: r.user_name, module: r.module, summary: r.summary, at: Number(r.at) }));
      } catch { return mem.list(gid, n); }
    },
  };
}

/* ------------------------------------------------------------------ the dashboard */
class HttpError extends Error { constructor(status, code, extra) { super(code); this.status = status; this.code = code; this.extra = extra; } }

export function createDashboard(deps) {
  const { G } = deps;
  const env = deps.env || process.env;
  const now = deps.now || Date.now;
  const fetchFn = deps.fetchFn || fetch;
  const secret = deps.secret || C.deriveSecret(env);
  const sessions = deps.sessions || (G.sql ? pgSessions(G.sql, now) : memorySessions(now));
  const audit = deps.audit || (G.sql ? pgAudit(G.sql) : memoryAudit());
  const files = deps.files || loadSite(deps.siteDir || join(HERE, 'site'));
  const registry = deps.registry || buildModules({ G });
  const client = () => G.client;
  const log = deps.log || ((...a) => console.log(...a));
  const logError = deps.logError || ((...a) => console.error(...a));

  const authLimit = C.makeLimiter({ max: 20, windowMs: 10 * 60_000, now });
  const pubLimit = C.makeLimiter({ max: 120, windowMs: 60_000, now });
  const readLimit = C.makeLimiter({ max: 300, windowMs: 60_000, now });
  const writeLimit = C.makeLimiter({ max: 40, windowMs: 60_000, now });
  const previewLimit = C.makeLimiter({ max: 90, windowMs: 60_000, now });
  const accessCache = new Map();
  const cache = new Map(); // small TTL cache for public data

  /* ---- environment helpers */
  const ownerIds = () => `${env.OWNER_IDS || ''},${env.EXTRA_OWNER_IDS || ''}`.split(',').map((s) => s.trim()).filter(Boolean);
  const clientId = () => client()?.application?.id || client()?.user?.id || String(env.CLIENT_ID || '').trim();
  const oauth = () => ({ id: clientId(), secret: String(env.DISCORD_CLIENT_SECRET || '').trim() });
  const configured = () => { const o = oauth(); return !!(o.id && o.secret); };
  function originOf(req) {
    const fixed = String(env.PUBLIC_URL || env.DASHBOARD_URL || env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
    if (/^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?$/.test(fixed)) return fixed;
    const u = new URL(req.url);
    const first = (n) => String(req.headers.get(n) || '').split(',')[0].trim();
    const proto = first('x-forwarded-proto') || u.protocol.replace(':', '');
    const host = first('x-forwarded-host') || first('host') || u.host;
    return /^https?$/.test(proto) && /^[A-Za-z0-9.-]+(?::\d+)?$/.test(host) ? `${proto}://${host}` : u.origin;
  }
  const cached = async (key, ttl, make) => {
    const c = cache.get(key);
    if (c && c.at + ttl > now()) return c.v;
    const v = await make();
    cache.set(key, { at: now(), v });
    return v;
  };

  /* ---- responses */
  const secHeaders = (secure) => ({
    'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'cross-origin-opener-policy': 'same-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    ...(secure ? { 'strict-transport-security': 'max-age=31536000' } : {}),
  });
  const mk = (req, body, status, headers) => {
    const secure = originOf(req).startsWith('https:');
    return new Response(req.method === 'HEAD' ? null : body, { status, headers: { ...secHeaders(secure), ...headers } });
  };
  const json = (req, data, status = 200, extra = {}) => mk(req, JSON.stringify(data), status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra });
  const redirect = (req, to, cookies = []) => {
    const r = mk(req, null, 302, { location: to, 'cache-control': 'no-store' });
    for (const c of cookies) r.headers.append('set-cookie', c);
    return r;
  };
  const text = (req, s, status = 200) => mk(req, s, status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  /** A page with __ORIGIN__ in it, rendered for the address it is being served from (a handful of variants at most, kept compressed). */
  function variantOf(req, f) {
    if (!f.tpl) return f;
    const origin = originOf(req);
    let v = f.variants.get(origin);
    if (!v) {
      if (f.variants.size >= 4) f.variants.clear();
      const body = Buffer.from(f.text.replaceAll('__ORIGIN__', origin), 'utf8');
      v = { ...f, body, etag: `"${C.sha256(body).slice(0, 20)}"`, gz: body.length > 800 ? gzipSync(body, { level: 9 }) : null };
      f.variants.set(origin, v);
    }
    return v;
  }
  function sendFile(req, file, { page = false } = {}) {
    const f = variantOf(req, file);
    const inm = req.headers.get('if-none-match');
    const base = { etag: f.etag, 'cache-control': page ? 'no-cache' : f.long ? 'public, max-age=2592000, immutable' : 'public, max-age=3600', vary: 'accept-encoding' };
    if (page) { base['content-security-policy'] = CSP; base['x-frame-options'] = 'DENY'; }
    if (inm && inm === f.etag) return mk(req, null, 304, base);
    const gz = f.gz && /\bgzip\b/.test(req.headers.get('accept-encoding') || '');
    return mk(req, gz ? f.gz : f.body, 200, { ...base, 'content-type': f.type, ...(gz ? { 'content-encoding': 'gzip' } : {}) });
  }

  /* ---- sessions */
  const cookieNames = (req) => C.cookieNames(originOf(req).startsWith('https:'));
  async function sessionOf(req) {
    const sid = C.parseCookies(req.headers.get('cookie'))[cookieNames(req).sid];
    if (!sid || !/^[A-Za-z0-9_-]{20,64}$/.test(sid)) return null;
    const rec = await sessions.get(C.sha256(sid));
    return rec ? { ...rec, sid } : null;
  }
  const sessionCookie = (req, sid, maxAge) => C.serializeCookie(cookieNames(req).sid, sid, { maxAge, secure: originOf(req).startsWith('https:') });
  const clearState = (req) => C.serializeCookie(cookieNames(req).state, '', { maxAge: 0, secure: originOf(req).startsWith('https:') });

  /* ---- Discord OAuth */
  const safeNext = (n) => (typeof n === 'string' && /^\/[A-Za-z0-9/_#?=&.:-]{0,200}$/.test(n) && !n.startsWith('//') ? n : '/dashboard');
  async function discordGet(path, token) {
    const r = await fetchFn(`${DISCORD_API}${path}`, { headers: { authorization: `Bearer ${token}`, 'user-agent': UA }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`discord ${path} ${r.status}`);
    return r.json();
  }
  async function login(req, url) {
    if (!configured()) return redirect(req, '/dashboard?error=not_configured');
    const ip = C.clientIp(req.headers);
    if (!authLimit.hit(`a:${ip}`).ok) return text(req, 'Too many attempts. Try again in a few minutes.', 429);
    const state = C.newToken(18);
    const next = safeNext(url.searchParams.get('next'));
    const q = new URLSearchParams({ client_id: oauth().id, response_type: 'code', redirect_uri: `${originOf(req)}/auth/callback`, scope: 'identify guilds', state });
    if (url.searchParams.get('refresh') === '1') q.set('prompt', 'none');
    const cookie = C.serializeCookie(cookieNames(req).state, C.signValue(secret, `${state}|${next}`), { maxAge: 600, secure: originOf(req).startsWith('https:') });
    return redirect(req, `https://discord.com/oauth2/authorize?${q}`, [cookie]);
  }
  async function callback(req, url) {
    const fail = (code) => redirect(req, `/dashboard?error=${code}`, [clearState(req)]);
    const ip = C.clientIp(req.headers);
    if (!authLimit.hit(`a:${ip}`).ok) return text(req, 'Too many attempts. Try again in a few minutes.', 429);
    if (!configured()) return fail('not_configured');
    const saved = C.unsignValue(secret, C.parseCookies(req.headers.get('cookie'))[cookieNames(req).state]);
    const [state, next] = String(saved || '').split('|');
    const given = url.searchParams.get('state') || '';
    if (!saved || !state || !C.safeEqual(state, given)) return fail('state');
    const err = url.searchParams.get('error');
    if (err) return /^(consent_required|interaction_required|login_required)$/.test(err) ? redirect(req, '/login', [clearState(req)]) : fail(err === 'access_denied' ? 'denied' : 'failed');
    const code = url.searchParams.get('code') || '';
    if (!code || code.length > 256) return fail('failed');
    const o = oauth();
    let token;
    try {
      const r = await fetchFn(`${DISCORD_API}/oauth2/token`, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA }, signal: AbortSignal.timeout(10_000),
        body: new URLSearchParams({ client_id: o.id, client_secret: o.secret, grant_type: 'authorization_code', code, redirect_uri: `${originOf(req)}/auth/callback` }),
      });
      if (!r.ok) { logError('[web] token exchange failed:', r.status); return fail('exchange'); }
      token = (await r.json())?.access_token;
      if (typeof token !== 'string' || !token) return fail('exchange');
    } catch (e) { logError('[web] token exchange error:', e?.message || e); return fail('exchange'); }
    let me, theirGuilds;
    try { [me, theirGuilds] = await Promise.all([discordGet('/users/@me', token), discordGet('/users/@me/guilds', token)]); } catch (e) { logError('[web] profile fetch failed:', e?.message || e); return fail('profile'); }
    // We only needed to know who this is: give the token back right away so nothing powerful is left lying around.
    fetchFn(`${DISCORD_API}/oauth2/token/revoke`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA }, signal: AbortSignal.timeout(5000),
      body: new URLSearchParams({ client_id: o.id, client_secret: o.secret, token }),
    }).catch(() => {});
    if (!me?.id || !/^\d{17,20}$/.test(String(me.id)) || !Array.isArray(theirGuilds)) return fail('profile');
    const sid = C.newToken(24);
    const rec = {
      created: now(), exp: now() + SESSION_MS,
      user: { id: String(me.id), name: String(me.global_name || me.username || 'User').slice(0, 64), avatar: me.avatar ? String(me.avatar) : null },
      guilds: theirGuilds.filter((g) => g && /^\d{17,20}$/.test(String(g.id)) && (g.owner || C.canManageBits(g.permissions))).slice(0, 200)
        .map((g) => ({ id: String(g.id), name: String(g.name || '').slice(0, 100), icon: g.icon ? String(g.icon) : null, owner: !!g.owner })),
    };
    await sessions.put(C.sha256(sid), rec);
    log(`[web] login ${rec.user.id}`);
    return redirect(req, safeNext(next), [clearState(req), sessionCookie(req, sid, SESSION_MS / 1000)]);
  }

  /* ---- who may touch which server (checked live on every request, cached for 30 s) */
  async function guildAccess(session, gid) {
    const guild = client()?.guilds?.cache?.get(gid);
    if (!guild) throw new HttpError(404, 'no_such_server');
    const uid = session.user.id;
    const key = `${gid}:${uid}`;
    const hit = accessCache.get(key);
    if (hit && hit.at + 30_000 > now()) { if (!hit.level) throw new HttpError(403, 'forbidden'); return { guild, level: hit.level }; }
    let level = null;
    if (ownerIds().includes(uid)) level = 'bot-owner';
    else if (guild.ownerId === uid) level = 'owner';
    else {
      let m = guild.members?.cache?.get(uid) || null;
      if (!m) { try { m = await guild.members.fetch(uid); } catch { m = null; } }
      if (m && C.canManageBits(m.permissions?.bitfield ?? m.permissions)) level = 'admin';
    }
    if (accessCache.size > 5000) for (const [k, v] of accessCache) if (v.at + 30_000 < now()) accessCache.delete(k);
    accessCache.set(key, { at: now(), level });
    if (!level) throw new HttpError(403, 'forbidden');
    return { guild, level };
  }
  const envFor = (guild) => ({
    channel(id) { const ch = guild.channels?.cache?.get(id); const kind = ch ? C.channelKind(ch.type) : null; return kind ? { id, kind } : null; },
    role(id) { const r = guild.roles?.cache?.get(id); return r ? { id, managed: !!r.managed, everyone: id === guild.id } : null; },
  });
  const langOf = async (gid) => { try { const l = await G.get(gid, 'language'); return ['en', 'tr', 'az'].includes(l) ? l : 'en'; } catch { return 'en'; } };

  /* ---- module plumbing */
  const lookup = (id) => { const m = registry.byId(id); if (!m) throw new HttpError(404, 'no_such_module'); return m; };
  function availability(m, guild) {
    const a = typeof m.available === 'function' ? m.available(guild) : true;
    return a === false ? null : a === true || a?.ok !== false ? { ok: true } : { ok: false, reason: a.reason };
  }
  const accessOf = (m, guild, uid, level) => (typeof m.access === 'function' ? m.access(guild, uid, level) : 'edit');
  const pubChoices = (cs) => (cs || []).map((c) => (typeof c === 'object' ? { value: c.value, label: c.label } : { value: c, label: { en: String(c), tr: String(c) } }));
  const pubField = (f) => {
    const o = { key: f.key, type: f.type, label: f.label };
    for (const k of ['help', 'min', 'max', 'kinds', 'readOnly', 'required', 'minLength', 'allowEmpty']) if (f[k] !== undefined) o[k] = f[k];
    if (f.choices) o.choices = pubChoices(f.choices);
    return o;
  };
  const jsonErr = (req, e) => {
    if (e instanceof HttpError) return json(req, { error: e.code, ...(e.extra || {}) }, e.status);
    if (e instanceof UserError) return json(req, { error: 'rejected', message: e.msg }, 400);
    logError('[web] error:', e?.stack || e);
    return json(req, { error: 'server' }, 500);
  };
  async function readJson(req) {
    if (!/^application\/json\b/i.test(req.headers.get('content-type') || '')) throw new HttpError(415, 'json_only');
    if (Number(req.headers.get('content-length') || 0) > MAX_BODY) throw new HttpError(413, 'too_large');
    const reader = req.body?.getReader();
    if (!reader) return {};
    const chunks = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > MAX_BODY) { try { await reader.cancel(); } catch { /* ignore */ } throw new HttpError(413, 'too_large'); }
      chunks.push(value);
    }
    const s = Buffer.concat(chunks).toString('utf8');
    if (!s.trim()) return {};
    let j;
    try { j = JSON.parse(s); } catch { throw new HttpError(400, 'bad_json'); }
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new HttpError(400, 'bad_json');
    return j;
  }
  const record = (gid, session, module, summary) => audit.add({ gid, uid: session.user.id, name: session.user.name, module, summary: String(summary).slice(0, 200), at: now() }).catch(() => {});

  /* ---- JSON API */
  async function publicStats() {
    return cached('stats', 60_000, async () => {
      const guilds = [...(client()?.guilds?.cache?.values?.() || [])];
      return { servers: guilds.length, members: guilds.reduce((n, g) => n + (Number(g.memberCount) || 0), 0), commands: (() => { try { return globalThis.__helpCatalog?.().reduce((n, c) => n + c.commands.length, 0) || 0; } catch { return 0; } })() };
    });
  }
  async function publicCommands() {
    return cached('commands', 60_000, async () => { try { return { categories: globalThis.__helpCatalog?.() || [] }; } catch { return { categories: [] }; } });
  }
  function meView(session) {
    const c = client();
    const mine = new Map();
    for (const g of session?.guilds || []) mine.set(g.id, { id: g.id, name: g.name, icon: C.guildIconUrl(g), owner: g.owner, botIn: !!c?.guilds?.cache?.has(g.id) });
    if (session && ownerIds().includes(session.user.id)) {
      for (const g of c?.guilds?.cache?.values?.() || []) if (!mine.has(g.id)) mine.set(g.id, { id: g.id, name: g.name, icon: C.guildIconUrl({ id: g.id, icon: g.icon }), owner: false, botIn: true, staff: true });
    }
    const guilds = [...mine.values()].sort((a, b) => Number(b.botIn) - Number(a.botIn) || a.name.localeCompare(b.name));
    return {
      configured: configured(), user: session ? { id: session.user.id, name: session.user.name, avatar: C.avatarUrl(session.user) } : null,
      csrf: session ? C.csrfFor(secret, session.sid) : null, guilds: session ? guilds : [],
      invite: inviteUrl(env, clientId()) || null, inviteBase: inviteUrl(env, clientId(), '0') || null, support: /^https:\/\//.test(env.SUPPORT_URL || '') ? env.SUPPORT_URL : null,
    };
  }
  async function guildOverview(req, session, gid) {
    const { guild, level } = await guildAccess(session, gid);
    const uid = session.user.id;
    const modules = [];
    for (const m of registry.all()) {
      const av = availability(m, guild);
      if (!av) continue;
      const access = accessOf(m, guild, uid, level);
      if (access === 'none') continue;
      let summary = null;
      if (av.ok && typeof m.summary === 'function') { try { summary = await m.summary(guild); } catch { summary = null; } }
      modules.push({ id: m.id, icon: m.icon || 'settings', group: m.group || 'general', order: m.order ?? 50, title: m.title, desc: m.desc, available: av.ok, reason: av.reason || null, access, summary });
    }
    const channels = [], roles = [];
    for (const ch of guild.channels?.cache?.values?.() || []) { const kind = C.channelKind(ch.type); if (kind) channels.push({ id: ch.id, name: String(ch.name), kind, parent: ch.parentId || null, pos: ch.rawPosition ?? ch.position ?? 0 }); }
    for (const r of guild.roles?.cache?.values?.() || []) if (r.id !== guild.id) roles.push({ id: r.id, name: String(r.name), color: r.color || 0, managed: !!r.managed, pos: r.position ?? 0 });
    const recent = (await audit.list(gid, 12)).map((e) => ({ user: e.name, module: e.module, summary: e.summary, at: e.at }));
    return json(req, {
      guild: { id: guild.id, name: guild.name, icon: C.guildIconUrl({ id: guild.id, icon: guild.icon }), members: Number(guild.memberCount) || 0, lang: await langOf(gid) },
      level, groups: GROUPS, modules, channels: channels.slice(0, 600), roles: roles.slice(0, 300), recent,
    });
  }
  async function moduleView(req, session, gid, mid) {
    const { guild, level } = await guildAccess(session, gid);
    const m = lookup(mid);
    const av = availability(m, guild);
    if (!av) throw new HttpError(404, 'no_such_module');
    const access = accessOf(m, guild, session.user.id, level);
    if (access === 'none') throw new HttpError(403, 'forbidden');
    if (!av.ok) return json(req, { id: m.id, title: m.title, desc: m.desc, available: false, reason: av.reason || null });
    const sections = C.sectionsOf(m, guild).map((s) => ({ id: s.id, emoji: s.emoji || null, title: s.title, desc: s.desc || null, collapsed: !!s.collapsed, fields: (s.fields || []).map(pubField) }));
    const actions = (m.actions || []).map((a) => ({ id: a.id, title: a.title, desc: a.desc || null, confirm: a.confirm || null, fields: C.actionFields(a, guild).map(pubField) }));
    return json(req, { id: m.id, icon: m.icon, title: m.title, desc: m.desc, available: true, access, custom: m.custom || null, sections, actions, values: await m.get(guild) });
  }
  async function moduleSave(req, session, gid, mid) {
    if (!writeLimit.hit(`w:${session.user.id}`).ok) throw new HttpError(429, 'slow_down');
    const { guild } = await guildAccess(session, gid);
    const m = lookup(mid);
    const av = availability(m, guild);
    if (!av || !av.ok || m.custom) throw new HttpError(404, 'no_such_module');
    if (accessOf(m, guild, session.user.id) !== 'edit') throw new HttpError(403, 'read_only');
    const body = await readJson(req);
    const v = C.validateValues(C.flatFields(m, guild), body.values, envFor(guild));
    if (!v.ok) throw new HttpError(400, 'invalid', { errors: v.errors });
    await m.set(guild, v.values, { user: session.user, lang: await langOf(gid), G });
    record(gid, session, m.id, Object.keys(v.values).join(', '));
    log(`[web] ${session.user.id} changed ${m.id} in ${gid}: ${Object.keys(v.values).join(', ')}`);
    return json(req, { ok: true, values: await m.get(guild) });
  }
  async function moduleAction(req, session, gid, mid, aid) {
    if (!writeLimit.hit(`w:${session.user.id}`).ok) throw new HttpError(429, 'slow_down');
    const { guild } = await guildAccess(session, gid);
    const m = lookup(mid);
    const av = availability(m, guild);
    if (!av || !av.ok) throw new HttpError(404, 'no_such_module');
    if (accessOf(m, guild, session.user.id) !== 'edit') throw new HttpError(403, 'read_only');
    const a = (m.actions || []).find((x) => x.id === aid);
    if (!a) throw new HttpError(404, 'no_such_action');
    const body = await readJson(req);
    const fields = C.actionFields(a, guild);
    let input = {};
    if (fields.length) {
      const given = body.input && typeof body.input === 'object' && !Array.isArray(body.input) ? body.input : {};
      const missing = Object.fromEntries(fields.filter((f) => !f.optional && !(f.key in given)).map((f) => [f.key, 'required']));
      if (Object.keys(missing).length) throw new HttpError(400, 'invalid', { errors: missing });
      const v = C.validateValues(fields, given, envFor(guild));
      if (!v.ok) throw new HttpError(400, 'invalid', { errors: v.errors });
      input = v.values;
    }
    const res = await a.run(guild, input, { user: session.user, lang: await langOf(gid), G });
    record(gid, session, m.id, `action: ${a.id}`);
    log(`[web] ${session.user.id} ran ${m.id}/${a.id} in ${gid}`);
    return json(req, { ok: true, message: res?.message || null, reload: !!res?.reload });
  }

  /* ---- role panels (their own editor, see dashboard-roles.mjs) */
  async function rolePanels(req, session, gid, pid, op) {
    const { guild, level } = await guildAccess(session, gid);
    const m = lookup('roles');
    const av = availability(m, guild);
    if (!av || !av.ok) throw new HttpError(404, 'no_such_module');
    if (accessOf(m, guild, session.user.id, level) !== 'edit') throw new HttpError(403, 'forbidden');
    const ctx = { uid: session.user.id, level, lang: await langOf(gid) };
    const method = req.method;
    if (method === 'GET' && !pid) return json(req, await m.panels.list(guild, ctx));
    const run = method === 'POST' && !pid ? 'create' : method === 'POST' && pid === 'preview' && !op ? 'preview' : method === 'PUT' && pid && !op ? 'save'
      : method === 'POST' && op === 'publish' ? 'publish' : method === 'DELETE' && pid && !op ? 'remove' : null;
    if (!run) throw new HttpError(405, 'method');
    if (!(run === 'preview' ? previewLimit : writeLimit).hit(`${run === 'preview' ? 'v' : 'w'}:${session.user.id}`).ok) throw new HttpError(429, 'slow_down');
    const body = run === 'remove' ? {} : await readJson(req);
    const res = run === 'create' || run === 'preview' ? await m.panels[run](guild, ctx, body) : await m.panels[run](guild, ctx, pid, body);
    if (run !== 'preview') {
      record(gid, session, m.id, `${run}: ${res.panel?.name || pid}`);
      log(`[web] ${session.user.id} ${run} role panel in ${gid}`);
    }
    return json(req, res);
  }

  async function api(req, url, path) {
    const method = req.method;
    const ip = C.clientIp(req.headers);
    if (path === '/api/public/stats' || path === '/api/public/commands') {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method');
      if (!pubLimit.hit(`p:${ip}`).ok) throw new HttpError(429, 'slow_down');
      return json(req, path.endsWith('stats') ? await publicStats() : await publicCommands(), 200, { 'cache-control': 'public, max-age=60' });
    }
    const session = await sessionOf(req);
    if (path === '/api/me') {
      if (method !== 'GET') throw new HttpError(405, 'method');
      if (!pubLimit.hit(`p:${ip}`).ok) throw new HttpError(429, 'slow_down');
      return json(req, meView(session));
    }
    if (!session) throw new HttpError(401, 'login_required');
    const safe = method === 'GET' || method === 'HEAD';
    if (!(safe ? readLimit : readLimit).hit(`r:${session.user.id}`).ok) throw new HttpError(429, 'slow_down');
    if (!safe) {
      if (!C.sameOrigin(req.headers, originOf(req))) throw new HttpError(403, 'origin');
      const tok = req.headers.get('x-csrf-token') || '';
      if (!tok || !C.safeEqual(tok, C.csrfFor(secret, session.sid))) throw new HttpError(403, 'csrf');
    }
    if (path === '/api/logout') {
      if (method !== 'POST') throw new HttpError(405, 'method');
      await sessions.del(C.sha256(session.sid));
      return json(req, { ok: true }, 200, { 'set-cookie': sessionCookie(req, '', 0) });
    }
    const rp = /^\/api\/guilds\/(\d{17,20})\/panels(?:\/([A-Za-z0-9]{1,30})(?:\/(publish))?)?$/.exec(path);
    if (rp) return rolePanels(req, session, rp[1], rp[2], rp[3]);
    const m = /^\/api\/guilds\/(\d{17,20})(?:\/modules\/([a-z][a-z0-9-]{0,31})(?:\/actions\/([a-z][a-z0-9-]{0,31}))?)?$/.exec(path);
    if (!m) throw new HttpError(404, 'not_found');
    const [, gid, mid, aid] = m;
    if (!mid) { if (!safe) throw new HttpError(405, 'method'); return guildOverview(req, session, gid); }
    if (!aid) {
      if (safe) return moduleView(req, session, gid, mid);
      if (method === 'PUT') return moduleSave(req, session, gid, mid);
      throw new HttpError(405, 'method');
    }
    if (method !== 'POST') throw new HttpError(405, 'method');
    return moduleAction(req, session, gid, mid, aid);
  }

  /* ---- routing: null means "not mine" (the legal pages and the plain health reply handle the rest) */
  function route(path) {
    if (PAGES[path] || path.startsWith('/assets/') || ROOT_FILES.has(path)) return 'static';
    if (path === '/login' || path === '/auth/callback' || path === '/invite' || path === '/support' || path === '/healthz') return path;
    if (path.startsWith('/api/')) return 'api';
    return null;
  }
  function handle(req) {
    let url;
    try { url = new URL(req.url); } catch { return null; }
    const path = url.pathname.replace(/\/{2,}/g, '/').replace(/(.)\/+$/, '$1');
    const kind = route(path);
    if (!kind) return null;
    return (async () => {
      try {
        const m = req.method;
        if (kind === 'static') {
          if (m !== 'GET' && m !== 'HEAD') return text(req, 'Method not allowed', 405);
          const f = files.get(PAGES[path] || path);
          return f ? sendFile(req, f, { page: !!PAGES[path] }) : text(req, 'Not found', 404);
        }
        if (kind === '/healthz') return text(req, 'Gigglo is running.');
        if (kind === 'api') return await api(req, url, path);
        if (m !== 'GET' && m !== 'HEAD') return text(req, 'Method not allowed', 405);
        if (kind === '/login') return await login(req, url);
        if (kind === '/auth/callback') return await callback(req, url);
        if (kind === '/invite') { const to = inviteUrl(env, clientId()); return to ? redirect(req, to) : redirect(req, '/'); }
        if (kind === '/support') return redirect(req, /^https:\/\//.test(env.SUPPORT_URL || '') ? env.SUPPORT_URL : '/');
        return text(req, 'Not found', 404); // unreachable (route() only returns the kinds above); never resolve to null, the server needs a Response
      } catch (e) {
        if (kind === 'api') return jsonErr(req, e);
        logError('[web] error:', e?.stack || e);
        return text(req, 'Something went wrong.', 500);
      }
    })();
  }

  let timer = null;
  return {
    handle, configured, sessions, audit, files, secret,
    async init() { try { await sessions.init?.(); await audit.init?.(); } catch (e) { logError('[web] database tables could not be prepared (sessions stay in memory):', e?.message || e); } },
    start() { timer = setInterval(() => { sessions.purge().catch(() => {}); }, 30 * 60_000); timer.unref?.(); },
    stop() { if (timer) clearInterval(timer); timer = null; },
  };
}

/* ------------------------------------------------------------------ install */
export async function install(G, opts = {}) {
  const dash = createDashboard({ G, ...opts });
  await dash.init();
  dash.start();
  globalThis.__dashWeb = dash.handle;
  console.log(`[web] site ready (${dash.files.size} files); Discord login ${dash.configured() ? 'on' : 'off until DISCORD_CLIENT_SECRET is set'}`);
  return dash;
}
