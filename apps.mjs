// "Add to my apps": Gigglo as a user-installed Discord app.
// A person adds Gigglo to their own account and can then use a few commands in DMs, group chats and servers where the bot
// was never added. Those commands only get the interaction (the command, the people picked in it, an attachment) and cannot
// read anything else, so only commands that need nothing from the server are "portable" (see PORTABLE).
//
//   * portableJson()  — registration: portable commands work everywhere, every other command stays in servers that have Gigglo
//   * __appsRun()     — runs a command outside a server that has the bot (language from the person's Discord language)
//   * /apps           — the card that explains it, with the "Add to my apps" button; also a page of /help
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder,
  MessageFlags, SeparatorBuilder, SeparatorSpacingSize, TextDisplayBuilder,
} from 'discord.js';
import { payload } from './v2.mjs';

/** Commands that work with no server data: random fun, anime GIFs and the AI. Everything else needs the bot in the server. */
export const PORTABLE = new Set(['hug', 'slap', 'pat', 'kiss', 'kill', 'lick', '8ball', 'roast', 'compliment', 'ship', 'rate', 'fight', 'fact', 'joke', 'wyr', 'horoscope', 'ai', 'apps', 'help']);
/** Shown on the card, in this order, when they exist. */
const SHOWN = ['hug', 'slap', 'pat', 'kiss', '8ball', 'ai', 'ship'];
const GUILD_INSTALL = 0, USER_INSTALL = 1;
const CTX_GUILD = 0, CTX_BOT_DM = 1, CTX_PRIVATE = 2;

/** Registration fields for one command (global commands only). Context-menu entries and unknown shapes are left alone. */
export function portableJson(j) {
  if (!j || typeof j !== 'object' || (j.type && j.type !== 1)) return j;
  return PORTABLE.has(j.name)
    ? { ...j, integration_types: [GUILD_INSTALL, USER_INSTALL], contexts: [CTX_GUILD, CTX_BOT_DM, CTX_PRIVATE] }
    : { ...j, integration_types: [GUILD_INSTALL], contexts: [CTX_GUILD] };
}

/** The link that adds the app to a person's own account (the "Add to my apps" dialog). */
export const userInstallUrl = (clientId) => `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(String(clientId))}&integration_type=1&scope=applications.commands`;

/** Only English and Turkish are written; any other Discord language gets English. */
export const langOf = (locale) => (/^tr\b/i.test(String(locale || '')) ? 'tr' : 'en');

const L = (en, tr) => ({ en, tr });
const pick = (o, lang) => o[lang] || o.en;

