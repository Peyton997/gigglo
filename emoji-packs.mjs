// Extra emoji packs (animated hug/kiss/pat, Bubu & Dudu, blurple UI icons, Discord utility icons, pastel chests).
// The files live in emoji/packs/ (manifest.json) and are uploaded once as the bot's *application emojis* (named ggp_<key>), so
// they work in every server and in DMs without any setup. Until an emoji is uploaded (or if anything fails) nothing is shown
// and the normal text stays, so a missing emoji never breaks a message. EMOJI_PACKS=0 switches the whole thing off.
//
// For other modules (via globalThis.__pack):
//   str(key)       '<a:ggp_hug_1:123>' for message text, or '' while the emoji is not available
//   obj(key)       {id, name, animated} for buttons and select menus, or undefined
//   pick(group)    a random emoji of a group as text ('' if none is available)
//   chest(n)       a pastel chest, a different colour for every n
import { Events } from 'discord.js';

export const PREFIX = 'ggp_';
export const GROUPS = {
  hug: ['hug_1', 'hug_2', 'bubu_hug'],
  kiss: ['kiss_1', 'kiss_2'],
  pat: ['pat_1'],
  love: ['love_pair', 'kiss_1', 'bubu_hug'],
  winter: ['xmas_wink', 'bubu_hop_blue', 'bubu_hop_yellow', 'bubu_present'],
};
export const CHESTS = ['chest_sakurarose', 'chest_glaciersky', 'chest_pistachiolime', 'chest_sunbeamgold', 'chest_lilacperiwinkle', 'chest_coralblush', 'chest_seafoammint',
  'chest_wisterialavender', 'chest_apricotpeach', 'chest_aqualagoon', 'chest_orchidmagenta', 'chest_powderblue', 'chest_champagnecream', 'chest_almondsand', 'chest_pearlcloud'];

/** key -> {id, animated}, filled by sync() */
export const ids = new Map();

export const str = (key) => { const e = ids.get(key); return e ? `<${e.animated ? 'a' : ''}:${PREFIX}${key}:${e.id}>` : ''; };
export const obj = (key) => { const e = ids.get(key); return e ? { id: e.id, name: PREFIX + key, animated: !!e.animated } : undefined; };
export function pick(group, rnd = Math.random) {
  const have = (GROUPS[group] || []).filter((k) => ids.has(k));
  return have.length ? str(have[Math.floor(rnd() * have.length)]) : '';
}
export const chest = (n) => str(CHESTS[((Number(n) || 0) % CHESTS.length + CHESTS.length) % CHESTS.length]);

/** Upload what is missing, remember every id. Safe to call again (it only uploads what is not there yet). */
export async function sync(client, { dir = new URL('./emoji/packs/', import.meta.url).pathname, log = console.log } = {}) {
  const manifest = await Bun.file(dir + 'manifest.json').json();
  const have = new Map();
  for (const e of (await client.application.emojis.fetch()).values()) have.set(e.name, e);
  let added = 0, failed = 0;
  for (const [key, m] of Object.entries(manifest)) {
    const name = PREFIX + key;
    let e = have.get(name);
    if (!e) {
      try {
        e = await client.application.emojis.create({ attachment: Buffer.from(await Bun.file(dir + m.file).bytes()), name });
        added++;
      } catch (err) {
        failed++; log('[emoji-packs] upload failed:', key, err?.message);
        if (/rate|limit|too many/i.test(String(err?.message))) break;
        continue;
      }
    }
    ids.set(key, { id: e.id, animated: !!(e.animated ?? m.animated) });
  }
  log(`[emoji-packs] ready: ${ids.size}/${Object.keys(manifest).length} (${added} uploaded${failed ? `, ${failed} failed, will retry next start` : ''})`);
  return ids;
}

export async function install(G) {
  globalThis.__pack = { str, obj, pick, chest };
  if (Bun.env.EMOJI_PACKS === '0') return console.log('[emoji-packs] switched off (EMOJI_PACKS=0)');
  const { client } = G;
  const go = () => sync(client).catch((e) => console.error('[emoji-packs] sync failed, nothing is shown:', e?.message));
  if (client.isReady?.()) go(); else client.once(Events.ClientReady, go);
}
