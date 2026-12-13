'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Events, AuditLogEvent: A } = require('discord.js');
const { makeCtx, fakeGuild, fakeMember, fakeRole } = require('./helpers');

const ADMIN = 8n;
const tick = () => new Promise((r) => setTimeout(r, 15));

function setup() {
  const h = makeCtx({ modules: ['members', 'risk', 'antinuke'] });
  const guild = fakeGuild();
  h.client.guilds.cache.set(guild.id, guild);
  h.guild = guild;
  h.cfg = h.ctx.gcfg(guild.id);
  h.cfg.antinuke.autoRestore = false;
  h.emit = async (entry) => { h.client.emit(Events.GuildAuditLogEntryCreate, entry, guild); await tick(); await tick(); };
  h.del = (exec, n = 1) => ({ action: A.ChannelDelete, executorId: exec, targetId: `ch${n}${Math.random()}`, changes: [{ key: 'name', old: `kanal-${n}` }] });
  h.alertTitles = () => h.alerts.map((a) => a.title);
  return h;
}

test('Eşik altında işlem alarm üretmez, ama denetim kaydı tutulur', async () => {
  const h = setup();
  try {
    const admin = h.guild.addMember(fakeMember('710000000000000001', { guild: h.guild, roles: [fakeRole('adm', { permissions: ADMIN })] }));
    const th = h.cfg.antinuke.thresholds.channelDelete;
    for (let i = 0; i < th - 1; i++) await h.emit(h.del(admin.id, i));
    assert.equal(h.alerts.filter((a) => a.level === 'critical').length, 0);
    assert.equal(h.ctx.events.read(h.guild.id).filter((e) => e.type === 'ChannelDelete').length, th - 1);
  } finally { h.cleanup(); }
});

test('Toplu kanal silme: kritik roller alınır, 1 saat susturulur, kritik uyarı gelir', async () => {
  const h = setup();
  try {
    const admin = h.guild.addMember(fakeMember('710000000000000002', { guild: h.guild, roles: [fakeRole('adm', { permissions: ADMIN, name: 'Yönetici' }), fakeRole('uye', { permissions: 0n })] }));
    const th = h.cfg.antinuke.thresholds.channelDelete;
    for (let i = 0; i < th; i++) await h.emit(h.del(admin.id, i));
    const crit = h.alerts.filter((a) => a.level === 'critical');
    assert.equal(crit.length, 1, h.alertTitles().join(' | '));
    assert.ok(!admin.roles.cache.has('adm'), 'kritik rol alınmalı');
    assert.ok(admin.roles.cache.has('uye'), 'sıradan rol korunmalı');
    assert.deepEqual(admin.timeouts, [3600e3]);
    assert.deepEqual(h.ctx.members.ensure(h.guild.id, admin.id).stripped, ['adm'], 'geri alma için saklanmalı');
    // 10 dk içinde ikinci tetikleme yok
    for (let i = 0; i < th; i++) await h.emit(h.del(admin.id, 50 + i));
    assert.equal(h.alerts.filter((a) => a.level === 'critical').length, 1, 'aynı kişi için tekrar alarm yağmuru olmamalı');
  } finally { h.cleanup(); }
});

test('Güvenilir/sahip hesapta eşik iki katı; hesaba müdahale edilmez', async () => {
  const h = setup();
  try {
    h.cfg.antinuke.ownerPanic = false;
    const boss = h.guild.addMember(fakeMember(h.guild.ownerId, { guild: h.guild, roles: [fakeRole('adm', { permissions: ADMIN })] }));
    const th = h.cfg.antinuke.thresholds.channelDelete;
    for (let i = 0; i < th; i++) await h.emit(h.del(boss.id, i));
    assert.equal(h.alerts.filter((a) => a.level === 'critical').length, 0, 'tek eşikte tetiklenmemeli');
    for (let i = th; i < th * 2; i++) await h.emit(h.del(boss.id, i));
    const crit = h.alerts.filter((a) => a.level === 'critical');
    assert.equal(crit.length, 1);
    assert.ok(boss.roles.cache.has('adm'), 'sahibin rolleri alınmamalı');
    assert.equal(boss.timeouts.length, 0);
  } finally { h.cleanup(); }
});

