'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection, MessageFlags } = require('discord.js');
const { makeCtx, fakeGuild } = require('./helpers');
const { createAlerts } = require('../src/alerts');
const ON = require('../src/modules/ownernotice');

const BOT_OWNER = '900000000000000001';
const OWNER = '900000000000000077';
const OTHER = '900000000000000066';

function setup({ ownerId = OWNER, locale = 'en' } = {}) {
  process.env.OWNER_NOTICE_ASK = '0'; // no timers in tests
  const h = makeCtx({ modules: ['ownernotice'], locale });
  const guild = fakeGuild('800000000000000001', { ownerId });
  guild.name = 'Test Server';
  guild.fetchOwner = async () => ({ id: guild.ownerId, user: { id: guild.ownerId, bot: false } });
  guild.members.cache.set('700000000000000001', { id: '700000000000000001', displayName: 'ErensiBOT', user: { username: 'erensi' } });
  h.client.guilds.cache.set(guild.id, guild);
  const cfg = h.ctx.gcfg(guild.id);
  const out = [];
  const mk = (customId, userId, extra = {}) => ({
    customId, guild: null, guildId: null, user: { id: userId }, deferred: false, replied: false,
    isAutocomplete: () => false, isChatInputCommand: () => false, isUserContextMenuCommand: () => false, isMessageContextMenuCommand: () => false,
    isModalSubmit: () => false, inGuild: () => false, isButton: () => !extra.values, isStringSelectMenu: () => !!extra.values, isAnySelectMenu: () => !!extra.values,
    deferUpdate: async function () { this.deferred = true; }, editReply: async (p) => { out.push({ edit: p }); },
    reply: async (p) => { out.push({ direct: p }); }, followUp: async (p) => { out.push({ direct: p }); }, ...extra,
  });
  const press = async (id, uid = OWNER, extra) => { out.length = 0; await h.ctx.router.dispatch(h.ctx, mk(id, uid, extra)); return out[out.length - 1]; };
  return { h, guild, cfg, press, out, n: cfg.notice };
}
const walk = (n, f) => { f(n); for (const c of n.components || []) walk(c, f); if (n.accessory) walk(n.accessory, f); };
const json = (p) => (p.components || []).map((c) => (c.toJSON ? c.toJSON() : c));
const all = (p) => { const r = []; for (const c of json(p)) walk(c, (x) => r.push(x)); return r; };
const text = (p) => all(p).filter((x) => x.content || x.label || x.placeholder).map((x) => x.content || (x.label ? `[${x.label}]` : x.placeholder)).join('\n');
const ids = (p) => all(p).map((x) => x.custom_id).filter(Boolean);
const alertOf = (o = {}) => ({ level: 'high', title: 'Unauthorized bot addition', description: 'Someone added <@700000000000000001> with dangerous permissions. It was removed.\nSecond line.\nThird line.', fields: [{ name: 'Who', value: 'a user' }], key: 'k1', topic: 'bots', ...o });

test('every alert call site with a topic uses a known topic, and the defaults give every topic on', () => {
  const fs = require('fs'); const path = require('path');
  const dir = path.join(__dirname, '..', 'src', 'modules');
  const known = new Set(ON.TOPICS.map((t) => t.id));
  let tagged = 0;
  for (const f of fs.readdirSync(dir)) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/ctx\.alert\(\{ topic: '(\w+)'/g)) { tagged++; assert.ok(known.has(m[1]), `${f}: ${m[1]}`); }
  assert.ok(tagged >= 25, `tagged: ${tagged}`);
  const s = setup();
  try { assert.deepEqual(Object.keys(s.n.topics).sort(), [...known].sort()); assert.equal(s.n.state, 'unasked'); assert.equal(s.n.level, 'normal'); } finally { s.h.cleanup(); }
});

test('nothing is sent before the owner says yes', async () => {
  const s = setup();
  try {
    for (const state of ['unasked', 'pending', 'off']) { s.n.state = state; s.n.to = OWNER; assert.equal(await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf() }), false, state); }
    assert.equal(s.h.ctx.dmSent.length, 0);
  } finally { s.h.cleanup(); }
});

test('the request: sent once to the server owner with yes / customize-free ask buttons; closed DMs mark it blocked', async () => {
  const s = setup();
  try {
    assert.equal(await s.h.ctx.notice.ask(s.guild), 'asked');
    assert.equal(s.n.state, 'pending'); assert.equal(s.n.to, OWNER);
    const m = s.h.ctx.dmSent[0]; assert.equal(m.id, OWNER);
    assert.ok(m.p.flags & MessageFlags.IsComponentsV2);
    const t = text(m.p);
    assert.ok(t.includes('Test Server') && t.includes('never message content'));
    assert.deepEqual(ids(m.p).filter((x) => /^nt:(yes|no)/.test(x)), [`nt:yes:${s.guild.id}`, `nt:no:${s.guild.id}`]);
    assert.ok(all(m.p).length <= 40);
    assert.equal(await s.h.ctx.notice.ask(s.guild), 'skip', 'only asked once');
    assert.equal(s.h.ctx.dmSent.length, 1);
  } finally { s.h.cleanup(); }
  const b = setup();
  try { b.h.ctx.dm = async () => false; assert.equal(await b.h.ctx.notice.ask(b.guild), 'blocked'); assert.equal(b.n.state, 'off'); assert.equal(b.n.blocked, true); } finally { b.h.cleanup(); }
});

