// Image cards for Voice Arena (profile card and the monthly "Voice Wrapped" poster), drawn with @napi-rs/canvas.
// Everything is FLAT: solid fills, hairlines and type only. No gradients, no glow, no emoji inside the images.
// A "design" is the layout/look (noir, poster, paper, blocks); a "theme" is the colour palette it is painted with.
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';

/* ------------------------------ palettes (themes) ------------------------------ */
// a = main accent, b / c / d = supporting colours (used by the colourful designs). The first one is the free theme.
export const THEMES = {
  lime: { name: 'Lime', a: '#C8F135', b: '#7B61FF', c: '#FF6B4A', d: '#35D9D0' },
  coral: { name: 'Coral', a: '#FF5A47', b: '#FFC933', c: '#35D9D0', d: '#8F7BFF' },
  ice: { name: 'Ice', a: '#4CC9F0', b: '#FF4D8D', c: '#FFD23F', d: '#B6F26B' },
  gold: { name: 'Gold', a: '#F2C14E', b: '#FF7A59', c: '#7FD6C2', d: '#C3B1FF' },
};
export const THEME_ORDER = ['lime', 'coral', 'ice', 'gold'];

/* ------------------------------ fonts ------------------------------ */
const WEIGHTS = {
  regular: ['Gigglo Sans', 'Poppins-Regular'],
  medium: ['Gigglo Sans Medium', 'Poppins-Medium'],
  bold: ['Gigglo Sans Bold', 'Poppins-Bold'],
  black: ['Gigglo Sans Black', 'Poppins-Black'],
};
const FALLBACK = { black: 'bold', medium: 'regular' };
let fontsReady = null;
const hasFont = (n) => { try { return GlobalFonts.families.some((f) => f.family === n); } catch { return false; } };
export function ensureFonts() {
  if (fontsReady) return fontsReady;
  fontsReady = (async () => {
    await Promise.all(Object.values(WEIGHTS).map(async ([name, file]) => {
      if (hasFont(name)) return;
      try {
        const res = await fetch(`https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/${file}.ttf`, { signal: AbortSignal.timeout(4000) });
        if (res.ok) GlobalFonts.register(Buffer.from(await res.arrayBuffer()), name);
      } catch { /* fall back to a heavier/lighter weight or the system sans-serif */ }
    }));
  })();
  return fontsReady;
}
const font = (size, weight = 'bold') => {
  let w = weight;
  while (w && !hasFont(WEIGHTS[w][0])) w = FALLBACK[w];
  if (!w) return `${weight === 'regular' || weight === 'medium' ? '' : 'bold '}${size}px sans-serif`;
  return `${size}px "${WEIGHTS[w][0]}"`;
};

/* ------------------------------ drawing helpers ------------------------------ */
function rr(ctx, x, y, w, h, r) {
  const k = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + k, y); ctx.arcTo(x + w, y, x + w, y + h, k); ctx.arcTo(x + w, y + h, x, y + h, k); ctx.arcTo(x, y + h, x, y, k); ctx.arcTo(x, y, x + w, y, k); ctx.closePath();
}
function box(ctx, x, y, w, h, { r = 0, fill = null, stroke = null, line = 2 } = {}) {
  rr(ctx, x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}
const hline = (ctx, x1, x2, y, color, w = 2) => { ctx.fillStyle = color; ctx.fillRect(x1, y - w / 2, x2 - x1, w); };
const vline = (ctx, x, y1, y2, color, w = 2) => { ctx.fillStyle = color; ctx.fillRect(x - w / 2, y1, w, y2 - y1); };
function fitText(ctx, str, maxW, size, weight) {
  let s = size; ctx.font = font(s, weight);
  while (ctx.measureText(String(str)).width > maxW && s > 12) { s -= 2; ctx.font = font(s, weight); }
  let t = String(str);
  while (ctx.measureText(t).width > maxW && t.length > 1) t = t.slice(0, -1);
  return t === String(str) ? t : `${t.slice(0, -1)}…`;
}
/** Draws text. track = letter spacing in px, maxW shrinks the text to fit. Returns the drawn width. */
function text(ctx, str, x, y, { size = 24, weight = 'bold', color = '#fff', align = 'left', maxW = null, track = 0, alpha = 1 } = {}) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.textAlign = align; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = color;
  try { ctx.letterSpacing = `${track}px`; } catch { /* older canvas: no tracking */ }
  const out = maxW ? fitText(ctx, str, maxW, size, weight) : (ctx.font = font(size, weight), String(str));
  ctx.fillText(out, x, y);
  const w = ctx.measureText(out).width;
  ctx.restore();
  return w;
}
function measure(ctx, str, size, weight, track = 0) {
  ctx.save(); ctx.font = font(size, weight); try { ctx.letterSpacing = `${track}px`; } catch { /* ignore */ }
  const w = ctx.measureText(String(str)).width; ctx.restore(); return w;
}
function avatar(ctx, img, name, cx, cy, r, { fill = '#444', ink = '#000', square = false, radius = 0 } = {}) {
  ctx.save();
  if (square) rr(ctx, cx - r, cy - r, r * 2, r * 2, radius); else { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath(); }
  ctx.clip();
  if (img) ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  else { ctx.fillStyle = fill; ctx.fillRect(cx - r, cy - r, r * 2, r * 2); text(ctx, (String(name || '?')[0] || '?').toUpperCase(), cx, cy + r * 0.36, { size: r * 1.1, weight: 'black', color: ink, align: 'center' }); }
  ctx.restore();
}
const ring = (ctx, cx, cy, r, color, width) => { ctx.save(); ctx.lineWidth = width; ctx.strokeStyle = color; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); };
const arc = (ctx, cx, cy, r, frac, color, width) => { ctx.save(); ctx.lineWidth = width; ctx.lineCap = 'butt'; ctx.strokeStyle = color; ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, Math.max(0.005, frac))); ctx.stroke(); ctx.restore(); };