const TXT = {
  kicker: L('YOUR APPS', 'UYGULAMALARIN'),
  headline: L('Gigglo, in your apps', 'Gigglo, uygulamalarında'),
  sub: L('Use it in DMs, group chats and any server, even where it was never added.', 'DM\'de, grup sohbetinde ve her sunucuda kullan; eklenmediği yerlerde bile.'),
  pill: L('Add to my apps', 'Uygulamalarıma ekle'),
  places: [
    { icon: 'dm', title: L('DMs', 'DM'), sub: L('Use commands in any DM', 'Her DM\'de komut kullan') },
    { icon: 'group', title: L('Group chats', 'Grup sohbetleri'), sub: L('Play with your friends', 'Arkadaşlarınla oyna') },
    { icon: 'server', title: L('Any server', 'Her sunucu'), sub: L('No bot needed there', 'Orada bot gerekmez') },
  ],
  cmdsLabel: L('Works everywhere', 'Her yerde çalışır'),
  how: L(
    '**How to add it**\n1. Tap **Add to my apps** below.\n2. In the window that opens, choose **Add to my apps** and confirm.\n3. Type `/` in any DM, group chat or server: Gigglo\'s commands show up.',
    '**Nasıl eklenir**\n1. Aşağıdaki **Uygulamalarıma ekle** düğmesine dokun.\n2. Açılan pencerede **Add to my apps** (Uygulamalarıma ekle) seçeneğini seç ve onayla.\n3. Herhangi bir DM, grup sohbeti ya da sunucuda `/` yaz: Gigglo\'nun komutları çıkar.',
  ),
  groups: [
    { name: L('💞 Social', '💞 Sosyal'), cmds: ['hug', 'slap', 'pat', 'kiss', 'kill', 'lick'], desc: L('anime GIFs for your friends', 'arkadaşların için anime GIF\'leri') },
    { name: L('🎲 Fun', '🎲 Eğlence'), cmds: ['8ball', 'roast', 'compliment', 'ship', 'rate', 'fight', 'fact', 'joke', 'wyr', 'horoscope'], desc: L('quick random fun', 'hızlı, rastgele eğlence') },
    { name: L('🤖 AI', '🤖 Yapay Zekâ'), cmds: ['ai'], desc: L('ask anything or send a screenshot: `/ai ask`', 'her şeyi sor ya da ekran görüntüsü gönder: `/ai ask`') },
  ],
  needsServer: L(
    'Coins, games, music, levels and protection need Gigglo in the server: ask a server admin to add it.',
    'Coin, oyunlar, müzik, seviyeler ve koruma için Gigglo\'nun sunucuda olması gerekir: bir sunucu yöneticisinden eklemesini iste.',
  ),
  privacy: L(
    'This way Gigglo cannot read your chats: it only sees the command you run.',
    'Bu şekilde Gigglo sohbetlerini okuyamaz: sadece çalıştırdığın komutu görür.',
  ),
  footer: L('New commands can take a minute to show up. Restart Discord if you do not see them.', 'Yeni komutların görünmesi bir dakika sürebilir. Görmezsen Discord\'u yeniden başlat.'),
  addServer: L('Add to a server', 'Sunucuya ekle'),
  outside: L(
    '`/{name}` needs Gigglo to be in the server. Use it in a server that has Gigglo, or type `/apps` to see what works here.',
    '`/{name}` için Gigglo\'nun sunucuda olması gerekir. Gigglo\'nun olduğu bir sunucuda kullan ya da burada neyin çalıştığını görmek için `/apps` yaz.',
  ),
  noClient: L('The install link is not available right now.', 'Kurulum bağlantısı şu anda kullanılamıyor.'),
};

const td = (t) => new TextDisplayBuilder().setContent(t.length > 1900 ? `${t.slice(0, 1899)}…` : t);
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

/** The words of the card for one language, restricted to the commands that exist. */
export function cardTexts(lang, has = () => true) {
  return {
    kicker: pick(TXT.kicker, lang), headline: pick(TXT.headline, lang), sub: pick(TXT.sub, lang), pill: pick(TXT.pill, lang),
    places: TXT.places.map((p) => ({ icon: p.icon, title: pick(p.title, lang), sub: pick(p.sub, lang) })),
    cmdsLabel: pick(TXT.cmdsLabel, lang),
    cmds: SHOWN.filter((n) => has(n)).map((n) => (n === 'ai' ? 'ai ask' : n)),
  };
}

