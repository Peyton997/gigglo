// Components V2 messages of Role Studio: the public panel, the member's answer and the studio screens.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, ContainerBuilder, MediaGalleryBuilder,
  MediaGalleryItemBuilder, RoleSelectMenuBuilder, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder, TextDisplayBuilder, ThumbnailBuilder,
} from 'discord.js';
import { ACCENTS, BEHAVIORS, BUTTON_COLORS, LIMITS, MODES, clip, maxItems } from './roles-core.mjs';
import { t } from './roles-text.mjs';
import { card, payload } from './v2.mjs';

const STYLE = { gray: ButtonStyle.Secondary, blurple: ButtonStyle.Primary, green: ButtonStyle.Success, red: ButtonStyle.Danger };
const TEXT_BUDGET = 3700;
const td = (s) => new TextDisplayBuilder().setContent(s);
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const button = (id, label, style = ButtonStyle.Secondary, emoji) => { const b = new ButtonBuilder().setCustomId(id).setLabel(clip(label, 80)).setStyle(style); if (emoji) b.setEmoji(emoji); return b; };
const select = (id, placeholder, options, { min = 1, max = 1 } = {}) => new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(clip(placeholder, 150)).setMinValues(min).setMaxValues(max)
  .addOptions(options.map((o) => {
    const x = new StringSelectMenuOptionBuilder().setLabel(clip(o.label, 100)).setValue(o.value);
    if (o.description) x.setDescription(clip(o.description, 100));
    if (o.emoji) x.setEmoji(o.emoji);
    if (o.default) x.setDefault(true);
    return x;
  }));

/** Components Discord counts against its limit of 40 (nested ones included). */
export function countComponents(node) {
  const json = typeof node?.toJSON === 'function' ? node.toJSON() : node;
  if (!json) return 0;
  return 1 + [...(json.components || []), ...(json.accessory ? [json.accessory] : [])].reduce((n, c) => n + countComponents(c), 0);
}

export function hintText(panel, lang) {
  const d = panel.data ?? panel;
  const key = d.behavior === 'toggle' ? (d.mode === 'menu' ? 'hint_toggle_m' : 'hint_toggle_b') : `hint_${d.behavior}`;
  return `${t(lang, key)}${d.max > 0 && d.behavior !== 'single' && d.behavior !== 'remove' ? ` ${t(lang, 'hint_max', { n: d.max })}` : ''}`;
}

function roleLines(items, budget) {
  const line = (x, withDesc) => `${x.emoji || '▫️'} <@&${x.role}>${withDesc && x.desc ? ` — ${x.desc}` : ''}`;
  let out = items.map((x) => line(x, true)).join('\n');
  if (out.length > budget) out = items.map((x) => line(x, false)).join('\n');
  return clip(out, budget);
}

/**
 * The message members see.
 * @param {object} panel stored panel
 * @param {object} o { lang, roles: Map(id -> {id,name,color}) of roles that can be handed out, bannerUrl, thumbUrl, preview, ephemeral }
 */
export function buildPanel(panel, { lang, roles, bannerUrl = '', thumbUrl = '', preview = false, ephemeral = false }) {
  const d = panel.data;
  const items = d.items.filter((x) => roles.has(x.role));
  const id = (kind, extra) => (preview ? `rsp:${kind}${extra ? `:${extra}` : ''}` : `${kind}:${panel.id}${extra ? `:${extra}` : ''}`);
  const c = new ContainerBuilder();
  if (d.accent) c.setAccentColor(parseInt(d.accent.slice(1), 16));
  if (bannerUrl) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(bannerUrl)));

  const footer = d.footer || (d.hint && items.length ? hintText(panel, lang) : '');
  const top = [d.title ? `## ${d.title}` : '', d.text].filter(Boolean).join('\n');
  const list = d.showList && items.length ? roleLines(items, TEXT_BUDGET - top.length - footer.length) : '';
  const head = [top, list].filter(Boolean).join('\n\n');
  if (head) {
    if (thumbUrl) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td(head)).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumbUrl)));
    else c.addTextDisplayComponents(td(head));
  }

  const rows = [];
  if (d.mode !== 'menu') {
    for (let k = 0; k < items.length; k += 5) {
      rows.push(row(...items.slice(k, k + 5).map((x) => button(id('rp', x.role), x.label || roles.get(x.role).name, STYLE[x.color], x.emoji))));
    }
  }
  if (d.mode !== 'buttons' && items.length) {
    rows.push(row(select(id('rpm'), d.placeholder || t(lang, 'menu_ph'),
      items.map((x) => ({ label: x.label || roles.get(x.role).name, value: x.role, description: x.desc || undefined, emoji: x.emoji || undefined })),
      { min: 1, max: d.behavior === 'single' ? 1 : items.length })));
  }
  if (rows.length) {
    if (head) c.addSeparatorComponents(sep());
    c.addActionRowComponents(...rows);
  }

  const clear = d.clear && d.behavior !== 'verify' && items.length > 0;
  if (footer || clear) {
    if (rows.length || head) c.addSeparatorComponents(sep());
    if (clear) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td(`-# ${footer || t(lang, 'clear_foot')}`)).setButtonAccessory(button(id('rpx'), t(lang, 'clear'))));
    else c.addTextDisplayComponents(td(`-# ${footer}`));
  }
  if (!head && !rows.length) c.addTextDisplayComponents(td(t(lang, 'pub_noroles')));

  // Discord allows 40 components; drop the divider lines first if a big panel goes over
  while (countComponents(c) > 40) {
    const at = c.components.findIndex((x) => x instanceof SeparatorBuilder);
    if (at < 0) break;
    c.components.splice(at, 1);
  }
  return payload(c, ephemeral);
}

