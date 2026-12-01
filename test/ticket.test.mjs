// Run: bun test test/ticket.test.mjs
// Uses an in-memory store and fake Discord objects, so no token or database is needed.
import { beforeEach, describe, expect, test } from 'bun:test';
import { PermissionFlagsBits as P } from 'discord.js';
import { TYPES, buildOverwrites, channelName, formatDuration, install, renderTranscript } from '../ticket.mjs';

/* ---------- in-memory store with the same interface as pgStore ---------- */
function memStore() {
  const cfg = new Map();
  const tickets = [];
  let id = 0;
  const c = (g) => { if (!cfg.has(g)) cfg.set(g, { categoryId: null, logChannelId: null, panelChannelId: null, panelMessageId: null, staffRoles: [], maxOpen: 2, counter: 0 }); return cfg.get(g); };
  return {
    tickets,
    async init() {},
    async getConfig(g) { const x = c(g); return { ...x, staffRoles: [...x.staffRoles] }; },
    async saveSetup(g, s) { Object.assign(c(g), s); },
    async setStaff(g, roles) { c(g).staffRoles = [...roles]; },
    async nextNumber(g) { return ++c(g).counter; },
    async create(t) { const r = { ...t, id: ++id, status: 'open', claimedBy: null, priority: 'normal' }; tickets.push(r); return { ...r }; },
    async byChannel(ch) { const r = [...tickets].reverse().find((t) => t.channelId === ch); return r ? { ...r, answers: [...r.answers] } : null; },
    async openOf(g, u) { return tickets.filter((t) => t.guildId === g && t.openerId === u && t.status === 'open').map((t) => ({ ...t })); },
    async countOpen(g) { return tickets.filter((t) => t.guildId === g && t.status === 'open').length; },
    async setClaim(ch, u) { const t = tickets.find((x) => x.channelId === ch && x.status === 'open'); if (t) t.claimedBy = u; },
    async setPriority(ch, p) { const t = tickets.find((x) => x.channelId === ch && x.status === 'open'); if (t) t.priority = p; },
    async close(ch, by, reason) {
      const t = tickets.find((x) => x.channelId === ch && x.status === 'open');
      if (!t) return null;
      Object.assign(t, { status: 'closed', closedBy: by, closeReason: reason });
      return { ...t };
    },
  };
}

/* ---------- fake Discord ---------- */
class Coll extends Map { last() { return [...this.values()].pop(); } }
const GID = 'g1', ME = 'bot1', ADMIN = 'u-admin', STAFF = 'u-staff', STAFF2 = 'u-staff2', USER = 'u-user', USER2 = 'u-user2';
const ROLE_STAFF = 'r-staff';

function makeEnv() {
  const handlers = {};
  const sent = []; // { channelId, payload }
  const dms = [];
  const deleted = [];
  const channels = new Map();
  let nextCh = 100;
  const mkChannel = (id, extra = {}) => {
    const ch = { id, name: extra.name || id, ...extra, messages: { fetch: async () => new Coll() },
      send: async (payload) => { sent.push({ channelId: id, payload }); return { id: `m${sent.length}` }; },
      delete: async () => { deleted.push(id); channels.delete(id); },
      permissionOverwrites: { edit: async () => {}, delete: async () => {} },
      permissionsFor: () => ({ has: () => true }) };
    channels.set(id, ch);
    return ch;
  };
  mkChannel('panel'); mkChannel('log'); mkChannel('cat', { name: 'Tickets' });
  const created = [];
  const guild = {
    id: GID, name: 'Dev Server',
    channels: { cache: channels, create: async (opts) => { const ch = mkChannel(`t${nextCh++}`, { name: opts.name }); created.push({ ch, opts }); return ch; } },
    roles: { cache: new Map([[ROLE_STAFF, {}]]) },
    members: { me: {}, fetch: async () => null },
  };
  const client = {
    user: { id: ME },
    on: (ev, fn) => { (handlers[ev] ||= []).push(fn); },
    users: { fetch: async (id) => ({ send: async (p) => { dms.push({ id, p }); } }) },
  };
  let command;
  const G = { client, sql: null, get: async () => 'en', def: (c) => { command = c; }, U: new Map() };
  return { G, client, handlers, sent, dms, deleted, guild, channels, created, getCommand: () => command };
}

