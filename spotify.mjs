// Spotify Web API client for the music module (client-credentials flow).
//
// Spotify's API only gives metadata (search, track/album/playlist info, cover art, links). It never
// gives audio, so music.mjs matches every Spotify track to an audio source when it is about to play.
// Needs SPOTIFY_CLIENT_ID + SPOTIFY_CLIENT_SECRET (optional SPOTIFY_MARKET, default US).
//
// Limits of Spotify's Development Mode apps (Feb 2026): search returns at most 10 results, batch
// endpoints are gone (one request per item) and a playlist's tracks can only be read for playlists the
// app owner owns or collaborates on.

const API = 'https://api.spotify.com/v1';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const MAX_TRACKS = 100;

export class SpotifyError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

const ID = '[A-Za-z0-9]{22}';
const URI_RE = new RegExp(`^spotify:(track|album|playlist|artist):(${ID})$`);
const URL_RE = new RegExp(`^https?://(?:open|play)\\.spotify\\.com/(?:intl-[a-z-]+/)?(?:embed/)?(track|album|playlist|artist)/(${ID})(?:[/?#].*)?$`, 'i');
const SHORT_RE = /^https?:\/\/(?:spotify\.link|spotify\.app\.link)\//i;
const PAGE_RE = new RegExp(`open\\.spotify\\.com/(?:intl-[a-z-]+/)?(track|album|playlist)/(${ID})`);

/** spotify:track:ID or open.spotify.com/track/ID links -> { type, id }, otherwise null. */
export function parseSpotify(input) {
  const s = String(input || '').trim();
  const m = URI_RE.exec(s) || URL_RE.exec(s);
  return m ? { type: m[1].toLowerCase(), id: m[2] } : null;
}

/** Links shared from the Spotify mobile app (spotify.link/xxxx) that redirect to open.spotify.com. */
export const isShortLink = (input) => SHORT_RE.test(String(input || '').trim());

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

// Spotify explains refusals in the body ({"error":{"message":"..."}}); keep that for the logs.
async function detailOf(r) {
  try {
    const text = await r.text();
    try { return String(JSON.parse(text)?.error?.message || JSON.parse(text)?.error_description || '').slice(0, 200); } catch { return text.slice(0, 200); }
  } catch { return ''; }
}
const withDetail = (base, d) => (d ? `${base}: ${d}` : base);

function normTrack(t, album) {
  if (!t || (t.type && t.type !== 'track') || !t.name) return null; // episodes, removed/unavailable items
  const artists = (t.artists || []).map((a) => a.name).filter(Boolean);
  const al = t.album || album || {};
  const imgs = al.images || [];
  return {
    id: t.id || null,
    name: t.name,
    artists,
    title: artists.length ? `${t.name} — ${artists.join(', ')}` : t.name,
    album: al.name || null,
    durationMs: t.duration_ms || 0,
    cover: imgs.length ? (imgs[1] || imgs[0]).url : null,
    link: t.external_urls?.spotify || (t.id ? `https://open.spotify.com/track/${t.id}` : null),
  };
}

/**
 * @param {{ fetch?: typeof fetch, env?: () => {id?: string, secret?: string, market?: string},
 *           now?: () => number, sleep?: (ms: number) => Promise<void> }} [opts]
 */
