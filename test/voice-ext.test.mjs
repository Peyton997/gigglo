import { describe, expect, test } from 'bun:test';
import { EmbedBuilder, PermissionFlagsBits as P } from 'discord.js';
import { install as installPremium, memoryStore as premiumStore } from '../premium.mjs';
import { install, memoryStore, dayKey, weekKey, monthKey, prevMonthKey, nextMonthKey } from '../voice.mjs';
import { PRESETS, DUEL } from '../voice-clans.mjs';
import { roomLevel, decorFor, roomName, ROOM_LEVELS } from '../voice-rooms.mjs';
import { QUESTIONS, SPY_WORDS, gt, GAME_TEXT } from '../voice-games.mjs';
import { monthLabel, daysInMonth, WRAPPED_TEXT, CARD_TEXT } from '../voice-wrapped.mjs';
import { CLAN_TEXT } from '../voice-clans.mjs';
import { ROOM_TEXT } from '../voice-rooms.mjs';

const T0 = Date.parse('2026-12-07T12:00:00Z'); // a Monday
const MIN = 60_000;
const PREV_WEEK = '2026-11-30';

async function world({ premiumOn = false, premiumGuild = false, owner = 'owner' } = {}) {
  Bun.env.OWNER_IDS = owner;
  const handlers = {};
  const settings = { premium_enabled: premiumOn, language: 'en', voice_enabled: true };
  const paid = []; const cmds = {};
  const wallets = new Map();
  const bal = (u) => wallets.get(u) ?? 1000;
  const voiceStates = new Map();
  const sent = [];
  const guild = { id: 'g1', afkChannelId: null, maximumBitrate: 96000, voiceStates: { cache: voiceStates }, channels: { cache: new Map() }, roles: { cache: new Map(), everyone: { id: 'g1' } }, members: { cache: new Map(), me: { permissions: { has: () => true }, roles: { highest: { position: 10 } } }, fetch: async (id) => guild.members.cache.get(id) || null } };
  const mkChannel = (id, name, extra = {}) => {
    const ch = { id, name, userLimit: 0, parentId: null, members: new Map(), msgs: [], overwrites: [], isTextBased: () => true, deleted: false,
      send: async (p) => { const m = { id: `${id}-m${ch.msgs.length + 1}`, edit: async (e) => { m.edited = e; } }; ch.msgs.push({ p, m }); sent.push({ ch: id, p }); return m; },
      messages: { fetch: async (mid) => ch.msgs.find((x) => x.m.id === mid)?.m || null },
      permissionOverwrites: { edit: async (t, perms) => { ch.overwrites.push([typeof t === 'string' ? t : t.id, perms]); } },
      setName: async (n) => { ch.name = n; }, setUserLimit: async (n) => { ch.userLimit = n; }, setBitrate: async (n) => { ch.bitrate = n; },
      delete: async () => { ch.deleted = true; guild.channels.cache.delete(id); }, ...extra };
    guild.channels.cache.set(id, ch); return ch;
  };
  mkChannel('tc', 'general'); mkChannel('v1', 'Lounge'); mkChannel('v2', 'Gaming'); mkChannel('creator', 'Create room');
  let nextCh = 100;
  guild.channels.create = async (o) => { const ch = mkChannel(`room${nextCh++}`, o.name, { userLimit: o.userLimit || 0, parentId: o.parent || null }); ch.createdWith = o; return ch; };
  const emit = async (o, n) => { await handlers.voiceStateUpdate?.(o, n); };
  const member = (uid, o = {}) => {
    const m = { id: uid, displayName: uid, user: { id: uid, bot: !!o.bot, username: uid, displayAvatarURL: () => null }, displayAvatarURL: () => null, permissions: { has: () => !!o.admin }, roles: { cache: new Map(), add: async () => {}, remove: async () => {} },
      voice: {
        setChannel: async (c) => { await move(uid, typeof c === 'string' ? c : c.id); },
        disconnect: async () => { await move(uid, null); },
      } };
    guild.members.cache.set(uid, m); return m;
  };
  const move = async (uid, channelId, o = {}) => {
    const m = guild.members.cache.get(uid) || member(uid, o);
    const prev = voiceStates.get(uid);
    const oldS = { guild, id: uid, member: m, channelId: prev?.channelId || null };
    if (prev?.channelId) guild.channels.cache.get(prev.channelId)?.members.delete(uid);
    if (channelId) {
      voiceStates.set(uid, { id: uid, channelId, selfDeaf: !!o.deaf, selfMute: false, serverDeaf: false, serverMute: false, member: m });
      guild.channels.cache.get(channelId)?.members.set(uid, m);
    } else voiceStates.delete(uid);
    await emit(oldS, { guild, id: uid, member: m, channelId: channelId || null });
  };
  const client = { on: (ev, fn) => { const p = handlers[ev]; handlers[ev] = p ? async (...a) => { await p(...a); await fn(...a); } : fn; }, guilds: { cache: new Map([['g1', guild]]) }, users: { cache: new Map(), fetch: async (id) => ({ username: id }) } };
  const G = {
    client, CATEGORIES: {}, SETTINGS: [], byKey: {}, tup: (en, tr) => ({ en, tr }), def: (c) => { cmds[c.data.name] = c; }, embed: async () => new EmbedBuilder(),
    get: async (_g, k) => settings[k], pay: async (g, u, n) => { paid.push([u, n]); wallets.set(u, bal(u) + n); return { balance: bal(u) }; },
    take: async (g, u, n) => { if (bal(u) < n) return false; wallets.set(u, bal(u) - n); return true; }, wallet: async (g, u) => ({ balance: bal(u) }), money: async (g, n) => `${n}🪙`,
  };
  const pstore = premiumStore();
  await installPremium(G, { store: pstore, owners: () => [owner] });
  if (premiumGuild) await pstore.set('g1', 'premium', null, '');
  let now = T0;
  const store = memoryStore();
  const api = await install(G, { store, now: () => now, autoStart: false, rng: () => 0 });
  api.gameTiming.cooldown = 0;
  const tick = async (n = 1) => { for (let k = 0; k < n; k++) { now += MIN; await api.tick(now); } };
  const click = (customId, uid, extra = {}) => {
    const o = { customId, guildId: 'g1', channelId: extra.channelId || 'tc', guild, user: { id: uid }, member: guild.members.cache.get(uid), memberPermissions: { has: (p) => (extra.perms || []).includes(p) }, replied: false, deferred: false, replies: [], edits: [], follow: [], modal: null,
      isButton: () => true, isModalSubmit: () => false,
      deferUpdate: async () => { o.deferred = true; }, deferReply: async () => { o.deferred = true; }, editReply: async (p) => { o.edits.push(p); return { id: 'x' }; }, followUp: async (p) => { o.follow.push(p); }, reply: async (p) => { o.replies.push(p); }, showModal: async (m) => { o.modal = m; }, ...extra };
    return o;
  };
  const slash = (sub, opts = {}, uid = 'a', extra = {}) => {
    const o = { guildId: 'g1', channelId: 'tc', guild, user: { id: uid, username: uid, displayName: uid, displayAvatarURL: () => null }, memberPermissions: { has: (p) => (extra.perms || []).includes(p) }, edits: [], replies: [],
      options: { getSubcommand: () => sub, getUser: (n) => opts[n] || null, getString: (n) => opts[n] ?? null, getInteger: (n) => opts[n] ?? null, getMember: () => null },
      deferReply: async () => {}, editReply: async (p) => { o.edits.push(p); return { id: `cmd-${o.edits.length}`, edit: async (e) => { o.edits.push(e); } }; }, reply: async (p) => { o.replies.push(p); } };
    return o;
  };
  return { api, G, store, guild, handlers, cmds, tick, click, slash, move, member, paid, sent, wallets, bal, settings, mkChannel, voiceStates, advance: (ms) => { now += ms; }, get now() { return now; } };
}
const until = async (fn, ms = 2000) => { const t = Date.now(); while (!(await fn())) { if (Date.now() - t > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 3)); } };