test('Bot hesabı toplu silerse sunucudan atılır', async () => {
  const h = setup();
  try {
    const bot = h.guild.addMember(fakeMember('710000000000000003', { guild: h.guild, bot: true }));
    for (let i = 0; i < h.cfg.antinuke.thresholds.channelDelete; i++) await h.emit(h.del(bot.id, i));
    assert.equal(bot.kicked, true);
  } finally { h.cleanup(); }
});

test('Kalkan\'ın kendi işlemleri sayılmaz', async () => {
  const h = setup();
  try {
    for (let i = 0; i < 30; i++) await h.emit(h.del(h.client.user.id, i));
    assert.equal(h.alerts.length, 0);
  } finally { h.cleanup(); }
});

test('Yetkisiz bot ekleme: bot atılır, yetkili ekleyen riske işlenir', async () => {
  const h = setup();
  try {
    const adder = h.guild.addMember(fakeMember('710000000000000004', { guild: h.guild }));
    const bot = h.guild.addMember(fakeMember('710000000000000005', { guild: h.guild, bot: true }));
    await h.emit({ action: A.BotAdd, executorId: adder.id, targetId: bot.id, changes: [] });
    assert.equal(bot.kicked, true);
    assert.ok(h.alerts.some((a) => /Yetkisiz bot/.test(a.title)));
  } finally { h.cleanup(); }
});

test('Rol koruması: güvenilmeyen kişi kritik rol verirse geri alınır', async () => {
  const h = setup();
  try {
    const adminRole = fakeRole('adm', { permissions: ADMIN, name: 'Yönetici' });
    h.guild.roles.cache.set('adm', adminRole);
    const giver = h.guild.addMember(fakeMember('710000000000000006', { guild: h.guild }));
    const target = h.guild.addMember(fakeMember('710000000000000007', { guild: h.guild, roles: [adminRole] }));
    await h.emit({ action: A.MemberRoleUpdate, executorId: giver.id, targetId: target.id, changes: [{ key: '$add', new: [{ id: 'adm' }] }] });
    assert.ok(!target.roles.cache.has('adm'), 'rol geri alınmalı');
    assert.ok(h.alerts.some((a) => /geri alındı/.test(a.title)));
  } finally { h.cleanup(); }
});

test('Rol koruması: güvenilir kişi verirse izin verilir ve yalnızca bilgi düşer', async () => {
  const h = setup();
  try {
    const adminRole = fakeRole('adm', { permissions: ADMIN });
    h.guild.roles.cache.set('adm', adminRole);
    const giver = h.guild.addMember(fakeMember('710000000000000008', { guild: h.guild }));
    h.cfg.trusted.push(giver.id);
    h.cfg.roleGuard.timeLockHours = 0;
    const target = h.guild.addMember(fakeMember('710000000000000009', { guild: h.guild, roles: [adminRole] }));
    await h.emit({ action: A.MemberRoleUpdate, executorId: giver.id, targetId: target.id, changes: [{ key: '$add', new: [{ id: 'adm' }] }] });
    assert.ok(target.roles.cache.has('adm'));
    assert.ok(h.alerts.every((a) => a.level === 'info'));
  } finally { h.cleanup(); }
});

test('Zaman kilidi: güvenilir kişi verse bile rol bekletilir; iptal edilebilir', async () => {
  const h = setup();
  try {
    const adminRole = fakeRole('adm', { permissions: ADMIN });
    h.guild.roles.cache.set('adm', adminRole);
    const giver = h.guild.addMember(fakeMember('710000000000000010', { guild: h.guild }));
    h.cfg.trusted.push(giver.id);
    h.cfg.roleGuard.timeLockHours = 24;
    const target = h.guild.addMember(fakeMember('710000000000000011', { guild: h.guild, roles: [adminRole] }));
    await h.emit({ action: A.MemberRoleUpdate, executorId: giver.id, targetId: target.id, changes: [{ key: '$add', new: [{ id: 'adm' }] }] });
    assert.ok(!target.roles.cache.has('adm'), 'rol geçici olarak alınmalı');
    const list = h.ctx.timelock.list(h.guild.id);
    assert.equal(list.length, 1);
    assert.ok(list[0].at > Date.now() + 23 * 3600e3);
    assert.equal(h.ctx.timelock.cancel(list[0].id), true);
    assert.equal(h.ctx.timelock.list(h.guild.id).length, 0);
  } finally { h.cleanup(); }
});

