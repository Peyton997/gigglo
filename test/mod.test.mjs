import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { ChannelType, PermissionFlagsBits as P } from 'discord.js';
import { install, MENU_NAMES } from '../mod.mjs';
import { memoryStore } from '../mod-core.mjs';

const ALL = P.BanMembers | P.KickMembers | P.ModerateMembers | P.ManageChannels | P.ManageNicknames | P.ManageRoles | P.ManageGuild | P.ManageMessages;
const perms = (bits) => ({ has: (b) => (BigInt(bits) & BigInt(b)) === BigInt(b) });

function mkMember(id, position, { bits = 0n, name = id, muted = false } = {}) {
  const calls = [];
  return {
    id, calls, user: { id, username: name, bot: false },
    roles: { highest: { position }, cache: new Map() },
    permissions: perms(bits),
    communicationDisabledUntilTimestamp: muted ? Date.now() + 60000 : null,
    displayAvatarURL: () => 'https://cdn.test/a.png',
    kick: async (r) => { calls.push(['kick', r]); },
    timeout: async (ms, r) => { calls.push(['timeout', ms, r]); },
    setNickname: async (n) => { calls.push(['nick', n]); },
  };
}
function world({ botBits = ALL, banned = new Set() } = {}) {
  const client = new EventEmitter();
  client.user = { id: 'bot' };
  const bot = mkMember('bot', 10, { bits: botBits });
  const owner = mkMember('own', 99);
  const mod = mkMember('mod', 5, { bits: ALL, name: 'modder' });
  const low = mkMember('low', 1, { name: 'lowuser' });
  const high = mkMember('high', 7, { name: 'highuser' });
  const members = new Map([bot, owner, mod, low, high].map((m) => [m.id, m]));
  const dms = [];
  const users = new Map([...members.values()].map((m) => [m.id, { ...m.user, send: async (x) => { dms.push([m.id, x.content]); }, displayAvatarURL: () => 'https://cdn.test/u.png', createdTimestamp: 1e12 }]));
  users.set('ghost', { id: 'ghost', username: 'ghost', send: async () => { throw new Error('closed'); }, displayAvatarURL: () => 'https://cdn.test/u.png', createdTimestamp: 1e12 });
  client.users = { fetch: async (id) => { if (!users.has(id)) throw new Error('unknown'); return users.get(id); } };
  const bans = [], unbans = [], posted = [];
  const logch = { id: 'log', isTextBased: () => true, send: async (x) => { posted.push(x); } };
  const guild = {
    id: 'g1', name: 'Test **Guild**', ownerId: 'own',
    members: { me: bot, cache: members, fetch: async (id) => { if (!members.has(id)) throw Object.assign(new Error('Unknown Member'), { code: 10007 }); return members.get(id); },
      ban: async (id, o) => { bans.push([id, o]); banned.add(id); } },
    bans: { remove: async (id) => { if (!banned.has(id)) throw Object.assign(new Error('Unknown Ban'), { code: 10026 }); banned.delete(id); unbans.push(id); }, fetch: async ({ user }) => (banned.has(user) ? {} : null) },
    channels: { cache: new Map([['log', logch]]) },
    roles: { everyone: { id: 'g1' } },
  };
  client.guilds = { cache: new Map([['g1', guild]]) };
  const defs = new Map();
  const G = { client, def: (c) => defs.set(c.data.name, c), get: async () => 'en' };
  return { client, guild, G, defs, members, bans, unbans, posted, dms, banned };
}
async function setup(w = world(), extra = {}) {
  const store = memoryStore();
  const drawn = [];
  const api = await install(w.G, { store, noTimers: true, draw: async (d) => { drawn.push(d); return Buffer.from('png'); }, avatar: async () => null, ...extra });
  return { ...w, store, drawn, api };
}
function inter(w, cmd, opts = {}, { bits = ALL, user = 'mod', sub = null } = {}) {
  const out = { replies: [], edits: [], follow: [], deleted: 0 };
  const i = {
    commandName: cmd, guildId: 'g1', guild: w.guild, user: w.members.get(user).user, member: w.members.get(user),
    memberPermissions: perms(bits), inGuild: () => true, deferred: false, replied: false, out, channel: { id: 'c1', type: ChannelType.GuildText },
    options: {
      getUser: (k) => opts[k] ?? null, getString: (k) => opts[k] ?? null, getInteger: (k) => opts[k] ?? null, getBoolean: (k) => opts[k] ?? null,
      getChannel: (k) => opts[k] ?? null, getRole: (k) => opts[k] ?? null, getSubcommand: () => sub,
    },
    reply: async (x) => { i.replied = true; out.replies.push(x); }, deferReply: async () => { i.deferred = true; },
    editReply: async (x) => { i.replied = true; out.edits.push(x); }, deleteReply: async () => { i.deferred = false; out.deleted++; i.replied = false; },
    followUp: async (x) => { out.follow.push(x); },
  };
  return i;
}
const shown = (i) => [...i.out.replies, ...i.out.edits, ...i.out.follow];
const text = (x) => JSON.stringify(x.components?.map((c) => c.toJSON?.() ?? c) ?? x.content ?? '');

