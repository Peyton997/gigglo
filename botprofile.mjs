// Custom bot profile per server: name, avatar, banner and bio that the bot shows ONLY in one server.
//   * The bot owner unlocks servers in the Owner panel (Customization → Unlocked servers: the server IDs).
//   * Admins of an unlocked server use /botprofile set | reset | view.
// Discord stores this on the bot's member in that server (PATCH /guilds/{id}/members/@me), so nothing changes anywhere else.
import { PermissionFlagsBits as P, SlashCommandBuilder, MessageFlags } from 'discord.js';
import { card } from './v2.mjs';

export const NAME_MAX = 32;
export const BIO_MAX = 190;
export const MAX_BYTES = 8 * 1024 * 1024;
export const COOLDOWN_MS = 10_000;
export const SETTING = 'custom_profile_guilds';
const CDN_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);

/** Server IDs from the owner's text: separated by spaces, commas, semicolons or new lines. */
export const parseIds = (text) => [...new Set(String(text || '').split(/[\s,;]+/).filter((x) => /^\d{5,25}$/.test(x)))];

/** The real image type from the first bytes (a file name or content type can lie). */
export function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(0, 3).toString('latin1') === 'GIF') return 'image/gif';
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Download an attachment that Discord hosts. Returns { ok, uri } or { ok:false, code }. */
export async function fetchImage(attachment, fetchFn = fetch) {
  if (!attachment?.url) return { ok: false, code: 'img_bad' };
  let host = '';
  try { const u = new URL(attachment.url); host = u.protocol === 'https:' ? u.hostname : ''; } catch { /* ignore */ }
  if (!CDN_HOSTS.has(host)) return { ok: false, code: 'img_bad' };
  if (Number(attachment.size) > MAX_BYTES) return { ok: false, code: 'img_big' };
  try {
    const res = await fetchFn(attachment.url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return { ok: false, code: 'img_fetch' };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) return { ok: false, code: 'img_big' };
    const mime = sniff(buf);
    if (!mime) return { ok: false, code: 'img_bad' };
    return { ok: true, uri: `data:${mime};base64,${buf.toString('base64')}`, mime, bytes: buf.length };
  } catch { return { ok: false, code: 'img_fetch' }; }
}

const TEXT = {
  en: {
    not_unlocked: '🔒 The custom bot profile is not unlocked for this server.\nAsk the bot owner to unlock it and send this server ID: `{id}`',
    not_admin: '❌ You need the **Manage Server** permission to change the bot\'s profile.',
    guild_only: 'This only works on servers.',
    nothing: 'Pick at least one thing to change: name, bio, avatar or banner.',
    name_long: 'The name can be at most {n} characters.',
    bio_long: 'The bio can be at most {n} characters.',
    img_bad: '{what} must be a PNG, JPG, GIF or WebP picture uploaded to Discord.',
    img_big: '{what} is too big. Use a file under {mb} MB.',
    img_fetch: 'I could not download {what}. Please upload it again.',
    cooldown: '⏳ Slow down a little — try again in {s} seconds.',
    no_perm: '❌ Discord says I am missing a permission here. For the name I need **Change Nickname**.',
    rejected: '❌ Discord did not accept that: {err}',
    fail: '❌ Something went wrong. Nothing was changed.',
    title_set: '🎨 Bot profile updated',
    title_reset: '↩️ Bot profile reset',
    title_view: '🎨 Bot profile in this server',
    l_name: 'Name', l_bio: 'Bio', l_avatar: 'Avatar', l_banner: 'Banner',
    updated: 'updated', reset: 'back to default', own: 'custom', default: 'default', unlocked: 'unlocked ✅', locked: 'locked 🔒',
    status: 'Customization: {state}',
    footer_set: 'It can take a few seconds to show up. /botprofile reset undoes it.',
    footer_view: 'The bio can only be written, not read back.',
    what_avatar: 'The avatar', what_banner: 'The banner',
  },
  tr: {
    not_unlocked: '🔒 Özel bot profili bu sunucu için açık değil.\nBot sahibinden açmasını iste ve ona bu sunucu ID\'sini gönder: `{id}`',
    not_admin: '❌ Botun profilini değiştirmek için **Sunucuyu Yönet** yetkisi gerekiyor.',
    guild_only: 'Bu sadece sunucularda çalışır.',
    nothing: 'En az bir şey seç: isim, biyografi, avatar veya banner.',
    name_long: 'İsim en fazla {n} karakter olabilir.',
    bio_long: 'Biyografi en fazla {n} karakter olabilir.',
    img_bad: '{what} Discord\'a yüklenmiş bir PNG, JPG, GIF veya WebP resmi olmalı.',
    img_big: '{what} çok büyük. {mb} MB altında bir dosya kullan.',
    img_fetch: '{what} indirilemedi. Lütfen tekrar yükle.',
    cooldown: '⏳ Biraz yavaş — {s} saniye sonra tekrar dene.',
    no_perm: '❌ Discord burada bir yetkim olmadığını söylüyor. İsim için **Takma Adı Değiştir** yetkisi lazım.',
    rejected: '❌ Discord bunu kabul etmedi: {err}',
    fail: '❌ Bir şeyler ters gitti. Hiçbir şey değişmedi.',
    title_set: '🎨 Bot profili güncellendi',
    title_reset: '↩️ Bot profili sıfırlandı',
    title_view: '🎨 Bu sunucudaki bot profili',
    l_name: 'İsim', l_bio: 'Biyografi', l_avatar: 'Avatar', l_banner: 'Banner',
    updated: 'güncellendi', reset: 'varsayılana döndü', own: 'özel', default: 'varsayılan', unlocked: 'açık ✅', locked: 'kapalı 🔒',
    status: 'Özelleştirme: {state}',
    footer_set: 'Görünmesi birkaç saniye sürebilir. /botprofile reset geri alır.',
    footer_view: 'Biyografi sadece yazılabilir, geri okunamaz.',
    what_avatar: 'Avatar', what_banner: 'Banner',
  },
};
const fill = (s, v = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => v[k] ?? `{${k}}`);
export const t = (lang, key, vars) => fill((TEXT[lang] || TEXT.en)[key] ?? TEXT.en[key] ?? key, vars);
export const TEXTS = TEXT;

