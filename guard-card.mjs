// Image banner for the Guard Setup panel (/help → Guard Setup): a security-score ring and the setup checklist.
// Same flat Noir look as the Voice Arena cards: solid fills, hairlines and type; the only gradient is the very soft page backdrop.
// No emoji inside the image. All words arrive already translated (d.labels), so this file knows nothing about languages.
import { createCanvas } from '@napi-rs/canvas';
import { ensureFonts, kit } from './voice-card.mjs';

const { rr, box, hline, text, ring, arc, rgba, NOIR, noirBackdrop, themeOf } = kit;

export const GUARD_CARD = { W: 1200, H: 500 };
const GRADE_COLOR = { strong: '#C8F135', good: '#C8F135', medium: '#F2C14E', weak: '#FF6B4A' };

const clean = (s, n) => { const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/**
 * @param {object} d
 * @param {number} d.score            0-100 (the same number /security shows)
 * @param {'strong'|'good'|'medium'|'weak'} d.grade
 * @param {string} d.headline         e.g. "Strong protection"
 * @param {string} d.sub              e.g. "5 of 6 setup steps done"
 * @param {string} d.kicker           small label above the headline, e.g. "GUARD SETUP"
 * @param {string} d.scoreLabel       e.g. "SECURITY SCORE"
 * @param {string} d.level            current protection level, e.g. "Balanced"
 * @param {string} d.levelLabel       small label before it, e.g. "Protection level"
 * @param {string} d.guildName
 * @param {{label:string, done:boolean}[]} d.steps   up to 6
 * @returns {Promise<Buffer>} PNG
 */
export async function drawGuardCard(d) {
  await ensureFonts();
  const { W, H } = GUARD_CARD;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  const score = Math.max(0, Math.min(100, Math.round(Number(d.score) || 0)));
  const col = GRADE_COLOR[d.grade] || GRADE_COLOR.good;
  const th = { ...themeOf('lime'), a: col };

  // page: rounded, soft backdrop, hairline frame
  g.save();
  rr(g, 0, 0, W, H, 36); g.clip();
  noirBackdrop(g, W, H, th, { x: 250, y: 250, r: 640, alpha: 0.11 });
  g.restore();
  box(g, 1, 1, W - 2, H - 2, { r: 36, stroke: NOIR.line, line: 2 });

  // score ring
  const cx = 250; const cy = 262; const R = 158; const RW = 30;
  ring(g, cx, cy, R, NOIR.line, RW);
  arc(g, cx, cy, R, score / 100, col, RW);
  text(g, clean(d.scoreLabel, 24), cx, cy - 68, { size: 17, weight: 'bold', color: NOIR.mute, align: 'center', track: 4, maxW: 215 });
  text(g, String(score), cx, cy + 46, { size: 132, weight: 'black', color: NOIR.ink, align: 'center', track: -4 });
  text(g, '/ 100', cx, cy + 96, { size: 26, weight: 'medium', color: NOIR.mute, align: 'center', track: 2 });

  // headline block
  const X = 520;
  text(g, clean(d.kicker, 28), X, 96, { size: 22, weight: 'bold', color: col, track: 6, maxW: 330 });
  const guild = clean(d.guildName, 22);
  if (guild) text(g, guild.toLocaleUpperCase(), W - 64, 96, { size: 18, weight: 'bold', color: NOIR.dim, align: 'right', track: 3, maxW: 250 });
  text(g, clean(d.headline, 40), X, 170, { size: 60, weight: 'bold', color: NOIR.ink, maxW: W - X - 64, track: -1 });
  text(g, clean(d.sub, 60), X, 216, { size: 26, weight: 'medium', color: NOIR.mute, maxW: W - X - 64 });
  hline(g, X, W - 64, 256, NOIR.line, 2);

  // checklist: 2 columns x 3 rows
  const steps = (d.steps || []).slice(0, 6);
  const colX = [X, X + 330];
  steps.forEach((s, i) => {
    const x = colX[Math.floor(i / 3)]; const y = 312 + (i % 3) * 56;
    if (s.done) {
      g.save(); g.fillStyle = col; g.beginPath(); g.arc(x + 14, y - 9, 14, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#0A0A0B'; g.lineWidth = 3.6; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(x + 7.5, y - 9); g.lineTo(x + 12, y - 4.5); g.lineTo(x + 21, y - 14.5); g.stroke(); g.restore();
    } else {
      ring(g, x + 14, y - 9, 12.5, NOIR.dim, 3);
    }
    text(g, clean(s.label, 28), x + 44, y, { size: 27, weight: 'medium', color: s.done ? NOIR.ink : NOIR.mute, maxW: 270 });
  });

  // bottom line: current level on the left, wordmark on the right
  const lv = clean(d.level, 22);
  if (lv) {
    const lw = text(g, clean(d.levelLabel || '', 24).toLocaleUpperCase(), X, 474, { size: 17, weight: 'bold', color: NOIR.dim, track: 4 });
    text(g, lv.toLocaleUpperCase(), X + (lw ? lw + 16 : 0), 474, { size: 20, weight: 'bold', color: col, track: 4, maxW: 300 });
  }
  text(g, 'GIGGLO  GUARD', W - 64, 474, { size: 17, weight: 'bold', color: NOIR.dim, align: 'right', track: 6 });
  return canvas.toBuffer('image/png');
}
