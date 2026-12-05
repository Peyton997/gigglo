'use strict';
const { tx } = require('../i18n');
// Hesap bağlama (OAuth2: identify + guilds + guilds.join). Tokenlar AES-256-GCM ile şifreli saklanır.
// İki kip:
//   server : PUBLIC_URL tanımlıysa bot küçük bir web sunucusu açar (/verify, /callback, /privacy, /health).
//   manual : yalnızca OAUTH_REDIRECT_URI (ör. GitHub Pages'teki statik sayfa) varsa kod /hesap kod ile girilir; telefona gelen bağlantı gerekmez.
const http = require('http');
const crypto = require('crypto');
const { SlashCommandBuilder, InteractionContextType, MessageFlags, Routes } = require('discord.js');
const { encrypt, decrypt, hmac, randomId } = require('../crypto');
const { respond, sleep } = require('../util');

const API = 'https://discord.com/api/v10';
const SCOPES = 'identify guilds guilds.join';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function page(title, body) {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>`
    + '<style>body{font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#e2e8f0;max-width:640px;margin:8vh auto;padding:0 18px;line-height:1.65}'
    + '.card{background:#1e293b;border-radius:14px;padding:22px 24px}h1{font-size:1.45rem;margin-top:0}a{color:#7dd3fc}li{margin:.3rem 0}code{background:#0f172a;padding:2px 6px;border-radius:6px}</style></head>'
    + `<body><div class="card"><h1>${esc(title)}</h1>${body}</div></body></html>`;
}

const safeEq = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function parseCookies(h) {
  const out = {};
  for (const part of String(h || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function friendly(e) {
  const c = e && (e.code || e.message);
  if (c === 'invalid_grant') return tx('The code is invalid or has expired. Please restart the link process.');
  if (e && e.message === 'MISMATCH') return tx('This code belongs to a different Discord account. Make sure you signed in with the right account.');
  return tx('Verification could not be completed. Please try again shortly.');
}

function init(ctx) {
  const { client, env, store, log } = ctx;
  const states = new Map();
  const ipHits = new Map();
  const inflight = new Map();
  let server = null;

  const own = () => (env.publicUrl ? `${env.publicUrl}/callback` : '');
  const mode = () => {
    if (!env.clientSecret) return 'off';
    if (env.oauthRedirect && env.oauthRedirect !== own()) return 'manual';
    return own() ? 'server' : 'off';
  };
  const redirectUri = () => (mode() === 'manual' ? env.oauthRedirect : own());
  const enabledFor = (gid) => mode() !== 'off' && !!client.user && (!gid || ctx.gcfg(gid).oauth.enabled);

  /* ------------------------------------------------------------ Discord API */
  async function tokenRequest(params) {
    const body = new URLSearchParams({ client_id: client.user.id, client_secret: env.clientSecret, ...params });
    const res = await fetch(`${API}/oauth2/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(15000),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(j.error_description || j.error || `HTTP ${res.status}`);
      e.status = res.status;
      e.code = j.error;
      throw e;
    }
    return j;
  }

  async function discordGet(pathname, accessToken) {
    const res = await fetch(`${API}${pathname}`, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
    return res.json();
  }

  /* ------------------------------------------------------------ token saklama */
  function saveTokens(user, tok, gid) {
    const rec = (store.data.oauth[user.id] ||= { gids: [] });
    rec.enc = encrypt(JSON.stringify({ a: tok.access_token, r: tok.refresh_token }));
    rec.exp = Date.now() + (tok.expires_in || 604800) * 1000;
    rec.scope = tok.scope || SCOPES;
    rec.name = user.username;
    rec.at = Date.now();
    if (gid && !rec.gids.includes(gid)) rec.gids.push(gid);
    store.save();
  }

  function readTokens(uid) {
    const rec = store.data.oauth[uid];
    if (!rec || !rec.enc) return null;
    try { return JSON.parse(decrypt(rec.enc)); } catch { return null; }
  }

  function getAccessToken(uid, { force = false } = {}) {
    if (inflight.has(uid)) return inflight.get(uid);
    const p = (async () => {
      const rec = store.data.oauth[uid];
      const t = readTokens(uid);
      if (!rec || !t) return null;
      if (!force && rec.exp - Date.now() > 10 * 60e3) return t.a;
      try {
        const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.r });
        rec.enc = encrypt(JSON.stringify({ a: tok.access_token, r: tok.refresh_token || t.r }));
        rec.exp = Date.now() + (tok.expires_in || 604800) * 1000;
        rec.scope = tok.scope || rec.scope;
        store.save();
        return tok.access_token;
      } catch (e) {
        // Kullanıcı yetkiyi Discord'dan kaldırmışsa kaydı sil.
        if (e.status === 400 || e.status === 401 || e.code === 'invalid_grant') { delete store.data.oauth[uid]; store.save(); }
        return null;
      }
    })().finally(() => inflight.delete(uid));
    inflight.set(uid, p);
    return p;
  }

  /* ------------------------------------------------------------ durum imzası */
  function signState(gid, uid) {
    const body = `u.${gid}.${uid}.${(Date.now() + 30 * 60e3).toString(36)}`;
    return `${body}.${hmac(body).slice(0, 20)}`;
  }

  function parseSigned(state) {
    const p = String(state).split('.');
    if (p.length !== 5 || p[0] !== 'u') return null;
    if (!safeEq(hmac(p.slice(0, 4).join('.')).slice(0, 20), p[4])) return null;
    if (!(parseInt(p[3], 36) > Date.now())) return null;
    return { gid: p[1], uid: p[2] };
  }

  function authorizeUrl(state) {
    const q = new URLSearchParams({
      client_id: client.user.id, response_type: 'code', redirect_uri: redirectUri(), scope: SCOPES, state, prompt: 'none',
    });
    return `https://discord.com/oauth2/authorize?${q}`;
  }

  // Kodu token'a çevirir, kimliği doğrular ve kaydeder.
  async function completeLink({ code, gid, expectUid }) {
    const tok = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri() });
    const user = await discordGet('/users/@me', tok.access_token);
    if (expectUid && user.id !== expectUid) {
      fetch(`${API}/oauth2/token/revoke`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: client.user.id, client_secret: env.clientSecret, token: tok.refresh_token || tok.access_token }),
      }).catch(() => {});
      throw new Error('MISMATCH');
    }
    saveTokens(user, tok, gid);
    // Hesabını bağlayan kişi, sunucuya erişim kaybolursa DM ile bilgilendirilmeyi kabul etmiş olur (istediği an /izni-iptal).
    if (gid && ctx.privacy) ctx.privacy.consentGrant(gid, user.id, 'oauth');
    return user;
  }

  /* ------------------------------------------------------------ genel API */
  const api = {
    mode,
    enabled: enabledFor,
    verifyUrl: (gid) => (mode() === 'server' && client.user ? `${env.publicUrl}/verify?g=${gid}` : null),
    personalLink: (gid, uid) => (enabledFor(gid) ? authorizeUrl(signState(gid, uid)) : null),
    has: (uid) => !!store.data.oauth[uid],
    count: (gid) => Object.values(store.data.oauth).filter((r) => !gid || (r.gids || []).includes(gid)).length,
    getAccessToken,

    async remove(uid) {
      const t = readTokens(uid);
      delete store.data.oauth[uid];
      store.save();
      if (t && env.clientSecret && client.user) {
        for (const [tk, hint] of [[t.r, 'refresh_token'], [t.a, 'access_token']]) {
          fetch(`${API}/oauth2/token/revoke`, {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ client_id: client.user.id, client_secret: env.clientSecret, token: tk, token_type_hint: hint }),
            signal: AbortSignal.timeout(10000),
          }).catch(() => {});
        }
      }
    },

    // Kullanıcıyı (yedek) sunucuya ekler. Token'ında guilds.join olmalı; bot hedef sunucuda olmalı.
    async addToGuild(uid, gid, roles) {
      const rec = store.data.oauth[uid];
      if (!rec || !String(rec.scope || '').split(' ').includes('guilds.join')) return { ok: false, reason: 'no-token' };
      const token = await getAccessToken(uid);
      if (!token) return { ok: false, reason: 'no-token' };
      try {
        const body = { access_token: token };
        if (roles && roles.length) body.roles = roles;
        const r = await client.rest.put(Routes.guildMember(gid, uid), { body });
        return { ok: true, already: !r };
      } catch (e) {
        return { ok: false, reason: e.message, code: e.code };
      }
    },

    async userGuilds(uid) {
      const rec = store.data.oauth[uid];
      if (!rec || !String(rec.scope || '').split(' ').includes('guilds')) return null;
      const token = await getAccessToken(uid);
      if (!token) return null;
      try {
        const list = await discordGet('/users/@me/guilds?limit=200', token);
        return { ids: list.map((g) => g.id), partial: list.length >= 200 };
      } catch { return null; }
    },

    // Sunucu silindi mi, yoksa bot mu atıldı? Doğrulanmış üyelerin sunucu listelerine bakarak anlar.
    async checkGuildGone(gid, { sample = 12 } = {}) {
      const reg = store.data.members[gid] || {};
      const cands = Object.keys(store.data.oauth).filter((uid) => reg[uid] && !reg[uid].left);
      for (let i = cands.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cands[i], cands[j]] = [cands[j], cands[i]]; }
      let tried = 0;
      let notIncluded = 0;
      for (const uid of cands) {
        if (tried >= sample) break;
        const r = await api.userGuilds(uid);
        if (!r) continue;
        tried++;
        if (r.ids.includes(gid)) return { verdict: 'exists', checked: tried };
        if (!r.partial) notIncluded++;
      }
      return { verdict: notIncluded >= 3 ? 'gone' : 'unknown', checked: tried, notIncluded };
    },

    async refreshAll() {
      const due = Object.keys(store.data.oauth).filter((uid) => store.data.oauth[uid].exp - Date.now() < 36 * 3600e3).slice(0, 200);
      for (const uid of due) { await getAccessToken(uid, { force: true }); await sleep(400); }
      return due.length;
    },

    start() {
      if (mode() !== 'server' || server) {
        if (mode() === 'off') log.info('OAuth is off (CLIENT_SECRET and PUBLIC_URL / OAUTH_REDIRECT_URI are not set).');
        else if (mode() === 'manual') log.info(`OAuth "manual" kipte: ${env.oauthRedirect}`);
        return;
      }
      server = http.createServer((req, res) => {
        handle(req, res).catch((e) => {
          log.error('web error:', e);
          try { if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end(tx('Error')); } catch { /* yoksay */ }
        });
      });
      server.headersTimeout = 10000;
      server.requestTimeout = 15000;
      server.keepAliveTimeout = 5000;
      server.on('clientError', (_e, socket) => { try { socket.destroy(); } catch { /* yoksay */ } });
      server.on('error', (e) => { log.error(`OAuth web server error (${env.bindHost}:${env.port}):`, e.message); server = null; });
      server.listen(env.port, env.bindHost, () => log.info(`OAuth web server: http://${env.bindHost}:${env.port}  (public address: ${env.publicUrl})`));
    },

    stop() { try { if (server) server.close(); } catch { /* yoksay */ } server = null; },
    _test: { signState, parseSigned, page, esc },
  };
  ctx.oauth = api;

  /* ------------------------------------------------------------ web */
  const clientIp = (req) => String(req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?');
  const limited = (ip) => {
    const now = Date.now();
    const h = ipHits.get(ip) || { n: 0, t: now };
    if (now - h.t > 60e3) { h.n = 0; h.t = now; }
    h.n++;
    ipHits.set(ip, h);
    return h.n > 30;
  };

  async function handle(req, res) {
    const send = (status, html, headers = {}) => {
      res.writeHead(status, {
        'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", ...headers,
      });
      res.end(req.method === 'HEAD' ? undefined : html);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, page(tx('Not allowed'), tx('<p>GET only.</p>')));
    if (limited(clientIp(req))) return send(429, page(tx('Too many requests'), tx('<p>Please wait a bit and try again.</p>')));
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return send(400, page(tx('Bad request'), tx('<p>The address could not be read.</p>'))); }
    const secure = env.publicUrl.startsWith('https');

    if (url.pathname === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
    if (url.pathname === '/') return send(200, page(env.botName, tx('<p>The security bot is running.</p><p><a href="/privacy">Privacy and data information</a></p>')));
    if (url.pathname === '/privacy' || url.pathname === '/gizlilik') {
      return send(200, page(`${env.botName} — ${tx('Privacy')}`, tx('\n        <p>If you link your account, <b>{esc}</b> stores the following:</p>\n        <ul><li>Your Discord user ID and username</li><li>Which server you were verified in and whether you gave recovery-notice consent</li><li>The access token Discord gives (stored <b>encrypted</b>)</li></ul>\n        <p><b>Permissions requested and their purposes</b></p>\n        <ul><li><code>identify</code>: to verify that the account is yours</li>\n        <li><code>guilds</code>: only to look at your server list to find out whether the server has been deleted</li>\n        <li><code>guilds.join</code>: so that, if the server is deleted, we can add you to the backup server chosen by the admins</li></ul>\n        <p><b>What is not done:</b> your password, email, direct messages and server messages are never read; messages cannot be sent on your behalf with this token.</p>\n        <p><b>To delete:</b> type <code>/account unlink</code> (or <code>/delete-my-data</code>) in Discord, or remove the app under Discord → Settings → Authorized Apps.</p>', { esc: esc(env.botName) })));
    }
    if (url.pathname === '/verify') {
      const gid = (url.searchParams.get('g') || '').replace(/\D/g, '');
      if (!gid || !client.guilds.cache.has(gid) || !enabledFor(gid)) return send(404, page(tx('Not found'), tx('<p>This verification link is not valid.</p>')));
      const nonce = randomId(12);
      states.set(nonce, { gid, at: Date.now() });
      return send(302, '', { Location: authorizeUrl(`n.${nonce}.${gid}`), 'Set-Cookie': `ks=${nonce}; Max-Age=600; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}` });
    }
    if (url.pathname === '/callback') {
      if (url.searchParams.get('error')) return send(200, page(tx('Cancelled'), tx('<p>You cancelled the authorization. That\'s fine; you can try again if you want.</p>')));
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state') || '';
      if (!code || code.length > 200) return send(400, page(tx('Bad request'), tx('<p>Code missing.</p>')));
      let gid = null;
      let expectUid = null;
      if (state.startsWith('u.')) {
        const p = parseSigned(state);
        if (!p) return send(400, page(tx('Expired'), tx('<p>The link has expired or is invalid. Restart from Discord.</p>')));
        gid = p.gid; expectUid = p.uid;
      } else if (state.startsWith('n.')) {
        const [, nonce, g] = state.split('.');
        const st = states.get(nonce);
        if (!st || st.gid !== g || !safeEq(parseCookies(req.headers.cookie).ks || '', nonce) || Date.now() - st.at > 10 * 60e3) {
          return send(400, page(tx('Could not verify'), tx('<p>The session did not match. Click the verification link again from the same browser.</p>')));
        }
        states.delete(nonce);
        gid = st.gid;
      } else {
        return send(400, page(tx('Bad request'), tx('<p>Invalid state information.</p>')));
      }
      try {
        const user = await completeLink({ code, gid, expectUid });
        const guild = client.guilds.cache.get(gid);
        const member = guild ? await guild.members.fetch(user.id).catch(() => null) : null;
        const clear = { 'Set-Cookie': 'ks=; Max-Age=0; Path=/' };
        if (!member) return send(200, page(tx('Linked'), tx('<p>Your account was linked, but you don\'t appear to be a member of this server. Join the server first, then verify again.</p>')), clear);
        await ctx.raid.markVerified(guild, user.id, 'oauth');
        return send(200, page(tx('✅ Verified'), tx('<p>Hello <b>{esc}</b>, you are verified in the <b>{esc2}</b> server. You can close this tab.</p><p><a href="/privacy">What data is stored?</a></p>', { esc: esc(user.username), esc2: esc(guild.name) })), clear);
      } catch (e) {
        log.warn('OAuth callback error:', e.message);
        return send(400, page(tx('Could not verify'), `<p>${esc(friendly(e))}</p>`));
      }
    }
    return send(404, page(tx('Not found'), tx('<p>No such page.</p>')));
  }

  /* ------------------------------------------------------------ komutlar */
  async function wipeUser(uid) {
    if (ctx.privacy) {
      const r = await ctx.privacy.eraseUser(uid);
      return { had: !!r.hesapBaglantisi, rows: r.uyelik || 0, consent: r.izin || 0 };
    }
    const had = api.has(uid);
    await api.remove(uid);
    let rows = 0;
    for (const gid of Object.keys(store.data.members)) {
      if (store.data.members[gid][uid]) { ctx.members.remove(gid, uid); rows++; }
    }
    return { had, rows, consent: 0 };
  }

  const wipeText = ({ had, rows }) => [
    had ? tx('✅ Your account link and encrypted access token were deleted (also revoked on Discord\'s side).') : tx('ℹ️ You had no account link on record.'),
    rows ? tx('✅ Your member record (roles, activity counters) in {rows} servers was deleted. If you stay in a server, a basic record may be created again.', { rows }) : null,
    tx('Your recovery-notice consent was also withdrawn; your identity in the event logs was replaced with a pseudonym.'),
    tx('Note: moderation cases are kept until the retention period ends; if there is an open security investigation, the related records may be kept until it is finished.'),
  ].filter(Boolean).join('\n');

  ctx.router.add(
    new SlashCommandBuilder()
      .setName('account')
      .setDescription('Your account link and stored data')
      .setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('link').setDescription('Link your account for security (optional)'))
      .addSubcommand((s) => s.setName('code').setDescription('Enter the code shown on the page after authorizing')
        .addStringOption((o) => o.setName('code').setDescription('The code shown on the page').setRequired(true).setMaxLength(120)))
      .addSubcommand((s) => s.setName('status').setDescription('What is stored?'))
      .addSubcommand((s) => s.setName('unlink').setDescription('Delete your link and stored data')),
    async (i) => {
      const sub = i.options.getSubcommand();
      if (sub === 'unlink') return respond(i, wipeText(await wipeUser(i.user.id)));
      if (sub === 'status') {
        const rec = store.data.oauth[i.user.id];
        const regs = Object.values(store.data.members).filter((r) => r[i.user.id]).length;
        return respond(i, [
          tx('**Account link:** {v}', { v: rec ? tx('yes ({join})', { join: (rec.scope || '').split(' ').join(', ') }) : tx('none') }),
          tx('**Member record:** in {regs} servers (identity, roles, activity counters — message content is not stored)', { regs }),
          tx('To delete, use `/account unlink`.'),
        ].join('\n'));
      }
      if (!enabledFor(i.guildId)) return respond(i, tx('ℹ️ Account linking is off on this server.'));
      if (sub === 'link') {
        const link = api.personalLink(i.guildId, i.user.id);
        const manual = mode() === 'manual';
        return respond(i, [
          tx('🔐 **Link your account (optional)**'),
          tx('1) Open this link and grant access: {link}', { link }),
          manual ? tx('2) Copy the **code** shown on the page and paste it here with `/account code`.') : tx('2) Once that\'s done you\'ll be verified automatically.'),
          tx('If you link, you agree that if access to the server is lost, the backup-server announcement may be sent to you by DM (optional; withdraw with `/opt-out`).'),
          tx('Your password is never requested; your messages are not read. What is stored: `/privacy`. You can use `/account unlink` any time.'),
        ].join('\n'));
      }
      // kod
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const code = i.options.getString('code', true).trim().replace(/^.*[?&]code=/, '').split('&')[0];
      try {
        const user = await completeLink({ code, gid: i.guildId, expectUid: i.user.id });
        await ctx.raid.markVerified(i.guild, user.id, 'oauth');
        return respond(i, tx('✅ Your account is linked and you\'re verified. Thank you! You can delete your data any time with `/account unlink`.'));
      } catch (e) {
        return respond(i, `❌ ${friendly(e)}`);
      }
    },
  );

  ctx.every(60 * 60e3, async () => {
    const n = await api.refreshAll();
    if (n) log.info(`OAuth: ${n} token yenilendi`);
  }, 'oauth-yenile');
  ctx.every(5 * 60e3, () => {
    const now = Date.now();
    for (const [k, v] of states) if (now - v.at > 10 * 60e3) states.delete(k);
    for (const [k, v] of ipHits) if (now - v.t > 120e3) ipHits.delete(k);
  }, 'oauth-gc');
}

module.exports = { name: 'oauth', init, esc, page };
