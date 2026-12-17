import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { MessageFlags } from 'discord.js';
import { PORTABLE, appsPayload, buildApps, cardTexts, commandBlocks, inviteUrl, install, langOf, outsideText, portableJson, userInstallUrl } from '../apps.mjs';
import { APPS_CARD, drawAppsCard } from '../apps-card.mjs';

const src = readFileSync(new URL('../bot.tsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../app.ts', import.meta.url), 'utf8');
const V2 = MessageFlags.IsComponentsV2;

/** the JSON of every component in a V2 payload, flattened */
const flat = (p) => {
  const out = [];
  const walk = (c) => { out.push(c); for (const x of c.components || []) walk(x); if (c.accessory) walk(c.accessory); };
  for (const c of p.components) walk(c.toJSON ? c.toJSON() : c);
  return out;
};
const textOf = (p) => flat(p).filter((c) => typeof c.content === 'string').map((c) => c.content).join('\n');

describe('registration', () => {
  test('portable commands work in servers, DMs and group chats and can be user-installed; every other command stays in servers', () => {
    const p = portableJson({ name: 'hug', description: 'x', options: [] });
    expect(p).toMatchObject({ name: 'hug', integration_types: [0, 1], contexts: [0, 1, 2] });
    const q = portableJson({ name: 'daily', description: 'x' });
    expect(q).toMatchObject({ name: 'daily', integration_types: [0], contexts: [0] });
    expect(portableJson({ name: 'Report', type: 3 })).toEqual({ name: 'Report', type: 3 }); // context-menu entries are not touched
    expect(portableJson(null)).toBe(null);
  });

  test('the original command object is not changed', () => {
    const j = { name: 'hug', description: 'x' };
    portableJson(j);
    expect(j).toEqual({ name: 'hug', description: 'x' });
  });

  test('the list holds only commands that need nothing from the server, and they all exist', () => {
    const defined = new Set([...src.matchAll(/b\(\{data:new w\(\)\.setName\("([\w-]+)"\)/g)].map((m) => m[1]));
    for (const m of src.matchAll(/for\(const k of\[([^\]]+)\]\)b\(\{data:new w\(\)\.setName\(k\)/g)) for (const x of m[1].matchAll(/"([\w-]+)"/g)) defined.add(x[1]);
    for (const n of PORTABLE) if (!['ai', 'apps', 'help'].includes(n)) expect(defined.has(n)).toBe(true);
    for (const n of ['balance', 'daily', 'work', 'coinflip', 'slots', 'blackjack', 'leaderboard', 'profile', 'marry', 'divorce', 'duel', 'trivia', 'story', 'owner', 'admin', 'love']) expect(PORTABLE.has(n)).toBe(false);
  });

  test('portable commands never touch the server objects that a user-installed command does not have', () => {
    const starts = [...src.matchAll(/\bb\(\{data:new w\(\)\.setName\("([\w-]+)"\)/g)].map((m) => ({ at: m.index, name: m[1] }));
    starts.push({ at: src.length, name: 'END' });
    // pat and kiss come from a loop; their code runs until the next definition too
    const loop = src.indexOf('for(const k of["pat","kiss","kill","lick"])b({');
    const blocks = starts.slice(0, -1).map((s, i) => ({ name: s.name, code: src.slice(s.at, starts[i + 1].at) }));
    blocks.push({ name: 'pat', code: src.slice(loop, src.indexOf('const A=new Map', loop)) });
    expect(blocks.at(-1).code.length).toBeGreaterThan(300);
    let checked = 0;
    for (const b of blocks) {
      if (!PORTABLE.has(b.name) || b.name === 'help') continue; // /help is answered by the apps card outside servers
      checked++;
      const bad = b.code.match(/\be\.(guild|member|channel|memberPermissions)\b(?!Id)(?!\?)/g);
      expect(bad).toBe(null);
    }
    expect(checked).toBeGreaterThanOrEqual(10);
  });

  test('bot.tsx hands every outside-a-server command to the apps runner, registers with the portable fields and keeps a fallback', () => {
    expect(src).toContain('if(!e.inGuild()||!e.guild){const x=globalThis.__appsRun;return x?x(e,t):e.reply(await C(null,"guild_only"))}');
    expect(src).toContain('globalThis.__portable');
    expect(src).toContain('registering with user-install fields failed');
    expect(src).toContain('globalThis.__outsideLang?.getStore?.()');
    expect(src).toContain('try{await globalThis.__loadApps?.()}');
    expect(app).toContain("__portable = (await import(dir + '/apps.mjs')).portableJson");
    expect(app).toContain('__loadApps');
  });
});

describe('texts and links', () => {
  test('install link: user install of the app, with only the commands scope', () => {
    const u = new URL(userInstallUrl('123456789012345678'));
    expect(u.origin + u.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(u.searchParams.get('client_id')).toBe('123456789012345678');
    expect(u.searchParams.get('integration_type')).toBe('1');
    expect(u.searchParams.get('scope')).toBe('applications.commands');
    expect(u.searchParams.get('permissions')).toBe(null);
    expect(userInstallUrl('1&x=2')).not.toContain('&x=2');
  });

  test('only Turkish is picked from the Discord language, everything else is English', () => {
    expect(langOf('tr')).toBe('tr');
    expect(langOf('en-US')).toBe('en');
    expect(langOf('az')).toBe('en');
    expect(langOf(undefined)).toBe('en');
  });

  test('server invite link only from a real Discord URL', () => {
    expect(inviteUrl({ BOT_INVITE_URL: 'https://discord.com/oauth2/authorize?client_id=1&scope=bot' })).toContain('client_id=1');
    expect(inviteUrl({ BOT_INVITE_URL: 'https://evil.example/x' })).toBe('');
    expect(inviteUrl({ BOT_INVITE_URL: 'javascript:alert(1)' })).toBe('');
    expect(inviteUrl({})).toBe('');
  });

  test('card words: translated, commands that do not exist are left out, /ai shows as "ai ask"', () => {
    const en = cardTexts('en');
    expect(en.cmds).toEqual(['hug', 'slap', 'pat', 'kiss', '8ball', 'ai ask', 'ship']);
    expect(en.places.map((p) => p.icon)).toEqual(['dm', 'group', 'server']);
    expect(cardTexts('tr').headline).toBe('Gigglo, uygulamalarında');
    expect(cardTexts('en', (n) => n !== 'ai' && n !== 'kiss').cmds).toEqual(['hug', 'slap', 'pat', '8ball', 'ship']);
    const blocks = commandBlocks('en', (n) => ['hug', 'ai'].includes(n)).join('\n');
    expect(blocks).toContain('`/hug`');
    expect(blocks).toContain('`/ai ask`');
    expect(blocks).not.toContain('`/slap`');
    expect(commandBlocks('en', () => false)).toEqual([]);
  });

  test('outside message names the command, safely', () => {
    expect(outsideText('en', 'daily')).toContain('`/daily`');
    expect(outsideText('tr', 'daily')).toContain('Gigglo');
    expect(outsideText('en', 'x'.repeat(100)).length).toBeLessThan(220);
  });
});

describe('the /apps card', () => {
  const has = () => true;
  test('banner, how-to, command groups, privacy note and the install button, inside Discord limits', async () => {
    const b = await buildApps({ lang: 'en', clientId: '123456789012345678', has, draw: async () => Buffer.from('png'), env: {} });
    const p = appsPayload(b);
    expect(p.flags & V2).toBeTruthy();
    expect(p.flags & MessageFlags.Ephemeral).toBeTruthy();
    expect(p.files.length).toBe(1);
    expect(p.files[0].name).toBe('apps.png');
    const all = flat(p);
    expect(all.length).toBeLessThanOrEqual(40);
    const t = textOf(p);
    expect(t.length).toBeLessThan(4000);
    expect(t).toContain('Add to my apps');
    expect(t).toContain('`/hug`');
    expect(t).toContain('`/ai ask`');
    expect(t).toContain('cannot read your chats');
    const gallery = all.find((c) => c.items);
    expect(gallery.items[0].media.url).toBe('attachment://apps.png');
    const link = all.find((c) => c.style === 5);
    expect(link.url).toContain('integration_type=1');
    expect(all.filter((c) => c.style === 5).length).toBe(1);
  });

  test('a server invite button shows up when BOT_INVITE_URL is set; Turkish text is complete', async () => {
    const b = await buildApps({ lang: 'tr', clientId: '123456789012345678', has, draw: async () => Buffer.from('png'), env: { BOT_INVITE_URL: 'https://discord.com/oauth2/authorize?client_id=1&scope=bot' } });
    const p = appsPayload(b);
    expect(flat(p).filter((c) => c.style === 5).length).toBe(2);
    const t = textOf(p);
    expect(t).toContain('Nasıl eklenir');
    expect(t).toContain('Uygulamalarıma ekle');
    expect(t).not.toMatch(/How to add/);
  });

  test('the card still works when the banner cannot be drawn, or when there is no client id yet', async () => {
    const noImg = await buildApps({ lang: 'en', clientId: '1', has, draw: async () => { throw new Error('no canvas'); }, env: {} });
    const p = appsPayload(noImg);
    expect(p.files).toBeUndefined();
    expect(flat(p).some((c) => c.items)).toBe(false);
    expect(textOf(p)).toContain('How to add it');
    const noId = await buildApps({ lang: 'en', clientId: '', has, draw: async () => null, env: {} });
    expect(flat(appsPayload(noId)).some((c) => c.style === 5)).toBe(false);
  });

  test('banner: a real PNG of the documented size', async () => {
    const png = await drawAppsCard({ ...cardTexts('en'), cmds: ['hug', 'slap', 'pat', 'kiss', '8ball', 'ai ask', 'ship', 'extra'] });
    expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(png.readUInt32BE(16)).toBe(APPS_CARD.W);
    expect(png.readUInt32BE(20)).toBe(APPS_CARD.H);
    // long, odd text must not break drawing
    const odd = await drawAppsCard({ kicker: 'x'.repeat(200), headline: '<b>'.repeat(50), sub: '\n\u0000'.repeat(40), pill: 'p'.repeat(80), places: [{ icon: 'nope', title: 't'.repeat(90), sub: 's'.repeat(90) }], cmdsLabel: '', cmds: [] });
    expect(odd.length).toBeGreaterThan(1000);
  });
});

/* ---- the runner for commands outside servers ---- */
function setup({ commands = {}, settings = {} } = {}) {
  const U = new Map(Object.entries(commands).map(([n, c]) => [n, { data: { name: n }, ...c }]));
  const defs = {};
  const G = {
    client: { application: { id: '999999999999999999' }, user: { id: '999999999999999999' } },
    U, SCB: class { setName(n) { this.n = n; return this; } setDescription() { return this; } get name() { return this.n; } toJSON() { return { name: this.n }; } },
    def: (c) => { defs[c.data.n] = c; U.set(c.data.n, c); },
    get: async (_g, key) => (key === 'language' ? (globalThis.__outsideLang?.getStore?.() ?? 'en') : key in settings ? settings[key] : true),
    ephemeralL: async (_g, key) => ({ content: `[${key}]`, flags: MessageFlags.Ephemeral }),
  };
  return { G, defs, U };
}
const inter = (extra = {}) => { const out = { replies: [] }; return { out, e: { locale: 'en-US', guildId: null, guild: null, reply: async (p) => { out.replies.push(p); }, ...extra } }; };

describe('running commands outside a server that has the bot', () => {
  test('a portable command runs, and it sees the language of the person (Turkish Discord = Turkish)', async () => {
    const seen = [];
    const { G } = setup({ commands: { hug: { async execute(e) { seen.push(await G.get(null, 'language')); return e.reply('hug!'); } } } });
    await install(G, { env: {}, draw: async () => null });
    const a = inter({ locale: 'tr' });
    await globalThis.__appsRun(a.e, G.U.get('hug'));
    const b = inter({ locale: 'de' });
    await globalThis.__appsRun(b.e, G.U.get('hug'));
    expect(seen).toEqual(['tr', 'en']);
    expect(a.out.replies).toEqual(['hug!']);
    expect(globalThis.__outsideLang.getStore()).toBe(undefined); // the language is only set while the command runs
  });

  test('the language stays with its own command when two people use it at the same time', async () => {
    const seen = [];
    const { G } = setup({ commands: { hug: { async execute() { await new Promise((r) => setTimeout(r, 5)); seen.push(await G.get(null, 'language')); } } } });
    await install(G, { env: {}, draw: async () => null });
    await Promise.all([globalThis.__appsRun(inter({ locale: 'tr' }).e, G.U.get('hug')), globalThis.__appsRun(inter({ locale: 'en-GB' }).e, G.U.get('hug'))]);
    expect(seen.sort()).toEqual(['en', 'tr']);
  });

  test('a server command is not run: the person gets a short explanation only they can see', async () => {
    let ran = false;
    const { G } = setup({ commands: { daily: { enabledKey: 'daily_enabled', async execute() { ran = true; } } } });
    await install(G, { env: {}, draw: async () => null });
    const a = inter();
    await globalThis.__appsRun(a.e, G.U.get('daily'));
    expect(ran).toBe(false);
    expect(a.out.replies[0].content).toContain('`/daily`');
    expect(a.out.replies[0].flags).toBe(MessageFlags.Ephemeral);
  });

  test('/help and /apps both show the apps card instead of the server help', async () => {
    let helped = false;
    const { G } = setup({ commands: { help: { async execute() { helped = true; } }, hug: { async execute() {} } } });
    await install(G, { env: {}, draw: async () => Buffer.from('png') });
    for (const n of ['help', 'apps']) {
      const a = inter({ locale: 'tr' });
      await globalThis.__appsRun(a.e, G.U.get(n));
      expect(textOf(a.out.replies[0])).toContain('Nasıl eklenir');
    }
    expect(helped).toBe(false);
  });

  test('a command switched off by the bot owner stays off here too', async () => {
    let ran = false;
    const { G } = setup({ commands: { hug: { enabledKey: 'hug_enabled', async execute() { ran = true; } } }, settings: { hug_enabled: false } });
    await install(G, { env: {}, draw: async () => null });
    const a = inter();
    await globalThis.__appsRun(a.e, G.U.get('hug'));
    expect(ran).toBe(false);
    expect(a.out.replies[0].content).toBe('[cmd_disabled]');
  });

  test('/apps inside a server uses the server language; in a DM the Discord language; the banner is drawn once', async () => {
    let draws = 0;
    const { G, defs } = setup({ commands: { hug: { async execute() {} } } });
    G.get = async (g, key) => (key === 'language' ? (g === 'g-tr' ? 'tr' : 'en') : true);
    await install(G, { env: {}, draw: async () => { draws++; return Buffer.from('png'); } });
    const inGuild = inter({ guild: { id: 'g-tr' }, guildId: 'g-tr', locale: 'en-US' });
    await defs.apps.execute(inGuild.e);
    expect(textOf(inGuild.out.replies[0])).toContain('Nasıl eklenir');
    const dm = inter({ locale: 'tr' });
    await defs.apps.execute(dm.e);
    expect(textOf(dm.out.replies[0])).toContain('Nasıl eklenir');
    const en = inter({ locale: 'en-US' });
    await defs.apps.execute(en.e);
    await defs.apps.execute(inter({ locale: 'en-US' }).e);
    expect(textOf(en.out.replies[0])).toContain('How to add it');
    expect(draws).toBe(2); // one per language
  });

  test('/apps is a global command that exists with a description', async () => {
    const { G, defs } = setup();
    await install(G, { env: {}, draw: async () => null });
    expect(defs.apps.data.name).toBe('apps');
    expect(defs.apps.enabledKey).toBe(undefined);
  });

  test('the help page asks for the same content', async () => {
    const { G } = setup({ commands: { hug: { async execute() {} } } });
    await install(G, { env: { BOT_INVITE_URL: 'https://discord.com/oauth2/authorize?client_id=1' }, draw: async () => Buffer.from('png') });
    const page = await globalThis.__appsPage('az');
    expect(page.buttons.length).toBe(2);
    expect(page.blocks[0]).toContain('How to add it');
    expect(page.png).toBeTruthy();
  });
});
