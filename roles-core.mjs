// Role Studio core: the panel model, what may be handed out, what a click does, and storage.
// No Discord message building here (see roles-view.mjs); the bot and the website both go through these rules.
import { randomBytes } from 'node:crypto';
import { PermissionFlagsBits as P } from 'discord.js';

export const MODES = ['buttons', 'menu', 'both'];
export const BEHAVIORS = ['toggle', 'single', 'verify', 'remove'];
export const BUTTON_COLORS = ['gray', 'blurple', 'green', 'red'];
export const ACCENTS = { none: null, lime: '#C8F135', coral: '#FF5A47', pink: '#FF8FB8', violet: '#8F7BFF', ocean: '#4CC9F0', mint: '#35D9A0', gold: '#F2C14E', snow: '#F4F4F0' };
export const BANNERS = ['auto', 'url', 'none'];
export const THUMBS = ['none', 'server', 'url'];
export const LIMITS = { panels: 25, items: 25, itemsBoth: 20, name: 60, title: 100, text: 1500, footer: 200, placeholder: 100, label: 80, desc: 100, url: 512 };
export const maxItems = (mode) => (mode === 'both' ? LIMITS.itemsBoth : LIMITS.items);

/** Roles carrying any of these can never be picked by members themselves. */
export const DANGEROUS = ['Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'ManageWebhooks', 'ManageMessages', 'ManageThreads',
  'ManageEvents', 'BanMembers', 'KickMembers', 'ModerateMembers', 'ManageNicknames', 'ViewAuditLog', 'MentionEveryone', 'ManageEmojisAndStickers',
  'ManageGuildExpressions', 'MuteMembers', 'DeafenMembers', 'MoveMembers', 'ViewGuildInsights', 'ViewCreatorMonetizationAnalytics'];

/** Why a role cannot go on a panel: null when it can. */
export function roleIssue(role, me, guildId) {
  if (!role) return 'gone';
  if (role.id === guildId) return 'everyone';
  if (role.managed) return 'managed';
  if (DANGEROUS.some((k) => P[k] != null && role.permissions?.has(P[k]))) return 'privileged';
  if (!me?.roles?.highest || role.comparePositionTo(me.roles.highest) >= 0) return 'above';
  return null;
}

/** An admin may only put roles on a panel that sit below their own highest role, as when assigning by hand. */
export function actorCanGrant(role, member, guild, { botOwner = false } = {}) {
  if (botOwner || (member && member.id === guild.ownerId)) return true;
  const top = member?.roles?.highest;
  return !!top && role.comparePositionTo(top) < 0;
}

/* ---------------------------------------------------------------- input */
export const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, Math.max(0, n - 1))}…` : t; };
const str = (v, n) => { const t = String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim(); return t ? t.slice(0, n) : ''; };
const SNOWFLAKE = /^\d{17,20}$/;

export function parseColor(input) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(input ?? '').trim());
  return m ? `#${m[1].toUpperCase()}` : null;
}
export function parseUrl(input) {
  const s = String(input ?? '').trim();
  if (!s || s.length > LIMITS.url) return null;
  try { const u = new URL(s); return u.protocol === 'https:' && u.hostname.includes('.') ? u.href : null; } catch { return null; }
}
const CUSTOM_EMOJI = /^<(a?):([A-Za-z0-9_]{2,32}):(\d{17,20})>$/;
const UNICODE_EMOJI = /^(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)$/u;
/** A unicode emoji, a custom emoji code, or the name of one of the server's emojis (`:pepe:` or `pepe`). */
export function parseEmoji(input, guildEmojis) {
  const s = String(input ?? '').trim();
  if (!s) return { ok: true, emoji: '' };
  if (CUSTOM_EMOJI.test(s) || UNICODE_EMOJI.test(s)) return { ok: true, emoji: s };
  const name = s.replace(/^:|:$/g, '').toLowerCase();
  const found = [...(guildEmojis?.values?.() ?? [])].find((e) => String(e.name).toLowerCase() === name);
  return found ? { ok: true, emoji: `<${found.animated ? 'a' : ''}:${found.name}:${found.id}>` } : { ok: false, emoji: '' };
}

