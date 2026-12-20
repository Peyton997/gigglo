// Run: bun test test/setup-apply.test.mjs
// A tiny fake server (same shapes discord.js gives us) so the build, the permissions and the undo are checked without Discord.
import { describe, expect, test } from 'bun:test';
import { ChannelType, Collection, PermissionFlagsBits as P } from 'discord.js';
import { applyPlan, capacity, checkBot, undoSetup } from '../setup-apply.mjs';
import { validatePlan } from '../setup-core.mjs';
import { buildTemplate } from '../setup-templates.mjs';

function fakeGuild({ admin = true, community = true, perms = 0n, roles = [], failChannel = null, failCode = 50013 } = {}) {
  let n = 100;
  const g = { id: 'G', features: community ? ['COMMUNITY'] : [], client: { user: { id: 'BOT' } }, log: [] };
  g.roles = {
    cache: new Collection(roles.map((r) => [r.id, r])),
    async create(o) { const r = { id: `r${++n}`, name: o.name, managed: false, opts: o, async delete() { g.roles.cache.delete(r.id); g.log.push(`del ${r.id}`); } }; g.roles.cache.set(r.id, r); g.log.push(`role ${o.name}`); return r; },
    async setPositions(list) { g.positions = list; },
    async fetch(id) { return g.roles.cache.get(id) || null; },
  };
  g.channels = {
    cache: new Collection(),
    async create(o) {
      if (failChannel && o.name.includes(failChannel)) { const e = new Error('nope'); e.code = failCode; throw e; }
      if (!community && [ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildStageVoice].includes(o.type)) { const e = new Error('type'); e.code = 50024; throw e; }
      const c = { id: `c${++n}`, name: o.name, type: o.type, parentId: o.parent ?? null, opts: o, sent: [], isVoiceBased: () => o.type === ChannelType.GuildVoice || o.type === ChannelType.GuildStageVoice,
        async send(m) { c.sent.push(m); }, async delete() { g.channels.cache.delete(c.id); g.log.push(`del ${c.id}`); } };
      g.channels.cache.set(c.id, c); return c;
    },
    async fetch(id) { return g.channels.cache.get(id) || null; },
  };
  g.members = { me: { id: 'BOT', permissions: { bitfield: admin ? P.Administrator : perms, has: (b) => (admin ? true : (perms & b) === b) }, roles: { highest: { position: 30 } } } };
  return g;
}
const plan = (id = 'community') => buildTemplate(id, 'en').plan;
const run = (guild, p, extra = {}) => applyPlan({ guild, plan: p, pause: 0, sleep: async () => {}, ...extra });

describe('preflight', () => {
  test('administrator passes, missing permissions are named', () => {
    expect(checkBot(fakeGuild())).toMatchObject({ ok: true, admin: true });
    expect(checkBot(fakeGuild({ admin: false, perms: P.ManageRoles }))).toMatchObject({ ok: false, missing: ['ManageChannels'] });
  });
  test('capacity counts what is already there', () => {
    const g = fakeGuild();
    expect(capacity(g, plan()).ok).toBe(true);
    for (let i = 0; i < 495; i++) g.channels.cache.set(`x${i}`, { id: `x${i}` });
    expect(capacity(g, plan()).ok).toBe(false);
  });
});

