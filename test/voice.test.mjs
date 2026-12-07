import { describe, expect, test } from 'bun:test';
import { EmbedBuilder, ChannelType, PermissionFlagsBits as P } from 'discord.js';
import { install as installPremium, memoryStore as premiumStore } from '../premium.mjs';
import {
  install, memoryStore, levelOf, xpFor, dayKey, weekKey, yesterdayOf, happyMult, eligibleGroups, questList, withDefaults, t, DEFAULTS, TEXT,
} from '../voice.mjs';
import { SECTIONS, PANEL_TEXT } from '../voice-panel.mjs';

const T0 = Date.parse('2026-12-07T12:00:00Z'); // a Monday
const MIN = 60_000;

async function setup({ premiumOn = false, premiumGuild = false, lang = 'en' } = {}) {
  const handlers = {};
  const settings = { premium_enabled: premiumOn, language: lang, voice_enabled: true };
  const paid = [];
  const sent = [];
  const roles = [];
  let cmd; const cmds = {};
  const text = { id: 'tc', isTextBased: () => true, send: async (p) => { sent.push(p); return { id: 'm1', edit: async () => {} }; }, messages: { fetch: async () => null } };
  const voiceStates = new Map();
  const guild = {
    id: 'g1', afkChannelId: 'afk', voiceStates: { cache: voiceStates },
    channels: { cache: new Map([['tc', text], ['v1', { name: 'Lounge', isTextBased: () => true, send: async (p) => { sent.push(p); return { id: 'm2', edit: async () => {} }; } }], ['v2', { name: 'Gaming' }]]) },
    members: { fetch: async (id) => ({ roles: { add: async (r) => { roles.push([id, r]); } } }), me: { roles: { highest: { position: 10 } } } },
    roles: { cache: new Map() },
  };
  const client = { on: (ev, fn) => { const prev = handlers[ev]; handlers[ev] = prev ? async (...a) => { await prev(...a); await fn(...a); } : fn; }, guilds: { cache: new Map([['g1', guild]]) }, users: { cache: new Map() } };
  const G = {
    client, CATEGORIES: {}, SETTINGS: [], byKey: {}, tup: (en, tr) => ({ en, tr }),
    def: (c) => { cmd = c; cmds[c.data.name] = c; }, embed: async () => new EmbedBuilder(),
    get: async (_g, k) => settings[k], pay: async (g, u, n) => { paid.push([u, n]); return { balance: n }; },
  };
  const pstore = premiumStore();
  await installPremium(G, { store: pstore, owners: () => ['owner'] });
  if (premiumGuild) await pstore.set('g1', 'premium', null, '');
  let now = T0;
  const store = memoryStore();
  const api = await install(G, { store, now: () => now, autoStart: false, rng: () => 0 });
  const join = (uid, ch = 'v1', o = {}) => voiceStates.set(uid, { id: uid, channelId: ch, selfDeaf: false, selfMute: false, serverDeaf: false, serverMute: false, member: { user: { bot: false } }, ...o });
  const tick = async () => { now += MIN; await api.tick(now); };
  Bun.env.OWNER_IDS = 'owner';
  return { api, G, store, guild, join, tick, paid, sent, roles, settings, handlers, cmds, voiceStates, advance: (ms) => { now += ms; }, get now() { return now; }, cmdOf: () => cmd };
}

