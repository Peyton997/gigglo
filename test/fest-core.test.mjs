import { describe, expect, test } from 'bun:test';
import * as C from '../fest-core.mjs';
import { LINES, TEXT, t } from '../fest-text.mjs';
import { readFileSync } from 'node:fs';

const at = (iso) => Date.parse(iso);

describe('season and days', () => {
  test('day keys follow the server clock', () => {
    expect(C.dayKey(at('2026-12-31T21:30:00Z'), 3)).toBe('2027-01-01');
    expect(C.dayKey(at('2026-12-31T21:30:00Z'), 0)).toBe('2026-12-31');
    expect(C.dayKey(at('2026-12-31T21:30:00Z'), -5)).toBe('2026-12-31');
  });
  test('season runs Dec 1 – Jan 10', () => {
    expect(C.inSeason(at('2026-11-30T20:59:00Z'), 3, '')).toBe(false);
    expect(C.inSeason(at('2026-11-30T21:00:00Z'), 3, '')).toBe(true);
    expect(C.inSeason(at('2027-01-10T20:59:00Z'), 3, '')).toBe(true);
    expect(C.inSeason(at('2027-01-10T21:00:00Z'), 3, '')).toBe(false);
    expect(C.inSeason(at('2027-03-01T00:00:00Z'), 3, 'on')).toBe(true);
    expect(C.inSeason(at('2026-12-10T00:00:00Z'), 3, 'off')).toBe(false);
  });
  test('new year starts at local midnight', () => {
    expect(C.newYearAt(3)).toBe(at('2026-12-31T21:00:00Z'));
    expect(C.newYearAt(4)).toBe(at('2026-12-31T20:00:00Z'));
    expect(C.newYearAt(0)).toBe(at('2027-01-01T00:00:00Z'));
  });
  test('advent doors: 1..31 in December, 32 on Jan 1, nothing else', () => {
    expect(C.doorOf('2026-12-01')).toBe(1);
    expect(C.doorOf('2026-12-31')).toBe(31);
    expect(C.doorOf('2027-01-01')).toBe(32);
    expect(C.doorOf('2027-01-02')).toBe(0);
    expect(C.doorOf('2026-11-30')).toBe(0);
  });
});

describe('festival level', () => {
  test('level 1 needs 100 SP and every level asks a bit more', () => {
    expect(C.spFor(0)).toBe(0);
    expect(C.spFor(1)).toBe(100);
    expect(C.spFor(2)).toBe(225);
    let prev = 0;
    for (let l = 1; l <= C.MAX_LEVEL; l++) { expect(C.spFor(l) - prev).toBe(100 + 25 * (l - 1)); prev = C.spFor(l); }
  });
  test('levelOf is the inverse of spFor and stops at the cap', () => {
    for (let l = 0; l <= C.MAX_LEVEL; l++) { expect(C.levelOf(C.spFor(l))).toBe(l); if (l) expect(C.levelOf(C.spFor(l) - 1)).toBe(l - 1); }
    expect(C.levelOf(10 ** 9)).toBe(C.MAX_LEVEL);
  });
  test('progress reports the way to the next level', () => {
    const p = C.progress(150);
    expect(p.level).toBe(1); expect(p.into).toBe(50); expect(p.need).toBe(125); expect(p.frac).toBeCloseTo(0.4);
    expect(C.progress(10 ** 9).max).toBe(true);
    expect(C.progress(0).level).toBe(0);
  });
  test('titles get better with the level, in both languages', () => {
    expect(C.titleOf(0, 'en').name).toBe('Cold Visitor');
    expect(C.titleOf(1, 'tr').name).toBe('Kar Tanesi');
    expect(C.titleOf(24, 'en').name).toBe('Reindeer');
    expect(C.titleOf(40, 'en').name).toBe('New Year Legend');
    expect(TITLES_SORTED()).toBe(true);
  });
  test('level-up coins grow with the level', () => { expect(C.levelCoins(1)).toBe(50); expect(C.levelCoins(10)).toBe(500); });
});
const TITLES_SORTED = () => C.TITLES.every((x, k) => k === 0 || x[0] > C.TITLES[k - 1][0]);

describe('advent', () => {
  test('big days pay more', () => {
    expect(C.adventReward(1)).toEqual({ coins: 120, sp: 44, big: false });
    expect(C.adventReward(24).big).toBe(true);
    expect(C.adventReward(25).coins).toBe((100 + 20 * 25) * 3);
    expect(C.adventReward(32).sp).toBe((40 + 4 * 32) * 5);
    for (let d = 2; d <= 31; d++) if (!C.adventReward(d).big && !C.adventReward(d - 1).big) expect(C.adventReward(d).coins).toBeGreaterThan(C.adventReward(d - 1).coins);
  });
  test('streak bonus starts at 3 days and is capped', () => {
    expect(C.adventStreakBonus(2)).toEqual({ coins: 0, sp: 0 });
    expect(C.adventStreakBonus(3)).toEqual({ coins: 75, sp: 24 });
    expect(C.adventStreakBonus(100)).toEqual({ coins: 500, sp: 150 });
  });
});