describe('helpers', () => {
  test('month keys and labels', () => {
    expect(nextMonthKey('2026-12-01')).toBe('2027-01-01'); expect(prevMonthKey('2026-01-01')).toBe('2025-12-01');
    expect(monthLabel('2026-12-01', 'en')).toBe('DECEMBER 2026'); expect(monthLabel('2026-03-01', 'tr')).toBe('MART 2026');
    expect(daysInMonth('2026-02-01')).toBe(28); expect(daysInMonth('2028-02-01')).toBe(29); expect(daysInMonth('2026-12-01')).toBe(31);
  });
  test('room levels and decorations', () => {
    expect(roomLevel(0)).toBe(1); expect(roomLevel(60)).toBe(2); expect(roomLevel(299)).toBe(2); expect(roomLevel(1000)).toBe(4); expect(ROOM_LEVELS.length).toBe(4);
    expect(decorFor(1, false)).toEqual(['🎧', '🎮']); expect(decorFor(2, true)).toContain('🌟'); expect(decorFor(1, true)).not.toContain('🌟');
    expect(roomName('Chill', '🔥')).toBe('🔥 Chill'); expect(roomName('x'.repeat(200), null).length).toBe(100);
  });
  test('banks are sane and every language table has the same keys', () => {
    for (const q of QUESTIONS) { expect(q.opts.length).toBe(4); expect(q.a).toBeGreaterThanOrEqual(0); expect(q.a).toBeLessThan(4); expect(q.en.length).toBeGreaterThan(5); expect(q.tr.length).toBeGreaterThan(5); }
    expect(SPY_WORDS.length).toBeGreaterThanOrEqual(30);
    for (const [a, b] of [[GAME_TEXT, 0], [WRAPPED_TEXT, 0], [CARD_TEXT, 0], [CLAN_TEXT, 0], [ROOM_TEXT, 0]]) { void b; expect(Object.keys(a.tr).sort()).toEqual(Object.keys(a.en).sort()); }
    expect(gt('tr', 'over')).not.toBe(gt('en', 'over'));
  });
});

