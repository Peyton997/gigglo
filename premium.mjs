// Premium plumbing for Gigglo. Nothing is sold yet: the owner setting `premium_enabled` (Owner panel → Premium) is OFF by default.
//   * OFF  → no paywall at all. Every feature, including the premium ones, works for every server.
//   * ON   → premium features need a premium server. The owner grants it with /premium grant (later: Discord subscriptions).
// Features are declared once in FEATURES with their free and premium value; code asks `premium.value(guildId, 'feature')`.
// Installed by app.ts through globalThis.__loadPremium (before the modules that use it).
import { MessageFlags, SlashCommandBuilder } from 'discord.js';

/** Free / premium values. Numbers are limits, booleans are on/off. */
export const FEATURES = {
  voice_reward_roles: { free: 3, premium: 25, label: 'Voice level reward roles' },
  voice_streak_cap: { free: 20, premium: 40, label: 'Max streak XP bonus (%)' },
  voice_extra_quests: { free: false, premium: true, label: 'Extra quests (explore + weekly marathon) and custom targets' },
  voice_drop_custom: { free: false, premium: true, label: 'Custom mystery drop frequency and amounts' },
  voice_happy_schedule: { free: false, premium: true, label: 'Scheduled daily happy hour' },
  voice_war_teams: { free: 2, premium: 4, label: 'Clan war with up to 4 teams' },
  voice_room_decor: { free: false, premium: true, label: 'Premium decoration pack for private rooms' },
  voice_wrapped_themes: { free: 1, premium: 4, label: 'All Voice Wrapped card themes' },
  voice_games_daily: { free: 3, premium: 30, label: 'More party games per day (3 → 30)' },
};

const TEXT = {
  en: {
    off: 'Premium is not active yet. **Every feature is free for everyone** during early access.',
    free: 'This server is on the **Free** plan.', premium: 'This server has **Premium**{until}.',
    includes: 'Premium includes', until: ' until {date}',
    granted: '✅ Premium granted to `{id}`{until}.', revoked: '✅ Premium removed from `{id}`.', none: 'No premium servers.',
    owner_only: '❌ Only the bot owner can do this.', bad_id: '❌ Give a valid server ID (a number).',
    list: '**Premium servers ({n})**',
  },
  tr: {
    off: 'Premium henüz aktif değil. Erken erişim sürecinde **tüm özellikler herkese ücretsiz**.',
    free: 'Bu sunucu **Ücretsiz** pakette.', premium: 'Bu sunucuda **Premium** var{until}.',
    includes: 'Premium içeriği', until: ' ({date} tarihine kadar)',
    granted: '✅ `{id}` sunucusuna Premium verildi{until}.', revoked: '✅ `{id}` sunucusundan Premium kaldırıldı.', none: 'Premium sunucu yok.',
    owner_only: '❌ Bunu sadece bot sahibi yapabilir.', bad_id: '❌ Geçerli bir sunucu ID\'si gir (sayı).',
    list: '**Premium sunucular ({n})**',
  },
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));
export const t = (lang, key, vars) => fill((TEXT[lang] || TEXT.en)[key] ?? TEXT.en[key] ?? key, vars);
const truthy = (v) => v === true || v === 'true' || v === 1 || v === '1';

export function memoryStore() {
  const m = new Map();
  return {
    async init() {},
    async get(gid) { return m.get(gid) || null; },
    async set(gid, tier, until, note) { m.set(gid, { guild_id: gid, tier, until, note: note || '' }); },
    async del(gid) { return m.delete(gid); },
    async list() { return [...m.values()]; },
  };
}

export function pgStore(sql) {
  const norm = (r) => r && { guild_id: r.guild_id, tier: r.tier, until: r.until ? new Date(r.until) : null, note: r.note || '' };
  return {
    async init() {
      await sql`CREATE TABLE IF NOT EXISTS premium_guilds (guild_id TEXT PRIMARY KEY, tier TEXT NOT NULL DEFAULT 'premium', until TIMESTAMPTZ, note TEXT NOT NULL DEFAULT '')`;
    },
    async get(gid) { return norm((await sql`SELECT * FROM premium_guilds WHERE guild_id = ${gid}`)[0]); },
    async set(gid, tier, until, note) {
      await sql`INSERT INTO premium_guilds (guild_id, tier, until, note) VALUES (${gid}, ${tier}, ${until}, ${note || ''})
        ON CONFLICT (guild_id) DO UPDATE SET tier = EXCLUDED.tier, until = EXCLUDED.until, note = EXCLUDED.note`;
    },
    async del(gid) { return (await sql`DELETE FROM premium_guilds WHERE guild_id = ${gid} RETURNING guild_id`).length > 0; },
    async list() { return (await sql`SELECT * FROM premium_guilds ORDER BY guild_id LIMIT 200`).map(norm); },
  };
}

