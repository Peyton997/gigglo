// Gigglo logo set. Run:  bun run brand/make-logo.mjs brand
// Writes gigglo-logo-winter.png (1024 avatar), gigglo-logo-winter-wordmark.png (banner) and the plain versions.
import { createCanvas } from '@napi-rs/canvas';
import { ensureFonts } from '../voice-card.mjs';
import { writeFileSync } from 'node:fs';

await ensureFonts();
const OUT = process.argv[2] || '.';
const LIME = '#C8F135', GOLD = '#F2C14E', RED = '#E5484D', RED_D = '#B72F3A', SNOW = '#F4F8FF', LINE = '#2C3445';
const rgba = (hex, a) => { const v = parseInt(hex.slice(1), 16); return `rgba(${v >> 16}, ${(v >> 8) & 255}, ${v & 255}, ${a})`; };
const F = (size, w = 'black') => `${size}px "${w === 'black' ? 'Gigglo Sans Black' : w === 'bold' ? 'Gigglo Sans Bold' : 'Gigglo Sans Medium'}"`;
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); // same snow every run

function backdrop(ctx, W, H, winter, gx, gy, gr) {
  const lin = ctx.createLinearGradient(0, 0, 0, H);
  winter ? (lin.addColorStop(0, '#0F1A2E'), lin.addColorStop(1, '#05070C')) : (lin.addColorStop(0, '#16161B'), lin.addColorStop(1, '#060607'));
  ctx.fillStyle = lin; ctx.fillRect(0, 0, W, H);
  const rad = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
  rad.addColorStop(0, rgba(winter ? '#6FB4FF' : LIME, winter ? 0.16 : 0.12)); rad.addColorStop(1, rgba(winter ? '#6FB4FF' : LIME, 0));
  ctx.fillStyle = rad; ctx.fillRect(0, 0, W, H);
}
function snow(ctx, W, H, n, avoid = () => false) {
  for (let k = 0; k < n; k++) {
    const x = rnd() * W, y = rnd() * H, big = rnd() < 0.18, r = big ? 5 + rnd() * 6 : 1.5 + rnd() * 3;
    if (avoid(x, y)) continue;
    ctx.fillStyle = `rgba(244,248,255,${big ? 0.5 + rnd() * 0.3 : 0.25 + rnd() * 0.4})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    if (big) { ctx.fillStyle = 'rgba(244,248,255,0.1)'; ctx.beginPath(); ctx.arc(x, y, r * 2.4, 0, Math.PI * 2); ctx.fill(); }
  }
}
function flake(ctx, x, y, r, a = 0.7) {
  ctx.save(); ctx.translate(x, y); ctx.strokeStyle = `rgba(244,248,255,${a})`; ctx.lineWidth = Math.max(2, r * 0.09); ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -r);
    ctx.moveTo(0, -r * 0.55); ctx.lineTo(r * 0.22, -r * 0.78); ctx.moveTo(0, -r * 0.55); ctx.lineTo(-r * 0.22, -r * 0.78); ctx.stroke();
  }
  ctx.restore();
}
function star(ctx, x, y, R, color, n = 5, inner = 0.45, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) { const r = i % 2 ? R * inner : R, a = rot + (i * Math.PI) / n; ctx[i ? 'lineTo' : 'moveTo'](x + r * Math.cos(a), y + r * Math.sin(a)); }
  ctx.closePath(); ctx.fillStyle = color; ctx.lineJoin = 'round'; ctx.lineWidth = R * 0.12; ctx.strokeStyle = color; ctx.fill(); ctx.stroke();
}
function sparkle(ctx, x, y, R, color) { star(ctx, x, y, R, color, 4, 0.22); }
/** The mark: a geometric G (thick ring with a crossbar), gap at the upper right. */
function drawG(ctx, cx, cy, S, color) {
  const R = 0.245 * S, sw = 0.1 * S;
  ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = sw; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, (312 * Math.PI) / 180, false); ctx.stroke();
  ctx.fillRect(cx + 0.01 * S, cy - sw, R + sw / 2 - 0.01 * S, sw);
  ctx.restore();
}
/** Santa hat resting on the ring of the G at `deg` (degrees, -90 = top). */
function hat(ctx, cx, cy, S, deg = -128) {
  const R = 0.245 * S, outer = R + 0.05 * S, a = (deg * Math.PI) / 180, k = S / 1024;
  const x = cx + Math.cos(a) * (outer - 34 * k), y = cy + Math.sin(a) * (outer - 34 * k);
  ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 2); ctx.scale(k, k); // local x along the ring, -y points away from the G
  // drop shadow on the G
  ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(6, 30, 122, 22, 0, 0, Math.PI * 2); ctx.fill();
  // body
  ctx.beginPath(); ctx.moveTo(-104, -20);
  ctx.bezierCurveTo(-100, -118, -34, -196, 58, -194);
  ctx.bezierCurveTo(118, -193, 168, -156, 182, -102);
  ctx.bezierCurveTo(150, -118, 122, -104, 104, -20); ctx.closePath();
  ctx.fillStyle = RED; ctx.fill();
  // shaded side
  ctx.save(); ctx.clip();
  ctx.fillStyle = RED_D; ctx.beginPath(); ctx.moveTo(40, -210); ctx.bezierCurveTo(30, -120, 70, -60, 110, -10); ctx.lineTo(140, -10); ctx.lineTo(140, -210); ctx.closePath(); ctx.fill();
  ctx.restore();
  // pompom
  ctx.fillStyle = SNOW; ctx.beginPath(); ctx.arc(186, -96, 36, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(160,190,230,.35)'; ctx.beginPath(); ctx.arc(196, -86, 22, 0, Math.PI * 2); ctx.fill();
  // fur band
  ctx.fillStyle = SNOW; ctx.beginPath(); ctx.roundRect(-128, -40, 256, 62, 31); ctx.fill();
  ctx.fillStyle = 'rgba(160,190,230,.4)'; ctx.beginPath(); ctx.roundRect(-128, 4, 256, 18, 9); ctx.fill();
  ctx.restore();
}
function ornamentDot(ctx, x, y, S, winter) {
  if (!winter) { ctx.fillStyle = '#0A0A0C'; ctx.beginPath(); ctx.arc(x, y, 34 * S / 1024, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = LIME; ctx.beginPath(); ctx.arc(x, y, 19 * S / 1024, 0, Math.PI * 2); ctx.fill(); return; }
  const k = S / 1024;
  ctx.fillStyle = '#0B1220'; ctx.beginPath(); ctx.arc(x, y, 56 * k, 0, Math.PI * 2); ctx.fill();
  const g = ctx.createRadialGradient(x, y, 0, x, y, 90 * k); g.addColorStop(0, rgba(GOLD, 0.35)); g.addColorStop(1, rgba(GOLD, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 90 * k, 0, Math.PI * 2); ctx.fill();
  star(ctx, x, y + 2 * k, 40 * k, GOLD);
}
function icon({ winter }) {
  const S = 1024, c = createCanvas(S, S), ctx = c.getContext('2d');
  backdrop(ctx, S, S, winter, S / 2, S / 2, 640);
  const cx = S / 2, cy = S / 2 + 14, orbit = 0.43 * S;
  if (winter) snow(ctx, S, S, 70, (x, y) => Math.hypot(x - cx, y - cy) < 300 || Math.hypot(x - 893, y - 305) < 90);
  ctx.lineWidth = 3; ctx.strokeStyle = LINE; ctx.beginPath(); ctx.arc(cx, cy, orbit, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2; ctx.strokeStyle = rgba(winter ? '#9CC8FF' : LIME, winter ? 0.22 : 0.28); ctx.beginPath(); ctx.arc(cx, cy, orbit - 34, 0, Math.PI * 2); ctx.stroke();
  drawG(ctx, cx, cy, S, LIME);
  if (winter) {
    hat(ctx, cx, cy, S);
    flake(ctx, 128, 828, 46, 0.55); flake(ctx, 905, 770, 34, 0.45); flake(ctx, 880, 175, 26, 0.4);
    sparkle(ctx, 150, 330, 22, GOLD); sparkle(ctx, 842, 905, 18, GOLD); sparkle(ctx, 232, 160, 12, SNOW);
  }
  const a = (-30 * Math.PI) / 180;
  ornamentDot(ctx, cx + Math.cos(a) * orbit, cy + Math.sin(a) * orbit, S, winter);
  return c.toBuffer('image/png');
}
function lockup({ winter }) {
  const W = 1800, H = 640, c = createCanvas(W, H), ctx = c.getContext('2d');
  backdrop(ctx, W, H, winter, 460, 320, 900);
  const S = 560, cx = 120 + S / 2 - 40, cy = H / 2 + 10, orbit = 0.43 * S;
  if (winter) snow(ctx, W, H, 130, (x, y) => Math.hypot(x - cx, y - cy) < 170 || (x > 720 && x < 1630 && y > 190 && y < 510));
  ctx.lineWidth = 3; ctx.strokeStyle = LINE; ctx.beginPath(); ctx.arc(cx, cy, orbit, 0, Math.PI * 2); ctx.stroke();
  drawG(ctx, cx, cy, S, LIME);
  if (winter) { hat(ctx, cx, cy, S); flake(ctx, 1640, 120, 40, 0.5); flake(ctx, 1710, 520, 28, 0.4); sparkle(ctx, 1560, 540, 16, GOLD); sparkle(ctx, 700, 90, 14, GOLD); }
  const a = (-30 * Math.PI) / 180;
  ornamentDot(ctx, cx + Math.cos(a) * orbit, cy + Math.sin(a) * orbit, S * 0.62, winter);
  const x0 = 740; ctx.textBaseline = 'alphabetic'; ctx.letterSpacing = '-4px'; ctx.font = F(230);
  ctx.fillStyle = '#F4F4F0'; ctx.fillText('GIGGL', x0, cy + 52);
  const w = ctx.measureText('GIGGL').width; ctx.fillStyle = LIME; ctx.fillText('O', x0 + w, cy + 52);
  const wO = ctx.measureText('O').width, target = w + wO - 14;
  const tag = winter ? 'HAPPY  NEW  YEAR  2027' : 'GAMES  /  MUSIC  /  VOICE  /  PROTECTION';
  ctx.font = F(28, 'bold'); ctx.letterSpacing = '0px';
  const base = ctx.measureText(tag).width, sp = (target - base) / (tag.length - 1);
  ctx.letterSpacing = `${sp}px`; ctx.fillStyle = winter ? GOLD : '#8B8B93';
  ctx.fillRect(x0 + 6, cy + 102, target, 2);
  ctx.fillText(tag, x0 + 6, cy + 158);
  return c.toBuffer('image/png');
}
writeFileSync(`${OUT}/gigglo-logo-winter.png`, icon({ winter: true }));
writeFileSync(`${OUT}/gigglo-logo-winter-wordmark.png`, lockup({ winter: true }));
writeFileSync(`${OUT}/gigglo-logo.png`, icon({ winter: false }));
writeFileSync(`${OUT}/gigglo-logo-wordmark.png`, lockup({ winter: false }));
console.log('ok');
