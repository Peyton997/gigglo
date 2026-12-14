// Image banner for the Voice Arena page of /help: headline, a flat sound-wave and four feature tiles.
// Same flat Noir look as the other cards (solid fills + hairlines; the only gradient is the very soft backdrop). No emoji inside the image.
// Every word arrives already translated, so this file knows nothing about languages.
import { createCanvas } from '@napi-rs/canvas';
import { ensureFonts, kit } from './voice-card.mjs';

const { rr, box, text, rgba, NOIR, noirBackdrop, themeOf } = kit;

export const VOICE_HELP_CARD = { W: 1200, H: 372 };
const clean = (s, n) => { const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/**
 * @param {object} d
 * @param {string} d.kicker     e.g. "VOICE ARENA"
 * @param {string} d.headline   e.g. "Talk. Level up. Win."
 * @param {string} d.sub        one line under the headline
 * @param {{title:string, sub:string}[]} d.tiles   up to 4
 * @returns {Promise<Buffer>} PNG
 */
export async function drawVoiceHelpCard(d) {
  await ensureFonts();
  const { W, H } = VOICE_HELP_CARD;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  const th = themeOf('lime');
  const A = th.a;

  g.save(); rr(g, 0, 0, W, H, 36); g.clip();
  noirBackdrop(g, W, H, th, { x: 980, y: 90, r: 620, alpha: 0.1 });
  g.restore();
  box(g, 1, 1, W - 2, H - 2, { r: 36, stroke: NOIR.line, line: 2 });

  text(g, clean(d.kicker, 24), 64, 84, { size: 22, weight: 'bold', color: A, track: 6, maxW: 420 });
  text(g, clean(d.headline, 34), 64, 156, { size: 62, weight: 'bold', color: NOIR.ink, track: -1, maxW: 660 });
  text(g, clean(d.sub, 64), 64, 202, { size: 25, weight: 'medium', color: NOIR.mute, maxW: 660 });

  // flat sound-wave: bars grow towards the middle, the loudest ones are lime
  const bars = 25; const bw = 9; const gap = 7; const x0 = W - 64 - bars * (bw + gap) + gap; const cy = 128;
  for (let k = 0; k < bars; k++) {
    const t = k / (bars - 1);
    const env = Math.sin(Math.PI * t) ** 1.2;
    const h = 14 + env * (46 + 34 * Math.abs(Math.sin(k * 1.7 + 0.6)));
    g.fillStyle = env > 0.62 ? A : rgba(A, 0.28 + 0.4 * env);
    rr(g, x0 + k * (bw + gap), cy - h, bw, h * 2, bw / 2); g.fill();
  }

  const tiles = (d.tiles || []).slice(0, 4);
  const tw = 250; const tg = 24; const ty = 250; const th2 = 94;
  tiles.forEach((t, k) => {
    const x = 64 + k * (tw + tg);
    box(g, x, ty, tw, th2, { r: 22, fill: NOIR.top, stroke: NOIR.line, line: 2 });
    g.fillStyle = A; rr(g, x + 24, ty + 22, 26, 5, 2.5); g.fill();
    text(g, clean(t.title, 18).toLocaleUpperCase(), x + 24, ty + 56, { size: 21, weight: 'bold', color: NOIR.ink, track: 3, maxW: tw - 48 });
    text(g, clean(t.sub, 30), x + 24, ty + 82, { size: 16, weight: 'medium', color: NOIR.mute, maxW: tw - 48 });
  });
  return canvas.toBuffer('image/png');
}