describe('math helpers', () => {
  test('levels follow 50n²+50n', () => {
    expect(xpFor(1)).toBe(100); expect(xpFor(2)).toBe(300);
    expect(levelOf(0)).toBe(0); expect(levelOf(99)).toBe(0); expect(levelOf(100)).toBe(1); expect(levelOf(299)).toBe(1); expect(levelOf(300)).toBe(2);
    for (const l of [3, 10, 50]) { expect(levelOf(xpFor(l))).toBe(l); expect(levelOf(xpFor(l) - 1)).toBe(l - 1); }
  });
  test('day and week keys use the server timezone, week starts Monday', () => {
    expect(dayKey(Date.parse('2026-12-07T23:30:00Z'), 0)).toBe('2026-12-07');
    expect(dayKey(Date.parse('2026-12-07T23:30:00Z'), 4)).toBe('2026-12-08');
    expect(weekKey(Date.parse('2026-12-10T10:00:00Z'))).toBe('2026-12-07');
    expect(weekKey(Date.parse('2026-12-07T00:00:00Z'))).toBe('2026-12-07');
    expect(weekKey(Date.parse('2026-12-06T23:00:00Z'))).toBe('2026-11-30');
    expect(yesterdayOf('2026-03-01')).toBe('2026-02-28');
  });
  test('happy hour: manual and scheduled windows', () => {
    const c = withDefaults({ happy: { mult: 3, until: T0 + MIN } });
    expect(happyMult(c, T0)).toBe(3); expect(happyMult(c, T0 + 2 * MIN)).toBe(1);
    const s = withDefaults({ happy: { schedule: { on: true, hour: 12, minutes: 60, mult: 2 } } });
    expect(happyMult(s, T0 + 10 * MIN)).toBe(2); expect(happyMult(s, T0 + 70 * MIN)).toBe(1);
    expect(happyMult(s, T0 + 10 * MIN, false)).toBe(1);
    const tz = withDefaults({ tzOffset: 3, happy: { schedule: { on: true, hour: 15, minutes: 60, mult: 2 } } });
    expect(happyMult(tz, T0 + 10 * MIN)).toBe(2);
  });
  test('eligibleGroups: company, deaf, AFK, ignored, bots', () => {
    const cfg = withDefaults({ ignoredChannels: ['ign'] });
    const st = (userId, channelId, o = {}) => ({ userId, channelId, deaf: false, mute: false, bot: false, ...o });
    expect([...eligibleGroups([st('a', 'v'), st('b', 'v')], cfg)]).toEqual([['v', ['a', 'b']]]);
    expect(eligibleGroups([st('a', 'v')], cfg).size).toBe(0);
    expect(eligibleGroups([st('a', 'v'), st('b', 'v', { deaf: true })], cfg).size).toBe(0);
    expect(eligibleGroups([st('a', 'v'), st('b', 'v', { bot: true })], cfg).size).toBe(0);
    expect(eligibleGroups([st('a', 'afk'), st('b', 'afk')], cfg, 'afk').size).toBe(0);
    expect(eligibleGroups([st('a', 'ign'), st('b', 'ign')], cfg).size).toBe(0);
    expect(eligibleGroups([st('a', 'v', { mute: true }), st('b', 'v')], cfg).get('v').length).toBe(2);
    expect(eligibleGroups([st('a', 'v', { mute: true }), st('b', 'v')], withDefaults({ ignoreMuted: true })).size).toBe(0);
  });
  test('questList respects extras', () => {
    const base = { dailySec: 3600, peers: 3, chans: 2, weekSec: 36000 };
    expect(questList(withDefaults(), base, false).map((q) => q.key)).toEqual(['time', 'friends']);
    const all = questList(withDefaults(), base, true);
    expect(all.map((q) => q.key)).toEqual(['time', 'friends', 'explore', 'marathon']);
    expect(all.every((q) => q.done)).toBe(true);
  });
  test('English and Turkish tables have the same keys', () => {
    expect(Object.keys(TEXT.tr).sort()).toEqual(Object.keys(TEXT.en).sort());
    expect(Object.keys(PANEL_TEXT.tr).sort()).toEqual(Object.keys(PANEL_TEXT.en).sort());
  });
});