describe('clan war', () => {
  test('automatic teams are balanced and persistent', async () => {
    const w = await world({ premiumOn: true });
    await w.api.update('g1', (c) => { c.war.enabled = true; c.war.week = weekKey(T0); c.quests.enabled = false; });
    for (const u of ['a', 'b', 'c', 'd']) await w.move(u, 'v1');
    await w.tick(); await w.tick();
    const teams = await Promise.all(['a', 'b', 'c', 'd'].map((u) => w.api.clanStore.getTeam('g1', u)));
    expect(teams.every(Boolean)).toBe(true);
    const counts = {}; teams.forEach((t) => { counts[t] = (counts[t] || 0) + 1; });
    expect(Object.values(counts)).toEqual([2, 2]);
    expect(PRESETS.map((p) => p.id)).toContain(teams[0]);
  });
  test('/voice war shows standings; disabled shows a hint', async () => {
    const w = await world();
    const off = w.slash('war'); await w.cmds.voice.execute(off); expect(off.edits[0].content).toContain('not running');
    await w.api.update('g1', (c) => { c.war.enabled = true; c.war.week = weekKey(T0); c.quests.enabled = false; });
    await w.move('a', 'v1'); await w.move('b', 'v1'); await w.tick(); await w.tick();
    const on = w.slash('war'); await w.cmds.voice.execute(on);
    const e = on.edits[0].embeds[0].data;
    expect(e.title).toContain('Clan War'); expect(e.fields.length).toBeGreaterThanOrEqual(2); expect(JSON.stringify(e)).toContain('Your team');
  });
  test('weekly settlement pays the winning team once and announces', async () => {
    const w = await world();
    await w.api.update('g1', (c) => { c.war.enabled = true; c.war.week = PREV_WEEK; c.war.coins = 300; c.announceChannel = 'tc'; c.quests.enabled = false; });
    const row = (sec) => ({ day: '2026-12-02', week: PREV_WEEK, sec, xp: sec, peers: [], chans: ['v1'] });
    await w.store.addUsage('g1', 'a', row(1200)); await w.store.addUsage('g1', 'b', row(600)); await w.store.addUsage('g1', 'c', row(300));
    await w.api.clanStore.setTeam('g1', 'a', 'red'); await w.api.clanStore.setTeam('g1', 'c', 'red'); await w.api.clanStore.setTeam('g1', 'b', 'blue');
    await w.tick();
    expect(w.paid.filter(([, n]) => n === 300).map(([u]) => u)).toEqual(['a']); // c has less than 10 minutes, blue lost
    expect(w.sent.some((m) => m.p.embeds?.[0]?.data?.title?.includes('Clan War results'))).toBe(true);
    expect((await w.api.cfg('g1')).war.week).toBe(weekKey(T0));
    const before = w.paid.length; await w.tick();
    expect(w.paid.length).toBe(before);
  });
  test('a tie pays nobody', async () => {
    const w = await world();
    await w.api.update('g1', (c) => { c.war.enabled = true; c.war.week = PREV_WEEK; c.announceChannel = 'tc'; c.quests.enabled = false; });
    const row = { day: '2026-12-02', week: PREV_WEEK, sec: 900, xp: 900, peers: [], chans: [] };
    await w.store.addUsage('g1', 'a', row); await w.store.addUsage('g1', 'b', row);
    await w.api.clanStore.setTeam('g1', 'a', 'red'); await w.api.clanStore.setTeam('g1', 'b', 'blue');
    await w.tick();
    expect(w.paid.length).toBe(0);
    expect(JSON.stringify(w.sent.at(-1).p.embeds[0].data)).toContain('tie');
  });
  test('role teams come from member roles; champion role moves to the winners', async () => {
    const w = await world();
    const roleA = { id: 'ra' }; const roleB = { id: 'rb' };
    const champ = { id: 'champ', members: new Map() };
    w.guild.roles.cache.set('champ', champ);
    for (const [u, r] of [['a', 'ra'], ['b', 'rb']]) { const m = w.member(u); m.roles.cache.set(r, {}); m.roles.cache.has = (id) => id === r; }
    const added = []; w.guild.members.cache.get('a').roles.add = async (id) => added.push(id);
    void roleA; void roleB;
    await w.api.update('g1', (c) => { c.war.enabled = true; c.war.mode = 'roles'; c.war.teams = [{ roleId: 'ra' }, { roleId: 'rb' }]; c.war.week = PREV_WEEK; c.war.championRoleId = 'champ'; c.announceChannel = 'tc'; c.quests.enabled = false; });
    const row = (sec) => ({ day: '2026-12-02', week: PREV_WEEK, sec, xp: sec, peers: [], chans: [] });
    await w.store.addUsage('g1', 'a', row(1500)); await w.store.addUsage('g1', 'b', row(700));
    await w.tick();
    expect(w.paid.some(([u, n]) => u === 'a' && n === 300)).toBe(true);
    expect(added).toContain('champ');
  });
  test('team limit: free servers 2, premium 4 (when the premium switch is on)', async () => {
    const free = await world({ premiumOn: true });
    const mk = (id) => ({ id, managed: false, comparePositionTo: () => -1 });
    await free.api.update('g1', (c) => { c.war.mode = 'roles'; });
    for (const id of ['r1', 'r2', 'r3']) { const i = free.click('vs:xx:war:addteam', 'owner', { roles: { first: () => mk(id) }, values: [id] }); await free.handlers.interactionCreate(i); if (id === 'r3') expect(i.follow[0].content).toContain('up to **2**'); }
    expect((await free.api.cfg('g1')).war.teams.length).toBe(2);
    const prem = await world({ premiumOn: true, premiumGuild: true });
    await prem.api.update('g1', (c) => { c.war.mode = 'roles'; });
    for (const id of ['r1', 'r2', 'r3']) await prem.handlers.interactionCreate(prem.click('vs:xx:war:addteam', 'owner', { roles: { first: () => mk(id) }, values: [id] }));
    expect((await prem.api.cfg('g1')).war.teams.length).toBe(3);
  });
});

describe('card designs', () => {
  const labels = { title: 'T', level: 'LEVEL', hero: 'h', daily: 'd', days: 'days', streak: 's', rank: 'r', xp: 'x', friends: 'f', nofriends: 'n', channel: 'c', lv: 'LV', total: 't', today: 'y' };
  const wrapped = { monthLabel: 'MARCH 2026', name: 'Ada', avatar: null, level: 3, xp: 900, totalSec: 7500, activeDays: 2, bestStreak: 2, rank: 1, daysInMonth: 31, days: [{ d: 3, sec: 3600 }, { d: 9, sec: 600 }], friends: [], channel: null, labels, lang: 'en' };
  const profile = { name: 'Ada', avatar: null, level: 3, xp: 900, xpInto: 50, xpNeed: 200, totalSec: 7500, todaySec: 60, streak: 2, bestStreak: 2, rank: 1, labels, lang: 'en' };
  const isPng = (b) => Buffer.from(b).subarray(1, 4).toString() === 'PNG';
  test('every design and theme renders both cards; unknown ids fall back to the default', async () => {
    const { drawWrapped, drawProfile, DESIGNS, THEME_ORDER, DEFAULT_DESIGN } = await import('../voice-card.mjs');
    expect(DEFAULT_DESIGN).toBe('noir');
    for (const d of Object.keys(DESIGNS)) for (const t of THEME_ORDER) { expect(isPng(await drawWrapped(wrapped, t, d))).toBe(true); expect(isPng(await drawProfile(profile, t, d))).toBe(true); }
    expect(isPng(await drawWrapped(wrapped, 'nope', 'nope'))).toBe(true);
  });
  test('empty and extreme data do not break the poster', async () => {
    const { drawWrapped } = await import('../voice-card.mjs');
    const big = { ...wrapped, name: 'X'.repeat(80), totalSec: 744 * 3600 + 59 * 60, days: Array.from({ length: 31 }, (_, k) => ({ d: k + 1, sec: 72000 })), friends: [{ name: 'a'.repeat(40), avatar: null, sec: 1 }, { name: 'b', avatar: null, sec: 1 }, { name: 'c', avatar: null, sec: 1 }], channel: { name: 'z'.repeat(60), sec: 99999 }, lang: 'tr' };
    for (const d of ['noir', 'poster', 'paper', 'blocks', 'sakura']) expect(isPng(await drawWrapped(big, 'lime', d))).toBe(true);
  });
});

