'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionFlagsBits, ChannelType } = require('discord.js');
const { makeCtx, fakeGuild, fakeRole, fakeChannel } = require('./helpers');
const { DEFAULTS } = require('../src/defaults');
const { SCHEMA, parseValue, getPath } = require('../src/modules/settings');
const GS = require('../src/modules/guardsetup');

const BOT_OWNER = '900000000000000001';
const SERVER_OWNER = '900000000000000077';
const STAFF = '900000000000000055';
const NOBODY = '900000000000000066';
const ADMIN = PermissionFlagsBits.Administrator;

// ---- harness -------------------------------------------------------------------------------------------------
function setup({ locale = 'tr', notice = false } = {}) {
  if (notice) process.env.OWNER_NOTICE_ASK = '0';
  const h = makeCtx({ modules: ['settings', 'status', 'guardsetup', ...(notice ? ['ownernotice'] : [])], locale });
  const guild = fakeGuild('800000000000000001', { ownerId: SERVER_OWNER });
  guild.name = 'Test Sunucusu';
  guild.mfaLevel = 0; guild.verificationLevel = 1; guild.explicitContentFilter = 0;
  const me = { id: h.client.user.id, roles: { highest: { id: 'botrole', position: 10 } }, permissions: { bitfield: ADMIN, has: () => true } };
  guild.members.me = me;
  const admin = fakeRole('810000000000000001', { name: 'Admin', position: 5 });
  admin.permissions = { bitfield: ADMIN, has: () => true };
  guild.roles.cache.set(admin.id, admin);
  h.client.guilds.cache.set(guild.id, guild);
  const created = [];
  guild.channels.create = async (o) => {
    const c = fakeChannel(`82000000000000000${created.length}`, o.name, { type: o.type });
    c.opts = o; c.sent = [];
    c.send = async (m) => { c.sent.push(m); };
    created.push(c); guild.channels.cache.set(c.id, c);
    return c;
  };
  h.ctx.backup = { snaps: [], list() { return this.snaps; }, async snapshot() { const m = { id: 'b1', at: Date.now(), roles: 4, channels: 7 }; this.snaps.push(m); return m; } };
  const cfg = h.ctx.gcfg(guild.id);
  const out = [];
  const mk = (customId, userId, extra = {}) => {
    const i = {
      customId, guild, guildId: guild.id, user: { id: userId, username: 'u' }, deferred: false, replied: false,
      memberPermissions: { has: (p) => userId !== NOBODY && p === PermissionFlagsBits.ManageGuild },
      isAutocomplete: () => false, isChatInputCommand: () => false, isUserContextMenuCommand: () => false, isMessageContextMenuCommand: () => false,
      isModalSubmit: () => false, inGuild: () => true,
      isButton: () => !extra.values, isStringSelectMenu: () => !!extra.values, isAnySelectMenu: () => !!extra.values,
      deferUpdate: async () => { i.deferred = true; }, editReply: async (p) => { out.push(p); },
      reply: async (p) => { out.push({ direct: p }); i.replied = true; }, followUp: async (p) => { out.push({ direct: p }); },
      ...extra,
    };
    return i;
  };
  const press = async (customId, userId = SERVER_OWNER, extra) => { out.length = 0; await h.ctx.router.dispatch(h.ctx, mk(customId, userId, extra)); return out[out.length - 1]; };
  const choose = (customId, values, userId = SERVER_OWNER) => press(customId, userId, { values });
  return { h, guild, cfg, out, press, choose, created, me };
}

const walk = (n, f) => { f(n); for (const c of n.components || []) walk(c, f); if (n.accessory) walk(n.accessory, f); };
const json = (p) => (p.components || []).map((c) => (c.toJSON ? c.toJSON() : c));
function count(p) { let n = 0; for (const c of json(p)) walk(c, () => n++); return n; }
function text(p) { const t = []; for (const c of json(p)) walk(c, (x) => { if (x.content) t.push(x.content); if (x.label) t.push(`[${x.label}]`); if (x.placeholder) t.push(x.placeholder); }); return t.join('\n'); }
function ids(p) { const t = []; for (const c of json(p)) walk(c, (x) => { if (x.custom_id) t.push(x.custom_id); }); return t; }
function node(p, id) { let r = null; for (const c of json(p)) walk(c, (x) => { if (x.custom_id === id) r = x; }); return r; }
const open = (s, uid = SERVER_OWNER) => s.press(`gs:open:${uid}`, uid);