export const fmtXp = (n) => (n >= 10000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n));
export const fmtHM = (sec) => { const m = Math.floor(sec / 60); return { h: Math.floor(m / 60), m: m % 60 }; };
const hm = (sec) => { const v = fmtHM(sec); return `${v.h}h ${v.m}m`; };
let locale = 'en';
const up = (s) => String(s).toLocaleUpperCase(locale);
const setLocale = (l) => { locale = l === 'tr' ? 'tr' : 'en'; };

/** Load an avatar image; never throws or hangs. */
export async function safeImage(url, load = loadImage) {
  if (!url) return null;
  try { return await Promise.race([load(url), new Promise((r) => { const t = setTimeout(() => r(null), 2500); t.unref?.(); })]); } catch { return null; }
}

/** Bars for a month: one per day, drawn from baseY upwards. The busiest day can get its own colour. */
function dayBars(ctx, data, { x, w, baseY, maxH, gap = 6, minH = 6, color, empty, best = null, radius = 0 }) {
  const n = data.daysInMonth || 30;
  const barW = (w - gap * (n - 1)) / n;
  const bySec = new Map(data.days.map((d) => [d.d, d.sec]));
  const max = Math.max(1, ...data.days.map((d) => d.sec));
  let bestDay = -1; let bestSec = 0;
  for (const [d, s] of bySec) if (s > bestSec) { bestSec = s; bestDay = d; }
  for (let d = 1; d <= n; d++) {
    const sec = bySec.get(d) || 0;
    const bh = sec ? Math.max(minH + 6, (sec / max) * maxH) : minH;
    const bx = x + (d - 1) * (barW + gap);
    box(ctx, bx, baseY - bh, barW, bh, { r: radius, fill: !sec ? empty : (d === bestDay && best ? best : color) });
  }
}

/** The big hours number with the unit stack next to it: "h" on top, minutes on the baseline. Shrinks to fit availW. */
function hero(ctx, data, { x, base, maxHs, us, availW, track = -6, ink, hUnit, mInk, mAlpha = 1, upper = false, gap = 20, under = null }) {
  const { h, m } = fmtHM(data.totalSec);
  const hTxt = upper ? 'H' : 'h'; const mTxt = `${m}${upper ? 'M' : 'm'}`;
  const reserve = gap + Math.max(measure(ctx, hTxt, us, 'black'), measure(ctx, mTxt, us, 'black'));
  let hs = maxHs;
  while (hs > 120 && measure(ctx, String(h), hs, 'black', track) + reserve > availW) hs -= 10;
  const hw = measure(ctx, String(h), hs, 'black', track);
  under?.({ hs, hw });
  text(ctx, String(h), x, base, { size: hs, weight: 'black', color: ink, track });
  const ux = x + hw + gap;
  text(ctx, hTxt, ux, base - hs * 0.73 + us * 0.73, { size: us, weight: 'black', color: hUnit });
  text(ctx, mTxt, ux, base, { size: us, weight: 'black', color: mInk, alpha: mAlpha });
  return { hs, hw };
}

/* ====================================================================== */
/*                               DESIGN: NOIR                              */
/*          near-black page, one accent, hairlines, huge white numbers      */
/* ====================================================================== */
const NOIR = { bg: '#0A0A0B', line: '#2A2A2F', ink: '#F4F4F0', mute: '#8B8B93', dim: '#4A4A52' };

