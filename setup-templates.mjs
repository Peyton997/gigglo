// Built-in server templates for AI Server Setup (/setup → Templates). Each one is a function of the language, so the same
// structure comes out in English and in Turkish. Every plan goes through validatePlan() before it is used (see test/setup-core.test.mjs),
// so a typo here cannot reach Discord as anything but a clean plan.
import { validatePlan } from './setup-core.mjs';

const L = (en, tr) => ({ en, tr });
const pick = (o, lang) => o[lang] || o.en;

const R = (key, name, color, preset, o = {}) => ({ key, name, color, preset, ...o });
const C = (name, emoji, channels, o = {}) => ({ name, emoji, channels, ...o });
const t = (name, emoji, o = {}) => ({ name, emoji, type: 'text', ...o });
const v = (name, emoji, o = {}) => ({ name, emoji, type: 'voice', ...o });
const DEFAULT_STAFF = ['owner', 'admin', 'mod'];
const STAFF = DEFAULT_STAFF;

/** The pieces most templates share, in the language `x` writes. */
function parts(x, STAFF = DEFAULT_STAFF) {
  const rules = (extra = '') => ({
    title: x('Server rules', 'Sunucu kuralları'),
    text: x(
      `**1.** Be kind and respect everyone.\n**2.** No spam, ads or self-promotion.\n**3.** No hate, harassment or threats.\n**4.** Keep every channel on topic.\n**5.** Listen to the staff, they are here to help.${extra}\n\nBreaking the rules can lead to a warning, a mute or a ban.`,
      `**1.** Herkese saygılı ve nazik ol.\n**2.** Spam, reklam ve kendi tanıtımını yapmak yasak.\n**3.** Nefret, taciz ve tehdit yok.\n**4.** Her kanalı konusuna uygun kullan.\n**5.** Yetkililere kulak ver, yardım etmek için buradalar.${extra}\n\nKural ihlali uyarı, susturma veya yasaklanmayla sonuçlanabilir.`,
    ),
  });
  const welcome = (what) => ({
    title: x('Welcome!', 'Hoş geldin!'),
    text: x(
      `Glad you are here! This is a home for ${what}.\n\n**Start here:**\n• Read the rules\n• Pick your roles\n• Say hi in the chat`,
      `Aramıza hoş geldin! Burası ${what} için bir yuva.\n\n**Buradan başla:**\n• Kuralları oku\n• Rollerini seç\n• Sohbete merhaba de`,
    ),
  });
  const staffCat = (o = {}) => C(x('Staff', 'Yetkili'), '🔒', [
    t(x('staff chat', 'yetkili sohbet'), '🛡️', { topic: x('Private chat for the team', 'Ekip için özel sohbet') }),
    t(x('mod log', 'mod log'), '📋', { key: 'mod-log', topic: x('Every moderation case lands here', 'Tüm moderasyon kayıtları burada') }),
    t(x('guard alerts', 'koruma uyarıları'), '🚨', { key: 'alerts', topic: x('Security alerts from Gigglo', 'Gigglo güvenlik uyarıları') }),
    v(x('Staff Room', 'Yetkili Odası'), '🎙️'),
    ...(o.extra || []),
  ], { access: 'private', roles: o.roles || STAFF });
  const info = (what, extraChannels = []) => C(x('Welcome', 'Hoş geldin'), '👋', [
    t(x('welcome', 'hoş geldin'), '🎉', { access: 'readonly', roles: STAFF, post: welcome(what) }),
    t(x('rules', 'kurallar'), '📜', { access: 'readonly', roles: STAFF, post: rules() }),
    t(x('announcements', 'duyurular'), '📢', { type: 'announcement', access: 'readonly', roles: STAFF }),
    ...extraChannels,
  ]);
  const rolesCh = () => t(x('get roles', 'rol seç'), '🎭', { key: 'roles', access: 'readonly', roles: STAFF, topic: x('Pick the roles you want', 'İstediğin rolleri seç') });
  const createRoom = () => v(x('Create room', 'Oda oluştur'), '➕', { key: 'create' });
  const lounge = (n = 2) => [v(x('Lounge', 'Salon'), '🔊'), ...(n > 1 ? [v(x('Chill', 'Rahat'), '🎧')] : [])];
  const base = [
    R('owner', x('Owner', 'Kurucu'), '#F1C40F', 'admin', { hoist: true, staff: true }),
    R('admin', x('Admin', 'Yönetici'), '#E74C3C', 'admin', { hoist: true, staff: true }),
    R('mod', x('Moderator', 'Moderatör'), '#3498DB', 'mod', { hoist: true, staff: true }),
  ];
  const pings = [
    R('news-ping', x('News Ping', 'Duyuru Bildirimi'), '#1ABC9C', 'none', { joinable: true, mentionable: true }),
    R('event-ping', x('Event Ping', 'Etkinlik Bildirimi'), '#E67E22', 'none', { joinable: true, mentionable: true }),
  ];
  return { rules, welcome, staffCat, info, rolesCh, createRoom, lounge, base, pings };
}

