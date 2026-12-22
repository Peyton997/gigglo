// Run: bun test test/roles.test.mjs
// Role Studio: the rules, the messages and the whole flow (studio, publish, member clicks) with fake Discord objects.
import { describe, expect, test } from 'bun:test';
import { ChannelType, Collection, MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import {
  ACCENTS, actorCanGrant, legacyPanel, memoryStore, normalizePanel, parseColor, parseEmoji, parseUrl, pgStore, planClick, roleIssue,
} from '../roles-core.mjs';
import { buildPanel, countComponents } from '../roles-view.mjs';
import { drawRoleBanner } from '../roles-card.mjs';
import { TEXT, t } from '../roles-text.mjs';
import { createStudio, install, publicUrl } from '../roles.mjs';

const V2 = MessageFlags.IsComponentsV2;
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const sf = (n) => String(100000000000000000n + BigInt(n));
const GID = sf(900);

const nodes = (p) => {
  const out = [];
  const walk = (n) => { if (!n) return; out.push(n); for (const c of n.components || []) walk(c); if (n.accessory) walk(n.accessory); if (n.media) out.push(n.media); for (const it of n.items || []) out.push(it.media || it); };
  for (const c of p?.components || []) walk(c.toJSON ? c.toJSON() : c);
  return out;
};
const texts = (p) => nodes(p).filter((n) => n.type === 10).map((n) => n.content).join('\n');
const ids = (p) => nodes(p).map((n) => n.custom_id).filter(Boolean);
const urls = (p) => nodes(p).map((n) => n.url).filter(Boolean);
const labels = (p) => nodes(p).filter((n) => n.type === 2).map((n) => n.label);
const last = (a) => a[a.length - 1];

/* ---------------------------------------------------------------- a fake server */
function makeRole(id, name, position, { managed = false, perms = 0n, color = 0 } = {}) {
  return { id, name, position, managed, colors: { primaryColor: color }, permissions: { has: (b) => (perms & b) === b }, comparePositionTo(o) { return this.position - o.position; } };
}
function fakeGuild() {
  const g = { id: GID, name: 'My Server', ownerId: sf(1), created: [], emojis: { cache: new Collection([[sf(555), { id: sf(555), name: 'pepe', animated: false }]]) }, iconURL: () => 'https://cdn.discordapp.com/icons/x/y.png' };
  const roles = new Collection();
  const add = (role) => { roles.set(role.id, role); return role; };
  add(makeRole(GID, '@everyone', 0));
  for (let k = 1; k <= 30; k++) add(makeRole(sf(10 + k), `Role ${k}`, k, { color: 0x3498db }));
  add(makeRole(sf(60), 'Mod', 40, { perms: P.BanMembers }));
  add(makeRole(sf(61), 'Nitro', 41, { managed: true }));
  add(makeRole(sf(62), 'Above the bot', 80));
  let n = 100;
  g.roles = { cache: roles, async fetch(id) { return roles.get(id) || null; }, async create(o) { const r = makeRole(sf(n++), o.name, 1, { color: o.colors?.primaryColor }); r.opts = o; g.created.push(r); return add(r); } };
  const members = new Collection();
  g.addMember = (id, { held = [], top = 1 } = {}) => {
    const cache = new Collection(held.map((r) => [r, roles.get(r)]));
    const m = {
      id, calls: [],
      roles: {
        cache, highest: { position: top },
        async add(list) { m.calls.push(['add', [...list]]); for (const r of list) cache.set(r, roles.get(r)); },
        async remove(list) { m.calls.push(['remove', [...list]]); for (const r of list) cache.delete(r); },
      },
    };
    members.set(id, m);
    return m;
  };
  const me = { id: sf(2), permissions: { has: () => true }, roles: { highest: { position: 50 } } };
  g.members = { me, async fetchMe() { return me; }, async fetch(id) { return members.get(id) || null; } };
  let msgId = 5000;
  const channels = new Collection();
  g.addChannel = (id, { type = ChannelType.GuildText, botCan = true, memberCan = true, refuse = null } = {}) => {
    const messages = new Collection();
    const c = {
      id, type, sent: [],
      permissionsFor: (who) => ({ has: () => (who === me ? botCan : memberCan) }),
      async send(payload) {
        refuse?.(payload);
        const m = { id: sf(msgId++), payload, edits: [], async edit(p) { refuse?.(p); m.edits.push(p); m.payload = p; return m; }, async delete() { messages.delete(m.id); m.deleted = true; } };
        messages.set(m.id, m); c.sent.push(m); return m;
      },
      messages: { async fetch(mid) { if (messages.has(mid)) return messages.get(mid); const e = new Error('Unknown Message'); e.code = 10008; throw e; }, store: messages },
    };
    channels.set(id, c);
    return c;
  };
  g.channels = { cache: channels, async fetch(id) { return channels.get(id) || null; } };
  return g;
}

function setup({ lang = 'en', owners = [], draws = [] } = {}) {
  const guild = fakeGuild();
  const store = memoryStore();
  const G = { get: async () => lang, client: { guilds: { cache: new Collection([[guild.id, guild]]) }, on: () => {} } };
  const errors = [];
  const studio = createStudio({ G, store, owners, baseUrl: 'https://bot.example', draw: async (o) => { draws.push(o); return PNG; }, logError: (...a) => errors.push(a) });
  const admin = guild.addMember(sf(3), { top: 45 });
  const user = guild.addMember(sf(4));
  const channel = guild.addChannel(sf(800));

  /** Runs one interaction and returns everything it did. */
  async function act(customId, { member = admin, values = [], fields = {}, manage = member === admin } = {}) {
    const log = { replies: [], edits: [], updates: [], follow: [], modal: null, deferred: null };
    const i = {
      customId, guildId: guild.id, guild, user: { id: member.id }, member, values, deferred: false, replied: false,
      memberPermissions: { has: () => manage }, inGuild: () => true, isFromMessage: () => true,
      fields: { getTextInputValue: (k) => fields[k] ?? '' },
      async reply(v) { log.replies.push(v); i.replied = true; },
      async deferReply(o) { log.deferred = o || true; i.deferred = true; },
      async deferUpdate() { log.deferredUpdate = true; i.deferred = true; },
      async update(v) { log.updates.push(v); i.replied = true; },
      async editReply(v) { log.edits.push(v); },
      async followUp(v) { log.follow.push(v); },
      async showModal(m) { log.modal = m.toJSON(); i.replied = true; },
    };
    await studio.onInteraction(i);
    // every message must be something Discord accepts
    for (const v of [...log.replies, ...log.edits, ...log.updates, ...log.follow]) {
      for (const c of v.components || []) c.toJSON();
      expect(nodes(v).filter((x) => x.type === 10).reduce((a, x) => a + x.content.length, 0)).toBeLessThanOrEqual(4000);
      expect((v.components || []).reduce((a, c) => a + countComponents(c), 0)).toBeLessThanOrEqual(40);
    }
    return log;
  }
  const make = async (data = {}, name = 'Games') => studio.api.create(guild, { name, data: { title: 'Pick', text: 'Choose', items: [{ role: sf(11) }, { role: sf(12) }], ...data } });
  const publish = async (p) => { const r = await studio.api.publish(guild, p, channel.id, admin); expect(r.ok).toBe(true); return last(channel.sent); };
  return { guild, store, G, studio, api: studio.api, admin, user, channel, act, make, publish, draws, errors };
}

/* ---------------------------------------------------------------- rules */
describe('rules', () => {
  const guild = fakeGuild();
  const me = guild.members.me;

  test('only harmless roles below the bot can be on a panel', () => {
    const of = (id) => roleIssue(guild.roles.cache.get(id), me, GID);
    expect(of(sf(11))).toBeNull();
    expect(of(GID)).toBe('everyone');
    expect(of(sf(60))).toBe('privileged');
    expect(of(sf(61))).toBe('managed');
    expect(of(sf(62))).toBe('above');
    expect(of(sf(99))).toBe('gone');
  });

  test('an admin can only add roles below their own highest role', () => {
    const role = guild.roles.cache.get(sf(20)); // position 10
    expect(actorCanGrant(role, { id: 'x', roles: { highest: { position: 11 } } }, guild)).toBe(true);
    expect(actorCanGrant(role, { id: 'x', roles: { highest: { position: 10 } } }, guild)).toBe(false);
    expect(actorCanGrant(role, { id: guild.ownerId, roles: { highest: { position: 0 } } }, guild)).toBe(true);
    expect(actorCanGrant(role, { id: 'x' }, guild, { botOwner: true })).toBe(true);
  });

  test('input is cleaned', () => {
    expect(parseColor('c8f135')).toBe('#C8F135');
    expect(parseColor('red')).toBeNull();
    expect(parseUrl('https://example.com/a.png')).toBe('https://example.com/a.png');
    expect(parseUrl('http://example.com/a.png')).toBeNull();
    expect(parseUrl('javascript:alert(1)')).toBeNull();
    expect(parseEmoji('🎮').emoji).toBe('🎮');
    expect(parseEmoji(':pepe:', guild.emojis.cache).emoji).toBe(`<:pepe:${sf(555)}>`);
    expect(parseEmoji('hello', guild.emojis.cache).ok).toBe(false);
    expect(parseEmoji('').ok).toBe(true);
  });

  test('a panel always comes out valid', () => {
    const p = normalizePanel({ mode: 'x', behavior: 'y', max: -3, accent: 'nope', banner: 'z', items: [{ role: sf(11), color: 'pink', emoji: 'abc' }, { role: sf(11) }, { role: 'bad' }, null] });
    expect(p.mode).toBe('buttons');
    expect(p.behavior).toBe('toggle');
    expect(p.max).toBe(0);
    expect(p.accent).toBeNull();
    expect(p.banner).toBe('auto');
    expect(p.items).toEqual([{ role: sf(11), label: '', emoji: '', desc: '', color: 'gray' }]);
    const many = Array.from({ length: 30 }, (_, k) => ({ role: sf(11 + k) }));
    expect(normalizePanel({ items: many }).items.length).toBe(25);
    expect(normalizePanel({ items: many, mode: 'both' }).items.length).toBe(20);
  });

  test('what a click does', () => {
    const items = [{ role: 'a' }, { role: 'b' }, { role: 'c' }];
    const plan = (behavior, chosen, has, max = 0) => planClick({ behavior, max, items }, chosen, has);
    expect(plan('toggle', ['a'], [])).toEqual({ add: ['a'], remove: [], note: null });
    expect(plan('toggle', ['a'], ['a'])).toEqual({ add: [], remove: ['a'], note: null });
    expect(plan('toggle', ['zz'], [])).toEqual({ add: [], remove: [], note: null });
    expect(plan('single', ['b'], ['a', 'x'])).toEqual({ add: ['b'], remove: ['a'], note: null });
    expect(plan('single', ['a'], ['a'])).toEqual({ add: [], remove: ['a'], note: null });
    expect(plan('verify', ['a'], ['a'])).toEqual({ add: [], remove: [], note: 'already' });
    expect(plan('remove', ['a'], [])).toEqual({ add: [], remove: [], note: 'nothing' });
    expect(plan('toggle', ['b', 'c'], ['a'], 2)).toEqual({ add: ['b'], remove: [], note: 'limit' });
    expect(plan('toggle', ['a', 'b'], ['a'], 1)).toEqual({ add: ['b'], remove: ['a'], note: null });
  });

  test('a panel from the old /roles feature keeps its roles and message', () => {
    const p = legacyPanel({ guild_id: GID, channel_id: 'C', message_id: 'M', title: 'Old', description: 'D', color: '#ff0000', roles: JSON.stringify([{ id: sf(11), label: 'One' }]) });
    expect(p.id).toBe(`L${GID}`);
    expect([p.channelId, p.messageId]).toEqual(['C', 'M']);
    expect(p.data.mode).toBe('menu');
    expect(p.data.accent).toBe('#FF0000');
    expect(p.data.items[0]).toMatchObject({ role: sf(11), label: 'One' });
    expect(legacyPanel({ guild_id: GID, roles: [] })).toBeNull();
  });

  test('the database store imports old panels once and reads string JSON', async () => {
    const queries = [];
    const old = [{ guild_id: GID, channel_id: null, message_id: null, roles: [{ id: sf(11) }] }];
    const sql = async (parts, ...values) => {
      const q = parts.join('?'); queries.push([q, values]);
      if (q.includes('to_regclass')) return [{ t: 'self_role_panels' }];
      if (q.startsWith('SELECT * FROM self_role_panels')) return old.splice(0);
      if (q.startsWith('SELECT * FROM role_panels WHERE id')) return [{ id: 'abc', guild_id: GID, name: 'N', data: JSON.stringify(JSON.stringify({ mode: 'both' })), rev: 2, uses: '7' }];
      return [];
    };
    const store = pgStore(sql);
    await store.init();
    expect(await store.importLegacy()).toBe(1);
    expect(await store.importLegacy()).toBe(0);
    expect(queries.filter(([q]) => q.startsWith('INSERT INTO role_panels')).length).toBe(1);
    expect(await store.get('abc')).toMatchObject({ guildId: GID, rev: 2, uses: 7, data: { mode: 'both' } });
  });

  test('every studio text exists in English and Turkish', () => {
    expect(Object.keys(TEXT.tr).sort()).toEqual(Object.keys(TEXT.en).sort());
    expect(t('az', 'menu_ph')).toBe(TEXT.az.menu_ph);
    expect(t('en', 'max_n', { n: 3 })).toContain('3');
  });
});

/* ---------------------------------------------------------------- the message members see */
describe('panel message', () => {
  const roles = (n) => new Map(Array.from({ length: n }, (_, k) => [sf(11 + k), { id: sf(11 + k), name: `Role ${k + 1}`, color: 0 }]));
  const panel = (data, n) => ({ id: 'pid', data: normalizePanel({ items: [...roles(n).keys()].map((role) => ({ role, emoji: '🎮', desc: 'd'.repeat(100) })), ...data }) });

  test('the biggest panels stay inside Discord limits', () => {
    for (const [mode, n] of [['buttons', 25], ['menu', 25], ['both', 20]]) {
      const out = buildPanel(panel({ mode, title: 't'.repeat(100), text: 'x'.repeat(1500), footer: 'f'.repeat(200), clear: true, accent: ACCENTS.lime }, n), { lang: 'en', roles: roles(n), bannerUrl: 'https://a.io/b.png', thumbUrl: 'https://a.io/t.png' });
      expect(out.flags & V2).toBeTruthy();
      expect(out.components.reduce((a, c) => a + countComponents(c), 0)).toBeLessThanOrEqual(40);
      expect(texts(out).length).toBeLessThanOrEqual(4000);
      for (const c of out.components) c.toJSON();
      expect(urls(out)).toEqual(['https://a.io/b.png', 'https://a.io/t.png']);
    }
  });

  test('buttons, menu or both', () => {
    const get = (mode) => ids(buildPanel(panel({ mode }, 3), { lang: 'en', roles: roles(3) }));
    expect(get('buttons')).toEqual([`rp:pid:${sf(11)}`, `rp:pid:${sf(12)}`, `rp:pid:${sf(13)}`]);
    expect(get('menu')).toEqual(['rpm:pid']);
    expect(get('both').length).toBe(4);
  });

  test('roles that cannot be handed out are not shown, and a preview cannot give roles', () => {
    const out = buildPanel(panel({ mode: 'buttons', clear: true }, 3), { lang: 'tr', roles: roles(2), preview: true });
    expect(ids(out).every((id) => id.startsWith('rsp:'))).toBe(true);
    expect(labels(out)).toEqual(['Role 1', 'Role 2', 'Hepsini kaldır']);
    expect(texts(out)).not.toContain(sf(13));
  });

  test('the banner is a real 1200x420 picture', async () => {
    const png = await drawRoleBanner({ title: 'Pick your favourite games and get pinged for every single one', server: 'Pixel', roles: [{ name: 'Valorant', color: 0xff0000 }], accent: '#C8F135', lang: 'tr' });
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 420]);
  });
});

