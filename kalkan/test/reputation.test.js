'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/modules/reputation');
const L = require('../src/modules/links');
const automod = require('../src/modules/automod');
const { makeCtx, fakeGuild, fakeMember, fakeMessage } = require('./helpers');

const DAY = 86400e3;
const info = (u) => L.parse(u);

/* ------------------------------------------------------------ feed + yardımcılar */
test('parseFeed: düz liste, hosts, JSON dizi ve {domains}; korumalı siteler ve çöp satırlar atılır', () => {
  const txt = '# yorum\nevil-login.xyz\n0.0.0.0 bad.example.net\nhttps://www.phish.top/a?b\n*.wild.click\ngithub.com\nyoutube.com\nnot a host\n127.0.0.1\n';
  const s = R.parseFeed(txt);
  assert.deepEqual([...s].sort(), ['bad.example.net', 'evil-login.xyz', 'phish.top', 'wild.click']);
  assert.deepEqual([...R.parseFeed('["a-b.com","github.com"]')], ['a-b.com']);
  assert.deepEqual([...R.parseFeed('{"domains":["x1.org","discord.com"]}')], ['x1.org']);
  assert.equal(R.parseFeed('a1.com\nb2.com\nc3.com', 2).size, 2, 'üst sınır');
  // kök alan adı korumalı sitenin üstü ise de atılır (ör. "com" değil ama "discordapp.com" ailesi)
  assert.equal(R.parseFeed('cdn.discordapp.com\nfoo.discordapp.com').has('foo.discordapp.com'), true);
  assert.equal(R.parseFeed('cdn.discordapp.com').size, 0);
});

test('regDomain ve paylaşımlı barındırma', () => {
  assert.equal(R.regDomain('a.b.example.com'), 'example.com');
  assert.equal(R.regDomain('shop.example.co.uk'), 'example.co.uk');
  assert.equal(R.regDomain('www.example.com'), 'example.com');
  assert.ok(R.isShared('foo.github.io') && R.isShared('x.pages.dev') && !R.isShared('example.com'));
});

test('heuristics: sahte marka, alt alan hilesi, desen; gerçek siteler temiz', () => {
  const code = (h) => (R.heuristics(h)[0] || {}).code || null;
  assert.equal(code('disc0rd.xyz'), 'lookalike');
  assert.equal(code('dlscord.com'), 'lookalike');
  assert.equal(code('discord-nitro-gift.com'), 'lookalike');
  assert.equal(code('steamcommunnity.com'), 'lookalike');
  assert.equal(code('discord.com.verify-login.ru'), 'subdomain');
  assert.equal(code('paypa1.com'), 'lookalike');
  assert.equal(code('a-b-c-1234-x.top'), 'pattern');
  for (const ok of ['discord.com', 'cdn.discordapp.com', 'support.discord.com', 'steamcommunity.com', 'example.com', 'mysite.dev', 'kafkaz.online', 'google.com.tr', 'pineapple.com']) {
    assert.equal(code(ok), null, ok);
  }
});

test('lev: küçük düzenleme mesafesi', () => {
  assert.equal(R.lev('discord', 'discord'), 0);
  assert.equal(R.lev('dlscord', 'discord'), 1);
  assert.equal(R.lev('abc', 'abcdefg'), 3);
});

/* ------------------------------------------------------------ karar motoru */
const NOW = Date.UTC(2026, 11, 18);
function engine(over = {}) {
  return R.createEngine({ now: () => NOW, feedsReady: () => true, ...over });
}
const ageOf = (days) => NOW - days * DAY;

test('motor: feed isabeti -> bad; hiçbir servise gidilmez', async () => {
  let called = 0;
  const e = engine({ feedHas: (h) => (h === 'evil.xyz' ? 'feeds' : null), rdap: async () => { called++; return ageOf(900); } });
  const r = await e.assess(info('https://evil.xyz/x'));
  assert.equal(r.verdict, 'bad');
  assert.equal(r.code, 'feed');
  assert.equal(called, 0);
});

