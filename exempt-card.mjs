// Image banner for the Exemptions panel (/help → Guard Setup → Exemptions): five tiles (roles, channels, links, files, trusted people)
// with how many entries each one holds, and a footer that says what is never skipped.
// Same flat Noir look as the other Guard cards (solid fills, hairlines, type). No emoji inside the image; every word arrives
// already translated in `d`, so this file knows nothing about languages.
import { createCanvas } from '@napi-rs/canvas';
import { ensureFonts, kit } from './voice-card.mjs';

const { rr, box, hline, text, ring, rgba, NOIR, noirBackdrop, themeOf } = kit;

export const EXEMPT_CARD = { W: 1200, H: 500 };
const ACCENT = '#C8F135';
const KEYS = ['roles', 'channels', 'links', 'files', 'trusted'];

const clean = (s, n) => { const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Small flat glyphs, centred on (cx, cy), about 44 px wide. */
const ICONS = {
  roles(g, cx, cy, c) { // a person
    g.fillStyle = c;
    g.beginPath(); g.arc(cx, cy - 10, 10, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(cx - 20, cy + 22); g.bezierCurveTo(cx - 20, cy + 2, cx + 20, cy + 2, cx + 20, cy + 22); g.closePath(); g.fill();
  },
  channels(g, cx, cy, c) { // a hash sign
    g.strokeStyle = c; g.lineWidth = 5; g.lineCap = 'round';
    for (const dx of [-7, 7]) { g.beginPath(); g.moveTo(cx + dx + 4, cy - 19); g.lineTo(cx + dx - 4, cy + 19); g.stroke(); }
    for (const dy of [-8, 8]) { g.beginPath(); g.moveTo(cx - 19, cy + dy); g.lineTo(cx + 19, cy + dy); g.stroke(); }
  },
  links(g, cx, cy, c) { // two chain links
    g.strokeStyle = c; g.lineWidth = 5.5; g.lineCap = 'round';
    for (const dx of [-9, 9]) { rr(g, cx + dx - 14, cy - 8, 28, 16, 8); g.save(); g.translate(cx, cy); g.rotate(-0.6); g.translate(-cx, -cy); g.stroke(); g.restore(); }
  },
  files(g, cx, cy, c) { // a page with a folded corner
    g.fillStyle = c;
    g.beginPath(); g.moveTo(cx - 15, cy - 21); g.lineTo(cx + 5, cy - 21); g.lineTo(cx + 15, cy - 11); g.lineTo(cx + 15, cy + 21); g.lineTo(cx - 15, cy + 21); g.closePath(); g.fill();
    g.fillStyle = '#0A0A0B';
    g.beginPath(); g.moveTo(cx + 5, cy - 21); g.lineTo(cx + 5, cy - 11); g.lineTo(cx + 15, cy - 11); g.closePath(); g.fill();
  },
  trusted(g, cx, cy, c) { // a five-point star
    g.fillStyle = c; g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 9 : 22; const a = -Math.PI / 2 + (i * Math.PI) / 5;
      g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + 2 + Math.sin(a) * r);
    }
    g.closePath(); g.fill();
  },
};

/**
 * @param {object} d
 * @param {string} d.kicker        small label, e.g. "EXEMPTIONS"
 * @param {string} d.headline      e.g. "Who skips which filter"
 * @param {string} d.sub           e.g. "Roles, channels, links and files you let through"
 * @param {string} d.guildName
 * @param {{key:'roles'|'channels'|'links'|'files'|'trusted', label:string, count:number}[]} d.tiles   exactly the five keys, in any order
 * @param {string} d.always        e.g. "Scam links, executable files and leaked tokens are always caught"
 * @returns {Promise<Buffer>} PNG
 */
export async function drawExemptCard(d) {
  await ensureFonts();
  const { W, H } = EXEMPT_CARD;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  const th = { ...themeOf('lime'), a: ACCENT };

  g.save();
  rr(g, 0, 0, W, H, 36); g.clip();
  noirBackdrop(g, W, H, th, { x: 230, y: 120, r: 620, alpha: 0.1 });
  g.restore();
  box(g, 1, 1, W - 2, H - 2, { r: 36, stroke: NOIR.line, line: 2 });

  text(g, clean(d.kicker, 28), 64, 96, { size: 22, weight: 'bold', color: ACCENT, track: 6, maxW: 420 });
  const guild = clean(d.guildName, 22);
  if (guild) text(g, guild.toLocaleUpperCase(), W - 64, 96, { size: 18, weight: 'bold', color: NOIR.dim, align: 'right', track: 3, maxW: 400 });
  text(g, clean(d.headline, 44), 64, 164, { size: 58, weight: 'bold', color: NOIR.ink, maxW: W - 128, track: -1 });
  text(g, clean(d.sub, 80), 64, 208, { size: 25, weight: 'medium', color: NOIR.mute, maxW: W - 128 });
  hline(g, 64, W - 64, 244, NOIR.line, 2);

  const byKey = new Map((d.tiles || []).map((t) => [t.key, t]));
  const gap = 18; const tw = Math.floor((W - 128 - gap * 4) / 5); const ty = 270; const th2 = 126;
  KEYS.forEach((k, i) => {
    const t = byKey.get(k) || { label: '', count: 0 };
    const count = Math.max(0, Math.round(Number(t.count) || 0));
    const on = count > 0;
    const x = 64 + i * (tw + gap);
    box(g, x, ty, tw, th2, { r: 22, fill: on ? rgba(ACCENT, 0.08) : '#101013', stroke: on ? ACCENT : NOIR.line, line: on ? 3 : 2 });
    g.save(); g.beginPath(); g.arc(x + 46, ty + 50, 30, 0, Math.PI * 2); g.fillStyle = on ? rgba(ACCENT, 0.12) : '#17171B'; g.fill(); g.restore();
    ICONS[k](g, x + 46, ty + 50, on ? ACCENT : NOIR.dim);
    text(g, String(count > 999 ? '999+' : count), x + tw - 24, ty + 66, { size: 58, weight: 'black', color: on ? NOIR.ink : NOIR.dim, align: 'right', track: -2, maxW: tw - 110 });
    text(g, clean(t.label, 22).toLocaleUpperCase(), x + 24, ty + 108, { size: 17, weight: 'bold', color: on ? ACCENT : NOIR.mute, track: 3, maxW: tw - 44 });
  });

  // footer: lock + what is never skipped
  const fy = 452;
  g.save(); g.fillStyle = NOIR.mute; rr(g, 64, fy - 12, 20, 15, 3); g.fill(); g.restore();
  g.save(); g.strokeStyle = NOIR.mute; g.lineWidth = 3; g.beginPath(); g.arc(74, fy - 12, 6, Math.PI, 0); g.stroke(); g.restore();
  text(g, clean(d.always, 110), 100, fy + 2, { size: 20, weight: 'medium', color: NOIR.mute, maxW: W - 460 });
  text(g, 'GIGGLO  GUARD', W - 64, fy + 2, { size: 17, weight: 'bold', color: NOIR.dim, align: 'right', track: 6 });
  return canvas.toBuffer('image/png');
}