/* ---------------------------------------------------------------- the studio */
describe('studio', () => {
  test('/roles opens the studio; members without Manage Roles are turned away', async () => {
    const s = setup();
    const out = [];
    const i = { guild: s.guild, user: { id: s.admin.id }, memberPermissions: { has: () => true }, async deferReply(o) { out.push(o); }, async editReply(v) { out.push(v); }, async reply(v) { out.push(v); } };
    await s.studio.command(i);
    expect(out[0].flags).toBe(MessageFlags.Ephemeral);
    expect(ids(out[1])).toEqual(['rs:new', 'rs:quick:colors', 'rs:quick:pings']);
    const no = await s.act('rs:new', { member: s.user });
    expect(texts(no.replies[0])).toContain('Manage Roles');
    expect(no.modal).toBeNull();
  });

  test('new panel, roles, every screen, publish', async () => {
    const s = setup();
    expect((await s.act('rs:new')).modal.custom_id).toBe('rs:m:new');
    const made = await s.act('rs:m:new', { fields: { name: 'Games', title: 'Pick a game', text: 'Tap away' } });
    const [p] = await s.api.listPanels(GID);
    expect(p).toMatchObject({ name: 'Games', data: { title: 'Pick a game' } });
    expect(ids(made.edits[0])).toContain(`rs:roles:${p.id}`);

    const picked = await s.act(`rs:pick:${p.id}`, { values: [sf(11), sf(12), sf(60), sf(62)] });
    expect(texts(picked.edits[0])).toContain('has staff permissions');
    expect((await s.api.guildPanel(GID, p.id)).data.items.map((x) => x.role)).toEqual([sf(11), sf(12)]);

    for (const screen of ['view', 'design', 'roles', 'rules', 'publish', 'del']) expect((await s.act(`rs:${screen}:${p.id}`)).edits.length).toBe(1);
    const preview = await s.act(`rs:preview:${p.id}`);
    expect(ids(preview.edits[0])[0]).toStartWith('rsp:');
    expect((await s.act('rs:open', { values: [p.id] })).edits.length).toBe(1);

    const sent = await s.act(`rs:send:${p.id}`, { values: [s.channel.id] });
    expect(texts(sent.edits[0])).toContain('live in');
    expect(s.channel.sent.length).toBe(1);
    const msg = s.channel.sent[0].payload;
    expect(msg.flags & V2).toBeTruthy();
    expect(msg.flags & MessageFlags.Ephemeral).toBeFalsy();
    expect(ids(msg)).toEqual([`rp:${p.id}:${sf(11)}`, `rp:${p.id}:${sf(12)}`]);
    expect(urls(msg)[0]).toMatch(new RegExp(`^https://bot\\.example/rolecard/${p.id}/\\d+\\.png$`));
  });

  test('every change updates the published message; the role editor works', async () => {
    const s = setup();
    const p = await s.make();
    const msg = await s.publish(p);
    const firstBanner = urls(msg.payload)[0];

    await s.act(`rs:mode:${p.id}`, { values: ['menu'] });
    expect(ids(msg.payload)).toEqual([`rpm:${p.id}`]);
    expect(urls(msg.payload)[0]).not.toBe(firstBanner);

    await s.act(`rs:mode:${p.id}`, { values: ['both'] });
    expect((await s.act(`rs:rtext:${p.id}:${sf(11)}`)).modal.custom_id).toBe(`rs:m:role:${p.id}:${sf(11)}`);
    await s.act(`rs:m:role:${p.id}:${sf(11)}`, { fields: { label: 'FPS', emoji: 'pepe', desc: 'Shooters' } });
    await s.act(`rs:color:${p.id}:${sf(11)}`, { values: ['green'] });
    await s.act(`rs:down:${p.id}:${sf(11)}`);
    let now = await s.api.guildPanel(GID, p.id);
    expect(now.data.items.map((x) => x.role)).toEqual([sf(12), sf(11)]);
    expect(now.data.items[1]).toEqual({ role: sf(11), label: 'FPS', emoji: `<:pepe:${sf(555)}>`, desc: 'Shooters', color: 'green' });
    expect(labels(msg.payload)).toContain('FPS');

    expect((await s.act(`rs:accent:${p.id}`, { values: ['custom'] })).modal.custom_id).toBe(`rs:m:accent:${p.id}`);
    await s.act(`rs:m:accent:${p.id}`, { fields: { v: '#123456' } });
    expect(msg.payload.components[0].toJSON().accent_color).toBe(0x123456);
    await s.act(`rs:accent:${p.id}`, { values: ['coral'] });
    await s.act(`rs:banner:${p.id}`, { values: ['url'] });
    await s.act(`rs:m:banner:${p.id}`, { fields: { v: 'https://img.example/x.png' } });
    expect(urls(msg.payload)[0]).toBe('https://img.example/x.png');
    const bad = await s.act(`rs:m:thumb:${p.id}`, { fields: { v: 'ftp://x' } });
    expect(texts(bad.edits[0])).toContain('https://');
    await s.act(`rs:thumb:${p.id}`, { values: ['server'] });
    await s.act(`rs:banner:${p.id}`, { values: ['none'] });
    expect(urls(msg.payload)).toEqual(['https://cdn.discordapp.com/icons/x/y.png']);
    for (const toggle of ['list', 'hint', 'clear']) await s.act(`rs:${toggle}:${p.id}`);
    expect(ids(msg.payload)).toContain(`rpx:${p.id}`);
    await s.act(`rs:behavior:${p.id}`, { values: ['single'] });
    await s.act(`rs:max:${p.id}`, { values: ['3'] });
    await s.act(`rs:require:${p.id}`, { values: [sf(13)] });
    await s.act(`rs:m:texts:${p.id}`, { fields: { name: 'New name', title: 'Fresh', text: 'Body', footer: 'Foot', placeholder: 'Here' } });
    await s.act(`rs:sort:${p.id}`);
    now = await s.api.guildPanel(GID, p.id);
    expect(now).toMatchObject({ name: 'New name', data: { behavior: 'single', max: 3, required: sf(13), footer: 'Foot', showList: false, hint: false, clear: true } });
    expect(texts(msg.payload)).toContain('## Fresh');
    expect(s.channel.sent.length).toBe(1);

    await s.act(`rs:drop:${p.id}:${sf(11)}`);
    expect((await s.api.guildPanel(GID, p.id)).data.items.map((x) => x.role)).toEqual([sf(12)]);
    expect(s.errors).toEqual([]);
  });

  test('moving, a deleted message, duplicate and delete', async () => {
    const s = setup();
    const p = await s.make();
    const first = await s.publish(p);
    const other = s.guild.addChannel(sf(801));
    await s.act(`rs:send:${p.id}`, { values: [other.id] });
    expect(first.deleted).toBe(true);
    expect(other.sent.length).toBe(1);

    await s.act(`rs:dup:${p.id}`);
    expect((await s.api.listPanels(GID)).map((x) => x.name)).toEqual(['Games', 'Games (2)']);

    await other.sent[0].delete();
    await s.act(`rs:hint:${p.id}`);
    expect(await s.api.guildPanel(GID, p.id)).toMatchObject({ channelId: null, messageId: null });

    await s.act(`rs:delyes:${p.id}`);
    expect((await s.api.listPanels(GID)).length).toBe(1);
  });

  test('a missing permission does not turn a published panel into a draft', async () => {
    const s = setup();
    const p = await s.make();
    await s.publish(p);
    s.channel.messages.fetch = async () => { const e = new Error('Missing Access'); e.code = 50001; throw e; };
    await s.act(`rs:hint:${p.id}`);
    expect((await s.api.guildPanel(GID, p.id)).channelId).toBe(s.channel.id);
  });

  test('publishing checks the channel and the roles', async () => {
    const s = setup();
    const p = await s.make();
    s.guild.addChannel(sf(802), { botCan: false });
    s.guild.addChannel(sf(803), { memberCan: false });
    s.guild.addChannel(sf(804), { type: ChannelType.GuildVoice });
    expect((await s.api.publish(s.guild, p, sf(802), s.admin)).error).toBe('pub_bot');
    expect((await s.api.publish(s.guild, p, sf(803), s.admin)).error).toBe('pub_you');
    expect((await s.api.publish(s.guild, p, sf(804), s.admin)).error).toBe('pub_channel');
    const empty = await s.make({ items: [] }, 'Empty');
    expect((await s.api.publish(s.guild, empty, s.channel.id, s.admin)).error).toBe('pub_noroles');
  });

  test('an emoji Discord refuses is dropped instead of failing', async () => {
    const s = setup();
    const p = await s.make({ items: [{ role: sf(11), emoji: '🎮' }] });
    const channel = s.guild.addChannel(sf(805), { refuse: (payload) => { if (nodes(payload).some((x) => x.emoji)) throw new Error('Invalid emoji'); } });
    const res = await s.api.publish(s.guild, p, channel.id, s.admin);
    expect(res).toMatchObject({ ok: true, stripped: true });
    await s.api.change(s.guild, await s.api.guildPanel(GID, p.id));
    expect(channel.sent[0].edits.length).toBe(1);
  });

  test('an admin below a panel role cannot post or restrict it', async () => {
    const s = setup();
    const p = await s.make({ items: [{ role: sf(40) }] }); // position 30
    const junior = s.guild.addMember(sf(5), { top: 10 });
    const send = await s.act(`rs:send:${p.id}`, { member: junior, manage: true, values: [s.channel.id] });
    expect(texts(send.edits[0])).toContain('above your highest role');
    expect(s.channel.sent.length).toBe(0);
    await s.act(`rs:require:${p.id}`, { member: junior, manage: true, values: [sf(11)] });
    expect((await s.api.guildPanel(GID, p.id)).data.required).toBeNull();
    const refused = [];
    const fresh = await s.make({ items: [] }, 'Other');
    refused.push(...(await s.api.setRoles(s.guild, junior, fresh, [sf(40), sf(11)])));
    expect(refused).toEqual([{ id: sf(40), why: 'yours' }]);
  });

  test('a panel of one server cannot be opened from another', async () => {
    const s = setup();
    const p = await s.make();
    expect(await s.api.guildPanel(sf(1234), p.id)).toBeNull();
  });

  test('quick start creates roles without permissions and a ready panel', async () => {
    const s = setup({ lang: 'tr' });
    expect(ids((await s.act('rs:quick:colors')).edits[0])).toContain('rs:quickgo:colors');
    await s.act('rs:quickgo:colors');
    expect(s.guild.created.length).toBe(8);
    expect(s.guild.created.every((r) => r.opts.permissions.length === 0)).toBe(true);
    expect(s.guild.created[0].opts.name).toBe('Kırmızı');
    const [p] = await s.api.listPanels(GID);
    expect(p.data).toMatchObject({ behavior: 'single', clear: true, title: 'İsim rengi' });
    expect(p.data.items.length).toBe(8);
  });

  test('the server setup posts a studio panel', async () => {
    const s = setup();
    const ok = await s.api.fromSetup({ guild: s.guild, channel: s.channel, roles: [s.guild.roles.cache.get(sf(11))], lang: 'en' });
    expect(ok).toBe(true);
    expect(s.channel.sent.length).toBe(1);
    const closed = s.guild.addChannel(sf(806), { botCan: false });
    expect(await s.api.fromSetup({ guild: s.guild, channel: closed, roles: [s.guild.roles.cache.get(sf(11))], lang: 'en' })).toBe(false);
    expect((await s.api.listPanels(GID)).length).toBe(1);
  });
});

