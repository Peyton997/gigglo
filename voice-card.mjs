// Image cards for Voice Arena (profile card and the monthly "Voice Wrapped" poster), drawn with @napi-rs/canvas.
// Flat design: solid fills, hairlines and type. The only gradient allowed is the very soft page backdrop of the Noir design
// (a faint dark vertical fade plus a low-alpha accent glow). No emoji inside the images.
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
const themeOf = (id) => { const k = THEMES[id] ? id : THEME_ORDER[0]; return { ...THEMES[k], id: k }; };

/* ------------------------------ fonts ------------------------------ */
const WEIGHTS = {
  regular: ['Gigglo Sans', 'poppins/Poppins-Regular'],
  medium: ['Gigglo Sans Medium', 'poppins/Poppins-Medium'],
  bold: ['Gigglo Sans Bold', 'poppins/Poppins-Bold'],
  black: ['Gigglo Sans Black', 'poppins/Poppins-Black'],
  cute: ['Gigglo Cute', 'fredoka/Fredoka%5Bwdth%2Cwght%5D'], // rounded variable font used by the Sakura design
};
const FALLBACK = { black: 'bold', medium: 'regular', cute: 'bold', cutemed: 'medium' };
const CSS_WEIGHT = { cute: 700, cutemed: 500 };
const FAMILY_KEY = { cutemed: 'cute' };
const BASE_FONTS = ['regular', 'medium', 'bold', 'black'];
const fontJobs = new Map();
const hasFont = (n) => { try { return GlobalFonts.families.some((f) => f.family === n); } catch { return false; } };
/** Registers the fonts a design needs (downloaded once, cached in memory). A failed download is retried on the next card. */
export function ensureFonts(keys = BASE_FONTS) {
  return Promise.all(keys.map((key) => {
    const [name, file] = WEIGHTS[key];
    if (hasFont(name)) return null;
    if (!fontJobs.has(key)) {
      fontJobs.set(key, (async () => {
        try {
          const res = await fetch(`https://raw.githubusercontent.com/google/fonts/main/ofl/${file}.ttf`, { signal: AbortSignal.timeout(4000) });
          if (res.ok) GlobalFonts.register(Buffer.from(await res.arrayBuffer()), name);
          else fontJobs.delete(key);
        } catch { fontJobs.delete(key); /* falls back to another weight or the system sans-serif for now */ }
      })());
    }
    return fontJobs.get(key);
  }));
}
const font = (size, weight = 'bold') => {
  let w = weight;
  while (w && !hasFont(WEIGHTS[FAMILY_KEY[w] || w][0])) w = FALLBACK[w];
  if (!w) return `${weight === 'regular' || weight === 'medium' ? '' : 'bold '}${size}px sans-serif`;
  return `${CSS_WEIGHT[w] ? `${CSS_WEIGHT[w]} ` : ''}${size}px "${WEIGHTS[FAMILY_KEY[w] || w][0]}"`;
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
function text(ctx, str, x, y, { size = 24, weight = 'bold', color = '#fff', align = 'left', maxW = null, track = 0, alpha = 1, stroke = null, strokeW = 0 } = {}) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.textAlign = align; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = color;
  try { ctx.letterSpacing = `${track}px`; } catch { /* older canvas: no tracking */ }
  const out = maxW ? fitText(ctx, str, maxW, size, weight) : (ctx.font = font(size, weight), String(str));
  if (stroke) { ctx.lineJoin = 'round'; ctx.lineWidth = strokeW; ctx.strokeStyle = stroke; ctx.strokeText(out, x, y); }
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
function hero(ctx, data, { x, base, maxHs, us, availW, track = -6, ink, hUnit, mInk, mAlpha = 1, upper = false, gap = 20, under = null, weight = 'black', stroke = null, strokeW = 0, cap = 0.73 }) {
  const { h, m } = fmtHM(data.totalSec);
  const hTxt = upper ? 'H' : 'h'; const mTxt = `${m}${upper ? 'M' : 'm'}`;
  const reserve = gap + strokeW + Math.max(measure(ctx, hTxt, us, weight), measure(ctx, mTxt, us, weight));
  let hs = maxHs;
  while (hs > 120 && measure(ctx, String(h), hs, weight, track) + reserve > availW) hs -= 10;
  const hw = measure(ctx, String(h), hs, weight, track);
  under?.({ hs, hw });
  text(ctx, String(h), x, base, { size: hs, weight, color: ink, track, stroke, strokeW });
  const ux = x + hw + gap;
  text(ctx, hTxt, ux, base - hs * cap + us * cap, { size: us, weight, color: hUnit, stroke, strokeW: strokeW * 0.7 });
  text(ctx, mTxt, ux, base, { size: us, weight, color: mInk, alpha: mAlpha, stroke, strokeW: strokeW * 0.7 });
  return { hs, hw };
}

/* ====================================================================== */
/*                               DESIGN: NOIR                              */
/*          near-black page, one accent, hairlines, huge white numbers      */
/* ====================================================================== */
const NOIR = { bg: '#0A0A0B', top: '#141418', bottom: '#060607', line: '#2A2A2F', ink: '#F4F4F0', mute: '#8B8B93', dim: '#4A4A52' };
const rgba = (hex, a) => { const v = parseInt(hex.slice(1), 16); return `rgba(${v >> 16}, ${(v >> 8) & 255}, ${v & 255}, ${a})`; };
/** Very soft page backdrop: a dark vertical fade and one faint glow of the theme accent. Kept subtle on purpose. */
function noirBackdrop(ctx, W, H, th, glow) {
  const lin = ctx.createLinearGradient(0, 0, 0, H);
  lin.addColorStop(0, NOIR.top); lin.addColorStop(1, NOIR.bottom);
  ctx.fillStyle = lin; ctx.fillRect(0, 0, W, H);
  const rad = ctx.createRadialGradient(glow.x, glow.y, 0, glow.x, glow.y, glow.r);
  rad.addColorStop(0, rgba(th.a, glow.alpha)); rad.addColorStop(1, rgba(th.a, 0));
  ctx.fillStyle = rad; ctx.fillRect(0, 0, W, H);
}

function noirWrapped(ctx, data, th, W, H, assets) {
  const P = 84; const L = data.labels; const n = NOIR;
  noirBackdrop(ctx, W, H, th, { x: W * 0.78, y: 470, r: 760, alpha: 0.11 });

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
  noirBackdrop(ctx, W, H, th, { x: 170, y: 150, r: 520, alpha: 0.1 });
  const cx = 150, cy = 150, r = 92;
  avatar(ctx, assets.avatar, data.name, cx, cy, r - 16, { fill: th.a, ink: n.bg });
  ring(ctx, cx, cy, r, n.line, 6);
  arc(ctx, cx, cy, r, data.xpInto / Math.max(1, data.xpNeed), th.a, 6);
  box(ctx, cx - 50, cy + r - 14, 100, 38, { fill: th.a });
  text(ctx, `${up(L.lv)} ${data.level}`, cx, cy + r + 13, { size: 20, weight: 'black', color: n.bg, align: 'center', track: 2 });

  vline(ctx, 266, 40, 276, n.line, 2);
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

/* ====================================================================== */
/*                             DESIGN: SAKURA                              */
/*   cute anime sticker style: pastel flat colours, thick plum outlines,    */
/*   sparkles, hearts, a little cat mascot. Made for anime servers.         */
/* ====================================================================== */
const SAKURA_PALETTES = {
  lime: { bg: '#FFE6F0', dot: '#FFD3E4', a: '#FF8FB8', b: '#B9A2FF', c: '#8FE3C8', d: '#FFD66B' }, // pink (free)
  coral: { bg: '#FFEBDD', dot: '#FFD9C2', a: '#FF9E7A', b: '#FFC76B', c: '#9AE0C9', d: '#B9A2FF' }, // peach
  ice: { bg: '#E4F3FF', dot: '#CDE7FF', a: '#6FBFFF', b: '#B9A2FF', c: '#8FE3C8', d: '#FF9EC4' }, // soda
  gold: { bg: '#FFF5D6', dot: '#FFE9A8', a: '#FFC247', b: '#FF9EC4', c: '#8FE3C8', d: '#B9A2FF' }, // cream
};
const SK_INK = '#4A2C5E';
const sk = (th) => ({ ...(SAKURA_PALETTES[th.id] || SAKURA_PALETTES.lime), ink: SK_INK, white: '#FFFFFF' });

function heartPath(ctx, cx, cy, s) {
  ctx.beginPath(); ctx.moveTo(cx, cy + s * 0.95);
  ctx.bezierCurveTo(cx - s * 1.55, cy - s * 0.1, cx - s * 0.75, cy - s * 1.15, cx, cy - s * 0.4);
  ctx.bezierCurveTo(cx + s * 0.75, cy - s * 1.15, cx + s * 1.55, cy - s * 0.1, cx, cy + s * 0.95); ctx.closePath();
}
function sparklePath(ctx, cx, cy, r) {
  ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.quadraticCurveTo(cx, cy, cx + r, cy); ctx.quadraticCurveTo(cx, cy, cx, cy + r);
  ctx.quadraticCurveTo(cx, cy, cx - r, cy); ctx.quadraticCurveTo(cx, cy, cx, cy - r); ctx.closePath();
}
function starPath(ctx, cx, cy, r, inner = 0.5, points = 5, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let k = 0; k < points * 2; k++) {
    const rad = k % 2 ? r * inner : r; const a = rot + (Math.PI * k) / points;
    ctx[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
  }
  ctx.closePath();
}
/** Filled shape with an optional thick outline. draw = path function that builds the path. */
function shape(ctx, path, fill, ink = null, lw = 0) {
  path(); if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (ink && lw) { ctx.lineJoin = 'round'; ctx.lineWidth = lw; ctx.strokeStyle = ink; ctx.stroke(); }
}
const heart = (ctx, cx, cy, s, fill, ink, lw) => shape(ctx, () => heartPath(ctx, cx, cy, s), fill, ink, lw);
const sparkle = (ctx, cx, cy, r, fill, ink, lw) => shape(ctx, () => sparklePath(ctx, cx, cy, r), fill, ink, lw);
const star = (ctx, cx, cy, r, fill, ink, lw, inner = 0.5) => shape(ctx, () => starPath(ctx, cx, cy, r, inner), fill, ink, lw);
function flower(ctx, cx, cy, r, petal, center, ink = null, lw = 0, petals = 5) {
  const pr = r * 0.46; const dist = r * 0.56;
  for (const pass of ink ? [1, 0] : [0]) {
    for (let k = 0; k < petals; k++) {
      const a = -Math.PI / 2 + (Math.PI * 2 * k) / petals;
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, pr + (pass ? lw / 2 : 0), 0, Math.PI * 2);
      ctx.fillStyle = pass ? ink : petal; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(cx, cy, pr * 0.9 + (pass ? lw / 2 : 0), 0, Math.PI * 2); ctx.fillStyle = pass ? ink : petal; ctx.fill();
  }
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2); ctx.fillStyle = center; ctx.fill();
}
/** A round frame with scalloped (cloud-like) edges, picture inside. */
function scallop(ctx, cx, cy, r, bumps, fill, ink, lw) {
  const br = (Math.PI * r) / bumps * 0.95;
  for (const pass of [1, 0]) {
    ctx.fillStyle = pass ? ink : fill;
    const grow = pass ? lw : 0;
    for (let k = 0; k < bumps; k++) {
      const a = (Math.PI * 2 * k) / bumps;
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, br + grow, 0, Math.PI * 2); ctx.fill();
    }
    ctx.beginPath(); ctx.arc(cx, cy, r + grow, 0, Math.PI * 2); ctx.fill();
  }
}
function skAvatar(ctx, img, name, cx, cy, r, c, frame = c.a) {
  scallop(ctx, cx, cy, r + 8, 14, frame, c.ink, 4);
  avatar(ctx, img, name, cx, cy, r - 4, { fill: c.white, ink: c.ink });
  ring(ctx, cx, cy, r - 4, c.ink, 4);
}
function skCard(ctx, x, y, w, h, c, { fill = c.white, shadow = c.b, r = 38, off = 9, lw = 4 } = {}) {
  box(ctx, x + off, y + off, w, h, { r, fill: shadow, stroke: c.ink, line: lw });
  box(ctx, x, y, w, h, { r, fill, stroke: c.ink, line: lw });
}
function skPill(ctx, x, y, w, h, c, fill, lw = 4) { box(ctx, x, y, w, h, { r: h / 2, fill, stroke: c.ink, line: lw }); }
function skBackground(ctx, W, H, c) {
  ctx.fillStyle = c.bg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = c.dot;
  for (let y = 18, row = 0; y < H + 30; y += 54, row++) for (let x = (row % 2 ? 27 : 0); x < W + 30; x += 54) { ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); }
}
function skDecor(ctx, c, spots) {
  for (const [kind, x, y, s, col] of spots) {
    const fill = c[col] || col;
    if (kind === 'sp') sparkle(ctx, x, y, s, fill, c.ink, 3);
    else if (kind === 'he') heart(ctx, x, y, s, fill, c.ink, 3);
    else if (kind === 'st') star(ctx, x, y, s, fill, c.ink, 3);
    else flower(ctx, x, y, s, fill, c.white, c.ink, 3);
  }
}
/** The little mascot: a round cat with sparkly eyes and a bow. s = head radius. */
function cat(ctx, cx, cy, s, c) {
  const ink = c.ink; const lw = Math.max(3, s * 0.045);
  // ears
  for (const dir of [-1, 1]) {
    const bx = cx + dir * s * 0.62;
    shape(ctx, () => { ctx.beginPath(); ctx.moveTo(bx - dir * s * 0.42, cy - s * 0.55); ctx.lineTo(bx + dir * s * 0.12, cy - s * 1.32); ctx.lineTo(bx + dir * s * 0.46, cy - s * 0.42); ctx.closePath(); }, c.white, ink, lw);
    shape(ctx, () => { ctx.beginPath(); ctx.moveTo(bx - dir * s * 0.2, cy - s * 0.62); ctx.lineTo(bx + dir * s * 0.12, cy - s * 1.1); ctx.lineTo(bx + dir * s * 0.3, cy - s * 0.52); ctx.closePath(); }, c.a);
  }
  // head
  shape(ctx, () => { ctx.beginPath(); ctx.ellipse(cx, cy, s, s * 0.84, 0, 0, Math.PI * 2); }, c.white, ink, lw);
  // eyes with highlights
  for (const dir of [-1, 1]) {
    const ex = cx + dir * s * 0.4; const ey = cy + s * 0.02;
    shape(ctx, () => { ctx.beginPath(); ctx.ellipse(ex, ey, s * 0.15, s * 0.22, 0, 0, Math.PI * 2); }, ink);
    shape(ctx, () => { ctx.beginPath(); ctx.arc(ex - s * 0.04, ey - s * 0.08, s * 0.065, 0, Math.PI * 2); }, c.white);
    shape(ctx, () => { ctx.beginPath(); ctx.arc(ex + s * 0.05, ey + s * 0.1, s * 0.03, 0, Math.PI * 2); }, c.white);
    shape(ctx, () => { ctx.beginPath(); ctx.ellipse(cx + dir * s * 0.66, cy + s * 0.32, s * 0.16, s * 0.09, 0, 0, Math.PI * 2); }, c.a);
  }
  // mouth
  ctx.save(); ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.strokeStyle = ink; ctx.beginPath();
  ctx.arc(cx - s * 0.075, cy + s * 0.26, s * 0.075, 0.1 * Math.PI, 0.95 * Math.PI); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx + s * 0.075, cy + s * 0.26, s * 0.075, 0.05 * Math.PI, 0.9 * Math.PI); ctx.stroke(); ctx.restore();
  // bow on the left ear
  const bx = cx - s * 0.72; const by = cy - s * 0.62;
  for (const dir of [-1, 1]) shape(ctx, () => { ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + dir * s * 0.3, by - s * 0.17); ctx.lineTo(bx + dir * s * 0.3, by + s * 0.17); ctx.closePath(); }, c.d, ink, lw * 0.8);
  shape(ctx, () => { ctx.beginPath(); ctx.arc(bx, by, s * 0.08, 0, Math.PI * 2); }, c.b, ink, lw * 0.8);
  // paws
  for (const dir of [-1, 1]) shape(ctx, () => { ctx.beginPath(); ctx.ellipse(cx + dir * s * 0.34, cy + s * 0.92, s * 0.2, s * 0.15, 0, 0, Math.PI * 2); }, c.white, ink, lw);
}
const skIcon = {
  heart: (ctx, x, y, s, c) => heart(ctx, x, y, s, c.a, c.ink, 3),
  star: (ctx, x, y, s, c) => star(ctx, x, y, s * 1.15, c.d, c.ink, 3),
  sparkle: (ctx, x, y, s, c) => sparkle(ctx, x, y, s * 1.25, c.c, c.ink, 3),
  flower: (ctx, x, y, s, c) => flower(ctx, x, y, s * 1.2, c.a, c.d, c.ink, 3),
};

