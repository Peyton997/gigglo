'use strict';
const { PermissionFlagsBits: P, MessageFlags } = require('discord.js');
const { tx } = require('./i18n');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ süre */
// s = seconds, m/min = minutes, h = hours, d = days, w = weeks   (e.g. 30m, 2h, 1d 2h). Turkish units still work: sn, dk, sa, g, hf.
const UNIT_MS = { s: 1e3, sn: 1e3, m: 6e4, min: 6e4, dk: 6e4, h: 36e5, sa: 36e5, d: 864e5, g: 864e5, w: 6048e5, hf: 6048e5 };

function parseDuration(input) {
  if (input === null || input === undefined) return null;
  const str = String(input).trim().toLowerCase().replace(',', '.');
  if (!str) return null;
  const re = /(\d+(?:\.\d+)?)\s*(sn|dk|sa|hf|min|s|h|m|g|d|w)(?![a-zçğıöşü])/g;
  let total = 0;
  let consumed = '';
  let m;
  while ((m = re.exec(str))) {
    total += parseFloat(m[1]) * UNIT_MS[m[2]];
    consumed += m[0];
  }
  if (!consumed || consumed.replace(/\s+/g, '') !== str.replace(/\s+/g, '')) return null;
  return Math.round(total);
}

function fmtDuration(ms) {
  if (!(ms > 0)) return tx('0 s');
  let s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400); s %= 86400;
  const h = Math.floor(s / 3600); s %= 3600;
  const m = Math.floor(s / 60); s %= 60;
  const parts = [];
  if (d) parts.push(tx('{d} d', { d }));
  if (h) parts.push(tx('{h} h', { h }));
  if (m) parts.push(tx('{m} min', { m }));
  if (s && !d && !h) parts.push(tx('{s} s', { s }));
  return parts.join(' ') || tx('0 s');
}

function minutesOfDay(tz, date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(date);
    const h = Number(parts.find((p) => p.type === 'hour').value) % 24;
    const m = Number(parts.find((p) => p.type === 'minute').value);
    return h * 60 + m;
  } catch {
    return date.getUTCHours() * 60 + date.getUTCMinutes();
  }
}