describe('forget', () => {
  test('/voice forget also wipes the team and finished duels', async () => {
    const w = await world();
    await w.api.clanStore.setTeam('g1', 'a', 'red');
    await w.api.clanStore.createDuel({ id: 'd1', guild_id: 'g1', channel_id: 'tc', message_id: 'm', a: 'a', b: 'b', bet: 100, minutes: 15, status: 'done', created_at: 1 });
    await w.api.clanStore.createDuel({ id: 'd2', guild_id: 'g1', channel_id: 'tc', message_id: 'm', a: 'a', b: 'b', bet: 100, minutes: 15, status: 'active', created_at: 1 });
    const i = w.slash('forget'); await w.cmds.voice.execute(i);
    expect(await w.api.clanStore.getTeam('g1', 'a')).toBeNull();
    expect(await w.api.clanStore.getDuel('d1')).toBeNull(); expect(await w.api.clanStore.getDuel('d2')).not.toBeNull();
  });
});

describe('duels', () => {
  const start = async (w, opts = {}, uid = 'a') => { const i = w.slash('duel', { user: { id: 'b', bot: false }, bet: 100, minutes: 15, ...opts }, uid); await w.cmds.voice.execute(i); return i; };
  const idOf = async (w) => (await w.api.clanStore.activeOf('g1', 'a')).id;
  test('validation', async () => {
    const w = await world();
    expect((await start(w, { user: { id: 'a' } })).edits[0].content).toContain('yourself');
    expect((await start(w, { user: { id: 'z', bot: true } })).edits[0].content).toContain('bot');
    expect((await start(w, { bet: 5 })).edits[0].content).toContain(String(DUEL.minBet));
    w.wallets.set('a', 50); expect((await start(w)).edits[0].content).toContain('enough coins');
  });
  test('accept takes both stakes, the winner gets the pot minus 5%, one duel per person', async () => {
    const w = await world();
    await w.api.update('g1', (c) => { c.quests.enabled = false; });
    const i = await start(w); expect(i.edits[0].components[0].components.length).toBe(2);
    const id = await idOf(w);
    expect((await start(w)).edits[0].content).toContain('already have a duel');
    const wrong = w.click(`vdu:${id}:acc`, 'a'); await w.handlers.interactionCreate(wrong); expect(wrong.replies[0].content).toContain('Only the challenged');
    const acc = w.click(`vdu:${id}:acc`, 'b'); await w.handlers.interactionCreate(acc);
    expect(w.bal('a')).toBe(900); expect(w.bal('b')).toBe(900);
    expect((await w.api.clanStore.getDuel(id)).status).toBe('active');
    await w.move('a', 'v1'); await w.move('c', 'v1'); await w.tick(); await w.tick(); await w.tick(); // a earns time, b none
    w.advance(16 * MIN); await w.tick();
    expect((await w.api.clanStore.getDuel(id)).status).toBe('done');
    expect(w.bal('a')).toBe(900 + 190); expect(w.bal('b')).toBe(900);
    expect(w.sent.some((m) => JSON.stringify(m.p.embeds?.[0]?.data || {}).includes('wins'))).toBe(true);
  });
  test('a draw refunds both', async () => {
    const w = await world();
    await start(w); const id = await idOf(w);
    await w.handlers.interactionCreate(w.click(`vdu:${id}:acc`, 'b'));
    w.advance(16 * MIN); await w.tick();
    expect(w.bal('a')).toBe(1000); expect(w.bal('b')).toBe(1000);
  });
  test('decline and expiry free the players; broke opponent cancels', async () => {
    const w = await world();
    await start(w); let id = await idOf(w);
    await w.handlers.interactionCreate(w.click(`vdu:${id}:dec`, 'b'));
    expect((await w.api.clanStore.getDuel(id)).status).toBe('declined');
    await start(w); id = await idOf(w); w.advance(3 * MIN); await w.tick();
    expect((await w.api.clanStore.getDuel(id)).status).toBe('expired');
    w.wallets.set('b', 20); await start(w); id = await idOf(w);
    await w.handlers.interactionCreate(w.click(`vdu:${id}:acc`, 'b'));
    expect((await w.api.clanStore.getDuel(id)).status).toBe('cancelled'); expect(w.bal('a')).toBe(1000);
  });
});