function noirWrapped(ctx, data, th, W, H, assets) {
  const P = 84; const L = data.labels; const n = NOIR;
  ctx.fillStyle = n.bg; ctx.fillRect(0, 0, W, H);

  // masthead
  text(ctx, up(L.title), P, 108, { size: 22, weight: 'bold', color: th.a, track: 5 });
  text(ctx, data.monthLabel, W - P, 108, { size: 22, weight: 'medium', color: n.mute, align: 'right', track: 5 });
  hline(ctx, P, W - P, 140, n.line, 2);

  // identity
  avatar(ctx, assets.avatar, data.name, P + 56, 238, 56, { fill: th.a, ink: n.bg });
  ring(ctx, P + 56, 238, 63, th.a, 3);
  text(ctx, data.name, P + 150, 236, { size: 58, weight: 'black', color: n.ink, maxW: W - P * 2 - 150 });
  text(ctx, `${up(L.level)} ${data.level}`, P + 152, 282, { size: 22, weight: 'bold', color: th.a, track: 4 });

  // hero
  hero(ctx, data, { x: P - 8, base: 600, maxHs: 330, us: 100, availW: W - P * 2, track: -6, ink: n.ink, hUnit: th.a, mInk: n.mute, upper: true, gap: 22 });
  text(ctx, up(L.hero), P, 664, { size: 22, weight: 'medium', color: n.mute, track: 4 });

  // chart
  const cy = 724;
  hline(ctx, P, W - P, cy, n.line, 2);
  text(ctx, up(L.daily), P, cy + 52, { size: 20, weight: 'bold', color: n.mute, track: 4 });
  text(ctx, `${data.activeDays} ${up(L.days)}`, W - P, cy + 52, { size: 20, weight: 'bold', color: th.a, align: 'right', track: 4 });
  const baseY = cy + 214;
  dayBars(ctx, data, { x: P, w: W - P * 2, baseY, maxH: 120, gap: 7, minH: 4, color: '#D9D9D4', empty: n.line, best: th.a });
  hline(ctx, P, W - P, baseY + 14, n.line, 2);
  text(ctx, '1', P, baseY + 44, { size: 17, weight: 'medium', color: n.dim });
  text(ctx, String(data.daysInMonth || 30), W - P, baseY + 44, { size: 17, weight: 'medium', color: n.dim, align: 'right' });

  // three numbers
  const ty = 1000; const cw = (W - P * 2) / 3;
  hline(ctx, P, W - P, ty, n.line, 2);
  [[`${data.bestStreak}`, L.streak], [`#${data.rank}`, L.rank], [fmtXp(data.xp || 0), L.xp]].forEach(([v, label], k) => {
    const x = P + k * cw + (k ? 36 : 0);
    if (k) vline(ctx, P + k * cw, ty + 24, ty + 128, n.line, 2);
    text(ctx, v, x, ty + 88, { size: 62, weight: 'black', color: n.ink, maxW: cw - 60 });
    text(ctx, up(label), x, ty + 124, { size: 16, weight: 'bold', color: n.mute, track: 3, maxW: cw - 60 });
  });

  // friends + channel
  const fy = 1140; hline(ctx, P, W - P, fy, n.line, 2);
  text(ctx, up(L.friends), P, fy + 40, { size: 16, weight: 'bold', color: n.mute, track: 3 });
  assets.friends.slice(0, 3).forEach((f, k) => {
    const cx = P + 28 + k * 164;
    avatar(ctx, f.img, f.name, cx, fy + 92, 28, { fill: th.a, ink: n.bg });
    text(ctx, f.name, cx + 38, fy + 99, { size: 18, weight: 'bold', color: n.ink, maxW: 90 });
  });
  if (!data.friends.length) text(ctx, L.nofriends, P, fy + 100, { size: 20, weight: 'medium', color: n.dim });
  const cx0 = 600;
  vline(ctx, cx0 - 24, fy + 20, fy + 128, n.line, 2);
  text(ctx, up(L.channel), cx0, fy + 40, { size: 16, weight: 'bold', color: n.mute, track: 3 });
  if (data.channel) {
    text(ctx, `# ${data.channel.name}`, cx0, fy + 92, { size: 30, weight: 'black', color: n.ink, maxW: W - P - cx0 });
    text(ctx, hm(data.channel.sec), cx0, fy + 128, { size: 22, weight: 'bold', color: th.a });
  } else text(ctx, '—', cx0, fy + 92, { size: 30, weight: 'bold', color: n.dim });
  text(ctx, 'GIGGLO  /  VOICE ARENA', W / 2, H - 40, { size: 13, weight: 'medium', color: n.dim, align: 'center', track: 4 });
}

function noirProfile(ctx, data, th, W, H, assets) {
  const n = NOIR; const L = data.labels;
  ctx.fillStyle = n.bg; ctx.fillRect(0, 0, W, H);
  const cx = 150, cy = 150, r = 92;
  avatar(ctx, assets.avatar, data.name, cx, cy, r - 16, { fill: th.a, ink: n.bg });
  ring(ctx, cx, cy, r, n.line, 6);
  arc(ctx, cx, cy, r, data.xpInto / Math.max(1, data.xpNeed), th.a, 6);
  box(ctx, cx - 50, cy + r - 14, 100, 38, { fill: th.a });
  text(ctx, `${up(L.lv)} ${data.level}`, cx, cy + r + 13, { size: 20, weight: 'black', color: n.bg, align: 'center', track: 2 });

  text(ctx, up(L.title), 290, 78, { size: 18, weight: 'bold', color: th.a, track: 5 });
  text(ctx, data.name, 290, 140, { size: 56, weight: 'black', color: n.ink, maxW: 660 });
  text(ctx, `${data.xpInto.toLocaleString('en-US')} / ${data.xpNeed.toLocaleString('en-US')} XP`, 290, 184, { size: 22, weight: 'medium', color: n.mute });
  box(ctx, 290, 202, 660, 8, { fill: n.line });
  box(ctx, 290, 202, Math.max(8, 660 * Math.min(1, data.xpInto / Math.max(1, data.xpNeed))), 8, { fill: th.a });

  hline(ctx, 50, W - 50, 288, n.line, 2);
  const stats = [[L.total, hm(data.totalSec)], [L.today, hm(data.todaySec)], [L.streak, `${data.streak}`], [L.rank, `#${data.rank}`]];
  const sw = (W - 100) / 4;
  stats.forEach(([label, v], k) => {
    const x = 50 + k * sw + (k ? 28 : 0);
    if (k) vline(ctx, 50 + k * sw, 296, 384, n.line, 2);
    text(ctx, v, x, 346, { size: 42, weight: 'black', color: n.ink, maxW: sw - 44 });
    text(ctx, up(label), x, 380, { size: 15, weight: 'bold', color: n.mute, track: 3, maxW: sw - 44 });
  });
}

