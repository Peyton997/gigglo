'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const AdmZip = require('adm-zip');
const { scanJar, verdict } = require('../src/modules/modcheck');
const { sniff, mismatchOf } = require('../src/modules/watchlist');
const files = require('../src/modules/files');

function jar(entries) {
  const z = new AdmZip();
  for (const [name, data] of Object.entries(entries)) z.addFile(name, Buffer.from(data));
  return z.toBuffer();
}

test('scanJar: temiz bir Fabric modu düşük puan alır', () => {
  const r = scanJar(jar({ 'fabric.mod.json': '{"id":"temiz"}', 'com/x/Main.class': '\xca\xfe\xba\xbe benign' }));
  assert.equal(r.isZip, true);
  assert.deepEqual(r.loaders, ['fabric.mod.json']);
  assert.equal(r.score, 0);
  assert.equal(verdict(r.score).label, 'Low indicators');
});

test('scanJar: webhook + PowerShell + gömülü exe yüksek risk verir', () => {
  const r = scanJar(jar({
    'plugin.yml': 'name: x',
    'a/Stealer.class': 'https://discord.com/api/webhooks/123/abc powershell java/lang/ProcessBuilder',
    'res/payload.exe': 'MZ....',
  }));
  assert.ok(r.indicators.some((x) => /webhook/i.test(x)), 'webhook yakalanmalı');
  assert.ok(r.embedded.length === 1);
  assert.ok(r.score >= 6);
  assert.equal(verdict(r.score).label, 'HIGH RISK');
});

test('scanJar: tanım dosyası olmayan arşiv şüpheli sayılır, ZIP olmayan veri çökertmez', () => {
  assert.ok(scanJar(jar({ 'rastgele.txt': 'merhaba' })).score >= 1);
  const r = scanJar(Buffer.from('bu bir zip değil'));
  assert.equal(r.isZip, false);
  assert.doesNotThrow(() => scanJar(Buffer.alloc(0)));
});

test('scanJar: zip bombası benzeri aşırı sıkıştırma atlanır', () => {
  const r = scanJar(jar({ 'plugin.yml': 'x', 'bomb.txt': 'A'.repeat(4 * 1024 * 1024) }));
  assert.ok(r.notes.some((n) => /highly compressed/.test(n)));
});

test('sniff: gerçek dosya türünü bayttan anlar', () => {
  assert.equal(sniff(Buffer.from([0x4d, 0x5a, 0, 0])), 'exe');
  assert.equal(sniff(Buffer.from([0x7f, 0x45, 0x4c, 0x46])), 'elf');
  assert.equal(sniff(Buffer.from([0xca, 0xfe, 0xba, 0xbe])), 'class');
  assert.equal(sniff(Buffer.from([0x50, 0x4b, 0x03, 0x04])), 'zip');
  assert.equal(sniff(Buffer.from('#!/bin/sh')), 'script');
  assert.equal(sniff(Buffer.from('PNG...')), null);
  assert.equal(sniff(null), null);
});

test('mismatchOf: resim/metin gibi görünen çalıştırılabilir yakalanır', () => {
  assert.match(mismatchOf('png', 'exe'), /actual content is: exe/);
  assert.match(mismatchOf('txt', 'class'), /actual content is/);
  assert.equal(mismatchOf('jar', 'zip'), null);
  assert.equal(mismatchOf('png', null), null);
});

test('files.extOf: çift uzantıda son uzantıyı verir', () => {
  assert.equal(files.extOf('oyun.png.exe'), 'exe');
  assert.equal(files.extOf('A.JAR'), 'jar');
  assert.equal(files.extOf('uzantisiz'), '');
});

/* ---------------------------------------------------- dosya izinleri (geliştirici sunucusu) */
const { Collection } = require('discord.js');
const { DEFAULTS } = require('../src/defaults');
const mkMsg = (names, channelId = 'c1') => ({
  channelId,
  attachments: new Collection(names.map((n, i) => [String(i), { name: n, size: 1000, url: `https://cdn.discordapp.com/x/${n}`, contentType: null }])),
});
const mkCfg = (over = {}) => ({ files: { ...JSON.parse(JSON.stringify(DEFAULTS.files)), ...over } });

test('dosya izni: varsayılanda jar/sh/ps1 engellenir, düz dosyalar geçer', () => {
  const cfg = mkCfg();
  assert.equal(files.inspect(mkMsg(['plugin.jar', 'kur.sh', 'a.ps1']), cfg).length, 3);
  assert.equal(files.inspect(mkMsg(['kod.js', 'resim.png', 'config.yml', 'notlar.txt']), cfg).length, 0);
});

