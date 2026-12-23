// Dashboard modules: each one describes its form as data (sections -> fields) and how to read and write it. The website draws the
// form, dashboard-core.mjs validates every change, and only then does set() run. Feature code registers a small handle in
// globalThis.__dashHooks (mod.mjs, ticket.mjs, kalkan-adapter.mjs, voice-rooms.mjs, ai.mjs), the same way /setup finds its
// helpers in __setupHooks, so a module only shows up when its feature is really running. Extra modules can be added through
// globalThis.__dashModules[id] = { ... }.
import { SNOWFLAKE } from './dashboard-core.mjs';
import { rolePanelsModule } from './dashboard-roles.mjs';

export const L = (en, tr) => ({ en, tr });

/** Throw this from set()/run() to show a message to the person using the dashboard. */
export class UserError extends Error {
  constructor(msg) {
    const m = typeof msg === 'string' ? { en: msg, tr: msg } : msg;
    super(m.en);
    this.name = 'UserError';
    this.msg = m;
  }
}

export const GROUPS = [
  { id: 'general', title: L('General', 'Genel'), order: 0 },
  { id: 'protect', title: L('Protection', 'Koruma'), order: 1 },
  { id: 'community', title: L('Community', 'Topluluk'), order: 2 },
  { id: 'ai', title: L('AI', 'Yapay zekâ'), order: 3 },
];

/* ------------------------------------------------------------------ small helpers */
const BAD = new Set(['__proto__', 'constructor', 'prototype']);
export function getPath(o, p) {
  let c = o;
  for (const k of String(p).split('.')) { if (c == null || BAD.has(k)) return undefined; c = c[k]; }
  return c;
}
export function setPath(o, p, v) {
  const ks = String(p).split('.');
  if (ks.some((k) => BAD.has(k))) throw new Error('bad path');
  let c = o;
  for (let i = 0; i < ks.length - 1; i++) {
    if (c[ks[i]] == null || typeof c[ks[i]] !== 'object') c[ks[i]] = {};
    c = c[ks[i]];
  }
  c[ks[ks.length - 1]] = v;
}
const bool = (key, en, tr, helpEn, helpTr) => ({ key, type: 'bool', label: L(en, tr), ...(helpEn ? { help: L(helpEn, helpTr) } : {}) });
const TEXT_CH = ['text', 'announcement'];
const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && SNOWFLAKE.test(x)) : []);
const langOf = async (G, gid) => { try { const l = await G.get(gid, 'language'); return ['en', 'tr', 'az'].includes(l) ? l : 'en'; } catch { return 'en'; } };

/* ------------------------------------------------------------------ settings (the bot's own catalogue: economy, games, look, channels) */
const LANGS = [
  { value: 'en', label: L('🇬🇧 English', '🇬🇧 English') },
  { value: 'tr', label: L('🇹🇷 Türkçe', '🇹🇷 Türkçe') },
  { value: 'az', label: L('🇦🇿 Azərbaycanca', '🇦🇿 Azərbaycanca') },
];
const TR_LABEL = {
  language: 'Dil', command_prefix: 'Metin komutu ön eki', currency_name: 'Para birimi adı', currency_emoji: 'Para birimi emojisi',
  starting_balance: 'Başlangıç bakiyesi', min_bet: 'Minimum bahis', daily_enabled: 'Günlük ödül', daily_reward: 'Günlük ödül miktarı',
  daily_streak_bonus: 'Günlük seri bonusu', daily_streak_max: 'Günlük seri sınırı', work_enabled: 'Work komutu', work_min: 'Work minimum ücret',
  work_max: 'Work maksimum ücret', work_cooldown_minutes: 'Work bekleme süresi (dakika)', fun_game_reward: 'Bulmaca oyunu ödülü',
  embed_color: 'Mesaj rengi', game_channels: 'Oyun kanalları',
};
const TR_HELP = {
  language: 'Oyun ve komut cevaplarının dili.', command_prefix: 'Metin komutlarının ön eki, örneğin ! ile !coinflip 50 yazılabilir.',
  currency_name: 'Paranın adı.', currency_emoji: 'Miktarların yanında görünen emoji.', starting_balance: 'Yeni oyuncunun başladığı para.',
  min_bet: 'Herhangi bir oyunda izin verilen en küçük bahis.', daily_enabled: '/daily komutunu aç veya kapat.', daily_reward: '/daily için temel miktar.',
  daily_streak_bonus: 'Her seri günü için ek miktar.', daily_streak_max: 'Bonus veren en fazla seri günü.', work_enabled: '/work komutunu aç veya kapat.',
  work_min: '/work en düşük kazanç.', work_max: '/work en yüksek kazanç.', work_cooldown_minutes: '/work kullanımları arasındaki bekleme.',
  fun_game_reward: 'Bilgi yarışması, sayı tahmini ve refleks testinden kazanılan coin.', embed_color: 'Gigglo mesajlarının vurgu rengi (hex kodu).',
  game_channels: 'Oyunlar sadece bu kanallarda çalışır. Boş = her yerde.',
};
function trLabel(d) {
  if (TR_LABEL[d.key]) return TR_LABEL[d.key];
  let m = /^(.*) enabled$/.exec(d.label); if (m) return `${m[1]} açık`;
  m = /^(.*) max bet$/.exec(d.label); if (m) return `${m[1]} maksimum bahis`;
  return d.label;
}
function trHelp(d) {
  if (TR_HELP[d.key]) return TR_HELP[d.key];
  let m = /^Turn (.*) on or off\.$/.exec(d.description || ''); if (m) return `${m[1]}: aç veya kapat.`;
  m = /^Highest bet allowed in (.*)\.$/.exec(d.description || ''); if (m) return `${m[1]} için izin verilen en yüksek bahis.`;
  return d.description || '';
}

