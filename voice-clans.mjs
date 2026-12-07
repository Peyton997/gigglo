// Voice Arena phase 3: weekly Clan War (teams compete with their voice time) and 1v1 voice duels.
// Teams are either automatic (Red / Blue / ...) or come from server roles. Everything is restart safe: teams and duels live in Postgres.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, RoleSelectMenuBuilder, StringSelectMenuBuilder } from 'discord.js';

export const PRESETS = [
  { id: 'red', emoji: '🔴', name: { en: 'Red', tr: 'Kırmızı' } },
  { id: 'blue', emoji: '🔵', name: { en: 'Blue', tr: 'Mavi' } },
  { id: 'green', emoji: '🟢', name: { en: 'Green', tr: 'Yeşil' } },
  { id: 'yellow', emoji: '🟡', name: { en: 'Yellow', tr: 'Sarı' } },
];
export const DUEL = { minBet: 10, maxBet: 10000, fee: 0.05, offerMs: 120_000, choices: [15, 30, 60, 120] };

const TEXT = {
  en: {
    war_title: '⚔️ Clan War', war_off: 'The Clan War is not running on this server. An admin can turn it on in `/voice settings` → Clan War.',
    war_sub: 'Week of **{week}** • ends {end}', war_members: '{n} players', war_you: 'Your team: {team} • your time: **{time}**', war_noteam: 'Join a voice channel with friends and you will be placed in a team automatically.',
    war_noteam_roles: 'You are not in any team role yet.', war_empty: 'Nobody has played this week yet. Be the first!', war_need: 'Roles mode needs at least 2 team roles. An admin can add them in `/voice settings` → Clan War.',
    war_reward: 'Winners with 10+ minutes get **{coins}** coins.',
    settle_title: '🏆 Clan War results', settle_win: '{team} wins the week!', settle_tie: 'It is a tie, nobody wins this week.', settle_paid: '{n} players received **{coins}** coins.', settle_champion: 'Champion role: {role}',
    duel_title: '🥊 Voice Duel', duel_offer: '{a} challenges {b}!\nWho stays more time in voice in **{min} min**? Both stake **{bet}**.\nOnly time with other people counts. Winner takes the pot (5% fee).',
    duel_accept: 'Accept', duel_decline: 'Decline', duel_expired: 'The challenge expired.', duel_declined: 'The duel was declined.',
    duel_active: 'The duel is on! Ends {end}\nStake: **{bet}** each. Time counted from now.', duel_cancel_funds: 'The duel was cancelled: someone could not pay the stake.',
    duel_result: '{a}: **{ta}**\n{b}: **{tb}**', duel_win: '🏆 {user} wins **{prize}**!', duel_draw: '🤝 Draw. Both stakes were refunded.',
    err_self: '❌ You cannot duel yourself.', err_bot: '❌ You cannot duel a bot.', err_busy: '❌ You or the other player already have a duel running.', err_funds: '❌ You do not have enough coins for that stake.',
    err_bet: '❌ The stake must be between {min} and {max}.', err_only_opponent: 'Only the challenged player can accept.', err_not_yours: 'This is not your duel.', err_off: 'Voice Arena is turned off on this server.',
    // settings
    s_title: 'Clan War', s_desc: 'Teams compete every week with their voice time', s_status: '**Clan War:** {on}\n**Mode:** {mode}\n**Teams ({n}/{max}):**\n{list}\n**Winner reward:** {coins} coins each\n**Champion role:** {champion}',
    mode_auto: 'Automatic teams', mode_roles: 'Server roles', on: 'ON', off: 'OFF', none: 'none',
    b_toggle: 'Clan War', b_mode: 'Switch mode', b_coins: 'Reward coins', ph_team: 'Add a team role', ph_del: 'Remove a team', ph_champ: 'Champion role (optional)',
    m_coins: 'Clan War reward', m_coins_a: 'Coins for each winner (0-5000)',
    lock_teams: '🔒 Free servers can have up to **{n}** teams. Premium allows more.', role_bad: '❌ I cannot use that role (managed, @everyone or above my highest role).', saved: 'Saved.',
  },
  tr: {
    war_title: '⚔️ Klan Savaşı', war_off: 'Klan Savaşı bu sunucuda çalışmıyor. Yöneticiler `/voice settings` → Klan Savaşı bölümünden açabilir.',
    war_sub: '**{week}** haftası • bitiş {end}', war_members: '{n} oyuncu', war_you: 'Takımın: {team} • senin süren: **{time}**', war_noteam: 'Arkadaşlarınla bir ses kanalına gir, otomatik olarak bir takıma yerleştirilirsin.',
    war_noteam_roles: 'Henüz hiçbir takım rolünde değilsin.', war_empty: 'Bu hafta henüz kimse oynamadı. İlk sen ol!', war_need: 'Rol modu en az 2 takım rolü ister. Yöneticiler bunu `/voice settings` → Klan Savaşı bölümünden ekleyebilir.',
    war_reward: '10+ dakika katılan kazananlar **{coins}** coin alır.',
    settle_title: '🏆 Klan Savaşı sonuçları', settle_win: '{team} haftayı kazandı!', settle_tie: 'Berabere, bu hafta kazanan yok.', settle_paid: '{n} oyuncu **{coins}** coin aldı.', settle_champion: 'Şampiyon rolü: {role}',
    duel_title: '🥊 Ses Düellosu', duel_offer: '{a}, {b} kişisine meydan okudu!\n**{min} dakika** içinde kim seste daha çok kalacak? İkisi de **{bet}** yatırır.\nSadece başkalarıyla geçen süre sayılır. Kazanan havuzu alır (%5 komisyon).',
    duel_accept: 'Kabul et', duel_decline: 'Reddet', duel_expired: 'Meydan okumanın süresi doldu.', duel_declined: 'Düello reddedildi.',
    duel_active: 'Düello başladı! Bitiş {end}\nBahis: kişi başı **{bet}**. Süre şu andan itibaren sayılır.', duel_cancel_funds: 'Düello iptal edildi: birinin bahis için yeterli parası yok.',
    duel_result: '{a}: **{ta}**\n{b}: **{tb}**', duel_win: '🏆 {user} **{prize}** kazandı!', duel_draw: '🤝 Berabere. İki bahis de iade edildi.',
    err_self: '❌ Kendinle düello yapamazsın.', err_bot: '❌ Botla düello yapamazsın.', err_busy: '❌ Sen ya da karşındaki zaten bir düelloda.', err_funds: '❌ Bu bahis için yeterli coinin yok.',
    err_bet: '❌ Bahis {min} ile {max} arasında olmalı.', err_only_opponent: 'Sadece meydan okunan kişi kabul edebilir.', err_not_yours: 'Bu düello senin değil.', err_off: 'Voice Arena bu sunucuda kapalı.',
    s_title: 'Klan Savaşı', s_desc: 'Takımlar her hafta ses süresiyle yarışır', s_status: '**Klan Savaşı:** {on}\n**Mod:** {mode}\n**Takımlar ({n}/{max}):**\n{list}\n**Kazanan ödülü:** kişi başı {coins} coin\n**Şampiyon rolü:** {champion}',
    mode_auto: 'Otomatik takımlar', mode_roles: 'Sunucu rolleri', on: 'AÇIK', off: 'KAPALI', none: 'yok',
    b_toggle: 'Klan Savaşı', b_mode: 'Modu değiştir', b_coins: 'Ödül coini', ph_team: 'Takım rolü ekle', ph_del: 'Bir takımı kaldır', ph_champ: 'Şampiyon rolü (isteğe bağlı)',
    m_coins: 'Klan Savaşı ödülü', m_coins_a: 'Her kazanana coin (0-5000)',
    lock_teams: '🔒 Ücretsiz sunucular en fazla **{n}** takım kurabilir. Premium ile daha fazlası olur.', role_bad: '❌ Bu rolü kullanamam (bot rolü, @everyone ya da benim en yüksek rolümün üstünde).', saved: 'Kaydedildi.',
  },
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));
export const ct = (lang, key, vars) => fill((TEXT[lang] || TEXT.en)[key] ?? TEXT.en[key] ?? key, vars);
export { TEXT as CLAN_TEXT };