// ---- presets ---------------------------------------------------------------------------------------------------
test('presets: every key exists in DEFAULTS and every value satisfies the /config schema', () => {
  for (const id of GS.PRESET_ORDER) {
    for (const [k, v] of Object.entries(GS.PRESETS[id])) {
      assert.notEqual(getPath(DEFAULTS, k), undefined, `${id}: ${k} is not a real setting`);
      assert.equal(typeof getPath(DEFAULTS, k), typeof v, `${id}: ${k} has the wrong type`);
      if (SCHEMA[k]) { const r = parseValue(SCHEMA[k], String(v)); assert.ok(r.ok && r.value === v, `${id}: ${k}=${v} rejected by the schema`); }
    }
    assert.ok(GS.PRESETS[id]['risk.alertAt'] < GS.PRESETS[id]['risk.containAt'], `${id}: risk thresholds`);
    for (const m of GS.CORE_MODULES) assert.equal(GS.PRESETS[id][`modules.${m}`], true, `${id} keeps ${m} on`);
  }
});

test('presets: apply -> detect round trip, diff is empty afterwards, stricter levels never loosen anything', () => {
  const s = setup();
  try {
    for (const id of GS.PRESET_ORDER) {
      GS.applyPreset(s.cfg, id);
      assert.equal(GS.detectProfile(s.cfg), id);
      assert.deepEqual(GS.diffPreset(s.cfg, id), []);
      assert.equal(s.cfg.setup.profile, id);
    }
    GS.applyPreset(s.cfg, 'gentle');
    assert.ok(GS.diffPreset(s.cfg, 'balanced').length > 0);
    assert.ok(GS.diffPreset(s.cfg, 'balanced').every((c) => c.to === true || c.to === 'medium'), 'gentle -> balanced only switches things on');
    s.cfg.automod.spam.enabled = true; // a manual change -> no preset matches any more
    assert.equal(GS.detectProfile(s.cfg), 'custom');
  } finally { s.h.cleanup(); }
});

// ---- opening + pages -------------------------------------------------------------------------------------------
test('open from /help: Turkish overview with six steps, back button and a sane component count', async () => {
  const s = setup();
  try {
    const p = await open(s);
    assert.ok(!p.direct, 'edited in place, not a new reply');
    const t = text(p);
    for (const w of ['Guard Kurulumu', 'Koruma seviyesi', 'Uyarı kanalı', 'Temel korumalar', 'Sohbet filtreleri', 'Yedekleme', 'Sağlık kontrolü', "/help'e dön"]) assert.ok(t.includes(w), `missing: ${w}`);
    assert.ok(ids(p).includes(`gh:h:${SERVER_OWNER}`), 'back to /help button');
    assert.equal(ids(p).filter((x) => x.startsWith('gs:go:')).length, 6);
    assert.ok(count(p) <= 40, `components: ${count(p)}`);
    assert.deepEqual(p.attachments, []);
    assert.deepEqual(p.files, []);
  } finally { s.h.cleanup(); }
});

test('english servers get english text', async () => {
  const s = setup({ locale: 'en' });
  try {
    const t = text(await open(s));
    assert.match(t, /Protection level/);
    assert.match(t, /Back to \/help/);
    assert.doesNotMatch(t, /Koruma/);
  } finally { s.h.cleanup(); }
});

test('every page stays under the 40 component limit and text limit, in both languages, even in the worst case', async () => {
  for (const locale of ['tr', 'en']) {
    const s = setup({ locale });
    try {
      s.cfg.channels.honeypot = ['1', '2', '3'];
      for (const page of ['home', 'level', 'chan', 'core', 'filters', 'backup', 'health']) {
        const p = await s.press(`gs:go:${SERVER_OWNER}:${page}`);
        assert.ok(count(p) <= 40, `${locale}/${page}: ${count(p)} components`);
        assert.ok(text(p).length < 3900, `${locale}/${page}: text ${text(p).length}`);
        for (const id of ids(p)) assert.ok(id.length <= 100, id);
        for (const c of json(p)) {
          walk(c, (x) => {
            if (x.type === 2) assert.ok((x.label || '').length <= 80 && (x.label || x.emoji), `${locale}/${page}: button ${x.custom_id}`);
            if (x.type === 3) {
              assert.ok((x.placeholder || '').length <= 150, `${locale}/${page}: placeholder`);
              assert.ok(x.options.length >= 1 && x.options.length <= 25);
              assert.ok((x.max_values ?? 1) <= x.options.length && (x.min_values ?? 1) <= (x.max_values ?? 1));
              for (const o of x.options) assert.ok(o.label.length <= 100 && (o.description || '').length <= 100, `${locale}/${page}: option ${o.value}`);
            }
          });
        }
      }
      const pv = await s.choose(`gs:lvl:${SERVER_OWNER}`, ['strict']);
      assert.ok(count(pv) <= 40);
      assert.ok(text(pv).length < 3900);
    } finally { s.h.cleanup(); }
  }
});

