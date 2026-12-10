// Components V2 helpers: one "card" = a container (no accent colour, so it has no coloured stripe and sits
// transparently on the chat background) with a title, text, optional thumbnail, fields, image, buttons/menus and a small footer.
// A V2 message carries NO content/embeds, and the flag can never be removed from it, so every later edit of such a message
// must be V2 as well (use plain() for short texts).
import {
  ActionRowBuilder, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, SectionBuilder,
  SeparatorBuilder, SeparatorSpacingSize, TextDisplayBuilder, ThumbnailBuilder,
} from 'discord.js';

export const V2 = MessageFlags.IsComponentsV2;
const TEXT_MAX = 3900; // Discord allows 4000 characters of text per message in total
const clip = (s, n) => (n <= 0 ? '' : String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));
const td = (s) => new TextDisplayBuilder().setContent(s);
const sep = (small = true) => new SeparatorBuilder().setDivider(true).setSpacing(small ? SeparatorSpacingSize.Small : SeparatorSpacingSize.Large);

/**
 * @param {object} o
 * @param {string} [o.title]    shown as a heading
 * @param {string} [o.text]     main text (markdown)
 * @param {{name:string,value:string}[]} [o.fields]  extra blocks under a divider
 * @param {string} [o.thumb]    small picture on the right of the title/text
 * @param {string} [o.image]    big picture under the text
 * @param {string} [o.footer]   small grey line at the bottom
 * @param {ActionRowBuilder[]} [o.rows]  buttons / select menus, kept inside the card
 * @param {number} [o.accent]   optional stripe colour (leave out for the transparent look)
 * @param {boolean} [o.ephemeral]
 */
export function card(o = {}) {
  const head = [o.title ? `## ${o.title}` : '', o.text || ''].filter(Boolean).join('\n');
  const c = new ContainerBuilder();
  if (o.accent != null) c.setAccentColor(o.accent);
  let budget = TEXT_MAX - (o.footer ? o.footer.length + 4 : 0);
  const take = (s) => { const t = clip(s, Math.max(0, budget)); budget -= t.length; return t; };
  if (head) {
    const text = take(head);
    if (o.thumb) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td(text)).setThumbnailAccessory(new ThumbnailBuilder().setURL(o.thumb)));
    else c.addTextDisplayComponents(td(text));
  }
  for (const f of o.fields || []) {
    const t = take(`**${f.name}**\n${f.value}`);
    if (!t) break;
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td(t));
  }
  if (o.image) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(o.image)));
  const rows = (o.rows || []).filter(Boolean);
  if (rows.length) c.addSeparatorComponents(sep()).addActionRowComponents(...rows);
  if (o.footer) c.addSeparatorComponents(sep()).addTextDisplayComponents(td(`-# ${o.footer}`));
  return payload(c, o.ephemeral);
}

/** A container (or several) as a sendable message body. */
export function payload(containers, ephemeral = false) {
  return { components: [].concat(containers), flags: V2 | (ephemeral ? MessageFlags.Ephemeral : 0), allowedMentions: { parse: [] } };
}

/** A short text as a V2 message (for edits of a message that is already V2). */
export const plain = (text, ephemeral = false) => card({ text: clip(text, TEXT_MAX), ephemeral });

/** Only the rows with the given custom ids stay, handy for "same card, buttons off" re-renders. */
export const row = (...components) => new ActionRowBuilder().addComponents(...components);
