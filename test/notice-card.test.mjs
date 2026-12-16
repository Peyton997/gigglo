import { describe, expect, test } from 'bun:test';
import { drawNoticeCard, NOTICE_CARD } from '../notice-card.mjs';

const dims = (png) => { const v = new DataView(png.buffer, png.byteOffset); return [v.getUint32(16), v.getUint32(20)]; };
const topics = (on) => ['Attacks & panic', 'Bots & permissions', 'Raids & risky accounts', 'Scams & files', 'Backups & health'].map((label, i) => ({ label, on: on[i] }));
const base = {
  kicker: 'OWNER ALERTS', headline: 'Security alerts, your way', sub: 'Delivered to you by direct message', guildName: 'Gigglo HQ',
  status: { state: 'on', label: 'ON' }, levelsLabel: 'DETAIL', levels: ['Mini', 'Medium', 'Full'].map((label, i) => ({ label, active: i === 1 })),
  topicsLabel: 'ALERTS FOR', topics: topics([1, 1, 1, 1, 1]),
};

describe('drawNoticeCard', () => {
  test('draws a PNG of the fixed size and changes with state, level and topics', async () => {
    const seen = new Set();
    for (const d of [base, { ...base, status: { state: 'wait', label: 'WAITING' } }, { ...base, status: { state: 'off', label: 'OFF' } },
      { ...base, levels: base.levels.map((l, i) => ({ ...l, active: i === 2 })) }, { ...base, topics: topics([1, 0, 1, 0, 0]) }]) {
      const png = await drawNoticeCard(d);
      expect([...png.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
      expect(dims(png)).toEqual([NOTICE_CARD.W, NOTICE_CARD.H]);
      seen.add(Buffer.from(png).toString('base64'));
    }
    expect(seen.size).toBe(5);
  });

  test('copes with Turkish text, very long names, junk and missing fields', async () => {
    const tr = await drawNoticeCard({ ...base, kicker: 'SAHİP UYARILARI', headline: 'Güvenlik uyarıları, senin tarzında', sub: 'Doğrudan mesaj olarak sana gelir', levels: ['Mini', 'Orta', 'Tam izah'].map((label, i) => ({ label, active: i === 0 })) });
    expect(tr.length).toBeGreaterThan(1000);
    const odd = await drawNoticeCard({ headline: '😀'.repeat(80), guildName: '\u0000\n\t'.repeat(40), status: { state: 'nope', label: 'x'.repeat(100) }, levels: [{ label: 'y'.repeat(80), active: true }], topics: Array.from({ length: 12 }, (_, i) => ({ label: `topic ${i}`.repeat(9), on: i % 2 === 0 })) });
    expect(odd.length).toBeGreaterThan(1000);
    expect((await drawNoticeCard({})).length).toBeGreaterThan(1000);
  });
});