export function settingsModule(G) {
  // The Voice Arena switch lives in the Voice Arena module (it needs two flags kept in step), so it is left out here.
  const defs = () => (G.SETTINGS || []).filter((d) => d.scope !== 'global' && d.category !== 'voice' && ['number', 'boolean', 'choice', 'color', 'text', 'channels'].includes(d.type));
  const toField = (d) => {
    const f = { key: d.key, label: L(d.label, trLabel(d)), help: L(d.description || '', trHelp(d)) };
    switch (d.type) {
      case 'number': return { ...f, type: 'int', min: d.min ?? 0, max: d.max ?? 1_000_000_000 };
      case 'boolean': return { ...f, type: 'bool' };
      case 'choice': return { ...f, type: 'choice', choices: d.key === 'language' ? LANGS : (d.choices || []).map((c) => (typeof c === 'object' ? c : { value: c, label: L(c, c) })) };
      case 'color': return { ...f, type: 'color' };
      case 'text': return { ...f, type: 'text', max: d.max || 100, minLength: 1 };
      default: return { ...f, type: 'channels', kinds: TEXT_CH, max: 10 };
    }
  };
  const catOf = (id) => (G.CATEGORIES || {})[id];
  return {
    id: 'settings', icon: 'sliders-horizontal', group: 'general', order: 10,
    title: L('Games and economy', 'Oyunlar ve ekonomi'),
    desc: L('Language, currency, daily rewards, game limits and where games may be played.', 'Dil, para birimi, günlük ödül, oyun limitleri ve oyunların oynanabileceği kanallar.'),
    sections() {
      const byCat = new Map();
      for (const d of defs()) { if (!byCat.has(d.category)) byCat.set(d.category, []); byCat.get(d.category).push(d); }
      const order = Object.keys(G.CATEGORIES || {});
      return [...byCat.entries()].sort((a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99)).map(([cat, list], i) => {
        const c = catOf(cat);
        const lbl = c?.label;
        return {
          id: cat, emoji: c?.emoji || '⚙️', collapsed: i > 1,
          title: L(lbl?.[0] || cat, lbl?.[1] || lbl?.[0] || cat),
          desc: c?.description ? L(c.description[0], c.description[1] || c.description[0]) : undefined,
          fields: list.map(toField),
        };
      });
    },
    async get(guild) {
      const out = {};
      for (const d of defs()) {
        let v = await G.get(guild.id, d.key);
        if (d.type === 'number') v = Number(v);
        else if (d.type === 'boolean') v = v === true || v === 'true';
        else if (d.type === 'channels') v = Array.isArray(v) ? v : [];
        out[d.key] = v;
      }
      return out;
    },
    async set(guild, values) {
      for (const [key, v] of Object.entries(values)) {
        const raw = typeof v === 'boolean' ? String(v) : Array.isArray(v) ? v : String(v);
        const r = await G.set('guild', guild.id, key, raw);
        if (!r?.ok) throw new UserError(r?.error || 'That value was not accepted.');
      }
    },
    actions: [{
      id: 'reset', title: L('Reset a section to the defaults', 'Bir bölümü varsayılana döndür'),
      desc: L('Removes your changes in that section. The bot goes back to its own defaults there.', 'O bölümdeki değişikliklerini siler. Bot orada kendi varsayılanlarına döner.'),
      confirm: L('Reset this section?', 'Bu bölüm sıfırlansın mı?'),
      fields: () => [{
        key: 'section', type: 'choice', label: L('Section', 'Bölüm'),
        choices: [...new Set(defs().map((d) => d.category))].map((c) => ({ value: c, label: L(catOf(c)?.label?.[0] || c, catOf(c)?.label?.[1] || catOf(c)?.label?.[0] || c) })),
      }],
      async run(guild, input) {
        const list = defs().filter((d) => d.category === input.section);
        for (const d of list) await G.unset('guild', guild.id, d.key);
        return { ok: true, message: L(`Reset ${list.length} settings.`, `${list.length} ayar sıfırlandı.`), reload: true };
      },
    }],
  };
}

