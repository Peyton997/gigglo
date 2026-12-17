// Moderation core (no Discord calls, so it can be tested): durations, who may act on whom, warning escalation and the
// case store (cases = every warn / mute / kick / ban with a number per server; tasks = bans that end by themselves).

export const MAX_TIMEOUT_S = 28 * 86400; // Discord's limit for a timeout
export const MAX_REASON = 400;
const UNIT = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };

/** "10m", "1h30m", "2d", "1w", "90" (= minutes) -> seconds, or null when it is not a duration. */
export function parseDuration(input) {
  const t = String(input ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (!t) return null;
  if (/^\d+$/.test(t)) return Number(t) * 60 || null;
  if (!/^(\d+[smhdw])+$/.test(t)) return null;
  let sum = 0;
  for (const [, n, u] of t.matchAll(/(\d+)([smhdw])/g)) sum += Number(n) * UNIT[u];
  return sum > 0 && Number.isFinite(sum) ? sum : null;
}

const NAMES = { en: { w: 'w', d: 'd', h: 'h', m: 'min', s: 's' }, tr: { w: 'hf', d: 'g', h: 'sa', m: 'dk', s: 'sn' } };
/** 5400 -> "1h 30min" (en) / "1sa 30dk" (tr); at most two parts. */
export function fmtDuration(sec, lang = 'en') {
  const n = NAMES[lang] || NAMES.en;
  let s = Math.max(0, Math.round(sec));
  if (!s) return `0${n.s}`;
  const parts = [];
  for (const [k, v] of [['w', 604800], ['d', 86400], ['h', 3600], ['m', 60], ['s', 1]]) {
    const c = Math.floor(s / v);
    if (c) { parts.push(`${c}${n[k]}`); s -= c * v; }
    if (parts.length === 2) break;
  }
  return parts.join(' ');
}

export function clipReason(s) {
  const t = String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  return t ? t.slice(0, MAX_REASON) : null;
}

/** Look of every action: colour, order of importance. */
export const ACTIONS = {
  warn: { color: '#F2C14E', emoji: '⚠️' },
  mute: { color: '#FF9F43', emoji: '🔇' },
  unmute: { color: '#C8F135', emoji: '🔊' },
  kick: { color: '#FF7A45', emoji: '👢' },
  ban: { color: '#FF5C5C', emoji: '🔨' },
  unban: { color: '#C8F135', emoji: '🕊️' },
  unwarn: { color: '#C8F135', emoji: '🧽' },
};

/**
 * May `actor` act on `target`? Positions are the highest role position. Owners cannot be touched, nobody acts on
 * themselves or on the bot, and both the moderator and the bot must be above the target.
 * @returns {{ok:true}|{ok:false, why:'self'|'bot_self'|'owner'|'hierarchy'|'bot_hierarchy'}}
 */
export function canAct({ ownerId, actor, target, bot }) {
  if (target.id === actor.id) return { ok: false, why: 'self' };
  if (target.id === bot.id) return { ok: false, why: 'bot_self' };
  if (target.id === ownerId) return { ok: false, why: 'owner' };
  if (actor.id !== ownerId && actor.pos <= target.pos) return { ok: false, why: 'hierarchy' };
  if (bot.pos <= target.pos) return { ok: false, why: 'bot_hierarchy' };
  return { ok: true };
}

/** After a warning: what happens at this number of active warnings? */
export function escalate(count, cfg) {
  const ban = Number(cfg.warn_ban_at) || 0;
  const mute = Number(cfg.warn_mute_at) || 0;
  if (ban > 0 && count === ban) return { action: 'ban' };
  if (mute > 0 && count > 0 && count % mute === 0) return { action: 'mute', seconds: Math.min(MAX_TIMEOUT_S, Math.max(60, (Number(cfg.warn_mute_min) || 60) * 60)) };
  return null;
}

export const DEFAULT_CFG = { log_channel: null, dm_users: true, warn_mute_at: 3, warn_mute_min: 60, warn_ban_at: 0 };

/* ------------------------------------------------------------------ stores */
export function memoryStore() {
  const cfgs = new Map(), cases = [], tasks = [];
  let taskId = 0;
  return {
    cases, tasks,
    async init() {},
    async cfg(gid) { return { ...DEFAULT_CFG, ...(cfgs.get(gid) || {}) }; },
    async setCfg(gid, patch) { cfgs.set(gid, { ...(cfgs.get(gid) || {}), ...patch }); return this.cfg(gid); },
    async addCase(gid, c) {
      const no = Math.max(0, ...cases.filter((x) => x.guild_id === gid).map((x) => x.case_no)) + 1;
      const row = { guild_id: gid, case_no: no, user_id: c.userId, mod_id: c.modId, action: c.action, reason: c.reason ?? null, duration_s: c.durationS ?? null, at: new Date(c.at ?? Date.now()), active: true };
      cases.push(row);
      return { ...row };
    },
    async getCase(gid, no) { const r = cases.find((x) => x.guild_id === gid && x.case_no === no); return r ? { ...r } : null; },
    async listCases(gid, { userId, limit = 10 } = {}) {
      return cases.filter((x) => x.guild_id === gid && (!userId || x.user_id === userId)).sort((a, b) => b.case_no - a.case_no).slice(0, limit).map((x) => ({ ...x }));
    },
    async countWarns(gid, userId) { return cases.filter((x) => x.guild_id === gid && x.user_id === userId && x.action === 'warn' && x.active).length; },
    async deactivate(gid, no) { const r = cases.find((x) => x.guild_id === gid && x.case_no === no && x.action === 'warn' && x.active); if (r) r.active = false; return !!r; },
    async clearWarns(gid, userId) { let n = 0; for (const x of cases) if (x.guild_id === gid && x.user_id === userId && x.action === 'warn' && x.active) { x.active = false; n++; } return n; },
    async addTask(gid, userId, due) { tasks.push({ id: ++taskId, guild_id: gid, user_id: userId, due: new Date(due) }); },
    async dueTasks(now) { return tasks.filter((t) => t.due.getTime() <= now).map((t) => ({ ...t })); },
    async doneTask(id) { const i = tasks.findIndex((t) => t.id === id); if (i >= 0) tasks.splice(i, 1); },
    async dropTasks(gid, userId) { for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].guild_id === gid && tasks[i].user_id === userId) tasks.splice(i, 1); },
  };
}