test('Rol yetkisi yükseltme geri alınır', async () => {
  const h = setup();
  try {
    let restored = null;
    const role = { ...fakeRole('r9', { permissions: ADMIN, name: 'Üye' }), setPermissions: async (p) => { restored = p; } };
    h.guild.roles.cache.set('r9', role);
    const x = h.guild.addMember(fakeMember('710000000000000012', { guild: h.guild }));
    await h.emit({ action: A.RoleUpdate, executorId: x.id, targetId: 'r9', changes: [{ key: 'permissions', old: '0', new: '8' }] });
    assert.equal(restored, 0n);
    assert.ok(h.alerts.some((a) => /yetki yükseltme/i.test(a.title)));
  } finally { h.cleanup(); }
});

test('Modül kapalıyken sayaç çalışmaz', async () => {
  const h = setup();
  try {
    h.cfg.modules.antinuke = false;
    const x = h.guild.addMember(fakeMember('710000000000000013', { guild: h.guild }));
    for (let i = 0; i < 20; i++) await h.emit(h.del(x.id, i));
    assert.equal(h.alerts.length, 0);
  } finally { h.cleanup(); }
});

/* ---------------------------------------------------- bot izni ve geri yükleme düğmeleri */
const fakeButton = (customId, userId, { dm = false, guildId = null } = {}) => {
  const out = { replies: [], updates: [] };
  const i = {
    customId, user: { id: userId, username: 'tester' }, guildId: dm ? null : guildId, guild: null,
    message: { components: [] }, deferred: false, replied: false,
    isAutocomplete: () => false, isChatInputCommand: () => false, isUserContextMenuCommand: () => false,
    isMessageContextMenuCommand: () => false, isButton: () => true, inGuild: () => !dm,
    reply: async (p) => { i.replied = true; out.replies.push(p); },
    deferReply: async () => { i.deferred = true; },
    followUp: async (p) => { out.replies.push(p); },
    editReply: async (p) => { out.replies.push(p); },
    update: async (p) => { out.updates.push(p); },
  };
  return { i, out };
};
const OWNER = '900000000000000001';

test('Yetkisiz bot uyarısında "izin ver" ve "yetkiyi geri yükle" düğmeleri bulunur', async () => {
  const h = setup();
  try {
    const adder = h.guild.addMember(fakeMember('710000000000000010', { guild: h.guild }));
    const bot = h.guild.addMember(fakeMember('710000000000000011', { guild: h.guild, bot: true }));
    await h.emit({ action: A.BotAdd, executorId: adder.id, targetId: bot.id, changes: [] });
    const al = h.alerts.find((a) => /Yetkisiz bot/.test(a.title));
    assert.ok(al && al.components && al.components.length === 1, 'düğme satırı olmalı');
    const ids = al.components[0].components.map((b) => b.data.custom_id);
    assert.deepEqual(ids, [`kb:allow:${h.guild.id}:${bot.id}`, `kb:restore:${h.guild.id}:${adder.id}`]);
  } finally { h.cleanup(); }
});

test('Aynı botu tekrar eklemek risk puanını katlamaz', async () => {
  const h = setup();
  try {
    const adder = h.guild.addMember(fakeMember('710000000000000012', { guild: h.guild }));
    const bot = h.guild.addMember(fakeMember('710000000000000013', { guild: h.guild, bot: true }));
    for (let n = 0; n < 3; n++) await h.emit({ action: A.BotAdd, executorId: adder.id, targetId: bot.id, changes: [] });
    assert.equal(h.ctx.risk.current(h.guild.id, adder.id), 40, '3 deneme tek sinyal sayılmalı');
    assert.ok(!h.alerts.some((a) => a.level === 'critical'), 'hesap ele geçirilmiş önlemi tetiklenmemeli');
  } finally { h.cleanup(); }
});