describe('registration', () => {
  test('commands build, stay within the budget and the menus are added next to Kalkan\'s', async () => {
    const w = await setup();
    expect([...w.defs.keys()].sort()).toEqual(['ban', 'kick', 'mod', 'mute', 'warn']);
    for (const c of w.defs.values()) { const j = c.data.toJSON(); expect(j.default_member_permissions).toBeTruthy(); expect(j.description.length).toBeLessThanOrEqual(100); }
    const mod = w.defs.get('mod').data.toJSON();
    expect(mod.options.map((o) => o.name)).toEqual(['user', 'unban', 'unmute', 'history', 'case', 'unwarn', 'slowmode', 'lock', 'unlock', 'nick', 'role', 'config']);
    const names = globalThis.__extraCmds.filter((j) => MENU_NAMES.includes(j.name));
    expect(names.map((j) => j.type).sort()).toEqual([2, 3]);
  });
});

describe('/ban /kick /mute /warn', () => {
  test('ban: DM first, ban with audit reason, case, mod-log, card, undo button', async () => {
    const w = await setup();
    await w.store.setCfg('g1', { log_channel: 'log' });
    const i = inter(w, 'ban', { user: await w.client.users.fetch('low'), reason: 'spam', delete_messages: '86400' });
    await w.defs.get('ban').execute(i);
    expect(w.bans).toHaveLength(1);
    expect(w.bans[0][0]).toBe('low');
    expect(w.bans[0][1].deleteMessageSeconds).toBe(86400);
    expect(w.bans[0][1].reason).toContain('spam');
    expect(w.dms[0][1]).toContain('banned');
    expect(w.dms[0][1]).toContain('Reason: spam');
    expect((await w.store.getCase('g1', 1)).action).toBe('ban');
    await new Promise((r) => setTimeout(r, 5));
    expect(w.posted).toHaveLength(1);
    expect(w.drawn[0]).toMatchObject({ action: 'ban', label: 'BANNED', chip: 'permanent', reason: 'spam' });
    const body = i.out.edits[0];
    expect(body.files[0].name).toBe('mod.png');
    expect(text(body)).toContain('mod:undo:1');
  });
  test('temporary ban makes a task that the sweeper ends, with an unban case', async () => {
    const w = await setup();
    await w.defs.get('ban').execute(inter(w, 'ban', { user: await w.client.users.fetch('low'), duration: '2h' }));
    expect(w.store.tasks).toHaveLength(1);
    expect((await w.store.getCase('g1', 1)).duration_s).toBe(7200);
    expect(await w.api.sweep(Date.now() + 1000)).toBe(0);
    expect(await w.api.sweep(Date.now() + 7300 * 1000)).toBe(1);
    expect(w.unbans).toEqual(['low']);
    expect((await w.store.getCase('g1', 2)).action).toBe('unban');
    expect(w.store.tasks).toHaveLength(0);
  });
  test('ban works on someone outside the server', async () => {
    const w = await setup();
    await w.defs.get('ban').execute(inter(w, 'ban', { user: await w.client.users.fetch('ghost') }));
    expect(w.bans[0][0]).toBe('ghost');
  });
  test('bad duration is refused before anything happens', async () => {
    const w = await setup();
    const i = inter(w, 'ban', { user: await w.client.users.fetch('low'), duration: 'soon' });
    await w.defs.get('ban').execute(i);
    expect(w.bans).toHaveLength(0);
    expect(i.out.replies[0].content).toContain('duration');
  });
  test('kick kicks and records', async () => {
    const w = await setup();
    await w.defs.get('kick').execute(inter(w, 'kick', { user: await w.client.users.fetch('low'), reason: 'rude' }));
    expect(w.members.get('low').calls[0][0]).toBe('kick');
    expect((await w.store.getCase('g1', 1)).action).toBe('kick');
  });
  test('mute: default 10 minutes, custom length, limit', async () => {
    const w = await setup();
    await w.defs.get('mute').execute(inter(w, 'mute', { user: await w.client.users.fetch('low') }));
    expect(w.members.get('low').calls[0][1]).toBe(600000);
    await w.defs.get('mute').execute(inter(w, 'mute', { user: await w.client.users.fetch('low'), duration: '1d' }));
    expect(w.members.get('low').calls[1][1]).toBe(86400000);
    const bad = inter(w, 'mute', { user: await w.client.users.fetch('low'), duration: '60d' });
    await w.defs.get('mute').execute(bad);
    expect(w.members.get('low').calls).toHaveLength(2);
    expect(bad.out.replies[0].content).toContain('28');
  });
  test('mute refuses administrators', async () => {
    const w = await setup();
    w.members.get('low').permissions = perms(P.Administrator);
    const i = inter(w, 'mute', { user: await w.client.users.fetch('low'), duration: '5m' });
    await w.defs.get('mute').execute(i);
    expect(w.members.get('low').calls).toHaveLength(0);
    expect(shown(i).map(text).join()).toContain('Administrators');
  });
  test('warn does not need the bot to outrank the target', async () => {
    const w = await setup();
    w.members.get('high').roles.highest.position = 7; // bot is 10, mod is 5 -> the moderator is below: refused
    const i = inter(w, 'warn', { user: await w.client.users.fetch('high') });
    await w.defs.get('warn').execute(i);
    expect(await w.store.getCase('g1', 1)).toBeNull();
    expect(shown(i).map(text).join()).toContain('not below yours');
  });
});