/* ====================================================================== */
/*                              DESIGN: POSTER                             */
/*        one big colour block, black type, brutalist and loud             */
/* ====================================================================== */
const INK = '#0B0B0B';
function posterWrapped(ctx, data, th, W, H, assets) {
  const P = 72; const L = data.labels;
  ctx.fillStyle = INK; ctx.fillRect(0, 0, W, H);
  const blockH = 830;
  ctx.fillStyle = th.a; ctx.fillRect(0, 0, W, blockH);

  text(ctx, up(L.title), P, 100, { size: 26, weight: 'black', color: INK, track: 3 });
  text(ctx, data.monthLabel, W - P, 100, { size: 26, weight: 'black', color: INK, align: 'right', track: 3 });
  hline(ctx, P, W - P, 128, INK, 5);

  // hero
  hero(ctx, data, { x: P - 14, base: 560, maxHs: 420, us: 118, availW: W - P * 2 + 14, track: -10, ink: INK, hUnit: INK, mInk: INK, mAlpha: 0.4, gap: 22 });
  text(ctx, L.hero, P, 634, { size: 34, weight: 'bold', color: INK });

  // daily bars on the block
  dayBars(ctx, data, { x: P, w: W - P * 2, baseY: blockH - 56, maxH: 96, gap: 6, minH: 4, color: INK, empty: 'rgba(11,11,11,0.18)' });
  hline(ctx, P, W - P, blockH - 40, INK, 3);
  text(ctx, `${data.activeDays} ${L.days}`, P, blockH - 12, { size: 18, weight: 'bold', color: INK });
  text(ctx, `${data.daysInMonth || 30}`, W - P, blockH - 12, { size: 18, weight: 'bold', color: INK, align: 'right' });

  // identity on the black part
  avatar(ctx, assets.avatar, data.name, P + 50, blockH + 92, 50, { fill: th.a, ink: INK, square: true });
  text(ctx, data.name, P + 134, blockH + 108, { size: 52, weight: 'black', color: '#fff', maxW: W - P * 2 - 134 - 190 });
  box(ctx, W - P - 170, blockH + 64, 170, 56, { fill: th.a });
  text(ctx, `${up(L.level)} ${data.level}`, W - P - 85, blockH + 102, { size: 26, weight: 'black', color: INK, align: 'center', track: 2 });

  // stats
  const sy = blockH + 164; const cw = (W - P * 2) / 3;
  [[`${data.bestStreak}`, L.streak], [`#${data.rank}`, L.rank], [fmtXp(data.xp || 0), L.xp]].forEach(([v, label], k) => {
    const x = P + k * cw;
    text(ctx, v, x, sy + 70, { size: 76, weight: 'black', color: th.a, maxW: cw - 30 });
    text(ctx, up(label), x, sy + 104, { size: 17, weight: 'bold', color: '#fff', alpha: 0.6, track: 3, maxW: cw - 30 });
  });
  hline(ctx, P, W - P, sy + 128, '#fff', 2);

  // friends + channel
  const fy = sy + 128;
  assets.friends.slice(0, 3).forEach((f, k) => {
    const cx = P + 26 + k * 140;
    avatar(ctx, f.img, f.name, cx, fy + 60, 26, { fill: th.a, ink: INK, square: true });
    text(ctx, f.name, cx, fy + 118, { size: 16, weight: 'bold', color: '#fff', align: 'center', maxW: 118 });
  });
  if (!data.friends.length) text(ctx, L.nofriends, P, fy + 68, { size: 20, weight: 'medium', color: '#fff', alpha: 0.5 });
  const cx0 = 560;
  vline(ctx, cx0 - 28, fy + 20, fy + 120, '#fff', 2);
  text(ctx, up(L.channel), cx0, fy + 44, { size: 16, weight: 'bold', color: '#fff', alpha: 0.6, track: 3 });
  if (data.channel) {
    text(ctx, `# ${data.channel.name}`, cx0, fy + 88, { size: 32, weight: 'black', color: '#fff', maxW: W - P - cx0 });
    text(ctx, hm(data.channel.sec), cx0, fy + 122, { size: 22, weight: 'bold', color: th.a });
  } else text(ctx, '—', cx0, fy + 88, { size: 32, weight: 'bold', color: '#fff', alpha: 0.4 });
  text(ctx, 'GIGGLO  /  VOICE ARENA', W / 2, H - 34, { size: 13, weight: 'medium', color: '#fff', alpha: 0.35, align: 'center', track: 4 });
}

