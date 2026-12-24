// Custom emoji for every server. The Prism set (emoji-art.mjs, PNGs in emoji/) is uploaded once as the bot's own
// *application emojis* (named g2_<key>; they work in every server and in DMs without anything being set up), and
// outgoing messages then show them instead of the plain unicode emojis.
//
//   * Only message text is changed (content, embed title/description/fields, text displays). Buttons, select menus,
//     footers and author lines are left alone because custom emojis do not render there.
//   * If a field would grow past Discord's length limit it keeps its unicode emojis.
//   * Anything goes wrong (no permission, rate limit, offline) -> the unicode emojis simply stay. GG_EMOJI=0 switches it off.
// Installed by app.ts through globalThis.__loadEmoji (see install()).
import { Events, MessagePayload } from 'discord.js';
import { ICONS } from './emoji-art.mjs';

// A new look gets a new prefix: the set is then uploaded on its own, and messages sent earlier keep the old emojis.
export const PREFIX = 'g2_';
const VS16 = '️';

/** unicode emoji (without the variation selector) -> icon key */
export const CHAR_TO_KEY = new Map(ICONS.flatMap((i) => i.chars.map((c) => [c.replace(VS16, ''), i.key])));
const ESC = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RX = new RegExp(`(${[...CHAR_TO_KEY.keys()].sort((a, b) => b.length - a.length).map(ESC).join('|')})${VS16}?`, 'gu');

/** Replace the known unicode emojis in `text` using `ids` (key -> application emoji id). */
export function emojify(text, ids, limit = Infinity) {
  if (typeof text !== 'string' || !text || !ids.size) return text;
  const out = text.replace(RX, (m, ch) => {
    const id = ids.get(CHAR_TO_KEY.get(ch));
    return id ? `<:${PREFIX}${CHAR_TO_KEY.get(ch)}:${id}>` : m;
  });
  return out.length <= limit ? out : text;
}

const text = (o, k, ids, limit) => { if (o && typeof o[k] === 'string') o[k] = emojify(o[k], ids, limit); };
function components(list, ids) {
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || typeof c !== 'object') continue;
    if (c.type === 10) text(c, 'content', ids, 4000); // text display
    components(c.components, ids); // containers, sections, action rows
    c.accessory && components([c.accessory], ids);
  }
}
/** Change a message body (the JSON discord.js is about to send) in place. */
export function patchBody(body, ids) {
  if (!body || typeof body !== 'object' || !ids.size) return body;
  text(body, 'content', ids, 2000);
  for (const e of Array.isArray(body.embeds) ? body.embeds : []) {
    if (!e || typeof e !== 'object') continue;
    text(e, 'title', ids, 256);
    text(e, 'description', ids, 4096);
    for (const f of Array.isArray(e.fields) ? e.fields : []) { text(f, 'name', ids, 256); text(f, 'value', ids, 1024); }
  }
  components(body.components, ids);
  return body;
}

export const ids = new Map(); // icon key -> application emoji id (filled by sync)
let patched = false;
function hook() {
  if (patched) return;
  patched = true;
  const orig = MessagePayload.prototype.resolveBody;
  MessagePayload.prototype.resolveBody = function (...a) {
    const r = orig.apply(this, a);
    try { patchBody(this.body, ids); } catch { /* never block a message because of an emoji */ }
    return r;
  };
}

/** Upload what is missing and remember every id. Safe to call again. */
export async function sync(client, { dir = new URL('./emoji/', import.meta.url).pathname, log = console.log } = {}) {
  const have = new Map();
  for (const e of (await client.application.emojis.fetch()).values()) have.set(e.name, e.id);
  let added = 0;
  for (const icon of ICONS) {
    const name = PREFIX + icon.key;
    if (!have.has(name)) {
      try {
        const e = await client.application.emojis.create({ attachment: await Bun.file(dir + icon.key + '.png').bytes().then(Buffer.from), name });
        have.set(name, e.id); added++;
      } catch (err) { log('[emoji] upload failed:', icon.key, err?.message); continue; }
    }
    ids.set(icon.key, have.get(name));
  }
  log(`[emoji] ready: ${ids.size}/${ICONS.length} custom emojis (${added} uploaded)`);
  return ids;
}

export async function install(G) {
  if (Bun.env.GG_EMOJI === '0') return console.log('[emoji] switched off (GG_EMOJI=0)');
  const { client } = G;
  hook();
  const go = () => sync(client).catch((e) => console.error('[emoji] sync failed, keeping unicode emojis:', e?.message));
  if (client.isReady?.()) go();
  else client.once(Events.ClientReady, go);
}