/* ------------------------------------------------------------------ security (Kalkan guard) */
const CORE = [
  ['modules.antinuke', 'Anti-nuke', 'Anti-nuke', 'Stops mass deletions, bans and kicks and restores what was lost.', 'Toplu silme, ban ve atmayı durdurur ve kaybolanı geri getirir.'],
  ['modules.raid', 'Raid and new-account protection', 'Baskın ve yeni hesap koruması', 'Catches join floods and very new accounts.', 'Toplu girişleri ve çok yeni hesapları yakalar.'],
  ['modules.files', 'File protection', 'Dosya koruması', 'Blocks dangerous files before anyone opens them.', 'Tehlikeli dosyaları kimse açmadan engeller.'],
  ['modules.secrets', 'Token and secret protection', 'Token ve gizli bilgi koruması', 'Deletes leaked tokens and passwords from chat.', 'Sızan token ve şifreleri sohbetten siler.'],
  ['modules.roleGuard', 'Role guard', 'Rol koruması', 'Reverts sneaky permission and role changes.', 'Gizli yetki ve rol değişikliklerini geri alır.'],
  ['modules.risk', 'Risk score', 'Risk puanı', 'Scores suspicious members and reacts to them.', 'Şüpheli üyeleri puanlar ve tepki verir.'],
  ['modules.autoBackup', 'Automatic backup', 'Otomatik yedek', 'Saves roles and channels on a schedule.', 'Rolleri ve kanalları belirli aralıklarla yedekler.'],
];
const FILTERS = [
  ['automod.profanity.enabled', 'Profanity filter', 'Küfür filtresi', 'Removes swear words and insults.', 'Küfür ve hakareti siler.'],
  ['automod.links.enabled', 'Link filter', 'Bağlantı filtresi', 'Blocks scam links and unknown sites.', 'Dolandırıcı ve bilinmeyen bağlantıları engeller.'],
  ['automod.links.blockInvites', "Block other servers' invites", 'Başka sunucuların davetlerini engelle', 'Deletes Discord invites that are not yours.', 'Sana ait olmayan Discord davetlerini siler.'],
  ['automod.ads.enabled', 'Advertising filter', 'Reklam filtresi', 'Removes server and shop advertising.', 'Sunucu ve mağaza reklamlarını siler.'],
  ['automod.spam.enabled', 'Spam and flood filter', 'Spam ve flood filtresi', 'Stops floods, repeats, mention spam and caps.', 'Flood, tekrar, etiket spamı ve büyük harf yığınını durdurur.'],
];
const PRESET_TXT = {
  gentle: L('Gentle: threat protection only, chat filters off', 'Hafif: sadece tehdit koruması, sohbet filtreleri kapalı'),
  balanced: L('Balanced: threat protection plus spam and invite filters', 'Dengeli: tehdit koruması, spam ve davet filtresi'),
  strict: L('Strict: everything on, tight raid limits', 'Sıkı: her şey açık, sıkı baskın limitleri'),
};

