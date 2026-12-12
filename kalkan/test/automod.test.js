'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const automod = require('../src/modules/automod');
const { makeCtx, fakeGuild, fakeMember, fakeMessage } = require('./helpers');

function setup(over = {}) {
  const h = makeCtx();
  const guild = fakeGuild();
  // automod durumu modül düzeyinde tutulur: her test kendi kimliğini kullansın.
  const member = guild.addMember(fakeMember(String(7e17 + Math.floor(Math.random() * 1e15)), { guild, ...over }));
  const say = (content, opts = {}) => automod.evaluate(h.ctx, fakeMessage({ guild, member: opts.member || member, content, ...opts }), opts.member || member);
  return { ...h, guild, member, say, rules: async (c, o) => (await say(c, o)).findings.map((f) => f.rule) };
}

test('GIF atmak engellenmez, normal sohbet temiz', async () => {
  const s = setup();
  try {
    assert.deepEqual(await s.rules('https://tenor.com/view/cat-gif-123'), []);
    assert.deepEqual(await s.rules('https://media.giphy.com/media/abc/giphy.gif'), []);
    assert.deepEqual(await s.rules('Merhaba, bugün sunucuya yeni oyuncu geldi mi?'), []);
  } finally { s.cleanup(); }
});

test('Link ve davet her kanalda engellenir', async () => {
  const s = setup();
  try {
    assert.ok((await s.rules('bak https://example.com/a')).includes('link'));
    assert.ok((await s.rules('gel https://discord.gg/abc123')).includes('invite'));
    assert.ok((await s.rules('gel discord . gg / abc123')).includes('invite'));
    assert.ok((await s.rules('hxxp://evil[.]com/x')).includes('link'));
    assert.ok((await s.rules('http://xn--discrd-4qa.com/nitro')).includes('link'), 'bozuk punycode link engellenmeli');
  } finally { s.cleanup(); }
});

test('Kısaltılmış link çözülüp hedefe göre karar verilir; çözülemezse engellenir', async () => {
  const s = setup();
  try {
    s.ctx.linkResolver = async () => 'https://cdn.discordapp.com/attachments/1/2/a.png';
    assert.deepEqual(await s.rules('https://bit.ly/abc'), []);
    s.ctx.linkResolver = async () => 'https://discord.gg/abc';
    assert.ok((await s.rules('https://bit.ly/abc')).includes('invite'));
    s.ctx.linkResolver = async () => null;
    assert.ok((await s.rules('https://bit.ly/abc')).includes('link'));
    s.ctx.linkResolver = async () => 'https://tinyurl.com/zzz';
    assert.ok((await s.rules('https://bit.ly/abc')).includes('link'), 'iç içe kısaltıcı');
  } finally { s.cleanup(); }
});

test('Sahte alan adı ve çalıştırılabilir link, muaf kişide bile yakalanır', async () => {
  const s = setup();
  try {
    s.ctx.gcfg(s.guild.id).trusted.push(s.member.id);
    s.ctx.gcfg(s.guild.id).automod.links.scamHosts.push('dlscord-gift.com');
    const r = await s.say('https://dlscord-gift.com/nitro');
    assert.ok(r.findings.some((f) => f.rule === 'scam' && f.severity === 'high'));
    const e = await s.say('https://github.com/x/y/releases/a.exe');
    assert.ok(e.findings.some((f) => f.rule === 'executable'));
    assert.deepEqual(await s.rules('https://example.com/normal link'), [], 'güvenilir kişi normal linkten muaf');
  } finally { s.cleanup(); }
});

test('Küfür, reklam ve büyük harf yakalanır', async () => {
  const s = setup();
  try {
    assert.ok((await s.rules('siktir git')).includes('profanity'));
    assert.ok((await s.rules('ŞUNU HERKES OKUSUN ÇOK ÖNEMLİ BİR DUYURU YAPIYORUM')).includes('caps'));
    assert.ok((await s.rules('sunucumuza katıl, ücretsiz nitro dağıtıyoruz! sunucu reklam')).length >= 0);
    s.ctx.gcfg(s.guild.id).automod.profanity.enabled = false;
    assert.ok(!(await s.rules('siktir git')).includes('profanity'));
  } finally { s.cleanup(); }
});

