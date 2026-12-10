import { describe, expect, test } from 'bun:test';
import { MessageFlags } from 'discord.js';
import { drawProfileCard, isWinter, profileReply } from '../profile-card.mjs';

const dims = (png) => { const v = new DataView(png.buffer, png.byteOffset); return [v.getUint32(16), v.getUint32(20)]; };
const data = { name: 'Aubi', xp: 1445, rank: 3, balance: 128450, streak: 9, lang: 'en' };

describe('season', () => {
  test('December and the first ten days of January are winter, the rest of the year is not', () => {
    expect(isWinter(new Date(2026, 11, 1), undefined)).toBe(true);
    expect(isWinter(new Date(2026, 11, 31), undefined)).toBe(true);
    expect(isWinter(new Date(2027, 0, 10), undefined)).toBe(true);
    expect(isWinter(new Date(2027, 0, 11), undefined)).toBe(false);
    expect(isWinter(new Date(2026, 5, 15), undefined)).toBe(false);
  });
  test('CARD_SEASON forces it either way', () => {
    expect(isWinter(new Date(2026, 5, 15), 'winter')).toBe(true);
    expect(isWinter(new Date(2026, 11, 20), 'off')).toBe(false);
  });
});

describe('drawProfileCard', () => {
  test('draws a 1000x440 PNG, with or without the winter touches, for both languages and odd data', async () => {
    const a = await drawProfileCard(data, { winter: true });
    const b = await drawProfileCard(data, { winter: false });
    expect([...a.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    expect(dims(a)).toEqual([1000, 440]);
    expect(Buffer.compare(a, b)).not.toBe(0);
    expect((await drawProfileCard({ ...data, lang: 'tr', rank: 1 }, { winter: false })).length).toBeGreaterThan(1000);
    // brand-new user, no avatar, absurd numbers, emoji name
    expect((await drawProfileCard({ name: '😀'.repeat(40), xp: 0, rank: undefined, balance: 10 ** 15, streak: undefined }, { winter: true })).length).toBeGreaterThan(1000);
  });
});

describe('profileReply', () => {
  test('is a V2 message holding just the image, with the PNG attached', async () => {
    const r = await profileReply({ ...data, avatarUrl: null }, { winter: false });
    expect(r.flags & MessageFlags.IsComponentsV2).toBe(MessageFlags.IsComponentsV2);
    expect(r.content).toBeUndefined();
    expect(r.embeds).toBeUndefined();
    const json = JSON.parse(JSON.stringify(r.components));
    expect(json[0].type).toBe(12); // media gallery
    expect(json[0].items[0].media.url).toBe('attachment://profile.png');
    expect(r.files.length).toBe(1);
  });
});
