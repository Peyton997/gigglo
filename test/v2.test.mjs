import { describe, expect, test } from 'bun:test';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { V2, card, plain } from '../v2.mjs';

const json = (p) => JSON.parse(JSON.stringify(p.components));
const all = (n) => (Array.isArray(n) ? n.flatMap(all) : [n, ...all(n.components || []), ...(n.accessory ? [n.accessory] : [])]);
const btn = (id) => new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(id).setLabel('x').setStyle(ButtonStyle.Secondary));

describe('card', () => {
  test('is one container without a stripe colour, with the V2 flag and no content/embeds', () => {
    const p = card({ title: 'T', text: 'body' });
    expect(p.flags & V2).toBe(V2);
    expect(p.content).toBeUndefined();
    expect(p.embeds).toBeUndefined();
    const [c] = json(p);
    expect(c.type).toBe(17);
    expect(c.accent_color).toBeUndefined();
    expect(all(c).find((x) => x.type === 10).content).toBe('## T\nbody');
  });
  test('thumbnail makes a section, fields sit under dividers, buttons stay inside, footer is small text', () => {
    const p = card({ title: 'T', text: 'b', thumb: 'https://x/y.png', fields: [{ name: 'F', value: 'v' }], rows: [btn('a:1')], footer: 'foot' });
    const nodes = all(json(p));
    expect(nodes.some((x) => x.type === 9)).toBe(true);
    expect(nodes.find((x) => x.type === 11).media.url).toBe('https://x/y.png');
    expect(nodes.filter((x) => x.type === 14).length).toBe(3);
    expect(nodes.find((x) => x.type === 2).custom_id).toBe('a:1');
    const texts = nodes.filter((x) => x.type === 10).map((x) => x.content);
    expect(texts).toContain('**F**\nv');
    expect(texts.at(-1)).toBe('-# foot');
  });
  test('an accent colour is optional', () => {
    expect(json(card({ text: 'x', accent: 0xff0000 }))[0].accent_color).toBe(0xff0000);
  });
  test('very long text is cut so the 4000 character budget holds', () => {
    const p = card({ title: 'T', text: 'a'.repeat(9000), fields: [{ name: 'n', value: 'v'.repeat(500) }], footer: 'f' });
    const total = all(json(p)).filter((x) => x.type === 10).reduce((n, x) => n + x.content.length, 0);
    expect(total).toBeLessThanOrEqual(4000);
  });
  test('ephemeral adds that flag; plain() is a V2 text message', () => {
    expect(card({ text: 'x', ephemeral: true }).flags).toBe(V2 | MessageFlags.Ephemeral);
    const p = plain('hello');
    expect(p.flags & V2).toBe(V2);
    expect(all(json(p)).find((x) => x.type === 10).content).toBe('hello');
  });
});
