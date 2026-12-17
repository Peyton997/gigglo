import { test, expect } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';

// bot.tsx is a bundle, so these are static checks on its source: they catch the mistakes that only show up
// in Discord (a command whose on/off setting does not exist throws "Unknown setting: x_enabled").
const src = readFileSync(new URL('../bot.tsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../app.ts', import.meta.url), 'utf8');

// Settings come from the game table ({id,name,cat,bet}) or from a direct I({key:"x_enabled"}) call.
const settingIds = new Set([
  ...[...src.matchAll(/\{id:"(\w+)",name:"[^"]+",cat:"\w+",bet:![01]/g)].map((m) => m[1]),
  ...[...src.matchAll(/key:"(\w+)_enabled"/g)].map((m) => m[1]),
]);

// Every command name defined with b({data:new w().setName(...)}) or by a loop over names.
function commandNames() {
  const names = [...src.matchAll(/b\(\{data:new w\(\)\.setName\("([\w-]+)"\)/g)].map((m) => m[1]);
  for (const m of src.matchAll(/for\(const k of\[([^\]]+)\]\)b\(\{data:new w\(\)\.setName\(k\)/g)) {
    names.push(...[...m[1].matchAll(/"([\w-]+)"/g)].map((x) => x[1]));
  }
  return names;
}

test('the settings list is found', () => {
  expect(settingIds.size).toBeGreaterThan(40);
  expect(settingIds.has('slap')).toBe(true);
});

test('every command that uses <name>_enabled has that setting', () => {
  const literal = [...src.matchAll(/enabledKey:"(\w+)_enabled"/g)].map((m) => m[1]);
  const loops = [];
  for (const m of src.matchAll(/for\(const k of\[([^\]]+)\]\)b\(\{[^]*?enabledKey:k\+"_enabled"/g)) {
    loops.push(...[...m[1].matchAll(/"([\w-]+)"/g)].map((x) => x[1]));
  }
  const missing = [...literal, ...loops].filter((n) => !settingIds.has(n));
  expect(missing).toEqual([]);
});

test('commands added by modules (root .mjs files) also have their <name>_enabled setting', () => {
  const root = new URL('../', import.meta.url);
  const missing = [];
  for (const f of readdirSync(root).filter((x) => x.endsWith('.mjs'))) {
    for (const m of readFileSync(new URL(f, root), 'utf8').matchAll(/enabledKey:\s*'(\w+)_enabled'/g)) if (!settingIds.has(m[1])) missing.push(`${f}:${m[1]}`);
  }
  expect(missing).toEqual([]);
});

test('no command name is defined twice', () => {
  const seen = new Set();
  const dup = commandNames().filter((n) => (seen.has(n) ? true : (seen.add(n), false)));
  expect(dup).toEqual([]);
});

test('the anime-GIF commands exist and are not switched off', () => {
  const names = new Set(commandNames());
  const disabled = (app.match(/__disabledCmds = \[([^\]]*)\]/s)?.[1] || '');
  for (const n of ['slap', 'hug', 'pat', 'kiss', 'kill', 'lick']) {
    expect(names.has(n)).toBe(true);
    expect(disabled.includes(`'${n}'`)).toBe(false);
  }
});
