import { describe, expect, test } from 'bun:test';
import { MessageFlags } from 'discord.js';
import { GAPS, MAX_TARGETS, TEXTS, WEIGHTS, bar, computeScore, dayKey, fmtTime, fromDay, install, memoryStore, pairOf, renderCard, summarize, t, tierOf, weakest } from '../love.mjs';

const nodes = (p) => {
  const out = [];
  const walk = (n) => { if (!n) return; out.push(n); for (const c of n.components || []) walk(c); if (n.accessory) walk(n.accessory); };
  for (const c of p.components || []) walk(c.toJSON ? c.toJSON() : c);
  return out;
};
const texts = (p) => nodes(p).filter((n) => n.type === 10).map((n) => n.content).join('\n');

const GID = '1000000000000001', A = '2000000000000001', B = '2000000000000002', C = '2000000000000003', BOT = '2000000000000099';

describe('computeScore', () => {
  test('no activity: no number at all', () => {
    expect(computeScore({})).toMatchObject({ hasData: false, score: null });
    expect(computeScore({ voiceSec: 30 }).hasData).toBe(false); // half a minute is noise
  });
  test('a little activity gives a small honest number, a lot gives a big one, never above 100', () => {
    const little = computeScore({ talkAB: 1, talkBA: 1, activeDays: 1 }).score;
    const lots = computeScore({ voiceSec: 200 * 3600, talkAB: 500, talkBA: 500, reactAB: 300, reactBA: 300, warmAB: 50, warmBA: 50, activeDays: 30 }).score;
    expect(little).toBeGreaterThan(0);
    expect(little).toBeLessThan(25);
    expect(lots).toBe(100);
  });
  test('more of any real activity never lowers the score', () => {
    const base = { voiceSec: 3600, talkAB: 10, talkBA: 8, reactAB: 3, reactBA: 2, warmAB: 1, warmBA: 1, activeDays: 4 };
    const s0 = computeScore(base).score;
    for (const k of ['voiceSec', 'talkAB', 'talkBA', 'reactAB', 'reactBA', 'warmAB', 'warmBA', 'activeDays']) {
      expect(computeScore({ ...base, [k]: base[k] + 5 }).score).toBeGreaterThanOrEqual(s0);
    }
  });
  test('one-sided talk counts less than balanced talk', () => {
    const balanced = computeScore({ talkAB: 20, talkBA: 20 }).parts.talk;
    const oneSided = computeScore({ talkAB: 40, talkBA: 0 }).parts.talk;
    expect(oneSided).toBeLessThan(balanced);
    expect(oneSided).toBeGreaterThan(0);
  });
  test('the parts add up to at most 100 and match the weights', () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
    const max = computeScore({ voiceSec: 1e9, talkAB: 1e6, talkBA: 1e6, reactAB: 1e6, warmAB: 1e6, activeDays: 99 });
    for (const k of Object.keys(WEIGHTS)) expect(max.parts[k]).toBeLessThanOrEqual(WEIGHTS[k] + 1e-9);
  });
  test('same input, same output (nothing random)', () => {
    const x = { voiceSec: 5000, talkAB: 7, talkBA: 3, activeDays: 3 };
    expect(computeScore(x)).toEqual(computeScore(x));
  });
  test('tiers, bar, tip and times', () => {
    expect(tierOf(0)).toBe('strangers'); expect(tierOf(15)).toBe('acquaint'); expect(tierOf(55)).toBe('close'); expect(tierOf(100)).toBe('soul');
    expect(bar(50)).toBe('█████░░░░░'); expect(bar(0)).toBe('░░░░░░░░░░'); expect(bar(100)).toBe('██████████');
    expect(weakest({ voice: 35, talk: 25, react: 0, warm: 15, days: 15 })).toBe('react');
    expect(fmtTime('en', 3 * 3600 + 5 * 60)).toBe('3 h 5 min'); expect(fmtTime('tr', 59)).toBe('0 dk');
    expect(pairOf('9', '1')).toEqual(['1', '9']);
    expect(fromDay(Date.UTC(2026, 11, 15), 30)).toBe('2026-11-16');
  });
  test('en and tr have the same keys', () => {
    expect(Object.keys(TEXTS.tr).sort()).toEqual(Object.keys(TEXTS.en).sort());
  });
});

