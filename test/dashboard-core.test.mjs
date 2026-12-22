import { describe, expect, test } from 'bun:test';
import * as C from '../dashboard-core.mjs';

const env = {
  channel: (id) => ({ '100000000000000001': { id, kind: 'text' }, '100000000000000002': { id, kind: 'voice' }, '100000000000000003': { id, kind: 'category' } })[id] || null,
  role: (id) => ({ '200000000000000001': { id, managed: false, everyone: false }, '200000000000000002': { id, managed: true, everyone: false }, '200000000000000003': { id, managed: false, everyone: true } })[id] || null,
};
const T = { en: 'x', tr: 'x' };

describe('cookies and signing', () => {
  test('parseCookies reads values, ignores broken ones and keeps the first', () => {
    expect(C.parseCookies('a=1; b=hello%20there; c=%E0%A4%A; a=2')).toEqual({ a: '1', b: 'hello there' });
    expect(C.parseCookies('')).toEqual({});
    expect(C.parseCookies(null)).toEqual({});
  });
  test('serializeCookie: __Host- friendly attributes', () => {
    const c = C.serializeCookie('__Host-x', 'a b', { maxAge: 60, secure: true });
    expect(c).toBe('__Host-x=a%20b; Path=/; SameSite=Lax; Max-Age=60; HttpOnly; Secure');
    expect(C.serializeCookie('x', 'v', { secure: false })).not.toContain('Secure');
    expect(C.cookieNames(true).sid).toBe('__Host-gigglo_sid');
    expect(C.cookieNames(false).sid).toBe('gigglo_sid');
  });
  test('signValue / unsignValue reject tampering and other keys', () => {
    const s = C.signValue('k1', 'state|/dashboard');
    expect(C.unsignValue('k1', s)).toBe('state|/dashboard');
    expect(C.unsignValue('k2', s)).toBeNull();
    expect(C.unsignValue('k1', s.replace('state', 'stXte'))).toBeNull();
    expect(C.unsignValue('k1', 'nodot')).toBeNull();
    expect(C.unsignValue('k1', undefined)).toBeNull();
  });
  test('csrfFor is stable per session and differs between sessions', () => {
    expect(C.csrfFor('k', 'sid1')).toBe(C.csrfFor('k', 'sid1'));
    expect(C.csrfFor('k', 'sid1')).not.toBe(C.csrfFor('k', 'sid2'));
    expect(C.csrfFor('k', 'sid1')).not.toBe(C.csrfFor('k2', 'sid1'));
  });
  test('deriveSecret: own secret, else derived from the bot token, never the token itself', () => {
    expect(C.deriveSecret({ SESSION_SECRET: 'a'.repeat(20) })).toBe('a'.repeat(20));
    const d = C.deriveSecret({ DISCORD_TOKEN: 'my-bot-token' });
    expect(d).not.toContain('my-bot-token');
    expect(d).toBe(C.deriveSecret({ DISCORD_TOKEN: 'my-bot-token' }));
    expect(C.deriveSecret({}).length).toBeGreaterThan(20);
  });
  test('safeEqual', () => { expect(C.safeEqual('abc', 'abc')).toBe(true); expect(C.safeEqual('abc', 'abd')).toBe(false); expect(C.safeEqual('abc', 'abcd')).toBe(false); });
  test('sha256 works on text and bytes', () => { expect(C.sha256('a')).toBe(C.sha256(Buffer.from('a'))); expect(C.sha256('a')).toHaveLength(64); });
});

describe('request checks', () => {
  test('sameOrigin', () => {
    const h = (o) => new Headers(o);
    expect(C.sameOrigin(h({ origin: 'https://a.test' }), 'https://a.test')).toBe(true);
    expect(C.sameOrigin(h({ origin: 'https://evil.test' }), 'https://a.test')).toBe(false);
    expect(C.sameOrigin(h({ origin: 'null' }), 'https://a.test')).toBe(false);
    expect(C.sameOrigin(h({ 'sec-fetch-site': 'same-origin' }), 'https://a.test')).toBe(true);
    expect(C.sameOrigin(h({ 'sec-fetch-site': 'cross-site' }), 'https://a.test')).toBe(false);
    expect(C.sameOrigin(h({}), 'https://a.test')).toBe(false);
  });
  test('canManageBits: Administrator or Manage Server only', () => {
    expect(C.canManageBits('8')).toBe(true);
    expect(C.canManageBits('32')).toBe(true);
    expect(C.canManageBits(String(0x8n | 0x400n))).toBe(true);
    expect(C.canManageBits('2048')).toBe(false);
    expect(C.canManageBits(0)).toBe(false);
    expect(C.canManageBits('garbage')).toBe(false);
    expect(C.canManageBits(32n)).toBe(true);
    expect(C.canManageBits(undefined)).toBe(false);
  });
  test('clientIp prefers the CDN header', () => {
    expect(C.clientIp(new Headers({ 'cf-connecting-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' }))).toBe('1.1.1.1');
    expect(C.clientIp(new Headers({ 'x-forwarded-for': '3.3.3.3, 4.4.4.4' }))).toBe('3.3.3.3');
    expect(C.clientIp(new Headers())).toBe('unknown');
  });
  test('makeLimiter: fixed window, resets, bounded memory', () => {
    let t = 1000;
    const lim = C.makeLimiter({ max: 2, windowMs: 100, now: () => t, cap: 3 });
    expect(lim.hit('a').ok).toBe(true); expect(lim.hit('a').ok).toBe(true);
    const third = lim.hit('a');
    expect(third.ok).toBe(false); expect(third.retryAfterMs).toBe(100);
    expect(lim.hit('b').ok).toBe(true);
    t += 101;
    expect(lim.hit('a').ok).toBe(true);
    for (let i = 0; i < 10; i++) lim.hit(`k${i}`);
    expect(lim.size()).toBeLessThanOrEqual(3);
  });
});

