// The website and dashboard, pure parts (no Discord, no network): signed cookies, sessions, CSRF, rate limits, and the
// validator that checks every value a dashboard form sends before any module sees it.
//
// A dashboard module (see dashboard-modules.mjs) describes its form as data ("fields"); the browser draws the form from that
// description and the server validates the answer against the same description. A module never has to trust the browser.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/* ------------------------------------------------------------------ encoding, secrets, cookies */
export const b64u = (buf) => Buffer.from(buf).toString('base64url');
export const sha256 = (s) => createHash('sha256').update(Buffer.isBuffer(s) ? s : String(s)).digest('hex');
export const newToken = (bytes = 24) => b64u(randomBytes(bytes));

/** The key that signs the OAuth state and the CSRF token. SESSION_SECRET if set, else derived from the bot token, else per process. */
export function deriveSecret(env = process.env) {
  const own = String(env.SESSION_SECRET || '').trim();
  if (own.length >= 16) return own;
  const tok = String(env.DISCORD_TOKEN || env.TOKEN || '').trim();
  if (tok) return createHmac('sha256', tok).update('gigglo-web-v1').digest('base64url');
  return newToken(32);
}
export const hmac = (secret, data) => createHmac('sha256', String(secret)).update(String(data)).digest('base64url');
export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
export const signValue = (secret, value) => `${value}.${hmac(secret, value)}`;
export function unsignValue(secret, signed) {
  const s = String(signed || '');
  const i = s.lastIndexOf('.');
  if (i < 1) return null;
  const value = s.slice(0, i);
  return safeEqual(s.slice(i + 1), hmac(secret, value)) ? value : null;
}
/** The anti-CSRF token for a session: the browser must echo it in a header on every change. */
export const csrfFor = (secret, sid) => hmac(secret, `csrf:${sid}`);

/** `__Host-` cookies are the strictest kind (HTTPS only, no Domain, path /). On plain http (local tests) the prefix is dropped. */
export const cookieNames = (secure) => ({ sid: `${secure ? '__Host-' : ''}gigglo_sid`, state: `${secure ? '__Host-' : ''}gigglo_oauth` });
export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    if (!(k in out)) { try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* skip a broken cookie */ } }
  }
  return out;
}
export function serializeCookie(name, value, { maxAge, secure = true, httpOnly = true, sameSite = 'Lax', path = '/' } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `SameSite=${sameSite}`];
  if (maxAge != null) parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/** Same-origin check for requests that change something. Browsers always send Origin on POST/PUT/DELETE from our own pages. */
export function sameOrigin(headers, origin) {
  const o = headers.get('origin');
  if (o) return o === origin;
  return headers.get('sec-fetch-site') === 'same-origin';
}

/** Discord permission bits: Administrator (0x8) or Manage Server (0x20). */
export function canManageBits(perms) {
  try { const p = BigInt(perms ?? 0); return (p & 0x8n) !== 0n || (p & 0x20n) !== 0n; } catch { return false; }
}

export function clientIp(headers) {
  const h = (n) => String(headers.get(n) || '').split(',')[0].trim();
  return h('cf-connecting-ip') || h('true-client-ip') || h('x-forwarded-for') || 'unknown';
}

/* ------------------------------------------------------------------ rate limit (fixed window, memory) */
export function makeLimiter({ max, windowMs, now = () => Date.now(), cap = 20000 }) {
  const hits = new Map();
  return {
    hit(key) {
      const t = now();
      let e = hits.get(key);
      if (!e || t >= e.reset) {
        if (hits.size >= cap) { for (const [k, v] of hits) if (t >= v.reset) hits.delete(k); if (hits.size >= cap) hits.clear(); }
        e = { n: 0, reset: t + windowMs };
        hits.set(key, e);
      }
      e.n += 1;
      return e.n <= max ? { ok: true, remaining: max - e.n } : { ok: false, retryAfterMs: e.reset - t };
    },
    size: () => hits.size,
  };
}

/* ------------------------------------------------------------------ field validation */
export const SNOWFLAKE = /^\d{17,20}$/;
const KINDS = ['text', 'announcement', 'voice', 'stage', 'forum', 'category'];
export const FIELD_TYPES = ['bool', 'int', 'text', 'choice', 'color', 'channel', 'channels', 'role', 'roles'];
const clean = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
const fail = (error) => ({ ok: false, error });
const lang2 = (o) => o && typeof o === 'object' && typeof o.en === 'string';

