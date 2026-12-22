// AI Server Setup: /setup. Describe a server (or pick a template, import one, export yours) and Gigglo builds it:
// roles, categories, channels, permissions, posts, and the Gigglo features (tickets, Guard, mod log, private voice rooms, self roles).
//
// The flow is always: plan -> preview card -> Build -> progress -> done card (with Undo). The plan is a small validated JSON
// (setup-core.mjs); whatever the AI, a template file or a Discord template gives us goes through the same validator, so a prompt
// injection can at most produce a boring, safe server layout. It only ever ADDS things (setup-apply.mjs); Undo removes exactly those.
// The core does not need the database: sessions live in memory, only the Undo record is also kept in Postgres when it is reachable.
import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, FileBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder,
  MessageFlags, ModalBuilder, PermissionFlagsBits as P, SeparatorBuilder, SeparatorSpacingSize, SlashCommandBuilder,
  StringSelectMenuBuilder, TextDisplayBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';
import { randomBytes } from 'node:crypto';
import { payload } from './v2.mjs';
import {
  LIMITS, PLAN_SCHEMA, PRESETS, estimateSeconds, exportFile, fromRaw, parseTemplateCode, parseTemplateFile, permBits, slug,
  statsOf, systemPrompt, userPrompt, validatePlan,
} from './setup-core.mjs';
import { TEMPLATES, buildTemplate } from './setup-templates.mjs';
import { applyPlan, capacity, checkBot, undoSetup } from './setup-apply.mjs';
import { drawSetupCard, planCardData } from './setup-card.mjs';

