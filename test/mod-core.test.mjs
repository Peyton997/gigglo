import { describe, expect, test } from 'bun:test';
import { MAX_TIMEOUT_S, canAct, clipReason, escalate, fmtDuration, memoryStore, parseDuration } from '../mod-core.mjs';

describe('parseDuration', () => {
  test('units and combinations', () => {
    expect(parseDuration('10m')).toBe(600);
    expect(parseDuration('1h30m')).toBe(5400);
    expect(parseDuration(' 2D ')).toBe(172800);
    expect(parseDuration('1w')).toBe(604800);
    expect(parseDuration('45s')).toBe(45);
    expect(parseDuration('15')).toBe(900); // bare number = minutes
    expect(parseDuration('1 h 5 m')).toBe(3900);
  });
  test('rejects nonsense', () => {
    for (const bad of ['', null, undefined, 'abc', '0', '0m', '-5m', '5x', '1h x', 'm5', '1.5h']) expect(parseDuration(bad)).toBeNull();
  });
  test('Discord limit constant', () => { expect(MAX_TIMEOUT_S).toBe(28 * 86400); });
});

describe('fmtDuration', () => {
  test('two parts at most, both languages', () => {
    expect(fmtDuration(5400)).toBe('1h 30min');
    expect(fmtDuration(5400, 'tr')).toBe('1sa 30dk');
    expect(fmtDuration(90061)).toBe('1d 1h');
    expect(fmtDuration(0)).toBe('0s');
    expect(fmtDuration(604800)).toBe('1w');
  });
});

test('clipReason cleans control characters and limits length', () => {
  expect(clipReason('  hi\u0000there \n ')).toBe('hithere');
  expect(clipReason('   ')).toBeNull();
  expect(clipReason(null)).toBeNull();
  expect(clipReason('x'.repeat(900)).length).toBe(400);
});

describe('canAct', () => {
  const base = { ownerId: 'own', actor: { id: 'mod', pos: 5 }, bot: { id: 'bot', pos: 10 } };
  test('allowed when moderator and bot are both above the target', () => {
    expect(canAct({ ...base, target: { id: 'u', pos: 2 } })).toEqual({ ok: true });
  });
  test('self, bot, owner', () => {
    expect(canAct({ ...base, target: { id: 'mod', pos: 1 } }).why).toBe('self');
    expect(canAct({ ...base, target: { id: 'bot', pos: 1 } }).why).toBe('bot_self');
    expect(canAct({ ...base, target: { id: 'own', pos: 1 } }).why).toBe('owner');
  });
  test('equal or higher role is refused, for the moderator and for the bot', () => {
    expect(canAct({ ...base, target: { id: 'u', pos: 5 } }).why).toBe('hierarchy');
    expect(canAct({ ...base, target: { id: 'u', pos: 9 } }).why).toBe('hierarchy');
    expect(canAct({ ...base, actor: { id: 'mod', pos: 20 }, target: { id: 'u', pos: 10 } }).why).toBe('bot_hierarchy');
  });
  test('the owner may act on anyone below the bot', () => {
    expect(canAct({ ...base, actor: { id: 'own', pos: 0 }, target: { id: 'u', pos: 9 } }).ok).toBe(true);
  });
  test('a non-member (position -1) can be banned', () => {
    expect(canAct({ ...base, target: { id: 'ghost', pos: -1 } }).ok).toBe(true);
  });
});

describe('escalate', () => {
  const cfg = { warn_mute_at: 3, warn_mute_min: 60, warn_ban_at: 0 };
  test('mute on every Nth warning, nothing in between', () => {
    expect(escalate(1, cfg)).toBeNull();
    expect(escalate(2, cfg)).toBeNull();
    expect(escalate(3, cfg)).toEqual({ action: 'mute', seconds: 3600 });
    expect(escalate(6, cfg)).toEqual({ action: 'mute', seconds: 3600 });
  });
  test('ban threshold wins at its number; zero disables', () => {
    expect(escalate(5, { ...cfg, warn_ban_at: 5 })).toEqual({ action: 'ban' });
    expect(escalate(3, { warn_mute_at: 0, warn_ban_at: 0 })).toBeNull();
  });
  test('mute length is capped at 28 days', () => {
    expect(escalate(1, { warn_mute_at: 1, warn_mute_min: 999999 }).seconds).toBe(MAX_TIMEOUT_S);
  });
});

describe('memoryStore', () => {
  test('case numbers count per server', async () => {
    const s = memoryStore();
    expect((await s.addCase('g1', { userId: 'u', modId: 'm', action: 'warn' })).case_no).toBe(1);
    expect((await s.addCase('g1', { userId: 'u', modId: 'm', action: 'kick' })).case_no).toBe(2);
    expect((await s.addCase('g2', { userId: 'u', modId: 'm', action: 'ban' })).case_no).toBe(1);
    expect((await s.listCases('g1', { userId: 'u' })).map((c) => c.case_no)).toEqual([2, 1]);
  });
  test('warnings: count, remove one, remove all', async () => {
    const s = memoryStore();
    for (let k = 0; k < 3; k++) await s.addCase('g', { userId: 'u', modId: 'm', action: 'warn' });
    await s.addCase('g', { userId: 'u', modId: 'm', action: 'kick' });
    expect(await s.countWarns('g', 'u')).toBe(3);
    expect(await s.deactivate('g', 2)).toBe(true);
    expect(await s.deactivate('g', 2)).toBe(false);
    expect(await s.deactivate('g', 4)).toBe(false); // a kick is not a warning
    expect(await s.countWarns('g', 'u')).toBe(2);
    expect(await s.clearWarns('g', 'u')).toBe(2);
    expect(await s.countWarns('g', 'u')).toBe(0);
  });
  test('config defaults and patches', async () => {
    const s = memoryStore();
    expect((await s.cfg('g')).warn_mute_at).toBe(3);
    await s.setCfg('g', { log_channel: 'c1', warn_ban_at: 5 });
    expect(await s.cfg('g')).toMatchObject({ log_channel: 'c1', warn_ban_at: 5, dm_users: true });
  });
  test('temporary ban tasks', async () => {
    const s = memoryStore();
    await s.addTask('g', 'u', 1000); await s.addTask('g', 'v', 9e12);
    const due = await s.dueTasks(5000);
    expect(due.map((x) => x.user_id)).toEqual(['u']);
    await s.doneTask(due[0].id);
    expect(await s.dueTasks(5000)).toEqual([]);
    await s.dropTasks('g', 'v');
    expect(await s.dueTasks(9e12 + 1)).toEqual([]);
  });
});