/* ---------------------------------------------------------------- members */
describe('members', () => {
  const answer = (log) => texts(last(log.follow.length ? log.follow : log.edits));

  test('a button gives and takes the role, with a private answer', async () => {
    const s = setup();
    const p = await s.make();
    await s.publish(p);
    const on = await s.act(`rp:${p.id}:${sf(11)}`, { member: s.user });
    expect(on.deferred.flags).toBe(MessageFlags.Ephemeral);
    expect(answer(on)).toContain('Added');
    expect(s.user.roles.cache.has(sf(11))).toBe(true);
    const slow = await s.act(`rp:${p.id}:${sf(11)}`, { member: s.user });
    expect(answer(slow)).toContain('second');
    expect((await s.store.get(p.id)).uses).toBe(1);
  });

  test('the menu resets itself and answers privately', async () => {
    const s = setup();
    const p = await s.make({ mode: 'menu' });
    await s.publish(p);
    const out = await s.act(`rpm:${p.id}`, { member: s.user, values: [sf(11), sf(12)] });
    expect(out.updates.length).toBe(1);
    expect(out.updates[0].flags).toBe(V2);
    expect(out.follow[0].flags & MessageFlags.Ephemeral).toBeTruthy();
    expect(s.user.calls).toEqual([['add', [sf(11), sf(12)]]]);
  });

  test('only one, verify, required role, remove all and a limit', async () => {
    const s = setup();
    const one = await s.make({ behavior: 'single', clear: true }, 'one');
    s.user.roles.cache.set(sf(11), s.guild.roles.cache.get(sf(11)));
    await s.act(`rp:${one.id}:${sf(12)}`, { member: s.user });
    expect([...s.user.roles.cache.keys()]).toEqual([sf(12)]);

    const verify = await s.make({ behavior: 'verify' }, 'v');
    expect(answer(await s.act(`rp:${verify.id}:${sf(12)}`, { member: s.user }))).toContain('already');

    const locked = await s.make({ required: sf(20), items: [{ role: sf(13) }] }, 'l');
    expect(answer(await s.act(`rp:${locked.id}:${sf(13)}`, { member: s.user }))).toContain('need');
    expect(s.user.roles.cache.has(sf(13))).toBe(false);

    const other = s.guild.addMember(sf(6), { held: [sf(11), sf(12), sf(20)] });
    const clear = await s.make({ clear: true }, 'c');
    await s.act(`rpx:${clear.id}`, { member: other });
    expect([...other.roles.cache.keys()]).toEqual([sf(20)]);

    const capped = await s.make({ max: 1, mode: 'menu', items: [{ role: sf(14) }, { role: sf(15) }] }, 'm');
    const third = s.guild.addMember(sf(7));
    expect(answer(await s.act(`rpm:${capped.id}`, { member: third, values: [sf(14), sf(15)] }))).toContain('at most **1**');
    expect([...third.roles.cache.keys()]).toEqual([sf(14)]);
  });

  test('a role that became dangerous is never given', async () => {
    const s = setup();
    const p = await s.make();
    await s.publish(p);
    s.guild.roles.cache.get(sf(11)).permissions.has = (b) => b === P.Administrator;
    const out = await s.act(`rp:${p.id}:${sf(11)}`, { member: s.user });
    expect(answer(out)).toContain('no longer available');
    expect(s.user.calls).toEqual([]);
  });

  test('menus posted by the old /roles keep working; closed panels say so', async () => {
    const s = setup({ lang: 'az' });
    await s.store.insert(legacyPanel({ guild_id: GID, roles: [{ id: sf(11) }] }));
    const out = await s.act('gigglo:roles:pick', { member: s.user, values: [sf(11)] });
    expect(out.updates.length).toBe(0);
    expect(answer(out)).toContain('Əlavə');
    expect(s.user.roles.cache.has(sf(11))).toBe(true);
    expect(texts((await s.act(`rp:nothing:${sf(11)}`, { member: s.user })).replies[0])).toBe(TEXT.az.r_closed);
  });

  test('Discord refusing the change is explained', async () => {
    const s = setup();
    const p = await s.make();
    s.user.roles.add = async () => { throw new Error('Missing Permissions'); };
    expect(answer(await s.act(`rp:${p.id}:${sf(11)}`, { member: s.user }))).toContain('could not change');
  });
});

