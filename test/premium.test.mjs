import { describe, expect, test } from 'bun:test';
import { FEATURES, install, memoryStore, t } from '../premium.mjs';

function setup(on = false) {
  const settings = { premium_enabled: on, language: 'en' };
  let cmd;
  const G = {
    CATEGORIES: {}, SETTINGS: [], byKey: {}, tup: (en, tr) => ({ en, tr }),
    get: async (_g, k) => settings[k], def: (c) => { cmd = c; },
  };
  return { G, settings, get cmd() { return cmd; } };
}
const slash = (sub, opts = {}, uid = 'owner') => {
  const out = { replies: [] };
  return { out, guildId: 'g1', user: { id: uid }, options: { getSubcommand: () => sub, getString: (n) => opts[n] ?? null, getInteger: (n) => opts[n] ?? null }, reply: async (p) => { out.replies.push(p); } };
};

describe('premium', () => {
  test('registers the owner switch OFF by default', async () => {
    const s = setup();
    await install(s.G, { store: memoryStore(), owners: () => ['owner'] });
    expect(s.G.byKey.premium_enabled.default).toBe(false);
    expect(s.G.byKey.premium_enabled.scope).toBe('global');
    expect(s.G.CATEGORIES.premium).toBeTruthy();
  });
  test('switch OFF: everyone gets the premium value', async () => {
    const s = setup(false);
    const p = await install(s.G, { store: memoryStore(), owners: () => ['owner'] });
    expect(await p.value('free-guild', 'voice_reward_roles')).toBe(FEATURES.voice_reward_roles.premium);
    expect(await p.has('free-guild', 'voice_extra_quests')).toBe(true);
  });
  test('switch ON: free servers get free values, premium servers premium values', async () => {
    const s = setup(true);
    const store = memoryStore();
    const p = await install(s.G, { store, owners: () => ['owner'] });
    expect(await p.value('g1', 'voice_reward_roles')).toBe(3);
    expect(await p.has('g1', 'voice_drop_custom')).toBe(false);
    await store.set('g1', 'premium', null, '');
    p.forget('g1');
    expect(await p.value('g1', 'voice_reward_roles')).toBe(25);
    expect(await p.has('g1', 'voice_happy_schedule')).toBe(true);
  });
  test('expired premium counts as free', async () => {
    const s = setup(true);
    const store = memoryStore();
    const p = await install(s.G, { store, owners: () => ['owner'] });
    await store.set('g2', 'premium', new Date(Date.now() - 1000), '');
    expect(await p.tier('g2')).toBe('free');
  });
  test('unknown feature throws', async () => {
    const s = setup();
    const p = await install(s.G, { store: memoryStore(), owners: () => ['owner'] });
    await expect(p.value('g', 'nope')).rejects.toThrow();
  });
  test('/premium grant, list and revoke are owner only', async () => {
    const s = setup(true);
    const store = memoryStore();
    const p = await install(s.G, { store, owners: () => ['owner'] });
    const denied = slash('grant', { server_id: '123456789012345678' }, 'someone');
    await s.cmd.execute(denied);
    expect(denied.out.replies[0].content).toBe(t('en', 'owner_only'));
    const bad = slash('grant', { server_id: 'abc' });
    await s.cmd.execute(bad);
    expect(bad.out.replies[0].content).toBe(t('en', 'bad_id'));
    await s.cmd.execute(slash('grant', { server_id: '123456789012345678', days: 30, note: 'paid' }));
    expect(await p.tier('123456789012345678')).toBe('premium');
    const l = slash('list'); await s.cmd.execute(l);
    expect(l.out.replies[0].content).toContain('123456789012345678');
    await s.cmd.execute(slash('revoke', { server_id: '123456789012345678' }));
    expect(await p.tier('123456789012345678')).toBe('free');
  });
  test('/premium status tells the truth about the switch', async () => {
    const s = setup(false);
    await install(s.G, { store: memoryStore(), owners: () => ['owner'] });
    const i = slash('status', {}, 'anyone'); await s.cmd.execute(i);
    expect(i.out.replies[0].content).toContain('free for everyone');
    expect(i.out.replies[0].content).toContain('Scheduled daily happy hour');
  });
});
