import { describe, expect, test } from 'bun:test';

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
