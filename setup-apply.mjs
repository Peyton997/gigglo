// AI Server Setup, the part that touches Discord: turns a validated plan into roles, categories, channels, permissions and posts,
// then lets the Gigglo features (tickets, Guard, mod log, private rooms, self roles) configure themselves on the new channels.
// It only ever ADDS: nothing existing is renamed, changed or deleted. Same-name roles/channels are reused, so running a plan twice
// does not duplicate anything. Every id it creates is returned, which is what makes "Undo" safe (it deletes exactly those, nothing else).
// Works with real discord.js objects and with the small fakes used in test/setup-apply.test.mjs.
import { ChannelType, EmbedBuilder, PermissionFlagsBits as P } from 'discord.js';
import { HARD, colorInt, effectiveAccess, finalName, isOpen, isPostable, kindOf, overwritesFor, rolePermBits } from './setup-core.mjs';

const CH_TYPE = { text: ChannelType.GuildText, announcement: ChannelType.GuildAnnouncement, forum: ChannelType.GuildForum, voice: ChannelType.GuildVoice, stage: ChannelType.GuildStageVoice };
const FALLBACK = { announcement: 'text', forum: 'text', stage: 'voice' };
const REASON = 'Gigglo AI Server Setup';
const FATAL = new Set([30005, 30013, 50001]); // max roles, max channels, missing access: stop that phase
const sleepDefault = (ms) => new Promise((r) => setTimeout(r, ms));
const code = (e) => e?.code ?? e?.rawError?.code;

/** What the bot lacks before we start (Administrator covers everything). */
export function checkBot(guild) {
  const perms = guild.members?.me?.permissions;
  if (!perms) return { ok: false, missing: ['ManageRoles', 'ManageChannels'], admin: false };
  if (perms.has(P.Administrator)) return { ok: true, missing: [], admin: true };
  const missing = ['ManageRoles', 'ManageChannels'].filter((n) => !perms.has(P[n]));
  return { ok: !missing.length, missing, admin: false };
}

/** Would the plan fit in the server? */
export function capacity(guild, plan) {
  const newCh = plan.categories.reduce((n, c) => n + c.channels.length + (c.loose ? 0 : 1), 0);
  const roles = (guild.roles?.cache?.size ?? 0) + plan.roles.length;
  const channels = (guild.channels?.cache?.size ?? 0) + newCh;
  return { roles, channels, ok: roles <= HARD.roles && channels <= HARD.channels, roleLimit: HARD.roles, channelLimit: HARD.channels };
}

const sameName = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const isCategory = (c) => c.type === ChannelType.GuildCategory;

/**
 * @param {object} o
 * @param {import('discord.js').Guild} o.guild
 * @param {object} o.plan  a validated plan
 * @param {{style?:string, features?:boolean, posts?:boolean}} [o.options]
 * @param {Record<string,{apply:Function}>} [o.hooks]  feature name -> { apply({guild, params, ref, lang}) }
 * @param {(p:{phase:string,done:number,total:number,label?:string})=>void} [o.onProgress]
 */