export function securityModule(H) {
  const hook = () => H().guard;
  const fields = (rows) => rows.map(([key, en, tr, hEn, hTr]) => bool(key, en, tr, hEn, hTr));
  return {
    id: 'security', icon: 'shield-check', group: 'protect', order: 10,
    title: L('Security', 'Güvenlik'),
    desc: L('Anti-nuke, raid and file protection, chat filters, alert channel and exemptions.', 'Anti-nuke, baskın ve dosya koruması, sohbet filtreleri, uyarı kanalı ve muafiyetler.'),
    available(guild) {
      const h = hook();
      if (!h) return false;
      return h.isOn(guild.id) ? true : { ok: false, reason: L('Security is switched off on this server.', 'Güvenlik bu sunucuda kapalı.') };
    },
    // Same rule as the Guard Setup panel: only the server owner (or the bot owner) may change security; other managers can look.
    access(guild, uid) { return hook()?.canEdit(guild, uid) ? 'edit' : 'view'; },
    sections: [
      { id: 'level', emoji: '🛡️', title: L('Protection level', 'Koruma seviyesi'),
        desc: L('Use "Apply a protection level" below to switch everything at once. This is the level your settings match now.', 'Hepsini tek seferde değiştirmek için aşağıdaki "Koruma seviyesi uygula" bölümünü kullan. Ayarların şu an bu seviyeye uyuyor.'),
        fields: [{ key: 'profile', type: 'text', readOnly: true, label: L('Current level', 'Şu anki seviye') }] },
      { id: 'channels', emoji: '📣', title: L('Channels', 'Kanallar'), fields: [
        { key: 'channels.alert', type: 'channel', kinds: TEXT_CH, label: L('Alert channel', 'Uyarı kanalı'), help: L('Security alerts are posted here.', 'Güvenlik uyarıları buraya gönderilir.') },
        { key: 'channels.log', type: 'channel', kinds: TEXT_CH, label: L('Log channel', 'Kayıt kanalı'), help: L('A quiet log of what the bot did.', 'Botun yaptıklarının sessiz kaydı.') },
      ] },
      { id: 'core', emoji: '🧱', title: L('Core protections', 'Temel korumalar'), fields: fields(CORE) },
      { id: 'filters', emoji: '💬', title: L('Chat filters', 'Sohbet filtreleri'), fields: [
        bool('modules.automod', 'Chat filters', 'Sohbet filtreleri', 'Master switch for the filters below.', 'Aşağıdaki filtrelerin ana şalteri.'), ...fields(FILTERS),
      ] },
      { id: 'exempt', emoji: '🪪', title: L('Exemptions', 'Muafiyetler'),
        desc: L('Scam links, executable files and leaked tokens are still caught everywhere.', 'Dolandırıcı bağlantılar, çalıştırılabilir dosyalar ve sızan tokenlar her yerde yine yakalanır.'),
        fields: [
          { key: 'exemptRoles', type: 'roles', max: 20, label: L('Exempt roles', 'Muaf roller'), help: L('Members with these roles skip the chat filters. Good for moderators.', 'Bu rollere sahip üyeler sohbet filtrelerine takılmaz. Moderatörler için iyi.') },
          { key: 'exemptChannels', type: 'channels', max: 20, kinds: ['text', 'announcement', 'forum', 'voice', 'stage', 'category'], label: L('Exempt channels', 'Muaf kanallar'), help: L('Filters are off in these channels. A category covers every channel in it.', 'Filtreler bu kanallarda kapalı. Bir kategori içindeki tüm kanalları kapsar.') },
        ] },
    ],
    async get(guild) {
      const h = hook();
      const cfg = h.cfg(guild.id);
      const out = { profile: h.presets?.detect(cfg) || 'custom' };
      for (const s of this.sections) for (const f of s.fields) {
        if (f.key === 'profile') continue;
        const v = getPath(cfg, f.key);
        out[f.key] = f.type === 'bool' ? !!v : f.type === 'channel' ? v || null : ids(v);
      }
      return out;
    },
    async set(guild, values) {
      const h = hook();
      const cfg = h.cfg(guild.id);
      for (const [k, v] of Object.entries(values)) setPath(cfg, k, Array.isArray(v) ? [...v] : v);
      h.save();
    },
    actions: [{
      id: 'preset', title: L('Apply a protection level', 'Koruma seviyesi uygula'),
      desc: L('Switches many protections at once. You can still fine-tune them above afterwards.', 'Birçok korumayı tek seferde değiştirir. Sonra yukarıdan tek tek ayarlayabilirsin.'),
      confirm: L('Apply this level? It overwrites the matching protection settings.', 'Bu seviye uygulansın mı? İlgili koruma ayarlarının üzerine yazar.'),
      needs: 'edit',
      fields: [{ key: 'level', type: 'choice', label: L('Level', 'Seviye'), choices: ['gentle', 'balanced', 'strict'].map((v) => ({ value: v, label: PRESET_TXT[v] })) }],
      async run(guild, input) {
        const h = hook();
        if (!h.presets) throw new UserError('Protection levels are not available.');
        h.presets.apply(h.cfg(guild.id), input.level);
        h.save();
        return { ok: true, message: L('Protection level applied.', 'Koruma seviyesi uygulandı.'), reload: true };
      },
    }],
    async summary(guild) {
      const h = hook();
      const p = h?.presets?.detect(h.cfg(guild.id)) || 'custom';
      const name = { gentle: L('Gentle', 'Hafif'), balanced: L('Balanced', 'Dengeli'), strict: L('Strict', 'Sıkı'), custom: L('Custom', 'Özel') }[p] || L('Custom', 'Özel');
      return { state: 'on', text: L(`Level: ${name.en}`, `Seviye: ${name.tr}`) };
    },
  };
}

