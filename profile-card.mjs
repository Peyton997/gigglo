// /profile (also /level): the Noir profile card in Gigglo green with a New Year touch in the season.
// Same language as the Voice Arena cards: near-black page, hairlines, tracked small caps, black-weight numerals, one accent.
// In season (Dec 1 - Jan 10, or CARD_SEASON=winter) it adds a Santa hat on the avatar, soft snow and a gold line; CARD_SEASON=off disables it.
import { createCanvas } from '@napi-rs/canvas';
import { MediaGalleryBuilder, MediaGalleryItemBuilder, AttachmentBuilder } from 'discord.js';
import { ensureFonts, kit, safeImage, THEMES } from './voice-card.mjs';
import { V2 } from './v2.mjs';

const { box, hline, vline, text, avatar, ring, arc, rgba, up, NOIR, noirBackdrop, setLocale } = kit;
const GOLD = '#F2C14E', SILVER = '#C9CED6', BRONZE = '#D08A4E', RED = '#E5484D', RED_D = '#B72F3A', SNOW = '#F4F8FF';
const W = 1000, H = 440;

export const WORDS = {
  en: { title: 'Profile', lv: 'LV', balance: 'Balance', streak: 'Daily streak', xp: 'Total XP', rank: 'Rank', next: (n, l) => `${n} XP to level ${l}`, ny: 'Happy New Year', foot: 'GIGGLO  /  PROFILE', footNy: 'GIGGLO  /  HAPPY NEW YEAR 2027',
    fest: { sp: 'Snow points', next: (n, l) => `${n} SP to level ${l}`, max: 'MAX LEVEL', foot: 'GIGGLO  /  WINTER FEST 2027' } },
  tr: { title: 'Profil', lv: 'SV', balance: 'Bakiye', streak: 'Günlük seri', xp: 'Toplam XP', rank: 'Sıra', next: (n, l) => `${l}. seviyeye ${n} XP`, ny: 'Mutlu yıllar', foot: 'GIGGLO  /  PROFİL', footNy: 'GIGGLO  /  MUTLU YILLAR 2027',
    fest: { sp: 'Kar puanı', next: (n, l) => `${l}. seviyeye ${n} KP`, max: 'MAKSİMUM SEVİYE', foot: 'GIGGLO  /  KIŞ FESTİVALİ 2027' } },
};

