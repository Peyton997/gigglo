import { describe, expect, test } from 'bun:test';
import { drawExemptCard, EXEMPT_CARD } from '../exempt-card.mjs';

const dims = (png) => { const v = new DataView(png.buffer, png.byteOffset); return [v.getUint32(16), v.getUint32(20)]; };
const tiles = (n) => ['roles', 'channels', 'links', 'files', 'trusted'].map((key, i) => ({ key, label: key, count: n[i] }));
const base = { kicker: 'EXEMPTIONS', headline: 'Who skips which filter', sub: 'Roles, channels, links and files you let through', guildName: 'Gigglo HQ', tiles: tiles([2, 1, 3, 0, 4]), always: 'Scam links, executable files and leaked tokens are always caught' };

describe('drawExemptCard', () => {
  test('draws a PNG of the fixed size and changes with the counts', async () => {
    const seen = new Set();
    for (const d of [base, { ...base, tiles: tiles([0, 0, 0, 0, 0]) }, { ...base, tiles: tiles([1, 0, 0, 0, 0]) }, { ...base, tiles: tiles([0, 0, 0, 5, 0]) }]) {
      const png = await drawExemptCard(d);
      expect([...png.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
      expect(dims(png)).toEqual([EXEMPT_CARD.W, EXEMPT_CARD.H]);
      seen.add(Buffer.from(png).toString('base64'));
    }
    expect(seen.size).toBe(4);
  });

  test('copes with Turkish text, long names, junk and missing fields', async () => {
    const tr = await drawExemptCard({ ...base, kicker: 'MUAFİYETLER', headline: 'Kim hangi filtreden muaf', sub: 'İzin verdiğin roller, kanallar, linkler ve dosyalar', always: 'Dolandırıcı linkler, çalıştırılabilir dosyalar ve sızan anahtarlar her zaman yakalanır' });
    expect(tr.length).toBeGreaterThan(1000);
    const odd = await drawExemptCard({ headline: '😀'.repeat(80), guildName: '\u0000\n\t'.repeat(40), tiles: [{ key: 'roles', label: 'x'.repeat(90), count: 'abc' }, { key: 'files', count: 1e9 }, { key: 'nope', count: 2 }] });
    expect(odd.length).toBeGreaterThan(1000);
    expect((await drawExemptCard({})).length).toBeGreaterThan(1000);
  });
});