function posterProfile(ctx, data, th, W, H, assets) {
  const L = data.labels; const bw = 300;
  ctx.fillStyle = INK; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = th.a; ctx.fillRect(0, 0, bw, H);
  avatar(ctx, assets.avatar, data.name, bw / 2, 118, 70, { fill: INK, ink: th.a, square: true });
  text(ctx, up(L.lv), bw / 2, 262, { size: 20, weight: 'black', color: INK, align: 'center', track: 5 });
  text(ctx, String(data.level), bw / 2, 352, { size: 104, weight: 'black', color: INK, align: 'center', maxW: bw - 40 });
  text(ctx, up(L.title), bw + 44, 70, { size: 18, weight: 'black', color: th.a, track: 5 });
  text(ctx, data.name, bw + 44, 138, { size: 58, weight: 'black', color: '#fff', maxW: W - bw - 88 });
  text(ctx, `${data.xpInto.toLocaleString('en-US')} / ${data.xpNeed.toLocaleString('en-US')} XP`, bw + 44, 182, { size: 22, weight: 'bold', color: '#fff', alpha: 0.7 });
  const bx = bw + 44, bwid = W - bw - 88;
  box(ctx, bx, 202, bwid, 14, { fill: '#2B2B2B' });
  box(ctx, bx, 202, Math.max(14, bwid * Math.min(1, data.xpInto / Math.max(1, data.xpNeed))), 14, { fill: th.a });
  const stats = [[L.total, hm(data.totalSec)], [L.today, hm(data.todaySec)], [L.streak, `${data.streak}`], [L.rank, `#${data.rank}`]];
  const sw = bwid / 4;
  stats.forEach(([label, v], k) => {
    const x = bx + k * sw;
    text(ctx, v, x, 326, { size: 38, weight: 'black', color: th.a, maxW: sw - 28 });
    text(ctx, up(label), x, 362, { size: 14, weight: 'bold', color: '#fff', alpha: 0.6, track: 3, maxW: sw - 28 });
  });
  hline(ctx, bx, W - 44, 278, '#fff', 2);
}

/* ====================================================================== */
/*                              DESIGN: PAPER                              */
/*    warm paper, black ink, hard offset shadows, accent highlighter        */
/* ====================================================================== */
const PAPER = { bg: '#F3EFE6', card: '#FFFFFF', ink: '#111111', mute: '#6B665B' };
function shadowBox(ctx, x, y, w, h, fill, off = 8, line = 3) {
  box(ctx, x + off, y + off, w, h, { fill: PAPER.ink });
  box(ctx, x, y, w, h, { fill, stroke: PAPER.ink, line });
}
function paperWrapped(ctx, data, th, W, H, assets) {
  const P = 72; const L = data.labels; const p = PAPER;
  ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
  hline(ctx, 0, W, 8, p.ink, 16);

  text(ctx, up(L.title), P, 96, { size: 24, weight: 'black', color: p.ink, track: 4 });
  text(ctx, data.monthLabel, W - P, 96, { size: 24, weight: 'bold', color: p.mute, align: 'right', track: 4 });

  // identity
  avatar(ctx, assets.avatar, data.name, P + 54, 206, 54, { fill: th.a, ink: p.ink });
  ring(ctx, P + 54, 206, 56, p.ink, 4);
  text(ctx, data.name, P + 138, 204, { size: 56, weight: 'black', color: p.ink, maxW: W - P * 2 - 138 - 190 });
  const lvTxt = `${up(L.level)} ${data.level}`;
  const lw = measure(ctx, lvTxt, 24, 'black', 2) + 44;
  box(ctx, W - P - lw, 170, lw, 52, { fill: th.a, stroke: p.ink, line: 3 });
  text(ctx, lvTxt, W - P - lw / 2, 205, { size: 24, weight: 'black', color: p.ink, align: 'center', track: 2 });

  // hero with highlighter
  hero(ctx, data, { x: P, base: 620, maxHs: 340, us: 104, availW: W - P * 2, track: -8, ink: p.ink, hUnit: p.ink, mInk: p.mute, gap: 26,
    under: ({ hw }) => box(ctx, P - 10, 478, hw + 22, 112, { fill: th.a }) });
  text(ctx, L.hero, P, 690, { size: 34, weight: 'bold', color: p.ink });

  // chart card
  const cy = 740, ch = 262;
  shadowBox(ctx, P, cy, W - P * 2, ch, p.card);
  text(ctx, up(L.daily), P + 34, cy + 56, { size: 20, weight: 'black', color: p.ink, track: 3 });
  text(ctx, `${data.activeDays} ${up(L.days)}`, W - P - 34, cy + 56, { size: 20, weight: 'bold', color: p.mute, align: 'right', track: 3 });
  const baseY = cy + ch - 50;
  dayBars(ctx, data, { x: P + 34, w: W - P * 2 - 68, baseY, maxH: 120, gap: 6, minH: 5, color: p.ink, empty: '#DDD8CB', best: th.a });
  hline(ctx, P + 34, W - P - 34, baseY + 10, p.ink, 3);

  // stat boxes
  const ty = 1050, gap = 28, tw = (W - P * 2 - gap * 2 - 8) / 3, tH = 124;
  [[`${data.bestStreak}`, L.streak, th.a], [`#${data.rank}`, L.rank, th.b], [fmtXp(data.xp || 0), L.xp, th.c]].forEach(([v, label, fill], k) => {
    const x = P + k * (tw + gap);
    shadowBox(ctx, x, ty, tw, tH, fill, 7, 3);
    text(ctx, v, x + 26, ty + 70, { size: 56, weight: 'black', color: p.ink, maxW: tw - 52 });
    text(ctx, up(label), x + 26, ty + 104, { size: 15, weight: 'bold', color: p.ink, track: 3, maxW: tw - 52 });
  });

  // friends + channel
  const fy = 1218;
  assets.friends.slice(0, 3).forEach((f, k) => {
    const cx = P + 28 + k * 138;
    avatar(ctx, f.img, f.name, cx, fy + 40, 28, { fill: th.a, ink: p.ink });
    ring(ctx, cx, fy + 40, 29, p.ink, 3);
    text(ctx, f.name, cx, fy + 98, { size: 16, weight: 'bold', color: p.ink, align: 'center', maxW: 120 });
  });
  if (!data.friends.length) text(ctx, L.nofriends, P, fy + 50, { size: 20, weight: 'medium', color: p.mute });
  const cx0 = 590;
  vline(ctx, cx0 - 26, fy + 6, fy + 100, p.ink, 3);
  text(ctx, up(L.channel), cx0, fy + 24, { size: 15, weight: 'black', color: p.mute, track: 3 });
  if (data.channel) {
    text(ctx, `# ${data.channel.name}`, cx0, fy + 66, { size: 30, weight: 'black', color: p.ink, maxW: W - P - cx0 });
    text(ctx, hm(data.channel.sec), cx0, fy + 98, { size: 22, weight: 'bold', color: p.ink });
  } else text(ctx, '—', cx0, fy + 66, { size: 30, weight: 'bold', color: p.mute });
}