/* ------------------------------------------------------------------ moderation (/mod config) */
export function modModule(H) {
  const hook = () => H().mod;
  return {
    id: 'moderation', icon: 'gavel', group: 'protect', order: 20,
    title: L('Moderation', 'Moderasyon'),
    desc: L('Mod log channel, DM notices and what happens after warnings.', 'Mod kayıt kanalı, DM bildirimleri ve uyarılardan sonra olacaklar.'),
    available: () => !!hook(),
    sections: [
      { id: 'log', emoji: '📜', title: L('Case log', 'Ceza kaydı'), fields: [
        { key: 'log_channel', type: 'channel', kinds: TEXT_CH, label: L('Mod log channel', 'Mod kayıt kanalı'), help: L('Every case (warn, mute, kick, ban) is posted here.', 'Her ceza (uyarı, susturma, atma, ban) buraya gönderilir.') },
        bool('dm_users', 'Message people when they are punished', 'Ceza alanlara DM gönder', 'A short private message with the reason.', 'Sebebi içeren kısa bir özel mesaj.'),
      ] },
      { id: 'warns', emoji: '⚠️', title: L('Automatic steps after warnings', 'Uyarılardan sonra otomatik adımlar'), fields: [
        { key: 'warn_mute_at', type: 'int', min: 0, max: 50, label: L('Mute after this many warnings', 'Şu kadar uyarıdan sonra sustur'), help: L('0 = never.', '0 = hiçbir zaman.') },
        { key: 'warn_mute_min', type: 'int', min: 1, max: 40320, label: L('How long that mute lasts (minutes)', 'O susturmanın süresi (dakika)') },
        { key: 'warn_ban_at', type: 'int', min: 0, max: 50, label: L('Ban after this many warnings', 'Şu kadar uyarıdan sonra banla'), help: L('0 = never.', '0 = hiçbir zaman.') },
      ] },
    ],
    async get(guild) {
      const c = await hook().cfg(guild.id);
      return { log_channel: c.log_channel || null, dm_users: !!c.dm_users, warn_mute_at: Number(c.warn_mute_at) || 0, warn_mute_min: Number(c.warn_mute_min) || 60, warn_ban_at: Number(c.warn_ban_at) || 0 };
    },
    async set(guild, values) { await hook().setCfg(guild.id, values); },
    async summary(guild) {
      const c = await hook().cfg(guild.id);
      return c.log_channel ? { state: 'on', text: L('Mod log is on', 'Mod kaydı açık') } : { state: 'warn', text: L('No mod log channel yet', 'Mod kayıt kanalı henüz yok') };
    },
  };
}