test('the bot owner is not asked (already receives alerts) and bots are skipped', async () => {
  const s = setup({ ownerId: BOT_OWNER });
  try { assert.equal(await s.h.ctx.notice.ask(s.guild), 'botowner'); assert.equal(s.h.ctx.dmSent.length, 0); assert.equal(await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf() }), false); } finally { s.h.cleanup(); }
  const b = setup(); b.guild.fetchOwner = async () => ({ id: OWNER, user: { id: OWNER, bot: true } });
  try { assert.equal(await b.h.ctx.notice.ask(b.guild), 'skip'); } finally { b.h.cleanup(); }
});

test('buttons: yes turns alerts on, no turns them off; only the server owner (or bot owner) may press', async () => {
  const s = setup();
  try {
    await s.h.ctx.notice.ask(s.guild);
    const denied = await s.press(`nt:yes:${s.guild.id}`, OTHER);
    assert.ok(denied.direct && text({ components: [] }) === '' && String(denied.direct.content).includes('server owner'));
    assert.equal(s.n.state, 'pending');
    const yes = await s.press(`nt:yes:${s.guild.id}`);
    assert.equal(s.n.state, 'on'); assert.ok(text(yes.edit).includes('Alerts are on'));
    const no = await s.press(`nt:no:${s.guild.id}`);
    assert.equal(s.n.state, 'off'); assert.ok(text(no.edit).includes('Alerts are off'));
    await s.press(`nt:tog:${s.guild.id}`, BOT_OWNER); assert.equal(s.n.state, 'on'); // the bot owner can also help
    assert.ok((await s.press('nt:yes:123456789012345678', OWNER)).direct, 'unknown server is refused politely');
  } finally { s.h.cleanup(); }
});

test('settings: detail level and topics are saved and shown; the panel stays inside Discord limits and has a Back button from Guard Setup', async () => {
  const s = setup(); s.n.state = 'on'; s.n.to = OWNER;
  try {
    const lvl = await s.press(`nt:lvl:${s.guild.id}:full`); assert.equal(s.n.level, 'full'); assert.ok(text(lvl.edit).includes('Full: everything'));
    await s.press(`nt:lvl:${s.guild.id}:bogus`); assert.equal(s.n.level, 'full', 'unknown level ignored');
    const top = await s.press(`nt:top:${s.guild.id}`, OWNER, { values: ['attacks', 'health'] });
    assert.deepEqual(s.n.topics, { attacks: true, bots: false, raids: false, scams: false, health: true });
    assert.ok(text(top.edit).includes('⬜ 🤖'));
    const sel = all(top.edit).find((x) => x.custom_id === `nt:top:${s.guild.id}`);
    assert.equal(sel.options.filter((o) => o.default).length, 2); assert.equal(sel.min_values, 0); assert.equal(sel.max_values, 5);
    const gs = await s.press(`nt:open:${s.guild.id}:gs`);
    assert.ok(ids(gs.edit).includes(`gs:go:${OWNER}:home`)); assert.ok(all(gs.edit).length <= 40);
    assert.deepEqual(gs.edit.attachments, []);
  } finally { s.h.cleanup(); }
});

test('delivery: topic, minimum level, detail level and owner change are respected', async () => {
  const s = setup(); s.n.state = 'on'; s.n.to = OWNER; s.n.level = 'mini';
  try {
    assert.equal(await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ level: 'info' }) }), false, 'info is never sent');
    assert.equal(await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ level: 'warn' }) }), false, 'warn is below the bots minimum');
    assert.equal(await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ topic: undefined }) }), false, 'no topic, no copy');
    assert.equal(await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ level: 'warn', topic: 'health', key: 'h' }) }), true, 'warn is enough for backups');
    s.n.topics.bots = false;
    assert.equal(await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ key: 'k2' }) }), false, 'muted topic');
    s.n.topics.bots = true;
    assert.equal(await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ key: 'k3' }) }), true);
    const mini = s.h.ctx.dmSent.at(-1);
    assert.equal(mini.id, OWNER);
    const e = mini.p.embeds[0].toJSON();
    assert.equal(e.author.name, 'Test Server');
    assert.ok(e.description.includes('**ErensiBOT**') && !e.description.includes('<@'), 'mention became a name');
    assert.ok(!e.description.includes('Second line') && !e.fields, 'mini = first sentence only');
    assert.deepEqual(ids({ components: mini.p.components.map((r) => r.toJSON()) }), [`nt:open:${s.guild.id}`, `nt:mute:${s.guild.id}:bots`]);
    s.n.level = 'normal'; await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ key: 'k4' }) });
    const mid = s.h.ctx.dmSent.at(-1).p.embeds[0].toJSON(); assert.ok(mid.description.includes('Third line') && !mid.fields);
    s.n.level = 'full'; await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ key: 'k5' }) });
    const full = s.h.ctx.dmSent.at(-1).p.embeds[0].toJSON(); assert.equal(full.fields.length, 1);
    // the server changed hands: never DM the old owner, ask the new one again later
    s.guild.ownerId = OTHER;
    assert.equal(await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ key: 'k6' }) }), false);
    assert.equal(s.n.state, 'unasked');
  } finally { s.h.cleanup(); }
});