describe('validateField', () => {
  test('bool', () => { expect(C.validateField({ type: 'bool' }, true).value).toBe(true); expect(C.validateField({ type: 'bool' }, 'true').ok).toBe(false); expect(C.validateField({ type: 'bool' }, 1).ok).toBe(false); });
  test('int: range, strings of digits, no floats', () => {
    const f = { type: 'int', min: 1, max: 5 };
    expect(C.validateField(f, 3)).toEqual({ ok: true, value: 3 });
    expect(C.validateField(f, '4')).toEqual({ ok: true, value: 4 });
    expect(C.validateField(f, 0)).toEqual({ ok: false, error: 'range' });
    expect(C.validateField(f, 6)).toEqual({ ok: false, error: 'range' });
    expect(C.validateField(f, 2.5).ok).toBe(false);
    expect(C.validateField(f, 'abc').ok).toBe(false);
    expect(C.validateField(f, null).ok).toBe(false);
    expect(C.validateField(f, '1e3').ok).toBe(false);
  });
  test('text: trims, strips control and bidi characters, enforces length and pattern', () => {
    const f = { type: 'text', max: 5, minLength: 1 };
    expect(C.validateField(f, '  hi  ').value).toBe('hi');
    expect(C.validateField(f, 'a\u0000b\u202eC').value).toBe('abC');
    expect(C.validateField(f, 'toolong').error).toBe('too_long');
    expect(C.validateField(f, '   ').error).toBe('too_short');
    expect(C.validateField(f, 5).ok).toBe(false);
    expect(C.validateField({ type: 'text', pattern: '^[a-z]+$' }, 'ABC').error).toBe('pattern');
  });
  test('choice accepts plain and object choices only', () => {
    expect(C.validateField({ type: 'choice', choices: ['a', 'b'] }, 'a').ok).toBe(true);
    expect(C.validateField({ type: 'choice', choices: [{ value: 'x', label: T }] }, 'x').ok).toBe(true);
    expect(C.validateField({ type: 'choice', choices: ['a'] }, 'z').ok).toBe(false);
    expect(C.validateField({ type: 'choice', choices: ['1'] }, 1).ok).toBe(false);
  });
  test('color: hex only, upper-cased', () => {
    expect(C.validateField({ type: 'color' }, '#ff7ac6').value).toBe('#FF7AC6');
    expect(C.validateField({ type: 'color' }, 'ff7ac6').ok).toBe(false);
    expect(C.validateField({ type: 'color' }, '').ok).toBe(false);
    expect(C.validateField({ type: 'color', allowEmpty: true }, '').value).toBe('');
  });
  test('channel: must exist in the server and be of an allowed kind', () => {
    const f = { type: 'channel' };
    expect(C.validateField(f, '100000000000000001', env).value).toBe('100000000000000001');
    expect(C.validateField(f, '100000000000000002', env).error).toBe('kind');
    expect(C.validateField({ type: 'channel', kinds: ['voice'] }, '100000000000000002', env).ok).toBe(true);
    expect(C.validateField(f, '100000000000000099', env).error).toBe('missing');
    expect(C.validateField(f, 'abc', env).error).toBe('id');
    expect(C.validateField(f, '', env).value).toBeNull();
    expect(C.validateField(f, null, env).value).toBeNull();
    expect(C.validateField({ type: 'channel', required: true }, null, env).error).toBe('required');
    expect(C.validateField(f, 123, env).ok).toBe(false);
  });
  test('role: exists, not @everyone, managed only when allowed', () => {
    const f = { type: 'role' };
    expect(C.validateField(f, '200000000000000001', env).ok).toBe(true);
    expect(C.validateField(f, '200000000000000002', env).error).toBe('managed');
    expect(C.validateField({ type: 'role', allowManaged: true }, '200000000000000002', env).ok).toBe(true);
    expect(C.validateField(f, '200000000000000003', env).error).toBe('missing');
    expect(C.validateField(f, '200000000000000099', env).error).toBe('missing');
  });
  test('lists: dedupe, limit, every entry checked', () => {
    const f = { type: 'roles', max: 2 };
    expect(C.validateField(f, ['200000000000000001', '200000000000000001'], env).value).toEqual(['200000000000000001']);
    expect(C.validateField(f, [], env).value).toEqual([]);
    expect(C.validateField(f, ['200000000000000001', '200000000000000099'], env).ok).toBe(false);
    expect(C.validateField({ type: 'channels', max: 1, kinds: ['text', 'voice'] }, ['100000000000000001', '100000000000000002'], env).error).toBe('too_many');
    expect(C.validateField(f, 'nope', env).error).toBe('list');
    expect(C.validateField(f, [null], env).ok).toBe(false);
  });
});