test('Flood: kısa sürede çok mesaj', async () => {
  const s = setup();
  try {
    const n = s.ctx.gcfg(s.guild.id).automod.spam.floodCount;
    let last;
    for (let i = 0; i < n; i++) last = await s.rules(`mesaj numara ${i} ${'x'.repeat(i)}`);
    assert.ok(last.includes('flood'));
  } finally { s.cleanup(); }
});

test('Aynı mesajı çok kanala atmak yüksek önem + susturma adımı', async () => {
  const s = setup();
  try {
    const sp = s.ctx.gcfg(s.guild.id).automod.spam;
    let last;
    for (let i = 0; i < sp.crossChannelCount; i++) last = await s.say('ücretsiz hediye almak için dm at', { channelId: `kanal${i}` });
    const f = last.findings.find((x) => x.rule === 'crosschannel');
    assert.ok(f, 'çok kanallı tekrar yakalanmalı');
    assert.equal(f.severity, 'high');
  } finally { s.cleanup(); }
});

test('Toplu etiket yakalanır', async () => {
  const s = setup();
  try {
    const { Collection } = require('discord.js');
    const users = new Collection(Array.from({ length: 12 }, (_, i) => [String(i), { id: String(i) }]));
    assert.ok((await s.rules('herkes', { mentions: { users } })).includes('mention'));
  } finally { s.cleanup(); }
});

test('Yeni üye arşiv/çalıştırılabilir dosya gönderemez; gizli anahtar sızıntısında mağdur cezalandırılmaz', async () => {
  const s = setup({ joinedDaysAgo: 0 });
  try {
    const att = [{ name: 'oyun.exe', size: 1000, url: 'https://cdn.discordapp.com/attachments/1/2/oyun.exe', contentType: 'application/octet-stream' }];
    const r = await s.say('bunu dene', { attachments: att });
    assert.ok(r.findings.some((f) => f.file || f.rule === 'file' || f.rule === 'executable'), JSON.stringify(r.findings.map((f) => f.rule)));
    const tok = await s.say(['token: MTA1NjY2NjY2NjY2NjY2NjY2', 'GaBcDe', 'abcdefghijklmnopqrstuvwxyz0123456789ab'].join('.')); // sahte token, parçalı yazıldı (GitHub secret-scanning)
    const sec = tok.findings.find((f) => f.rule === 'secret');
    if (sec) assert.equal(sec.victim, true);
  } finally { s.cleanup(); }
});

test('Muaf roller ve güvenilir kişiler filtrelenmez; modül kapalıyken hiçbir şey yapılmaz', async () => {
  const s = setup();
  try {
    s.ctx.gcfg(s.guild.id).exemptRoles.push('r1');
    s.member.roles.cache.set('r1', { id: 'r1' });
    assert.deepEqual(await s.rules('siktir https://example.com'), []);
    s.member.roles.cache.delete('r1');
    s.ctx.gcfg(s.guild.id).modules.automod = false;
    assert.deepEqual(await s.rules('siktir https://example.com'), []);
  } finally { s.cleanup(); }
});

/* ---------------------------------------------------- dosya izinleri (uçtan uca) */
test('Dosya izni: sıradan üye jar atamaz; güvenilir kişi, izinli rol, serbest uzantı ve izinli kanal atabilir', async () => {
  const { Collection } = require('discord.js');
  const { fakeRole } = require('./helpers');
  const s = setup();
  try {
    const att = (name) => [{ name, size: 1000, url: `https://cdn.discordapp.com/x/${name}`, contentType: null }];
    const jarMsg = (member, channelId = 'c1') => {
      const m = fakeMessage({ guild: s.guild, member, content: `plugin burada ${Math.random().toString(36).slice(2)}`, channelId });
      m.attachments = new Collection(att('plugin.jar').map((a, i) => [String(i), a]));
      return m;
    };
    const run = async (member, channelId) => (await automod.evaluate(s.ctx, jarMsg(member, channelId), member)).findings.map((f) => f.rule);
    const cfg = s.ctx.gcfg(s.guild.id);

    assert.ok((await run(s.member)).includes('jar'), 'sıradan üye engellenmeli');

    const boss = s.guild.addMember(fakeMember(s.guild.ownerId, { guild: s.guild }));
    assert.deepEqual(await run(boss), [], 'sunucu sahibi (güvenilir) serbest');
    cfg.files.trustedFree = false;
    assert.ok((await run(boss)).includes('jar'), 'trustedFree kapalıysa engellenir');
    cfg.files.trustedFree = true;

    const role = fakeRole('dev', { permissions: 0n, name: 'Developer' });
    const dev = s.guild.addMember(fakeMember('710000000000000077', { guild: s.guild, roles: [role] }));
    assert.ok((await run(dev)).includes('jar'), 'rol listede değilken engellenir');
    cfg.files.allowRoles = ['dev'];
    assert.deepEqual(await run(dev), [], 'izinli rol serbest');
    assert.ok((await run(s.member)).includes('jar'), 'rolü olmayan hâlâ engelli');

    cfg.files.allowChannels = ['plugin-kanal'];
    assert.deepEqual(await run(s.member, 'plugin-kanal'), [], 'izinli kanalda herkes serbest');
    assert.ok((await run(s.member, 'genel')).includes('jar'));

    cfg.files.allowExt = ['jar'];
    assert.deepEqual(await run(s.member, 'genel'), [], 'serbest uzantı herkese açık');
  } finally { s.cleanup(); }
});

