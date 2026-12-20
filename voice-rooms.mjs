// Voice Arena phase 4a: private voice rooms (join to create).
// Join the "creator" channel and the bot makes you a room, moves you in and posts a control panel in the room's own chat.
// Rooms level up while people hang out in them and unlock decorations. Empty rooms delete themselves. State lives in Postgres.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, MessageFlags, ModalBuilder, PermissionFlagsBits as P,
  StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder,
} from 'discord.js';

/** Person-minutes needed for each room level (index + 1 = level). */
export const ROOM_LEVELS = [0, 60, 300, 1000];
export const roomLevel = (xp) => ROOM_LEVELS.reduce((lv, need, k) => (xp >= need ? k + 1 : lv), 1);
export const DECOR = {
  1: ['🎧', '🎮'], 2: ['🔥', '🌙', '☕'], 3: ['👑', '💎', '⚡'], 4: ['🚀', '🌈', '🏆'],
};
export const PREMIUM_DECOR = { level: 2, icons: ['🌟', '🔮', '🦄', '🪐'] };
export const decorFor = (level, premium) => [...Object.entries(DECOR).filter(([lv]) => Number(lv) <= level).flatMap(([, e]) => e), ...(premium && level >= PREMIUM_DECOR.level ? PREMIUM_DECOR.icons : [])];
export const roomName = (base, decor) => `${decor ? `${decor} ` : ''}${base}`.slice(0, 100);
const bar = (frac, n = 10) => { const f = Math.round(Math.min(1, Math.max(0, frac)) * n); return '▰'.repeat(f) + '▱'.repeat(n - f); };

