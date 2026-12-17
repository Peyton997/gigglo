// Winter Fest — the New Year festival (Dec 1 – Jan 10). Everything is on by default and needs no setup.
//   * festival level from Snow Points (SP): chat, advent doors, gift drops, snowballs, quests, fireworks, wishes
//   * three teams race each other, the whole server builds a Giant Snowman, midnight fireworks on New Year
//   * /fest (hub), /snowball, /wish, /gift — all as Components V2 cards (see v2.mjs)
// Data lives in one small JSON-document table (fest_kv) with a write-behind cache, because chat events are frequent.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, MessageFlags, PermissionFlagsBits as P,
  SlashCommandBuilder, StringSelectMenuBuilder,
} from 'discord.js';
import { card, plain } from './v2.mjs';
import * as C from './fest-core.mjs';
import { FW_LINES, lines, t } from './fest-text.mjs';

/* ------------------------------------------------------------------ stores */
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

export function memoryStore() {
  const m = new Map();
  return {
    async init() {},
    async get(gid, key) { return clone(m.get(`${gid}|${key}`) ?? null); },
    async set(gid, key, val) { m.set(`${gid}|${key}`, clone(val)); },
    async list(gid, prefix) {
      return [...m].filter(([k]) => k.startsWith(`${gid}|${prefix}`)).map(([k, v]) => [k.slice(gid.length + 1), clone(v)]);
    },
    _size: () => m.size,
  };
}