/* ------------------------------------------------------------------ text (English + Turkish; az falls back to English) */
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));
export const TEXT = {
  en: {
    hub: 'Describe your dream server and I build it: **roles, channels, permissions, tickets and Gigglo\'s features**, all set up. Or start from a ready-made template, import one, or export your own server.\n\n✅ Preview everything first\n✅ **Nothing existing is changed or deleted**\n✅ One click to undo the whole build',
    hub_foot: 'Needs Manage Server • Gigglo needs Manage Roles + Manage Channels (or Administrator)',
    b_ai: 'Build with AI', b_tpl: 'Templates', b_imp: 'Import', b_exp: 'Export', b_undo: 'Undo last', b_back: 'Back', b_link: 'Paste a link',
    b_go: 'Build it', b_chg: 'Change with AI', b_cancel: 'Cancel', b_save: 'Save file', b_yes_undo: 'Yes, undo it', b_open: 'Open Setup',
    tg_features: 'Gigglo features', tg_posts: 'Posts', tg_style: 'Names', on: 'On', off: 'Off', st_emoji: 'Emoji', st_clean: 'Clean',
    m_ai_title: 'Describe your server', m_ai_label: 'What should it look like?',
    m_ai_ph: 'A Minecraft survival server with a shop, tickets, a staff area and a friendly community…',
    m_chg_title: 'Change the plan', m_chg_label: 'What should change?', m_chg_ph: 'Add a music category and make the support area private',
    m_link_title: 'Import a template link', m_link_label: 'Discord template link or code', m_link_ph: 'discord.new/AbCdEf123',
    thinking: '## ✨ Designing your server…\nThis takes about 10 to 40 seconds.',
    loading_link: '## 📥 Loading the template…',
    tpl_text: '## 📚 Templates\nPick one to preview it. You can still change it with AI before building.', tpl_ph: 'Choose a template…',
    imp_text: '## 📥 Import\nBring a layout from somewhere else:\n• **Discord template link**: press the button below and paste it (discord.new/…)\n• **Gigglo template file**: run `/setup file:` and attach the `.json` (made with Export)\n\nEverything imported is checked first: links, invites and dangerous permissions are always removed.',
    exp_text: '## 📤 Your server as a template\nImport it into any server with `/setup file:`. It holds roles, channels and permissions, **no messages and no members**.',
    exp_empty: '❌ There is nothing to export yet. This server has no channels I can read.',
    src_ai: 'AI design', src_tpl: 'Template', src_link: 'Discord template', src_file: 'Template file',
    prev_info: '**Adds only.** Nothing existing is changed or deleted. Takes about {s} seconds.',
    prev_opts: 'Gigglo features: {f} • Posts: {p} • Names: {n}',
    prev_foot: 'Change anything with AI, then press Build. Undo is always one click away.',
    w_head: '⚠️ Adjusted to keep it safe and valid:',
    w_trim_roles: 'extra roles left out ({n})', w_dup_role: 'duplicate roles merged', w_perm_dropped: 'dangerous permissions removed ({n})',
    w_joinable_stripped: 'self-pick roles carry no permissions', w_unknown_role: 'unknown role references ignored', w_trim_categories: 'extra categories left out ({n})',
    w_dup_loose: 'duplicate loose channels merged', w_trim_channels: 'extra channels left out', w_dup_channel: 'duplicate channels merged', w_empty_category: 'empty categories left out',
    w_private_nobody: 'a private area had no staff role to open it to', w_feature_dropped: 'a feature that pointed at a missing channel was skipped',
    prog_title: '## ⏳ Building your server…', prog_foot: 'Keep this message open. It takes about {s} seconds.',
    ph_roles: 'Roles', ph_channels: 'Channels', ph_posts: 'Posts', ph_features: 'Gigglo features',
    done_kicker: 'SETUP COMPLETE', done_kicker2: 'SETUP FINISHED WITH ISSUES', done_head: 'Your server is ready', done_head2: 'Mostly built, a few issues',
    done_sub: 'Built in {s} seconds.', done_title: '## ✅ {name}',
    tile_roles: 'Roles', tile_cats: 'Categories', tile_channels: 'Channels', tile_features: 'Features',
    d_reused: '↻ {n} already existed and was reused.', d_failed: '⚠️ {n} could not be created: {list}',
    d_perm: '🔑 Gigglo is missing a permission here. Give it **Administrator**, or **Manage Roles** and **Manage Channels**, then run the setup again (finished parts are reused).',
    d_reduced: '🔑 Some role permissions were limited to what Gigglo itself has.', d_fallback: 'ℹ️ Announcement, forum and stage channels became text or voice because Community is not enabled.',
    d_aborted: '⏹️ It stopped early ({why}). Run it again to continue, finished parts are reused.', d_max_roles: 'role limit', d_roles: 'role errors', d_channels: 'channel errors',
    d_reorder: '💡 Tip: drag Gigglo\'s role to the top of Server Settings → Roles so the new roles sort the way they should.',
    d_undo: 'Changed your mind? **Undo** removes exactly what was just created, nothing else.',
    f_tickets: 'Tickets', f_guard: 'Guard', f_modlog: 'Mod log', f_voiceRooms: 'Private voice rooms', f_selfRoles: 'Self roles', f_skipped: 'not available',
    f_head: '**Gigglo features**',
    undo_none: 'There is no setup to undo in this server.',
    undo_ask: '## ↩️ Undo last setup\n**{name}**, built {when}.\nThis deletes the **{ch}** channels and **{roles}** roles that setup created, including anything people posted in them. Things that existed before are never touched.',
    undo_prog: '## ↩️ Undoing…', undo_done: '## ✅ Undone\nDeleted {d} items.', undo_gone: ' {g} were already gone.', undo_failed: ' {f} could not be deleted (check Gigglo\'s permissions).',
    sr_title: '🎭 Pick your roles', sr_text: 'Choose roles from the menu. Choose a role again to take it off.', sr_ph: 'Choose roles…',
    sr_added: '✅ Added: {list}', sr_removed: '➖ Removed: {list}', sr_none: 'Nothing changed.', sr_fail: '❌ I could not change your roles. Ask an admin to check my permissions and role order.',
    err_guild: 'This only works in servers.', err_admin: '❌ You need the **Manage Server** permission.', err_yours: 'This menu belongs to someone else. Run `/setup` for your own.',
    err_expired: '⌛ This setup expired. Run `/setup` again.', err_busy: '⏳ A setup is already running in this server. Wait for it to finish.',
    err_bot: '❌ I can\'t build yet. I need **Administrator**, or **Manage Roles** and **Manage Channels**.\nMissing: {list}',
    err_capacity: '❌ This would go over Discord\'s limits (roles {roles}/{rl}, channels {ch}/{cl}). Pick a smaller plan.',
    err_file_big: '❌ That file is too big (max 256 KB).', err_file_json: '❌ That file is not valid JSON.', err_file_format: '❌ That is not a Gigglo template file.',
    err_file_version: '❌ That template was made with a newer Gigglo.', err_file_empty: '❌ That template has no channels.', err_file_bad: '❌ Attach a `.json` file that Discord hosts.',
    err_link: '❌ That does not look like a Discord template link. Example: `discord.new/AbCdEf123`', err_link_404: '❌ I could not find that template. Is the link right?',
    err_link_fail: '❌ Discord would not let me load that template. Try again in a moment.', err_prompt: '❌ Describe the server in a few words first.',
    err_generic: '❌ Something went wrong. Nothing was changed.',
    ai_not_ready: '❌ The AI is not set up yet. Pick a template instead, it works without AI.', ai_auth: '❌ The AI is not set up yet. Pick a template instead.',
    ai_disabled: '❌ The AI is turned off in this server. Pick a template instead.', ai_slow: '⏳ Slow down a little, try again in {s} seconds.',
    ai_daily: '❌ The daily AI limit is used up. Templates still work.', ai_quota: '⏳ The AI is busy right now. Try again in a minute, or pick a template.',
    ai_busy: '⏳ The AI did not answer in time. Try again, or pick a template.', ai_blocked: '❌ The AI could not do that request. Describe the server differently.',
    ai_fail: '❌ The AI could not make a usable plan. Try describing it a bit differently.',
    cancelled: 'Cancelled. Nothing was changed. Run `/setup` any time.', working: 'Already working on it…',
    cmd_desc: 'Build a whole server with AI: roles, channels, permissions and Gigglo features', o_prompt: 'Describe the server you want', o_link: 'A Discord template link or code to import', o_file: 'A Gigglo template file (.json) to import',
    page_1: '**Build a whole server in one go.** Tell the AI what you want, pick a template or import a layout. Gigglo creates the roles, categories, channels and permissions, then sets up tickets, Guard, mod log, private voice rooms and self roles for you.',
    page_2: '**How it works**\n1. Run `/setup` (needs Manage Server)\n2. Describe it, pick a template or import one\n3. Check the preview and change it with AI if you like\n4. Press **Build**, and **Undo** whenever you want\n\n**Nothing existing is changed or deleted.**',
    page_3: '**Templates:** {list}', page_foot: '/setup • Manage Server required',
    hero_kicker: 'AI SERVER SETUP', hero_head: 'Describe it. Get a server.', hero_sub: 'Roles, channels, permissions and Gigglo, all set up.',
    s1: 'Describe', s1b: 'Tell the AI what you want', s2: 'Preview', s2b: 'See everything first', s3: 'Build', s3b: 'One click, fully set up',
    L_roles: 'Roles', L_channels: 'Channels', L_categories: 'Categories', L_posts: 'Posts', L_features: 'Features', L_more: 'more', L_moreCats: 'more categories', L_noCategory: 'No category',
  },
  tr: {
    hub: 'Hayalindeki sunucuyu anlat, ben kurayım: **roller, kanallar, izinler, ticket ve Gigglo özellikleri**, hepsi hazır. Ya da hazır bir şablonla başla, bir şablonu içe aktar veya kendi sunucunu dışa aktar.\n\n✅ Önce her şeyi önizle\n✅ **Mevcut hiçbir şey değişmez ya da silinmez**\n✅ Tek tıkla tüm kurulumu geri al',
    hub_foot: 'Sunucuyu Yönet yetkisi gerekir • Gigglo\'nun Rolleri Yönet + Kanalları Yönet (ya da Yönetici) yetkisi olmalı',
    b_ai: 'YZ ile kur', b_tpl: 'Şablonlar', b_imp: 'İçe aktar', b_exp: 'Dışa aktar', b_undo: 'Geri al', b_back: 'Geri', b_link: 'Link yapıştır',
    b_go: 'Kur', b_chg: 'YZ ile değiştir', b_cancel: 'İptal', b_save: 'Dosya kaydet', b_yes_undo: 'Evet, geri al', b_open: 'Kurulumu aç',
    tg_features: 'Gigglo özellikleri', tg_posts: 'Mesajlar', tg_style: 'İsimler', on: 'Açık', off: 'Kapalı', st_emoji: 'Emojili', st_clean: 'Sade',
    m_ai_title: 'Sunucunu anlat', m_ai_label: 'Nasıl bir sunucu olsun?',
    m_ai_ph: 'Mağazası, ticket sistemi, yetkili alanı ve samimi bir topluluğu olan bir Minecraft survival sunucusu…',
    m_chg_title: 'Planı değiştir', m_chg_label: 'Ne değişsin?', m_chg_ph: 'Bir müzik kategorisi ekle ve destek alanını gizli yap',
    m_link_title: 'Şablon linkini içe aktar', m_link_label: 'Discord şablon linki veya kodu', m_link_ph: 'discord.new/AbCdEf123',
    thinking: '## ✨ Sunucun tasarlanıyor…\nBu yaklaşık 10 ila 40 saniye sürer.',
    loading_link: '## 📥 Şablon yükleniyor…',
    tpl_text: '## 📚 Şablonlar\nÖnizlemek için birini seç. Kurmadan önce yine YZ ile değiştirebilirsin.', tpl_ph: 'Bir şablon seç…',
    imp_text: '## 📥 İçe aktar\nBaşka bir yerden düzen getir:\n• **Discord şablon linki**: aşağıdaki düğmeye bas ve yapıştır (discord.new/…)\n• **Gigglo şablon dosyası**: `/setup file:` komutunu çalıştır ve `.json` dosyasını ekle (Dışa aktar ile yapılır)\n\nİçe aktarılan her şey önce kontrol edilir: linkler, davetler ve tehlikeli yetkiler her zaman çıkarılır.',
    exp_text: '## 📤 Sunucun şablon olarak\nİstediğin sunucuya `/setup file:` ile içe aktarabilirsin. Roller, kanallar ve izinler var, **mesaj ve üye yok**.',
    exp_empty: '❌ Dışa aktarılacak bir şey yok. Bu sunucuda okuyabildiğim kanal yok.',
    src_ai: 'YZ tasarımı', src_tpl: 'Şablon', src_link: 'Discord şablonu', src_file: 'Şablon dosyası',
    prev_info: '**Sadece ekler.** Mevcut hiçbir şey değişmez ya da silinmez. Yaklaşık {s} saniye sürer.',
    prev_opts: 'Gigglo özellikleri: {f} • Mesajlar: {p} • İsimler: {n}',
    prev_foot: 'İstediğini YZ ile değiştir, sonra Kur\'a bas. Geri alma her zaman tek tık uzakta.',
    w_head: '⚠️ Güvenli ve geçerli kalması için düzeltildi:',
    w_trim_roles: 'fazla roller çıkarıldı ({n})', w_dup_role: 'aynı roller birleştirildi', w_perm_dropped: 'tehlikeli yetkiler kaldırıldı ({n})',
    w_joinable_stripped: 'kendi seçilen rollerin yetkisi yok', w_unknown_role: 'bilinmeyen rol referansları yok sayıldı', w_trim_categories: 'fazla kategoriler çıkarıldı ({n})',
    w_dup_loose: 'aynı kategorisiz kanallar birleştirildi', w_trim_channels: 'fazla kanallar çıkarıldı', w_dup_channel: 'aynı kanallar birleştirildi', w_empty_category: 'boş kategoriler çıkarıldı',
    w_private_nobody: 'gizli bir alanı açacak yetkili rolü yoktu', w_feature_dropped: 'olmayan bir kanalı gösteren özellik atlandı',
    prog_title: '## ⏳ Sunucun kuruluyor…', prog_foot: 'Bu mesajı açık tut. Yaklaşık {s} saniye sürer.',
    ph_roles: 'Roller', ph_channels: 'Kanallar', ph_posts: 'Mesajlar', ph_features: 'Gigglo özellikleri',
    done_kicker: 'KURULUM TAMAM', done_kicker2: 'KURULUM SORUNLARLA BİTTİ', done_head: 'Sunucun hazır', done_head2: 'Çoğu kuruldu, birkaç sorun var',
    done_sub: '{s} saniyede kuruldu.', done_title: '## ✅ {name}',
    tile_roles: 'Roller', tile_cats: 'Kategoriler', tile_channels: 'Kanallar', tile_features: 'Özellikler',
    d_reused: '↻ {n} tanesi zaten vardı ve yeniden kullanıldı.', d_failed: '⚠️ {n} tanesi oluşturulamadı: {list}',
    d_perm: '🔑 Gigglo\'nun burada bir yetkisi eksik. Ona **Yönetici** ya da **Rolleri Yönet** ve **Kanalları Yönet** yetkisi ver, sonra kurulumu tekrar çalıştır (biten kısımlar yeniden kullanılır).',
    d_reduced: '🔑 Bazı rol yetkileri Gigglo\'nun kendi yetkileriyle sınırlandı.', d_fallback: 'ℹ️ Topluluk açık olmadığı için duyuru, forum ve sahne kanalları yazı ya da ses kanalı oldu.',
    d_aborted: '⏹️ Erken durdu ({why}). Devam etmek için tekrar çalıştır, biten kısımlar yeniden kullanılır.', d_max_roles: 'rol sınırı', d_roles: 'rol hataları', d_channels: 'kanal hataları',
    d_reorder: '💡 İpucu: yeni roller doğru sıralansın diye Gigglo\'nun rolünü Sunucu Ayarları → Roller listesinin en üstüne sürükle.',
    d_undo: 'Fikrini mi değiştirdin? **Geri al**, az önce oluşturulanları ve sadece onları siler.',
    f_tickets: 'Ticket', f_guard: 'Guard', f_modlog: 'Mod log', f_voiceRooms: 'Özel ses odaları', f_selfRoles: 'Rol seçimi', f_skipped: 'kullanılamıyor',
    f_head: '**Gigglo özellikleri**',
    undo_none: 'Bu sunucuda geri alınacak bir kurulum yok.',
    undo_ask: '## ↩️ Son kurulumu geri al\n**{name}**, {when} kuruldu.\nBu işlem, kurulumun oluşturduğu **{ch}** kanalı ve **{roles}** rolü siler; içlerine yazılan her şey de gider. Önceden var olanlara asla dokunulmaz.',
    undo_prog: '## ↩️ Geri alınıyor…', undo_done: '## ✅ Geri alındı\n{d} öğe silindi.', undo_gone: ' {g} tanesi zaten yoktu.', undo_failed: ' {f} tanesi silinemedi (Gigglo\'nun yetkilerini kontrol et).',
    sr_title: '🎭 Rollerini seç', sr_text: 'Menüden rol seç. Bir rolü almak için tekrar seç.', sr_ph: 'Rol seç…',
    sr_added: '✅ Eklendi: {list}', sr_removed: '➖ Alındı: {list}', sr_none: 'Bir şey değişmedi.', sr_fail: '❌ Rollerini değiştiremedim. Bir yöneticiden yetkilerimi ve rol sıramı kontrol etmesini iste.',
    err_guild: 'Bu sadece sunucularda çalışır.', err_admin: '❌ **Sunucuyu Yönet** yetkisi gerekiyor.', err_yours: 'Bu menü başkasına ait. Kendin için `/setup` çalıştır.',
    err_expired: '⌛ Bu kurulumun süresi doldu. `/setup` komutunu tekrar çalıştır.', err_busy: '⏳ Bu sunucuda zaten bir kurulum çalışıyor. Bitmesini bekle.',
    err_bot: '❌ Henüz kuramıyorum. **Yönetici** ya da **Rolleri Yönet** ve **Kanalları Yönet** yetkisi lazım.\nEksik: {list}',
    err_capacity: '❌ Bu, Discord sınırlarını aşar (rol {roles}/{rl}, kanal {ch}/{cl}). Daha küçük bir plan seç.',
    err_file_big: '❌ Dosya çok büyük (en fazla 256 KB).', err_file_json: '❌ Bu dosya geçerli bir JSON değil.', err_file_format: '❌ Bu bir Gigglo şablon dosyası değil.',
    err_file_version: '❌ Bu şablon daha yeni bir Gigglo ile yapılmış.', err_file_empty: '❌ Bu şablonda hiç kanal yok.', err_file_bad: '❌ Discord\'da barındırılan bir `.json` dosyası ekle.',
    err_link: '❌ Bu bir Discord şablon linkine benzemiyor. Örnek: `discord.new/AbCdEf123`', err_link_404: '❌ O şablonu bulamadım. Link doğru mu?',
    err_link_fail: '❌ Discord o şablonu yüklememe izin vermedi. Biraz sonra tekrar dene.', err_prompt: '❌ Önce sunucuyu birkaç kelimeyle anlat.',
    err_generic: '❌ Bir şeyler ters gitti. Hiçbir şey değişmedi.',
    ai_not_ready: '❌ Yapay zekâ henüz kurulu değil. Bunun yerine bir şablon seç, YZ olmadan çalışır.', ai_auth: '❌ Yapay zekâ henüz kurulu değil. Bunun yerine bir şablon seç.',
    ai_disabled: '❌ Bu sunucuda yapay zekâ kapalı. Bunun yerine bir şablon seç.', ai_slow: '⏳ Biraz yavaş, {s} saniye sonra tekrar dene.',
    ai_daily: '❌ Günlük yapay zekâ limiti doldu. Şablonlar yine çalışır.', ai_quota: '⏳ Yapay zekâ şu an yoğun. Bir dakika sonra dene ya da bir şablon seç.',
    ai_busy: '⏳ Yapay zekâ zamanında cevap vermedi. Tekrar dene ya da bir şablon seç.', ai_blocked: '❌ Yapay zekâ bu isteği yapamadı. Sunucuyu başka türlü anlat.',
    ai_fail: '❌ Yapay zekâ kullanılabilir bir plan çıkaramadı. Biraz farklı anlatmayı dene.',
    cancelled: 'İptal edildi. Hiçbir şey değişmedi. İstediğin zaman `/setup` çalıştır.', working: 'Zaten üzerinde çalışıyorum…',
    cmd_desc: 'Yapay zekâ ile tüm sunucuyu kur: roller, kanallar, izinler ve Gigglo özellikleri', o_prompt: 'İstediğin sunucuyu anlat', o_link: 'İçe aktarılacak Discord şablon linki veya kodu', o_file: 'İçe aktarılacak Gigglo şablon dosyası (.json)',
    page_1: '**Tüm sunucuyu tek seferde kur.** Yapay zekâya ne istediğini söyle, bir şablon seç ya da bir düzen içe aktar. Gigglo rolleri, kategorileri, kanalları ve izinleri oluşturur; ardından ticket, Guard, mod log, özel ses odaları ve rol seçimini senin için kurar.',
    page_2: '**Nasıl çalışır**\n1. `/setup` çalıştır (Sunucuyu Yönet gerekir)\n2. Anlat, bir şablon seç ya da içe aktar\n3. Önizlemeye bak, istersen YZ ile değiştir\n4. **Kur**\'a bas; **Geri al** ile istediğin zaman geri dön\n\n**Mevcut hiçbir şey değişmez ya da silinmez.**',
    page_3: '**Şablonlar:** {list}', page_foot: '/setup • Sunucuyu Yönet gerekir',
    hero_kicker: 'YZ SUNUCU KURULUMU', hero_head: 'Anlat. Sunucun hazır.', hero_sub: 'Roller, kanallar, izinler ve Gigglo, hepsi kurulu.',
    s1: 'Anlat', s1b: 'Yapay zekâya ne istediğini söyle', s2: 'Önizle', s2b: 'Önce her şeyi gör', s3: 'Kur', s3b: 'Tek tık, tamamen hazır',
    L_roles: 'Roller', L_channels: 'Kanallar', L_categories: 'Kategoriler', L_posts: 'Mesajlar', L_features: 'Özellikler', L_more: 'daha', L_moreCats: 'kategori daha', L_noCategory: 'Kategorisiz',
  },
};
export const langOf = (l) => (l === 'tr' ? 'tr' : 'en');
export const t = (lang, key, p) => fill((TEXT[langOf(lang)] && TEXT[langOf(lang)][key]) ?? TEXT.en[key] ?? key, p);
const pickName = (o, lang) => o[langOf(lang)] || o.en;
const clip = (s, n) => (n <= 0 ? '' : String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));