describe('summarize', () => {
  const rows = [
    { day: '2026-12-10', talk_ab: 5, talk_ba: 2, react_ab: 1, react_ba: 0, warm_ab: 1, warm_ba: 0 },
    { day: '2026-12-11', talk_ab: 0, talk_ba: 0, react_ab: 0, react_ba: 0, warm_ab: 0, warm_ba: 0 },
  ];
  test('directions follow the caller, voice takes the larger side, days are real days', () => {
    const asA = summarize(rows, { a: [{ day: '2026-12-12', s: 600 }], b: [{ day: '2026-12-12', s: 540 }] }, { callerIsA: true });
    expect(asA).toMatchObject({ talkMe: 5, talkThem: 2, reactMe: 1, reactThem: 0, warmMe: 1, voiceSec: 600, activeDays: 2 });
    const asB = summarize(rows, { a: [], b: [] }, { callerIsA: false });
    expect(asB).toMatchObject({ talkMe: 2, talkThem: 5, voiceSec: 0, activeDays: 1 });
  });
});

/* ---- fake Discord ---- */
function setup({ lang = 'en', voice = {}, enabled = true } = {}) {
  const S = { T: Date.UTC(2026, 11, 15, 12), handlers: {}, cmds: {}, store: memoryStore(voice) };
  const G = {
    client: { on: (ev, fn) => { (S.handlers[ev] ||= []).push(fn); } },
    def: (c) => { S.cmds[c.data.name] = c; },
    get: async (_g, key) => (key === 'language' ? lang : key === 'love_enabled' ? enabled : null),
  };
  S.install = async () => { S.love = await install(G, { store: S.store, now: () => S.T, flushMs: 0 }); return S.love; };
  S.emit = async (ev, ...a) => { for (const fn of S.handlers[ev] || []) await fn(...a); };
  S.run = async (user, targetUser) => {
    const out = { replies: [], edits: [] };
    const i = {
      guildId: GID, user: { id: user }, options: { getUser: () => targetUser },
      reply: async (p) => { out.replies.push(p); }, deferReply: async () => { out.deferred = true; }, editReply: async (p) => { out.edits.push(p); },
    };
    await S.cmds.love.execute(i);
    return out;
  };
  return S;
}
const msg = (author, { reply, mentions = [], bot = false, guild = GID } = {}) => ({
  guildId: guild, author: { id: author, bot }, webhookId: null, system: false,
  mentions: { repliedUser: reply ? { id: reply, bot: false } : null, users: new Map(mentions.map((id) => [id, { id, bot: id === BOT }])) },
});

describe('counting', () => {
  test('replies and mentions are counted in the right direction, once per gap', async () => {
    const S = setup(); const love = await S.install();
    await S.emit('messageCreate', msg(A, { reply: B }));
    await S.emit('messageCreate', msg(A, { reply: B })); // too fast: not counted
    S.T += GAPS.talk;
    await S.emit('messageCreate', msg(B, { mentions: [A] }));
    await love.flush();
    const [r] = await S.store.pairRows(GID, A, B, '2026-01-01');
    expect(r).toMatchObject({ talk_ab: 1, talk_ba: 1 });
  });
  test('bots, self-mentions, webhooks and DMs are ignored; at most a few people per message', async () => {
    const S = setup(); const love = await S.install();
    await S.emit('messageCreate', msg(A, { mentions: [A, BOT] }));
    await S.emit('messageCreate', msg(BOT, { mentions: [A], bot: true }));
    await S.emit('messageCreate', msg(A, { reply: B, guild: null }));
    const many = ['2000000000000011', '2000000000000012', '2000000000000013', '2000000000000014', '2000000000000015'];
    await S.emit('messageCreate', msg(A, { mentions: many }));
    await love.flush();
    expect(S.store.rows.size).toBe(MAX_TARGETS);
  });
  test('reactions count for the message author; partial messages and own reactions do not', async () => {
    const S = setup(); const love = await S.install();
    await S.emit('messageReactionAdd', { message: { guildId: GID, author: { id: B, bot: false } } }, { id: A, bot: false });
    await S.emit('messageReactionAdd', { message: { guildId: GID, author: { id: A, bot: false } } }, { id: A, bot: false });
    await S.emit('messageReactionAdd', { message: { guildId: GID, author: null } }, { id: A, bot: false });
    await S.emit('messageReactionAdd', { message: { guildId: GID, author: { id: B, bot: true } } }, { id: A, bot: false });
    await love.flush();
    expect([...S.store.rows.values()]).toHaveLength(1);
    expect([...S.store.rows.values()][0]).toMatchObject({ a: A, b: B, react_ab: 1, react_ba: 0 });
  });
  test('/hug-style pings count as warmth; nothing is counted when the server switched Love Meter off', async () => {
    const S = setup(); const love = await S.install();
    globalThis.__lovePing(GID, B, A, 'warm');
    await new Promise((r) => setTimeout(r, 5));
    await love.flush();
    expect([...S.store.rows.values()][0]).toMatchObject({ warm_ba: 1, warm_ab: 0 });
    const off = setup({ enabled: false }); const l2 = await off.install();
    globalThis.__lovePing(GID, A, B, 'warm');
    await new Promise((r) => setTimeout(r, 5));
    await l2.flush();
    expect(off.store.rows.size).toBe(0);
  });
  test('a failed write keeps the numbers for the next flush', async () => {
    const S = setup(); const love = await S.install();
    await S.emit('messageCreate', msg(A, { reply: B }));
    const add = S.store.add; let fail = true;
    S.store.add = async (l) => { if (fail) throw new Error('db down'); return add(l); };
    const log = console.error; console.error = () => {};
    await love.flush(); console.error = log;
    expect(love.buffer.size).toBe(1);
    fail = false; await love.flush();
    expect(S.store.rows.size).toBe(1);
  });
});

