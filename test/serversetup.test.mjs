// Run: bun test test/serversetup.test.mjs
// The /setup command end to end with fake interactions and a fake server: hub, templates, AI (stubbed), import/export, build, undo, self roles.
import { describe, expect, test } from 'bun:test';
import { ChannelType, Collection, MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import { CDN_HOSTS, TEXT, install, makeStore, rawOfTemplate, t, view } from '../serversetup.mjs';
import { exportFile, parseTemplateFile, statsOf } from '../setup-core.mjs';
import { buildTemplate } from '../setup-templates.mjs';

const V2 = MessageFlags.IsComponentsV2;
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const nodes = (p) => {
  const out = [];
  const walk = (n) => { if (!n) return; out.push(n); for (const c of n.components || []) walk(c); if (n.accessory) walk(n.accessory); if (n.media) out.push(n.media); for (const it of n.items || []) out.push(it.media || it); };
  for (const c of p?.components || []) walk(c.toJSON ? c.toJSON() : c);
  return out;
};
const texts = (p) => nodes(p).filter((n) => n.type === 10).map((n) => n.content).join('\n');
const ids = (p) => nodes(p).map((n) => n.custom_id).filter(Boolean);
const labels = (p) => nodes(p).filter((n) => n.type === 2).map((n) => n.label);
const last = (a) => a[a.length - 1];

function fakeGuild({ admin = true, community = true, perms = 0n } = {}) {
  let n = 100;
  const g = { id: 'G1', name: 'My Server', features: community ? ['COMMUNITY'] : [], client: { user: { id: 'BOT' } }, log: [] };
  g.roles = {
    cache: new Collection(),
    async create(o) { const r = { id: `r${++n}`, name: o.name, managed: false, editable: true, permissions: { bitfield: o.permissions ?? 0n }, color: o.color ?? 0, hoist: !!o.hoist, mentionable: !!o.mentionable, position: n, opts: o, async delete() { g.roles.cache.delete(r.id); } }; g.roles.cache.set(r.id, r); return r; },
    async setPositions() {}, async fetch(id) { return g.roles.cache.get(id) || null; },
  };
  g.channels = {
    cache: new Collection(),
    async create(o) {
      const c = { id: `c${++n}`, name: o.name, type: o.type, parentId: o.parent ?? null, topic: o.topic ?? null, userLimit: o.userLimit, rateLimitPerUser: o.rateLimitPerUser, rawPosition: n, opts: o, sent: [],
        permissionOverwrites: { cache: new Collection((o.permissionOverwrites || []).map((w) => [w.id, { id: w.id, type: w.type ?? 0, allow: { bitfield: w.allow ?? 0n }, deny: { bitfield: w.deny ?? 0n } }])) },
        isVoiceBased: () => o.type === ChannelType.GuildVoice || o.type === ChannelType.GuildStageVoice,
        async send(m) { c.sent.push(m); }, async delete() { g.channels.cache.delete(c.id); } };
      g.channels.cache.set(c.id, c); return c;
    },
    async fetch(id) { return g.channels.cache.get(id) || null; },
  };
  g.members = { me: { id: 'BOT', permissions: { bitfield: admin ? P.Administrator : perms, has: (b) => (admin ? true : (perms & b) === b) }, roles: { highest: { position: 30 } } }, async fetch() { return null; } };
  return g;
}

function harness({ lang = 'en', owners = [], aiPlan, fetchFn, templates = {}, sql = null } = {}) {
  const S = { cmds: {}, handlers: [], defs: [], clock: 1_000_000, lang, ai: [] };
  S.client = { on: (ev, fn) => { if (ev === 'interactionCreate') S.handlers.push(fn); }, async fetchGuildTemplate(code) { if (templates[code]) return templates[code]; const e = new Error('Unknown'); e.code = 10057; throw e; } };
  S.G = { client: S.client, def: (c) => { S.cmds[c.data.name] = c; }, get: async () => S.lang, sql };
  S.guild = fakeGuild();
  S.ready = install(S.G, {
    now: () => S.clock, draw: async () => PNG, owners: () => owners, pause: 0, sleep: async () => {}, fetchFn,
    aiPlan: aiPlan || (async (o) => { S.ai.push(o); return { error: 'not_ready' }; }),
  }).then((m) => { S.mod = m; });
  S.sent = []; // every interaction we made
  /** A fake interaction; kind: command | button | select | modal */
  S.i = (kind, o = {}) => {
    const rec = { replies: [], updates: [], edits: [], follow: [], deferred: null, deferredUpdate: false, modal: null, channelSends: [] };
    const guild = Object.hasOwn(o, 'guild') ? o.guild : S.guild;
    const i = {
      customId: o.customId, guildId: guild ? 'G1' : null, guild, user: { id: o.uid || 'u1', username: 'tester' }, values: o.values || [],
      memberPermissions: { has: (p) => (o.admin ?? true) && (p === P.ManageGuild) }, member: o.member, component: o.component, replied: false, deferred: false,
      channel: { send: async (m) => { rec.channelSends.push(m); } },
      isChatInputCommand: () => kind === 'command', isButton: () => kind === 'button', isStringSelectMenu: () => kind === 'select', isModalSubmit: () => kind === 'modal', isAutocomplete: () => false,
      options: { getString: (n) => o.opts?.[n] ?? null, getAttachment: (n) => o.opts?.[n] ?? null },
      fields: { getTextInputValue: () => o.text ?? '' },
      reply: async (p) => { rec.replies.push(p); i.replied = true; },
      update: async (p) => { rec.updates.push(p); },
      deferUpdate: async () => { rec.deferredUpdate = true; },
      deferReply: async (x) => { rec.deferred = x; i.deferred = true; },
      editReply: async (p) => { if (o.failEdit && rec.edits.length >= (o.failAfter ?? 0)) throw new Error('token'); rec.edits.push(p); },
      followUp: async (p) => { rec.follow.push(p); },
      showModal: async (m) => { rec.modal = m; },
    };
    i.rec = rec;
    return i;
  };
  S.run = async (i) => { await S.ready; for (const h of S.handlers) await h(i); return i.rec; };
  S.cmd = async (o) => { await S.ready; const i = S.i('command', o); await S.cmds.setup.execute(i); return i.rec; };
  S.press = (customId, o = {}) => S.run(S.i('button', { customId, ...o }));
  S.select = (customId, values, o = {}) => S.run(S.i('select', { customId, values, ...o }));
  S.submit = (customId, text, o = {}) => S.run(S.i('modal', { customId, text, ...o }));
  S.shown = (rec) => last(rec.edits) || last(rec.updates) || last(rec.replies);
  S.sid = (rec) => ids(S.shown(rec)).find((x) => x.startsWith('ss:go:')).slice(6);
  return S;
}
const GOOD_AI = () => { const { plan, warnings } = buildTemplate('gaming', 'en'); return { value: { plan, warnings } }; };

describe('texts', () => {
  test('English and Turkish have exactly the same keys, and {placeholders} match', () => {
    expect(Object.keys(TEXT.tr).sort()).toEqual(Object.keys(TEXT.en).sort());
    for (const k of Object.keys(TEXT.en)) {
      const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
      expect(ph(TEXT.tr[k])).toBe(ph(TEXT.en[k]));
    }
  });
  test('Azerbaijani falls back to English, unknown keys show the key', () => {
    expect(t('az', 'b_go')).toBe(TEXT.en.b_go);
    expect(t('en', 'nope')).toBe('nope');
    expect(t('tr', 'undo_done', { d: 3 })).toContain('3');
  });
  test('view() keeps the text under Discord\'s limit and drops old attachments unless told to keep them', () => {
    const v = view({ blocks: ['a'.repeat(5000), 'b'.repeat(5000), 'c'.repeat(5000)], footer: 'x' });
    expect(texts(v).length).toBeLessThan(4000);
    expect(v.attachments).toEqual([]);
    expect(view({ blocks: ['x'], keep: true }).attachments).toBeUndefined();
    expect(v.flags & V2).toBe(V2);
  });
  test('only Discord\'s own hosts may serve import files', () => { expect([...CDN_HOSTS].sort()).toEqual(['cdn.discordapp.com', 'media.discordapp.net']); });
});

describe('command and hub', () => {
  test('/setup needs Manage Server and offers prompt, link and file', async () => {
    const S = harness(); await S.ready;
    const j = S.cmds.setup.data.toJSON();
    expect(j.name).toBe('setup');
    expect(BigInt(j.default_member_permissions) & P.ManageGuild).toBe(P.ManageGuild);
    expect(j.options.map((o) => o.name).sort()).toEqual(['file', 'link', 'prompt']);
    expect(j.description.length).toBeLessThanOrEqual(100);
    expect(S.cmds.setup.slashOnly).toBe(true);
  });
  test('no options opens a private hub with the five actions and the banner', async () => {
    const S = harness();
    const r = await S.cmd();
    expect(r.deferred.flags).toBe(MessageFlags.Ephemeral);
    const hub = last(r.edits);
    expect(ids(hub)).toEqual(['ss:ai:u1', 'ss:tpl:u1', 'ss:imp:u1', 'ss:exp:u1', 'ss:undo:u1']);
    expect(hub.files.length).toBe(1);
    expect(texts(hub)).toContain('Nothing existing is changed');
    expect(nodes(hub).find((n) => n.type === 2 && n.custom_id === 'ss:undo:u1').disabled).toBe(true); // nothing to undo yet
  });
  test('Turkish servers get Turkish text', async () => {
    const S = harness({ lang: 'tr' });
    const hub = last((await S.cmd()).edits);
    expect(texts(hub)).toContain('Mevcut hiçbir şey');
    expect(labels(hub)).toContain('YZ ile kur');
  });
  test('people without Manage Server, and DMs, get a short private no', async () => {
    const S = harness();
    expect(texts((await S.cmd({ admin: false })).replies[0])).toContain('Manage Server');
    expect(texts((await S.cmd({ guild: null })).replies[0])).toContain('only works in servers');
    expect((await S.press('ss:tpl:u1', { admin: false })).replies.length).toBe(1);
  });
  test('only the person who opened a menu can use it', async () => {
    const S = harness();
    const r = await S.press('ss:tpl:u1', { uid: 'u2' });
    expect(texts(r.replies[0])).toContain('belongs to someone else');
    expect(r.updates.length).toBe(0);
  });
  test('the bot owner may use it without Manage Server', async () => {
    const S = harness({ owners: ['boss'] });
    const r = await S.cmd({ uid: 'boss', admin: false });
    expect(r.edits.length).toBe(1);
  });
});

describe('templates', () => {
  test('the template list offers every built-in template and picking one shows the preview', async () => {
    const S = harness();
    const r = await S.press('ss:tpl:u1');
    const menu = nodes(S.shown(r)).find((n) => n.type === 3);
    expect(menu.options.length).toBe(8);
    expect(menu.options.every((o) => o.label && o.description.length <= 100)).toBe(true);
    const pick = await S.select('ss:tpick:u1', ['minecraft']);
    expect(pick.deferredUpdate).toBe(true);
    const prev = last(pick.edits);
    expect(texts(prev)).toContain('Adds only');
    expect(prev.files[0].name).toBe('setup-plan.png');
    expect(ids(prev).filter((x) => x.startsWith('ss:'))).toEqual(expect.arrayContaining(['ss:chg:' + S.sid(pick), 'ss:x:' + S.sid(pick)]));
    expect(S.mod.sessions.size).toBe(1);
  });
  test('Turkish servers get the Turkish template', async () => {
    const S = harness({ lang: 'tr' });
    const pick = await S.select('ss:tpick:u1', ['community']);
    expect(texts(last(pick.edits))).toContain('Topluluk');
  });
  test('toggles change the labels without re-sending the picture', async () => {
    const S = harness();
    const pick = await S.select('ss:tpick:u1', ['community']); const sid = S.sid(pick);
    const before = labels(last(pick.edits));
    expect(before).toContain('Names: Emoji');
    const r = await S.press(`ss:tg:${sid}:style`);
    expect(labels(last(r.updates))).toContain('Names: Clean');
    expect(last(r.updates).attachments).toBeUndefined();
    expect(last(r.updates).files).toBeUndefined();
    expect(labels(last((await S.press(`ss:tg:${sid}:features`)).updates))).toContain('Gigglo features: Off');
    expect(labels(last((await S.press(`ss:tg:${sid}:posts`)).updates))).toContain('Posts: Off');
    expect(S.mod.sessions.get(sid).options).toEqual({ features: false, posts: false, style: 'clean' });
  });
  test('cancel forgets the plan; an expired or foreign session is refused', async () => {
    const S = harness();
    const pick = await S.select('ss:tpick:u1', ['gaming']); const sid = S.sid(pick);
    expect(texts((await S.press(`ss:go:${sid}`, { uid: 'u2' })).replies[0])).toContain('belongs to someone else');
    S.clock += 31 * 60 * 1000;
    expect(texts((await S.press(`ss:go:${sid}`)).replies[0])).toContain('expired');
    const p2 = await S.select('ss:tpick:u1', ['gaming']); const sid2 = S.sid(p2);
    const x = await S.press(`ss:x:${sid2}`);
    expect(texts(last(x.updates))).toContain('Cancelled');
    expect(S.mod.sessions.has(sid2)).toBe(false);
  });
});

describe('AI', () => {
  test('a prompt from the modal asks the AI with our schema and shows the preview', async () => {
    const S = harness({ aiPlan: async (o) => { S.ai.push(o); return GOOD_AI(); } });
    const r = await S.submit('ss:m:ai:u1', 'A gaming server for friends');
    expect(texts(last(r.updates))).toContain('Designing your server');
    const prev = last(r.edits);
    expect(texts(prev)).toContain('Gaming Hub');
    const call = S.ai[0];
    expect(call.userId).toBe('u1'); expect(call.guildId).toBe('G1');
    expect(call.prompt).toContain('A gaming server for friends');
    expect(call.schema.required).toContain('categories');
    expect(call.system).toContain('server architect');
    expect(call.validate({ name: 'x', roles: [], categories: [{ name: 'c', channels: [{ name: 'a', type: 'text' }] }] }).plan.categories.length).toBe(1);
  });
  test('/setup prompt: works the same way through a deferred reply', async () => {
    const S = harness({ aiPlan: async () => GOOD_AI() });
    const r = await S.cmd({ opts: { prompt: 'a chill hangout' } });
    expect(r.deferred.flags).toBe(MessageFlags.Ephemeral);
    expect(texts(last(r.edits))).toContain('Adds only');
  });
  test('every AI error becomes a friendly line and nothing is built', async () => {
    const cases = [['not_ready', 'not set up'], ['disabled', 'turned off'], ['slow', 'try again in 7 seconds'], ['quota', 'busy'], ['busy', 'in time'], ['blocked', 'could not do'], ['daily_user', 'daily'], ['fail', 'usable plan']];
    for (const [error, word] of cases) {
      const S = harness({ aiPlan: async () => ({ error, retryAfterMs: 6500 }) });
      const r = await S.cmd({ opts: { prompt: 'a server please' } });
      expect(texts(last(r.edits))).toContain(word);
      expect(S.mod.sessions.size).toBe(0);
    }
  });
  test('too-short prompts are refused before the AI is called, and double presses are ignored', async () => {
    let calls = 0; let release;
    const S = harness({ aiPlan: async () => { calls++; await new Promise((r) => { release = r; }); return GOOD_AI(); } });
    expect(texts((await S.submit('ss:m:ai:u1', 'a')).replies[0])).toContain('few words');
    expect(calls).toBe(0);
    const first = S.cmd({ opts: { prompt: 'a nice server' } });
    await new Promise((r) => setTimeout(r, 5));
    const second = await S.cmd({ opts: { prompt: 'a nice server' } });
    expect(texts(second.replies[0])).toContain('Already working');
    release(); await first;
    expect(calls).toBe(1);
  });
  test('Change with AI opens a modal, then the AI sees the current plan and the plan is replaced', async () => {
    let n = 0;
    const S = harness({ aiPlan: async (o) => { S.ai.push(o); n++; return n === 1 ? GOOD_AI() : { value: { plan: buildTemplate('study', 'en').plan, warnings: [] } }; } });
    const first = await S.cmd({ opts: { prompt: 'a gaming server' } });
    const sid = S.sid({ edits: first.edits });
    const m = await S.press(`ss:chg:${sid}`);
    expect(m.modal.toJSON().custom_id).toBe(`ss:m:chg:${sid}`);
    const r = await S.submit(`ss:m:chg:${sid}`, 'make it a study server');
    expect(S.ai[1].prompt).toContain('<current_plan>');
    expect(S.ai[1].prompt).toContain('Gaming Hub');
    expect(S.ai[1].prompt).toContain('make it a study server');
    expect(S.mod.sessions.get(sid).plan.name).not.toBe('Gaming Hub');
    expect(texts(last(r.edits))).toContain('Adds only');
  });
  test('a failed change keeps the old plan and says why on top of the preview', async () => {
    let n = 0;
    const S = harness({ aiPlan: async () => (++n === 1 ? GOOD_AI() : { error: 'quota' }) });
    const first = await S.cmd({ opts: { prompt: 'a gaming server' } });
    const sid = S.sid({ edits: first.edits });
    const r = await S.submit(`ss:m:chg:${sid}`, 'add more stuff');
    expect(texts(last(r.edits))).toContain('busy');
    expect(S.mod.sessions.get(sid).plan.name).toBe('Gaming Hub');
    expect(ids(last(r.edits))).toContain(`ss:go:${sid}`);
  });
});

describe('import and export', () => {
  const att = (url, size = 100) => ({ url, size, name: 'x.json' });
  const CDN = 'https://cdn.discordapp.com/attachments/1/2/x.json';
  const file = () => exportFile(buildTemplate('shop', 'en').plan);
  const fetchOf = (text, ok = true) => async () => ({ ok, arrayBuffer: async () => new TextEncoder().encode(text).buffer });
  test('a Gigglo template file from Discord\'s CDN becomes a preview', async () => {
    const S = harness({ fetchFn: fetchOf(file()) });
    const r = await S.cmd({ opts: { file: att(CDN) } });
    expect(texts(last(r.edits))).toContain('Adds only');
    expect(S.mod.sessions.size).toBe(1);
  });
  test('files from other hosts, huge files, and junk are refused', async () => {
    let S = harness({ fetchFn: fetchOf(file()) });
    expect(texts(last((await S.cmd({ opts: { file: att('https://evil.example.com/x.json') } })).edits))).toContain('`.json` file that Discord hosts');
    expect(texts(last((await S.cmd({ opts: { file: att('http://cdn.discordapp.com/x.json') } })).edits))).toContain('hosts');
    expect(texts(last((await S.cmd({ opts: { file: att(CDN, 5_000_000) } })).edits))).toContain('too big');
    S = harness({ fetchFn: fetchOf('not json {') });
    expect(texts(last((await S.cmd({ opts: { file: att(CDN) } })).edits))).toContain('not valid JSON');
    S = harness({ fetchFn: fetchOf('{"hello":1}') });
    expect(texts(last((await S.cmd({ opts: { file: att(CDN) } })).edits))).toContain('not a Gigglo template');
    S = harness({ fetchFn: fetchOf(JSON.stringify({ format: 'gigglo-template', version: 99, plan: {} })) });
    expect(texts(last((await S.cmd({ opts: { file: att(CDN) } })).edits))).toContain('newer Gigglo');
    expect(S.mod.sessions.size).toBe(0);
  });
  test('an imported file is cleaned: links and dangerous permissions never survive', async () => {
    const evil = { format: 'gigglo-template', version: 1, plan: {
      name: 'x', roles: [{ key: 'boss', name: 'Boss', color: '#ff0000', preset: 'admin', perms: ['Administrator', 'ManageGuild', 'BanMembers'] }],
      categories: [{ name: 'Hi', channels: [{ name: 'welcome', type: 'text', post: { text: 'Join https://discord.gg/abc and @everyone' } }] }],
    } };
    const S = harness({ fetchFn: fetchOf(JSON.stringify(evil)) });
    await S.cmd({ opts: { file: att(CDN) } });
    const plan = [...S.mod.sessions.values()][0].plan;
    expect(plan.roles[0].perms || []).not.toContain('Administrator');
    expect(JSON.stringify(plan)).not.toContain('discord.gg');
    expect(JSON.stringify(plan)).not.toContain('@everyone');
  });
  test('a Discord template link is loaded through Discord and cleaned the same way', async () => {
    const serialized = { roles: [{ id: 0, name: '@everyone', permissions: '104324673', color: 0 }, { id: 1, name: 'Mods', permissions: '8', color: 255, hoist: true, position: 1 }],
      channels: [{ id: 5, type: 4, name: 'Info', position: 0, permission_overwrites: [] }, { id: 6, type: 0, name: 'rules', parent_id: 5, position: 0, permission_overwrites: [{ id: 0, type: 'role', allow: '0', deny: '1024' }, { id: 1, type: 'role', allow: '1024', deny: '0' }] }] };
    const S = harness({ templates: { AbCdEf123: { name: 'Cool one', serializedGuild: serialized } } });
    const r = await S.cmd({ opts: { link: 'https://discord.new/AbCdEf123' } });
    expect(texts(last(r.edits))).toContain('Adds only');
    const plan = [...S.mod.sessions.values()][0].plan;
    expect(plan.roles.map((x) => x.name)).toEqual(['Mods']);
    expect(plan.roles[0].perms || []).not.toContain('Administrator');
    expect(plan.categories[0].channels[0].access).toBe('private');
    expect(plan.categories[0].channels[0].roles).toEqual([plan.roles[0].key]);
    const bad = await S.cmd({ opts: { link: 'hello there' } });
    expect(texts(last(bad.edits))).toContain('does not look like');
    const missing = await S.cmd({ opts: { link: 'ZZZZZZZZ' } });
    expect(texts(last(missing.edits))).toContain('could not find that template');
  });
  test('rawOfTemplate understands both overwrite type spellings', () => {
    const r = rawOfTemplate({ roles: [], channels: [{ permission_overwrites: [{ type: 'role' }, { type: 0 }, { type: 'member' }, { type: 1 }] }] });
    expect(r.channels[0].permission_overwrites.map((o) => o.type)).toEqual([0, 0, 1, 1]);
  });
  test('Import explains both ways and the link button opens a modal', async () => {
    const S = harness();
    const r = await S.press('ss:imp:u1');
    expect(texts(last(r.updates))).toContain('/setup file:');
    const m = await S.press('ss:link:u1');
    expect(m.modal.toJSON().custom_id).toBe('ss:m:link:u1');
  });
  test('Export turns the live server into a template file that imports back to the same shape', async () => {
    const S = harness();
    await S.ready;
    const built = buildTemplate('community', 'en');
    const { applyPlan } = await import('../setup-apply.mjs');
    await applyPlan({ guild: S.guild, plan: built.plan, pause: 0, sleep: async () => {} });
    const r = await S.press('ss:exp:u1');
    const reply = r.replies[0];
    expect(reply.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
    expect(reply.files[0].name).toMatch(/^gigglo-template-.*\.json$/);
    const parsed = parseTemplateFile(reply.files[0].attachment.toString('utf8'));
    expect(statsOf(parsed.plan).channels).toBe(statsOf(built.plan).channels);
    expect(statsOf(parsed.plan).categories).toBe(statsOf(built.plan).categories);
    expect(parsed.plan.roles.length).toBe(built.plan.roles.length);
    expect(nodes(reply).some((n) => n.type === 13)).toBe(true); // shown as a file inside the card
  });
  test('an empty server has nothing to export', async () => {
    const S = harness();
    expect(texts((await S.press('ss:exp:u1')).replies[0])).toContain('nothing to export');
  });
});

describe('build and undo', () => {
  async function planned(S, id = 'community') {
    const pick = await S.select('ss:tpick:u1', [id]);
    return S.sid(pick);
  }
  test('Build makes everything, reports it, hands the features their channels and remembers the undo record', async () => {
    const S = harness();
    await S.ready;
    const ranHooks = [];
    globalThis.__setupHooks.tickets = { apply: async ({ ref }) => { ranHooks.push(ref.channel('support')?.name); return { ok: true, detail: 'panel' }; } };
    const sid = await planned(S);
    const r = await S.press(`ss:go:${sid}`);
    expect(texts(r.updates[0])).toContain('Building your server');
    const done = last(r.edits);
    expect(done.files[0].name).toBe('setup-done.png');
    expect(texts(done)).toContain('Gigglo features');
    expect(texts(done)).toContain('✅ Tickets');
    expect(texts(done)).toContain('➖ Guard'); // not loaded in this test: skipped, not a failure
    expect(ids(done)).toEqual(['ss:undo:u1']);
    expect(ranHooks.length).toBe(1);
    expect(S.guild.roles.cache.size).toBeGreaterThan(5);
    expect(S.guild.channels.cache.size).toBeGreaterThan(15);
    const rec = await S.mod.store.load('G1');
    expect(rec.roles.length).toBe(S.guild.roles.cache.size);
    expect(rec.channels.length).toBe(S.guild.channels.cache.size);
    expect(S.mod.sessions.has(sid)).toBe(false);
    expect(S.mod.building.size).toBe(0);
    delete globalThis.__setupHooks.tickets;
  });
  test('the self-roles feature posts a role menu that only lists harmless roles', async () => {
    const S = harness(); await S.ready;
    const sid = await planned(S, 'gaming');
    await S.press(`ss:go:${sid}`);
    const roles = [...S.guild.channels.cache.values()].find((c) => c.name.endsWith('roles'));
    expect(roles.sent.length).toBeGreaterThan(0);
    const panel = roles.sent.find((m) => ids(m).includes('ss:sr'));
    const menu = nodes(panel).find((n) => n.type === 3);
    expect(menu.options.map((o) => o.label)).toEqual(expect.arrayContaining(['FPS', 'MOBA']));
    expect(menu.options.every((o) => S.guild.roles.cache.get(o.value))).toBe(true);
    expect(menu.max_values).toBe(menu.options.length);
  });
  test('the options really change the build: no features, no posts, clean names', async () => {
    const S = harness();
    const sid = await planned(S, 'gaming');
    await S.press(`ss:tg:${sid}:features`); await S.press(`ss:tg:${sid}:posts`); await S.press(`ss:tg:${sid}:style`);
    const r = await S.press(`ss:go:${sid}`);
    expect(texts(last(r.edits))).not.toContain('Gigglo features**');
    expect([...S.guild.channels.cache.values()].every((c) => !c.sent.length)).toBe(true);
    expect([...S.guild.channels.cache.values()].some((c) => c.name.includes('┃'))).toBe(false);
  });
  test('a bot without the permissions, a full server and a running build are all refused politely', async () => {
    let S = harness(); S.guild = fakeGuild({ admin: false, perms: P.ManageRoles });
    let sid = await planned(S);
    let r = await S.press(`ss:go:${sid}`);
    expect(texts(r.replies[0])).toContain('Manage Channels');
    expect(r.updates.length).toBe(0);
    expect(S.mod.sessions.has(sid)).toBe(true); // can fix the permission and press again

    S = harness();
    for (let n = 0; n < 495; n++) S.guild.channels.cache.set(`x${n}`, { id: `x${n}` });
    sid = await planned(S);
    expect(texts((await S.press(`ss:go:${sid}`)).replies[0])).toContain('limits');

    S = harness(); await S.ready;
    sid = await planned(S);
    S.mod.building.add('G1');
    expect(texts((await S.press(`ss:go:${sid}`)).replies[0])).toContain('already running');
  });
  test('if Discord stops answering our progress edits, the result still reaches the channel', async () => {
    const S = harness();
    const sid = await planned(S);
    const i = S.i('button', { customId: `ss:go:${sid}`, failEdit: true });
    const r = await S.run(i);
    expect(r.edits.length).toBe(0);
    expect(r.channelSends.length).toBe(1);
    expect(texts(r.channelSends[0])).toContain('Gigglo features');
  });
  test('Undo asks first, then removes exactly what was built and forgets the record', async () => {
    const S = harness();
    // something that was there before and must survive
    const old = await S.guild.channels.create({ name: 'old-chat', type: ChannelType.GuildText });
    const sid = await planned(S);
    await S.press(`ss:go:${sid}`);
    const total = S.guild.channels.cache.size;
    expect(total).toBeGreaterThan(10);
    const ask = await S.press('ss:undo:u1');
    expect(texts(last(ask.updates))).toContain('Undo last setup');
    expect(S.guild.channels.cache.size).toBe(total); // nothing deleted by merely asking
    const done = await S.press('ss:udo:u1');
    expect(texts(last(done.edits))).toContain('Undone');
    expect([...S.guild.channels.cache.keys()]).toEqual([old.id]);
    expect(S.guild.roles.cache.size).toBe(0);
    expect(await S.mod.store.load('G1')).toBeNull();
    expect(texts(last((await S.press('ss:undo:u1')).updates))).toContain('no setup to undo');
  });
  test('the hub enables Undo once a setup exists', async () => {
    const S = harness();
    const sid = await planned(S);
    await S.press(`ss:go:${sid}`);
    const home = await S.press('ss:home:u1');
    expect(nodes(last(home.edits)).find((n) => n.type === 2 && n.custom_id === 'ss:undo:u1').disabled).toBeFalsy();
  });
});

describe('self roles menu', () => {
  const mkRole = (id, name, bits = 0n, extra = {}) => ({ id, name, managed: false, editable: true, permissions: { bitfield: bits }, ...extra });
  function setup() {
    const S = harness();
    const roles = [mkRole('1', 'Red'), mkRole('2', 'Blue'), mkRole('3', 'Boss', P.Administrator), mkRole('4', 'Bot role', 0n, { managed: true }), mkRole('5', 'Locked', 0n, { editable: false })];
    S.guild.roles.cache = new Collection(roles.map((r) => [r.id, r]));
    const have = new Set(['2']);
    const member = { roles: { cache: { has: (id) => have.has(id) }, add: async (l) => { l.forEach((x) => have.add(x)); }, remove: async (l) => { l.forEach((x) => have.delete(x)); } } };
    const component = { options: roles.map((r) => ({ value: r.id, label: r.name })) };
    return { S, have, member, component };
  }
  test('picking toggles: new roles are added, ones you already have are removed', async () => {
    const { S, have, member, component } = setup();
    const r = await S.select('ss:sr', ['1', '2'], { member, component });
    expect(have.has('1')).toBe(true); expect(have.has('2')).toBe(false);
    expect(texts(r.replies[0])).toContain('Added: **Red**');
    expect(texts(r.replies[0])).toContain('Removed: **Blue**');
    expect(r.replies[0].flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
  });
  test('powerful, managed and unreachable roles are never handed out, even if someone forged the value', async () => {
    const { S, have, member, component } = setup();
    const r = await S.select('ss:sr', ['3', '4', '5', '999'], { member, component });
    expect([...have]).toEqual(['2']);
    expect(texts(r.replies[0])).toContain('Nothing changed');
  });
  test('values that are not options of this menu are ignored', async () => {
    const { S, have, member } = setup();
    await S.select('ss:sr', ['1'], { member, component: { options: [{ value: '2' }] } });
    expect(have.has('1')).toBe(false);
  });
});

describe('help page and storage', () => {
  test('the /help page has the banner, three blocks and an Open Setup button for that user', async () => {
    const S = harness(); await S.ready;
    const page = await globalThis.__setupPage('en', 'u9');
    expect(page.blocks.length).toBe(3);
    expect(page.blocks[2]).toContain('Community');
    expect(page.buttons[0].toJSON().custom_id).toBe('ss:open:u9');
    expect(Buffer.isBuffer(page.png)).toBe(true);
    const open = await S.press('ss:open:u9', { uid: 'u9' });
    expect(open.deferred.flags).toBe(MessageFlags.Ephemeral);
    expect(ids(last(open.edits))).toContain('ss:ai:u9');
    expect((await S.press('ss:open:u9', { uid: 'someone' })).replies.length).toBe(1);
  });
  test('without the picture library the hub still works (text only)', async () => {
    const S = harness(); await S.ready;
    S.mod; // install again with a drawer that fails
    const S2 = { ...harness() };
    const G = { client: { on: (e, f) => { S2.h = f; } }, def: (c) => { S2.c = c; }, get: async () => 'en', sql: null };
    await install(G, { draw: async () => { throw new Error('no canvas'); }, owners: () => [] });
    const i = S.i('command', {}); let shown;
    i.editReply = async (p) => { shown = p; };
    await S2.c.execute(i);
    expect(shown.files).toBeUndefined();
    expect(texts(shown)).toContain('Nothing existing');
  });
  test('the undo store keeps records in memory and in the database when it answers', async () => {
    const rows = new Map();
    const sql = async (strings, ...v) => {
      const q = strings.join('?');
      if (q.startsWith('CREATE')) return [];
      if (q.startsWith('INSERT')) { rows.set(v[0], v[1]); return []; }
      if (q.startsWith('SELECT')) return rows.has(v[0]) ? [{ data: rows.get(v[0]) }] : [];
      if (q.startsWith('DELETE')) { rows.delete(v[0]); return []; }
      return [];
    };
    const a = makeStore(sql);
    await a.save('G', { at: 1, name: 'x', roles: ['r'], channels: ['c'] });
    expect(rows.size).toBe(1);
    const b = makeStore(sql); // a fresh process: memory is empty, the database still knows
    expect((await b.load('G')).roles).toEqual(['r']);
    await b.clear('G');
    expect(await makeStore(sql).load('G')).toBeNull();
    const broken = makeStore(async () => { throw new Error('db down'); });
    await broken.save('G', { at: 1, roles: [], channels: [] }); // still works from memory
    expect((await broken.load('G')).at).toBe(1);
    expect(await makeStore(null).load('nope')).toBeNull();
  });
});
