// Ticket system for ANY server: panel with type buttons -> short form -> private channel -> claim / priority (🟢🟡🔴 in the channel name) / close,
// HTML transcript to the log channel and to the opener (with a 1-5 star rating), blacklist, auto-close after N hours of silence.
//
// Works out of the box: `/ticket setup` needs no options (it creates the "Tickets" category and a staff-only "ticket-logs" channel and posts
// the panel). Until an admin customizes something, the built-in defaults are rendered live in the server's language. Everything below can be
// customized per server (all stored in Postgres, null = default): panel look, ticket types + their forms, welcome message, limits and toggles.
//
// Commands: /ticket setup | panel edit|send | type list|add|edit|remove|reset | welcome | settings | staff add|remove|list |
//           blacklist add|remove|list | autoclose | stats | status | add | remove
// State lives in Postgres (Neon), so it survives restarts. Installed by app.ts through globalThis.__loadTicket (see install()).
import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags,
  ModalBuilder, PermissionFlagsBits as P, SlashCommandBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';

/* ------------------------------------------------------------------ text */
// Every system string: L(english, turkish, azerbaijani). A missing language falls back to English (see pick).
// Text written by server admins (panel, type names, forms, welcome message) is stored as plain strings and shown verbatim, never through L.
const L = (en, tr, az) => ({ en, tr, az });
const pick = (o, lang) => o[lang] || o.en;
// Only fills {known} keys (never inherited ones) and never re-scans the inserted values.
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));

// The built-in ticket types (shown while a server has not customized the list). Names/questions follow the server language.
const Q = (en, tr, { az, long = false, required = true } = {}) => ({ label: L(en, tr, az), long, required });
export const DEFAULT_TYPES = [
  {
    id: 'support', emoji: '🛠️', name: L('Support', 'Destek', 'Dəstək'), desc: L('Get help with a problem', 'Bir sorunda yardım al', 'Problemdə kömək al'),
    questions: [Q('What do you need help with?', 'Neye yardım istiyorsun?', { az: 'Nəyə kömək istəyirsən?', long: true })],
  },
  {
    id: 'bug', emoji: '🐛', name: L('Bug report', 'Hata bildirimi', 'Xəta bildirişi'), desc: L('Something is not working', 'Bir şey çalışmıyor', 'Nəsə işləmir'),
    questions: [
      Q('What happened?', 'Ne oldu?', { az: 'Nə baş verdi?', long: true }),
      Q('How can we reproduce it? (optional)', 'Nasıl tekrarlayabiliriz? (isteğe bağlı)', { long: true, required: false }),
    ],
  },
  {
    id: 'billing', emoji: '🧾', name: L('Billing / purchase', 'Ödeme / satın alma', 'Ödəniş / satın alma'),
    desc: L('Orders, payments and refunds', 'Sipariş, ödeme ve iade', 'Sifariş, ödəniş və geri qaytarma'),
    questions: [
      Q('Order number or email (optional)', 'Sipariş numarası veya e-posta (isteğe bağlı)', { required: false }),
      Q('How can we help?', 'Nasıl yardımcı olabiliriz?', { long: true }),
    ],
  },
  {
    id: 'report', emoji: '🚨', name: L('Report a user', 'Kullanıcı bildir', 'İstifadəçini bildir'), desc: L('Report someone or something', 'Birini veya bir şeyi bildir', 'Kimisə və ya nəyisə bildir'),
    questions: [
      Q('Who? (name or ID)', 'Kim? (ad veya ID)', { az: 'Kim? (ad və ya ID)' }),
      Q('What happened? (proof links)', 'Ne oldu? (kanıt linkleri)', { az: 'Nə baş verdi? (sübut linkləri)', long: true }),
    ],
  },
  {
    id: 'partner', emoji: '🤝', name: L('Partnership', 'Ortaklık', 'Tərəfdaşlıq'), desc: L('Work with us', 'Bizimle çalış', 'Bizimlə işlə'),
    questions: [
      Q('Server / project name and link', 'Sunucu / proje adı ve linki', { az: 'Server / layihə adı və linki' }),
      Q('Your offer', 'Teklifin', { az: 'Təklifin', long: true }),
    ],
  },
  {
    id: 'other', emoji: '❓', name: L('Other', 'Diğer', 'Digər'), desc: L('Anything else', 'Başka bir şey', 'Başqa bir şey'),
    questions: [Q('How can we help?', 'Nasıl yardımcı olabiliriz?', { az: 'Necə kömək edə bilərik?', long: true })],
  },
];

