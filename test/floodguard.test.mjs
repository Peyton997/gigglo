import { describe, expect, test } from 'bun:test';
import { ChannelType, MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import { DEFAULTS, EXEMPT_HOLD_MS, HOLD_MS, LIMITS, MAX_RULES, TEXTS, createTracker, fmtDur, install, isTextOnly, memoryStore, normCfg, normRule, pgStore, t } from '../floodguard.mjs';

const V2 = MessageFlags.IsComponentsV2;
const nodes = (p) => {
  const out = [];
  const walk = (n) => { if (!n) return; out.push(n); for (const c of n.components || []) walk(c); if (n.accessory) walk(n.accessory); };
  for (const c of p.components || []) walk(c.toJSON ? c.toJSON() : c);
  return out;
};
const texts = (p) => nodes(p).filter((n) => n.type === 10).map((n) => n.content).join('\n');
const last = (a) => a[a.length - 1];

const WALL = '1000000000000001', ART = '1000000000000002', LOGCH = '1000000000000003', CHAT = '1000000000000004';

/* ---- fake Discord ---- */
function setup({ lang = 'en', store = memoryStore(), botPerms = [P.ModerateMembers, P.ManageMessages] } = {}) {
  const S = { T: 1_000_000, lang, handlers: {}, cmds: {}, sent: {}, timeouts: [], deleted: [], notices: [], store, closed: [] };
  const me = { permissions: { has: (p) => botPerms.includes(p) } };
  const sendTo = (id) => async (p) => { (S.sent[id] ||= []).push(p); return { id: `n${(S.sent[id] || []).length}`, delete: async () => { S.notices.push(id); } }; };
  const mkChannel = (id, type = ChannelType.GuildText, extra = {}) => ({
    id, type, name: `ch-${id.slice(-1)}`, send: sendTo(id), isThread: () => false,
    permissionsFor: () => ({ has: (p) => botPerms.includes(p) || p === P.SendMessages }),
    bulkDelete: async (ids) => { S.deleted.push(ids); return { size: ids.length }; },
    ...extra,
  });
  S.chans = {
    [WALL]: mkChannel(WALL), [ART]: mkChannel(ART, ChannelType.GuildForum), [LOGCH]: mkChannel(LOGCH), [CHAT]: mkChannel(CHAT),
  };
  S.guild = { id: 'g1', members: { me, fetch: async (id) => S.members[id] || null }, channels: { cache: { get: (id) => S.chans[id] }, fetch: async (id) => S.chans[id] || null } };
  S.members = {};
  const G = {
    client: { on: (ev, fn) => { (S.handlers[ev] ||= []).push(fn); } },
    def: (c) => { S.cmds[c.data.name] = c; },
    get: async () => S.lang,
  };
  S.G = G;
  S.install = async (opts = {}) => { S.fg = await install(G, { store: S.store, now: () => S.T, sweepMs: 0, noticeMs: 0, owners: () => ['owner1'], ...opts }); return S.fg; };
  S.emit = async (ev, arg) => { for (const fn of S.handlers[ev] || []) await fn(arg); };
  S.member = (uid, { perms = [], moderatable = true, timedOut = false, failTimeout = false } = {}) => {
    const m = {
      id: uid, permissions: { has: (p) => perms.includes(p) }, moderatable, isCommunicationDisabled: () => timedOut,
      timeout: async (ms, reason) => { if (failTimeout) throw new Error('Missing Permissions'); S.timeouts.push({ uid, ms, reason }); },
    };
    S.members[uid] = m;
    return m;
  };
  let seq = 0;
  S.msg = (uid, content = 'hello', { ch = WALL, attachments = 0, stickers = 0, bot = false, thread = null, member } = {}) => {
    const channel = thread ? { ...S.chans[ch], id: thread.id, isThread: () => true, parentId: ch, name: 'post', bulkDelete: S.chans[ch].bulkDelete, send: sendTo(thread.id) } : S.chans[ch];
    return {
      id: `m${++seq}`, guildId: 'g1', guild: S.guild, channelId: channel.id, channel, author: { id: uid, bot }, content,
      attachments: { size: attachments }, stickers: { size: stickers }, member: member === undefined ? (S.members[uid] || S.member(uid)) : member,
    };
  };
  /** n messages within the same second */
  S.burst = async (uid, n, content = 'spam', o = {}) => { for (let k = 0; k < n; k++) { S.T += 100; await S.emit('messageCreate', S.msg(uid, content, o)); } };
  S.slash = (sub, { opts = {}, perms = [P.ModerateMembers], uid = 'mod1', channel = S.chans[CHAT], guildId = 'g1' } = {}) => {
    const calls = { defer: null, edits: [], replies: [] };
    const i = {
      guildId, guild: guildId ? S.guild : null, channel, user: { id: uid }, memberPermissions: { has: (p) => perms.includes(p) },
      options: {
        getSubcommand: () => sub, getChannel: (n) => opts[n] ?? null, getInteger: (n) => opts[n] ?? null, getString: (n) => opts[n] ?? null, getBoolean: (n) => opts[n] ?? null,
      },
      deferReply: async (o) => { calls.defer = o || {}; }, editReply: async (p) => { calls.edits.push(p); }, reply: async (p) => { calls.replies.push(p); },
    };
    i.run = async () => { await S.cmds.floodguard.execute(i); calls.shown = last(calls.edits) || last(calls.replies); calls.text = calls.shown ? texts(calls.shown) : ''; return calls; };
    return i;
  };
  S.cmd = (sub, o) => S.slash(sub, o).run();
  return S;
}

describe('helpers', () => {
  test('only messages made of words count as text', () => {
    const m = (content, extra = {}) => ({ content, attachments: { size: 0 }, stickers: { size: 0 }, ...extra });
    expect(isTextOnly(m('hello there'))).toBe(true);
    expect(isTextOnly(m('nice 😍'))).toBe(true);
    expect(isTextOnly(m(''))).toBe(false);
    expect(isTextOnly(m('   '))).toBe(false);
    expect(isTextOnly(m('https://pixiv.net/artworks/1'))).toBe(false); // a link alone is a post, not chat
    expect(isTextOnly(m('look https://pixiv.net/artworks/1'))).toBe(true);
    expect(isTextOnly(m('my art', { attachments: { size: 1 } }))).toBe(false);
    expect(isTextOnly(m('wow', { stickers: { size: 1 } }))).toBe(false);
    expect(isTextOnly(m('fwd', { messageSnapshots: { size: 1 } }))).toBe(false);
  });

  test('rules are cleaned up and clamped', () => {
    expect(normRule({})).toMatchObject({ n: 4, sec: 10, mute: 10, mode: 'text', del: true });
    expect(normRule({ n: 1, sec: 1, mute: 0 })).toMatchObject({ n: LIMITS.n[0], sec: LIMITS.sec[0], mute: LIMITS.mute[0] });
    expect(normRule({ n: 999, sec: 9999, mute: 99999 })).toMatchObject({ n: LIMITS.n[1], sec: LIMITS.sec[1], mute: LIMITS.mute[1] });
    expect(normRule({ n: 'x', mode: 'weird', del: false })).toMatchObject({ n: 4, mode: 'text', del: false });
    expect(normRule({ mode: 'all' }).mode).toBe('all');
    const c = normCfg({ channels: { [WALL]: { n: 5 }, 'abc': { n: 5 } }, log: 'nope' });
    expect(Object.keys(c.channels)).toEqual([WALL]);
    expect(c.log).toBeNull();
    expect(normCfg(null).channels).toEqual({});
  });

  test('durations read naturally in both languages', () => {
    expect(fmtDur('en', 1)).toBe('1 minute');
    expect(fmtDur('en', 10)).toBe('10 minutes');
    expect(fmtDur('en', 60)).toBe('1 hour');
    expect(fmtDur('en', 90)).toBe('1 hour 30 minutes');
    expect(fmtDur('en', 1440)).toBe('1 day');
    expect(fmtDur('tr', 10)).toBe('10 dakika');
    expect(fmtDur('tr', 150)).toBe('2 saat 30 dakika');
    expect(fmtDur('tr', 40320)).toBe('28 gün');
  });

  test('English and Turkish texts have the same keys', () => {
    expect(Object.keys(TEXTS.tr).sort()).toEqual(Object.keys(TEXTS.en).sort());
    expect(t('xx', 'removed', { channel: '#a' })).toContain('#a');
  });
});

describe('tracker', () => {
  const rule = { n: 4, sec: 10 };
  test('triggers on the 4th message inside the window and returns every id', () => {
    const tr = createTracker();
    expect(tr.hit('k', 'a', 1000, rule)).toBeNull();
    expect(tr.hit('k', 'b', 2000, rule)).toBeNull();
    expect(tr.hit('k', 'c', 3000, rule)).toBeNull();
    expect(tr.hit('k', 'd', 4000, rule)).toEqual(['a', 'b', 'c', 'd']);
  });
  test('slow chatting never triggers', () => {
    const tr = createTracker();
    for (let k = 0; k < 20; k++) expect(tr.hit('k', `m${k}`, k * 4000, rule)).toBeNull(); // 1 message per 4 s = 3 in a 10 s window
  });
  test('users and channels are counted separately', () => {
    const tr = createTracker();
    for (const k of ['a', 'b', 'c']) { tr.hit('g:c1:u1', k, 1000, rule); tr.hit('g:c1:u2', k, 1000, rule); tr.hit('g:c2:u1', k, 1000, rule); }
    expect(tr.hit('g:c1:u1', 'd', 1500, rule)).toHaveLength(4);
    expect(tr.hit('g:c1:u2', 'd', 1500, rule)).toHaveLength(4);
    expect(tr.hit('g:c2:u1', 'x', 1500, rule)).toHaveLength(4);
  });
  test('after a trigger the member is ignored for a while, then counted again', () => {
    const tr = createTracker();
    for (const k of ['a', 'b', 'c', 'd']) tr.hit('k', k, 1000, rule);
    for (let k = 0; k < 6; k++) expect(tr.hit('k', `x${k}`, 2000 + k, rule)).toBeNull();
    const later = 1000 + HOLD_MS + 1;
    for (const k of ['e', 'f', 'g']) expect(tr.hit('k', k, later, rule)).toBeNull();
    expect(tr.hit('k', 'h', later + 1, rule)).toEqual(['e', 'f', 'g', 'h']);
  });
  test('hold() pauses a member and sweep() forgets quiet ones', () => {
    const tr = createTracker();
    tr.hold('k', 5000);
    expect(tr.hit('k', 'a', 4000, rule)).toBeNull();
    tr.hit('q', 'a', 1000, rule);
    expect(tr.size()).toBeGreaterThan(0);
    tr.sweep(1_000_000);
    expect(tr.size()).toBe(0);
  });
  test('a rule for 2 messages works too', () => {
    const tr = createTracker();
    expect(tr.hit('k', 'a', 0, { n: 2, sec: 3 })).toBeNull();
    expect(tr.hit('k', 'b', 1000, { n: 2, sec: 3 })).toEqual(['a', 'b']);
  });
});

describe('/floodguard add | remove | list | log', () => {
  test('is a Timeout Members command with the four subcommands', async () => {
    const S = setup(); await S.install();
    const j = S.cmds.floodguard.data.toJSON();
    expect(j.name).toBe('floodguard');
    expect(BigInt(j.default_member_permissions) & P.ModerateMembers).toBeTruthy();
    expect(j.options.map((o) => o.name)).toEqual(['add', 'remove', 'list', 'log']);
    const add = j.options[0].options.map((o) => o.name);
    expect(add).toEqual(['channel', 'messages', 'seconds', 'mute', 'count', 'delete']);
    expect(S.cmds.floodguard.slashOnly).toBe(true);
  });

  test('anyone without the permission is turned away privately', async () => {
    const S = setup(); await S.install();
    const r = await S.cmd('add', { perms: [], opts: { channel: S.chans[WALL] } });
    expect(r.defer).toBeNull();
    expect(r.shown.flags & MessageFlags.Ephemeral).toBeTruthy();
    expect(r.text).toContain('Timeout Members');
    expect(S.fg.cfgs.size).toBe(0);
  });

  test('the bot owner and server managers may use it too', async () => {
    const S = setup(); await S.install();
    expect((await S.cmd('list', { perms: [], uid: 'owner1' })).defer).toBeTruthy();
    expect((await S.cmd('list', { perms: [P.ManageGuild] })).defer).toBeTruthy();
    expect((await S.cmd('list', { perms: [P.Administrator] })).defer).toBeTruthy();
    expect((await S.cmd('list', { perms: [P.ManageMessages] })).defer).toBeNull(); // Manage Messages alone is not enough to configure
  });

  test('add with defaults: 4 messages / 10 s / 10 minutes / text only / delete', async () => {
    const S = setup(); await S.install();
    const r = await S.cmd('add', { opts: { channel: S.chans[WALL] } });
    expect(r.defer.flags & MessageFlags.Ephemeral).toBeTruthy();
    expect(r.shown.flags & V2).toBeTruthy();
    expect(r.text).toContain(`<#${WALL}>`);
    expect(r.text).toContain('**4** messages within **10** s → mute for **10 minutes**');
    expect(r.text).toContain('text-only');
    expect(S.fg.cfgs.get('g1').channels[WALL]).toMatchObject({ n: 4, sec: 10, mute: 10, mode: 'text', del: true, by: 'mod1' });
    expect((await S.store.loadAll())).toHaveLength(1);
  });

  test('add without a channel protects the channel the command was used in', async () => {
    const S = setup(); await S.install();
    await S.cmd('add', { channel: S.chans[CHAT] });
    expect(Object.keys(S.fg.cfgs.get('g1').channels)).toEqual([CHAT]);
  });

  test('custom values are stored and a second add only changes what is given', async () => {
    const S = setup(); await S.install();
    await S.cmd('add', { opts: { channel: S.chans[WALL], messages: 6, seconds: 20, mute: 60, count: 'all', delete: false } });
    expect(S.fg.cfgs.get('g1').channels[WALL]).toMatchObject({ n: 6, sec: 20, mute: 60, mode: 'all', del: false });
    const r = await S.cmd('add', { opts: { channel: S.chans[WALL], mute: 30 } });
    expect(S.fg.cfgs.get('g1').channels[WALL]).toMatchObject({ n: 6, sec: 20, mute: 30, mode: 'all', del: false });
    expect(r.text).toContain('updated');
    expect(r.text).toContain('every message');
    expect(r.text).toContain('kept');
  });

  test('a thread is turned into its parent channel and bad channel types are refused', async () => {
    const S = setup(); await S.install();
    const thread = { id: '1000000000000099', type: ChannelType.PublicThread, isThread: () => true, parent: S.chans[ART] };
    await S.cmd('add', { opts: { channel: thread } });
    expect(Object.keys(S.fg.cfgs.get('g1').channels)).toEqual([ART]);
    const voice = { id: '1000000000000098', type: ChannelType.GuildVoice, isThread: () => false };
    const r = await S.cmd('add', { opts: { channel: voice } });
    expect(r.text).toContain('❌');
    expect(Object.keys(S.fg.cfgs.get('g1').channels)).toEqual([ART]);
  });

  test('at most 25 channels per server, but existing ones can still be changed', async () => {
    const S = setup(); await S.install();
    for (let k = 0; k < MAX_RULES; k++) S.chans[`20000000000000${String(k).padStart(2, '0')}`] = { id: `20000000000000${String(k).padStart(2, '0')}`, type: ChannelType.GuildText };
    for (let k = 0; k < MAX_RULES; k++) await S.cmd('add', { opts: { channel: S.chans[`20000000000000${String(k).padStart(2, '0')}`] } });
    expect(Object.keys(S.fg.cfgs.get('g1').channels)).toHaveLength(MAX_RULES);
    const over = await S.cmd('add', { opts: { channel: S.chans[WALL] } });
    expect(over.text).toContain('at most 25');
    expect(S.fg.cfgs.get('g1').channels[WALL]).toBeUndefined();
    const again = await S.cmd('add', { opts: { channel: S.chans['2000000000000000'], mute: 5 } });
    expect(again.text).toContain('updated');
  });

  test('warns when the bot cannot mute or delete', async () => {
    const S = setup({ botPerms: [] }); await S.install();
    const r = await S.cmd('add', { opts: { channel: S.chans[WALL] } });
    expect(r.text).toContain('Timeout Members');
    expect(r.text).toContain('Manage Messages');
    const ok = setup(); await ok.install();
    const r2 = await ok.cmd('add', { opts: { channel: ok.chans[WALL] } });
    expect(r2.text).not.toContain('⚠️');
  });

  test('remove', async () => {
    const S = setup(); await S.install();
    await S.cmd('add', { opts: { channel: S.chans[WALL] } });
    const r = await S.cmd('remove', { opts: { channel: S.chans[WALL] } });
    expect(r.text).toContain('off');
    expect(S.fg.cfgs.has('g1')).toBe(false); // nothing left: the guild is forgotten completely
    expect(await S.store.loadAll()).toHaveLength(0);
    expect((await S.cmd('remove', { opts: { channel: S.chans[WALL] } })).text).toContain('not set up');
  });

  test('list shows every rule, the log channel and what is missing', async () => {
    const S = setup({ botPerms: [P.ModerateMembers] }); await S.install();
    expect((await S.cmd('list')).text).toContain('No channels are protected');
    await S.cmd('add', { opts: { channel: S.chans[WALL] } });
    await S.cmd('add', { opts: { channel: S.chans[ART], messages: 3, count: 'all', delete: false } });
    await S.cmd('log', { opts: { channel: S.chans[LOGCH] } });
    const r = await S.cmd('list');
    expect(r.text).toContain(`<#${WALL}>`);
    expect(r.text).toContain(`<#${ART}>`);
    expect(r.text).toContain(`<#${LOGCH}>`);
    expect(r.text).toContain('**3** messages within **10** s');
    expect(r.text).toContain('Manage Messages'); // missing in the wallpaper channel (deletes), not needed for fan art (keeps)
    expect(r.text.match(/Manage Messages/g)).toHaveLength(1);
  });

  test('log channel can be set and turned off', async () => {
    const S = setup(); await S.install();
    expect((await S.cmd('log', { opts: { channel: S.chans[LOGCH] } })).text).toContain('logged');
    expect(S.fg.cfgs.get('g1').log).toBe(LOGCH);
    expect((await S.cmd('log')).text).toContain('Logging is off');
    expect(S.fg.cfgs.has('g1')).toBe(false);
    const bad = await S.cmd('log', { opts: { channel: { id: '1', type: ChannelType.GuildVoice } } });
    expect(bad.text).toContain('❌');
  });

  test('Turkish replies', async () => {
    const S = setup({ lang: 'tr' }); await S.install();
    const r = await S.cmd('add', { opts: { channel: S.chans[WALL], mute: 90 } });
    expect(r.text).toContain('açıldı');
    expect(r.text).toContain('1 saat 30 dakika');
    expect((await S.cmd('add', { perms: [] })).text).toContain('Zaman Aşımı');
  });

  test('used outside a server', async () => {
    const S = setup(); await S.install();
    const r = await S.cmd('list', { guildId: null });
    expect(r.text).toContain('only works in a server');
  });
});

describe('the guard', () => {
  async function ready(rule = {}, opts) {
    const S = setup(opts); await S.install();
    await S.cmd('add', { opts: { channel: S.chans[WALL], ...rule } });
    await S.cmd('log', { opts: { channel: S.chans[LOGCH] } });
    return S;
  }

  test('4 text messages in a row: muted for 10 minutes, the messages are deleted, a notice and a log line appear', async () => {
    const S = await ready();
    await S.burst('u1', 4);
    expect(S.timeouts).toHaveLength(1);
    expect(S.timeouts[0]).toMatchObject({ uid: 'u1', ms: 10 * 60_000 });
    expect(S.timeouts[0].reason).toContain('Flood guard');
    expect(S.deleted).toEqual([['m1', 'm2', 'm3', 'm4']]);
    const notice = texts(last(S.sent[WALL]));
    expect(notice).toContain('<@u1>');
    expect(notice).toContain('10 minutes');
    expect(last(S.sent[WALL]).flags & V2).toBeTruthy();
    expect(last(S.sent[WALL]).allowedMentions).toEqual({ parse: [] });
    const log = texts(last(S.sent[LOGCH]));
    expect(log).toContain('muted for **10 minutes**');
    expect(log).toContain('Deleted messages: 4');
  });

  test('3 messages are fine', async () => {
    const S = await ready();
    await S.burst('u1', 3);
    expect(S.timeouts).toHaveLength(0);
    expect(S.deleted).toHaveLength(0);
  });

  test('the same messages spread over more than 10 seconds are fine', async () => {
    const S = await ready();
    for (let k = 0; k < 8; k++) { S.T += 4000; await S.emit('messageCreate', S.msg('u1', 'hi')); }
    expect(S.timeouts).toHaveLength(0);
  });

  test('image posts never count, even dozens in a row', async () => {
    const S = await ready();
    for (let k = 0; k < 12; k++) { S.T += 100; await S.emit('messageCreate', S.msg('u1', k % 2 ? 'my art' : '', { attachments: 1 })); }
    expect(S.timeouts).toHaveLength(0);
  });

  test('text between image posts still counts, and only the text messages are deleted', async () => {
    const S = await ready();
    for (let k = 0; k < 4; k++) {
      S.T += 100; await S.emit('messageCreate', S.msg('u1', 'art', { attachments: 1 }));
      S.T += 100; await S.emit('messageCreate', S.msg('u1', `chat ${k}`));
    }
    expect(S.timeouts).toHaveLength(1);
    expect(S.deleted).toHaveLength(1);
    expect(S.deleted[0]).toHaveLength(4);
    expect(S.deleted[0]).toEqual(['m2', 'm4', 'm6', 'm8']);
  });

  test('link-only messages and stickers do not count in text mode', async () => {
    const S = await ready();
    await S.burst('u1', 6, 'https://pixiv.net/artworks/1');
    await S.burst('u2', 6, 'lol', { stickers: 1 });
    expect(S.timeouts).toHaveLength(0);
  });

  test('count: every message turns it into a plain rate limit', async () => {
    const S = await ready({ count: 'all', messages: 5 });
    for (let k = 0; k < 4; k++) { S.T += 100; await S.emit('messageCreate', S.msg('u1', 'art', { attachments: 1 })); }
    expect(S.timeouts).toHaveLength(0);
    S.T += 100; await S.emit('messageCreate', S.msg('u1', '', { attachments: 1, stickers: 0 }));
    expect(S.timeouts).toHaveLength(1);
  });

  test('custom length, threshold and window are honoured; delete can be switched off', async () => {
    const S = await ready({ messages: 2, seconds: 3, mute: 90, delete: false });
    await S.burst('u1', 2);
    expect(S.timeouts[0].ms).toBe(90 * 60_000);
    expect(S.deleted).toHaveLength(0);
    expect(texts(last(S.sent[WALL]))).toContain('1 hour 30 minutes');
  });

  test('other channels, other users and other servers are not affected', async () => {
    const S = await ready();
    await S.burst('u1', 8, 'chat', { ch: CHAT });
    expect(S.timeouts).toHaveLength(0);
    await S.burst('u2', 3); await S.burst('u3', 3);
    expect(S.timeouts).toHaveLength(0);
    const other = S.msg('u9', 'x'); other.guildId = 'g2';
    for (let k = 0; k < 6; k++) { S.T += 10; await S.emit('messageCreate', { ...other, id: `o${k}` }); }
    expect(S.timeouts).toHaveLength(0);
  });

  test('bots, webhooks and system messages are ignored', async () => {
    const S = await ready();
    await S.burst('bot1', 8, 'beep', { bot: true });
    for (let k = 0; k < 6; k++) { S.T += 10; await S.emit('messageCreate', { ...S.msg('u1', 'x'), webhookId: 'w1' }); }
    for (let k = 0; k < 6; k++) { S.T += 10; await S.emit('messageCreate', { ...S.msg('u1', 'x'), system: true }); }
    expect(S.timeouts).toHaveLength(0);
  });

  test('moderators are never muted (and not re-checked on every message)', async () => {
    const S = await ready();
    for (const [uid, perm] of [['m1', P.ManageMessages], ['m2', P.ModerateMembers], ['m3', P.Administrator], ['m4', P.ManageGuild]]) {
      S.member(uid, { perms: [perm] });
      await S.burst(uid, 10);
    }
    expect(S.timeouts).toHaveLength(0);
    expect(S.deleted).toHaveLength(0);
    expect(S.sent[WALL]).toBeUndefined();
    expect(EXEMPT_HOLD_MS).toBeGreaterThan(HOLD_MS);
  });

  test('a member the bot cannot mute: messages are still deleted, no notice, the log says why', async () => {
    const S = await ready();
    S.member('u1', { moderatable: false });
    await S.burst('u1', 4);
    expect(S.timeouts).toHaveLength(0);
    expect(S.deleted).toHaveLength(1);
    expect(S.sent[WALL]).toBeUndefined();
    expect(texts(last(S.sent[LOGCH]))).toContain('could not mute');
  });

  test('a failing timeout call is handled the same way', async () => {
    const S = await ready();
    S.member('u1', { failTimeout: true });
    await S.burst('u1', 4);
    expect(S.timeouts).toHaveLength(0);
    expect(texts(last(S.sent[LOGCH]))).toContain('could not mute');
  });

  test('someone who is already muted is not muted again', async () => {
    const S = await ready();
    S.member('u1', { timedOut: true });
    await S.burst('u1', 4);
    expect(S.timeouts).toHaveLength(0);
    expect(texts(last(S.sent[LOGCH]))).toContain('already muted');
  });

  test('a burst of 10 messages is punished once', async () => {
    const S = await ready();
    await S.burst('u1', 10);
    expect(S.timeouts).toHaveLength(1);
    expect(S.deleted).toHaveLength(1);
    expect(S.sent[WALL]).toHaveLength(1);
  });

  test('the same member can be muted again once the pause is over', async () => {
    const S = await ready();
    await S.burst('u1', 4);
    S.T += HOLD_MS + 1000;
    await S.burst('u1', 4);
    expect(S.timeouts).toHaveLength(2);
  });

  test('without a log channel nothing is logged and nothing breaks', async () => {
    const S = setup(); await S.install();
    await S.cmd('add', { opts: { channel: S.chans[WALL] } });
    await S.burst('u1', 4);
    expect(S.timeouts).toHaveLength(1);
    expect(S.sent[LOGCH]).toBeUndefined();
  });

  test('the notice removes itself after a while', async () => {
    const S = setup(); await S.install({ noticeMs: 5 });
    await S.cmd('add', { opts: { channel: S.chans[WALL] } });
    await S.burst('u1', 4);
    await new Promise((r) => setTimeout(r, 40));
    expect(S.notices).toEqual([WALL]);
  });

  test('posts and threads inside a protected forum are covered, counted per thread', async () => {
    const S = setup(); await S.install();
    await S.cmd('add', { opts: { channel: S.chans[ART] } });
    await S.burst('u1', 4, 'cool', { ch: ART, thread: { id: '1000000000000077' } });
    expect(S.timeouts).toHaveLength(1);
    expect(S.deleted).toHaveLength(1);
    expect(texts(last(S.sent['1000000000000077']))).toContain('muted');
  });

  test('Turkish servers get Turkish notices', async () => {
    const S = setup({ lang: 'tr' }); await S.install();
    await S.cmd('add', { opts: { channel: S.chans[WALL] } });
    await S.burst('u1', 4);
    expect(texts(last(S.sent[WALL]))).toContain('susturuldu');
    expect(S.timeouts[0].reason).toContain('Flood koruması');
  });

  test('errors in a handler never escape', async () => {
    const S = await ready();
    S.chans[WALL].bulkDelete = async () => { throw new Error('boom'); };
    await S.burst('u1', 4);
    expect(S.timeouts).toHaveLength(1); // the mute still happened
    await S.emit('messageCreate', { guildId: 'g1' }); // malformed event
    await S.emit('messageCreate', null === 1 ? {} : { guildId: 'g1', author: { id: 'x' }, channelId: WALL, channel: undefined, content: 'a', attachments: undefined });
  });
});

describe('persistence and cleanup', () => {
  test('rules survive a restart', async () => {
    const store = memoryStore();
    const a = setup({ store }); await a.install();
    await a.cmd('add', { opts: { channel: a.chans[WALL], messages: 5, mute: 30 } });
    await a.cmd('log', { opts: { channel: a.chans[LOGCH] } });
    const b = setup({ store }); await b.install();
    expect(b.fg.cfgs.get('g1').channels[WALL]).toMatchObject({ n: 5, mute: 30 });
    expect(b.fg.cfgs.get('g1').log).toBe(LOGCH);
    await b.burst('u1', 5);
    expect(b.timeouts).toHaveLength(1);
    expect(b.timeouts[0].ms).toBe(30 * 60_000);
  });

  test('a deleted channel loses its rule and log setting', async () => {
    const S = setup(); await S.install();
    await S.cmd('add', { opts: { channel: S.chans[WALL] } });
    await S.cmd('add', { opts: { channel: S.chans[ART] } });
    await S.cmd('log', { opts: { channel: S.chans[LOGCH] } });
    await S.emit('channelDelete', { id: WALL, guildId: 'g1' });
    expect(Object.keys(S.fg.cfgs.get('g1').channels)).toEqual([ART]);
    await S.emit('channelDelete', { id: LOGCH, guildId: 'g1' });
    expect(S.fg.cfgs.get('g1').log).toBeNull();
    await S.emit('channelDelete', { id: ART, guildId: 'g1' });
    expect(S.fg.cfgs.has('g1')).toBe(false);
    expect(await S.store.loadAll()).toHaveLength(0);
    await S.emit('channelDelete', { id: '5', guildId: 'unknown' }); // not ours: nothing happens
  });

  test('broken rows in the database are cleaned instead of crashing', async () => {
    const store = memoryStore();
    await store.save('g1', { channels: { [WALL]: { n: 'x', sec: -5 }, bad: {} }, log: 5 });
    await store.save('g2', { channels: {}, log: null });
    const S = setup({ store }); await S.install();
    expect(S.fg.cfgs.get('g1').channels[WALL]).toMatchObject({ n: DEFAULTS.n, sec: LIMITS.sec[0] });
    expect(S.fg.cfgs.has('g2')).toBe(false);
  });

  test('the Postgres store creates its table and reads and writes JSON', async () => {
    const calls = [];
    const rows = [{ guild_id: 'g1', data: JSON.stringify({ channels: { [WALL]: { n: 4 } }, log: null }) }];
    const sql = async (strings, ...vals) => { calls.push([strings.join('?').replace(/\s+/g, ' ').trim(), vals]); return strings[0].includes('SELECT') ? rows : []; };
    const st = pgStore(sql);
    await st.init(); await st.save('g1', { channels: {}, log: null }); await st.drop('g1');
    const all = await st.loadAll();
    expect(all).toEqual([['g1', { channels: { [WALL]: { n: 4 } }, log: null }]]);
    expect(calls[0][0]).toContain('CREATE TABLE IF NOT EXISTS floodguard_cfg');
    expect(calls[1][0]).toContain('INSERT INTO floodguard_cfg');
    expect(calls[1][1]).toEqual(['g1', JSON.stringify({ channels: {}, log: null })]);
    expect(calls[2][0]).toContain('DELETE FROM floodguard_cfg');
  });
});
