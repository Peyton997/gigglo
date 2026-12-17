import { describe, expect, test } from 'bun:test';
import { STEP_MS, partnerConfig, pickStatus, status } from '../partner.mjs';

const normals = [{ name: 'a', type: 3 }, { name: 'b', type: 2 }, { name: 'c', type: 0 }, { name: 'd', type: 3 }];
const cfg = partnerConfig({});

describe('partnerConfig', () => {
  test('defaults', () => { expect(cfg).toEqual({ enabled: true, seconds: 300, name: 'Kafkaz Shop', state: 'Rəsmi mağaza' }); });
  test('overrides, limits and off switch', () => {
    expect(partnerConfig({ PARTNER_STATUS_SECONDS: '5' }).seconds).toBe(30);
    expect(partnerConfig({ PARTNER_STATUS_SECONDS: '99999' }).seconds).toBe(3600);
    expect(partnerConfig({ PARTNER_STATUS_SECONDS: 'abc' }).seconds).toBe(300);
    expect(partnerConfig({ PARTNER_STATUS: '0' }).enabled).toBe(false);
    expect(partnerConfig({ PARTNER_STATUS_NAME: ' Shop\n' }).name).toBe('Shop');
    expect(partnerConfig({ PARTNER_STATUS_STATE: '' }).state).toBe('');
  });
});

describe('pickStatus', () => {
  const cycle = normals.length * STEP_MS + 300 * 1000;
  test('normal statuses keep their 30 s slots, in order', () => {
    expect(pickStatus(normals, 0, cfg).name).toBe('a');
    expect(pickStatus(normals, STEP_MS - 1, cfg).name).toBe('a');
    expect(pickStatus(normals, STEP_MS, cfg).name).toBe('b');
    expect(pickStatus(normals, 3 * STEP_MS, cfg).name).toBe('d');
  });
  test('the partner status follows and lasts the whole configured time', () => {
    const start = normals.length * STEP_MS;
    for (const off of [0, 1000, 150000, 299999]) {
      const s = pickStatus(normals, start + off, cfg);
      expect(s).toMatchObject({ name: 'Kafkaz Shop', type: 0, state: 'Rəsmi mağaza', partner: true });
    }
    expect(pickStatus(normals, start + 300000, cfg).name).toBe('a'); // next cycle
  });
  test('it repeats every cycle and the partner share is as configured', () => {
    expect(pickStatus(normals, 7 * cycle + 5, cfg).name).toBe('a');
    let partner = 0;
    for (let t = 0; t < cycle; t += 1000) if (pickStatus(normals, t, cfg).partner) partner++;
    expect(partner).toBe(300);
  });
  test('off: only the normal statuses', () => {
    const off = partnerConfig({ PARTNER_STATUS: '0' });
    for (let t = 0; t < cycle; t += 7000) expect(pickStatus(normals, t, off).partner).toBeUndefined();
  });
  test('no state line when it is empty; empty list does not crash', () => {
    const s = pickStatus(normals, normals.length * STEP_MS, partnerConfig({ PARTNER_STATUS_STATE: '' }));
    expect('state' in s).toBe(false);
    expect(pickStatus([], 0, partnerConfig({ PARTNER_STATUS: '0' })).name).toBe('Gigglo');
    expect(pickStatus([], 0, cfg).partner).toBe(true);
  });
  test('status() uses the environment', () => { expect(typeof status(normals, 0).name).toBe('string'); });
});