describe('engine', () => {
  test('first tick only marks people, second tick credits both (anti join/leave farming)', async () => {
    const s = await setup();
    s.join('a'); s.join('b');
    await s.tick();
    expect(await s.store.getUser('g1', 'a')).toBeNull();
    await s.tick();
    const a = await s.store.getUser('g1', 'a');
    expect(a.xp).toBe(10); expect(a.seconds).toBe(60);
    expect((await s.store.getDaily('g1', 'a', dayKey(s.now))).peers).toEqual(['b']);
  });
  test('alone, deafened or moving between channels earns nothing', async () => {
    const s = await setup();
    s.join('a'); await s.tick(); await s.tick();
    expect(await s.store.getUser('g1', 'a')).toBeNull();
    s.join('b', 'v1', { selfDeaf: true }); await s.tick(); await s.tick();
    expect(await s.store.getUser('g1', 'a')).toBeNull();
    // hopping channel every tick never credits
    const h = await setup();
    h.join('a', 'v1'); h.join('b', 'v1'); await h.tick();
    h.join('a', 'v2'); h.join('b', 'v2'); await h.tick();
    expect(await h.store.getUser('g1', 'a')).toBeNull();
  });
  test('server switch off stops everything', async () => {
    const s = await setup(); s.settings.voice_enabled = false;
    s.join('a'); s.join('b'); await s.tick(); await s.tick();
    expect(await s.store.getUser('g1', 'a')).toBeNull();
  });
  test('level up pays coins, gives the reward role and announces', async () => {
    const s = await setup();
    await s.api.update('g1', (c) => { c.xpPerMinute = 100; c.announceChannel = 'tc'; c.rewards = [{ level: 1, roleId: 'r1' }]; c.quests.enabled = false; });
    s.join('a'); s.join('b'); await s.tick(); await s.tick();
    expect(s.paid).toContainEqual(['a', 25]);
    expect(s.roles).toContainEqual(['a', 'r1']);
    expect(s.sent.some((m) => (m.content || '').includes('level **1**'))).toBe(true);
  });
  test('streak starts after the daily minimum and grows on consecutive days', async () => {
    const s = await setup();
    await s.api.update('g1', (c) => { c.streakMinutes = 1; c.quests.enabled = false; });
    s.join('a'); s.join('b'); await s.tick(); await s.tick();
    expect((await s.store.getUser('g1', 'a')).streak).toBe(1);
    s.advance(86400_000); await s.tick(); await s.tick();
    const u = await s.store.getUser('g1', 'a');
    expect(u.streak).toBe(2); expect(u.best_streak).toBe(2);
  });
  test('streak bonus raises XP, capped by the premium value', async () => {
    const s = await setup();
    await s.store.addUsage('g1', 'a', { day: dayKey(T0), week: weekKey(T0), sec: 0, xp: 0, peers: [], chans: [] });
    await s.store.setStreak('g1', 'a', 30, 30, dayKey(T0 - 86400_000));
    await s.api.update('g1', (c) => { c.quests.enabled = false; c.xpPerMinute = 100; });
    s.join('a'); s.join('b'); await s.tick(); await s.tick();
    expect((await s.store.getUser('g1', 'a')).xp).toBe(140); // switch off -> premium cap 40%
    const f = await setup({ premiumOn: true });
    await f.store.addUsage('g1', 'a', { day: dayKey(T0), week: weekKey(T0), sec: 0, xp: 0, peers: [], chans: [] });
    await f.store.setStreak('g1', 'a', 30, 30, dayKey(T0 - 86400_000));
    await f.api.update('g1', (c) => { c.quests.enabled = false; c.xpPerMinute = 100; });
    f.join('a'); f.join('b'); await f.tick(); await f.tick();
    expect((await f.store.getUser('g1', 'a')).xp).toBe(120); // free cap 20%
  });
  test('happy hour multiplies XP', async () => {
    const s = await setup();
    await s.api.update('g1', (c) => { c.quests.enabled = false; c.happy = { ...c.happy, mult: 2, until: T0 + 10 * MIN }; });
    s.join('a'); s.join('b'); await s.tick(); await s.tick();
    expect((await s.store.getUser('g1', 'a')).xp).toBe(20);
  });
  test('a quest pays exactly once', async () => {
    const s = await setup();
    await s.api.update('g1', (c) => { c.quests.time = { target: 1, coins: 100 }; c.quests.friends = { target: 99, coins: 1 }; c.announceChannel = 'tc'; });
    s.join('a'); s.join('b'); await s.tick(); await s.tick(); await s.tick(); await s.tick();
    expect(s.paid.filter(([u, n]) => u === 'a' && n === 100).length).toBe(1);
    expect(s.sent.filter((m) => (m.content || '').includes('voice quest')).length).toBe(2); // a and b once each
  });
  test('extra quests are premium only while the switch is on', async () => {
    const run = async (opts) => {
      const s = await setup(opts);
      await s.api.update('g1', (c) => { c.quests.explore = { target: 1, coins: 77 }; c.quests.time.target = 999; c.quests.friends.target = 99; c.quests.marathon.target = 999; });
      s.join('a'); s.join('b'); await s.tick(); await s.tick();
      return s.paid.some(([, n]) => n === 77);
    };
    expect(await run({ premiumOn: false })).toBe(true);
    expect(await run({ premiumOn: true })).toBe(false);
    expect(await run({ premiumOn: true, premiumGuild: true })).toBe(true);
  });
  test('weekly marathon pays once per week', async () => {
    const s = await setup();
    await s.api.update('g1', (c) => { c.quests.marathon = { target: 2, coins: 500 }; c.quests.time.target = 999; c.quests.friends.target = 99; c.quests.explore.target = 99; });
    s.join('a'); s.join('b'); for (let k = 0; k < 6; k++) await s.tick();
    expect(s.paid.filter(([u, n]) => u === 'a' && n === 500).length).toBe(1);
  });
  test('weekly server goal pays participants once', async () => {
    const s = await setup();
    await s.api.update('g1', (c) => { c.quests.enabled = false; c.goal = { hours: 0.5, coins: 200, paidWeek: null }; c.announceChannel = 'tc'; });
    s.join('a'); s.join('b'); for (let k = 0; k < 21; k++) await s.tick(); // goal reached around tick 16, checked every 5 ticks
    expect(s.paid.filter(([, n]) => n === 200).length).toBe(2);
    expect(s.sent.some((m) => (m.content || '').includes('Weekly voice goal'))).toBe(true);
  });
  test('live board sends one message and records its id', async () => {
    const s = await setup();
    await s.api.update('g1', (c) => { c.board.channelId = 'tc'; });
    s.join('a'); s.join('b'); await s.tick();
    expect(s.sent.some((m) => m.embeds?.[0]?.data?.title?.includes('Live voice board'))).toBe(true);
    expect((await s.api.cfg('g1')).board.messageId).toBe('m1');
  });
});

