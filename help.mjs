// Categorized /help: a home page with the categories and a dropdown to open each one.
// Commands are grouped by name below; anything not listed falls into "Other" so new commands never disappear.
// Installed by app.ts through globalThis.__loadHelp (see install()).
import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder,
  MessageFlags, PermissionFlagsBits, SeparatorBuilder, SeparatorSpacingSize, StringSelectMenuBuilder, TextDisplayBuilder,
} from 'discord.js';
import { card, payload } from './v2.mjs';

const L = (en, tr, az) => ({ en, tr, az });
const pick = (o, lang) => o[lang] || o.en;

const CATEGORIES = [
  {
    id: 'economy', emoji: '💰', name: L('Economy', 'Ekonomi', 'İqtisadiyyat'),
    desc: L('Earn, spend and compare coins.', 'Coin kazan, harca ve karşılaştır.', 'Coin qazan, xərclə və müqayisə et.'),
    cmds: ['balance', 'daily', 'work', 'leaderboard', 'lottery'],
  },
  {
    id: 'luck', emoji: '🎰', name: L('Luck & Casino', 'Şans Oyunları', 'Şans Oyunları'),
    desc: L('Bet your coins on luck games.', 'Coinlerini şans oyunlarında dene.', 'Coinlərini şans oyunlarında sına.'),
    cmds: ['coinflip', 'bet', 'slots', 'dice', 'blackjack', 'roulette', 'wheel', 'mines', 'crash', 'plinko', 'baccarat',
      'limbo', 'horserace', 'highlow', 'war', 'rps'],
  },
  {
    id: 'brain', emoji: '🧠', name: L('Brain & Speed', 'Zeka ve Hız', 'Zəka və Sürət'),
    desc: L('Quizzes, riddles and reaction games.', 'Bilgi yarışması, bilmece ve refleks oyunları.', 'Viktorina, tapmaca və refleks oyunları.'),
    cmds: ['trivia', 'scramble', 'guessnumber', 'guess', 'number', 'emoji', 'reaction', 'riddle', 'mathquiz', 'anagram',
      'typerace', 'target', 'pick', 'duel'],
  },
  {
    id: 'fun', emoji: '🎉', name: L('Fun & Social', 'Eğlence ve Sosyal', 'Əyləncə və Sosial'),
    desc: L('Roasts, ratings, reactions and random fun.', 'Taşlama, puanlama, tepkiler ve rastgele eğlence.', 'Zarafat, qiymətləndirmə, reaksiyalar və təsadüfi əyləncə.'),
    cmds: ['8ball', 'choice', 'question', 'roast', 'compliment', 'ship', 'love', 'rate', 'hug', 'slap', 'pat', 'kiss', 'kill', 'lick', 'marry', 'divorce', 'fight',
      'highfive', 'iq', 'rizz', 'luck', 'power', 'vibe', 'fact', 'joke', 'dadjoke', 'wyr', 'horoscope', 'advice', 'story'],
  },
  {
    id: 'fest', emoji: '🎄', name: L('Winter Fest', 'Kış Festivali', 'Qış Festivalı'),
    desc: L('New Year festival: levels, advent calendar, teams, snowballs, quests and fireworks.', 'Yılbaşı festivali: seviye, advent takvimi, takımlar, kartopu, görevler ve havai fişek.', 'Yeni il festivalı: səviyyə, advent təqvimi, komandalar, qartopu, tapşırıqlar və atəşfəşanlıq.'),
    cmds: ['fest', 'snowball', 'wish', 'gift'],
  },
  {
    id: 'profile', emoji: '👤', name: L('Profile', 'Profil', 'Profil'),
    desc: L('Your card, level and progress.', 'Kartın, seviyen ve ilerlemen.', 'Kartın, səviyyən və irəliləyişin.'),
    cmds: ['profile'],
  },
  {
    id: 'voice', emoji: '🎙️', name: L('Voice Arena', 'Voice Arena', 'Voice Arena'),
    desc: L('Levels, streaks, quests and leaderboards for voice channels.', 'Ses kanalları için seviye, seri, görev ve sıralama.', 'Səs kanalları üçün səviyyə, seriya, tapşırıq və sıralama.'),
    cmds: ['voice', 'premium'],
  },
  {
    id: 'ai', emoji: '🤖', name: L('AI', 'Yapay Zekâ', 'Süni İntellekt'),
    desc: L('Ask questions, get code help, send a screenshot. Or just mention the bot.', 'Soru sor, kod yardımı al, ekran görüntüsü gönder. Ya da botu etiketle.', 'Sual ver, kod köməyi al, ekran görüntüsü göndər. Və ya botu etiketlə.'),
    cmds: ['ai'],
  },
  {
    id: 'setup', emoji: '✨', name: L('Server Setup', 'Sunucu Kurulumu', 'Server Quraşdırması'),
    desc: L('Describe a server and Gigglo builds it: roles, channels, permissions, tickets and more.', 'Bir sunucuyu anlat, Gigglo kursun: roller, kanallar, izinler, ticket ve fazlası.', 'Serveri təsvir et, Gigglo qursun: rollar, kanallar, icazələr, ticket və daha çoxu.'),
    cmds: ['setup'],
  },
  {
    id: 'apps', emoji: '📲', name: L('My Apps', 'Uygulamalarım', 'Tətbiqlərim'),
    desc: L('Add Gigglo to your own account and use it in DMs, group chats and any server.', 'Gigglo\'yu kendi hesabına ekle; DM\'de, grup sohbetinde ve her sunucuda kullan.', 'Gigglo-nu öz hesabına əlavə et; DM-də, qrup söhbətində və hər serverdə işlət.'),
    cmds: ['apps'],
  },
  {
    id: 'partner', virtual: true, emoji: '🛍️', name: L('Partner', 'Partner', 'Partner'),
    desc: L('Our partner: Kafkaz Shop, an official digital store.', 'Our partner: Kafkaz Shop, an official digital store.', 'Our partner: Kafkaz Shop, an official digital store.'),
    tag: L('Kafkaz Shop', 'Kafkaz Shop', 'Kafkaz Shop'), cmds: [],
  },
  {
    id: 'music', emoji: '🎵', name: L('Music', 'Müzik', 'Musiqi'),
    desc: L('Play songs in your voice channel.', 'Ses kanalında şarkı çal.', 'Səs kanalında mahnı oxut.'),
    cmds: ['play', 'pause', 'resume', 'skip', 'stop', 'queue', 'nowplaying', 'loop', 'volume', 'disconnect'],
  },
  {
    id: 'protect', emoji: '🛡️', name: L('Protection', 'Koruma', 'Qoruma'),
    desc: L('Kalkan security: anti-nuke, raid, files, backups.', 'Kalkan güvenlik: anti-nuke, baskın, dosya, yedek.', 'Kalkan təhlükəsizlik: anti-nuke, basqın, fayl, ehtiyat.'),
    cmds: [], // filled from the Kalkan command list
  },
  {
    id: 'mod', emoji: '🧹', name: L('Moderation', 'Moderasyon', 'Moderasiya'),
    desc: L('Ban, kick, mute, warn, cases, mod-log and chat cleanup. Right-click a person for the quick panel.', 'Yasakla, at, sustur, uyar, kayıtlar, mod-log ve sohbet temizliği. Hızlı panel için bir kişiye sağ tıkla.', 'Qadağan et, at, səssizə al, xəbərdar et, qeydlər, mod-log və söhbət təmizliyi. Sürətli panel üçün şəxsə sağ klik et.'),
    cmds: ['ban', 'kick', 'mute', 'warn', 'mod', 'purge', 'floodguard'],
  },
  {
    id: 'settings', emoji: '⚙️', name: L('Settings', 'Ayarlar', 'Ayarlar'),
    desc: L('Server settings and help.', 'Sunucu ayarları ve yardım.', 'Server ayarları və kömək.'),
    cmds: ['admin', 'ticket', 'botprofile', 'help'],
  },
  {
    id: 'community', emoji: '🎭', name: L('Community', 'Topluluk', 'İcma'),
    desc: L('Role Studio: design role panels with buttons or menus, and members pick their own roles.', 'Rol Stüdyosu: butonlu ya da menülü rol panelleri tasarla, üyeler rollerini kendisi seçsin.', 'Rol Studiyası: düyməli və ya menyulu rol panelləri hazırla, üzvlər rollarını özü seçsin.'),
    cmds: ['roles'],
  },
  {
    id: 'other', emoji: '🧩', name: L('Other', 'Diğer', 'Digər'),
    desc: L('Everything else.', 'Diğer her şey.', 'Qalan hər şey.'),
    cmds: [],
  },
];