/** Every panel setting, cleaned and with defaults. Unknown values fall back instead of failing. */
export function normalizePanel(d = {}) {
  const mode = MODES.includes(d.mode) ? d.mode : 'buttons';
  const seen = new Set();
  const items = (Array.isArray(d.items) ? d.items : []).filter((x) => x && SNOWFLAKE.test(x.role) && !seen.has(x.role) && seen.add(x.role))
    .slice(0, maxItems(mode))
    .map((x) => ({ role: x.role, label: str(x.label, LIMITS.label), emoji: CUSTOM_EMOJI.test(x.emoji) || UNICODE_EMOJI.test(x.emoji) ? x.emoji : '', desc: str(x.desc, LIMITS.desc), color: BUTTON_COLORS.includes(x.color) ? x.color : 'gray' }));
  return {
    title: str(d.title, LIMITS.title), text: str(d.text, LIMITS.text), footer: str(d.footer, LIMITS.footer), placeholder: str(d.placeholder, LIMITS.placeholder),
    mode,
    behavior: BEHAVIORS.includes(d.behavior) ? d.behavior : 'toggle',
    max: Math.min(LIMITS.items, Math.max(0, Math.trunc(Number(d.max) || 0))),
    required: SNOWFLAKE.test(d.required) ? d.required : null,
    accent: d.accent ? parseColor(d.accent) : null,
    banner: BANNERS.includes(d.banner) ? d.banner : 'auto',
    bannerUrl: parseUrl(d.bannerUrl) ?? '',
    thumb: THUMBS.includes(d.thumb) ? d.thumb : 'none',
    thumbUrl: parseUrl(d.thumbUrl) ?? '',
    showList: d.showList !== false,
    hint: d.hint !== false,
    clear: d.clear === true,
    items,
  };
}

/* ---------------------------------------------------------------- what a click does */
/**
 * @param {object} panel normalized panel
 * @param {string[]} chosen role ids the member clicked or selected
 * @param {Iterable<string>} has role ids the member holds
 * @returns {{add:string[], remove:string[], note: null|'already'|'nothing'|'limit'}}
 */
export function planClick(panel, chosen, has) {
  const inPanel = new Set(panel.items.map((x) => x.role));
  const picked = [...new Set(chosen)].filter((id) => inPanel.has(id));
  const mine = new Set([...has].filter((id) => inPanel.has(id)));
  const add = [], remove = [];
  let note = null;
  if (panel.behavior === 'single') {
    const one = picked.at(-1);
    if (one && mine.has(one)) remove.push(one);
    else if (one) { add.push(one); remove.push(...mine); }
  } else if (panel.behavior === 'verify') {
    add.push(...picked.filter((id) => !mine.has(id)));
    if (picked.length && !add.length) note = 'already';
  } else if (panel.behavior === 'remove') {
    remove.push(...picked.filter((id) => mine.has(id)));
    if (picked.length && !remove.length) note = 'nothing';
  } else {
    for (const id of picked) (mine.has(id) ? remove : add).push(id);
  }
  if (panel.max > 0 && panel.behavior !== 'single') {
    const room = Math.max(0, panel.max - (mine.size - remove.length));
    if (add.length > room) { add.length = room; note = 'limit'; }
  }
  return { add, remove, note };
}

/* ---------------------------------------------------------------- storage */
export const newPanelId = () => randomBytes(8).toString('base64url').replace(/[-_]/g, 'x').slice(0, 10);
export const legacyId = (guildId) => `L${guildId}`;