/** The command list under the banner: one block per group, only commands that exist. */
export function commandBlocks(lang, has = () => true) {
  const out = [];
  for (const g of TXT.groups) {
    const cmds = g.cmds.filter((n) => has(n));
    if (!cmds.length) continue;
    out.push(`**${pick(g.name, lang)}** — ${pick(g.desc, lang)}\n${cmds.map((n) => (n === 'ai' ? '`/ai ask`' : `\`/${n}\``)).join(' ')}`);
  }
  return out;
}

export function outsideText(lang, name) { return pick(TXT.outside, lang).replace('{name}', String(name).slice(0, 32)); }

export function inviteUrl(env = process.env) {
  const u = String(env.BOT_INVITE_URL || '').trim();
  return /^https:\/\/(?:discord\.com|discordapp\.com)\//i.test(u) ? u : '';
}

/** Content for the "My Apps" page: banner PNG (or null), text blocks and the link buttons. */
export async function buildApps({ lang, clientId, has = () => true, draw, env = process.env }) {
  let png = null;
  try {
    if (typeof draw === 'function') {
      let timer;
      try {
        const buf = await Promise.race([draw(cardTexts(lang, has)), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), 6000); timer.unref?.(); })]);
        if (Buffer.isBuffer(buf)) png = buf;
      } finally { clearTimeout(timer); }
    }
  } catch (e) { console.error('[apps] banner failed:', e?.message || e); }
  const buttons = [];
  if (clientId) buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(userInstallUrl(clientId)).setLabel(pick(TXT.pill, lang)).setEmoji('📲'));
  const invite = inviteUrl(env);
  if (invite) buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(invite).setLabel(pick(TXT.addServer, lang)).setEmoji('➕'));
  const blocks = [pick(TXT.how, lang), ...commandBlocks(lang, has), `${pick(TXT.needsServer, lang)}\n${pick(TXT.privacy, lang)}`];
  return { png, blocks, buttons, footer: pick(TXT.footer, lang) };
}

/** A whole message for /apps. */
export function appsPayload(b, { ephemeral = true } = {}) {
  const c = new ContainerBuilder();
  if (b.png) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://apps.png')));
  b.blocks.forEach((t, i) => { if (i) c.addSeparatorComponents(sep()); c.addTextDisplayComponents(td(t)); });
  if (b.buttons.length) c.addSeparatorComponents(sep()).addActionRowComponents(new ActionRowBuilder().addComponents(...b.buttons));
  c.addSeparatorComponents(sep()).addTextDisplayComponents(td(`-# ${b.footer}`));
  const out = payload(c, ephemeral);
  if (b.png) out.files = [new AttachmentBuilder(b.png, { name: 'apps.png' })];
  return out;
}

export async function install(G, { env = process.env, draw } = {}) {
  const { client } = G;
  const lang$ = new AsyncLocalStorage();
  // bot.tsx asks this for the "language" setting while a command runs outside a server that has the bot
  globalThis.__outsideLang = lang$;
  const clientId = () => client.application?.id || client.user?.id || env.CLIENT_ID || '';
  const has = (n) => G.U.has(n);
  const cache = new Map();
  const drawCard = draw || (async (d) => (await import('./apps-card.mjs')).drawAppsCard(d));
  // the banner never changes for a language and a set of commands: draw it once
  async function content(lang) {
    const key = `${lang}|${SHOWN.filter(has).join(',')}`;
    let png = cache.get(key);
    if (!png) { const b = await buildApps({ lang, clientId: clientId(), has, draw: drawCard, env }); if (b.png) cache.set(key, b.png); return b; }
    return buildApps({ lang, clientId: clientId(), has, draw: async () => png, env });
  }
  /** for /help: the same content, to be put inside the help card */
  globalThis.__appsPage = (lang) => content(lang === 'tr' ? 'tr' : 'en');

  const send = async (e, lang) => {
    const b = await content(lang);
    return e.reply(appsPayload(b));
  };

  G.def({
    data: new G.SCB().setName('apps').setDescription('Add Gigglo to your own apps and use it in DMs and any server'),
    async execute(e) {
      let lang = 'en';
      try { lang = e.guild ? (['tr'].includes(await G.get(e.guildId, 'language')) ? 'tr' : 'en') : langOf(e.locale); } catch { /* English */ }
      return send(e, lang);
    },
  });

  /**
   * bot.tsx calls this instead of "this command only works in servers" when a command is used in a DM, a group chat or a server
   * that does not have the bot. Portable commands run (with the person's language); /help shows this card; the rest explain.
   */
  globalThis.__appsRun = (e, cmd) => {
    const name = cmd?.data?.name || '';
    const lang = langOf(e.locale);
    return lang$.run(lang, async () => {
      if (name === 'help' || name === 'apps') return send(e, lang);
      if (!PORTABLE.has(name)) return e.reply({ content: outsideText(lang, name), flags: MessageFlags.Ephemeral });
      if (cmd.enabledKey && !(await G.get(null, cmd.enabledKey))) return e.reply(await G.ephemeralL(null, 'cmd_disabled'));
      return cmd.execute(e);
    });
  };
  console.log('[apps] user install ready');
}