/* ------------------------------------------------------------------ tickets */
export function ticketModule(G, H) {
  const hook = () => H().tickets;
  const ready = (c) => !!(c.categoryId && c.staffRoles.length);
  return {
    id: 'tickets', icon: 'ticket', group: 'community', order: 10,
    title: L('Tickets', 'Ticket'),
    desc: L('Support tickets: staff roles, where tickets and logs go, limits and the panel message.', 'Destek ticketları: yetkili roller, ticket ve kayıtların yeri, limitler ve panel mesajı.'),
    available: () => !!hook(),
    sections: [
      { id: 'setup', emoji: '🎫', title: L('Setup', 'Kurulum'), fields: [
        { key: 'staffRoles', type: 'roles', max: 15, label: L('Staff roles', 'Yetkili roller'), help: L('These roles can see and handle every ticket.', 'Bu roller tüm ticketları görür ve yönetir.') },
        { key: 'categoryId', type: 'channel', kinds: ['category'], label: L('Ticket category', 'Ticket kategorisi'), help: L('New tickets are created inside this category.', 'Yeni ticketlar bu kategorinin içinde açılır.') },
        { key: 'logChannelId', type: 'channel', kinds: TEXT_CH, label: L('Log channel', 'Kayıt kanalı'), help: L('Closed tickets are saved here with a transcript.', 'Kapanan ticketlar dökümüyle buraya kaydedilir.') },
        { key: 'panelChannelId', type: 'channel', kinds: TEXT_CH, readOnly: true, label: L('Panel channel', 'Panel kanalı'), help: L('Where the "open a ticket" message is now. Change it with "Post the panel" below.', '"Ticket aç" mesajının şu anki yeri. Aşağıdaki "Paneli gönder" ile değiştir.') },
      ] },
      { id: 'rules', emoji: '⏱️', title: L('Rules', 'Kurallar'), fields: [
        { key: 'maxOpen', type: 'int', min: 1, max: 5, label: L('Open tickets per person', 'Kişi başı açık ticket') },
        { key: 'autoCloseHours', type: 'int', min: 0, max: 720, label: L('Close after hours of silence', 'Sessizlikten sonra kapat (saat)'), help: L('0 = never close automatically.', '0 = otomatik kapatma yok.') },
        bool('ratingDm', 'Ask for a 1-5 star rating by DM', 'DM ile 1-5 yıldız puanı iste'),
        bool('transcriptDm', 'Send the transcript to the person by DM', 'Dökümü kişiye DM ile gönder'),
      ] },
    ],
    async get(guild) {
      const c = await hook().store.getConfig(guild.id);
      return {
        staffRoles: c.staffRoles, categoryId: c.categoryId, logChannelId: c.logChannelId, panelChannelId: c.panelChannelId,
        maxOpen: c.maxOpen ?? 2, autoCloseHours: c.autoCloseHours ?? 48, ratingDm: c.ratingDm !== false, transcriptDm: c.transcriptDm !== false,
      };
    },
    async set(guild, v) {
      const s = hook().store, gid = guild.id, c = await s.getConfig(gid);
      if ('staffRoles' in v) await s.setStaff(gid, v.staffRoles);
      if ('categoryId' in v || 'logChannelId' in v) {
        await s.saveSetup(gid, {
          categoryId: 'categoryId' in v ? v.categoryId : c.categoryId, logChannelId: 'logChannelId' in v ? v.logChannelId : c.logChannelId,
          panelChannelId: c.panelChannelId, panelMessageId: c.panelMessageId, maxOpen: 'maxOpen' in v ? v.maxOpen : c.maxOpen ?? 2,
        });
      }
      if ('maxOpen' in v || 'ratingDm' in v || 'transcriptDm' in v) {
        await s.setOptions(gid, {
          maxOpen: 'maxOpen' in v ? v.maxOpen : c.maxOpen ?? 2,
          ratingDm: 'ratingDm' in v ? v.ratingDm : c.ratingDm, transcriptDm: 'transcriptDm' in v ? v.transcriptDm : c.transcriptDm,
        });
      }
      if ('autoCloseHours' in v) await s.setAutoClose(gid, v.autoCloseHours);
    },
    actions: [{
      id: 'panel', title: L('Post the ticket panel', 'Ticket panelini gönder'),
      desc: L('Posts the "open a ticket" message in a channel. If a panel already exists it is moved or refreshed.', 'Bir kanala "ticket aç" mesajını gönderir. Panel zaten varsa taşınır veya yenilenir.'),
      fields: [{ key: 'channel', type: 'channel', kinds: TEXT_CH, required: true, label: L('Channel', 'Kanal') }],
      async run(guild, input) {
        const h = hook(), c = await h.store.getConfig(guild.id);
        if (!ready(c)) throw new UserError(L('Pick a ticket category and at least one staff role first, and save.', 'Önce bir ticket kategorisi ve en az bir yetkili rol seçip kaydet.'));
        const target = guild.channels.cache.get(input.channel);
        if (!target || typeof target.send !== 'function') throw new UserError(L('I cannot post in that channel.', 'O kanala gönderemiyorum.'));
        try { await h.postPanel(guild, c, await langOf(G, guild.id), target); } catch (e) {
          throw new UserError(L(`I could not post there. Check my permissions in that channel. (${String(e?.message || e).slice(0, 80)})`, `Oraya gönderemedim. O kanaldaki izinlerimi kontrol et. (${String(e?.message || e).slice(0, 80)})`));
        }
        return { ok: true, message: L('The panel is posted.', 'Panel gönderildi.'), reload: true };
      },
    }],
    async summary(guild) {
      const c = await hook().store.getConfig(guild.id);
      if (!ready(c)) return { state: 'warn', text: L('Needs a category and a staff role', 'Kategori ve yetkili rol gerekli') };
      return c.panelChannelId ? { state: 'on', text: L('Panel is live', 'Panel yayında') } : { state: 'warn', text: L('Panel not posted yet', 'Panel henüz gönderilmedi') };
    },
  };
}