// Voice Arena is one /voice command with many subcommands, so its /help page lists the subcommands one by one (grouped),
// with a banner picture and a Voice Setup button for admins. Subcommands that do not exist on the live command are skipped.
const VOICE_GROUPS = [
  {
    name: L('📊 Your stats', '📊 İstatistiklerin', '📊 Statistikan'),
    subs: [
      ['me', L('Your voice profile card (level, streak, time)', 'Ses profil kartın (seviye, seri, süre)', 'Səs profil kartın (səviyyə, seriya, vaxt)')],
      ['top', L('Voice leaderboard: today, week, month or all time', 'Ses sıralaması: bugün, hafta, ay ya da tüm zamanlar', 'Səs reytinqi: bu gün, həftə, ay və ya bütün zaman')],
      ['channels', L('The busiest voice channels this week', 'Bu haftanın en kalabalık ses kanalları', 'Bu həftənin ən sıx səs kanalları')],
      ['quests', L('Your daily and weekly quests', 'Günlük ve haftalık görevlerin', 'Gündəlik və həftəlik tapşırıqların')],
      ['wrapped', L('Your month in voice as a shareable picture', 'Ayını paylaşılabilir bir görsel olarak gör', 'Ayını paylaşıla bilən şəkil kimi gör')],
    ],
  },
  {
    name: L('⚔️ Compete & play', '⚔️ Yarış ve oyun', '⚔️ Yarış və oyun'),
    subs: [
      ['war', L('This week\'s clan war standings', 'Bu haftanın klan savaşı durumu', 'Bu həftənin klan müharibəsi vəziyyəti')],
      ['duel', L('Bet coins on who stays longer in voice', 'Kim sesde daha uzun kalır diye coin yatır', 'Kim səsdə daha uzun qalır deyə coin qoy')],
      ['game', L('Party games with the people in your voice channel: quiz, find the spy, two truths and a lie', 'Ses kanalındakilerle parti oyunları: bilgi yarışması, casusu bul, iki doğru bir yalan', 'Səs kanalındakılarla oyunlar: viktorina, casusu tap, iki doğru bir yalan')],
    ],
  },
  {
    name: L('🔒 Admin & privacy', '🔒 Yönetim ve gizlilik', '🔒 İdarə və məxfilik'),
    subs: [
      ['settings', L('Admins: open the Voice Arena settings (same as the Voice Setup button)', 'Yöneticiler: Voice Arena ayarlarını aç (Voice Kurulumu düğmesiyle aynı)', 'Adminlər: Voice Arena ayarlarını aç (Voice Quraşdırma düyməsi ilə eyni)')],
      ['forget', L('Delete your own voice stats on this server', 'Bu sunucudaki kendi ses istatistiklerini sil', 'Bu serverdəki öz səs statistikanı sil')],
    ],
  },
];
const QUICK = ['profile', 'daily', 'work', 'play', 'slots', 'trivia', 'voice', 'ai', 'admin', 'config'];

