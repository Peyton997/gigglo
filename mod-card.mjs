// Result banner for the moderation commands: a coloured action icon, the action in big letters, who it hit, the reason
// and the case number. Flat Noir look like the other cards; every word arrives translated, no emoji inside the image.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ensureFonts, kit } from './voice-card.mjs';

const { rr, box, text, ring, rgba, NOIR, noirBackdrop, themeOf, hline } = kit;

export const MOD_CARD = { W: 1200, H: 300 };
const clean = (s, n) => { const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Flat pictograms (about 64 px) centred at (cx, cy). */
const GLYPH = {
  warn(g, cx, cy, c) { g.save(); g.fillStyle = c; g.beginPath(); g.moveTo(cx, cy - 30); g.lineTo(cx + 32, cy + 24); g.lineTo(cx - 32, cy + 24); g.closePath(); g.fill(); g.fillStyle = NOIR.top; rr(g, cx - 3.5, cy - 11, 7, 20, 3); g.fill(); g.beginPath(); g.arc(cx, cy + 15, 4, 0, Math.PI * 2); g.fill(); g.restore(); },
  mute(g, cx, cy, c) { g.save(); g.strokeStyle = c; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy, 28, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(cx, cy - 15); g.lineTo(cx, cy); g.lineTo(cx + 12, cy + 8); g.stroke(); g.restore(); },
  kick(g, cx, cy, c) { g.save(); g.strokeStyle = c; g.lineWidth = 6; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeRect(cx - 28, cy - 26, 30, 52); g.beginPath(); g.moveTo(cx - 6, cy); g.lineTo(cx + 30, cy); g.moveTo(cx + 16, cy - 14); g.lineTo(cx + 30, cy); g.lineTo(cx + 16, cy + 14); g.stroke(); g.restore(); },
  ban(g, cx, cy, c) { g.save(); g.strokeStyle = c; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy, 28, 0, Math.PI * 2); g.moveTo(cx - 20, cy - 20); g.lineTo(cx + 20, cy + 20); g.stroke(); g.restore(); },
  ok(g, cx, cy, c) { g.save(); g.strokeStyle = c; g.lineWidth = 7; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(cx - 22, cy + 2); g.lineTo(cx - 6, cy + 18); g.lineTo(cx + 24, cy - 16); g.stroke(); g.restore(); },
};
const GLYPH_OF = { warn: 'warn', mute: 'mute', kick: 'kick', ban: 'ban', unban: 'ok', unmute: 'ok', unwarn: 'ok' };

/**
 * @param {object} d
 * @param {'warn'|'mute'|'kick'|'ban'|'unban'|'unmute'|'unwarn'} d.action
 * @param {string} d.color        accent colour (hex)
 * @param {string} d.label        e.g. "BANNED"
 * @param {string} d.userName     who it hit
 * @param {Buffer|null} [d.avatar] PNG/JPEG bytes of the avatar (a letter is drawn without it)
 * @param {string} [d.caseLabel]  e.g. "CASE #12"
 * @param {string} [d.chip]       e.g. "1h 30min"
 * @param {string} [d.reasonLabel] e.g. "REASON"
 * @param {string} [d.reason]
 * @param {string} [d.byLabel]    e.g. "BY"
 * @param {string} [d.byName]
 * @returns {Promise<Buffer>} PNG
 */
export async function drawModCard(d) {
  await ensureFonts();
  const { W, H } = MOD_CARD;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  const col = /^#[0-9a-f]{6}$/i.test(d.color || '') ? d.color : '#C8F135';
  const th = { ...themeOf('lime'), a: col };

  g.save(); rr(g, 0, 0, W, H, 36); g.clip();
  noirBackdrop(g, W, H, th, { x: 150, y: 150, r: 520, alpha: 0.12 });
  g.restore();
  box(g, 1, 1, W - 2, H - 2, { r: 36, stroke: NOIR.line, line: 2 });

  // action icon in a ring
  const ix = 128, iy = 118;
  g.save(); g.beginPath(); g.arc(ix, iy, 64, 0, Math.PI * 2); g.fillStyle = rgba(col, 0.1); g.fill(); g.restore();
  ring(g, ix, iy, 64, col, 4);
  g.save(); g.translate(ix, iy); g.scale(0.82, 0.82);
  (GLYPH[GLYPH_OF[d.action]] || GLYPH.ok)(g, 0, 0, col);
  g.restore();

  // action + target
  const X = 250;
  text(g, clean(d.label, 20).toLocaleUpperCase(), X, 98, { size: 22, weight: 'bold', color: col, track: 7, maxW: 420 });
  const chip = clean(d.chip, 18);
  const cl = clean(d.caseLabel, 16).toLocaleUpperCase();
  if (cl) text(g, cl, W - 64, 98, { size: 20, weight: 'bold', color: NOIR.dim, align: 'right', track: 4, maxW: 300 });

  // avatar
  const ax = X, ay = 124, as = 64;
  let img = null;
  try { if (d.avatar) img = await loadImage(d.avatar); } catch { /* letter instead */ }
  g.save(); g.beginPath(); g.arc(ax + as / 2, ay + as / 2, as / 2, 0, Math.PI * 2); g.clip();
  if (img) g.drawImage(img, ax, ay, as, as);
  else { g.fillStyle = rgba(col, 0.18); g.fillRect(ax, ay, as, as); }
  g.restore();
  if (!img) text(g, clean(d.userName, 2).slice(0, 1).toLocaleUpperCase() || '?', ax + as / 2, ay + 46, { size: 34, weight: 'bold', color: col, align: 'center' });
  text(g, clean(d.userName, 28), ax + as + 22, ay + 46, { size: 46, weight: 'bold', color: NOIR.ink, maxW: W - X - as - 22 - (chip ? 270 : 64), track: -1 });
  if (chip) {
    const cw = 210, ch = 46, cx = W - 64 - cw, cy = ay + 10;
    box(g, cx, cy, cw, ch, { r: 23, fill: rgba(col, 0.14), stroke: col, line: 2 });
    text(g, chip, cx + cw / 2, cy + 31, { size: 21, weight: 'bold', color: col, align: 'center', maxW: cw - 28 });
  }

  hline(g, 64, W - 64, 218, NOIR.line, 2);
  const rl = clean(d.reasonLabel, 14).toLocaleUpperCase();
  const reason = clean(d.reason, 90);
  text(g, rl, 66, 260, { size: 16, weight: 'bold', color: NOIR.dim, track: 5 });
  text(g, reason, 66 + (rl ? rl.length * 16 + 22 : 0), 260, { size: 24, weight: 'medium', color: NOIR.mute, maxW: W - 132 - 280 - (rl ? rl.length * 16 + 22 : 0) });
  const by = clean(d.byName, 24);
  if (by) {
    text(g, `${clean(d.byLabel, 10).toLocaleUpperCase()}  ${by}`, W - 64, 260, { size: 20, weight: 'bold', color: NOIR.mute, align: 'right', maxW: 300 });
  }
  return canvas.toBuffer('image/png');
}
