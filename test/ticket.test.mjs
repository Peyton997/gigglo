// Run: bun test test/ticket.test.mjs
// Uses an in-memory store and fake Discord objects, so no token or database is needed.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { PermissionFlagsBits as P } from 'discord.js';
import { PRIORITIES, TYPES, buildOverwrites, channelName, formatDuration, install, normalizePriority, pgStore, renderTranscript, snowflakeTime, withPriorityEmoji } from '../ticket.mjs';

/* ---------- in-memory store with the same interface as pgStore ---------- */
function memStore() {
  const cfg = new Map();
  const tickets = [];
  const bans = new Map(); // `${guild}:${user}` -> { userId, reason }
  let id = 0;
  const c = (g) => { if (!cfg.has(g)) cfg.set(g, { categoryId: null, logChannelId: null, panelChannelId: null, panelMessageId: null, staffRoles: [], maxOpen: 2, counter: 0, autoCloseHours: 48 }); return cfg.get(g); };
  return {
    tickets,
    async init() {},
    async getConfig(g) { const x = c(g); return { ...x, staffRoles: [...x.staffRoles] }; },
    async saveSetup(g, s) { Object.assign(c(g), s); },
    async setStaff(g, roles) { c(g).staffRoles = [...roles]; },
    async nextNumber(g) { return ++c(g).counter; },
    async setAutoClose(g, h) { c(g).autoCloseHours = h; },
    async create(t) { const r = { ...t, id: ++id, status: 'open', claimedBy: null, priority: 'none', rating: null, logChannelId: null, logMessageId: null, warnMsgId: null, warnedAt: null, lastActivity: null }; tickets.push(r); return { ...r }; },
    async byId(i) { const r = tickets.find((t) => t.id === i); return r ? { ...r } : null; },
    async openForSweep() { return tickets.filter((t) => t.status === 'open').map((t) => ({ ...t, autoCloseHours: c(t.guildId).autoCloseHours })); },
    async setWarn(ch, msgId, warnedAt, lastActivity) { const t = tickets.find((x) => x.channelId === ch && x.status === 'open'); if (t) Object.assign(t, { warnMsgId: msgId, warnedAt, lastActivity }); },
    async setLog(i, ch, msg) { const t = tickets.find((x) => x.id === i); if (t) Object.assign(t, { logChannelId: ch, logMessageId: msg }); },
    async setRating(i, n) { const t = tickets.find((x) => x.id === i); if (!t || t.status !== 'closed' || t.rating != null) return null; t.rating = n; return { ...t }; },
    async stats(g) {
      const mine = tickets.filter((t) => t.guildId === g);
      const rated = mine.filter((t) => t.rating != null);
      const by = new Map();
      for (const t of mine.filter((x) => x.claimedBy)) { const e = by.get(t.claimedBy) || { id: t.claimedBy, count: 0, sum: 0, n: 0 }; e.count++; if (t.rating != null) { e.sum += t.rating; e.n++; } by.set(t.claimedBy, e); }
      return {
        total: mine.length, open: mine.filter((t) => t.status === 'open').length, closed: mine.filter((t) => t.status !== 'open').length, rated: rated.length,
        avg: rated.length ? rated.reduce((a, t) => a + t.rating, 0) / rated.length : null,
        staff: [...by.values()].sort((a, b) => b.count - a.count).map((e) => ({ id: e.id, count: e.count, avg: e.n ? e.sum / e.n : null })),
      };
    },
    async isBanned(g, u) { return bans.has(`${g}:${u}`); },
    async ban(g, u, reason) { if (bans.has(`${g}:${u}`)) return false; bans.set(`${g}:${u}`, { userId: u, reason }); return true; },
    async unban(g, u) { return bans.delete(`${g}:${u}`); },
    async listBans(g) { return [...bans.entries()].filter(([k]) => k.startsWith(`${g}:`)).map(([, v]) => v); },
    async countBans(g) { return [...bans.keys()].filter((k) => k.startsWith(`${g}:`)).length; },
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
  const EPOCH = 1420070400000;
  let seq = 0;
  const snow = (ts) => String((BigInt(Math.floor(ts) - EPOCH) << 22n) | BigInt(seq++ & 0xfff));
  const renamed = [];
  const mkChannel = (id, extra = {}) => {
    const msgs = new Map();
    const ch = { id, name: extra.name || id, ...extra, msgs, lastMessageId: null,
      messages: { fetch: async (arg) => {
        if (typeof arg === 'string') { if (!msgs.has(arg)) throw new Error('Unknown Message'); return msgs.get(arg); }
        return new Coll();
      } },
      setName: async (name) => { ch.name = name; renamed.push({ id, name }); },
      send: async (payload) => {
        sent.push({ channelId: id, payload });
        const mid = snow(Date.now());
        const m = { id: mid, embeds: (payload.embeds || []).map((e) => (e.toJSON ? e.toJSON() : e)), edits: [],
          edit: async (p) => { m.edits.push(p); if (p.embeds) m.embeds = p.embeds.map((e) => (e.toJSON ? e.toJSON() : e)); } };
        msgs.set(mid, m); ch.lastMessageId = mid;
        return m;
      },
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
    channels: { fetch: async (id) => channels.get(id) },
    guilds: { cache: new Map([[GID, guild]]) },
  };
  let command;
  const G = { client, sql: null, get: async () => 'en', def: (c) => { command = c; }, U: new Map() };
  return { G, client, handlers, sent, dms, deleted, guild, channels, created, renamed, snow, getCommand: () => command };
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
    isButton: () => type === 'button', isModalSubmit: () => type === 'modal', isStringSelectMenu: () => type === 'select',
    message: { id: 'main1' }, values: [],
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
      getRole: (k) => opts[k], getChannel: (k) => opts[k] ?? null, getInteger: (k) => opts[k] ?? null, getUser: (k) => opts[k], getString: (k) => opts[k] ?? null,
    },
    reply: async (p) => { out.replies.push(p); }, deferReply: async () => {}, editReply: async (p) => { out.edits.push(p); },
  };
  return { e, out };
}

