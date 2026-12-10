import { describe, expect, mock, test } from 'bun:test';
import { MessagePayload } from 'discord.js';
import { ICONS } from '../emoji-art.mjs';
import { CHAR_TO_KEY, emojify, ids, install, patchBody, sync } from '../emoji.mjs';

const dir = new URL('../emoji/', import.meta.url).pathname;
const idMap = (...keys) => new Map(keys.map((k, n) => [k, String(100000000000000000n + BigInt(n))]));
const tag = (k, m) => `<:gg_${k}:${m.get(k)}>`;

describe('the icon set', () => {
  test('every icon has a 128px PNG, a valid emoji name and unique unicode characters', async () => {
    const seen = new Set();
    for (const icon of ICONS) {
      expect(`gg_${icon.key}`).toMatch(/^[A-Za-z0-9_]{2,32}$/);
      const bytes = await Bun.file(dir + icon.key + '.png').bytes();
      expect([...bytes.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]); // PNG
      expect(new DataView(bytes.buffer, bytes.byteOffset).getUint32(16)).toBe(128); // width
      for (const c of icon.chars) { expect(seen.has(c)).toBe(false); seen.add(c); }
    }
    expect(ICONS.length).toBeGreaterThanOrEqual(50);
  });
});

describe('emojify', () => {
  const m = idMap('check', 'cross', 'warn');
  test('replaces known emojis, with or without the variation selector, and leaves the rest', () => {
    expect(emojify('✅ done ❌ failed ⚠️ careful ⚠ x 😂', m)).toBe(`${tag('check', m)} done ${tag('cross', m)} failed ${tag('warn', m)} careful ${tag('warn', m)} x 😂`);
  });
  test('an icon without an id (upload failed) keeps its unicode emoji; empty map changes nothing', () => {
    expect(emojify('✅ 🔒', idMap('check'))).toBe(`${tag('check', idMap('check'))} 🔒`);
    expect(emojify('✅', new Map())).toBe('✅');
  });
  test('stays unicode when the text would pass the length limit', () => {
    expect(emojify('✅'.repeat(100), m, 200)).toBe('✅'.repeat(100));
    expect(emojify('✅'.repeat(5), m, 200)).toContain('<:gg_check:');
  });
  test('non-strings pass through', () => { expect(emojify(undefined, m)).toBeUndefined(); expect(emojify(5, m)).toBe(5); });
  test('CHAR_TO_KEY has the common ones', () => { for (const c of ['✅', '❌', '⚠', 'ℹ', '🔒', '💥', '🎵']) expect(CHAR_TO_KEY.has(c)).toBe(true); });
});

describe('patchBody', () => {
  const m = idMap('check', 'cross', 'info', 'lock');
  test('text fields change; footer, author, buttons and menus do not', () => {
    const body = {
      content: '✅ ok',
      embeds: [{ title: '❌ bad', description: 'ℹ️ hi', fields: [{ name: '🔒 n', value: '✅ v' }], footer: { text: '✅ foot' }, author: { name: '✅ au' } }],
      components: [
        { type: 1, components: [{ type: 2, label: '✅ label', emoji: { name: '✅' }, custom_id: 'x' }] },
        { type: 17, components: [{ type: 10, content: '❌ in a container' }, { type: 9, components: [{ type: 10, content: '✅ section' }], accessory: { type: 2, label: '✅' } }] },
      ],
    };
    patchBody(body, m);
    expect(body.content).toBe(`${tag('check', m)} ok`);
    expect(body.embeds[0].title).toBe(`${tag('cross', m)} bad`);
    expect(body.embeds[0].description).toBe(`${tag('info', m)} hi`);
    expect(body.embeds[0].fields[0]).toEqual({ name: `${tag('lock', m)} n`, value: `${tag('check', m)} v` });
    expect(body.embeds[0].footer.text).toBe('✅ foot');
    expect(body.embeds[0].author.name).toBe('✅ au');
    expect(body.components[0].components[0]).toEqual({ type: 2, label: '✅ label', emoji: { name: '✅' }, custom_id: 'x' });
    expect(body.components[1].components[0].content).toBe(`${tag('cross', m)} in a container`);
    expect(body.components[1].components[1].components[0].content).toBe(`${tag('check', m)} section`);
    expect(body.components[1].components[1].accessory.label).toBe('✅');
  });
  test('odd bodies do not throw', () => {
    expect(() => patchBody(null, m)).not.toThrow();
    expect(() => patchBody({ embeds: [null], components: [null, 5] }, m)).not.toThrow();
  });
});

describe('sync + install', () => {
  const fakeClient = (existing = [], failOn = null) => {
    const created = [];
    let next = 500000000000000000n;
    return {
      created,
      isReady: () => true,
      once() {},
      application: { emojis: {
        fetch: async () => new Map(existing.map((e) => [e.id, e])),
        create: async ({ name, attachment }) => {
          if (name === failOn) throw new Error('rate limited');
          created.push({ name, size: attachment.length });
          return { name, id: String(next++) };
        },
      } },
    };
  };
  test('uploads only what is missing and remembers every id', async () => {
    ids.clear();
    const c = fakeClient([{ name: 'gg_check', id: '42' }]);
    await sync(c, { log: () => {} });
    expect(c.created.length).toBe(ICONS.length - 1);
    expect(c.created.every((x) => x.name.startsWith('gg_') && x.size > 100)).toBe(true);
    expect(ids.get('check')).toBe('42');
    expect(ids.size).toBe(ICONS.length);
  });
  test('one failed upload leaves just that icon as unicode', async () => {
    ids.clear();
    await sync(fakeClient([], 'gg_lock'), { log: () => {} });
    expect(ids.has('lock')).toBe(false);
    expect(ids.size).toBe(ICONS.length - 1);
  });
  test('after install, real discord.js payloads come out with custom emojis', async () => {
    ids.clear();
    await install({ client: fakeClient() });
    await new Promise((r) => setTimeout(r, 300)); // sync runs in the background
    expect(ids.size).toBe(ICONS.length);
    const target = { client: { options: { jsonTransformer: (x) => x } } };
    const p = MessagePayload.create(target, { content: '✅ hi', embeds: [{ description: '❌ no', footer: { text: '✅' } }] }).resolveBody();
    expect(p.body.content).toMatch(/^<:gg_check:\d+> hi$/);
    expect(p.body.embeds[0].description).toMatch(/^<:gg_cross:\d+> no$/);
    expect(p.body.embeds[0].footer.text).toBe('✅');
  });
});