describe('/love', () => {
  test('no shared activity: honest "not enough data", no percentage', async () => {
    const S = setup(); await S.install();
    const out = await S.run(A, { id: B, bot: false });
    expect(out.deferred).toBe(true);
    const text = texts(out.edits[0]);
    expect(text).toContain('no honest number');
    expect(text).not.toMatch(/\d+%/);
    expect(out.edits[0].flags & MessageFlags.IsComponentsV2).toBeTruthy();
  });
  test('real data: shows the numbers it was computed from, and the same answer twice', async () => {
    const day = dayKey(Date.UTC(2026, 12 - 1, 15, 12) - 86400_000);
    const S = setup({ voice: { [`${GID}|${A}|${B}`]: [{ day, s: 2 * 3600 }], [`${GID}|${B}|${A}`]: [{ day, s: 2 * 3600 }] } });
    const love = await S.install();
    for (let k = 0; k < 4; k++) { await S.emit('messageCreate', msg(A, { reply: B })); S.T += GAPS.talk; await S.emit('messageCreate', msg(B, { reply: A })); S.T += GAPS.talk; }
    globalThis.__lovePing(GID, A, B, 'warm'); await new Promise((r) => setTimeout(r, 5));
    const one = await S.run(A, { id: B, bot: false }), two = await S.run(A, { id: B, bot: false });
    const text = texts(one.edits[0]);
    expect(text).toMatch(/# \d+% · /);
    expect(text).toContain('Voice together: **2 h 0 min**');
    expect(text).toContain('Replies & mentions: **8** (4 you → them · 4 them → you)');
    expect(text).toContain('Hugs, pats & kisses: **1**');
    expect(text).toContain('Days active together: **2/30**');
    expect(texts(two.edits[0])).toBe(text);
    // seen from the other side the directions swap
    const other = texts((await S.run(B, { id: A, bot: false })).edits[0]);
    expect(other).toContain('Replies & mentions: **8**');
    expect(love.buffer.size).toBe(0);
  });
  test('turkish text, self and bot targets are refused privately', async () => {
    const S = setup({ lang: 'tr' }); await S.install();
    const self = await S.run(A, { id: A, bot: false });
    expect(texts(self.replies[0])).toContain('Kendinle');
    expect(self.replies[0].flags & MessageFlags.Ephemeral).toBeTruthy();
    const bot = await S.run(A, { id: BOT, bot: true });
    expect(texts(bot.replies[0])).toContain('bot değil');
    const none = texts((await S.run(A, { id: B, bot: false })).edits[0]);
    expect(none).toContain('dürüst bir sayı');
  });
  test('renderCard stays inside Discord limits', () => {
    const stats = { hasData: true, score: 100, parts: { voice: 35, talk: 25, react: 10, warm: 15, days: 15 }, voiceSec: 9e6, talkMe: 99999, talkThem: 99999, reactMe: 9999, reactThem: 9999, warmMe: 999, warmThem: 999, activeDays: 30 };
    const p = renderCard('tr', { me: A, them: B, stats });
    expect(nodes(p).length).toBeLessThanOrEqual(40);
    expect(texts(p).length).toBeLessThan(4000);
    expect(t('xx', 'title')).toBe(TEXTS.en.title);
  });
});
