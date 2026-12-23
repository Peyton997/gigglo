// Run: bun test test/site-status.test.mjs
import { describe, expect, test } from 'bun:test';
import { STEP_MS, pickStatus, statusConfig } from '../site-status.mjs';

const normals = [{ name: 'a', type: 0 }, { name: 'b', type: 3 }];

describe('website status', () => {
  test('defaults and settings', () => {
    expect(statusConfig({})).toEqual({ enabled: true, seconds: 300, text: '🎉 Our website is live! gigglo.onrender.com' });
    expect(statusConfig({ PUBLIC_URL: 'https://gigglo.example/x' }).text).toContain('gigglo.example');
    expect(statusConfig({ SITE_STATUS_TEXT: ' Hi\n' }).text).toBe('Hi');
    expect(statusConfig({ SITE_STATUS_SECONDS: '5' }).seconds).toBe(30);
    expect(statusConfig({ SITE_STATUS: '0' }).enabled).toBe(false);
    expect(statusConfig({ WEBSITE: '0' }).enabled).toBe(false);
  });
  test('it follows the normal statuses, lasts the configured time and never names the old partner', () => {
    const cfg = statusConfig({});
    expect(pickStatus(normals, 0, cfg).name).toBe('a');
    expect(pickStatus(normals, STEP_MS, cfg).name).toBe('b');
    expect(pickStatus(normals, 2 * STEP_MS, cfg)).toMatchObject({ type: 4, state: cfg.text, site: true });
    expect(pickStatus(normals, 2 * STEP_MS + 299_999, cfg).site).toBe(true);
    expect(pickStatus(normals, 2 * STEP_MS + 300_000, cfg).name).toBe('a');
    for (let t = 0; t < 360_000; t += 10_000) expect(JSON.stringify(pickStatus(normals, t, cfg))).not.toContain('Kafkaz');
  });
  test('switched off, only the normal statuses rotate', () => {
    for (let t = 0; t < 300_000; t += 7000) expect(pickStatus(normals, t, statusConfig({ SITE_STATUS: '0' })).site).toBeUndefined();
  });
});
