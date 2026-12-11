import { describe, expect, test } from 'bun:test';
import { MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import { BIO_MAX, COOLDOWN_MS, MAX_BYTES, NAME_MAX, SETTING, TEXTS, fetchImage, install, parseIds, sniff, t } from '../botprofile.mjs';

const V2 = MessageFlags.IsComponentsV2;
const nodes = (p) => {
  const out = [];
  const walk = (n) => { if (!n) return; out.push(n); for (const c of n.components || []) walk(c); if (n.accessory) walk(n.accessory); if (n.media) out.push(n.media); for (const it of n.items || []) out.push(it.media || it); };
  for (const c of p.components || []) walk(c.toJSON ? c.toJSON() : c);
  return out;
};
const texts = (p) => nodes(p).filter((n) => n.type === 10).map((n) => n.content).join('\n');
const urls = (p) => nodes(p).map((n) => n.url).filter(Boolean);
const last = (a) => a[a.length - 1];

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(20, 1)]);
const JPG = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(20, 2)]);
const GIF = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(20, 3)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)]);
const CDN = 'https://cdn.discordapp.com/attachments/1/2/pic.png';
const att = (url = CDN, size = 1000) => ({ url, size, name: 'pic.png', contentType: 'image/png' });
const asFetch = (buf, ok = true) => async () => ({ ok, arrayBuffer: async () => new Uint8Array(buf).buffer });

function setup({ lang = 'en', unlockedIds = '555000111', fetchFn = asFetch(PNG), owners = ['owner1'] } = {}) {
  const S = { cmds: {}, edits: [], lang, setting: unlockedIds, clock: 1_000_000 };
  const G = {
    CATEGORIES: {}, SETTINGS: [], byKey: {}, tup: (en, tr) => ({ en, tr }),
    def: (c) => { S.cmds[c.data.name] = c; },
    get: async (gid, key) => (key === SETTING ? S.setting : S.lang),
  };
  S.G = G;
  S.install = async () => install(G, { fetchFn, owners: () => owners, now: () => S.clock });
  S.guild = {
    id: '555000111',
    members: {
      me: { nickname: null, avatar: null, banner: null, user: { username: 'Gigglo' }, displayAvatarURL: () => 'https://cdn.discordapp.com/avatars/me.png', bannerURL: () => 'https://cdn.discordapp.com/banners/me.png' },
      editMe: async (o) => { S.edits.push(o); if (S.fail) throw S.fail; return { ...S.guild.members.me, nickname: o.nick ?? null, avatar: o.avatar ? 'h' : null, banner: o.banner ? 'h' : null }; },
    },
  };
  S.run = async (sub, { opts = {}, uid = 'u1', admin = true, guild = S.guild, guildId = '555000111' } = {}) => {
    const calls = { replies: [], edits: [], defer: null };
    const i = {
      guildId, guild, user: { id: uid, username: 'someone' }, memberPermissions: { has: (p) => admin && p === P.ManageGuild },
      options: { getSubcommand: () => sub, getString: (n) => opts[n] ?? null, getAttachment: (n) => opts[n] ?? null },
      deferReply: async (o) => { calls.defer = o; }, editReply: async (p) => { calls.edits.push(p); }, reply: async (p) => { calls.replies.push(p); },
    };
    await S.cmds.botprofile.execute(i);
    calls.shown = last(calls.edits) || last(calls.replies);
    calls.text = texts(calls.shown);
    return calls;
  };
  return S;
}

const S_DEFAULT_NEVER_EMPTY = (() => { const S = setup(); return install(S.G, { owners: () => [] }).then(() => S.G.byKey[SETTING].default.length > 0); })();

