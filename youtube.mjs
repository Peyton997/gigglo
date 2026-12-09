// YouTube audio source for the music module (search + audio stream), built on youtubei.js.
// play-dl's YouTube parser broke when YouTube changed its pages, so this uses a maintained library.
// Optional env YT_COOKIE (a cookie header string from a logged-in browser) helps when YouTube
// asks the server to "sign in to confirm you're not a bot".
import { Readable } from 'node:stream';

// Tried in this order. ANDROID_VR needs neither a PO token nor deciphering; the others are backups.
export const CLIENTS = ['ANDROID_VR', 'TV', 'IOS', 'WEB'];

async function defaultCreate() {
  const { Innertube, Log } = await import('youtubei.js');
  try { Log?.setLevel?.(Log.Level.ERROR); } catch { /* quieter logs are optional */ }
  return Innertube.create({ cookie: process.env.YT_COOKIE || undefined });
}

const ID_RE = /(?:[?&]v=|youtu\.be\/|\/shorts\/|\/embed\/)([\w-]{11})/;
export const videoId = (input) => {
  const s = String(input || '').trim();
  return /^[\w-]{11}$/.test(s) ? s : ID_RE.exec(s)?.[1] || null;
};

/** @param {{ create?: () => Promise<any>, log?: (...a: any[]) => void }} [opts] */
export function createYoutube(opts = {}) {
  const create = opts.create || defaultCreate;
  const log = opts.log || ((...a) => console.error('[music]', ...a));
  let session = null;

  const get = () => {
    if (!session) session = create().catch((e) => { session = null; throw e; });
    return session;
  };

  /** Up to `limit` playable videos (live streams have no length and are skipped). */
  async function search(query, limit = 6) {
    const q = String(query || '').trim();
    if (!q) return [];
    try {
      const res = await (await get()).search(q, { type: 'video' });
      const out = [];
      for (const v of res.results || []) {
        const id = v?.video_id || v?.id;
        const sec = Number(v?.duration?.seconds) || 0;
        if (v?.type !== 'Video' || !id || !sec) continue;
        out.push({
          id, url: `https://www.youtube.com/watch?v=${id}`,
          title: v.title?.text || String(v.title || ''), durationInSec: sec, channel: { name: v.author?.name || '' },
        });
        if (out.length >= limit) break;
      }
      return out;
    } catch (e) {
      session = null; // start from a fresh session next time
      throw e;
    }
  }

  /** Audio of a video as a Node stream ffmpeg can read. Tries each client until one works. */
  async function stream(urlOrId) {
    const id = videoId(urlOrId);
    if (!id) throw new Error('not a youtube video: ' + urlOrId);
    const yt = await get();
    let last = null;
    for (const client of CLIENTS) {
      try {
        const web = await yt.download(id, { type: 'audio', quality: 'best', client });
        return { stream: Readable.fromWeb(web), type: 'arbitrary', client };
      } catch (e) {
        last = e;
        log(`youtube client ${client} failed:`, e?.message);
      }
    }
    session = null;
    throw last || new Error('no youtube client worked');
  }

  return { search, stream };
}

export const youtube = createYoutube();
