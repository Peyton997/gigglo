'use strict';
const { tx } = require('../i18n');
// Link / file reputation ("Link Intel"). Instead of blocking every unknown link blindly, ask: is this address known to be bad?
//   1. free public phishing feeds (downloaded every 6 h, checked locally: no message content ever leaves the bot)
//   2. our own heuristics (fake-brand lookalikes, brand in a subdomain, suspicious address patterns)
//   3. domain age through RDAP (keyless): a domain registered days ago is suspicious, a months-old clean one is fine
//   4. optional: VirusTotal (VIRUSTOTAL_API_KEY) and Google Safe Browsing (GOOGLE_SAFE_BROWSING_KEY)
// Verdicts: bad | suspicious | clean | unknown. ONLY "clean" (positive evidence) lets an unknown link through; "unknown" keeps the old
// strict behaviour (blocked). We never open the page itself (bot IP leak / SSRF): only feeds and the lookup services above are contacted.
const net = require('../net');
const { sha256 } = require('../crypto');
const L = require('./links');

const DEFAULT_FEEDS = [
  'https://raw.githubusercontent.com/mitchellkrogza/Phishing.Database/master/phishing-domains-ACTIVE.txt',
  'https://raw.githubusercontent.com/nikolaischunk/discord-phishing-links/main/domain-list.json',
  'https://raw.githubusercontent.com/DevSpen/scam-links/master/src/links.txt',
];
const MAX_FEED_HOSTS = 400000;
const MAX_FEED_BYTES = 24 * 1024 * 1024;
const HOST_RE = /^(?=.{3,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,24}$/;

const DAY = 86400e3;
const MIN_CLEAN_AGE_DAYS = 30;
const YOUNG_DAYS = 7;
const ASSESS_TIMEOUT_MS = 8000;
const TTL = { clean: 12 * 3600e3, suspicious: 6 * 3600e3, bad: 6 * 3600e3, unknown: 10 * 60e3 };
const CACHE_MAX = 5000;

// Well-known sites a feed must never be able to poison (a bad feed line must not block github.com for everybody).
const PROTECTED = [
  ...L.COMMON_HOSTS, ...L.DISCORD_CDN, 'discord.com', 'discordapp.com', 'discord.gg', 'discord.media', 'discordapp.net',
  'google.com', 'microsoft.com', 'apple.com', 'amazon.com', 'steampowered.com', 'steamcommunity.com', 'roblox.com', 'epicgames.com',
  'cloudflare.com', 'wikipedia.org', 'tenor.com', 'giphy.com', 'imgur.com', 'netflix.com', 'paypal.com', 'facebook.com', 'instagram.com',
];
const isProtectedEntry = (e) => PROTECTED.some((p) => p === e || p.endsWith(`.${e}`));

// Multi-tenant hosting: the age of the parent domain says nothing about a single customer page.
const SHARED_HOSTS = [
  'github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'vercel.app', 'netlify.app', 'herokuapp.com', 'web.app', 'firebaseapp.com',
  'weebly.com', 'wixsite.com', 'blogspot.com', 'wordpress.com', 'glitch.me', 'repl.co', 'replit.app', 'replit.dev', 'onrender.com',
  'ngrok.io', 'ngrok-free.app', 'trycloudflare.com', '000webhostapp.com', 'webflow.io', 'framer.app', 'carrd.co', 'notion.site',
  'myshopify.com', 'surge.sh', 'fly.dev', 'railway.app', 'azurewebsites.net', 'cloudfront.net', 'amazonaws.com', 'storage.googleapis.com',
  'tumblr.com', 'medium.com', 'sites.google.com', 'forms.gle', 'bit.ly',
];
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'or', 'ne', 'go']);
const RISKY_TLDS = new Set(['zip', 'mov', 'xyz', 'top', 'click', 'gq', 'tk', 'ml', 'cf', 'ga', 'cyou', 'icu', 'monster', 'rest', 'buzz', 'sbs', 'cfd', 'live']);