const TXT = {
  title: L('Gigglo — Commands', 'Gigglo — Komutlar', 'Gigglo — Komandalar'),
  intro: L(
    'Pick a category from the menu below. Use `/` or the server prefix for text commands.',
    'Aşağıdaki menüden bir kategori seç. Komutları `/` ya da sunucunun ön ekiyle kullanabilirsin.',
    'Aşağıdakı menyudan kateqoriya seç. Komandaları `/` və ya serverin prefiksi ilə işlət.',
  ),
  cats: L('Categories', 'Kategoriler', 'Kateqoriyalar'),
  quick: L('Quick start', 'Hızlı başlangıç', 'Sürətli başlanğıc'),
  legend: L('🔒 = needs a permission (admins)', '🔒 = yetki ister (yöneticiler)', '🔒 = icazə tələb edir (adminlər)'),
  placeholder: L('Choose a category…', 'Bir kategori seç…', 'Kateqoriya seç…'),
  home: L('Home', 'Ana sayfa', 'Ana səhifə'),
  total: L('commands', 'komut', 'komanda'),
  setup: L('Guard Setup', 'Guard Kurulumu', 'Guard Quraşdırma'),
  setupDesc: L(
    'Set up your server\'s protection step by step: protection level, alert channel, filters, backups and a health check.',
    'Sunucunun korumasını adım adım kur: koruma seviyesi, uyarı kanalı, filtreler, yedekler ve sağlık kontrolü.',
    'Serverin qorumasını addım-addım qur: qoruma səviyyəsi, xəbərdarlıq kanalı, filtrlər, ehtiyat nüsxələr və sağlamlıq yoxlaması.',
  ),
  voiceSetup: L('Voice Setup', 'Voice Kurulumu', 'Voice Quraşdırma'),
  voiceHow: L(
    'Just join a voice channel: your time counts automatically. Pick a command below to see your stats or challenge friends.',
    'Bir ses kanalına katıl yeter: süren otomatik sayılır. İstatistiklerini görmek ya da arkadaşlarına meydan okumak için aşağıdan bir komut seç.',
    'Səs kanalına qoşulmaq kifayətdir: vaxtın avtomatik sayılır. Statistikanı görmək və ya dostlara meydan oxumaq üçün aşağıdan komanda seç.',
  ),
  voiceAdmin: L(
    'Admins: **Voice Setup** (button below) sets XP, quests, drops, happy hours, the leaderboard channel and private join-to-create rooms.',
    'Yöneticiler: aşağıdaki **Voice Kurulumu** düğmesiyle XP, görevler, ödül yağmurları, mutlu saatler, sıralama kanalı ve girince oda açan özel odalar ayarlanır.',
    'Adminlər: aşağıdakı **Voice Quraşdırma** düyməsi ilə XP, tapşırıqlar, mükafat yağışı, xoşbəxt saatlar, reytinq kanalı və özəl otaqlar tənzimlənir.',
  ),
  voiceMore: L('More', 'Diğer', 'Digər'),
  voiceTiles: [
    [L('Levels', 'Seviyeler', 'Səviyyələr'), L('XP for every minute you talk', 'Konuştukça XP kazan', 'Danışdıqca XP qazan')],
    [L('Streaks', 'Seriler', 'Seriyalar'), L('Come back daily for bonuses', 'Her gün gel, bonus al', 'Hər gün gəl, bonus al')],
    [L('Quests', 'Görevler', 'Tapşırıqlar'), L('Daily and weekly rewards', 'Günlük ve haftalık ödüller', 'Gündəlik və həftəlik mükafatlar')],
    [L('Clan wars', 'Klan savaşı', 'Klan müharibəsi'), L('Duels, games and rooms', 'Düello, oyun ve odalar', 'Duel, oyun və otaqlar')],
  ],
  voiceHeadline: L('Talk. Level up. Win.', 'Konuş. Seviye atla. Kazan.', 'Danış. Səviyyə qalx. Qazan.'),
  voiceSub: L('Every minute in a voice channel counts.', 'Ses kanalında geçen her dakika sayılır.', 'Səs kanalında keçən hər dəqiqə sayılır.'),
  notYours: L('This menu belongs to someone else — type /help to open your own.', 'Bu menü başkasına ait — kendi menünü açmak için /help yaz.', 'Bu menyu başqasına aiddir — öz menyunu açmaq üçün /help yaz.'),
};