/* ------------------------------------------------------------------ storage */
const DONE = ['done', 'declined', 'expired', 'cancelled'];
export function memoryStore() {
  const teams = new Map(), duels = new Map();
  const clone = (d) => (d ? { ...d } : null);
  return {
    async init() {},
    async getTeam(gid, uid) { return teams.get(`${gid}:${uid}`) || null; },
    async setTeam(gid, uid, team) { teams.set(`${gid}:${uid}`, team); },
    async teamCounts(gid) { const c = {}; for (const [k, v] of teams) if (k.startsWith(`${gid}:`)) c[v] = (c[v] || 0) + 1; return c; },
    async deleteUser(gid, uid) { teams.delete(`${gid}:${uid}`); for (const [id, d] of duels) if (d.guild_id === gid && (d.a === uid || d.b === uid) && DONE.includes(d.status)) duels.delete(id); },
    async createDuel(d) { duels.set(d.id, { start_a: 0, start_b: 0, ends_at: 0, ...d }); },
    async getDuel(id) { return clone(duels.get(id)); },
    async transition(id, from, to, patch = {}) { const d = duels.get(id); if (!d || d.status !== from) return false; Object.assign(d, patch, { status: to }); return true; },
    async activeOf(gid, uid) { return [...duels.values()].find((d) => d.guild_id === gid && ['pending', 'accepting', 'active', 'settling'].includes(d.status) && (d.a === uid || d.b === uid)) || null; },
    async dueActive(gid, now) { return [...duels.values()].filter((d) => d.guild_id === gid && d.status === 'active' && d.ends_at <= now).map(clone); },
    async stalePending(gid, before) { return [...duels.values()].filter((d) => d.guild_id === gid && d.status === 'pending' && d.created_at <= before).map(clone); },
  };
}
export function pgStore(sql) {
  const num = (d) => d && { ...d, bet: Number(d.bet), start_a: Number(d.start_a), start_b: Number(d.start_b), ends_at: Number(d.ends_at), created_at: Number(d.created_at), minutes: Number(d.minutes) };
  return {
    async init() {
      await sql.unsafe('CREATE TABLE IF NOT EXISTS voice_teams (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, team TEXT NOT NULL, PRIMARY KEY (guild_id, user_id))');
      await sql.unsafe(`CREATE TABLE IF NOT EXISTS voice_duels (id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, channel_id TEXT, message_id TEXT, a TEXT NOT NULL, b TEXT NOT NULL,
        bet BIGINT NOT NULL, minutes INT NOT NULL, status TEXT NOT NULL, start_a BIGINT NOT NULL DEFAULT 0, start_b BIGINT NOT NULL DEFAULT 0, ends_at BIGINT NOT NULL DEFAULT 0, created_at BIGINT NOT NULL)`);
      await sql.unsafe('CREATE INDEX IF NOT EXISTS voice_duels_guild ON voice_duels (guild_id, status)');
    },
    async getTeam(gid, uid) { return (await sql`SELECT team FROM voice_teams WHERE guild_id = ${gid} AND user_id = ${uid}`)[0]?.team || null; },
    async setTeam(gid, uid, team) { await sql`INSERT INTO voice_teams (guild_id, user_id, team) VALUES (${gid}, ${uid}, ${team}) ON CONFLICT (guild_id, user_id) DO UPDATE SET team = EXCLUDED.team`; },
    async teamCounts(gid) { const c = {}; for (const r of await sql`SELECT team, COUNT(*) AS n FROM voice_teams WHERE guild_id = ${gid} GROUP BY team`) c[r.team] = Number(r.n); return c; },
    async deleteUser(gid, uid) { await sql`DELETE FROM voice_teams WHERE guild_id = ${gid} AND user_id = ${uid}`; await sql`DELETE FROM voice_duels WHERE guild_id = ${gid} AND (a = ${uid} OR b = ${uid}) AND status IN ('done','declined','expired','cancelled')`; },
    async createDuel(d) {
      await sql`INSERT INTO voice_duels (id, guild_id, channel_id, message_id, a, b, bet, minutes, status, created_at) VALUES (${d.id}, ${d.guild_id}, ${d.channel_id}, ${d.message_id}, ${d.a}, ${d.b}, ${d.bet}, ${d.minutes}, ${d.status}, ${d.created_at})`;
    },
    async getDuel(id) { return num((await sql`SELECT * FROM voice_duels WHERE id = ${id}`)[0]) || null; },
    async transition(id, from, to, patch = {}) {
      const r = await sql`UPDATE voice_duels SET status = ${to}, start_a = COALESCE(${patch.start_a ?? null}::bigint, start_a), start_b = COALESCE(${patch.start_b ?? null}::bigint, start_b),
        ends_at = COALESCE(${patch.ends_at ?? null}::bigint, ends_at), message_id = COALESCE(${patch.message_id ?? null}, message_id) WHERE id = ${id} AND status = ${from} RETURNING id`;
      return r.length > 0;
    },
    async activeOf(gid, uid) { return num((await sql`SELECT * FROM voice_duels WHERE guild_id = ${gid} AND status IN ('pending','accepting','active','settling') AND (a = ${uid} OR b = ${uid}) LIMIT 1`)[0]) || null; },
    async dueActive(gid, now) { return (await sql`SELECT * FROM voice_duels WHERE guild_id = ${gid} AND status = 'active' AND ends_at <= ${now}`).map(num); },
    async stalePending(gid, before) { return (await sql`SELECT * FROM voice_duels WHERE guild_id = ${gid} AND status = 'pending' AND created_at <= ${before}`).map(num); },
  };
}