const BRANDS = [
  { label: 'discord', real: ['discord.com', 'discord.gg', 'discordapp.com', 'discord.media', 'discordapp.net', 'discord.gift', 'discordstatus.com', 'discord.new', 'dis.gd'] },
  { label: 'steamcommunity', real: ['steamcommunity.com'] },
  { label: 'steampowered', real: ['steampowered.com'] },
  { label: 'steam', real: ['steampowered.com', 'steamcommunity.com', 'steamstatic.com', 'steam.com'] },
  { label: 'roblox', real: ['roblox.com', 'rbxcdn.com'] },
  { label: 'epicgames', real: ['epicgames.com'] },
  { label: 'fortnite', real: ['fortnite.com', 'epicgames.com'] },
  { label: 'minecraft', real: ['minecraft.net', 'mojang.com'] },
  { label: 'paypal', real: ['paypal.com', 'paypal.me'] },
  { label: 'google', real: ['google.com', 'google.com.tr', 'googleapis.com', 'gstatic.com', 'goo.gl'] },
  { label: 'microsoft', real: ['microsoft.com', 'live.com', 'office.com', 'xbox.com'] },
  { label: 'apple', real: ['apple.com', 'icloud.com'] },
  { label: 'amazon', real: ['amazon.com', 'amazon.com.tr', 'amazonaws.com'] },
  { label: 'netflix', real: ['netflix.com'] },
  { label: 'spotify', real: ['spotify.com', 'scdn.co'] },
  { label: 'instagram', real: ['instagram.com'] },
  { label: 'facebook', real: ['facebook.com', 'fb.com'] },
  { label: 'tiktok', real: ['tiktok.com'] },
  { label: 'youtube', real: ['youtube.com', 'youtu.be'] },
  { label: 'twitch', real: ['twitch.tv'] },
  { label: 'binance', real: ['binance.com'] },
  { label: 'coinbase', real: ['coinbase.com'] },
  { label: 'metamask', real: ['metamask.io'] },
  { label: 'opensea', real: ['opensea.io'] },
  { label: 'blizzard', real: ['blizzard.com', 'battle.net'] },
  { label: 'riotgames', real: ['riotgames.com'] },
  { label: 'telegram', real: ['telegram.org', 't.me'] },
  { label: 'whatsapp', real: ['whatsapp.com', 'wa.me'] },
];
const BAIT_WORDS = /(login|log-in|signin|verify|gift|nitro|free|support|secure|claim|promo|drop|trade|wallet|airdrop|account|help|official|bonus|reward|giveaway|update|auth|safe|pay)/;

/* ------------------------------------------------------------------ yardımcılar */
const hostOf = (h) => String(h || '').toLowerCase().replace(/\.$/, '').replace(/^www\./, '');

/** Approximate registered domain (no public-suffix list): last 2 labels, last 3 for co.uk-style endings. */
function regDomain(host) {
  const p = hostOf(host).split('.');
  if (p.length <= 2) return p.join('.');
  const tld = p[p.length - 1];
  const sld = p[p.length - 2];
  if (tld.length === 2 && SECOND_LEVEL.has(sld)) return p.slice(-3).join('.');
  return p.slice(-2).join('.');
}

const isShared = (host) => SHARED_HOSTS.some((s) => host === s || host.endsWith(`.${s}`));

function lev(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = tmp;
    }
  }
  return prev[b.length];
}

const GLYPHS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' };
const deLeet = (s) => s.replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/[0134578]/g, (c) => GLYPHS[c] || c);

/**
 * Feed text -> Set of hosts. Accepts plain lists (comments with # / !), hosts files, JSON arrays and { domains: [...] } objects.
 * Entries that would block a well-known site are dropped.
 */