function sakuraWrapped(ctx, data, th, W, H, assets) {
  const P = 56; const L = data.labels; const c = sk(th);
  skBackground(ctx, W, H, c);
  skDecor(ctx, c, [['sp', 1042, 318, 14, 'white'], ['st', 36, 672, 14, 'd'], ['he', 1042, 668, 12, 'a'], ['sp', 30, 1106, 14, 'white'], ['fl', 1040, 1322, 17, 'b']]);

  // header
  const tw = measure(ctx, up(L.title), 22, 'cute', 3) + 96;
  skPill(ctx, P, 40, tw, 58, c, c.white);
  flower(ctx, P + 36, 69, 17, c.a, c.d, c.ink, 2);
  text(ctx, up(L.title), P + 64, 77, { size: 22, weight: 'cute', color: c.ink, track: 3 });
  const mw = measure(ctx, data.monthLabel, 22, 'cute', 3) + 56;
  skPill(ctx, W - P - mw, 40, mw, 58, c, c.b);
  text(ctx, data.monthLabel, W - P - mw / 2, 77, { size: 22, weight: 'cute', color: c.white, align: 'center', track: 3, stroke: c.ink, strokeW: 5 });

  // identity
  skCard(ctx, P, 126, W - P * 2 - 9, 176, c);
  skAvatar(ctx, assets.avatar, data.name, P + 104, 214, 56, c);
  const lvTxt = `${up(L.level)} ${data.level}`;
  const lw = measure(ctx, lvTxt, 24, 'cute', 2) + 92;
  text(ctx, data.name, P + 206, 228, { size: 54, weight: 'cute', color: c.ink, maxW: W - P - 9 - 30 - lw - 24 - (P + 206) });
  skPill(ctx, W - P - 9 - 30 - lw, 184, lw, 62, c, c.d);
  star(ctx, W - P - 9 - 30 - lw + 38, 215, 17, c.white, c.ink, 3);
  text(ctx, lvTxt, W - P - 9 - 30 - lw + 66, 223, { size: 24, weight: 'cute', color: c.ink, track: 2 });

  // hero
  const hy = 332, hh = 324;
  skCard(ctx, P, hy, W - P * 2 - 9, hh, c, { fill: c.a, shadow: c.b, r: 48 });
  skDecor(ctx, c, [['sp', P + 34, hy + 40, 15, 'white'], ['he', P + 664, hy + 56, 13, 'white'], ['st', P + 600, hy + 118, 12, 'd'], ['sp', P + 700, hy + 190, 12, 'white']]);
  hero(ctx, data, { x: P + 50, base: hy + 226, maxHs: 262, us: 84, availW: 620, track: 0, ink: c.white, hUnit: c.white, mInk: c.white, gap: 20, weight: 'cute', stroke: c.ink, strokeW: 12, cap: 0.7 });
  const lbl = L.hero; const lbw = measure(ctx, lbl, 28, 'cute') + 56;
  skPill(ctx, P + 40, hy + hh - 74, lbw, 54, c, c.white, 3);
  text(ctx, lbl, P + 40 + lbw / 2, hy + hh - 37, { size: 28, weight: 'cute', color: c.ink, align: 'center' });
  cat(ctx, W - P - 9 - 168, hy + hh - 146, 112, c);

  // chart
  const cy0 = 686, chh = 232;
  skCard(ctx, P, cy0, W - P * 2 - 9, chh, c);
  skIcon.sparkle(ctx, P + 52, cy0 + 50, 16, c);
  text(ctx, L.daily, P + 84, cy0 + 60, { size: 28, weight: 'cute', color: c.ink });
  const chip = `${data.activeDays} ${L.days}`; const cw = measure(ctx, chip, 22, 'cute') + 44;
  skPill(ctx, W - P - 9 - 36 - cw, cy0 + 24, cw, 46, c, c.c, 3);
  text(ctx, chip, W - P - 9 - 36 - cw / 2, cy0 + 56, { size: 22, weight: 'cute', color: c.ink, align: 'center' });
  const n = data.daysInMonth || 30; const bx = P + 40; const bw = W - P * 2 - 9 - 80; const gap = 7; const barW = (bw - gap * (n - 1)) / n;
  const by = new Map(data.days.map((d) => [d.d, d.sec])); const max = Math.max(1, ...data.days.map((d) => d.sec));
  let bestDay = -1; let bestSec = 0; for (const [d, sec] of by) if (sec > bestSec) { bestSec = sec; bestDay = d; }
  const palette = [c.a, c.b, c.c, c.d]; const baseY = cy0 + chh - 34;
  for (let d = 1; d <= n; d++) {
    const sec = by.get(d) || 0; const bh = sec ? Math.max(14, (sec / max) * 92) : 8;
    const x = bx + (d - 1) * (barW + gap);
    box(ctx, x, baseY - bh, barW, bh, { r: barW / 2, fill: sec ? palette[(d - 1) % 4] : c.dot, stroke: sec ? c.ink : null, line: 2.5 });
    if (d === bestDay) heart(ctx, x + barW / 2, baseY - bh - 20, 11, c.a, c.ink, 3);
  }

  // stats
  const sy = 946, sh = 142; const sw = (W - P * 2 - 9 - 40) / 3;
  [[`${data.bestStreak}`, L.streak, c.d, 'star'], [`#${data.rank}`, L.rank, c.c, 'heart'], [fmtXp(data.xp || 0), L.xp, c.b, 'sparkle']].forEach(([v, label, fill, icon], k) => {
    const x = P + k * (sw + 20);
    skCard(ctx, x, sy, sw, sh, c, { fill, shadow: c.white, r: 34, off: 7 });
    skIcon[icon](ctx, x + 40, sy + 42, 15, c);
    text(ctx, label, x + 66, sy + 50, { size: 18, weight: 'cute', color: c.ink, maxW: sw - 84 });
    text(ctx, v, x + 28, sy + 114, { size: 60, weight: 'cute', color: c.white, stroke: c.ink, strokeW: 9, maxW: sw - 56 });
  });

  // friends + channel
  const fy = 1118, fh = 178; const fw = 596;
  skCard(ctx, P, fy, fw, fh, c, { r: 34, off: 7 });
  skIcon.heart(ctx, P + 44, fy + 40, 12, c);
  text(ctx, L.friends, P + 70, fy + 48, { size: 22, weight: 'cute', color: c.ink });
  assets.friends.slice(0, 3).forEach((f, k) => {
    const cx = P + 56 + k * 190;
    skAvatar(ctx, f.img, f.name, cx, fy + 112, 26, c, [c.a, c.b, c.c][k]);
    text(ctx, f.name, cx + 52, fy + 119, { size: 19, weight: 'cute', color: c.ink, maxW: 92 });
  });
  if (!data.friends.length) text(ctx, L.nofriends, P + 36, fy + 118, { size: 22, weight: 'cutemed', color: c.ink, alpha: 0.6 });
  const cx0 = P + fw + 24; const cwid = W - P - 9 - cx0;
  skCard(ctx, cx0, fy, cwid, fh, c, { r: 34, off: 7, fill: c.white });
  skIcon.star(ctx, cx0 + 42, fy + 40, 12, c);
  text(ctx, L.channel, cx0 + 68, fy + 48, { size: 22, weight: 'cute', color: c.ink, maxW: cwid - 90 });
  if (data.channel) {
    text(ctx, `# ${data.channel.name}`, cx0 + 30, fy + 106, { size: 32, weight: 'cute', color: c.ink, maxW: cwid - 56 });
    skPill(ctx, cx0 + 28, fy + 122, measure(ctx, hm(data.channel.sec), 22, 'cute') + 36, 40, c, c.d, 3);
    text(ctx, hm(data.channel.sec), cx0 + 28 + (measure(ctx, hm(data.channel.sec), 22, 'cute') + 36) / 2, fy + 151, { size: 22, weight: 'cute', color: c.ink, align: 'center' });
  } else text(ctx, '—', cx0 + 30, fy + 110, { size: 32, weight: 'cute', color: c.ink, alpha: 0.5 });
  text(ctx, 'GIGGLO  /  VOICE ARENA', W / 2, H - 22, { size: 14, weight: 'cute', color: c.ink, align: 'center', track: 4, alpha: 0.55 });
}

