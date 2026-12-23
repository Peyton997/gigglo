// Run: bun test test/command-limit.test.mjs
// Set TEST_DATABASE_URL to a throwaway PostgreSQL to also start the whole bot (Discord stubbed) and count its commands.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { capCommands, LIMITS } from '../command-limit.mjs';

const cmds = (n, type = 1) => Array.from({ length: n }, (_, k) => ({ name: `c${type}-${k}`, type }));
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('command limit', () => {
  test('a list inside the limits is left alone', () => {
    const list = [...cmds(100), ...cmds(3, 3)];
    expect(capCommands(list, () => { throw new Error('nothing to report'); })).toEqual(list);
  });

  test('small extras go first, and it says which', () => {
    const said = [];
    const list = [{ name: 'fight' }, ...cmds(100), ...cmds(2, 2)];
    const out = capCommands(list, (m) => said.push(m));
    expect(out.length).toBe(102);
    expect(out.some((c) => c.name === 'fight')).toBe(false);
    expect(said[0]).toContain('fight');
    expect(capCommands(cmds(103), () => {}).length).toBe(LIMITS[1]);
    expect(capCommands(cmds(17, 2), () => {}).length).toBe(LIMITS[2]);
  });

  test('registration goes through the guard', () => {
    expect(read('bot.tsx')).toContain('(globalThis.__capCmds||(x=>x))(a?i:[...i,...s])');
    expect(read('app.ts')).toContain('__capCmds');
  });

  test.skipIf(!process.env.TEST_DATABASE_URL)('the whole bot stays inside the limit and registers /roles', () => {
    const run = Bun.spawnSync(['bun', 'test/helpers/register-dry-run.mjs'], {
      cwd: new URL('..', import.meta.url).pathname,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, DISCORD_TOKEN: 'test', CLIENT_ID: '100000000000000000', DATABASE_URL: process.env.TEST_DATABASE_URL, PORT: '4299', WEBSITE: '0' },
    });
    const out = run.stdout.toString() + run.stderr.toString();
    expect(out).not.toContain('NOT registered');
    expect(out).not.toContain('load failed');
    const list = JSON.parse(/^COMMANDS (.*)$/m.exec(out)[1]);
    expect(list.filter((c) => c.type === 1).length).toBeLessThanOrEqual(LIMITS[1]);
    expect(list.map((c) => c.name)).toContain('roles');
  }, 60_000);
});