// A permission set: pass the permissions the user "has" (by bit) and their role ids.
function mem(perms = [], roles = []) {
  return { memberPermissions: { has: (p) => perms.includes(p) }, member: { roles: { cache: new Map(roles.map((r) => [r, {}])) } } };
}

function inter(env, { userId, perms, roles, channelId = 'panel', customId, type = 'button', fields = {}, ...rest }) {
  const out = { replies: [], updates: [], modals: [], edits: [], follow: [] };
  const i = {
    guildId: GID, guild: env.guild, inGuild: () => true, customId, channelId,
    channel: env.channels.get(channelId), user: { id: userId, username: `name_${userId}`, tag: `name_${userId}#0` },
    ...mem(perms, roles),
    isButton: () => type === 'button', isModalSubmit: () => type === 'modal',
    fields: { getTextInputValue: (k) => fields[k] ?? '' },
    reply: async (p) => { out.replies.push(p); i.replied = true; },
    deferReply: async () => { i.deferred = true; },
    editReply: async (p) => { out.edits.push(p); },
    update: async (p) => { out.updates.push(p); },
    followUp: async (p) => { out.follow.push(p); },
    showModal: async (m) => { out.modals.push(m); },
    ...rest,
  };
  return { i, out };
}

const fire = async (env, i) => { for (const h of env.handlers.interactionCreate) await h(i); };
const text = (x) => (typeof x === 'string' ? x : x?.content || '');

function slash(env, { userId, perms, roles, channelId = 'panel', group = null, sub, opts = {} }) {
  const out = { replies: [], edits: [] };
  const e = {
    guildId: GID, guild: env.guild, channelId, channel: env.channels.get(channelId), user: { id: userId, username: `name_${userId}` },
    ...mem(perms, roles),
    options: {
      getSubcommandGroup: () => group, getSubcommand: () => sub,
      getRole: (k) => opts[k], getChannel: (k) => opts[k] ?? null, getInteger: (k) => opts[k] ?? null, getUser: (k) => opts[k],
    },
    reply: async (p) => { out.replies.push(p); }, deferReply: async () => {}, editReply: async (p) => { out.edits.push(p); },
  };
  return { e, out };
}

let env, store;
beforeEach(async () => {
  delete process.env.OWNER_IDS;
  Bun.env.OWNER_IDS = '';
  env = makeEnv(); store = memStore();
  await install(env.G, { store });
});