function hhmm(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

// Gece modu penceresinde miyiz?
function inNightWindow(night, date = new Date()) {
  if (!night || !night.enabled) return false;
  const a = hhmm(night.start);
  const b = hhmm(night.end);
  if (a === null || b === null) return false;
  const now = minutesOfDay(night.tz || 'UTC', date);
  return a <= b ? now >= a && now < b : now >= a || now < b;
}

function weekKey(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ metin */
const truncate = (s, n) => {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, Math.max(0, n - 1)) + '…' : s;
};
const defang = (u) => String(u).replace(/^http/i, 'hxxp').replace(/\./g, '[.]');
const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};
const unixRel = (t) => `<t:${Math.floor(t / 1000)}:R>`;
const unixFull = (t) => `<t:${Math.floor(t / 1000)}:f>`;
const code = (s) => '`' + String(s ?? '').replace(/`/g, "'") + '`';

/* ------------------------------------------------------------------ kuyruk */
class RateQueue {
  constructor(gap = 1000, jitter = 0) {
    this.gap = gap;
    this.jitter = jitter;
    this.q = [];
    this.busy = false;
  }
  add(fn) {
    return new Promise((resolve, reject) => {
      this.q.push({ fn, resolve, reject });
      this._pump();
    });
  }
  async _pump() {
    if (this.busy) return;
    this.busy = true;
    while (this.q.length) {
      const { fn, resolve, reject } = this.q.shift();
      try { resolve(await fn()); } catch (e) { reject(e); }
      await sleep(this.gap + Math.random() * this.jitter);
    }
    this.busy = false;
  }
  get size() { return this.q.length; }
}

/* ------------------------------------------------------------------ yetkiler */
const CRIT_DEFS = [
  ['Administrator', 'Administrator'],
  ['ManageGuild', 'Manage Server'],
  ['ManageRoles', 'Manage Roles'],
  ['ManageChannels', 'Manage Channels'],
  ['ManageWebhooks', 'Manage Webhooks'],
  ['BanMembers', 'Ban Members'],
  ['KickMembers', 'Kick Members'],
  ['ManageGuildExpressions', 'Manage Expressions'],
].filter(([k]) => P[k] !== undefined).map(([k, en]) => ({ key: k, bit: P[k], en }));

const CRIT_MASK = CRIT_DEFS.reduce((a, d) => a | d.bit, 0n);

const toBig = (v) => {
  if (typeof v === 'bigint') return v;
  if (v && v.bitfield !== undefined) return BigInt(v.bitfield);
  try { return BigInt(v ?? 0); } catch { return 0n; }
};

function criticalList(perms) {
  const b = toBig(perms);
  if ((b & P.Administrator) === P.Administrator) return [tx('Administrator')];
  return CRIT_DEFS.filter((d) => (b & d.bit) === d.bit).map((d) => tx(d.en));
}
const hasCritical = (perms) => criticalList(perms).length > 0;

/* ------------------------------------------------------------------ etkileşim */
async function respond(i, payload) {
  const p = typeof payload === 'string' ? { content: payload } : { ...payload };
  if (!p.allowedMentions) p.allowedMentions = { parse: [] };
  if (i.deferred || i.replied) {
    delete p.flags;
    return i.editReply(p);
  }
  return i.reply({ ...p, flags: MessageFlags.Ephemeral });
}

/* ------------------------------------------------------------------ ağ */
// Boyut sınırlı, SSRF korumalı indirme (ayrıntı: src/net.js). İmza geriye dönük uyumludur.
const downloadLimited = (url, maxBytes, opts = {}) => require('./net').download(url, maxBytes, opts);
// Dosyanın yalnızca ilk n baytı (tür imzası için).
const peekBytes = (url, n, opts = {}) => require('./net').peek(url, n, opts);


/* ------------------------------------------------------------------ rol sırası */
// Discord'da bir üye, yalnızca EN YÜKSEK rolü kendi en yüksek rolünden kesinlikle aşağıda olan üyeyi atabilir/yönetebilir.
// İki bot aynı rolü (ör. ikisine de verilmiş "Administrators") paylaşıyorsa sıralama EŞİTTİR ve Yönetici yetkisi de bunu aşamaz.
// Döner: { ok: true|false|null (bilinmiyor), why: 'tie'|'above'|'owner'|null, role: karşı tarafın en yüksek rolü }
function rankOver(guild, member) {
  const me = guild && guild.members && guild.members.me;
  const mine = me && me.roles && me.roles.highest;
  const theirs = member && member.roles && member.roles.highest;
  if (!mine || !theirs || typeof mine.position !== 'number' || typeof theirs.position !== 'number') return { ok: null, why: null, role: theirs || null };
  if (guild.ownerId && member.id === guild.ownerId) return { ok: false, why: 'owner', role: theirs };
  if (theirs.id === mine.id || theirs.position === mine.position) return { ok: false, why: 'tie', role: theirs };
  if (theirs.position > mine.position) return { ok: false, why: 'above', role: theirs };
  return { ok: true, why: null, role: theirs };
}

// A short, actionable explanation of why `member` could not be removed/stripped (empty text when the hierarchy is fine or unknown).
function rankProblem(guild, member) {
  const r = rankOver(guild, member);
  if (r.ok !== false) return '';
  const name = r.role ? r.role.name : '?';
  if (r.why === 'owner') return tx('this is the server owner');
  if (r.why === 'tie') return tx('its top role "{name}" is the same as mine; drag my role above it', { name });
  return tx('its top role "{name}" is above mine; drag my role above it', { name });
}

// Other bots that hold dangerous permissions and that the bot cannot act on (same top role, or a higher one).
function outrankingBots(guild, selfId) {
  const out = [];
  for (const m of guild.members.cache.values()) {
    if (!m.user || !m.user.bot || m.id === selfId) continue;
    if (!hasCritical(m.permissions)) continue;
    const r = rankOver(guild, m);
    if (r.ok === false) out.push({ member: m, why: r.why, role: r.role });
  }
  return out;
}

/** `<@id>` -> **Name**, `<#id>` -> #name, `<@&id>` -> @role from the guild's caches (for direct messages, where raw mentions often show as numbers). Unknown ones stay as they are. */
function resolveMentions(text, guild) {
  let s = String(text ?? '');
  if (!guild) return s;
  s = s.replace(/<@!?(\d{15,25})>/g, (m, id) => {
    const mem = guild.members && guild.members.cache && guild.members.cache.get(id);
    const name = mem && (mem.displayName || (mem.user && (mem.user.globalName || mem.user.username)));
    return name ? `**${name}**` : m;
  });
  s = s.replace(/<#(\d{15,25})>/g, (m, id) => { const c = guild.channels && guild.channels.cache && guild.channels.cache.get(id); return c && c.name ? `#${c.name}` : m; });
  s = s.replace(/<@&(\d{15,25})>/g, (m, id) => { const r = guild.roles && guild.roles.cache && guild.roles.cache.get(id); return r && r.name ? `@${r.name}` : m; });
  return s;
}

module.exports = {
  rankOver, rankProblem, outrankingBots,
  sleep, parseDuration, fmtDuration, minutesOfDay, hhmm, inNightWindow, weekKey,
  truncate, resolveMentions, defang, chunk, unixRel, unixFull, code,
  RateQueue, CRIT_DEFS, CRIT_MASK, toBig, criticalList, hasCritical,
  respond, downloadLimited, peekBytes,
};