/* ---------------------------------------------------------------- member answer */
export function resultCard(lang, { added = [], removed = [], mine = [], note = null, max = 0, unavailable = false, message = null }) {
  const list = (ids) => ids.map((id) => `<@&${id}>`).join(' ');
  const lines = message ? [message] : [
    added.length ? t(lang, 'r_added', { list: list(added) }) : '',
    removed.length ? t(lang, 'r_removed', { list: list(removed) }) : '',
    note ? t(lang, `r_${note}`, { n: max }) : '',
    unavailable ? t(lang, 'r_unavailable') : '',
    mine.length ? t(lang, 'r_mine', { list: list(mine) }) : t(lang, 'r_none'),
  ];
  return card({ text: lines.filter(Boolean).join('\n'), ephemeral: true });
}

/* ---------------------------------------------------------------- studio screens */
const studio = (o) => card({ ...o, ephemeral: true });
const modeLabel = (lang, m) => t(lang, `mode_${m}`);

export function homeView(lang, panels, { notice = '' } = {}) {
  const lines = panels.map((p) => `• **${clip(p.name, 50)}** — ${modeLabel(lang, p.data.mode)} · ${p.data.items.length} · ${p.channelId ? `<#${p.channelId}>` : '📝'}`);
  const rows = [];
  if (panels.length) rows.push(row(select('rs:open', t(lang, 'open_ph'), panels.map((p) => ({ label: p.name, value: p.id, description: `${modeLabel(lang, p.data.mode)} · ${p.data.items.length}`, emoji: p.channelId ? '📤' : '📝' })))));
  rows.push(row(button('rs:new', t(lang, 'b_new'), ButtonStyle.Primary, '✨'), button('rs:quick:colors', t(lang, 'b_colors'), ButtonStyle.Secondary, '🎨'), button('rs:quick:pings', t(lang, 'b_pings'), ButtonStyle.Secondary, '🔔')));
  return studio({ title: t(lang, 'home_title'), text: [notice, t(lang, 'home_text'), '', panels.length ? lines.join('\n') : t(lang, 'home_empty')].filter((x, i) => i !== 0 || x).join('\n'), rows, footer: t(lang, 'home_foot') });
}

export function editorView(lang, panel, { usable, notice = '' }) {
  const d = panel.data;
  const good = d.items.filter((x) => usable.has(x.role));
  const link = panel.channelId ? `https://discord.com/channels/${panel.guildId}/${panel.channelId}/${panel.messageId}` : '';
  const text = [
    notice,
    panel.channelId ? t(lang, 'st_pub', { ch: panel.channelId, link }) : t(lang, 'st_draft'),
    t(lang, 's_line', { mode: modeLabel(lang, d.mode), behavior: t(lang, `bh_${d.behavior}`), n: d.items.length, max: maxItems(d.mode), uses: panel.uses }),
    '',
    good.length ? good.map((x) => `<@&${x.role}>`).join(' ') : t(lang, 'no_roles'),
    good.length < d.items.length ? t(lang, 'broken', { n: d.items.length - good.length }) : '',
  ].filter((x, i) => x || i === 3).join('\n');
  const rows = [
    row(button(`rs:texts:${panel.id}`, t(lang, 'b_texts'), ButtonStyle.Secondary, '✏️'), button(`rs:design:${panel.id}`, t(lang, 'b_design'), ButtonStyle.Secondary, '🎨'),
      button(`rs:roles:${panel.id}`, t(lang, 'b_roles'), good.length ? ButtonStyle.Secondary : ButtonStyle.Primary, '🧩'), button(`rs:rules:${panel.id}`, t(lang, 'b_rules'), ButtonStyle.Secondary, '⚙️')),
    row(button(`rs:preview:${panel.id}`, t(lang, 'b_preview'), ButtonStyle.Secondary, '👁️'), button(`rs:publish:${panel.id}`, t(lang, panel.channelId ? 'b_update' : 'b_publish'), ButtonStyle.Success, '📤'),
      button(`rs:dup:${panel.id}`, t(lang, 'b_dup'), ButtonStyle.Secondary, '📋'), button(`rs:del:${panel.id}`, t(lang, 'b_delete'), ButtonStyle.Danger, '🗑️')),
    row(button('rs:home', t(lang, 'b_all'), ButtonStyle.Secondary, '⬅️')),
  ];
  return studio({ title: `🛠️ ${clip(panel.name, 60)}`, text, rows });
}

export function designView(lang, panel, { notice = '' } = {}) {
  const d = panel.data;
  const accentKey = Object.keys(ACCENTS).find((k) => ACCENTS[k] === d.accent);
  const accents = [
    ...Object.keys(ACCENTS).map((k) => ({ label: t(lang, `acc_${k}`), value: k, default: k === accentKey })),
    { label: accentKey ? t(lang, 'acc_custom') : t(lang, 'acc_current', { hex: d.accent }), value: 'custom' },
  ];
  const onOff = (v) => t(lang, v ? 'on' : 'off');
  const toggle = (what, key, v) => button(`rs:${what}:${panel.id}`, `${t(lang, key)}: ${onOff(v)}`, v ? ButtonStyle.Success : ButtonStyle.Secondary);
  return studio({
    title: t(lang, 'design_title', { name: clip(panel.name, 50) }),
    text: [notice, t(lang, 'design_text')].filter(Boolean).join('\n'),
    rows: [
      row(select(`rs:mode:${panel.id}`, t(lang, 'mode_buttons'), MODES.map((m) => ({ label: t(lang, `mode_${m}`), value: m, description: t(lang, `mode_${m}_d`), default: d.mode === m, emoji: { buttons: '🔘', menu: '📑', both: '✨' }[m] })))),
      row(select(`rs:accent:${panel.id}`, accentKey ? t(lang, 'accent_ph') : t(lang, 'acc_current', { hex: d.accent }), accents)),
      row(select(`rs:banner:${panel.id}`, t(lang, d.banner === 'url' ? 'banner_url' : 'banner_auto'), [
        { label: t(lang, 'banner_auto'), value: 'auto', description: t(lang, 'banner_auto_d'), default: d.banner === 'auto', emoji: '🖼️' },
        { label: t(lang, 'banner_url'), value: 'url', description: t(lang, 'banner_url_d'), emoji: '🔗' },
        { label: t(lang, 'banner_none'), value: 'none', default: d.banner === 'none', emoji: '🚫' },
      ])),
      row(select(`rs:thumb:${panel.id}`, t(lang, d.thumb === 'url' ? 'thumb_url' : 'thumb_none'), ['none', 'server', 'url'].map((k) => ({ label: t(lang, `thumb_${k}`), value: k, default: d.thumb === k && k !== 'url' })))),
      row(toggle('list', 't_list', d.showList), toggle('hint', 't_hint', d.hint), toggle('clear', 't_clear', d.clear), button(`rs:view:${panel.id}`, t(lang, 'b_back'), ButtonStyle.Primary, '⬅️')),
    ],
  });
}

const colorName = (lang, c) => t(lang, `c_${c}`);

export function rolesView(lang, panel, { usable, existing, notice = '' }) {
  const d = panel.data;
  const lines = d.items.map((x, i) => `\`${String(i + 1).padStart(2)}\` ${x.emoji || '▫️'} <@&${x.role}>${x.label ? ` · “${clip(x.label, 30)}”` : ''}${usable.has(x.role) ? '' : ' ⚠️'}`);
  const rows = [row(new RoleSelectMenuBuilder().setCustomId(`rs:pick:${panel.id}`).setPlaceholder(t(lang, 'pick_ph')).setMinValues(0).setMaxValues(maxItems(d.mode))
    .setDefaultRoles(d.items.map((x) => x.role).filter((id) => existing.has(id))))];
  if (d.items.length) {
    rows.push(row(select(`rs:one:${panel.id}`, t(lang, 'one_ph'), d.items.map((x) => ({ label: existing.get(x.role)?.name || x.role, value: x.role, description: x.label || x.desc || undefined, emoji: x.emoji || undefined })))));
  }
  rows.push(row(...[d.items.length > 1 ? button(`rs:sort:${panel.id}`, t(lang, 'b_sort'), ButtonStyle.Secondary, '🔤') : null, button(`rs:view:${panel.id}`, t(lang, 'b_back'), ButtonStyle.Primary, '⬅️')].filter(Boolean)));
  return studio({ title: t(lang, 'roles_title', { name: clip(panel.name, 50) }), text: [notice, t(lang, 'roles_text'), '', clip(lines.join('\n') || t(lang, 'no_roles'), 3000)].filter((x, i) => x || i === 2).join('\n'), rows });
}

export function roleView(lang, panel, roleId, { existing, notice = '' }) {
  const items = panel.data.items;
  const at = items.findIndex((x) => x.role === roleId);
  const item = items[at];
  const name = existing.get(roleId)?.name || roleId;
  const none = t(lang, 'none_v');
  const text = t(lang, 'role_body', { id: roleId, label: item.label || name, emoji: item.emoji || none, desc: item.desc || none, pos: at + 1, n: items.length });
  return studio({
    title: t(lang, 'role_title', { name: clip(name, 60) }),
    text: [notice, text].filter(Boolean).join('\n'),
    rows: [
      row(select(`rs:color:${panel.id}:${roleId}`, t(lang, 'color_ph'), BUTTON_COLORS.map((c) => ({ label: colorName(lang, c), value: c, default: item.color === c, emoji: { gray: '⚪', blurple: '🟣', green: '🟢', red: '🔴' }[c] })))),
      row(button(`rs:rtext:${panel.id}:${roleId}`, t(lang, 'b_edit'), ButtonStyle.Primary, '✏️'),
        button(`rs:up:${panel.id}:${roleId}`, '⬆️').setDisabled(at === 0),
        button(`rs:down:${panel.id}:${roleId}`, '⬇️').setDisabled(at === items.length - 1),
        button(`rs:drop:${panel.id}:${roleId}`, t(lang, 'b_remove'), ButtonStyle.Danger),
        button(`rs:roles:${panel.id}`, t(lang, 'b_roles_back'), ButtonStyle.Secondary, '⬅️')),
    ],
  });
}

export function rulesView(lang, panel, { required = null, notice = '' } = {}) {
  const d = panel.data;
  const maxes = [0, 1, 2, 3, 5, 10];
  if (!maxes.includes(d.max)) maxes.push(d.max);
  const req = new RoleSelectMenuBuilder().setCustomId(`rs:require:${panel.id}`).setPlaceholder(t(lang, 'req_ph')).setMinValues(0).setMaxValues(1);
  if (required) req.setDefaultRoles(required);
  return studio({
    title: t(lang, 'rules_title', { name: clip(panel.name, 50) }),
    text: [notice, t(lang, 'rules_text')].filter(Boolean).join('\n'),
    rows: [
      row(select(`rs:behavior:${panel.id}`, t(lang, 'bh_toggle'), BEHAVIORS.map((b) => ({ label: t(lang, `bh_${b}`), value: b, description: t(lang, `bh_${b}_d`), default: d.behavior === b, emoji: { toggle: '🔁', single: '☝️', verify: '✅', remove: '➖' }[b] })))),
      row(select(`rs:max:${panel.id}`, t(lang, 'max_ph'), maxes.sort((a, b) => a - b).map((n) => ({ label: n ? t(lang, 'max_n', { n }) : t(lang, 'max_0'), value: String(n), default: d.max === n })))),
      row(req),
      row(button(`rs:view:${panel.id}`, t(lang, 'b_back'), ButtonStyle.Primary, '⬅️')),
    ],
  });
}

export function publishView(lang, panel, { current = null, notice = '' } = {}) {
  const channels = new ChannelSelectMenuBuilder().setCustomId(`rs:send:${panel.id}`).setPlaceholder(t(lang, 'ch_ph')).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
  if (current) channels.setDefaultChannels(current);
  return studio({
    title: t(lang, 'pub_title', { name: clip(panel.name, 50) }),
    text: [notice, t(lang, 'pub_text')].filter(Boolean).join('\n'),
    rows: [row(channels), row(...[panel.channelId ? button(`rs:refresh:${panel.id}`, t(lang, 'b_refresh'), ButtonStyle.Success, '🔄') : null, button(`rs:view:${panel.id}`, t(lang, 'b_back'), ButtonStyle.Primary, '⬅️')].filter(Boolean))],
  });
}

export const deleteView = (lang, panel) => studio({
  title: t(lang, 'del_title'), text: t(lang, 'del_text', { name: clip(panel.name, 60) }),
  rows: [row(button(`rs:delyes:${panel.id}`, t(lang, 'b_yes'), ButtonStyle.Danger, '🗑️'), button(`rs:view:${panel.id}`, t(lang, 'b_cancel')))],
});

export const quickView = (lang, kind, list) => studio({
  title: t(lang, `q_${kind}_title`), text: t(lang, 'q_text', { list: list.map((r) => `${r.emoji} **${r.name}**`).join('\n') }),
  rows: [row(button(`rs:quickgo:${kind}`, t(lang, 'b_create'), ButtonStyle.Success, '✅'), button('rs:home', t(lang, 'b_cancel')))],
});

export const noticeCard = (text) => card({ text, ephemeral: true });
export { LIMITS };
