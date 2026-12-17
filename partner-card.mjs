// Banner for the partner page in /help: the shop logo in a rounded frame, "PARTNER", the name and one line. Noir look, gold accent.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ensureFonts, kit } from './voice-card.mjs';

const { rr, box, text, rgba, NOIR, noirBackdrop, themeOf, hline } = kit;
export const PARTNER_CARD = { W: 1200, H: 330 };
const GOLD = '#E8C766';

/**
 * @param {{logo: Buffer, kicker: string, name: string, line: string, tag?: string}} d
 * @returns {Promise<Buffer>} PNG
 */
export async function drawPartnerCard(d) {
  await ensureFonts();
  const { W, H } = PARTNER_CARD;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  g.save(); rr(g, 0, 0, W, H, 36); g.clip();
  noirBackdrop(g, W, H, { ...themeOf('lime'), a: GOLD }, { x: 190, y: 165, r: 560, alpha: 0.14 });
  g.restore();
  box(g, 1, 1, W - 2, H - 2, { r: 36, stroke: NOIR.line, line: 2 });

  const S = 250, lx = 56, ly = (H - S) / 2;
  g.save(); rr(g, lx, ly, S, S, 34); g.clip();
  g.fillStyle = '#000'; g.fillRect(lx, ly, S, S);
  try { g.drawImage(await loadImage(d.logo), lx, ly, S, S); } catch { /* frame only */ }
  g.restore();
  box(g, lx, ly, S, S, { r: 34, stroke: rgba(GOLD, 0.55), line: 3 });

  const X = lx + S + 56;
  text(g, String(d.kicker).toLocaleUpperCase(), X, 112, { size: 22, weight: 'bold', color: GOLD, track: 8, maxW: W - X - 60 });
  text(g, d.name, X, 190, { size: 82, weight: 'bold', color: NOIR.ink, maxW: W - X - 60, track: -2 });
  hline(g, X, W - 60, 222, NOIR.line, 2);
  text(g, d.line, X, 272, { size: 28, weight: 'medium', color: NOIR.mute, maxW: W - X - 60 });
  return canvas.toBuffer('image/png');
}