function paperProfile(ctx, data, th, W, H, assets) {
  const L = data.labels; const p = PAPER;
  ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
  shadowBox(ctx, 30, 30, W - 76, H - 76, p.card, 10, 4);
  const cx = 160, cy = 122, r = 60;
  avatar(ctx, assets.avatar, data.name, cx, cy, r, { fill: th.a, ink: p.ink });
  ring(ctx, cx, cy, r + 2, p.ink, 4);
  box(ctx, cx - 54, cy + r - 8, 108, 40, { fill: th.a, stroke: p.ink, line: 3 });
  text(ctx, `${up(L.lv)} ${data.level}`, cx, cy + r + 20, { size: 20, weight: 'black', color: p.ink, align: 'center', track: 2 });
  text(ctx, up(L.title), W - 76, 74, { size: 16, weight: 'black', color: p.mute, align: 'right', track: 4 });
  text(ctx, data.name, 290, 118, { size: 52, weight: 'black', color: p.ink, maxW: 560 });
  text(ctx, `${data.xpInto.toLocaleString('en-US')} / ${data.xpNeed.toLocaleString('en-US')} XP`, 290, 158, { size: 22, weight: 'bold', color: p.mute });
  box(ctx, 290, 176, 640, 22, { fill: '#E7E2D6', stroke: p.ink, line: 3 });
  box(ctx, 290, 176, Math.max(22, 640 * Math.min(1, data.xpInto / Math.max(1, data.xpNeed))), 22, { fill: th.a, stroke: p.ink, line: 3 });
  const stats = [[L.total, hm(data.totalSec), th.a], [L.today, hm(data.todaySec), th.b], [L.streak, `${data.streak}`, th.c], [L.rank, `#${data.rank}`, th.d]];
  const sw = (W - 76 - 60 - 3 * 18) / 4;
  stats.forEach(([label, v, fill], k) => {
    const x = 58 + k * (sw + 18), y = 252;
    box(ctx, x, y, sw, 100, { fill, stroke: p.ink, line: 3 });
    text(ctx, v, x + 18, y + 54, { size: 34, weight: 'black', color: p.ink, maxW: sw - 36 });
    text(ctx, up(label), x + 18, y + 82, { size: 14, weight: 'bold', color: p.ink, track: 3, maxW: sw - 36 });
  });
}