test('"İzin ver" düğmesi (DM dahil) botu listeye ekler; sonraki eklemede bot atılmaz', async () => {
  const h = setup();
  try {
    const adder = h.guild.addMember(fakeMember('710000000000000014', { guild: h.guild }));
    const bot = h.guild.addMember(fakeMember('710000000000000015', { guild: h.guild, bot: true }));
    // yetkisiz kişi basarsa reddedilir
    const bad = fakeButton(`kb:allow:${h.guild.id}:${bot.id}`, adder.id, { dm: true });
    await h.ctx.router.dispatch(h.ctx, bad.i);
    assert.ok(!h.cfg.allowedBots.includes(bot.id), 'yetkisiz kişi izin veremez');
    // bot sahibi DM'den basar
    const ok = fakeButton(`kb:allow:${h.guild.id}:${bot.id}`, OWNER, { dm: true });
    await h.ctx.router.dispatch(h.ctx, ok.i);
    assert.ok(h.cfg.allowedBots.includes(bot.id));
    // aynı bot artık atılmaz
    bot.kicked = false;
    await h.emit({ action: A.BotAdd, executorId: adder.id, targetId: bot.id, changes: [] });
    assert.equal(bot.kicked, false);
    assert.ok(h.alerts.some((a) => /İzinli bot eklendi/.test(a.title)));
  } finally { h.cleanup(); }
});

test('"Yetkiyi geri yükle" düğmesi alınan rolleri iade eder ve riski sıfırlar', async () => {
  const h = setup();
  try {
    const role = fakeRole('adm', { permissions: ADMIN, name: 'Yönetici' });
    h.guild.roles.cache.set('adm', role);
    const user = h.guild.addMember(fakeMember('710000000000000016', { guild: h.guild }));
    const m = h.ctx.members.ensure(h.guild.id, user.id);
    m.stripped = ['adm'];
    m.risk = { score: 100, at: Date.now(), reasons: ['x'] };
    const { i, out } = fakeButton(`kb:restore:${h.guild.id}:${user.id}`, OWNER, { dm: true });
    await h.ctx.router.dispatch(h.ctx, i);
    assert.deepEqual(m.stripped, []);
    assert.equal(h.ctx.risk.current(h.guild.id, user.id), 0);
    assert.ok(out.replies.some((r) => /rol iade/.test(r.content || '')), JSON.stringify(out.replies));
    // yetkisiz kişi basarsa hiçbir şey olmaz
    m.stripped = ['adm'];
    const bad = fakeButton(`kb:restore:${h.guild.id}:${user.id}`, '710000000000000099', { dm: true });
    await h.ctx.router.dispatch(h.ctx, bad.i);
    assert.deepEqual(m.stripped, ['adm']);
  } finally { h.cleanup(); }
});

test('Çıkartma (sticker) toplu silme sayılır ve eşikte kritik alarm üretir', async () => {
  const h = setup();
  try {
    const admin = h.guild.addMember(fakeMember('710000000000000011', { guild: h.guild, roles: [fakeRole('adm', { permissions: ADMIN })] }));
    const th = h.cfg.antinuke.thresholds.stickerDelete;
    assert.ok(th >= 2, 'varsayılan eşik tanımlı olmalı');
    const del = (i) => ({ action: A.StickerDelete, executorId: admin.id, targetId: `s${i}`, changes: [] });
    for (let i = 0; i < th - 1; i++) await h.emit(del(i));
    assert.equal(h.alerts.filter((a) => a.level === 'critical').length, 0);
    await h.emit(del(99));
    assert.equal(h.alerts.filter((a) => a.level === 'critical').length, 1);
    assert.ok(!admin.roles.cache.has('adm'));
  } finally { h.cleanup(); }
});

test('Her işlem türü kendi başına işaretlenir: kanal silme tetiklendikten sonra toplu ban da alarm üretir', async () => {
  const h = setup();
  try {
    const admin = h.guild.addMember(fakeMember('710000000000000012', { guild: h.guild, roles: [fakeRole('adm', { permissions: ADMIN })] }));
    const t = h.cfg.antinuke.thresholds;
    const nukes = () => h.alerts.filter((a) => a.key && a.key.startsWith('nuke:')); // risk modülünün kendi uyarıları hariç
    for (let i = 0; i < t.channelDelete; i++) await h.emit(h.del(admin.id, i));
    assert.equal(nukes().length, 1);
    for (let i = 0; i < t.ban; i++) await h.emit({ action: A.MemberBanAdd, executorId: admin.id, targetId: `v${i}`, changes: [] });
    const crit = nukes();
    assert.equal(crit.length, 2, 'ikinci tür için de alarm: ' + h.alertTitles().join(' | '));
    assert.notEqual(crit[0].key, crit[1].key, 'uyarı anahtarı türe göre ayrışmalı (10 sn tekrar bastırması ikinciyi yutmasın)');
  } finally { h.cleanup(); }
});

