// Jamendo as a second music source (free, full-length streams, independent artists, mostly Creative
// Commons licenses). Needs a free client id: JAMENDO_CLIENT_ID (devportal.jamendo.com). Without it this
// source stays silent. Many Jamendo licenses are non-commercial: do not sell access to this source.
import { openStream } from './audius.mjs';

const API = 'https://api.jamendo.com/v3.0';

/** @param {{ fetch?: typeof fetch, env?: () => Record<string, string | undefined>, log?: (...a: any[]) => void }} [opts] */
export function createJamendo(opts = {}) {
  const f = opts.fetch || ((...a) => globalThis.fetch(...a));
  const env = opts.env || (() => process.env);
  const log = opts.log || ((...a) => console.log('[music]', ...a));
  const id = () => (env().JAMENDO_CLIENT_ID || '').trim();
  const configured = () => Boolean(id());

  /** Tracks matching a text query (title, artist, album or tags), in Jamendo's relevance order. */
  async function search(query, limit = 5) {
    const q = String(query || '').trim().slice(0, 200);
    if (!q || !configured()) return [];
    const params = new URLSearchParams({ client_id: id(), format: 'json', limit: String(limit), search: q, audioformat: 'mp32', include: 'musicinfo' });
    const r = await f(`${API}/tracks/?${params}`);
    if (!r.ok) throw new Error(`jamendo search ${r.status}`);
    const j = await r.json();
    if (j?.headers?.status && j.headers.status !== 'success') throw new Error(`jamendo: ${j.headers.error_message || j.headers.status}`);
    const out = [];
    for (const t of j?.results || []) {
      if (!t?.id || !t.name || !t.audio) continue;
      out.push({
        id: String(t.id), title: t.name, artist: t.artist_name || '', durSec: Number(t.duration) || 0,
        cover: t.image || t.album_image || null, link: t.shareurl || null, streamUrl: t.audio, source: 'jamendo',
      });
    }
    return out;
  }

  const stream = (url) => openStream(f, url, log);
  return { configured, search, stream };
}

export const jamendo = createJamendo();