/** JSONB may come back as a string (or a string inside a string): read either. */
const asJson = (v) => { let x = v; for (let k = 0; k < 2 && typeof x === 'string'; k++) { try { x = JSON.parse(x); } catch { return null; } } return x; };
const fromRow = (r) => r && {
  id: r.id, guildId: r.guild_id, name: r.name, data: normalizePanel(asJson(r.data) || {}), channelId: r.channel_id || null, messageId: r.message_id || null,
  rev: Number(r.rev) || 1, uses: Number(r.uses) || 0,
};

export function pgStore(sql) {
  return {
    async init() {
      await sql`CREATE TABLE IF NOT EXISTS role_panels (id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, name TEXT NOT NULL, data JSONB NOT NULL DEFAULT '{}'::jsonb, channel_id TEXT, message_id TEXT, rev INTEGER NOT NULL DEFAULT 1, uses BIGINT NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE INDEX IF NOT EXISTS role_panels_guild ON role_panels (guild_id)`;
    },
    async list(guildId) { return (await sql`SELECT * FROM role_panels WHERE guild_id = ${guildId} ORDER BY created_at`).map(fromRow); },
    async get(id) { return fromRow((await sql`SELECT * FROM role_panels WHERE id = ${id}`)[0]) || null; },
    async insert(p) {
      await sql`INSERT INTO role_panels (id, guild_id, name, data, channel_id, message_id) VALUES (${p.id}, ${p.guildId}, ${p.name}, ${JSON.stringify(p.data)}::jsonb, ${p.channelId}, ${p.messageId}) ON CONFLICT (id) DO NOTHING`;
    },
    async save(p) {
      await sql`UPDATE role_panels SET name = ${p.name}, data = ${JSON.stringify(p.data)}::jsonb, channel_id = ${p.channelId}, message_id = ${p.messageId}, rev = ${p.rev}, updated_at = now() WHERE id = ${p.id}`;
    },
    async remove(id) { await sql`DELETE FROM role_panels WHERE id = ${id}`; },
    async used(id) { await sql`UPDATE role_panels SET uses = uses + 1 WHERE id = ${id}`; },
    /** Moves the one-panel-per-server setup of the first role feature into Role Studio (runs once per row). */
    async importLegacy() {
      const table = await sql`SELECT to_regclass('self_role_panels') AS t`;
      if (!table[0]?.t) return 0;
      await sql`ALTER TABLE self_role_panels ADD COLUMN IF NOT EXISTS moved BOOLEAN NOT NULL DEFAULT false`;
      const rows = await sql`SELECT * FROM self_role_panels WHERE moved = false`;
      let n = 0;
      for (const r of rows) {
        const panel = legacyPanel(r);
        if (panel) { await this.insert(panel); n++; }
        await sql`UPDATE self_role_panels SET moved = true WHERE guild_id = ${r.guild_id}`;
      }
      return n;
    },
  };
}

export function legacyPanel(row) {
  const roles = asJson(row.roles);
  if (!Array.isArray(roles) || !roles.length) return null;
  return {
    id: legacyId(row.guild_id), guildId: row.guild_id, name: 'Roles', channelId: row.channel_id || null, messageId: row.message_id || null, rev: 1, uses: 0,
    data: normalizePanel({ title: row.title || '', text: row.description || '', mode: 'menu', banner: 'none', accent: row.color, items: roles.map((r) => ({ role: r.id, label: r.label || '' })) }),
  };
}

export function memoryStore() {
  const map = new Map();
  const copy = (p) => p && structuredClone(p);
  return {
    async init() {},
    async list(guildId) { return [...map.values()].filter((p) => p.guildId === guildId).map(copy); },
    async get(id) { return copy(map.get(id)) || null; },
    async insert(p) { if (!map.has(p.id)) map.set(p.id, copy({ rev: 1, uses: 0, channelId: null, messageId: null, ...p })); },
    async save(p) { if (map.has(p.id)) map.set(p.id, copy({ ...map.get(p.id), ...p })); },
    async remove(id) { map.delete(id); },
    async used(id) { const p = map.get(id); if (p) p.uses++; },
    async importLegacy() { return 0; },
  };
}