describe('private rooms', () => {
  const enable = (w) => w.api.update('g1', (c) => { c.rooms.enabled = true; c.rooms.creatorChannelId = 'creator'; c.quests.enabled = false; });
  test('joining the creator channel makes a room, moves the owner and posts the panel', async () => {
    const w = await world(); await enable(w);
    await w.move('a', 'creator');
    const room = await w.api.roomStore.ofGuild('g1'); expect(room.length).toBe(1);
    const ch = w.guild.channels.cache.get(room[0].channel_id);
    expect(ch.name).toBe("a's room"); expect(w.voiceStates.get('a').channelId).toBe(ch.id);
    expect(ch.msgs[0].p.components.length).toBe(4);
    expect(room[0].panel_id).toBe(ch.msgs[0].m.id);
    await w.move('a', 'v1'); w.advance(5000); await w.move('a', 'creator'); // the empty room was deleted, so a fresh one is made
    expect((await w.api.roomStore.ofGuild('g1')).length).toBe(1);
  });
  test('disabled or missing permissions create nothing', async () => {
    const w = await world();
    await w.move('a', 'creator'); expect((await w.api.roomStore.ofGuild('g1')).length).toBe(0);
    await enable(w); w.guild.members.me.permissions.has = () => false;
    await w.move('b', 'creator'); expect((await w.api.roomStore.ofGuild('g1')).length).toBe(0);
  });
  test('owner leaving passes the room on; the last person leaving deletes it', async () => {
    const w = await world(); await enable(w);
    await w.move('a', 'creator'); const [r] = await w.api.roomStore.ofGuild('g1');
    await w.move('b', r.channel_id);
    await w.move('a', 'v1');
    expect((await w.api.roomStore.get(r.channel_id)).owner_id).toBe('b');
    await w.move('b', 'v1');
    expect(await w.api.roomStore.get(r.channel_id)).toBeNull(); expect(w.guild.channels.cache.has(r.channel_id)).toBe(false);
  });
  test('control panel: only the owner, lock, hide, limit, kick, transfer, decoration', async () => {
    const w = await world(); await enable(w);
    await w.move('a', 'creator'); const [r] = await w.api.roomStore.ofGuild('g1'); const ch = w.guild.channels.cache.get(r.channel_id);
    await w.move('b', r.channel_id);
    const nope = w.click('vr:lock', 'b', { channelId: r.channel_id }); await w.handlers.interactionCreate(nope); expect(nope.replies[0].content).toContain('owner');
    const outside = w.click('vr:lock', 'a', { channelId: 'v1' }); await w.handlers.interactionCreate(outside); expect(outside.replies[0].content).toContain('not a private room');
    const lock = w.click('vr:lock', 'a', { channelId: r.channel_id }); await w.handlers.interactionCreate(lock);
    expect((await w.api.roomStore.get(r.channel_id)).locked).toBe(true); expect(ch.overwrites.at(-1)[1]).toEqual({ Connect: false });
    await w.handlers.interactionCreate(w.click('vr:lock', 'a', { channelId: r.channel_id })); expect(ch.overwrites.at(-1)[1]).toEqual({ Connect: null });
    await w.handlers.interactionCreate(w.click('vr:hide', 'a', { channelId: r.channel_id })); expect((await w.api.roomStore.get(r.channel_id)).hidden).toBe(true);
    const lm = w.click('vr:limit', 'a', { channelId: r.channel_id }); await w.handlers.interactionCreate(lm); expect(lm.modal.data.custom_id).toBe('vr:ml');
    const ls = w.click('vr:ml', 'a', { channelId: r.channel_id, isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: () => '5' } }); await w.handlers.interactionCreate(ls); expect(ch.userLimit).toBe(5);
    const bad = w.click('vr:ml', 'a', { channelId: r.channel_id, isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: () => '500' } }); await w.handlers.interactionCreate(bad); expect(bad.follow[0].content).toContain('valid');
    const rn = w.click('vr:mn', 'a', { channelId: r.channel_id, isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: () => 'Chill Zone' } }); await w.handlers.interactionCreate(rn);
    expect((await w.api.roomStore.get(r.channel_id)).base_name).toBe('Chill Zone'); expect(ch.name).toBe('Chill Zone');
    const dec = w.click('vr:decor', 'a', { channelId: r.channel_id, values: ['🔥'], isButton: () => false }); await w.handlers.interactionCreate(dec);
    expect(dec.follow[0].content).toContain('not unlocked');
    const ok = w.click('vr:decor', 'a', { channelId: r.channel_id, values: ['🎧'], isButton: () => false }); await w.handlers.interactionCreate(ok);
    expect(ch.name).toBe('🎧 Chill Zone');
    const kickSelf = w.click('vr:kick', 'a', { channelId: r.channel_id, values: ['a'], isButton: () => false }); await w.handlers.interactionCreate(kickSelf); expect(kickSelf.follow[0].content).toContain('cannot');
    const kick = w.click('vr:kick', 'a', { channelId: r.channel_id, values: ['b'], isButton: () => false }); await w.handlers.interactionCreate(kick);
    expect(w.voiceStates.has('b')).toBe(false); expect(ch.overwrites.some(([t, p]) => t === 'b' && p.Connect === false)).toBe(true);
    await w.move('c', r.channel_id);
    const give = w.click('vr:owner', 'a', { channelId: r.channel_id, values: ['c'], isButton: () => false }); await w.handlers.interactionCreate(give);
    expect((await w.api.roomStore.get(r.channel_id)).owner_id).toBe('c');
  });
  test('rooms level up with time together and unlock decorations; premium pack needs premium', async () => {
    const w = await world({ premiumOn: true });
    await enable(w);
    await w.move('a', 'creator'); const [r] = await w.api.roomStore.ofGuild('g1'); const ch = w.guild.channels.cache.get(r.channel_id);
    await w.move('b', r.channel_id);
    await w.api.roomStore.addXp(r.channel_id, 58);
    await w.tick(); await w.tick(); await w.tick(); // first tick marks, then 2 people x 1 min each tick
    expect((await w.api.roomStore.get(r.channel_id)).level).toBe(2);
    expect(ch.msgs.some((m) => (m.p.content || '').includes('level **2**'))).toBe(true);
    const free = w.click('vr:decor', 'a', { channelId: r.channel_id, values: ['🌟'], isButton: () => false }); await w.handlers.interactionCreate(free);
    expect(free.follow[0].content).toContain('not unlocked');
    const okDecor = w.click('vr:decor', 'a', { channelId: r.channel_id, values: ['🔥'], isButton: () => false }); await w.handlers.interactionCreate(okDecor);
    expect((await w.api.roomStore.get(r.channel_id)).decor).toBe('🔥');
  });
  test('bitrate upgrade at level 3 and empty rooms are swept', async () => {
    const w = await world(); await enable(w);
    await w.move('a', 'creator'); const [r] = await w.api.roomStore.ofGuild('g1'); const ch = w.guild.channels.cache.get(r.channel_id);
    await w.move('b', r.channel_id);
    await w.api.roomStore.addXp(r.channel_id, 299);
    await w.tick(); await w.tick();
    expect(ch.bitrate).toBe(96000);
    ch.members.clear(); w.voiceStates.clear();
    await w.tick(5);
    expect(await w.api.roomStore.get(r.channel_id)).toBeNull();
  });
});