test('İzinli bot (ticket/moderasyon botu) 3 kat eşik alır; çok daha fazlası yine sunucudan atılır', async () => {
  const h = setup();
  try {
    const bot = h.guild.addMember(fakeMember('710000000000000013', { guild: h.guild, bot: true }));
    h.cfg.allowedBots = [bot.id];
    const th = h.cfg.antinuke.thresholds.channelDelete;
    for (let i = 0; i < th * 2; i++) await h.emit(h.del(bot.id, i));
    assert.equal(bot.kicked, false, 'normal eşiğin 2 katında bile atılmamalı (kanal kapatan ticket botu)');
    assert.equal(h.alerts.filter((a) => a.level === 'critical').length, 0);
    for (let i = th * 2; i < th * 3; i++) await h.emit(h.del(bot.id, i));
    assert.equal(bot.kicked, true, '3 kat eşikte atılmalı (sızmış bot token\'ı)');
    // izinli olmayan bot normal eşikte atılır (mevcut davranış korunur)
    const other = h.guild.addMember(fakeMember('710000000000000014', { guild: h.guild, bot: true }));
    for (let i = 0; i < th; i++) await h.emit(h.del(other.id, 100 + i));
    assert.equal(other.kicked, true);
  } finally { h.cleanup(); }
});

/* ------------------------------------------------------------------ nuke testi dersleri: rol eşitliği + restore */
// Saldırgan botun ve Kalkan'ın en yüksek rolü ortak "Administrators" rolü: Discord sıralaması eşit, Yönetici yetkisi bunu aşmaz.
function tiedSetup() {
  const h = setup();
  const shared = { id: 'shared-admin', name: 'Administrators', position: 10 };
  h.shared = shared;
  h.guild.members.me = { id: h.client.user.id, roles: { highest: shared }, permissions: { bitfield: ADMIN, has: () => true } };
  h.attacker = (id, { highest = shared, roles = [], perms = ADMIN } = {}) => {
    const m = h.guild.addMember(fakeMember(id, { guild: h.guild, bot: true, roles }));
    m.roles.highest = highest;
    m.permissions = { bitfield: perms, has: () => perms !== 0n };
    m.kick = async () => { throw new Error('Missing Permissions'); };
    return m;
  };
  return h;
}
const field = (a, name) => (a.fields || []).find((f) => f.name === name);

test('Kick başarısız olursa neden açıkça yazılır: rol benimkiyle AYNI (ortak Administrators rolü)', async () => {
  const h = tiedSetup();
  try {
    const bot = h.attacker('720000000000000001');
    for (let i = 0; i < h.cfg.antinuke.thresholds.channelDelete; i++) await h.emit(h.del(bot.id, i));
    const a = h.alerts.find((x) => x.key && x.key.startsWith('nuke:'));
    const txt = field(a, 'Alınan önlemler').value;
    assert.match(txt, /Bot atılamadı: en yüksek rolü "Administrators" benimkiyle aynı/);
    assert.doesNotMatch(txt, /rol sırasını kontrol et/, 'genel mesaj yerine somut neden yazılmalı');
  } finally { h.cleanup(); }
});

test('Kick başarısız olursa: rol benimkinden YUKARIDA ise bunu söyler', async () => {
  const h = tiedSetup();
  try {
    const bot = h.attacker('720000000000000002', { highest: { id: 'boss', name: 'Boss', position: 20 } });
    for (let i = 0; i < h.cfg.antinuke.thresholds.channelDelete; i++) await h.emit(h.del(bot.id, i));
    const a = h.alerts.find((x) => x.key && x.key.startsWith('nuke:'));
    assert.match(field(a, 'Alınan önlemler').value, /"Boss" benimkinden yukarıda/);
  } finally { h.cleanup(); }
});

