// Audius as a free backup audio source (full-length streams, mostly independent music).
// It is only used when YouTube fails, and only for results that really are the song Spotify named:
// playing a wrong song is worse than playing nothing.
//   AUDIUS_API   override the API host (default https://api.audius.co/v1)
//   AUDIUS=off   turn it off

const APP = 'Gigglo';

const clean = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[\(\[][^\)\]]*[\)\]]/g, ' ').replace(/\b(feat|ft|featuring|with|prod|official|audio|video|lyrics?|hd|hq)\b.*$/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const tokens = (s) => clean(s).split(' ').filter(Boolean);

/**
 * Is this search result the song Spotify named? Needs every word of the song name in the title, one
 * artist (all words) in the title or uploader name, and a length within a few seconds.
 * Without a song name (plain name searches) there is nothing to compare, so it is accepted.
 */
export function matchesSong(c, want = {}) {
  if (!want.name) return true;
  const title = new Set(tokens(c.title));
  const name = tokens(want.name);
  if (!name.length || !name.every((w) => title.has(w))) return false;
  const seen = new Set([...title, ...tokens(c.channel?.name)]);
  const artists = (want.artists || []).map(tokens).filter((t) => t.length);
  if (artists.length && !artists.some((t) => t.every((w) => seen.has(w)))) return false;
  const dur = Number(want.durSec) || 0;
  const len = Number(c.durationInSec ?? c.durSec) || 0;
  if (dur && len && Math.abs(len - dur) > Math.max(10, Math.round(dur * 0.06))) return false;
  return true;
}

/** @param {{ fetch?: typeof fetch, env?: () => Record<string, string | undefined> }} [opts] */
export function createAudius(opts = {}) {
  const f = opts.fetch || ((...a) => globalThis.fetch(...a));
  const env = opts.env || (() => process.env);
  const base = () => (env().AUDIUS_API || 'https://api.audius.co/v1').replace(/\/+$/, '');
  const enabled = () => String(env().AUDIUS || '').toLowerCase() !== 'off';

  /** Streamable tracks for a text query; `url` can be handed straight to ffmpeg. */
  async function search(query, limit = 8) {
    const q = String(query || '').trim();
    if (!q || !enabled()) return [];
    const r = await f(`${base()}/tracks/search?${new URLSearchParams({ query: q, app_name: APP, limit: String(limit) })}`);
    if (!r.ok) throw new Error(`audius search ${r.status}`);
    const out = [];
    for (const t of (await r.json())?.data || []) {
      if (!t?.id || !t.title || t.is_streamable === false || t.is_delete || t.access?.stream === false) continue;
      out.push({
        id: t.id, url: `${base()}/tracks/${encodeURIComponent(t.id)}/stream?app_name=${APP}`, title: t.title,
        durationInSec: Number(t.duration) || 0, channel: { name: t.user?.name || t.user?.handle || '' }, source: 'audius',
      });
    }
    return out;
  }

  return { search, enabled };
}

export const audius = createAudius();
export const isAudiusUrl = (u) => /\/v1\/tracks\/[^/]+\/stream\b/.test(String(u)) && /audius/i.test(String(u));