describe('party games', () => {
  const startGame = async (w, type, uid = 'a') => { const i = w.slash('game', { type }, uid); await w.cmds.voice.execute(i); return i; };
  const gameOf = (w) => [...w.api.games.values()][0];
  const timing = (w, o) => Object.assign(w.api.gameTiming, { intro: 1, reveal: 1, ...o });
  test('requirements: voice channel, enough players, one game at a time', async () => {
    const w = await world(); timing(w, {});
    expect((await startGame(w, 'quiz')).edits[0].content).toContain('Join a voice channel');
    await w.move('a', 'v1');
    expect((await startGame(w, 'quiz')).edits[0].content).toContain('at least **2**');
    await w.move('b', 'v1');
    expect((await startGame(w, 'spy')).edits[0].content).toContain('at least **3**');
    timing(w, { question: 5000 });
    const ok = await startGame(w, 'quiz'); expect(ok.edits.length).toBeGreaterThanOrEqual(1);
    await until(() => gameOf(w)?.q);
    expect((await startGame(w, 'quiz')).edits[0].content).toContain('already running');
    w.api.stop();
  });
  test('quiz: fastest correct answers win coins, outsiders cannot play', async () => {
    const w = await world(); timing(w, { question: 5000 });
    await w.move('a', 'v1'); await w.move('b', 'v1'); await w.move('out', 'v2');
    await startGame(w, 'quiz');
    const g = gameOf(w);
    for (let k = 0; k < 5; k++) {
      const q = await until(() => g.q && g.q !== g.lastQ && (g.lastQ = g.q, true)).then(() => g.q);
      const a = w.click(`vg:${g.id}:a${q.correct}`, 'a'); await w.handlers.interactionCreate(a); expect(a.replies[0].content).toContain('locked');
      if (k === 0) { const o = w.click(`vg:${g.id}:a0`, 'out'); await w.handlers.interactionCreate(o); expect(o.replies[0].content).toContain('not part'); }
      const b = w.click(`vg:${g.id}:a${(q.correct + 1) % 4}`, 'b'); await w.handlers.interactionCreate(b);
    }
    await w.api.gameWaiters.wait(g);
    expect(g.result.ranking[0][0]).toBe('a'); expect(w.paid).toContainEqual(['a', 60]); expect(w.paid.some(([u]) => u === 'b')).toBe(false);
  });
  test('spy: caught spy pays the players, an escaped spy is paid more', async () => {
    for (const catchIt of [true, false]) {
      const w = await world(); timing(w, { discuss: 5000, vote: 5000 });
      for (const u of ['a', 'b', 'c']) await w.move(u, 'v1');
      await startGame(w, 'spy'); const g = gameOf(w);
      await until(() => g.phase === 'talk');
      const spyView = w.click(`vg:${g.id}:show`, g.spy); await w.handlers.interactionCreate(spyView); expect(spyView.replies[0].content).toContain('SPY');
      const other = g.players.find((u) => u !== g.spy);
      const wordView = w.click(`vg:${g.id}:show`, other); await w.handlers.interactionCreate(wordView); expect(wordView.replies[0].content).toContain(g.word);
      for (const u of g.players.slice(0, 2)) await w.handlers.interactionCreate(w.click(`vg:${g.id}:early`, u));
      await until(() => g.phase === 'vote');
      const notSpy = g.players.filter((u) => u !== g.spy);
      for (const u of g.players) await w.handlers.interactionCreate(w.click(`vg:${g.id}:vote`, u, { values: [catchIt ? g.spy : notSpy[0]], isButton: () => false }));
      await w.api.gameWaiters.wait(g);
      if (catchIt) { expect(g.result.caught).toBe(true); expect(w.paid.filter(([, n]) => n === 30).length).toBe(2); expect(w.paid.some(([u]) => u === g.spy)).toBe(false); }
      else { expect(g.result.caught).toBe(false); expect(w.paid).toContainEqual([g.spy, 90]); }
    }
  });
  test('two truths and a lie: only the author writes, voters earn, the author earns per fooled player', async () => {
    const w = await world(); timing(w, { prep: 5000, truthsVote: 5000 });
    for (const u of ['a', 'b', 'c']) await w.move(u, 'v1');
    await startGame(w, 'truths'); const g = gameOf(w);
    await until(() => g.phase === 'prep');
    const other = g.players.find((u) => u !== g.author);
    const no = w.click(`vg:${g.id}:write`, other); await w.handlers.interactionCreate(no); expect(no.replies[0].content).toContain('Only');
    const open = w.click(`vg:${g.id}:write`, g.author); await w.handlers.interactionCreate(open); expect(open.modal.data.custom_id).toBe(`vg:${g.id}:modal`);
    const fields = { a: 'I have a cat', b: 'I can fly', c: 'I like tea', d: '2' };
    const badModal = w.click(`vg:${g.id}:modal`, g.author, { isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: (k) => (k === 'd' ? '9' : fields[k]) } }); await w.handlers.interactionCreate(badModal); expect(badModal.replies[0].content).toContain('Fill all');
    const modal = w.click(`vg:${g.id}:modal`, g.author, { isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: (k) => fields[k] } }); await w.handlers.interactionCreate(modal);
    await until(() => g.phase === 'vote');
    const [v1, v2] = g.players.filter((u) => u !== g.author);
    const self = w.click(`vg:${g.id}:t0`, g.author); await w.handlers.interactionCreate(self); expect(self.replies[0].content).toContain('Only');
    await w.handlers.interactionCreate(w.click(`vg:${g.id}:t1`, v1)); await w.handlers.interactionCreate(w.click(`vg:${g.id}:t0`, v2));
    await w.api.gameWaiters.wait(g);
    expect(w.paid).toContainEqual([v1, 20]); expect(w.paid).toContainEqual([g.author, 20]); expect(w.paid.some(([u]) => u === v2)).toBe(false);
  });
  test('truths author timeout cancels without paying', async () => {
    const w = await world(); timing(w, { prep: 20 });
    for (const u of ['a', 'b', 'c']) await w.move(u, 'v1');
    await startGame(w, 'truths'); const g = gameOf(w);
    await w.api.gameWaiters.wait(g); expect(w.paid.length).toBe(0);
  });
  test('daily limit: free servers 3, premium more (when the premium switch is on)', async () => {
    const w = await world({ premiumOn: true }); timing(w, { question: 1, intro: 1, reveal: 1 });
    await w.move('a', 'v1'); await w.move('b', 'v1');
    for (let k = 0; k < 3; k++) { const i = await startGame(w, 'quiz'); expect(i.edits[0].content).toBeUndefined(); await w.api.gameWaiters.wait([...w.api.games.values()][0] || { over: true }); await new Promise((r) => setTimeout(r, 40)); }
    const blocked = await startGame(w, 'quiz'); expect(blocked.edits[0].content).toContain('limit');
  });
  test('games can be switched off in the settings', async () => {
    const w = await world(); await w.api.update('g1', (c) => { c.games.enabled = false; });
    await w.move('a', 'v1'); await w.move('b', 'v1');
    expect((await startGame(w, 'quiz')).edits[0].content).toContain('turned off');
  });
});