describe('safety checks', () => {
  test('self, bot, owner, higher role, bot below target', async () => {
    const w = await setup();
    const tryBan = async (id) => { const i = inter(w, 'ban', { user: await w.client.users.fetch(id) }); await w.defs.get('ban').execute(i); return shown(i).map(text).join(); };
    expect(await tryBan('mod')).toContain('yourself');
    expect(await tryBan('bot')).toContain('not me');
    expect(await tryBan('own')).toContain('owner');
    expect(await tryBan('high')).toContain('not below yours');
    w.members.get('bot').roles.highest.position = 3;
    w.members.get('mod').roles.highest.position = 5;
    await tryBan('low'); // bot 3 is still above low 1
    expect(w.bans.map((b) => b[0])).toEqual(['low']);
    w.members.get('bot').roles.highest.position = 1;
    expect(await tryBan('low')).toContain('not below mine');
    expect(w.bans).toHaveLength(1);
  });
  test('no permission, and the bot missing a permission', async () => {
    const w = await setup();
    const i = inter(w, 'ban', { user: await w.client.users.fetch('low') }, { bits: P.KickMembers });
    await w.defs.get('ban').execute(i);
    expect(w.bans).toHaveLength(0);
    expect(i.out.replies[0].content).toContain('Ban Members');
    const w2 = await setup(world({ botBits: P.KickMembers }));
    const j = inter(w2, 'ban', { user: await w2.client.users.fetch('low') });
    await w2.defs.get('ban').execute(j);
    expect(w2.bans).toHaveLength(0);
    expect(shown(j).map(text).join()).toContain('missing a permission');
  });
  test('Discord refusing (50013) turns into a friendly message and no case', async () => {
    const w = await setup();
    w.guild.members.ban = async () => { throw Object.assign(new Error('Missing Permissions'), { code: 50013 }); };
    const i = inter(w, 'ban', { user: await w.client.users.fetch('low') });
    await w.defs.get('ban').execute(i);
    expect(await w.store.getCase('g1', 1)).toBeNull();
    expect(shown(i).map(text).join()).toContain('missing a permission');
  });
  test('errors after a public defer are shown privately', async () => {
    const w = await setup();
    const i = inter(w, 'kick', { user: await w.client.users.fetch('own') });
    await w.defs.get('kick').execute(i);
    expect(i.out.deleted).toBe(1);
    expect(i.out.follow[0].flags & 64).toBe(64);
  });
});