test('motor: eski + temiz alan adı -> clean; genç -> suspicious; arası -> unknown; veri yok -> unknown', async () => {
  const run = async (days) => (await engine({ rdap: async () => (days === null ? null : ageOf(days)) }).assess(info('https://some-shop.com/'))).verdict;
  assert.equal(await run(400), 'clean');
  assert.equal(await run(30), 'clean');
  assert.equal(await run(20), 'unknown');
  assert.equal(await run(3), 'suspicious');
  assert.equal(await run(null), 'unknown');
});

test('motor: besleme yüklenmediyse yaş tek başına yeterli kanıt sayılmaz', async () => {
  const e = engine({ feedsReady: () => false, rdap: async () => ageOf(900) });
  assert.equal((await e.assess(info('https://some-shop.com/'))).verdict, 'unknown');
  // ama temiz bir VirusTotal sonucu kanıt sayılır
  const e2 = engine({ feedsReady: () => false, rdap: async () => ageOf(900), vt: async () => ({ found: true, malicious: 0, suspicious: 0, analyzed: 70, created: 0 }) });
  assert.equal((await e2.assess(info('https://some-shop.com/'))).verdict, 'clean');
});

test('motor: paylaşımlı barındırmada yaş geçersiz (asla clean olmaz) ve RDAP sorulmaz', async () => {
  let called = 0;
  const e = engine({ rdap: async () => { called++; return ageOf(3000); } });
  assert.equal((await e.assess(info('https://foo.github.io/page'))).verdict, 'unknown');
  assert.equal(called, 0);
});

test('motor: paylaşımlı barındırmada VirusTotal tarihi/temiz sonucu bile izin vermez', async () => {
  const e = engine({ vt: async () => ({ found: true, malicious: 0, suspicious: 0, analyzed: 80, created: Math.floor(ageOf(3000) / 1000) }) });
  assert.equal((await e.assess(info('https://foo.github.io/page'))).verdict, 'unknown');
});

test('motor: sahte marka yaşlı olsa bile suspicious', async () => {
  const e = engine({ rdap: async () => ageOf(2000) });
  const r = await e.assess(info('https://discord-nitro-gift.com/'));
  assert.equal(r.verdict, 'suspicious');
  assert.equal(r.code, 'lookalike');
});

test('motor: VirusTotal ve Safe Browsing sonuçları', async () => {
  const mk = (vt, gsb) => engine({ rdap: async () => ageOf(900), vt: async () => vt, gsb: async () => gsb });
  assert.equal((await mk({ found: true, malicious: 5, suspicious: 0, analyzed: 70, created: 0 }, null).assess(info('https://a-site.com/'))).verdict, 'bad');
  assert.equal((await mk({ found: true, malicious: 1, suspicious: 0, analyzed: 70, created: 0 }, null).assess(info('https://b-site.com/'))).verdict, 'suspicious');
  assert.equal((await mk(null, { matched: true, type: 'SOCIAL_ENGINEERING' }).assess(info('https://c-site.com/'))).verdict, 'bad');
  assert.equal((await mk({ found: false }, { matched: false }).assess(info('https://d-site.com/'))).verdict, 'clean');
});

test('motor: VirusTotal oluşturma tarihi, RDAP yokken yaş kanıtı olur', async () => {
  const e = engine({ vt: async () => ({ found: true, malicious: 0, suspicious: 0, analyzed: 80, created: Math.floor(ageOf(500) / 1000) }) });
  assert.equal((await e.assess(info('https://old-one.com/'))).verdict, 'clean');
});