let env, store, sweep, timers;
const realSetTimeout = globalThis.setTimeout;
beforeEach(async () => {
  delete process.env.OWNER_IDS;
  Bun.env.OWNER_IDS = '';
  env = makeEnv(); store = memStore();
  timers = [];
  globalThis.setTimeout = (fn) => { timers.push(fn); return { unref() {} }; };
  const api = await install(env.G, { store, sweepEvery: 0 });
  sweep = api.sweep;
});
afterEach(() => { globalThis.setTimeout = realSetTimeout; });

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
    const json = env.getCommand().data.toJSON();
    expect(json.options.map((o) => o.name).sort()).toEqual(['cikar', 'durum', 'ekle', 'istatistik', 'karaliste', 'kur', 'otomatik-kapat', 'yetkili']);
    expect(JSON.stringify(json).length).toBeLessThan(8000); // Discord limit per command
    // required options must come before optional ones
    const walk = (o) => { if (o.options) { const req = o.options.map((x) => !!x.required); expect(req).toEqual([...req].sort((a, b) => Number(b) - Number(a))); o.options.forEach(walk); } };
    walk(json);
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

  test('buttons outside a ticket channel are harmless', async () => {
    await withTicket();
    const r = inter(env, { userId: STAFF, roles: [ROLE_STAFF], channelId: 'panel', customId: 'tk:claim' });
    await fire(env, r.i);
    expect(text(r.out.replies[0])).toContain('not a ticket');
  });
});