describe('voice wrapped', () => {
  const seed = async (w) => {
    const rows = [['2026-11-03', 3600, { b: 3000, c: 600 }, { v1: 3600 }], ['2026-11-10', 7200, { b: 7000 }, { v1: 4000, v2: 3200 }], ['2026-11-20', 1800, { c: 1800 }, { v2: 1800 }]];
    for (const [day, sec, psec, chsec] of rows) await w.store.addUsage('g1', 'a', { day, week: weekKey(Date.parse(`${day}T00:00:00Z`)), sec, xp: sec / 6, peers: Object.keys(psec), chans: Object.keys(chsec), psec, chsec });
    await w.store.addUsage('g1', 'b', { day: '2026-11-03', week: '2026-11-02', sec: 600, xp: 100, peers: ['a'], chans: ['v1'], psec: { a: 600 }, chsec: { v1: 600 } });
  };
  test('builds the data for the poster', async () => {
    const w = await world(); await seed(w);
    const d = await w.api.wrappedData(w.guild, { id: 'a', username: 'a', displayName: 'Alice', displayAvatarURL: () => null }, '2026-11-01', 'en');
    expect(d.totalSec).toBe(12600); expect(d.activeDays).toBe(3); expect(d.rank).toBe(1); expect(d.daysInMonth).toBe(30);
    expect(d.friends.map((f) => f.name)).toEqual(['b', 'c']); expect(d.channel).toEqual({ name: 'Lounge', sec: 7600 }); expect(d.monthLabel).toBe('NOVEMBER 2026');
    expect(d.days.map((x) => x.d)).toEqual([3, 10, 20]);
    expect(await w.api.wrappedData(w.guild, { id: 'nobody', username: 'n' }, '2026-11-01', 'en')).toBeNull();
  });
  test('/voice wrapped returns a PNG, a friendly message when empty, and gates premium themes', async () => {
    const w = await world(); await seed(w);
    const u = { id: 'a', username: 'a', displayName: 'Alice', displayAvatarURL: () => null };
    const p = await w.api.wrappedPayload(w.guild, u, '2026-11-01', 'lime', 'en');
    expect(p.files.length).toBe(1); expect(p.files[0].name).toBe('voice-wrapped.png'); expect(Buffer.from(p.files[0].attachment).subarray(1, 4).toString()).toBe('PNG');
    expect((await w.api.wrappedPayload(w.guild, { id: 'zz', username: 'z' }, '2026-11-01', null, 'tr')).content).toContain('henüz');
    const locked = await world({ premiumOn: true }); await seed(locked);
    const lp = await locked.api.wrappedPayload(locked.guild, u, '2026-11-01', 'ice', 'en'); expect(lp.content).toContain('Premium theme'); expect(lp.files.length).toBe(1);
    const prem = await world({ premiumOn: true, premiumGuild: true }); await seed(prem);
    expect((await prem.api.wrappedPayload(prem.guild, u, '2026-11-01', 'ice', 'en')).content).toBeUndefined();
    const cmd = w.slash('wrapped', { month: 'last', theme: 'coral' }, 'a'); await w.cmds.voice.execute(cmd);
    expect(cmd.edits[0].files?.length || cmd.edits[0].content).toBeTruthy();
  });
  test('/voice me makes a profile card image once there is activity', async () => {
    const w = await world(); await w.api.update('g1', (c) => { c.quests.enabled = false; });
    await w.move('a', 'v1'); await w.move('b', 'v1'); await w.tick(); await w.tick();
    const me = w.slash('me'); await w.cmds.voice.execute(me);
    expect(me.edits[0].files[0].name).toBe('voice-profile.png');
  });
  test('monthly recap posts once with a button, and the button hands out a personal card', async () => {
    const w = await world(); await seed(w);
    await w.api.update('g1', (c) => { c.wrapped = { auto: true, channelId: 'tc', lastMonth: '2026-10-01' }; c.quests.enabled = false; });
    await w.tick(5);
    const posts = w.sent.filter((m) => m.p.embeds?.[0]?.data?.title?.includes('Voice Wrapped'));
    expect(posts.length).toBe(1);
    expect(posts[0].p.components[0].components[0].data.custom_id).toBe('vw:me:2026-11-01');
    expect((await w.api.cfg('g1')).wrapped.lastMonth).toBe('2026-11-01');
    await w.tick(5); expect(w.sent.filter((m) => m.p.embeds?.[0]?.data?.title?.includes('Voice Wrapped')).length).toBe(1);
    const btn = w.click('vw:me:2026-11-01', 'a', { member: { id: 'a', username: 'a', displayName: 'Alice', displayAvatarURL: () => null } }); await w.handlers.interactionCreate(btn);
    expect(btn.edits[0].files.length).toBe(1);
  });
});

