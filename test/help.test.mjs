import { describe, expect, test } from 'bun:test';
import { MessageFlags, SlashCommandBuilder } from 'discord.js';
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

describe('🛡️ Guard Setup entry in /help', () => {
  const manage = { has: () => true };
  const noPerm = { has: () => false };
  const setupBtn = (p) => nodes(p).find((x) => x.type === 2 && String(x.custom_id).startsWith('gs:'));
  const run = async (perms) => { let sent; await globalThis.__helpUI({ guildId: 'g', user: { id: 'u1' }, memberPermissions: perms, reply: async (p) => { sent = p; } }); return sent; };

  test('home shows a green Guard Setup button + highlight only for people who can manage the server, while security is on', async () => {
    globalThis.__guardSetupOn = (gid) => gid === 'g';
    try {
      const p = await run(manage);
      expect(setupBtn(p)).toMatchObject({ custom_id: 'gs:open:u1', style: 3 });
      expect(texts(p)).toContain('Guard Setup');
      expect(nodes(p).find((x) => x.custom_id === 'gh:h:u1').disabled).toBe(true);

      expect(setupBtn(await run(noPerm))).toBeUndefined();
      expect(setupBtn(await run(undefined))).toBeUndefined();
      expect(texts(await run(noPerm))).not.toContain('Guard Setup');

      globalThis.__guardSetupOn = () => false; // security off for this server / module missing
      expect(setupBtn(await run(manage))).toBeUndefined();
      globalThis.__guardSetupOn = undefined;
      expect(setupBtn(await run(manage))).toBeUndefined();
    } finally { delete globalThis.__guardSetupOn; }
  });

  test('the Protection category has the button too, other categories do not, and going back drops the banner attachment', async () => {
    globalThis.__guardSetupOn = () => true;
    globalThis.__extraCmds = [{ name: 'security', description: 'Security posture', type: 1 }];
    try {
      const upd = async (cat, perms) => {
        let u;
        await onInteraction({
          customId: 'gh:c:u1', guildId: 'g', user: { id: 'u1' }, values: [cat], memberPermissions: perms,
          isStringSelectMenu: () => true, isButton: () => false, update: async (p) => { u = p; },
        });
        return u;
      };
      expect(setupBtn(await upd('protect', manage))?.custom_id).toBe('gs:open:u1');
      expect(setupBtn(await upd('protect', noPerm))).toBeUndefined();
      expect(setupBtn(await upd('economy', manage))).toBeUndefined();

      let back;
      await onInteraction({
        customId: 'gh:h:u1', guildId: 'g', user: { id: 'u1' }, memberPermissions: manage,
        isStringSelectMenu: () => false, isButton: () => true, update: async (p) => { back = p; },
      });
      expect(back.attachments).toEqual([]);
      expect(setupBtn(back)?.custom_id).toBe('gs:open:u1');
    } finally { delete globalThis.__guardSetupOn; delete globalThis.__extraCmds; }
  });
});

describe('🎙️ Voice Arena page in /help', () => {
  const manage = { has: (p) => p === 32n || p === 8n }; // ManageGuild / Administrator
  const noPerm = { has: () => false };
  const open = async (perms, lang = 'en') => {
    G.get = async () => lang;
    let u;
    await onInteraction({ customId: 'gh:c:u1', guildId: 'g', user: { id: 'u1' }, values: ['voice'], memberPermissions: perms, isStringSelectMenu: () => true, isButton: () => false, update: async (p) => { u = p; } });
    return u;
  };
  const voiceCmd = () => new SlashCommandBuilder().setName('voice').setDescription('Voice Arena: levels')
    .addSubcommand((s) => s.setName('me').setDescription('x')).addSubcommand((s) => s.setName('top').setDescription('x'))
    .addSubcommand((s) => s.setName('war').setDescription('x')).addSubcommand((s) => s.setName('settings').setDescription('x'))
    .addSubcommand((s) => s.setName('newthing').setDescription('x'));
  const withVoice = async (fn) => {
    G.U.set('voice', { data: voiceCmd() }); G.U.set('premium', { data: { name: 'premium', description: 'Premium info' } });
    try { return await fn(); } finally { G.U.delete('voice'); G.U.delete('premium'); G.get = async () => 'en'; delete globalThis.__voiceHelpCard; }
  };

  test('lists the real /voice subcommands in groups, skips ones that do not exist, keeps unknown new ones, shows /premium', async () => {
    await withVoice(async () => {
      const p = await open(noPerm);
      const t = texts(p);
      expect(p.flags & V2).toBe(V2);
      for (const c of ['/voice me', '/voice top', '/voice war', '/voice settings', '/voice newthing', '/premium']) expect(t).toContain(c);
      for (const c of ['/voice duel', '/voice game', '/voice wrapped', '/voice quests']) expect(t).not.toContain(c);
      expect(t).toContain('Your stats');
      expect(t).toContain('Compete & play');
      expect(nodes(p).filter((x) => x.type === 17 || x.type === 1 || x.type === 10 || x.type === 14 || x.type === 12 || x.type === 3 || x.type === 2).length).toBeLessThanOrEqual(40);
    });
  });

  test('Voice Setup button only for people who can manage the server', async () => {
    await withVoice(async () => {
      const btn = (p) => nodes(p).find((x) => x.type === 2 && String(x.custom_id).startsWith('vs:'));
      expect(btn(await open(manage))).toMatchObject({ custom_id: 'vs:open:u1', style: 3 });
      expect(texts(await open(manage))).toContain('Voice Setup');
      expect(btn(await open(noPerm))).toBeUndefined();
      expect(btn(await open(undefined))).toBeUndefined();
      expect(nodes(await open(manage)).find((x) => x.custom_id === 'gh:h:u1').disabled).toBeFalsy();
      expect(nodes(await open(manage)).find((x) => x.type === 3).custom_id).toBe('gh:c:u1');
    });
  });

  test('banner is attached when the renderer works, skipped when it fails; Turkish text', async () => {
    await withVoice(async () => {
      let seen;
      globalThis.__voiceHelpCard = async (d) => { seen = d; return Buffer.from([1, 2, 3]); };
      let p = await open(noPerm, 'tr');
      expect(p.files).toHaveLength(1);
      expect(p.files[0].name).toBe('voice.png');
      expect(JSON.stringify(p.components)).toContain('attachment://voice.png');
      expect(seen.tiles).toHaveLength(4);
      expect(seen.headline).toBe('Konuş. Seviye atla. Kazan.');
      expect(texts(p)).toContain('İstatistiklerin');
      globalThis.__voiceHelpCard = async () => { throw new Error('no canvas'); };
      p = await open(noPerm, 'tr');
      expect(p.files).toBeUndefined();
      expect(texts(p)).toContain('Voice Arena');
      expect(p.attachments).toEqual([]);
    });
  });

  test('without a /voice command the category simply is not offered', async () => {
    let sent;
    await globalThis.__helpUI({ guildId: 'g', user: { id: 'u1' }, reply: async (p) => { sent = p; } });
    expect(nodes(sent).find((x) => x.type === 3).options.map((o) => o.value)).not.toContain('voice');
  });
});