/* ------------------------------------------------------------------ voice arena */
export function voiceModule(G, H) {
  const hook = () => H().voice;
  const fields = (rows) => rows;
  return {
    id: 'voice', icon: 'mic', group: 'community', order: 20,
    title: L('Voice Arena', 'Voice Arena'),
    desc: L('XP for time in voice channels, quests, drops and private rooms.', 'Ses kanallarındaki süre için XP, görevler, drop\'lar ve özel odalar.'),
    available: () => !!hook(),
    sections: [
      { id: 'main', emoji: '🎙️', title: L('Voice Arena', 'Voice Arena'), fields: fields([
        bool('enabled', 'Voice Arena is on', 'Voice Arena açık', 'Earn XP and coins for time in voice channels.', 'Ses kanallarında geçen süre için XP ve coin kazan.'),
        { key: 'xpPerMinute', type: 'int', min: 1, max: 100, label: L('XP per minute', 'Dakika başı XP') },
        { key: 'minHumans', type: 'int', min: 1, max: 10, label: L('People needed in the channel', 'Kanalda gereken kişi sayısı'), help: L('XP only counts when at least this many real people are in the channel.', 'XP sadece kanalda en az bu kadar gerçek kişi varken sayılır.') },
        bool('ignoreMuted', 'No XP while muted', 'Susturulmuşken XP yok'),
        { key: 'levelCoins', type: 'int', min: 0, max: 100000, label: L('Coins per level up', 'Seviye başı coin') },
        { key: 'announceChannel', type: 'channel', kinds: TEXT_CH, label: L('Announcement channel', 'Duyuru kanalı'), help: L('Level ups and drops are announced here.', 'Seviye atlamalar ve drop\'lar burada duyurulur.') },
        { key: 'ignoredChannels', type: 'channels', kinds: ['voice', 'stage'], max: 25, label: L('Channels that give no XP', 'XP vermeyen kanallar') },
      ]) },
      { id: 'fun', emoji: '🎁', title: L('Quests, drops and games', 'Görevler, drop\'lar ve oyunlar'), fields: [
        bool('quests.enabled', 'Daily and weekly quests', 'Günlük ve haftalık görevler'),
        bool('drops.enabled', 'Coin drops in voice', 'Seste coin drop\'ları'),
        bool('games.enabled', 'Voice games', 'Ses oyunları'),
      ] },
      { id: 'rooms', emoji: '🚪', title: L('Private rooms', 'Özel odalar'),
        desc: L('People join a "create room" voice channel and get their own room they can lock, rename and limit.', 'Kişiler bir "oda oluştur" ses kanalına girer ve kilitleyip adını değiştirebileceği kendi odasını alır.'),
        fields: [
          bool('rooms.enabled', 'Private rooms are on', 'Özel odalar açık'),
          { key: 'rooms.creatorChannelId', type: 'channel', kinds: ['voice'], label: L('"Create room" channel', '"Oda oluştur" kanalı'), help: L('Joining this voice channel makes a new room.', 'Bu ses kanalına girmek yeni bir oda açar.') },
          { key: 'rooms.categoryId', type: 'channel', kinds: ['category'], label: L('Category for rooms', 'Odalar için kategori'), help: L('Empty = same category as the "create room" channel.', 'Boş = "oda oluştur" kanalıyla aynı kategori.') },
          { key: 'rooms.name', type: 'text', max: 50, minLength: 1, label: L('Room name', 'Oda adı'), help: L('{user} becomes the owner\'s name.', '{user} odanın sahibinin adı olur.') },
          { key: 'rooms.limit', type: 'int', min: 0, max: 99, label: L('Default people limit', 'Varsayılan kişi limiti'), help: L('0 = no limit.', '0 = sınırsız.') },
          { key: 'rooms.maxRooms', type: 'int', min: 1, max: 100, label: L('Most rooms at once', 'Aynı anda en fazla oda') },
        ] },
    ],
    async get(guild) {
      const cfg = await hook().cfg(guild.id);
      const out = {};
      for (const s of this.sections) for (const f of s.fields) {
        const v = getPath(cfg, f.key);
        out[f.key] = f.type === 'bool' ? !!v : f.type === 'int' ? Number(v) || 0 : f.type === 'channels' ? ids(v) : f.type === 'channel' ? v || null : String(v ?? '');
      }
      out.enabled = !!cfg.enabled && (await hook().enabledIn(guild.id)); // Voice Arena runs only when BOTH the setup flag and the /admin switch are on
      return out;
    },
    async set(guild, values) {
      await hook().update(guild.id, (c) => { for (const [k, v] of Object.entries(values)) setPath(c, k, Array.isArray(v) ? [...v] : v); });
      if ('enabled' in values) {
        const r = await G.set('guild', guild.id, 'voice_enabled', String(values.enabled));
        if (!r?.ok) throw new UserError(r?.error || 'That value was not accepted.');
      }
    },
    async summary(guild) {
      const c = await hook().cfg(guild.id);
      if (c.enabled === false || !(await hook().enabledIn(guild.id))) return { state: 'off', text: L('Off', 'Kapalı') };
      return { state: 'on', text: c.rooms?.enabled ? L('On, private rooms active', 'Açık, özel odalar aktif') : L('On', 'Açık') };
    },
  };
}