describe('settings sections of the new modules', () => {
  test('every new section renders in both languages and serializes', async () => {
    const w = await world();
    await w.api.update('g1', (c) => { c.war.teams = [{ roleId: '123456789012345678' }]; c.war.mode = 'roles'; c.war.championRoleId = '123456789012345678'; c.rooms.creatorChannelId = 'creator'; c.rooms.categoryId = 'v2'; c.wrapped.channelId = 'tc'; });
    for (const lang of ['en', 'tr']) {
      w.settings.language = lang;
      for (const id of ['war', 'rooms', 'games', 'wrapped']) {
        const p = await w.api.renderPanel('g1', id, lang);
        expect(p.components.length).toBeLessThanOrEqual(5); p.components.forEach((r) => r.toJSON()); p.embeds[0].toJSON();
      }
    }
    const menu = (await w.api.renderPanel('g1', 'general', 'en')).components[0].toJSON().components[0];
    expect(menu.options.map((o) => o.value)).toEqual(expect.arrayContaining(['war', 'rooms', 'games', 'wrapped']));
  });
  test('the /help "Voice Setup" button (vs:open) opens the settings panel for admins only', async () => {
    const w = await world();
    const ok = w.click('vs:open:adm', 'adm', { perms: [P.ManageGuild] });
    await w.handlers.interactionCreate(ok);
    expect(ok.deferred).toBe(true);
    expect(ok.edits.length).toBe(1);
    expect(ok.edits[0].embeds[0].toJSON().title).toContain('Voice Arena');
    expect(ok.edits[0].components[0].toJSON().components[0].custom_id).toBe('vs:sec');
    const no = w.click('vs:open:mem', 'mem', { perms: [] });
    await w.handlers.interactionCreate(no);
    expect(no.edits.length).toBe(0);
    expect((no.replies[0] || {}).content).toBeTruthy();
  });
  test('switches and modals work through the menu', async () => {
    const w = await world();
    const admin = (id, extra = {}) => w.click(id, 'adm', { perms: [P.ManageGuild], ...extra });
    await w.handlers.interactionCreate(admin('vs:xx:war:toggle')); const c1 = await w.api.cfg('g1'); expect(c1.war.enabled).toBe(true); expect(c1.war.week).toBe(weekKey(T0));
    await w.handlers.interactionCreate(admin('vs:xx:war:mode')); expect((await w.api.cfg('g1')).war.mode).toBe('roles');
    const m = admin('vs:xx:war:coins'); await w.handlers.interactionCreate(m); expect(m.modal.data.custom_id).toBe('vs:xm:war:coins');
    const sub = admin('vs:xm:war:coins', { isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: () => '450' } }); await w.handlers.interactionCreate(sub); expect((await w.api.cfg('g1')).war.coins).toBe(450);
    const bad = admin('vs:xm:war:coins', { isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: () => '99999' } }); await w.handlers.interactionCreate(bad); expect(bad.follow[0].content).toContain('valid');
    await w.handlers.interactionCreate(admin('vs:xx:rooms:toggle')); expect((await w.api.cfg('g1')).rooms.enabled).toBe(true);
    await w.handlers.interactionCreate(admin('vs:xx:rooms:creator', { values: ['creator'] })); expect((await w.api.cfg('g1')).rooms.creatorChannelId).toBe('creator');
    const rc = admin('vs:xm:rooms:cfg', { isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: (k) => (k === 'a' ? '{user} chat' : '8') } }); await w.handlers.interactionCreate(rc);
    expect((await w.api.cfg('g1')).rooms).toMatchObject({ name: '{user} chat', limit: 8 });
    await w.handlers.interactionCreate(admin('vs:xx:games:toggle')); expect((await w.api.cfg('g1')).games.enabled).toBe(false);
    await w.handlers.interactionCreate(admin('vs:xx:wrapped:toggle')); expect((await w.api.cfg('g1')).wrapped.auto).toBe(true);
    await w.handlers.interactionCreate(admin('vs:xx:wrapped:channel', { values: ['tc'] })); expect((await w.api.cfg('g1')).wrapped.channelId).toBe('tc');
    const denied = w.click('vs:xx:games:toggle', 'nobody', { perms: [] }); await w.handlers.interactionCreate(denied); expect(denied.replies[0].content).toContain('Manage Server');
    const now = admin('vs:xx:wrapped:now'); await w.handlers.interactionCreate(now); expect(now.follow[0].content).toBeTruthy();
  });
  test('unused helper keeps lint quiet', () => { expect(dayKey(T0)).toBe('2026-12-07'); expect(monthKey(T0)).toBe('2026-12-01'); });
});