test('banner image is attached when the card renderer works and skipped when it fails', async () => {
  const s = setup();
  try {
    globalThis.__guardCard = async (d) => { s.seen = d; return Buffer.from([0x89, 0x50, 0x4e, 0x47]); };
    let p = await open(s);
    assert.equal(p.files.length, 1);
    assert.equal(p.files[0].name, 'guard.png');
    assert.match(JSON.stringify(json(p)), /attachment:\/\/guard\.png/);
    assert.equal(s.seen.steps.length, 6);
    assert.equal(s.seen.guildName, 'Test Sunucusu');
    assert.ok(Number.isInteger(s.seen.score) && s.seen.score >= 0 && s.seen.score <= 100);
    assert.ok(count(p) <= 40);

    globalThis.__guardCard = async () => { throw new Error('canvas exploded'); };
    p = await open(s);
    assert.equal(p.files.length, 0);
    assert.doesNotMatch(JSON.stringify(json(p)), /attachment:\/\//);
    assert.match(text(p), /Guard Kurulumu/, 'plain heading replaces the banner');
  } finally { delete globalThis.__guardCard; s.h.cleanup(); }
});

// ---- permissions -----------------------------------------------------------------------------------------------
test('permissions: owner edits, staff with Manage Server only views, outsiders and other people\'s panels are refused', async () => {
  const s = setup();
  try {
    // somebody else's panel
    let r = await s.press(`gs:open:${SERVER_OWNER}`, STAFF);
    assert.match(r.direct.content, /başkasına ait/);
    // no rights at all
    r = await s.press(`gs:open:${NOBODY}`, NOBODY);
    assert.match(r.direct.content, /yetkin yok|yetkili değil|authorized|yetki/i);
    // staff: view only, mutations are ignored
    const before = JSON.stringify(s.cfg);
    r = await s.press(`gs:open:${STAFF}`, STAFF);
    assert.match(text(r), /Yalnızca görüntüleme/);
    r = await s.press(`gs:lvlok:${STAFF}:strict`, STAFF);
    assert.match(text(r), /Yalnızca görüntüleme/);
    r = await s.choose(`gs:mod:${STAFF}`, [], STAFF);
    r = await s.press(`gs:coreon:${STAFF}`, STAFF);
    r = await s.press(`gs:mkch:${STAFF}`, STAFF);
    r = await s.press(`gs:bk:${STAFF}`, STAFF);
    assert.equal(JSON.stringify(s.cfg), before, 'view-only users changed nothing');
    assert.equal(s.created.length, 0);
    assert.equal(s.h.ctx.backup.snaps.length, 0);
    const lvl = await s.press(`gs:go:${STAFF}:level`, STAFF);
    assert.equal(node(lvl, `gs:lvl:${STAFF}`).disabled, true, 'controls are disabled for view-only users');
    // the bot owner may edit as well
    r = await s.press(`gs:lvlok:${BOT_OWNER}:balanced`, BOT_OWNER);
    assert.equal(s.cfg.setup.profile, 'balanced');
  } finally { s.h.cleanup(); }
});

// ---- protection level ------------------------------------------------------------------------------------------
test('protection level: picking shows a preview and changes nothing; Apply changes, logs and alerts', async () => {
  const s = setup();
  try {
    s.cfg.automod.spam.enabled = false;
    const before = JSON.stringify(s.cfg);
    const pv = await s.choose(`gs:lvl:${SERVER_OWNER}`, ['strict']);
    assert.equal(JSON.stringify(s.cfg), before, 'preview must not change anything');
    assert.ok(ids(pv).includes(`gs:lvlok:${SERVER_OWNER}:strict`));
    assert.ok(ids(pv).includes(`gs:go:${SERVER_OWNER}:level`), 'cancel');
    assert.match(text(pv), /ayar değişecek/);

    const events = [];
    const ev = s.h.ctx.events.append.bind(s.h.ctx.events);
    s.h.ctx.events.append = (g, e) => { events.push(e); return ev(g, e); };
    const done = await s.press(`gs:lvlok:${SERVER_OWNER}:strict`);
    assert.equal(s.cfg.setup.profile, 'strict');
    assert.equal(GS.detectProfile(s.cfg), 'strict');
    assert.equal(s.cfg.automod.profanity.enabled, true);
    assert.equal(s.cfg.antinuke.thresholds.ban, 2);
    assert.match(text(done), /Sıkı/);
    assert.equal(events.filter((e) => e.type === 'SETTINGS').length, 1);
    assert.equal(s.h.alerts.length, 1);
    assert.equal(s.h.alerts[0].level, 'warn', 'tightening is a normal-priority alert');
    assert.match(s.h.alerts[0].title, /Ayar değişti/);

    // going back down loosens protection -> high priority alert
    await s.press(`gs:lvlok:${SERVER_OWNER}:gentle`);
    assert.equal(GS.detectProfile(s.cfg), 'gentle');
    assert.equal(s.h.alerts[1].level, 'high');
    // unknown level id is rejected without touching anything
    const snap = JSON.stringify(s.cfg);
    await s.press(`gs:lvlok:${SERVER_OWNER}:nonsense`);
    assert.equal(JSON.stringify(s.cfg), snap);
  } finally { s.h.cleanup(); }
});

// ---- alert channel ---------------------------------------------------------------------------------------------
test('alert channel: valid channel is saved (alert + empty log), channels the bot cannot write in are refused, clear works', async () => {
  const s = setup();
  try {
    const ok = fakeChannel('830000000000000001', 'staff', { type: ChannelType.GuildText });
    ok.permissionsFor = () => ({ has: () => true });
    const bad = fakeChannel('830000000000000002', 'locked', { type: ChannelType.GuildText });
    bad.permissionsFor = () => ({ has: () => false });
    s.guild.channels.cache.set(ok.id, ok); s.guild.channels.cache.set(bad.id, bad);

    let p = await s.choose(`gs:ch:${SERVER_OWNER}`, [bad.id]);
    assert.equal(s.cfg.channels.alert, null);
    assert.match(text(p), /yetkisi yok/);

    p = await s.choose(`gs:ch:${SERVER_OWNER}`, [ok.id]);
    assert.equal(s.cfg.channels.alert, ok.id);
    assert.equal(s.cfg.channels.log, ok.id);
    assert.match(text(p), /830000000000000001/);

    p = await s.choose(`gs:ch:${SERVER_OWNER}`, ['999999999999999999']);
    assert.match(text(p), /bulamıyorum/);
    assert.equal(s.cfg.channels.alert, ok.id, 'unknown channel leaves the old one');

    p = await s.press(`gs:chx:${SERVER_OWNER}`);
    assert.equal(s.cfg.channels.alert, null);
    assert.equal(s.h.alerts.at(-1).level, 'high');
    // the overview now shows the step as open again
    p = await s.press(`gs:go:${SERVER_OWNER}:home`);
    assert.match(text(p), /⬜ \*\*Uyarı kanalı\*\*/);
  } finally { s.h.cleanup(); }
});

test('alert channel: "create private #guard-logs" hides it from @everyone and lets the bot, the creator and admin roles in', async () => {
  const s = setup();
  try {
    const p = await s.press(`gs:mkch:${SERVER_OWNER}`);
    assert.equal(s.created.length, 1);
    const o = s.created[0].opts;
    assert.equal(o.name, 'guard-logs');
    assert.equal(o.type, ChannelType.GuildText);
    const ow = (id) => o.permissionOverwrites.find((x) => x.id === id);
    assert.deepEqual(ow(s.guild.id).deny, [PermissionFlagsBits.ViewChannel]);
    assert.ok(ow(s.me.id).allow.includes(PermissionFlagsBits.SendMessages));
    assert.ok(ow(SERVER_OWNER).allow.includes(PermissionFlagsBits.ViewChannel));
    assert.ok(ow('810000000000000001'), 'admin role may read it');
    assert.equal(ow(s.guild.id).allow, undefined, 'nothing public');
    assert.equal(s.cfg.channels.alert, s.created[0].id);
    assert.equal(s.created[0].sent.length, 1, 'welcome message');
    assert.match(text(p), /Özel/);

    // creation failure is reported, not thrown
    s.guild.channels.create = async () => { throw new Error('Missing Permissions'); };
    s.cfg.channels.alert = null;
    const f = await s.press(`gs:mkch:${SERVER_OWNER}`);
    assert.match(text(f), /oluşturamadım/);
    assert.equal(s.cfg.channels.alert, null);

    // bot lacks Manage Channels
    s.me.permissions = { bitfield: 0n, has: () => false };
    const m = await s.press(`gs:mkch:${SERVER_OWNER}`);
    assert.match(text(m), /Kanalları Yönet/);
  } finally { s.h.cleanup(); }
});

// ---- core protections + filters --------------------------------------------------------------------------------
test('core protections: multi-select turns modules on/off, switching one off is a high-priority alert, "turn all on" repairs core', async () => {
  const s = setup();
  try {
    const all = Object.keys(s.cfg.modules).filter((k) => GS.CORE_MODULES.includes(k) || ['automod', 'honeypot', 'watchlist', 'blocklist', 'weeklyReport'].includes(k));
    const p = await s.choose(`gs:mod:${SERVER_OWNER}`, all.filter((k) => k !== 'raid' && k !== 'honeypot'));
    assert.equal(s.cfg.modules.raid, false);
    assert.equal(s.cfg.modules.honeypot, false);
    assert.equal(s.cfg.modules.antinuke, true);
    assert.equal(s.cfg.modules.moderation, true, 'modules the panel does not list are untouched');
    assert.equal(s.h.alerts.at(-1).level, 'high');
    assert.match(text(p), /KAPATILDI/);

    const same = await s.choose(`gs:mod:${SERVER_OWNER}`, all.filter((k) => k !== 'raid' && k !== 'honeypot'));
    assert.match(text(same), /değişmedi/);
    assert.equal(s.h.alerts.length, 1, 'no alert for a no-op');

    await s.press(`gs:coreon:${SERVER_OWNER}`);
    assert.equal(s.cfg.modules.raid, true);
    assert.equal(s.cfg.modules.honeypot, false, 'only core modules are forced on');
    assert.equal(s.h.alerts.at(-1).level, 'info');
  } finally { s.h.cleanup(); }
});

test('chat filters: multi-select + profanity strength', async () => {
  const s = setup();
  try {
    s.cfg.automod.profanity.enabled = false; s.cfg.automod.spam.enabled = false; s.cfg.automod.links.blockInvites = false; s.cfg.automod.ads.enabled = false;
    let p = await s.choose(`gs:flt:${SERVER_OWNER}`, ['profanity', 'links', 'spam']);
    assert.equal(s.cfg.automod.profanity.enabled, true);
    assert.equal(s.cfg.automod.spam.enabled, true);
    assert.equal(s.cfg.automod.links.enabled, true);
    assert.equal(s.cfg.automod.links.blockInvites, false);
    assert.equal(s.cfg.automod.ads.enabled, false);
    assert.equal(node(p, `gs:flt:${SERVER_OWNER}`).options.filter((o) => o.default).length, 3);

    p = await s.choose(`gs:flt:${SERVER_OWNER}`, []);
    assert.equal(s.cfg.automod.profanity.enabled, false);
    assert.equal(s.cfg.automod.links.enabled, false);
    assert.equal(s.h.alerts.at(-1).level, 'high', 'turning filters off is a high priority alert');

    p = await s.choose(`gs:prof:${SERVER_OWNER}`, ['strict']);
    assert.equal(s.cfg.automod.profanity.level, 'strict');
    await s.choose(`gs:prof:${SERVER_OWNER}`, ['banana']);
    assert.equal(s.cfg.automod.profanity.level, 'strict');
    // the home step follows the filters
    s.cfg.automod.spam.enabled = true;
    assert.match(text(await s.press(`gs:go:${SERVER_OWNER}:home`)), /✅ \*\*Sohbet filtreleri\*\*/);
  } finally { s.h.cleanup(); }
});

// ---- backup + health -------------------------------------------------------------------------------------------
test('backups: back up now saves a snapshot and completes the step; a failing snapshot is reported', async () => {
  const s = setup();
  try {
    assert.match(text(await s.press(`gs:go:${SERVER_OWNER}:backup`)), /Henüz yedek yok/);
    const p = await s.press(`gs:bk:${SERVER_OWNER}`);
    assert.equal(s.h.ctx.backup.snaps.length, 1);
    assert.match(text(p), /Yedek kaydedildi: 4 rol, 7 kanal/);
    assert.match(text(await s.press(`gs:go:${SERVER_OWNER}:home`)), /✅ \*\*Yedekleme\*\*/);
    s.h.ctx.backup.snapshot = async () => { throw new Error('disk full'); };
    assert.match(text(await s.press(`gs:bk:${SERVER_OWNER}`)), /kaydedilemedi/);
    s.h.ctx.backup.snapshot = async () => null;
    assert.match(text(await s.press(`gs:bk:${SERVER_OWNER}`)), /kaydedilemedi/);
  } finally { s.h.cleanup(); }
});

test('health check: shows the /security score with the most severe findings and can be re-run', async () => {
  const s = setup();
  try {
    const p = await s.press(`gs:go:${SERVER_OWNER}:health`);
    assert.match(text(p), /Güvenlik puanı \*\*\d+\/100\*\*/);
    assert.match(text(p), /❌/);
    assert.ok(ids(p).includes(`gs:chk:${SERVER_OWNER}`));
    const again = await s.press(`gs:chk:${SERVER_OWNER}`);
    assert.match(text(again), /Sağlık kontrolü/);
    // posture failing must not break the panel
    s.h.ctx.status.posture = async () => { throw new Error('boom'); };
    const bad = await s.press(`gs:go:${SERVER_OWNER}:health`);
    assert.match(text(bad), /çalıştırılamadı/);
    assert.ok(count(await s.press(`gs:go:${SERVER_OWNER}:home`)) <= 40);
  } finally { s.h.cleanup(); }
});

test('unknown pages fall back to the overview; ids are exposed for /help; defaults carry the setup marker', async () => {
  const s = setup();
  try {
    const p = await s.press(`gs:go:${SERVER_OWNER}:../../etc`);
    assert.match(text(p), /Guard Kurulumu|Koruma seviyesi/);
    assert.ok(s.h.ctx.guardSetup && typeof s.h.ctx.guardSetup.render === 'function');
    assert.deepEqual(DEFAULTS.setup, { step: 0, done: false, profile: null, at: 0 });
    const pf = s.h.ctx.router.prefixes();
    assert.ok(pf.button.includes('gs:') && pf.select.includes('gs:'));
  } finally { s.h.cleanup(); }
});

test('Guard Setup home: the Owner alerts entry appears for editors when the module is loaded, and stays inside 40 components', async () => {
  const off = setup();
  try { assert.ok(!ids(await open(off)).some((x) => x.startsWith('nt:')), 'no entry without the module'); } finally { off.h.cleanup(); }
  const s = setup({ notice: true });
  try {
    const p = await open(s);
    assert.ok(ids(p).includes(`nt:open:${s.guild.id}:gs`), 'entry button');
    assert.ok(text(p).includes('Sahip uyarıları'));
    assert.ok(count(p) <= 40, `components: ${count(p)}`);
    const viewOnly = await open(s, STAFF);
    assert.ok(!ids(viewOnly).some((x) => x.startsWith('nt:')), 'view-only members do not see it');
  } finally { s.h.cleanup(); }
});

// ---- exemptions -------------------------------------------------------------------------------------------------
const ROLE_A = '810000000000000011';
const ROLE_B = '810000000000000012';
function exSetup(opts) {
  const s = setup(opts);
  for (const id of [ROLE_A, ROLE_B]) s.guild.roles.cache.set(id, fakeRole(id, { name: `r${id.slice(-2)}` }));
  const cat = fakeChannel('830000000000000001', 'Staff', { type: ChannelType.GuildCategory });
  const txt = fakeChannel('830000000000000002', 'chat', { type: ChannelType.GuildText });
  const vc = fakeChannel('830000000000000003', 'voice-only-stage', { type: ChannelType.GuildStageVoice });
  const dm = fakeChannel('830000000000000004', 'weird', { type: ChannelType.DM });
  for (const c of [cat, txt, vc, dm]) s.guild.channels.cache.set(c.id, c);
  s.modals = [];
  const modalPress = async (customId, value, userId = SERVER_OWNER) => {
    s.out.length = 0;
    const i = {
      customId, guild: s.guild, guildId: s.guild.id, user: { id: userId, username: 'u' }, deferred: false, replied: false,
      memberPermissions: { has: (p) => p === PermissionFlagsBits.ManageGuild },
      isAutocomplete: () => false, isChatInputCommand: () => false, isUserContextMenuCommand: () => false, isMessageContextMenuCommand: () => false,
      isButton: () => false, isStringSelectMenu: () => false, isAnySelectMenu: () => false, isModalSubmit: () => true, inGuild: () => true,
      fields: { getTextInputValue: () => value },
      deferUpdate: async () => { i.deferred = true; }, editReply: async (p) => { s.out.push(p); }, reply: async (p) => { s.out.push({ direct: p }); },
    };
    await s.h.ctx.router.dispatch(s.h.ctx, i);
    return s.out[s.out.length - 1];
  };
  return { ...s, cat, txt, vc, dm, modalPress };
}

test('exemptions: home links to the hub, hub shows the five areas with a banner, in both languages', async () => {
  for (const locale of ['tr', 'en']) {
    const s = exSetup({ locale });
    try {
      assert.ok(ids(await open(s)).includes(`gs:exo:${SERVER_OWNER}`));
      let seen;
      globalThis.__exemptCard = async (d) => { seen = d; return Buffer.from([0x89, 0x50, 0x4e, 0x47]); };
      s.cfg.exemptRoles = [ROLE_A];
      s.cfg.automod.links.allowDomains = ['a.com', 'b.com'];
      const p = await s.press(`gs:exo:${SERVER_OWNER}`);
      assert.equal(p.files.length, 1);
      assert.deepEqual(seen.tiles.map((t) => [t.key, t.count]), [['roles', 1], ['channels', 0], ['links', 2], ['files', 0], ['trusted', 0]]);
      const t = text(p);
      for (const w of (locale === 'tr' ? ['Muaf roller', 'Muaf kanallar', 'Link izinleri', 'Dosya izinleri', 'Güvenilir kişiler'] : ['Exempt roles', 'Exempt channels', 'Link permissions', 'File permissions', 'Trusted people'])) assert.ok(t.includes(w), w);
      for (const pg of ['exr', 'exc', 'exl', 'exf', 'ext']) assert.ok(ids(p).includes(`gs:go:${SERVER_OWNER}:${pg}`), pg);
      globalThis.__exemptCard = async () => { throw new Error('boom'); };
      const q = await s.press(`gs:exo:${SERVER_OWNER}`);
      assert.equal(q.files.length, 0);
      assert.match(text(q), locale === 'tr' ? /Muafiyetler/ : /Exemptions/);
    } finally { delete globalThis.__exemptCard; s.h.cleanup(); }
  }
});

test('exemptions: every page stays within Discord limits even when every list is full', async () => {
  for (const locale of ['tr', 'en']) {
    const s = exSetup({ locale });
    try {
      const many = (n, base) => Array.from({ length: n }, (_, i) => `${base}${String(i).padStart(2, '0')}`);
      s.cfg.exemptRoles = many(20, '81000000000000'); s.cfg.exemptChannels = many(20, '83000000000000');
      s.cfg.trusted = many(15, '90000000000000');
      s.cfg.automod.links.allowRoles = many(20, '81000000000000'); s.cfg.automod.links.allowChannels = many(20, '83000000000000');
      s.cfg.automod.links.allowDomains = many(60, 'long-domain-name-number-').map((x) => `${x}.example.com`);
      s.cfg.automod.links.allowInviteCodes = many(40, 'invitecode');
      s.cfg.files.allowRoles = many(20, '81000000000000'); s.cfg.files.allowChannels = many(20, '83000000000000'); s.cfg.files.allowExt = many(30, 'e').map((x) => x.slice(0, 5));
      for (const page of ['ex', 'exr', 'exc', 'exl', 'exf', 'ext']) {
        const p = await s.press(`gs:go:${SERVER_OWNER}:${page}`);
        assert.ok(p && !p.direct, page);
        assert.ok(count(p) <= 40, `${locale}/${page}: ${count(p)}`);
        assert.ok(text(p).length < 3900, `${locale}/${page}: text ${text(p).length}`);
        for (const id of ids(p)) assert.ok(id.length <= 100, id);
        walk(json(p)[0], (x) => {
          if (x.type === 3) assert.ok(x.options.length >= 1 && x.options.length <= 25 && (x.placeholder || '').length <= 150, `${page}: string select`);
          if ([5, 6, 7, 8].includes(x.type)) assert.ok((x.placeholder || '').length <= 150 && (x.max_values ?? 1) <= 25, `${page}: entity select`);
          if (x.type === 2) assert.ok((x.label || '').length <= 80 && (x.label || x.emoji), `${page}: button`);
        });
      }
    } finally { s.h.cleanup(); }
  }
});

test('exemptions: role / channel / trusted selects save validated, capped lists and are logged', async () => {
  const s = exSetup();
  try {
    const alerts = [];
    s.h.ctx.alert = async (a) => { alerts.push(a); };
    let p = await s.choose(`gs:exr:${SERVER_OWNER}`, [ROLE_A, ROLE_B, s.guild.id, '810000000000009999']);
    assert.deepEqual(s.cfg.exemptRoles, [ROLE_A, ROLE_B], '@everyone and unknown roles are dropped');
    assert.match(text(p), /Muaf roller/);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].level, 'high');
    p = await s.choose(`gs:exr:${SERVER_OWNER}`, [ROLE_A]);
    assert.deepEqual(s.cfg.exemptRoles, [ROLE_A]);
    assert.equal(alerts[1].level, 'info', 'removing is not a high alert');
    p = await s.choose(`gs:exr:${SERVER_OWNER}`, [ROLE_A]);
    assert.match(text(p), /değişmedi|Nothing changed/i);
    assert.equal(alerts.length, 2, 'no change, no alert');
    // the picked roles come back as the menu defaults
    assert.deepEqual(node(p, `gs:exr:${SERVER_OWNER}`).default_values.map((d) => d.id), [ROLE_A]);

    await s.choose(`gs:exc:${SERVER_OWNER}`, [s.cat.id, s.txt.id, s.vc.id, s.dm.id, '830000000000009999']);
    assert.deepEqual(s.cfg.exemptChannels, [s.cat.id, s.txt.id, s.vc.id], 'category, text and stage are fine; DM-type and unknown channels are dropped');
    await s.choose(`gs:lkrole:${SERVER_OWNER}`, [ROLE_B]);
    await s.choose(`gs:lkchan:${SERVER_OWNER}`, [s.txt.id]);
    await s.choose(`gs:fkrole:${SERVER_OWNER}`, [ROLE_A, ROLE_B]);
    await s.choose(`gs:fkchan:${SERVER_OWNER}`, [s.cat.id]);
    assert.deepEqual(s.cfg.automod.links.allowRoles, [ROLE_B]);
    assert.deepEqual(s.cfg.automod.links.allowChannels, [s.txt.id]);
    assert.deepEqual(s.cfg.files.allowRoles, [ROLE_A, ROLE_B]);
    assert.deepEqual(s.cfg.files.allowChannels, [s.cat.id]);

    const humans = ['900000000000000101', '900000000000000102'];
    const users = new Map([[humans[0], { id: humans[0], bot: false }], [humans[1], { id: humans[1], bot: true }]]);
    await s.press(`gs:trs:${SERVER_OWNER}`, SERVER_OWNER, { values: humans, users });
    assert.deepEqual(s.cfg.trusted, [humans[0]], 'bots cannot be trusted');
    await s.press(`gs:trs:${SERVER_OWNER}`, SERVER_OWNER, { values: Array.from({ length: 20 }, (_, i) => `9000000000000002${String(i).padStart(2, '0')}`), users: new Map() });
    assert.equal(s.cfg.trusted.length, 15, 'capped at 15');
  } finally { s.h.cleanup(); }
});

