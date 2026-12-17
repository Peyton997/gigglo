import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { CHESTS, GROUPS, PREFIX, chest, ids, obj, pick, str, sync } from '../emoji-packs.mjs';

const dir = new URL('../emoji/packs/', import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(dir + 'manifest.json', 'utf8'));
afterEach(() => ids.clear());

describe('pack files', () => {
  test('every manifest entry has a file Discord accepts (name, size, type)', () => {
    const keys = Object.keys(manifest);
    expect(keys.length).toBeGreaterThanOrEqual(80);
    for (const [key, m] of Object.entries(manifest)) {
      expect(/^[a-z0-9_]{1,28}$/.test(key)).toBe(true);
      expect((PREFIX + key).length).toBeLessThanOrEqual(32);
      expect(existsSync(dir + m.file)).toBe(true);
      expect(statSync(dir + m.file).size).toBeLessThan(256 * 1024);
      expect(m.animated).toBe(m.file.endsWith('.gif'));
      const head = readFileSync(dir + m.file).subarray(0, 4).toString('latin1');
      expect(m.animated ? head.startsWith('GIF8') : head.includes('PNG')).toBe(true);
    }
  });
  test('groups, chests and help icons only use emojis that exist', () => {
    for (const k of [...Object.values(GROUPS).flat(), ...CHESTS]) expect(manifest[k]).toBeTruthy();
    expect(CHESTS).toHaveLength(15);
    expect(new Set(CHESTS).size).toBe(15);
    const help = readFileSync(new URL('../help.mjs', import.meta.url), 'utf8');
    for (const m of help.matchAll(/: '(ui_[a-z]+)'/g)) expect(manifest[m[1]]).toBeTruthy();
  });
});

describe('lookup helpers', () => {
  test('nothing is shown until an emoji is known', () => {
    expect(str('hug_1')).toBe('');
    expect(obj('hug_1')).toBeUndefined();
    expect(pick('hug')).toBe('');
    expect(chest(3)).toBe('');
    expect(pick('nope')).toBe('');
  });
  test('animated and static formats, pick only from known ones, chest colour per number', () => {
    ids.set('hug_1', { id: '11', animated: true });
    ids.set('ui_gem', { id: '22', animated: false });
    expect(str('hug_1')).toBe('<a:ggp_hug_1:11>');
    expect(str('ui_gem')).toBe('<:ggp_ui_gem:22>');
    expect(obj('hug_1')).toEqual({ id: '11', name: 'ggp_hug_1', animated: true });
    for (const r of [0, 0.5, 0.99]) expect(pick('hug', () => r)).toBe('<a:ggp_hug_1:11>'); // the only known one of the group
    ids.set(CHESTS[2], { id: '33', animated: false });
    expect(chest(2)).toContain(':33>');
    expect(chest(2 + CHESTS.length)).toBe(chest(2));
    expect(chest(-CHESTS.length + 2)).toBe(chest(2));
    expect(chest(0)).toBe('');
  });
});

describe('sync', () => {
  const fakeClient = (existing = [], { failOn = null, rate = false } = {}) => {
    const created = [];
    return {
      created,
      application: { emojis: {
        fetch: async () => new Map(existing.map((e) => [e.id, e])),
        create: async ({ attachment, name }) => {
          if (rate) throw new Error('You are being rate limited.');
          if (name === failOn) throw new Error('Invalid image');
          expect(Buffer.isBuffer(attachment)).toBe(true);
          const e = { id: `id_${created.length}`, name, animated: name.includes('hug') };
          created.push(name); return e;
        },
      } },
    };
  };
  test('uploads everything the first time and nothing the second', async () => {
    const c = fakeClient();
    await sync(c, { log: () => {} });
    expect(c.created).toHaveLength(Object.keys(manifest).length);
    expect(ids.size).toBe(Object.keys(manifest).length);
    const c2 = fakeClient(c.created.map((name, i) => ({ id: `id_${i}`, name, animated: false })));
    ids.clear();
    await sync(c2, { log: () => {} });
    expect(c2.created).toHaveLength(0);
    expect(ids.size).toBe(Object.keys(manifest).length);
  });
  test('one bad file does not stop the rest; a rate limit stops early without crashing', async () => {
    const c = fakeClient([], { failOn: 'ggp_hug_2' });
    await sync(c, { log: () => {} });
    expect(ids.has('hug_2')).toBe(false);
    expect(ids.size).toBe(Object.keys(manifest).length - 1);
    ids.clear();
    await sync(fakeClient([], { rate: true }), { log: () => {} });
    expect(ids.size).toBe(0);
  });
});

describe('help menu icons', () => {
  test('category menu uses the custom icon once uploaded, unicode before', async () => {
    const { install } = await import('../help.mjs');
    let onI;
    const G = { client: { on: (e, f) => { if (e === 'interactionCreate') onI = f; } }, get: async () => 'en', U: new Map([['balance', { data: { name: 'balance', description: 'd' } }]]), def() {} };
    await install(G);
    const opts = async () => { let sent; await globalThis.__helpUI({ guildId: 'g', user: { id: 'u1' }, reply: async (p) => { sent = p; } }); const all = (n) => (Array.isArray(n) ? n.flatMap(all) : [n, ...all(n.components || [])]); return all(JSON.parse(JSON.stringify(sent.components))).find((x) => x.type === 3).options; };
    expect((await opts())[0].emoji.name).toBe('💰');
    globalThis.__pack = { obj: (k) => (k === 'ui_gem' ? { id: '99', name: 'ggp_ui_gem', animated: false } : undefined) };
    try { expect((await opts())[0].emoji).toMatchObject({ id: '99', name: 'ggp_ui_gem' }); } finally { delete globalThis.__pack; }
  });
});