test('flood control: the same alert is not repeated (also across a restart), hourly cap, 3 failures switch it off', async () => {
  const s = setup(); s.n.state = 'on'; s.n.to = OWNER;
  try {
    assert.equal(await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ key: 'hier' }) }), true);
    assert.equal(await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ key: 'hier' }) }), false, 'same key right away');
    assert.ok(s.n.sent['bots:hier'] > 0, 'remembered in the saved config, so a redeploy does not repeat it');
    for (let k = 0; k < 20; k++) await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ key: `x${k}` }) });
    assert.equal(s.h.ctx.dmSent.length, 8, 'at most 8 a hour');
    for (let k = 0; k < 30; k++) await s.h.ctx.notice.deliver({ guild: s.guild, ...alertOf({ level: 'critical', key: `c${k}` }) });
    assert.equal(s.h.ctx.dmSent.length, 20, 'critical ones may go up to 20 a hour');
    assert.ok(Object.keys(s.n.sent).length <= 40);
  } finally { s.h.cleanup(); }
  const f = setup(); f.n.state = 'on'; f.n.to = OWNER; f.h.ctx.dm = async () => false;
  try { for (let k = 0; k < 3; k++) await f.h.ctx.notice.deliver({ guild: f.guild, ...alertOf({ key: `f${k}` }) }); assert.equal(f.n.state, 'off'); assert.equal(f.n.blocked, true); } finally { f.h.cleanup(); }
});

test('mute button turns one topic off and test button sends a clearly marked sample', async () => {
  const s = setup(); s.n.state = 'on'; s.n.to = OWNER;
  try {
    const m = await s.press(`nt:mute:${s.guild.id}:raids`);
    assert.equal(s.n.topics.raids, false); assert.ok(String(m.direct.content).includes('Muted'));
    assert.ok((await s.press(`nt:mute:${s.guild.id}:nope`)).direct);
    const before = s.h.ctx.dmSent.length;
    const t = await s.press(`nt:test:${s.guild.id}`);
    assert.equal(s.h.ctx.dmSent.length, before + 1);
    const e = s.h.ctx.dmSent.at(-1).p.embeds[0].toJSON();
    assert.ok(e.title.includes('🧪') && e.footer.text.includes('Test message'));
    assert.ok(text(t.edit).includes('Test alert sent'));
  } finally { s.h.cleanup(); }
});

test('Turkish: request, buttons and DM texts are translated', async () => {
  const s = setup({ locale: 'tr' });
  try {
    await s.h.ctx.runIn(s.guild.id, () => s.h.ctx.notice.ask(s.guild));
    const t = text(s.h.ctx.dmSent[0].p);
    assert.ok(t.includes('sunucusu Gigglo ile korunuyor') && t.includes('Evet, uyarıları gönder') && t.includes('Hayır, teşekkürler') && t.includes('Saldırılar ve panik') && t.includes('Tam izah'), t);
  } finally { s.h.cleanup(); }
});

test('alerts.js: the server owner copy goes out only with a topic; the bot owner DM now names the server and resolves mentions', async () => {
  const s = setup(); s.n.state = 'on'; s.n.to = OWNER;
  try {
    const ctx = s.h.ctx;
    const real = createAlerts(ctx).alert;
    await real({ guild: s.guild, ...alertOf() });
    await new Promise((r) => setTimeout(r, 20));
    const ids2 = ctx.dmSent.map((d) => d.id);
    assert.ok(ids2.includes(BOT_OWNER) && ids2.includes(OWNER), ids2.join());
    const botCopy = ctx.dmSent.find((d) => d.id === BOT_OWNER).p.embeds[0].toJSON();
    assert.equal(botCopy.author.name, 'Test Server'); assert.ok(botCopy.description.includes('**ErensiBOT**'));
    ctx.dmSent.length = 0;
    await real({ guild: s.guild, ...alertOf({ topic: null, key: 'nt' }) });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(ctx.dmSent.map((d) => d.id).filter((x) => x === OWNER), [], 'no topic → no server owner copy');
  } finally { s.h.cleanup(); }
});

test('shape + firstSentence helpers', () => {
  assert.equal(ON.firstSentence('Hello world. Next one.', 50), 'Hello world.');
  assert.equal(ON.firstSentence('No period here', 50), 'No period here');
  assert.ok(ON.firstSentence('x'.repeat(400), 60).length <= 60);
});