/* ------------------------------------------------------------------ install */
export async function installClans(api, { fmtDur, bar, weekKey, nextMonthKey, levelOf, t }) {
  void nextMonthKey; void levelOf; void t;
  const { G, premium } = api;
  const { client } = G;
  const store = api.pg ? pgStore(G.sql) : memoryStore();
  await store.init();
  api.clanStore = store;
  api.forgetHooks.push(async (gid, uid) => { await store.deleteUser(gid, uid); memberCache.delete(`${gid}:${uid}`); });
  const emb = async (gid) => G.embed(gid);
  const money = async (gid, n) => { try { return String(await G.money(gid, n)); } catch { return String(n); } };
  const owners = () => (Bun.env.OWNER_IDS || process.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  void owners;

  /* ------------------------------ teams ------------------------------ */
  const teamLimit = (gid) => premium.value(gid, 'voice_war_teams');
  function teamList(cfg, n, lang) {
    if (cfg.war.mode === 'roles') return cfg.war.teams.slice(0, n).map((x) => ({ id: x.roleId, roleId: x.roleId, emoji: '🛡️', label: `<@&${x.roleId}>` }));
    return PRESETS.slice(0, n).map((p) => ({ id: p.id, emoji: p.emoji, label: `${p.emoji} ${p.name[lang] || p.name.en}` }));
  }
  async function teamOf(guild, cfg, uid, teams, allowFetch = false) {
    if (cfg.war.mode === 'auto') { const id = await store.getTeam(guild.id, uid); return teams.some((x) => x.id === id) ? id : null; }
    let member = guild.members?.cache?.get?.(uid);
    if (!member && allowFetch) member = await guild.members.fetch(uid).catch(() => null);
    return teams.find((x) => member?.roles?.cache?.has?.(x.roleId))?.id || null;
  }
  const memberCache = new Map(); // `${gid}:${uid}` -> team id, avoids a query per user on every tick
  async function assignTeams(ctx) {
    const { guild, cfg, groups } = ctx;
    const n = await teamLimit(guild.id);
    const teams = teamList(cfg, n, 'en');
    if (!teams.length) return;
    let counts = null;
    for (const users of groups.values()) for (const uid of users) {
      const key = `${guild.id}:${uid}`;
      if (memberCache.has(key)) continue;
      let team = await store.getTeam(guild.id, uid);
      if (!team || !teams.some((x) => x.id === team)) {
        counts = counts || await store.teamCounts(guild.id);
        team = teams.map((x) => x.id).sort((a, b) => (counts[a] || 0) - (counts[b] || 0))[0];
        await store.setTeam(guild.id, uid, team);
        counts[team] = (counts[team] || 0) + 1;
      }
      memberCache.set(key, team);
    }
  }

  async function standings(guild, cfg, from, to, lang) {
    const n = await teamLimit(guild.id);
    const teams = teamList(cfg, n, lang);
    const rows = await api.store.rangeTop(guild.id, from, to, 1000);
    const sums = new Map(teams.map((x) => [x.id, { team: x, seconds: 0, members: 0 }]));
    const memberTeam = new Map();
    let fetched = 0;
    for (const r of rows) {
      const tid = await teamOf(guild, cfg, r.user_id, teams, cfg.war.mode === 'roles' && fetched++ < 200);
      if (!tid) continue;
      const s = sums.get(tid); s.seconds += r.seconds; s.members++; memberTeam.set(r.user_id, { tid, seconds: r.seconds });
    }
    return { list: [...sums.values()].sort((a, b) => b.seconds - a.seconds), memberTeam, teams };
  }
  api.warStandings = standings;

  const weekEndMs = (cfg, week) => Date.parse(`${week}T00:00:00Z`) + 7 * 86400_000 - cfg.tzOffset * 3600_000;

  async function warEmbed(guild, uid, lang) {
    const gid = guild.id;
    const cfg = await api.cfg(gid);
    if (!cfg.war.enabled) return { content: ct(lang, 'war_off') };
    const week = api.guildWeek(cfg);
    const { list, memberTeam, teams } = await standings(guild, cfg, week, '9999-12-31', lang);
    if (teams.length < 2) return { content: ct(lang, 'war_need') };
    const top = list[0]?.seconds || 0;
    const e = (await emb(gid)).setTitle(ct(lang, 'war_title'))
      .setDescription(`${ct(lang, 'war_sub', { week, end: `<t:${Math.floor(weekEndMs(cfg, week) / 1000)}:R>` })}\n${ct(lang, 'war_reward', { coins: cfg.war.coins })}`);
    list.forEach((s, k) => e.addFields({
      name: `${k === 0 && s.seconds > 0 ? '👑 ' : ''}${s.team.label}`,
      value: `**${fmtDur(s.seconds)}** • ${ct(lang, 'war_members', { n: s.members })}\n${bar(top ? s.seconds / top : 0, 14)}`,
    }));
    if (!top) e.setFooter({ text: ct(lang, 'war_empty') });
    const mine = memberTeam.get(uid) || (cfg.war.mode === 'auto' ? { tid: await store.getTeam(gid, uid), seconds: 0 } : null);
    const mt = mine?.tid && list.find((s) => s.team.id === mine.tid);
    e.addFields({ name: '​', value: mt ? ct(lang, 'war_you', { team: mt.team.label, time: fmtDur(mine.seconds || 0) }) : ct(lang, cfg.war.mode === 'auto' ? 'war_noteam' : 'war_noteam_roles') });
    return { embeds: [e], allowedMentions: { parse: [] } };
  }
  api.warEmbed = warEmbed;

  api.registerSub('war', {
    build: (s) => s.setDescription('This week\'s clan war standings'),
    async run(i, lang) { await i.deferReply(); return i.editReply(await warEmbed(i.guild || client.guilds.cache.get(i.guildId), i.user.id, lang)); },
  });

  /* ------------------------------ weekly settlement ------------------------------ */
  async function settleWar(guild, cfg, lang, weekFrom, weekTo) {
    const { list, memberTeam } = await standings(guild, cfg, weekFrom, weekTo, lang);
    const [first, second] = list;
    const tie = !first || first.seconds <= 0 || (second && second.seconds === first.seconds);
    const e = (await emb(guild.id)).setTitle(ct(lang, 'settle_title'));
    const top = first?.seconds || 0;
    e.setDescription(list.map((s, k) => `${['🥇', '🥈', '🥉', '▫️'][Math.min(k, 3)]} ${s.team.label} • **${fmtDur(s.seconds)}**\n${bar(top ? s.seconds / top : 0, 12)}`).join('\n'));
    let paid = 0;
    if (!tie) {
      const winners = [...memberTeam].filter(([, v]) => v.tid === first.team.id && v.seconds >= 600).map(([u]) => u);
      for (const uid of winners) { if (cfg.war.coins > 0) await G.pay(guild.id, uid, cfg.war.coins).catch(() => {}); paid++; }
      e.addFields({ name: ct(lang, 'settle_win', { team: first.team.label }), value: ct(lang, 'settle_paid', { n: paid, coins: cfg.war.coins }) });
      if (cfg.war.championRoleId) {
        const role = guild.roles?.cache?.get?.(cfg.war.championRoleId);
        if (role) {
          for (const m of [...(role.members?.values?.() || [])]) if (!winners.includes(m.id)) await m.roles.remove(role.id, 'Clan War champion changed').catch(() => {});
          for (const uid of winners) { const m = await guild.members.fetch(uid).catch(() => null); if (m) await m.roles.add(role.id, 'Clan War champion').catch(() => {}); }
          e.addFields({ name: '​', value: ct(lang, 'settle_champion', { role: `<@&${role.id}>` }) });
        }
      }
    } else e.addFields({ name: '​', value: ct(lang, 'settle_tie') });
    await api.announce(guild, cfg, { msg: { embeds: [e], allowedMentions: { parse: [] } } });
    return { winner: tie ? null : first.team.id, paid };
  }
  api.settleWar = settleWar;

  async function warTick(ctx) {
    const { guild, gid, lang } = ctx;
    const cfg = ctx.cfg;
    if (!cfg.war.enabled) return;
    if (cfg.war.mode === 'auto' && ctx.groups.size) await assignTeams(ctx);
    const week = api.guildWeek(cfg);
    if (cfg.war.week === week) return;
    const previous = cfg.war.week;
    await api.update(gid, (c) => { c.war.week = week; }); // claim the settlement first so it never runs twice
    if (previous) await settleWar(guild, cfg, lang, previous, week);
  }

  /* ------------------------------ duels ------------------------------ */
  const newId = () => Math.random().toString(36).slice(2, 10);
  const userSeconds = async (gid, uid) => (await api.store.getUser(gid, uid))?.seconds || 0;

  async function duelStart(i, lang) {
    const gid = i.guildId;
    await i.deferReply();
    const cfg = await api.cfg(gid);
    if (!(await api.enabledIn(gid)) || !cfg.enabled) return i.editReply(ct(lang, 'err_off'));
    const opp = i.options.getUser('user');
    const bet = i.options.getInteger('bet');
    const minutes = i.options.getInteger('minutes') || 30;
    const bad = (key, vars) => i.editReply({ content: ct(lang, key, vars), allowedMentions: { parse: [] } });
    if (!opp || opp.id === i.user.id) return bad('err_self');
    if (opp.bot) return bad('err_bot');
    if (!Number.isInteger(bet) || bet < DUEL.minBet || bet > DUEL.maxBet) return bad('err_bet', { min: DUEL.minBet, max: DUEL.maxBet });
    if ((await store.activeOf(gid, i.user.id)) || (await store.activeOf(gid, opp.id))) return bad('err_busy');
    const w = await G.wallet(gid, i.user.id);
    if (Number(w.balance) < bet) return bad('err_funds');
    const id = newId();
    const stake = await money(gid, bet);
    const e = (await emb(gid)).setTitle(ct(lang, 'duel_title')).setDescription(ct(lang, 'duel_offer', { a: `<@${i.user.id}>`, b: `<@${opp.id}>`, min: minutes, bet: stake }));
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`vdu:${id}:acc`).setStyle(ButtonStyle.Success).setLabel(ct(lang, 'duel_accept')).setEmoji('⚔️'),
      new ButtonBuilder().setCustomId(`vdu:${id}:dec`).setStyle(ButtonStyle.Secondary).setLabel(ct(lang, 'duel_decline')));
    const msg = await i.editReply({ content: `<@${opp.id}>`, embeds: [e], components: [row], allowedMentions: { users: [opp.id] } });
    await store.createDuel({ id, guild_id: gid, channel_id: i.channelId, message_id: msg?.id || null, a: i.user.id, b: opp.id, bet, minutes, status: 'pending', created_at: api.now() });
  }
  api.registerSub('duel', {
    build: (s) => s.setDescription('Bet coins on who stays more time in voice')
      .addUserOption((o) => o.setName('user').setDescription('Who do you challenge?').setRequired(true))
      .addIntegerOption((o) => o.setName('bet').setDescription(`Coins each player stakes (${DUEL.minBet}-${DUEL.maxBet})`).setRequired(true).setMinValue(DUEL.minBet).setMaxValue(DUEL.maxBet))
      .addIntegerOption((o) => o.setName('minutes').setDescription('How long the duel lasts (default 30)').addChoices(...DUEL.choices.map((m) => ({ name: `${m} minutes`, value: m })))),
    run: duelStart,
  });

  async function editDuelMessage(guild, duel, payload) {
    try {
      const ch = guild.channels.cache.get(duel.channel_id);
      const m = ch && duel.message_id ? await ch.messages.fetch(duel.message_id) : null;
      if (m) await m.edit(payload);
    } catch { /* message gone */ }
  }

  async function duelButton(i) {
    const [, id, action] = i.customId.split(':');
    const gid = i.guildId;
    const lang = await api.getLang(gid);
    const eph = (c) => i.reply({ content: c, flags: MessageFlags.Ephemeral });
    const duel = await store.getDuel(id);
    if (!duel) return eph(ct(lang, 'duel_expired'));
    if (action === 'dec') {
      if (i.user.id !== duel.a && i.user.id !== duel.b) return eph(ct(lang, 'err_not_yours'));
      await i.deferUpdate();
      if (!(await store.transition(id, 'pending', 'declined'))) return;
      const e = (await emb(gid)).setTitle(ct(lang, 'duel_title')).setDescription(ct(lang, 'duel_declined'));
      return void await i.editReply({ content: '', embeds: [e], components: [] });
    }
    if (i.user.id !== duel.b) return eph(ct(lang, 'err_only_opponent'));
    await i.deferUpdate();
    if (!(await store.transition(id, 'pending', 'accepting'))) return;
    const okA = await G.take(gid, duel.a, duel.bet);
    const okB = okA ? await G.take(gid, duel.b, duel.bet) : false;
    if (!okA || !okB) {
      if (okA) await G.pay(gid, duel.a, duel.bet);
      await store.transition(id, 'accepting', 'cancelled');
      const e = (await emb(gid)).setTitle(ct(lang, 'duel_title')).setDescription(ct(lang, 'duel_cancel_funds'));
      return void await i.editReply({ content: '', embeds: [e], components: [] });
    }
    const start = api.now();
    await store.transition(id, 'accepting', 'active', { start_a: await userSeconds(gid, duel.a), start_b: await userSeconds(gid, duel.b), ends_at: start + duel.minutes * 60_000 });
    const e = (await emb(gid)).setTitle(ct(lang, 'duel_title'))
      .setDescription(`<@${duel.a}> 🆚 <@${duel.b}>\n\n${ct(lang, 'duel_active', { end: `<t:${Math.floor((start + duel.minutes * 60_000) / 1000)}:R>`, bet: await money(gid, duel.bet) })}`);
    return void await i.editReply({ content: '', embeds: [e], components: [], allowedMentions: { parse: [] } });
  }

  async function settleDuel(guild, duel, lang) {
    const gid = guild.id;
    if (!(await store.transition(duel.id, 'active', 'settling'))) return null;
    const ga = Math.max(0, (await userSeconds(gid, duel.a)) - duel.start_a);
    const gb = Math.max(0, (await userSeconds(gid, duel.b)) - duel.start_b);
    let winner = null;
    if (ga > gb) winner = duel.a; else if (gb > ga) winner = duel.b;
    const pot = duel.bet * 2;
    const prize = Math.floor(pot * (1 - DUEL.fee));
    if (winner) await G.pay(gid, winner, prize);
    else { await G.pay(gid, duel.a, duel.bet); await G.pay(gid, duel.b, duel.bet); }
    await store.transition(duel.id, 'settling', 'done');
    const e = (await emb(gid)).setTitle(ct(lang, 'duel_title'))
      .setDescription(`${ct(lang, 'duel_result', { a: `<@${duel.a}>`, b: `<@${duel.b}>`, ta: fmtDur(ga), tb: fmtDur(gb) })}\n\n${winner ? ct(lang, 'duel_win', { user: `<@${winner}>`, prize: await money(gid, prize) }) : ct(lang, 'duel_draw')}`);
    await editDuelMessage(guild, duel, { content: '', embeds: [e], components: [], allowedMentions: { parse: [] } });
    try { const ch = guild.channels.cache.get(duel.channel_id); if (ch?.isTextBased?.()) await ch.send({ content: `<@${duel.a}> <@${duel.b}>`, embeds: [e], allowedMentions: { users: [duel.a, duel.b] } }); } catch { /* ignore */ }
    return { winner, ga, gb, prize };
  }
  api.settleDuel = settleDuel;

  async function duelTick(ctx) {
    const { guild, gid, lang, nowMs } = ctx;
    for (const d of await store.dueActive(gid, nowMs)) { try { await settleDuel(guild, d, lang); } catch (e) { console.error('[voice] duel', e?.message || e); } }
    for (const d of await store.stalePending(gid, nowMs - DUEL.offerMs)) {
      if (!(await store.transition(d.id, 'pending', 'expired'))) continue;
      const e = (await emb(gid)).setTitle(ct(lang, 'duel_title')).setDescription(ct(lang, 'duel_expired'));
      await editDuelMessage(guild, d, { content: '', embeds: [e], components: [] });
    }
  }

  client.on('interactionCreate', async (i) => {
    try { if (i.isButton?.() && i.customId?.startsWith('vdu:')) await duelButton(i); } catch (e) { console.error('[voice] duel button', e?.message || e); }
  });

  api.hooks.tick.push(warTick, duelTick);

  /* ------------------------------ settings section ------------------------------ */
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  api.registerSection({
    id: 'war', emoji: '⚔️',
    label: { en: TEXT.en.s_title, tr: TEXT.tr.s_title }, desc: { en: TEXT.en.s_desc, tr: TEXT.tr.s_desc },
    async text(lang, cfg, ctx) {
      const max = await ctx.value('voice_war_teams');
      const teams = teamList(cfg, 99, lang);
      return ct(lang, 's_status', {
        on: ct(lang, cfg.war.enabled ? 'on' : 'off'), mode: ct(lang, cfg.war.mode === 'auto' ? 'mode_auto' : 'mode_roles'), n: cfg.war.mode === 'auto' ? Math.min(max, PRESETS.length) : cfg.war.teams.length, max,
        list: (cfg.war.mode === 'auto' ? teams.slice(0, max) : teams).map((x) => `• ${x.label}`).join('\n') || ct(lang, 'none'), coins: cfg.war.coins,
        champion: cfg.war.championRoleId ? `<@&${cfg.war.championRoleId}>` : ct(lang, 'none'),
      });
    },
    async components(lang, cfg) {
      const rows = [row(
        btn('vs:xx:war:toggle', `${ct(lang, 'b_toggle')}: ${ct(lang, cfg.war.enabled ? 'on' : 'off')}`, cfg.war.enabled ? ButtonStyle.Success : ButtonStyle.Secondary),
        btn('vs:xx:war:mode', ct(lang, 'b_mode')), btn('vs:xx:war:coins', ct(lang, 'b_coins'), ButtonStyle.Primary))];
      if (cfg.war.mode === 'roles') {
        rows.push(row(new RoleSelectMenuBuilder().setCustomId('vs:xx:war:addteam').setPlaceholder(ct(lang, 'ph_team')).setMinValues(1).setMaxValues(1)));
        if (cfg.war.teams.length) rows.push(row(new StringSelectMenuBuilder().setCustomId('vs:xx:war:delteam').setPlaceholder(ct(lang, 'ph_del'))
          .addOptions(cfg.war.teams.slice(0, 25).map((x) => ({ label: `role ${x.roleId}`.slice(0, 100), value: x.roleId })))));
      }
      const champ = new RoleSelectMenuBuilder().setCustomId('vs:xx:war:champion').setPlaceholder(ct(lang, 'ph_champ')).setMinValues(0).setMaxValues(1);
      if (cfg.war.championRoleId) champ.setDefaultRoles(cfg.war.championRoleId);
      rows.push(row(champ));
      return rows;
    },
    actions: {
      async toggle(ctx) { await ctx.update((c) => { c.war.enabled = !c.war.enabled; if (c.war.enabled) c.war.week = api.guildWeek(c); }); },
      async mode(ctx) { await ctx.update((c) => { c.war.mode = c.war.mode === 'auto' ? 'roles' : 'auto'; }); },
      coins: {
        modal: true,
        async run(ctx) {
          const { ModalBuilder, TextInputBuilder, TextInputStyle } = await import('discord.js');
          const c = await ctx.cfg();
          return new ModalBuilder().setCustomId('vs:xm:war:coins').setTitle(ct(ctx.lang, 'm_coins')).addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('a').setLabel(ct(ctx.lang, 'm_coins_a').slice(0, 45)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(4).setValue(String(c.war.coins))));
        },
      },
      addteam: {
        async run(ctx) {
          const role = ctx.role;
          const me = ctx.guild?.members?.me;
          if (!role || role.id === ctx.gid || role.managed || (me && role.comparePositionTo?.(me.roles.highest) >= 0)) return ct(ctx.lang, 'role_bad');
          const max = await ctx.value('voice_war_teams');
          const c = await ctx.cfg();
          if (!c.war.teams.some((x) => x.roleId === role.id) && c.war.teams.length >= max) return ct(ctx.lang, 'lock_teams', { n: max });
          await ctx.update((cc) => { if (!cc.war.teams.some((x) => x.roleId === role.id)) cc.war.teams.push({ roleId: role.id }); });
          return undefined;
        },
      },
      async delteam(ctx) { const id = ctx.values[0]; await ctx.update((c) => { c.war.teams = c.war.teams.filter((x) => x.roleId !== id); }); },
      async champion(ctx) {
        const role = ctx.role;
        if (role) {
          const me = ctx.guild?.members?.me;
          if (role.id === ctx.gid || role.managed || (me && role.comparePositionTo?.(me.roles.highest) >= 0)) return ct(ctx.lang, 'role_bad');
        }
        await ctx.update((c) => { c.war.championRoleId = role?.id || null; });
        return undefined;
      },
    },
    async submit(ctx, kind, _extra, vals) {
      if (kind !== 'coins') return 'bad';
      const n = Number(String(vals.a || '').trim());
      if (!Number.isInteger(n) || n < 0 || n > 5000) return 'bad';
      await ctx.update((c) => { c.war.coins = n; });
      return undefined;
    },
  });
  // plain-function actions are shorthand for { run }
  const secRef = api.sections[api.sections.length - 1];
  for (const [k, v] of Object.entries(secRef.actions)) if (typeof v === 'function') secRef.actions[k] = { run: v };
}