function sakuraProfile(ctx, data, th, W, H, assets) {
  const L = data.labels; const c = sk(th);
  skBackground(ctx, W, H, c);
  skDecor(ctx, c, [['sp', 968, 36, 16, 'white'], ['st', 30, 392, 13, 'd']]);
  skCard(ctx, 24, 24, W - 62, H - 62, c, { r: 40 });
  skAvatar(ctx, assets.avatar, data.name, 150, 138, 76, c);
  skPill(ctx, 150 - 62, 218, 124, 52, c, c.d);
  star(ctx, 150 - 32, 244, 14, c.white, c.ink, 3);
  text(ctx, `${up(L.lv)} ${data.level}`, 150 + 14, 252, { size: 22, weight: 'cute', color: c.ink, align: 'center', track: 1 });
  text(ctx, up(L.title), 296, 70, { size: 17, weight: 'cute', color: c.a, track: 4 });
  text(ctx, data.name, 296, 128, { size: 52, weight: 'cute', color: c.ink, maxW: 460 });
  text(ctx, `${data.xpInto.toLocaleString('en-US')} / ${data.xpNeed.toLocaleString('en-US')} XP`, 296, 168, { size: 22, weight: 'cutemed', color: c.ink, alpha: 0.7 });
  const bw = 540; const frac = Math.min(1, data.xpInto / Math.max(1, data.xpNeed));
  box(ctx, 296, 184, bw, 30, { r: 15, fill: c.dot, stroke: c.ink, line: 3 });
  box(ctx, 296, 184, Math.max(30, bw * frac), 30, { r: 15, fill: c.a, stroke: c.ink, line: 3 });
  star(ctx, 296 + Math.max(30, bw * frac) - 4, 199, 17, c.d, c.ink, 3);
  cat(ctx, W - 134, 124, 62, c);
  const stats = [[L.total, hm(data.totalSec), c.a, 'heart'], [L.today, hm(data.todaySec), c.b, 'sparkle'], [L.streak, `${data.streak}`, c.d, 'star'], [L.rank, `#${data.rank}`, c.c, 'flower']];
  const sw = (W - 62 - 56 - 3 * 14) / 4;
  stats.forEach(([label, v, fill, icon], k) => {
    const x = 52 + k * (sw + 14); const y = 272;
    box(ctx, x, y, sw, 96, { r: 26, fill, stroke: c.ink, line: 3 });
    skIcon[icon](ctx, x + 30, y + 30, 12, c);
    text(ctx, up(label), x + 52, y + 36, { size: 14, weight: 'cute', color: c.ink, track: 1, maxW: sw - 66 });
    text(ctx, v, x + 20, y + 82, { size: 36, weight: 'cute', color: c.white, stroke: c.ink, strokeW: 7, maxW: sw - 36 });
  });
}