describe('helpers', () => {
  test('server IDs can be separated by spaces, commas or lines and are cleaned up', async () => {
    expect(parseIds('555000111, 666000222;777000333\n555000111  abc 12')).toEqual(['555000111', '666000222', '777000333']);
    expect(parseIds('')).toEqual([]); expect(parseIds(null)).toEqual([]); expect(parseIds('none')).toEqual([]);
    expect(await S_DEFAULT_NEVER_EMPTY).toBe(true);
  });
  test('the image type comes from the real bytes', () => {
    expect(sniff(PNG)).toBe('image/png'); expect(sniff(JPG)).toBe('image/jpeg'); expect(sniff(GIF)).toBe('image/gif'); expect(sniff(WEBP)).toBe('image/webp');
    expect(sniff(Buffer.from('<html>hello world, not a picture</html>'))).toBeNull();
    expect(sniff(Buffer.alloc(3))).toBeNull(); expect(sniff(null)).toBeNull();
  });
  test('only pictures hosted by Discord are downloaded, and only small real pictures', async () => {
    let r = await fetchImage(att(), asFetch(PNG));
    expect(r.ok).toBe(true); expect(r.uri.startsWith('data:image/png;base64,')).toBe(true);
    expect(Buffer.from(r.uri.split(',')[1], 'base64').equals(PNG)).toBe(true);
    for (const bad of ['https://evil.example/pic.png', 'http://cdn.discordapp.com/x.png', 'https://cdn.discordapp.com.evil.example/x.png', 'not a url', '']) {
      let called = false;
      r = await fetchImage(att(bad), async () => { called = true; return { ok: true, arrayBuffer: async () => PNG }; });
      expect([bad, r.ok, called]).toEqual([bad, false, false]);
    }
    expect((await fetchImage(att(CDN, MAX_BYTES + 1), asFetch(PNG))).code).toBe('img_big');
    expect((await fetchImage(att(), asFetch(Buffer.concat([PNG, Buffer.alloc(MAX_BYTES)])))).code).toBe('img_big');
    expect((await fetchImage(att(), asFetch(Buffer.from('<html>not a picture at all</html>')))).code).toBe('img_bad');
    expect((await fetchImage(att(), asFetch(PNG, false))).code).toBe('img_fetch');
    expect((await fetchImage(att(), async () => { throw new Error('offline'); })).code).toBe('img_fetch');
    expect((await fetchImage(null)).ok).toBe(false);
    expect((await fetchImage(att('https://media.discordapp.net/a/b.png'), asFetch(WEBP))).mime).toBe('image/webp');
  });
  test('English and Turkish texts have the same keys and placeholders', () => {
    const vars = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    expect(Object.keys(TEXTS.tr).sort()).toEqual(Object.keys(TEXTS.en).sort());
    for (const k of Object.keys(TEXTS.en)) expect([k, vars(TEXTS.tr[k])]).toEqual([k, vars(TEXTS.en[k])]);
    expect(t('xx', 'nothing')).toBe(TEXTS.en.nothing);
  });
});

describe('owner panel and command definition', () => {
  test('a Customization category with an "Unlocked servers" owner setting appears', async () => {
    const S = setup(); await S.install();
    expect(S.G.CATEGORIES.custom.emoji).toBe('🎨');
    expect(S.G.CATEGORIES.custom.label.tr).toBe('Özelleştirme');
    const s = S.G.byKey[SETTING];
    expect(s).toMatchObject({ scope: 'global', type: 'text', category: 'custom', default: 'none' });
    expect(S.G.SETTINGS).toContain(s);
    await S.install(); // installing twice does not duplicate it
    expect(S.G.SETTINGS.filter((x) => x.key === SETTING)).toHaveLength(1);
  });
  test('the slash command is a valid definition for admins', async () => {
    const S = setup(); await S.install();
    const j = S.cmds.botprofile.data.toJSON();
    expect(j.name).toBe('botprofile'); expect(j.description.length).toBeLessThanOrEqual(100);
    expect(BigInt(j.default_member_permissions)).toBe(P.ManageGuild);
    expect(j.options.map((o) => o.name)).toEqual(['set', 'reset', 'view']);
    const set = j.options[0].options;
    expect(set.map((o) => [o.name, o.type])).toEqual([['name', 3], ['bio', 3], ['avatar', 11], ['banner', 11]]);
    expect(set[0].max_length).toBe(NAME_MAX); expect(set[1].max_length).toBe(BIO_MAX);
    for (const o of [...j.options, ...set]) expect(o.description.length).toBeLessThanOrEqual(100);
    expect(S.cmds.botprofile.slashOnly).toBe(true);
  });
});

