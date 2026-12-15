import { describe, expect, test } from 'bun:test';
import { drawVoiceHelpCard, VOICE_HELP_CARD } from '../voice-help-card.mjs';

const dims = (png) => { const v = new DataView(png.buffer, png.byteOffset); return [v.getUint32(16), v.getUint32(20)]; };
const tiles = [{ title: 'Levels', sub: 'XP' }, { title: 'Streaks', sub: 'Daily' }, { title: 'Quests', sub: 'Rewards' }, { title: 'Clan wars', sub: 'Duels' }];

describe('drawVoiceHelpCard', () => {
  test('draws a 1200x372 PNG that changes with its text', async () => {
    const a = await drawVoiceHelpCard({ kicker: 'VOICE ARENA', headline: 'Talk. Level up. Win.', sub: 'Every minute counts.', tiles });
    const b = await drawVoiceHelpCard({ kicker: 'VOICE ARENA', headline: 'Konuş. Seviye atla. Kazan.', sub: 'Her dakika sayılır.', tiles });
    expect([...a.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    expect(dims(a)).toEqual([VOICE_HELP_CARD.W, VOICE_HELP_CARD.H]);
    expect(Buffer.compare(a, b)).not.toBe(0);
  });
  test('copes with very long text, junk and missing fields', async () => {
    const long = await drawVoiceHelpCard({ kicker: 'x'.repeat(100), headline: 'Ş'.repeat(200), sub: '😀'.repeat(80), tiles: Array.from({ length: 9 }, () => ({ title: 'T'.repeat(60), sub: 'S'.repeat(90) })) });
    expect(long.length).toBeGreaterThan(1000);
    expect((await drawVoiceHelpCard({})).length).toBeGreaterThan(1000);
    expect((await drawVoiceHelpCard({ tiles: [null].map(() => ({})) })).length).toBeGreaterThan(1000);
  });
});