const FEATURES = (o = {}) => ({
  guard: { level: o.guard || 'balanced', alerts: 'alerts' },
  modlog: { channel: 'mod-log' },
  voiceRooms: { creator: 'create' },
  ...(o.selfRoles === false ? {} : { selfRoles: { channel: 'roles' } }),
  ...(o.tickets ? { tickets: { panel: o.tickets, staff: o.ticketStaff || ['admin', 'mod'] } } : {}),
});

export const TEMPLATES = [
  {
    id: 'community', emoji: '🌍', name: L('Community', 'Topluluk'),
    desc: L('A friendly all-round server: chat, voice, events, support and a private staff area.', 'Her şeye uygun arkadaş canlısı sunucu: sohbet, ses, etkinlik, destek ve özel yetkili alanı.'),
    build(lang) {
      const x = (en, tr) => (lang === 'tr' ? tr : en); const p = parts(x);
      return {
        name: x('Community', 'Topluluk'), summary: x('A friendly community for chatting, hanging out and events.', 'Sohbet, takılma ve etkinlikler için arkadaş canlısı bir topluluk.'),
        roles: [...p.base, R('vip', 'VIP', '#9B59B6', 'trusted', { hoist: true }), R('member', x('Member', 'Üye'), '#2ECC71', 'member'), ...p.pings],
        categories: [
          p.info(x('our community', 'topluluğumuz'), [p.rolesCh()]),
          C(x('Chat', 'Sohbet'), '💬', [t(x('general', 'genel'), '💬'), t(x('memes', 'meme'), '😂'), t(x('media', 'medya'), '📸'), t(x('bot commands', 'bot komutları'), '🤖'), t(x('suggestions', 'öneriler'), '💡', { slowmode: 30 })]),
          C(x('Voice', 'Ses'), '🔊', [...p.lounge(), v(x('Music', 'Müzik'), '🎵'), p.createRoom()]),
          C(x('Events', 'Etkinlikler'), '🎉', [t(x('events', 'etkinlikler'), '📅', { access: 'readonly', roles: STAFF }), t(x('event chat', 'etkinlik sohbeti'), '🎊'), t(x('giveaways', 'çekilişler'), '🎁', { access: 'readonly', roles: STAFF })]),
          C(x('Support', 'Destek'), '🎫', [t(x('support', 'destek'), '🆘', { key: 'support', access: 'readonly', roles: STAFF, topic: x('Open a ticket if you need help', 'Yardım için bilet aç') })]),
          p.staffCat(),
        ],
        features: FEATURES({ tickets: 'support' }),
      };
    },
  },
  {
    id: 'gaming', emoji: '🎮', name: L('Gaming', 'Oyun'),
    desc: L('Lobby, game channels, squad voice rooms, looking-for-group and clips.', 'Lobi, oyun kanalları, takım ses odaları, takım arama ve klipler.'),
    build(lang) {
      const x = (en, tr) => (lang === 'tr' ? tr : en); const p = parts(x);
      return {
        name: x('Gaming Hub', 'Oyun Merkezi'), summary: x('A server for players: squads, clips and game nights.', 'Oyuncular için sunucu: takımlar, klipler ve oyun geceleri.'),
        roles: [...p.base, R('streamer', x('Streamer', 'Yayıncı'), '#9146FF', 'trusted', { hoist: true }), R('player', x('Player', 'Oyuncu'), '#2ECC71', 'member'),
          R('fps', 'FPS', '#E74C3C', 'none', { joinable: true }), R('moba', 'MOBA', '#3498DB', 'none', { joinable: true }), R('sandbox', 'Sandbox', '#F1C40F', 'none', { joinable: true }), R('mobile', x('Mobile', 'Mobil'), '#1ABC9C', 'none', { joinable: true }),
          R('lfg-ping', 'LFG Ping', '#E67E22', 'none', { joinable: true, mentionable: true })],
        categories: [
          p.info(x('gamers', 'oyuncular'), [p.rolesCh()]),
          C(x('Lobby', 'Lobi'), '🕹️', [t(x('general', 'genel'), '💬'), t(x('clips', 'klipler'), '🎬'), t(x('memes', 'meme'), '😂'), t(x('looking for group', 'takım arıyorum'), '🔎', { topic: x('Find people to play with', 'Birlikte oynayacak kişi bul') }), t(x('bot commands', 'bot komutları'), '🤖')]),
          C(x('Games', 'Oyunlar'), '🎯', [t('fps', '🔫'), t('moba', '⚔️'), t('sandbox', '⛏️'), t(x('mobile', 'mobil'), '📱')]),
          C(x('Voice', 'Ses'), '🔊', [v(x('Lobby', 'Lobi'), '🎮'), v('Squad 1', '🎧', { limit: 5 }), v('Squad 2', '🎧', { limit: 5 }), v('Duo', '🎧', { limit: 2 }), v(x('Chill', 'Rahat'), '☕'), p.createRoom()]),
          p.staffCat(),
        ],
        features: FEATURES(),
      };
    },
  },
  {
    id: 'minecraft', emoji: '⛏️', name: L('Minecraft Server', 'Minecraft Sunucusu'),
    desc: L('For a Minecraft server: join info, updates, in-game chat, builds, help desk tickets and staff.', 'Minecraft sunucusu için: katılma bilgisi, güncellemeler, oyun içi sohbet, yapılar, destek biletleri ve yetkililer.'),
    build(lang) {
      const x = (en, tr) => (lang === 'tr' ? tr : en); const p = parts(x);
      return {
        name: x('Minecraft Server', 'Minecraft Sunucusu'), summary: x('The home of our Minecraft server: news, community, support and staff.', 'Minecraft sunucumuzun evi: haberler, topluluk, destek ve yetkililer.'),
        roles: [...p.base, R('helper', x('Helper', 'Yardımcı'), '#1ABC9C', 'mod', { hoist: true, staff: true }), R('builder', x('Builder', 'Yapıcı'), '#E67E22', 'trusted', { hoist: true }), R('supporter', x('Supporter', 'Destekçi'), '#EB459E', 'trusted', { hoist: true }),
          R('player', x('Player', 'Oyuncu'), '#2ECC71', 'member'), R('update-ping', x('Update Ping', 'Güncelleme Bildirimi'), '#5865F2', 'none', { joinable: true, mentionable: true }), ...p.pings.slice(1)],
        categories: [
          p.info(x('our Minecraft players', 'Minecraft oyuncularımız'), [
            t(x('how to join', 'nasıl katılırım'), '🧭', { access: 'readonly', roles: STAFF, post: { title: x('How to join', 'Nasıl katılırım'), text: x('**Java Edition**\n1. Open Minecraft and choose Multiplayer.\n2. Add our server with the address the staff posts here.\n3. Join and read `/rules` in game.\n\nNeed help? Open a ticket in the support channel.', '**Java Edition**\n1. Minecraft\'ı aç ve Çok Oyunculu\'yu seç.\n2. Yetkililerin buraya yazdığı adresle sunucuyu ekle.\n3. Gir ve oyunda `/rules` yaz.\n\nYardım lazım mı? Destek kanalından bilet aç.') } }),
            t(x('updates', 'güncellemeler'), '🆕', { access: 'readonly', roles: STAFF }), p.rolesCh()]),
          C(x('Community', 'Topluluk'), '💬', [t(x('chat', 'sohbet'), '💬'), t(x('screenshots', 'ekran görüntüleri'), '📸'), t(x('builds', 'yapılar'), '🏗️'), t(x('trading', 'takas'), '💱'), t(x('memes', 'meme'), '😂'), t(x('suggestions', 'öneriler'), '💡', { slowmode: 30 })]),
          C(x('In game', 'Oyun içi'), '⛏️', [t(x('survival chat', 'survival sohbet'), '🌲'), t(x('bug reports', 'hata bildirimleri'), '🐞', { slowmode: 60 }), t(x('events', 'etkinlikler'), '🎉', { access: 'readonly', roles: STAFF })]),
          C(x('Voice', 'Ses'), '🔊', [v('Lobby', '🔊'), v(x('Survival', 'Survival'), '🌲'), v(x('Builders', 'Yapıcılar'), '🏗️'), p.createRoom()]),
          C(x('Support', 'Destek'), '🎫', [t(x('support', 'destek'), '🆘', { key: 'support', access: 'readonly', roles: STAFF, topic: x('Open a ticket for help, reports and appeals', 'Yardım, şikayet ve itiraz için bilet aç') })]),
          p.staffCat({ roles: [...STAFF, 'helper'] }),
        ],
        features: FEATURES({ tickets: 'support', ticketStaff: ['admin', 'mod', 'helper'] }),
      };
    },
  },
  {
    id: 'study', emoji: '📚', name: L('Study Group', 'Çalışma Grubu'),
    desc: L('Subject channels, focus voice rooms, homework help and mentors.', 'Ders kanalları, odaklanma ses odaları, ödev yardımı ve mentörler.'),
    build(lang) {
      const x = (en, tr) => (lang === 'tr' ? tr : en); const p = parts(x);
      return {
        name: x('Study Hub', 'Çalışma Merkezi'), summary: x('A calm place to study together, ask questions and stay focused.', 'Birlikte çalışmak, soru sormak ve odaklanmak için sakin bir yer.'),
        roles: [...p.base, R('mentor', x('Mentor', 'Mentör'), '#9B59B6', 'trusted', { hoist: true }), R('student', x('Student', 'Öğrenci'), '#2ECC71', 'member'),
          R('math', x('Math', 'Matematik'), '#E74C3C', 'none', { joinable: true }), R('science', x('Science', 'Fen'), '#3498DB', 'none', { joinable: true }), R('languages', x('Languages', 'Diller'), '#F1C40F', 'none', { joinable: true }), R('coding', x('Coding', 'Kodlama'), '#1ABC9C', 'none', { joinable: true })],
        categories: [
          p.info(x('learners', 'öğrenenler'), [p.rolesCh()]),
          C(x('Study', 'Çalışma'), '📖', [t(x('study chat', 'çalışma sohbeti'), '💬'), t(x('homework help', 'ödev yardımı'), '🙋', { slowmode: 15 }), t(x('resources', 'kaynaklar'), '📚'), t(x('exam prep', 'sınav hazırlığı'), '📝'), t(x('goals and progress', 'hedefler ve ilerleme'), '🏆')]),
          C(x('Subjects', 'Dersler'), '🧪', [t(x('math', 'matematik'), '➗'), t(x('science', 'fen'), '🔬'), t(x('languages', 'diller'), '🗣️'), t(x('coding', 'kodlama'), '💻'), t(x('history', 'tarih'), '🏛️')]),
          C(x('Focus rooms', 'Odaklanma odaları'), '🎧', [v(x('Silent library', 'Sessiz kütüphane'), '🤫'), v(x('Study room 1', 'Çalışma odası 1'), '📘', { limit: 8 }), v(x('Study room 2', 'Çalışma odası 2'), '📗', { limit: 8 }), v(x('Group project', 'Grup projesi'), '🤝'), v(x('Break room', 'Mola odası'), '☕'), p.createRoom()]),
          C(x('Off topic', 'Sohbet'), '🌿', [t(x('off topic', 'serbest'), '☕'), t(x('music', 'müzik'), '🎵'), t(x('memes', 'meme'), '😂')]),
          p.staffCat({ roles: [...STAFF, 'mentor'] }),
        ],
        features: FEATURES({ guard: 'gentle' }),
      };
    },
  },
  {
    id: 'creator', emoji: '🎬', name: L('Creator', 'İçerik Üreticisi'),
    desc: L('For streamers and YouTubers: stream alerts, new videos, clips, fan art and watch parties.', 'Yayıncılar ve YouTuber\'lar için: yayın duyuruları, yeni videolar, klipler, fan art ve birlikte izleme.'),
    build(lang) {
      const x = (en, tr) => (lang === 'tr' ? tr : en); const p = parts(x, ['creator', 'admin', 'mod']);
      return {
        name: x('Creator Community', 'Üretici Topluluğu'), summary: x('Where fans hang out, watch together and never miss a stream.', 'Hayranların takıldığı, birlikte izlediği ve hiçbir yayını kaçırmadığı yer.'),
        roles: [R('creator', x('Creator', 'Üretici'), '#F1C40F', 'admin', { hoist: true, staff: true }), R('admin', x('Admin', 'Yönetici'), '#E74C3C', 'admin', { hoist: true, staff: true }), R('mod', x('Moderator', 'Moderatör'), '#3498DB', 'mod', { hoist: true, staff: true }),
          R('supporter', x('Supporter', 'Destekçi'), '#EB459E', 'trusted', { hoist: true }), R('fan', x('Fan', 'Hayran'), '#2ECC71', 'member'),
          R('stream-ping', x('Stream Ping', 'Yayın Bildirimi'), '#9146FF', 'none', { joinable: true, mentionable: true }), R('video-ping', x('Video Ping', 'Video Bildirimi'), '#E74C3C', 'none', { joinable: true, mentionable: true })],
        categories: [
          C(x('Welcome', 'Hoş geldin'), '👋', [t(x('welcome', 'hoş geldin'), '🎉', { access: 'readonly', roles: ['creator', 'admin', 'mod'], post: p.welcome(x('fans and friends', 'hayranlar ve arkadaşlar')) }), t(x('rules', 'kurallar'), '📜', { access: 'readonly', roles: ['creator', 'admin', 'mod'], post: p.rules() }), p.rolesCh()]),
          C(x('Content', 'İçerik'), '🎬', [t(x('stream alerts', 'yayın duyuruları'), '🔴', { type: 'announcement', access: 'readonly', roles: ['creator', 'admin', 'mod'] }), t(x('new videos', 'yeni videolar'), '📺', { type: 'announcement', access: 'readonly', roles: ['creator', 'admin', 'mod'] }), t(x('clips', 'klipler'), '✂️'), t(x('fan art', 'fan art'), '🎨')]),
          C(x('Community', 'Topluluk'), '💬', [t(x('chat', 'sohbet'), '💬'), t(x('memes', 'meme'), '😂'), t(x('share your work', 'işini paylaş'), '🖼️'), t(x('bot commands', 'bot komutları'), '🤖')]),
          C(x('Voice', 'Ses'), '🔊', [v(x('Hangout', 'Sohbet'), '🔊'), v(x('Watch party', 'Birlikte izleme'), '🍿'), v(x('Gaming', 'Oyun'), '🎮'), p.createRoom()]),
          p.staffCat({ roles: ['creator', 'admin', 'mod'] }),
        ],
        features: FEATURES(),
      };
    },
  },
  {
    id: 'clan', emoji: '🏆', name: L('Clan / Esports', 'Klan / Espor'),
    desc: L('Rosters, scrims, strategy, recruitment tickets and team voice rooms.', 'Kadrolar, scrim, strateji, alım biletleri ve takım ses odaları.'),
    build(lang) {
      const x = (en, tr) => (lang === 'tr' ? tr : en); const p = parts(x, ['leader', 'captain', 'officer']);
      return {
        name: x('Clan HQ', 'Klan Karargâhı'), summary: x('Headquarters for a competitive team: recruitment, scrims and strategy.', 'Rekabetçi bir takımın karargâhı: alım, scrim ve strateji.'),
        roles: [R('leader', x('Leader', 'Lider'), '#F1C40F', 'admin', { hoist: true, staff: true }), R('captain', x('Captain', 'Kaptan'), '#E74C3C', 'mod', { hoist: true, staff: true }), R('officer', x('Officer', 'Subay'), '#3498DB', 'mod', { hoist: true, staff: true }),
          R('player', x('Player', 'Oyuncu'), '#2ECC71', 'trusted', { hoist: true }), R('trial', x('Trial', 'Deneme'), '#95A5A6', 'member'), R('guest', x('Guest', 'Misafir'), '#BDC3C7', 'member')],
        categories: [
          C(x('Info', 'Bilgi'), '📌', [t(x('rules', 'kurallar'), '📜', { access: 'readonly', roles: ['leader', 'captain', 'officer'], post: p.rules() }), t(x('announcements', 'duyurular'), '📢', { type: 'announcement', access: 'readonly', roles: ['leader', 'captain', 'officer'] }), t(x('roster', 'kadro'), '👥', { access: 'readonly', roles: ['leader', 'captain', 'officer'] })]),
          C(x('Recruitment', 'Alım'), '📝', [t(x('apply here', 'başvuru'), '📩', { key: 'support', access: 'readonly', roles: ['leader', 'captain', 'officer'], topic: x('Want to join? Open an application ticket', 'Katılmak mı istiyorsun? Başvuru bileti aç') })]),
          C(x('Clan', 'Klan'), '🏆', [t(x('clan chat', 'klan sohbeti'), '💬', { access: 'private', roles: ['leader', 'captain', 'officer', 'player', 'trial'] }), t(x('strategy', 'strateji'), '🧠', { access: 'private', roles: ['leader', 'captain', 'officer', 'player'] }), t(x('scrims', 'scrim'), '📅', { access: 'private', roles: ['leader', 'captain', 'officer', 'player', 'trial'] }), t(x('clips', 'klipler'), '🎬', { access: 'private', roles: ['leader', 'captain', 'officer', 'player', 'trial'] })]),
          C(x('Community', 'Topluluk'), '💬', [t(x('general', 'genel'), '💬'), t(x('memes', 'meme'), '😂')]),
          C(x('Voice', 'Ses'), '🔊', [v(x('Briefing', 'Brifing'), '📣'), v(x('Team 1', 'Takım 1'), '🎧', { limit: 6 }), v(x('Team 2', 'Takım 2'), '🎧', { limit: 6 }), v(x('Scrim room', 'Scrim odası'), '⚔️'), v(x('Chill', 'Rahat'), '☕'), p.createRoom()]),
          p.staffCat({ roles: ['leader', 'captain', 'officer'] }),
        ],
        features: FEATURES({ tickets: 'support', ticketStaff: ['leader', 'captain', 'officer'], selfRoles: false }),
      };
    },
  },
  {
    id: 'shop', emoji: '🛍️', name: L('Shop & Support', 'Mağaza ve Destek'),
    desc: L('A store or support desk: products, reviews, FAQ, a ticket panel and strict protection.', 'Mağaza ya da destek masası: ürünler, yorumlar, SSS, bilet paneli ve sıkı koruma.'),
    build(lang) {
      const x = (en, tr) => (lang === 'tr' ? tr : en); const p = parts(x, ['owner', 'admin', 'support']);
      return {
        name: x('Shop & Support', 'Mağaza ve Destek'), summary: x('A tidy store with fast support and a protected community.', 'Hızlı destekli, düzenli ve korumalı bir mağaza topluluğu.'),
        roles: [R('owner', x('Owner', 'Sahip'), '#F1C40F', 'admin', { hoist: true, staff: true }), R('admin', x('Admin', 'Yönetici'), '#E74C3C', 'admin', { hoist: true, staff: true }), R('support', x('Support', 'Destek'), '#3498DB', 'mod', { hoist: true, staff: true }),
          R('vip', x('VIP Customer', 'VIP Müşteri'), '#9B59B6', 'trusted', { hoist: true }), R('customer', x('Customer', 'Müşteri'), '#2ECC71', 'member'), R('news-ping', x('News Ping', 'Duyuru Bildirimi'), '#1ABC9C', 'none', { joinable: true, mentionable: true })],
        categories: [
          C(x('Info', 'Bilgi'), '📌', [t(x('welcome', 'hoş geldin'), '🎉', { access: 'readonly', roles: ['owner', 'admin', 'support'], post: p.welcome(x('our customers', 'müşterilerimiz')) }), t(x('rules and terms', 'kurallar ve şartlar'), '📜', { access: 'readonly', roles: ['owner', 'admin', 'support'], post: p.rules() }), t(x('announcements', 'duyurular'), '📢', { type: 'announcement', access: 'readonly', roles: ['owner', 'admin', 'support'] }), t('faq', '❓', { access: 'readonly', roles: ['owner', 'admin', 'support'], post: { title: x('Frequently asked questions', 'Sık sorulan sorular'), text: x('**How do I get help?**\nOpen a ticket in the support channel.\n\n**How long does it take?**\nWe answer as fast as we can, usually within a day.\n\n**Can I share my private details?**\nNever post passwords or payment details in public channels.', '**Nasıl yardım alırım?**\nDestek kanalından bilet aç.\n\n**Ne kadar sürer?**\nMümkün olan en kısa sürede, genellikle bir gün içinde yanıt veririz.\n\n**Özel bilgilerimi paylaşabilir miyim?**\nParola ve ödeme bilgilerini asla herkese açık kanallarda paylaşma.') } })]),
          C(x('Store', 'Mağaza'), '🛍️', [t(x('products', 'ürünler'), '📦', { access: 'readonly', roles: ['owner', 'admin'] }), t(x('reviews', 'yorumlar'), '⭐'), t(x('giveaways', 'çekilişler'), '🎁', { access: 'readonly', roles: ['owner', 'admin'] })]),
          C(x('Support', 'Destek'), '🎫', [t(x('open a ticket', 'bilet aç'), '📩', { key: 'support', access: 'readonly', roles: ['owner', 'admin', 'support'], topic: x('Click the button to talk to our team in private', 'Ekibimizle özelde konuşmak için düğmeye tıkla') })]),
          C(x('Community', 'Topluluk'), '💬', [t(x('chat', 'sohbet'), '💬'), t(x('suggestions', 'öneriler'), '💡', { slowmode: 30 }), p.rolesCh()]),
          C(x('Staff', 'Yetkili'), '🔒', [t(x('staff chat', 'yetkili sohbet'), '🛡️'), t('mod log', '📋', { key: 'mod-log' }), t(x('guard alerts', 'koruma uyarıları'), '🚨', { key: 'alerts' })], { access: 'private', roles: ['owner', 'admin', 'support'] }),
        ],
        features: { guard: { level: 'strict', alerts: 'alerts' }, modlog: { channel: 'mod-log' }, selfRoles: { channel: 'roles' }, tickets: { panel: 'support', staff: ['admin', 'support'] } },
      };
    },
  },
  {
    id: 'hangout', emoji: '☕', name: L('Friends Hangout', 'Arkadaş Takılma'),
    desc: L('Small and cosy: chat, movie night, music, voice lounge and colour roles.', 'Küçük ve sıcak: sohbet, film gecesi, müzik, ses salonu ve renk rolleri.'),
    build(lang) {
      const x = (en, tr) => (lang === 'tr' ? tr : en); const p = parts(x, ['owner', 'mod']);
      const color = (key, en, tr, c) => R(key, x(en, tr), c, 'none', { joinable: true });
      return {
        name: x('Hangout', 'Takılma'), summary: x('A small, cosy place for friends.', 'Arkadaşlar için küçük ve sıcak bir yer.'),
        roles: [R('owner', x('Owner', 'Kurucu'), '#F1C40F', 'admin', { hoist: true, staff: true }), R('mod', x('Moderator', 'Moderatör'), '#3498DB', 'mod', { hoist: true, staff: true }), R('friend', x('Friend', 'Arkadaş'), '#2ECC71', 'member'),
          color('blue', 'Blue', 'Mavi', '#3498DB'), color('pink', 'Pink', 'Pembe', '#EB459E'), color('purple', 'Purple', 'Mor', '#9B59B6'), color('orange', 'Orange', 'Turuncu', '#E67E22')],
        categories: [
          C(x('Welcome', 'Hoş geldin'), '👋', [t(x('welcome', 'hoş geldin'), '🎉', { access: 'readonly', roles: ['owner', 'mod'], post: p.welcome(x('friends', 'arkadaşlar')) }), t(x('rules', 'kurallar'), '📜', { access: 'readonly', roles: ['owner', 'mod'], post: p.rules() }), p.rolesCh()]),
          C(x('Text', 'Yazı'), '💬', [t(x('chat', 'sohbet'), '💬'), t(x('memes', 'meme'), '😂'), t(x('photos', 'fotoğraflar'), '📸'), t(x('music', 'müzik'), '🎵'), t(x('movies and shows', 'film ve diziler'), '🎬'), t(x('bot commands', 'bot komutları'), '🤖')]),
          C(x('Voice', 'Ses'), '🔊', [v(x('Lounge', 'Salon'), '🔊'), v(x('Games', 'Oyun'), '🎮'), v(x('Movie night', 'Film gecesi'), '🍿'), p.createRoom()]),
          C(x('Mods', 'Yetkililer'), '🔒', [t(x('mod chat', 'mod sohbeti'), '🛡️'), t('mod log', '📋', { key: 'mod-log' }), t(x('guard alerts', 'koruma uyarıları'), '🚨', { key: 'alerts' })], { access: 'private', roles: ['owner', 'mod'] }),
        ],
        features: FEATURES({ guard: 'gentle' }),
      };
    },
  },
];

export const templateById = (id) => TEMPLATES.find((tpl) => tpl.id === id) || null;

/** A ready, validated plan of a built-in template in the given language ('az' falls back to English). */
export function buildTemplate(id, lang = 'en') {
  const tpl = templateById(id);
  if (!tpl) return null;
  const { plan, warnings } = validatePlan(tpl.build(lang === 'tr' ? 'tr' : 'en'));
  return { plan, warnings, template: tpl };
}

export { pick as pickText };