/* ------------------------------------------------------------------ small pure helpers */
export const CDN_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);
const FEATURE_ORDER = ['tickets', 'guard', 'modlog', 'voiceRooms', 'selfRoles'];
const SAFE_SELF_BITS = permBits(PRESETS.member); // a self-pick role may carry nothing beyond what an ordinary member role has
const AI_ERRORS = { not_ready: 'ai_not_ready', auth: 'ai_auth', disabled: 'ai_disabled', slow: 'ai_slow', daily_user: 'ai_daily', daily_global: 'ai_daily', daily_security: 'ai_daily', quota: 'ai_quota', busy: 'ai_busy', blocked: 'ai_blocked' };
export const aiErrorText = (lang, e) => t(lang, AI_ERRORS[e?.error] || 'ai_fail', { s: Math.max(1, Math.ceil((e?.retryAfterMs || 5000) / 1000)) });
const FILE_ERRORS = { too_big: 'err_file_big', json: 'err_file_json', shape: 'err_file_format', format: 'err_file_format', version: 'err_file_version', empty: 'err_file_empty' };
export const planErrorText = (lang, e) => t(lang, FILE_ERRORS[e?.code] || 'err_file_format');

const bar = (done, total, n = 10) => { const k = total ? Math.min(n, Math.floor((done / total) * n)) : 0; return `${'▰'.repeat(k)}${'▱'.repeat(n - k)} ${total ? Math.min(100, Math.round((done / total) * 100)) : 0}%`; };
const relTime = (ms) => `<t:${Math.floor(ms / 1000)}:R>`;