export async function install(G, { store: injected, owners } = {}) {
  const store = injected || pgStore(G.sql);
  await store.init();
  const cache = new Map(); // guildId -> { tier, at }
  const CACHE_MS = 30_000;
  const ownerIds = owners || (() => (process.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const getLang = async (gid) => { try { return (await G.get(gid, 'language')) === 'tr' ? 'tr' : 'en'; } catch { return 'en'; } };

  // Owner panel switch (global, OFF by default)
  G.CATEGORIES.premium = G.CATEGORIES.premium || { label: G.tup('Premium', 'Premium'), emoji: '💎', description: G.tup('Paid plans: keep this OFF until you start selling', 'Ücretli paketler: satışa başlayana kadar KAPALI tut') };
  const sw = {
    key: 'premium_enabled', category: 'premium', label: 'Premium system', scope: 'global', type: 'boolean', default: false,
    description: 'OFF: everything is free for everyone (early access). ON: premium features need a premium server (grant with /premium grant).',
  };
  if (!G.byKey[sw.key]) { G.SETTINGS.push(sw); G.byKey[sw.key] = sw; }

  const premium = {
    async enabled() { try { return truthy(await G.get(null, 'premium_enabled')); } catch { return false; } },
    /** 'premium' | 'free' (what the server actually owns; ignores the owner switch). */
    async tier(gid) {
      const hit = cache.get(gid);
      if (hit && Date.now() - hit.at < CACHE_MS) return hit.tier;
      const row = await store.get(gid);
      const tier = row && (!row.until || row.until.getTime() > Date.now()) ? row.tier || 'premium' : 'free';
      cache.set(gid, { tier, at: Date.now() });
      return tier;
    },
    /** Value of a feature for this server. When the premium system is OFF everyone gets the premium value. */
    async value(gid, feature) {
      const f = FEATURES[feature];
      if (!f) throw new Error(`Unknown premium feature: ${feature}`);
      if (!(await premium.enabled())) return f.premium;
      return (await premium.tier(gid)) === 'free' ? f.free : f.premium;
    },
    async has(gid, feature) { return !!(await premium.value(gid, feature)); },
    forget(gid) { cache.delete(gid); },
    store,
  };
  G.premium = premium;

  const isOwner = (id) => ownerIds().includes(String(id));
  G.def({
    data: new SlashCommandBuilder().setName('premium').setDescription('See this server\'s plan and what Premium includes')
      .addSubcommand((s) => s.setName('status').setDescription('Show the plan of this server'))
      .addSubcommand((s) => s.setName('grant').setDescription('Owner: give a server Premium')
        .addStringOption((o) => o.setName('server_id').setDescription('Server ID').setRequired(true))
        .addIntegerOption((o) => o.setName('days').setDescription('How many days (empty = forever)').setMinValue(1).setMaxValue(3650))
        .addStringOption((o) => o.setName('note').setDescription('Private note, e.g. who paid').setMaxLength(100)))
      .addSubcommand((s) => s.setName('revoke').setDescription('Owner: remove Premium from a server')
        .addStringOption((o) => o.setName('server_id').setDescription('Server ID').setRequired(true)))
      .addSubcommand((s) => s.setName('list').setDescription('Owner: list premium servers')),
    slashOnly: true,
    async execute(i) {
      const lang = await getLang(i.guildId);
      const sub = i.options.getSubcommand();
      const eph = (content) => i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      if (sub === 'status') {
        const on = await premium.enabled();
        const tier = i.guildId ? await premium.tier(i.guildId) : 'free';
        const row = tier === 'premium' && i.guildId ? await store.get(i.guildId) : null;
        const until = row?.until ? t(lang, 'until', { date: row.until.toISOString().slice(0, 10) }) : '';
        const lines = [];
        if (!on) lines.push(t(lang, 'off'));
        else lines.push(tier === 'premium' ? t(lang, 'premium', { until }) : t(lang, 'free'));
        lines.push('', `**${t(lang, 'includes')}**`, ...Object.values(FEATURES).map((f) => `• ${f.label}`));
        return eph(lines.join('\n'));
      }
      if (!isOwner(i.user.id)) return eph(t(lang, 'owner_only'));
      if (sub === 'list') {
        const rows = await store.list();
        if (!rows.length) return eph(t(lang, 'none'));
        return eph([t(lang, 'list', { n: rows.length }), ...rows.map((r) => `• \`${r.guild_id}\` ${r.until ? r.until.toISOString().slice(0, 10) : '∞'} ${r.note}`.trim())].join('\n'));
      }
      const id = (i.options.getString('server_id') || '').trim();
      if (!/^\d{5,25}$/.test(id)) return eph(t(lang, 'bad_id'));
      if (sub === 'revoke') { await store.del(id); premium.forget(id); return eph(t(lang, 'revoked', { id })); }
      const days = i.options.getInteger('days');
      const until = days ? new Date(Date.now() + days * 86400000) : null;
      await store.set(id, 'premium', until, i.options.getString('note') || '');
      premium.forget(id);
      return eph(t(lang, 'granted', { id, until: until ? t(lang, 'until', { date: until.toISOString().slice(0, 10) }) : '' }));
    },
  });
  return premium;
}