describe('warnings and automatic punishment', () => {
  test('3rd warning mutes for the configured time, 5th can ban', async () => {
    const w = await setup();
    await w.store.setCfg('g1', { warn_mute_at: 3, warn_mute_min: 30, warn_ban_at: 5 });
    const user = await w.client.users.fetch('low');
    let last;
    for (let k = 0; k < 5; k++) { last = inter(w, 'warn', { user, reason: `r${k}` }); await w.defs.get('warn').execute(last); }
    expect(w.members.get('low').calls.filter((c) => c[0] === 'timeout')).toHaveLength(1);
    expect(w.members.get('low').calls[0][1]).toBe(30 * 60000);
    expect(w.bans[0][0]).toBe('low');
    const actions = (await w.store.listCases('g1', { limit: 20 })).map((c) => c.action).reverse();
    expect(actions).toEqual(['warn', 'warn', 'warn', 'mute', 'warn', 'warn', 'ban']);
    expect(shown(last).map(text).join()).toContain('banned');
  });
  test('removing a warning lowers the count', async () => {
    const w = await setup();
    const user = await w.client.users.fetch('low');
    for (let k = 0; k < 2; k++) await w.defs.get('warn').execute(inter(w, 'warn', { user }));
    const i = inter(w, 'mod', { case: 1 }, { sub: 'unwarn' });
    await w.defs.get('mod').execute(i);
    expect(await w.store.countWarns('g1', 'low')).toBe(1);
    const again = inter(w, 'mod', { case: 1 }, { sub: 'unwarn' });
    await w.defs.get('mod').execute(again);
    expect(again.out.replies[0].content).toContain('Nothing');
    await w.defs.get('mod').execute(inter(w, 'mod', { user }, { sub: 'unwarn' }));
    expect(await w.store.countWarns('g1', 'low')).toBe(0);
  });
});