export function pgStore(E) {
  return {
    async init() {
      await E`CREATE TABLE IF NOT EXISTS mod_config (guild_id TEXT PRIMARY KEY, log_channel TEXT, dm_users BOOLEAN NOT NULL DEFAULT TRUE, warn_mute_at INT NOT NULL DEFAULT 3, warn_mute_min INT NOT NULL DEFAULT 60, warn_ban_at INT NOT NULL DEFAULT 0)`;
      await E`CREATE TABLE IF NOT EXISTS mod_cases (guild_id TEXT NOT NULL, case_no INT NOT NULL, user_id TEXT NOT NULL, mod_id TEXT NOT NULL, action TEXT NOT NULL, reason TEXT, duration_s INT, at TIMESTAMPTZ NOT NULL DEFAULT now(), active BOOLEAN NOT NULL DEFAULT TRUE, PRIMARY KEY (guild_id, case_no))`;
      await E`CREATE INDEX IF NOT EXISTS mod_cases_user ON mod_cases (guild_id, user_id)`;
      await E`CREATE TABLE IF NOT EXISTS mod_tasks (id BIGSERIAL PRIMARY KEY, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, due TIMESTAMPTZ NOT NULL)`;
    },
    async cfg(gid) {
      const [r] = await E`SELECT log_channel, dm_users, warn_mute_at, warn_mute_min, warn_ban_at FROM mod_config WHERE guild_id = ${gid}`;
      return { ...DEFAULT_CFG, ...(r || {}) };
    },
    async setCfg(gid, p) {
      const c = { ...(await this.cfg(gid)), ...p };
      await E`INSERT INTO mod_config (guild_id, log_channel, dm_users, warn_mute_at, warn_mute_min, warn_ban_at) VALUES (${gid}, ${c.log_channel}, ${c.dm_users}, ${c.warn_mute_at}, ${c.warn_mute_min}, ${c.warn_ban_at})
        ON CONFLICT (guild_id) DO UPDATE SET log_channel = EXCLUDED.log_channel, dm_users = EXCLUDED.dm_users, warn_mute_at = EXCLUDED.warn_mute_at, warn_mute_min = EXCLUDED.warn_mute_min, warn_ban_at = EXCLUDED.warn_ban_at`;
      return c;
    },
    async addCase(gid, c) {
      for (let attempt = 0; ; attempt++) {
        try {
          const [r] = await E`INSERT INTO mod_cases (guild_id, case_no, user_id, mod_id, action, reason, duration_s)
            SELECT ${gid}::text, COALESCE(MAX(case_no), 0) + 1, ${c.userId}::text, ${c.modId}::text, ${c.action}::text, ${c.reason ?? null}::text, ${c.durationS ?? null}::int FROM mod_cases WHERE guild_id = ${gid}
            RETURNING guild_id, case_no, user_id, mod_id, action, reason, duration_s, at, active`;
          return r;
        } catch (e) { if (attempt >= 3 || !/duplicate|unique/i.test(String(e?.message))) throw e; }
      }
    },
    async getCase(gid, no) { const [r] = await E`SELECT * FROM mod_cases WHERE guild_id = ${gid} AND case_no = ${no}`; return r || null; },
    async listCases(gid, { userId, limit = 10 } = {}) {
      return userId
        ? E`SELECT * FROM mod_cases WHERE guild_id = ${gid} AND user_id = ${userId} ORDER BY case_no DESC LIMIT ${limit}`
        : E`SELECT * FROM mod_cases WHERE guild_id = ${gid} ORDER BY case_no DESC LIMIT ${limit}`;
    },
    async countWarns(gid, userId) { const [r] = await E`SELECT COUNT(*)::int AS n FROM mod_cases WHERE guild_id = ${gid} AND user_id = ${userId} AND action = 'warn' AND active`; return r?.n || 0; },
    async deactivate(gid, no) { const r = await E`UPDATE mod_cases SET active = FALSE WHERE guild_id = ${gid} AND case_no = ${no} AND action = 'warn' AND active RETURNING case_no`; return r.length > 0; },
    async clearWarns(gid, userId) { const r = await E`UPDATE mod_cases SET active = FALSE WHERE guild_id = ${gid} AND user_id = ${userId} AND action = 'warn' AND active RETURNING case_no`; return r.length; },
    async addTask(gid, userId, due) { await E`INSERT INTO mod_tasks (guild_id, user_id, due) VALUES (${gid}, ${userId}, ${new Date(due)})`; },
    async dueTasks(now) { return E`SELECT id, guild_id, user_id, due FROM mod_tasks WHERE due <= ${new Date(now)} ORDER BY due LIMIT 50`; },
    async doneTask(id) { await E`DELETE FROM mod_tasks WHERE id = ${id}`; },
    async dropTasks(gid, userId) { await E`DELETE FROM mod_tasks WHERE guild_id = ${gid} AND user_id = ${userId}`; },
  };
}
