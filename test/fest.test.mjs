import { describe, expect, test } from 'bun:test';
import { MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import * as C from '../fest-core.mjs';
import { install, memoryStore, pgStore } from '../fest.mjs';

const V2 = MessageFlags.IsComponentsV2;
const D10 = Date.parse('2026-12-10T12:00:00Z'); // Dec 10, 15:00 in the default time zone (UTC+3)

/* ---- reading V2 payloads ---- */
const nodes = (p) => {
  const out = [];
  const walk = (n) => { if (!n) return; out.push(n); for (const c of n.components || []) walk(c); if (n.accessory) walk(n.accessory); };
  for (const c of p.components || []) walk(c.toJSON ? c.toJSON() : c);
  return out;
};
const texts = (p) => nodes(p).filter((n) => n.type === 10).map((n) => n.content).join('\n');
const buttons = (p) => nodes(p).filter((n) => n.type === 2);
const ids = (p) => buttons(p).map((b) => b.custom_id);
const btn = (p, id) => buttons(p).find((b) => b.custom_id === id);
const last = (a) => a[a.length - 1];

/* ---- fake Discord ---- */
function setup({ lang = 'en', rv = 0.5, start = D10, balance = 100000 } = {}) {
  const S = { T: start, rv, lang, handlers: {}, cmds: {}, pays: [], wallet: new Map(), chans: {}, edits: [], pinned: [], guild: null, members: {} };
  const chan = (id) => (S.chans[id] ||= {
    id, sent: [],
    send: async (p) => { const m = { id: `${id}-m${chan(id).sent.length}`, channelId: id, pin: async () => { S.pinned.push(id); } }; chan(id).sent.push(p); return m; },
    messages: { fetch: async (mid) => ({ edit: async (p) => { S.edits.push([mid, p]); } }) },
  });
  S.chan = chan;
  const bal = (u) => (S.wallet.has(u) ? S.wallet.get(u) : balance);
  const client = {
    on: (ev, fn) => { (S.handlers[ev] ||= []).push(fn); },
    channels: { fetch: async (id) => (id.startsWith('c') ? chan(id) : null) },
    user: { id: 'bot1' },
    guilds: { cache: new Map() },
  };
  const G = {
    client,
    def: (c) => { S.cmds[c.data.name] = c; },
    get: async () => S.lang,
    money: async (_g, n) => `$${n}`,
    pay: async (_g, u, n) => { S.pays.push([u, n]); S.wallet.set(u, bal(u) + n); },
    take: async (_g, u, n) => { if (bal(u) < n) return false; S.wallet.set(u, bal(u) - n); return true; },
  };
  S.paid = (u) => S.pays.filter(([x]) => x === u).reduce((a, [, n]) => a + n, 0);
  S.bal = bal;
  S.emit = async (ev, arg) => { for (const fn of S.handlers[ev] || []) await fn(arg); };
  S.install = async (opts = {}) => { S.fest = await install(G, { store: S.store || (S.store = memoryStore()), rng: () => S.rv, now: () => S.T, autoStart: false, ...opts }); return S.fest; };
  const user = (id, bot = false) => ({ id, bot, displayAvatarURL: () => `https://cdn.test/${id}.png` });
  S.user = user;
  S.msg = (uid, content = 'hello there', ch = 'c1', bot = false) => ({ guildId: 'g1', channelId: ch, channel: chan(ch), author: user(uid, bot), content });
  S.chat = async (uid, content, ch) => S.emit('messageCreate', S.msg(uid, content, ch));
  S.slash = (name, { uid = 'u1', opts = {}, admin = false } = {}) => {
    const calls = { defer: null, edits: [], follow: [], replies: [], deleted: false };
    const i = {
      guildId: 'g1', guild: S.guild, channelId: 'c1', channel: chan('c1'), user: user(uid), memberPermissions: { has: () => admin }, calls,
      options: { getUser: (n) => opts[n] ?? null, getString: (n) => opts[n] ?? null, getInteger: (n) => opts[n] ?? null },
      deferReply: async (o) => { calls.defer = o || {}; i.deferred = true; },
      editReply: async (p) => { calls.edits.push(p); },
      deleteReply: async () => { calls.deleted = true; },
      followUp: async (p) => { calls.follow.push(p); },
      reply: async (p) => { calls.replies.push(p); },
    };
    i.run = () => S.cmds[name].execute(i);
    return i;
  };
  S.click = (customId, { uid = 'u1', admin = false, values, menu = false } = {}) => {
    const calls = { edits: [], follow: [], replies: [], deferred: false };
    const i = {
      customId, guildId: 'g1', guild: S.guild, channelId: 'c1', channel: chan('c1'), user: user(uid), memberPermissions: { has: () => admin }, values, calls,
      isButton: () => !menu, isChannelSelectMenu: () => menu === 'channel', isStringSelectMenu: () => menu === 'string',
      deferUpdate: async () => { calls.deferred = true; i.deferred = true; },
      editReply: async (p) => { calls.edits.push(p); },
      followUp: async (p) => { calls.follow.push(p); },
      reply: async (p) => { calls.replies.push(p); i.replied = true; },
    };
    i.press = async () => { await S.emit('interactionCreate', i); return i; };
    return i;
  };
  /** A fake server: channels, roles and members that remember what the bot did to them. */
  S.makeGuild = ({ manageChannels = true, manageRoles = true } = {}) => {
    let n = 0;
    const channels = new Map(), roles = new Map();
    const memberOf = (uid) => (S.members[uid] ||= {
      id: uid,
      roles: {
        cache: new Map(),
        add: async (ids) => { for (const id of [].concat(ids)) S.members[uid].roles.cache.set(id, { id }); },
        remove: async (ids) => { for (const id of [].concat(ids)) S.members[uid].roles.cache.delete(id); },
      },
    });
    const guild = {
      id: 'g1', channels, roles,
      members: { me: { permissions: { has: (perm) => (perm === P.ManageChannels ? manageChannels : perm === P.ManageRoles ? manageRoles : false) } }, fetch: async (uid) => memberOf(uid) },
    };
    guild.channels = {
      cache: channels, fetch: async (id) => channels.get(id) ?? null,
      create: async (o) => { const c = Object.assign(chan(`c-new${++n}`), { name: o.name, type: o.type, parentId: o.parent ?? null, topic: o.topic, delete: async () => { channels.delete(c.id); } }); channels.set(c.id, c); return c; },
    };
    guild.roles = {
      cache: roles, fetch: async (id) => roles.get(id) ?? null,
      create: async (o) => { const r = { id: `r${++n}`, name: o.name, color: o.color, delete: async () => { roles.delete(r.id); } }; roles.set(r.id, r); return r; },
    };
    S.guild = guild; client.guilds.cache.set('g1', guild);
    return guild;
  };
  /** Open the hub and press a navigation button; returns the card shown. */
  S.panel = async (act, opts = {}) => { const i = await S.click(`fest:${opts.uid || 'u1'}:${act}`, opts).press(); return last(i.calls.edits); };
  return S;
}

describe('hub', () => {
  test('/fest is a private V2 card with navigation', async () => {
    const S = setup(); await S.install();
    const i = S.slash('fest'); await i.run();
    expect(i.calls.defer.flags).toBe(MessageFlags.Ephemeral);
    const p = last(i.calls.edits);
    expect(p.flags & V2).toBe(V2);
    const txt = texts(p);
    expect(txt).toContain('Winter Fest 2027');
    expect(txt).toContain('Level **0**');
    expect(txt).toContain('Advent door **10**');
    expect(txt).toContain('Daily quests');
    expect(txt).toContain('Giant Snowman');
    expect(txt).toContain('<t:'); // countdown
    expect(ids(p)).toEqual(['fest:u1:adv', 'fest:u1:q', 'fest:u1:team', 'fest:u1:top', 'fest:u1:wish', 'fest:u1:home']);
  });
  test('Turkish server gets Turkish text', async () => {
    const S = setup({ lang: 'tr' }); await S.install();
    const i = S.slash('fest'); await i.run();
    expect(texts(last(i.calls.edits))).toContain('Kış Festivali 2027');
  });
  test('admins also get the settings button', async () => {
    const S = setup(); await S.install();
    const i = S.slash('fest', { admin: true }); await i.run();
    expect(ids(last(i.calls.edits))).toContain('fest:u1:set');
  });
  test('somebody else\'s panel is refused', async () => {
    const S = setup(); await S.install();
    const i = await S.click('fest:u1:adv', { uid: 'u2' }).press();
    expect(i.calls.replies).toHaveLength(1);
    expect(texts(i.calls.replies[0])).toContain('belongs to someone else');
    expect(i.calls.edits).toHaveLength(0);
  });
  test('outside the season it says so and earning stops', async () => {
    const S = setup({ start: Date.parse('2027-02-01T12:00:00Z') }); await S.install();
    const i = S.slash('fest'); await i.run();
    expect(texts(last(i.calls.edits))).toContain('not running');
    await S.chat('u1', 'hello there');
    expect((await S.fest.userOf('g1', 'u1')).sp).toBe(0);
    const sb = S.slash('snowball', { opts: { user: S.user('u2') } }); await sb.run();
    expect(sb.calls.deleted).toBe(true);
    expect(texts(sb.calls.follow[0])).toContain('not running');
  });
});

describe('chatting', () => {
  test('a message earns SP, a second one right after does not, a later one does', async () => {
    const S = setup(); const f = await S.install();
    await S.chat('u1', 'hello there');
    expect((await f.userOf('g1', 'u1')).sp).toBe(6); // rng 0.5 -> 4 + floor(0.5*5)
    await S.chat('u1', 'another one');
    expect((await f.userOf('g1', 'u1')).sp).toBe(6);
    S.T += 46_000;
    await S.chat('u1', 'and one more');
    expect((await f.userOf('g1', 'u1')).sp).toBe(12);
  });
  test('bots, empty messages and DMs earn nothing', async () => {
    const S = setup(); const f = await S.install();
    await S.emit('messageCreate', S.msg('b1', 'beep', 'c1', true));
    await S.emit('messageCreate', { ...S.msg('u1', ''), content: '' });
    await S.emit('messageCreate', { ...S.msg('u1', 'dm'), guildId: null });
    expect((await f.userOf('g1', 'u1')).sp).toBe(0);
    expect((await f.userOf('g1', 'b1')).sp).toBe(0);
  });
  test('daily cap on chat SP', async () => {
    const S = setup({ rv: 0.99 }); const f = await S.install(); // 8 SP per message
    for (let k = 0; k < 80; k++) { S.T += 50_000; await S.chat('u1', 'chatting away'); }
    const u = await f.userOf('g1', 'u1');
    expect(u.chatSp).toBe(C.CHAT.dailyCap);
    expect(u.sp).toBe(C.CHAT.dailyCap);
    S.T += 24 * 3600_000; // next day
    await S.chat('u1', 'new day');
    expect((await f.userOf('g1', 'u1')).sp).toBe(C.CHAT.dailyCap + 8);
  });
  test('crossing 100 SP is level 1: coins are paid and the level-up is announced', async () => {
    const S = setup(); const f = await S.install();
    (await f.userOf('g1', 'u1')).sp = 97;
    await S.chat('u1', 'level me up');
    const u = await f.userOf('g1', 'u1');
    expect(u.lv).toBe(1);
    expect(S.paid('u1')).toBe(50);
    const a = last(S.chan('c1').sent);
    expect(texts(a)).toContain('level **1**');
    expect(texts(a)).toContain('<@u1>');
  });
  test('a new player joins the weakest team and counts for it', async () => {
    const S = setup(); const f = await S.install();
    const cfg = await f.cfgOf('g1');
    cfg.teams.santa = 500; cfg.teams.elf = 400; // frost is empty -> weakest
    await S.chat('u1', 'hi there');
    const u = await f.userOf('g1', 'u1');
    expect(u.team).toBe('frost');
    expect(cfg.teams.frost).toBe(6);
    expect(cfg.tn.frost).toBe(1);
  });
  test('chat quest counts messages at least 10 seconds apart', async () => {
    const S = setup(); const f = await S.install();
    await S.chat('u1', 'one'); await S.chat('u1', 'two');
    S.T += 11_000; await S.chat('u1', 'three');
    expect((await f.userOf('g1', 'u1')).q.chat).toBe(2);
  });
});

describe('advent calendar', () => {
  test('opening a door pays coins and SP, once a day', async () => {
    const S = setup(); const f = await S.install();
    let p = await S.panel('adv_open');
    const r = C.adventReward(10);
    expect(S.paid('u1')).toBe(r.coins);
    expect((await f.userOf('g1', 'u1')).sp).toBe(r.sp);
    expect(texts(p)).toContain('**Door 10** is open');
    expect(btn(p, 'fest:u1:adv_open').disabled).toBe(true);
    const before = S.paid('u1');
    p = await S.panel('adv_open');
    expect(S.paid('u1')).toBe(before);
    expect(texts(p)).toContain('already opened');
  });
  test('the grid shows opened, today, missed and locked doors', async () => {
    const S = setup(); await S.install();
    await S.panel('adv_open');
    const grid = texts(await S.panel('adv')).split('\n').filter((l) => /^[✅🎁⬛🔒]{8}$/u.test(l)).join('');
    const cells = [...grid];
    expect(cells).toHaveLength(32);
    expect(cells[9]).toBe('✅'); expect(cells[0]).toBe('⬛'); expect(cells[10]).toBe('🔒'); expect(cells[31]).toBe('🔒');
  });
  test('consecutive days build a streak with a bonus from day 3', async () => {
    const S = setup(); const f = await S.install();
    for (let d = 0; d < 3; d++) { await S.panel('adv_open'); S.T += 24 * 3600_000; }
    const u = await f.userOf('g1', 'u1');
    expect(u.adv.streak).toBe(3);
    expect(u.adv.opened).toEqual([10, 11, 12]);
    const bonus = C.adventStreakBonus(3);
    const levelCoins = [...Array(u.lv).keys()].reduce((a, k) => a + C.levelCoins(k + 1), 0);
    expect(S.paid('u1')).toBe(C.adventReward(10).coins + C.adventReward(11).coins + C.adventReward(12).coins + bonus.coins + levelCoins);
  });
  test('skipping a day resets the streak', async () => {
    const S = setup(); const f = await S.install();
    await S.panel('adv_open'); S.T += 48 * 3600_000; await S.panel('adv_open');
    expect((await f.userOf('g1', 'u1')).adv.streak).toBe(1);
  });
  test('Christmas pays triple and the Jan 1 door exists', async () => {
    const S = setup({ start: Date.parse('2026-12-25T12:00:00Z') }); await S.install();
    await S.panel('adv_open');
    expect(S.paid('u1')).toBeGreaterThanOrEqual(C.adventReward(25).coins);
    const S2 = setup({ start: Date.parse('2027-01-01T12:00:00Z') }); await S2.install();
    const p = await S2.panel('adv_open');
    expect(texts(p)).toContain('**Door 32** is open');
  });
  test('no door outside the calendar', async () => {
    const S = setup({ start: Date.parse('2027-01-05T12:00:00Z') }); await S.install();
    const p = await S.panel('adv');
    expect(texts(p)).toContain('There is no door today');
    expect(btn(p, 'fest:u1:adv_open').disabled).toBe(true);
  });
});

describe('daily quests', () => {
  test('claiming pays, the third claim adds the mega bonus, double claims do not pay twice', async () => {
    const S = setup(); const f = await S.install();
    const u = await f.userOf('g1', 'u1');
    await S.panel('q'); // roll the day
    const qs = C.dailyQuests('2026-12-10');
    for (const k of qs) u.q[k] = C.QUESTS[k].target;
    const p0 = await S.panel('q');
    expect(ids(p0).filter((x) => x.includes(':qc:'))).toHaveLength(3);
    let p = await S.panel(`qc:${qs[0]}`);
    expect(texts(p)).toContain('Quest complete');
    const afterOne = S.paid('u1');
    expect(afterOne).toBe(C.QUESTS[qs[0]].coins);
    await S.panel(`qc:${qs[0]}`);
    expect(S.paid('u1')).toBe(afterOne);
    await S.panel(`qc:${qs[1]}`);
    p = await S.panel(`qc:${qs[2]}`);
    expect(texts(p)).toContain('Mega bonus');
    const coins = qs.reduce((a, k) => a + C.QUESTS[k].coins, 0) + C.MEGA.coins;
    expect(S.paid('u1')).toBeGreaterThanOrEqual(coins); // plus any level-up coins
    expect((await f.userOf('g1', 'u1')).qm).toBe(true);
  });
  test('an unfinished quest cannot be claimed', async () => {
    const S = setup(); await S.install();
    const k = C.dailyQuests('2026-12-10')[0];
    const p = await S.panel(`qc:${k}`);
    expect(texts(p)).toContain('not finished');
    expect(S.paid('u1')).toBe(0);
  });
  test('quests reset on the next day', async () => {
    const S = setup(); const f = await S.install();
    const u = await f.userOf('g1', 'u1');
    await S.panel('q'); u.q.chat = 25; u.qc = ['chat'];
    S.T += 24 * 3600_000;
    await S.panel('q');
    expect(u.q).toEqual({}); expect(u.qc).toEqual([]);
  });
});

describe('teams', () => {
  test('joining, changing, the 24 hour lock', async () => {
    const S = setup(); const f = await S.install();
    let p = await S.panel('tj:santa');
    expect(texts(p)).toContain('You joined');
    const u = await f.userOf('g1', 'u1'), cfg = await f.cfgOf('g1');
    expect(u.team).toBe('santa'); expect(cfg.tn.santa).toBe(1);
    expect(btn(p, 'fest:u1:tj:santa').disabled).toBe(true);
    p = await S.panel('tj:frost');
    expect(texts(p)).toContain('You joined');
    expect(cfg.tn).toEqual({ santa: 0, elf: 0, frost: 1 });
    p = await S.panel('tj:elf');
    expect(texts(p)).toContain('change teams again');
    expect(u.team).toBe('frost');
    S.T += 25 * 3600_000;
    p = await S.panel('tj:elf');
    expect(u.team).toBe('elf');
    p = await S.panel('tj:elf');
    expect(texts(p)).toContain('already in that team');
  });
  test('the first automatic team does not use up the change', async () => {
    const S = setup(); const f = await S.install();
    await S.chat('u1', 'hi there');
    const first = (await f.userOf('g1', 'u1')).team;
    const other = C.TEAM_KEYS.find((k) => k !== first);
    const p = await S.panel(`tj:${other}`);
    expect(texts(p)).toContain('You joined');
  });
  test('SP counts for the team the player is in when it is earned', async () => {
    const S = setup(); const f = await S.install();
    await S.panel('tj:elf');
    await f.award('g1', 'u1', 30);
    await S.panel('tj:santa'); // locked for 24 hours
    S.T += 25 * 3600_000; await S.panel('tj:santa');
    await f.award('g1', 'u1', 10);
    const cfg = await f.cfgOf('g1');
    expect(cfg.teams.elf).toBe(30); expect(cfg.teams.santa).toBe(10);
  });
});

describe('snowballs', () => {
  const target = (S, id = 'u2', bot = false) => S.user(id, bot);
  test('a hit scores for both players and bumps the quest', async () => {
    const S = setup({ rv: 0.3 }); const f = await S.install(); // hit
    const i = S.slash('snowball', { opts: { user: target(S) } }); await i.run();
    const p = last(i.calls.edits);
    expect(p.flags & V2).toBe(V2);
    expect(texts(p)).toContain('<@u1>'); expect(texts(p)).toContain('<@u2>'); expect(texts(p)).toContain('Hits 1');
    const a = await f.userOf('g1', 'u1'), b = await f.userOf('g1', 'u2');
    expect(a.sb.hit).toBe(1); expect(b.sb.taken).toBe(1);
    expect(a.sp).toBe(C.SNOW_SP.hit); expect(b.sp).toBe(2);
  });
  test('each outcome behaves as described', async () => {
    const cases = { crit: [0.55, { hit: 1, taken: 0 }], miss: [0.7, { hit: 0, taken: 0 }], dodge: [0.85, { hit: 0, taken: 0 }], boomerang: [0.93, { hit: 0, taken: 1 }], grinch: [0.98, { hit: 0, taken: 0 }] };
    for (const [out, [rv, want]] of Object.entries(cases)) {
      const S = setup({ rv }); const f = await S.install();
      await S.slash('snowball', { opts: { user: target(S) } }).run();
      const a = await f.userOf('g1', 'u1');
      expect([out, a.sb.hit, a.sb.taken, a.sp]).toEqual([out, want.hit, want.taken, C.SNOW_SP[out]]);
    }
  });
  test('not at yourself, not at bots, with a cooldown', async () => {
    const S = setup({ rv: 0.3 }); await S.install();
    let i = S.slash('snowball', { opts: { user: S.user('u1') } }); await i.run();
    expect(i.calls.deleted).toBe(true); expect(texts(i.calls.follow[0])).toContain('yourself');
    i = S.slash('snowball', { opts: { user: target(S, 'b1', true) } }); await i.run();
    expect(texts(i.calls.follow[0])).toContain('Bots');
    i = S.slash('snowball', { opts: { user: target(S) } }); await i.run();
    expect(i.calls.deleted).toBe(false);
    i = S.slash('snowball', { opts: { user: target(S) } }); await i.run();
    expect(i.calls.deleted).toBe(true); expect(texts(i.calls.follow[0])).toContain('Wait');
    S.T += C.SNOWBALL.cooldownMs + 1;
    i = S.slash('snowball', { opts: { user: target(S) } }); await i.run();
    expect(i.calls.deleted).toBe(false);
  });
  test('daily SP limit from snowballs', async () => {
    const S = setup({ rv: 0.55 }); const f = await S.install(); // crit = 15 SP
    for (let k = 0; k < 20; k++) { S.T += C.SNOWBALL.cooldownMs + 1; await S.slash('snowball', { opts: { user: target(S) } }).run(); }
    const a = await f.userOf('g1', 'u1');
    expect(a.sb.sp).toBe(C.SNOWBALL.dailySpCap);
    expect(a.sb.thrown).toBe(20);
    S.T += C.SNOWBALL.cooldownMs + 1;
    const i = S.slash('snowball', { opts: { user: target(S) } }); await i.run();
    expect(texts(last(i.calls.edits))).toContain('no SP left today');
    expect((await f.userOf('g1', 'u1')).sp).toBe(C.SNOWBALL.dailySpCap);
  });
  test('the snowball quest progresses on days that have it', async () => {
    const day = [...Array(28).keys()].map((k) => `2026-12-${String(k + 1).padStart(2, '0')}`).find((d) => C.dailyQuests(d).includes('snow'));
    const S = setup({ start: Date.parse(`${day}T12:00:00Z`), rv: 0.3 }); const f = await S.install();
    for (let k = 0; k < 4; k++) { S.T += C.SNOWBALL.cooldownMs + 1; await S.slash('snowball', { opts: { user: target(S) } }).run(); }
    expect((await f.userOf('g1', 'u1')).q.snow).toBe(C.QUESTS.snow.target); // stops at the target
  });
});

describe('gifts', () => {
  test('coins move with a 5 percent winter tax and the giver earns SP', async () => {
    const S = setup(); const f = await S.install();
    const i = S.slash('gift', { opts: { user: S.user('u2'), amount: 1000, message: 'happy new year' } }); await i.run();
    expect(S.bal('u1')).toBe(100000 - 1000);
    expect(S.bal('u2')).toBe(100000 + 950);
    const txt = texts(last(i.calls.edits));
    expect(txt).toContain('<@u1>'); expect(txt).toContain('<@u2>'); expect(txt).toContain('950'); expect(txt).toContain('happy new year');
    expect(texts(last(i.calls.edits))).toContain('50 coins melted');
    expect((await f.userOf('g1', 'u1')).sp).toBe(40);
    expect((await f.userOf('g1', 'u1')).gift.sum).toBe(1000);
  });
  test('refuses when poor, to yourself and to bots, takes nothing', async () => {
    const S = setup({ balance: 50 }); await S.install();
    let i = S.slash('gift', { opts: { user: S.user('u2'), amount: 100 } }); await i.run();
    expect(texts(i.calls.follow[0])).toContain('enough coins'); expect(i.calls.deleted).toBe(true);
    i = S.slash('gift', { opts: { user: S.user('u1'), amount: 10 } }); await i.run();
    expect(texts(i.calls.follow[0])).toContain('yourself');
    i = S.slash('gift', { opts: { user: S.user('b1', true), amount: 10 } }); await i.run();
    expect(texts(i.calls.follow[0])).toContain('pockets');
    expect(S.bal('u1')).toBe(50); expect(S.pays).toHaveLength(0);
  });
  test('SP is only paid for the first five gifts of the day', async () => {
    const S = setup(); const f = await S.install();
    for (let k = 0; k < 7; k++) await S.slash('gift', { opts: { user: S.user('u2'), amount: 100 } }).run();
    const u = await f.userOf('g1', 'u1');
    expect(u.gift.n).toBe(5);
    expect(u.sp).toBe(5 * 5);
  });
  test('when paying the friend fails, the giver gets everything back', async () => {
    const S = setup();
    let calls = 0;
    await install({
      client: { on: (ev, fn) => { (S.handlers[ev] ||= []).push(fn); }, channels: { fetch: async () => null } },
      def: (c) => { S.cmds[c.data.name] = c; }, get: async () => 'en',
      take: async () => true,
      pay: async (_g, u, n) => { calls++; if (u === 'u2') throw new Error('boom'); S.pays.push([u, n]); },
    }, { store: memoryStore(), rng: () => 0.5, now: () => S.T, autoStart: false });
    const i = S.slash('gift', { opts: { user: S.user('u2'), amount: 200 } }); await i.run();
    expect(i.calls.deleted).toBe(true);
    expect(texts(i.calls.follow[0])).toContain('No coins were taken');
    expect(S.pays).toEqual([['u1', 200]]);
    expect(calls).toBe(2);
  });
});

describe('wishes', () => {
  test('one wish per player, others can like it once and the author earns SP', async () => {
    const S = setup(); const f = await S.install();
    let i = S.slash('wish', { opts: { text: '  peace   and\nsnow  ' } }); await i.run();
    const p = last(i.calls.edits);
    expect(texts(p)).toContain('> peace and snow');
    expect(ids(p)).toEqual(['fest:like:u1']);
    expect((await f.userOf('g1', 'u1')).sp).toBe(10);
    i = S.slash('wish', { opts: { text: 'again' } }); await i.run();
    expect(i.calls.deleted).toBe(true); expect(texts(i.calls.follow[0])).toContain('already made your wish');
    // likes
    let c = await S.click('fest:like:u1', { uid: 'u2' }).press();
    expect(last(c.calls.edits).components).toBeTruthy();
    expect(btn(last(c.calls.edits), 'fest:like:u1').label).toBe('1');
    expect((await f.userOf('g1', 'u1')).sp).toBe(10 + C.WISH.likeSp);
    c = await S.click('fest:like:u1', { uid: 'u2' }).press();
    expect(texts(c.calls.replies[0])).toContain('already liked');
    c = await S.click('fest:like:u1', { uid: 'u1' }).press();
    expect(texts(c.calls.replies[0])).toContain('own wish');
    c = await S.click('fest:like:u9', { uid: 'u2' }).press();
    expect(texts(c.calls.replies[0])).toContain('gone');
  });
  test('likes stop paying after the cap', async () => {
    const S = setup(); const f = await S.install();
    await S.slash('wish', { opts: { text: 'a wish' } }).run();
    for (let k = 0; k < C.WISH.likeCapPerWish + 5; k++) await S.click('fest:like:u1', { uid: `l${k}` }).press();
    expect((await f.userOf('g1', 'u1')).sp).toBe(10 + C.WISH.likeCapPerWish * C.WISH.likeSp);
  });
  test('the wishes view lists the best wishes first', async () => {
    const S = setup(); await S.install();
    await S.slash('wish', { opts: { text: 'first wish' }, uid: 'u1' }).run();
    await S.slash('wish', { opts: { text: 'second wish' }, uid: 'u2' }).run();
    await S.click('fest:like:u2', { uid: 'u3' }).press();
    const txt = texts(await S.panel('wish'));
    expect(txt.indexOf('second wish')).toBeLessThan(txt.indexOf('first wish'));
    expect(txt).toContain('**1** ❤️');
  });
});

describe('gift drops', () => {
  const chatty = async (S, n = 8, ch = 'c1') => { for (let k = 0; k < n; k++) { S.T += 1000; await S.chat(k % 2 ? 'u2' : 'u1', 'hello everyone', ch); } };
  test('drops only fall in channels with real conversation', async () => {
    const S = setup(); const f = await S.install();
    for (let k = 0; k < 8; k++) { S.T += 1000; await S.chat('u1', 'talking to myself', 'c1'); } // one person only
    const cfg = await f.cfgOf('g1');
    await f.tick(); // sets the first schedule
    cfg.nextDrop = S.T - 1;
    await f.tick();
    expect(S.chan('c1').sent.filter((p) => ids(p).some((x) => x.startsWith('fest:drop:')))).toHaveLength(0);
  });
  test('a drop appears, the first click wins, the second is too late', async () => {
    const S = setup(); const f = await S.install();
    await chatty(S);
    const cfg = await f.cfgOf('g1');
    await f.tick(); expect(cfg.nextDrop).toBeGreaterThan(S.T);
    cfg.nextDrop = S.T - 1;
    await f.tick();
    const msgs = S.chan('c1').sent.filter((p) => ids(p).some((x) => x.startsWith('fest:drop:')));
    expect(msgs).toHaveLength(1);
    expect(cfg.nextDrop).toBeGreaterThan(S.T + 25 * 60_000);
    const id = ids(msgs[0])[0];
    const a = await S.click(id, { uid: 'u3' }).press();
    expect(texts(last(a.calls.edits))).toContain('<@u3>');
    expect(S.paid('u3')).toBeGreaterThanOrEqual(30);
    expect((await f.userOf('g1', 'u3')).sp).toBe(20); // common gift
    const b = await S.click(id, { uid: 'u4' }).press();
    expect(texts(b.calls.replies[0])).toContain('Too slow');
    expect(S.paid('u4')).toBe(0);
  });
  test('an unclaimed gift melts', async () => {
    const S = setup(); const f = await S.install();
    await chatty(S);
    const cfg = await f.cfgOf('g1');
    await f.tick(); cfg.nextDrop = S.T - 1; await f.tick();
    const id = ids(S.chan('c1').sent.find((p) => ids(p).some((x) => x.startsWith('fest:drop:'))))[0];
    S.T += C.DROP.lifeMs + 1000;
    await f.tick();
    expect(texts(last(S.edits)[1])).toContain('melted');
    const a = await S.click(id, { uid: 'u3' }).press();
    expect(texts(a.calls.replies[0])).toContain('melted');
    expect(S.paid('u3')).toBe(0);
  });
  test('drops can be switched off and use the chosen channel', async () => {
    const S = setup(); const f = await S.install();
    await chatty(S);
    const cfg = await f.cfgOf('g1');
    cfg.drops = false; await f.tick(); cfg.nextDrop = S.T - 1; await f.tick();
    expect(S.chan('c1').sent.some((p) => ids(p).some((x) => x.startsWith('fest:drop:')))).toBe(false);
    cfg.drops = true; cfg.channelId = 'c9'; cfg.nextDrop = S.T - 1; await f.tick();
    expect(S.chan('c9').sent).toHaveLength(1);
  });
  test('the drop quest and level-ups come with the claim', async () => {
    const S = setup({ rv: 0.01 }); const f = await S.install(); // legendary
    await chatty(S);
    const id = await f.sendDrop('g1', 'c1');
    (await f.userOf('g1', 'u3')).sp = 0;
    const a = await S.click(`fest:drop:${id}`, { uid: 'u3' }).press();
    const txt = texts(last(a.calls.edits));
    expect(txt).toContain('legendary');
    expect((await f.userOf('g1', 'u3')).sp).toBe(200);
    expect(txt).toContain('Level up');
  });
});

describe('fireworks at midnight', () => {
  const NY = C.newYearAt(3);
  test('they start at midnight, launches are limited per player, the top 3 are paid', async () => {
    const S = setup({ start: NY - 60_000 }); const f = await S.install();
    await S.chat('u1', 'almost midnight');
    await f.tick();
    expect(S.chan('c1').sent.some((p) => ids(p).includes('fest:fw'))).toBe(false);
    S.T = NY + 1000;
    await f.tick();
    const card = S.chan('c1').sent.find((p) => ids(p).includes('fest:fw'));
    expect(texts(card)).toContain('HAPPY NEW YEAR 2027');
    await f.tick();
    expect(S.chan('c1').sent.filter((p) => ids(p).includes('fest:fw'))).toHaveLength(1); // only once
    let a = await S.click('fest:fw', { uid: 'u1' }).press();
    expect(texts(a.calls.replies[0])).toContain(`+${C.FIREWORKS.sp} SP`);
    a = await S.click('fest:fw', { uid: 'u1' }).press();
    expect(texts(a.calls.replies[0])).toContain('Reloading');
    for (let k = 0; k < 3; k++) { S.T += C.FIREWORKS.perUserCooldownMs; await S.click('fest:fw', { uid: 'u1' }).press(); }
    S.T += C.FIREWORKS.perUserCooldownMs; await S.click('fest:fw', { uid: 'u2' }).press();
    const cfg = await f.cfgOf('g1');
    expect(cfg.fw.counts).toEqual({ u1: 4, u2: 1 });
    const spBefore = (await f.userOf('g1', 'u1')).sp;
    expect(spBefore).toBeGreaterThanOrEqual(4 * C.FIREWORKS.sp);
    const paid1 = S.paid('u1'), paid2 = S.paid('u2');
    S.T += C.FIREWORKS.durationMs;
    await f.tick();
    expect(S.paid('u1') - paid1).toBe(C.FIREWORKS.bonusTop[0]);
    expect(S.paid('u2') - paid2).toBe(C.FIREWORKS.bonusTop[1]);
    expect(cfg.fw.done).toBe(true);
    expect(texts(last(S.edits)[1])).toContain('What a show');
    const late = await S.click('fest:fw', { uid: 'u3' }).press();
    expect(texts(late.calls.replies[0])).toContain('over');
  });
  test('a bot that wakes up a day late does not start a show', async () => {
    const S = setup({ start: NY + 7 * 3600_000 }); const f = await S.install();
    await S.chat('u1', 'good morning');
    await f.tick();
    expect(S.chan('c1').sent.some((p) => ids(p).includes('fest:fw'))).toBe(false);
  });
  test('the time zone setting moves midnight', async () => {
    const S = setup({ start: C.newYearAt(4) + 5000 }); const f = await S.install();
    await S.chat('u1', 'hello there');
    const cfg = await f.cfgOf('g1'); cfg.tz = 4;
    await f.tick();
    expect(S.chan('c1').sent.some((p) => ids(p).includes('fest:fw'))).toBe(true);
  });
});

describe('giant snowman', () => {
  test('finishing a part pays everyone who helped and announces it once', async () => {
    const S = setup(); const f = await S.install();
    await f.award('g1', 'u1', 300); await f.award('g1', 'u2', 300); await f.award('g1', 'u3', 300);
    const before = ['u1', 'u2', 'u3'].map((u) => S.paid(u));
    await f.award('g1', 'u3', 100, { channel: S.chan('c1') }); // 1000 SP = 100 snow
    await f.idle();
    const cfg = await f.cfgOf('g1');
    expect(cfg.stages).toBe(1);
    const stage = C.SNOWMAN[0];
    for (const [k, u] of ['u1', 'u2', 'u3'].entries()) expect(S.paid(u) - before[k]).toBeGreaterThanOrEqual(stage.coins);
    const cards = S.chan('c1').sent.filter((p) => texts(p).includes('Giant Snowman grows'));
    expect(cards).toHaveLength(1);
    expect(texts(cards[0])).toContain('the base');
    await f.award('g1', 'u1', 5);
    await f.idle();
    expect(cfg.stages).toBe(1);
  });
  test('a big jump can finish several parts at once', async () => {
    const S = setup(); const f = await S.install();
    await f.award('g1', 'u1', 8000, { channel: S.chan('c1') });
    await f.idle();
    expect((await f.cfgOf('g1')).stages).toBe(3); // 800 snow: base, belly and head
    expect(S.chan('c1').sent.filter((p) => texts(p).includes('Giant Snowman grows'))).toHaveLength(3);
  });
});

describe('leaderboards', () => {
  test('SP ranking, teams, snowballs and generosity', async () => {
    const S = setup(); const f = await S.install();
    await f.award('g1', 'u1', 50); await f.award('g1', 'u2', 300); await f.award('g1', 'u3', 120);
    let txt = texts(await S.panel('top:sp'));
    expect(txt.indexOf('<@u2>')).toBeLessThan(txt.indexOf('<@u3>'));
    expect(txt.indexOf('<@u3>')).toBeLessThan(txt.indexOf('<@u1>'));
    expect(txt).toContain('Lv 2');
    txt = texts(await S.panel('top:team'));
    expect(txt).toContain('Team');
    expect(texts(await S.panel('top:snow'))).toContain('Nobody here yet');
    (await f.userOf('g1', 'u1')).sb.hit = 3; (await f.userOf('g1', 'u2')).sb.hit = 7; f.cache.get('g1|u:u1').dirty = true; f.cache.get('g1|u:u2').dirty = true;
    txt = texts(await S.panel('top:snow'));
    expect(txt.indexOf('<@u2>')).toBeLessThan(txt.indexOf('<@u1>'));
    (await f.userOf('g1', 'u3')).gift.sum = 900; f.cache.get('g1|u:u3').dirty = true;
    expect(texts(await S.panel('top:gift'))).toContain('900');
  });
});

describe('settings', () => {
  test('only admins can open or change them', async () => {
    const S = setup(); const f = await S.install();
    const i = await S.click('fest:u1:set').press();
    expect(texts(i.calls.follow[0])).toContain('Manage Server');
    const j = await S.click('fest:u1:st:enabled').press();
    expect(texts(j.calls.follow[0])).toContain('Manage Server');
    expect((await f.cfgOf('g1')).enabled).toBe(true);
  });
  test('an admin can turn the festival off, pick the channel and the time zone', async () => {
    const S = setup(); const f = await S.install();
    let p = await S.panel('set', { admin: true });
    expect(texts(p)).toContain('UTC+3');
    p = await S.panel('st:drops', { admin: true });
    expect((await f.cfgOf('g1')).drops).toBe(false);
    const ch = await S.click('fest:u1:ch', { admin: true, values: ['c5'], menu: 'channel' }).press();
    expect((await f.cfgOf('g1')).channelId).toBe('c5');
    expect(texts(last(ch.calls.edits))).toContain('<#c5>');
    await S.click('fest:u1:tz', { admin: true, values: ['4'], menu: 'string' }).press();
    expect((await f.cfgOf('g1')).tz).toBe(4);
    await S.click('fest:u1:tz', { admin: true, values: ['99'], menu: 'string' }).press();
    expect((await f.cfgOf('g1')).tz).toBe(4);
    await S.panel('chclear', { admin: true });
    expect((await f.cfgOf('g1')).channelId).toBeNull();
    await S.panel('st:enabled', { admin: true });
    await S.chat('u1', 'hello there');
    expect((await f.userOf('g1', 'u1')).sp).toBe(0);
    const hub = await S.panel('home');
    expect(texts(hub)).toContain('turned the festival off');
  });
  test('the test drop button posts a gift in the current channel', async () => {
    const S = setup(); await S.install();
    const p = await S.panel('drop', { admin: true });
    expect(texts(p)).toContain('Gift sent');
    expect(S.chan('c1').sent.some((x) => ids(x).some((y) => y.startsWith('fest:drop:')))).toBe(true);
  });
});

describe('storage', () => {
  test('data is written behind and survives a restart', async () => {
    const S = setup(); const f = await S.install();
    await S.chat('u1', 'hello there');
    expect(S.store._size()).toBe(0); // nothing written yet
    await f.flush();
    expect(S.store._size()).toBeGreaterThan(0);
    const S2 = setup(); S2.store = S.store; S2.T = S.T + 60_000;
    const f2 = await S2.install();
    const u = await f2.userOf('g1', 'u1');
    expect(u.sp).toBe(6); expect(u.team).toBeTruthy();
    expect((await f2.cfgOf('g1')).teams[u.team]).toBe(6);
  });
  test('two things happening at once on a cold user do not lose points', async () => {
    const S = setup(); const f = await S.install();
    await Promise.all([f.award('g1', 'u1', 5), f.award('g1', 'u1', 7), f.award('g1', 'u1', 11)]);
    expect((await f.userOf('g1', 'u1')).sp).toBe(23);
  });
  test('the Postgres store speaks plain SQL', async () => {
    const q = [];
    const sql = async (strings, ...vals) => { q.push([strings.join('?'), vals]); return []; };
    const pg = pgStore(sql);
    await pg.init(); await pg.set('g1', 'u:1', { sp: 3 }); expect(await pg.get('g1', 'u:1')).toBeNull(); await pg.list('g1', 'u:');
    expect(q[0][0]).toContain('CREATE TABLE IF NOT EXISTS fest_kv');
    expect(q[1][0]).toContain('ON CONFLICT (guild_id, key) DO UPDATE');
    expect(q[1][1]).toEqual(['g1', 'u:1', '{"sp":3}']);
    expect(q[3][1]).toEqual(['g1', 'u:%']);
  });
});

describe('everything serializes for Discord', () => {
  test('every view in both languages is a valid V2 payload and stays under the text limit', async () => {
    for (const lang of ['en', 'tr']) {
      const S = setup({ lang }); const f = await S.install();
      await f.award('g1', 'u1', 2000);
      await S.slash('wish', { opts: { text: 'x'.repeat(140) } }).run();
      const acts = ['home', 'adv', 'adv_open', 'q', 'team', 'top', 'top:team', 'top:snow', 'top:gift', 'wish', 'set', 'tj:elf'];
      for (const act of acts) {
        const p = await S.panel(act, { admin: true });
        expect(p.flags & V2).toBe(V2);
        expect(texts(p).length).toBeLessThanOrEqual(4000);
        for (const b of buttons(p)) { expect(b.label.length).toBeLessThanOrEqual(80); expect(b.custom_id.length).toBeLessThanOrEqual(100); }
        for (const n of nodes(p)) if (n.custom_id) expect(n.custom_id.length).toBeLessThanOrEqual(100);
      }
    }
  });
  test('the slash commands are valid command definitions', async () => {
    const S = setup(); await S.install();
    for (const c of Object.values(S.cmds)) {
      const j = c.data.toJSON();
      expect(j.description.length).toBeLessThanOrEqual(100);
      for (const o of j.options || []) expect(o.description.length).toBeLessThanOrEqual(100);
    }
  });
});

describe('festival mode: setup and restore', () => {
  const NEXT_YEAR_DAY = Date.parse('2027-01-11T12:00:00Z');
  test('the setup page is for admins and starts "off"', async () => {
    const S = setup(); await S.install(); S.makeGuild();
    const hub = await S.slash('fest', { admin: true }); await hub.run();
    expect(ids(last(hub.calls.edits))).toContain('fest:u1:setup');
    const user = S.slash('fest'); await user.run();
    expect(ids(last(user.calls.edits))).not.toContain('fest:u1:setup');
    const p = await S.panel('setup', { admin: true });
    expect(texts(p)).toContain('Festival Mode is **off**');
    expect(btn(p, 'fest:u1:sp_run').label).toBe('Set up');
    expect(btn(p, 'fest:u1:sp_ask').disabled).toBe(true);
    const i = await S.click('fest:u1:sp_run').press(); // not an admin
    expect(texts(i.calls.follow[0])).toContain('Manage Server');
    expect(S.guild.roles.cache.size).toBe(0);
  });
  test('one tap creates the category, the channel, 3 team roles and 9 title roles and turns the mode on', async () => {
    const S = setup(); const f = await S.install(); const g = S.makeGuild();
    const p = await S.panel('sp_run', { admin: true });
    expect(g.roles.cache.size).toBe(12);
    expect(g.channels.cache.size).toBe(2);
    const [cat, ch] = [...g.channels.cache.values()];
    expect(cat.name).toContain('Winter Fest'); expect(ch.parentId).toBe(cat.id);
    const cfg = await f.cfgOf('g1');
    expect(cfg.channelId).toBe(ch.id);
    expect(cfg.setup.channelId).toBe(ch.id);
    expect(texts(ch.sent[0])).toContain('Welcome to Winter Fest 2027');
    expect(S.pinned).toContain(ch.id);
    const names = [...g.roles.cache.values()].map((r) => r.name);
    expect(names).toContain('🎅 Team Santa'); expect(names).toContain('❄️ Snowflake'); expect(names).toContain('🎆 New Year Legend');
    expect(texts(p)).toContain('Festival channel ready'); expect(texts(p)).toContain('12 roles ready');
    expect(texts(p)).toContain('Festival Mode is **on**'); expect(texts(p)).toContain('Team roles: **3/3**'); expect(texts(p)).toContain('Title roles: **9/9**');
    expect(btn(p, 'fest:u1:sp_run').label).toBe('Repair');
    expect(texts(await S.panel('home', { admin: true }))).toContain('Festival Mode is on');
  });
  test('Turkish servers get Turkish role names', async () => {
    const S = setup({ lang: 'tr' }); await S.install(); const g = S.makeGuild();
    await S.panel('sp_run', { admin: true });
    expect([...g.roles.cache.values()].map((r) => r.name)).toContain('❄️ Kar Tanesi');
  });
  test('running it again repairs instead of duplicating', async () => {
    const S = setup(); const f = await S.install(); const g = S.makeGuild();
    await S.panel('sp_run', { admin: true });
    await S.panel('sp_run', { admin: true });
    expect(g.roles.cache.size).toBe(12); expect(g.channels.cache.size).toBe(2);
    const gone = (await f.cfgOf('g1')).setup.titleRoles['10'];
    g.roles.cache.delete(gone);
    const p = await S.panel('sp_run', { admin: true });
    expect(g.roles.cache.size).toBe(12);
    expect(texts(p)).toContain('12 roles ready');
  });
  test('missing permissions are explained and the mode still turns on', async () => {
    const S = setup(); const f = await S.install(); const g = S.makeGuild({ manageRoles: false });
    let p = await S.panel('sp_run', { admin: true });
    expect(g.roles.cache.size).toBe(0); expect(g.channels.cache.size).toBe(2);
    expect(texts(p)).toContain('Manage Roles'); expect(texts(p)).toContain('Festival Mode is on');
    const S2 = setup(); await S2.install(); const g2 = S2.makeGuild({ manageChannels: false });
    p = await S2.panel('sp_run', { admin: true });
    expect(g2.channels.cache.size).toBe(0); expect(g2.roles.cache.size).toBe(12);
    expect(texts(p)).toContain('Manage Channels');
    expect((await f.cfgOf('g1')).setup).toBeTruthy();
  });
  test('players get their team and title roles, and they follow level-ups and team changes', async () => {
    const S = setup(); const f = await S.install(); const g = S.makeGuild();
    await f.award('g1', 'u1', 300); // already playing before the setup
    await S.panel('sp_run', { admin: true }); await f.idle();
    const S_ = (await f.cfgOf('g1')).setup;
    const has = (uid) => [...S.members[uid].roles.cache.keys()];
    expect(has('u1')).toContain(S_.titleRoles['1']);
    expect(has('u1')).toContain(S_.teamRoles[(await f.userOf('g1', 'u1')).team]);
    await S.panel('tj:santa', { uid: 'u2' }); await f.idle();
    expect(has('u2')).toEqual([S_.teamRoles.santa]);
    await f.award('g1', 'u2', 600); await f.idle(); // level 4 -> Snowflake
    expect(has('u2')).toContain(S_.titleRoles['1']);
    await f.award('g1', 'u2', 200); await f.idle(); // level 5 -> Snowball replaces Snowflake
    expect(has('u2')).toContain(S_.titleRoles['5']); expect(has('u2')).not.toContain(S_.titleRoles['1']);
    S.T += 25 * 3600_000; await S.panel('tj:frost', { uid: 'u2' }); await f.idle();
    expect(has('u2')).toContain(S_.teamRoles.frost); expect(has('u2')).not.toContain(S_.teamRoles.santa);
    expect(has('u2')).toHaveLength(2);
  });
  test('while the mode is on /profile shows the festival level, and only then', async () => {
    const S = setup(); const f = await S.install(); S.makeGuild();
    await f.award('g1', 'u1', 300); await f.award('g1', 'u2', 900);
    expect(await f.profileInfo('g1', 'u1')).toBeNull();
    await S.panel('sp_run', { admin: true });
    const a = await f.profileInfo('g1', 'u1'), b = await f.profileInfo('g1', 'u2');
    expect(a.level).toBe(2); expect(a.sp).toBe(300); expect(a.rank).toBe(2); expect(b.rank).toBe(1);
    expect(a.into).toBe(75); expect(a.need).toBe(150); expect(a.frac).toBeCloseTo(0.5);
    expect(a.title.en).toBe('Snowflake'); expect(a.title.tr).toBe('Kar Tanesi');
    const fresh = await f.profileInfo('g1', 'u9');
    expect(fresh.level).toBe(0); expect(fresh.sp).toBe(0);
    // the festival is over -> normal level again, even though the setup was never restored by hand
    S.T = NEXT_YEAR_DAY;
    expect(await f.profileInfo('g1', 'u1')).toBeNull();
  });
  test('restore asks first, then removes everything it created and brings the normal level back', async () => {
    const S = setup(); const f = await S.install(); const g = S.makeGuild();
    const cfg = await f.cfgOf('g1'); cfg.channelId = 'c7'; // a drop channel the admin had picked before
    await f.award('g1', 'u1', 300);
    await S.panel('sp_run', { admin: true }); await f.idle();
    expect(cfg.channelId).not.toBe('c7');
    let p = await S.panel('sp_ask', { admin: true });
    expect(texts(p)).toContain('Restore the normal levels?');
    expect(g.roles.cache.size).toBe(12); expect(g.channels.cache.size).toBe(2); // nothing happened yet
    p = await S.panel('sp_yes', { admin: true });
    expect(g.roles.cache.size).toBe(0); expect(g.channels.cache.size).toBe(0);
    expect(texts(p)).toContain('12 roles'); expect(texts(p)).toContain('2 channels'); expect(texts(p)).toContain('Festival Mode is **off**');
    expect(cfg.setup).toBeNull(); expect(cfg.channelId).toBe('c7');
    expect(await f.profileInfo('g1', 'u1')).toBeNull();
    expect((await f.userOf('g1', 'u1')).sp).toBe(300); // points are never deleted
    expect(texts(await S.panel('home', { admin: true }))).not.toContain('Festival Mode is on');
    p = await S.panel('sp_yes', { admin: true });
    expect(texts(p)).toContain('Nothing to restore');
  });
  test('a new setup after a restore gets fresh roles for everybody', async () => {
    const S = setup(); const f = await S.install(); S.makeGuild();
    await f.award('g1', 'u1', 300);
    await S.panel('sp_run', { admin: true }); await f.idle();
    await S.panel('sp_yes', { admin: true });
    S.members.u1.roles.cache.clear();
    await S.panel('sp_run', { admin: true }); await f.idle();
    expect(S.members.u1.roles.cache.size).toBe(2);
  });
  test('after Jan 10 it ends by itself: thanks, winners, roles removed, normal levels back, channel kept', async () => {
    const S = setup(); const f = await S.install(); const g = S.makeGuild();
    await f.award('g1', 'u1', 500); await f.award('g1', 'u2', 300);
    await S.panel('sp_run', { admin: true }); await f.idle();
    const ch = [...g.channels.cache.values()][1];
    const cfg = await f.cfgOf('g1');
    S.T = NEXT_YEAR_DAY;
    await f.tick();
    const bye = last(ch.sent);
    expect(texts(bye)).toContain('Winter Fest is over');
    expect(texts(bye)).toContain('Winning team'); expect(texts(bye)).toContain('<@u1>');
    expect(texts(bye)).toContain('festival roles were removed');
    expect(g.roles.cache.size).toBe(0); expect(g.channels.cache.size).toBe(2);
    expect(cfg.setup).toBeNull(); expect(cfg.ended).toBe(true);
    const n = ch.sent.length;
    await f.tick();
    expect(ch.sent).toHaveLength(n); // only once
    await S.chat('u1', 'back to normal'); // no SP any more
    expect((await f.userOf('g1', 'u1')).sp).toBe(500);
  });
  test('a server that never played gets no goodbye', async () => {
    const S = setup({ start: NEXT_YEAR_DAY }); const f = await S.install();
    await S.chat('u1', 'hello there');
    await f.tick();
    expect(S.chan('c1').sent).toHaveLength(0);
  });
  test('the setup pages are valid V2 payloads in both languages', async () => {
    for (const lang of ['en', 'tr']) {
      const S = setup({ lang }); await S.install(); S.makeGuild();
      for (const act of ['setup', 'sp_run', 'sp_ask', 'setup']) {
        const p = await S.panel(act, { admin: true });
        expect(p.flags & V2).toBe(V2);
        expect(texts(p).length).toBeLessThanOrEqual(4000);
        for (const b of buttons(p)) expect(b.label.length).toBeLessThanOrEqual(80);
      }
    }
  });
});

describe('commands', () => {
  test('the four commands are registered as slash-only', async () => {
    const S = setup(); await S.install();
    expect(Object.keys(S.cmds).sort()).toEqual(['fest', 'gift', 'snowball', 'wish']);
    for (const c of Object.values(S.cmds)) expect(c.slashOnly).toBe(true);
  });
});
