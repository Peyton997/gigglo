// Audius is the music source: search, links, cover art and the audio itself come from one free API.
// (Spotify gives no audio and YouTube blocks the hosting IP, so nothing else is needed.)
// Audius has mostly independent music: electronic, hip-hop, remixes. Big label pop is mostly missing.
//   AUDIUS_API   override the API host (default https://api.audius.co/v1)
import { Readable } from 'node:stream';

const APP = 'Gigglo';
const STREAM_WAIT_MS = 12000;

export class AudiusError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

export const isAudiusLink = (s) => /^https?:\/\/(?:www\.)?audius\.co\/[^\s]+$/i.test(String(s || '').trim());

const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);

/** Of Audius' own relevance-ordered results, prefer one that has every word of the query in title + artist. */
export function pickBest(query, tracks) {
  const q = words(query);
  const full = (tracks || []).find((t) => { const have = new Set(words(`${t.title} ${t.artist}`)); return q.length && q.every((w) => have.has(w)); });
  return full || (tracks || [])[0] || null;
}

/** Sort for a pick list: tracks that have every query word first, the rest after, each group keeping its order. */
export function rankTracks(query, tracks) {
  const q = words(query);
  const full = (t) => { const have = new Set(words(`${t.title} ${t.artist}`)); return q.length > 0 && q.every((w) => have.has(w)); };
  const list = tracks || [];
  return [...list.filter(full), ...list.filter((t) => !full(t))];
}

/**
 * Audio of a track as a Node stream ffmpeg can read. Fetched here (not by ffmpeg) so a failure says why:
 * the status code, the content type, or a timeout instead of a silent hang.
 */
export async function openStream(f, url, log = (...a) => console.log('[music]', ...a)) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), STREAM_WAIT_MS);
  let r;
  try {
    r = await f(url, { redirect: 'follow', signal: ctl.signal });
  } catch (e) {
    throw new Error(ctl.signal.aborted ? `audio stream: no answer in ${STREAM_WAIT_MS / 1000}s` : `audio stream: ${e?.message}`);
  } finally {
    clearTimeout(timer);
  }
  if (!r.ok) throw new Error(`audio stream: HTTP ${r.status}`);
  const type = r.headers?.get?.('content-type') || '';
  if (!/audio|video|octet-stream|mpeg|ogg/i.test(type)) throw new Error(`audio stream: unexpected content type "${type}"`);
  if (!r.body) throw new Error('audio stream: empty body');
  let host = '?';
  try { host = new URL(r.url || url).host; } catch { /* log only */ }
  log(`audio stream ok: ${host} ${type}`);
  return { stream: Readable.fromWeb(r.body), type: 'arbitrary' };
}

/** @param {{ fetch?: typeof fetch, env?: () => Record<string, string | undefined>, log?: (...a: any[]) => void }} [opts] */
export function createAudius(opts = {}) {
  const f = opts.fetch || ((...a) => globalThis.fetch(...a));
  const env = opts.env || (() => process.env);
  const log = opts.log || ((...a) => console.log('[music]', ...a));
  const base = () => (env().AUDIUS_API || 'https://api.audius.co/v1').replace(/\/+$/, '');

  const qs = (o) => new URLSearchParams({ ...o, app_name: APP }).toString();
  const track = (t) => {
    if (!t?.id || !t.title || t.is_streamable === false || t.is_delete || t.access?.stream === false) return null;
    const art = t.artwork || {};
    return {
      id: t.id,
      title: t.title,
      artist: t.user?.name || t.user?.handle || '',
      durSec: Number(t.duration) || 0,
      cover: art['480x480'] || art['150x150'] || art['1000x1000'] || null,
      link: t.permalink ? `https://audius.co${t.permalink}` : null,
      streamUrl: `${base()}/tracks/${encodeURIComponent(t.id)}/stream?${qs({})}`,
      source: 'audius',
    };
  };

  async function get(path, params) {
    const r = await f(`${base()}${path}?${qs(params)}`);
    if (r.status === 404) throw new AudiusError('not-found');
    if (!r.ok) throw new AudiusError('http', `audius ${path} ${r.status}`);
    return (await r.json())?.data;
  }

  /** Streamable tracks matching a text query, in Audius' relevance order. */
  async function search(query, limit = 5) {
    const q = String(query || '').trim().slice(0, 200);
    if (!q) return [];
    return ((await get('/tracks/search', { query: q, limit: String(limit) })) || []).map(track).filter(Boolean);
  }

  /** An audius.co link -> one track, or the tracks of a playlist/album (up to 100). */
  async function resolve(url) {
    const d = await get('/resolve', { url: String(url).trim() });
    if (!d) throw new AudiusError('not-found');
    if (d.playlist_name || d.playlist_id) {
      const tracks = (await get(`/playlists/${encodeURIComponent(d.id || d.playlist_id)}/tracks`, {})) || [];
      return tracks.map(track).filter(Boolean).slice(0, 100);
    }
    const t = track(d);
    if (!t) throw new AudiusError('not-found');
    return [t];
  }

  const stream = (url) => openStream(f, url, log);

  return { search, resolve, stream };
}

export const audius = createAudius();

