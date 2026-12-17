import { describe, expect, test } from 'bun:test';
import { STEP_MS, partnerConfig, pickStatus, status } from '../partner.mjs';

const normals = [{ name: 'a', type: 3 }, { name: 'b', type: 2 }, { name: 'c', type: 0 }, { name: 'd', type: 3 }];
const cfg = partnerConfig({});

describe('partnerConfig', () => {
  test('defaults', () => { expect(cfg).toEqual({ enabled: true, seconds: 300, name: 'Kafkaz Shop', state: 'Rəsmi mağaza' }); });
  test('overrides, limits and off switch', () => {
    expect(partnerConfig({ PARTNER_STATUS_SECONDS: '5' }).seconds).toBe(30);
    expect(partnerConfig({ PARTNER_STATUS_SECONDS: '99999' }).seconds).toBe(3600);
    expect(partnerConfig({ PARTNER_STATUS_SECONDS: 'abc' }).seconds).toBe(300);
    expect(partnerConfig({ PARTNER_STATUS: '0' }).enabled).toBe(false);
    expect(partnerConfig({ PARTNER_STATUS_NAME: ' Shop\n' }).name).toBe('Shop');
    expect(partnerConfig({ PARTNER_STATUS_STATE: '' }).state).toBe('');
  });
});

describe('pickStatus', () => {
  const cycle = normals.length * STEP_MS + 300 * 1000;
  test('normal statuses keep their 30 s slots, in order', () => {
    expect(pickStatus(normals, 0, cfg).name).toBe('a');
    expect(pickStatus(normals, STEP_MS - 1, cfg).name).toBe('a');
    expect(pickStatus(normals, STEP_MS, cfg).name).toBe('b');
    expect(pickStatus(normals, 3 * STEP_MS, cfg).name).toBe('d');
  });
  test('the partner status follows and lasts the whole configured time', () => {
    const start = normals.length * STEP_MS;
    for (const off of [0, 1000, 150000, 299999]) {
      const s = pickStatus(normals, start + off, cfg);
      expect(s).toMatchObject({ name: 'Kafkaz Shop', type: 0, state: 'Rəsmi mağaza', partner: true });
    }
    expect(pickStatus(normals, start + 300000, cfg).name).toBe('a'); // next cycle
  });
  test('it repeats every cycle and the partner share is as configured', () => {
    expect(pickStatus(normals, 7 * cycle + 5, cfg).name).toBe('a');
    let partner = 0;
    for (let t = 0; t < cycle; t += 1000) if (pickStatus(normals, t, cfg).partner) partner++;
    expect(partner).toBe(300);
  });
  test('off: only the normal statuses', () => {
    const off = partnerConfig({ PARTNER_STATUS: '0' });
    for (let t = 0; t < cycle; t += 7000) expect(pickStatus(normals, t, off).partner).toBeUndefined();
  });
  test('no state line when it is empty; empty list does not crash', () => {
    const s = pickStatus(normals, normals.length * STEP_MS, partnerConfig({ PARTNER_STATUS_STATE: '' }));
    expect('state' in s).toBe(false);
    expect(pickStatus([], 0, partnerConfig({ PARTNER_STATUS: '0' })).name).toBe('Gigglo');
    expect(pickStatus([], 0, cfg).partner).toBe(true);
  });
  test('status() uses the environment', () => { expect(typeof status(normals, 0).name).toBe('string'); });
});

describe('partner page in /help', () => {
  test('page(): banner, text and the two link buttons (English)', async () => {
    const { page } = await import('../partner.mjs');
    const p = await page({});
    expect(p.png.subarray(0, 4).toString('hex')).toBe('89504e47');
    const btns = p.buttons.map((b) => b.toJSON());
    expect(btns.map((b) => [b.label, b.url, b.style])).toEqual([
      ['Go to the official store', 'https://kafkaz.online', 5],
      ['Join our community', 'https://discord.gg/kafkaz', 5],
    ]);
    expect(p.blocks.join()).toContain('Kafkaz Shop');
  });
  test('links can be changed, only https is accepted; off switch removes the page', async () => {
    const { page } = await import('../partner.mjs');
    const p = await page({ KAFKAZ_SHOP_URL: 'https://shop.example.com/x', KAFKAZ_INVITE_URL: 'javascript:alert(1)' });
    expect(p.buttons.map((b) => b.toJSON().url)).toEqual(['https://shop.example.com/x', 'https://discord.gg/kafkaz']);
    expect(await page({ PARTNER_STATUS: '0' })).toBeNull();
  });
  test('/help lists the Partner category and opens the page with the banner file and link buttons', async () => {
    const { MessageFlags } = await import('discord.js');
    const { install } = await import('../help.mjs');
    const { page } = await import('../partner.mjs');
    let onI; const G = { client: { on: (e, f) => { if (e === 'interactionCreate') onI = f; } }, get: async () => 'en', U: new Map([['balance', { data: { name: 'balance', description: 'd' } }]]), def() {} };
    globalThis.__partnerPage = () => page({});
    await install(G);
    let home; await globalThis.__helpUI({ guildId: 'g', user: { id: 'u1' }, reply: async (p) => { home = p; } });
    const all = (n) => (Array.isArray(n) ? n.flatMap(all) : [n, ...all(n.components || []), ...(n.accessory ? [n.accessory] : [])]);
    const nodes = (p) => all(JSON.parse(JSON.stringify(p.components)));
    expect(JSON.stringify(nodes(home).find((x) => x.type === 3).options.map((o) => o.value))).toContain('partner');
    let up; await onI({ customId: 'gh:c:u1', guildId: 'g', user: { id: 'u1' }, values: ['partner'], isStringSelectMenu: () => true, isButton: () => false, update: async (p) => { up = p; } });
    expect(up.flags & MessageFlags.IsComponentsV2).toBeTruthy();
    expect(up.files[0].name).toBe('partner.png');
    expect(nodes(up).filter((x) => x.type === 2 && x.style === 5).map((x) => x.url)).toEqual(['https://kafkaz.online', 'https://discord.gg/kafkaz']);
    delete globalThis.__partnerPage;
    let home2; await globalThis.__helpUI({ guildId: 'g', user: { id: 'u1' }, reply: async (p) => { home2 = p; } });
    expect(JSON.stringify(nodes(home2).find((x) => x.type === 3).options.map((o) => o.value))).not.toContain('partner');
  });
});
