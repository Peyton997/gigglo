// The bot's status line: the normal rotating statuses (30 s each) and one "our website is live" status that stays longer.
//
//   cycle = [normal 1][normal 2]...[normal N][ website status for SITE_STATUS_SECONDS ]
//
// The position comes from the clock, so a restart does not reset it.
// Settings (all optional): SITE_STATUS=0 switches it off, SITE_STATUS_SECONDS (default 300, 30..3600),
// SITE_STATUS_TEXT replaces the whole line. The address is the bot's public web address; WEBSITE=0 hides the status too.
export const STEP_MS = 30000;
export const CUSTOM = 4; // discord ActivityType.Custom: shows only the text, without "Playing"
const FALLBACK = 'gigglo.onrender.com';

function host(env) {
  for (const u of [env.DASHBOARD_URL, env.PUBLIC_URL, env.RENDER_EXTERNAL_URL]) {
    try { const x = new URL(String(u)); if (x.protocol === 'https:') return x.host; } catch { /* not set */ }
  }
  return FALLBACK;
}

export function statusConfig(env = process.env) {
  const secs = Number(env.SITE_STATUS_SECONDS);
  const own = String(env.SITE_STATUS_TEXT ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return {
    enabled: String(env.SITE_STATUS ?? '1').trim() !== '0' && String(env.WEBSITE ?? '1').trim() !== '0',
    seconds: Number.isFinite(secs) && secs > 0 ? Math.min(3600, Math.max(30, Math.round(secs))) : 300,
    text: (own || `🎉 Our website is live! ${host(env)}`).slice(0, 128),
  };
}

/** The status for this moment: one of `normals` ({name,type}) or the website status. */
export function pickStatus(normals, now = Date.now(), cfg = statusConfig()) {
  const list = Array.isArray(normals) ? normals.filter(Boolean) : [];
  if (!cfg.enabled) return list[Math.floor(now / STEP_MS) % Math.max(1, list.length)] || { name: 'Gigglo', type: 0 };
  const cycle = list.length * STEP_MS + cfg.seconds * 1000;
  const pos = ((now % cycle) + cycle) % cycle;
  if (pos < list.length * STEP_MS) return list[Math.floor(pos / STEP_MS)];
  return { name: 'Website', type: CUSTOM, state: cfg.text, site: true };
}

export const status = (normals, now) => pickStatus(normals, now, statusConfig());