describe('validateValues', () => {
  const fields = [{ key: 'a', type: 'bool', label: T }, { key: 'n', type: 'int', min: 0, max: 9, label: T }, { key: 'ro', type: 'text', readOnly: true, label: T }];
  test('accepts a partial update and returns clean values', () => {
    expect(C.validateValues(fields, { a: true, n: '4' }, env)).toEqual({ ok: true, values: { a: true, n: 4 } });
  });
  test('rejects unknown and read-only keys, bad values, empty and non-object bodies', () => {
    expect(C.validateValues(fields, { zzz: 1 }, env).errors.zzz).toBe('unknown');
    expect(C.validateValues(fields, { ro: 'x' }, env).errors.ro).toBe('unknown');
    expect(C.validateValues(fields, { n: 99 }, env).errors.n).toBe('range');
    expect(C.validateValues(fields, {}, env).errors._).toBe('empty');
    expect(C.validateValues(fields, null, env).errors._).toBe('shape');
    expect(C.validateValues(fields, [1], env).errors._).toBe('shape');
    expect(C.validateValues(fields, { a: true, n: 99 }, env).ok).toBe(false); // one bad value rejects the whole update
  });
  test('__proto__ is just an unknown key', () => {
    const r = C.validateValues(fields, JSON.parse('{"__proto__": {"a": true}}'), env);
    expect(r.ok).toBe(false);
    expect({}.a).toBeUndefined();
  });
});

describe('module descriptions', () => {
  const good = () => ({ id: 'demo', title: T, desc: T, get: async () => ({}), set: async () => {}, sections: [{ id: 's', title: T, fields: [{ key: 'a', type: 'bool', label: T }] }] });
  test('a good module passes', () => expect(C.checkModule(good())).toBeNull());
  test('catches the usual mistakes', () => {
    expect(C.checkModule({ ...good(), id: 'Bad Id' })).toContain('bad module id');
    expect(C.checkModule({ ...good(), title: 'x' })).toContain('title and desc');
    expect(C.checkModule({ ...good(), get: undefined })).toContain('get()');
    expect(C.checkModule({ ...good(), set: undefined })).toContain('set()');
    expect(C.checkModule({ ...good(), sections: [{ id: 's', title: T, fields: [{ key: 'a', type: 'bool', label: T }, { key: 'a', type: 'bool', label: T }] }] })).toContain('duplicate');
    expect(C.checkModule({ ...good(), sections: [{ id: 's', title: T, fields: [{ key: 'a', type: 'int', label: T }] }] })).toContain('min and max');
    expect(C.checkModule({ ...good(), sections: [{ id: 's', title: T, fields: [{ key: 'a', type: 'weird', label: T }] }] })).toContain('bad type');
    expect(C.checkModule({ ...good(), actions: [{ id: 'x', title: T }] })).toContain('bad action');
  });
  test('sections and action fields may be functions of the server', () => {
    const m = { ...good(), sections: () => [{ id: 's', title: T, fields: [{ key: 'a', type: 'bool', label: T }] }], actions: [{ id: 'x', title: T, run() {}, fields: () => [{ key: 'c', type: 'choice', label: T, choices: ['1'] }] }] };
    expect(C.checkModule(m)).toBeNull();
    expect(C.flatFields(m).map((f) => f.key)).toEqual(['a']);
    expect(C.actionFields(m.actions[0]).map((f) => f.key)).toEqual(['c']);
  });
});

describe('Discord shapes', () => {
  test('channelKind', () => { expect(C.channelKind(0)).toBe('text'); expect(C.channelKind(2)).toBe('voice'); expect(C.channelKind(4)).toBe('category'); expect(C.channelKind(11)).toBeNull(); expect(C.channelKind(99)).toBeNull(); });
  test('avatar and icon urls', () => {
    expect(C.avatarUrl({ id: '123456789012345678', avatar: 'abc' })).toContain('/avatars/123456789012345678/abc.png');
    expect(C.avatarUrl({ id: '123456789012345678', avatar: 'a_abc' })).toContain('.gif');
    expect(C.avatarUrl({ id: '123456789012345678', avatar: null })).toContain('/embed/avatars/');
    expect(C.guildIconUrl({ id: '1', icon: null })).toBeNull();
    expect(C.guildIconUrl({ id: '1', icon: 'zz' })).toContain('/icons/1/zz.png');
  });
});