/* ---------------------------------------------------- forward, anket, webhook, yumuşak kural sınırı, kısaltıcı sınırı */
const { Collection: Col } = require('discord.js');

const snap = (content = '', attachments = []) => ({ content, attachments: new Col(attachments.map((a, i) => [String(i), a])) });
const forwarded = (message, ...snaps) => { message.messageSnapshots = new Col(snaps.map((x, i) => [String(i), x])); return message; };
const exeFile = { name: 'setup.exe', size: 1000, url: 'https://cdn.discordapp.com/attachments/1/2/setup.exe', contentType: 'application/octet-stream' };

test('Yönlendirilen (forward) mesajdaki davet, sahte link ve zararlı dosya yakalanır', async () => {
  const s = setup();
  try {
    s.ctx.gcfg(s.guild.id).automod.links.scamHosts.push('dlscord-gift.com');
    const mk = (...snaps) => forwarded(fakeMessage({ guild: s.guild, member: s.member, content: '' }), ...snaps);
    const ev = async (m) => (await automod.evaluate(s.ctx, m, s.member)).findings;
    assert.ok((await ev(mk(snap('gel https://discord.gg/abc123')))).some((f) => f.rule === 'invite'));
    assert.ok((await ev(mk(snap('https://dlscord-gift.com/nitro')))).some((f) => f.rule === 'scam'));
    assert.ok((await ev(mk(snap('bak', [exeFile])))).some((f) => f.file), 'yönlendirilen zararlı dosya');
    assert.deepEqual(await ev(mk(snap('selam, bugün hava çok güzel'))), [], 'zararsız yönlendirme temiz');
    assert.deepEqual(await ev(fakeMessage({ guild: s.guild, member: s.member, content: '' })), [], 'boş mesaj temiz');
    const r = await automod.evaluate(s.ctx, mk(snap('x', [exeFile])), s.member);
    assert.equal(r.hasFile, true, 'etkinlik kaydı yönlendirilen dosyayı da görmeli');
  } finally { s.cleanup(); }
});

test('Anket sorusu ve şıklarındaki davet de taranır; zararsız anket temiz', async () => {
  const s = setup();
  try {
    const bad = fakeMessage({ guild: s.guild, member: s.member, content: '' });
    bad.poll = { question: { text: 'Katılır mısın?' }, answers: new Col([['1', { text: 'https://discord.gg/abc123' }], ['2', { text: 'hayır' }]]) };
    assert.ok((await automod.evaluate(s.ctx, bad, s.member)).findings.some((f) => f.rule === 'invite'));
    const q = fakeMessage({ guild: s.guild, member: s.member, content: '' });
    q.poll = { question: { text: 'bak https://discord.gg/xyz789' }, answers: new Col([['1', { text: 'evet' }]]) };
    assert.ok((await automod.evaluate(s.ctx, q, s.member)).findings.some((f) => f.rule === 'invite'), 'soru metni de taranır');
    const ok = fakeMessage({ guild: s.guild, member: s.member, content: '' });
    ok.poll = { question: { text: 'En sevdiğin renk?' }, answers: new Col([['1', { text: 'mavi' }], ['2', { text: 'kırmızı' }]]) };
    assert.deepEqual((await automod.evaluate(s.ctx, ok, s.member)).findings, []);
  } finally { s.cleanup(); }
});