test('dosya izni: güvenilir/izinli rol (allowAll) her türü atabilir, sağdan-sola hilesi yine engellenir', () => {
  const cfg = mkCfg();
  assert.equal(files.inspect(mkMsg(['plugin.jar', 'kur.sh', 'setup.exe']), cfg, { allowAll: true }).length, 0);
  assert.equal(files.inspect(mkMsg(['foto‮gpj.exe']), cfg, { allowAll: true }).length, 1, 'RTL hilesi serbest bırakılmamalı');
});

test('dosya izni: serbest uzantı yalnızca o uzantıyı açar', () => {
  const cfg = mkCfg({ allowExt: ['jar'] });
  assert.equal(files.inspect(mkMsg(['plugin.jar']), cfg).length, 0);
  assert.equal(files.inspect(mkMsg(['virus.exe']), cfg).length, 1);
  assert.equal(files.inspect(mkMsg(['plugin.jar.png']), cfg).length, 1, 'çift uzantı hilesi yine yakalanır');
});

test('dosya izni: izinli kanalda engelli türler serbest, başka kanalda engelli', () => {
  const cfg = mkCfg({ allowChannels: ['dev1'] });
  assert.equal(files.inspect(mkMsg(['plugin.jar'], 'dev1'), cfg).length, 0);
  assert.equal(files.inspect(mkMsg(['plugin.jar'], 'genel'), cfg).length, 1);
});

test('dosya izni: izinli gönderenin yeni üye arşiv kuralı da uygulanmaz', () => {
  const cfg = mkCfg();
  assert.equal(files.inspect(mkMsg(['kaynak.zip']), cfg, { memberAgeHours: 1 }).length, 1);
  assert.equal(files.inspect(mkMsg(['kaynak.zip']), cfg, { memberAgeHours: 1, allowAll: true }).length, 0);
});

/* ---------------------------------------------------- dosya adı hileleri ve ek engelli uzantılar */
test('dosya adı: sondaki nokta/boşluk ve görünmez karakterler uzantıyı gizleyemez', () => {
  assert.equal(files.extOf('setup.exe.'), 'exe');
  assert.equal(files.extOf('setup.exe . '), 'exe');
  assert.equal(files.extOf('a.ex​e'), 'exe');
  assert.equal(files.extOf('a.e­xe'), 'exe');
  assert.equal(files.extOf('x.APK '), 'apk');
  assert.equal(files.extOf('noext'), '');
  assert.equal(files.cleanName('a​.⁠exe.'), 'a.exe');
  const cfg = mkCfg();
  assert.equal(files.inspect(mkMsg(['setup.exe.']), cfg).length, 1);
  assert.equal(files.inspect(mkMsg(['setup.ex​e']), cfg).length, 1);
  assert.equal(files.inspect(mkMsg(['fatura.exe.pdf.']), cfg).length, 1, 'çift uzantı hilesi sondaki noktayla da yakalanır');
  assert.equal(files.inspect(mkMsg(['rapor.pdf.', 'not defteri.txt']), cfg).length, 0, 'zararsız dosyalar etkilenmez');
});

test('ek engelli uzantılar: eski sunucu listesinde olmasa da apk/msp/vhdx engellenir; sunucu serbest bırakabilir', () => {
  const cfg = mkCfg({ blockedExt: ['exe'] }); // eski sunucu: kısa liste kaydedilmiş
  assert.equal(files.inspect(mkMsg(['oyun.apk', 'a.msp', 'b.ps1xml', 'c.vhdx']), cfg).length, 4);
  assert.equal(files.inspect(mkMsg(['oyun.apk']), mkCfg({ blockedExt: ['exe'], allowExt: ['apk'] })).length, 0, 'serbest uzantı');
  assert.equal(files.inspect(mkMsg(['oyun.apk'], 'dev1'), mkCfg({ blockedExt: ['exe'], allowChannels: ['dev1'] })).length, 0, 'izinli kanal');
  assert.equal(files.inspect(mkMsg(['oyun.apk']), cfg, { allowAll: true }).length, 0, 'izinli rol / güvenilir kişi');
  assert.ok(files.EXTRA_BLOCKED_EXT.every((e) => /^[a-z0-9]+$/.test(e)), 'liste küçük harf, noktasız');
});

test('inspect: attachments parametresi verilirse yönlendirilen mesajın ekleri de taranır', () => {
  const m = mkMsg(['temiz.png']);
  const extra = [{ name: 'kotu.exe', size: 1, url: 'https://cdn.discordapp.com/x/kotu.exe', contentType: null }];
  assert.equal(files.inspect(m, mkCfg()).length, 0);
  assert.equal(files.inspect(m, mkCfg(), { attachments: [...m.attachments.values(), ...extra] }).length, 1);
});