/** Discord's own shapes from a discord.js guild, so fromRaw() can read a live server. */
export function rawOfGuild(guild) {
  const roles = [...guild.roles.cache.values()].map((r) => ({ id: r.id, name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: r.permissions.bitfield, managed: r.managed, position: r.position }));
  const channels = [...guild.channels.cache.values()].map((c) => ({
    id: c.id, type: c.type, name: c.name, topic: c.topic ?? undefined, parent_id: c.parentId ?? null, position: c.rawPosition ?? c.position ?? 0,
    user_limit: c.userLimit, rate_limit_per_user: c.rateLimitPerUser,
    permission_overwrites: [...(c.permissionOverwrites?.cache?.values?.() ?? [])].map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield })),
  }));
  return { roles, channels };
}
/** A Discord template's serialized guild: overwrite types can be "role"/"member", and @everyone has id 0. */
export function rawOfTemplate(serialized) {
  const fix = (o) => ({ ...o, type: o.type === 'role' || Number(o.type) === 0 ? 0 : 1 });
  return { roles: serialized?.roles || [], channels: (serialized?.channels || []).map((c) => ({ ...c, permission_overwrites: (c.permission_overwrites || []).map(fix) })) };
}

/* ------------------------------------------------------------------ the undo record store (memory, plus Postgres when it answers) */
const within = (p, ms = 4000) => Promise.race([p, new Promise((_, rej) => { const h = setTimeout(() => rej(new Error('timeout')), ms); h.unref?.(); })]);
export function makeStore(sql) {
  const mem = new Map();
  let ready = null;
  const init = () => (ready ||= sql
    ? within(sql`CREATE TABLE IF NOT EXISTS setup_undo (guild_id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at BIGINT NOT NULL)`).then(() => true).catch(() => false)
    : Promise.resolve(false));
  return {
    async save(gid, rec) {
      mem.set(gid, rec);
      if (await init()) { try { await within(sql`INSERT INTO setup_undo (guild_id, data, created_at) VALUES (${gid}, ${JSON.stringify(rec)}, ${rec.at}) ON CONFLICT (guild_id) DO UPDATE SET data = EXCLUDED.data, created_at = EXCLUDED.created_at`); } catch { /* memory still has it */ } }
    },
    async load(gid) {
      if (mem.has(gid)) return mem.get(gid);
      if (await init()) { try { const rows = await within(sql`SELECT data FROM setup_undo WHERE guild_id = ${gid}`); if (rows?.[0]) { const v = JSON.parse(rows[0].data); mem.set(gid, v); return v; } } catch { /* no record */ } }
      return null;
    },
    async clear(gid) {
      mem.delete(gid);
      if (await init()) { try { await within(sql`DELETE FROM setup_undo WHERE guild_id = ${gid}`); } catch { /* ignore */ } }
    },
  };
}

/* ------------------------------------------------------------------ Components V2 view */
const td = (s) => new TextDisplayBuilder().setContent(s);
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
/**
 * One container: optional picture on top, text blocks, a file, buttons/menus and a small footer.
 * Without `keep`, the message's old attachments are dropped (so a new picture replaces the old one); with `keep` the picture
 * already on the message stays (used for toggles, where the picture does not change).
 */
export function view({ image, blocks = [], rows = [], footer, files, keep = false, ephemeral = false } = {}) {
  const c = new ContainerBuilder();
  let first = true;
  const gap = () => { if (!first) c.addSeparatorComponents(sep()); first = false; };
  if (image) { c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${image}`))); first = false; }
  let budget = 3700 - (footer ? footer.length : 0);
  for (const b of blocks) {
    if (!b) continue;
    if (typeof b === 'object') { gap(); c.addFileComponents(new FileBuilder().setURL(`attachment://${b.file}`)); continue; }
    const s = clip(b, Math.max(0, Math.min(1900, budget)));
    if (!s) continue;
    budget -= s.length;
    gap(); c.addTextDisplayComponents(td(s));
  }
  const rs = rows.filter(Boolean);
  if (rs.length) { gap(); c.addActionRowComponents(...rs); }
  if (footer) { gap(); c.addTextDisplayComponents(td(`-# ${footer}`)); }
  const out = payload(c, ephemeral);
  if (files?.length) out.files = files;
  if (!keep) out.attachments = [];
  return out;
}
const btn = (id, label, style = ButtonStyle.Secondary, { emoji, disabled } = {}) => {
  const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  if (emoji) b.setEmoji(emoji);
  if (disabled) b.setDisabled(true);
  return b;
};
const rowOf = (...c) => new ActionRowBuilder().addComponents(...c);
const png = (buf, name) => new AttachmentBuilder(buf, { name });

/* ------------------------------------------------------------------ the module */
/**
 * @param {object} G  the shared bot context ({ client, def, get, sql })
 * @param {object} [deps]  injectable for tests: draw, aiPlan, store, now, sleep, pause, owners, fetchFn
 */
