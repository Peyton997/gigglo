import { describe, expect, test } from 'bun:test';
import { MessageFlags } from 'discord.js';
import { install } from '../help.mjs';

const V2 = MessageFlags.IsComponentsV2;
const all = (n) => (Array.isArray(n) ? n.flatMap(all) : [n, ...all(n.components || []), ...(n.accessory ? [n.accessory] : [])]);
const nodes = (p) => all(JSON.parse(JSON.stringify(p.components)));
const texts = (p) => nodes(p).filter((x) => x.type === 10).map((x) => x.content).join('\n');

let onInteraction;
const cmd = (name) => [name, { data: { name, description: `${name} desc` } }];
const G = {
  client: { on: (ev, fn) => { if (ev === 'interactionCreate') onInteraction = fn; } },
  get: async () => 'en',
  U: new Map([cmd('balance'), cmd('daily'), cmd('slots'), cmd('play')]),
};
await install(G);

describe('/help as a V2 card', () => {
  test('first page: ephemeral V2 message with the category menu and a disabled Home button', async () => {
    let sent;
    await globalThis.__helpUI({ guildId: 'g', user: { id: 'u1' }, reply: async (p) => { sent = p; } });
    expect(sent.flags & V2).toBe(V2);
    expect(sent.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
    expect(sent.content).toBeUndefined();
    expect(sent.embeds).toBeUndefined();
    const n = nodes(sent);
    expect(n.find((x) => x.type === 3).custom_id).toBe('gh:c:u1');
    expect(n.find((x) => x.type === 2)).toMatchObject({ custom_id: 'gh:h:u1', disabled: true });
    expect(texts(sent)).toContain('Economy');
  });

  test('picking a category updates the same message with that category as a card', async () => {
    let updated;
    await onInteraction({
      customId: 'gh:c:u1', guildId: 'g', user: { id: 'u1' }, values: ['economy'],
      isStringSelectMenu: () => true, isButton: () => false,
      update: async (p) => { updated = p; },
    });
    expect(updated.flags & V2).toBe(V2);
    expect(texts(updated)).toContain('/balance');
    expect(nodes(updated).find((x) => x.type === 2).disabled).toBeFalsy();
  });

  test('somebody else cannot drive the menu', async () => {
    let reply;
    await onInteraction({
      customId: 'gh:c:u1', guildId: 'g', user: { id: 'intruder' }, values: ['economy'],
      isStringSelectMenu: () => true, isButton: () => false,
      reply: async (p) => { reply = p; }, update: async () => { throw new Error('must not update'); },
    });
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
  });
});