function parseFeed(text, cap = MAX_FEED_HOSTS) {
  const out = new Set();
  let lines = null;
  const t = String(text || '');
  if (/^\s*[[{]/.test(t)) {
    try {
      const j = JSON.parse(t);
      const arr = Array.isArray(j) ? j : (j && (j.domains || j.hosts || j.list));
      if (Array.isArray(arr)) lines = arr.map(String);
    } catch { /* düz metin */ }
  }
  if (!lines) lines = t.split(/\r?\n/);
  for (let l of lines) {
    l = l.trim().toLowerCase();
    if (!l || l.startsWith('#') || l.startsWith('!')) continue;
    l = l.replace(/^(?:0\.0\.0\.0|127\.0\.0\.1)\s+/, '').replace(/^https?:\/\//, '').replace(/^\*\./, '').replace(/^www\./, '').split(/[/\s?#:]/)[0];
    if (!HOST_RE.test(l) || isProtectedEntry(l)) continue;
    out.add(l);
    if (out.size >= cap) break;
  }
  return out;
}

/** Local analysis of an address: returns [{ code, ... }] (empty = nothing suspicious). */
function heuristics(hostBare) {
  const host = hostOf(hostBare);
  const reg = regDomain(host);
  const labels = reg.split('.');
  const sld = labels[0];
  const sub = host.length > reg.length ? host.slice(0, host.length - reg.length - 1) : '';
  const tld = host.split('.').pop();
  const flags = [];
  const flat = sld.replace(/-/g, '');
  for (const b of BRANDS) {
    if (b.real.includes(reg)) continue;
    const typo = b.label.length >= 6 && Math.abs(flat.length - b.label.length) <= 1 && (lev(flat, b.label) <= 1 || lev(deLeet(flat), b.label) <= 1);
    if (flat === b.label || typo || (flat.includes(b.label) && BAIT_WORDS.test(sld))) { flags.push({ code: 'lookalike', brand: b.label }); break; }
    if (sub && sub.replace(/-/g, '').includes(b.label)) { flags.push({ code: 'subdomain', brand: b.label }); break; }
  }
  if (!flags.length) {
    let pts = 0;
    if (RISKY_TLDS.has(tld)) pts++;
    if ((sld.match(/-/g) || []).length >= 2) pts++;
    if ((sld.match(/\d/g) || []).length >= 4) pts++;
    if (sld.length >= 28) pts++;
    if (sub.split('.').length >= 3) pts++;
    if (pts >= 2) flags.push({ code: 'pattern' });
  }
  return flags;
}

/* ------------------------------------------------------------------ motor */
/**
 * Pure decision engine. deps (all injectable for tests):
 *   feedHas(host) -> source name | null     rdap(reg) -> registration ms | null
 *   vt(host) -> { malicious, suspicious, analyzed, created } | { found:false } | null
 *   gsb(url) -> { matched, type } | null     now()
 */
function createEngine(deps = {}) {
  const now = deps.now || Date.now;
  const cache = new Map();
  const inflight = new Map();

  function combine(host, parts) {
    const { feed, flags, age, vt, gsb, shared, feedsReady } = parts;
    if (feed) return { verdict: 'bad', code: 'feed', source: feed };
    if (gsb && gsb.matched) return { verdict: 'bad', code: 'gsb', source: 'Google Safe Browsing', type: gsb.type };
    if (vt && vt.malicious >= 3) return { verdict: 'bad', code: 'vt', source: 'VirusTotal', n: vt.malicious };
    if (flags.length) return { verdict: 'suspicious', code: flags[0].code, brand: flags[0].brand };
    if (vt && (vt.malicious >= 1 || vt.suspicious >= 2)) return { verdict: 'suspicious', code: 'vt', n: vt.malicious + vt.suspicious };
    if (!shared && age !== null && age < YOUNG_DAYS * DAY) return { verdict: 'suspicious', code: 'young', days: Math.max(0, Math.floor(age / DAY)) };
    const vtClean = !!(vt && vt.analyzed >= 10 && vt.malicious === 0 && vt.suspicious === 0);
    const evidence = feedsReady || vtClean || !!gsb;
    if (!shared && age !== null && age >= MIN_CLEAN_AGE_DAYS * DAY && evidence) return { verdict: 'clean', code: 'age', days: Math.floor(age / DAY) };
    return { verdict: 'unknown', code: 'nodata' };
  }

  async function compute(info) {
    const host = hostOf(info.hostBare);
    const reg = regDomain(host);
    const shared = isShared(host);
    const feed = deps.feedHas ? deps.feedHas(host) : null;
    const flags = heuristics(host);
    if (feed) return combine(host, { feed, flags, shared });
    const safe = (fn, arg) => (fn ? Promise.resolve().then(() => fn(arg)).catch(() => null) : Promise.resolve(null));
    const [created, vt, gsb] = await Promise.all([
      shared ? null : safe(deps.rdap, reg),
      safe(deps.vt, host),
      safe(deps.gsb, info.url),
    ]);
    const ts = created || (vt && vt.created ? vt.created * 1000 : null);
    const age = ts ? now() - ts : null;
    return combine(host, { feed: null, flags, age, vt: vt && vt.found === false ? null : vt, gsb, shared, feedsReady: deps.feedsReady ? deps.feedsReady() : false });
  }

  /** info: links.parse() output. Never throws. */
  async function assess(info) {
    const host = hostOf(info && info.hostBare);
    if (!host) return { verdict: 'unknown', code: 'nodata' };
    const hit = cache.get(host);
    if (hit && hit.exp > now()) return hit.r;
    if (inflight.has(host)) return inflight.get(host);
    const p = (async () => {
      let r;
      try {
        r = await Promise.race([
          compute(info),
          new Promise((res) => setTimeout(() => res({ verdict: 'unknown', code: 'timeout' }), deps.timeoutMs || ASSESS_TIMEOUT_MS).unref()),
        ]);
      } catch { r = { verdict: 'unknown', code: 'error' }; }
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
      cache.set(host, { r, exp: now() + (TTL[r.verdict] || TTL.unknown) });
      return r;
    })().finally(() => inflight.delete(host));
    inflight.set(host, p);
    return p;
  }

  return { assess, combine, cacheSize: () => cache.size, clear: () => cache.clear() };
}

/** Human-readable reason (translated with the active locale; call inside a handler). */
function describe(r) {
  switch (r && r.code) {
    case 'feed': return tx('Known phishing / scam domain (public threat feeds)');
    case 'gsb': return tx('Flagged by Google Safe Browsing');
    case 'vt': return tx('Reported by {n} VirusTotal engines', { n: r.n || 0 });
    case 'lookalike': return tx('Looks like a fake {brand} site', { brand: r.brand });
    case 'subdomain': return tx('Brand name hidden in the address ({brand})', { brand: r.brand });
    case 'young': return tx('Domain registered only {days} days ago', { days: r.days });
    case 'pattern': return tx('Suspicious address pattern');
    default: return tx('Link not allowed');
  }
}

/* ------------------------------------------------------------------ dış servisler */
function makeLimiter({ perMinute, perDay, now = Date.now }) {
  const stamps = [];
  let dayStart = now();
  let day = 0;
  return () => {
    const t = now();
    if (t - dayStart > DAY) { dayStart = t; day = 0; }
    while (stamps.length && t - stamps[0] > 60e3) stamps.shift();
    if (stamps.length >= perMinute || day >= perDay) return false;
    stamps.push(t);
    day++;
    return true;
  };
}

function init(ctx) {
  const { env, log } = ctx;
  if (!env.repEnabled) { log.info('Link Intel: off (REPUTATION=0)'); return; }

  let feedSet = new Set();
  let listSet = null; // SCAM_LIST_URL list (modules/blocklist.js assigns it)
  const union = {
    get size() { return feedSet.size + (listSet ? listSet.size : 0); },
    has: (h) => feedSet.has(h) || !!(listSet && listSet.has(h)),
  };
  // Existing code reads/assigns ctx.scamSet: expose the union of the downloaded feeds and the owner's own list.
  Object.defineProperty(ctx, 'scamSet', {
    configurable: true, enumerable: true,
    get: () => (union.size ? union : null),
    set: (v) => { listSet = v; },
  });

  const feedUrls = env.repFeeds === null || env.repFeeds === undefined ? DEFAULT_FEEDS : env.repFeeds;
  let feedAt = 0;
  const limitVt = makeLimiter({ perMinute: 4, perDay: 480 });

  async function rdap(reg) {
    const r = await net.safeGet(`https://rdap.org/domain/${encodeURIComponent(reg)}`, { timeoutMs: 6000, maxBytes: 512 * 1024, maxHops: 4, headers: { Accept: 'application/rdap+json' } });
    if (r.status !== 200) return null;
    const j = JSON.parse(r.body.toString('utf8'));
    const ev = (j.events || []).find((e) => /registration/i.test(e.eventAction));
    const t = ev ? Date.parse(ev.eventDate) : NaN;
    return Number.isFinite(t) ? t : null;
  }

  async function vtDomain(host) {
    if (!env.vtKey || !limitVt()) return null;
    const res = await fetch(`https://www.virustotal.com/api/v3/domains/${encodeURIComponent(host)}`, { headers: { 'x-apikey': env.vtKey }, signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return { found: false };
    if (!res.ok) return null;
    const a = (await res.json()).data?.attributes || {};
    const s = a.last_analysis_stats || {};
    return {
      found: true, malicious: s.malicious || 0, suspicious: s.suspicious || 0,
      analyzed: (s.harmless || 0) + (s.undetected || 0) + (s.malicious || 0) + (s.suspicious || 0), created: a.creation_date || 0,
    };
  }

  async function gsbUrl(url) {
    if (!env.gsbKey) return null;
    const res = await fetch(`https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(env.gsbKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        client: { clientId: 'kalkan', clientVersion: '1.0' },
        threatInfo: {
          threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'],
          platformTypes: ['ANY_PLATFORM'], threatEntryTypes: ['URL'], threatEntries: [{ url }],
        },
      }),
    });
    if (!res.ok) return null;
    const j = await res.json();
    return { matched: !!(j.matches && j.matches.length), type: j.matches && j.matches[0] ? j.matches[0].threatType : null };
  }

  const engine = createEngine({
    feedHas: (host) => {
      const parts = host.split('.');
      for (let i = 0; i < parts.length - 1; i++) if (feedSet.has(parts.slice(i).join('.'))) return 'feeds';
      return null;
    },
    feedsReady: () => feedSet.size > 1000,
    rdap, vt: vtDomain, gsb: gsbUrl,
  });

  const api = {
    assess: (info) => engine.assess(info),
    describe,
    heuristics,
    regDomain,
    parseFeed,

    /** Downloads the feeds one by one (kept in memory only). A failed feed keeps its previous entries. */
    async syncFeeds() {
      if (!feedUrls.length) return null;
      const next = new Set();
      let ok = 0;
      for (const url of feedUrls) {
        try {
          const buf = await net.download(url, MAX_FEED_BYTES, { timeoutMs: 45000 });
          const hosts = parseFeed(buf.toString('utf8'));
          if (!hosts.size) { log.warn(`Link Intel feed had no valid domains: ${new URL(url).host}`); continue; }
          for (const h of hosts) if (next.size < MAX_FEED_HOSTS) next.add(h);
          ok++;
        } catch (e) { log.warn(`Link Intel feed could not be fetched (${new URL(url).host}): ${e.message}`); }
      }
      if (!ok) return null; // keep what we have
      feedSet = next;
      feedAt = Date.now();
      engine.clear();
      log.info(`Link Intel feeds updated: ${next.size} domains (${ok}/${feedUrls.length} sources)`);
      return next.size;
    },

    stats: () => ({ feedHosts: feedSet.size, feedAt, feeds: feedUrls.length, vt: !!env.vtKey, gsb: !!env.gsbKey, cached: engine.cacheSize() }),

    /** File reputation by SHA-256: local blocklist first, then VirusTotal (if a key is set). */
    async checkHash(hash) {
      const local = ctx.blocklist && ctx.blocklist.hasHash(hash);
      if (local) return { verdict: 'bad', source: 'local', n: 0 };
      if (!env.vtKey || !limitVt()) return { verdict: 'unknown' };
      const vt = await require('./files').vtLookup(env, hash);
      if (!vt) return { verdict: 'unknown' };
      if (!vt.found) return { verdict: 'unknown' };
      if (vt.malicious >= 3) return { verdict: 'bad', source: 'VirusTotal', n: vt.malicious };
      if (vt.malicious >= 1 || vt.suspicious >= 3) return { verdict: 'suspicious', source: 'VirusTotal', n: vt.malicious + vt.suspicious };
      return { verdict: 'clean', source: 'VirusTotal', n: 0 };
    },
  };
  ctx.reputation = api;

  ctx.every(6 * 3600e3, () => api.syncFeeds(), 'reputation-feeds');
}

/* ------------------------------------------------------------------ ek (dosya) taraması */
const SCAN_EXT = new Set([
  'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'xz', 'bz2', 'cab', 'iso', 'img', 'dmg', 'pdf',
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'rtf', 'odt', 'one', 'html', 'htm', 'svg',
]);
const MAX_SCAN = 2;
const MAX_SCAN_BYTES = 10 * 1024 * 1024;

/**
 * Looks at attachments that the extension rules let through: if the SHA-256 is already known to be malicious (local blocklist or VirusTotal),
 * they are blocked too. Only runs when there is something to compare with (VirusTotal key or known bad hashes). Returns findings.
 */
async function scanAttachments(ctx, attachments, cfg, { skip = false, download } = {}) {
  const rep = ctx.reputation;
  if (!rep || skip || !cfg.files.hashBlocked) return [];
  const haveHashes = ctx.blocklist && ctx.blocklist.counts().hashes > 0;
  if (!ctx.env.vtKey && !haveHashes) return [];
  const { extOf, CDN_HOSTS } = require('./files');
  const dl = download || ((url) => require('../util').downloadLimited(url, MAX_SCAN_BYTES, { allowHosts: CDN_HOSTS, timeoutMs: 15000 }));
  const out = [];
  let n = 0;
  for (const a of attachments) {
    const ext = extOf(a.name);
    if (!SCAN_EXT.has(ext) || !a.url || (a.size && a.size > MAX_SCAN_BYTES)) continue;
    if (++n > MAX_SCAN) break;
    let r;
    try { r = await rep.checkHash(sha256(await dl(a.url))); } catch { continue; }
    if (r.verdict !== 'bad' && r.verdict !== 'suspicious') continue;
    const bad = r.verdict === 'bad';
    out.push({
      rule: 'file', severity: bad ? 'high' : 'low', soft: !bad, del: true, points: 1, minStep: bad ? 'warn' : undefined,
      detail: bad
        ? (r.source === 'local' ? tx('Known malicious file (on the blocklist)') : tx('Known malicious file ({n} VirusTotal engines)', { n: r.n }))
        : tx('Suspicious file ({n} VirusTotal engines)', { n: r.n }),
      file: { name: a.name || '', ext, size: a.size, url: a.url },
    });
  }
  return out;
}

module.exports = {
  init, createEngine, describe, heuristics, regDomain, parseFeed, scanAttachments, makeLimiter, isShared, lev,
  DEFAULT_FEEDS, SCAN_EXT, MIN_CLEAN_AGE_DAYS, YOUNG_DAYS,
};