test('motor: servis hatası/zaman aşımı -> unknown (asla izin vermez), önbellek ve aynı anda tek sorgu', async () => {
  let calls = 0;
  const e = engine({ rdap: async () => { calls++; throw new Error('boom'); } });
  assert.equal((await e.assess(info('https://x-shop.com/'))).verdict, 'unknown');
  const slow = engine({ timeoutMs: 20, rdap: () => new Promise((r) => setTimeout(() => r(ageOf(900)), 200)) });
  assert.equal((await slow.assess(info('https://slow-shop.com/'))).code, 'timeout');

  let n = 0;
  const c = engine({ rdap: async () => { n++; await new Promise((r) => setTimeout(r, 10)); return ageOf(900); } });
  const [a, b] = await Promise.all([c.assess(info('https://dedupe.com/a')), c.assess(info('https://dedupe.com/b'))]);
  assert.equal(a.verdict, 'clean');
  assert.equal(b.verdict, 'clean');
  assert.equal(n, 1, 'aynı alan adı için tek sorgu');
  await c.assess(info('https://dedupe.com/c'));
  assert.equal(n, 1, 'önbellekten');
  assert.ok(calls >= 1);
});

test('hız sınırlayıcı: dakikada/günde sınır', () => {
  let t = 0;
  const take = R.makeLimiter({ perMinute: 2, perDay: 3, now: () => t });
  assert.deepEqual([take(), take(), take()], [true, true, false]);
  t = 61e3;
  assert.equal(take(), true);
  t = 122e3;
  assert.equal(take(), false, 'günlük üst sınır');
});

/* ------------------------------------------------------------ init: ctx.scamSet birleşimi */
test('init: ctx.scamSet besleme + sahibin listesinin birleşimi; atama sahibin listesini değiştirir', async () => {
  const h = makeCtx({ modules: ['reputation'], env: { repEnabled: true, repFeeds: [] } });
  try {
    assert.equal(h.ctx.scamSet, null, 'boşken null');
    h.ctx.scamSet = new Set(['owner-list.ru']);
    assert.ok(h.ctx.scamSet.has('owner-list.ru'));
    assert.equal(h.ctx.scamSet.size, 1);
    assert.ok(h.ctx.reputation && typeof h.ctx.reputation.assess === 'function');
  } finally { h.cleanup(); }
});

test('init: REPUTATION kapalıysa hiçbir şey kurulmaz', () => {
  const h = makeCtx({ modules: ['reputation'], env: { repEnabled: false } });
  try { assert.equal(h.ctx.reputation, undefined); } finally { h.cleanup(); }
});

/* ------------------------------------------------------------ automod entegrasyonu */
function setup(verdictFor, smart = true) {
  const h = makeCtx();
  const guild = fakeGuild();
  const member = guild.addMember(fakeMember(String(7e17 + Math.floor(Math.random() * 1e15)), { guild }));
  const seen = [];
  h.ctx.reputation = {
    assess: async (i) => { seen.push(i.hostBare); return verdictFor(i.hostBare); },
    describe: (r) => `desc:${r.code}`,
  };
  const cfg = h.ctx.gcfg(guild.id);
  cfg.automod.links.smart = smart;
  const say = async (content, opts = {}) => (await automod.evaluate(h.ctx, fakeMessage({ guild, member: opts.member || member, content }), opts.member || member)).findings;
  return { ...h, guild, member, seen, say, cfg };
}

test('automod: clean bilinmeyen link geçer, unknown eskisi gibi engellenir', async () => {
  const s = setup((host) => (host === 'good-shop.com' ? { verdict: 'clean', code: 'age' } : { verdict: 'unknown', code: 'nodata' }));
  try {
    assert.deepEqual((await s.say('bak https://good-shop.com/urun')).map((f) => f.rule), []);
    const f = await s.say('bak https://other-shop.com/urun');
    assert.deepEqual(f.map((f2) => f2.rule), ['link']);
    assert.ok(f[0].soft);
  } finally { s.cleanup(); }
});

