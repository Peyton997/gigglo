'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeCtx, fakeGuild, fakeMember, fakeRole } = require('./helpers');

const tick = () => new Promise((r) => setTimeout(r, 10));

function setup() {
  const h = makeCtx({ modules: ['members', 'risk', 'jit'] });
  const g = fakeGuild();
  h.client.guilds.cache.set(g.id, g);
  h.g = g;
  h.member = g.addMember(fakeMember('770000000000000001', { guild: g, roles: [fakeRole('adm', { permissions: 8n })] }));
  h.item = { id: 'j1', gid: g.id, uid: h.member.id, rid: 'adm', status: 'active', until: Date.now() + 60e3, reason: 'deneme' };
  h.store.data.jit.j1 = h.item;
  h.revokeAll = () => h.ctx.runIn(g.id, () => h.ctx.jit.revokeAll(g.id, 'deneme'));
  h.restore = async () => { h.ctx.jit.restore(); await tick(); await tick(); };
  h.critical = () => h.alerts.filter((a) => a.level === 'critical');
  return h;
}

test('JIT: süreli yönetici rolü alınabilirse kayıt kapanır ve bilgi uyarısı gelir', async () => {
  const h = setup();
  try {
    assert.equal(await h.revokeAll(), 1);
    assert.equal(h.item.status, 'ended');
    assert.ok(!h.member.roles.cache.has('adm'));
    assert.equal(h.critical().length, 0);
    assert.ok(h.alerts.some((a) => a.level === 'info'));
  } finally { h.cleanup(); }
});

test('JIT: rol alınamazsa kayıt "ended" sayılmaz, tek kritik uyarı gelir, yeniden denenir ve sonunda kapanır', async () => {
  const h = setup();
  try {
    let fail = true;
    h.member.roles.remove = async (id) => { if (fail) throw new Error('Missing Permissions'); h.member.roles.cache.delete(id); };
    await h.revokeAll();
    assert.equal(h.item.status, 'removing', 'rol hâlâ üzerinde: bitmiş sayılmamalı');
    assert.equal(h.item.tries, 1);
    assert.ok(h.member.roles.cache.has('adm'));
    assert.equal(h.critical().length, 1, 'yöneticiye hemen kritik uyarı');
    assert.ok(h.ctx.jit.list(h.g.id).some((x) => x.status === 'removing'));

    await h.restore(); // yeniden başlatma / zamanlayıcı denemesi, hâlâ başarısız
    assert.equal(h.item.status, 'removing');
    assert.equal(h.item.tries, 2);
    assert.equal(h.critical().length, 1, 'her denemede uyarı yağmuru olmamalı');

    fail = false;
    await h.restore();
    assert.equal(h.item.status, 'ended');
    assert.ok(!h.member.roles.cache.has('adm'));
    assert.equal(h.item.tries, undefined);
  } finally { h.cleanup(); }
});

test('JIT: üye sunucudan ayrılmışsa veya rol zaten yoksa kayıt kapanır (sonsuz deneme yok)', async () => {
  const h = setup();
  try {
    h.g.members.fetch = async () => { const e = new Error('Unknown Member'); e.code = 10007; throw e; };
    await h.revokeAll();
    assert.equal(h.item.status, 'ended');
    assert.equal(h.critical().length, 0);
  } finally { h.cleanup(); }
  const h2 = setup();
  try {
    h2.member.roles.cache.delete('adm'); // rol başka biri tarafından alınmış
    await h2.revokeAll();
    assert.equal(h2.item.status, 'ended');
  } finally { h2.cleanup(); }
  const h3 = setup();
  try {
    h3.g.members.fetch = async () => { throw new Error('network'); }; // geçici hata: rolün durumu bilinmiyor
    await h3.revokeAll();
    assert.equal(h3.item.status, 'removing', 'bilinmeyen hatada rol alınmış sayılmaz');
  } finally { h3.cleanup(); }
});