describe('closing', () => {
  const restore = () => {};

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

/* ------------------------------------------------------------------ phase 2 */
const staffOf = (ch, extra = {}) => ({ userId: STAFF, roles: [ROLE_STAFF], channelId: ch, ...extra });
const mainMsgId = (ch) => [...env.channels.get(ch).msgs.keys()][0];

describe('priority menu (🟢 🟡 🔴)', () => {
  test('helpers: emoji prefix never stacks and can be removed', () => {
    expect(withPriorityEmoji('ticket-0042-ali', 'red')).toBe('🔴-ticket-0042-ali');
    expect(withPriorityEmoji('🔴-ticket-0042-ali', 'green')).toBe('🟢-ticket-0042-ali');
    expect(withPriorityEmoji('🟡-ticket-0042-ali', 'none')).toBe('ticket-0042-ali');
    expect(withPriorityEmoji('ticket-1', 'none')).toBe('ticket-1');
    expect(PRIORITIES).toEqual(['green', 'yellow', 'red']);
    expect(normalizePriority('urgent')).toBe('red');
    expect(normalizePriority('normal')).toBe('none');
    expect(normalizePriority(undefined)).toBe('none');
  });

  test('the priority button opens a private menu for staff only', async () => {
    const ch = await withTicket();
    let r = inter(env, { userId: USER, channelId: ch, customId: 'tk:prio' });
    await fire(env, r.i);
    expect(text(r.out.replies[0])).toContain('🔒');

    r = inter(env, { ...staffOf(ch), customId: 'tk:prio', message: { id: mainMsgId(ch) } });
    await fire(env, r.i);
    const reply = r.out.replies[0];
    expect(reply.flags).toBeDefined();
    const menu = reply.components[0].components[0].toJSON();
    expect(menu.custom_id).toBe(`tk:prio:set:${mainMsgId(ch)}`);
    expect(menu.options.map((o) => o.value)).toEqual(['green', 'yellow', 'red', 'none']);
    expect(menu.options.map((o) => o.emoji.name)).toEqual(['🟢', '🟡', '🔴', '⚪']);
  });

  test('choosing a colour updates the ticket, its message, and the channel name', async () => {
    const ch = await withTicket();
    const main = mainMsgId(ch);
    const pick = async (value, who = staffOf(ch)) => {
      const r = inter(env, { ...who, type: 'select', customId: `tk:prio:set:${main}`, values: [value] });
      await fire(env, r.i);
      return r;
    };

    let r = await pick('red');
    expect(store.tickets[0].priority).toBe('red');
    expect(text(r.out.updates[0])).toContain('🔴');
    expect(r.out.updates[0].components).toEqual([]);
    const edited = env.channels.get(ch).msgs.get(main).edits.at(-1).embeds[0].toJSON();
    expect(edited.color).toBe(0xef4444);
    expect(edited.fields.find((f) => f.name === 'Priority').value).toContain('🔴');
    expect(env.renamed.at(-1)).toEqual({ id: ch, name: '🔴-ticket-0001-name-u-user' });

    await pick('yellow');
    expect(env.renamed.at(-1).name).toBe('🟡-ticket-0001-name-u-user');
    await pick('green');
    expect(env.renamed.at(-1).name).toBe('🟢-ticket-0001-name-u-user');
    expect(env.channels.get(ch).msgs.get(main).edits.at(-1).embeds[0].toJSON().color).toBe(0x22c55e);
    await pick('none');
    expect(env.renamed.at(-1).name).toBe('ticket-0001-name-u-user');
    expect(store.tickets[0].priority).toBe('none');
  });

  test('an unchanged name is not renamed again (Discord limits renames)', async () => {
    const ch = await withTicket();
    const main = mainMsgId(ch);
    for (let n = 0; n < 2; n++) {
      const r = inter(env, { ...staffOf(ch), type: 'select', customId: `tk:prio:set:${main}`, values: ['red'] });
      await fire(env, r.i);
    }
    expect(env.renamed.length).toBe(1);
  });

  test('non-staff and bogus values change nothing', async () => {
    const ch = await withTicket();
    const main = mainMsgId(ch);
    let r = inter(env, { userId: USER, channelId: ch, type: 'select', customId: `tk:prio:set:${main}`, values: ['red'] });
    await fire(env, r.i);
    expect(text(r.out.replies[0])).toContain('🔒');
    r = inter(env, { ...staffOf(ch), type: 'select', customId: `tk:prio:set:${main}`, values: ['purple'] });
    await fire(env, r.i);
    expect(store.tickets[0].priority).toBe('none');
    expect(env.renamed.length).toBe(0);
  });

  test('a failing rename does not break the interaction', async () => {
    const ch = await withTicket();
    env.channels.get(ch).setName = async () => { throw new Error('rate limited'); };
    const r = inter(env, { ...staffOf(ch), type: 'select', customId: `tk:prio:set:${mainMsgId(ch)}`, values: ['red'] });
    await fire(env, r.i);
    expect(store.tickets[0].priority).toBe('red');
    expect(r.out.updates.length).toBe(1);
  });
});

describe('rating', () => {
  async function closedWithLog() {
    const ch = await withTicket();
    await store.saveSetup(GID, { categoryId: 'cat', logChannelId: 'log', panelChannelId: 'panel', panelMessageId: null, maxOpen: 5 });
    const a = inter(env, { userId: USER, channelId: ch, type: 'modal', customId: 'tk:closeform', fields: { reason: 'done' } });
    await fire(env, a.i);
    return ch;
  }
  const dmClick = (userId, n, tid = 1) => inter(env, { userId, customId: `tk:rate:${tid}:${n}`, inGuild: () => false, guildId: null, channelId: 'dm' });

  test('the opener gets a DM with five star buttons; the log message remembers its id', async () => {
    await closedWithLog();
    expect(env.dms.length).toBe(1);
    const row = env.dms[0].p.components[0].components.map((b) => b.toJSON());
    expect(row.map((b) => b.custom_id)).toEqual([1, 2, 3, 4, 5].map((n) => `tk:rate:1:${n}`));
    expect(env.dms[0].p.embeds[0].toJSON().description).toContain('#1');
    expect(store.tickets[0].logChannelId).toBe('log');
    expect(store.tickets[0].logMessageId).toBeTruthy();
  });

  test('rating from the DM is stored once and added to the log message', async () => {
    await closedWithLog();
    const r = dmClick(USER, 4);
    await fire(env, r.i);
    expect(store.tickets[0].rating).toBe(4);
    expect(text(r.out.updates[0])).toContain('⭐⭐⭐⭐ (4/5)');
    expect(r.out.updates[0].components).toEqual([]);
    const logMsg = env.channels.get('log').msgs.get(store.tickets[0].logMessageId);
    expect(logMsg.edits.length).toBe(1);
    expect(logMsg.embeds[0].fields.find((f) => f.name === 'Rating').value).toBe('⭐⭐⭐⭐ (4/5)');

    const again = dmClick(USER, 1);
    await fire(env, again.i);
    expect(text(again.out.replies[0])).toContain('already rated');
    expect(store.tickets[0].rating).toBe(4);
  });

  test('only the opener can rate; bad ids and unknown tickets are ignored', async () => {
    await closedWithLog();
    let r = dmClick(USER2, 5);
    await fire(env, r.i);
    expect(text(r.out.replies[0])).toContain('Only the person');
    expect(store.tickets[0].rating).toBeNull();
    for (const id of ['tk:rate:1:9', 'tk:rate:1:0', 'tk:rate:x:3', 'tk:rate:99:3']) {
      r = inter(env, { userId: USER, customId: id, inGuild: () => false, guildId: null });
      await fire(env, r.i);
      expect(r.out.updates.length + r.out.replies.length).toBe(0);
    }
  });

  test('rating still works when the log message is gone', async () => {
    await closedWithLog();
    env.channels.get('log').msgs.clear();
    const r = dmClick(USER, 5);
    await fire(env, r.i);
    expect(store.tickets[0].rating).toBe(5);
  });

  test('/ticket istatistik is staff only and shows the average', async () => {
    const ch = await closedWithLog();
    store.tickets[0].claimedBy = STAFF;
    await fire(env, dmClick(USER, 4).i);
    let r = slash(env, { userId: USER, sub: 'istatistik' });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('🔒');

    r = slash(env, { userId: STAFF, roles: [ROLE_STAFF], sub: 'istatistik' });
    await env.getCommand().execute(r.e);
    const embed = r.out.replies[0].embeds[0].toJSON();
    expect(embed.fields.find((f) => f.name === 'Average rating').value).toBe('⭐ 4.0 (1)');
    expect(embed.fields.find((f) => f.name === 'Closed').value).toBe('1');
    expect(embed.fields.find((f) => f.name === 'Most active staff').value).toContain(`<@${STAFF}>`);
    void ch;
  });
});

describe('blacklist', () => {
  const ban = (userId, opts, perms = [P.ManageGuild]) => slash(env, { userId, perms, group: 'karaliste', sub: 'ekle', opts });

  test('only admins can use it', async () => {
    await store.setStaff(GID, [ROLE_STAFF]);
    for (const [uid, roles] of [[USER, []], [STAFF, [ROLE_STAFF]]]) {
      const r = slash(env, { userId: uid, roles, group: 'karaliste', sub: 'ekle', opts: { kullanici: { id: USER2 } } });
      await env.getCommand().execute(r.e);
      expect(text(r.out.replies[0])).toContain('🔒');
    }
    expect(await store.isBanned(GID, USER2)).toBe(false);
  });

  test('a blocked user cannot open a form or submit one; unblocking restores access', async () => {
    await setup({ maxOpen: 5 });
    let r = ban(ADMIN, { kullanici: { id: USER2 }, sebep: 'spam' });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('🚫');

    const click = inter(env, { userId: USER2, customId: 'tk:open:bug' });
    await fire(env, click.i);
    expect(click.out.modals.length).toBe(0);
    expect(text(click.out.replies[0])).toContain('blocked');

    const { out } = await openTicket(USER2); // submitted anyway (stale modal)
    expect(text(out.edits[0])).toContain('blocked');
    expect(store.tickets.length).toBe(0);
    expect(env.created.length).toBe(0);

    r = slash(env, { userId: ADMIN, perms: [P.ManageGuild], group: 'karaliste', sub: 'sil', opts: { kullanici: { id: USER2 } } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('✅');
    const ok = inter(env, { userId: USER2, customId: 'tk:open:bug' });
    await fire(env, ok.i);
    expect(ok.out.modals.length).toBe(1);
  });

  test('duplicates, self, bots, missing entries and the list', async () => {
    let r = ban(ADMIN, { kullanici: { id: USER2 }, sebep: 'spam' });
    await env.getCommand().execute(r.e);
    r = ban(ADMIN, { kullanici: { id: USER2 } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('already blocked');

    r = ban(ADMIN, { kullanici: { id: ADMIN } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('cannot block');
    r = ban(ADMIN, { kullanici: { id: 'some-bot', bot: true } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('cannot block');
    expect(await store.countBans(GID)).toBe(1);

    r = slash(env, { userId: ADMIN, perms: [P.ManageGuild], group: 'karaliste', sub: 'liste' });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain(`<@${USER2}> — spam`);

    r = slash(env, { userId: ADMIN, perms: [P.ManageGuild], group: 'karaliste', sub: 'sil', opts: { kullanici: { id: USER } } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('not blocked');

    await store.unban(GID, USER2);
    r = slash(env, { userId: ADMIN, perms: [P.ManageGuild], group: 'karaliste', sub: 'liste' });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('Nobody');
  });
});

describe('auto-close after silence', () => {
  const H = 3600 * 1000;
  async function aged() {
    await setup({ maxOpen: 5 });
    await store.saveSetup(GID, { categoryId: 'cat', logChannelId: 'log', panelChannelId: 'panel', panelMessageId: null, maxOpen: 5 });
    await openTicket(USER);
    const t0 = Date.now();
    return { ch: store.tickets[0].channelId, t0 };
  }
  const sentTo = (ch) => env.sent.filter((s) => s.channelId === ch);

  test('default is 48 hours; nothing happens while the ticket is fresh', async () => {
    const { ch, t0 } = await aged();
    expect((await store.getConfig(GID)).autoCloseHours).toBe(48);
    const before = sentTo(ch).length;
    await sweep(t0 + 10 * H);
    expect(sentTo(ch).length).toBe(before);
    expect(store.tickets[0].status).toBe('open');
  });

  test('warns once at 36h, then closes at 48h with transcript, log, DM and delete', async () => {
    const { ch, t0 } = await aged();
    const base = sentTo(ch).length;
    await sweep(t0 + 37 * H);
    expect(sentTo(ch).length).toBe(base + 1);
    const warn = sentTo(ch).at(-1).payload;
    expect(warn.content).toContain(`<@${USER}>`);
    expect(warn.content).toContain('closes automatically');
    expect(warn.allowedMentions).toEqual({ users: [USER] });
    expect(store.tickets[0].warnMsgId).toBe(env.channels.get(ch).lastMessageId);

    await sweep(t0 + 37 * H + 10 * 60000); // sweeper runs again: no second warning
    expect(sentTo(ch).length).toBe(base + 1);

    await sweep(t0 + 49 * H);
    const t = store.tickets[0];
    expect(t.status).toBe('closed');
    expect(t.closeReason).toBe('No activity for 48 hours');
    expect(t.closedBy).toBe(ME);
    expect(env.sent.filter((s) => s.channelId === 'log').length).toBe(1);
    expect(env.sent.filter((s) => s.channelId === 'log')[0].payload.embeds[0].toJSON().fields.find((f) => f.name === 'Closed by').value).toContain('Auto-close');
    expect(env.dms.length).toBe(1);
    expect(env.dms[0].p.components[0].components.length).toBe(5); // rating buttons
    timers.at(-1)();
    await Promise.resolve();
    expect(env.deleted).toContain(ch);
  });

  test('a new message after the warning keeps the ticket open', async () => {
    const { ch, t0 } = await aged();
    await sweep(t0 + 37 * H);
    env.channels.get(ch).lastMessageId = env.snow(t0 + 38 * H); // someone wrote
    await sweep(t0 + 49 * H);
    expect(store.tickets[0].status).toBe('open');
    expect(sentTo(ch).filter((s) => String(s.payload.content).includes('closes automatically')).length).toBe(1);
    // ...and goes quiet again: a fresh warning, then a close
    await sweep(t0 + 38 * H + 37 * H);
    expect(sentTo(ch).filter((s) => String(s.payload.content).includes('closes automatically')).length).toBe(2);
    await sweep(t0 + 38 * H + 49 * H);
    expect(store.tickets[0].status).toBe('closed');
  });

  test('after long downtime the bot warns first and only closes later', async () => {
    const { t0 } = await aged();
    await sweep(t0 + 100 * H);
    expect(store.tickets[0].status).toBe('open');
    expect(store.tickets[0].warnMsgId).toBeTruthy();
    await sweep(t0 + 100 * H + 10 * 60000);
    expect(store.tickets[0].status).toBe('open');
    await sweep(t0 + 107 * H);
    expect(store.tickets[0].status).toBe('closed');
  });

  test('staff action (claim) after the warning counts as activity', async () => {
    const { ch, t0 } = await aged();
    await sweep(t0 + 37 * H);
    const r = inter(env, { ...staffOf(ch), customId: 'tk:claim' });
    await fire(env, r.i); // posts "X is now handling this ticket"
    await sweep(t0 + 49 * H);
    expect(store.tickets[0].status).toBe('open');
  });

  test('/ticket otomatik-kapat: admin only, custom hours, 0 turns it off', async () => {
    const { ch, t0 } = await aged();
    let r = slash(env, { userId: USER, sub: 'otomatik-kapat', opts: { saat: 24 } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('🔒');
    expect((await store.getConfig(GID)).autoCloseHours).toBe(48);

    r = slash(env, { userId: ADMIN, perms: [P.ManageGuild], sub: 'otomatik-kapat', opts: { saat: 24 } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('24 hours');
    await sweep(t0 + 19 * H); // 75% of 24h = 18h
    expect(store.tickets[0].warnMsgId).toBeTruthy();

    r = slash(env, { userId: ADMIN, perms: [P.ManageGuild], sub: 'otomatik-kapat', opts: { saat: 0 } });
    await env.getCommand().execute(r.e);
    expect(text(r.out.replies[0])).toContain('off');
    await sweep(t0 + 500 * H);
    expect(store.tickets[0].status).toBe('open');
    void ch;
  });

  test('a ticket whose channel vanished while the bot was offline is closed in the database', async () => {
    const { ch, t0 } = await aged();
    env.channels.delete(ch);
    await sweep(t0 + H);
    expect(store.tickets[0].status).toBe('closed');
    expect((await store.openOf(GID, USER)).length).toBe(0);
  });

  test('tickets of guilds the bot cannot see are left alone', async () => {
    const { t0 } = await aged();
    env.client.guilds.cache.clear();
    await sweep(t0 + 500 * H);
    expect(store.tickets[0].status).toBe('open');
  });

  test('snowflake time round-trips', () => {
    const ts = 1700000000000;
    expect(snowflakeTime(env.snow(ts))).toBe(ts);
  });
});

describe('durum shows the new settings', () => {
  test('auto-close, blocked users and rating', async () => {
    await setup();
    await store.ban(GID, USER2, null, ADMIN);
    const r = slash(env, { userId: ADMIN, perms: [P.ManageGuild], sub: 'durum' });
    await env.getCommand().execute(r.e);
    const f = Object.fromEntries(r.out.replies[0].embeds[0].toJSON().fields.map((x) => [x.name, x.value]));
    expect(f['Auto-close']).toBe('48h');
    expect(f['Blocked users']).toBe('1');
    expect(f['Average rating']).toBe('— (0)');
  });
});
