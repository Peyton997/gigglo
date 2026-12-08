// Public Terms of Service and Privacy Policy pages (needed for Discord app verification).
// Served by the bot's own web server: /terms and /privacy. Optional env: CONTACT_EMAIL, SUPPORT_URL.
const UPDATED = 'December 5, 2026';

const contact = () => {
  const mail = process.env.CONTACT_EMAIL, url = process.env.SUPPORT_URL;
  const parts = [];
  if (url) parts.push(`our support server: <a href="${esc(url)}">${esc(url)}</a>`);
  if (mail) parts.push(`email: <a href="mailto:${esc(mail)}">${esc(mail)}</a>`);
  return parts.length ? parts.join(' or ') : 'a direct message to the bot owner on Discord (the owner is listed on the bot\'s application page)';
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Gigglo — ${title}</title>
<style>
:root{color-scheme:light dark;--bg:#fafafa;--fg:#1c1c24;--mut:#62626f;--acc:#5b5bd6;--card:#fff;--line:#e4e4ea}
@media (prefers-color-scheme:dark){:root{--bg:#121218;--fg:#ececf2;--mut:#9a9aab;--acc:#8b8bff;--card:#1b1b24;--line:#2c2c38}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.65 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:720px;margin:0 auto;padding:32px 16px 64px}
h1{font-size:2rem;margin:.2em 0}h2{font-size:1.15rem;margin:2em 0 .4em}
p,li{color:var(--fg)}ul{padding-left:1.2em}a{color:var(--acc)}
.mut{color:var(--mut);font-size:.9rem}nav a{margin-right:1em;font-size:.95rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:4px 20px 12px}
</style></head><body><main>
<nav><a href="/">Gigglo</a><a href="/terms">Terms of Service</a><a href="/privacy">Privacy Policy</a></nav>
<h1>${title}</h1><p class="mut">Last updated: ${UPDATED}</p><div class="card">${body}</div></main></body></html>`;

const TERMS = () => page('Terms of Service', `
<h2>1. About Gigglo</h2>
<p>Gigglo is a Discord bot that offers games, music, a ticket system, an AI assistant and security tools. By adding the bot to a server or using its commands you agree to these terms. If you do not agree, please do not use it.</p>
<h2>2. Using the bot</h2>
<ul>
<li>You must follow the <a href="https://discord.com/terms">Discord Terms of Service</a> and <a href="https://discord.com/guidelines">Community Guidelines</a>, including Discord's minimum age.</li>
<li>Do not abuse the bot: no spamming commands, exploiting bugs, attacking or overloading the service, or using it to harass, scam or harm others or to spread malware.</li>
<li>Server administrators are responsible for how Gigglo is configured on their server, including the permissions they give it and the rules they set for their members.</li>
</ul>
<h2>3. Virtual currency and game items</h2>
<p>Coins, balances and other game values are virtual, have no real-world value and cannot be exchanged for money. They may be reset, adjusted or removed, for example to fix bugs or after abuse.</p>
<h2>4. AI features</h2>
<p>AI answers can be wrong or incomplete. Do not rely on them for medical, legal, financial or safety decisions. The AI security helper only gives advice to server staff; it does not act on its own.</p>
<h2>5. Security and moderation tools</h2>
<p>Security tools (anti-nuke, auto-moderation, raid protection, file and link checks, backups) reduce risk but cannot guarantee protection. Detections can be mistaken in both directions. Server staff are responsible for the actions taken in their server.</p>
<h2>6. Availability</h2>
<p>Gigglo is provided "as is" and "as available", free of charge. We may change, limit or stop features at any time, and the bot can be offline for maintenance or because of problems outside our control.</p>
<h2>7. Limits and removal</h2>
<p>We may block users or servers from using the bot if they break these terms or abuse the service. You can stop using the bot at any time by removing it from your server.</p>
<h2>8. Liability</h2>
<p>To the extent allowed by law, Gigglo and its owner are not liable for indirect or consequential damages, lost data or lost profits arising from the use of, or inability to use, the bot.</p>
<h2>9. Changes</h2>
<p>We may update these terms. The date at the top shows the latest version. Continued use after a change means you accept it.</p>
<h2>10. Contact</h2>
<p>Questions or reports: ${contact()}.</p>
<p>See also the <a href="/privacy">Privacy Policy</a>.</p>`);

const PRIVACY = () => page('Privacy Policy', `
<h2>1. What this covers</h2>
<p>This policy explains what data the Gigglo Discord bot processes, why, and what choices you have. We do not sell your data and we do not use it for advertising.</p>
<h2>2. Data we process</h2>
<ul>
<li><strong>Discord identifiers:</strong> user, server, channel, role and message IDs, and display names, used to run commands and keep per-server settings.</li>
<li><strong>Game and economy data:</strong> balances, streaks, daily timers and command cooldowns, stored per user and server.</li>
<li><strong>Server settings:</strong> language, prefix, enabled features, ticket and security configuration chosen by server admins.</li>
<li><strong>Voice Arena:</strong> time spent in voice channels, voice XP, levels, streaks, quest progress, which voice channels you used and who you shared a voice channel with (per day, used for the monthly Voice Wrapped recap), your clan war team, duels you took part in (opponent, stake, result) and temporary private rooms you own. Party game answers are only kept while a game runs. The bot never records or listens to audio. <code>/voice forget</code> deletes your voice stats, team and finished duels on a server.</li>
<li><strong>Tickets:</strong> ticket details, the answers typed in ticket forms, claim/priority/rating information, and transcripts. Transcripts are posted to the server's log channel and sent to the person who opened the ticket.</li>
<li><strong>Security features (Kalkan):</strong> member records such as join date, account age, roles and risk signals; moderation cases and audit events; server structure backups (roles, channels, permissions); and the content of messages and files only while they are being checked against rules. The stored security data is encrypted.</li>
<li><strong>Message content:</strong> the bot reads messages to answer text commands, run auto-moderation, and respond when it is mentioned. Normal chat is not stored.</li>
<li><strong>AI features:</strong> your question and any screenshot or file you attach to <code>/ai ask</code> or a mention, and, for security scans, only messages or files that already look suspicious. The last few turns of a chat are kept in memory for about 20 minutes and then discarded.</li>
</ul>
<h2>3. Third parties</h2>
<ul>
<li><strong>Google Gemini API:</strong> receives the AI prompts, attachments and suspicious content described above to produce answers or security opinions. See <a href="https://policies.google.com/privacy">Google's Privacy Policy</a>.</li>
<li><strong>Music (Spotify, YouTube, SoundCloud):</strong> the song name or Spotify link you give <code>/play</code> is sent to Spotify to find the song. The song's title and artist are then sent to YouTube (or SoundCloud as a backup) to find audio to play. No user names or IDs are sent. See <a href="https://www.spotify.com/legal/privacy-policy/">Spotify's Privacy Policy</a>.</li>
<li><strong>Hosting:</strong> the bot runs on Render and stores data in a Neon PostgreSQL database. Data is processed there on our behalf.</li>
<li><strong>Discord</strong> itself, which provides the platform the bot runs on.</li>
</ul>
<p>We do not share data with anyone else, except if the law requires it.</p>
<h2>4. How long we keep data</h2>
<ul>
<li>Game, settings and ticket data are kept while the bot is in the server, or until deleted on request.</li>
<li>Security logs follow retention periods that clean up old records automatically (for example event logs after about 90 days, moderation cases after about a year, access logs after about 6 months).</li>
<li>Data of servers that remove the bot can be deleted on request.</li>
</ul>
<h2>5. Your choices</h2>
<ul>
<li><code>/my-data</code> shows what the security module stores about you; <code>/export-data</code> gives you a copy.</li>
<li><code>/delete-my-data</code> deletes it, and <code>/opt-out</code> / <code>/opt-in</code> control optional processing.</li>
<li>Server admins can turn features off or change them with the bot's settings commands.</li>
<li><code>/voice forget</code> deletes your Voice Arena stats, clan war team and finished duels on that server.</li>
<li>For anything else (including game or ticket data), contact us below.</li>
</ul>
<h2>6. Security</h2>
<p>We use access-controlled hosting and a database, encrypt the stored security data and limit what the bot keeps. No system is perfectly secure, so we cannot guarantee absolute security.</p>
<h2>7. Children</h2>
<p>Gigglo is for people who meet Discord's minimum age. We do not knowingly collect data from anyone below it; contact us and we will delete it.</p>
<h2>8. Changes</h2>
<p>We may update this policy; the date at the top shows the latest version.</p>
<h2>9. Contact</h2>
<p>Privacy questions or requests: ${contact()}.</p>
<p>See also the <a href="/terms">Terms of Service</a>.</p>`);

export function web(req) {
  const p = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
  const html = (b) => new Response(b, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  if (p === '/terms') return html(TERMS());
  if (p === '/privacy') return html(PRIVACY());
  return null;
}