describe('daily quests', () => {
  test('three different quests, chat always one, same for everybody on a day', () => {
    for (let d = 1; d <= 31; d++) {
      const day = `2026-12-${String(d).padStart(2, '0')}`;
      const q = C.dailyQuests(day);
      expect(q).toHaveLength(3);
      expect(new Set(q).size).toBe(3);
      expect(q[0]).toBe('chat');
      expect(C.dailyQuests(day)).toEqual(q);
      for (const k of q) expect(C.QUESTS[k]).toBeTruthy();
    }
  });
  test('over the season every quest shows up', () => {
    const seen = new Set();
    for (let d = 1; d <= 31; d++) for (const k of C.dailyQuests(`2026-12-${String(d).padStart(2, '0')}`)) seen.add(k);
    expect([...seen].sort()).toEqual(Object.keys(C.QUESTS).sort());
  });
});

describe('snowballs and drops', () => {
  test('outcomes follow the odds and cover everything', () => {
    const n = 10000, c = {};
    for (let k = 0; k < n; k++) { const o = C.throwOutcome(() => (k + 0.5) / n); c[o] = (c[o] || 0) + 1; }
    expect(c.hit / n).toBeCloseTo(0.52, 2);
    expect(c.crit / n).toBeCloseTo(0.1, 2);
    expect(c.miss / n).toBeCloseTo(0.18, 2);
    expect(c.dodge / n).toBeCloseTo(0.1, 2);
    expect(c.boomerang / n).toBeCloseTo(0.06, 2);
    expect(c.grinch / n).toBeCloseTo(0.04, 2);
    expect(Object.keys(C.SNOW_SP).sort()).toEqual(Object.keys(c).sort());
  });
  test('drop rarity and sizes', () => {
    expect(C.rollDrop(() => 0.5).rarity).toBe('common');
    expect(C.rollDrop(() => 0.1).rarity).toBe('rare');
    expect(C.rollDrop(() => 0.01).rarity).toBe('legendary');
    for (let k = 0; k < 200; k++) { const d = C.rollDrop(() => Math.random()); expect(d.coins).toBeGreaterThanOrEqual(30); expect(d.coins).toBeLessThanOrEqual(1000); }
  });
  test('next drop is about 40 minutes away, never exactly the same', () => {
    const lo = C.nextDropAt(0, 40, () => 0), hi = C.nextDropAt(0, 40, () => 1);
    expect(lo).toBe(40 * 60_000 * 0.75); expect(hi).toBe(40 * 60_000 * 1.25);
  });
});

describe('giant snowman', () => {
  test('stages are in order and rewards grow', () => {
    for (let k = 1; k < C.SNOWMAN.length; k++) { expect(C.SNOWMAN[k].snow).toBeGreaterThan(C.SNOWMAN[k - 1].snow); expect(C.SNOWMAN[k].coins).toBeGreaterThan(C.SNOWMAN[k - 1].coins); }
  });
  test('10 SP make 1 snow', () => {
    expect(C.snowOf(99)).toBe(9); expect(C.snowOf(1000)).toBe(100);
    expect(C.stagesDone(99)).toBe(0); expect(C.stagesDone(100)).toBe(1); expect(C.stagesDone(10 ** 6)).toBe(C.SNOWMAN.length);
    expect(C.nextStage(100).snow).toBe(300); expect(C.nextStage(10 ** 6)).toBeNull();
  });
});

describe('texts', () => {
  const vars = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  test('English and Turkish have the same keys and the same placeholders', () => {
    expect(Object.keys(TEXT.tr).sort()).toEqual(Object.keys(TEXT.en).sort());
    for (const k of Object.keys(TEXT.en)) expect([k, vars(TEXT.tr[k])]).toEqual([k, vars(TEXT.en[k])]);
  });
  test('snowball lines exist for every outcome in both languages and name a player', () => {
    for (const lang of ['en', 'tr']) for (const k of Object.keys(C.SNOW_SP)) {
      expect(LINES[lang][k].length).toBeGreaterThanOrEqual(3);
      for (const l of LINES[lang][k]) expect(/\{[ab]\}/.test(l)).toBe(true);
    }
    for (const k of ['hit', 'crit', 'miss', 'dodge']) for (const l of LINES.en[k]) expect(l.includes('{b}')).toBe(true);
  });
  test('every key used in the code exists', () => {
    const src = readFileSync(new URL('../fest.mjs', import.meta.url), 'utf8');
    const used = new Set([...src.matchAll(/\bt\([\w.']+,\s*'([a-z_0-9]+)'/g)].map((m) => m[1]));
    for (const k of ['set_drop_ok', 'set_drop_fail', 'tab_sp', 'tab_team', 'tab_snow', 'tab_gift', 'q_chat', 'q_snow', 'q_drop', 'q_advent', 'q_wish', 'q_gift']) used.add(k);
    expect(used.size).toBeGreaterThan(60);
    for (const k of used) expect([k, k in TEXT.en]).toEqual([k, true]);
  });
  test('t fills placeholders and falls back to English', () => {
    expect(t('en', 'adv_open', { door: 7 })).toBe('Open door 7');
    expect(t('tr', 'adv_open', { door: 7 })).toBe('7. kapıyı aç');
    expect(t('xx', 'back')).toBe('Back');
  });
});