// The types of the first (dev server) version. Only used to render tickets that were opened with one of these ids
// and to keep an old, not yet refreshed panel working. Never offered to new servers.
export const LEGACY_TYPES = [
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
  /* panel + ticket message */
  panel_title: L('🎫 Support', '🎫 Destek', '🎫 Dəstək'),
  panel_desc: L(
    'Pick a topic below and fill in the short form. A private channel opens just for you and our team.',
    'Aşağıdan bir konu seç ve kısa formu doldur. Sadece senin ve ekibin görebileceği özel bir kanal açılır.',
    'Aşağıdan mövzu seç və qısa formu doldur. Yalnız sənin və komandanın görə biləcəyi xüsusi kanal açılır.',
  ),
  panel_footer: L('Tickets are private between you and our team.', 'Ticketlar sadece senin ve ekibin arasında kalır.', 'Ticketlər yalnız səninlə komanda arasında qalır.'),
  not_ready: L('The ticket system is not set up yet. Please tell an admin.', 'Ticket sistemi henüz kurulmamış. Lütfen bir yöneticiye haber ver.', 'Ticket sistemi hələ qurulmayıb. Zəhmət olmasa adminə bildir.'),
  stale_button: L('This button is out of date. Please ask an admin to refresh the panel (`/ticket panel send`).', 'Bu buton eskimiş. Lütfen bir yöneticiden paneli yenilemesini iste (`/ticket panel send`).'),
  error: L('❌ Something went wrong. Please try again.', '❌ Bir hata oluştu. Lütfen tekrar dene.', '❌ Xəta baş verdi. Yenidən cəhd et.'),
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
  b_claim: L('Claim', 'Üstlen', 'Üstlən'),
  b_unclaim: L('Release', 'Bırak', 'Burax'),
  b_close: L('Close', 'Kapat', 'Bağla'),
  b_prio: L('Priority', 'Öncelik', 'Prioritet'),
  staff_only: L('🔒 Only the support team can do this.', '🔒 Bunu sadece destek ekibi yapabilir.', '🔒 Bunu yalnız dəstək komandası edə bilər.'),
  claimed_by_other: L('{user} is already handling this ticket.', 'Bu ticket ile {user} ilgileniyor.', 'Bu ticketlə {user} maraqlanır.'),
  claimed_msg: L('🙋 {user} is now handling this ticket.', '🙋 {user} bu ticket ile ilgilenecek.', '🙋 {user} bu ticketlə maraqlanacaq.'),
  unclaimed_msg: L('{user} released this ticket.', '{user} ticket\'ı bıraktı.', '{user} ticketi buraxdı.'),
  close_title: L('Close ticket', 'Ticket\'ı kapat', 'Ticketi bağla'),
  close_reason: L('Reason (optional)', 'Sebep (isteğe bağlı)', 'Səbəb (könüllü)'),
  closing: L('🔒 Closing in {s} seconds. A transcript is being saved.', '🔒 {s} saniye içinde kapanıyor. Konuşma kaydı alınıyor.', '🔒 {s} saniyəyə bağlanır. Yazışma qeydi alınır.'),
  closed_already: L('This ticket is already closed.', 'Bu ticket zaten kapalı.', 'Bu ticket artıq bağlıdır.'),
  not_ticket: L('This is not a ticket channel.', 'Burası bir ticket kanalı değil.', 'Bura ticket kanalı deyil.'),
  log_title: L('Ticket #{n} closed', 'Ticket #{n} kapandı', 'Ticket #{n} bağlandı'),
  dm_title: L('Your ticket #{n} was closed', 'Ticket #{n} kapandı', 'Ticket #{n} bağlandı'),
  dm_closed: L('Your ticket #{n} in **{guild}** was closed.', 'Ticket #{n} (**{guild}**) kapandı.', 'Ticket #{n} (**{guild}**) bağlandı.'),
  dm_transcript: L('The conversation is attached as an HTML file.', 'Konuşma kaydı HTML dosyası olarak ekte.', 'Yazışma qeydi HTML fayl kimi əlavə olunub.'),
  f_closed_by: L('Closed by', 'Kapatan', 'Bağlayan'),
  f_reason: L('Reason', 'Sebep', 'Səbəb'),
  f_duration: L('Duration', 'Süre', 'Müddət'),
  no_reason: L('No reason given', 'Sebep belirtilmedi', 'Səbəb göstərilmədi'),
  added: L('➕ {user} was added to this ticket.', '➕ {user} ticket\'a eklendi.', '➕ {user} ticketə əlavə edildi.'),
  removed: L('➖ {user} was removed from this ticket.', '➖ {user} ticket\'tan çıkarıldı.', '➖ {user} ticketdən çıxarıldı.'),
  cant_remove: L('You cannot remove the ticket owner or the support team.', 'Ticket sahibini veya destek ekibini çıkaramazsın.', 'Ticket sahibini və ya dəstək komandasını çıxara bilməzsən.'),
  admin_only: L('🔒 Only server admins can change the ticket settings.', '🔒 Ticket ayarlarını sadece sunucu yöneticileri değiştirebilir.', '🔒 Ticket ayarlarını yalnız server adminləri dəyişə bilər.'),
  /* setup */
  setup_done: L('✅ **The ticket system is ready!**', '✅ **Ticket sistemi hazır!**', '✅ **Ticket sistemi hazırdır!**'),
  setup_panel_new: L('📌 Panel posted in {channel}', '📌 Panel {channel} kanalına gönderildi', '📌 Panel {channel} kanalına göndərildi'),
  setup_panel_upd: L('📌 Panel updated in {channel}', '📌 Panel {channel} kanalında güncellendi', '📌 Panel {channel} kanalında yeniləndi'),
  setup_cat_made: L('📁 Category: **{name}** (created, private)', '📁 Kategori: **{name}** (oluşturuldu, gizli)', '📁 Kateqoriya: **{name}** (yaradıldı, gizli)'),
  setup_cat_used: L('📁 Category: **{name}**', '📁 Kategori: **{name}**', '📁 Kateqoriya: **{name}**'),
  setup_log_made: L('📜 Log channel: {channel} (created, staff only)', '📜 Log kanalı: {channel} (oluşturuldu, sadece yetkililer)', '📜 Log kanalı: {channel} (yaradıldı, yalnız səlahiyyətlilər)'),
  setup_log_used: L('📜 Log channel: {channel}', '📜 Log kanalı: {channel}', '📜 Log kanalı: {channel}'),
  setup_log_skip_perm: L('📜 Logs skipped: I could not create a log channel (I need **{perms}**). Closed tickets will not be logged until you run `/ticket setup` again or pass `log-channel`.', '📜 Log atlandı: log kanalı oluşturamadım (**{perms}** yetkisi gerekir). `/ticket setup` komutunu tekrar çalıştırana veya `log-channel` verene kadar kapanan ticketlar loglanmaz.'),
  setup_log_skip_err: L('📜 Logs skipped: creating the log channel failed ({err}). Pass `log-channel` to pick one yourself.', '📜 Log atlandı: log kanalı oluşturulamadı ({err}). Kendin seçmek için `log-channel` ver.'),
  setup_staff: L('👥 Support roles: {roles}', '👥 Yetkili roller: {roles}', '👥 Dəstək rolları: {roles}'),
  setup_next: L('Everything works with the defaults. To make it yours: `/ticket panel edit`, `/ticket type add`, `/ticket welcome`, `/ticket settings`.', 'Her şey varsayılanlarla çalışır. Kendine göre ayarlamak için: `/ticket panel edit`, `/ticket type add`, `/ticket welcome`, `/ticket settings`.'),
  setup_no_staff: L('⚠️ No support role yet. Add one with `/ticket staff add`, otherwise only admins can see tickets (and members cannot open any).', '⚠️ Henüz yetkili rol yok. `/ticket staff add` ile ekle, yoksa ticketları sadece yöneticiler görür (ve kimse ticket açamaz).', '⚠️ Hələ dəstək rolu yoxdur. `/ticket staff add` ilə əlavə et, yoxsa ticketləri yalnız adminlər görür (və heç kim ticket aça bilməz).'),
  setup_bad_perm: L('⚠️ I am missing permissions: {perms}', '⚠️ Eksik yetkilerim var: {perms}', '⚠️ İcazələrim çatışmır: {perms}'),
  setup_perm_create: L('❌ I need these permissions to create the ticket category: **{perms}**. Give them to my role, or pick an existing category with the `category` option, then run `/ticket setup` again.', '❌ Ticket kategorisini oluşturmak için şu yetkiler gerekli: **{perms}**. Rolüme ver ya da `category` seçeneğiyle mevcut bir kategori seç, sonra `/ticket setup` komutunu tekrar çalıştır.'),
  setup_perm_panel: L('❌ I cannot post the panel in {channel}: I am missing **{perms}** there.', '❌ Paneli {channel} kanalına gönderemem: orada **{perms}** yetkim yok.'),
  setup_fail: L('❌ Setup failed: {err}', '❌ Kurulum başarısız: {err}'),
  setup_cat_fail: L('❌ I could not create the category: {err}. Check my permissions (Manage Channels, Manage Roles) or pick one with the `category` option.', '❌ Kategoriyi oluşturamadım: {err}. Yetkilerimi (Kanalları Yönet, Rolleri Yönet) kontrol et ya da `category` seçeneğiyle bir tane seç.'),
  /* staff / status / stats */
  staff_added: L('✅ {role} can now see and handle tickets.', '✅ {role} artık ticketları görebilir ve yönetebilir.', '✅ {role} artıq ticketləri görə və idarə edə bilər.'),
  staff_exists: L('{role} is already a support role.', '{role} zaten yetkili rol.', '{role} artıq dəstək rolu.'),
  staff_removed: L('✅ {role} is no longer a support role.', '✅ {role} artık yetkili rol değil.', '✅ {role} artıq dəstək rolu deyil.'),
  staff_missing: L('{role} is not a support role.', '{role} yetkili rol değil.', '{role} dəstək rolu deyil.'),
  staff_list: L('Support roles: {roles}', 'Yetkili roller: {roles}', 'Dəstək rolları: {roles}'),
  staff_none: L('No support roles yet. Add one: `/ticket staff add`.', 'Henüz yetkili rol yok. Eklemek için: `/ticket staff add`.', 'Hələ dəstək rolu yoxdur. Əlavə et: `/ticket staff add`.'),
  status_title: L('Ticket system status', 'Ticket sistemi durumu', 'Ticket sisteminin vəziyyəti'),
  s_panel: L('Panel', 'Panel', 'Panel'),
  s_category: L('Category', 'Kategori', 'Kateqoriya'),
  s_log: L('Log channel', 'Log kanalı', 'Log kanalı'),
  s_staff: L('Support roles', 'Yetkili roller', 'Dəstək rolları'),
  s_limit: L('Max open per user', 'Kişi başı en fazla açık', 'İstifadəçi başına maksimum açıq'),
  s_open: L('Open tickets', 'Açık ticket', 'Açıq ticket'),
  s_types: L('Ticket types', 'Ticket türleri', 'Ticket növləri'),
  s_look: L('Panel look', 'Panel görünümü', 'Panel görünüşü'),
  s_welcome: L('Welcome message', 'Karşılama mesajı', 'Qarşılama mesajı'),
  s_rating_dm: L('Rating request (DM)', 'Puan isteği (DM)', 'Qiymət sorğusu (DM)'),
  s_transcript_dm: L('Transcript copy (DM)', 'Konuşma kaydı kopyası (DM)', 'Yazışma qeydi nüsxəsi (DM)'),
  s_auto: L('Auto-close', 'Otomatik kapama', 'Avtomatik bağlama'),
  s_bans: L('Blocked users', 'Engelli kullanıcı', 'Qadağan olunan istifadəçi'),
  s_rating: L('Average rating', 'Ortalama puan', 'Orta qiymət'),
  not_set: L('not set', 'ayarlanmadı', 'təyin edilməyib'),
  deleted: L('⚠️ deleted (run `/ticket setup`)', '⚠️ silinmiş (`/ticket setup` çalıştır)'),
  panel_msg_gone: L('⚠️ message missing (run `/ticket panel send`)', '⚠️ mesaj yok (`/ticket panel send` çalıştır)'),
  panel_not_posted: L('not posted yet (`/ticket panel send`)', 'henüz gönderilmedi (`/ticket panel send`)'),
  on: L('On', 'Açık', 'Açıq'),
  off: L('Off', 'Kapalı', 'Söndürülüb'),
  is_default: L('default', 'varsayılan', 'defolt'),
  is_custom: L('custom', 'özel', 'xüsusi'),
  types_default: L('{n} built-in (default)', '{n} yerleşik (varsayılan)'),
  types_custom: L('{n} custom', '{n} özel'),
  st_title: L('Ticket statistics', 'Ticket istatistikleri', 'Ticket statistikası'),
  st_total: L('Total', 'Toplam', 'Cəmi'),
  st_open: L('Open', 'Açık', 'Açıq'),
  st_closed: L('Closed', 'Kapalı', 'Bağlı'),
  st_top: L('Most active staff', 'En aktif yetkililer', 'Ən aktiv səlahiyyətlilər'),
  st_line: L('{user} — {n} ticket(s), {avg}', '{user} — {n} ticket, {avg}', '{user} — {n} ticket, {avg}'),
  /* priority */
  prio_none: L('Not set', 'Belirlenmedi', 'Təyin edilməyib'),
  prio_green: L('Low', 'Düşük', 'Aşağı'),
  prio_yellow: L('Medium', 'Orta', 'Orta'),
  prio_red: L('High', 'Acil', 'Təcili'),
  prio_clear: L('Clear priority', 'Önceliği temizle', 'Prioriteti təmizlə'),
  prio_d_green: L('Can wait', 'Beklemesi sorun değil', 'Gözləyə bilər'),
  prio_d_yellow: L('Normal speed', 'Normal hızda ilgilenilsin', 'Normal sürətlə maraqlanılsın'),
  prio_d_red: L('Needs attention now', 'Hemen ilgilenilmeli', 'Dərhal maraqlanmalıdır'),
  prio_d_none: L('No colour in the channel name', 'Kanal adında renk olmasın', 'Kanal adında rəng olmasın'),
  prio_pick: L('Pick the priority for this ticket:', 'Bu ticket için önceliği seç:', 'Bu ticket üçün prioriteti seç:'),
  prio_placeholder: L('Choose a priority…', 'Öncelik seç…', 'Prioritet seç…'),
  prio_done: L('✅ Priority set: {prio}', '✅ Öncelik ayarlandı: {prio}', '✅ Prioritet təyin edildi: {prio}'),
  /* rating / blacklist / auto-close */
  rate_desc: L('Your ticket #{n} in **{guild}** was closed. How was the support? Rate it with the stars below.', 'Ticket #{n} (**{guild}**) kapandı. Destek nasıldı? Aşağıdan yıldız vererek puanla.', 'Ticket #{n} (**{guild}**) bağlandı. Dəstək necə idi? Aşağıdan ulduz verərək qiymətləndir.'),
  rate_thanks: L('⭐ Thanks! You rated ticket #{n}: {stars}', '⭐ Teşekkürler! Ticket #{n} için puanın: {stars}', '⭐ Təşəkkürlər! Ticket #{n} üçün qiymətin: {stars}'),
  rate_already: L('You already rated this ticket.', 'Bu ticket\'ı zaten puanladın.', 'Bu ticketi artıq qiymətləndirmisən.'),
  rate_not_yours: L('Only the person who opened the ticket can rate it.', 'Bu ticket\'ı sadece açan kişi puanlayabilir.', 'Bu ticketi yalnız açan şəxs qiymətləndirə bilər.'),
  f_rating: L('Rating', 'Puan', 'Qiymət'),
  banned: L('You are blocked from opening tickets in this server. Please contact an admin.', 'Bu sunucuda ticket açman engellenmiş. Bir yöneticiyle iletişime geç.', 'Bu serverdə ticket açman qadağandır. Adminlə əlaqə saxla.'),
  ban_added: L('🚫 {user} can no longer open tickets.', '🚫 {user} artık ticket açamaz.', '🚫 {user} artıq ticket aça bilməz.'),
  ban_exists: L('{user} is already blocked.', '{user} zaten engelli.', '{user} artıq qadağandır.'),
  ban_removed: L('✅ {user} can open tickets again.', '✅ {user} yeniden ticket açabilir.', '✅ {user} yenidən ticket aça bilər.'),
  ban_missing: L('{user} is not blocked.', '{user} engelli değil.', '{user} qadağan olunmayıb.'),
  ban_self: L('You cannot block yourself or a bot.', 'Kendini veya bir botu engelleyemezsin.', 'Özünü və ya botu qadağan edə bilməzsən.'),
  ban_list: L('🚫 Blocked from tickets:\n{list}', '🚫 Ticket açması engellenenler:\n{list}', '🚫 Ticket açması qadağan olunanlar:\n{list}'),
  ban_none: L('Nobody is blocked.', 'Kimse engelli değil.', 'Heç kim qadağan olunmayıb.'),
  auto_warn: L('⏳ {user}, nobody has written here for {h} hours. This ticket closes automatically in about {left} hour(s) unless someone replies.', '⏳ {user}, {h} saattir buraya kimse yazmadı. Biri yazmazsa bu ticket yaklaşık {left} saat içinde otomatik kapanacak.', '⏳ {user}, {h} saatdır burada heç kim yazmayıb. Kimsə yazmasa bu ticket təxminən {left} saata avtomatik bağlanacaq.'),
  auto_reason: L('No activity for {h} hours', '{h} saat boyunca yazışma olmadı', '{h} saat ərzində yazışma olmadı'),
  auto_by: L('🤖 Auto-close', '🤖 Otomatik kapama', '🤖 Avtomatik bağlama'),
  auto_set: L('✅ Tickets now close automatically after {h} hours of silence.', '✅ Ticket\'lar artık {h} saat sessiz kalınca otomatik kapanacak.', '✅ Ticketlər artıq {h} saat səssiz qalanda avtomatik bağlanacaq.'),
  auto_off: L('✅ Automatic closing is off.', '✅ Otomatik kapama kapatıldı.', '✅ Avtomatik bağlama söndürüldü.'),
  /* panel customization */
  panel_modal_text: L('Edit panel text', 'Panel metnini düzenle'),
  panel_modal_style: L('Edit panel style', 'Panel stilini düzenle'),
  m_ptitle: L('Title (empty = default)', 'Başlık (boş = varsayılan)'),
  m_pdesc: L('Description (empty = default)', 'Açıklama (boş = varsayılan)'),
  m_pfooter: L('Footer (empty = default, - = none)', 'Alt yazı (boş = varsayılan, - = yok)'),
  m_pcolor: L('Color (hex, empty = default)', 'Renk (hex, boş = varsayılan)'),
  m_pimage: L('Image URL (https, empty = none)', 'Resim linki (https, boş = yok)'),
  m_pthumb: L('Thumbnail URL (https, empty = none)', 'Küçük resim linki (https, boş = yok)'),
  panel_saved: L('✅ Panel saved.', '✅ Panel kaydedildi.'),
  panel_updated: L('🔄 The panel message was updated.', '🔄 Panel mesajı güncellendi.'),
  panel_gone: L('⚠️ The panel message no longer exists. Run `/ticket panel send` to post it again.', '⚠️ Panel mesajı artık yok. Yeniden göndermek için `/ticket panel send` çalıştır.'),
  panel_none: L('ℹ️ The panel is not posted yet. Run `/ticket panel send` (or `/ticket setup`) to post it.', 'ℹ️ Panel henüz gönderilmedi. Göndermek için `/ticket panel send` (veya `/ticket setup`) çalıştır.'),
  panel_edit_fail: L('⚠️ I could not update the panel message: {err}', '⚠️ Panel mesajını güncelleyemedim: {err}'),
  panel_sent: L('✅ Panel posted in {channel}.', '✅ Panel {channel} kanalına gönderildi.'),
  panel_moved: L('✅ Panel posted in {channel} (the old one was removed).', '✅ Panel {channel} kanalına gönderildi (eskisi kaldırıldı).'),
  panel_not_ready: L('ℹ️ Tickets cannot be opened until you run `/ticket setup` (and add a support role).', 'ℹ️ `/ticket setup` çalıştırılana (ve bir yetkili rol eklenene) kadar ticket açılamaz.'),
  /* errors for admin input */
  err_title: L('The title can be at most {max} characters.', 'Başlık en fazla {max} karakter olabilir.'),
  err_description: L('The description can be at most {max} characters.', 'Açıklama en fazla {max} karakter olabilir.'),
  err_footer: L('The footer can be at most {max} characters.', 'Alt yazı en fazla {max} karakter olabilir.'),
  err_color: L('That is not a valid color. Use a hex code like `#5865F2`.', 'Geçerli bir renk değil. `#5865F2` gibi bir hex kodu kullan.'),
  err_url: L('That is not a valid link. It must be a full `https://` address (max {max} characters).', 'Geçerli bir link değil. Tam bir `https://` adresi olmalı (en fazla {max} karakter).'),
  err_name: L('The name must be 1–{max} characters.', 'Ad 1–{max} karakter olmalı.'),
  err_name_dup: L('Another type is already called **{name}**.', 'Başka bir tür zaten **{name}** adını taşıyor.'),
  err_emoji: L('That is not a valid emoji. Use a single Unicode emoji (like 🎫) or a custom one like `<:name:123456789012345678>`.', 'Geçerli bir emoji değil. Tek bir Unicode emoji (🎫 gibi) ya da `<:ad:123456789012345678>` biçiminde özel emoji kullan.'),
  err_emoji_unknown: L('I cannot use that custom emoji: it must be from a server I am in.', 'Bu özel emojiyi kullanamam: içinde bulunduğum bir sunucudan olmalı.'),
  err_desc: L('The short description can be at most {max} characters.', 'Kısa açıklama en fazla {max} karakter olabilir.'),
  err_welcome: L('The welcome message can be at most {max} characters.', 'Karşılama mesajı en fazla {max} karakter olabilir.'),
  err_q_many: L('A type can have at most {max} questions.', 'Bir türde en fazla {max} soru olabilir.'),
  err_q_empty: L('Question {n} is empty.', '{n}. soru boş.'),
  err_q_long: L('Question {n} is longer than {max} characters (Discord limit for form labels).', '{n}. soru {max} karakterden uzun (Discord form etiketi sınırı).'),
  nothing_saved: L('Nothing was saved. Your input, so you can copy it back:', 'Hiçbir şey kaydedilmedi. Girdiğin metin, geri kopyalayabilmen için:'),
  /* ticket types */
  type_list_title: L('Ticket types', 'Ticket türleri'),
  type_list_default: L('These are the built-in defaults (they follow the server language). Add, edit or remove a type to make the list yours.', 'Bunlar yerleşik varsayılanlar (sunucu diline uyar). Listeyi kendine göre yapmak için tür ekle, düzenle veya kaldır.'),
  type_list_custom: L('Custom list. `/ticket type reset` brings back the built-in defaults.', 'Özel liste. `/ticket type reset` yerleşik varsayılanları geri getirir.'),
  q_count: L('{n} question(s)', '{n} soru'),
  q_none: L('no form', 'form yok'),
  type_modal_add: L('Add ticket type', 'Ticket türü ekle'),
  type_modal_edit: L('Edit ticket type', 'Ticket türünü düzenle'),
  m_name: L('Name', 'Ad'),
  m_emoji: L('Emoji (optional)', 'Emoji (isteğe bağlı)'),
  m_desc: L('Short description (optional)', 'Kısa açıklama (isteğe bağlı)'),
  m_questions: L('Form questions (max 5, one per line)', 'Form soruları (en fazla 5, satır başına bir)'),
  m_questions_ph: L('One per line. Add [long] and/or [optional] at the end. Empty = no form.', 'Satır başına bir soru. Sona [long] ve/veya [optional] ekle. Boş = form yok.'),
  m_welcome_type: L('Welcome message (optional)', 'Karşılama mesajı (isteğe bağlı)'),
  m_welcome_type_ph: L('Replaces the global welcome. {user} {type} {number} {staff}', 'Genel karşılamanın yerine geçer. {user} {type} {number} {staff}'),
  type_max: L('You can have at most {max} ticket types. Remove one first.', 'En fazla {max} ticket türün olabilir. Önce birini kaldır.'),
  type_last: L('You need at least one ticket type, so the last one cannot be removed. Add another first, or use `/ticket type reset`.', 'En az bir ticket türü olmalı, bu yüzden sonuncu kaldırılamaz. Önce başka bir tane ekle ya da `/ticket type reset` kullan.'),
  type_not_found: L('I could not find that ticket type. See `/ticket type list`.', 'Bu ticket türünü bulamadım. `/ticket type list` komutuna bak.'),
  type_added: L('✅ Added {emoji}**{name}** (id `{id}`).', '✅ {emoji}**{name}** eklendi (id `{id}`).'),
  type_updated: L('✅ Updated {emoji}**{name}**.', '✅ {emoji}**{name}** güncellendi.'),
  type_removed: L('✅ Removed **{name}**. Existing tickets of this type are not affected.', '✅ **{name}** kaldırıldı. Bu türdeki mevcut ticketlar etkilenmez.'),
  type_remove_ask: L('Remove **{name}**? Existing tickets of this type are not affected.', '**{name}** kaldırılsın mı? Bu türdeki mevcut ticketlar etkilenmez.'),
  type_reset_ask: L('Go back to the built-in default types? Your {n} custom type(s) will be removed (existing tickets are not affected).', 'Yerleşik varsayılan türlere dönülsün mü? {n} özel türün kaldırılacak (mevcut ticketlar etkilenmez).'),
  type_reset_done: L('✅ The ticket types are back to the built-in defaults.', '✅ Ticket türleri yerleşik varsayılanlara döndü.'),
  type_reset_already: L('You are already using the built-in default types.', 'Zaten yerleşik varsayılan türleri kullanıyorsun.'),
  confirm_yes: L('Yes, do it', 'Evet, yap'),
  confirm_no: L('Cancel', 'Vazgeç'),
  cancelled: L('Cancelled. Nothing was changed.', 'Vazgeçildi. Hiçbir şey değişmedi.'),
  /* welcome message */
  welcome_modal: L('Welcome message', 'Karşılama mesajı'),
  m_welcome: L('Text: {user} {type} {number} {staff}', 'Metin: {user} {type} {number} {staff}'),
  welcome_saved: L('✅ Welcome message saved. Preview:', '✅ Karşılama mesajı kaydedildi. Önizleme:'),
  welcome_default: L('✅ The welcome message is back to the default.', '✅ Karşılama mesajı varsayılana döndü.'),
  welcome_help: L('Placeholders: `{user}` the opener, `{type}` the ticket type, `{number}` the ticket number, `{staff}` the support roles. Empty text = default.', 'Yer tutucular: `{user}` ticket sahibi, `{type}` ticket türü, `{number}` ticket numarası, `{staff}` yetkili roller. Boş metin = varsayılan.'),
  /* settings */
  settings_saved: L('✅ Settings saved.', '✅ Ayarlar kaydedildi.'),
  settings_title: L('Ticket settings', 'Ticket ayarları'),
  st_max: L('Max open tickets per user', 'Kişi başı en fazla açık ticket'),
  st_rating: L('Ask for a rating after closing (DM)', 'Kapanınca puan iste (DM)'),
  st_transcript: L('Send the opener a transcript copy (DM)', 'Ticket sahibine konuşma kaydını gönder (DM)'),
  st_hint: L('Change with `/ticket settings max-open|rating-dm|transcript-dm` and `/ticket autoclose`.', '`/ticket settings max-open|rating-dm|transcript-dm` ve `/ticket autoclose` ile değiştir.'),
};
const tt = (lang, key, p) => fill(pick(T[key], lang), p);