/* ---------------------------------------------------------------- web and install */
describe('wiring', () => {
  test('the banner picture is served only for panels that use it', async () => {
    const s = setup();
    const p = await s.make();
    expect(s.studio.web(new Request('https://bot.example/dashboard'))).toBeNull();
    const ok = await s.studio.web(new Request(`https://bot.example/rolecard/${p.id}/1.png`));
    expect([ok.status, ok.headers.get('content-type')]).toEqual([200, 'image/png']);
    expect((await s.studio.web(new Request('https://bot.example/rolecard/nope/1.png'))).status).toBe(404);
    await s.api.change(s.guild, { ...p, data: { ...p.data, banner: 'none' } });
    expect((await s.studio.web(new Request(`https://bot.example/rolecard/${p.id}/2.png`))).status).toBe(404);
    expect(publicUrl({ RENDER_EXTERNAL_URL: 'https://x.onrender.com/' })).toBe('https://x.onrender.com');
  });

  test('install registers /roles and the hooks', async () => {
    const defs = [], events = [];
    const G = { def: (c) => defs.push(c), get: async () => 'en', client: { on: (e) => events.push(e), guilds: { cache: new Collection() } } };
    await install(G, { store: memoryStore() });
    expect(defs[0].data.toJSON()).toMatchObject({ name: 'roles', default_member_permissions: String(P.ManageRoles), contexts: [0] });
    expect(defs[0].data.toJSON().options).toEqual([]);
    expect(events).toEqual(['interactionCreate']);
    expect(typeof globalThis.__rolesWeb).toBe('function');
    expect(typeof globalThis.__dashHooks.roles.publish).toBe('function');
    delete globalThis.__rolesWeb;
    delete globalThis.__dashHooks.roles;
  });
});