describe('mystery drops', () => {
  const press = (uid, id) => { const r = []; return { customId: `vd:${id}`, user: { id: uid }, guildId: 'g1', reply: async (p) => { r.push(p); }, r }; };
  test('only people in that voice channel can claim, once each, up to the winner limit', async () => {
    const s = await setup();
    s.join('a'); s.join('b'); s.join('c', 'v2');
    const cfg = await s.api.cfg('g1');
    await s.api.spawnDrop(s.guild, cfg, 'en', await s.api.dropCfg('g1'), 'v1');
    const id = [...s.api.drops.keys()][0];
    const a = press('a', id); await s.api.claimDrop(a);
    expect(a.r[0].content).toContain('coins');
    expect(s.paid.some(([u, n]) => u === 'a' && n === 50)).toBe(true); // rng 0 -> minimum
    const again = press('a', id); await s.api.claimDrop(again); expect(again.r[0].content).toContain('already');
    const c = press('c', id); await s.api.claimDrop(c); expect(c.r[0].content).toContain('must be in');
    s.api.stop();
  });
  test('custom amounts are premium; free servers get the defaults', async () => {
    const free = await setup({ premiumOn: true });
    await free.api.update('g1', (c) => { c.drops.min = 900; c.drops.max = 999; c.drops.everyMin = 10; });
    expect((await free.api.dropCfg('g1')).min).toBe(DEFAULTS.drops.min);
    const prem = await setup({ premiumOn: true, premiumGuild: true });
    await prem.api.update('g1', (c) => { c.drops.min = 900; });
    expect((await prem.api.dropCfg('g1')).min).toBe(900);
  });
});