/* ====================================================================== */
/*                              DESIGN: BLOCKS                             */
/*      flat navy page, bento grid of solid colour tiles, rounded          */
/* ====================================================================== */
const BLOCKS = { bg: '#0E1120', panel: '#1A1E36', panel2: '#252A48', ink: '#F5F6FF', mute: '#9AA0C4', dark: '#0E1120' };
function blocksWrapped(ctx, data, th, W, H, assets) {
  const P = 56; const G = 22; const R = 40; const L = data.labels; const b = BLOCKS;
  ctx.fillStyle = b.bg; ctx.fillRect(0, 0, W, H);

  text(ctx, up(L.title), P, 92, { size: 24, weight: 'black', color: b.ink, track: 4 });
  text(ctx, data.monthLabel, W - P, 92, { size: 24, weight: 'bold', color: b.mute, align: 'right', track: 4 });

  // tile 1: hero (accent)
  const t1y = 124, t1h = 470;
  box(ctx, P, t1y, W - P * 2, t1h, { r: R, fill: th.a });
  avatar(ctx, assets.avatar, data.name, P + 76, t1y + 84, 44, { fill: b.dark, ink: th.a });
  text(ctx, data.name, P + 140, t1y + 82, { size: 40, weight: 'black', color: b.dark, maxW: 520 });
  text(ctx, `${up(L.level)} ${data.level}`, P + 142, t1y + 118, { size: 20, weight: 'bold', color: b.dark, track: 3, alpha: 0.7 });
  hero(ctx, data, { x: P + 44, base: t1y + 392, maxHs: 296, us: 100, availW: W - P * 2 - 88, track: -8, ink: b.dark, hUnit: b.dark, mInk: b.dark, mAlpha: 0.45, gap: 22 });
  text(ctx, L.hero, P + 48, t1y + t1h - 28, { size: 28, weight: 'bold', color: b.dark });

  // tile 2: chart (panel)
  const t2y = t1y + t1h + G, t2h = 270;
  box(ctx, P, t2y, W - P * 2, t2h, { r: R, fill: b.panel });
  text(ctx, up(L.daily), P + 40, t2y + 62, { size: 20, weight: 'black', color: b.ink, track: 3 });
  const chip = `${data.activeDays} ${up(L.days)}`;
  const cwid = measure(ctx, chip, 18, 'black', 2) + 36;
  box(ctx, W - P - 40 - cwid, t2y + 34, cwid, 40, { r: 20, fill: th.b });
  text(ctx, chip, W - P - 40 - cwid / 2, t2y + 61, { size: 18, weight: 'black', color: b.dark, align: 'center', track: 2 });
  dayBars(ctx, data, { x: P + 40, w: W - P * 2 - 80, baseY: t2y + t2h - 40, maxH: 120, gap: 6, minH: 6, radius: 5, color: th.d, empty: b.panel2, best: th.a });

  // tiles 3: three stats
  const t3y = t2y + t2h + G, t3h = 168, tw = (W - P * 2 - G * 2) / 3;
  [[`${data.bestStreak}`, L.streak, th.b], [`#${data.rank}`, L.rank, th.c], [fmtXp(data.xp || 0), L.xp, th.d]].forEach(([v, label, fill], k) => {
    const x = P + k * (tw + G);
    box(ctx, x, t3y, tw, t3h, { r: R, fill });
    text(ctx, v, x + 34, t3y + 98, { size: 68, weight: 'black', color: b.dark, maxW: tw - 68 });
    text(ctx, up(label), x + 36, t3y + 138, { size: 16, weight: 'bold', color: b.dark, track: 3, maxW: tw - 70, alpha: 0.75 });
  });

  // tiles 4: friends + channel
  const t4y = t3y + t3h + G, t4h = H - t4y - 52;
  const fw = 600;
  box(ctx, P, t4y, fw, t4h, { r: R, fill: b.panel });
  text(ctx, up(L.friends), P + 36, t4y + 48, { size: 16, weight: 'black', color: b.mute, track: 3 });
  assets.friends.slice(0, 3).forEach((f, k) => {
    const cx = P + 36 + 30 + k * 176;
    avatar(ctx, f.img, f.name, cx, t4y + 108, 30, { fill: th.a, ink: b.dark });
    text(ctx, f.name, cx + 40, t4y + 116, { size: 18, weight: 'bold', color: b.ink, maxW: 96 });
  });
  if (!data.friends.length) text(ctx, L.nofriends, P + 36, t4y + 112, { size: 20, weight: 'medium', color: b.mute });
  const cx0 = P + fw + G, cw = W - P - cx0;
  box(ctx, cx0, t4y, cw, t4h, { r: R, fill: b.panel });
  text(ctx, up(L.channel), cx0 + 32, t4y + 48, { size: 16, weight: 'black', color: b.mute, track: 3 });
  if (data.channel) {
    text(ctx, `# ${data.channel.name}`, cx0 + 32, t4y + 100, { size: 30, weight: 'black', color: b.ink, maxW: cw - 64 });
    text(ctx, hm(data.channel.sec), cx0 + 32, t4y + 136, { size: 22, weight: 'bold', color: th.a });
  } else text(ctx, '—', cx0 + 32, t4y + 100, { size: 30, weight: 'bold', color: b.mute });
  text(ctx, 'GIGGLO  /  VOICE ARENA', W / 2, H - 20, { size: 13, weight: 'medium', color: b.mute, align: 'center', track: 4, alpha: 0.7 });
}

