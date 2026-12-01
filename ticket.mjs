// Ticket system (phase 1): panel with type buttons -> short form -> private channel -> claim / priority / close,
// HTML transcript to the log channel and to the opener. State lives in Postgres (Neon), so it survives restarts.
// Installed by app.ts through globalThis.__loadTicket (see install()).
import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags,
  ModalBuilder, PermissionFlagsBits as P, SlashCommandBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';

/* ------------------------------------------------------------------ text */
const L = (en, tr, az) => ({ en, tr, az });
const pick = (o, lang) => o[lang] || o.en;
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (p[k] ?? `{${k}}`));

export const TYPES = [
  {
    id: 'support', emoji: '🛠️', name: L('Support', 'Destek', 'Dəstək'),
    desc: L('Help with a problem', 'Bir sorunda yardım', 'Problemdə kömək'),
    questions: [{ label: L('What do you need help with?', 'Neye yardım istiyorsun?', 'Nəyə kömək istəyirsən?'), long: true, required: true }],
  },
  {
    id: 'bug', emoji: '🐛', name: L('Bug report', 'Hata bildirimi', 'Xəta bildirişi'),
    desc: L('Something is broken', 'Bir şey bozuk', 'Nəsə xarabdır'),
    questions: [
      { label: L('Version', 'Sürüm', 'Versiya'), long: false, required: true },
      { label: L('What happened?', 'Ne oldu?', 'Nə baş verdi?'), long: true, required: true },
      { label: L('Log / error link (optional)', 'Log / hata linki (isteğe bağlı)', 'Log / xəta linki (könüllü)'), long: false, required: false },
    ],
  },
  {
    id: 'review', emoji: '🔍', name: L('Code review', 'Kod inceleme', 'Kod baxışı'),
    desc: L('Get your code reviewed', 'Kodunu incelet', 'Kodunu yoxlat'),
    questions: [
      { label: L('Repo / code link', 'Repo / kod linki', 'Repo / kod linki'), long: false, required: true },
      { label: L('What should we look at?', 'Neyi incelememizi istiyorsun?', 'Nəyə baxmağımızı istəyirsən?'), long: true, required: true },
    ],
  },
  {
    id: 'shop', emoji: '🛒', name: L('Plugin / purchase', 'Plugin / satın alma', 'Plugin / satın alma'),
    desc: L('Questions about a product', 'Bir ürün hakkında', 'Məhsul haqqında'),
    questions: [
      { label: L('Which product / plugin?', 'Hangi ürün / plugin?', 'Hansı məhsul / plugin?'), long: false, required: true },
      { label: L('Your request or problem', 'Talebin veya sorunun', 'Sorğun və ya problemin'), long: true, required: true },
    ],
  },
  {
    id: 'report', emoji: '🚨', name: L('Report', 'Şikâyet', 'Şikayət'),
    desc: L('Report a user or issue', 'Bir kullanıcıyı bildir', 'İstifadəçini bildir'),
    questions: [
      { label: L('Who? (name or ID)', 'Kim hakkında? (ad veya ID)', 'Kim haqqında? (ad və ya ID)'), long: false, required: true },
      { label: L('What happened? (proof links)', 'Ne oldu? (kanıt linkleri)', 'Nə baş verdi? (sübut linkləri)'), long: true, required: true },
    ],
  },
  {
    id: 'partner', emoji: '🤝', name: L('Partnership', 'Ortaklık', 'Tərəfdaşlıq'),
    desc: L('Partner with us', 'Bizimle ortak ol', 'Bizimlə tərəfdaş ol'),
    questions: [
      { label: L('Server / project name and link', 'Sunucu / proje adı ve linki', 'Server / layihə adı və linki'), long: false, required: true },
      { label: L('Your offer', 'Teklifin', 'Təklifin'), long: true, required: true },
    ],
  },
  {
    id: 'other', emoji: '❓', name: L('Other', 'Diğer', 'Digər'),
    desc: L('Anything else', 'Başka bir şey', 'Başqa bir şey'),
    questions: [{ label: L('Topic', 'Konu', 'Mövzu'), long: true, required: true }],
  },
];

