// Image banner for /apps and the "My Apps" page of /help: Gigglo as an app you add to your own account,
// the three places it works (DMs, group chats, any server) and the commands that work there.
// Same flat Noir look as the other cards (solid fills, hairlines, type). No emoji inside the image; every word
// arrives already translated in `d`, so this file knows nothing about languages.
import { createCanvas } from '@napi-rs/canvas';
import { ensureFonts, kit } from './voice-card.mjs';

const { rr, box, hline, text, ring, rgba, NOIR, noirBackdrop, themeOf } = kit;

export const APPS_CARD = { W: 1200, H: 476 };
const clean = (s, n) => { const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Tiny flat pictograms, drawn in the accent colour inside a 56 px square at (x, y). */
const ICONS = {
  dm(g, x, y, A) { // speech bubble with three dots
    g.save(); g.fillStyle = A;
    rr(g, x + 4, y + 6, 48, 34, 11); g.fill();
    g.beginPath(); g.moveTo(x + 14, y + 38); g.lineTo(x + 14, y + 52); g.lineTo(x + 28, y + 38); g.closePath(); g.fill();
    g.fillStyle = NOIR.top;
    for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(x + 16 + k * 12, y + 23, 3.6, 0, Math.PI * 2); g.fill(); }
    g.restore();
  },
  group(g, x, y, A) { // three people: heads and shoulders
    g.save(); g.fillStyle = A;
    const person = (cx, cy, r, w, a) => {
      g.globalAlpha = a;
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(cx - w, cy + r + 24); g.arc(cx, cy + r + 24, w, Math.PI, 0); g.closePath(); g.fill();
    };
    person(x + 10, y + 17, 6.5, 11, 0.45);
    person(x + 46, y + 17, 6.5, 11, 0.45);
    person(x + 28, y + 12, 8.5, 15, 1);
    g.restore();
  },
  server(g, x, y, A) { // a hash sign in a rounded square
    g.save();
    g.strokeStyle = A; g.lineWidth = 4; rr(g, x + 3, y + 3, 50, 50, 14); g.stroke();
    g.lineWidth = 4.6; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x + 22, y + 15); g.lineTo(x + 18, y + 41); g.moveTo(x + 36, y + 15); g.lineTo(x + 32, y + 41);
    g.moveTo(x + 14, y + 23); g.lineTo(x + 42, y + 23); g.moveTo(x + 12, y + 33); g.lineTo(x + 40, y + 33);
    g.stroke(); g.restore();
  },
};

/**
 * @param {object} d
 * @param {string} d.kicker     e.g. "YOUR APPS"
 * @param {string} d.headline   e.g. "Gigglo, in your apps"
 * @param {string} d.sub        one line under the headline
 * @param {string} d.pill       e.g. "ADD TO MY APPS"
 * @param {{title:string, sub:string, icon:'dm'|'group'|'server'}[]} d.places   exactly 3
 * @param {string} d.cmdsLabel  e.g. "WORKS EVERYWHERE"
 * @param {string[]} d.cmds     up to 7 command names (shown with a slash)
 * @returns {Promise<Buffer>} PNG
 */
export async function drawAppsCard(d) {
  await ensureFonts();
  const { W, H } = APPS_CARD;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  const th = themeOf('lime');
  const A = th.a;

  g.save(); rr(g, 0, 0, W, H, 36); g.clip();
  noirBackdrop(g, W, H, th, { x: 1010, y: 120, r: 560, alpha: 0.11 });
  g.restore();
  box(g, 1, 1, W - 2, H - 2, { r: 36, stroke: NOIR.line, line: 2 });

  // headline block (left)
  text(g, clean(d.kicker, 24), 64, 84, { size: 22, weight: 'bold', color: A, track: 6, maxW: 420 });
  text(g, clean(d.headline, 30), 64, 158, { size: 60, weight: 'bold', color: NOIR.ink, track: -1, maxW: 700 });
  text(g, clean(d.sub, 78), 64, 204, { size: 24, weight: 'medium', color: NOIR.mute, maxW: 740 });

  // the app icon with a "+" badge, and the add pill (right)
  const ix = W - 64 - 112, iy = 44, is = 112;
  box(g, ix, iy, is, is, { r: 30, fill: A });
  text(g, 'G', ix + is / 2, iy + 82, { size: 86, weight: 'bold', color: '#0A0A0B', align: 'center' });
  g.save(); g.fillStyle = NOIR.top; g.beginPath(); g.arc(ix + is - 4, iy + 6, 24, 0, Math.PI * 2); g.fill(); g.restore();
  g.save(); g.fillStyle = A; g.beginPath(); g.arc(ix + is - 4, iy + 6, 18, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#0A0A0B'; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(ix + is - 12, iy + 6); g.lineTo(ix + is + 4, iy + 6); g.moveTo(ix + is - 4, iy - 2); g.lineTo(ix + is - 4, iy + 14); g.stroke(); g.restore();
  const label = clean(d.pill, 26).toLocaleUpperCase();
  if (label) {
    const pw = 292, ph = 46, px = W - 64 - pw, py = 174;
    box(g, px, py, pw, ph, { r: 23, fill: rgba(A, 0.14), stroke: A, line: 2 });
    text(g, label, px + pw / 2, py + 31, { size: 19, weight: 'bold', color: A, align: 'center', track: 3, maxW: pw - 32 });
  }
  hline(g, 64, W - 64, 246, NOIR.line, 2);

  // the three places
  const places = (d.places || []).slice(0, 3);
  const tg = 24, tw = Math.floor((W - 128 - (places.length - 1) * tg) / Math.max(1, places.length)), ty = 268, th2 = 104;
  places.forEach((p, k) => {
    const x = 64 + k * (tw + tg);
    box(g, x, ty, tw, th2, { r: 22, fill: NOIR.top, stroke: NOIR.line, line: 2 });
    (ICONS[p.icon] || ICONS.dm)(g, x + 26, ty + 24, A);
    text(g, clean(p.title, 18).toLocaleUpperCase(), x + 104, ty + 50, { size: 22, weight: 'bold', color: NOIR.ink, track: 3, maxW: tw - 128 });
    text(g, clean(p.sub, 34), x + 104, ty + 80, { size: 17, weight: 'medium', color: NOIR.mute, maxW: tw - 128 });
  });

  // commands that work there
  text(g, clean(d.cmdsLabel, 28).toLocaleUpperCase(), 66, 408, { size: 16, weight: 'bold', color: NOIR.dim, track: 5 });
  const cmds = (d.cmds || []).slice(0, 7);
  if (cmds.length) {
    const cg = 12, cw = Math.floor((W - 132 - (cmds.length - 1) * cg) / cmds.length), cy = 422, ch = 34;
    cmds.forEach((c, k) => {
      const x = 66 + k * (cw + cg);
      box(g, x, cy, cw, ch, { r: 16, fill: rgba(A, 0.09), stroke: A, line: 2 });
      g.save(); g.fillStyle = A; g.beginPath(); g.arc(x + 18, cy + ch / 2, 5, 0, Math.PI * 2); g.fill(); g.restore();
      text(g, `/${clean(c, 14)}`, x + 34, cy + 23, { size: 17, weight: 'bold', color: NOIR.ink, maxW: cw - 46 });
    });
  }
  return canvas.toBuffer('image/png');
}
