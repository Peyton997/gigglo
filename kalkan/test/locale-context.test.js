'use strict';
// The language of a reply follows the server it belongs to (implicit locale), without passing a guild id around.
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeCtx } = require('./helpers');
const { tx, currentLocale } = require('../src/i18n');

const TR_GUILD = '800000000000000001';
const EN_GUILD = '800000000000000002';

function setup() {
  const h = makeCtx({ locale: 'en' });
  h.ctx.gcfg(TR_GUILD).locale = 'tr';
  h.ctx.gcfg(EN_GUILD).locale = 'en';
  return h;
}

test('event handlers registered through ctx.client run in the server language', async () => {
  const h = setup();
  try {
    const seen = [];
    h.ctx.client.on('probe', (thing) => { seen.push(tx('No records.')); });
    h.client.emit('probe', { guildId: TR_GUILD });
    h.client.emit('probe', { guild: { id: EN_GUILD } });
    h.client.emit('probe', { id: TR_GUILD, ownerId: '1' });          // a Guild itself (GuildDelete)
    h.client.emit('probe', { guildId: '899999999999999999' });       // unknown server -> English
    h.client.emit('probe', {});                                      // no guild -> English
    assert.deepEqual(seen, ['Kayıt yok.', 'No records.', 'Kayıt yok.', 'No records.', 'No records.']);
    assert.equal(h.store.data.guilds['899999999999999999'], undefined, 'unknown servers get no config just from a language lookup');
  } finally { h.cleanup(); }
});

test('router: slash commands and DM buttons (guild id inside customId) use the server language', async () => {
  const h = setup();
  try {
    const out = [];
    h.ctx.router.button('probe:', async (i) => { out.push(tx('No records.')); });
    const press = (customId, guildId) => h.ctx.router.dispatch(h.ctx, {
      customId, guildId, user: { id: '1' }, isButton: () => true, isChatInputCommand: () => false, isAutocomplete: () => false,
      isUserContextMenuCommand: () => false, isMessageContextMenuCommand: () => false, isAnySelectMenu: () => false, isModalSubmit: () => false,
      memberPermissions: { has: () => true }, reply: async () => {}, replied: false, deferred: false,
    });
    await press(`probe:go:${TR_GUILD}:1`, null);   // pressed in a DM
    await press('probe:go:12345', TR_GUILD);        // pressed in the server
    await press(`probe:go:${EN_GUILD}:1`, null);
    assert.deepEqual(out, ['Kayıt yok.', 'Kayıt yok.', 'No records.']);
  } finally { h.cleanup(); }
});

test('runIn / timers keep the language of the server they were started for', async () => {
  const h = setup();
  try {
    const got = [];
    await h.ctx.runIn(TR_GUILD, async () => { await new Promise((r) => setTimeout(r, 5)); got.push(currentLocale()); });
    await h.ctx.runIn(EN_GUILD, async () => { got.push(currentLocale()); });
    got.push(currentLocale());
    assert.deepEqual(got, ['tr', 'en', 'en']);
  } finally { h.cleanup(); }
});