test('automod: bad -> yüksek önem scam bulgusu (timeout:1h); suspicious -> yumuşak link bulgusu ve nedeni', async () => {
  const s = setup((host) => (host === 'bad-site.com' ? { verdict: 'bad', code: 'vt', n: 9 } : { verdict: 'suspicious', code: 'young', days: 2 }));
  try {
    const bad = await s.say('https://bad-site.com/x');
    assert.equal(bad[0].rule, 'scam');
    assert.equal(bad[0].severity, 'high');
    assert.equal(bad[0].minStep, 'timeout:1h');
    assert.match(bad[0].detail, /desc:vt/);
    const sus = await s.say('https://fresh-site.com/x');
    assert.equal(sus[0].rule, 'link');
    assert.ok(sus[0].soft);
    assert.match(sus[0].detail, /desc:young/);
  } finally { s.cleanup(); }
});

test('automod: smart kapalıysa araştırma yapılmaz (katı mod); izinli alan adları da araştırılmaz', async () => {
  const s = setup(() => ({ verdict: 'clean', code: 'age' }), false);
  try {
    assert.deepEqual((await s.say('https://good-shop.com/')).map((f) => f.rule), ['link']);
    assert.equal(s.seen.length, 0);
    s.cfg.automod.links.smart = true;
    assert.deepEqual(await s.say('https://github.com/a/b'), []);
    assert.deepEqual(s.seen, []);
  } finally { s.cleanup(); }
});

test('automod: mesaj başına en fazla 3 araştırma; fazlası eskisi gibi engellenir', async () => {
  const s = setup(() => ({ verdict: 'clean', code: 'age' }));
  try {
    const f = await s.say('https://a1-shop.com https://b2-shop.com https://c3-shop.com https://d4-shop.com');
    assert.equal(s.seen.length, 3);
    assert.equal(f.length, 1, 'dördüncü link engellenir');
  } finally { s.cleanup(); }
});

test('automod: clean link yeni üye kuralına tabidir; smart verdict feed sahte alan adını atlatamaz', async () => {
  const s = setup(() => ({ verdict: 'clean', code: 'age' }));
  try {
    s.cfg.automod.links.newMemberHours = 24;
    const young = s.guild.addMember(fakeMember(String(7e17 + Math.floor(Math.random() * 1e15)), { guild: s.guild, joinedDaysAgo: 0 }));
    const f = await s.say('https://good-shop.com/', { member: young });
    assert.deepEqual(f.map((x) => x.rule), ['link']);
    assert.match(f[0].detail, /good-shop|\./);
    // feed'deki alan adı: classify zaten scam der, araştırmaya gerek kalmaz
    s.ctx.scamSet = new Set(['evil-feed.xyz']);
    s.seen.length = 0;
    const b = await s.say('https://evil-feed.xyz/a');
    assert.equal(b[0].rule, 'scam');
    assert.equal(s.seen.length, 0);
  } finally { s.cleanup(); }
});

/* ------------------------------------------------------------ dosya itibarı */
test('scanAttachments: bilinen zararlı hash engellenir; temiz / bilinmeyen / kapalı durumda bulgu yok', async () => {
  const { sha256 } = require('../src/crypto');
  const bytes = Buffer.from('zararli-icerik');
  const h = makeCtx({ modules: ['blocklist', 'reputation'], env: { repEnabled: true, repFeeds: [], vtKey: '' } });
  try {
    const cfg = h.ctx.gcfg('g1');
    const att = [{ name: 'oyun.zip', url: 'https://cdn.discordapp.com/attachments/1/2/oyun.zip', size: bytes.length }];
    const dl = async () => bytes;
    assert.deepEqual(await R.scanAttachments(h.ctx, att, cfg, { download: dl }), [], 'bilinen hash yokken indirme/tarama yok');
    h.ctx.blocklist.addHash(sha256(bytes), { reason: 'test' });
    const out = await R.scanAttachments(h.ctx, att, cfg, { download: dl });
    assert.equal(out.length, 1);
    assert.equal(out[0].severity, 'high');
    assert.equal(out[0].file.ext, 'zip');
    assert.deepEqual(await R.scanAttachments(h.ctx, att, cfg, { download: async () => Buffer.from('temiz') }), []);
    assert.deepEqual(await R.scanAttachments(h.ctx, [{ name: 'a.png', url: att[0].url, size: 5 }], cfg, { download: dl }), [], 'resimler taranmaz');
    assert.deepEqual(await R.scanAttachments(h.ctx, att, cfg, { download: dl, skip: true }), []);
    cfg.files.hashBlocked = false;
    assert.deepEqual(await R.scanAttachments(h.ctx, att, cfg, { download: dl }), []);
  } finally { h.cleanup(); }
});