test('Atılamayan botun elimizdeki yetkileri alınır: düzenlenebilir kritik rol ve kendi bot rolünün yetkisi', async () => {
  const h = tiedSetup();
  try {
    const editable = fakeRole('low-admin', { permissions: ADMIN, name: 'Eski Yönetici', position: 3 });
    const own = fakeRole('own-managed', { permissions: ADMIN, name: 'Epistein', position: 2, managed: true });
    let set = null;
    own.setPermissions = async (p) => { set = p; };
    const bot = h.attacker('720000000000000003', { roles: [editable, own] });
    for (let i = 0; i < h.cfg.antinuke.thresholds.channelDelete; i++) await h.emit(h.del(bot.id, i));
    assert.ok(!bot.roles.cache.has('low-admin'), 'düzenlenebilir kritik rol alınmalı');
    assert.equal(set, 0n, 'botun kendi (managed) rolünün yetkileri sıfırlanmalı');
    const a = h.alerts.find((x) => x.key && x.key.startsWith('nuke:'));
    assert.match(field(a, 'Alınan önlemler').value, /"Epistein" bot rolünün yetkileri alındı/);
  } finally { h.cleanup(); }
});

test('Restore: saldırganın kendi açtığı kanallar geri yüklenmez, gerçek kanal geri gelir', async () => {
  const h = tiedSetup();
  try {
    h.cfg.antinuke.autoRestore = true;
    const calls = [];
    h.ctx.backup = { restoreDeleted: async (g, o) => { calls.push(o); return { channels: o.channels.length, roles: 0, channelIds: o.channels.map((c) => `new-${c}`), roleIds: [], skipped: 0 }; } };
    const bot = h.attacker('720000000000000004');
    // Saldırgan 4 çöp kanal açar (eşik altı), sonra 2 çöp + 1 gerçek kanalı siler
    for (let i = 1; i <= 4; i++) await h.emit({ action: A.ChannelCreate, executorId: bot.id, targetId: `junk${i}`, changes: [{ key: 'name', new: 'unrivaled-familia' }] });
    const del = (id) => ({ action: A.ChannelDelete, executorId: bot.id, targetId: id, changes: [{ key: 'name', old: id }] });
    await h.emit(del('junk1'));
    await h.emit(del('junk2'));
    await h.emit(del('real-general'));
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].channels, ['real-general'], 'yalnızca saldırıdan önce var olan kanal geri yüklenmeli');
    const a = h.alerts.find((x) => x.key && x.key.startsWith('nuke:'));
    const txt = field(a, 'Alınan önlemler').value;
    assert.match(txt, /Geri yüklendi: 1 kanal/);
    assert.match(txt, /Saldırganın kendi açtığı 2 öğe geri yüklenmedi/);
  } finally { h.cleanup(); }
});

test('Restore döngüsü yok: Kalkan\'ın geri yüklediği kanalı saldırgan tekrar silerse yeniden yaratılmaz', async () => {
  const h = tiedSetup();
  try {
    h.cfg.antinuke.autoRestore = true;
    const calls = [];
    h.ctx.backup = { restoreDeleted: async (g, o) => { calls.push(o); return { channels: o.channels.length, roles: 0, channelIds: o.channels.map((c) => `new-${c}`), roleIds: [], skipped: 0 }; } };
    const bot = h.attacker('720000000000000005');
    const del = (id) => ({ action: A.ChannelDelete, executorId: bot.id, targetId: id, changes: [{ key: 'name', old: id }] });
    for (const id of ['a', 'b', 'c']) await h.emit(del(id));
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].channels, ['a', 'b', 'c']);
    // saldırgan geri yüklenen kopyaları siler → sayaç zaten tetiklenmiş; 3 sn sonra gecikmeli restore devreye girer
    for (const id of ['new-a', 'new-b', 'new-c']) await h.emit(del(id));
    await new Promise((r) => setTimeout(r, 3400));
    assert.equal(calls.length, 1, 'geri yüklenen kopyalar tekrar geri yüklenmemeli (sonsuz döngü)');
  } finally { h.cleanup(); }
});