test('exemptions: sites, invites and file types are added through text boxes, validated and removable', async () => {
  const s = exSetup();
  try {
    // the Add buttons answer with the modal itself
    let shown;
    const r = await s.press(`gs:lkadd:${SERVER_OWNER}:domain`, SERVER_OWNER, { showModal: async (m) => { shown = m.toJSON(); } });
    assert.ok(shown && shown.custom_id === `gs:madd:${SERVER_OWNER}:domain`);
    assert.equal(r, undefined, 'nothing edited before the modal is submitted');

    let p = await s.modalPress(`gs:madd:${SERVER_OWNER}:domain`, 'https://www.YouTube.com/watch?v=1');
    assert.deepEqual(s.cfg.automod.links.allowDomains, ['youtube.com']);
    assert.match(text(p), /youtube\.com/);
    p = await s.modalPress(`gs:madd:${SERVER_OWNER}:domain`, 'not a domain');
    assert.match(text(p), /geçerli|valid/i);
    assert.deepEqual(s.cfg.automod.links.allowDomains, ['youtube.com']);
    await s.modalPress(`gs:madd:${SERVER_OWNER}:invite`, 'discord.gg/AbC123');
    assert.equal(s.cfg.automod.links.allowInviteCodes.length, 1);
    p = await s.modalPress(`gs:madd:${SERVER_OWNER}:ext`, '.JAR');
    assert.deepEqual(s.cfg.files.allowExt, ['jar']);
    p = await s.modalPress(`gs:madd:${SERVER_OWNER}:ext`, 'not-an-extension!!');
    assert.deepEqual(s.cfg.files.allowExt, ['jar']);

    p = await s.choose(`gs:lkdel:${SERVER_OWNER}`, ['d:youtube.com']);
    assert.deepEqual(s.cfg.automod.links.allowDomains, []);
    const code = s.cfg.automod.links.allowInviteCodes[0];
    await s.choose(`gs:lkdel:${SERVER_OWNER}`, [`i:${code}`]);
    assert.deepEqual(s.cfg.automod.links.allowInviteCodes, []);
    await s.choose(`gs:fkdel:${SERVER_OWNER}`, ['jar']);
    assert.deepEqual(s.cfg.files.allowExt, []);

    const sm = s.cfg.automod.links.smart; const bi = s.cfg.automod.links.builtinAllow; const tf = s.cfg.files.trustedFree;
    await s.press(`gs:lksm:${SERVER_OWNER}`); await s.press(`gs:lkbi:${SERVER_OWNER}`); await s.press(`gs:fktf:${SERVER_OWNER}`);
    assert.equal(s.cfg.automod.links.smart, !sm);
    assert.equal(s.cfg.automod.links.builtinAllow, !bi);
    assert.equal(s.cfg.files.trustedFree, !tf);
  } finally { s.h.cleanup(); }
});

