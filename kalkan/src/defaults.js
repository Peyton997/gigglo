'use strict';
// Sunucu başına varsayılan ayarlar. Eksik anahtarlar ilk erişimde otomatik tamamlanır.

// The default text now lives in modules/recovery.js (localized); this constant only recognizes messages saved by older versions.
const LEGACY_RECOVERY_MESSAGE = // i18n-ok
  '**{sunucu}** sunucusuna şu anda erişilemiyor. Bu bir güvenlik olayı olabilir.\n\n' + // i18n-ok
  'Lütfen aşağıdaki yedek sunucuya katıl ve duyuruları oradan takip et.\n' + // i18n-ok
  'Bu süreçte kimseden gelen link / dosya açma. Resmi duyurular yalnızca bu mesajdaki yedek sunucudan yapılır.'; // i18n-ok

const DEFAULTS = {
  channels: { log: null, alert: null, quarantine: null, watch: null, honeypot: [] },
  trusted: [],
  allowedBots: [], // yetkisiz bot ekleme korumasından muaf bot kimlikleri
  exemptRoles: [],
  exemptChannels: [], // chat filters are off in these channels / categories (File rules keep their own lists)
  modules: {
    antinuke: true, automod: true, files: true, secrets: true, honeypot: true, raid: true,
    roleGuard: true, risk: true, watchlist: true, blocklist: true, autoBackup: true, weeklyReport: true,
    // v1.1: topluluk ve yönetim modülleri (özellik içi "enabled" ayarları ayrıca vardır)
    moderation: true, welcome: true, tickets: true, selfroles: true, suggestions: true, polls: true,
    events: true, community: true, starboard: true, xp: true, birthdays: true,
  },
  automod: {
    profanity: { enabled: true, level: 'medium', custom: [], allow: [] },
    links: { enabled: true, allowDomains: [], builtinAllow: true, blockInvites: true, allowInviteCodes: [], scamHosts: [], newMemberHours: 0, smart: true, allowRoles: [], allowChannels: [] },
    ads: { enabled: true, selfDomains: [] },
    spam: {
      enabled: true,
      floodCount: 6, floodSeconds: 6,
      dupCount: 3, dupSeconds: 30,
      mentionsPerMessage: 6, mentionsWindowCount: 10, mentionsWindowSeconds: 15,
      capsMinLetters: 20, capsRatio: 0.75,
      emojiMax: 15, linesMax: 20,
      crossChannelCount: 3, crossChannelSeconds: 60,
    },
    // softMax: strictest step for taste-only rules (generic link filter, caps, emojis, lines); abuse rules ignore it.
    punish: { steps: ['warn', 'timeout:5m', 'timeout:1h', 'timeout:6h'], decayMinutes: 10, softMax: 'warn' },
    noticeSeconds: 6,
  },
  files: {
    blockedExt: [
      'exe', 'msi', 'scr', 'bat', 'cmd', 'com', 'pif', 'vbs', 'vbe', 'jse', 'wsf', 'wsh', 'ps1', 'psm1',
      'dll', 'jar', 'jnlp', 'lnk', 'hta', 'cpl', 'reg', 'msc', 'gadget', 'application', 'appx', 'msix',
      'url', 'scf', 'inf', 'chm', 'docm', 'xlsm', 'pptm', 'sh', 'run',
    ],
    warnExt: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'xz', 'bz2', 'cab', 'iso', 'img', 'dmg'],
    hashBlocked: true,
    newMemberArchiveHours: 72,
    trustedFree: true, // güvenilir kişiler (bot sahibi, sunucu sahibi, /ayar guvenilir) her dosyayı atabilir
    allowExt: [], // sunucuda herkese serbest uzantılar (ör. jar, sh)
    allowRoles: [], // bu rollerdeki üyeler engelli dosya türlerini atabilir (ör. Developer)
    allowChannels: [], // bu kanallarda engelli dosya türleri serbest (ör. #plugin-paylasim)
  },
  antinuke: {
    windowSec: 20,
    ownerPanic: true,
    autoRestore: true,
    autoClean: true, // delete the channels/roles a flagged non-trusted executor created during a create flood
    thresholds: {
      channelDelete: 3, roleDelete: 3, channelCreate: 6, roleCreate: 6,
      ban: 3, kick: 4, webhookCreate: 2, prune: 1, emojiDelete: 5, stickerDelete: 5,
    },
  },
  panic: { active: false, at: 0, by: null, reason: null, saved: null },
  raid: {
    minAccountAgeDays: 3, newAccountAction: 'flag',
    joinThreshold: 8, joinWindowSec: 15, raidMinutes: 10, raidTimeoutMinutes: 30,
    active: false, until: 0, held: [],
    verifiedRoleId: null, unverifiedRoleId: null, verifyChannelId: null, verifyCreatedChannel: false,
    impersonation: 'alert', inviteFarmCount: 5,
  },
  roleGuard: { mode: 'revert', timeLockHours: 0, allowAdminIds: [] },
  night: { enabled: false, start: '01:00', end: '07:00', tz: 'UTC' },
  risk: { alertAt: 40, containAt: 70 },
  jit: { roleId: null, approvers: [], eligible: [], maxHours: 4 },
  watch: { autoReports: 3, defaultDays: 7, maxDays: 30 },
  blocklist: { action: 'kick' },
  backup: { intervalHours: 6, keep: 10 },
  recovery: {
    backupGuildId: null, linkEnc: null, pending: null, delayHours: 12,
    message: '', // empty = default text (localized) autoBroadcast: true, lastBroadcast: null,
    name: null, ownerId: null,
  },
  // AI koruma (Gemini): off | alert | delete. Varsayılan kapalı; /ai-koruma ile açılır.
  aiguard: { mode: 'off', messages: true, files: true, minConfidence: 0.8 },
  oauth: { enabled: true },
  quiz: { roleId: null },
  report: { lastAt: 0 },

  /* ---------------------------------------------------------------- v1.1 */
  locale: 'en', // 'en' | 'tr'; kept in sync with Gigglo's language setting
  // Saklama süreleri (gün): süresi dolan kayıtlar günlük temizlikte otomatik silinir.
  privacy: { eventDays: 90, caseDays: 365, accessDays: 180, ticketDays: 90 },
  mod: {
    // İşlem bazlı yetki: her işlem için izinli rol listesi. Liste boşsa yalnızca Discord izni (ör. BanMembers) yeterlidir.
    perms: { warn: [], timeout: [], kick: [], ban: [], unban: [], softban: [], purge: [], slowmode: [], lock: [], note: [] },
    maxTimeoutDays: 28, dmOnAction: true, warnExpireDays: 90, warnTimeoutAt: 3, warnTimeoutMinutes: 60, caseCounter: 0,
  },
  welcome: {
    enabled: false, channel: null, leaveChannel: null, autoRole: null, botRole: null, dm: false,
    title: 'Welcome, {user}!', message: 'You joined **{server}**. You are member #{count}.\nDon\'t forget to read the rules.',
    leaveMessage: '**{name}** left the server.', color: '#3498db', image: null,
    botPolicy: 'alert', // alert = bildir | kick = onaysız botu at | allow
    rules: { enabled: false, roleId: null, channelId: null, messageId: null, text: 'I have read and accept the server rules.' },
    reportChannel: null,
  },
  tickets: {
    enabled: false, categoryId: null, logChannel: null, panelChannel: null, panelMessageId: null,
    maxOpenPerUser: 2, cooldownSec: 120, closedKeepHours: 24,
    types: [{ id: 'support', label: 'Support', emoji: '🛠️', staffRoles: [], description: 'General help' }],
  },
  selfroles: { panels: {} },
  suggest: { enabled: false, channel: null, reviewRoleIds: [], counter: 0 },
  events: { reminderChannel: null, tz: 'UTC', reminders: [60, 10] },
  community: {
    customCommands: {}, faq: [],
    starboard: { enabled: false, channel: null, emoji: '⭐', threshold: 3, selfStar: false },
    xp: { enabled: false, min: 10, max: 20, cooldownSec: 60, announceChannel: null, levelRoles: {} },
    birthdays: { enabled: false, channel: null, roleId: null },
    reports: { daily: false, channel: null, lastDaily: 0 },
  },
  notice: { state: 'unasked', level: 'normal', topics: { attacks: true, bots: true, raids: true, scams: true, health: true }, to: null, askedAt: 0, answeredAt: 0, blocked: false, fails: 0, sent: {} }, // owner alerts: state unasked | pending | on | off; level mini | normal | full
  setup: { step: 0, done: false, profile: null, at: 0 }, // profile: protection level chosen in the Guard Setup panel (gentle | balanced | strict)
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));

function fillDefaults(target, defaults) {
  for (const k of Object.keys(defaults)) {
    if (target[k] === undefined || target[k] === null && defaults[k] !== null) {
      target[k] = clone(defaults[k]);
    } else if (isObj(defaults[k]) && isObj(target[k])) {
      fillDefaults(target[k], defaults[k]);
    }
  }
  return target;
}

const filled = new WeakSet();

function getGuildConfig(store, guildId) {
  const all = store.data.guilds;
  if (!all[guildId]) all[guildId] = {};
  const cfg = all[guildId];
  if (!filled.has(cfg)) {
    fillDefaults(cfg, DEFAULTS);
    filled.add(cfg);
  }
  return cfg;
}

module.exports = { DEFAULTS, LEGACY_RECOVERY_MESSAGE, fillDefaults, getGuildConfig, clone };