const TEXT = {
  en: {
    p_title: 'Private room', p_owner: 'Owner', p_status: 'Status', p_open: '🔓 Open', p_locked: '🔒 Locked', p_visible: '👁️ Visible', p_hidden: '🙈 Hidden', p_limit: 'Limit', p_unlimited: 'no limit',
    p_level: 'Room level', p_next: 'Next unlock at {n} min together', p_max: 'Max level reached', p_help: 'Only the owner can use the buttons below.',
    b_lock: 'Lock', b_unlock: 'Unlock', b_hide: 'Hide', b_show: 'Show', b_name: 'Rename', b_limit: 'Limit',
    ph_kick: 'Kick someone out', ph_owner: 'Give the room to someone', ph_decor: 'Decoration ({n} unlocked)',
    decor_none: 'No decoration', decor_prem: 'Premium decoration',
    m_name: 'Rename room', m_name_a: 'New name', m_limit: 'User limit', m_limit_a: 'Max people (0 = no limit, up to 99)',
    levelup: '🎉 **{room}** reached level **{level}**! {unlock}', unlock_dec: 'New decorations unlocked.', unlock_bit: 'Audio quality upgraded.',
    new_owner: '👑 {user} is now the room owner.', not_owner: '❌ Only the room owner can do this.', not_room: '❌ This is not a private room.',
    kicked: '✅ {user} was removed and cannot rejoin.', not_here: '❌ That person is not in this room.', cannot: '❌ You cannot do that to this person.',
    transferred: '✅ {user} is the new owner.', bad: '❌ Please enter a valid value.', decor_locked: '🔒 That decoration is not unlocked yet.',
    name_note: 'Discord limits renames, the new name can take a few minutes.',
    // settings
    s_title: 'Private rooms', s_desc: 'Join-to-create voice rooms with a control panel', on: 'ON', off: 'OFF', none: 'not set',
    s_status: '**Private rooms:** {on}\n**Creator channel:** {creator}\n**Category:** {category}\n**Name:** `{name}`\n**Default limit:** {limit}\n\nPeople who join the creator channel get their own room. {warn}',
    s_how: 'Create a normal voice channel (for example “➕ Create room”), pick it below, and you are done.',
    s_warn: '⚠️ I need **Manage Channels** and **Move Members** to make rooms.',
    b_toggle: 'Rooms', b_cfg: 'Name & limit', ph_creator: 'The “join to create” voice channel', ph_category: 'Category for new rooms (optional)', m_cfg: 'Room defaults', m_cfg_a: 'Name ({user} = owner name)', m_cfg_b: 'Default limit (0-99)',
  },
  tr: {
    p_title: 'Özel oda', p_owner: 'Sahip', p_status: 'Durum', p_open: '🔓 Açık', p_locked: '🔒 Kilitli', p_visible: '👁️ Görünür', p_hidden: '🙈 Gizli', p_limit: 'Limit', p_unlimited: 'sınırsız',
    p_level: 'Oda seviyesi', p_next: 'Sonraki seviye için birlikte {n} dk', p_max: 'En yüksek seviye', p_help: 'Aşağıdaki düğmeleri sadece oda sahibi kullanabilir.',
    b_lock: 'Kilitle', b_unlock: 'Kilidi aç', b_hide: 'Gizle', b_show: 'Göster', b_name: 'İsim', b_limit: 'Limit',
    ph_kick: 'Birini odadan at', ph_owner: 'Odayı birine devret', ph_decor: 'Süs ({n} açık)',
    decor_none: 'Süs yok', decor_prem: 'Premium süs',
    m_name: 'Oda ismi', m_name_a: 'Yeni isim', m_limit: 'Kişi limiti', m_limit_a: 'En fazla kişi (0 = sınırsız, en çok 99)',
    levelup: '🎉 **{room}** odası **{level}**. seviyeye çıktı! {unlock}', unlock_dec: 'Yeni süsler açıldı.', unlock_bit: 'Ses kalitesi yükseltildi.',
    new_owner: '👑 {user} artık odanın sahibi.', not_owner: '❌ Bunu sadece oda sahibi yapabilir.', not_room: '❌ Burası özel bir oda değil.',
    kicked: '✅ {user} odadan atıldı ve tekrar giremez.', not_here: '❌ Bu kişi bu odada değil.', cannot: '❌ Bunu bu kişiye yapamazsın.',
    transferred: '✅ Yeni sahip: {user}.', bad: '❌ Lütfen geçerli bir değer gir.', decor_locked: '🔒 Bu süs henüz açılmadı.',
    name_note: 'Discord isim değişikliğini sınırlar, yeni isim birkaç dakika sürebilir.',
    s_title: 'Özel odalar', s_desc: 'Girince oda açan ses kanalları ve kontrol paneli', on: 'AÇIK', off: 'KAPALI', none: 'ayarlı değil',
    s_status: '**Özel odalar:** {on}\n**Oluşturma kanalı:** {creator}\n**Kategori:** {category}\n**İsim:** `{name}`\n**Varsayılan limit:** {limit}\n\nOluşturma kanalına giren herkes kendi odasını alır. {warn}',
    s_how: 'Normal bir ses kanalı aç (örneğin “➕ Oda oluştur”), aşağıdan onu seç, bu kadar.',
    s_warn: '⚠️ Oda açmak için **Kanalları Yönet** ve **Üyeleri Taşı** yetkilerine ihtiyacım var.',
    b_toggle: 'Odalar', b_cfg: 'İsim ve limit', ph_creator: '“Girince oda aç” ses kanalı', ph_category: 'Yeni odalar için kategori (isteğe bağlı)', m_cfg: 'Oda varsayılanları', m_cfg_a: 'İsim ({user} = sahibin adı)', m_cfg_b: 'Varsayılan limit (0-99)',
  },
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));
export const rt = (lang, key, vars) => fill((TEXT[lang] || TEXT.en)[key] ?? TEXT.en[key] ?? key, vars);
export { TEXT as ROOM_TEXT };