describe('/mod', () => {
  test('unban / not banned', async () => {
    const w = await setup();
    const user = await w.client.users.fetch('ghost');
    const none = inter(w, 'mod', { user }, { sub: 'unban' });
    await w.defs.get('mod').execute(none);
    expect(shown(none).map(text).join()).toContain('not banned');
    w.banned.add('ghost');
    await w.defs.get('mod').execute(inter(w, 'mod', { user, reason: 'appeal' }, { sub: 'unban' }));
    expect(w.unbans).toEqual(['ghost']);
    expect((await w.store.getCase('g1', 1)).action).toBe('unban');
  });
  test('unmute only when muted', async () => {
    const w = await setup();
    const user = await w.client.users.fetch('low');
    const no = inter(w, 'mod', { user }, { sub: 'unmute' });
    await w.defs.get('mod').execute(no);
    expect(w.members.get('low').calls).toHaveLength(0);
    w.members.get('low').communicationDisabledUntilTimestamp = Date.now() + 60000;
    await w.defs.get('mod').execute(inter(w, 'mod', { user }, { sub: 'unmute' }));
    expect(w.members.get('low').calls[0]).toEqual(['timeout', null, expect.any(String)]);
  });
  test('history, case lookup and panel', async () => {
    const w = await setup();
    const user = await w.client.users.fetch('low');
    await w.defs.get('warn').execute(inter(w, 'warn', { user, reason: 'first' }));
    const h = inter(w, 'mod', { user }, { sub: 'history' });
    await w.defs.get('mod').execute(h);
    expect(text(h.out.replies[0])).toContain('first');
    const c = inter(w, 'mod', { number: 1 }, { sub: 'case' });
    await w.defs.get('mod').execute(c);
    expect(text(c.out.replies[0])).toContain('Case #1');
    const miss = inter(w, 'mod', { number: 9 }, { sub: 'case' });
    await w.defs.get('mod').execute(miss);
    expect(miss.out.replies[0].content).toContain('No such case');
    const p = inter(w, 'mod', { user }, { sub: 'user' });
    await w.defs.get('mod').execute(p);
    const panel = text(p.out.edits[0]);
    expect(panel).toContain('mod:p:ban:low');
    expect(panel).toContain('mod:p:kick:low');
    expect(panel).toContain('mod:ms:low');
  });
  test('panel buttons follow the moderator\'s permissions', async () => {
    const w = await setup();
    const p = inter(w, 'mod', { user: await w.client.users.fetch('low') }, { sub: 'user', bits: P.ModerateMembers });
    await w.defs.get('mod').execute(p);
    const panel = text(p.out.edits[0]);
    expect(panel).toContain('mod:p:warn:low');
    expect(panel).not.toContain('mod:p:ban:low');
    expect(panel).not.toContain('mod:p:kick:low');
  });
  test('config saves and shows', async () => {
    const w = await setup();
    const denied = inter(w, 'mod', { mute_at: 2 }, { sub: 'config', bits: P.ModerateMembers });
    await w.defs.get('mod').execute(denied);
    expect((await w.store.cfg('g1')).warn_mute_at).toBe(3);
    const ok = inter(w, 'mod', { log_channel: { id: 'log' }, mute_at: 2, ban_at: 6, dm_users: false }, { sub: 'config' });
    await w.defs.get('mod').execute(ok);
    expect(await w.store.cfg('g1')).toMatchObject({ log_channel: 'log', warn_mute_at: 2, warn_ban_at: 6, dm_users: false });
  });
  test('slowmode, lock, unlock', async () => {
    const w = await setup();
    const calls = [];
    const ch = { id: 'c9', type: ChannelType.GuildText, setRateLimitPerUser: async (s) => calls.push(['slow', s]), permissionOverwrites: { edit: async (r, o) => calls.push(['perm', r.id, o]) } };
    await w.defs.get('mod').execute(inter(w, 'mod', { seconds: 30, channel: ch }, { sub: 'slowmode' }));
    await w.defs.get('mod').execute(inter(w, 'mod', { channel: ch }, { sub: 'lock' }));
    await w.defs.get('mod').execute(inter(w, 'mod', { channel: ch }, { sub: 'unlock' }));
    expect(calls).toEqual([['slow', 30], ['perm', 'g1', { SendMessages: false, SendMessagesInThreads: false }], ['perm', 'g1', { SendMessages: null, SendMessagesInThreads: null }]]);
  });
  test('nick and role (toggle) respect the hierarchy', async () => {
    const w = await setup();
    const user = await w.client.users.fetch('low');
    await w.defs.get('mod').execute(inter(w, 'mod', { user, nickname: 'Newbie' }, { sub: 'nick' }));
    expect(w.members.get('low').calls[0]).toEqual(['nick', 'Newbie']);
    const added = [], removed = [];
    w.members.get('low').roles.add = async (id) => { added.push(id); w.members.get('low').roles.cache.set(id, {}); };
    w.members.get('low').roles.remove = async (id) => { removed.push(id); w.members.get('low').roles.cache.delete(id); };
    const role = { id: 'r1', position: 3, managed: false };
    await w.defs.get('mod').execute(inter(w, 'mod', { user, role }, { sub: 'role' }));
    await w.defs.get('mod').execute(inter(w, 'mod', { user, role }, { sub: 'role' }));
    expect([added, removed]).toEqual([['r1'], ['r1']]);
    const tooHigh = inter(w, 'mod', { user, role: { id: 'r2', position: 6, managed: false } }, { sub: 'role' });
    await w.defs.get('mod').execute(tooHigh);
    expect(added).toEqual(['r1']);
    expect(shown(tooHigh).map(text).join()).toContain('highest role');
  });
});