const T = {
  panel_title: L('🎫 Support', '🎫 Destek', '🎫 Dəstək'),
  panel_desc: L(
    'Pick a topic below and fill in the short form. A private channel opens just for you and our team.',
    'Aşağıdan bir konu seç ve kısa formu doldur. Sadece senin ve ekibin görebileceği özel bir kanal açılır.',
    'Aşağıdan mövzu seç və qısa formu doldur. Yalnız sənin və komandanın görə biləcəyi xüsusi kanal açılır.',
  ),
  not_ready: L('The ticket system is not set up yet. Please tell an admin.', 'Ticket sistemi henüz kurulmamış. Lütfen bir yöneticiye haber ver.', 'Ticket sistemi hələ qurulmayıb. Zəhmət olmasa adminə bildir.'),
  limit: L('You already have {n} open ticket(s): {channels}', 'Zaten {n} açık ticket\'ın var: {channels}', 'Artıq {n} açıq ticketin var: {channels}'),
  cooldown: L('Please wait a few seconds before opening another ticket.', 'Yeni bir ticket açmadan önce birkaç saniye bekle.', 'Yeni ticket açmazdan əvvəl bir neçə saniyə gözlə.'),
  create_fail: L('I could not create the ticket channel. Please tell an admin (I need Manage Channels, and the category may be full).', 'Ticket kanalını açamadım. Lütfen yöneticiye haber ver (Kanalları Yönet yetkisi gerekir, kategori dolu olabilir).', 'Ticket kanalını aça bilmədim. Adminə bildir (Kanalları idarə et icazəsi lazımdır, kateqoriya dolu ola bilər).'),
  opened: L('✅ Your ticket is open: {channel}', '✅ Ticket\'ın açıldı: {channel}', '✅ Ticketin açıldı: {channel}'),
  welcome_title: L('Ticket #{n}', 'Ticket #{n}', 'Ticket #{n}'),
  welcome_note: L('Our team will be with you soon. Add as much detail as you can.', 'Ekibimiz kısa süre içinde ilgilenecek. Elinden geldiğince ayrıntı ver.', 'Komandamız tezliklə maraqlanacaq. Mümkün qədər ətraflı yaz.'),
  f_opener: L('Opened by', 'Açan', 'Açan'),
  f_type: L('Type', 'Tür', 'Növ'),
  f_claimed: L('Handled by', 'İlgilenen', 'Maraqlanan'),
  f_prio: L('Priority', 'Öncelik', 'Prioritet'),
  nobody: L('Nobody yet', 'Henüz kimse', 'Hələ heç kim'),
  prio_normal: L('Normal', 'Normal', 'Normal'),
  prio_urgent: L('🔴 Urgent', '🔴 Acil', '🔴 Təcili'),
  b_claim: L('Claim', 'Üstlen', 'Üstlən'),
  b_unclaim: L('Release', 'Bırak', 'burax'),
  b_close: L('Close', 'Kapat', 'Bağla'),
  b_prio: L('Priority', 'Öncelik', 'Prioritet'),
  staff_only: L('🔒 Only the support team can do this.', '🔒 Bunu sadece destek ekibi yapabilir.', '🔒 Bunu yalnız dəstək komandası edə bilər.'),
  claimed_by_other: L('{user} is already handling this ticket.', 'Bu ticket ile {user} ilgileniyor.', 'Bu ticketlə {user} maraqlanır.'),
  claimed_msg: L('🙋 {user} is now handling this ticket.', '🙋 {user} bu ticket ile ilgilenecek.', '🙋 {user} bu ticketlə maraqlanacaq.'),
  unclaimed_msg: L('{user} released this ticket.', '{user} ticket\'ı bıraktı.', '{user} ticketi buraxdı.'),
  prio_msg: L('Priority is now: {prio}', 'Öncelik şimdi: {prio}', 'Prioritet indi: {prio}'),
  close_title: L('Close ticket', 'Ticket\'ı kapat', 'Ticketi bağla'),
  close_reason: L('Reason (optional)', 'Sebep (isteğe bağlı)', 'Səbəb (könüllü)'),
  closing: L('🔒 Closing in {s} seconds. A transcript is being saved.', '🔒 {s} saniye içinde kapanıyor. Konuşma kaydı alınıyor.', '🔒 {s} saniyəyə bağlanır. Yazışma qeydi alınır.'),
  closed_already: L('This ticket is already closed.', 'Bu ticket zaten kapalı.', 'Bu ticket artıq bağlıdır.'),
  not_ticket: L('This is not a ticket channel.', 'Burası bir ticket kanalı değil.', 'Bura ticket kanalı deyil.'),
  log_title: L('Ticket #{n} closed', 'Ticket #{n} kapandı', 'Ticket #{n} bağlandı'),
  dm_title: L('Your ticket #{n} was closed', 'Ticket #{n} kapandı', 'Ticket #{n} bağlandı'),
  f_closed_by: L('Closed by', 'Kapatan', 'Bağlayan'),
  f_reason: L('Reason', 'Sebep', 'Səbəb'),
  f_duration: L('Duration', 'Süre', 'Müddət'),
  no_reason: L('No reason given', 'Sebep belirtilmedi', 'Səbəb göstərilmədi'),
  added: L('➕ {user} was added to this ticket.', '➕ {user} ticket\'a eklendi.', '➕ {user} ticketə əlavə edildi.'),
  removed: L('➖ {user} was removed from this ticket.', '➖ {user} ticket\'tan çıkarıldı.', '➖ {user} ticketdən çıxarıldı.'),
  cant_remove: L('You cannot remove the ticket owner or the support team.', 'Ticket sahibini veya destek ekibini çıkaramazsın.', 'Ticket sahibini və ya dəstək komandasını çıxara bilməzsən.'),
  admin_only: L('🔒 Only server admins can change the ticket settings.', '🔒 Ticket ayarlarını sadece sunucu yöneticileri değiştirebilir.', '🔒 Ticket ayarlarını yalnız server adminləri dəyişə bilər.'),
  setup_ok: L('✅ Ticket panel posted in {channel}. Tickets will open under **{category}**.', '✅ Ticket paneli {channel} kanalına gönderildi. Ticketlar **{category}** kategorisinde açılacak.', '✅ Ticket paneli {channel} kanalına göndərildi. Ticketlər **{category}** kateqoriyasında açılacaq.'),
  setup_no_staff: L('⚠️ No support role yet. Add one with `/ticket yetkili ekle`, otherwise only admins can see tickets.', '⚠️ Henüz yetkili rol yok. `/ticket yetkili ekle` ile ekle, yoksa ticketları sadece yöneticiler görür.', '⚠️ Hələ dəstək rolu yoxdur. `/ticket yetkili ekle` ilə əlavə et, yoxsa ticketləri yalnız adminlər görür.'),
  setup_bad_perm: L('⚠️ I am missing permissions in that category: {perms}', '⚠️ O kategoride eksik yetkim var: {perms}', '⚠️ O kateqoriyada icazələrim çatışmır: {perms}'),
  staff_added: L('✅ {role} can now see and handle tickets.', '✅ {role} artık ticketları görebilir ve yönetebilir.', '✅ {role} artıq ticketləri görə və idarə edə bilər.'),
  staff_exists: L('{role} is already a support role.', '{role} zaten yetkili rol.', '{role} artıq dəstək rolu.'),
  staff_removed: L('✅ {role} is no longer a support role.', '✅ {role} artık yetkili rol değil.', '✅ {role} artıq dəstək rolu deyil.'),
  staff_missing: L('{role} is not a support role.', '{role} yetkili rol değil.', '{role} dəstək rolu deyil.'),
  staff_list: L('Support roles: {roles}', 'Yetkili roller: {roles}', 'Dəstək rolları: {roles}'),
  staff_none: L('No support roles yet. Add one: `/ticket yetkili ekle`.', 'Henüz yetkili rol yok. Eklemek için: `/ticket yetkili ekle`.', 'Hələ dəstək rolu yoxdur. Əlavə et: `/ticket yetkili ekle`.'),
  status_title: L('Ticket system status', 'Ticket sistemi durumu', 'Ticket sisteminin vəziyyəti'),
  s_panel: L('Panel', 'Panel', 'Panel'),
  s_category: L('Category', 'Kategori', 'Kateqoriya'),
  s_log: L('Log channel', 'Log kanalı', 'Log kanalı'),
  s_staff: L('Support roles', 'Yetkili roller', 'Dəstək rolları'),
  s_limit: L('Max open per user', 'Kişi başı en fazla açık', 'İstifadəçi başına maksimum açıq'),
  s_open: L('Open tickets', 'Açık ticket', 'Açıq ticket'),
  not_set: L('not set', 'ayarlanmadı', 'təyin edilməyib'),
};
const tt = (lang, key, p) => fill(pick(T[key], lang), p);