export async function applyPlan({ guild, plan, options = {}, hooks = {}, lang = 'en', onProgress = () => {}, sleep = sleepDefault, pause = 150, reason = REASON }) {
  const style = options.style || plan.style || 'emoji';
  const me = guild.members.me;
  const admin = !!me?.permissions?.has(P.Administrator);
  const botBits = me?.permissions?.bitfield ?? 0n;
  const stats = { roles: plan.roles.length, cats: plan.categories.filter((c) => !c.loose).length, chans: plan.categories.reduce((n, c) => n + c.channels.length, 0) };
  const feats = options.features === false ? [] : Object.keys(plan.features || {});
  const posts = options.posts === false ? 0 : plan.categories.reduce((n, c) => n + c.channels.filter((h) => h.post).length, 0);
  const total = stats.roles + stats.cats + stats.chans + posts + feats.length;
  let done = 0;
  const tick = (phase, label) => { done++; try { onProgress({ phase, done, total, label }); } catch { /* progress is cosmetic */ } };

  const result = { roles: [], channels: [], created: { roles: [], channels: [] }, reused: 0, failed: [], fallbacks: 0, reducedPerms: 0, posts: 0, features: [], aborted: null, reordered: null };
  const roleId = new Map(), chanById = new Map(), chanKey = new Map();
  const fail = (kind, name, e) => result.failed.push({ kind, name, code: code(e) ?? null, message: String(e?.message || e).slice(0, 160) });
  const ctx = { everyoneId: guild.id, botId: me?.id ?? guild.client?.user?.id, roleId: (k) => roleId.get(k) };

  /* ---- roles */
  let streak = 0;
  for (const r of plan.roles) {
    if (result.aborted) { tick('roles', r.name); continue; }
    const existing = guild.roles.cache.find((x) => !x.managed && x.id !== guild.id && sameName(x.name, r.name));
    if (existing) { roleId.set(r.key, existing.id); result.roles.push({ key: r.key, id: existing.id, name: existing.name, reused: true }); result.reused++; tick('roles', r.name); continue; }
    try {
      let bits = rolePermBits(r);
      if (!admin) { const masked = bits & botBits; if (masked !== bits) result.reducedPerms++; bits = masked; }
      const made = await guild.roles.create({ name: r.name, color: colorInt(r.color) || undefined, hoist: r.hoist, mentionable: r.mentionable, permissions: bits, reason });
      roleId.set(r.key, made.id); result.created.roles.push(made.id); result.roles.push({ key: r.key, id: made.id, name: made.name, reused: false });
      streak = 0;
    } catch (e) {
      fail('role', r.name, e);
      if (FATAL.has(code(e)) || ++streak >= 3) result.aborted = code(e) === 30005 ? 'max_roles' : 'roles';
    }
    tick('roles', r.name);
    await sleep(pause);
  }
  // put the new roles under the bot's top role in the plan's order (best effort, never blocks the build)
  if (result.created.roles.length > 1 && me?.roles?.highest && guild.roles.setPositions) {
    try {
      const top = me.roles.highest.position;
      const order = plan.roles.map((r) => roleId.get(r.key)).filter((id) => result.created.roles.includes(id));
      if (top - order.length >= 1) { await guild.roles.setPositions(order.map((id, i) => ({ role: id, position: top - 1 - i }))); result.reordered = true; } else result.reordered = false;
    } catch { result.reordered = false; }
  }

  /* ---- categories and channels */
  const community = !!guild.features?.includes?.('COMMUNITY');
  streak = 0;
  let stopChannels = false;
  for (const cat of plan.categories) {
    const catEff = effectiveAccess(cat, null);
    let parentId = null, parentFresh = false;
    if (!cat.loose) {
      const cname = finalName(style, 'category', cat);
      const existing = guild.channels.cache.find((c) => isCategory(c) && sameName(c.name, cname));
      if (existing) { parentId = existing.id; result.reused++; tick('channels', cname); }
      else if (stopChannels) tick('channels', cname);
      else {
        try {
          const made = await guild.channels.create({ name: cname, type: ChannelType.GuildCategory, permissionOverwrites: overwritesFor(catEff, 'category', { ...ctx, parentOpen: true }), reason });
          parentId = made.id; parentFresh = true; result.created.channels.push(made.id); result.channels.push({ key: `cat:${cat.key}`, id: made.id, name: made.name, type: 'category', reused: false });
          streak = 0;
        } catch (e) { fail('category', cname, e); if (FATAL.has(code(e)) || ++streak >= 3) stopChannels = true; }
        tick('channels', cname);
        await sleep(pause);
      }
      if (!parentId) { for (const h of cat.channels) tick('channels', h.name); continue; } // no category, so skip its channels rather than scatter them
    }
    for (const ch of cat.channels) {
      const name = finalName(style, kindOf(ch.type), ch);
      let type = ch.type;
      if (!community && FALLBACK[type]) { type = FALLBACK[type]; result.fallbacks++; }
      const group = (t) => (t === 'voice' || t === 'stage' ? 'voice' : 'text');
      const existing = guild.channels.cache.find((c) => !isCategory(c) && (c.parentId ?? null) === parentId && sameName(c.name, name) && (c.isVoiceBased?.() ? 'voice' : 'text') === group(type));
      if (existing) { chanById.set(existing.id, existing); chanKey.set(ch.key, existing); result.channels.push({ key: ch.key, id: existing.id, name: existing.name, type, reused: true }); result.reused++; tick('channels', name); continue; }
      if (stopChannels) { tick('channels', name); continue; }
      const eff = effectiveAccess(cat, ch);
      const parentOpen = parentFresh ? isOpen(catEff) : true;
      const make = (t) => guild.channels.create({
        name, type: CH_TYPE[t], ...(parentId ? { parent: parentId } : {}),
        ...(ch.topic && t !== 'voice' ? { topic: ch.topic } : {}), ...(ch.slowmode && (t === 'text' || t === 'forum') ? { rateLimitPerUser: ch.slowmode } : {}),
        ...(ch.limit && (t === 'voice' || t === 'stage') ? { userLimit: ch.limit } : {}),
        permissionOverwrites: overwritesFor(eff, kindOf(t), { ...ctx, parentOpen }), reason,
      });
      try {
        let made;
        try { made = await make(type); } catch (e) {
          // a server without Community cannot have announcement / forum / stage channels: retry as the plain kind
          if (FALLBACK[type] && [50024, 50035].includes(code(e))) { type = FALLBACK[type]; result.fallbacks++; made = await make(type); } else throw e;
        }
        chanById.set(made.id, made); chanKey.set(ch.key, made); result.created.channels.push(made.id); result.channels.push({ key: ch.key, id: made.id, name: made.name, type, reused: false, fresh: true });
        streak = 0;
      } catch (e) { fail('channel', name, e); if (FATAL.has(code(e)) || ++streak >= 3) stopChannels = true; }
      tick('channels', name);
      await sleep(pause);
    }
  }
  if (stopChannels && !result.aborted) result.aborted = 'channels';

  /* ---- posts (only into channels we just made, never into existing ones) */
  if (posts) {
    for (const cat of plan.categories) for (const ch of cat.channels) {
      if (!ch.post || !isPostable(ch.type)) continue;
      const rec = result.channels.find((x) => x.key === ch.key);
      const channel = chanKey.get(ch.key);
      if (rec?.fresh && channel?.send) {
        try {
          const e = new EmbedBuilder().setColor(0x2B2D31).setDescription(ch.post.text);
          if (ch.post.title) e.setTitle(ch.post.title);
          await channel.send({ embeds: [e], allowedMentions: { parse: [] } });
          result.posts++;
        } catch (e) { fail('post', ch.name, e); }
        await sleep(pause);
      }
      tick('posts', ch.name);
    }
  }

  /* ---- Gigglo features */
  const ref = {
    channel: (key) => chanKey.get(key) || null,
    fresh: (key) => !!result.channels.find((x) => x.key === key)?.fresh,
    role: (key) => (roleId.has(key) ? guild.roles.cache.get(roleId.get(key)) || null : null),
    roleIds: (keys) => (keys || []).map((k) => roleId.get(k)).filter(Boolean),
    joinable: () => plan.roles.filter((r) => r.joinable).map((r) => roleId.get(r.key)).filter(Boolean),
  };
  for (const name of feats) {
    const hook = hooks[name];
    if (!hook) result.features.push({ name, ok: false, skipped: true });
    else {
      try {
        const out = await hook.apply({ guild, params: plan.features[name], ref, lang, plan }) || {};
        for (const id of out.createdChannels || []) result.created.channels.push(id);
        result.features.push({ name, ok: out.ok !== false, detail: out.detail || '' });
      } catch (e) { result.features.push({ name, ok: false, error: String(e?.message || e).slice(0, 160) }); }
    }
    tick('features', name);
  }
  return result;
}

/** Deletes exactly what a setup created (ids from its record), channels first (children before categories), then roles. */
export async function undoSetup(guild, record, { sleep = sleepDefault, pause = 150, reason = 'Gigglo AI Server Setup: undo', onProgress = () => {} } = {}) {
  const out = { deleted: 0, gone: 0, failed: 0 };
  const ids = [...(record.channels || [])].reverse();
  const roles = [...(record.roles || [])].reverse();
  const total = ids.length + roles.length;
  let done = 0;
  const step = async (fetch, kind) => {
    const obj = await fetch().catch(() => null);
    if (!obj) out.gone++;
    else { try { await obj.delete(reason); out.deleted++; } catch { out.failed++; } await sleep(pause); }
    done++; try { onProgress({ phase: kind, done, total }); } catch { /* cosmetic */ }
  };
  // a category can only be deleted safely after its channels, and creation order puts it first, so reversing is enough
  for (const id of ids) await step(() => guild.channels.fetch(id), 'channels');
  for (const id of roles) await step(() => guild.roles.fetch(id), 'roles');
  return out;
}