describe('commands', () => {
  const slash = (sub, opts = {}, o = {}) => {
    const out = { edits: [], replies: [] };
    return { out, guildId: 'g1', user: { id: o.uid || 'a', username: 'A', displayName: 'A', displayAvatarURL: () => null }, memberPermissions: { has: (p) => (o.perms || []).includes(p) },
      options: { getSubcommand: () => sub, getUser: (n) => opts[n] || null, getString: (n) => opts[n] || null, getMember: () => null },
      deferReply: async (x) => { out.deferred = x; }, editReply: async (p) => { out.edits.push(p); }, reply: async (p) => { out.replies.push(p); } };
  };
  test('/voice me, top, quests and forget', async () => {
    const s = await setup();
    s.join('a'); s.join('b'); await s.tick(); await s.tick();
    const me = slash('me'); await s.cmds.voice.execute(me);
    expect(me.out.edits[0].files?.length === 1 || me.out.edits[0].embeds?.[0]?.data.fields.some((f) => f.name === 'Level')).toBe(true); // profile card image, or the embed fallback
    const top = slash('top', { period: 'week' }); await s.cmds.voice.execute(top);
    expect(top.out.edits[0].embeds[0].data.description).toContain('<@a>');
    const q = slash('quests'); await s.cmds.voice.execute(q);
    expect(q.out.edits[0].embeds[0].data.title).toContain('quests');
    const f = slash('forget'); await s.cmds.voice.execute(f);
    expect(await s.store.getUser('g1', 'a')).toBeNull();
    const none = slash('me'); await s.cmds.voice.execute(none);
    expect(none.out.edits[0].content).toContain('No voice activity');
  });
  test('top buttons switch the period', async () => {
    const s = await setup();
    const b = { customId: 'vt:all', guildId: 'g1', isButton: () => true, deferUpdate: async () => {}, editReply: async (p) => { b.p = p; } };
    await s.handlers.interactionCreate(b);
    expect(b.p.embeds[0].data.title).toContain('All time');
  });
});