test('exemptions: people who can only view get a lock notice and nothing changes (including the text boxes)', async () => {
  const s = exSetup();
  try {
    let shown = false;
    for (const [id, extra] of [[`gs:exr:${STAFF}`, { values: [ROLE_A] }], [`gs:exc:${STAFF}`, { values: [s.txt.id] }], [`gs:lkrole:${STAFF}`, { values: [ROLE_A] }],
      [`gs:fkchan:${STAFF}`, { values: [s.txt.id] }], [`gs:trs:${STAFF}`, { values: ['900000000000000101'], users: new Map() }], [`gs:lksm:${STAFF}`, undefined], [`gs:fktf:${STAFF}`, undefined]]) {
      const r = await s.press(id, STAFF, extra);
      assert.match(text(r), /Yalnızca görüntüleme|View only/i, id);
    }
    const r = await s.press(`gs:lkadd:${STAFF}:domain`, STAFF, { showModal: async () => { shown = true; } });
    assert.equal(shown, false, 'no text box for viewers');
    assert.match(JSON.stringify(r), /Yalnızca görüntüleme|View only/i);
    assert.deepEqual(s.cfg.exemptRoles, []);
    assert.deepEqual(s.cfg.exemptChannels, []);
    assert.deepEqual(s.cfg.trusted, []);
    assert.deepEqual(s.cfg.automod.links.allowRoles, []);
    // but viewing the hub and the sub pages works
    const hub = await s.press(`gs:exo:${STAFF}`, STAFF);
    assert.ok(!hub.direct && ids(hub).includes(`gs:go:${STAFF}:exr`));
  } finally { s.h.cleanup(); }
});