/* ------------------------------------------------------------------ storage */
export function memoryStore() {
  const rooms = new Map();
  const clone = (r) => (r ? { ...r } : null);
  return {
    async init() {},
    async add(r) { rooms.set(r.channel_id, { xp: 0, level: 1, locked: false, hidden: false, decor: null, panel_id: null, ...r }); },
    async get(id) { return clone(rooms.get(id)); },
    async update(id, patch) { const r = rooms.get(id); if (r) Object.assign(r, patch); },
    async addXp(id, amount) { const r = rooms.get(id); if (!r) return null; r.xp += amount; return clone(r); },
    async del(id) { rooms.delete(id); },
    async ofGuild(gid) { return [...rooms.values()].filter((r) => r.guild_id === gid).map(clone); },
    async ownedBy(gid, uid) { return clone([...rooms.values()].find((r) => r.guild_id === gid && r.owner_id === uid)); },
  };
}
export function pgStore(sql) {
  const num = (r) => r && { ...r, xp: Number(r.xp), level: Number(r.level), created_at: Number(r.created_at) };
  return {
    async init() {
      await sql.unsafe(`CREATE TABLE IF NOT EXISTS voice_rooms (channel_id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, owner_id TEXT NOT NULL, created_at BIGINT NOT NULL, xp DOUBLE PRECISION NOT NULL DEFAULT 0,
        level INT NOT NULL DEFAULT 1, locked BOOLEAN NOT NULL DEFAULT false, hidden BOOLEAN NOT NULL DEFAULT false, decor TEXT, base_name TEXT, panel_id TEXT)`);
      await sql.unsafe('CREATE INDEX IF NOT EXISTS voice_rooms_guild ON voice_rooms (guild_id)');
    },
    async add(r) { await sql`INSERT INTO voice_rooms (channel_id, guild_id, owner_id, created_at, base_name, panel_id) VALUES (${r.channel_id}, ${r.guild_id}, ${r.owner_id}, ${r.created_at}, ${r.base_name || null}, ${r.panel_id || null})`; },
    async get(id) { return num((await sql`SELECT * FROM voice_rooms WHERE channel_id = ${id}`)[0]) || null; },
    async update(id, p) {
      await sql`UPDATE voice_rooms SET owner_id = COALESCE(${p.owner_id ?? null}, owner_id), locked = COALESCE(${p.locked ?? null}::boolean, locked), hidden = COALESCE(${p.hidden ?? null}::boolean, hidden),
        decor = CASE WHEN ${'decor' in p}::boolean THEN ${p.decor ?? null} ELSE decor END, base_name = COALESCE(${p.base_name ?? null}, base_name), level = COALESCE(${p.level ?? null}::int, level),
        panel_id = COALESCE(${p.panel_id ?? null}, panel_id) WHERE channel_id = ${id}`;
    },
    async addXp(id, amount) { return num((await sql`UPDATE voice_rooms SET xp = xp + ${amount} WHERE channel_id = ${id} RETURNING *`)[0]) || null; },
    async del(id) { await sql`DELETE FROM voice_rooms WHERE channel_id = ${id}`; },
    async ofGuild(gid) { return (await sql`SELECT * FROM voice_rooms WHERE guild_id = ${gid}`).map(num); },
    async ownedBy(gid, uid) { return num((await sql`SELECT * FROM voice_rooms WHERE guild_id = ${gid} AND owner_id = ${uid} LIMIT 1`)[0]) || null; },
  };
}