/** Winter look on? CARD_SEASON=winter|off forces it, otherwise Dec 1 - Jan 10. */
export function isWinter(now = new Date(), force = process.env.CARD_SEASON) {
  if (force === 'winter') return true;
  if (force === 'off') return false;
  const m = now.getMonth(), d = now.getDate();
  return m === 11 || (m === 0 && d <= 10);
}

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function snow(ctx, avoid) {
  seed = 11;
  for (let i = 0; i < 70; i++) {
    const x = rnd() * W, y = rnd() * H, big = rnd() < 0.15, r = big ? 4 + rnd() * 4 : 1.2 + rnd() * 2.2;
    if (avoid(x, y)) continue;
    ctx.fillStyle = `rgba(244,248,255,${big ? 0.16 + rnd() * 0.1 : 0.1 + rnd() * 0.16})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
}
function flake(ctx, x, y, r, a) {
  ctx.save(); ctx.translate(x, y); ctx.strokeStyle = `rgba(244,248,255,${a})`; ctx.lineWidth = Math.max(1.5, r * 0.07); ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -r);
    ctx.moveTo(0, -r * 0.55); ctx.lineTo(r * 0.22, -r * 0.78); ctx.moveTo(0, -r * 0.55); ctx.lineTo(-r * 0.22, -r * 0.78); ctx.stroke();
  }
  ctx.restore();
}
function sparkle(ctx, x, y, R, color) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) { const r = i % 2 ? R * 0.22 : R, a = -Math.PI / 2 + (i * Math.PI) / 4; ctx[i ? 'lineTo' : 'moveTo'](x + r * Math.cos(a), y + r * Math.sin(a)); }
  ctx.closePath(); ctx.fillStyle = color; ctx.fill();
}
/** Santa hat resting on a ring of outer radius `outer`, at `deg` degrees (-90 = top). Same drawing as the logo. */
function hat(ctx, cx, cy, outer, deg = -132) {
  const a = (deg * Math.PI) / 180, d = outer * 0.89, k = outer / 302;
  ctx.save(); ctx.translate(cx + Math.cos(a) * d, cy + Math.sin(a) * d); ctx.rotate(a + Math.PI / 2); ctx.scale(k, k);
  ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.beginPath(); ctx.ellipse(6, 30, 122, 22, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-104, -20);
  ctx.bezierCurveTo(-100, -118, -34, -196, 58, -194);
  ctx.bezierCurveTo(118, -193, 168, -156, 182, -102);
  ctx.bezierCurveTo(150, -118, 122, -104, 104, -20); ctx.closePath();
  ctx.fillStyle = RED; ctx.fill();
  ctx.save(); ctx.clip(); ctx.fillStyle = RED_D;
  ctx.beginPath(); ctx.moveTo(40, -210); ctx.bezierCurveTo(30, -120, 70, -60, 110, -10); ctx.lineTo(140, -10); ctx.lineTo(140, -210); ctx.closePath(); ctx.fill(); ctx.restore();
  ctx.fillStyle = SNOW; ctx.beginPath(); ctx.arc(186, -96, 36, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(160,190,230,.35)'; ctx.beginPath(); ctx.arc(196, -86, 22, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = SNOW; ctx.beginPath(); ctx.roundRect(-128, -40, 256, 62, 31); ctx.fill();
  ctx.fillStyle = 'rgba(160,190,230,.4)'; ctx.beginPath(); ctx.roundRect(-128, 4, 256, 18, 9); ctx.fill();
  ctx.restore();
}

/**
 * data: { name, avatar (Image|null), xp, rank, balance, streak, lang }  (level and progress are worked out: 100 XP per level)
 * data.fest (Festival Mode, see fest.mjs): { level, into, need, frac, max, sp, rank, title: { en, tr } } shows the festival level instead
 * opts: { winter, themeId }
 */
export async function drawProfileCard(data, { winter: winterOpt = isWinter(), themeId = 'lime' } = {}) {
  await ensureFonts();
  const F = data.fest || null, winter = winterOpt || !!F; // Festival Mode always has the winter look
  const th = { ...(THEMES[themeId] || THEMES.lime) };
  const lang = data.lang === 'tr' ? 'tr' : 'en', L = WORDS[lang];
  setLocale(lang);
  const xp = Math.max(0, Math.floor(Number(data.xp) || 0));
  const level = F ? F.level : Math.floor(xp / 100) + 1, into = F ? F.into : xp % 100, need = F ? Math.max(1, F.need) : 100;
  const frac = F ? Math.max(0, Math.min(1, F.frac)) : into / need;
  const rankShown = F ? F.rank : data.rank;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  noirBackdrop(ctx, W, H, th, { x: 160, y: 170, r: 560, alpha: winter ? 0.09 : 0.1 });

  const cx = 150, cy = 172, r = 94;
  if (winter) {
    snow(ctx, (x, y) => Math.hypot(x - cx, y - cy) < r + 14 || (x > 300 && x < 960 && y > 40 && y < 232) || (y > 300 && y < 408));
    flake(ctx, 905, 372, 34, 0.1); flake(ctx, 640, 410, 20, 0.08); flake(ctx, 58, 400, 24, 0.09);
  }

  // avatar with the level-progress ring
  ring(ctx, cx, cy, r + 14, rgba('#FFFFFF', 0.05), 2);
  avatar(ctx, data.avatar || null, data.name, cx, cy, r - 18, { fill: th.a, ink: NOIR.bg });
  ring(ctx, cx, cy, r, NOIR.line, 8);
  arc(ctx, cx, cy, r, frac, th.a, 8);
  if (winter) hat(ctx, cx, cy, r + 4);
  box(ctx, cx - 54, cy + r - 14, 108, 40, { fill: th.a });
  text(ctx, `${L.lv} ${level}`, cx, cy + r + 15, { size: 22, weight: 'black', color: NOIR.bg, align: 'center', track: 2 });

  vline(ctx, 296, 40, 290, NOIR.line, 2);
  text(ctx, up(F ? `${L.title}  /  ${F.title[lang] || F.title.en}` : L.title), 322, 78, { size: 18, weight: 'bold', color: th.a, track: 6, maxW: 520 });
  if (winter) text(ctx, up(L.ny), W - 50, 78, { size: 16, weight: 'bold', color: GOLD, track: 5, align: 'right' });
  text(ctx, data.name, 322, 146, { size: 58, weight: 'black', color: NOIR.ink, maxW: 628 });
  text(ctx, F && F.max ? L.fest.max : `${into.toLocaleString('en-US')} / ${need.toLocaleString('en-US')} ${F ? (lang === 'tr' ? 'KP' : 'SP') : 'XP'}`, 322, 194, { size: 22, weight: 'medium', color: NOIR.mute });
  text(ctx, F ? (F.max ? '' : L.fest.next(need - into, level + 1)) : L.next(need - into, level + 1), W - 50, 194, { size: 18, weight: 'medium', color: NOIR.dim, align: 'right' });
  const bx = 322, bw = W - 50 - bx;
  box(ctx, bx, 214, bw, 10, { fill: NOIR.line });
  box(ctx, bx, 214, Math.max(10, bw * frac), 10, { fill: th.a });
  for (const q of [0.25, 0.5, 0.75]) vline(ctx, bx + bw * q, 214, 224, NOIR.bg, 3); // quarter marks

  hline(ctx, 50, W - 50, 304, NOIR.line, 2);
  const rankInk = { 1: GOLD, 2: SILVER, 3: BRONZE }[rankShown] || NOIR.ink;
  const stats = [
    [L.balance, Number(data.balance || 0).toLocaleString('en-US'), NOIR.ink],
    [L.streak, String(data.streak ?? 0), NOIR.ink],
    F ? [L.fest.sp, Number(F.sp || 0).toLocaleString('en-US'), NOIR.ink] : [L.xp, xp.toLocaleString('en-US'), NOIR.ink],
    [L.rank, `#${rankShown ?? '-'}`, rankInk],
  ];
  const sw = (W - 100) / 4;
  stats.forEach(([label, v, ink], k) => {
    const x = 50 + k * sw + (k ? 28 : 0);
    if (k) vline(ctx, 50 + k * sw, 316, 394, NOIR.line, 2);
    text(ctx, v, x, 362, { size: 44, weight: 'black', color: ink, maxW: sw - 44 });
    text(ctx, up(label), x, 392, { size: 15, weight: 'bold', color: NOIR.mute, track: 3, maxW: sw - 44 });
  });
  text(ctx, F ? L.fest.foot : winter ? L.footNy : L.foot, W / 2, 424, { size: 12, weight: 'bold', color: winter ? rgba(GOLD, 0.7) : NOIR.dim, track: 5, align: 'center' });
  if (winter) { sparkle(ctx, 62, 62, 11, GOLD); sparkle(ctx, 944, 126, 8, rgba(GOLD, 0.7)); }
  return cv.toBuffer('image/png');
}

/** The whole reply for /profile: the card as one image, shown without any frame. */
export async function profileReply(data, opts) {
  const avatarImg = data.avatar || (await safeImage(data.avatarUrl));
  const png = await drawProfileCard({ ...data, avatar: avatarImg }, opts);
  const file = new AttachmentBuilder(png, { name: 'profile.png', description: `${data.name}` });
  return {
    components: [new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://profile.png').setDescription(String(data.name).slice(0, 200)))],
    files: [file], flags: V2, allowedMentions: { parse: [] },
  };
}
