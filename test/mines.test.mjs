import { describe, expect, test } from 'bun:test';
import { EmbedBuilder } from 'discord.js';
import {
  SIZES, EDGE, MAX_MULT, multiplier, newBoard, minMines, maxMines, payoutOf, install, memoryStore, render, t,
} from '../mines.mjs';

/* ---- fakes ---- */
function setup({ rngSeq, balance = 1000, lang = 'en' } = {}) {
  const handlers = {};
  const wallet = { balance };
  const edits = [];
  const client = {
    on: (ev, fn) => { handlers[ev] = fn; },
    channels: { fetch: async () => ({ messages: { fetch: async () => ({ edit: async (p) => { edits.push(p); } }) } }) },
  };
  let cmd;
  const G = {
    client,
    def: (c) => { cmd = c; },
    embed: async () => new EmbedBuilder(),
    money: async (_g, n) => `$${n}`,
    get: async () => lang,
    bet: async (i) => { const b = i.options.getInteger('bet'); if (wallet.balance < b) return { ok: false, error: 'broke' }; wallet.balance -= b; return { ok: true, bet: b }; },
    pay: async (_g, _u, n) => { wallet.balance += n; return { balance: wallet.balance }; },
    xp: async () => {},
  };
  let k = 0;
  const rng = rngSeq ? () => rngSeq[k++ % rngSeq.length] : Math.random;
  return { G, handlers, wallet, edits, get cmd() { return cmd; }, rng };
}
const slash = (opts = {}, uid = 'u1') => {
  const calls = { replies: [] };
  return {
    guildId: 'g1', channelId: 'c1', user: { id: uid },
    options: { getInteger: (n) => opts[n] ?? null, getString: (n) => opts[n] ?? null },
    deferReply: async () => { calls.deferred = true; },
    editReply: async (p) => { calls.replies.push(p); return { id: 'm1', channelId: 'c1' }; },
    deleteReply: async () => { calls.deleted = true; },
    followUp: async (p) => { calls.replies.push(p); },
    fetchReply: async () => ({ id: 'm1', channelId: 'c1' }), calls,
  };
};
const click = (customId, uid = 'u1') => {
  const calls = { updates: [], replies: [], editReplies: [] };
  return {
    customId, user: { id: uid }, guildId: 'g1', isButton: () => true, replied: false, deferred: false,
    update: async (p) => { calls.updates.push(p); }, reply: async (p) => { calls.replies.push(p); }, followUp: async (p) => { calls.replies.push(p); },
    editReply: async (p) => { calls.updates.push(p); }, deferUpdate: async () => { calls.deferred = true; }, calls,
  };
};
const startGame = async (s, opts = { bet: 100 }) => {
  const i = slash(opts);
  await s.cmd.execute(i);
  const rows = i.calls.replies[0].components;
  const id = rows[0].components[0].data.custom_id.split(':')[1];
  return { i, id, rows };
};