export function createSpotify(opts = {}) {
  const f = opts.fetch || ((...a) => globalThis.fetch(...a));
  const now = opts.now || Date.now;
  const sleep = opts.sleep || sleepMs;
  const keys = opts.env || (() => ({
    id: process.env.SPOTIFY_CLIENT_ID,
    secret: process.env.SPOTIFY_CLIENT_SECRET,
    market: process.env.SPOTIFY_MARKET,
  }));

  let token = null;
  let tokenFor = '';
  let expires = 0;
  let inflight = null;

  const configured = () => { const k = keys(); return Boolean(k.id && k.secret); };
  const market = () => (keys().market || 'US').toUpperCase();

  async function auth() {
    const k = keys();
    if (!k.id || !k.secret) throw new SpotifyError('no-keys');
    const who = `${k.id}:${k.secret}`;
    if (token && tokenFor === who && now() < expires - 30000) return token;
    if (inflight) return inflight;
    inflight = (async () => {
      const r = await f(TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(who).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
      });
      if (!r.ok) throw new SpotifyError('auth', withDetail(`spotify token ${r.status}`, await detailOf(r)));
      const j = await r.json();
      if (!j.access_token) throw new SpotifyError('auth', 'spotify token missing');
      token = j.access_token;
      tokenFor = who;
      expires = now() + (Number(j.expires_in) || 3600) * 1000;
      return token;
    })().finally(() => { inflight = null; });
    return inflight;
  }

  async function get(path, params = {}) {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') qs.set(key, String(value));
    const query = qs.toString();
    const url = `${API}${path}${query ? `?${query}` : ''}`;
    let retried401 = false;
    let retried429 = false;
    for (;;) {
      const r = await f(url, { headers: { Authorization: `Bearer ${await auth()}` } });
      if (r.status === 401 && !retried401) { retried401 = true; token = null; continue; }
      if (r.status === 429) {
        const wait = Number(r.headers?.get?.('retry-after')) || 1;
        if (!retried429 && wait <= 5) { retried429 = true; await sleep(wait * 1000); continue; }
        throw new SpotifyError('rate-limit', 'spotify rate limit');
      }
      if (r.status === 404) throw new SpotifyError('not-found');
      if (r.status === 403) throw new SpotifyError('forbidden', withDetail('spotify 403', await detailOf(r)));
      if (!r.ok) throw new SpotifyError('http', withDetail(`spotify ${r.status}`, await detailOf(r)));
      return r.json();
    }
  }

  /** Best matches for a text query (Spotify allows 1-10 per request). */
  async function search(query, limit = 5) {
    const q = String(query || '').trim().slice(0, 300);
    if (!q) return [];
    const res = await get('/search', { q, type: 'track', limit: Math.min(10, Math.max(1, limit)), market: market() });
    return (res.tracks?.items || []).map((t) => normTrack(t)).filter(Boolean);
  }

  async function track(id) {
    const t = normTrack(await get(`/tracks/${id}`, { market: market() }));
    if (!t) throw new SpotifyError('not-found');
    return t;
  }

  async function album(id, max = MAX_TRACKS) {
    const a = await get(`/albums/${id}`, { market: market() });
    const out = [];
    let page = a.tracks || { items: [] };
    let offset = 0;
    for (;;) {
      for (const t of page.items || []) { const n = normTrack(t, a); if (n) out.push(n); }
      offset += (page.items || []).length;
      if (!page.next || out.length >= max || !(page.items || []).length) break;
      page = await get(`/albums/${id}/tracks`, { limit: 50, offset, market: market() });
    }
    return { name: a.name || null, tracks: out.slice(0, max) };
  }

  /**
   * Development Mode apps only read their owner's playlists (`/items`); older/extended apps still use
   * `/tracks`. Try both and report anything unreadable as "playlist-unavailable".
   */
  async function playlist(id, max = MAX_TRACKS) {
    for (const kind of ['items', 'tracks']) {
      const out = [];
      try {
        for (let offset = 0; offset < max; offset += 50) {
          const page = await get(`/playlists/${id}/${kind}`, { limit: 50, offset, market: market() });
          for (const x of page.items || []) { const n = normTrack(x.item || x.track); if (n) out.push(n); }
          if (!page.next) break;
        }
      } catch (e) {
        if (e.code === 'forbidden' || e.code === 'not-found') continue;
        throw e;
      }
      if (out.length) return out.slice(0, max);
    }
    throw new SpotifyError('playlist-unavailable');
  }

  async function resolveShortLink(url) {
    const r = await f(String(url).trim(), { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GiggloBot)' } });
    const direct = parseSpotify(r.url || '');
    if (direct) return direct;
    const m = PAGE_RE.exec((await r.text()).slice(0, 200000));
    return m ? { type: m[1], id: m[2] } : null;
  }

  return { configured, search, track, album, playlist, resolveShortLink };
}

// --- audio matching -----------------------------------------------------------------------------

// Versions nobody means when they ask for a plain song (unless the song name itself says so).
const UNWANTED = [/\blive\b/, /\bcover\b/, /\bremix\b/, /\bkaraoke\b/, /\binstrumental\b/, /\bslowed\b/, /\breverb\b/,
  /\bsped ?up\b/, /\bnightcore\b/, /\b8d\b/, /\breaction\b/, /\btutorial\b/];

/** Text used to look a Spotify track up on an audio source. */
export function searchQueryFor(t) {
  const artists = (t.artists || []).slice(0, 2).join(' ');
  return `${artists} ${t.name || ''}`.replace(/\s+/g, ' ').trim();
}

/**
 * Sort audio-source search results so the version that matches the Spotify track comes first:
 * length closest to the original, no live/cover/remix versions, "Topic"/VEVO channels slightly preferred.
 * Candidates are play-dl style objects ({ url, title, durationInSec, channel }).
 */
export function rankCandidates(cands, want = {}) {
  const dur = Number(want.durSec) || 0;
  const wanted = `${want.name || ''} ${(want.artists || []).join(' ')}`.toLowerCase();
  const tolerance = Math.max(15, Math.round(dur * 0.12));
  const scored = (cands || []).filter((c) => c && c.url).map((c, i) => {
    const title = String(c.title || '').toLowerCase();
    const len = Number(c.durationInSec ?? c.durationSec) || 0;
    const diff = dur && len ? Math.abs(len - dur) : 0;
    let score = i * 2; // keep the source's own relevance order as the tie-breaker
    if (dur) score += len ? diff : 30;
    for (const bad of UNWANTED) if (bad.test(title) && !bad.test(wanted)) score += 45;
    const channel = String(c.channel?.name || '').toLowerCase();
    if (/- topic$/.test(channel) || /vevo$/.test(channel)) score -= 6;
    return { c, score, ok: !dur || !len || diff <= tolerance };
  });
  const pool = scored.some((x) => x.ok) ? scored.filter((x) => x.ok) : scored;
  return pool.sort((a, b) => a.score - b.score).map((x) => x.c);
}