/* ------------------------------------------------------------------ install */
export async function installRooms(api, { fmtDur }) {
  void fmtDur;
  const { G, premium } = api;
  const { client } = G;
  const store = api.pg ? pgStore(G.sql) : memoryStore();
  await store.init();
  api.roomStore = store;
  const owners = () => (Bun.env.OWNER_IDS || process.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const isStaff = (i) => owners().includes(i.user.id) || !!i.memberPermissions?.has(P.Administrator) || !!i.memberPermissions?.has(P.ManageChannels);
  const cache = new Map(); // gid -> Set(channelId)
  // AI Server Setup: switch private rooms on with a "create room" voice channel it just built.
  (globalThis.__setupHooks ||= {}).voiceRooms = {
    async apply({ guild, params, ref }) {
      const ch = ref.channel(params.creator);
      if (!ch) return { ok: false, detail: 'no channel' };
      await api.update(guild.id, (c) => { c.rooms.enabled = true; c.rooms.creatorChannelId = ch.id; c.rooms.categoryId = null; });
      return { ok: true, detail: `<#${ch.id}>` };
    },
  };
  const idsOf = async (gid) => { if (!cache.has(gid)) cache.set(gid, new Set((await store.ofGuild(gid)).map((r) => r.channel_id))); return cache.get(gid); };
  const cooldown = new Map();
  const humansIn = (ch) => [...(ch?.members?.values?.() || [])].filter((m) => !m.user?.bot);
  const levelNeed = (level) => ROOM_LEVELS[level] ?? null;

  /* ------------------------------ panel message ------------------------------ */
  async function panelPayload(guild, room, ch, lang) {
    const gid = guild.id;
    const prem = await premium.has(gid, 'voice_room_decor');
    const level = roomLevel(room.xp);
    const next = levelNeed(level);
    const prevNeed = ROOM_LEVELS[level - 1];
    const e = (await G.embed(gid)).setTitle(`${room.decor || '🎧'} ${rt(lang, 'p_title')} • ${room.base_name || ch?.name || ''}`.slice(0, 250))
      .setDescription([
        `👑 **${rt(lang, 'p_owner')}:** <@${room.owner_id}>`,
        `${room.locked ? rt(lang, 'p_locked') : rt(lang, 'p_open')}  •  ${room.hidden ? rt(lang, 'p_hidden') : rt(lang, 'p_visible')}  •  👥 ${ch?.userLimit ? ch.userLimit : rt(lang, 'p_unlimited')}`,
        '',
        `🎚️ **${rt(lang, 'p_level')} ${level}**  ${bar(next ? (room.xp - prevNeed) / (next - prevNeed) : 1, 12)}`,
        next ? rt(lang, 'p_next', { n: Math.max(1, Math.ceil(next - room.xp)) }) : rt(lang, 'p_max'),
      ].join('\n')).setFooter({ text: rt(lang, 'p_help') });
    const r1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('vr:lock').setStyle(room.locked ? ButtonStyle.Danger : ButtonStyle.Secondary).setEmoji(room.locked ? '🔓' : '🔒').setLabel(rt(lang, room.locked ? 'b_unlock' : 'b_lock')),
      new ButtonBuilder().setCustomId('vr:hide').setStyle(ButtonStyle.Secondary).setEmoji(room.hidden ? '👁️' : '🙈').setLabel(rt(lang, room.hidden ? 'b_show' : 'b_hide')),
      new ButtonBuilder().setCustomId('vr:name').setStyle(ButtonStyle.Primary).setEmoji('✏️').setLabel(rt(lang, 'b_name')),
      new ButtonBuilder().setCustomId('vr:limit').setStyle(ButtonStyle.Primary).setEmoji('👥').setLabel(rt(lang, 'b_limit')));
    const r2 = new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId('vr:kick').setPlaceholder(rt(lang, 'ph_kick')).setMinValues(1).setMaxValues(1));
    const r3 = new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId('vr:owner').setPlaceholder(rt(lang, 'ph_owner')).setMinValues(1).setMaxValues(1));
    const icons = decorFor(level, prem);
    const opts = [{ label: rt(lang, 'decor_none'), value: 'none', emoji: '➖' }, ...icons.map((ic) => ({ label: PREMIUM_DECOR.icons.includes(ic) ? rt(lang, 'decor_prem') : ic, value: ic, emoji: ic, default: room.decor === ic }))].slice(0, 25);
    const r4 = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('vr:decor').setPlaceholder(rt(lang, 'ph_decor', { n: icons.length })).addOptions(opts));
    return { embeds: [e], components: [r1, r2, r3, r4], allowedMentions: { parse: [] } };
  }
  api.roomPanel = panelPayload;

  async function refreshPanel(guild, room, ch) {
    const lang = await api.getLang(guild.id);
    if (!room.panel_id || !ch?.messages?.fetch) return;
    try { const m = await ch.messages.fetch(room.panel_id); if (m) await m.edit(await panelPayload(guild, room, ch, lang)); } catch { /* message deleted */ }
  }

  const applyName = (ch, room) => { try { const p = ch.setName?.(roomName(room.base_name || ch.name, room.decor)); p?.catch?.(() => {}); } catch { /* ignore */ } };

  /* ------------------------------ create / leave ------------------------------ */
  async function createRoom(guild, member, cfg) {
    const me = guild.members?.me;
    if (me && !me.permissions?.has?.([P.ManageChannels, P.MoveMembers])) return null;
    const ids = await idsOf(guild.id);
    if (ids.size >= cfg.rooms.maxRooms) return null;
    const existing = await store.ownedBy(guild.id, member.id);
    if (existing && guild.channels.cache.get(existing.channel_id)) { await member.voice.setChannel(existing.channel_id).catch(() => {}); return existing; }
    const creator = guild.channels.cache.get(cfg.rooms.creatorChannelId);
    const base = String(cfg.rooms.name || "{user}'s room").replaceAll('{user}', member.displayName || member.user?.username || 'Room').slice(0, 90);
    const ch = await guild.channels.create({
      name: base, type: ChannelType.GuildVoice, parent: cfg.rooms.categoryId || creator?.parentId || undefined, userLimit: cfg.rooms.limit || 0,
      permissionOverwrites: [{ id: member.id, allow: [P.ViewChannel, P.Connect, P.Speak] }], reason: 'Voice Arena private room',
    });
    try { await member.voice.setChannel(ch); } catch { await ch.delete('Owner left before the move').catch(() => {}); return null; }
    const room = { channel_id: ch.id, guild_id: guild.id, owner_id: member.id, created_at: api.now(), base_name: base, panel_id: null };
    await store.add(room);
    ids.add(ch.id);
    try {
      const full = await store.get(ch.id);
      const msg = await ch.send(await panelPayload(guild, full, ch, await api.getLang(guild.id)));
      room.panel_id = msg.id; await store.update(ch.id, { panel_id: msg.id });
    } catch { /* no permission to post in the room chat */ }
    return room;
  }

  async function dropRoom(guild, room, ch) {
    (await idsOf(guild.id)).delete(room.channel_id);
    await store.del(room.channel_id);
    if (ch) await ch.delete('Voice Arena room is empty').catch(() => {});
  }

  async function onVoice(o, n) {
    const guild = n.guild || o.guild;
    if (!guild) return;
    const gid = guild.id;
    if (!(await api.enabledIn(gid))) return;
    const cfg = await api.cfg(gid);
    if (o.channelId && o.channelId !== n.channelId && (await idsOf(gid)).has(o.channelId)) {
      const room = await store.get(o.channelId);
      const ch = guild.channels.cache.get(o.channelId);
      if (room && !ch) await dropRoom(guild, room, null);
      else if (room) {
        const humans = humansIn(ch);
        if (!humans.length) await dropRoom(guild, room, ch);
        else if (room.owner_id === (o.id || o.member?.id)) {
          const heir = humans[0];
          await store.update(room.channel_id, { owner_id: heir.id });
          await ch.permissionOverwrites?.edit?.(heir.id, { ViewChannel: true, Connect: true, Speak: true }).catch?.(() => {});
          const lang = await api.getLang(gid);
          await ch.send?.({ content: rt(lang, 'new_owner', { user: `<@${heir.id}>` }), allowedMentions: { users: [heir.id] } }).catch?.(() => {});
          await refreshPanel(guild, { ...room, owner_id: heir.id }, ch);
        }
      }
    }
    if (cfg.rooms.enabled && cfg.rooms.creatorChannelId && n.channelId === cfg.rooms.creatorChannelId && o.channelId !== n.channelId) {
      const member = n.member || guild.members.cache.get(n.id);
      if (!member || member.user?.bot) return;
      const last = cooldown.get(member.id) || 0;
      if (api.now() - last < 3000) return;
      cooldown.set(member.id, api.now());
      await createRoom(guild, member, cfg);
    }
  }
  client.on('voiceStateUpdate', async (o, n) => { try { await onVoice(o, n); } catch (e) { console.error('[voice] rooms', e?.message || e); } });
  api.roomsOnVoice = onVoice;

  /* ------------------------------ tick: xp, levels, cleanup ------------------------------ */
  async function roomsTick(ctx) {
    const { guild, gid, lang, groups, dt, tickCount } = ctx;
    const ids = await idsOf(gid);
    if (!ids.size) return;
    if (tickCount % 5 === 0) {
      for (const room of await store.ofGuild(gid)) {
        const ch = guild.channels.cache.get(room.channel_id);
        if (!ch || !humansIn(ch).length) await dropRoom(guild, room, ch);
      }
    }
    for (const [channelId, users] of groups) {
      if (!ids.has(channelId)) continue;
      const room = await store.addXp(channelId, users.length * (dt / 60));
      if (!room) continue;
      const level = roomLevel(room.xp);
      if (level > room.level) {
        await store.update(channelId, { level });
        const ch = guild.channels.cache.get(channelId);
        const unlocks = [rt(lang, 'unlock_dec')];
        if (level >= 3 && room.level < 3) {
          unlocks.push(rt(lang, 'unlock_bit'));
          try { await ch?.setBitrate?.(Math.min(96000, guild.maximumBitrate || 96000)); } catch { /* not allowed on this boost level */ }
        }
        await ch?.send?.({ content: rt(lang, 'levelup', { room: room.base_name || ch.name, level, unlock: unlocks.join(' ') }), allowedMentions: { parse: [] } }).catch?.(() => {});
        await refreshPanel(guild, { ...room, level }, ch);
      }
    }
  }
  api.hooks.tick.push(roomsTick);

  /* ------------------------------ control panel interactions ------------------------------ */
  const modalFor = (id, title, label, value, max) => new ModalBuilder().setCustomId(id).setTitle(title.slice(0, 45)).addComponents(new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId('a').setLabel(label.slice(0, 45)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(max).setValue(String(value).slice(0, max))));

  async function handleRoom(i) {
    const gid = i.guildId;
    const lang = await api.getLang(gid);
    const eph = (c) => i.reply({ content: c, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    const room = await store.get(i.channelId);
    if (!room) return eph(rt(lang, 'not_room'));
    if (i.user.id !== room.owner_id && !isStaff(i)) return eph(rt(lang, 'not_owner'));
    const guild = i.guild || client.guilds.cache.get(gid);
    const ch = guild.channels.cache.get(room.channel_id);
    const id = i.customId;
    // modals must open immediately
    if (id === 'vr:name') return i.showModal(modalFor('vr:mn', rt(lang, 'm_name'), rt(lang, 'm_name_a'), room.base_name || ch?.name || '', 80));
    if (id === 'vr:limit') return i.showModal(modalFor('vr:ml', rt(lang, 'm_limit'), rt(lang, 'm_limit_a'), ch?.userLimit || 0, 2));
    await i.deferUpdate();
    const done = async (patch = {}) => { const fresh = { ...(await store.get(room.channel_id)), ...patch }; await i.editReply(await panelPayload(guild, fresh, ch, lang)); };
    const say = (c) => i.followUp({ content: c, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    if (id === 'vr:lock') { const locked = !room.locked; await ch?.permissionOverwrites?.edit?.(guild.roles.everyone, { Connect: locked ? false : null }); await store.update(room.channel_id, { locked }); return void await done({ locked }); }
    if (id === 'vr:hide') { const hidden = !room.hidden; await ch?.permissionOverwrites?.edit?.(guild.roles.everyone, { ViewChannel: hidden ? false : null }); await store.update(room.channel_id, { hidden }); return void await done({ hidden }); }
    if (id === 'vr:mn') {
      const name = String(i.fields.getTextInputValue('a') || '').trim().slice(0, 80);
      if (!name) return void await say(rt(lang, 'bad'));
      await store.update(room.channel_id, { base_name: name }); applyName(ch, { ...room, base_name: name });
      await done({ base_name: name }); return void await say(rt(lang, 'name_note'));
    }
    if (id === 'vr:ml') {
      const n = Number(String(i.fields.getTextInputValue('a')).trim());
      if (!Number.isInteger(n) || n < 0 || n > 99) return void await say(rt(lang, 'bad'));
      await ch?.setUserLimit?.(n); if (ch) ch.userLimit = n;
      return void await done();
    }
    const target = i.values?.[0];
    if (id === 'vr:kick') {
      if (!target || target === room.owner_id || target === i.user.id) return void await say(rt(lang, 'cannot'));
      const m = ch?.members?.get?.(target);
      if (!m) return void await say(rt(lang, 'not_here'));
      if (m.permissions?.has?.(P.Administrator) && !owners().includes(i.user.id)) return void await say(rt(lang, 'cannot'));
      await m.voice?.disconnect?.('Removed from private room').catch?.(() => {});
      await ch.permissionOverwrites?.edit?.(target, { Connect: false }).catch?.(() => {});
      return void await say(rt(lang, 'kicked', { user: `<@${target}>` }));
    }
    if (id === 'vr:owner') {
      const m = ch?.members?.get?.(target);
      if (!m || m.user?.bot) return void await say(rt(lang, 'not_here'));
      await store.update(room.channel_id, { owner_id: target });
      await ch.permissionOverwrites?.edit?.(target, { ViewChannel: true, Connect: true, Speak: true }).catch?.(() => {});
      await done({ owner_id: target });
      return void await ch.send?.({ content: rt(lang, 'new_owner', { user: `<@${target}>` }), allowedMentions: { users: [target] } }).catch?.(() => {});
    }
    if (id === 'vr:decor') {
      const prem = await premium.has(gid, 'voice_room_decor');
      const allowed = decorFor(roomLevel(room.xp), prem);
      if (target !== 'none' && !allowed.includes(target)) return void await say(rt(lang, 'decor_locked'));
      const decor = target === 'none' ? null : target;
      await store.update(room.channel_id, { decor }); applyName(ch, { ...room, decor });
      return void await done({ decor });
    }
  }
  client.on('interactionCreate', async (i) => {
    if (!i.customId?.startsWith?.('vr:')) return;
    try { await handleRoom(i); } catch (e) {
      console.error('[voice] room panel', e?.message || e);
      try { if (!i.replied && !i.deferred) await i.reply({ content: '❌ Error', flags: MessageFlags.Ephemeral }); } catch { /* ignore */ }
    }
  });

  /* ------------------------------ settings section ------------------------------ */
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  api.registerSection({
    id: 'rooms', emoji: '🏠',
    label: { en: TEXT.en.s_title, tr: TEXT.tr.s_title }, desc: { en: TEXT.en.s_desc, tr: TEXT.tr.s_desc },
    async text(lang, cfg, ctx) {
      const me = ctx.guild?.members?.me;
      const missing = me && !me.permissions?.has?.([P.ManageChannels, P.MoveMembers]);
      return rt(lang, 's_status', {
        on: rt(lang, cfg.rooms.enabled ? 'on' : 'off'), creator: cfg.rooms.creatorChannelId ? `<#${cfg.rooms.creatorChannelId}>` : rt(lang, 'none'), category: cfg.rooms.categoryId ? `<#${cfg.rooms.categoryId}>` : rt(lang, 'none'),
        name: cfg.rooms.name, limit: cfg.rooms.limit || '∞', warn: missing ? rt(lang, 's_warn') : rt(lang, 's_how'),
      });
    },
    async components(lang, cfg) {
      const creator = new ChannelSelectMenuBuilder().setCustomId('vs:xx:rooms:creator').setPlaceholder(rt(lang, 'ph_creator')).setChannelTypes(ChannelType.GuildVoice).setMinValues(0).setMaxValues(1);
      if (cfg.rooms.creatorChannelId) creator.setDefaultChannels(cfg.rooms.creatorChannelId);
      const category = new ChannelSelectMenuBuilder().setCustomId('vs:xx:rooms:category').setPlaceholder(rt(lang, 'ph_category')).setChannelTypes(ChannelType.GuildCategory).setMinValues(0).setMaxValues(1);
      if (cfg.rooms.categoryId) category.setDefaultChannels(cfg.rooms.categoryId);
      return [
        row(new ButtonBuilder().setCustomId('vs:xx:rooms:toggle').setLabel(`${rt(lang, 'b_toggle')}: ${rt(lang, cfg.rooms.enabled ? 'on' : 'off')}`).setStyle(cfg.rooms.enabled ? ButtonStyle.Success : ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId('vs:xx:rooms:cfg').setLabel(rt(lang, 'b_cfg')).setStyle(ButtonStyle.Primary)),
        row(creator), row(category),
      ];
    },
    actions: {
      toggle: { run: async (ctx) => { await ctx.update((c) => { c.rooms.enabled = !c.rooms.enabled; }); } },
      creator: { run: async (ctx) => { await ctx.update((c) => { c.rooms.creatorChannelId = ctx.values[0] || null; }); } },
      category: { run: async (ctx) => { await ctx.update((c) => { c.rooms.categoryId = ctx.values[0] || null; }); } },
      cfg: {
        modal: true,
        async run(ctx) {
          const c = await ctx.cfg();
          return new ModalBuilder().setCustomId('vs:xm:rooms:cfg').setTitle(rt(ctx.lang, 'm_cfg')).addComponents(
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('a').setLabel(rt(ctx.lang, 'm_cfg_a').slice(0, 45)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(50).setValue(c.rooms.name)),
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('b').setLabel(rt(ctx.lang, 'm_cfg_b').slice(0, 45)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(2).setValue(String(c.rooms.limit))));
        },
      },
    },
    async submit(ctx, kind, _x, vals) {
      if (kind !== 'cfg') return 'bad';
      const name = String(vals.a || '').trim(); const limit = Number(String(vals.b || '').trim());
      if (!name || !Number.isInteger(limit) || limit < 0 || limit > 99) return 'bad';
      await ctx.update((c) => { c.rooms.name = name.slice(0, 50); c.rooms.limit = limit; });
      return undefined;
    },
  });
}