export async function install(G, { fetchFn = fetch, owners, now = () => Date.now() } = {}) {
  const ownerIds = owners || (() => (process.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const getLang = async (gid) => { try { return (await G.get(gid, 'language')) === 'tr' ? 'tr' : 'en'; } catch { return 'en'; } };
  const last = new Map(); // guild -> time of the last change (Discord limits how often a profile may change)

  // Owner panel: Customization -> Unlocked servers (the owner types the server IDs)
  G.CATEGORIES.custom = G.CATEGORIES.custom || {
    label: G.tup('Customization', 'Özelleştirme'), emoji: '🎨',
    description: G.tup('Give chosen servers their own bot name, avatar, banner and bio', 'Seçtiğin sunuculara kendi bot ismi, avatarı, bannerı ve biyografisi ver'),
  };
  const setting = {
    key: SETTING, category: 'custom', label: 'Unlocked servers', scope: 'global', type: 'text', default: 'none', max: 1000, // never empty: the panel shows the value in an embed field, which Discord refuses to accept empty
    description: 'Server IDs (separated by space or comma) that may use /botprofile to change the bot\'s name, avatar, banner and bio in THEIR server only. "none" (the default) means nobody. The ID: Discord → server → right click → Copy Server ID.',
  };
  if (!G.byKey[setting.key]) { G.SETTINGS.push(setting); G.byKey[setting.key] = setting; }

  const isOwner = (id) => ownerIds().includes(String(id));
  const unlocked = async (gid) => { try { return parseIds(await G.get(null, SETTING)).includes(String(gid)); } catch { return false; } };
  const isAdmin = (i) => isOwner(i.user.id) || !!i.memberPermissions?.has?.(P.ManageGuild) || !!i.memberPermissions?.has?.(P.Administrator);
  const eph = (text) => card({ text, ephemeral: true }); // for i.reply() before any deferral
  const say = (text) => card({ text }); // after deferReply({ ephemeral }) the message is private already

  const data = new SlashCommandBuilder().setName('botprofile').setDescription('Give the bot its own name, avatar, banner and bio in this server')
    .setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand((s) => s.setName('set').setDescription('Change how the bot looks in this server')
      .addStringOption((o) => o.setName('name').setDescription('The bot\'s name in this server').setMaxLength(NAME_MAX))
      .addStringOption((o) => o.setName('bio').setDescription('The bot\'s bio (about me) in this server').setMaxLength(BIO_MAX))
      .addAttachmentOption((o) => o.setName('avatar').setDescription('A new avatar (PNG, JPG, GIF, WebP)'))
      .addAttachmentOption((o) => o.setName('banner').setDescription('A new banner (PNG, JPG, GIF, WebP)')))
    .addSubcommand((s) => s.setName('reset').setDescription('Go back to the default look')
      .addStringOption((o) => o.setName('what').setDescription('What to reset (default: everything)')
        .addChoices({ name: 'Everything', value: 'all' }, { name: 'Name', value: 'name' }, { name: 'Bio', value: 'bio' }, { name: 'Avatar', value: 'avatar' }, { name: 'Banner', value: 'banner' })))
    .addSubcommand((s) => s.setName('view').setDescription('See the bot\'s current look in this server'));

  const meOf = async (guild) => guild.members.me || (await guild.members.fetchMe?.().catch(() => null)) || null;
  function errText(lang, e) {
    if (e?.code === 50013 || e?.status === 403) return t(lang, 'no_perm');
    if (e?.status === 429) return t(lang, 'cooldown', { s: Math.max(1, Math.ceil(Number(e?.retryAfter) || 10)) });
    if (e?.status === 400 || e?.code === 50035) return t(lang, 'rejected', { err: String(e?.rawError?.message || e?.message || '').slice(0, 200) });
    return t(lang, 'fail');
  }

  G.def({
    data,
    slashOnly: true,
    async execute(i) {
      const gid = i.guildId, lang = await getLang(gid);
      if (!gid || !i.guild) return i.reply(eph(t(lang, 'guild_only')));
      if (!(await unlocked(gid)) && !isOwner(i.user.id)) return i.reply(eph(t(lang, 'not_unlocked', { id: gid })));
      if (!isAdmin(i)) return i.reply(eph(t(lang, 'not_admin')));
      const sub = i.options.getSubcommand();
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const reply = (c) => i.editReply(c);
      const rows = [];

      if (sub === 'view') {
        const me = await meOf(i.guild);
        const avatar = me?.avatar ? t(lang, 'own') : t(lang, 'default');
        const banner = me?.banner ? t(lang, 'own') : t(lang, 'default');
        return reply(card({
          title: t(lang, 'title_view'),
          text: [
            t(lang, 'status', { state: t(lang, (await unlocked(gid)) ? 'unlocked' : 'locked') }), '',
            `**${t(lang, 'l_name')}:** ${me?.nickname || me?.user?.displayName || me?.user?.username || '—'}`,
            `**${t(lang, 'l_avatar')}:** ${avatar}`,
            `**${t(lang, 'l_banner')}:** ${banner}`,
          ].join('\n'),
          thumb: me?.displayAvatarURL?.({ size: 256 }) || undefined,
          image: me?.bannerURL?.({ size: 1024 }) || undefined,
          footer: t(lang, 'footer_view'),
        }));
      }

      const wait = (last.get(gid) || 0) + COOLDOWN_MS - now();
      if (wait > 0) return reply(say(t(lang, 'cooldown', { s: Math.ceil(wait / 1000) })));

      const body = {};
      if (sub === 'reset') {
        const what = i.options.getString('what') || 'all';
        for (const k of ['name', 'bio', 'avatar', 'banner']) if (what === 'all' || what === k) body[k === 'name' ? 'nick' : k] = null;
        for (const k of Object.keys(body)) rows.push(`**${t(lang, `l_${k === 'nick' ? 'name' : k}`)}:** ${t(lang, 'reset')}`);
      } else {
        const name = (i.options.getString('name') ?? '').trim(), bio = (i.options.getString('bio') ?? '').trim();
        const avatar = i.options.getAttachment?.('avatar') ?? null, banner = i.options.getAttachment?.('banner') ?? null;
        if (!name && !bio && !avatar && !banner) return reply(say(t(lang, 'nothing')));
        if (name.length > NAME_MAX) return reply(say(t(lang, 'name_long', { n: NAME_MAX })));
        if (bio.length > BIO_MAX) return reply(say(t(lang, 'bio_long', { n: BIO_MAX })));
        for (const [key, att] of [['avatar', avatar], ['banner', banner]]) {
          if (!att) continue;
          const img = await fetchImage(att, fetchFn);
          if (!img.ok) return reply(say(t(lang, img.code, { what: t(lang, `what_${key}`), mb: MAX_BYTES / 1024 / 1024 })));
          body[key] = img.uri;
          rows.push(`**${t(lang, `l_${key}`)}:** ${t(lang, 'updated')}`);
        }
        if (name) { body.nick = name; rows.unshift(`**${t(lang, 'l_name')}:** ${name}`); }
        if (bio) { body.bio = bio; rows.push(`**${t(lang, 'l_bio')}:** ${bio}`); }
      }

      last.set(gid, now());
      let me;
      try { me = await i.guild.members.editMe({ ...body, reason: `Custom bot profile (${i.user.username || i.user.id})` }); } catch (e) {
        last.delete(gid);
        console.error('[botprofile]', e?.status || '', e?.code || '', e?.message || e);
        return reply(say(errText(lang, e)));
      }
      return reply(card({
        title: t(lang, sub === 'reset' ? 'title_reset' : 'title_set'),
        text: rows.join('\n'),
        thumb: me?.displayAvatarURL?.({ size: 256 }) || undefined,
        image: body.banner ? me?.bannerURL?.({ size: 1024 }) || undefined : undefined,
        footer: t(lang, 'footer_set'),
      }));
    },
  });
  return { parseIds, unlocked, data };
}
