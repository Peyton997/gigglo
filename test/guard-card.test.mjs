import { describe, expect, test } from 'bun:test';
import { drawGuardCard, GUARD_CARD } from '../guard-card.mjs';

const dims = (png) => { const v = new DataView(png.buffer, png.byteOffset); return [v.getUint32(16), v.getUint32(20)]; };
const steps = (n) => ['Protection level', 'Alert channel', 'Core protections', 'Chat filters', 'Backups', 'Health check'].map((label, i) => ({ label, done: i < n }));
const base = {
  score: 74, grade: 'medium', headline: 'Getting there', sub: '3 of 6 setup steps done', kicker: 'GUARD SETUP', scoreLabel: 'SECURITY SCORE',
  levelLabel: 'PROTECTION LEVEL', level: 'Balanced', guildName: 'Gigglo HQ', steps: steps(3),
};

describe('drawGuardCard', () => {
  test('draws a 1200x500 PNG for every grade and every amount of finished steps', async () => {
    const seen = new Set();
    for (const [grade, score, n] of [['weak', 12, 0], ['medium', 60, 3], ['good', 80, 5], ['strong', 100, 6]]) {
      const png = await drawGuardCard({ ...base, grade, score, steps: steps(n) });
      expect([...png.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
      expect(dims(png)).toEqual([GUARD_CARD.W, GUARD_CARD.H]);
      seen.add(Buffer.from(png).toString('base64'));
    }
    expect(seen.size).toBe(4); // the picture really changes with the data
  });

  test('copes with Turkish words, very long names, emoji, junk numbers and missing fields', async () => {
    const tr = await drawGuardCard({ ...base, headline: 'İlgi bekliyor', sub: '6 adımın 2 tanesi tamam', kicker: 'GUARD KURULUMU', scoreLabel: 'GÜVENLİK PUANI', levelLabel: 'KORUMA SEVİYESİ', level: 'Hafif', guildName: 'Çok uzun bir sunucu adı şğüöçı '.repeat(4), steps: [{ label: 'Sohbet filtreleri', done: true }, { label: 'Sağlık kontrolü', done: false }] });
    expect(tr.length).toBeGreaterThan(1000);
    const odd = await drawGuardCard({ score: 'abc', grade: 'nope', headline: '😀'.repeat(60), guildName: '\u0000\n\t', steps: Array.from({ length: 12 }, (_, i) => ({ label: `x${i}`.repeat(30), done: i % 2 === 0 })) });
    expect(odd.length).toBeGreaterThan(1000);
    expect((await drawGuardCard({ score: 9999, grade: 'strong', steps: [] })).length).toBeGreaterThan(1000);
    expect((await drawGuardCard({ score: -50, grade: 'weak' })).length).toBeGreaterThan(1000);
  });
});