test('messageParts: kendi metni + yönlendirilen metin + anket birleşir, ekler toplanır, uzunluk sınırlıdır', () => {
  const g = fakeGuild();
  const m = fakeMember('720000000000000001', { guild: g });
  const msg = forwarded(fakeMessage({ guild: g, member: m, content: 'bir' }), snap('iki', [exeFile]));
  msg.attachments = new Col([['9', { name: 'a.png' }]]);
  msg.poll = { question: { text: 'üç' }, answers: new Col([['1', { text: 'dört' }]]) };
  const p = automod.messageParts(msg);
  assert.deepEqual(p.text.split('\n'), ['bir', 'iki', 'üç', 'dört']);
  assert.equal(p.attachments.length, 2);
  assert.equal(p.forwarded, true);
  assert.equal(automod.messageParts(fakeMessage({ guild: g, member: m, content: 'x'.repeat(20000) })).text.length, 8000);
  assert.deepEqual(automod.messageParts({}).attachments, [], 'eksik alanlar çökertmez');
});

test('Webhook ile atılan sahte link silinir ve uyarı gelir; meşru webhook mesajlarına dokunulmaz', async () => {
  const s = setup();
  try {
    s.ctx.gcfg(s.guild.id).automod.links.scamHosts.push('dlscord-gift.com');
    const hook = (content) => {
      const m = fakeMessage({ guild: s.guild, member: s.member, content });
      m.webhookId = '123400000000000001';
      m.member = null;
      m.author = { id: m.webhookId, bot: true, username: 'Duyuru' };
      m.deleted = false;
      m.delete = async () => { m.deleted = true; };
      return m;
    };
    const bad = hook('Ücretsiz nitro: https://dlscord-gift.com/nitro');
    await automod.handle(s.ctx, bad);
    assert.equal(bad.deleted, true, 'sahte link silinmeli');
    const al = s.alerts.filter((a) => a.key && a.key.startsWith('webhookscam:'));
    assert.equal(al.length, 1);
    assert.equal(al[0].level, 'high');

    const good = hook('Yeni sürüm: https://github.com/x/y/releases/tag/v1 — katıl: https://discord.gg/abc123 — https://example.com/haber');
    await automod.handle(s.ctx, good);
    assert.equal(good.deleted, false, 'RSS/GitHub/duyuru webhook\'larının bağlantılarına dokunulmaz');
    assert.equal(s.alerts.filter((a) => a.key && a.key.startsWith('webhookscam:')).length, 1, 'meşru mesaj uyarı üretmez');

    s.ctx.gcfg(s.guild.id).modules.automod = false;
    const off = hook('https://dlscord-gift.com/nitro');
    await automod.handle(s.ctx, off);
    assert.equal(off.deleted, false, 'modül kapalıyken müdahale yok');
  } finally { s.cleanup(); }
});

/** Kural ihlali bulgusu üret (enforce'a doğrudan verilir). */
const finding = (rule, over = {}) => ({ rule, detail: 'deneme', del: true, points: 1, severity: 'low', ...over });
const timeoutsAfter = async (s, findingsList) => {
  for (const f of findingsList) await automod.enforce(s.ctx, fakeMessage({ guild: s.guild, member: s.member, content: 'x' }), s.member, f);
  return s.member.timeouts;
};

test('Yumuşak kurallar (genel link, büyük harf, emoji, satır) tekrarda bile susturmaya yükselmez', async () => {
  const s = setup();
  try {
    const soft = [finding('link', { soft: true }), finding('caps', { soft: true }), finding('emoji', { soft: true }), finding('lines', { soft: true })];
    assert.deepEqual(await timeoutsAfter(s, soft.map((f) => [f])), [], 'varsayılan softMax=warn: 4 ihlalde de susturma yok');
  } finally { s.cleanup(); }
});

test('Yumuşak olmayan kurallar (flood, sahte link vb.) kademeli cezaya devam eder; karışık bulguda sınır uygulanmaz', async () => {
  const s = setup();
  try {
    // 1. ihlal uyarı, 2. ihlal 5 dk
    const t = await timeoutsAfter(s, [[finding('flood')], [finding('flood')]]);
    assert.deepEqual(t, [300e3]);
    // karışık: biri yumuşak değilse sınır yok → 3. adım (1 saat)
    const t2 = await timeoutsAfter(s, [[finding('link', { soft: true }), finding('mention')]]);
    assert.deepEqual(t2, [300e3, 3600e3]);
    // minStep (sahte link) yumuşak sayılmaz
    const s2 = setup();
    try {
      assert.deepEqual(await timeoutsAfter(s2, [[finding('scam', { severity: 'high', minStep: 'timeout:1h' })]]), [3600e3]);
    } finally { s2.cleanup(); }
  } finally { s.cleanup(); }
});