/* ------------------------------------------------------------------ limits + validation of admin input (pure, exported for tests) */
export const LIMITS = Object.freeze({
  title: 256, description: 2000, footer: 512, welcome: 1500, typeWelcome: 1000, typeName: 40, typeDesc: 80,
  label: 45, questions: 5, types: 10, url: 512, answerShort: 200, answerLong: 1000,
});
export const DEFAULT_COLOR = '#2b2d31';
const PANEL_FALLBACK_COLOR = 0x2b2d31; // Discord's dark embed background: the stripe looks transparent

// Single line: control chars, newlines and zero-width characters become spaces, runs of spaces collapse.
export const cleanLine = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/g, ' ').replace(/ {2,}/g, ' ').trim();
// Multi line text: keeps newlines, drops other control chars.
export const cleanText = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029\ufeff]/g, '').trim();
// @everyone / @here written by an admin never pings (allowedMentions already guarantees it; this makes the text harmless anywhere).
const defang = (s) => String(s).replace(/@(everyone|here)/gi, '@\u200b$1');

export function parseColor(input) {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(String(input ?? '').trim());
  return m ? `#${m[1].toLowerCase()}` : null;
}
const colorInt = (hex) => (parseColor(hex) ? parseInt(parseColor(hex).slice(1), 16) : PANEL_FALLBACK_COLOR);

// https only, a real host, no credentials, no whitespace. Returns the normalized URL or null.
export function parseHttpsUrl(input) {
  const s = String(input ?? '').trim();
  if (!s || s.length > LIMITS.url || /\s/.test(s)) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) return null;
  return u.href.length > LIMITS.url ? null : u.href;
}