/* ------------------------------------------------------------------ pure helpers */
describe('helpers', () => {
  test('channelName is safe and padded', () => {
    expect(channelName(42, 'Ali Veli')).toBe('ticket-0042-ali-veli');
    expect(channelName(7, 'Çağrı_İ')).toMatch(/^ticket-0007-[a-z0-9-]+$/);
    expect(channelName(1, '!!!')).toBe('ticket-0001-user');
    expect(channelName(1, 'x'.repeat(200)).length).toBeLessThanOrEqual(100);
  });

  test('overwrites hide the channel from @everyone and give the opener/staff/bot access', () => {
    const o = buildOverwrites({ guildId: GID, openerId: USER, staffRoleIds: [ROLE_STAFF], botId: ME });
    expect(o[0]).toEqual({ id: GID, deny: [P.ViewChannel] });
    expect(o.find((x) => x.id === USER).allow).toContain(P.ViewChannel);
    expect(o.find((x) => x.id === ROLE_STAFF).allow).toContain(P.ManageMessages);
    expect(o.find((x) => x.id === ME).allow).toContain(P.ManageChannels);
  });

  test('transcript escapes HTML', () => {
    const html = renderTranscript({
      guildName: '<b>S</b>', ticket: { number: 3, createdAt: 0 }, typeName: 'Bug',
      messages: [{ createdTimestamp: 1000, authorTag: 'a<script>', bot: false, content: '<img src=x onerror=alert(1)>\nline2', attachments: [{ name: 'a"b', url: 'https://x/y' }], embeds: [] }],
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).toContain('line2');
  });

  test('duration', () => {
    expect(formatDuration(5 * 60000)).toBe('5m');
    expect(formatDuration(90 * 60000)).toBe('1h 30m');
    expect(formatDuration(72 * 3600000)).toBe('3d 0h');
  });

  test('every ticket type fits Discord modal limits', () => {
    expect(TYPES.length).toBe(7);
    for (const t of TYPES) {
      expect(t.questions.length).toBeGreaterThan(0);
      expect(t.questions.length).toBeLessThanOrEqual(5);
      for (const q of t.questions) for (const l of ['en', 'tr', 'az']) expect(q.label[l].length).toBeLessThanOrEqual(45);
      for (const l of ['en', 'tr', 'az']) expect(t.name[l].length).toBeLessThanOrEqual(45);
    }
  });
});

/* ------------------------------------------------------------------ staff role command */
describe('/ticket yetkili', () => {
  const role = { id: ROLE_STAFF };

  test('a normal member cannot add a staff role', async () => {
    const { e, out } = slash(env, { userId: USER, group: 'yetkili', sub: 'ekle', opts: { rol: role } });
    await env.getCommand().execute(e);
    expect(text(out.replies[0])).toContain('🔒');
    expect((await store.getConfig(GID)).staffRoles).toEqual([]);
  });

  test('a support-role member (not admin) cannot add a staff role either', async () => {
    await store.setStaff(GID, [ROLE_STAFF]);
    const { e, out } = slash(env, { userId: STAFF, roles: [ROLE_STAFF], group: 'yetkili', sub: 'ekle', opts: { rol: { id: 'r-other' } } });
    await env.getCommand().execute(e);
    expect(text(out.replies[0])).toContain('🔒');
    expect((await store.getConfig(GID)).staffRoles).toEqual([ROLE_STAFF]);
  });

  test('Manage Server can add, list, and remove; duplicates are refused', async () => {
    const as = (sub, opts) => slash(env, { userId: ADMIN, perms: [P.ManageGuild], group: 'yetkili', sub, opts });
    let r = as('ekle', { rol: role }); await env.getCommand().execute(r.e);
    expect((await store.getConfig(GID)).staffRoles).toEqual([ROLE_STAFF]);
    expect(text(r.out.replies[0])).toContain('✅');

    r = as('ekle', { rol: role }); await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('already');
    expect((await store.getConfig(GID)).staffRoles).toEqual([ROLE_STAFF]);

    r = as('liste', {}); await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain(`<@&${ROLE_STAFF}>`);

    r = as('sil', { rol: role }); await env.getCommand().execute(r.e);
    expect((await store.getConfig(GID)).staffRoles).toEqual([]);
    r = as('sil', { rol: role }); await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('not a support role');
  });

  test('Administrator and bot owners also work', async () => {
    let r = slash(env, { userId: ADMIN, perms: [P.Administrator], group: 'yetkili', sub: 'ekle', opts: { rol: role } });
    await env.getCommand().execute(r.e);
    expect((await store.getConfig(GID)).staffRoles).toEqual([ROLE_STAFF]);

    await store.setStaff(GID, []);
    Bun.env.OWNER_IDS = `x, ${USER2}`;
    r = slash(env, { userId: USER2, group: 'yetkili', sub: 'ekle', opts: { rol: role } });
    await env.getCommand().execute(r.e);
    expect((await store.getConfig(GID)).staffRoles).toEqual([ROLE_STAFF]);
  });

  test('command is registered as slash-only', () => {
    expect(env.getCommand().slashOnly).toBe(true);
    expect(env.getCommand().data.name).toBe('ticket');
    expect(env.getCommand().data.toJSON().options.map((o) => o.name).sort()).toEqual(['cikar', 'durum', 'ekle', 'kur', 'yetkili']);
  });
});

/* ------------------------------------------------------------------ setup + opening */
async function setup({ withStaff = true, maxOpen } = {}) {
  if (withStaff) await store.setStaff(GID, [ROLE_STAFF]);
  const r = slash(env, {
    userId: ADMIN, perms: [P.ManageGuild], sub: 'kur',
    opts: { 'panel-kanal': env.channels.get('panel'), kategori: env.channels.get('cat'), 'log-kanal': env.channels.get('log'), 'maks-acik': maxOpen ?? null },
  });
  await env.getCommand().execute(r.e);
  return r;
}

async function openTicket(userId, typeId = 'bug', fields = { q0: '1.2.3', q1: 'it broke', q2: '' }) {
  const { i, out } = inter(env, { userId, type: 'modal', customId: `tk:form:${typeId}`, fields });
  await fire(env, i);
  return { i, out };
}

describe('setup', () => {
  test('non-admin cannot run kur', async () => {
    const r = slash(env, { userId: USER, sub: 'kur', opts: { 'panel-kanal': env.channels.get('panel'), kategori: env.channels.get('cat') } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('🔒');
    expect(env.sent.length).toBe(0);
  });

  test('kur posts a panel with 7 buttons in 2 rows and saves the config', async () => {
    const r = await setup({ withStaff: false });
    const panel = env.sent.find((s) => s.channelId === 'panel').payload;
    const buttons = panel.components.flatMap((row) => row.components.map((b) => b.toJSON().custom_id));
    expect(panel.components.length).toBe(2);
    expect(buttons).toEqual(TYPES.map((t) => `tk:open:${t.id}`));
    const cfg = await store.getConfig(GID);
    expect(cfg.categoryId).toBe('cat');
    expect(cfg.logChannelId).toBe('log');
    expect(cfg.maxOpen).toBe(2);
    expect(text(r.out.edits[0])).toContain('/ticket yetkili ekle'); // reminds about the missing staff role
  });
});

describe('opening a ticket', () => {
  test('refuses while the system is not set up or has no staff role', async () => {
    let { i, out } = inter(env, { userId: USER, customId: 'tk:open:bug' });
    await fire(env, i);
    expect(out.modals.length).toBe(0);
    expect(text(out.replies[0])).toContain('not set up');

    await setup({ withStaff: false });
    ({ i, out } = inter(env, { userId: USER, customId: 'tk:open:bug' }));
    await fire(env, i);
    expect(out.modals.length).toBe(0);
  });

  test('every button opens a modal with the right number of inputs', async () => {
    await setup();
    for (const t of TYPES) {
      const { i, out } = inter(env, { userId: `${USER}-${t.id}`, customId: `tk:open:${t.id}` });
      await fire(env, i);
      const m = out.modals[0].toJSON();
      expect(m.custom_id).toBe(`tk:form:${t.id}`);
      expect(m.components.length).toBe(t.questions.length);
    }
  });

  test('form submit creates a private channel, stores the ticket, posts the welcome message', async () => {
    await setup();
    const { out } = await openTicket(USER);
    expect(env.created.length).toBe(1);
    const { ch, opts } = env.created[0];
    expect(opts.name).toBe('ticket-0001-name-u-user');
    expect(opts.parent).toBe('cat');
    expect(opts.permissionOverwrites[0]).toEqual({ id: GID, deny: [P.ViewChannel] });
    expect(opts.permissionOverwrites.map((o) => o.id)).toEqual([GID, USER, ROLE_STAFF, ME]);

    const t = store.tickets[0];
    expect(t).toMatchObject({ number: 1, channelId: ch.id, openerId: USER, type: 'bug', status: 'open' });
    expect(t.answers.map((a) => a.a)).toEqual(['1.2.3', 'it broke', '']);

    const msg = env.sent.find((s) => s.channelId === ch.id).payload;
    expect(msg.content).toContain(`<@${USER}>`);
    expect(msg.content).toContain(`<@&${ROLE_STAFF}>`);
    expect(msg.allowedMentions).toEqual({ users: [USER], roles: [ROLE_STAFF] });
    const buttons = msg.components[0].components.map((b) => b.toJSON().custom_id);
    expect(buttons).toEqual(['tk:claim', 'tk:prio', 'tk:close']);
    const embedJson = msg.embeds[0].toJSON();
    expect(embedJson.fields.some((f) => f.value === 'it broke')).toBe(true);
    expect(embedJson.fields.some((f) => f.value === '—')).toBe(true); // empty optional answer
    expect(text(out.edits[0])).toContain(`<#${ch.id}>`);
  });

  test('ticket numbers count up per guild', async () => {
    await setup({ maxOpen: 5 });
    await openTicket(USER); await openTicket(USER2);
    expect(store.tickets.map((t) => t.number)).toEqual([1, 2]);
  });

  test('per-user open limit (and a deleted channel does not count)', async () => {
    await setup({ maxOpen: 1 });
    await openTicket(USER);
    const { i, out } = inter(env, { userId: USER, customId: 'tk:open:support' });
    await fire(env, i);
    expect(out.modals.length).toBe(0);
    expect(text(out.replies[0])).toContain('1 open ticket');

    env.channels.delete(store.tickets[0].channelId); // channel removed behind our back
    const again = inter(env, { userId: USER, customId: 'tk:open:support' });
    await fire(env, again.i);
    // still on the 15 s cooldown from the first open, never a limit message
    expect(again.out.modals.length + again.out.replies.length).toBe(1);
    expect(text(again.out.replies[0] || '')).not.toContain('open ticket');
  });

  test('channel creation failure gives a friendly message and no ticket row', async () => {
    await setup();
    env.guild.channels.create = async () => { throw new Error('Missing Permissions'); };
    const { out } = await openTicket(USER);
    expect(text(out.edits[0])).toContain('could not create');
    expect(store.tickets.length).toBe(0);
  });
});

/* ------------------------------------------------------------------ claim / priority / close */
async function withTicket() {
  await setup({ maxOpen: 5 });
  await openTicket(USER);
  return store.tickets[0].channelId;
}

describe('claim and priority', () => {
  test('only staff can claim; claiming and releasing toggles', async () => {
    const ch = await withTicket();
    let r = inter(env, { userId: USER, channelId: ch, customId: 'tk:claim' });
    await fire(env, r.i);
    expect(text(r.out.replies[0])).toContain('🔒');
    expect(store.tickets[0].claimedBy).toBeNull();

    r = inter(env, { userId: STAFF, roles: [ROLE_STAFF], channelId: ch, customId: 'tk:claim' });
    await fire(env, r.i);
    expect(store.tickets[0].claimedBy).toBe(STAFF);
    expect(r.out.updates.length).toBe(1);

    // another staff member cannot steal it
    r = inter(env, { userId: STAFF2, roles: [ROLE_STAFF], channelId: ch, customId: 'tk:claim' });
    await fire(env, r.i);
    expect(text(r.out.replies[0])).toContain(`<@${STAFF}>`);
    expect(store.tickets[0].claimedBy).toBe(STAFF);

    // the owner of the claim releases it
    r = inter(env, { userId: STAFF, roles: [ROLE_STAFF], channelId: ch, customId: 'tk:claim' });
    await fire(env, r.i);
    expect(store.tickets[0].claimedBy).toBeNull();
  });

  test('priority toggles for staff only', async () => {
    const ch = await withTicket();
    let r = inter(env, { userId: USER, channelId: ch, customId: 'tk:prio' });
    await fire(env, r.i);
    expect(store.tickets[0].priority).toBe('normal');

    r = inter(env, { userId: STAFF, roles: [ROLE_STAFF], channelId: ch, customId: 'tk:prio' });
    await fire(env, r.i);
    expect(store.tickets[0].priority).toBe('urgent');
    r = inter(env, { userId: STAFF, roles: [ROLE_STAFF], channelId: ch, customId: 'tk:prio' });
    await fire(env, r.i);
    expect(store.tickets[0].priority).toBe('normal');
  });

  test('buttons outside a ticket channel are harmless', async () => {
    await withTicket();
    const r = inter(env, { userId: STAFF, roles: [ROLE_STAFF], channelId: 'panel', customId: 'tk:claim' });
    await fire(env, r.i);
    expect(text(r.out.replies[0])).toContain('not a ticket');
  });
});

describe('closing', () => {
  const realSetTimeout = globalThis.setTimeout;
  let timers;
  beforeEach(() => { timers = []; globalThis.setTimeout = (fn) => { timers.push(fn); return 0; }; });
  const restore = () => { globalThis.setTimeout = realSetTimeout; };

  test('close button: stranger is refused, opener gets the reason form', async () => {
    const ch = await withTicket();
    let r = inter(env, { userId: USER2, channelId: ch, customId: 'tk:close' });
    await fire(env, r.i);
    expect(r.out.modals.length).toBe(0);
    expect(text(r.out.replies[0])).toContain('🔒');

    r = inter(env, { userId: USER, channelId: ch, customId: 'tk:close' });
    await fire(env, r.i);
    expect(r.out.modals[0].toJSON().custom_id).toBe('tk:closeform');
    restore();
  });

  test('closing sends transcript to the log channel and the opener, then deletes the channel; double submit closes once', async () => {
    const ch = await withTicket();
    const channel = env.channels.get(ch);
    const msgs = new Coll([['1', { createdTimestamp: 1000, author: { tag: 'u#1', bot: false }, content: 'hello <b>', attachments: new Map(), embeds: [] }]]);
    channel.messages.fetch = async () => msgs;

    const a = inter(env, { userId: STAFF, roles: [ROLE_STAFF], channelId: ch, type: 'modal', customId: 'tk:closeform', fields: { reason: 'solved' } });
    const b = inter(env, { userId: STAFF, roles: [ROLE_STAFF], channelId: ch, type: 'modal', customId: 'tk:closeform', fields: { reason: 'solved' } });
    await fire(env, a.i);
    await fire(env, b.i);

    expect(store.tickets[0].status).toBe('closed');
    expect(store.tickets[0].closeReason).toBe('solved');
    expect(text(a.out.edits[0])).toContain('Closing in 10');
    expect(text(b.out.edits[0])).toContain('already closed');

    const logs = env.sent.filter((s) => s.channelId === 'log');
    expect(logs.length).toBe(1);
    expect(logs[0].payload.files.length).toBe(1);
    const html = logs[0].payload.files[0].attachment.toString();
    expect(html).toContain('hello &lt;b&gt;');
    expect(env.dms.length).toBe(1);
    expect(env.dms[0].id).toBe(USER);

    expect(timers.length).toBe(1);
    timers[0]();
    await Promise.resolve();
    expect(env.deleted).toContain(ch);
    restore();
  });

  test('works without a log channel and with closed DMs', async () => {
    const ch = await withTicket();
    await store.saveSetup(GID, { categoryId: 'cat', logChannelId: null, panelChannelId: 'panel', panelMessageId: null, maxOpen: 5 });
    env.client.users.fetch = async () => ({ send: async () => { throw new Error('Cannot send messages to this user'); } });
    const a = inter(env, { userId: USER, channelId: ch, type: 'modal', customId: 'tk:closeform', fields: { reason: '' } });
    await fire(env, a.i);
    expect(store.tickets[0].status).toBe('closed');
    expect(env.sent.filter((s) => s.channelId === 'log').length).toBe(0);
    restore();
  });

  test('deleting a ticket channel by hand frees the opener', async () => {
    const ch = await withTicket();
    for (const h of env.handlers.channelDelete) await h({ id: ch });
    expect(store.tickets[0].status).toBe('closed');
    expect((await store.openOf(GID, USER)).length).toBe(0);
    restore();
  });
});

describe('add / remove people', () => {
  test('staff can add a user in a ticket; outsiders cannot; the owner cannot be removed', async () => {
    const ch = await withTicket();
    let r = slash(env, { userId: USER2, channelId: ch, sub: 'ekle', opts: { kullanici: { id: USER2 } } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('🔒');

    const edits = [];
    env.channels.get(ch).permissionOverwrites.edit = async (id, perms) => { edits.push({ id, perms }); };
    r = slash(env, { userId: STAFF, roles: [ROLE_STAFF], channelId: ch, sub: 'ekle', opts: { kullanici: { id: USER2 } } });
    await env.getCommand().execute(r.e);
    expect(edits[0].id).toBe(USER2);
    expect(edits[0].perms.ViewChannel).toBe(true);

    r = slash(env, { userId: STAFF, roles: [ROLE_STAFF], channelId: ch, sub: 'cikar', opts: { kullanici: { id: USER } } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('cannot remove');
  });

  test('add outside a ticket channel is refused', async () => {
    await withTicket();
    const r = slash(env, { userId: STAFF, roles: [ROLE_STAFF], channelId: 'panel', sub: 'ekle', opts: { kullanici: { id: USER2 } } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('not a ticket');
  });
});
