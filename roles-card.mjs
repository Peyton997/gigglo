// The automatic banner on a role panel: the panel title on the Noir backdrop, with the roles as colour chips.
// No emoji is drawn (the card fonts have none); role names are cleaned of characters the fonts cannot show.
import { createCanvas } from '@napi-rs/canvas';
import { ensureFonts, kit } from './voice-card.mjs';

const { rr, text, measure, hline, rgba, NOIR, noirBackdrop } = kit;
export const ROLE_BANNER = { W: 1200, H: 420 };
const MAX_CHIPS = 5;

/** Latin letters (with Turkish and Azerbaijani ones), digits, punctuation and currency signs only. */
export const cleanText = (s, n) => {
  const t = String(s ?? '').replace(/[^\u0020-\u024F\u0259\u018F\u1E00-\u1EFF\u2010-\u2027\u20A0-\u20BF]/g, '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
const roleHex = (color) => (color ? `#${Number(color).toString(16).padStart(6, '0')}` : '#B9B9C2');

/** Greedy word wrap; words longer than a line stay on their own line (text() shrinks them). */
function wrap(g, str, maxW, size) {
  const out = [''];
  for (const w of str.split(' ')) {
    const next = out.at(-1) ? `${out.at(-1)} ${w}` : w;
    if (!out.at(-1) || measure(g, next, size, 'black', -1) <= maxW) out[out.length - 1] = next;
    else out.push(w);
  }
  return out;
}
/** The biggest size at which the title fits in two lines (three at the smallest size, then cut off). */
export function fitTitle(g, str, maxW) {
  for (let size = 82; size >= 50; size -= 4) {
    const rows = wrap(g, str, maxW, size);
    if (rows.length <= (size > 66 ? 1 : 2)) return { size, rows };
  }
  const rows = wrap(g, str, maxW, 46);
  if (rows.length > 2) rows.splice(1, rows.length - 1, `${rows.slice(1).join(' ')}…`);
  return { size: 46, rows };
}

export async function drawRoleBanner({ title, server, roles = [], accent, lang = 'en' }) {
  await ensureFonts();
  const { W, H } = ROLE_BANNER;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  const a = accent || '#C8F135';
  const tr = lang === 'tr';
  const up = (s) => s.toLocaleUpperCase(tr ? 'tr' : 'en');
  noirBackdrop(g, W, H, { a }, { x: W * 0.86, y: H * 0.45, r: 620, alpha: 0.16 });

  // accent edge
  g.fillStyle = a; rr(g, 0, 64, 10, H - 128, 5); g.fill();

  const P = 72;
  const chips = roles.slice(0, MAX_CHIPS).map((r) => ({ name: cleanText(r.name, 22) || (tr ? 'Rol' : 'Role'), color: roleHex(r.color) }));
  const chipW = chips.length ? Math.min(360, Math.max(...chips.map((c) => measure(g, c.name, 24, 'bold') + 92), 220)) : 0;
  const leftW = W - P * 2 - (chipW ? chipW + 56 : 0);

  // the server name is a proper noun: upper-case it without Turkish dotting ("PIXEL", not "PİXEL")
  const kicker = cleanText(server, 34).toLocaleUpperCase('en');
  text(g, up(tr ? 'Rol seçimi' : 'Pick your roles') + (kicker ? `  ·  ${kicker}` : ''), P, 106, { size: 21, weight: 'bold', color: a, track: 4, maxW: leftW });

  const head = cleanText(title, 70) || (tr ? 'Rollerini seç' : 'Pick your roles');
  const { size, rows } = fitTitle(g, head, leftW);
  const top = rows.length > 1 ? 196 : 236;
  rows.forEach((l, i) => text(g, l, P - 3, top + i * (size + 10), { size, weight: 'black', color: NOIR.ink, track: -1, maxW: leftW }));

  hline(g, P, P + Math.min(leftW, 420), H - 112, NOIR.line, 2);
  const count = tr ? `${roles.length} rol  ·  birine dokun` : `${roles.length} ${roles.length === 1 ? 'role' : 'roles'}  ·  tap to pick`;
  text(g, count, P, H - 68, { size: 24, weight: 'medium', color: NOIR.mute, maxW: leftW });

  // role chips, stacked on the right
  const n = chips.length + (roles.length > MAX_CHIPS ? 1 : 0);
  const h = 48, gap = 12;
  let y = (H - (n * h + (n - 1) * gap)) / 2;
  const x = W - P - chipW;
  for (const c of chips) {
    g.fillStyle = 'rgba(255,255,255,0.045)'; rr(g, x, y, chipW, h, 24); g.fill();
    g.strokeStyle = rgba(c.color, 0.55); g.lineWidth = 2; rr(g, x, y, chipW, h, 24); g.stroke();
    g.fillStyle = c.color; g.beginPath(); g.arc(x + 28, y + h / 2, 9, 0, Math.PI * 2); g.fill();
    text(g, c.name, x + 52, y + h / 2 + 8, { size: 23, weight: 'bold', color: NOIR.ink, maxW: chipW - 72 });
    y += h + gap;
  }
  if (roles.length > MAX_CHIPS) text(g, tr ? `+${roles.length - MAX_CHIPS} rol daha` : `+${roles.length - MAX_CHIPS} more`, x + 28, y + 32, { size: 22, weight: 'bold', color: NOIR.mute });
  return canvas.toBuffer('image/png');
}