function blocksProfile(ctx, data, th, W, H, assets) {
  const L = data.labels; const b = BLOCKS; const G = 16; const R = 30;
  ctx.fillStyle = b.bg; ctx.fillRect(0, 0, W, H);
  box(ctx, 20, 20, 640, 220, { r: R, fill: th.a });
  avatar(ctx, assets.avatar, data.name, 108, 112, 54, { fill: b.dark, ink: th.a });
  text(ctx, data.name, 190, 104, { size: 46, weight: 'black', color: b.dark, maxW: 450 });
  text(ctx, `${up(L.title)}  /  ${up(L.lv)} ${data.level}`, 192, 142, { size: 17, weight: 'black', color: b.dark, track: 3, alpha: 0.7 });
  text(ctx, `${data.xpInto.toLocaleString('en-US')} / ${data.xpNeed.toLocaleString('en-US')} XP`, 54, 196, { size: 20, weight: 'bold', color: b.dark });
  box(ctx, 54, 208, 572, 12, { r: 6, fill: 'rgba(14,17,32,0.22)' });
  box(ctx, 54, 208, Math.max(12, 572 * Math.min(1, data.xpInto / Math.max(1, data.xpNeed))), 12, { r: 6, fill: b.dark });
  const lx = 660 + G; const lw = W - 20 - lx;
  box(ctx, lx, 20, lw, 220, { r: R, fill: b.panel });
  text(ctx, up(L.lv), lx + lw / 2, 84, { size: 18, weight: 'black', color: b.mute, align: 'center', track: 5 });
  text(ctx, String(data.level), lx + lw / 2, 196, { size: 112, weight: 'black', color: th.d, align: 'center', maxW: lw - 30 });
  const stats = [[L.total, hm(data.totalSec), th.b], [L.today, hm(data.todaySec), th.c], [L.streak, `${data.streak}`, th.d], [L.rank, `#${data.rank}`, th.a]];
  const sw = (W - 40 - 3 * G) / 4;
  stats.forEach(([label, v, fill], k) => {
    const x = 20 + k * (sw + G), y = 256;
    box(ctx, x, y, sw, H - y - 20, { r: R, fill });
    text(ctx, v, x + 24, y + 70, { size: 40, weight: 'black', color: b.dark, maxW: sw - 48 });
    text(ctx, up(label), x + 26, y + 104, { size: 14, weight: 'black', color: b.dark, track: 3, alpha: 0.75, maxW: sw - 50 });
  });
}

/* ------------------------------ registry ------------------------------ */
export const DESIGNS = {
  noir: { name: 'Noir', wrapped: noirWrapped, profile: noirProfile },
  poster: { name: 'Poster', wrapped: posterWrapped, profile: posterProfile },
  paper: { name: 'Paper', wrapped: paperWrapped, profile: paperProfile },
  blocks: { name: 'Blocks', wrapped: blocksWrapped, profile: blocksProfile },
};
// the look used by /voice me and /voice wrapped; VOICE_CARD_DESIGN (noir | poster | paper | blocks) overrides it without a code change
export const DEFAULT_DESIGN = DESIGNS[process.env.VOICE_CARD_DESIGN] ? process.env.VOICE_CARD_DESIGN : 'noir';

const assetsFor = (data) => ({ avatar: data.avatar || null, friends: (data.friends || []).map((f) => ({ ...f, img: f.avatar || null })) });

/**
 * Voice Wrapped poster, 1080x1350.
 * data: { monthLabel, name, avatar, level, totalSec, activeDays, bestStreak, rank, xp, daysInMonth, days: [{ d: 1..n, sec }],
 *         friends: [{ name, avatar, sec }], channel: { name, sec } | null, labels }
 */
export async function drawWrapped(data, themeId = THEME_ORDER[0], designId = DEFAULT_DESIGN) {
  await ensureFonts();
  const th = THEMES[themeId] || THEMES[THEME_ORDER[0]];
  const design = DESIGNS[designId] || DESIGNS[DEFAULT_DESIGN];
  setLocale(data.lang);
  const W = 1080, H = 1350;
  const cv = createCanvas(W, H); const ctx = cv.getContext('2d');
  design.wrapped(ctx, data, th, W, H, assetsFor(data));
  return cv.toBuffer('image/png');
}

/** Profile card, 1000x420. data: { name, avatar, level, xp, xpInto, xpNeed, totalSec, todaySec, streak, bestStreak, rank, labels } */
export async function drawProfile(data, themeId = THEME_ORDER[0], designId = DEFAULT_DESIGN) {
  await ensureFonts();
  const th = THEMES[themeId] || THEMES[THEME_ORDER[0]];
  const design = DESIGNS[designId] || DESIGNS[DEFAULT_DESIGN];
  setLocale(data.lang);
  const W = 1000, H = 420;
  const cv = createCanvas(W, H); const ctx = cv.getContext('2d');
  design.profile(ctx, data, th, W, H, assetsFor(data));
  return cv.toBuffer('image/png');
}