/* ------------------------------ registry ------------------------------ */
export const DESIGNS = {
  noir: { name: 'Noir', wrapped: noirWrapped, profile: noirProfile },
  poster: { name: 'Poster', wrapped: posterWrapped, profile: posterProfile },
  paper: { name: 'Paper', wrapped: paperWrapped, profile: paperProfile },
  blocks: { name: 'Blocks', wrapped: blocksWrapped, profile: blocksProfile },
  sakura: { name: 'Sakura', wrapped: sakuraWrapped, profile: sakuraProfile, fonts: [...BASE_FONTS, 'cute'] },
};
// the look used by /voice me and /voice wrapped; VOICE_CARD_DESIGN (noir | poster | paper | blocks | sakura) overrides it without a code change
export const DEFAULT_DESIGN = DESIGNS[process.env.VOICE_CARD_DESIGN] ? process.env.VOICE_CARD_DESIGN : 'noir';

const assetsFor = (data) => ({ avatar: data.avatar || null, friends: (data.friends || []).map((f) => ({ ...f, img: f.avatar || null })) });

/**
 * Voice Wrapped poster, 1080x1350.
 * data: { monthLabel, name, avatar, level, totalSec, activeDays, bestStreak, rank, xp, daysInMonth, days: [{ d: 1..n, sec }],
 *         friends: [{ name, avatar, sec }], channel: { name, sec } | null, labels }
 */