test('Restore: tek saldırıda en fazla BUDGET kadar kanal geri yüklenir (taşma koruması)', async () => {
  const h = tiedSetup();
  try {
    h.cfg.antinuke.autoRestore = true;
    const calls = [];
    h.ctx.backup = { restoreDeleted: async (g, o) => { calls.push(o); return { channels: Math.min(o.channels.length, o.maxChannels), roles: 0, channelIds: [], roleIds: [], skipped: 0 }; } };
    const bot = h.attacker('720000000000000006');
    const del = (id) => ({ action: A.ChannelDelete, executorId: bot.id, targetId: id, changes: [{ key: 'name', old: id }] });
    for (let i = 0; i < 3; i++) await h.emit(del(`x${i}`));
    assert.ok(Number.isFinite(calls[0].maxChannels) && calls[0].maxChannels > 0, 'bütçe geri yüklemeye iletilmeli');
    assert.ok(Number.isFinite(calls[0].maxRoles));
  } finally { h.cleanup(); }
});

test('Kanal/rol yağmurunda saldırganın açtıkları silinir; başkasının açtığı kanala dokunulmaz', async () => {
  const h = tiedSetup();
  try {
    const deleted = [];
    h.guild.channels.delete = async (id) => { deleted.push(id); h.guild.channels.cache.delete(id); };
    const bot = h.attacker('720000000000000007');
    h.guild.channels.cache.set('legit', { id: 'legit' });
    const th = h.cfg.antinuke.thresholds.channelCreate;
    for (let i = 0; i < th; i++) {
      h.guild.channels.cache.set(`spam${i}`, { id: `spam${i}` });
      await h.emit({ action: A.ChannelCreate, executorId: bot.id, targetId: `spam${i}`, changes: [{ key: 'name', new: 'unrivaled-familia' }] });
    }
    await tick();
    assert.deepEqual(deleted.sort(), Array.from({ length: th }, (_, i) => `spam${i}`).sort());
    assert.ok(h.guild.channels.cache.has('legit'));
    const a = h.alerts.find((x) => x.key === `nuke:${bot.id}:channelCreate`);
    const txt = field(a, 'Alınan önlemler').value;
    assert.match(txt, /Saldırganın açtıkları siliniyor: 6 kanal, 0 rol/);
    assert.doesNotMatch(txt, /yedek yok/, 'oluşturma yağmurunda yanıltıcı "geri yükleme yapılamadı" yazılmamalı');
  } finally { h.cleanup(); }
});

test('Kanal yağmuru temizliği: sahip, güvenilir kişi, izinli bot ve autoClean=false için çalışmaz', async () => {
  for (const mode of ['owner', 'trusted', 'allowed', 'off']) {
    const h = tiedSetup();
    try {
      const deleted = [];
      h.guild.channels.delete = async (id) => { deleted.push(id); };
      let exec;
      if (mode === 'owner') exec = h.guild.addMember(fakeMember(h.guild.ownerId, { guild: h.guild })).id;
      else {
        const m = h.guild.addMember(fakeMember('73000000000000000' + mode.length, { guild: h.guild, bot: mode === 'allowed' }));
        exec = m.id;
        if (mode === 'trusted') h.ctx.isTrusted = () => true;
        if (mode === 'allowed') h.cfg.allowedBots = [m.id];
        if (mode === 'off') h.cfg.antinuke.autoClean = false;
      }
      const th = h.cfg.antinuke.thresholds.channelCreate * 3; // sahip ×2, izinli bot ×3 eşik
      for (let i = 0; i < th; i++) {
        h.guild.channels.cache.set(`k${i}`, { id: `k${i}` });
        await h.emit({ action: A.ChannelCreate, executorId: exec, targetId: `k${i}`, changes: [] });
      }
      await tick();
      assert.equal(deleted.length, 0, `${mode}: hiçbir kanal silinmemeli`);
    } finally { h.cleanup(); }
  }
});

