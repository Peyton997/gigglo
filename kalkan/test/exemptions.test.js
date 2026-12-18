'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const automod = require('../src/modules/automod');
const { makeCtx, fakeGuild, fakeMember, fakeMessage, fakeRole } = require('./helpers');

const STAFF_ROLE = fakeRole('810000000000000031', { name: 'Mod' });
const CAT = '830000000000000051';
const CHAN = '830000000000000052';

function setup() {
  const h = makeCtx();
  const guild = fakeGuild();
  const uid = () => String(7e17 + Math.floor(Math.random() * 1e15));
  const plain = guild.addMember(fakeMember(uid(), { guild }));
  const staff = guild.addMember(fakeMember(uid(), { guild, roles: [STAFF_ROLE] }));
  const cfg = h.ctx.gcfg(guild.id);
  const say = async (content, { member = plain, channelId = 'c1', parentId = null } = {}) => {
    const m = fakeMessage({ guild, member, content, channelId });
    if (parentId) m.channel = { id: channelId, parentId };
    return (await automod.evaluate(h.ctx, m, member)).findings.map((f) => f.rule);
  };
  return { ...h, guild, plain, staff, cfg, say };
}
const LINK = 'bak https://example-shop.com/urun';
const INVITE = 'gel https://discord.gg/abc123';

test('isExemptIn: exempt role, exempt channel, exempt category and thread parent', () => {
  const s = setup();
  try {
    assert.equal(s.ctx.isExemptIn(s.guild, s.plain, { id: 'c1' }), false);
    s.cfg.exemptChannels = [CHAN, CAT];
    assert.equal(s.ctx.isExemptIn(s.guild, s.plain, { id: CHAN }), true);
    assert.equal(s.ctx.isExemptIn(s.guild, s.plain, { id: 'x', parentId: CAT }), true, 'category covers its channels and threads');
    assert.equal(s.ctx.isExemptIn(s.guild, s.plain, { id: 'x', parentId: 'other' }), false);
    assert.equal(s.ctx.isExemptIn(s.guild, s.plain, undefined), false);
    s.cfg.exemptRoles = [STAFF_ROLE.id];
    assert.equal(s.ctx.isExemptIn(s.guild, s.staff, { id: 'c1' }), true);
  } finally { s.cleanup(); }
});

test('exempt channel / category: chat filters are off there, but scam links and executables are still caught', async () => {
  const s = setup();
  try {
    assert.ok((await s.say(LINK)).includes('link'));
    s.cfg.exemptChannels = [CHAN];
    assert.deepEqual(await s.say(LINK, { channelId: CHAN }), []);
    assert.deepEqual(await s.say(INVITE, { channelId: CHAN }), []);
    assert.deepEqual(await s.say('siktir git', { channelId: CHAN }), [], 'profanity filter is off too');
    assert.ok((await s.say(LINK, { channelId: 'elsewhere' })).includes('link'), 'other channels unaffected');
    const scam = await s.say('free nitro https://discord-nitro-gift.xyz/claim', { channelId: CHAN });
    assert.ok(scam.includes('scam'), 'look-alike scam still blocked');
    assert.ok((await s.say('indir http://evil.com/setup.exe', { channelId: CHAN })).includes('executable'));
    s.cfg.exemptChannels = [CAT];
    assert.deepEqual(await s.say(LINK, { channelId: 'thread1', parentId: CAT }), [], 'a channel inside the exempt category');
    assert.deepEqual(await s.say(LINK, { channelId: 'thread1', parentId: 'nope' }).then((r) => r.includes('link')), true);
  } finally { s.cleanup(); }
});

test('link permission roles: may post links and invites, but every other filter still applies', async () => {
  const s = setup();
  try {
    assert.ok((await s.say(LINK, { member: s.staff })).includes('link'));
    s.cfg.automod.links.allowRoles = [STAFF_ROLE.id];
    assert.deepEqual(await s.say(LINK, { member: s.staff }), []);
    assert.deepEqual(await s.say(INVITE, { member: s.staff }), []);
    assert.deepEqual(await s.say('gel discord . gg / abc123', { member: s.staff }), [], 'obfuscated invite too');
    assert.ok((await s.say('siktir git', { member: s.staff })).includes('profanity'), 'profanity filter still on');
    assert.ok((await s.say(LINK, { member: s.plain })).includes('link'), 'regular members unaffected');
    const scam = await s.say('https://discord-nitro-gift.xyz/claim', { member: s.staff });
    assert.ok(scam.includes('scam'), 'scam links are never allowed');
    assert.ok((await s.say('http://evil.com/setup.exe', { member: s.staff })).includes('executable'));
    // new-member rule does not apply to people who may post links
    s.cfg.automod.links.newMemberHours = 48;
    const young = s.guild.addMember(fakeMember(String(7e17 + Math.floor(Math.random() * 1e15)), { guild: s.guild, joinedDaysAgo: 0, roles: [STAFF_ROLE] }));
    assert.deepEqual(await s.say('https://github.com/a/b', { member: young }), []);
  } finally { s.cleanup(); }
});

test('link permission channels (and their categories): links fine for everybody, other filters on', async () => {
  const s = setup();
  try {
    s.cfg.automod.links.allowChannels = [CHAN, CAT];
    assert.deepEqual(await s.say(LINK, { channelId: CHAN }), []);
    assert.deepEqual(await s.say(LINK, { channelId: 'child', parentId: CAT }), []);
    assert.ok((await s.say('siktir git', { channelId: CHAN })).includes('profanity'));
    assert.ok((await s.say(LINK, { channelId: 'other' })).includes('link'));
    assert.ok((await s.say('https://discord-nitro-gift.xyz/claim', { channelId: CHAN })).includes('scam'));
  } finally { s.cleanup(); }
});

test('smart link check is skipped for people who may post links (no pointless lookups)', async () => {
  const s = setup();
  try {
    let asked = 0;
    s.ctx.reputation = { assess: async () => { asked++; return { verdict: 'unknown', code: 'nodata' }; }, describe: () => 'x' };
    s.cfg.automod.links.allowRoles = [STAFF_ROLE.id];
    assert.deepEqual(await s.say(LINK, { member: s.staff }), []);
    assert.equal(asked, 0);
    assert.ok((await s.say(LINK, { member: s.plain })).includes('link'));
    assert.equal(asked, 1);
  } finally { s.cleanup(); }
});
