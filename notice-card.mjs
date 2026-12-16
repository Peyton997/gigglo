// Image banner for the owner-alerts panel (DM request + /help → Guard Setup → Owner alerts): a bell with the on/off state,
// the three detail levels (mini / medium / full) as little message previews, and the alert topics as chips.
// Same flat Noir look as the other cards (solid fills, hairlines, type). No emoji inside the image; every word arrives
// already translated in `d`, so this file knows nothing about languages.
import { createCanvas } from '@napi-rs/canvas';
import { ensureFonts, kit } from './voice-card.mjs';

const { rr, box, hline, text, ring, rgba, NOIR, noirBackdrop, themeOf } = kit;

export const NOTICE_CARD = { W: 1200, H: 524 };
const STATE_COLOR = { on: '#C8F135', wait: '#F2C14E', off: '#8B8B93' };
/** How many "text lines" each level preview shows (title bar + body bars). */
const BARS = [2, 3, 4];

const clean = (s, n) => { const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

function bell(g, cx, cy, color, slashed) {
  g.save();
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(cx - 34, cy + 20);
  g.bezierCurveTo(cx - 25, cy + 12, cx - 25, cy - 4, cx - 23, cy - 15);
  g.bezierCurveTo(cx - 21, cy - 31, cx + 21, cy - 31, cx + 23, cy - 15);
  g.bezierCurveTo(cx + 25, cy - 4, cx + 25, cy + 12, cx + 34, cy + 20);
  g.closePath(); g.fill();
  g.beginPath(); g.arc(cx, cy + 30, 8, 0, Math.PI); g.fill();
  g.beginPath(); g.arc(cx, cy - 34, 4.5, 0, Math.PI * 2); g.fill();
  if (slashed) {
    g.strokeStyle = NOIR.top; g.lineWidth = 12; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx - 44, cy - 40); g.lineTo(cx + 44, cy + 44); g.stroke();
    g.strokeStyle = color; g.lineWidth = 5;
    g.beginPath(); g.moveTo(cx - 44, cy - 40); g.lineTo(cx + 44, cy + 44); g.stroke();
  }
  g.restore();
}

/**
 * @param {object} d
 * @param {string} d.kicker       small label above the headline, e.g. "OWNER ALERTS"
 * @param {string} d.headline     e.g. "Security alerts, your way"
 * @param {string} d.sub          e.g. "Sent to you by direct message"
 * @param {string} d.guildName
 * @param {{label:string, state:'on'|'wait'|'off'}} d.status
 * @param {string} d.levelsLabel  e.g. "DETAIL"
 * @param {{label:string, active:boolean}[]} d.levels   exactly 3: mini, medium, full
 * @param {string} d.topicsLabel  e.g. "ALERTS FOR"
 * @param {{label:string, on:boolean}[]} d.topics       up to 6
 * @returns {Promise<Buffer>} PNG
 */