/* ------------------------------------------------------------------ pure helpers */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function channelName(number, username) {
  const slug = String(username || 'user').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'user';
  return `ticket-${String(number).padStart(4, '0')}-${slug}`;
}

export const VIEW = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks, P.AddReactions];

export function buildOverwrites({ guildId, openerId, staffRoleIds, botId }) {
  return [
    { id: guildId, deny: [P.ViewChannel] },
    { id: openerId, allow: VIEW },
    ...staffRoleIds.map((id) => ({ id, allow: [...VIEW, P.ManageMessages] })),
    { id: botId, allow: [...VIEW, P.ManageChannels, P.ManageMessages] },
  ];
}

export function formatDuration(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function renderTranscript({ guildName, ticket, typeName, messages }) {
  const rows = messages.map((m) => {
    const when = new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 19);
    const att = (m.attachments || []).map((a) => `<div class="att">📎 <a href="${esc(a.url)}">${esc(a.name)}</a></div>`).join('');
    const emb = (m.embeds || []).map((e) => `<div class="emb"><b>${esc(e.title || '')}</b> ${esc(e.description || '')}</div>`).join('');
    return `<div class="m${m.bot ? ' bot' : ''}"><div class="h"><span class="a">${esc(m.authorTag)}</span> <span class="t">${when} UTC</span></div><div class="c">${esc(m.content).replace(/\n/g, '<br>')}</div>${att}${emb}</div>`;
  }).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ticket #${ticket.number}</title>
<style>body{background:#1e1f22;color:#dbdee1;font:15px/1.45 system-ui,sans-serif;margin:0;padding:16px}h1{font-size:20px;margin:0 0 4px}.meta{color:#949ba4;margin-bottom:16px}.m{padding:8px 10px;border-radius:6px;margin-bottom:4px}.m:hover{background:#2b2d31}.a{font-weight:600;color:#fff}.bot .a{color:#a78bfa}.t{color:#949ba4;font-size:12px;margin-left:6px}.c{margin-top:2px;word-break:break-word}.att,.emb{margin-top:4px;font-size:13px;color:#b5bac1}a{color:#7eb6ff}</style></head><body>
<h1>Ticket #${ticket.number} — ${esc(typeName)}</h1><div class="meta">${esc(guildName)} • ${new Date(ticket.createdAt).toISOString().slice(0, 16).replace('T', ' ')} UTC • ${messages.length} messages</div>
${rows}
</body></html>`;
}

/* ------------------------------------------------------------------ storage (Postgres via Bun SQL) */
export function pgStore(E) {
  const num = (v) => (v == null ? null : Number(v));
  const toTicket = (r) => r && ({
    id: r.id, guildId: r.guild_id, number: r.number, channelId: r.channel_id, openerId: r.opener_id, type: r.type, status: r.status,
    claimedBy: r.claimed_by, priority: r.priority, answers: r.answers ? JSON.parse(r.answers) : [], createdAt: num(r.created_at),
  });
  return {
    async init() {
      await E`CREATE TABLE IF NOT EXISTS ticket_config (
        guild_id TEXT PRIMARY KEY, category_id TEXT, log_channel_id TEXT, panel_channel_id TEXT, panel_message_id TEXT,
        staff_roles TEXT NOT NULL DEFAULT '', max_open INTEGER NOT NULL DEFAULT 2, counter INTEGER NOT NULL DEFAULT 0)`;
      await E`CREATE TABLE IF NOT EXISTS tickets (
        id SERIAL PRIMARY KEY, guild_id TEXT NOT NULL, number INTEGER NOT NULL, channel_id TEXT NOT NULL, opener_id TEXT NOT NULL,
        type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', claimed_by TEXT, priority TEXT NOT NULL DEFAULT 'normal',
        answers TEXT, close_reason TEXT, closed_by TEXT, created_at BIGINT NOT NULL, closed_at BIGINT)`;
      await E`CREATE INDEX IF NOT EXISTS tickets_channel_idx ON tickets (channel_id)`;
      await E`CREATE INDEX IF NOT EXISTS tickets_open_idx ON tickets (guild_id, opener_id, status)`;
    },
    async getConfig(gid) {
      const [r] = await E`SELECT * FROM ticket_config WHERE guild_id = ${gid}`;
      return {
        categoryId: r?.category_id || null, logChannelId: r?.log_channel_id || null, panelChannelId: r?.panel_channel_id || null,
        panelMessageId: r?.panel_message_id || null, staffRoles: (r?.staff_roles || '').split(',').filter(Boolean), maxOpen: r?.max_open ?? 2,
      };
    },
    async saveSetup(gid, { categoryId, logChannelId, panelChannelId, panelMessageId, maxOpen }) {
      await E`INSERT INTO ticket_config (guild_id, category_id, log_channel_id, panel_channel_id, panel_message_id, max_open)
        VALUES (${gid}, ${categoryId}, ${logChannelId}, ${panelChannelId}, ${panelMessageId}, ${maxOpen})
        ON CONFLICT (guild_id) DO UPDATE SET category_id = EXCLUDED.category_id, log_channel_id = EXCLUDED.log_channel_id,
          panel_channel_id = EXCLUDED.panel_channel_id, panel_message_id = EXCLUDED.panel_message_id, max_open = EXCLUDED.max_open`;
    },
    async setStaff(gid, roles) {
      const v = roles.join(',');
      await E`INSERT INTO ticket_config (guild_id, staff_roles) VALUES (${gid}, ${v})
        ON CONFLICT (guild_id) DO UPDATE SET staff_roles = EXCLUDED.staff_roles`;
    },
    async nextNumber(gid) {
      const [r] = await E`INSERT INTO ticket_config (guild_id, counter) VALUES (${gid}, 1)
        ON CONFLICT (guild_id) DO UPDATE SET counter = ticket_config.counter + 1 RETURNING counter`;
      return Number(r.counter);
    },
    async create(t) {
      const [r] = await E`INSERT INTO tickets (guild_id, number, channel_id, opener_id, type, answers, created_at)
        VALUES (${t.guildId}, ${t.number}, ${t.channelId}, ${t.openerId}, ${t.type}, ${JSON.stringify(t.answers)}, ${t.createdAt}) RETURNING *`;
      return toTicket(r);
    },
    async byChannel(channelId) {
      const [r] = await E`SELECT * FROM tickets WHERE channel_id = ${channelId} ORDER BY id DESC LIMIT 1`;
      return toTicket(r);
    },
    async openOf(gid, userId) {
      return (await E`SELECT * FROM tickets WHERE guild_id = ${gid} AND opener_id = ${userId} AND status = 'open'`).map(toTicket);
    },
    async countOpen(gid) {
      const [r] = await E`SELECT COUNT(*)::int AS n FROM tickets WHERE guild_id = ${gid} AND status = 'open'`;
      return r.n;
    },
    async setClaim(channelId, userId) { await E`UPDATE tickets SET claimed_by = ${userId} WHERE channel_id = ${channelId} AND status = 'open'`; },
    async setPriority(channelId, p) { await E`UPDATE tickets SET priority = ${p} WHERE channel_id = ${channelId} AND status = 'open'`; },
    // Returns the ticket only for the caller that actually flipped it to closed (so a double click closes once).
    async close(channelId, by, reason) {
      const [r] = await E`UPDATE tickets SET status = 'closed', closed_by = ${by}, close_reason = ${reason}, closed_at = ${Date.now()}
        WHERE channel_id = ${channelId} AND status = 'open' RETURNING *`;
      return toTicket(r);
    },
  };
}

/* ------------------------------------------------------------------ install */
export async function install(G, { store: injected } = {}) {
  const { client } = G;
  const store = injected || pgStore(G.sql);
  await store.init();
  const owners = () => (Bun.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const cooldown = new Map();

  const getLang = async (gid) => {
    try { const l = await G.get(gid, 'language'); return ['en', 'tr', 'az'].includes(l) ? l : 'en'; } catch { return 'en'; }
  };
  const isAdmin = (i) => owners().includes(i.user.id) || i.memberPermissions?.has(P.ManageGuild) || i.memberPermissions?.has(P.Administrator);
  const isStaff = (i, cfg) => isAdmin(i) || cfg.staffRoles.some((r) => i.member?.roles?.cache?.has(r));
  const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral });

  /* ---- panel ---- */
  function panelPayload(lang) {
    const embed = new EmbedBuilder().setColor(0x8b5cf6).setTitle(pick(T.panel_title, lang)).setDescription(pick(T.panel_desc, lang))
      .addFields({ name: '​', value: TYPES.map((t) => `${t.emoji} **${pick(t.name, lang)}** — ${pick(t.desc, lang)}`).join('\n') });
    const btn = (t) => new ButtonBuilder().setCustomId(`tk:open:${t.id}`).setLabel(pick(t.name, lang).slice(0, 80)).setEmoji(t.emoji).setStyle(ButtonStyle.Secondary);
    return { embeds: [embed], components: [new ActionRowBuilder().addComponents(TYPES.slice(0, 4).map(btn)), new ActionRowBuilder().addComponents(TYPES.slice(4).map(btn))] };
  }

  /* ---- ticket message ---- */
  function ticketPayload(t, lang, closed = false) {
    const type = TYPES.find((x) => x.id === t.type) || TYPES[TYPES.length - 1];
    const embed = new EmbedBuilder().setColor(t.priority === 'urgent' ? 0xef4444 : 0x8b5cf6)
      .setTitle(`${type.emoji} ${tt(lang, 'welcome_title', { n: t.number })} — ${pick(type.name, lang)}`)
      .setDescription(pick(T.welcome_note, lang))
      .addFields(
        { name: pick(T.f_opener, lang), value: `<@${t.openerId}>`, inline: true },
        { name: pick(T.f_claimed, lang), value: t.claimedBy ? `<@${t.claimedBy}>` : pick(T.nobody, lang), inline: true },
        { name: pick(T.f_prio, lang), value: pick(t.priority === 'urgent' ? T.prio_urgent : T.prio_normal, lang), inline: true },
        ...t.answers.map((a) => ({ name: String(a.q).slice(0, 250), value: String(a.a || '—').slice(0, 1000) })),
      );
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('tk:claim').setLabel(pick(t.claimedBy ? T.b_unclaim : T.b_claim, lang)).setEmoji('🙋').setStyle(ButtonStyle.Success).setDisabled(closed),
      new ButtonBuilder().setCustomId('tk:prio').setLabel(pick(T.b_prio, lang)).setEmoji('🔴').setStyle(ButtonStyle.Secondary).setDisabled(closed),
      new ButtonBuilder().setCustomId('tk:close').setLabel(pick(T.b_close, lang)).setEmoji('🔒').setStyle(ButtonStyle.Danger).setDisabled(closed),
    );
    return { embeds: [embed], components: [row] };
  }

  /* ---- opening ---- */
  async function showForm(i, typeId) {
    const lang = await getLang(i.guildId);
    const cfg = await store.getConfig(i.guildId);
    if (!cfg.categoryId || !cfg.staffRoles.length) return i.reply(ephemeral(tt(lang, 'not_ready')));
    const open = await store.openOf(i.guildId, i.user.id);
    const alive = open.filter((t) => i.guild.channels.cache.has(t.channelId));
    if (alive.length >= cfg.maxOpen) {
      return i.reply(ephemeral(tt(lang, 'limit', { n: alive.length, channels: alive.map((t) => `<#${t.channelId}>`).join(' ') })));
    }
    const last = cooldown.get(`${i.guildId}:${i.user.id}`) || 0;
    if (Date.now() - last < 15000) return i.reply(ephemeral(tt(lang, 'cooldown')));
    const type = TYPES.find((x) => x.id === typeId);
    if (!type) return;
    const modal = new ModalBuilder().setCustomId(`tk:form:${type.id}`).setTitle(`${type.emoji} ${pick(type.name, lang)}`.slice(0, 45));
    type.questions.forEach((q, n) => modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(`q${n}`).setLabel(pick(q.label, lang).slice(0, 45))
        .setStyle(q.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(q.required).setMaxLength(q.long ? 1000 : 200),
    )));
    return i.showModal(modal);
  }

  async function openTicket(i, typeId) {
    const lang = await getLang(i.guildId);
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const cfg = await store.getConfig(i.guildId);
    const type = TYPES.find((x) => x.id === typeId);
    if (!type || !cfg.categoryId) return i.editReply(tt(lang, 'not_ready'));
    const open = (await store.openOf(i.guildId, i.user.id)).filter((t) => i.guild.channels.cache.has(t.channelId));
    if (open.length >= cfg.maxOpen) return i.editReply(tt(lang, 'limit', { n: open.length, channels: open.map((t) => `<#${t.channelId}>`).join(' ') }));
    cooldown.set(`${i.guildId}:${i.user.id}`, Date.now());

    const answers = type.questions.map((q, n) => ({ q: pick(q.label, lang), a: i.fields.getTextInputValue(`q${n}`) }));
    const staff = cfg.staffRoles.filter((r) => i.guild.roles.cache.has(r));
    const number = await store.nextNumber(i.guildId);
    let channel;
    try {
      channel = await i.guild.channels.create({
        name: channelName(number, i.user.username), type: ChannelType.GuildText, parent: cfg.categoryId,
        topic: `Ticket #${number} • ${i.user.tag || i.user.username} • ${type.id}`,
        permissionOverwrites: buildOverwrites({ guildId: i.guildId, openerId: i.user.id, staffRoleIds: staff, botId: client.user.id }),
        reason: `Ticket #${number}`,
      });
    } catch (e) {
      console.error('[ticket] channel create failed:', e?.message || e);
      return i.editReply(tt(lang, 'create_fail'));
    }
    const t = await store.create({ guildId: i.guildId, number, channelId: channel.id, openerId: i.user.id, type: type.id, answers, createdAt: Date.now() });
    await channel.send({
      content: `<@${i.user.id}> ${staff.map((r) => `<@&${r}>`).join(' ')}`.trim(),
      allowedMentions: { users: [i.user.id], roles: staff },
      ...ticketPayload(t, lang),
    });
    return i.editReply(tt(lang, 'opened', { channel: `<#${channel.id}>` }));
  }

  /* ---- claim / priority ---- */
  async function claim(i) {
    const lang = await getLang(i.guildId);
    const cfg = await store.getConfig(i.guildId);
    const t = await store.byChannel(i.channelId);
    if (!t) return i.reply(ephemeral(tt(lang, 'not_ticket')));
    if (t.status !== 'open') return i.reply(ephemeral(tt(lang, 'closed_already')));
    if (!isStaff(i, cfg)) return i.reply(ephemeral(tt(lang, 'staff_only')));
    if (t.claimedBy && t.claimedBy !== i.user.id && !isAdmin(i)) return i.reply(ephemeral(tt(lang, 'claimed_by_other', { user: `<@${t.claimedBy}>` })));
    const releasing = t.claimedBy === i.user.id;
    t.claimedBy = releasing ? null : i.user.id;
    await store.setClaim(i.channelId, t.claimedBy);
    await i.update(ticketPayload(t, lang));
    await i.channel.send({ content: tt(lang, releasing ? 'unclaimed_msg' : 'claimed_msg', { user: `<@${i.user.id}>` }), allowedMentions: { parse: [] } }).catch(() => {});
  }

  async function togglePriority(i) {
    const lang = await getLang(i.guildId);
    const cfg = await store.getConfig(i.guildId);
    const t = await store.byChannel(i.channelId);
    if (!t) return i.reply(ephemeral(tt(lang, 'not_ticket')));
    if (t.status !== 'open') return i.reply(ephemeral(tt(lang, 'closed_already')));
    if (!isStaff(i, cfg)) return i.reply(ephemeral(tt(lang, 'staff_only')));
    t.priority = t.priority === 'urgent' ? 'normal' : 'urgent';
    await store.setPriority(i.channelId, t.priority);
    await i.update(ticketPayload(t, lang));
    await i.channel.send({ content: tt(lang, 'prio_msg', { prio: pick(t.priority === 'urgent' ? T.prio_urgent : T.prio_normal, lang) }) }).catch(() => {});
  }

  /* ---- closing ---- */
  async function showCloseForm(i) {
    const lang = await getLang(i.guildId);
    const cfg = await store.getConfig(i.guildId);
    const t = await store.byChannel(i.channelId);
    if (!t) return i.reply(ephemeral(tt(lang, 'not_ticket')));
    if (t.status !== 'open') return i.reply(ephemeral(tt(lang, 'closed_already')));
    if (t.openerId !== i.user.id && !isStaff(i, cfg)) return i.reply(ephemeral(tt(lang, 'staff_only')));
    const modal = new ModalBuilder().setCustomId('tk:closeform').setTitle(pick(T.close_title, lang).slice(0, 45)).addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('reason').setLabel(pick(T.close_reason, lang).slice(0, 45))
        .setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(500)),
    );
    return i.showModal(modal);
  }

  async function fetchMessages(channel, limit = 2000) {
    const out = [];
    let before;
    while (out.length < limit) {
      const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
      if (!batch.size) break;
      for (const m of batch.values()) {
        out.push({
          createdTimestamp: m.createdTimestamp, authorTag: m.author?.tag || m.author?.username || 'unknown', bot: !!m.author?.bot, content: m.content || '',
          attachments: [...(m.attachments?.values?.() || [])].map((a) => ({ name: a.name, url: a.url })),
          embeds: (m.embeds || []).map((e) => ({ title: e.title, description: e.description })),
        });
      }
      before = batch.last().id;
      if (batch.size < 100) break;
    }
    return out.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  }

  async function closeTicket(i, reason) {
    const lang = await getLang(i.guildId);
    await i.deferReply();
    const t = await store.close(i.channelId, i.user.id, reason || null);
    if (!t) return i.editReply(tt(lang, 'closed_already'));
    const seconds = 10;
    await i.editReply(tt(lang, 'closing', { s: seconds }));
    const channel = i.channel;
    const type = TYPES.find((x) => x.id === t.type) || TYPES[TYPES.length - 1];
    let file = null;
    try {
      const messages = await fetchMessages(channel);
      const html = renderTranscript({ guildName: i.guild.name, ticket: t, typeName: pick(type.name, 'en'), messages });
      file = new AttachmentBuilder(Buffer.from(html, 'utf8'), { name: `ticket-${String(t.number).padStart(4, '0')}.html` });
    } catch (e) { console.error('[ticket] transcript failed:', e?.message || e); }
    const cfg = await store.getConfig(i.guildId);
    const info = new EmbedBuilder().setColor(0x6b7280).addFields(
      { name: pick(T.f_opener, lang), value: `<@${t.openerId}>`, inline: true },
      { name: pick(T.f_closed_by, lang), value: `<@${i.user.id}>`, inline: true },
      { name: pick(T.f_claimed, lang), value: t.claimedBy ? `<@${t.claimedBy}>` : pick(T.nobody, lang), inline: true },
      { name: pick(T.f_duration, lang), value: formatDuration(Date.now() - t.createdAt), inline: true },
      { name: pick(T.f_reason, lang), value: (reason || pick(T.no_reason, lang)).slice(0, 500) },
    );
    const files = file ? [file] : [];
    if (cfg.logChannelId) {
      const log = i.guild.channels.cache.get(cfg.logChannelId);
      if (log) await log.send({ embeds: [EmbedBuilder.from(info).setTitle(`${type.emoji} ${tt(lang, 'log_title', { n: t.number })} — ${pick(type.name, lang)}`)], files, allowedMentions: { parse: [] } }).catch((e) => console.error('[ticket] log send failed:', e?.message || e));
    }
    try {
      const opener = await client.users.fetch(t.openerId);
      await opener.send({ embeds: [EmbedBuilder.from(info).setTitle(`${type.emoji} ${tt(lang, 'dm_title', { n: t.number })}`).setFooter({ text: i.guild.name })], files });
    } catch { /* DMs closed */ }
    setTimeout(() => channel.delete(`Ticket #${t.number} closed`).catch(() => {}), seconds * 1000);
  }

  /* ---- slash command ---- */
  G.def({
    data: new SlashCommandBuilder().setName('ticket').setDescription('Ticket sistemi: kurulum, yetkili roller ve ticket yönetimi')
      .addSubcommand((s) => s.setName('kur').setDescription('Ticket panelini kur (yönetici)')
        .addChannelOption((o) => o.setName('panel-kanal').setDescription('Panelin gönderileceği kanal').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true))
        .addChannelOption((o) => o.setName('kategori').setDescription('Ticketların açılacağı kategori').addChannelTypes(ChannelType.GuildCategory).setRequired(true))
        .addChannelOption((o) => o.setName('log-kanal').setDescription('Kapanan ticketların kaydı gidecek kanal').addChannelTypes(ChannelType.GuildText))
        .addIntegerOption((o) => o.setName('maks-acik').setDescription('Kişi başına en fazla açık ticket (varsayılan 2)').setMinValue(1).setMaxValue(5)))
      .addSubcommandGroup((g) => g.setName('yetkili').setDescription('Ticketları görecek yetkili roller (yönetici)')
        .addSubcommand((s) => s.setName('ekle').setDescription('Bir rolü ticket yetkilisi yap').addRoleOption((o) => o.setName('rol').setDescription('Rol').setRequired(true)))
        .addSubcommand((s) => s.setName('sil').setDescription('Bir rolü ticket yetkililerinden çıkar').addRoleOption((o) => o.setName('rol').setDescription('Rol').setRequired(true)))
        .addSubcommand((s) => s.setName('liste').setDescription('Yetkili rolleri göster')))
      .addSubcommand((s) => s.setName('durum').setDescription('Ticket sistemi ayarlarını göster (yönetici)'))
      .addSubcommand((s) => s.setName('ekle').setDescription('Ticket\'a bir kişi ekle (yetkili)').addUserOption((o) => o.setName('kullanici').setDescription('Eklenecek kişi').setRequired(true)))
      .addSubcommand((s) => s.setName('cikar').setDescription('Ticket\'tan bir kişiyi çıkar (yetkili)').addUserOption((o) => o.setName('kullanici').setDescription('Çıkarılacak kişi').setRequired(true))),
    slashOnly: true,
    async execute(e) {
      const lang = await getLang(e.guildId);
      const group = e.options.getSubcommandGroup(false);
      const sub = e.options.getSubcommand();
      const cfg = await store.getConfig(e.guildId);

      if (sub === 'ekle' && !group || sub === 'cikar') {
        const t = await store.byChannel(e.channelId);
        if (!t || t.status !== 'open') return e.reply(ephemeral(tt(lang, 'not_ticket')));
        if (!isStaff(e, cfg)) return e.reply(ephemeral(tt(lang, 'staff_only')));
        const user = e.options.getUser('kullanici', true);
        if (sub === 'ekle') {
          await e.channel.permissionOverwrites.edit(user.id, Object.fromEntries(VIEW.map((p) => [Object.keys(P).find((k) => P[k] === p), true])));
          return e.reply({ content: tt(lang, 'added', { user: `<@${user.id}>` }), allowedMentions: { parse: [] } });
        }
        const member = await e.guild.members.fetch(user.id).catch(() => null);
        if (user.id === t.openerId || (member && cfg.staffRoles.some((r) => member.roles.cache.has(r)))) return e.reply(ephemeral(tt(lang, 'cant_remove')));
        await e.channel.permissionOverwrites.delete(user.id);
        return e.reply({ content: tt(lang, 'removed', { user: `<@${user.id}>` }), allowedMentions: { parse: [] } });
      }

      if (!isAdmin(e)) return e.reply(ephemeral(tt(lang, 'admin_only')));

      if (group === 'yetkili') {
        if (sub === 'liste') {
          return e.reply({ ...ephemeral(cfg.staffRoles.length ? tt(lang, 'staff_list', { roles: cfg.staffRoles.map((r) => `<@&${r}>`).join(' ') }) : tt(lang, 'staff_none')), allowedMentions: { parse: [] } });
        }
        const role = e.options.getRole('rol', true);
        if (sub === 'ekle') {
          if (cfg.staffRoles.includes(role.id)) return e.reply({ ...ephemeral(tt(lang, 'staff_exists', { role: `<@&${role.id}>` })), allowedMentions: { parse: [] } });
          await store.setStaff(e.guildId, [...cfg.staffRoles, role.id]);
          return e.reply({ ...ephemeral(tt(lang, 'staff_added', { role: `<@&${role.id}>` })), allowedMentions: { parse: [] } });
        }
        if (!cfg.staffRoles.includes(role.id)) return e.reply({ ...ephemeral(tt(lang, 'staff_missing', { role: `<@&${role.id}>` })), allowedMentions: { parse: [] } });
        await store.setStaff(e.guildId, cfg.staffRoles.filter((r) => r !== role.id));
        return e.reply({ ...ephemeral(tt(lang, 'staff_removed', { role: `<@&${role.id}>` })), allowedMentions: { parse: [] } });
      }

      if (sub === 'durum') {
        const open = await store.countOpen(e.guildId);
        const none = pick(T.not_set, lang);
        const embed = new EmbedBuilder().setColor(0x8b5cf6).setTitle(`🎫 ${pick(T.status_title, lang)}`).addFields(
          { name: pick(T.s_panel, lang), value: cfg.panelChannelId ? `<#${cfg.panelChannelId}>` : none, inline: true },
          { name: pick(T.s_category, lang), value: cfg.categoryId ? `<#${cfg.categoryId}>` : none, inline: true },
          { name: pick(T.s_log, lang), value: cfg.logChannelId ? `<#${cfg.logChannelId}>` : none, inline: true },
          { name: pick(T.s_staff, lang), value: cfg.staffRoles.length ? cfg.staffRoles.map((r) => `<@&${r}>`).join(' ') : none },
          { name: pick(T.s_limit, lang), value: String(cfg.maxOpen), inline: true },
          { name: pick(T.s_open, lang), value: String(open), inline: true },
        );
        return e.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      }

      // kur
      const panelChannel = e.options.getChannel('panel-kanal', true);
      const category = e.options.getChannel('kategori', true);
      const logChannel = e.options.getChannel('log-kanal');
      const maxOpen = e.options.getInteger('maks-acik') ?? cfg.maxOpen ?? 2;
      await e.deferReply({ flags: MessageFlags.Ephemeral });
      const me = e.guild.members.me;
      const need = [['ManageChannels', P.ManageChannels], ['ManageRoles', P.ManageRoles], ['ViewChannel', P.ViewChannel]];
      const mine = category.permissionsFor?.(me);
      const missing = mine ? need.filter(([, p]) => !mine.has(p)).map(([n]) => n) : [];
      let panelMessageId = null;
      try {
        const msg = await panelChannel.send(panelPayload(lang));
        panelMessageId = msg.id;
      } catch (err) {
        return e.editReply(`❌ ${err?.message || err}`);
      }
      await store.saveSetup(e.guildId, { categoryId: category.id, logChannelId: logChannel?.id || null, panelChannelId: panelChannel.id, panelMessageId, maxOpen });
      let text = tt(lang, 'setup_ok', { channel: `<#${panelChannel.id}>`, category: category.name });
      if (!cfg.staffRoles.length) text += `\n${tt(lang, 'setup_no_staff')}`;
      if (missing.length) text += `\n${tt(lang, 'setup_bad_perm', { perms: missing.join(', ') })}`;
      return e.editReply(text);
    },
  });

  /* ---- component routing (ids survive restarts) ---- */
  client.on('interactionCreate', async (i) => {
    try {
      const id = i.customId;
      if (!id || !id.startsWith('tk:') || !i.inGuild()) return;
      if (i.isButton()) {
        if (id.startsWith('tk:open:')) return void (await showForm(i, id.slice(8)));
        if (id === 'tk:claim') return void (await claim(i));
        if (id === 'tk:prio') return void (await togglePriority(i));
        if (id === 'tk:close') return void (await showCloseForm(i));
      } else if (i.isModalSubmit()) {
        if (id.startsWith('tk:form:')) return void (await openTicket(i, id.slice(8)));
        if (id === 'tk:closeform') return void (await closeTicket(i, i.fields.getTextInputValue('reason')?.trim() || null));
      }
    } catch (err) {
      console.error('[ticket] interaction failed:', err?.message || err);
      try {
        const msg = ephemeral('❌ Something went wrong. / Bir hata oluştu.');
        if (i.deferred || i.replied) await i.followUp(msg); else await i.reply(msg);
      } catch { /* ignore */ }
    }
  });

  // A manually deleted ticket channel must not count against the user's limit.
  client.on('channelDelete', async (ch) => {
    try { await store.close(ch.id, null, 'channel deleted'); } catch { /* ignore */ }
  });

  console.log('[ticket] ticket system ready');
}