test('scanAttachments: VirusTotal sonucu (anahtar varken)', async () => {
  const h = makeCtx({ modules: ['blocklist', 'reputation'], env: { repEnabled: true, repFeeds: [], vtKey: 'k' } });
  const realFetch = global.fetch;
  try {
    const cfg = h.ctx.gcfg('g1');
    const att = [{ name: 'a.pdf', url: 'https://cdn.discordapp.com/x/a.pdf', size: 10 }];
    global.fetch = async () => ({ status: 200, ok: true, json: async () => ({ data: { attributes: { last_analysis_stats: { malicious: 7, suspicious: 0, harmless: 0, undetected: 60 } } } }) });
    const bad = await R.scanAttachments(h.ctx, att, cfg, { download: async () => Buffer.from('x1') });
    assert.equal(bad[0].severity, 'high');
    global.fetch = async () => ({ status: 200, ok: true, json: async () => ({ data: { attributes: { last_analysis_stats: { malicious: 1, suspicious: 0, harmless: 0, undetected: 60 } } } }) });
    const sus = await R.scanAttachments(h.ctx, att, cfg, { download: async () => Buffer.from('x2') });
    assert.equal(sus[0].soft, true);
    global.fetch = async () => ({ status: 404, ok: false });
    assert.deepEqual(await R.scanAttachments(h.ctx, att, cfg, { download: async () => Buffer.from('x3') }), []);
  } finally { global.fetch = realFetch; h.cleanup(); }
});

/* ------------------------------------------------------------ besleme indirme */
test('syncFeeds: kaynaklar birleşir, hatalı kaynak atlanır, hepsi başarısızsa eski liste korunur', async () => {
  const net = require('../src/net');
  const real = net.download;
  const h = makeCtx({ modules: ['reputation'], env: { repEnabled: true, repFeeds: ['https://a.example/list.txt', 'https://b.example/list.json', 'https://c.example/x'] } });
  try {
    net.download = async (url) => {
      if (url.includes('a.example')) return Buffer.from('evil-one.xyz\ngithub.com\n');
      if (url.includes('b.example')) return Buffer.from('{"domains":["evil-two.top"]}');
      throw new Error('HTTP 500');
    };
    assert.equal(await h.ctx.reputation.syncFeeds(), 2);
    assert.ok(h.ctx.scamSet.has('evil-one.xyz') && h.ctx.scamSet.has('evil-two.top'));
    assert.ok(!h.ctx.scamSet.has('github.com'));
    net.download = async () => { throw new Error('offline'); };
    assert.equal(await h.ctx.reputation.syncFeeds(), null);
    assert.ok(h.ctx.scamSet.has('evil-one.xyz'), 'eski liste korunur');
    // bir feed bir sonraki turda boş dönerse de eskisi silinmez (o kaynak atlanır, diğeri yeni listeyi kurar)
    h.ctx.scamSet = new Set(['own.ru']);
    assert.ok(h.ctx.scamSet.has('own.ru') && h.ctx.scamSet.has('evil-one.xyz'), 'sahibin listesi besleme ile birlikte yaşar');
    assert.equal(h.ctx.reputation.stats().feedHosts, 2);
  } finally { net.download = real; h.cleanup(); }
});

test('Varsayılan besleme adresleri HTTPS ve bilinen kaynaklardır', () => {
  assert.equal(R.DEFAULT_FEEDS.length, 3);
  for (const u of R.DEFAULT_FEEDS) assert.match(u, /^https:\/\/raw\.githubusercontent\.com\//);
});