export async function drawWrapped(data, themeId = THEME_ORDER[0], designId = DEFAULT_DESIGN) {
  const design = DESIGNS[designId] || DESIGNS[DEFAULT_DESIGN];
  await ensureFonts(design.fonts || BASE_FONTS);
  const th = themeOf(themeId);
  setLocale(data.lang);
  const W = 1080, H = 1350;
  const cv = createCanvas(W, H); const ctx = cv.getContext('2d');
  design.wrapped(ctx, data, th, W, H, assetsFor(data));
  return cv.toBuffer('image/png');
}

/** Profile card, 1000x420. data: { name, avatar, level, xp, xpInto, xpNeed, totalSec, todaySec, streak, bestStreak, rank, labels } */
export async function drawProfile(data, themeId = THEME_ORDER[0], designId = DEFAULT_DESIGN) {
  const design = DESIGNS[designId] || DESIGNS[DEFAULT_DESIGN];
  await ensureFonts(design.fonts || BASE_FONTS);
  const th = themeOf(themeId);
  setLocale(data.lang);
  const W = 1000, H = 420;
  const cv = createCanvas(W, H); const ctx = cv.getContext('2d');
  design.profile(ctx, data, th, W, H, assetsFor(data));
  return cv.toBuffer('image/png');
}

/** Drawing kit shared with other Noir cards (profile-card.mjs). */
export const kit = { rr, box, hline, vline, text, measure, avatar, ring, arc, rgba, font, fitText, NOIR, noirBackdrop, themeOf, setLocale, up, fmtXp };