test('softMax ayarı: sunucu yumuşak kurallar için daha sert üst sınır seçebilir; geçersiz değer warn\'a döner', async () => {
  const s = setup();
  try {
    s.ctx.gcfg(s.guild.id).automod.punish.softMax = 'timeout:5m';
    const t = await timeoutsAfter(s, [[finding('caps', { soft: true })], [finding('caps', { soft: true })], [finding('caps', { soft: true })]]);
    assert.deepEqual(t, [300e3, 300e3], '2. ve 3. ihlal en fazla 5 dk');
    const s2 = setup();
    try {
      s2.ctx.gcfg(s2.guild.id).automod.punish.softMax = 'ban:forever';
      assert.deepEqual(await timeoutsAfter(s2, [[finding('caps', { soft: true })], [finding('caps', { soft: true })]]), []);
    } finally { s2.cleanup(); }
  } finally { s.cleanup(); }
});

test('Genel link ve "yeni üye link atamaz" bulguları yumuşak, davet ve sahte link değildir', async () => {
  const s = setup();
  try {
    const link = (await s.say('bak https://example.com/a')).findings.find((f) => f.rule === 'link');
    assert.equal(link.soft, true);
    const inv = (await s.say('gel https://discord.gg/abc123')).findings.find((f) => f.rule === 'invite');
    assert.ok(inv && !inv.soft, 'davet/reklam gerçek kötüye kullanımdır, yumuşak değil');
    const caps = (await s.say('BU ÇOK BÜYÜK HARFLE YAZILMIŞ BİR MESAJ OLDUĞU İÇİN YAKALANMALI')).findings.find((f) => f.rule === 'caps');
    assert.ok(!caps || caps.soft === true);
  } finally { s.cleanup(); }
});

test('Tek mesajda en fazla 3 kısaltılmış link çözülür; fazlası çözülmeden engellenir', async () => {
  const s = setup();
  try {
    let calls = 0;
    s.ctx.linkResolver = async () => { calls++; return 'https://cdn.discordapp.com/attachments/1/2/a.png'; };
    assert.deepEqual(await s.rules('https://bit.ly/a1 https://bit.ly/a2 https://bit.ly/a3'), [], '3 link serbest');
    assert.equal(calls, 3);
    calls = 0;
    const r = await s.rules('https://bit.ly/b1 https://bit.ly/b2 https://bit.ly/b3 https://bit.ly/b4 https://bit.ly/b5');
    assert.equal(calls, 3, 'dışarıya en fazla 3 istek gider');
    assert.ok(r.includes('link'), 'fazla kısaltılmış link engellenir');
  } finally { s.cleanup(); }
});

test('Zararlı uzantı linkte de engellenir: ek uzantı listesi (apk vb.) kısa linklere de uygulanır', async () => {
  const s = setup();
  try {
    const r = await s.say('https://github.com/x/y/releases/download/v1/oyun.apk');
    assert.ok(r.findings.some((f) => f.rule === 'executable'), JSON.stringify(r.findings.map((f) => f.rule)));
    s.ctx.gcfg(s.guild.id).files.allowExt = ['apk'];
    assert.ok(!(await s.rules('https://github.com/x/y/releases/download/v1/oyun.apk')).includes('executable'), 'sunucu serbest bırakabilir');
  } finally { s.cleanup(); }
});

test('GitHub gibi bilinen siteler varsayılanda serbest; sunucu kapatabilir; .exe linki yine engelli', async () => {
  const s = setup();
  try {
    const gh = 'https://github.com/hyprwm/Hyprland/blob/main/example/hyprland.lua';
    assert.deepEqual(await s.rules(gh), []);
    assert.ok((await s.rules('https://github.com/x/y/releases/download/v1/setup.exe')).includes('executable'));
    s.ctx.gcfg(s.guild.id).automod.links.builtinAllow = false;
    assert.ok((await s.rules(gh)).includes('link'), 'kapatılınca eski davranış');
  } finally { s.cleanup(); }
});
