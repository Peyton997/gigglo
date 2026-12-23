import 'discord.js';
import '@napi-rs/canvas';
import '@discordjs/voice';
import 'opusscript';
import 'libsodium-wrappers';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';

try { process.env.PATH = ffmpegInstaller.path.replace(/\/ffmpeg$/, '') + ':' + process.env.PATH; } catch {}
process.on('unhandledRejection', (e: any) => console.error('[unhandledRejection]', e?.message || e));
process.on('uncaughtException', (e: any) => console.error('[uncaughtException]', e?.message || e));

// Extra bot owners (comma-separated Discord IDs) are merged into OWNER_IDS, which both Gigglo and Kalkan read.
if (Bun.env.EXTRA_OWNER_IDS) {
  const ids = [...(Bun.env.OWNER_IDS || '').split(','), ...Bun.env.EXTRA_OWNER_IDS.split(',')].map((x) => x.trim()).filter(Boolean);
  process.env.OWNER_IDS = [...new Set(ids)].join(',');
}

const dir = import.meta.dir;
(globalThis as any).__profileReply = async (d: any) => {
  let data = d;
  // Festival Mode (Winter Fest setup): while it is on, the festival level is shown instead of the normal one
  try { const fest = await (globalThis as any).__festProfile?.(d.gid, d.uid); if (fest) data = { ...d, fest }; } catch (e: any) { console.error('[profile] festival level failed:', e?.message || e); }
  return (await import(dir + '/profile-card.mjs')).profileReply(data);
};
// Guard Setup panel banner (security-score ring + checklist), drawn only when the panel is opened.
// Banner on the Voice Arena page of /help.
(globalThis as any).__voiceHelpCard = async (d: any) => (await import(dir + '/voice-help-card.mjs')).drawVoiceHelpCard(d);
// Anime GIFs for /slap (nekos.best); the first batch is fetched shortly after start so the first command is instant too.
(globalThis as any).__animeGif = async (k: string) => (await import(dir + '/anime-gif.mjs')).animeGif(k);
setTimeout(() => { import(dir + '/anime-gif.mjs').then((m) => m.warmAnimeGifs(['slap', 'hug', 'pat', 'kiss', 'kill', 'lick'])).catch(() => {}); }, 8000).unref?.();
(globalThis as any).__guardCard = async (d: any) => (await import(dir + '/guard-card.mjs')).drawGuardCard(d);
(globalThis as any).__noticeCard = async (d: any) => (await import(dir + '/notice-card.mjs')).drawNoticeCard(d);
(globalThis as any).__exemptCard = async (d: any) => (await import(dir + '/exempt-card.mjs')).drawExemptCard(d);
(globalThis as any).__loadMusic = () => import(dir + '/music.mjs');
// Commands switched off for this server setup (code stays in bot.tsx; delete a name here to bring it back).
(globalThis as any).__disabledCmds = [
  // casino extras
  'baccarat', 'limbo', 'plinko', 'horserace', 'wheel', 'war', 'highlow', 'crash',
  // duplicate word/number games
  'anagram', 'guessnumber',
  // low-value fun commands
  'rizz', 'power', 'vibe', 'highfive', 'dadjoke', 'advice', 'story', 'luck', 'iq',
];
(globalThis as any).__loadTicket = async () => { const m = await import(dir + '/ticket.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadPurge = async () => { const m = await import(dir + '/purge.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadPremium = async () => { const m = await import(dir + '/premium.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadVoice = async () => { const m = await import(dir + '/voice.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadMines = async () => { const m = await import(dir + '/mines.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadAI = async () => { const m = await import(dir + '/ai.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadFloodGuard = async () => { const m = await import(dir + '/floodguard.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadLove = async () => { const m = await import(dir + '/love.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadBotProfile = async () => { const m = await import(dir + '/botprofile.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadFest = async () => { const m = await import(dir + '/fest.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadEmoji = async () => { const m = await import(dir + '/emoji.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadEmojiPacks = async () => { const m = await import(dir + '/emoji-packs.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadMod = async () => { const m = await import(dir + '/mod.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadRoles = async () => { const m = await import(dir + '/roles.mjs'); await m.install((globalThis as any).__G); };
(globalThis as any).__loadSetup = async () => { const m = await import(dir + '/serversetup.mjs'); await m.install((globalThis as any).__G); };
// The website + dashboard (dashboard.mjs). Installed from the __loadHelp wrapper below, so every feature has already registered its dashboard handle.
(globalThis as any).__loadDashboard = async () => { const m = await import(dir + '/dashboard.mjs'); await m.install((globalThis as any).__G); };
// /setup is installed right before /help so the help page sees it (bot.tsx calls __loadHelp last and does not know about __loadSetup).
(globalThis as any).__loadHelp = async () => {
  try { await (globalThis as any).__loadSetup(); } catch (e) { console.error('Setup load failed:', e); }
  const m = await import(dir + '/help.mjs'); await m.install((globalThis as any).__G);
  if (Bun.env.WEBSITE !== '0') { try { await (globalThis as any).__loadDashboard(); } catch (e) { console.error('Website failed to load:', e); } }
};
// Discord refuses the whole command list when it is over its limits; this keeps it inside them.
try { (globalThis as any).__capCmds = (await import(dir + '/command-limit.mjs')).capCommands; } catch (e) { console.error('Command limit guard failed to load:', e); }
// "Add to my apps" (user install): which commands work in DMs / any server, the /apps card and the runner for commands outside servers.
try { (globalThis as any).__portable = (await import(dir + '/apps.mjs')).portableJson; } catch (e) { console.error('Apps module failed to load:', e); }
(globalThis as any).__loadApps = async () => { const m = await import(dir + '/apps.mjs'); await m.install((globalThis as any).__G); };
// Status line: the normal rotation plus a longer "our website is live" status (site-status.mjs).
try { const sm = await import(dir + '/site-status.mjs'); (globalThis as any).__partnerStatus = sm.status; } catch (e) { console.error('Website status failed to load:', e); }
// Partner page in /help (partner.mjs).
try { const pm = await import(dir + '/partner.mjs'); if (pm.partnerConfig().enabled) (globalThis as any).__partnerPage = () => pm.page(); } catch (e) { console.error('Partner page failed to load:', e); }
// Kalkan security module: on by default in every server (needs the Server Members intent enabled in the Discord
// Developer Portal). Set KALKAN=0 to switch it off completely.
if (Bun.env.KALKAN !== '0') {
  (globalThis as any).__loadKalkan = async () => { const m = await import(dir + '/kalkan-adapter.mjs'); await m.load(); };
}
// The bot's web server: role panel banners (__rolesWeb, roles.mjs), then the website/dashboard (__dashWeb, dashboard.mjs), then the public legal pages (/terms, /privacy).
try {
  const legal = (await import(dir + '/legal.mjs')).web;
  (globalThis as any).__web = (req: Request) => (globalThis as any).__rolesWeb?.(req) || (globalThis as any).__dashWeb?.(req) || legal(req);
} catch (e) { console.error('Legal pages failed to load:', e); }
try {
  await import(dir + '/bot.tsx');
} catch (e) {
  console.error('Bot code failed to load:', e);
}

// Keep Render's free tier awake: ping our own public URL every 10 minutes.
const selfUrl = Bun.env.RENDER_EXTERNAL_URL;
if (selfUrl) setInterval(() => { fetch(selfUrl).catch(() => {}); }, 10 * 60 * 1000);