export async function install(G, deps = {}) {
  const { client } = G;
  const now = deps.now || (() => Date.now());
  const draw = deps.draw || drawSetupCard;
  const aiPlan = deps.aiPlan || ((o) => (typeof globalThis.__aiPlan === 'function' ? globalThis.__aiPlan(o) : { error: 'not_ready' }));
  const fetchFn = deps.fetchFn || fetch;
  const store = deps.store || makeStore(G.sql);
  const ownerIds = deps.owners || (() => (process.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const buildOpts = { ...(deps.sleep ? { sleep: deps.sleep } : {}), ...(deps.pause != null ? { pause: deps.pause } : {}) };
  const getLang = async (gid) => { try { return langOf(await G.get(gid, 'language')); } catch { return 'en'; } };

  globalThis.__setupHooks = globalThis.__setupHooks || {};
  const hooks = () => globalThis.__setupHooks;

  /* ---- sessions (a plan waiting for the "Build" press) */
  const sessions = new Map();
  const TTL = 30 * 60 * 1000, MAX_SESSIONS = 300;
  const prune = () => {
    const t0 = now();
    for (const [k, s] of sessions) if (t0 - s.at > TTL) sessions.delete(k);
    while (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
  };
  const openSession = (s) => { prune(); const id = randomBytes(5).toString('hex'); sessions.set(id, { ...s, id, at: now() }); return sessions.get(id); };
  const getSession = (sid) => { const s = sessions.get(sid); if (!s) return null; if (now() - s.at > TTL) { sessions.delete(sid); return null; } s.at = now(); return s; };
  const building = new Set(); // guild ids with a build or undo running
  const thinking = new Set(); // user ids waiting for the AI

  /* ---- permissions and replies */
  const isOwner = (id) => ownerIds().includes(String(id));
  const isAdmin = (i) => isOwner(i.user.id) || !!i.memberPermissions?.has?.(P.ManageGuild) || !!i.memberPermissions?.has?.(P.Administrator);
  const eph = (text) => view({ blocks: [text], ephemeral: true });
  /** Common checks for every press. Returns the language, or null after replying. */
  async function gate(i, ownerId) {
    const gid = i.guildId;
    const lang = await getLang(gid);
    if (!gid || !i.guild) { await i.reply(eph(t(lang, 'err_guild'))); return null; }
    if (ownerId && String(i.user.id) !== String(ownerId)) { await i.reply(eph(t(lang, 'err_yours'))); return null; }
    if (!isAdmin(i)) { await i.reply(eph(t(lang, 'err_admin'))); return null; }
    return lang;
  }
  const sessionOf = async (i, sid, lang) => {
    const s = getSession(sid);
    if (!s || s.gid !== i.guildId) { await i.reply(eph(t(lang, 'err_expired'))); return null; }
    if (String(s.uid) !== String(i.user.id)) { await i.reply(eph(t(lang, 'err_yours'))); return null; }
    return s;
  };

  /* ---- pictures (the hero never changes per language, so it is drawn once) */
  const heroCache = new Map();
  const safeDraw = async (data) => { try { return await within(Promise.resolve(draw(data)), 9000); } catch (e) { console.error('[setup] card failed:', e?.message || e); return null; } };
  async function heroPng(lang) {
    if (heroCache.has(lang)) return heroCache.get(lang);
    const buf = await safeDraw({
      mode: 'hero', kicker: t(lang, 'hero_kicker'), headline: t(lang, 'hero_head'), sub: t(lang, 'hero_sub'),
      steps: [{ title: t(lang, 's1'), sub: t(lang, 's1b') }, { title: t(lang, 's2'), sub: t(lang, 's2b') }, { title: t(lang, 's3'), sub: t(lang, 's3b') }],
    });
    if (Buffer.isBuffer(buf)) heroCache.set(lang, buf);
    return buf;
  }
  const labels = (lang) => ({ roles: t(lang, 'L_roles'), channels: t(lang, 'L_channels'), categories: t(lang, 'L_categories'), posts: t(lang, 'L_posts'), features: t(lang, 'L_features'), more: t(lang, 'L_more'), moreCats: t(lang, 'L_moreCats'), noCategory: t(lang, 'L_noCategory') });

  /* ---- hub */
  async function hubView(lang, uid, gid) {
    const has = !!(await store.load(gid).catch(() => null));
    const img = await heroPng(lang);
    return view({
      image: img ? 'setup-hero.png' : null, files: img ? [png(img, 'setup-hero.png')] : undefined,
      blocks: [t(lang, 'hub')],
      rows: [rowOf(
        btn(`ss:ai:${uid}`, t(lang, 'b_ai'), ButtonStyle.Success, { emoji: '✨' }),
        btn(`ss:tpl:${uid}`, t(lang, 'b_tpl'), ButtonStyle.Secondary, { emoji: '📚' }),
        btn(`ss:imp:${uid}`, t(lang, 'b_imp'), ButtonStyle.Secondary, { emoji: '📥' }),
        btn(`ss:exp:${uid}`, t(lang, 'b_exp'), ButtonStyle.Secondary, { emoji: '📤' }),
        btn(`ss:undo:${uid}`, t(lang, 'b_undo'), ButtonStyle.Secondary, { emoji: '↩️', disabled: !has }),
      )],
      footer: t(lang, 'hub_foot'),
    });
  }
  const homeRow = (lang, uid) => rowOf(btn(`ss:home:${uid}`, t(lang, 'b_back'), ButtonStyle.Secondary, { emoji: '⬅️' }));

  /* ---- plan sources */
  const aiCall = async (i, lang, prompt, current) => {
    const r = await aiPlan({ userId: i.user.id, guildId: i.guildId, system: systemPrompt(lang), prompt: userPrompt({ prompt, current, lang }), schema: PLAN_SCHEMA, validate: (raw) => validatePlan(raw) });
    if (!r || r.error || !r.value?.plan) return { error: aiErrorText(lang, r || { error: 'fail' }) };
    return { plan: r.value.plan, warnings: r.value.warnings || [] };
  };
  async function downloadTemplateFile(att, lang) {
    if (!att?.url) return { error: t(lang, 'err_file_bad') };
    let host = '';
    try { const u = new URL(att.url); host = u.protocol === 'https:' ? u.hostname : ''; } catch { /* ignore */ }
    if (!CDN_HOSTS.has(host)) return { error: t(lang, 'err_file_bad') };
    if (Number(att.size) > LIMITS.file) return { error: t(lang, 'err_file_big') };
    try {
      const res = await fetchFn(att.url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return { error: t(lang, 'err_file_bad') };
      const text = Buffer.from(await res.arrayBuffer()).toString('utf8');
      return { text };
    } catch { return { error: t(lang, 'err_file_bad') }; }
  }
  const fromFileText = (text, lang) => {
    try { const r = parseTemplateFile(text); return { plan: r.plan, warnings: r.warnings, label: r.meta.name }; } catch (e) { return { error: planErrorText(lang, e) }; }
  };
  async function fromTemplateLink(text, lang) {
    const code = parseTemplateCode(text);
    if (!code) return { error: t(lang, 'err_link') };
    let tpl;
    try { tpl = await client.fetchGuildTemplate(code); } catch (e) { return { error: t(lang, e?.code === 10057 || e?.status === 404 ? 'err_link_404' : 'err_link_fail') }; }
    try {
      const { plan, warnings } = validatePlan(fromRaw(rawOfTemplate(tpl.serializedGuild || tpl.serialized_source_guild), { guildId: '0', name: tpl.name || '' }));
      return { plan, warnings, label: tpl.name || '' };
    } catch (e) { return { error: planErrorText(lang, e) }; }
  }

  /* ---- preview */
  const warnLines = (lang, warnings) => {
    const seen = new Set();
    const bits = [];
    for (const w of warnings || []) {
      if (seen.has(w.code) || !TEXT.en[`w_${w.code}`]) continue;
      seen.add(w.code);
      bits.push(t(lang, `w_${w.code}`, { n: w.n ?? 1 }));
      if (bits.length >= 4) break;
    }
    return bits.length ? `${t(lang, 'w_head')}\n${bits.map((b) => `• ${b}`).join('\n')}` : '';
  };
  const srcLabel = (s, lang) => (s.source.kind === 'template' ? s.source.label : t(lang, `src_${s.source.kind === 'ai' ? 'ai' : s.source.kind}`));
  async function planPng(s, lang) {
    return safeDraw({ mode: 'plan', kicker: t(lang, 'hero_kicker'), tag: srcLabel(s, lang), headline: s.plan.name, sub: s.plan.summary || '', ...planCardData(s.plan, statsOf(s.plan), labels(lang)) });
  }
  function previewView(s, lang, { note = '', fresh = null, keep = false } = {}) {
    const st = statsOf(s.plan);
    const o = s.options;
    const onoff = (b) => t(lang, b ? 'on' : 'off');
    const hasFeat = st.features.length > 0, hasPosts = st.posts > 0;
    const name = `## ${s.plan.name}${s.plan.summary ? `\n*${s.plan.summary}*` : ''}`;
    const feats = st.features.filter((f) => FEATURE_ORDER.includes(f)).map((f) => t(lang, `f_${f}`)).join(' • ');
    return view({
      image: s.png ? 'setup-plan.png' : null, files: fresh ? [png(fresh, 'setup-plan.png')] : undefined, keep,
      blocks: [
        note,
        name + (feats ? `\n-# ${feats}` : ''),
        warnLines(lang, s.warnings),
        `${t(lang, 'prev_info', { s: estimateSeconds(s.plan) })}\n-# ${t(lang, 'prev_opts', { f: hasFeat ? onoff(o.features) : '—', p: hasPosts ? onoff(o.posts) : '—', n: t(lang, o.style === 'clean' ? 'st_clean' : 'st_emoji') })}`,
      ],
      rows: [
        rowOf(
          btn(`ss:go:${s.id}`, t(lang, 'b_go'), ButtonStyle.Success, { emoji: '✅' }),
          btn(`ss:chg:${s.id}`, t(lang, 'b_chg'), ButtonStyle.Primary, { emoji: '✏️' }),
          btn(`ss:x:${s.id}`, t(lang, 'b_cancel'), ButtonStyle.Secondary, { emoji: '✖️' }),
        ),
        rowOf(
          btn(`ss:tg:${s.id}:features`, `${t(lang, 'tg_features')}: ${onoff(o.features)}`, ButtonStyle.Secondary, { disabled: !hasFeat }),
          btn(`ss:tg:${s.id}:posts`, `${t(lang, 'tg_posts')}: ${onoff(o.posts)}`, ButtonStyle.Secondary, { disabled: !hasPosts }),
          btn(`ss:tg:${s.id}:style`, `${t(lang, 'tg_style')}: ${t(lang, o.style === 'clean' ? 'st_clean' : 'st_emoji')}`, ButtonStyle.Secondary),
          btn(`ss:save:${s.id}`, t(lang, 'b_save'), ButtonStyle.Secondary, { emoji: '📤' }),
        ),
      ],
      footer: t(lang, 'prev_foot'),
    });
  }
  /** Draws the plan picture and shows the preview by editing the interaction's reply. */
  async function showPreview(i, s, lang, note = '') {
    s.png = await planPng(s, lang);
    await i.editReply(previewView(s, lang, { note, fresh: s.png }));
  }
  const newSession = (i, lang, got, source, prompt) => openSession({
    uid: i.user.id, gid: i.guildId, plan: got.plan, warnings: got.warnings, source, prompt, png: null,
    options: { features: true, posts: true, style: got.plan.style === 'clean' ? 'clean' : 'emoji' },
  });
  /** Start of a long step: a loading card in place of the message (components/modals) or a deferred reply (slash command). */
  const ack = (i, lang, key) => (i.isChatInputCommand?.() ? i.deferReply({ flags: MessageFlags.Ephemeral }) : i.update(view({ blocks: [t(lang, key)] })));
  const fail = (i, text) => i.editReply(view({ blocks: [text] }));

  /* ---- build */
  const PHASE = (lang, p) => t(lang, `ph_${p}`);
  const progressView = (lang, p, secs) => view({
    blocks: [`${t(lang, 'prog_title')}\n\`${bar(p.done, p.total)}\`\n${PHASE(lang, p.phase)}${p.label ? ` · ${clip(p.label, 60)}` : ''}`],
    footer: t(lang, 'prog_foot', { s: secs }),
  });
  async function doneView(i, s, res, lang, secs, { ephemeral = false } = {}) {
    const cats = res.channels.filter((c) => c.type === 'category' && !c.reused).length;
    const chans = res.channels.filter((c) => c.type !== 'category' && !c.reused).length;
    const okFeatures = res.features.filter((f) => f.ok).length;
    const bad = res.failed.length || res.aborted;
    const img = await safeDraw({
      mode: 'done', kicker: t(lang, bad ? 'done_kicker2' : 'done_kicker'), tag: s.plan.name, headline: t(lang, bad ? 'done_head2' : 'done_head'), sub: t(lang, 'done_sub', { s: secs }),
      tiles: [
        { label: t(lang, 'tile_roles'), count: res.created.roles.length }, { label: t(lang, 'tile_cats'), count: cats },
        { label: t(lang, 'tile_channels'), count: chans }, { label: t(lang, 'tile_features'), count: okFeatures },
      ],
    });
    const lines = [];
    if (res.reused) lines.push(t(lang, 'd_reused', { n: res.reused }));
    if (res.failed.length) {
      lines.push(t(lang, 'd_failed', { n: res.failed.length, list: res.failed.slice(0, 3).map((f) => clip(f.name, 30)).join(', ') + (res.failed.length > 3 ? '…' : '') }));
      if (res.failed.some((f) => f.code === 50013 || f.code === 50001)) lines.push(t(lang, 'd_perm'));
    }
    if (res.reducedPerms) lines.push(t(lang, 'd_reduced'));
    if (res.fallbacks) lines.push(t(lang, 'd_fallback'));
    if (res.aborted) lines.push(t(lang, 'd_aborted', { why: t(lang, res.aborted === 'max_roles' ? 'd_max_roles' : res.aborted === 'roles' ? 'd_roles' : 'd_channels') }));
    if (res.reordered === false && res.created.roles.length > 1) lines.push(t(lang, 'd_reorder'));
    const feat = res.features.map((f) => `${f.ok ? '✅' : f.skipped ? '➖' : '⚠️'} ${t(lang, `f_${f.name}`)}${f.skipped ? ` (${t(lang, 'f_skipped')})` : f.detail ? ` · ${clip(f.detail, 60)}` : ''}`);
    return view({
      image: img ? 'setup-done.png' : null, files: img ? [png(img, 'setup-done.png')] : undefined, ephemeral,
      blocks: [lines.join('\n'), feat.length ? `${t(lang, 'f_head')}\n${feat.join('\n')}` : '', t(lang, 'd_undo')],
      rows: res.created.roles.length || res.created.channels.length ? [rowOf(btn(`ss:undo:${i.user.id}`, t(lang, 'b_undo'), ButtonStyle.Secondary, { emoji: '↩️' }))] : [],
    });
  }
  async function build(i, s, lang) {
    const guild = i.guild;
    if (!guild.members?.me) await guild.members?.fetchMe?.().catch(() => null);
    const bot = checkBot(guild);
    if (!bot.ok) return i.reply(eph(t(lang, 'err_bot', { list: bot.missing.join(', ') })));
    const cap = capacity(guild, s.plan);
    if (!cap.ok) return i.reply(eph(t(lang, 'err_capacity', { roles: cap.roles, rl: cap.roleLimit, ch: cap.channels, cl: cap.channelLimit })));
    if (building.has(i.guildId)) return i.reply(eph(t(lang, 'err_busy')));
    building.add(i.guildId);
    const started = now();
    const secs = estimateSeconds(s.plan);
    try {
      await i.update(progressView(lang, { phase: 'roles', done: 0, total: 1 }, secs));
      let last = 0, chain = Promise.resolve();
      const onProgress = (p) => {
        const t0 = now();
        if (t0 - last < 2500 && p.done < p.total) return;
        last = t0;
        chain = chain.then(() => i.editReply(progressView(lang, p, secs))).catch(() => {});
      };
      const res = await applyPlan({ guild, plan: s.plan, options: s.options, hooks: hooks(), lang, onProgress, ...buildOpts });
      await chain;
      sessions.delete(s.id);
      if (res.created.roles.length || res.created.channels.length) await store.save(i.guildId, { at: now(), uid: i.user.id, name: s.plan.name, roles: res.created.roles, channels: res.created.channels });
      const took = Math.max(1, Math.round((now() - started) / 1000));
      try { await i.editReply(await doneView(i, s, res, lang, took)); } catch {
        // the interaction token ran out: say it in the channel instead
        try { await i.channel?.send?.(await doneView(i, s, res, lang, took)); } catch { /* nowhere left to say it */ }
      }
    } catch (e) {
      console.error('[setup] build failed:', e?.message || e);
      try { await i.editReply(view({ blocks: [t(lang, 'err_generic')] })); } catch { /* ignore */ }
    } finally { building.delete(i.guildId); }
  }

  /* ---- undo */
  async function askUndo(i, lang) {
    const rec = await store.load(i.guildId);
    if (!rec) return i.update(view({ blocks: [t(lang, 'undo_none')], rows: [homeRow(lang, i.user.id)] }));
    return i.update(view({
      blocks: [t(lang, 'undo_ask', { name: clip(rec.name, 40), when: relTime(rec.at), ch: rec.channels.length, roles: rec.roles.length })],
      rows: [rowOf(btn(`ss:udo:${i.user.id}`, t(lang, 'b_yes_undo'), ButtonStyle.Danger, { emoji: '↩️' }), btn(`ss:home:${i.user.id}`, t(lang, 'b_cancel'), ButtonStyle.Secondary, { emoji: '✖️' }))],
    }));
  }
  async function doUndo(i, lang) {
    const rec = await store.load(i.guildId);
    if (!rec) return i.update(view({ blocks: [t(lang, 'undo_none')], rows: [homeRow(lang, i.user.id)] }));
    if (building.has(i.guildId)) return i.reply(eph(t(lang, 'err_busy')));
    building.add(i.guildId);
    try {
      await i.update(view({ blocks: [`${t(lang, 'undo_prog')}\n\`${bar(0, 1)}\``] }));
      let last = 0, chain = Promise.resolve();
      const onProgress = (p) => {
        const t0 = now();
        if (t0 - last < 2500 && p.done < p.total) return;
        last = t0;
        chain = chain.then(() => i.editReply(view({ blocks: [`${t(lang, 'undo_prog')}\n\`${bar(p.done, p.total)}\``] }))).catch(() => {});
      };
      const out = await undoSetup(i.guild, rec, { onProgress, ...buildOpts });
      await chain;
      if (!out.failed) await store.clear(i.guildId);
      const text = t(lang, 'undo_done', { d: out.deleted }) + (out.gone ? t(lang, 'undo_gone', { g: out.gone }) : '') + (out.failed ? t(lang, 'undo_failed', { f: out.failed }) : '');
      await i.editReply(view({ blocks: [text], rows: [homeRow(lang, i.user.id)] }));
    } catch (e) {
      console.error('[setup] undo failed:', e?.message || e);
      try { await i.editReply(view({ blocks: [t(lang, 'err_generic')] })); } catch { /* ignore */ }
    } finally { building.delete(i.guildId); }
  }

  /* ---- export */
  async function doExport(i, lang) {
    let plan, warnings;
    try { ({ plan, warnings } = validatePlan(fromRaw(rawOfGuild(i.guild), { guildId: i.guild.id, name: i.guild.name }))); } catch { return i.reply(eph(t(lang, 'exp_empty'))); }
    const name = `gigglo-template-${slug(plan.name, 40) || 'server'}.json`;
    const file = new AttachmentBuilder(Buffer.from(exportFile(plan, { name: plan.name }), 'utf8'), { name });
    return i.reply(view({ blocks: [t(lang, 'exp_text'), warnLines(lang, warnings), { file: name }], files: [file], ephemeral: true }));
  }
  async function saveSessionFile(i, s, lang) {
    const name = `gigglo-template-${slug(s.plan.name, 40) || 'server'}.json`;
    const file = new AttachmentBuilder(Buffer.from(exportFile(s.plan, { name: s.plan.name }), 'utf8'), { name });
    return i.reply(view({ blocks: [t(lang, 'exp_text'), { file: name }], files: [file], ephemeral: true }));
  }

  /* ---- modals */
  const modal = (id, title, label, ph, { long = true, max = 1000, min = 1 } = {}) => new ModalBuilder().setCustomId(id).setTitle(clip(title, 45)).addComponents(rowOf(
    new TextInputBuilder().setCustomId('text').setLabel(clip(label, 45)).setPlaceholder(clip(ph, 100)).setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(true).setMinLength(min).setMaxLength(max),
  ));

  /* ---- entry points */
  async function openHub(i, lang) {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    return i.editReply(await hubView(lang, i.user.id, i.guildId));
  }
  async function planFromText(i, lang, prompt, from) {
    const text = String(prompt || '').trim();
    if (text.length < 3) return i.reply(eph(t(lang, 'err_prompt')));
    if (thinking.has(i.user.id)) return i.reply(eph(t(lang, 'working')));
    thinking.add(i.user.id);
    try {
      await ack(i, lang, 'thinking');
      const got = await aiCall(i, lang, text.slice(0, 1000));
      if (got.error) return await fail(i, got.error);
      const s = newSession(i, lang, got, { kind: 'ai' }, text);
      return await showPreview(i, s, lang);
    } finally { thinking.delete(i.user.id); }
  }
  async function planFromLink(i, lang, text) {
    await ack(i, lang, 'loading_link');
    const got = await fromTemplateLink(text, lang);
    if (got.error) return fail(i, got.error);
    return showPreview(i, newSession(i, lang, got, { kind: 'link', label: got.label }), lang);
  }
  async function refine(i, lang, s, text) {
    const want = String(text || '').trim();
    if (want.length < 3) return i.reply(eph(t(lang, 'err_prompt')));
    if (thinking.has(i.user.id)) return i.reply(eph(t(lang, 'working')));
    thinking.add(i.user.id);
    try {
      await i.update(view({ blocks: [t(lang, 'thinking')] }));
      const got = await aiCall(i, lang, want.slice(0, 1000), s.plan);
      if (got.error) return await showPreview(i, s, lang, got.error);
      s.plan = got.plan; s.warnings = got.warnings; s.source = { kind: 'ai' }; s.prompt = want;
      return await showPreview(i, s, lang);
    } finally { thinking.delete(i.user.id); }
  }

  /* ---- self roles: a stateless menu (the options ARE the allowed roles; every press re-checks the role is still harmless) */
  const roleOk = (guild, role) => !!role && !role.managed && role.id !== guild.id && (BigInt(role.permissions?.bitfield ?? 0n) & ~SAFE_SELF_BITS) === 0n && role.editable !== false;
  async function pickRoles(i) {
    const lang = await getLang(i.guildId);
    if (!i.guild) return i.reply(eph(t(lang, 'err_guild')));
    const allowed = new Set((i.component?.options || []).map((o) => String(o.value)));
    const ids = [...new Set(i.values.map(String))].filter((v) => allowed.has(v));
    const member = i.member?.roles?.cache ? i.member : await i.guild.members.fetch(i.user.id).catch(() => null);
    if (!member) return i.reply(eph(t(lang, 'sr_fail')));
    const add = [], remove = [];
    for (const id of ids) {
      const role = i.guild.roles.cache.get(id);
      if (!roleOk(i.guild, role)) continue;
      (member.roles.cache.has(id) ? remove : add).push(role);
    }
    try {
      if (add.length) await member.roles.add(add.map((r) => r.id), 'Gigglo self roles');
      if (remove.length) await member.roles.remove(remove.map((r) => r.id), 'Gigglo self roles');
    } catch { return i.reply(eph(t(lang, 'sr_fail'))); }
    const names = (list) => list.map((r) => `**${clip(r.name, 40)}**`).join(', ');
    const out = [add.length ? t(lang, 'sr_added', { list: names(add) }) : '', remove.length ? t(lang, 'sr_removed', { list: names(remove) }) : ''].filter(Boolean).join('\n') || t(lang, 'sr_none');
    return i.reply(eph(out));
  }
  hooks().selfRoles = {
    async apply({ guild, params, ref, lang }) {
      const ch = ref.channel(params?.channel);
      if (!ch?.send) return { ok: false, detail: 'no channel' };
      if (ref.fresh && !ref.fresh(params.channel)) return { ok: true, detail: 'kept' };
      const roles = ref.joinable().map((id) => guild.roles.cache.get(id)).filter((r) => roleOk(guild, r)).slice(0, 25);
      if (!roles.length) return { ok: false, detail: 'no roles' };
      // Role Studio posts the panel when it is loaded, so admins can edit it later with /roles; the plain menu is the fallback.
      const studio = globalThis.__dashHooks?.roles;
      if (studio?.fromSetup && await studio.fromSetup({ guild, channel: ch, roles, lang }).catch(() => false)) return { ok: true, detail: `${roles.length}` };
      const menu = new StringSelectMenuBuilder().setCustomId('ss:sr').setPlaceholder(t(lang, 'sr_ph')).setMinValues(1).setMaxValues(roles.length)
        .addOptions(roles.map((r) => ({ label: clip(r.name, 100), value: r.id })));
      await ch.send(view({ blocks: [`## ${t(lang, 'sr_title')}\n${t(lang, 'sr_text')}`], rows: [rowOf(menu)] }));
      return { ok: true, detail: `${roles.length}` };
    },
  };

  /* ---- the command */
  const data = new SlashCommandBuilder().setName('setup').setDescription(TEXT.en.cmd_desc.slice(0, 100))
    .setDescriptionLocalizations({ tr: TEXT.tr.cmd_desc.slice(0, 100) })
    .setDefaultMemberPermissions(P.ManageGuild)
    .addStringOption((o) => o.setName('prompt').setDescription(TEXT.en.o_prompt).setDescriptionLocalizations({ tr: TEXT.tr.o_prompt }).setMaxLength(1000))
    .addStringOption((o) => o.setName('link').setDescription(TEXT.en.o_link).setDescriptionLocalizations({ tr: TEXT.tr.o_link }).setMaxLength(200))
    .addAttachmentOption((o) => o.setName('file').setDescription(TEXT.en.o_file).setDescriptionLocalizations({ tr: TEXT.tr.o_file }));
  G.def({
    data,
    slashOnly: true,
    async execute(i) {
      const lang = await gate(i, null);
      if (!lang) return undefined;
      const file = i.options.getAttachment?.('file') ?? null, link = i.options.getString?.('link') ?? null, prompt = i.options.getString?.('prompt') ?? null;
      if (file) {
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const dl = await downloadTemplateFile(file, lang);
        if (dl.error) return fail(i, dl.error);
        const got = fromFileText(dl.text, lang);
        if (got.error) return fail(i, got.error);
        return showPreview(i, newSession(i, lang, got, { kind: 'file', label: got.label }), lang);
      }
      if (link) return planFromLink(i, lang, link);
      if (prompt) return planFromText(i, lang, prompt);
      return openHub(i, lang);
    },
  });

  /* ---- routing */
  async function route(i) {
    const id = i.customId;
    if (typeof id !== 'string' || !id.startsWith('ss:')) return;
    if (id === 'ss:sr') { if (i.isStringSelectMenu?.()) await pickRoles(i); return; }
    const [, action, a, b] = id.split(':');

    if (i.isModalSubmit?.()) {
      const text = i.fields.getTextInputValue('text');
      // action "m", kind in a, owner/session id in b
      const lang = await gate(i, a === 'chg' ? null : b);
      if (!lang) return;
      if (a === 'ai') return planFromText(i, lang, text);
      if (a === 'link') return planFromLink(i, lang, text);
      if (a === 'chg') { const s = await sessionOf(i, b, lang); if (s) return refine(i, lang, s, text); }
      return;
    }
    if (i.isStringSelectMenu?.()) {
      if (action !== 'tpick') return;
      const lang = await gate(i, a);
      if (!lang) return;
      const built = buildTemplate(i.values[0], lang);
      if (!built) return i.reply(eph(t(lang, 'err_generic')));
      await i.deferUpdate();
      return showPreview(i, newSession(i, lang, built, { kind: 'template', label: pickName(built.template.name, lang) }), lang);
    }
    if (!i.isButton?.()) return;

    // buttons that belong to a session carry its id, hub buttons carry the user id
    if (['go', 'chg', 'x', 'tg', 'save'].includes(action)) {
      const lang = await gate(i, null);
      if (!lang) return;
      const s = await sessionOf(i, a, lang);
      if (!s) return;
      if (action === 'go') return build(i, s, lang);
      if (action === 'chg') return i.showModal(modal(`ss:m:chg:${s.id}`, t(lang, 'm_chg_title'), t(lang, 'm_chg_label'), t(lang, 'm_chg_ph')));
      if (action === 'save') return saveSessionFile(i, s, lang);
      if (action === 'x') { sessions.delete(s.id); return i.update(view({ blocks: [t(lang, 'cancelled')], rows: [homeRow(lang, i.user.id)] })); }
      if (action === 'tg') {
        if (b === 'features') s.options.features = !s.options.features;
        else if (b === 'posts') s.options.posts = !s.options.posts;
        else if (b === 'style') s.options.style = s.options.style === 'clean' ? 'emoji' : 'clean';
        return i.update(previewView(s, lang, { keep: true }));
      }
      return;
    }
    const lang = await gate(i, a);
    if (!lang) return;
    if (action === 'open') { return openHub(i, lang); }
    if (action === 'home') { await i.deferUpdate(); return i.editReply(await hubView(lang, i.user.id, i.guildId)); }
    if (action === 'ai') return i.showModal(modal(`ss:m:ai:${i.user.id}`, t(lang, 'm_ai_title'), t(lang, 'm_ai_label'), t(lang, 'm_ai_ph'), { min: 8 }));
    if (action === 'imp') {
      return i.update(view({ blocks: [t(lang, 'imp_text')], rows: [rowOf(btn(`ss:link:${i.user.id}`, t(lang, 'b_link'), ButtonStyle.Primary, { emoji: '🔗' }), btn(`ss:home:${i.user.id}`, t(lang, 'b_back'), ButtonStyle.Secondary, { emoji: '⬅️' }))] }));
    }
    if (action === 'link') return i.showModal(modal(`ss:m:link:${i.user.id}`, t(lang, 'm_link_title'), t(lang, 'm_link_label'), t(lang, 'm_link_ph'), { long: false, max: 200, min: 6 }));
    if (action === 'tpl') {
      const menu = new StringSelectMenuBuilder().setCustomId(`ss:tpick:${i.user.id}`).setPlaceholder(t(lang, 'tpl_ph'))
        .addOptions(TEMPLATES.map((x) => ({ label: clip(pickName(x.name, lang), 100), description: clip(pickName(x.desc, lang), 100), value: x.id, emoji: x.emoji })));
      return i.update(view({ blocks: [t(lang, 'tpl_text')], rows: [rowOf(menu), homeRow(lang, i.user.id)] }));
    }
    if (action === 'exp') return doExport(i, lang);
    if (action === 'undo') return askUndo(i, lang);
    if (action === 'udo') return doUndo(i, lang);
  }
  client.on('interactionCreate', async (i) => {
    try { await route(i); } catch (e) {
      console.error('[setup]', e?.message || e);
      try {
        const lang = await getLang(i.guildId);
        if (i.replied || i.deferred) await i.followUp?.(eph(t(lang, 'err_generic')));
        else await i.reply?.(eph(t(lang, 'err_generic')));
      } catch { /* the interaction is gone */ }
    }
  });

  /* ---- the /help page */
  globalThis.__setupPage = async (lang, uid) => {
    const l = langOf(lang);
    const img = await heroPng(l);
    return {
      png: img || null,
      blocks: [t(l, 'page_1'), t(l, 'page_2'), t(l, 'page_3', { list: TEMPLATES.map((x) => pickName(x.name, l)).join(' • ') })],
      buttons: uid ? [btn(`ss:open:${uid}`, t(l, 'b_open'), ButtonStyle.Success, { emoji: '✨' })] : [],
      footer: t(l, 'page_foot'),
    };
  };
  return { route, sessions, store, building, makeStore };
}