test('Ortak üst rol uyarısı: hiyerarşide durduramayacağı tehlikeli bot varsa saldırıdan ÖNCE uyarır (günde bir kez)', async () => {
  const h = tiedSetup();
  try {
    h.attacker('740000000000000001');
    const ok = h.guild.addMember(fakeMember('740000000000000002', { guild: h.guild, bot: true }));
    ok.roles.highest = { id: 'lowrole', name: 'Düşük', position: 1 };
    ok.permissions = { bitfield: ADMIN, has: () => true };
    const list = await h.ctx.runIn(h.guild.id, () => h.ctx.hierarchy.check(h.guild));
    assert.equal(list.length, 1, 'yalnızca eşit/yüksek roldeki bot sayılmalı');
    const a = h.alerts.find((x) => x.key === `hier:${h.guild.id}`);
    assert.ok(a, h.alertTitles().join(' | '));
    assert.equal(a.title, 'Durduramayacağım botlar');
    assert.match(a.description, /<@740000000000000001>/);
    assert.match(a.description, /aynı/);
    assert.doesNotMatch(a.description, /<@740000000000000002>/);
    await h.ctx.runIn(h.guild.id, () => h.ctx.hierarchy.check(h.guild));
    assert.equal(h.alerts.filter((x) => x.key === `hier:${h.guild.id}`).length, 1, 'aynı gün ikinci uyarı yok');
  } finally { h.cleanup(); }
});

test('Ortak üst rol uyarısı: izinli (güvenilen) bot ve tehlikesiz bot sayılmaz', async () => {
  const h = tiedSetup();
  try {
    const trusted = h.attacker('740000000000000003');
    h.cfg.allowedBots = [trusted.id];
    h.attacker('740000000000000004', { perms: 0n });
    const list = await h.ctx.runIn(h.guild.id, () => h.ctx.hierarchy.check(h.guild));
    assert.equal(list.length, 0);
    assert.equal(h.alerts.filter((x) => x.key === `hier:${h.guild.id}`).length, 0);
  } finally { h.cleanup(); }
});

test('/security: benimle aynı/üstü roldeki tehlikeli bot puanı düşürür ve adı yazılır', async () => {
  const h = makeCtx({ modules: ['members', 'risk', 'antinuke', 'status'] });
  try {
    const guild = fakeGuild();
    h.client.guilds.cache.set(guild.id, guild);
    const shared = { id: 'shared-admin', name: 'Administrators', position: 10 };
    guild.members.me = { id: h.client.user.id, roles: { highest: shared }, permissions: { bitfield: ADMIN, has: () => true } };
    const find = async () => (await h.ctx.runIn(guild.id, () => h.ctx.status.posture(guild))).checks.find((c) => c.name === 'Benimle aynı seviyede ya da üstünde tehlikeli bot yok');
    assert.equal((await find()).ok, true, 'bot yokken geçer');
    const bot = guild.addMember(fakeMember('750000000000000001', { guild, bot: true }));
    bot.roles.highest = shared;
    bot.permissions = { bitfield: ADMIN, has: () => true };
    const c = await find();
    assert.equal(c.ok, false);
    assert.match(c.tip, /1 botun/);
    assert.match(c.tip, new RegExp(bot.user.username));
  } finally { h.cleanup(); }
});

test('Risk müdahalesi hiçbir şey yapamazsa neden yazılır (rol eşitliği), sadece "yetki yok" denmez', async () => {
  const h = makeCtx({ modules: ['members', 'risk'] });
  try {
    const guild = fakeGuild();
    h.client.guilds.cache.set(guild.id, guild);
    const shared = { id: 'shared-admin', name: 'Administrators', position: 10 };
    guild.members.me = { id: h.client.user.id, roles: { highest: shared }, permissions: { bitfield: ADMIN, has: () => true } };
    const bot = guild.addMember(fakeMember('750000000000000002', { guild, bot: true }));
    bot.roles.highest = shared;
    bot.moderatable = false;
    await h.ctx.runIn(guild.id, () => h.ctx.risk.signal(guild, bot.id, 100, 'deneme'));
    const a = h.alerts.find((x) => x.key === `risk-contain:${bot.id}`);
    assert.ok(a, h.alerts.map((x) => x.title).join(' | '));
    assert.match(field(a, 'Alınan önlemler').value, /Başarısız: en yüksek rolü "Administrators" benimkiyle aynı/);
  } finally { h.cleanup(); }
});