describe('who may use it', () => {
  test('a server that is not unlocked gets its server ID to send to the owner, and nothing changes', async () => {
    const S = setup({ unlockedIds: '999000999' }); await S.install();
    const r = await S.run('set', { opts: { name: 'Sakura' } });
    expect(r.text).toContain('not unlocked'); expect(r.text).toContain('`555000111`');
    expect(r.replies[0].flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
    expect(S.edits).toHaveLength(0);
    S.setting = 'none'; // the default text means nobody
    expect((await S.run('set', { opts: { name: 'x' } })).text).toContain('not unlocked');
  });
  test('an unlocked server still needs a server admin', async () => {
    const S = setup(); await S.install();
    const r = await S.run('set', { opts: { name: 'Sakura' }, admin: false });
    expect(r.text).toContain('Manage Server'); expect(S.edits).toHaveLength(0);
  });
  test('the bot owner can try it anywhere, and unlocked IDs may have commas and spaces around them', async () => {
    const S = setup({ unlockedIds: '111111111, 555000111 ,222222222' }); await S.install();
    expect((await S.run('set', { opts: { name: 'A' } })).text).toContain('A');
    expect(S.edits).toHaveLength(1);
    const S2 = setup({ unlockedIds: 'none' }); await S2.install();
    await S2.run('set', { opts: { name: 'Owner test' }, uid: 'owner1', admin: false });
    expect(S2.edits).toHaveLength(1);
  });
  test('not in a server', async () => {
    const S = setup(); await S.install();
    const r = await S.run('set', { opts: { name: 'x' }, guild: null, guildId: null });
    expect(r.text).toContain('only works on servers');
  });
});

describe('/botprofile set', () => {
  test('a new name only changes the name', async () => {
    const S = setup(); await S.install();
    const r = await S.run('set', { opts: { name: '  Sakura Bot ' } });
    expect(S.edits).toHaveLength(1);
    expect(S.edits[0].nick).toBe('Sakura Bot'); expect(S.edits[0].avatar).toBeUndefined(); expect(S.edits[0].banner).toBeUndefined();
    expect(S.edits[0].reason).toContain('someone');
    expect(r.defer.flags).toBe(MessageFlags.Ephemeral);
    expect(r.shown.flags & V2).toBe(V2);
    expect(r.text).toContain('Bot profile updated'); expect(r.text).toContain('Sakura Bot');
    expect(urls(r.shown)).toContain('https://cdn.discordapp.com/avatars/me.png');
  });
  test('avatar, banner and bio are sent to Discord as data URIs and text', async () => {
    const S = setup({ fetchFn: asFetch(JPG) }); await S.install();
    const r = await S.run('set', { opts: { bio: 'Hello from this server', avatar: att(), banner: att('https://media.discordapp.net/b.png') } });
    const o = S.edits[0];
    expect(o.avatar.startsWith('data:image/jpeg;base64,')).toBe(true); expect(o.banner.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(o.bio).toBe('Hello from this server'); expect(o.nick).toBeUndefined();
    expect(r.text).toContain('Avatar'); expect(r.text).toContain('Banner'); expect(r.text).toContain('Hello from this server');
    expect(urls(r.shown)).toContain('https://cdn.discordapp.com/banners/me.png');
  });
  test('asking for nothing, a too long name or bio, or a bad picture changes nothing', async () => {
    const S = setup(); await S.install();
    expect((await S.run('set')).text).toContain('at least one');
    expect((await S.run('set', { opts: { name: 'x'.repeat(NAME_MAX + 1) } })).text).toContain(`${NAME_MAX} characters`);
    expect((await S.run('set', { opts: { bio: 'x'.repeat(BIO_MAX + 1) } })).text).toContain(`${BIO_MAX} characters`);
    expect((await S.run('set', { opts: { avatar: att('https://evil.example/a.png') } })).text).toContain('PNG, JPG, GIF or WebP');
    expect((await S.run('set', { opts: { banner: att(CDN, MAX_BYTES + 5) } })).text).toContain('too big');
    expect(S.edits).toHaveLength(0);
    const S2 = setup({ fetchFn: asFetch(Buffer.from('<html>this is no picture at all</html>')) }); await S2.install();
    expect((await S2.run('set', { opts: { avatar: att() } })).text).toContain('PNG, JPG, GIF or WebP');
    const S3 = setup({ fetchFn: asFetch(PNG, false) }); await S3.install();
    expect((await S3.run('set', { opts: { avatar: att() } })).text).toContain('could not download');
    expect(S2.edits.length + S3.edits.length).toBe(0);
  });
  test('a picture problem does not half-apply the other changes', async () => {
    const S = setup({ fetchFn: asFetch(Buffer.from('<html>this is no picture at all</html>')) }); await S.install();
    await S.run('set', { opts: { name: 'New name', avatar: att() } });
    expect(S.edits).toHaveLength(0);
  });
  test('changes are limited to one per few seconds per server', async () => {
    const S = setup(); await S.install();
    await S.run('set', { opts: { name: 'One' } });
    let r = await S.run('set', { opts: { name: 'Two' } });
    expect(r.text).toContain('Slow down'); expect(S.edits).toHaveLength(1);
    S.clock += COOLDOWN_MS + 1;
    r = await S.run('set', { opts: { name: 'Two' } });
    expect(S.edits).toHaveLength(2);
  });
  test('Discord errors are explained, and a failed change does not start the wait', async () => {
    const S = setup(); await S.install();
    S.fail = Object.assign(new Error('Missing Permissions'), { code: 50013, status: 403 });
    expect((await S.run('set', { opts: { name: 'X' } })).text).toContain('Change Nickname');
    S.fail = Object.assign(new Error('Invalid Form Body'), { code: 50035, status: 400, rawError: { message: 'Invalid image' } });
    expect((await S.run('set', { opts: { name: 'X' } })).text).toContain('Invalid image');
    S.fail = Object.assign(new Error('rate'), { status: 429, retryAfter: 4.2 });
    expect((await S.run('set', { opts: { name: 'X' } })).text).toContain('5 seconds');
    S.fail = new Error('boom');
    expect((await S.run('set', { opts: { name: 'X' } })).text).toContain('Nothing was changed');
    S.fail = null;
    expect((await S.run('set', { opts: { name: 'X' } })).text).toContain('Bot profile updated'); // no leftover cooldown
  });
  test('Turkish servers get Turkish answers', async () => {
    const S = setup({ lang: 'tr' }); await S.install();
    expect((await S.run('set', { opts: { name: 'Sakura' } })).text).toContain('Bot profili güncellendi');
    S.clock += COOLDOWN_MS + 1;
    expect((await S.run('set')).text).toContain('En az bir şey');
    const S2 = setup({ lang: 'tr', unlockedIds: '1' }); await S2.install();
    expect((await S2.run('set', { opts: { name: 'x' } })).text).toContain('açık değil');
  });
});

describe('/botprofile reset and view', () => {
  test('reset with no choice puts everything back, a choice resets just that', async () => {
    const S = setup(); await S.install();
    let r = await S.run('reset');
    expect(S.edits[0]).toMatchObject({ nick: null, bio: null, avatar: null, banner: null });
    expect(r.text).toContain('Bot profile reset'); expect(r.text).toContain('back to default');
    S.clock += COOLDOWN_MS + 1;
    await S.run('reset', { opts: { what: 'banner' } });
    expect(S.edits[1].banner).toBeNull(); expect(Object.keys(S.edits[1]).sort()).toEqual(['banner', 'reason']);
    S.clock += COOLDOWN_MS + 1;
    await S.run('reset', { opts: { what: 'name' } });
    expect(S.edits[2].nick).toBeNull(); expect(Object.keys(S.edits[2]).sort()).toEqual(['nick', 'reason']);
  });
  test('view shows the current look and the unlock state, and does not need a wait', async () => {
    const S = setup(); await S.install();
    S.guild.members.me.nickname = 'Sakura Bot'; S.guild.members.me.avatar = 'abc';
    const r = await S.run('view');
    expect(r.text).toContain('unlocked'); expect(r.text).toContain('Sakura Bot'); expect(r.text).toMatch(/Avatar:\*\* custom/); expect(r.text).toMatch(/Banner:\*\* default/);
    expect(S.edits).toHaveLength(0);
    await S.run('set', { opts: { name: 'X' } });
    expect((await S.run('view')).text).toContain('Sakura Bot'); // still works right after a change
  });
});
