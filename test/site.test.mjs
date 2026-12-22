// The website in site/: pages must be complete, load only their own files, obey the strict CSP (no inline script or style),
// use only icons that exist, and have a Turkish text for everything that has an English one.
import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { createDashboard, loadSite, memoryAudit, memorySessions } from '../dashboard.mjs';

const SITE = join(import.meta.dir, '..', 'site');
const read = (rel) => readFileSync(join(SITE, rel), 'utf8');
const walk = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const FILES = walk(SITE).map((p) => relative(SITE, p).split(sep).join('/'));
const PAGES = ['index.html', 'commands.html', 'dashboard.html'];
const JS = FILES.filter((f) => f.endsWith('.js'));
const CSS = FILES.filter((f) => f.endsWith('.css'));
const exists = (urlPath) => FILES.includes(urlPath.replace(/^\//, ''));

describe('pages', () => {
  for (const name of PAGES) {
    const html = read(name);
    test(`${name} is a complete page`, () => {
      expect(html.startsWith('<!doctype html>')).toBe(true);
      expect(html).toMatch(/<html lang="en">/);
      expect(html).toMatch(/<meta charset="utf-8">/i);
      expect(html).toMatch(/<meta name="viewport" content="width=device-width, initial-scale=1/);
      expect(html).toMatch(/<title[^>]*>[^<]{3,}<\/title>/);
      expect(html).toMatch(/<meta name="description" content="[^"]{20,}">/);
      expect(html).toMatch(/<meta name="theme-color"/);
    });
    test(`${name} has no inline script, style or event handler (the CSP forbids them)`, () => {
      expect(html).not.toMatch(/<script\b(?![^>]*\bsrc=)[^>]*>/i);
      expect(html).not.toMatch(/<style\b/i);
      expect(html).not.toMatch(/\sstyle\s*=/i);
      expect(html).not.toMatch(/\son[a-z]+\s*=/i);
      expect(html).not.toMatch(/javascript:/i);
    });
    test(`${name} loads nothing from other websites`, () => {
      expect(html).not.toMatch(/<(?:script|link|img|iframe|source|video|audio)\b[^>]*\b(?:src|href)="(?:https?:)?\/\//i);
    });
    test(`${name}: every local file it points to exists`, () => {
      const refs = [...html.matchAll(/\b(?:src|href)="(\/[^"#?]*)"/g)].map((m) => m[1]).filter((u) => u.startsWith('/assets/') || /^\/(favicon\.ico|site\.webmanifest|robots\.txt)$/.test(u));
      const meta = [...html.matchAll(/content="__ORIGIN__(\/assets\/[^"]+)"/g)].map((m) => m[1]);
      expect(refs.length + meta.length).toBeGreaterThan(0);
      for (const u of [...refs, ...meta]) expect([u, exists(u)]).toEqual([u, true]);
    });
  }
  test('pages link only to routes the server has', () => {
    const known = new Set(['/', '/commands', '/dashboard', '/login', '/invite', '/support', '/terms', '/privacy']);
    for (const name of PAGES) for (const m of read(name).matchAll(/\bhref="(\/[^"#?]*)"/g)) {
      const u = m[1];
      if (u.startsWith('/assets/') || /^\/(favicon\.ico|site\.webmanifest|robots\.txt)$/.test(u)) continue;
      expect([name, u, known.has(u)]).toEqual([name, u, true]);
    }
  });
});

describe('assets', () => {
  test('every file the stylesheets load exists, and nothing comes from outside', () => {
    for (const f of CSS) {
      const css = read(f);
      expect(css).not.toMatch(/@import/);
      for (const m of css.matchAll(/url\(\s*['"]?([^'")\s]+)/g)) {
        const u = m[1];
        if (u.startsWith('data:')) continue;
        expect([f, u, u.startsWith('/') && exists(u)]).toEqual([f, u, true]);
      }
    }
  });
  test('every script parses', () => {
    for (const f of JS) expect(() => new Function(read(f)), f).not.toThrow();
  });
  test('no script reaches out to other websites or writes markup from data', () => {
    for (const f of JS) {
      const js = read(f);
      expect([f, /\bfetch\(\s*['"`]https?:/.test(js)]).toEqual([f, false]);
      expect([f, /\.outerHTML\s*=|document\.write\(/.test(js)]).toEqual([f, false]);
    }
    // innerHTML is only allowed for the static icon set
    for (const f of JS.filter((x) => x !== 'assets/icons.js')) expect([f, /\.innerHTML\s*=/.test(read(f))]).toEqual([f, false]);
  });
  test('images stay small enough for a phone connection', () => {
    for (const f of FILES.filter((x) => /\.(png|jpe?g|webp)$/.test(x))) expect([f, statSync(join(SITE, f)).size < 600_000]).toEqual([f, true]);
    const total = FILES.reduce((n, f) => n + statSync(join(SITE, f)).size, 0);
    expect(total).toBeLessThan(3_500_000);
  });
  test('robots.txt keeps the panel and the API out of search results; the manifest is valid and its icons exist', () => {
    const robots = read('robots.txt');
    expect(robots).toMatch(/Disallow: \/dashboard/);
    expect(robots).toMatch(/Disallow: \/api\//);
    const manifest = JSON.parse(read('site.webmanifest'));
    expect(manifest.name).toBe('Gigglo');
    for (const i of manifest.icons) expect([i.src, exists(i.src)]).toEqual([i.src, true]);
  });
});

describe('icons', () => {
  const have = new Set([...read('assets/icons.js').matchAll(/^ {4}'([a-z0-9-]+)':/gm)].map((m) => m[1]));
  test('the icon set is not empty', () => expect(have.size).toBeGreaterThan(40));
  test('every icon the pages and scripts ask for exists', () => {
    const want = new Set();
    for (const p of PAGES) for (const m of read(p).matchAll(/data-icon="([a-z0-9-]+)"/g)) want.add(m[1]);
    for (const f of JS.filter((x) => x !== 'assets/icons.js')) for (const m of read(f).matchAll(/\b(?:icon|GIcons\.svg)\(\s*'([a-z0-9-]+)'/g)) want.add(m[1]);
    for (const m of readFileSync(join(SITE, '..', 'dashboard-modules.mjs'), 'utf8').matchAll(/\bicon: '([a-z0-9-]+)'/g)) want.add(m[1]);
    expect(want.size).toBeGreaterThan(20);
    expect([...want].filter((n) => !have.has(n))).toEqual([]);
  });
});

describe('translations', () => {
  // keys of every GI18n.add('tr', {...}) block in the scripts
  const trKeys = new Set();
  for (const f of JS) for (const block of read(f).matchAll(/GI18n\.add\('tr', \{([\s\S]*?)\n?\s*\}\);/g)) for (const k of block[1].matchAll(/'([A-Za-z0-9._-]+)'\s*:/g)) trKeys.add(k[1]);
  test('the Turkish dictionaries exist', () => expect(trKeys.size).toBeGreaterThan(80));
  test('everything marked data-i18n in the pages has a Turkish text', () => {
    const missing = [];
    for (const p of PAGES) {
      const html = read(p);
      for (const m of html.matchAll(/data-i18n="([^"]+)"/g)) if (!trKeys.has(m[1])) missing.push(`${p}: ${m[1]}`);
      for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) for (const pair of m[1].split(';')) { const k = pair.split(':')[1]; if (k && !trKeys.has(k)) missing.push(`${p}: ${k}`); }
    }
    expect(missing).toEqual([]);
  });
  test('the dashboard texts: every key has English and Turkish, with the same {placeholders}', () => {
    const src = read('assets/dashboard.js');
    const body = /const T = \{([\s\S]*?)\n  \};/.exec(src)[1];
    const T = new Function(`return ({${body}\n})`)();
    const keys = Object.keys(T);
    expect(keys.length).toBeGreaterThan(80);
    const slots = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    for (const k of keys) {
      const [en, tr] = T[k];
      expect([k, typeof en === 'string' && en.length > 0, typeof tr === 'string' && tr.length > 0]).toEqual([k, true, true]);
      expect([k, slots(en)]).toEqual([k, slots(tr)]);
    }
    const used = [...src.matchAll(/\bt\('([a-z0-9.]+)'/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(60);
    expect([...new Set(used)].filter((k) => !(k in T))).toEqual([]);
    // the server's error codes and field errors the page can show
    for (const code of ['not_configured', 'state', 'denied', 'failed', 'exchange', 'profile', 'login_required', 'forbidden', 'read_only', 'slow_down', 'csrf', 'network', 'server']) expect([code, `e.${code}` in T]).toEqual([code, true]);
    for (const code of ['int', 'range', 'too_long', 'too_short', 'pattern', 'choice', 'color', 'id', 'missing', 'kind', 'required', 'managed', 'too_many', 'unknown']) expect([code, `fe.${code}` in T]).toEqual([code, true]);
  });
});

describe('serving the real site', () => {
  const G = { client: { guilds: { cache: new Map() }, user: { id: '777777777777777777' } }, SETTINGS: [], CATEGORIES: {} };
  const dash = (env = {}) => createDashboard({ G, env, sessions: memorySessions(), audit: memoryAudit(), secret: 'site-test-secret-123', log: () => {}, logError: () => {} });
  const get = async (d, url, headers = {}) => d.handle(new Request(url, { headers }));

  test('every page is served, with the CSP, and the address of the site filled into link previews', async () => {
    const d = dash();
    for (const [path, type] of [['/', 'text/html'], ['/commands', 'text/html'], ['/dashboard', 'text/html']]) {
      const r = await get(d, `https://bot.example${path}`);
      expect([path, r.status]).toEqual([path, 200]);
      expect(r.headers.get('content-type')).toContain(type);
      expect(r.headers.get('content-security-policy')).toContain("script-src 'self'");
      const html = await r.text();
      expect(html).not.toContain('__ORIGIN__');
    }
    const home = await (await get(d, 'https://bot.example/')).text();
    expect(home).toContain('content="https://bot.example/assets/img/og.png"');
    expect(home).toContain('content="https://bot.example/"');
  });
  test('a different address gets its own copy (and its own ETag); a fixed PUBLIC_URL wins', async () => {
    const d = dash();
    const a = await get(d, 'https://one.example/'), b = await get(d, 'https://two.example/');
    expect(await a.text()).toContain('https://one.example/assets/img/og.png');
    expect(await b.text()).toContain('https://two.example/assets/img/og.png');
    expect(a.headers.get('etag')).not.toBe(b.headers.get('etag'));
    const fixed = dash({ PUBLIC_URL: 'https://gigglo.example' });
    expect(await (await get(fixed, 'https://whatever.internal/')).text()).toContain('https://gigglo.example/assets/img/og.png');
  });
  test('compressed and conditional requests work for a templated page', async () => {
    const d = dash({ PUBLIC_URL: 'https://gigglo.example' });
    const gz = await get(d, 'https://x.example/', { 'accept-encoding': 'gzip' });
    expect(gz.headers.get('content-encoding')).toBe('gzip');
    const html = new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await gz.arrayBuffer())));
    expect(html).toContain('https://gigglo.example/assets/img/og.png');
    const again = await get(d, 'https://x.example/', { 'if-none-match': gz.headers.get('etag') });
    expect(again.status).toBe(304);
  });
  test('assets, fonts, robots.txt and the manifest are served with the right types and cache rules', async () => {
    const d = dash();
    const css = await get(d, 'https://x.example/assets/site.css');
    expect(css.headers.get('content-type')).toContain('text/css');
    expect(css.headers.get('cache-control')).toContain('max-age=3600');
    const font = await get(d, 'https://x.example/assets/fonts/inter-latin.woff2');
    expect(font.headers.get('content-type')).toBe('font/woff2');
    expect(font.headers.get('cache-control')).toContain('immutable');
    expect((await get(d, 'https://x.example/site.webmanifest')).headers.get('content-type')).toContain('manifest');
    expect(await (await get(d, 'https://x.example/robots.txt')).text()).toContain('Disallow: /dashboard');
    expect((await get(d, 'https://x.example/assets/../../etc/passwd'))?.status ?? 404).toBe(404);
    expect((await get(d, 'https://x.example/assets/nope.css')).status).toBe(404);
  });
  test('loadSite reads every file once and keeps the page templates apart from plain files', () => {
    const files = loadSite(SITE);
    expect(files.size).toBe(FILES.filter((f) => ['.html', '.css', '.js', '.json', '.svg', '.png', '.jpg', '.webp', '.ico', '.woff2', '.txt', '.xml', '.webmanifest'].includes(extname(f))).length);
    expect(files.get('/index.html').tpl).toBe(true);
    expect(files.get('/dashboard.html').tpl).toBeUndefined();
  });
});
