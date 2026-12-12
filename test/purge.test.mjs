import { describe, expect, test } from 'bun:test';
import { PermissionFlagsBits as P, ChannelType } from 'discord.js';
import { matches, collect, install, t, describeFilters, MAX_AGE_MS } from '../purge.mjs';

const NOW = Date.now();
const msg = (id, o = {}) => ({
  id: String(id), createdTimestamp: NOW - id * 1000, pinned: false, content: '', author: { id: 'a', bot: false },
  attachments: { size: 0 }, embeds: [], mentions: { users: { size: 0 }, roles: { size: 0 }, everyone: false }, ...o,
});
// A fake channel whose messages are newest-first with ids 1..n
function channel(list) {
  const deleted = [];
  return {
    id: 'ch1', type: ChannelType.GuildText, deleted,
    messages: { fetch: async ({ limit, before }) => {
      const start = before ? list.findIndex((m) => m.id === before) + 1 : 0;
      const slice = list.slice(start, start + limit);
      return { size: slice.length, values: () => slice[Symbol.iterator]() };
    } },
    bulkDelete: async (chunk) => { chunk.forEach((m) => deleted.push(m.id)); return { size: chunk.length }; },
    permissionsFor: () => ({ has: () => true }),
  };
}

describe('matches', () => {
  test('filters', () => {
    expect(matches(msg(1), {})).toBe(true);
    expect(matches(msg(1, { pinned: true }), {})).toBe(false);
    expect(matches(msg(1, { author: { id: 'b', bot: true } }), { filter: 'bots' })).toBe(true);
    expect(matches(msg(1, { author: { id: 'b', bot: true } }), { filter: 'humans' })).toBe(false);
    expect(matches(msg(1, { content: 'see https://x.io' }), { filter: 'links' })).toBe(true);
    expect(matches(msg(1, { content: 'join discord.gg/abc' }), { filter: 'invites' })).toBe(true);
    expect(matches(msg(1, { content: 'hello' }), { filter: 'links' })).toBe(false);
    expect(matches(msg(1, { attachments: { size: 2 } }), { filter: 'attachments' })).toBe(true);
    expect(matches(msg(1, { embeds: [{}] }), { filter: 'embeds' })).toBe(true);
    expect(matches(msg(1, { mentions: { users: { size: 1 }, roles: { size: 0 }, everyone: false } }), { filter: 'mentions' })).toBe(true);
  });
  test('user + contains are combined (AND, case-insensitive)', () => {
    const m = msg(1, { content: 'Hello World', author: { id: 'u9', bot: false } });
    expect(matches(m, { userId: 'u9', contains: 'hello' })).toBe(true);
    expect(matches(m, { userId: 'u8', contains: 'hello' })).toBe(false);
    expect(matches(m, { userId: 'u9', contains: 'bye' })).toBe(false);
  });
});

describe('collect', () => {
  test('stops at the amount, keeps order newest-first, skips pinned', async () => {
    const list = Array.from({ length: 300 }, (_, k) => msg(k + 1, { pinned: k === 2 }));
    const { found, pinned } = await collect(channel(list), {}, 150, { now: NOW });
    expect(found.length).toBe(150);
    expect(found[0].id).toBe('1');
    expect(found.some((m) => m.pinned)).toBe(false);
    expect(pinned).toBe(1);
  });
  test('never reaches past the 14 day limit', async () => {
    const list = [msg(1), msg(2), { ...msg(3), createdTimestamp: NOW - MAX_AGE_MS - 5000 }, msg(4)];
    const { found } = await collect(channel(list), {}, 10, { now: NOW });
    expect(found.map((m) => m.id)).toEqual(['1', '2']);
  });
  test('filters while scanning further back than the amount', async () => {
    const list = Array.from({ length: 250 }, (_, k) => msg(k + 1, { content: k % 5 === 0 ? 'spam' : 'ok' }));
    const { found } = await collect(channel(list), { contains: 'spam' }, 30, { now: NOW });
    expect(found.length).toBe(30);
    expect(found.every((m) => m.content === 'spam')).toBe(true);
  });
});

