// Random anime GIFs for the roleplay commands (/slap ...). The GIFs come from the free nekos.best API (every GIF carries the
// name of its anime); waifu.pics is the back-up source. A small pool is fetched in one request and handed out without repeats,
// so a command answers instantly and the same GIF does not come twice in a row. Nothing is stored on disk.
const KINDS = new Set(['slap', 'hug', 'pat', 'kiss', 'cuddle', 'poke', 'bite', 'punch', 'kick', 'highfive', 'handhold', 'wave', 'kill', 'lick']);
// nekos.best has no GIFs for these; waifu.pics does, and hands out 30 at once (POST /many)
const WAIFU_ONLY = new Set(['kill', 'lick']);
const HOSTS = ['nekos.best', 'waifu.pics'];
const okUrl = (u) => {
  try { const x = new URL(u); return x.protocol === 'https:' && HOSTS.some((h) => x.hostname === h || x.hostname.endsWith(`.${h}`)) && /\.gif$/i.test(x.pathname); } catch { return false; }
};

export function createGifSource({ fetchImpl = globalThis.fetch, rng = Math.random, timeoutMs = 2500, recentSize = 25, poolSize = 20 } = {}) {
  const pools = new Map(); // kind -> { items: [{url, anime}], recent: string[], loading: Promise|null }
  const poolOf = (k) => { if (!pools.has(k)) pools.set(k, { items: [], recent: [], loading: null }); return pools.get(k); };

  async function getJson(url, init = {}) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const r = await fetchImpl(url, { ...init, signal: ac.signal, headers: { 'user-agent': 'Gigglo-Discord-Bot', accept: 'application/json', ...(init.headers || {}) } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  async function fetchBatch(kind) {
    if (WAIFU_ONLY.has(kind)) {
      try {
        const j = await getJson(`https://api.waifu.pics/many/sfw/${kind}`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json', 'user-agent': 'Gigglo-Discord-Bot', accept: 'application/json' } });
        const items = (j?.files || []).filter(okUrl).map((url) => ({ url, anime: '' }));
        if (items.length) return items;
      } catch { /* single GIF below */ }
    }
    try {
      const j = await getJson(`https://nekos.best/api/v2/${kind}?amount=${poolSize}`);
      const items = (j?.results || []).filter((x) => okUrl(x?.url)).map((x) => ({ url: x.url, anime: String(x.anime_name || '').slice(0, 80) }));
      if (items.length) return items;
    } catch { /* try the back-up source */ }
    try {
      const j = await getJson(`https://api.waifu.pics/sfw/${kind}`);
      if (okUrl(j?.url)) return [{ url: j.url, anime: '' }];
    } catch { /* nothing */ }
    return [];
  }

  function refill(kind) {
    const p = poolOf(kind);
    if (p.loading) return p.loading;
    p.loading = fetchBatch(kind).then((items) => {
      const have = new Set([...p.items.map((x) => x.url), ...p.recent]);
      for (const it of items) if (!have.has(it.url)) { p.items.push(it); have.add(it.url); }
    }).catch(() => {}).finally(() => { p.loading = null; });
    return p.loading;
  }

  /** One random GIF for this kind ({url, anime}) or null when no source answers. */
  async function get(kind) {
    if (!KINDS.has(kind)) return null;
    const p = poolOf(kind);
    if (!p.items.length) await refill(kind);
    else if (p.items.length < 5) refill(kind); // top up in the background
    if (!p.items.length) {
      // sources failed: better a repeat than nothing
      return null;
    }
    const i = Math.floor(rng() * p.items.length);
    const [pick] = p.items.splice(i, 1);
    p.recent.push(pick.url);
    if (p.recent.length > recentSize) p.recent.shift();
    return pick;
  }

  const warm = (kinds = ['slap']) => Promise.all(kinds.filter((k) => KINDS.has(k)).map(refill));
  return { get, warm, _pools: pools };
}

const shared = createGifSource();
export const animeGif = (kind) => shared.get(kind);
export const warmAnimeGifs = (kinds) => shared.warm(kinds);