/* ------------------------------------------------------------------ AI */
export function aiModule(H) {
  const hook = () => H().ai;
  return {
    id: 'ai', icon: 'sparkles', group: 'ai', order: 10,
    title: L('AI assistant', 'Yapay zekâ asistanı'),
    desc: L('Turn the AI chat on or off for this server.', 'Bu sunucuda yapay zekâ sohbetini aç veya kapat.'),
    available: () => !!hook(),
    sections: [
      { id: 'main', emoji: '🤖', title: L('AI chat', 'Yapay zekâ sohbeti'), fields: [
        bool('enabled', 'AI chat is on', 'Yapay zekâ sohbeti açık', 'People can use /ai or mention the bot to ask questions.', 'Kişiler /ai ile ya da botu etiketleyerek soru sorabilir.'),
      ] },
    ],
    async get(guild) { return { enabled: !(await hook().isOff(guild.id)) }; },
    async set(guild, values) { await hook().setEnabled(guild.id, values.enabled); },
    async summary(guild) { return (await hook().isOff(guild.id)) ? { state: 'off', text: L('Off', 'Kapalı') } : { state: 'on', text: L('On', 'Açık') }; },
  };
}

/* ------------------------------------------------------------------ registry */
/** All modules that exist right now (feature hooks are looked up at call time, so late-loading features still appear). */
export function buildModules({ G, hooks = () => globalThis.__dashHooks || {} }) {
  const H = () => hooks() || {};
  const list = [settingsModule(G), securityModule(H), modModule(H), ticketModule(G, H), voiceModule(G, H), aiModule(H), rolePanelsModule(H, { L, UserError })];
  const extra = () => Object.values(globalThis.__dashModules || {}).filter((m) => m && typeof m === 'object');
  return { all: () => [...list, ...extra()], byId: (id) => [...list, ...extra()].find((m) => m.id === id) || null };
}