describe('command', () => {
  async function setup(list, { perm = true, botPerm = true, userChanPerm = true, lang = 'en' } = {}) {
    const handlers = {}; let cmd;
    const G = { client: { on: (e, f) => { handlers[e] = f; } }, def: (c) => { cmd = c; }, get: async () => lang };
    await install(G, { confirmMs: 60000, pause: 0 });
    const ch = channel(list);
    const botMe = { id: 'bot' }; const modMember = { id: 'mod' };
    // who is asked matters: the bot and the invoker can have different permissions in the target channel
    ch.permissionsFor = (who) => ({ has: () => (who === botMe ? botPerm : who === modMember ? userChanPerm : false) });
    const out = [];
    const i = (opts = {}, uid = 'mod') => ({
      guildId: 'g1', channel: ch, user: { id: uid }, member: modMember, guild: { members: { me: botMe } },
      memberPermissions: { has: (p) => perm && p === P.ManageMessages },
      options: {
        getInteger: () => opts.amount, getString: (n) => opts[n] ?? null, getUser: () => (opts.user ? { id: opts.user } : null),
        getChannel: () => opts.channel ?? null,
      },
      deferReply: async () => {}, editReply: async (p) => { out.push(p); return p; },
    });
    return { cmd, handlers, ch, out, i };
  }
  const button = (customId, uid = 'mod') => { const r = { updates: [], replies: [] }; return { customId, user: { id: uid }, guildId: 'g1', isButton: () => true,
    update: async (p) => { r.updates.push(p); }, reply: async (p) => { r.replies.push(p); }, editReply: async (p) => { r.updates.push(p); }, r }; };

  test('deletes matching messages and reports', async () => {
    const list = Array.from({ length: 40 }, (_, k) => msg(k + 1));
    const s = await setup(list);
    await s.cmd.execute(s.i({ amount: 10 }));
    expect(s.ch.deleted.length).toBe(10);
    expect(s.out.at(-1).content).toContain('Deleted **10**');
  });
  test('needs Manage Messages (user) and permissions (bot)', async () => {
    const a = await setup([msg(1)], { perm: false }); await a.cmd.execute(a.i({ amount: 1 }));
    expect(a.out[0].content).toContain('Manage Messages'); expect(a.ch.deleted.length).toBe(0);
    const b = await setup([msg(1)], { botPerm: false }); await b.cmd.execute(b.i({ amount: 1 }));
    expect(b.out[0].content).toContain('I need'); expect(b.ch.deleted.length).toBe(0);
  });
  test('the invoker needs View Channel / Read History / Manage Messages in the TARGET channel too (no probing of hidden channels)', async () => {
    const list = Array.from({ length: 5 }, (_, k) => msg(k + 1, { content: 'secret password' }));
    const s = await setup(list, { userChanPerm: false });
    await s.cmd.execute(s.i({ amount: 5, contains: 'password', channel: s.ch }));
    expect(s.out[0].content).toContain('You need **View Channel**');
    expect(s.ch.deleted.length).toBe(0);
    // the reply must not reveal whether anything matched
    expect(s.out[0].content).not.toContain('match');
    expect(s.out[0].content).not.toContain('Deleted');
    // Turkish text
    const tr = await setup(list, { userChanPerm: false, lang: 'tr' });
    await tr.cmd.execute(tr.i({ amount: 5 }));
    expect(tr.out[0].content).toContain('ihtiyacın var');
    // a moderator who has the permissions in the target channel is fine
    const ok = await setup(list, { userChanPerm: true });
    await ok.cmd.execute(ok.i({ amount: 5, channel: ok.ch }));
    expect(ok.ch.deleted.length).toBe(5);
  });
  test('bot owners keep working everywhere (existing bypass)', async () => {
    const prev = Bun.env.OWNER_IDS;
    Bun.env.OWNER_IDS = 'boss';
    try {
      const s = await setup([msg(1), msg(2)], { perm: false, userChanPerm: false });
      await s.cmd.execute(s.i({ amount: 2 }, 'boss'));
      expect(s.ch.deleted.length).toBe(2);
    } finally { if (prev === undefined) delete Bun.env.OWNER_IDS; else Bun.env.OWNER_IDS = prev; }
  });
  test('big cleanups ask first; only the author can confirm; cancel deletes nothing', async () => {
    const list = Array.from({ length: 300 }, (_, k) => msg(k + 1));
    const s = await setup(list);
    await s.cmd.execute(s.i({ amount: 250 }));
    const reply = s.out.at(-1);
    expect(reply.content).toContain('250');
    expect(s.ch.deleted.length).toBe(0);
    const ids = reply.components[0].components.map((c) => c.data.custom_id);
    const stranger = button(ids[0], 'x'); await s.handlers.interactionCreate(stranger);
    expect(stranger.r.replies[0].content).toContain('Only the person');
    expect(s.ch.deleted.length).toBe(0);
    const cancel = button(ids[1]); await s.handlers.interactionCreate(cancel);
    expect(s.ch.deleted.length).toBe(0);
    // re-run and confirm
    await s.cmd.execute(s.i({ amount: 250 }));
    const yes = button(s.out.at(-1).components[0].components[0].data.custom_id); await s.handlers.interactionCreate(yes);
    expect(s.ch.deleted.length).toBe(250);
    expect(yes.r.updates.at(-1).content).toContain('250');
    const again = button(s.out.at(-1).components[0].components[0].data.custom_id); await s.handlers.interactionCreate(again);
    expect(s.ch.deleted.length).toBe(250); // expired / already used
  });
  test('nothing to delete and Turkish text', async () => {
    const s = await setup([], { lang: 'tr' }); await s.cmd.execute(s.i({ amount: 5 }));
    expect(s.out[0].content).toContain('Silinecek');
    expect(t('tr', 'yes')).toBe('Sil');
    expect(describeFilters('en', { filter: 'bots', userId: '1', contains: 'x' })).toBe('bots only • user <@1> • contains "x"');
  });
});