describe('build', () => {
  test('creates roles, categories, channels and posts, and returns every id it made', async () => {
    const g = fakeGuild(); const p = plan();
    const r = await run(g, p);
    expect(r.failed).toEqual([]);
    expect(r.created.roles.length).toBe(p.roles.length);
    expect(r.created.channels.length).toBe(p.categories.length + p.categories.reduce((n, c) => n + c.channels.length, 0));
    expect(r.posts).toBe(2);
    const rules = [...g.channels.cache.values()].find((c) => c.name.endsWith('rules'));
    expect(rules.sent[0].embeds[0].data.description).toContain('Be kind');
    expect(rules.sent[0].allowedMentions).toEqual({ parse: [] });
  });
  test('roles never get Administrator and keep the plan order under the bot role', async () => {
    const g = fakeGuild(); await run(g, plan());
    for (const role of g.roles.cache.values()) expect(role.opts.permissions & P.Administrator).toBe(0n);
    expect(g.positions[0].position).toBe(29);
    expect(g.positions[1].position).toBe(28);
  });
  test('a bot without a permission cannot hand it out: the role is reduced, not rejected', async () => {
    const g = fakeGuild({ admin: false, perms: P.ManageRoles | P.ManageChannels | P.ViewChannel | P.SendMessages });
    const r = await run(g, plan());
    expect(r.reducedPerms).toBeGreaterThan(0);
    expect(r.failed).toEqual([]);
  });
  test('private staff area: @everyone cannot view, staff roles can, the bot keeps access', async () => {
    const g = fakeGuild(); const r = await run(g, plan());
    const staff = [...g.channels.cache.values()].find((c) => c.type === ChannelType.GuildCategory && /Staff/.test(c.name));
    const ow = staff.opts.permissionOverwrites;
    expect(ow.find((o) => o.id === 'G').deny & P.ViewChannel).toBe(P.ViewChannel);
    const modRoleId = r.roles.find((x) => x.key === 'mod').id;
    expect(ow.find((o) => o.id === modRoleId).allow & P.ViewChannel).toBe(P.ViewChannel);
    expect(ow.find((o) => o.id === 'BOT')).toBeTruthy();
    const log = [...g.channels.cache.values()].find((c) => c.name.endsWith('mod-log'));
    expect(log.opts.permissionOverwrites.find((o) => o.id === 'G').deny & P.ViewChannel).toBe(P.ViewChannel);
  });
  test('read-only channels deny sending for everyone but the listed roles', async () => {
    const g = fakeGuild(); const r = await run(g, plan());
    const rules = [...g.channels.cache.values()].find((c) => c.name.endsWith('rules'));
    const ow = rules.opts.permissionOverwrites;
    expect(ow.find((o) => o.id === 'G').deny & P.SendMessages).toBe(P.SendMessages);
    expect(ow.find((o) => o.id === r.roles.find((x) => x.key === 'admin').id).allow & P.SendMessages).toBe(P.SendMessages);
  });
  test('running the same plan twice reuses everything and posts nothing again', async () => {
    const g = fakeGuild(); const p = plan();
    await run(g, p);
    const before = g.channels.cache.size;
    const r2 = await run(g, p);
    expect(g.channels.cache.size).toBe(before);
    expect(r2.created.roles).toEqual([]); expect(r2.created.channels).toEqual([]); expect(r2.posts).toBe(0);
    expect(r2.reused).toBeGreaterThan(20);
  });
  test('a server without Community gets plain text/voice instead of announcement/forum/stage', async () => {
    const g = fakeGuild({ community: false }); const r = await run(g, plan());
    expect(r.failed).toEqual([]);
    expect(r.fallbacks).toBeGreaterThan(0);
    expect([...g.channels.cache.values()].some((c) => c.type === ChannelType.GuildAnnouncement)).toBe(false);
  });
  test('repeated permission errors stop the channel phase instead of hammering Discord', async () => {
    const g = fakeGuild({ failChannel: '┃', failCode: 50013 });
    const r = await run(g, plan());
    expect(r.aborted).toBe('channels');
    expect(r.failed.length).toBeLessThan(10);
  });
  test('progress counts up to the total', async () => {
    const g = fakeGuild(); const seen = [];
    await run(g, plan(), { onProgress: (p) => seen.push(p) });
    expect(seen.at(-1).done).toBe(seen.at(-1).total);
  });
});

describe('features', () => {
  test('hooks get channels and roles by plan key; missing hooks are reported as skipped; failures do not stop the rest', async () => {
    const g = fakeGuild(); const calls = [];
    const hooks = {
      tickets: { apply: async ({ params, ref }) => { calls.push(['tickets', ref.channel(params.panel).name, ref.roleIds(params.staff).length]); return { ok: true, detail: 'panel', createdChannels: ['extra1'] }; } },
      guard: { apply: async () => { throw new Error('boom'); } },
      modlog: { apply: async ({ params, ref }) => { calls.push(['modlog', ref.channel(params.channel).name]); return { ok: true }; } },
    };
    const r = await run(g, plan(), { hooks });
    expect(calls[0][0]).toBe('tickets'); expect(calls[0][2]).toBe(2);
    expect(r.features.find((f) => f.name === 'guard')).toMatchObject({ ok: false, error: 'boom' });
    expect(r.features.find((f) => f.name === 'voiceRooms')).toMatchObject({ ok: false, skipped: true });
    expect(r.created.channels).toContain('extra1');
  });
  test('options can switch features and posts off', async () => {
    const g = fakeGuild(); const r = await run(g, plan(), { options: { features: false, posts: false }, hooks: { tickets: { apply: async () => { throw new Error('should not run'); } } } });
    expect(r.features).toEqual([]); expect(r.posts).toBe(0);
  });
});

describe('undo', () => {
  test('deletes exactly the ids a setup made, children before their category, and ignores what is already gone', async () => {
    const g = fakeGuild({ roles: [{ id: 'old', name: 'Old role', managed: false }] });
    const r = await run(g, plan());
    const last = [...g.channels.cache.keys()].at(-1);
    g.channels.cache.delete(last); // someone already removed one
    const u = await undoSetup(g, r.created, { pause: 0, sleep: async () => {} });
    expect(u.gone).toBe(1);
    expect(g.channels.cache.size).toBe(0);
    expect([...g.roles.cache.keys()]).toEqual(['old']);
    const at = (id) => g.log.findIndex((x) => x === `del ${id}`);
    expect(at(r.channels[0].id)).toBeGreaterThan(at(r.channels[1].id)); // category after its first channel
  });
});

describe('a hand-made plan', () => {
  test('loose channels are created without a parent', async () => {
    const { plan: p } = validatePlan({ roles: [], categories: [{ loose: true, name: '', channels: [{ name: 'hello', type: 'text' }] }] });
    const g = fakeGuild(); await run(g, p);
    const c = [...g.channels.cache.values()][0];
    expect(c.parentId).toBeNull();
  });
});