function lineOf(c) {
  const d = String(c.description || '').replace(/\s+/g, ' ').slice(0, 70);
  return `${c.locked ? '🔒 ' : ''}\`/${c.name}\` — ${d}`;
}

// The 🛡️ Guard Setup button (handled by Kalkan's router, customId gs:open:<uid>) only shows for people who can manage the server,
// and only while the security module is loaded and switched on for this server.
export function setupAllowed(gid, perms) {
  try { return !!(gid && globalThis.__guardSetupOn?.(gid) && perms?.has?.(PermissionFlagsBits.ManageGuild)); } catch { return false; }
}

// The 🎙️ Voice Setup button (customId vs:open:<uid>, handled by voice-panel.mjs) is for people who can manage the server.
export function voiceSetupAllowed(perms) {
  try { return !!(perms?.has?.(PermissionFlagsBits.ManageGuild) || perms?.has?.(PermissionFlagsBits.Administrator)); } catch { return false; }
}

export async function install(G) {
  const { client } = G;
  const getLang = async (gid) => {
    try { const l = await G.get(gid, 'language'); return ['en', 'tr', 'az'].includes(l) ? l : 'en'; } catch { return 'en'; }
  };

  // Collect commands at call time so late-registered ones (music, Kalkan) are included.
  function collect() {
    const byName = new Map();
    for (const c of G.U.values()) {
      if (c.ownerOnly || !c.data?.name) continue;
      let subs = null;
      try { const j = typeof c.data.toJSON === 'function' ? c.data.toJSON() : c.data; subs = (j.options || []).filter((o) => o.type === 1).map((o) => o.name); } catch { /* no subcommand info */ }
      byName.set(c.data.name, { name: c.data.name, description: c.data.description, subs, locked: c.data.default_member_permissions != null && c.data.default_member_permissions !== '' });
    }
    const kalkan = new Map();
    for (const j of globalThis.__extraCmds || []) {
      if (j.type && j.type !== 1) continue; // skip context-menu entries
      kalkan.set(j.name, { name: j.name, description: j.description, locked: j.default_member_permissions != null && j.default_member_permissions !== '' });
    }
    const groups = new Map(CATEGORIES.map((c) => [c.id, []]));
    const place = (cmd, forced) => {
      const cat = forced ? CATEGORIES.find((c) => c.id === forced) : CATEGORIES.find((c) => c.cmds.includes(cmd.name)) || CATEGORIES.find((c) => c.id === 'other');
      groups.get(cat.id).push(cmd);
    };
    for (const c of byName.values()) place(c);
    for (const c of kalkan.values()) if (!byName.has(c.name)) place(c, 'protect');
    for (const arr of groups.values()) arr.sort((a, b) => a.name.localeCompare(b.name));
    return groups;
  }

  // Categories with commands, plus the virtual partner page while its hook exists.
  const visibleCategories = (groups) => CATEGORIES.filter((c) => groups.get(c.id).length || (c.virtual && globalThis.__partnerPage));

  // The public website's command list (dashboard.mjs): the same grouping as /help, with English and Turkish category names.
  globalThis.__helpCatalog = () => {
    const groups = collect();
    return visibleCategories(groups).filter((c) => !c.virtual).map((c) => ({
      id: c.id, emoji: c.emoji, name: { en: c.name.en, tr: c.name.tr }, desc: { en: c.desc.en, tr: c.desc.tr },
      commands: groups.get(c.id).map((x) => ({ name: x.name, description: String(x.description || '').slice(0, 160), subs: (x.subs || []).slice(0, 25), locked: !!x.locked })),
    }));
  };

  async function homePayload(gid, uid, canSetup = false) {
    const lang = await getLang(gid);
    const groups = collect();
    const shown = visibleCategories(groups);
    const total = shown.reduce((n, c) => n + groups.get(c.id).length, 0);
    const all = new Set([...groups.values()].flat().map((c) => c.name));
    return card({
      title: `✨ ${pick(TXT.title, lang)}`,
      text: pick(TXT.intro, lang),
      fields: [
        ...(canSetup ? [{ name: `🛡️ ${pick(TXT.setup, lang)}`, value: pick(TXT.setupDesc, lang) }] : []),
        { name: `📂 ${pick(TXT.cats, lang)}`, value: shown.map((c) => `${c.emoji} **${pick(c.name, lang)}** — ${groups.get(c.id).length}`).join('\n') },
        { name: `🚀 ${pick(TXT.quick, lang)}`, value: QUICK.filter((q) => all.has(q)).map((q) => `\`/${q}\``).join('  ') || '—' },
      ],
      footer: `${total} ${pick(TXT.total, lang)} • ${pick(TXT.legend, lang)}`,
      rows: [menuRow(shown, groups, lang, uid, null), buttonRow(lang, uid, true, canSetup)],
    });
  }

  // The Voice Arena page: banner picture, grouped /voice subcommands and (for admins) the Voice Setup button.
  async function voicePayload(gid, uid, lang, shown, groups, cat, canVoiceSetup) {
    const list = groups.get(cat.id);
    const voice = list.find((c) => c.name === 'voice');
    if (!voice) return null;
    let png = null;
    try {
      const f = globalThis.__voiceHelpCard;
      if (typeof f === 'function') {
        let timer;
        try {
          const buf = await Promise.race([f({
            kicker: 'VOICE ARENA', headline: pick(TXT.voiceHeadline, lang), sub: pick(TXT.voiceSub, lang),
            tiles: TXT.voiceTiles.map(([t, s]) => ({ title: pick(t, lang), sub: pick(s, lang) })),
          }), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), 6000); timer.unref?.(); })]);
          if (Buffer.isBuffer(buf)) png = buf;
        } finally { clearTimeout(timer); }
      }
    } catch (e) { console.error('[help] voice banner failed:', e?.message || e); }

    const td = (t) => new TextDisplayBuilder().setContent(t.length > 1900 ? `${t.slice(0, 1899)}…` : t);
    const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
    const c = new ContainerBuilder();
    if (png) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://voice.png')));
    c.addTextDisplayComponents(td(`${png ? '' : `## ${cat.emoji} ${pick(cat.name, lang)}\n`}*${pick(cat.desc, lang)}*\n${pick(TXT.voiceHow, lang)}`));
    let shownSubs = 0;
    for (const g of VOICE_GROUPS) {
      const lines = g.subs.filter(([n]) => !voice.subs || voice.subs.includes(n))
        .map(([n, d]) => `\`/voice ${n}\` — ${pick(d, lang)}`);
      if (!lines.length) continue;
      shownSubs += lines.length;
      c.addSeparatorComponents(sep()).addTextDisplayComponents(td(`**${pick(g.name, lang)}**\n${lines.join('\n')}`));
    }
    // subcommands added later that the table above does not know yet, and other commands in this category (e.g. /premium)
    const known = new Set(VOICE_GROUPS.flatMap((g) => g.subs.map(([n]) => n)));
    const extra = [
      ...(voice.subs || []).filter((n) => !known.has(n)).map((n) => `\`/voice ${n}\``),
      ...list.filter((x) => x.name !== 'voice').map(lineOf),
    ];
    if (extra.length) c.addSeparatorComponents(sep()).addTextDisplayComponents(td(`**${pick(TXT.voiceMore, lang)}**\n${extra.join('\n')}`));
    if (canVoiceSetup) c.addSeparatorComponents(sep()).addTextDisplayComponents(td(pick(TXT.voiceAdmin, lang)));
    const buttons = buttonRow(lang, uid, false, false);
    if (canVoiceSetup) buttons.addComponents(new ButtonBuilder().setCustomId(`vs:open:${uid}`).setLabel(pick(TXT.voiceSetup, lang)).setEmoji('🎙️').setStyle(ButtonStyle.Success));
    c.addSeparatorComponents(sep()).addActionRowComponents(menuRow(shown, groups, lang, uid, cat.id), buttons);
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td(`-# ${shownSubs + extra.length} ${pick(TXT.total, lang)} • ${pick(TXT.legend, lang)}`));
    const out = payload(c);
    if (png) out.files = [new AttachmentBuilder(png, { name: 'voice.png' })];
    return out;
  }

  // The My Apps page: banner, how to add Gigglo to your own account, what works there and the link buttons.
  async function pagePayload(page, file, uid, lang, shown, groups, cat) {
    if (!page) return null;
    const td = (t) => new TextDisplayBuilder().setContent(t.length > 1900 ? `${t.slice(0, 1899)}…` : t);
    const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
    const c = new ContainerBuilder();
    if (page.png) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${file}.png`)));
    page.blocks.forEach((t, i) => { if (i) c.addSeparatorComponents(sep()); c.addTextDisplayComponents(td(t)); });
    const buttons = buttonRow(lang, uid, false, false);
    if (page.buttons.length) buttons.addComponents(...page.buttons);
    c.addSeparatorComponents(sep()).addActionRowComponents(menuRow(shown, groups, lang, uid, cat.id), buttons);
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td(`-# ${page.footer}`));
    const out = payload(c);
    if (page.png) out.files = [new AttachmentBuilder(page.png, { name: `${file}.png` })];
    return out;
  }

  const appsPagePayload = async (uid, lang, shown, groups, cat) => pagePayload(await globalThis.__appsPage?.(lang), 'apps', uid, lang, shown, groups, cat);
  const setupPagePayload = async (uid, lang, shown, groups, cat) => pagePayload(await globalThis.__setupPage?.(lang, uid), 'setup', uid, lang, shown, groups, cat);
  const partnerPagePayload = async (uid, lang, shown, groups, cat) => pagePayload(await globalThis.__partnerPage?.(lang), 'partner', uid, lang, shown, groups, cat);

  async function categoryPayload(gid, uid, catId, canSetup = false, canVoiceSetup = false) {
    const lang = await getLang(gid);
    const groups = collect();
    const shown = visibleCategories(groups);
    const cat = shown.find((c) => c.id === catId);
    if (!cat) return homePayload(gid, uid, canSetup);
    if (cat.id === 'voice') { const v = await voicePayload(gid, uid, lang, shown, groups, cat, canVoiceSetup); if (v) return v; }
    if (cat.id === 'apps') { const a = await appsPagePayload(uid, lang, shown, groups, cat).catch((e) => { console.error('[help] apps page failed:', e?.message || e); return null; }); if (a) return a; }
    if (cat.id === 'setup') { const a = await setupPagePayload(uid, lang, shown, groups, cat).catch((e) => { console.error('[help] setup page failed:', e?.message || e); return null; }); if (a) return a; }
    if (cat.id === 'partner') { const p = await partnerPagePayload(uid, lang, shown, groups, cat).catch((e) => { console.error('[help] partner page failed:', e?.message || e); return null; }); return p || homePayload(gid, uid, canSetup); }
    const list = groups.get(cat.id);
    let body = '';
    for (const c of list) { const l = lineOf(c); if ((body + l).length > 3300) { body += '…'; break; } body += `${l}\n`; }
    return card({
      title: `${cat.emoji} ${pick(cat.name, lang)}`,
      text: `*${pick(cat.desc, lang)}*\n\n${body}`,
      footer: `${list.length} ${pick(TXT.total, lang)} • ${pick(TXT.legend, lang)}`,
      rows: [menuRow(shown, groups, lang, uid, cat.id), buttonRow(lang, uid, false, canSetup && cat.id === 'protect')],
    });
  }

  // Category icons (blurple Discord-style set from emoji-packs.mjs); the unicode emoji stays until the custom one is uploaded.
  const CAT_ICON = { economy: 'ui_gem', luck: 'ui_ticket', brain: 'ui_puzzlepiece', fun: 'ui_sparkles', fest: 'ui_giftbox', profile: 'ui_crown', voice: 'ui_microphone', ai: 'ui_wumpus', apps: 'ui_rocket', partner: 'ui_verifiedbadge', music: 'ui_headset', protect: 'ui_checkmarkshield', mod: 'ui_gavel', settings: 'ui_settingsgear', other: 'ui_compass' };
  const catEmoji = (c) => globalThis.__pack?.obj?.(CAT_ICON[c.id]) || c.emoji;

  function menuRow(shown, groups, lang, uid, current) {
    return new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`gh:c:${uid}`).setPlaceholder(pick(TXT.placeholder, lang))
        .addOptions(shown.map((c) => ({
          label: pick(c.name, lang), value: c.id, emoji: catEmoji(c), default: c.id === current,
          description: c.virtual ? pick(c.tag, lang) : `${groups.get(c.id).length} ${pick(TXT.total, lang)}`,
        }))),
    );
  }
  function buttonRow(lang, uid, onHome, withSetup = false) {
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`gh:h:${uid}`).setLabel(pick(TXT.home, lang)).setEmoji('🏠').setStyle(ButtonStyle.Secondary).setDisabled(onHome),
    );
    if (withSetup) row.addComponents(new ButtonBuilder().setCustomId(`gs:open:${uid}`).setLabel(pick(TXT.setup, lang)).setEmoji('🛡️').setStyle(ButtonStyle.Success));
    return row;
  }

  // Replaces the old flat /help list (bot.tsx calls this when present).
  globalThis.__helpUI = async (e) => {
    const payload = await homePayload(e.guildId, e.user.id, setupAllowed(e.guildId, e.memberPermissions));
    return e.reply({ ...payload, flags: payload.flags | MessageFlags.Ephemeral });
  };

  client.on('interactionCreate', async (i) => {
    try {
      const id = i.customId;
      if (!id || !id.startsWith('gh:')) return;
      if (!(i.isStringSelectMenu() || i.isButton())) return;
      const [, kind, uid] = id.split(':');
      if (i.user.id !== uid) {
        const lang = await getLang(i.guildId);
        return void (await i.reply({ content: pick(TXT.notYours, lang), flags: MessageFlags.Ephemeral }));
      }
      const canSetup = setupAllowed(i.guildId, i.memberPermissions);
      const out = kind === 'c' && i.isStringSelectMenu()
        ? await categoryPayload(i.guildId, uid, i.values[0], canSetup, voiceSetupAllowed(i.memberPermissions))
        : await homePayload(i.guildId, uid, canSetup);
      // attachments: [] also drops a banner picture (Guard Setup / Voice Arena) when the member moves to another page
      await i.update({ attachments: [], ...out });
    } catch (err) {
      console.error('[help] interaction failed:', err?.message || err);
    }
  });
  console.log('[help] categorized help ready');
}