/** Is this field description well formed? (a module author's mistake should fail in the tests, not in production) */
export function checkField(f) {
  if (!f || typeof f !== 'object') return 'field must be an object';
  if (!/^[A-Za-z0-9][A-Za-z0-9_.]{0,63}$/.test(f.key || '')) return `bad key ${f.key}`;
  if (!FIELD_TYPES.includes(f.type)) return `${f.key}: bad type ${f.type}`;
  if (!lang2(f.label)) return `${f.key}: label needs {en, tr}`;
  if (f.help != null && !lang2(f.help)) return `${f.key}: help needs {en, tr}`;
  if (f.type === 'choice' && !(Array.isArray(f.choices) && f.choices.length)) return `${f.key}: choices needed`;
  if (f.type === 'int' && !(Number.isFinite(f.min) && Number.isFinite(f.max) && f.min <= f.max)) return `${f.key}: min and max needed`;
  if ((f.type === 'channel' || f.type === 'channels') && f.kinds && !f.kinds.every((k) => KINDS.includes(k))) return `${f.key}: bad channel kinds`;
  return null;
}
/** A module's form: `sections` is either a fixed list or a function of the guild (the settings module builds it from the bot's catalogue). */
export const sectionsOf = (mod, guild) => (typeof mod.sections === 'function' ? mod.sections(guild) : mod.sections) || [];
/** An action's input form: a fixed list or a function of the guild (for choices that depend on the server). */
export const actionFields = (action, guild) => (typeof action.fields === 'function' ? action.fields(guild) : action.fields) || [];
export const flatFields = (mod, guild) => sectionsOf(mod, guild).flatMap((s) => s.fields || []);
export function checkModule(mod, guild) {
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(mod.id || '')) return `bad module id ${mod.id}`;
  if (!lang2(mod.title) || !lang2(mod.desc)) return `${mod.id}: title and desc need {en, tr}`;
  if (typeof mod.get !== 'function') return `${mod.id}: get() needed`;
  const seen = new Set();
  for (const s of sectionsOf(mod, guild)) {
    if (!lang2(s.title)) return `${mod.id}: section title needs {en, tr}`;
    for (const f of s.fields || []) {
      const e = checkField(f);
      if (e) return `${mod.id}: ${e}`;
      if (seen.has(f.key)) return `${mod.id}: duplicate key ${f.key}`;
      seen.add(f.key);
    }
  }
  if (sectionsOf(mod, guild).some((s) => (s.fields || []).some((f) => !f.readOnly)) && typeof mod.set !== 'function') return `${mod.id}: set() needed`;
  for (const a of mod.actions || []) {
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(a.id || '') || !lang2(a.title) || typeof a.run !== 'function') return `${mod.id}: bad action ${a.id}`;
    for (const f of actionFields(a, guild)) { const e = checkField(f); if (e) return `${mod.id}.${a.id}: ${e}`; }
  }
  return null;
}

/**
 * Validate one value against its field. `env` looks things up in the guild:
 *   env.channel(id) -> { id, kind } | null          env.role(id) -> { id, managed, everyone } | null
 * Empty means "none" for channels/roles (null) and for colours.
 */
export function validateField(f, value, env = {}) {
  const t = f.type;
  if (t === 'bool') return typeof value === 'boolean' ? { ok: true, value } : fail('bool');
  if (t === 'int') {
    const n = typeof value === 'string' && /^-?\d{1,12}$/.test(value.trim()) ? Number(value) : value;
    if (!Number.isInteger(n)) return fail('int');
    return n >= f.min && n <= f.max ? { ok: true, value: n } : fail('range');
  }
  if (t === 'text') {
    if (typeof value !== 'string') return fail('text');
    const s = clean(value);
    if (s.length > (f.max ?? 200)) return fail('too_long');
    if (s.length < (f.minLength ?? 0)) return fail('too_short');
    if (f.pattern && s && !new RegExp(f.pattern, 'u').test(s)) return fail('pattern');
    return { ok: true, value: s };
  }
  if (t === 'choice') {
    const ok = f.choices.some((c) => (typeof c === 'object' ? c.value : c) === value);
    return ok ? { ok: true, value } : fail('choice');
  }
  if (t === 'color') {
    if (value === '' || value == null) return f.allowEmpty ? { ok: true, value: '' } : fail('color');
    return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? { ok: true, value: value.toUpperCase() } : fail('color');
  }
  if (t === 'channel') {
    if (value == null || value === '') return f.required ? fail('required') : { ok: true, value: null };
    if (typeof value !== 'string' || !SNOWFLAKE.test(value)) return fail('id');
    const c = env.channel?.(value);
    if (!c) return fail('missing');
    return (f.kinds || ['text', 'announcement']).includes(c.kind) ? { ok: true, value } : fail('kind');
  }
  if (t === 'role') {
    if (value == null || value === '') return f.required ? fail('required') : { ok: true, value: null };
    if (typeof value !== 'string' || !SNOWFLAKE.test(value)) return fail('id');
    const r = env.role?.(value);
    if (!r || r.everyone) return fail('missing');
    return r.managed && !f.allowManaged ? fail('managed') : { ok: true, value };
  }
  if (t === 'channels' || t === 'roles') {
    if (!Array.isArray(value)) return fail('list');
    const one = { ...f, type: t === 'channels' ? 'channel' : 'role', required: true };
    const out = [];
    for (const v of value) {
      const r = validateField(one, v, env);
      if (!r.ok) return r;
      if (!out.includes(r.value)) out.push(r.value);
    }
    return out.length > (f.max ?? 25) ? fail('too_many') : { ok: true, value: out };
  }
  return fail('type');
}

/** Validate a partial update: only known, writable keys; every value must pass. -> { ok, values } | { ok:false, errors:{key:code} } */
export function validateValues(fields, patch, env) {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const values = Object.create(null), errors = Object.create(null); // no prototype: a key named __proto__ is just a key
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, errors: { _: 'shape' } };
  for (const [k, v] of Object.entries(patch)) {
    const f = byKey.get(k);
    if (!f || f.readOnly) { errors[k] = 'unknown'; continue; }
    const r = validateField(f, v, env);
    if (r.ok) values[k] = r.value; else errors[k] = r.error;
  }
  if (!Object.keys(patch).length) errors._ = 'empty';
  return Object.keys(errors).length ? { ok: false, errors: { ...errors } } : { ok: true, values: { ...values } };
}

/* ------------------------------------------------------------------ small shared shapes */
/** Discord's channel types as the dashboard names them (null = not a channel the dashboard deals with). */
export function channelKind(type) {
  return { 0: 'text', 2: 'voice', 4: 'category', 5: 'announcement', 13: 'stage', 15: 'forum' }[type] ?? null;
}
export const avatarUrl = (u) => (u?.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${String(u.avatar).startsWith('a_') ? 'gif' : 'png'}?size=128` : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(u?.id || 0) >> 22n) % 6n)}.png`);
export const guildIconUrl = (g) => (g?.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.${String(g.icon).startsWith('a_') ? 'gif' : 'png'}?size=128` : null);