describe('rules', () => {
  test('multiplier follows the fair odds minus the edge', () => {
    expect(multiplier(9, 2, 0)).toBe(1);
    expect(multiplier(9, 2, 1)).toBeCloseTo((9 / 7) * (1 - EDGE), 6);
    expect(multiplier(9, 2, 2)).toBeCloseTo((9 / 7) * (8 / 6) * (1 - EDGE), 6);
    expect(multiplier(20, 6, 14)).toBe(MAX_MULT);
  });
  test('every size has valid default and range', () => {
    for (const s of Object.values(SIZES)) {
      expect(s.mines).toBeGreaterThanOrEqual(minMines(s));
      expect(s.mines).toBeLessThanOrEqual(maxMines(s));
      expect(s.rows).toBeLessThanOrEqual(4); // + cash-out row = at most 5 rows
      expect(s.cols).toBeLessThanOrEqual(5);
    }
    expect(SIZES.classic.rows * SIZES.classic.cols).toBe(9);
  });
  test('first cash-out is never below the bet; EV stays under 1', () => {
    for (const s of Object.values(SIZES)) {
      for (let m = minMines(s); m <= maxMines(s); m++) {
        const total = s.rows * s.cols;
        const g = { bet: 100, rows: s.rows, cols: s.cols, mines: m, revealed: [0], gold: -1 };
        expect(payoutOf(g)).toBeGreaterThanOrEqual(100);
        // each step: P(survive) * multiplier = 1 - edge (before the gold bonus)
        for (let k = 1; k <= total - m; k++) {
          let p = 1; for (let i = 0; i < k; i++) p *= (total - m - i) / (total - i);
          const mult = multiplier(total, m, k);
          if (mult < MAX_MULT) expect(p * mult).toBeCloseTo(1 - EDGE, 6);
          else expect(p * mult).toBeLessThanOrEqual(1 - EDGE + 1e-9);
        }
      }
    }
  });
  test('newBoard: exact mine count, unique, gold is a safe tile', () => {
    for (let n = 0; n < 300; n++) {
      const b = newBoard({ rows: 4, cols: 5, mines: 6 });
      expect(new Set(b.mineSet).size).toBe(6);
      expect(b.mineSet.every((x) => x >= 0 && x < 20)).toBe(true);
      if (b.gold >= 0) expect(b.mineSet.includes(b.gold)).toBe(false);
    }
  });
  test('gold appears roughly 10% of the time', () => {
    let gold = 0; for (let n = 0; n < 4000; n++) if (newBoard({ rows: 3, cols: 3, mines: 2 }).gold >= 0) gold++;
    expect(gold / 4000).toBeGreaterThan(0.07);
    expect(gold / 4000).toBeLessThan(0.13);
  });
});

describe('render', () => {
  test('fits Discord limits for every size', async () => {
    const s = setup();
    for (const [key, size] of Object.entries(SIZES)) {
      const { mineSet, gold } = newBoard({ ...size });
      const g = { id: 'abcd1234', guild_id: 'g1', user_id: 'u1', bet: 50, ...size, mineSet, gold, revealed: [], size_key: key };
      const p = await render(s.G, g, 'en');
      expect(p.components.length).toBeLessThanOrEqual(5);
      let buttons = 0;
      for (const r of p.components) { expect(r.components.length).toBeLessThanOrEqual(5); buttons += r.components.length; for (const c of r.components) expect(c.data.custom_id.length).toBeLessThanOrEqual(100); }
      expect(buttons).toBe(size.rows * size.cols + 1);
      expect(p.components.at(-1).components[0].data.disabled).toBe(true); // nothing to cash out yet
    }
  });
});