describe('buttons, modals, menus', () => {
  const btn = (w, id, extra = {}, o = {}) => ({ ...inter(w, null, {}, o), customId: id, isButton: () => true, isStringSelectMenu: () => false, isModalSubmit: () => false, isAutocomplete: () => false, isUserContextMenuCommand: () => false, isMessageContextMenuCommand: () => false, showModal: async function (m) { this.out.modal = m; }, ...extra });
  test('undo ban from the result card', async () => {
    const w = await setup();
    await w.defs.get('ban').execute(inter(w, 'ban', { user: await w.client.users.fetch('low') }));
    const b = btn(w, 'mod:undo:1');
    await w.api.onInteraction(b);
    expect(w.unbans).toEqual(['low']);
    expect(b.out.edits[0].content).toContain('Done');
    const denied = btn(w, 'mod:undo:1', {}, { bits: P.KickMembers });
    await w.api.onInteraction(denied);
    expect(denied.out.replies[0].content).toContain('Ban Members');
  });
  test('panel Ban button opens a modal; submit bans for the typed time', async () => {
    const w = await setup();
    const b = btn(w, 'mod:p:ban:low');
    await w.api.onInteraction(b);
    expect(b.out.modal.toJSON().custom_id).toBe('mod:m:ban:low');
    const fields = { reason: 'bye', duration: '3d' };
    const m = btn(w, 'mod:m:ban:low', { isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: (k) => fields[k] } });
    await w.api.onInteraction(m);
    expect(w.bans[0][0]).toBe('low');
    expect((await w.store.getCase('g1', 1)).duration_s).toBe(259200);
  });
  test('mute select', async () => {
    const w = await setup();
    const s = btn(w, 'mod:ms:low', { isButton: () => false, isStringSelectMenu: () => true, values: ['3600'] });
    await w.api.onInteraction(s);
    expect(w.members.get('low').calls[0][1]).toBe(3600000);
  });
  test('Moderate menu opens the panel; Delete & warn removes the message only after the checks', async () => {
    const w = await setup();
    const u = btn(w, null, { commandName: 'Moderate', isUserContextMenuCommand: () => true, isButton: () => false, targetUser: await w.client.users.fetch('low') });
    await w.api.onInteraction(u);
    expect(text(u.out.edits[0])).toContain('mod:p:ban:low');
    const deleted = [];
    const mkMsg = (author) => ({ id: 'm1', channelId: 'c1', author, delete: async () => { deleted.push('m1'); } });
    const ch = { messages: { fetch: async () => mkMsg(w.client.users.fetch('low') && { id: 'low', username: 'lowuser', send: async () => {}, displayAvatarURL: () => 'https://cdn.test/u.png' }) } };
    w.guild.channels.cache.set('c1', ch);
    const fields = { reason: 'ads' };
    const sub = (id) => btn(w, id, { isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: (k) => fields[k] } });
    await w.api.onInteraction(sub('mod:dw:c1:m1'));
    expect(deleted).toEqual(['m1']);
    expect((await w.store.getCase('g1', 1)).action).toBe('warn');
    // a target above the moderator: nothing is deleted
    ch.messages.fetch = async () => mkMsg({ id: 'high', username: 'highuser', send: async () => {}, displayAvatarURL: () => 'https://cdn.test/u.png' });
    await w.api.onInteraction(sub('mod:dw:c1:m1'));
    expect(deleted).toEqual(['m1']);
  });
  test('autocomplete offers durations and echoes a typed one', async () => {
    const w = await setup();
    let got;
    const a = { commandName: 'mute', guildId: 'g1', isAutocomplete: () => true, options: { getFocused: () => '3h' }, respond: async (x) => { got = x; } };
    await w.api.onInteraction(a);
    expect(got[0].value).toBe('3h');
    a.options.getFocused = () => '';
    await w.api.onInteraction(a);
    expect(got.map((x) => x.value)).toContain('1d');
  });
});

describe('mod card', () => {
  test('draws a real PNG for every action, with and without an avatar', async () => {
    const { drawModCard } = await import('../mod-card.mjs');
    for (const action of ['warn', 'mute', 'kick', 'ban', 'unban', 'unmute', 'unwarn']) {
      const png = await drawModCard({ action, color: '#FF5C5C', label: 'BANNED', userName: 'Çok Uzun Bir Kullanıcı Adı Burada Var', chip: '1w', caseLabel: 'CASE #12', reasonLabel: 'REASON', reason: 'x'.repeat(200), byLabel: 'BY', byName: 'moderator' });
      expect(png.subarray(0, 4).toString('hex')).toBe('89504e47');
    }
  });
});