export function pgStore(sql) {
  return {
    async init() {
      await sql`CREATE TABLE IF NOT EXISTS fest_kv (
        guild_id TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (guild_id, key))`;
    },
    async get(gid, key) {
      const r = (await sql`SELECT data FROM fest_kv WHERE guild_id = ${gid} AND key = ${key}`)[0];
      return r ? JSON.parse(r.data) : null;
    },
    async set(gid, key, val) {
      const data = JSON.stringify(val);
      await sql`INSERT INTO fest_kv (guild_id, key, data) VALUES (${gid}, ${key}, ${data})
        ON CONFLICT (guild_id, key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
    },
    async list(gid, prefix) {
      const rows = await sql`SELECT key, data FROM fest_kv WHERE guild_id = ${gid} AND key LIKE ${`${prefix}%`}`;
      return rows.map((r) => [r.key, JSON.parse(r.data)]);
    },
  };
}

/* ------------------------------------------------------------------ defaults */
export const newCfg = () => ({
  enabled: true, channelId: null, drops: true, tz: 3, snow: 0, stages: 0, nextDrop: 0, fw: null, setup: null, ended: false,
  teams: { santa: 0, elf: 0, frost: 0 }, tn: { santa: 0, elf: 0, frost: 0 },
});
export const newUser = () => ({
  sp: 0, lv: 0, team: null, teamAt: 0, day: '', chat: 0, chatSp: 0, lc: 0, lq: 0, q: {}, qc: [], qm: false,
  adv: { opened: [], streak: 0, last: 0 }, sb: { thrown: 0, hit: 0, taken: 0, lt: 0, sp: 0, tsp: 0 }, gift: { sum: 0, got: 0, n: 0 },
});
const TZ_CHOICES = [-8, -6, -5, -4, -3, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const tzLabel = (n) => `UTC${n >= 0 ? '+' : ''}${n}`;
const TZ_HINT = { 0: 'London', 1: 'Berlin, Paris', 2: 'Kyiv, Cairo', 3: 'Istanbul, Moscow', 4: 'Baku, Dubai', 5: 'Tashkent', 8: 'Beijing', 9: 'Tokyo', '-5': 'New York', '-8': 'Los Angeles' };

/* ------------------------------------------------------------------ install */
export async function install(G, { store: injected, rng = Math.random, now: clock = () => Date.now(), flushMs = 10_000, tickMs = 30_000, autoStart = true } = {}) {
  const { client } = G;
  const store = injected || pgStore(G.sql);
  await store.init();
  const getLang = async (gid) => { try { return (await G.get(gid, 'language')) === 'tr' ? 'tr' : 'en'; } catch { return 'en'; } };
  const owners = () => (process.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const isAdmin = (i) => owners().includes(i.user.id) || !!i.memberPermissions?.has?.(P.ManageGuild) || !!i.memberPermissions?.has?.(P.Administrator);
  const eph = (text) => plain(text, true);
  const newId = () => Math.random().toString(36).slice(2, 10);
  const mention = (uid) => `<@${uid}>`;
  const ts = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;
  const pay = async (gid, uid, n) => { if (n > 0) { try { await G.pay(gid, uid, n); } catch (e) { console.error('[fest] pay', e?.message || e); } } };
  const bg = new Set(); // background jobs (milestone payouts), awaited by tests through idle()
  const background = (p) => { const x = p.catch((e) => console.error('[fest]', e?.message || e)).finally(() => bg.delete(x)); bg.add(x); return x; };

  /* ---- write-behind cache: one JSON document per key ---- */
  const cache = new Map();
  const loading = new Map();
  async function load(gid, key) {
    const ck = `${gid}|${key}`;
    const hit = cache.get(ck);
    if (hit) return hit;
    let p = loading.get(ck);
    if (!p) {
      p = store.get(gid, key).then((raw) => {
        loading.delete(ck);
        if (raw == null) return null;
        return cache.get(ck) || (cache.set(ck, { v: raw, dirty: false }), cache.get(ck));
      }, (e) => { loading.delete(ck); throw e; });
      loading.set(ck, p);
    }
    return p;
  }
  async function doc(gid, key, make) {
    const e = await load(gid, key);
    if (e) return e.v;
    const ck = `${gid}|${key}`;
    if (!cache.has(ck)) cache.set(ck, { v: make(), dirty: true }); // sync after the await: concurrent creators end up with one object
    return cache.get(ck).v;
  }
  async function peek(gid, key) { return (await load(gid, key))?.v ?? null; }
  const put = (gid, key, v) => cache.set(`${gid}|${key}`, { v, dirty: true });
  const dirty = (gid, key) => { const e = cache.get(`${gid}|${key}`); if (e) e.dirty = true; };
  const cfgOf = async (gid) => {
    const c = await doc(gid, 'cfg', newCfg);
    if (!c._v) { // fill anything an older document lacks, once per load
      const d = newCfg();
      for (const k of Object.keys(d)) if (c[k] === undefined) c[k] = d[k];
      c.teams = { ...d.teams, ...c.teams }; c.tn = { ...d.tn, ...c.tn };
      Object.defineProperty(c, '_v', { value: 1, enumerable: false });
    }
    return c;
  };
  const userOf = (gid, uid) => doc(gid, `u:${uid}`, newUser);
  const saveC = (gid) => dirty(gid, 'cfg');
  const saveU = (gid, uid) => dirty(gid, `u:${uid}`);

  async function flush() {
    const jobs = [];
    for (const [ck, e] of cache) {
      if (!e.dirty) continue;
      e.dirty = false;
      const at = ck.indexOf('|');
      jobs.push([ck.slice(0, at), ck.slice(at + 1), clone(e.v)]);
    }
    for (let k = 0; k < jobs.length; k += 20) {
      await Promise.all(jobs.slice(k, k + 20).map(([g, key, v]) => store.set(g, key, v).catch((err) => {
        console.error('[fest] save', err?.message || err);
        dirty(g, key);
      })));
    }
    if (cache.size > 20000) for (const [ck, e] of cache) if (!e.dirty) cache.delete(ck);
  }
  async function listDocs(gid, prefix) {
    await flush();
    return (await store.list(gid, prefix)).map(([k, v]) => [k.slice(prefix.length), v]);
  }

  /* ---- who is chatting where (for gift drops and fireworks) ---- */
  const loaded = new Map(); // gid -> last seen
  const activity = new Map(); // gid -> Map(channelId -> [{ at, uid }])
  const lastChannel = new Map();
  function track(gid, channelId, uid, at) {
    loaded.set(gid, at); lastChannel.set(gid, channelId);
    let g = activity.get(gid);
    if (!g) activity.set(gid, (g = new Map()));
    let a = g.get(channelId);
    if (!a) g.set(channelId, (a = []));
    a.push({ at, uid });
    while (a.length && (a.length > 40 || at - a[0].at > C.DROP.windowMs)) a.shift();
  }
  function pickChannel(gid, cfg, at) {
    const g = activity.get(gid);
    if (!g) return null;
    let best = null, bestAt = 0;
    for (const [ch, a] of g) {
      const recent = a.filter((x) => at - x.at <= C.DROP.windowMs);
      if (recent.length < C.DROP.minMessages || new Set(recent.map((x) => x.uid)).size < C.DROP.minUsers) continue;
      const last = recent[recent.length - 1].at;
      if (last > bestAt) { best = ch; bestAt = last; }
    }
    return best ? (cfg.channelId || best) : null;
  }

  const active = (cfg, at) => cfg.enabled && C.inSeason(at, cfg.tz);
  function rollDay(u, day) {
    if (u.day === day) return;
    u.day = day; u.chat = 0; u.chatSp = 0; u.q = {}; u.qc = []; u.qm = false;
    u.sb.sp = 0; u.sb.tsp = 0; u.gift.n = 0;
  }
  const bump = (u, key, n = 1) => {
    const Q = C.QUESTS[key];
    if (Q && C.dailyQuests(u.day).includes(key)) u.q[key] = Math.min(Q.target, (u.q[key] || 0) + n);
  };
  const weakestTeam = (cfg) => {
    const low = Math.min(...C.TEAM_KEYS.map((k) => cfg.teams[k] || 0));
    const tied = C.TEAM_KEYS.filter((k) => (cfg.teams[k] || 0) === low);
    return tied[Math.floor(rng() * tied.length) % tied.length];
  };

  /* ---- send / edit helpers ---- */
  async function channelOf(id) { try { const ch = await client.channels.fetch(id); return ch?.send ? ch : null; } catch { return null; } }
  async function editMessage(channelId, messageId, payload) {
    try { const ch = await client.channels.fetch(channelId); const msg = await ch.messages.fetch(messageId); await msg.edit(payload); return true; } catch (e) { console.error('[fest] edit', e?.message || e); return false; }
  }

  /* ---- awarding SP: level, team score, snowman ---- */
  async function award(gid, uid, sp, ctx = {}) {
    sp = Math.max(0, Math.floor(sp));
    const out = { gain: 0, up: [], coins: 0, lv: 0, stages: [] };
    if (!sp) return out;
    const cfg = await cfgOf(gid);
    const u = await userOf(gid, uid);
    let joined = false;
    if (!u.team) { u.team = weakestTeam(cfg); u.teamAt = 0; cfg.tn[u.team] = (cfg.tn[u.team] || 0) + 1; joined = true; }
    u.sp += sp;
    cfg.teams[u.team] = (cfg.teams[u.team] || 0) + sp;
    cfg.snow += sp;
    const lv = C.levelOf(u.sp);
    while (u.lv < lv) { u.lv++; out.up.push(u.lv); out.coins += C.levelCoins(u.lv); }
    const done = C.stagesDone(C.snowOf(cfg.snow));
    if (done > cfg.stages) { for (let s = cfg.stages + 1; s <= done; s++) out.stages.push(s); cfg.stages = done; }
    saveU(gid, uid); saveC(gid);
    out.gain = sp; out.lv = u.lv; out.team = u.team;
    await pay(gid, uid, out.coins);
    if (cfg.setup && (joined || out.up.length)) queueSync(gid, uid);
    if (out.stages.length) background(celebrate(gid, out.stages, ctx.channel));
    return out;
  }
  const lvNote = (lang, r) => {
    if (!r?.up?.length) return '';
    const ti = C.titleOf(r.lv, lang);
    return `\n${t(lang, 'lv_note', { lv: r.lv, emoji: ti.emoji, title: ti.name, coins: C.num(r.coins) })}`;
  };

  /** A part of the Giant Snowman was finished: everyone who helped is paid. */
  async function celebrate(gid, stages, hint) {
    const cfg = await cfgOf(gid);
    const lang = await getLang(gid);
    const rows = (await listDocs(gid, 'u:')).filter(([, u]) => u.sp > 0).sort((a, b) => b[1].sp - a[1].sp).slice(0, 500);
    const ch = (cfg.channelId && (await channelOf(cfg.channelId))) || hint || (lastChannel.get(gid) && (await channelOf(lastChannel.get(gid))));
    for (const s of stages) {
      const stage = C.SNOWMAN[s - 1];
      if (!stage) continue;
      for (let k = 0; k < rows.length; k += 25) await Promise.all(rows.slice(k, k + 25).map(([uid]) => pay(gid, uid, stage.coins)));
      const part = `${stage.emoji} ${lang === 'tr' ? stage.tr : stage.en}`;
      try {
        await ch?.send(card({
          title: t(lang, 'sm_title'),
          text: `${t(lang, 'sm_text', { part, coins: C.num(stage.coins) })}\n${C.bar(C.stagesDone(C.snowOf(cfg.snow)) / C.SNOWMAN.length, 14)}  ${s}/${C.SNOWMAN.length}`,
          footer: t(lang, 'sm_paid', { n: rows.length }),
        }));
      } catch (e) { console.error('[fest] snowman', e?.message || e); }
    }
  }

  /* ================================================================== Festival Mode: setup, restore, roles */
  // "Setup" prepares the server (channel, roles) and turns the festival level into the server's level (/profile, /level).
  // "Restore" (or Jan 10) removes what it created and the normal level is back. Festival points are never deleted.
  const REASON = 'Winter Fest';
  const CATEGORY_NAME = '🎄 Winter Fest', CHANNEL_NAME = '❄️┃festival';
  const TITLE_BANDS = C.TITLES.filter((x) => x[0] >= 1);
  const TITLE_COLORS = { 1: 0xa9c7e8, 5: 0xc9d6e6, 10: 0x4cc38a, 15: 0xc98b5e, 20: 0xa8754b, 25: 0xe9f1fa, 30: 0xe5484d, 35: 0x5aa9ff, 40: 0xf2c14e };
  const bandOf = (lv) => { let b = 0; for (const x of TITLE_BANDS) if (lv >= x[0]) b = x[0]; return b; };
  const guildOf = (gid) => client.guilds?.cache?.get(gid) || null;
  const can = (guild, perm) => !!guild?.members?.me?.permissions?.has?.(perm);
  const festMode = (cfg, at) => !!cfg.setup && active(cfg, at);
  const roleOf = async (guild, id) => (id ? guild.roles.cache?.get?.(id) || (await guild.roles.fetch(id).catch(() => null)) : null);
  const chanOf = async (guild, id) => (id ? guild.channels.cache?.get?.(id) || (await guild.channels.fetch(id).catch(() => null)) : null);
  const allRoleIds = (S) => [...Object.values(S.teamRoles || {}), ...Object.values(S.titleRoles || {})];
  const winterEmoji = () => { const e = globalThis.__pack?.pick('winter'); return e ? `${e} ` : ''; };
  const welcomeCard = (lang) => card({ title: `${winterEmoji()}${t(lang, 'wc_title', { year })}`, text: t(lang, 'wc_text'), footer: t(lang, 'wc_footer') });

  let chain = Promise.resolve(); // role changes run one after the other, so Discord's rate limits are never hit in bursts
  function queueSync(gid, uid) {
    const run = chain.then(() => syncMember(gid, uid));
    chain = run.catch(() => {});
    background(run);
  }
  async function syncMember(gid, uid) {
    const cfg = await cfgOf(gid), S = cfg.setup, guild = guildOf(gid);
    if (!S || !guild) return;
    const u = await userOf(gid, uid), band = bandOf(u.lv);
    if (u.rs && u.rs.g === S.gen && u.rs.t === u.team && u.rs.b === band) return;
    const member = await guild.members.fetch(uid).catch(() => null);
    if (!member) return;
    const mine = new Set(allRoleIds(S));
    const want = new Set([S.teamRoles[u.team], S.titleRoles[band]].filter(Boolean));
    const has = (id) => member.roles.cache.has(id);
    const drop = [...mine].filter((id) => has(id) && !want.has(id)), add = [...want].filter((id) => !has(id));
    try {
      if (drop.length) await member.roles.remove(drop, REASON);
      if (add.length) await member.roles.add(add, REASON);
      u.rs = { g: S.gen, t: u.team, b: band }; saveU(gid, uid);
    } catch (e) { console.error('[fest] roles', e?.message || e); }
  }
  async function syncAll(gid) {
    const rows = (await listDocs(gid, 'u:')).filter(([, u]) => u.sp > 0).sort((a, b) => b[1].sp - a[1].sp).slice(0, 400);
    for (const [uid] of rows) queueSync(gid, uid);
  }

  async function runSetup(guild, cfg, lang, by) {
    const gid = guild.id, rep = [];
    const S = cfg.setup || { gen: newId(), at: clock(), by, categoryId: null, channelId: null, prevChannelId: cfg.channelId || null, teamRoles: {}, titleRoles: {}, msgId: null };
    if (!can(guild, P.ManageChannels)) rep.push(['warn', t(lang, 'rp_no_channels')]);
    else {
      try {
        let cat = await chanOf(guild, S.categoryId);
        if (!cat) { cat = await guild.channels.create({ name: CATEGORY_NAME, type: ChannelType.GuildCategory, reason: REASON }); S.categoryId = cat.id; }
        let ch = await chanOf(guild, S.channelId);
        if (!ch) {
          const me = client.user?.id;
          ch = await guild.channels.create({
            name: CHANNEL_NAME, type: ChannelType.GuildText, parent: cat.id, topic: t(lang, 'sp_topic'), reason: REASON,
            ...(me ? { permissionOverwrites: [{ id: me, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory, P.ManageMessages] }] } : {}),
          });
          S.channelId = ch.id;
          try { const m = await ch.send(welcomeCard(lang)); S.msgId = m?.id ?? null; await m?.pin?.().catch(() => {}); } catch (e) { console.error('[fest] welcome', e?.message || e); }
        }
        cfg.channelId = S.channelId;
        rep.push(['ok', t(lang, 'rp_channel', { ch: `<#${S.channelId}>` })]);
      } catch (e) { console.error('[fest] setup channel', e?.message || e); rep.push(['warn', t(lang, 'rp_channel_err', { err: String(e?.message || e).slice(0, 120) })]); }
    }
    if (!can(guild, P.ManageRoles)) rep.push(['warn', t(lang, 'rp_no_roles')]);
    else {
      const ensure = async (store, key, def) => {
        if (await roleOf(guild, store[key])) return;
        try { store[key] = (await guild.roles.create({ ...def, hoist: false, mentionable: false, reason: REASON })).id; } catch (e) { console.error('[fest] role', e?.message || e); }
      };
      for (const k of C.TEAM_KEYS) await ensure(S.teamRoles, k, { name: C.teamName(k, lang), color: C.TEAMS[k].color });
      for (const x of TITLE_BANDS) await ensure(S.titleRoles, String(x[0]), { name: `${x[1]} ${lang === 'tr' ? x[3] : x[2]}`, color: TITLE_COLORS[x[0]] });
      let have = 0;
      for (const id of allRoleIds(S)) if (await roleOf(guild, id)) have++;
      const total = C.TEAM_KEYS.length + TITLE_BANDS.length;
      rep.push(have === total ? ['ok', t(lang, 'rp_roles', { n: have })] : ['warn', t(lang, 'rp_roles_part', { n: have, total })]);
    }
    cfg.setup = S; cfg.ended = false; saveC(gid);
    rep.push(['ok', t(lang, 'rp_mode')]);
    background(syncAll(gid));
    return rep;
  }

  /** Remove what the setup created. `full` also deletes the festival channel and category (manual restore); the automatic end keeps them. */
  async function runRestore(gid, guild, cfg, { full }) {
    const S = cfg.setup;
    if (!S) return { roles: 0, chans: 0 };
    let roles = 0, chans = 0;
    if (guild) {
      for (const id of allRoleIds(S)) { const r = await roleOf(guild, id); if (r) { try { await r.delete(REASON); roles++; } catch (e) { console.error('[fest] restore role', e?.message || e); } } }
      if (full) {
        for (const id of [S.channelId, S.categoryId]) { const c = await chanOf(guild, id); if (c) { try { await c.delete(REASON); chans++; } catch (e) { console.error('[fest] restore channel', e?.message || e); } } }
        if (cfg.channelId === S.channelId) cfg.channelId = S.prevChannelId || null;
      }
    }
    cfg.setup = null; saveC(gid);
    return { roles, chans };
  }
  const setupStatus = (guild, cfg) => {
    const S = cfg.setup;
    return {
      on: !!S, channel: S?.channelId && guild?.channels?.cache?.has?.(S.channelId) ? S.channelId : null,
      teams: S ? C.TEAM_KEYS.filter((k) => guild?.roles?.cache?.has?.(S.teamRoles[k])).length : 0,
      titles: S ? TITLE_BANDS.filter((x) => guild?.roles?.cache?.has?.(S.titleRoles[String(x[0])])).length : 0,
    };
  };

  /** The festival level in the shape the profile card wants, or null when the normal level should be shown. */
  const rankCache = new Map();
  async function profileInfo(gid, uid) {
    const cfg = await cfgOf(gid), at = clock();
    if (!festMode(cfg, at)) return null;
    const u = await userOf(gid, uid), pr = C.progress(u.sp);
    let rc = rankCache.get(gid);
    if (!rc || at - rc.at > 30_000) { rc = { at, sps: (await listDocs(gid, 'u:')).map(([, x]) => x.sp).filter((n) => n > 0).sort((a, b) => b - a) }; rankCache.set(gid, rc); }
    const rank = 1 + rc.sps.filter((n) => n > u.sp).length;
    return { level: pr.level, into: pr.into, need: pr.need, frac: pr.frac, max: pr.max, sp: u.sp, rank, title: { en: C.titleOf(pr.level, 'en').name, tr: C.titleOf(pr.level, 'tr').name }, team: u.team };
  }

  /** The season is over: thank everybody, show the winners, bring the normal levels back. */
  async function endFestival(gid, cfg) {
    cfg.ended = true; saveC(gid);
    const lang = await getLang(gid), guild = guildOf(gid);
    const hadSetup = !!cfg.setup, chId = cfg.setup?.channelId || cfg.channelId || lastChannel.get(gid);
    if (hadSetup) await runRestore(gid, guild, cfg, { full: false });
    if (!cfg.enabled || !(cfg.snow > 0)) return;
    const ch = chId && (await channelOf(chId));
    if (!ch) return;
    const st = standings(cfg), top = (await listDocs(gid, 'u:')).filter(([, u]) => u.sp > 0).sort((a, b) => b[1].sp - a[1].sp).slice(0, 3);
    const text = [
      t(lang, 'end_text'), '',
      st[0].sp > 0 && t(lang, 'end_team', { name: C.teamName(st[0].key, lang), sp: C.num(st[0].sp) }),
      ...top.map(([uid, u], k) => t(lang, 'end_top', { n: k + 1, who: mention(uid), lv: u.lv, sp: C.num(u.sp) })),
      '', hadSetup && t(lang, 'end_roles'),
    ].filter((x) => x !== false && x !== undefined);
    try { await ch.send(card({ title: t(lang, 'end_title'), text: text.join('\n'), footer: hadSetup ? t(lang, 'end_kept') : undefined })); } catch (e) { console.error('[fest] end', e?.message || e); }
  }

  /* ================================================================== views */
  const button = (id, label, { emoji, style = ButtonStyle.Secondary, disabled = false } = {}) => {
    const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
    if (emoji) b.setEmoji(emoji);
    return b;
  };
  const rowOf = (...c) => new ActionRowBuilder().addComponents(...c);
  const pid = (ctx, act, arg) => `fest:${ctx.uid}:${act}${arg !== undefined ? `:${arg}` : ''}`;
  const backBtn = (ctx) => button(pid(ctx, 'home'), t(ctx.lang, 'back'), { emoji: '⬅️' });
  const questName = (lang, k) => t(lang, `q_${k}`, { t: C.QUESTS[k].target });
  const stageName = (lang, s) => `${s.emoji} ${lang === 'tr' ? s.tr : s.en}`;
  const year = C.NEW_YEAR_LABEL;
  const withNote = (ctx, text) => [ctx.note, text].filter(Boolean).join('\n\n');

  async function makeCtx(i, extra = {}) {
    const gid = i.guildId, uid = i.user.id, at = clock();
    const cfg = await cfgOf(gid);
    const u = await userOf(gid, uid);
    const day = C.dayKey(at, cfg.tz);
    rollDay(u, day);
    return { gid, uid, at, cfg, u, day, lang: await getLang(gid), admin: isAdmin(i), user: i.user, guild: i.guild || guildOf(gid), ...extra };
  }
  const closed = (ctx) => (!ctx.cfg.enabled ? t(ctx.lang, 'disabled') : !C.inSeason(ctx.at, ctx.cfg.tz) ? (ctx.day < C.SEASON_START ? t(ctx.lang, 'not_started', { when: ts(Date.parse(`${C.SEASON_START}T00:00:00Z`) - ctx.cfg.tz * 3600_000) }) : t(ctx.lang, 'off')) : '');

  function hubView(ctx) {
    const { lang, u, cfg, day, at } = ctx;
    const pr = C.progress(u.sp), ti = C.titleOf(pr.level, lang);
    const door = C.doorOf(day);
    const qs = C.dailyQuests(day);
    const claimable = qs.filter((k) => (u.q[k] || 0) >= C.QUESTS[k].target && !u.qc.includes(k)).length;
    const snow = C.snowOf(cfg.snow), next = C.nextStage(snow), prev = C.SNOWMAN[C.stagesDone(snow) - 1]?.snow || 0;
    const ny = C.newYearAt(cfg.tz);
    const text = [
      closed(ctx),
      t(lang, 'hub_level', { emoji: ti.emoji, title: ti.name, lv: pr.level }),
      pr.max ? t(lang, 'hub_max', { bar: C.bar(1, 12) }) : t(lang, 'hub_bar', { bar: C.bar(pr.frac, 12), into: C.num(pr.into), need: C.num(pr.need) }),
      t(lang, 'hub_sp', { sp: C.num(u.sp) }),
      u.team ? t(lang, 'hub_team', { team: C.teamName(u.team, lang) }) : t(lang, 'hub_noteam'),
      '',
      at < ny ? t(lang, 'hub_countdown', { when: ts(ny) }) : t(lang, 'hub_newyear', { year }),
      festMode(cfg, at) && t(lang, 'hub_mode'),
      t(lang, 'hub_door', { door: door || '—', state: !door ? t(lang, 'door_none') : u.adv.opened.includes(door) ? t(lang, 'door_opened') : t(lang, 'door_ready') }),
      t(lang, 'hub_quests', { done: qs.filter((k) => u.qc.includes(k)).length, total: qs.length, ready: claimable ? t(lang, 'hub_ready', { n: claimable }) : '' }),
      '',
      next
        ? t(lang, 'hub_snowman', { part: stageName(lang, next), bar: C.bar((snow - prev) / (next.snow - prev), 12), snow: C.num(snow), need: C.num(next.snow) })
        : t(lang, 'hub_snowman_done'),
    ].filter((x, k, a) => x !== false && (x !== '' || (a[k - 1] !== '' && k))).join('\n');
    return card({
      title: `${winterEmoji()}${t(lang, 'hub_title', { year })}`,
      text: withNote(ctx, text),
      thumb: ctx.user?.displayAvatarURL?.({ size: 128 }) || undefined,
      footer: t(lang, 'hub_footer'),
      rows: [
        rowOf(
          button(pid(ctx, 'adv'), t(lang, 'b_advent'), { emoji: '🗓️' }),
          button(pid(ctx, 'q'), t(lang, 'b_quests'), { emoji: '🎯', style: claimable ? ButtonStyle.Success : ButtonStyle.Secondary }),
          button(pid(ctx, 'team'), t(lang, 'b_team'), { emoji: '⚔️' }),
          button(pid(ctx, 'top'), t(lang, 'b_top'), { emoji: '🏆' }),
          button(pid(ctx, 'wish'), t(lang, 'b_wish'), { emoji: '🌟' }),
        ),
        rowOf(
          button(pid(ctx, 'home'), t(lang, 'b_refresh'), { emoji: '🔄' }),
          ...(ctx.admin ? [button(pid(ctx, 'set'), t(lang, 'b_set'), { emoji: '⚙️' }), button(pid(ctx, 'setup'), t(lang, 'b_setup'), { emoji: '🛠️', style: ctx.cfg.setup ? ButtonStyle.Secondary : ButtonStyle.Primary })] : []),
        ),
      ],
    });
  }

  function advView(ctx) {
    const { lang, u, day } = ctx;
    const door = C.doorOf(day);
    const todayN = door || (day < C.SEASON_START ? 0 : 33);
    const cells = [];
    for (let d = 1; d <= 32; d++) cells.push(u.adv.opened.includes(d) ? '✅' : d === door ? '🎁' : d < todayN ? '⬛' : '🔒');
    const grid = [0, 8, 16, 24].map((k) => cells.slice(k, k + 8).join('')).join('\n');
    const rw = door ? C.adventReward(door) : null;
    const opened = door && u.adv.opened.includes(door);
    const text = [
      t(lang, 'adv_text'), '',
      grid, t(lang, 'adv_legend'), '',
      t(lang, 'adv_grid', { n: u.adv.opened.length, streak: u.adv.streak }),
      rw ? t(lang, 'adv_today', { door, coins: C.num(rw.coins), sp: rw.sp, big: rw.big ? t(lang, 'adv_big') : '' }) : t(lang, 'adv_none'),
    ].join('\n');
    return card({
      title: t(lang, 'adv_title'), text: withNote(ctx, text),
      rows: [rowOf(
        button(pid(ctx, 'adv_open'), opened ? t(lang, 'adv_done', { door }) : t(lang, 'adv_open', { door: door || '—' }), { emoji: '🎁', style: ButtonStyle.Success, disabled: !door || opened }),
        backBtn(ctx),
      )],
    });
  }

  function questsView(ctx) {
    const { lang, u, day } = ctx;
    const qs = C.dailyQuests(day);
    const body = qs.map((k) => {
      const Q = C.QUESTS[k], n = Math.min(u.q[k] || 0, Q.target);
      return t(lang, 'q_line', {
        emoji: Q.emoji, name: questName(lang, k), bar: C.bar(n / Q.target, 8), n, t: Q.target, coins: Q.coins, sp: Q.sp,
        state: u.qc.includes(k) ? t(lang, 'q_claimed') : n >= Q.target ? t(lang, 'q_ready') : '',
      });
    });
    body.push(t(lang, 'q_mega', { coins: C.MEGA.coins, sp: C.MEGA.sp, state: u.qm ? t(lang, 'q_claimed') : '' }));
    const claims = qs.filter((k) => (u.q[k] || 0) >= C.QUESTS[k].target && !u.qc.includes(k))
      .map((k) => button(pid(ctx, 'qc', k), `${t(lang, 'q_claim')} ${C.QUESTS[k].emoji}`, { style: ButtonStyle.Success }));
    return card({
      title: t(lang, 'q_title'), text: withNote(ctx, `${t(lang, 'q_text')}\n\n${body.join('\n\n')}`),
      rows: [rowOf(...claims, backBtn(ctx))],
    });
  }

  function standings(cfg) {
    return C.TEAM_KEYS.map((k) => ({ key: k, sp: cfg.teams[k] || 0, members: cfg.tn[k] || 0 })).sort((a, b) => b.sp - a.sp);
  }
  function teamView(ctx) {
    const { lang, u, cfg } = ctx;
    const st = standings(cfg), max = Math.max(1, st[0].sp);
    const body = st.map((s) => t(lang, 'team_line', {
      name: C.teamName(s.key, lang), you: u.team === s.key ? t(lang, 'team_you') : '', bar: C.bar(s.sp / max, 10), sp: C.num(s.sp), members: s.members,
    }));
    const lead = st[0].sp > 0 ? `\n\n${t(lang, 'team_lead', { name: C.teamName(st[0].key, lang) })}` : '';
    return card({
      title: t(lang, 'team_title'), text: withNote(ctx, `${t(lang, 'team_text')}\n\n${body.join('\n\n')}${lead}`),
      rows: [
        rowOf(...C.TEAM_KEYS.map((k) => button(pid(ctx, 'tj', k), t(lang, 'team_join', { name: lang === 'tr' ? C.TEAMS[k].tr : C.TEAMS[k].en }), { emoji: C.TEAMS[k].emoji, disabled: u.team === k }))),
        rowOf(backBtn(ctx)),
      ],
    });
  }

  async function topView(ctx, tab = 'sp') {
    const { lang, cfg } = ctx;
    let body;
    if (tab === 'team') {
      const st = standings(cfg), max = Math.max(1, st[0].sp);
      body = st.map((s, k) => `**${k + 1}.** ${C.teamName(s.key, lang)}\n${C.bar(s.sp / max, 12)} **${C.num(s.sp)}** SP · ${s.members}`).join('\n\n');
    } else {
      const rows = (await listDocs(ctx.gid, 'u:')).map(([uid, u]) => ({ uid, ...u }));
      const pick = {
        sp: [(r) => r.sp, (r, n) => t(lang, 'top_sp', { n, who: mention(r.uid), lv: r.lv, sp: C.num(r.sp) })],
        snow: [(r) => r.sb?.hit || 0, (r, n) => t(lang, 'top_snow', { n, who: mention(r.uid), hit: C.num(r.sb?.hit) })],
        gift: [(r) => r.gift?.sum || 0, (r, n) => t(lang, 'top_gift', { n, who: mention(r.uid), sum: C.num(r.gift?.sum) })],
      }[tab] || [];
      const [score, fmt] = pick;
      const top = rows.filter((r) => score(r) > 0).sort((a, b) => score(b) - score(a)).slice(0, 10);
      body = top.length ? top.map((r, k) => fmt(r, k + 1)).join('\n') : t(lang, 'top_empty');
    }
    const tabs = ['sp', 'team', 'snow', 'gift'];
    const em = { sp: '❄️', team: '⚔️', snow: '⚪', gift: '💝' };
    return card({
      title: t(lang, 'top_title'), text: withNote(ctx, `**${em[tab]} ${t(lang, `tab_${tab}`)}**\n\n${body}`),
      rows: [rowOf(...tabs.map((k) => button(pid(ctx, 'top', k), t(lang, `tab_${k}`), { emoji: em[k], disabled: k === tab }))), rowOf(backBtn(ctx))],
    });
  }

  async function wishView(ctx) {
    const { lang } = ctx;
    const ws = (await listDocs(ctx.gid, 'w:')).map(([uid, w]) => ({ uid, ...w })).sort((a, b) => b.likes.length - a.likes.length || b.at - a.at).slice(0, 6);
    const body = ws.length ? ws.map((w) => t(lang, 'wish_line', { likes: w.likes.length, who: mention(w.uid), text: w.text })).join('\n') : t(lang, 'wish_none');
    return card({ title: t(lang, 'wish_title', { year }), text: withNote(ctx, `${t(lang, 'wish_text')}\n\n${body}`), rows: [rowOf(backBtn(ctx))] });
  }

  function setupView(ctx) {
    const { lang, cfg, guild } = ctx, st = setupStatus(guild, cfg);
    const tick = (ok) => (ok ? '✅' : '❌');
    const text = [
      t(lang, 'setup_text'), '',
      t(lang, st.on ? 'setup_on' : 'setup_off'),
      st.on && t(lang, 'setup_status', { ch: st.channel ? `<#${st.channel}>` : '—', teams: st.teams, titles: st.titles }),
      t(lang, 'setup_perms', { ch: tick(can(guild, P.ManageChannels)), ro: tick(can(guild, P.ManageRoles)) }),
    ].filter((x) => x !== false).join('\n');
    return card({
      title: t(lang, 'setup_title'), text: withNote(ctx, text),
      rows: [rowOf(
        button(pid(ctx, 'sp_run'), t(lang, st.on ? 'setup_repair' : 'setup_run'), { emoji: st.on ? '🔧' : '🛠️', style: ButtonStyle.Success }),
        button(pid(ctx, 'sp_ask'), t(lang, 'setup_restore'), { emoji: '↩️', style: ButtonStyle.Danger, disabled: !st.on }),
        backBtn(ctx),
      )],
    });
  }
  function restoreConfirmView(ctx) {
    const { lang } = ctx;
    return card({
      title: t(lang, 'setup_confirm_title'), text: t(lang, 'setup_confirm_text'),
      rows: [rowOf(
        button(pid(ctx, 'sp_yes'), t(lang, 'setup_yes'), { emoji: '↩️', style: ButtonStyle.Danger }),
        button(pid(ctx, 'setup'), t(lang, 'setup_no'), { emoji: '✖️' }),
      )],
    });
  }

  function settingsView(ctx) {
    const { lang, cfg } = ctx;
    const st = (v) => t(lang, v ? 'set_on' : 'set_off');
    const text = [
      t(lang, 'set_text'), '',
      t(lang, 'set_enabled', { state: st(cfg.enabled) }),
      t(lang, 'set_drops', { state: st(cfg.drops) }),
      t(lang, 'set_channel', { ch: cfg.channelId ? `<#${cfg.channelId}>` : t(lang, 'set_channel_any') }),
      `🕛 **${tzLabel(cfg.tz)}**`,
    ].join('\n');
    const select = new ChannelSelectMenuBuilder().setCustomId(pid(ctx, 'ch')).setPlaceholder(t(lang, 'set_pick'))
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(1).setMaxValues(1);
    const tz = new StringSelectMenuBuilder().setCustomId(pid(ctx, 'tz')).setPlaceholder(`🕛 ${tzLabel(cfg.tz)}`)
      .addOptions(TZ_CHOICES.map((n) => ({ label: tzLabel(n), description: TZ_HINT[n] || undefined, value: String(n), default: n === cfg.tz })));
    return card({
      title: t(lang, 'set_title'), text: withNote(ctx, text),
      rows: [
        rowOf(
          button(pid(ctx, 'st', 'enabled'), t(lang, 'set_tgl_enabled'), { emoji: '❄️', style: cfg.enabled ? ButtonStyle.Success : ButtonStyle.Danger }),
          button(pid(ctx, 'st', 'drops'), t(lang, 'set_tgl_drops'), { emoji: '🎁', style: cfg.drops ? ButtonStyle.Success : ButtonStyle.Danger }),
          button(pid(ctx, 'drop'), t(lang, 'set_drop_now'), { emoji: '🎉' }),
          button(pid(ctx, 'chclear'), t(lang, 'set_clear'), { emoji: '📢' }),
          backBtn(ctx),
        ),
        rowOf(select), rowOf(tz),
      ],
    });
  }

  /* ---- public cards ---- */
  const rarityOf = (lang, roll) => { const R = C.RARITY[roll.rarity]; return { R, rarity: (lang === 'tr' ? R.tr : R.en).toLowerCase() }; };
  function dropMessage(lang, id, roll) {
    const { R, rarity } = rarityOf(lang, roll);
    return card({
      title: t(lang, 'drop_title', { emoji: R.emoji, rarity }),
      text: t(lang, 'drop_text', { coins: C.num(roll.coins), sp: roll.sp }),
      rows: [rowOf(button(`fest:drop:${id}`, t(lang, 'drop_btn'), { emoji: R.emoji, style: ButtonStyle.Success }))],
    });
  }
  function wishCard(lang, uid, w) {
    return card({
      title: t(lang, 'wish_card', { year }),
      text: t(lang, 'wish_body', { who: mention(uid), text: w.text }),
      rows: [rowOf(button(`fest:like:${uid}`, String(w.likes.length), { emoji: '❤️' }))],
    });
  }

  /* ================================================================== gift drops */
  const drops = new Map(); // id -> { gid, channelId, messageId, roll, expires, claimed, lang }
  async function sendDrop(gid, channelId) {
    const ch = await channelOf(channelId);
    if (!ch) return false;
    const lang = await getLang(gid), roll = C.rollDrop(rng), id = newId();
    let msg;
    try { msg = await ch.send(dropMessage(lang, id, roll)); } catch (e) { console.error('[fest] drop', e?.message || e); return false; }
    drops.set(id, { gid, channelId, messageId: msg?.id, roll, expires: clock() + C.DROP.lifeMs, claimed: null, lang });
    return id;
  }
  async function claimDrop(i, id) {
    const d = drops.get(id);
    const lang = await getLang(i.guildId);
    if (!d || d.gid !== i.guildId || (!d.claimed && clock() >= d.expires)) return void await i.reply(eph(t(lang, 'drop_gone')));
    if (d.claimed) return void await i.reply(eph(t(lang, 'drop_late')));
    d.claimed = i.user.id; // first click wins (set before any await)
    await i.deferUpdate();
    const { R, rarity } = rarityOf(d.lang, d.roll);
    try {
      const ctx = await makeCtx(i);
      bump(ctx.u, 'drop', 1); saveU(ctx.gid, ctx.uid);
      await pay(ctx.gid, ctx.uid, d.roll.coins);
      const a = await award(ctx.gid, ctx.uid, d.roll.sp, { channel: i.channel });
      await i.editReply(card({
        title: t(d.lang, 'drop_title', { emoji: R.emoji, rarity }),
        text: `${t(d.lang, 'drop_taken', { emoji: R.emoji, who: mention(i.user.id), rarity, coins: C.num(d.roll.coins), sp: d.roll.sp })}${lvNote(d.lang, a)}`,
      }));
    } catch (e) { console.error('[fest] claim', e?.message || e); }
    setTimeout(() => drops.delete(id), 60_000).unref?.();
  }

  /* ================================================================== fireworks */
  const fwLast = new Map();
  const fwTotals = (fw) => { const v = Object.values(fw.counts || {}); return { n: v.reduce((a, b) => a + b, 0), p: v.length }; };
  const fwCard = (lang, fw, over) => {
    const { n, p } = fwTotals(fw);
    if (!over) {
      return card({
        title: t(lang, 'fw_title', { year }),
        text: `${t(lang, 'fw_text', { sp: C.FIREWORKS.sp })}\n\n${t(lang, 'fw_live', { n: C.num(n), p })}`,
        rows: [rowOf(button('fest:fw', t(lang, 'fw_btn'), { emoji: '🎆', style: ButtonStyle.Success }))],
      });
    }
    const top = Object.entries(fw.counts || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
    return card({
      title: t(lang, 'fw_end_title'),
      text: [t(lang, 'fw_end_text', { n: C.num(n), year }), '', ...top.map(([uid, c], k) => t(lang, 'fw_top', { n: k + 1, who: mention(uid), c, coins: C.FIREWORKS.bonusTop[k] }))].join('\n'),
    });
  }
  async function startFireworks(gid, cfg, at) {
    const channelId = cfg.channelId || lastChannel.get(gid);
    const ch = channelId && (await channelOf(channelId));
    if (!ch) return false;
    const lang = await getLang(gid);
    cfg.fw = { started: at, channelId, messageId: null, counts: {}, done: false, shown: 0 };
    saveC(gid);
    try {
      const msg = await ch.send(fwCard(lang, cfg.fw));
      cfg.fw.messageId = msg?.id ?? null;
    } catch (e) { console.error('[fest] fireworks', e?.message || e); cfg.fw = { done: true, failed: true, counts: {} }; }
    saveC(gid);
    return true;
  }
  async function endFireworks(gid, cfg) {
    const fw = cfg.fw, lang = await getLang(gid);
    fw.done = true; saveC(gid);
    const top = Object.entries(fw.counts).sort((a, b) => b[1] - a[1]).slice(0, 3);
    for (let k = 0; k < top.length; k++) await pay(gid, top[k][0], C.FIREWORKS.bonusTop[k]);
    if (fw.channelId && fw.messageId) await editMessage(fw.channelId, fw.messageId, fwCard(lang, fw, true));
  }
  async function launch(i) {
    const gid = i.guildId, lang = await getLang(gid), at = clock();
    const cfg = await cfgOf(gid), fw = cfg.fw;
    if (!fw || fw.done || at >= fw.started + C.FIREWORKS.durationMs) return void await i.reply(eph(t(lang, 'fw_over')));
    const key = `${gid}|${i.user.id}`, wait = (fwLast.get(key) || 0) + C.FIREWORKS.perUserCooldownMs - at;
    if (wait > 0) return void await i.reply(eph(t(lang, 'fw_cool', { s: Math.ceil(wait / 1000) })));
    fwLast.set(key, at);
    fw.counts[i.user.id] = (fw.counts[i.user.id] || 0) + 1; saveC(gid);
    const a = await award(gid, i.user.id, C.FIREWORKS.sp, { channel: i.channel });
    const pickLine = FW_LINES[lang][Math.floor(rng() * FW_LINES[lang].length) % FW_LINES[lang].length];
    await i.reply(eph(`${pickLine} **+${C.FIREWORKS.sp} SP**${lvNote(lang, a)}`));
  }

  /* ================================================================== scheduler */
  async function tick() {
    const at = clock();
    await flush();
    for (const gid of [...loaded.keys()]) {
      try {
        const cfg = await cfgOf(gid);
        // the season is over: thank everybody, restore the normal levels
        if (cfg.ended && C.inSeason(at, cfg.tz)) { cfg.ended = false; saveC(gid); }
        if (!cfg.ended && !C.inSeason(at, cfg.tz) && C.dayKey(at, cfg.tz) > C.SEASON_END) { await endFestival(gid, cfg); continue; }
        // gift drops
        if (active(cfg, at) && cfg.drops) {
          if (!cfg.nextDrop) { cfg.nextDrop = C.nextDropAt(at, C.DROP.everyMin, rng); saveC(gid); }
          else if (at >= cfg.nextDrop) {
            const chId = pickChannel(gid, cfg, at);
            if (chId) { cfg.nextDrop = C.nextDropAt(at, C.DROP.everyMin, rng); saveC(gid); await sendDrop(gid, chId); }
          }
        }
        // fireworks at midnight
        const ny = C.newYearAt(cfg.tz);
        if (active(cfg, at) && !cfg.fw && at >= ny && at < ny + C.FIREWORKS.lateGraceMs) await startFireworks(gid, cfg, at);
        const fw = cfg.fw;
        if (fw && !fw.done && fw.started) {
          if (at >= fw.started + C.FIREWORKS.durationMs) await endFireworks(gid, cfg);
          else if (fw.messageId && fwTotals(fw).n !== fw.shown) { fw.shown = fwTotals(fw).n; saveC(gid); await editMessage(fw.channelId, fw.messageId, fwCard(await getLang(gid), fw)); }
        }
      } catch (e) { console.error('[fest] tick', e?.message || e); }
    }
    // melted gifts
    for (const [id, d] of drops) {
      if (d.claimed || at < d.expires) continue;
      drops.delete(id);
      if (d.messageId) await editMessage(d.channelId, d.messageId, plain(t(d.lang, 'drop_melted')));
    }
    // forget channels that went quiet
    for (const [gid, g] of activity) {
      for (const [ch, a] of g) if (!a.length || at - a[a.length - 1].at > 30 * 60_000) g.delete(ch);
      if (!g.size) activity.delete(gid);
    }
  }

  /* ================================================================== chat */
  client.on('messageCreate', async (m) => {
    try {
      if (!m.guildId || !m.author || m.author.bot || m.webhookId || m.system || !m.content) return;
      const gid = m.guildId, uid = m.author.id, at = clock();
      const cfg = await cfgOf(gid);
      if (!active(cfg, at)) { if (!cfg.ended && C.dayKey(at, cfg.tz) > C.SEASON_END) loaded.set(gid, at); return; } // after the season: one last tick says goodbye
      track(gid, m.channelId, uid, at);
      const u = await userOf(gid, uid);
      rollDay(u, C.dayKey(at, cfg.tz));
      if (m.content.length >= 3 && at - u.lq >= 10_000) { u.lq = at; u.chat++; bump(u, 'chat', 1); saveU(gid, uid); }
      if (at - u.lc < C.CHAT.cooldownMs || u.chatSp >= C.CHAT.dailyCap) return;
      u.lc = at;
      const gain = Math.min(C.chatReward(rng), C.CHAT.dailyCap - u.chatSp);
      u.chatSp += gain; saveU(gid, uid);
      const a = await award(gid, uid, gain, { channel: m.channel });
      if (a.up.length) {
        const lang = await getLang(gid), ti = C.titleOf(a.lv, lang);
        await m.channel.send(card({ text: t(lang, 'lv_up', { who: mention(uid), lv: a.lv, emoji: ti.emoji, title: ti.name, coins: C.num(a.coins) }) })).catch(() => {});
      }
    } catch (e) { console.error('[fest] chat', e?.message || e); }
  });

  /* ================================================================== slash commands */
  /** Public reply that falls back to a private error: the slash command was already deferred. */
  const failer = (i) => async (text) => { await i.deleteReply().catch(() => {}); await i.followUp(eph(text)).catch(() => {}); };

  G.def({
    data: new SlashCommandBuilder().setName('fest').setDescription('Winter Fest: your festival level, advent calendar, quests, teams and leaderboards'),
    slashOnly: true,
    async execute(i) {
      if (!i.guildId) return i.reply(eph(t('en', 'guild_only')));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const ctx = await makeCtx(i);
      loaded.set(i.guildId, clock());
      await i.editReply(hubView(ctx));
    },
  });

  G.def({
    data: new SlashCommandBuilder().setName('snowball').setDescription('Throw a snowball at someone! Hits, crits, dodges... and the Grinch')
      .addUserOption((o) => o.setName('user').setDescription('Who gets it?').setRequired(true)),
    slashOnly: true,
    usage: '<@user>',
    async execute(i) {
      if (!i.guildId) return i.reply(eph(t('en', 'guild_only')));
      await i.deferReply();
      const fail = failer(i);
      const ctx = await makeCtx(i), { lang, u, cfg, at } = ctx;
      const msg = closed(ctx);
      if (msg) return fail(msg);
      const target = i.options.getUser('user');
      if (!target || target.id === ctx.uid) return fail(t(lang, 'sb_self'));
      if (target.bot) return fail(t(lang, 'sb_bot'));
      const wait = u.sb.lt + C.SNOWBALL.cooldownMs - at;
      if (wait > 0) return fail(t(lang, 'sb_cool', { s: Math.ceil(wait / 1000) }));
      const out = C.throwOutcome(rng);
      u.sb.lt = at; u.sb.thrown++;
      const v = await userOf(ctx.gid, target.id);
      rollDay(v, ctx.day);
      if (out === 'hit' || out === 'crit') { u.sb.hit++; v.sb.taken++; }
      if (out === 'boomerang') u.sb.taken++;
      const left = Math.max(0, C.SNOWBALL.dailySpCap - u.sb.sp);
      const gain = Math.min(C.SNOW_SP[out], left);
      u.sb.sp += gain;
      bump(u, 'snow', 1);
      saveU(ctx.gid, ctx.uid); saveU(ctx.gid, target.id);
      let a = { up: [] };
      if (gain) a = await award(ctx.gid, ctx.uid, gain, { channel: i.channel });
      if ((out === 'hit' || out === 'crit') && v.sb.tsp < 60) { v.sb.tsp += 2; saveU(ctx.gid, target.id); await award(ctx.gid, target.id, 2, { channel: i.channel }); }
      const pool = lines(lang, out);
      const line = pool[Math.floor(rng() * pool.length) % pool.length].replaceAll('{a}', mention(ctx.uid)).replaceAll('{b}', mention(target.id));
      await i.editReply(card({
        title: t(lang, 'sb_title'),
        text: `${line}${lvNote(lang, a)}`,
        footer: t(lang, 'sb_stats', { hit: u.sb.hit, taken: u.sb.taken, sp: gain ? t(lang, 'sb_sp', { sp: gain }) : t(lang, 'sb_nosp') }),
      }));
    },
  });

  G.def({
    data: new SlashCommandBuilder().setName('wish').setDescription('Make a wish for the new year — others can like it')
      .addStringOption((o) => o.setName('text').setDescription('Your wish (max 140 characters)').setRequired(true).setMaxLength(C.WISH.maxLen)),
    slashOnly: true,
    usage: '<wish>',
    async execute(i) {
      if (!i.guildId) return i.reply(eph(t('en', 'guild_only')));
      await i.deferReply();
      const fail = failer(i);
      const ctx = await makeCtx(i), { lang } = ctx;
      const msg = closed(ctx);
      if (msg) return fail(msg);
      const text = String(i.options.getString('text') || '').replace(/\s+/g, ' ').trim().slice(0, C.WISH.maxLen);
      if (!text) return fail(t(lang, 'wish_empty'));
      if (await peek(ctx.gid, `w:${ctx.uid}`)) return fail(t(lang, 'wish_have'));
      const w = { text, likes: [], at: ctx.at };
      put(ctx.gid, `w:${ctx.uid}`, w);
      bump(ctx.u, 'wish', 1); saveU(ctx.gid, ctx.uid);
      const a = await award(ctx.gid, ctx.uid, 10, { channel: i.channel });
      const p = wishCard(lang, ctx.uid, w);
      const lv = lvNote(lang, a);
      await i.editReply(lv ? { ...p, components: [...p.components, ...card({ text: lv.trim() }).components] } : p);
    },
  });

  G.def({
    data: new SlashCommandBuilder().setName('gift').setDescription('Give some of your coins to a friend as a New Year gift')
      .addUserOption((o) => o.setName('user').setDescription('Who gets it?').setRequired(true))
      .addIntegerOption((o) => o.setName('amount').setDescription('How many coins').setRequired(true).setMinValue(10).setMaxValue(10000))
      .addStringOption((o) => o.setName('message').setDescription('A short note').setMaxLength(100)),
    slashOnly: true,
    channelLock: true,
    usage: '<@user> <amount>',
    async execute(i) {
      if (!i.guildId) return i.reply(eph(t('en', 'guild_only')));
      await i.deferReply();
      const fail = failer(i);
      const ctx = await makeCtx(i), { lang, gid, uid } = ctx;
      const msg = closed(ctx);
      if (msg) return fail(msg);
      const target = i.options.getUser('user'), amount = i.options.getInteger('amount');
      const note = String(i.options.getString('message') || '').replace(/\s+/g, ' ').trim().slice(0, 100);
      if (!target || target.id === uid) return fail(t(lang, 'gift_self'));
      if (target.bot) return fail(t(lang, 'gift_bot'));
      if (!Number.isInteger(amount) || amount < 10 || amount > 10000) return fail(t(lang, 'gift_range', { min: 10, max: C.num(10000) }));
      if (!(await G.take(gid, uid, amount))) return fail(t(lang, 'gift_poor'));
      const tax = Math.floor(amount * 0.05), net = amount - tax;
      try { await G.pay(gid, target.id, net); } catch (e) {
        console.error('[fest] gift', e?.message || e);
        await pay(gid, uid, amount);
        return fail(t(lang, 'gift_fail'));
      }
      const v = await userOf(gid, target.id);
      ctx.u.gift.sum += amount; v.gift.got += net;
      bump(ctx.u, 'gift', 1);
      let sp = 0, a = { up: [] };
      if (ctx.u.gift.n < 5) { ctx.u.gift.n++; sp = Math.min(40, Math.max(5, Math.ceil(amount / 25))); }
      saveU(gid, uid); saveU(gid, target.id);
      if (sp) a = await award(gid, uid, sp, { channel: i.channel });
      await i.editReply(card({
        title: t(lang, 'gift_title'),
        text: [t(lang, 'gift_text', { a: mention(uid), b: mention(target.id), coins: C.num(net) }), note && t(lang, 'gift_msg', { msg: note })].filter(Boolean).join('\n') + lvNote(lang, a),
        footer: t(lang, 'gift_foot', { tax, sp }),
      }));
    },
  });

  /* ================================================================== buttons and menus */
  async function panelAction(i, uid, act, arg) {
    const ctx = await makeCtx(i);
    const { lang } = ctx;
    const guard = (cond) => { if (!cond) throw Object.assign(new Error('stop'), { say: t(lang, 'set_noperm') }); };
    switch (act) {
      case 'home': return hubView(ctx);
      case 'adv': return advView(ctx);
      case 'adv_open': {
        const why = closed(ctx);
        if (why) return advView({ ...ctx, note: why });
        const door = C.doorOf(ctx.day), u = ctx.u;
        if (!door) return advView(ctx);
        if (u.adv.opened.includes(door)) return advView({ ...ctx, note: t(lang, 'adv_already') });
        const streak = door === u.adv.last + 1 ? u.adv.streak + 1 : 1;
        u.adv.opened.push(door); u.adv.last = door; u.adv.streak = streak; // mark first, pay after
        bump(u, 'advent', 1); saveU(ctx.gid, ctx.uid);
        const base = C.adventReward(door), bonus = C.adventStreakBonus(streak);
        const coins = base.coins + bonus.coins, sp = base.sp + bonus.sp;
        await pay(ctx.gid, ctx.uid, coins);
        const a = await award(ctx.gid, ctx.uid, sp, { channel: i.channel });
        return advView({ ...ctx, note: t(lang, 'adv_opened', { door, coins: C.num(coins), sp, streak: bonus.coins ? t(lang, 'adv_streak', { n: streak }) : '' }) + lvNote(lang, a) });
      }
      case 'q': return questsView(ctx);
      case 'qc': {
        const why = closed(ctx);
        const { u, day } = ctx, Q = C.QUESTS[arg];
        if (why || !Q || !C.dailyQuests(day).includes(arg) || (u.q[arg] || 0) < Q.target || u.qc.includes(arg)) return questsView({ ...ctx, note: why || t(lang, 'q_not_done') });
        u.qc.push(arg);
        const mega = C.dailyQuests(day).every((k) => u.qc.includes(k)) && !u.qm;
        if (mega) u.qm = true;
        saveU(ctx.gid, ctx.uid);
        await pay(ctx.gid, ctx.uid, Q.coins + (mega ? C.MEGA.coins : 0));
        const a = await award(ctx.gid, ctx.uid, Q.sp + (mega ? C.MEGA.sp : 0), { channel: i.channel });
        const note = [t(lang, 'q_ok', { coins: Q.coins, sp: Q.sp }), mega && t(lang, 'q_mega_ok', { coins: C.MEGA.coins, sp: C.MEGA.sp })].filter(Boolean).join('\n') + lvNote(lang, a);
        return questsView({ ...ctx, note });
      }
      case 'team': return teamView(ctx);
      case 'tj': {
        const { u, cfg } = ctx;
        if (!C.TEAMS[arg]) return teamView(ctx);
        if (u.team === arg) return teamView({ ...ctx, note: t(lang, 'team_same') });
        const wait = u.teamAt + C.SWITCH_COOLDOWN_MS - ctx.at;
        if (u.team && u.teamAt && wait > 0) return teamView({ ...ctx, note: t(lang, 'team_cool', { when: ts(ctx.at + wait) }) });
        const had = !!u.team; // the very first pick is free: it does not start the 24 hour lock
        if (had) cfg.tn[u.team] = Math.max(0, (cfg.tn[u.team] || 0) - 1);
        cfg.tn[arg] = (cfg.tn[arg] || 0) + 1;
        u.team = arg; u.teamAt = had ? ctx.at : 0;
        saveU(ctx.gid, ctx.uid); saveC(ctx.gid);
        if (cfg.setup) queueSync(ctx.gid, ctx.uid);
        return teamView({ ...ctx, note: t(lang, 'team_joined', { name: C.teamName(arg, lang) }) });
      }
      case 'top': return topView(ctx, ['sp', 'team', 'snow', 'gift'].includes(arg) ? arg : 'sp');
      case 'wish': return wishView(ctx);
      case 'set': guard(ctx.admin); return settingsView(ctx);
      case 'setup': guard(ctx.admin); return setupView(ctx);
      case 'sp_run': {
        guard(ctx.admin);
        if (!ctx.guild) return setupView(ctx);
        const rep = await runSetup(ctx.guild, ctx.cfg, lang, ctx.uid);
        return setupView({ ...ctx, note: rep.map(([k, line]) => (k === 'warn' && !line.startsWith('⚠️') ? `⚠️ ${line}` : line)).join('\n') });
      }
      case 'sp_ask': guard(ctx.admin); return ctx.cfg.setup ? restoreConfirmView(ctx) : setupView({ ...ctx, note: t(lang, 'rs_none') });
      case 'sp_yes': {
        guard(ctx.admin);
        if (!ctx.cfg.setup) return setupView({ ...ctx, note: t(lang, 'rs_none') });
        const r = await runRestore(ctx.gid, ctx.guild, ctx.cfg, { full: true });
        return setupView({ ...ctx, note: t(lang, 'rs_done', { roles: r.roles, chans: r.chans ? t(lang, 'rs_chans', { n: r.chans }) : '' }) });
      }
      case 'st': {
        guard(ctx.admin);
        if (arg === 'enabled') ctx.cfg.enabled = !ctx.cfg.enabled;
        if (arg === 'drops') { ctx.cfg.drops = !ctx.cfg.drops; ctx.cfg.nextDrop = 0; }
        saveC(ctx.gid);
        return settingsView(ctx);
      }
      case 'chclear': guard(ctx.admin); ctx.cfg.channelId = null; saveC(ctx.gid); return settingsView(ctx);
      case 'ch': guard(ctx.admin); ctx.cfg.channelId = i.values?.[0] || null; saveC(ctx.gid); return settingsView(ctx);
      case 'tz': {
        guard(ctx.admin);
        const n = Number(i.values?.[0]);
        if (TZ_CHOICES.includes(n)) { ctx.cfg.tz = n; ctx.cfg.nextDrop = 0; saveC(ctx.gid); }
        return settingsView(ctx);
      }
      case 'drop': {
        guard(ctx.admin);
        const ok = await sendDrop(ctx.gid, ctx.cfg.channelId || i.channelId);
        return settingsView({ ...ctx, note: t(lang, ok ? 'set_drop_ok' : 'set_drop_fail') });
      }
      default: return hubView(ctx);
    }
  }

  async function likeWish(i, authorId) {
    const gid = i.guildId, lang = await getLang(gid);
    const w = await peek(gid, `w:${authorId}`);
    if (!w) return void await i.reply(eph(t(lang, 'wish_gone')));
    if (authorId === i.user.id) return void await i.reply(eph(t(lang, 'wish_like_self')));
    if (w.likes.includes(i.user.id)) return void await i.reply(eph(t(lang, 'wish_like_again')));
    w.likes.push(i.user.id); dirty(gid, `w:${authorId}`);
    await i.deferUpdate();
    if (w.likes.length <= C.WISH.likeCapPerWish) await award(gid, authorId, C.WISH.likeSp, { channel: i.channel });
    await i.editReply(wishCard(lang, authorId, w));
  }

  client.on('interactionCreate', async (i) => {
    try {
      const id = i.customId;
      if (typeof id !== 'string' || !id.startsWith('fest:')) return;
      const isBtn = i.isButton?.(), isMenu = i.isChannelSelectMenu?.() || i.isStringSelectMenu?.();
      if (!isBtn && !isMenu) return;
      const [, a, b, c] = id.split(':');
      if (i.guildId) loaded.set(i.guildId, clock()); // the scheduler also looks after servers that were only clicked in since the last restart
      if (a === 'drop') return void await claimDrop(i, b);
      if (a === 'like') return void await likeWish(i, b);
      if (a === 'fw') return void await launch(i);
      if (a !== i.user.id) return void await i.reply(eph(t(await getLang(i.guildId), 'notyours')));
      await i.deferUpdate();
      try {
        await i.editReply(await panelAction(i, a, b, c));
      } catch (e) {
        if (e?.say) return void await i.followUp(eph(e.say));
        throw e;
      }
    } catch (e) {
      console.error('[fest]', e?.stack || e);
      try { if (!i.replied && !i.deferred) await i.reply(eph(t('en', 'error'))); else await i.followUp(eph(t('en', 'error'))); } catch { /* ignore */ }
    }
  });

  /* ================================================================== run */
  let tickTimer = null, flushTimer = null;
  const start = () => {
    tickTimer = setInterval(() => { tick().catch((e) => console.error('[fest] tick', e?.message || e)); }, tickMs); tickTimer.unref?.();
    flushTimer = setInterval(() => { flush().catch(() => {}); }, flushMs); flushTimer.unref?.();
    // Render sends SIGTERM on every deploy: write what is still in memory (the Kalkan adapter's own handler ends the process)
    for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => { flush().catch(() => {}); });
  };
  const stop = async () => { clearInterval(tickTimer); clearInterval(flushTimer); await flush(); };
  if (autoStart) { start(); globalThis.__festProfile = (gid, uid) => profileInfo(gid, uid); }
  return {
    store, award, cfgOf, userOf, flush, tick, sendDrop, drops, stop, start, listDocs, cache, profileInfo, runSetup, runRestore, syncMember,
    idle: async () => { while (bg.size) await Promise.all([...bg]); },
  };
}