describe('settings panel', () => {
  const comp = (customId, extra = {}, perms = [P.ManageGuild], uid = 'adm') => {
    const o = { customId, guildId: 'g1', guild: null, user: { id: uid }, memberPermissions: { has: (p) => perms.includes(p) }, replied: false, deferred: false, replies: [], edits: [], follow: [], modal: null,
      isButton: () => true, isModalSubmit: () => false, isAnySelectMenu: () => false,
      deferUpdate: async () => { o.deferred = true; }, editReply: async (p) => { o.edits.push(p); }, followUp: async (p) => { o.follow.push(p); }, reply: async (p) => { o.replies.push(p); }, showModal: async (m) => { o.modal = m; }, ...extra };
    return o;
  };
  const modalSubmit = (customId, vals, s, perms = [P.ManageGuild]) => comp(customId, { guild: s.guild, isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: (k) => { if (!(k in vals)) throw new Error('x'); return vals[k]; } } }, perms);

  test('/voice settings opens for admins and refuses others', async () => {
    const s = await setup();
    const ok = { guildId: 'g1', user: { id: 'adm' }, memberPermissions: { has: (p) => p === P.ManageGuild }, replies: [], deferReply: async () => {}, editReply: async function (p) { this.p = p; }, reply: async function (p) { this.replies.push(p); }, options: { getSubcommand: () => 'settings' } };
    await s.cmds.voice.execute(ok);
    expect(ok.p.components.length).toBeGreaterThanOrEqual(2);
    const no = { ...ok, user: { id: 'x' }, memberPermissions: { has: () => false }, replies: [] };
    await s.cmds.voice.execute(no);
    expect(no.replies[0].content).toContain('Manage Server');
  });
  test('every section renders within Discord limits', async () => {
    const s = await setup();
    for (const sec of SECTIONS) {
      const p = await s.api.renderPanel('g1', sec, 'en');
      expect(p.components.length).toBeLessThanOrEqual(5);
      for (const row of p.components) expect(row.components.length).toBeLessThanOrEqual(5);
      for (const l of ['en', 'tr']) expect((await s.api.renderPanel('g1', sec, l)).embeds[0].data.description.length).toBeGreaterThan(5);
    }
  });
  test('non-admins cannot change anything', async () => {
    const s = await setup();
    const i = comp('vs:tg:enabled', {}, []);
    await s.handlers.interactionCreate(i);
    expect(i.replies[0].content).toContain('Manage Server');
    expect((await s.api.cfg('g1')).enabled).toBe(true);
  });
  test('toggle, channel selects and section switching persist', async () => {
    const s = await setup();
    const t1 = comp('vs:tg:enabled'); await s.handlers.interactionCreate(t1);
    expect((await s.api.cfg('g1')).enabled).toBe(false);
    expect((await s.store.getConfig('g1')).enabled).toBe(false);
    const ch = comp('vs:ch:announce', { values: ['tc'], isButton: () => false, isChannelSelectMenu: () => true }); await s.handlers.interactionCreate(ch);
    expect((await s.api.cfg('g1')).announceChannel).toBe('tc');
    const clear = comp('vs:ch:announce', { values: [], isButton: () => false }); await s.handlers.interactionCreate(clear);
    expect((await s.api.cfg('g1')).announceChannel).toBeNull();
    const ig = comp('vs:ch:ignored', { values: ['v1', 'v2'], isButton: () => false }); await s.handlers.interactionCreate(ig);
    expect((await s.api.cfg('g1')).ignoredChannels).toEqual(['v1', 'v2']);
    const sec = comp('vs:sec', { values: ['quests'], isButton: () => false }); await s.handlers.interactionCreate(sec);
    expect(sec.edits[0].embeds[0].data.title).toContain('Quests');
  });
  test('modal submits validate numbers and save', async () => {
    const s = await setup();
    const bad = modalSubmit('vs:ms:xp', { a: '500', b: '2', c: '10' }, s); await s.handlers.interactionCreate(bad);
    expect(bad.follow[0].content).toContain('valid numbers'); expect((await s.api.cfg('g1')).xpPerMinute).toBe(10);
    const good = modalSubmit('vs:ms:xp', { a: '25', b: '3', c: '5' }, s); await s.handlers.interactionCreate(good);
    const c = await s.api.cfg('g1'); expect([c.xpPerMinute, c.minHumans, c.streakMinutes]).toEqual([25, 3, 5]);
    const tz = modalSubmit('vs:ms:tz', { a: '3' }, s); await s.handlers.interactionCreate(tz);
    expect((await s.api.cfg('g1')).tzOffset).toBe(3);
    const goal = modalSubmit('vs:ms:goal', { a: '10', b: '300' }, s); await s.handlers.interactionCreate(goal);
    expect((await s.api.cfg('g1')).goal.hours).toBe(10);
  });
  test('happy hour modal starts and announces; stop ends it', async () => {
    const s = await setup();
    await s.api.update('g1', (c) => { c.announceChannel = 'tc'; });
    const m = modalSubmit('vs:ms:happy', { a: '2', b: '30' }, s); await s.handlers.interactionCreate(m);
    expect((await s.api.cfg('g1')).happy.until).toBeGreaterThan(s.now);
    expect(s.sent.some((x) => (x.content || '').includes('Happy hour'))).toBe(true);
    const stop = comp('vs:ha:stop'); await s.handlers.interactionCreate(stop);
    expect((await s.api.cfg('g1')).happy.until).toBe(0);
  });
  test('reward roles: pick role -> level modal -> saved; free limit and bad roles are enforced', async () => {
    const s = await setup({ premiumOn: true });
    const role = (id, o = {}) => ({ id, managed: false, comparePositionTo: () => -1, ...o });
    const add = (r) => comp('vs:role:add', { values: [r.id], roles: { first: () => r }, isButton: () => false });
    const bad = add(role('r0', { managed: true })); await s.handlers.interactionCreate(bad);
    expect(bad.replies[0].content).toContain('cannot give');
    const high = add(role('r9', { comparePositionTo: () => 1 })); high.guild = s.guild; await s.handlers.interactionCreate(high);
    expect(high.replies[0].content).toContain('cannot give');
    const pick = add(role('r1')); pick.guild = s.guild; await s.handlers.interactionCreate(pick);
    expect(pick.modal.data.custom_id).toBe('vs:ms:rw:r1');
    for (const [id, lv] of [['r1', '5'], ['r2', '10'], ['r3', '15']]) await s.handlers.interactionCreate(modalSubmit(`vs:ms:rw:${id}`, { a: lv }, s));
    expect((await s.api.cfg('g1')).rewards.length).toBe(3);
    const fourth = modalSubmit('vs:ms:rw:r4', { a: '20' }, s); await s.handlers.interactionCreate(fourth);
    expect(fourth.follow[0].content).toContain('up to **3**'); expect((await s.api.cfg('g1')).rewards.length).toBe(3);
    const full = add(role('r5')); full.guild = s.guild; await s.handlers.interactionCreate(full);
    expect(full.replies[0].content).toContain('up to **3**');
    const del = comp('vs:rw:del', { values: ['10'], isButton: () => false }); await s.handlers.interactionCreate(del);
    expect((await s.api.cfg('g1')).rewards.map((r) => r.level)).toEqual([5, 15]);
  });
  test('premium-locked actions: open while the switch is off, locked for free servers when on', async () => {
    const off = await setup();
    const open = comp('vs:md:drops'); await off.handlers.interactionCreate(open);
    expect(open.modal).not.toBeNull();
    const on = await setup({ premiumOn: true });
    const locked = comp('vs:md:drops'); await on.handlers.interactionCreate(locked);
    expect(locked.modal).toBeNull(); expect(locked.replies[0].content).toContain('Premium');
    const sub = modalSubmit('vs:ms:drops', { a: '30', b: '10', c: '20', d: '2' }, on); await on.handlers.interactionCreate(sub);
    expect(sub.follow[0].content).toContain('Premium'); expect((await on.api.cfg('g1')).drops.everyMin).toBe(45);
    const sched = comp('vs:tg:sched'); await on.handlers.interactionCreate(sched);
    expect(sched.follow[0].content).toContain('Premium');
    const prem = await setup({ premiumOn: true, premiumGuild: true });
    const ok = modalSubmit('vs:ms:drops', { a: '30', b: '10', c: '20', d: '2' }, prem); await prem.handlers.interactionCreate(ok);
    expect((await prem.api.cfg('g1')).drops.everyMin).toBe(30);
  });

  test('rendered panels and modals serialize to valid Discord JSON (both languages)', async () => {
    const s = await setup();
    await s.api.update('g1', (c) => { c.announceChannel = 'tc'; c.ignoredChannels = ['v1', 'v2']; c.board.channelId = 'tc'; c.goal.hours = 5; c.rewards = [{ level: 3, roleId: '123456789012345678' }]; });
    for (const l of ['en', 'tr']) for (const sec of SECTIONS) {
      const p = await s.api.renderPanel('g1', sec, l);
      expect(() => p.components.forEach((r) => r.toJSON())).not.toThrow();
      expect(() => p.embeds[0].toJSON()).not.toThrow();
    }
    for (const l of ['en', 'tr']) for (const kind of ['tz', 'xp', 'lc', 'q1', 'q2', 'drops', 'happy', 'sched', 'goal']) {
      const i = comp(`vs:md:${kind}`); await s.handlers.interactionCreate(i);
      expect(i.modal).not.toBeNull();
      expect(() => i.modal.toJSON()).not.toThrow();
    }
  });
  test('board channel select and removal', async () => {
    const s = await setup();
    const sel = comp('vs:ch:board', { values: ['tc'], isButton: () => false, guild: s.guild }); await s.handlers.interactionCreate(sel);
    expect((await s.api.cfg('g1')).board.channelId).toBe('tc');
    const off = comp('vs:bd:off', { guild: s.guild }); await s.handlers.interactionCreate(off);
    expect((await s.api.cfg('g1')).board.channelId).toBeNull();
  });
});