describe('game flow', () => {
  // rng: shuffle uses rng for each swap; use a deterministic board by reading the stored game instead.
  async function game(s, id) { return s.store.get(id); }

  test('start takes the bet, shows a 3×3 grid by default, only owner can click', async () => {
    const s = setup(); s.store = memoryStore(); await install(s.G, { store: s.store, sweepEvery: 1e9, animationMs: 0 });
    const { i, id, rows } = await startGame(s);
    expect(s.wallet.balance).toBe(900);
    expect(i.calls.deferred).toBe(true); // acknowledged before any database work
    expect(rows.length).toBe(4); // 3 tile rows + cash-out row
    expect(rows[0].components.length).toBe(3);
    const g = await game(s, id);
    expect(g.mines).toBe(2);
    const other = click(`mines:${id}:0`, 'u2'); await s.handlers.interactionCreate(other);
    expect(other.calls.replies[0].content).toContain('not your game');
    expect(other.calls.updates.length).toBe(0);
  });

  test('safe tile raises payout; cash out pays once', async () => {
    const s = setup(); s.store = memoryStore(); await install(s.G, { store: s.store, sweepEvery: 1e9, animationMs: 0 });
    const { id } = await startGame(s);
    const g = await game(s, id);
    const safe = [...Array(9).keys()].filter((x) => !g.mineSet.includes(x));
    const c1 = click(`mines:${id}:${safe[0]}`); await s.handlers.interactionCreate(c1);
    expect(c1.calls.updates.length).toBe(1);
    const cash = click(`mines:${id}:cash`); await s.handlers.interactionCreate(cash);
    const expected = Math.max(100, Math.floor(100 * multiplier(9, 2, 1, g.gold === safe[0] ? 1.5 : 1)));
    expect(s.wallet.balance).toBe(900 + expected);
    expect(cash.calls.updates[0].components.flatMap((r) => r.components).every((c) => c.data.disabled)).toBe(true);
    const again = click(`mines:${id}:cash`); await s.handlers.interactionCreate(again);
    expect(s.wallet.balance).toBe(900 + expected); // no double pay
    expect(again.calls.replies[0].content).toContain('ended');
  });

  test('mine ends the game with no payout, boom frame then full reveal', async () => {
    const s = setup(); s.store = memoryStore(); await install(s.G, { store: s.store, sweepEvery: 1e9, animationMs: 0 });
    const { id } = await startGame(s);
    const g = await game(s, id);
    const c = click(`mines:${id}:${g.mineSet[0]}`); await s.handlers.interactionCreate(c);
    expect(s.wallet.balance).toBe(900);
    expect(c.calls.updates.length).toBe(2); // boom frame, then full reveal
    const final = c.calls.updates[1].components.flatMap((r) => r.components);
    expect(final.filter((b) => b.data.emoji?.name === '💣' || b.data.emoji?.name === '💥').length).toBe(2);
    expect(await game(s, id)).toBeFalsy();
  });

  test('clearing every safe tile pays automatically', async () => {
    const s = setup(); s.store = memoryStore(); await install(s.G, { store: s.store, sweepEvery: 1e9, animationMs: 0 });
    const { id } = await startGame(s, { bet: 10, size: 'classic', mines: 5 });
    const g = await game(s, id);
    const safe = [...Array(9).keys()].filter((x) => !g.mineSet.includes(x));
    expect(safe.length).toBe(4);
    for (const x of safe) await s.handlers.interactionCreate(click(`mines:${id}:${x}`));
    expect(await game(s, id)).toBeFalsy();
    expect(s.wallet.balance).toBeGreaterThan(990); // bet 10 returned with profit
  });

  test('validation: mine range, one game at a time, insufficient funds', async () => {
    const s = setup({ balance: 150 }); s.store = memoryStore(); await install(s.G, { store: s.store, sweepEvery: 1e9, animationMs: 0 });
    const bad = slash({ bet: 10, size: 'hard', mines: 1 }); await s.cmd.execute(bad);
    expect(bad.calls.replies[0].content).toContain('2–9');
    expect(s.wallet.balance).toBe(150); // not charged
    await startGame(s, { bet: 100 });
    const second = slash({ bet: 10 }); await s.cmd.execute(second);
    expect(second.calls.replies[0].content).toContain('already');
    expect(s.wallet.balance).toBe(50);
  });

  test('idle games auto cash-out (or refund when nothing revealed) and edit the message', async () => {
    const s = setup(); s.store = memoryStore(); const m = await install(s.G, { store: s.store, sweepEvery: 1e9, animationMs: 0 });
    const { id } = await startGame(s);
    s.store._age(id, 120000);
    await m.sweep();
    expect(s.wallet.balance).toBe(1000); // refund
    expect(s.edits.length).toBe(1);
    const a = await startGame(s);
    const g = await game(s, a.id);
    const safe = [...Array(9).keys()].find((x) => !g.mineSet.includes(x));
    await s.handlers.interactionCreate(click(`mines:${a.id}:${safe}`));
    s.store._age(a.id, 120000);
    await m.sweep();
    expect(s.wallet.balance).toBeGreaterThan(1000);
    expect(s.edits.length).toBe(2);
  });

  test('Turkish texts', () => {
    expect(t('tr', 'cash_btn')).toBe('Çek');
    expect(t('en', 'cash_btn')).toBe('Cash Out');
    expect(t('az', 'cash_btn')).toBe('Cash Out');
  });
});