const CUSTOM_EMOJI = /^<(a?):([A-Za-z0-9_]{2,32}):(\d{17,20})>$/;
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
// One Unicode emoji (flags and keycaps included) or a custom `<:name:id>` / `<a:name:id>`. Returns { custom, text, ... } or null.
export function parseEmoji(input) {
  const s = String(input ?? '').trim();
  if (!s) return null;
  const c = CUSTOM_EMOJI.exec(s);
  if (c) return { custom: true, animated: !!c[1], name: c[2], id: c[3], text: s };
  if ([...GRAPHEMES.segment(s)].length !== 1) return null;
  if (!/\p{Extended_Pictographic}|^\p{Regional_Indicator}{2}$|^[0-9#*]️?⃣$/u.test(s)) return null;
  return { custom: false, text: s };
}
// The emoji in the shape ButtonBuilder#setEmoji wants (null when there is none / it is invalid).
const buttonEmoji = (text) => { const e = parseEmoji(text); return e ? (e.custom ? { id: e.id, name: e.name, animated: e.animated } : e.text) : null; };
// Custom emoji cannot render in a modal title (plain text), unicode can.
const unicodeEmoji = (text) => { const e = parseEmoji(text); return e && !e.custom ? e.text : ''; };

const FOLD = { 'ı': 'i', 'ə': 'e', 'ł': 'l', 'ø': 'o', 'đ': 'd', 'ß': 'ss', 'æ': 'ae' };
// Type ids: only [a-z0-9-], at most 24 chars (so "-NN" suffixes still fit the 32 char id limit), never empty.
export function slugify(name) {
  const s = String(name ?? '').toLowerCase().replace(/[ıəłøđßæ]/g, (c) => FOLD[c]).normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '');
  return s || 'type';
}
export function uniqueTypeId(name, taken) {
  const base = slugify(name);
  const set = new Set(taken);
  if (!set.has(base)) return base;
  for (let n = 2; n < 1000; n++) if (!set.has(`${base}-${n}`)) return `${base}-${n}`;
  return `${base}-${Date.now().toString(36)}`;
}
export const isTypeId = (s) => typeof s === 'string' && /^[a-z0-9-]{1,32}$/.test(s);

// One question per line; optional trailing flags in brackets: [long] [optional] [long, optional].
export function parseQuestions(text) {
  const lines = cleanText(text).split('\n').map(cleanLine).filter(Boolean);
  if (lines.length > LIMITS.questions) return { error: 'q_many', max: LIMITS.questions };
  const questions = [];
  for (const [idx, line] of lines.entries()) {
    let label = line, long = false, required = true;
    const m = /^(.*?)\s*\[([^[\]]*)\]$/.exec(line);
    if (m) {
      const flags = m[2].toLowerCase().split(/[\s,/|]+/).filter(Boolean);
      if (flags.length && flags.every((f) => ['long', 'short', 'optional', 'required'].includes(f))) {
        label = m[1].trim(); long = flags.includes('long'); required = !flags.includes('optional');
      }
    }
    if (!label) return { error: 'q_empty', n: idx + 1 };
    if (label.length > LIMITS.label) return { error: 'q_long', n: idx + 1, max: LIMITS.label };
    questions.push({ label, long, required });
  }
  return { questions };
}
export const formatQuestions = (questions) => questions.map((q) => {
  const flags = [q.long ? 'long' : null, q.required === false ? 'optional' : null].filter(Boolean);
  return flags.length ? `${q.label} [${flags.join(', ')}]` : q.label;
}).join('\n');

// Validates the fields of the add/edit type modal. `others` = the other types (for the unique-name check).
export function parseTypeInput(raw, { others = [] } = {}) {
  const name = cleanLine(raw.name);
  if (!name || name.length > LIMITS.typeName) return { error: 'name', max: LIMITS.typeName };
  if (others.some((o) => o.name.toLowerCase() === name.toLowerCase())) return { error: 'name_dup', name };
  const emojiRaw = cleanLine(raw.emoji);
  let emoji = '';
  if (emojiRaw) { const e = parseEmoji(emojiRaw); if (!e) return { error: 'emoji' }; emoji = e.text; }
  const desc = cleanLine(raw.desc);
  if (desc.length > LIMITS.typeDesc) return { error: 'desc', max: LIMITS.typeDesc };
  const welcome = cleanText(raw.welcome);
  if (welcome.length > LIMITS.typeWelcome) return { error: 'welcome', max: LIMITS.typeWelcome };
  const q = parseQuestions(raw.questions);
  if (q.error) return q;
  return { value: { name, emoji, desc, welcome: welcome || null, questions: q.questions } };
}

// Panel text modal. `defaults` = the built-in texts in the server language: input equal to the default is stored as null,
// so the panel keeps following the language. Footer: '' = default, '-' = no footer (stored as '').
export function parsePanelText(raw, defaults) {
  const title = cleanLine(raw.title), description = cleanText(raw.description);
  let footer = cleanLine(raw.footer);
  if (title.length > LIMITS.title) return { error: 'title', max: LIMITS.title };
  if (description.length > LIMITS.description) return { error: 'description', max: LIMITS.description };
  if (footer.length > LIMITS.footer) return { error: 'footer', max: LIMITS.footer };
  footer = footer === '-' ? '' : footer === '' || footer === defaults.footer ? null : footer;
  return {
    value: {
      title: !title || title === defaults.title ? null : title,
      description: !description || description === defaults.description ? null : description,
      footer,
    },
  };
}
// Panel style modal: color (hex), image and thumbnail (https). Empty = default / none.
export function parsePanelStyle(raw) {
  const out = {};
  const color = cleanLine(raw.color);
  if (color) { const c = parseColor(color); if (!c) return { error: 'color' }; out.color = c === DEFAULT_COLOR ? null : c; } else out.color = null;
  for (const [k, v] of [['image', raw.image], ['thumbnail', raw.thumbnail]]) {
    const s = cleanLine(v);
    if (!s) { out[k] = null; continue; }
    const u = parseHttpsUrl(s);
    if (!u) return { error: 'url', max: LIMITS.url };
    out[k] = u;
  }
  return { value: out };
}

/* ------------------------------------------------------------------ ticket types: stored / rendered / looked up */
// A rendered type has only plain strings: { id, emoji, name, desc, welcome, questions: [{ label, long, required }] }.
// Built-in types hold L() objects and are rendered in the server language; custom types are stored already plain.
export function renderType(t, lang) {
  const s = (v) => (typeof v === 'string' ? v : v ? pick(v, lang) : '');
  return {
    id: t.id, emoji: t.emoji || '', name: s(t.name), desc: s(t.desc), welcome: t.welcome || null,
    questions: (t.questions || []).map((q) => ({ label: s(q.label), long: !!q.long, required: q.required !== false })),
  };
}
// The types a server currently offers (its own list, or the built-in defaults).
export const resolveTypes = (cfg, lang) => (cfg?.types?.length ? cfg.types : DEFAULT_TYPES).map((t) => renderType(t, lang));
// A type for a ticket that already exists: current list -> built-in defaults -> the first version's types -> the raw id.
export function findType(cfg, id, lang) {
  const cur = resolveTypes(cfg, lang).find((t) => t.id === id);
  if (cur) return cur;
  const old = DEFAULT_TYPES.find((t) => t.id === id) || LEGACY_TYPES.find((t) => t.id === id);
  return old ? renderType(old, lang) : { id: String(id), emoji: '🎫', name: String(id), desc: '', welcome: null, questions: [] };
}
// The type a panel button / form may open: the current list; servers that never customized it also keep honouring
// the buttons of a panel posted by the first version (review, shop, ...) until the panel is refreshed.
export function openableType(cfg, id, lang) {
  const cur = resolveTypes(cfg, lang).find((t) => t.id === id);
  if (cur) return cur;
  if (!cfg?.types?.length) { const old = LEGACY_TYPES.find((t) => t.id === id); if (old) return renderType(old, lang); }
  return null;
}
// Reads the types stored in the database; anything malformed is dropped, an empty result means "use the defaults".
export function normalizeTypes(raw) {
  let data = raw;
  if (typeof raw === 'string') { try { data = JSON.parse(raw); } catch { return null; } }
  if (!Array.isArray(data)) return null;
  const seen = new Set(), out = [];
  for (const t of data.slice(0, LIMITS.types)) {
    if (!t || !isTypeId(t.id) || seen.has(t.id)) continue;
    const name = cleanLine(t.name).slice(0, LIMITS.typeName);
    if (!name) continue;
    const questions = (Array.isArray(t.questions) ? t.questions : []).slice(0, LIMITS.questions)
      .map((q) => ({ label: cleanLine(q?.label).slice(0, LIMITS.label), long: !!q?.long, required: q?.required !== false })).filter((q) => q.label);
    seen.add(t.id);
    out.push({
      id: t.id, emoji: parseEmoji(t.emoji)?.text || '', name, desc: cleanLine(t.desc).slice(0, LIMITS.typeDesc),
      welcome: cleanText(t.welcome).slice(0, LIMITS.typeWelcome) || null, questions,
    });
  }
  return out.length ? out : null;
}

// The welcome text of a ticket: the type's own message -> the server's message -> the built-in note.
export function renderWelcome({ cfg, type, ticket, staffRoleIds = [], lang }) {
  const raw = type.welcome ?? cfg.welcomeMessage ?? null;
  if (raw == null) return pick(T.welcome_note, lang);
  return defang(fill(raw, {
    user: `<@${ticket.openerId}>`, type: type.name, number: String(ticket.number), staff: staffRoleIds.map((r) => `<@&${r}>`).join(' '),
  })).slice(0, 4000);
}

// Everything the panel shows, defaults resolved in the server language.
export function effectivePanel(cfg, lang) {
  return {
    title: cfg.panelTitle ?? pick(T.panel_title, lang),
    description: cfg.panelDescription ?? pick(T.panel_desc, lang),
    footer: cfg.panelFooter == null ? pick(T.panel_footer, lang) : cfg.panelFooter, // '' = hidden by the admin
    color: cfg.panelColor ? colorInt(cfg.panelColor) : PANEL_FALLBACK_COLOR,
    image: cfg.panelImage || null,
    thumbnail: cfg.panelThumbnail || null,
  };
}

// Embed field values are limited to 1024 characters: split a list of lines into chunks.
export function chunkLines(lines, max = 1000) {
  const out = [];
  let cur = '';
  for (const l of lines) {
    if (cur && cur.length + l.length + 1 > max) { out.push(cur); cur = ''; }
    cur += (cur ? '\n' : '') + l;
  }
  if (cur) out.push(cur);
  return out;
}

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
// The "Tickets" category created by /ticket setup: @everyone cannot see it, the bot and the support roles can.
export function categoryOverwrites({ guildId, botId, staffRoleIds = [] }) {
  return [
    { id: guildId, deny: [P.ViewChannel] },
    { id: botId, allow: [...VIEW, P.ManageChannels, P.ManageMessages] },
    ...staffRoleIds.map((id) => ({ id, allow: [P.ViewChannel] })),
  ];
}
// The "ticket-logs" channel created by /ticket setup: staff can read it but not write in it.
export function logOverwrites({ guildId, botId, staffRoleIds = [] }) {
  return [
    { id: guildId, deny: [P.ViewChannel] },
    { id: botId, allow: [...VIEW, P.ManageChannels, P.ManageMessages] },
    ...staffRoleIds.map((id) => ({ id, allow: [P.ViewChannel, P.ReadMessageHistory], deny: [P.SendMessages] })),
  ];
}

export function formatDuration(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

export const PRIORITIES = ['green', 'yellow', 'red'];
const PRIO_EMOJI = { green: '🟢', yellow: '🟡', red: '🔴' };
const PRIO_COLOR = { none: 0x2b2d31, green: 0x22c55e, yellow: 0xeab308, red: 0xef4444 };
export const normalizePriority = (p) => (p === 'urgent' ? 'red' : PRIORITIES.includes(p) ? p : 'none');
const prioLabel = (p, lang) => (PRIO_EMOJI[p] ? `${PRIO_EMOJI[p]} ${pick(T[`prio_${p}`], lang)}` : `⚪ ${pick(T.prio_none, lang)}`);

// "🔴-ticket-0042-ali" for a red ticket, plain "ticket-0042-ali" when no priority is set.
export function withPriorityEmoji(name, priority) {
  const base = String(name).replace(/^(?:🟢|🟡|🔴)-/u, '');
  return PRIO_EMOJI[priority] ? `${PRIO_EMOJI[priority]}-${base}`.slice(0, 100) : base;
}

export const snowflakeTime = (id) => Number((BigInt(id) >> 22n) + 1420070400000n);
const stars = (n) => `${'⭐'.repeat(n)} (${n}/5)`;
const fmtAvg = (v) => (v == null ? '—' : `⭐ ${v.toFixed(1)}`);

const TR_LABELS = {
  en: { ticket: 'Ticket', messages: 'messages' },
  tr: { ticket: 'Ticket', messages: 'mesaj' },
  az: { ticket: 'Ticket', messages: 'mesaj' },
};
export function renderTranscript({ guildName, ticket, typeName, messages, lang = 'en' }) {
  const lb = TR_LABELS[lang] || TR_LABELS.en;
  const rows = messages.map((m) => {
    const when = new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 19);
    const att = (m.attachments || []).map((a) => `<div class="att">📎 <a href="${esc(a.url)}">${esc(a.name)}</a></div>`).join('');
    const emb = (m.embeds || []).map((e) => `<div class="emb"><b>${esc(e.title || '')}</b> ${esc(e.description || '')}</div>`).join('');
    return `<div class="m${m.bot ? ' bot' : ''}"><div class="h"><span class="a">${esc(m.authorTag)}</span> <span class="t">${when} UTC</span></div><div class="c">${esc(m.content).replace(/\n/g, '<br>')}</div>${att}${emb}</div>`;
  }).join('\n');
  return `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${lb.ticket} #${ticket.number}</title>
<style>body{background:#1e1f22;color:#dbdee1;font:15px/1.45 system-ui,sans-serif;margin:0;padding:16px}h1{font-size:20px;margin:0 0 4px}.meta{color:#949ba4;margin-bottom:16px}.m{padding:8px 10px;border-radius:6px;margin-bottom:4px}.m:hover{background:#2b2d31}.a{font-weight:600;color:#fff}.bot .a{color:#a78bfa}.t{color:#949ba4;font-size:12px;margin-left:6px}.c{margin-top:2px;word-break:break-word}.att,.emb{margin-top:4px;font-size:13px;color:#b5bac1}a{color:#7eb6ff}</style></head><body>
<h1>${lb.ticket} #${ticket.number} — ${esc(typeName)}</h1><div class="meta">${esc(guildName)} • ${new Date(ticket.createdAt).toISOString().slice(0, 16).replace('T', ' ')} UTC • ${messages.length} ${lb.messages}</div>
${rows}
</body></html>`;
}

/* ------------------------------------------------------------------ storage (Postgres via Bun SQL) */
export function pgStore(E) {
  const num = (v) => (v == null ? null : Number(v));
  const toTicket = (r) => !r ? null : ({
    id: r.id, guildId: r.guild_id, number: r.number, channelId: r.channel_id, openerId: r.opener_id, type: r.type, status: r.status,
    claimedBy: r.claimed_by, priority: normalizePriority(r.priority), answers: r.answers ? JSON.parse(r.answers) : [], createdAt: num(r.created_at),
    rating: num(r.rating), logChannelId: r.log_channel_id || null, logMessageId: r.log_message_id || null,
    warnMsgId: r.warn_msg_id || null, warnedAt: num(r.warned_at), lastActivity: num(r.last_activity),
    autoCloseHours: r.auto_close_hours == null ? undefined : Number(r.auto_close_hours),
  });
  return {
    async init() {
      await E`CREATE TABLE IF NOT EXISTS ticket_config (
        guild_id TEXT PRIMARY KEY, category_id TEXT, log_channel_id TEXT, panel_channel_id TEXT, panel_message_id TEXT,
        staff_roles TEXT NOT NULL DEFAULT '', max_open INTEGER NOT NULL DEFAULT 2, counter INTEGER NOT NULL DEFAULT 0)`;
      await E`CREATE TABLE IF NOT EXISTS tickets (
        id SERIAL PRIMARY KEY, guild_id TEXT NOT NULL, number INTEGER NOT NULL, channel_id TEXT NOT NULL, opener_id TEXT NOT NULL,
        type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', claimed_by TEXT, priority TEXT NOT NULL DEFAULT 'none',
        answers TEXT, close_reason TEXT, closed_by TEXT, created_at BIGINT NOT NULL, closed_at BIGINT)`;
      await E`CREATE INDEX IF NOT EXISTS tickets_channel_idx ON tickets (channel_id)`;
      await E`CREATE INDEX IF NOT EXISTS tickets_open_idx ON tickets (guild_id, opener_id, status)`;
      // phase 2 columns (safe to run on a database that already has phase 1)
      await E`ALTER TABLE ticket_config ADD COLUMN IF NOT EXISTS auto_close_hours INTEGER NOT NULL DEFAULT 48`;
      await E`ALTER TABLE tickets ADD COLUMN IF NOT EXISTS rating INTEGER`;
      await E`ALTER TABLE tickets ADD COLUMN IF NOT EXISTS log_channel_id TEXT`;
      await E`ALTER TABLE tickets ADD COLUMN IF NOT EXISTS log_message_id TEXT`;
      await E`ALTER TABLE tickets ADD COLUMN IF NOT EXISTS warn_msg_id TEXT`;
      await E`ALTER TABLE tickets ADD COLUMN IF NOT EXISTS warned_at BIGINT`;
      await E`ALTER TABLE tickets ADD COLUMN IF NOT EXISTS last_activity BIGINT`;
      // global / customizable version: every new column is nullable, NULL = "use the built-in default"
      await E`ALTER TABLE ticket_config
        ADD COLUMN IF NOT EXISTS panel_title TEXT, ADD COLUMN IF NOT EXISTS panel_description TEXT, ADD COLUMN IF NOT EXISTS panel_footer TEXT,
        ADD COLUMN IF NOT EXISTS panel_color TEXT, ADD COLUMN IF NOT EXISTS panel_image TEXT, ADD COLUMN IF NOT EXISTS panel_thumbnail TEXT,
        ADD COLUMN IF NOT EXISTS welcome_message TEXT, ADD COLUMN IF NOT EXISTS types_json TEXT,
        ADD COLUMN IF NOT EXISTS rating_dm BOOLEAN, ADD COLUMN IF NOT EXISTS transcript_dm BOOLEAN`;
      await E`CREATE TABLE IF NOT EXISTS ticket_bans (
        guild_id TEXT NOT NULL, user_id TEXT NOT NULL, reason TEXT, banned_by TEXT, created_at BIGINT NOT NULL,
        PRIMARY KEY (guild_id, user_id))`;
    },
    async getConfig(gid) {
      const [r] = await E`SELECT * FROM ticket_config WHERE guild_id = ${gid}`;
      return {
        categoryId: r?.category_id || null, logChannelId: r?.log_channel_id || null, panelChannelId: r?.panel_channel_id || null,
        panelMessageId: r?.panel_message_id || null, staffRoles: (r?.staff_roles || '').split(',').filter(Boolean), maxOpen: r?.max_open ?? 2,
        autoCloseHours: r?.auto_close_hours ?? 48,
        panelTitle: r?.panel_title ?? null, panelDescription: r?.panel_description ?? null, panelFooter: r?.panel_footer ?? null,
        panelColor: r?.panel_color ?? null, panelImage: r?.panel_image ?? null, panelThumbnail: r?.panel_thumbnail ?? null,
        welcomeMessage: r?.welcome_message ?? null, types: normalizeTypes(r?.types_json),
        ratingDm: r?.rating_dm ?? null, transcriptDm: r?.transcript_dm ?? null,
      };
    },
    async saveSetup(gid, { categoryId, logChannelId, panelChannelId, panelMessageId, maxOpen }) {
      await E`INSERT INTO ticket_config (guild_id, category_id, log_channel_id, panel_channel_id, panel_message_id, max_open)
        VALUES (${gid}, ${categoryId}, ${logChannelId}, ${panelChannelId}, ${panelMessageId}, ${maxOpen})
        ON CONFLICT (guild_id) DO UPDATE SET category_id = EXCLUDED.category_id, log_channel_id = EXCLUDED.log_channel_id,
          panel_channel_id = EXCLUDED.panel_channel_id, panel_message_id = EXCLUDED.panel_message_id, max_open = EXCLUDED.max_open`;
    },
    async setPanelMessage(gid, channelId, messageId) {
      await E`INSERT INTO ticket_config (guild_id, panel_channel_id, panel_message_id) VALUES (${gid}, ${channelId}, ${messageId})
        ON CONFLICT (guild_id) DO UPDATE SET panel_channel_id = EXCLUDED.panel_channel_id, panel_message_id = EXCLUDED.panel_message_id`;
    },
    // All six panel look values at once (null = default; footer '' = hidden).
    async setPanelStyle(gid, s) {
      const v = [s.title ?? null, s.description ?? null, s.footer ?? null, s.color ?? null, s.image ?? null, s.thumbnail ?? null];
      await E`INSERT INTO ticket_config (guild_id, panel_title, panel_description, panel_footer, panel_color, panel_image, panel_thumbnail)
        VALUES (${gid}, ${v[0]}, ${v[1]}, ${v[2]}, ${v[3]}, ${v[4]}, ${v[5]})
        ON CONFLICT (guild_id) DO UPDATE SET panel_title = EXCLUDED.panel_title, panel_description = EXCLUDED.panel_description,
          panel_footer = EXCLUDED.panel_footer, panel_color = EXCLUDED.panel_color, panel_image = EXCLUDED.panel_image,
          panel_thumbnail = EXCLUDED.panel_thumbnail`;
    },
    async setWelcome(gid, text) {
      await E`INSERT INTO ticket_config (guild_id, welcome_message) VALUES (${gid}, ${text ?? null})
        ON CONFLICT (guild_id) DO UPDATE SET welcome_message = EXCLUDED.welcome_message`;
    },
    // null = back to the built-in default types
    async setTypes(gid, types) {
      const json = types ? JSON.stringify(types) : null;
      await E`INSERT INTO ticket_config (guild_id, types_json) VALUES (${gid}, ${json})
        ON CONFLICT (guild_id) DO UPDATE SET types_json = EXCLUDED.types_json`;
    },
    async setOptions(gid, { maxOpen, ratingDm, transcriptDm }) {
      await E`INSERT INTO ticket_config (guild_id, max_open, rating_dm, transcript_dm) VALUES (${gid}, ${maxOpen}, ${ratingDm ?? null}, ${transcriptDm ?? null})
        ON CONFLICT (guild_id) DO UPDATE SET max_open = EXCLUDED.max_open, rating_dm = EXCLUDED.rating_dm, transcript_dm = EXCLUDED.transcript_dm`;
    },
    async setStaff(gid, roles) {
      const v = roles.join(',');
      await E`INSERT INTO ticket_config (guild_id, staff_roles) VALUES (${gid}, ${v})
        ON CONFLICT (guild_id) DO UPDATE SET staff_roles = EXCLUDED.staff_roles`;
    },
    async setAutoClose(gid, hours) {
      await E`INSERT INTO ticket_config (guild_id, auto_close_hours) VALUES (${gid}, ${hours})
        ON CONFLICT (guild_id) DO UPDATE SET auto_close_hours = EXCLUDED.auto_close_hours`;
    },
    async nextNumber(gid) {
      const [r] = await E`INSERT INTO ticket_config (guild_id, counter) VALUES (${gid}, 1)
        ON CONFLICT (guild_id) DO UPDATE SET counter = ticket_config.counter + 1 RETURNING counter`;
      return Number(r.counter);
    },
    async create(t) {
      const [r] = await E`INSERT INTO tickets (guild_id, number, channel_id, opener_id, type, priority, answers, created_at)
        VALUES (${t.guildId}, ${t.number}, ${t.channelId}, ${t.openerId}, ${t.type}, 'none', ${JSON.stringify(t.answers)}, ${t.createdAt}) RETURNING *`;
      return toTicket(r);
    },
    async byChannel(channelId) {
      const [r] = await E`SELECT * FROM tickets WHERE channel_id = ${channelId} ORDER BY id DESC LIMIT 1`;
      return toTicket(r);
    },
    async byId(id) {
      const [r] = await E`SELECT * FROM tickets WHERE id = ${id}`;
      return toTicket(r);
    },
    async openOf(gid, userId) {
      return (await E`SELECT * FROM tickets WHERE guild_id = ${gid} AND opener_id = ${userId} AND status = 'open'`).map(toTicket);
    },
    async countOpen(gid) {
      const [r] = await E`SELECT COUNT(*)::int AS n FROM tickets WHERE guild_id = ${gid} AND status = 'open'`;
      return r.n;
    },
    async openForSweep() {
      return (await E`SELECT t.*, c.auto_close_hours FROM tickets t LEFT JOIN ticket_config c ON c.guild_id = t.guild_id WHERE t.status = 'open'`).map(toTicket);
    },
    async setClaim(channelId, userId) { await E`UPDATE tickets SET claimed_by = ${userId} WHERE channel_id = ${channelId} AND status = 'open'`; },
    async setPriority(channelId, p) { await E`UPDATE tickets SET priority = ${p} WHERE channel_id = ${channelId} AND status = 'open'`; },
    async setWarn(channelId, msgId, warnedAt, lastActivity) {
      await E`UPDATE tickets SET warn_msg_id = ${msgId}, warned_at = ${warnedAt}, last_activity = ${lastActivity} WHERE channel_id = ${channelId} AND status = 'open'`;
    },
    async setLog(id, channelId, messageId) { await E`UPDATE tickets SET log_channel_id = ${channelId}, log_message_id = ${messageId} WHERE id = ${id}`; },
    // Returns the ticket only when this call stored the rating (a rating can be given once).
    async setRating(id, n) {
      const [r] = await E`UPDATE tickets SET rating = ${n} WHERE id = ${id} AND status = 'closed' AND rating IS NULL RETURNING *`;
      return toTicket(r);
    },
    // Returns the ticket only for the caller that actually flipped it to closed (so a double click closes once).
    async close(channelId, by, reason) {
      const [r] = await E`UPDATE tickets SET status = 'closed', closed_by = ${by}, close_reason = ${reason}, closed_at = ${Date.now()}
        WHERE channel_id = ${channelId} AND status = 'open' RETURNING *`;
      return toTicket(r);
    },
    async stats(gid) {
      const [r] = await E`SELECT COUNT(*)::int AS total, (COUNT(*) FILTER (WHERE status = 'open'))::int AS open,
        COUNT(rating)::int AS rated, AVG(rating)::float AS avg FROM tickets WHERE guild_id = ${gid}`;
      const staff = await E`SELECT claimed_by, COUNT(*)::int AS n, AVG(rating)::float AS avg FROM tickets
        WHERE guild_id = ${gid} AND claimed_by IS NOT NULL GROUP BY claimed_by ORDER BY n DESC LIMIT 5`;
      return {
        total: r.total, open: r.open, closed: r.total - r.open, rated: r.rated, avg: num(r.avg),
        staff: staff.map((x) => ({ id: x.claimed_by, count: x.n, avg: num(x.avg) })),
      };
    },
    async isBanned(gid, userId) {
      const r = await E`SELECT 1 AS x FROM ticket_bans WHERE guild_id = ${gid} AND user_id = ${userId}`;
      return r.length > 0;
    },
    async ban(gid, userId, reason, by) {
      const r = await E`INSERT INTO ticket_bans (guild_id, user_id, reason, banned_by, created_at) VALUES (${gid}, ${userId}, ${reason}, ${by}, ${Date.now()})
        ON CONFLICT (guild_id, user_id) DO NOTHING RETURNING user_id`;
      return r.length > 0;
    },
    async unban(gid, userId) {
      const r = await E`DELETE FROM ticket_bans WHERE guild_id = ${gid} AND user_id = ${userId} RETURNING user_id`;
      return r.length > 0;
    },
    async listBans(gid) {
      return (await E`SELECT user_id, reason, created_at FROM ticket_bans WHERE guild_id = ${gid} ORDER BY created_at DESC LIMIT 25`)
        .map((r) => ({ userId: r.user_id, reason: r.reason || null, createdAt: num(r.created_at) }));
    },
    async countBans(gid) {
      const [r] = await E`SELECT COUNT(*)::int AS n FROM ticket_bans WHERE guild_id = ${gid}`;
      return r.n;
    },
  };
}

/* ------------------------------------------------------------------ install */
const DEFAULT_MAX_OPEN = 2;
const DEFAULT_AUTO_CLOSE = 48;
// Permission names for messages ("say exactly which permission is missing").
const PERM_NAMES = [
  ['Manage Channels', P.ManageChannels], ['Manage Roles', P.ManageRoles], ['Manage Messages', P.ManageMessages], ['View Channel', P.ViewChannel],
  ['Send Messages', P.SendMessages], ['Embed Links', P.EmbedLinks], ['Attach Files', P.AttachFiles], ['Read Message History', P.ReadMessageHistory],
  ['Add Reactions', P.AddReactions],
];
const PANEL_PERMS = PERM_NAMES.filter(([n]) => ['View Channel', 'Send Messages', 'Embed Links'].includes(n));
const CREATE_PERMS = PERM_NAMES.filter(([n]) => ['Manage Channels', 'Manage Roles'].includes(n));
const shortErr = (e) => String(e?.message || e || 'unknown error').slice(0, 200);

export async function install(G, { store: injected, sweepEvery = 10 * 60 * 1000 } = {}) {
  const { client } = G;
  const CLOSE_DELAY = 10; // seconds between "closing" and deleting the channel
  const HOUR = 3600 * 1000;
  const store = injected || pgStore(G.sql);
  await store.init();
  const owners = () => (Bun.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const cooldown = new Map();
  const warnedNoCategory = new Set();

  const getLang = async (gid) => {
    try { const l = await G.get(gid, 'language'); return ['en', 'tr', 'az'].includes(l) ? l : 'en'; } catch { return 'en'; }
  };
  const isAdmin = (i) => owners().includes(i.user.id) || i.memberPermissions?.has(P.ManageGuild) || i.memberPermissions?.has(P.Administrator);
  const isStaff = (i, cfg) => isAdmin(i) || cfg.staffRoles.some((r) => i.member?.roles?.cache?.has(r));
  // Replies that may echo admin-written text never ping anyone.
  const ephemeral = (content, extra = {}) => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] }, ...extra });
  const edit = (i, content, extra = {}) => i.editReply({ content, allowedMentions: { parse: [] }, ...extra });
  const defTag = (isDefault, lang) => (isDefault ? ` *(${pick(T.is_default, lang)})*` : '');
  const channelOf = async (guild, id) => (id ? guild.channels.cache.get(id) || await client.channels.fetch(id).catch(() => null) : null);
  const botMember = async (guild) => guild.members.me || await guild.members.fetchMe?.().catch(() => null) || null;
  // A missing-permission list for the bot: names only of what is really missing (unknown = assume fine).
  const missingPerms = (perms, has) => perms.filter(([, p]) => !has(p)).map(([n]) => n);
  const errorText = (lang, key, e) => tt(lang, `err_${key}`, e);

  /* ---- panel ---- */
  function panelPayload(cfg, lang) {
    const v = effectivePanel(cfg, lang);
    const types = resolveTypes(cfg, lang);
    const embed = new EmbedBuilder().setColor(v.color).setTitle(v.title.slice(0, LIMITS.title)).setDescription(v.description.slice(0, 4000));
    if (v.footer) embed.setFooter({ text: v.footer.slice(0, 2048) });
    if (v.image) embed.setImage(v.image);
    if (v.thumbnail) embed.setThumbnail(v.thumbnail);
    // the list of topics with their descriptions (only when at least one type has a description)
    if (types.some((t) => t.desc)) {
      const lines = types.map((t) => `${t.emoji ? `${t.emoji} ` : ''}**${t.name}**${t.desc ? ` — ${t.desc}` : ''}`);
      chunkLines(lines).forEach((value) => embed.addFields({ name: '\u200b', value }));
    }
    const btn = (t) => {
      const b = new ButtonBuilder().setCustomId(`tk:open:${t.id}`).setLabel(t.name.slice(0, 80)).setStyle(ButtonStyle.Secondary);
      const em = buttonEmoji(t.emoji);
      return em ? b.setEmoji(em) : b;
    };
    const perRow = types.length <= 5 ? types.length : Math.ceil(types.length / 2);
    const rows = [];
    for (let n = 0; n < types.length; n += perRow) rows.push(new ActionRowBuilder().addComponents(types.slice(n, n + perRow).map(btn)));
    return { embeds: [embed], components: rows };
  }

  async function fetchPanelMessage(guild, cfg) {
    if (!cfg.panelChannelId || !cfg.panelMessageId) return null;
    const channel = await channelOf(guild, cfg.panelChannelId);
    if (!channel?.messages?.fetch) return null;
    const message = await channel.messages.fetch(cfg.panelMessageId).catch(() => null);
    return message ? { channel, message } : null;
  }

  // Edits the stored panel message after a change. -> { state: 'none' | 'updated' | 'gone' | 'failed', error? }
  async function updatePanel(guild, cfg, lang) {
    if (!cfg.panelChannelId || !cfg.panelMessageId) return { state: 'none' };
    const found = await fetchPanelMessage(guild, cfg);
    if (!found) return { state: 'gone' };
    try { await found.message.edit(panelPayload(cfg, lang)); return { state: 'updated' }; } catch (e) { return { state: 'failed', error: shortErr(e) }; }
  }
  const panelNote = (res, lang) => (res.state === 'updated' ? tt(lang, 'panel_updated') : res.state === 'gone' ? tt(lang, 'panel_gone')
    : res.state === 'failed' ? tt(lang, 'panel_edit_fail', { err: res.error }) : tt(lang, 'panel_none'));

  // Posts the panel in `target`. When the stored panel already lives there it is edited in place, otherwise the old one is removed.
  async function postPanel(guild, cfg, lang, target) {
    const old = await fetchPanelMessage(guild, cfg);
    if (old && old.channel.id === target.id) {
      try { await old.message.edit(panelPayload(cfg, lang)); return { mode: 'updated' }; } catch { /* fall through and post a fresh one */ }
    }
    const msg = await target.send(panelPayload(cfg, lang));
    if (old) await old.message.delete?.().catch(() => {});
    await store.setPanelMessage(guild.id, target.id, msg.id);
    return { mode: old ? 'moved' : 'new' };
  }

  /* ---- ticket message ---- */
  // `srcEmbed`: the embed currently on the ticket message, so claiming / changing the priority never rewrites the title or welcome text.
  async function ticketPayload(t, lang, { closed = false, srcEmbed = null, guild = null } = {}) {
    let title = srcEmbed?.title, description = srcEmbed?.description;
    if (!title || !description) {
      const cfg = await store.getConfig(t.guildId);
      const type = findType(cfg, t.type, lang);
      const staff = guild ? cfg.staffRoles.filter((r) => guild.roles.cache.has(r)) : cfg.staffRoles;
      title = `${type.emoji ? `${type.emoji} ` : ''}${tt(lang, 'welcome_title', { n: t.number })} — ${type.name}`.slice(0, 256);
      description = renderWelcome({ cfg, type, ticket: t, staffRoleIds: staff, lang });
    }
    const embed = new EmbedBuilder().setColor(PRIO_COLOR[t.priority] ?? PRIO_COLOR.none).setTitle(title).setDescription(description)
      .addFields(
        { name: pick(T.f_opener, lang), value: `<@${t.openerId}>`, inline: true },
        { name: pick(T.f_claimed, lang), value: t.claimedBy ? `<@${t.claimedBy}>` : pick(T.nobody, lang), inline: true },
        { name: pick(T.f_prio, lang), value: prioLabel(t.priority, lang), inline: true },
        ...t.answers.map((a) => ({ name: String(a.q).slice(0, 250), value: String(a.a || '—').slice(0, 1000) })),
      );
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('tk:claim').setLabel(pick(t.claimedBy ? T.b_unclaim : T.b_claim, lang)).setEmoji('🙋').setStyle(ButtonStyle.Success).setDisabled(closed),
      new ButtonBuilder().setCustomId('tk:prio').setLabel(pick(T.b_prio, lang)).setEmoji(PRIO_EMOJI[t.priority] || '🚩').setStyle(ButtonStyle.Secondary).setDisabled(closed),
      new ButtonBuilder().setCustomId('tk:close').setLabel(pick(T.b_close, lang)).setEmoji('🔒').setStyle(ButtonStyle.Danger).setDisabled(closed),
    );
    return { embeds: [embed], components: [row] };
  }

  /* ---- opening ---- */
  // Why this person cannot open a ticket right now (a message), or null.
  async function gate(i, cfg, lang) {
    if (!cfg.categoryId || !cfg.staffRoles.length) return tt(lang, 'not_ready');
    if (await store.isBanned(i.guildId, i.user.id)) return tt(lang, 'banned');
    const open = (await store.openOf(i.guildId, i.user.id)).filter((t) => i.guild.channels.cache.has(t.channelId));
    if (open.length >= cfg.maxOpen) return tt(lang, 'limit', { n: open.length, channels: open.map((t) => `<#${t.channelId}>`).join(' ') });
    return null;
  }
  const cooldownLeft = (i) => Date.now() - (cooldown.get(`${i.guildId}:${i.user.id}`) || 0) < 15000;

  async function showForm(i, typeId) {
    const lang = await getLang(i.guildId);
    const cfg = await store.getConfig(i.guildId);
    const blocked = await gate(i, cfg, lang);
    if (blocked) return i.reply(ephemeral(blocked));
    if (cooldownLeft(i)) return i.reply(ephemeral(tt(lang, 'cooldown')));
    const type = openableType(cfg, typeId, lang);
    if (!type) return i.reply(ephemeral(tt(lang, 'stale_button')));
    if (!type.questions.length) return openTicket(i, type.id); // no form: open straight away
    const modal = new ModalBuilder().setCustomId(`tk:form:${type.id}`).setTitle(`${unicodeEmoji(type.emoji) ? `${unicodeEmoji(type.emoji)} ` : ''}${type.name}`.slice(0, 45));
    type.questions.forEach((q, n) => modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(`q${n}`).setLabel(q.label.slice(0, LIMITS.label))
        .setStyle(q.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(q.required).setMaxLength(q.long ? LIMITS.answerLong : LIMITS.answerShort),
    )));
    return i.showModal(modal);
  }

  // A modal field that may be missing (the type was edited after the form was shown).
  const readField = (i, n) => { try { return String(i.fields.getTextInputValue(`q${n}`) ?? ''); } catch { return ''; } };

  async function openTicket(i, typeId) {
    const lang = await getLang(i.guildId);
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const cfg = await store.getConfig(i.guildId);
    const blocked = await gate(i, cfg, lang);
    if (blocked) return i.editReply(blocked);
    const type = openableType(cfg, typeId, lang);
    if (!type) return i.editReply(tt(lang, 'stale_button'));
    if (cooldownLeft(i)) return i.editReply(tt(lang, 'cooldown'));
    cooldown.set(`${i.guildId}:${i.user.id}`, Date.now());

    const answers = type.questions.map((q, n) => ({ q: q.label, a: readField(i, n) }));
    const staff = cfg.staffRoles.filter((r) => i.guild.roles.cache.has(r));
    // The stored category may have been deleted: open the ticket without a category instead of failing (admins are told in the log channel).
    const parent = cfg.categoryId && i.guild.channels.cache.has(cfg.categoryId) ? cfg.categoryId : undefined;
    const number = await store.nextNumber(i.guildId);
    let channel;
    try {
      channel = await i.guild.channels.create({
        name: channelName(number, i.user.username), type: ChannelType.GuildText, ...(parent ? { parent } : {}),
        topic: `Ticket #${number} • ${i.user.tag || i.user.username} • ${type.id}`,
        permissionOverwrites: buildOverwrites({ guildId: i.guildId, openerId: i.user.id, staffRoleIds: staff, botId: client.user.id }),
        reason: `Ticket #${number}`,
      });
    } catch (e) {
      console.error('[ticket] channel create failed:', e?.message || e);
      return i.editReply(tt(lang, 'create_fail'));
    }
    const t = await store.create({ guildId: i.guildId, number, channelId: channel.id, openerId: i.user.id, type: type.id, answers, createdAt: Date.now() });
    const payload = await ticketPayload(t, lang, { guild: i.guild });
    await channel.send({
      content: `<@${i.user.id}> ${staff.map((r) => `<@&${r}>`).join(' ')}`.trim(),
      allowedMentions: { users: [i.user.id], roles: staff },
      ...payload,
    });
    if (!parent && !warnedNoCategory.has(i.guildId)) {
      warnedNoCategory.add(i.guildId);
      console.warn(`[ticket] guild ${i.guildId}: the ticket category no longer exists; tickets open without a category until /ticket setup is run`);
      const log = cfg.logChannelId ? i.guild.channels.cache.get(cfg.logChannelId) : null;
      await log?.send({ content: `⚠️ ${tt(lang, 'deleted')} — ${pick(T.s_category, lang)}`, allowedMentions: { parse: [] } }).catch(() => {});
    }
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
    await i.update(await ticketPayload(t, lang, { srcEmbed: i.message?.embeds?.[0], guild: i.guild }));
    await i.channel.send({ content: tt(lang, releasing ? 'unclaimed_msg' : 'claimed_msg', { user: `<@${i.user.id}>` }), allowedMentions: { parse: [] } }).catch(() => {});
  }

  // Button -> private menu with 🟢 🟡 🔴 (and "clear"); the id carries the ticket message so we can re-render it.
  async function showPriorityMenu(i) {
    const lang = await getLang(i.guildId);
    const cfg = await store.getConfig(i.guildId);
    const t = await store.byChannel(i.channelId);
    if (!t) return i.reply(ephemeral(tt(lang, 'not_ticket')));
    if (t.status !== 'open') return i.reply(ephemeral(tt(lang, 'closed_already')));
    if (!isStaff(i, cfg)) return i.reply(ephemeral(tt(lang, 'staff_only')));
    const menu = new StringSelectMenuBuilder().setCustomId(`tk:prio:set:${i.message.id}`).setPlaceholder(pick(T.prio_placeholder, lang)).addOptions([
      ...PRIORITIES.map((p) => ({ label: pick(T[`prio_${p}`], lang), value: p, emoji: PRIO_EMOJI[p], description: pick(T[`prio_d_${p}`], lang), default: t.priority === p })),
      { label: pick(T.prio_clear, lang), value: 'none', emoji: '⚪', description: pick(T.prio_d_none, lang), default: t.priority === 'none' },
    ]);
    return i.reply({ content: pick(T.prio_pick, lang), components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral });
  }

  async function applyPriority(i, messageId) {
    const lang = await getLang(i.guildId);
    const cfg = await store.getConfig(i.guildId);
    const t = await store.byChannel(i.channelId);
    if (!t) return i.reply(ephemeral(tt(lang, 'not_ticket')));
    if (t.status !== 'open') return i.reply(ephemeral(tt(lang, 'closed_already')));
    if (!isStaff(i, cfg)) return i.reply(ephemeral(tt(lang, 'staff_only')));
    const value = i.values?.[0];
    if (value !== 'none' && !PRIORITIES.includes(value)) return;
    t.priority = value;
    await store.setPriority(i.channelId, value);
    try {
      const msg = await i.channel.messages.fetch(messageId);
      await msg.edit(await ticketPayload(t, lang, { srcEmbed: msg.embeds?.[0], guild: i.guild }));
    } catch (e) { console.error('[ticket] could not refresh ticket message:', e?.message || e); }
    await i.update({ content: tt(lang, 'prio_done', { prio: prioLabel(value, lang) }), components: [] });
    // Discord allows only ~2 renames per 10 minutes per channel, so never wait for this one.
    const name = withPriorityEmoji(i.channel.name, value);
    if (name !== i.channel.name) i.channel.setName(name, `Ticket priority: ${value}`).catch((e) => console.error('[ticket] rename failed:', e?.message || e));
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
    await i.editReply(tt(lang, 'closing', { s: CLOSE_DELAY }));
    await finalizeClose({ guild: i.guild, channel: i.channel, t, byId: i.user.id, reason, lang });
  }

  // Shared by the Close button and the auto-close sweeper: transcript -> log channel -> DM (rating stars / transcript, per settings) -> delete the channel.
  async function finalizeClose({ guild, channel, t, byId, reason, lang, auto = false }) {
    const cfg = await store.getConfig(guild.id);
    const type = findType(cfg, t.type, lang);
    const typeLabel = `${type.emoji ? `${type.emoji} ` : ''}`;
    let file = null;
    try {
      const messages = await fetchMessages(channel);
      const html = renderTranscript({ guildName: guild.name, ticket: t, typeName: type.name, messages, lang });
      file = new AttachmentBuilder(Buffer.from(html, 'utf8'), { name: `ticket-${String(t.number).padStart(4, '0')}.html` });
    } catch (e) { console.error('[ticket] transcript failed:', e?.message || e); }
    const info = new EmbedBuilder().setColor(0x2b2d31).addFields(
      { name: pick(T.f_opener, lang), value: `<@${t.openerId}>`, inline: true },
      { name: pick(T.f_closed_by, lang), value: auto ? pick(T.auto_by, lang) : `<@${byId}>`, inline: true },
      { name: pick(T.f_claimed, lang), value: t.claimedBy ? `<@${t.claimedBy}>` : pick(T.nobody, lang), inline: true },
      { name: pick(T.f_prio, lang), value: prioLabel(t.priority, lang), inline: true },
      { name: pick(T.f_duration, lang), value: formatDuration(Date.now() - t.createdAt), inline: true },
      { name: pick(T.f_reason, lang), value: (reason || pick(T.no_reason, lang)).slice(0, 500) },
    );
    const files = file ? [file] : [];
    if (cfg.logChannelId) {
      const log = guild.channels.cache.get(cfg.logChannelId); // deleted log channel -> logging is simply skipped
      if (log) {
        try {
          const m = await log.send({ embeds: [EmbedBuilder.from(info).setTitle(`${typeLabel}${tt(lang, 'log_title', { n: t.number })} — ${type.name}`.slice(0, 256))], files, allowedMentions: { parse: [] } });
          if (m?.id) await store.setLog(t.id, log.id, m.id);
        } catch (e) { console.error('[ticket] log send failed:', e?.message || e); }
      }
    }
    const ratingOn = cfg.ratingDm !== false, transcriptOn = cfg.transcriptDm !== false && !!file;
    if (ratingOn || transcriptOn) {
      try {
        const opener = await client.users.fetch(t.openerId);
        const desc = ratingOn ? tt(lang, 'rate_desc', { n: t.number, guild: guild.name })
          : `${tt(lang, 'dm_closed', { n: t.number, guild: guild.name })}\n${pick(T.dm_transcript, lang)}`;
        await opener.send({
          embeds: [EmbedBuilder.from(info).setTitle(`${typeLabel}${tt(lang, 'dm_title', { n: t.number })}`.slice(0, 256)).setDescription(desc).setFooter({ text: guild.name.slice(0, 2048) })],
          components: ratingOn ? [new ActionRowBuilder().addComponents([1, 2, 3, 4, 5].map((n) => new ButtonBuilder().setCustomId(`tk:rate:${t.id}:${n}`).setLabel(String(n)).setEmoji('⭐').setStyle(ButtonStyle.Secondary)))] : [],
          files: transcriptOn ? files : [],
        });
      } catch { /* DMs closed */ }
    }
    setTimeout(() => channel.delete(`Ticket #${t.number} closed`).catch(() => {}), CLOSE_DELAY * 1000);
  }

  /* ---- rating (buttons live in the opener's DM) ---- */
  async function rate(i) {
    const [, , idStr, nStr] = i.customId.split(':');
    const id = Number(idStr), n = Number(nStr);
    if (!(id > 0) || !(n >= 1 && n <= 5)) return;
    const t = await store.byId(id);
    if (!t) return;
    const lang = await getLang(t.guildId);
    if (t.openerId !== i.user.id) return void (await i.reply(ephemeral(tt(lang, 'rate_not_yours'))));
    const done = await store.setRating(id, n);
    if (!done) return void (await i.reply(ephemeral(tt(lang, 'rate_already'))));
    await i.update({ content: tt(lang, 'rate_thanks', { n: t.number, stars: stars(n) }), components: [] });
    // add the rating to the log message (best effort)
    try {
      if (!done.logChannelId || !done.logMessageId) return;
      const ch = await client.channels.fetch(done.logChannelId);
      const msg = await ch.messages.fetch(done.logMessageId);
      const embed = EmbedBuilder.from(msg.embeds[0]).addFields({ name: pick(T.f_rating, lang), value: stars(n), inline: true });
      await msg.edit({ embeds: [embed] });
    } catch (e) { console.error('[ticket] could not add rating to log:', e?.message || e); }
  }

  /* ---- auto-close: warn at 75% of the silence limit, close at 100% (needs the warning first, so downtime never closes tickets by surprise) ---- */
  async function sweepOne(t, now) {
    const guild = client.guilds?.cache?.get(t.guildId);
    if (!guild) return;
    const channel = guild.channels.cache.get(t.channelId);
    if (!channel) { await store.close(t.channelId, null, 'channel deleted'); return; }
    const hours = t.autoCloseHours ?? DEFAULT_AUTO_CLOSE;
    if (!(hours > 0)) return;
    const limit = hours * HOUR;
    const lastId = channel.lastMessageId || null;
    const warned = !!t.warnMsgId && lastId === t.warnMsgId && t.warnedAt != null;
    // our own warning is the last message -> activity is what it was when we warned; anything newer counts as activity
    const activity = warned && t.lastActivity != null ? t.lastActivity : Math.max(t.createdAt, lastId ? snowflakeTime(lastId) : 0);
    const silent = now - activity;
    const lang = await getLang(t.guildId);
    if (warned && silent >= limit && now - t.warnedAt >= Math.min(limit / 8, 6 * HOUR)) {
      const reason = tt(lang, 'auto_reason', { h: hours });
      const closed = await store.close(t.channelId, client.user.id, reason);
      if (!closed) return;
      await channel.send({ content: tt(lang, 'closing', { s: CLOSE_DELAY }) }).catch(() => {});
      await finalizeClose({ guild, channel, t: closed, byId: client.user.id, reason, lang, auto: true });
    } else if (!warned && silent >= limit * 0.75) {
      const left = Math.max(1, Math.ceil((limit - silent) / HOUR));
      const m = await channel.send({
        content: tt(lang, 'auto_warn', { user: `<@${t.openerId}>`, h: Math.floor(silent / HOUR), left }),
        allowedMentions: { users: [t.openerId] },
      });
      await store.setWarn(t.channelId, m.id, now, activity);
    }
  }

  async function sweep(now = Date.now()) {
    for (const t of await store.openForSweep()) {
      try { await sweepOne(t, now); } catch (e) { console.error('[ticket] sweep failed:', e?.message || e); }
    }
  }

  /* ---- modal helpers ---- */
  const modalRow = (id, label, { long = false, value = '', required = false, max = 4000, placeholder = '' } = {}) => {
    const ti = new TextInputBuilder().setCustomId(id).setLabel(String(label).slice(0, 45)).setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(required).setMaxLength(max);
    if (placeholder) ti.setPlaceholder(String(placeholder).slice(0, 100));
    if (value) ti.setValue(String(value).slice(0, max));
    return new ActionRowBuilder().addComponents(ti);
  };
  // Shows the admin's rejected input back to them (they cannot reopen a modal from a modal), safe inside a code block.
  const echoInput = (lang, obj) => {
    const body = Object.values(obj).filter((v) => String(v ?? '').trim()).map((v) => String(v)).join('\n').replace(/```/g, "'''").slice(0, 1200);
    return body ? `\n${pick(T.nothing_saved, lang)}\n\`\`\`\n${body}\n\`\`\`` : '';
  };
  const customEmojiVisible = (text) => {
    const e = parseEmoji(text);
    if (!e?.custom || !client.emojis?.cache) return true; // cannot tell -> let Discord decide
    return client.emojis.cache.has(e.id);
  };
  // The list that gets edited: the server's own, or the defaults rendered in its language (first edit makes them the server's).
  const editableTypes = (cfg, lang) => cfg.types?.length ? cfg.types.map((t) => renderType(t, lang)) : resolveTypes(cfg, lang);
  const findTypeArg = (types, q) => {
    const s = String(q ?? '').trim().toLowerCase();
    return types.find((t) => t.id === s) || types.find((t) => t.name.toLowerCase() === s) || null;
  };

  function typeModal(lang, { id = null, type = null } = {}) {
    const modal = new ModalBuilder().setCustomId(id ? `tk:cfg:type:edit:${id}` : 'tk:cfg:type:add').setTitle(pick(T[id ? 'type_modal_edit' : 'type_modal_add'], lang).slice(0, 45));
    return modal.addComponents(
      modalRow('name', pick(T.m_name, lang), { required: true, max: LIMITS.typeName, value: type?.name }),
      modalRow('emoji', pick(T.m_emoji, lang), { max: 64, value: type?.emoji, placeholder: '🎫' }),
      modalRow('desc', pick(T.m_desc, lang), { max: LIMITS.typeDesc, value: type?.desc }),
      modalRow('questions', pick(T.m_questions, lang), { long: true, max: 600, value: type ? formatQuestions(type.questions) : '', placeholder: pick(T.m_questions_ph, lang) }),
      modalRow('welcome', pick(T.m_welcome_type, lang), { long: true, max: LIMITS.typeWelcome, value: type?.welcome || '', placeholder: pick(T.m_welcome_type_ph, lang) }),
    );
  }

  /* ---- admin: modal submissions (panel text / style, welcome message, ticket types) ---- */
  async function savePanelModal(i, part) {
    const lang = await getLang(i.guildId);
    if (!isAdmin(i)) return i.reply(ephemeral(tt(lang, 'admin_only')));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const cfg = await store.getConfig(i.guildId);
    const style = { title: cfg.panelTitle, description: cfg.panelDescription, footer: cfg.panelFooter, color: cfg.panelColor, image: cfg.panelImage, thumbnail: cfg.panelThumbnail };
    const val = (k) => i.fields.getTextInputValue(k);
    if (part === 'text') {
      const r = parsePanelText({ title: val('title'), description: val('description'), footer: val('footer') }, {
        title: pick(T.panel_title, lang), description: pick(T.panel_desc, lang), footer: pick(T.panel_footer, lang),
      });
      if (r.error) return edit(i, `❌ ${errorText(lang, r.error, r)}\n${pick(T.nothing_saved, lang).split(':')[0]}.${echoInput(lang, { t: val('title'), d: val('description'), f: val('footer') })}`);
      Object.assign(style, r.value);
    } else {
      const r = parsePanelStyle({ color: val('color'), image: val('image'), thumbnail: val('thumbnail') });
      if (r.error) return edit(i, `❌ ${errorText(lang, r.error, r)}\n${pick(T.nothing_saved, lang).split(':')[0]}.`);
      Object.assign(style, r.value);
    }
    await store.setPanelStyle(i.guildId, style);
    const res = await updatePanel(i.guild, await store.getConfig(i.guildId), lang);
    return edit(i, `${tt(lang, 'panel_saved')}\n${panelNote(res, lang)}`);
  }

  async function saveWelcomeModal(i) {
    const lang = await getLang(i.guildId);
    if (!isAdmin(i)) return i.reply(ephemeral(tt(lang, 'admin_only')));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const text = cleanText(i.fields.getTextInputValue('text'));
    if (text.length > LIMITS.welcome) return edit(i, `❌ ${tt(lang, 'err_welcome', { max: LIMITS.welcome })}${echoInput(lang, { text })}`);
    const cfg = await store.getConfig(i.guildId);
    if (!text || text === pick(T.welcome_note, lang)) {
      await store.setWelcome(i.guildId, null);
      return edit(i, `${tt(lang, 'welcome_default')}\n${pick(T.welcome_help, lang)}`);
    }
    await store.setWelcome(i.guildId, text);
    const type = resolveTypes(cfg, lang)[0];
    const preview = renderWelcome({
      cfg: { ...cfg, welcomeMessage: text }, type: { ...type, welcome: null }, ticket: { openerId: i.user.id, number: 1 },
      staffRoleIds: cfg.staffRoles, lang,
    });
    return edit(i, `${tt(lang, 'welcome_saved')}\n>>> ${preview.slice(0, 1400)}\n${pick(T.welcome_help, lang)}`);
  }

  async function saveTypeModal(i, editId) {
    const lang = await getLang(i.guildId);
    if (!isAdmin(i)) return i.reply(ephemeral(tt(lang, 'admin_only')));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const raw = { name: i.fields.getTextInputValue('name'), emoji: i.fields.getTextInputValue('emoji'), desc: i.fields.getTextInputValue('desc'),
      questions: i.fields.getTextInputValue('questions'), welcome: i.fields.getTextInputValue('welcome') };
    const fail = (key, params) => edit(i, `❌ ${tt(lang, key, params)}${echoInput(lang, raw)}`);
    const cfg = await store.getConfig(i.guildId);
    const types = editableTypes(cfg, lang);
    const current = editId ? types.find((t) => t.id === editId) : null;
    if (editId && !current) return edit(i, `❌ ${tt(lang, 'type_not_found')}`);
    if (!editId && types.length >= LIMITS.types) return edit(i, `❌ ${tt(lang, 'type_max', { max: LIMITS.types })}`);
    const r = parseTypeInput(raw, { others: types.filter((t) => t.id !== editId) });
    if (r.error) return fail(`err_${r.error}`, r);
    if (!customEmojiVisible(r.value.emoji)) return fail('err_emoji_unknown');
    let saved;
    if (editId) {
      saved = { id: editId, ...r.value };
      await store.setTypes(i.guildId, types.map((t) => (t.id === editId ? saved : t)));
    } else {
      saved = { id: uniqueTypeId(r.value.name, types.map((t) => t.id)), ...r.value };
      await store.setTypes(i.guildId, [...types, saved]);
    }
    const res = await updatePanel(i.guild, await store.getConfig(i.guildId), lang);
    const head = tt(lang, editId ? 'type_updated' : 'type_added', { emoji: saved.emoji ? `${saved.emoji} ` : '', name: saved.name, id: saved.id });
    return edit(i, `${head}\n${panelNote(res, lang)}`);
  }

  // Yes / No buttons for the destructive type actions (reset, remove).
  async function confirmAction(i) {
    const lang = await getLang(i.guildId);
    if (!isAdmin(i)) return i.reply(ephemeral(tt(lang, 'admin_only')));
    const id = i.customId;
    if (id === 'tk:cfm:no') return i.update({ content: tt(lang, 'cancelled'), components: [] });
    await i.deferUpdate();
    const cfg = await store.getConfig(i.guildId);
    const done = async (text) => {
      const res = await updatePanel(i.guild, await store.getConfig(i.guildId), lang);
      return i.editReply({ content: `${text}\n${panelNote(res, lang)}`, components: [], allowedMentions: { parse: [] } });
    };
    if (id === 'tk:cfm:reset') {
      if (!cfg.types?.length) return i.editReply({ content: tt(lang, 'type_reset_already'), components: [] });
      await store.setTypes(i.guildId, null);
      return done(tt(lang, 'type_reset_done'));
    }
    if (id.startsWith('tk:cfm:rm:')) {
      const types = editableTypes(cfg, lang);
      const target = types.find((t) => t.id === id.slice('tk:cfm:rm:'.length));
      if (!target) return i.editReply({ content: `❌ ${tt(lang, 'type_not_found')}`, components: [] });
      if (types.length <= 1) return i.editReply({ content: `❌ ${tt(lang, 'type_last')}`, components: [] });
      await store.setTypes(i.guildId, types.filter((t) => t.id !== target.id));
      return done(tt(lang, 'type_removed', { name: target.name }));
    }
  }
  const confirmRow = (yesId, lang) => new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(yesId).setLabel(pick(T.confirm_yes, lang)).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('tk:cfm:no').setLabel(pick(T.confirm_no, lang)).setStyle(ButtonStyle.Secondary),
  );

  /* ---- admin: /ticket setup ---- */
  async function runSetup(e, lang, cfg) {
    await e.deferReply({ flags: MessageFlags.Ephemeral });
    const guild = e.guild;
    const me = await botMember(guild);
    const guildHas = (p) => (me?.permissions?.has ? me.permissions.has(p) : true);

    // 1. where the panel goes (and can I post there?)
    const panelChannel = e.options.getChannel('panel-channel') || e.channel || await client.channels.fetch(e.channelId).catch(() => null);
    if (!panelChannel || typeof panelChannel.send !== 'function') return e.editReply(tt(lang, 'setup_fail', { err: 'no channel' }));
    const pp = me ? panelChannel.permissionsFor?.(me) : null;
    const missPanel = pp ? missingPerms(PANEL_PERMS, (p) => pp.has(p)) : [];
    if (missPanel.length) return e.editReply(tt(lang, 'setup_perm_panel', { channel: `<#${panelChannel.id}>`, perms: missPanel.join(', ') }));

    // 2. the staff role (optional shortcut) and the category: given -> kept one -> create "Tickets" (private)
    let staffRoles = cfg.staffRoles;
    const staffOpt = e.options.getRole('staff-role');
    if (staffOpt && !staffRoles.includes(staffOpt.id)) staffRoles = [...staffRoles, staffOpt.id];
    const staffAlive = staffRoles.filter((r) => guild.roles.cache.has(r));
    let category = e.options.getChannel('category') || (cfg.categoryId ? guild.channels.cache.get(cfg.categoryId) : null) || null;
    let categoryCreated = false;
    if (!category) {
      const miss = missingPerms(CREATE_PERMS, guildHas);
      if (miss.length) return e.editReply(tt(lang, 'setup_perm_create', { perms: miss.join(', ') }));
      try {
        category = await guild.channels.create({
          name: 'Tickets', type: ChannelType.GuildCategory,
          permissionOverwrites: categoryOverwrites({ guildId: guild.id, botId: client.user.id, staffRoleIds: staffAlive }), reason: 'Ticket system setup',
        });
        categoryCreated = true;
      } catch (err) { return e.editReply(tt(lang, 'setup_cat_fail', { err: shortErr(err) })); }
    }

    // 3. the log channel: given -> kept one -> create "ticket-logs" inside the category (staff only), or skip with an explanation
    let log = e.options.getChannel('log-channel') || (cfg.logChannelId ? guild.channels.cache.get(cfg.logChannelId) : null) || null;
    let logCreated = false, logNote = null;
    if (!log) {
      const miss = missingPerms(CREATE_PERMS, guildHas);
      if (miss.length) logNote = tt(lang, 'setup_log_skip_perm', { perms: miss.join(', ') });
      else {
        try {
          log = await guild.channels.create({
            name: 'ticket-logs', type: ChannelType.GuildText, parent: category.id,
            permissionOverwrites: logOverwrites({ guildId: guild.id, botId: client.user.id, staffRoleIds: staffAlive }), reason: 'Ticket system setup',
          });
          logCreated = true;
        } catch (err) { logNote = tt(lang, 'setup_log_skip_err', { err: shortErr(err) }); }
      }
    }

    // 4. save (customizations are never touched), then post or update the panel
    const maxOpen = e.options.getInteger('max-open') ?? cfg.maxOpen ?? DEFAULT_MAX_OPEN;
    if (staffRoles !== cfg.staffRoles) await store.setStaff(guild.id, staffRoles);
    await store.saveSetup(guild.id, { categoryId: category.id, logChannelId: log?.id || null, panelChannelId: cfg.panelChannelId, panelMessageId: cfg.panelMessageId, maxOpen });
    let panel;
    try { panel = await postPanel(guild, await store.getConfig(guild.id), lang, panelChannel); } catch (err) { return e.editReply(tt(lang, 'setup_fail', { err: shortErr(err) })); }

    // 5. the summary
    const lines = [
      tt(lang, 'setup_done'),
      tt(lang, panel.mode === 'updated' ? 'setup_panel_upd' : 'setup_panel_new', { channel: `<#${panelChannel.id}>` }),
      tt(lang, categoryCreated ? 'setup_cat_made' : 'setup_cat_used', { name: category.name }),
      log ? tt(lang, logCreated ? 'setup_log_made' : 'setup_log_used', { channel: `<#${log.id}>` }) : logNote,
      staffRoles.length ? tt(lang, 'setup_staff', { roles: staffRoles.map((r) => `<@&${r}>`).join(' ') }) : tt(lang, 'setup_no_staff'),
    ];
    const mine = me ? category.permissionsFor?.(me) : null;
    const missing = mine ? missingPerms(PERM_NAMES, (p) => mine.has(p)) : missingPerms(PERM_NAMES, guildHas);
    if (missing.length) lines.push(tt(lang, 'setup_bad_perm', { perms: missing.join(', ') }));
    lines.push('', tt(lang, 'setup_next'));
    return edit(e, lines.filter((l) => l != null).join('\n'));
  }

  // AI Server Setup (setup-apply.mjs) calls this on channels it just built: same result as /ticket setup, no interaction needed.
  (globalThis.__setupHooks ||= {}).tickets = {
    async apply({ guild, params, ref, lang }) {
      const panelChannel = ref.channel(params.panel);
      if (!panelChannel || typeof panelChannel.send !== 'function') return { ok: false, detail: 'no panel channel' };
      const cfg = await store.getConfig(guild.id);
      const staffRoles = [...new Set([...cfg.staffRoles, ...ref.roleIds(params.staff)])].filter((r) => guild.roles.cache.has(r));
      const createdChannels = [];
      const category = await guild.channels.create({
        name: 'Tickets', type: ChannelType.GuildCategory,
        permissionOverwrites: categoryOverwrites({ guildId: guild.id, botId: client.user.id, staffRoleIds: staffRoles }), reason: 'AI Server Setup: tickets',
      });
      createdChannels.push(category.id);
      let log = null;
      try {
        log = await guild.channels.create({
          name: 'ticket-logs', type: ChannelType.GuildText, parent: category.id,
          permissionOverwrites: logOverwrites({ guildId: guild.id, botId: client.user.id, staffRoleIds: staffRoles }), reason: 'AI Server Setup: tickets',
        });
        createdChannels.push(log.id);
      } catch { /* the log channel is optional */ }
      await store.setStaff(guild.id, staffRoles);
      await store.saveSetup(guild.id, { categoryId: category.id, logChannelId: log?.id || null, panelChannelId: cfg.panelChannelId, panelMessageId: cfg.panelMessageId, maxOpen: cfg.maxOpen ?? DEFAULT_MAX_OPEN });
      await postPanel(guild, await store.getConfig(guild.id), lang, panelChannel);
      return { ok: true, createdChannels, detail: `<#${panelChannel.id}>` };
    },
  };

  // Website dashboard (dashboard-modules.mjs): the same store and panel poster the /ticket command uses.
  (globalThis.__dashHooks ||= {}).tickets = { store, postPanel };

  /* ---- admin: /ticket status ---- */
  async function showStatus(e, lang, cfg) {
    const guild = e.guild;
    const [open, banCount, st, panel] = await Promise.all([store.countOpen(e.guildId), store.countBans(e.guildId), store.stats(e.guildId), fetchPanelMessage(guild, cfg)]);
    const none = pick(T.not_set, lang);
    const chan = (id) => (!id ? none : guild.channels.cache.has(id) ? `<#${id}>` : pick(T.deleted, lang));
    const panelValue = !cfg.panelChannelId ? pick(T.panel_not_posted, lang) : !guild.channels.cache.has(cfg.panelChannelId) ? pick(T.deleted, lang)
      : panel ? `<#${cfg.panelChannelId}>` : pick(T.panel_msg_gone, lang);
    const customLook = [cfg.panelTitle, cfg.panelDescription, cfg.panelFooter, cfg.panelColor, cfg.panelImage, cfg.panelThumbnail].some((v) => v != null);
    const maxOpen = cfg.maxOpen ?? DEFAULT_MAX_OPEN;
    const hours = cfg.autoCloseHours ?? DEFAULT_AUTO_CLOSE;
    const embed = new EmbedBuilder().setColor(0x2b2d31).setTitle(`🎫 ${pick(T.status_title, lang)}`).addFields(
      { name: pick(T.s_panel, lang), value: panelValue, inline: true },
      { name: pick(T.s_category, lang), value: chan(cfg.categoryId), inline: true },
      { name: pick(T.s_log, lang), value: chan(cfg.logChannelId), inline: true },
      { name: pick(T.s_staff, lang), value: cfg.staffRoles.length ? cfg.staffRoles.map((r) => `<@&${r}>`).join(' ') : none },
      { name: pick(T.s_types, lang), value: tt(lang, cfg.types?.length ? 'types_custom' : 'types_default', { n: resolveTypes(cfg, lang).length }), inline: true },
      { name: pick(T.s_look, lang), value: pick(T[customLook ? 'is_custom' : 'is_default'], lang), inline: true },
      { name: pick(T.s_welcome, lang), value: pick(T[cfg.welcomeMessage != null ? 'is_custom' : 'is_default'], lang), inline: true },
      { name: pick(T.s_limit, lang), value: `${maxOpen}${defTag(maxOpen === DEFAULT_MAX_OPEN, lang)}`, inline: true },
      { name: pick(T.s_auto, lang), value: `${hours ? `${hours}h` : pick(T.off, lang)}${defTag(hours === DEFAULT_AUTO_CLOSE, lang)}`, inline: true },
      { name: pick(T.s_rating_dm, lang), value: `${pick(cfg.ratingDm === false ? T.off : T.on, lang)}${defTag(cfg.ratingDm !== false, lang)}`, inline: true },
      { name: pick(T.s_transcript_dm, lang), value: `${pick(cfg.transcriptDm === false ? T.off : T.on, lang)}${defTag(cfg.transcriptDm !== false, lang)}`, inline: true },
      { name: pick(T.s_open, lang), value: String(open), inline: true },
      { name: pick(T.s_bans, lang), value: String(banCount), inline: true },
      { name: pick(T.s_rating, lang), value: `${fmtAvg(st.avg)} (${st.rated})`, inline: true },
    );
    return e.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }

  /* ---- slash command ---- */
  G.def({
    data: new SlashCommandBuilder().setName('ticket').setDescription('Ticket system: set it up, make it yours and manage tickets')
      .addSubcommand((s) => s.setName('setup').setDescription('Set up tickets in one step (every option is optional)')
        .addChannelOption((o) => o.setName('panel-channel').setDescription('Where to post the panel (default: this channel)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addChannelOption((o) => o.setName('category').setDescription('Category for tickets (default: create a private "Tickets")').addChannelTypes(ChannelType.GuildCategory))
        .addChannelOption((o) => o.setName('log-channel').setDescription('Where closed tickets are logged (default: create "ticket-logs")').addChannelTypes(ChannelType.GuildText))
        .addRoleOption((o) => o.setName('staff-role').setDescription('A support role that can see and handle tickets'))
        .addIntegerOption((o) => o.setName('max-open').setDescription('Max open tickets per person (default 2)').setMinValue(1).setMaxValue(5)))
      .addSubcommandGroup((g) => g.setName('panel').setDescription('The panel members click to open a ticket (admin)')
        .addSubcommand((s) => s.setName('edit').setDescription('Change the panel text or style in a form')
          .addStringOption((o) => o.setName('part').setDescription('What to edit (default: text)').addChoices({ name: 'text: title, description, footer', value: 'text' }, { name: 'style: color, image, thumbnail', value: 'style' })))
        .addSubcommand((s) => s.setName('send').setDescription('Post the panel (or move it to another channel)')
          .addChannelOption((o) => o.setName('channel').setDescription('Where to post it (default: this channel)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))))
      .addSubcommandGroup((g) => g.setName('type').setDescription('Ticket types and their forms (admin)')
        .addSubcommand((s) => s.setName('list').setDescription('Show the ticket types'))
        .addSubcommand((s) => s.setName('add').setDescription('Add a ticket type'))
        .addSubcommand((s) => s.setName('edit').setDescription('Edit a ticket type')
          .addStringOption((o) => o.setName('type').setDescription('The type to edit').setAutocomplete(true).setRequired(true)))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove a ticket type')
          .addStringOption((o) => o.setName('type').setDescription('The type to remove').setAutocomplete(true).setRequired(true)))
        .addSubcommand((s) => s.setName('reset').setDescription('Go back to the built-in default types')))
      .addSubcommand((s) => s.setName('welcome').setDescription('Change the message posted in every new ticket (admin)'))
      .addSubcommand((s) => s.setName('settings').setDescription('Change limits and behavior; shows the current values (admin)')
        .addIntegerOption((o) => o.setName('max-open').setDescription('Max open tickets per person').setMinValue(1).setMaxValue(5))
        .addBooleanOption((o) => o.setName('rating-dm').setDescription('Ask the opener for a star rating after closing'))
        .addBooleanOption((o) => o.setName('transcript-dm').setDescription('DM the opener a copy of the transcript')))
      .addSubcommandGroup((g) => g.setName('staff').setDescription('Support roles that can see and handle tickets (admin)')
        .addSubcommand((s) => s.setName('add').setDescription('Make a role a support role').addRoleOption((o) => o.setName('role').setDescription('The role').setRequired(true)))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove a support role').addRoleOption((o) => o.setName('role').setDescription('The role').setRequired(true)))
        .addSubcommand((s) => s.setName('list').setDescription('Show the support roles')))
      .addSubcommandGroup((g) => g.setName('blacklist').setDescription('Users who cannot open tickets (admin)')
        .addSubcommand((s) => s.setName('add').setDescription('Stop a user from opening tickets')
          .addUserOption((o) => o.setName('user').setDescription('The user').setRequired(true))
          .addStringOption((o) => o.setName('reason').setDescription('Reason (optional)').setMaxLength(200)))
        .addSubcommand((s) => s.setName('remove').setDescription('Let a user open tickets again').addUserOption((o) => o.setName('user').setDescription('The user').setRequired(true)))
        .addSubcommand((s) => s.setName('list').setDescription('Show blocked users')))
      .addSubcommand((s) => s.setName('autoclose').setDescription('Close tickets nobody writes in (admin)')
        .addIntegerOption((o) => o.setName('hours').setDescription('Hours of silence before closing (0 = off, default 48)').setMinValue(0).setMaxValue(720).setRequired(true)))
      .addSubcommand((s) => s.setName('stats').setDescription('Ticket statistics and ratings (staff)'))
      .addSubcommand((s) => s.setName('status').setDescription('Show everything that is set up, and what is still default (admin)'))
      .addSubcommand((s) => s.setName('add').setDescription('Add a person to this ticket (staff)').addUserOption((o) => o.setName('user').setDescription('The person to add').setRequired(true)))
      .addSubcommand((s) => s.setName('remove').setDescription('Remove a person from this ticket (staff)').addUserOption((o) => o.setName('user').setDescription('The person to remove').setRequired(true))),
    slashOnly: true,
    async execute(e) {
      const lang = await getLang(e.guildId);
      const group = e.options.getSubcommandGroup(false);
      const sub = e.options.getSubcommand();
      const cfg = await store.getConfig(e.guildId);
      const key = group ? `${group} ${sub}` : sub;

      /* inside a ticket (staff) */
      if (key === 'add' || key === 'remove') {
        const t = await store.byChannel(e.channelId);
        if (!t || t.status !== 'open') return e.reply(ephemeral(tt(lang, 'not_ticket')));
        if (!isStaff(e, cfg)) return e.reply(ephemeral(tt(lang, 'staff_only')));
        const user = e.options.getUser('user', true);
        if (key === 'add') {
          await e.channel.permissionOverwrites.edit(user.id, Object.fromEntries(VIEW.map((p) => [Object.keys(P).find((k) => P[k] === p), true])));
          return e.reply({ content: tt(lang, 'added', { user: `<@${user.id}>` }), allowedMentions: { parse: [] } });
        }
        const member = await e.guild.members.fetch(user.id).catch(() => null);
        if (user.id === t.openerId || (member && cfg.staffRoles.some((r) => member.roles.cache.has(r)))) return e.reply(ephemeral(tt(lang, 'cant_remove')));
        await e.channel.permissionOverwrites.delete(user.id);
        return e.reply({ content: tt(lang, 'removed', { user: `<@${user.id}>` }), allowedMentions: { parse: [] } });
      }

      if (key === 'stats') {
        if (!isStaff(e, cfg)) return e.reply(ephemeral(tt(lang, 'staff_only')));
        const st = await store.stats(e.guildId);
        const embed = new EmbedBuilder().setColor(0x2b2d31).setTitle(`📊 ${pick(T.st_title, lang)}`).addFields(
          { name: pick(T.st_total, lang), value: String(st.total), inline: true },
          { name: pick(T.st_open, lang), value: String(st.open), inline: true },
          { name: pick(T.st_closed, lang), value: String(st.closed), inline: true },
          { name: pick(T.s_rating, lang), value: `${fmtAvg(st.avg)} (${st.rated})`, inline: true },
          { name: pick(T.st_top, lang), value: st.staff.length ? st.staff.map((x) => tt(lang, 'st_line', { user: `<@${x.id}>`, n: x.count, avg: fmtAvg(x.avg) })).join('\n') : '—' },
        );
        return e.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      }

      /* everything below is for admins */
      if (!isAdmin(e)) return e.reply(ephemeral(tt(lang, 'admin_only')));

      if (key === 'setup') return runSetup(e, lang, cfg);
      if (key === 'status') return showStatus(e, lang, cfg);

      if (group === 'staff') {
        if (sub === 'list') return e.reply(ephemeral(cfg.staffRoles.length ? tt(lang, 'staff_list', { roles: cfg.staffRoles.map((r) => `<@&${r}>`).join(' ') }) : tt(lang, 'staff_none')));
        const role = e.options.getRole('role', true);
        if (sub === 'add') {
          if (cfg.staffRoles.includes(role.id)) return e.reply(ephemeral(tt(lang, 'staff_exists', { role: `<@&${role.id}>` })));
          await store.setStaff(e.guildId, [...cfg.staffRoles, role.id]);
          return e.reply(ephemeral(tt(lang, 'staff_added', { role: `<@&${role.id}>` })));
        }
        if (!cfg.staffRoles.includes(role.id)) return e.reply(ephemeral(tt(lang, 'staff_missing', { role: `<@&${role.id}>` })));
        await store.setStaff(e.guildId, cfg.staffRoles.filter((r) => r !== role.id));
        return e.reply(ephemeral(tt(lang, 'staff_removed', { role: `<@&${role.id}>` })));
      }

      if (group === 'blacklist') {
        if (sub === 'list') {
          const bans = await store.listBans(e.guildId);
          const list = bans.map((b) => `<@${b.userId}>${b.reason ? ` — ${b.reason}` : ''}`).join('\n').slice(0, 1800);
          return e.reply(ephemeral(bans.length ? tt(lang, 'ban_list', { list }) : tt(lang, 'ban_none')));
        }
        const user = e.options.getUser('user', true);
        const who = `<@${user.id}>`;
        if (sub === 'add') {
          if (user.id === e.user.id || user.bot) return e.reply(ephemeral(tt(lang, 'ban_self')));
          const added = await store.ban(e.guildId, user.id, e.options.getString('reason') || null, e.user.id);
          return e.reply(ephemeral(tt(lang, added ? 'ban_added' : 'ban_exists', { user: who })));
        }
        const removed = await store.unban(e.guildId, user.id);
        return e.reply(ephemeral(tt(lang, removed ? 'ban_removed' : 'ban_missing', { user: who })));
      }

      if (key === 'autoclose') {
        const h = e.options.getInteger('hours', true);
        await store.setAutoClose(e.guildId, h);
        return e.reply(ephemeral(tt(lang, h ? 'auto_set' : 'auto_off', { h })));
      }

      if (key === 'settings') {
        const mo = e.options.getInteger('max-open'), rd = e.options.getBoolean('rating-dm'), td = e.options.getBoolean('transcript-dm');
        const changed = mo != null || rd != null || td != null;
        const next = { maxOpen: mo ?? cfg.maxOpen ?? DEFAULT_MAX_OPEN, ratingDm: rd ?? cfg.ratingDm, transcriptDm: td ?? cfg.transcriptDm };
        if (changed) await store.setOptions(e.guildId, next);
        const hours = cfg.autoCloseHours ?? DEFAULT_AUTO_CLOSE;
        const onoff = (v) => pick(v === false ? T.off : T.on, lang);
        const lines = [
          pick(changed ? T.settings_saved : T.settings_title, lang),
          `• ${pick(T.st_max, lang)}: **${next.maxOpen}**${defTag(next.maxOpen === DEFAULT_MAX_OPEN, lang)}`,
          `• ${pick(T.st_rating, lang)}: **${onoff(next.ratingDm)}**${defTag(next.ratingDm !== false, lang)}`,
          `• ${pick(T.st_transcript, lang)}: **${onoff(next.transcriptDm)}**${defTag(next.transcriptDm !== false, lang)}`,
          `• ${pick(T.s_auto, lang)}: **${hours ? `${hours}h` : pick(T.off, lang)}**${defTag(hours === DEFAULT_AUTO_CLOSE, lang)}`,
          '', pick(T.st_hint, lang),
        ];
        return e.reply(ephemeral(lines.join('\n')));
      }

      if (key === 'welcome') {
        const current = cfg.welcomeMessage ?? pick(T.welcome_note, lang);
        return e.showModal(new ModalBuilder().setCustomId('tk:cfg:welcome').setTitle(pick(T.welcome_modal, lang).slice(0, 45)).addComponents(
          modalRow('text', pick(T.m_welcome, lang), { long: true, max: LIMITS.welcome, value: current }),
        ));
      }

      if (key === 'panel edit') {
        const v = effectivePanel(cfg, lang);
        if ((e.options.getString('part') || 'text') === 'style') {
          return e.showModal(new ModalBuilder().setCustomId('tk:cfg:panel:style').setTitle(pick(T.panel_modal_style, lang).slice(0, 45)).addComponents(
            modalRow('color', pick(T.m_pcolor, lang), { max: 7, value: cfg.panelColor || DEFAULT_COLOR, placeholder: '#5865F2' }),
            modalRow('image', pick(T.m_pimage, lang), { max: LIMITS.url, value: v.image || '', placeholder: 'https://…' }),
            modalRow('thumbnail', pick(T.m_pthumb, lang), { max: LIMITS.url, value: v.thumbnail || '', placeholder: 'https://…' }),
          ));
        }
        return e.showModal(new ModalBuilder().setCustomId('tk:cfg:panel:text').setTitle(pick(T.panel_modal_text, lang).slice(0, 45)).addComponents(
          modalRow('title', pick(T.m_ptitle, lang), { max: LIMITS.title, value: v.title }),
          modalRow('description', pick(T.m_pdesc, lang), { long: true, max: LIMITS.description, value: v.description }),
          modalRow('footer', pick(T.m_pfooter, lang), { max: LIMITS.footer, value: cfg.panelFooter === '' ? '-' : v.footer }),
        ));
      }

      if (key === 'panel send') {
        await e.deferReply({ flags: MessageFlags.Ephemeral });
        const target = e.options.getChannel('channel') || e.channel || await client.channels.fetch(e.channelId).catch(() => null);
        if (!target || typeof target.send !== 'function') return e.editReply(tt(lang, 'setup_fail', { err: 'no channel' }));
        const me = await botMember(e.guild);
        const pp = me ? target.permissionsFor?.(me) : null;
        const miss = pp ? missingPerms(PANEL_PERMS, (p) => pp.has(p)) : [];
        if (miss.length) return e.editReply(tt(lang, 'setup_perm_panel', { channel: `<#${target.id}>`, perms: miss.join(', ') }));
        let res;
        try { res = await postPanel(e.guild, cfg, lang, target); } catch (err) { return e.editReply(tt(lang, 'panel_edit_fail', { err: shortErr(err) })); }
        const lines = [tt(lang, res.mode === 'moved' ? 'panel_moved' : 'panel_sent', { channel: `<#${target.id}>` })];
        if (!cfg.categoryId || !cfg.staffRoles.length) lines.push(tt(lang, 'panel_not_ready'));
        return edit(e, lines.join('\n'));
      }

      if (group === 'type') {
        const types = editableTypes(cfg, lang);
        if (sub === 'list') {
          const lines = types.map((t) => `${t.emoji ? `${t.emoji} ` : ''}**${t.name}** · \`${t.id}\` · ${t.questions.length ? tt(lang, 'q_count', { n: t.questions.length }) : pick(T.q_none, lang)}${t.welcome ? ' · 💬' : ''}${t.desc ? `\n> ${t.desc}` : ''}`);
          const embed = new EmbedBuilder().setColor(0x2b2d31).setTitle(`🎫 ${pick(T.type_list_title, lang)} (${types.length}/${LIMITS.types})`)
            .setDescription(lines.join('\n').slice(0, 4000)).setFooter({ text: pick(T[cfg.types?.length ? 'type_list_custom' : 'type_list_default'], lang).replace(/`/g, '') });
          return e.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
        }
        if (sub === 'add') {
          if (types.length >= LIMITS.types) return e.reply(ephemeral(`❌ ${tt(lang, 'type_max', { max: LIMITS.types })}`));
          return e.showModal(typeModal(lang));
        }
        if (sub === 'reset') {
          if (!cfg.types?.length) return e.reply(ephemeral(tt(lang, 'type_reset_already')));
          return e.reply({ ...ephemeral(tt(lang, 'type_reset_ask', { n: cfg.types.length })), components: [confirmRow('tk:cfm:reset', lang)] });
        }
        const target = findTypeArg(types, e.options.getString('type', true));
        if (!target) return e.reply(ephemeral(`❌ ${tt(lang, 'type_not_found')}`));
        if (sub === 'edit') return e.showModal(typeModal(lang, { id: target.id, type: target }));
        if (types.length <= 1) return e.reply(ephemeral(`❌ ${tt(lang, 'type_last')}`));
        return e.reply({ ...ephemeral(tt(lang, 'type_remove_ask', { name: target.name })), components: [confirmRow(`tk:cfm:rm:${target.id}`, lang)] });
      }
    },
  });

  /* ---- component routing (ids survive restarts) ---- */
  client.on('interactionCreate', async (i) => {
    try {
      // /ticket type edit|remove: suggest the server's types (id as value)
      if (i.isAutocomplete?.()) {
        if (i.commandName !== 'ticket' || !i.guildId) return;
        const lang = await getLang(i.guildId);
        const q = String(i.options.getFocused() || '').toLowerCase();
        const types = editableTypes(await store.getConfig(i.guildId), lang);
        const choices = types.filter((t) => !q || t.name.toLowerCase().includes(q) || t.id.includes(q))
          .map((t) => ({ name: `${unicodeEmoji(t.emoji) ? `${unicodeEmoji(t.emoji)} ` : ''}${t.name}`.slice(0, 100), value: t.id })).slice(0, 25);
        return void (await i.respond(choices));
      }
      const id = i.customId;
      if (!id || !id.startsWith('tk:')) return;
      if (id.startsWith('tk:rate:')) { if (i.isButton()) await rate(i); return; } // rating buttons live in DMs
      if (!i.inGuild()) return;
      if (i.isButton()) {
        if (id.startsWith('tk:open:')) return void (await showForm(i, id.slice(8)));
        if (id === 'tk:claim') return void (await claim(i));
        if (id === 'tk:prio') return void (await showPriorityMenu(i));
        if (id === 'tk:close') return void (await showCloseForm(i));
        if (id.startsWith('tk:cfm:')) return void (await confirmAction(i));
      } else if (i.isStringSelectMenu() && id.startsWith('tk:prio:set:')) {
        return void (await applyPriority(i, id.slice('tk:prio:set:'.length)));
      } else if (i.isModalSubmit()) {
        if (id.startsWith('tk:form:')) return void (await openTicket(i, id.slice(8)));
        if (id === 'tk:closeform') return void (await closeTicket(i, i.fields.getTextInputValue('reason')?.trim() || null));
        if (id === 'tk:cfg:panel:text') return void (await savePanelModal(i, 'text'));
        if (id === 'tk:cfg:panel:style') return void (await savePanelModal(i, 'style'));
        if (id === 'tk:cfg:welcome') return void (await saveWelcomeModal(i));
        if (id === 'tk:cfg:type:add') return void (await saveTypeModal(i, null));
        if (id.startsWith('tk:cfg:type:edit:')) return void (await saveTypeModal(i, id.slice('tk:cfg:type:edit:'.length)));
      }
    } catch (err) {
      console.error('[ticket] interaction failed:', err?.message || err);
      try {
        const lang = i.guildId ? await getLang(i.guildId) : 'en';
        const msg = ephemeral(tt(lang, 'error'));
        if (i.deferred || i.replied) await i.followUp(msg); else await i.reply(msg);
      } catch { /* ignore */ }
    }
  });

  // A manually deleted ticket channel must not count against the user's limit.
  client.on('channelDelete', async (ch) => {
    try { await store.close(ch.id, null, 'channel deleted'); } catch { /* ignore */ }
  });

  if (sweepEvery > 0) {
    const run = () => sweep().catch((e) => console.error('[ticket] sweep failed:', e?.message || e));
    setTimeout(run, 2 * 60 * 1000).unref?.();
    setInterval(run, sweepEvery).unref?.();
  }

  console.log('[ticket] ticket system ready');
  return { sweep };
}