export async function drawNoticeCard(d) {
  await ensureFonts();
  const { W, H } = NOTICE_CARD;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  const state = STATE_COLOR[d.status?.state] ? d.status.state : 'off';
  const col = STATE_COLOR[state];
  const th = { ...themeOf('lime'), a: col };

  g.save();
  rr(g, 0, 0, W, H, 36); g.clip();
  noirBackdrop(g, W, H, th, { x: 140, y: 150, r: 520, alpha: 0.11 });
  g.restore();
  box(g, 1, 1, W - 2, H - 2, { r: 36, stroke: NOIR.line, line: 2 });

  // bell in a ring
  const bx = 128, by = 148;
  g.save(); g.beginPath(); g.arc(bx, by, 70, 0, Math.PI * 2); g.fillStyle = rgba(col, 0.1); g.fill(); g.restore();
  ring(g, bx, by, 70, col, 5);
  bell(g, bx, by, col, state === 'off');

  // headline block
  const X = 250;
  text(g, clean(d.kicker, 28), X, 92, { size: 22, weight: 'bold', color: col, track: 6, maxW: 420 });
  const guild = clean(d.guildName, 22);
  if (guild) text(g, guild.toLocaleUpperCase(), W - 64, 92, { size: 18, weight: 'bold', color: NOIR.dim, align: 'right', track: 3, maxW: 400 });
  text(g, clean(d.headline, 44), X, 160, { size: 54, weight: 'bold', color: NOIR.ink, maxW: W - X - 64, track: -1 });
  text(g, clean(d.sub, 70), X, 204, { size: 25, weight: 'medium', color: NOIR.mute, maxW: W - X - 230 });

  // status pill (right)
  const label = clean(d.status?.label, 18).toLocaleUpperCase();
  if (label) {
    const pw = 190, ph = 46, px = W - 64 - pw, py = 176;
    box(g, px, py, pw, ph, { r: 23, fill: rgba(col, 0.14), stroke: col, line: 2 });
    g.save(); g.fillStyle = col; g.beginPath(); g.arc(px + 28, py + ph / 2, 7, 0, Math.PI * 2); g.fill(); g.restore();
    text(g, label, px + 48, py + 31, { size: 19, weight: 'bold', color: col, track: 3, maxW: pw - 64 });
  }
  hline(g, 64, W - 64, 244, NOIR.line, 2);

  // detail levels: three message previews
  text(g, clean(d.levelsLabel, 24).toLocaleUpperCase(), 66, 282, { size: 16, weight: 'bold', color: NOIR.dim, track: 5 });
  const levels = (d.levels || []).slice(0, 3);
  const tw = 340, gap = 24, ty = 298, th2 = 112;
  levels.forEach((lv, i) => {
    const x = 66 + i * (tw + gap);
    const act = !!lv.active;
    box(g, x, ty, tw, th2, { r: 20, fill: act ? rgba(col, 0.09) : '#101013', stroke: act ? col : NOIR.line, line: act ? 3 : 2 });
    text(g, clean(lv.label, 18).toLocaleUpperCase(), x + 26, ty + 38, { size: 21, weight: 'bold', color: act ? col : NOIR.mute, track: 4, maxW: tw - 100 });
    if (act) {
      g.save(); g.fillStyle = col; g.beginPath(); g.arc(x + tw - 36, ty + 30, 13, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#0A0A0B'; g.lineWidth = 3.4; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(x + tw - 42, ty + 30); g.lineTo(x + tw - 37.5, ty + 34.5); g.lineTo(x + tw - 29.5, ty + 25); g.stroke(); g.restore();
    }
    // the preview: a title bar and a few body bars, more bars = more detail
    const n = BARS[i] || 2;
    for (let b = 0; b < n; b++) {
      const w = b === 0 ? 150 : [250, 210, 170][b - 1] || 160;
      const yy = ty + 56 + b * 13;
      rr(g, x + 26, yy, Math.min(w, tw - 52), 8, 4);
      g.fillStyle = b === 0 ? (act ? col : NOIR.dim) : (act ? rgba(col, 0.38) : NOIR.line); g.fill();
    }
  });

  // topics: chips of equal width
  text(g, clean(d.topicsLabel, 24).toLocaleUpperCase(), 66, 458, { size: 16, weight: 'bold', color: NOIR.dim, track: 5 });
  const topics = (d.topics || []).slice(0, 6);
  if (topics.length) {
    const cg = 12, cw = Math.floor((W - 132 - (topics.length - 1) * cg) / topics.length), cy = 472, ch = 32;
    topics.forEach((tp, i) => {
      const x = 66 + i * (cw + cg);
      box(g, x, cy, cw, ch, { r: 15, fill: tp.on ? rgba(col, 0.1) : null, stroke: tp.on ? col : NOIR.line, line: 2 });
      if (tp.on) { g.save(); g.fillStyle = col; g.beginPath(); g.arc(x + 17, cy + ch / 2, 5, 0, Math.PI * 2); g.fill(); g.restore(); }
      else ring(g, x + 17, cy + ch / 2, 4.5, NOIR.dim, 2);
      text(g, clean(tp.label, 22), x + 32, cy + 22, { size: 16, weight: 'medium', color: tp.on ? NOIR.ink : NOIR.mute, maxW: cw - 44 });
    });
  }
  return canvas.toBuffer('image/png');
}
