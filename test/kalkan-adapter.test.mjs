// Smoke test for the Gigglo ⇄ Kalkan adapter: global activation, per-server language, gentle preset for new servers.
import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { gatedClient, guildIdOf } from '../kalkan-adapter.mjs';

const require = createRequire(import.meta.url);
const { Collection } = require('discord.js');

describe('adapter: guild gate', () => {
  const real = new EventEmitter();
  real.guilds = { cache: new Collection([['1', { id: '1' }], ['2', { id: '2' }]]) };
  const client = gatedClient(real, (id) => id !== '2');
  test('events from opted-out servers are dropped, others pass', () => {
    const seen = [];
    client.on('x', (m) => seen.push(m.guildId));
    real.emit('x', { guildId: '1' });
    real.emit('x', { guildId: '2' });
    real.emit('x', { guildId: null });
    expect(seen).toEqual(['1', null]);
  });
  test('iteration only sees active servers', () => {
    expect([...client.guilds.cache.values()].map((g) => g.id)).toEqual(['1']);
    expect(client.guilds.cache.get('2').id).toBe('2');
  });
  test('guildIdOf finds ids in common shapes', () => {
    expect(guildIdOf([{ guildId: '5' }])).toBe('5');
    expect(guildIdOf([{ guild: { id: '6' } }])).toBe('6');
    expect(guildIdOf([{ message: { guildId: '7' } }])).toBe('7');
  });
});

describe('adapter: load()', () => {
  test('active everywhere, language per server, gentle preset for new servers', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kalkan-adapter-'));
    process.env.DATA_DIR = dir;
    process.env.DATA_KEY = 'test-key-123456789';
    delete process.env.SECURITY_DISABLED_GUILD_IDS;
    globalThis.__KALKAN_DB = { async init() {}, async all() { return []; }, async put() {}, async del() {} };
    const client = new EventEmitter();
    client.guilds = { cache: new Collection([['100000000000000001', { id: '100000000000000001', name: 'A' }], ['100000000000000002', { id: '100000000000000002', name: 'B' }]]) };
    client.isReady = () => false;
    const rows = [{ scope: 'guild', scope_id: '100000000000000002', value: 'tr' }];
    globalThis.__G = { client, sql: async () => rows, get: async () => 'en' };
    const m = await import('../kalkan-adapter.mjs');
    const k = await m.load();
    await k.refreshGate();
    expect(k.isOn('100000000000000001')).toBe(true);
    expect(k.isOn('999999999999999999')).toBe(true);
    expect(k.ctx.localeOf('100000000000000001')).toBe('en');
    expect(k.ctx.localeOf('100000000000000002')).toBe('tr');
    // new servers: threat protection on, chat filters off
    const cfg = k.ctx.gcfg('100000000000000003');
    expect(cfg.modules.antinuke).toBe(true);
    expect(cfg.automod.links.enabled).toBe(true);
    expect(cfg.automod.profanity.enabled).toBe(false);
    expect(cfg.automod.spam.enabled).toBe(false);
    expect(Array.isArray(globalThis.__extraCmds) && globalThis.__extraCmds.length > 10).toBe(true);
    expect(globalThis.__extraCmds.every((c) => /^[a-z0-9_-]+$/.test(c.name) || c.type === 2 || c.type === 3)).toBe(true);
    expect(globalThis.__extraHelp('100000000000000001').length).toBeGreaterThan(2);
    // Guard Setup: loaded, switched on for active servers, and the fresh-server preset is exactly its "Gentle" level
    expect(typeof k.ctx.guardSetup?.render).toBe('function');
    expect(globalThis.__guardSetupOn('100000000000000001')).toBe(true);
    expect(globalThis.__guardSetupOn(undefined)).toBe(false);
    expect(k.ctx.guardSetup.detectProfile(cfg)).toBe('gentle');
    k.persist.stop();
    process.removeAllListeners('SIGTERM');
    process.removeAllListeners('SIGINT');
  });
});
