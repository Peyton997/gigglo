// Partner status: Gigglo's normal rotating statuses stay as they are (30 s each) and one partner ad
// ("Playing Kafkaz Shop") is added to the cycle, and it stays much longer than the others.
//
//   cycle = [normal 1][normal 2]...[normal N][ partner status for PARTNER_STATUS_SECONDS ]
//
// The position in the cycle comes from the clock, so a restart does not reset it and the ad never gets "stuck".
// Settings (all optional): PARTNER_STATUS=0 switches it off, PARTNER_STATUS_SECONDS (default 300, 30..3600),
// PARTNER_STATUS_NAME (default "Kafkaz Shop"), PARTNER_STATUS_STATE (second line, default "Rəsmi mağaza").
export const STEP_MS = 30000;
export const PLAYING = 0; // discord ActivityType.Playing

export function partnerConfig(env = process.env) {
  const secs = Number(env.PARTNER_STATUS_SECONDS);
  const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  return {
    enabled: String(env.PARTNER_STATUS ?? '1').trim() !== '0',
    seconds: Number.isFinite(secs) && secs > 0 ? Math.min(3600, Math.max(30, Math.round(secs))) : 300,
    name: clean(env.PARTNER_STATUS_NAME, 128) || 'Kafkaz Shop',
    state: env.PARTNER_STATUS_STATE === undefined ? 'Rəsmi mağaza' : clean(env.PARTNER_STATUS_STATE, 128),
  };
}

/** The status for this moment: one of `normals` ({name,type}) or the partner status ({name,type,state,partner:true}). */
export function pickStatus(normals, now = Date.now(), cfg = partnerConfig()) {
  const list = Array.isArray(normals) ? normals.filter(Boolean) : [];
  if (!cfg.enabled || !cfg.name) return list[Math.floor(now / STEP_MS) % Math.max(1, list.length)] || { name: 'Gigglo', type: PLAYING };
  const cycle = list.length * STEP_MS + cfg.seconds * 1000;
  const pos = ((now % cycle) + cycle) % cycle;
  if (pos < list.length * STEP_MS) return list[Math.floor(pos / STEP_MS)];
  const out = { name: cfg.name, type: PLAYING, partner: true };
  if (cfg.state) out.state = cfg.state;
  return out;
}

export const status = (normals, now) => pickStatus(normals, now, partnerConfig());
