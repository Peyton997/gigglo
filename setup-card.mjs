// Banner images for AI Server Setup: the hero on the /help page and /setup hub, the structure preview (roles in their own colours and
// the categories with their channels) and the "your server is ready" card. Same flat Noir look as the other cards (solid fills,
// hairlines, lime accent, no emoji inside the picture). Every word arrives already translated, so this file knows no languages.
import { createCanvas } from '@napi-rs/canvas';
import { ensureFonts, kit } from './voice-card.mjs';

const { rr, box, hline, text, rgba, NOIR, noirBackdrop, themeOf } = kit;
const ACCENT = '#C8F135';
export const SETUP_CARD = { W: 1200, hero: 372, plan: 650 };

const clean = (s, n) => { const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(); return Array.from(t).length > n ? `${Array.from(t).slice(0, n - 1).join('')}…` : t; };
const hexOk = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#8B8B93');

/* ------------------------------ glyphs (centred on cx, cy) ------------------------------ */
const glyph = {
  text(g, cx, cy, c) { text(g, '#', cx, cy + 7, { size: 20, weight: 'bold', color: c, align: 'center' }); },
  voice(g, cx, cy, c) {
    g.save(); g.fillStyle = c; g.strokeStyle = c; g.lineWidth = 2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx - 8, cy - 3.5); g.lineTo(cx - 3.5, cy - 3.5); g.lineTo(cx + 2, cy - 8); g.lineTo(cx + 2, cy + 8); g.lineTo(cx - 3.5, cy + 3.5); g.lineTo(cx - 8, cy + 3.5); g.closePath(); g.fill();
    g.beginPath(); g.arc(cx + 2, cy, 5.5, -0.9, 0.9); g.stroke();
    g.beginPath(); g.arc(cx + 2, cy, 9, -0.8, 0.8); g.stroke();
    g.restore();
  },
  lock(g, cx, cy, c, s = 1) {
    g.save(); g.fillStyle = c; g.strokeStyle = c; g.lineWidth = 2.4 * s;
    rr(g, cx - 6 * s, cy - 1 * s, 12 * s, 9 * s, 2 * s); g.fill();
    g.beginPath(); g.arc(cx, cy - 1 * s, 4 * s, Math.PI, 0); g.stroke();
    g.restore();
  },
  check(g, cx, cy, c, w = 5) {
    g.save(); g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(cx - 13, cy + 1); g.lineTo(cx - 4, cy + 10); g.lineTo(cx + 14, cy - 10); g.stroke(); g.restore();
  },
};

function frame(g, W, H, glow) {
  const th = { ...themeOf('lime'), a: ACCENT };
  g.save(); rr(g, 0, 0, W, H, 36); g.clip();
  noirBackdrop(g, W, H, th, glow);
  g.restore();
  box(g, 1, 1, W - 2, H - 2, { r: 36, stroke: NOIR.line, line: 2 });
}
const tag = (g, d, W) => { if (d.tag) text(g, clean(d.tag, 24).toLocaleUpperCase(), W - 64, 96, { size: 18, weight: 'bold', color: NOIR.dim, align: 'right', track: 3, maxW: 400 }); };

/* ------------------------------ hero: /help page and the /setup hub ------------------------------ */
function hero(g, d) {
  const { W, hero: H } = SETUP_CARD;
  frame(g, W, H, { x: 1000, y: 80, r: 640, alpha: 0.1 });
  text(g, clean(d.kicker, 28), 64, 84, { size: 22, weight: 'bold', color: ACCENT, track: 6, maxW: 520 });
  text(g, clean(d.headline, 30), 64, 158, { size: 62, weight: 'bold', color: NOIR.ink, track: -1, maxW: 720 });
  text(g, clean(d.sub, 70), 64, 204, { size: 25, weight: 'medium', color: NOIR.mute, maxW: 720 });

  // a tiny mock of what comes out: a few channel rows, the last one just appearing
  const px = 836, py = 52, pw = 300, ph = 190;
  box(g, px, py, pw, ph, { r: 24, fill: NOIR.top, stroke: NOIR.line, line: 2 });
  const rows = [['text', 'welcome', 1], ['text', 'rules', 1], ['text', 'general', 1], ['voice', 'lounge', 1], ['text', 'support', 0.45]];
  rows.forEach(([kind, name, a], k) => {
    const y = py + 40 + k * 32;
    g.save(); g.globalAlpha = a; glyph[kind](g, px + 34, y, k === 4 ? ACCENT : NOIR.mute);
    text(g, name, px + 56, y + 7, { size: 20, weight: 'medium', color: k === 4 ? ACCENT : NOIR.ink, maxW: 150 });
    if (k < 4) { g.fillStyle = rgba(ACCENT, 0.9); rr(g, px + pw - 52, y - 4, 22, 8, 4); g.fill(); } else { g.fillStyle = rgba(ACCENT, 0.35); rr(g, px + pw - 52, y - 4, 10, 8, 4); g.fill(); }
    g.restore();
  });

  const steps = (d.steps || []).slice(0, 3);
  const tw = 340; const tg = 26; const ty = 264; const th2 = 74;
  steps.forEach((s, k) => {
    const x = 64 + k * (tw + tg);
    box(g, x, ty, tw, th2, { r: 22, fill: NOIR.top, stroke: NOIR.line, line: 2 });
    g.save(); g.beginPath(); g.arc(x + 40, ty + th2 / 2, 20, 0, Math.PI * 2); g.fillStyle = rgba(ACCENT, 0.12); g.fill(); g.restore();
    text(g, String(k + 1), x + 40, ty + th2 / 2 + 9, { size: 26, weight: 'black', color: ACCENT, align: 'center' });
    text(g, clean(s.title, 20).toLocaleUpperCase(), x + 74, ty + 33, { size: 20, weight: 'bold', color: NOIR.ink, track: 3, maxW: tw - 94 });
    text(g, clean(s.sub, 36), x + 74, ty + 58, { size: 16, weight: 'medium', color: NOIR.mute, maxW: tw - 94 });
  });
}

/* ------------------------------ plan preview ------------------------------ */
function plan(g, d) {
  const { W, plan: H } = SETUP_CARD;
  frame(g, W, H, { x: 230, y: 120, r: 700, alpha: 0.1 });
  text(g, clean(d.kicker, 30), 64, 90, { size: 22, weight: 'bold', color: ACCENT, track: 6, maxW: 520 });
  tag(g, d, W);
  text(g, clean(d.headline, 34), 64, 158, { size: 56, weight: 'bold', color: NOIR.ink, track: -1, maxW: W - 128 });
  text(g, clean(d.sub, 96), 64, 200, { size: 24, weight: 'medium', color: NOIR.mute, maxW: W - 128 });
  hline(g, 64, W - 64, 232, NOIR.line, 2);

  const top = 258;
  // roles
  const lx = 64, lw = 300;
  text(g, clean(d.rolesLabel, 16).toLocaleUpperCase(), lx, top + 8, { size: 16, weight: 'bold', color: ACCENT, track: 4 });
  const roles = (d.roles || []).slice(0, 9);
  roles.forEach((r, k) => {
    const y = top + 46 + k * 31;
    const c = hexOk(r.color);
    g.save(); g.beginPath(); g.arc(lx + 12, y - 7, 9, 0, Math.PI * 2); g.fillStyle = r.color ? c : '#3A3A41'; g.fill(); g.restore();
    text(g, clean(r.name, 22), lx + 34, y, { size: 21, weight: 'medium', color: r.color ? NOIR.ink : NOIR.mute, maxW: lw - 40 });
  });
  if (d.rolesMore > 0) text(g, `+${d.rolesMore} ${clean(d.moreLabel, 10)}`, lx + 34, top + 46 + roles.length * 31, { size: 18, weight: 'medium', color: NOIR.dim });

  // divider
  g.fillStyle = NOIR.line; g.fillRect(396, top - 8, 2, 296);

  // categories
  const cats = (d.cats || []).slice(0, 4);
  const cw = 168, cg = 20, cx0 = 430;
  text(g, clean(d.channelsLabel, 16).toLocaleUpperCase(), cx0, top + 8, { size: 16, weight: 'bold', color: ACCENT, track: 4 });
  cats.forEach((c, k) => {
    const x = cx0 + k * (cw + cg);
    let nameW = text(g, clean(c.name, 16).toLocaleUpperCase(), x, top + 44, { size: 16, weight: 'bold', color: NOIR.ink, track: 2, maxW: cw - (c.locked ? 24 : 0) });
    if (c.locked) glyph.lock(g, x + Math.min(nameW, cw - 24) + 14, top + 33, NOIR.mute, 0.9);
    hline(g, x, x + cw, top + 56, NOIR.line, 2);
    const shown = (c.channels || []).slice(0, 7);
    shown.forEach((h, j) => {
      const y = top + 86 + j * 30;
      glyph[h.voice ? 'voice' : 'text'](g, x + 10, y - 6, h.locked ? NOIR.dim : NOIR.mute);
      text(g, clean(h.name, 22), x + 30, y, { size: 19, weight: 'medium', color: h.locked ? NOIR.mute : NOIR.ink, maxW: cw - 34 });
    });
    if (c.more > 0) text(g, `+${c.more} ${clean(d.moreLabel, 10)}`, x + 30, top + 86 + shown.length * 30, { size: 17, weight: 'medium', color: NOIR.dim });
  });
  if (d.catsMore > 0) text(g, `+${d.catsMore} ${clean(d.moreCatsLabel, 22)}`, W - 64, top + 8, { size: 17, weight: 'medium', color: NOIR.dim, align: 'right', maxW: 260 });

  tiles(g, d.tiles, 562, 64, W - 128, 70);
}

/** A row of compact number tiles. */
function tiles(g, list, y, x0, totalW, h) {
  const items = (list || []).slice(0, 6);
  if (!items.length) return;
  const gap = 14; const w = Math.floor((totalW - gap * (items.length - 1)) / items.length);
  items.forEach((t, k) => {
    const x = x0 + k * (w + gap);
    const on = Number(t.count) > 0;
    box(g, x, y, w, h, { r: 20, fill: on ? rgba(ACCENT, 0.07) : '#101013', stroke: on ? rgba(ACCENT, 0.7) : NOIR.line, line: on ? 2.5 : 2 });
    text(g, String(Math.max(0, Math.round(Number(t.count) || 0))), x + 22, y + 48, { size: 40, weight: 'black', color: on ? NOIR.ink : NOIR.dim, track: -1 });
    text(g, clean(t.label, 14).toLocaleUpperCase(), x + w - 18, y + 43, { size: 14, weight: 'bold', color: on ? ACCENT : NOIR.mute, track: 2.5, align: 'right', maxW: w - 90 });
  });
}

/* ------------------------------ done ------------------------------ */
function done(g, d) {
  const { W, hero: H } = SETUP_CARD;
  frame(g, W, H, { x: 980, y: 100, r: 640, alpha: 0.12 });
  text(g, clean(d.kicker, 28), 64, 84, { size: 22, weight: 'bold', color: ACCENT, track: 6, maxW: 520 });
  tag(g, d, W);
  text(g, clean(d.headline, 30), 64, 158, { size: 62, weight: 'bold', color: NOIR.ink, track: -1, maxW: 760 });
  text(g, clean(d.sub, 74), 64, 204, { size: 25, weight: 'medium', color: NOIR.mute, maxW: 760 });
  // big check badge
  const cx = 1008, cy = 142;
  g.save(); g.beginPath(); g.arc(cx, cy, 70, 0, Math.PI * 2); g.fillStyle = rgba(ACCENT, 0.08); g.fill(); g.lineWidth = 3; g.strokeStyle = rgba(ACCENT, 0.6); g.stroke(); g.restore();
  glyph.check(g, cx, cy, ACCENT, 9);
  tiles(g, d.tiles, 262, 64, W - 128, 74);
}

/**
 * @param {object} d
 * @param {'hero'|'plan'|'done'} d.mode
 * @param {string} d.kicker  small label
 * @param {string} d.headline
 * @param {string} d.sub
 * @param {string} [d.tag]  small grey label top right (e.g. the template name)
 * hero:  d.steps = [{title, sub} x3]
 * plan:  d.roles = [{name, color}], d.rolesMore, d.cats = [{name, locked, channels:[{name, voice, locked}], more}], d.catsMore, d.tiles = [{label, count}],
 *        d.rolesLabel, d.channelsLabel, d.moreLabel, d.moreCatsLabel
 * done:  d.tiles
 * @returns {Promise<Buffer>} PNG
 */
export async function drawSetupCard(d) {
  await ensureFonts();
  const { W, hero: HH, plan: HP } = SETUP_CARD;
  const H = d.mode === 'plan' ? HP : HH;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  if (d.mode === 'plan') plan(g, d); else if (d.mode === 'done') done(g, d); else hero(g, d);
  return canvas.toBuffer('image/png');
}

/** The numbers and lists the plan card shows, from a validated plan and the translated labels. */
export function planCardData(plan, stats, L) {
  const lockedOf = (c, h) => {
    const priv = (h.access === 'private') || (h.access === 'inherit' && c.access === 'private');
    return priv;
  };
  const cats = plan.categories.map((c) => ({
    name: c.loose ? L.noCategory : c.name, locked: c.access === 'private',
    channels: c.channels.map((h) => ({ name: h.type === 'voice' || h.type === 'stage' ? h.name : h.name.toLowerCase(), voice: h.type === 'voice' || h.type === 'stage', locked: lockedOf(c, h) })),
  })).map((c) => ({ ...c, more: Math.max(0, c.channels.length - 7) }));
  return {
    roles: plan.roles.slice(0, 9).map((r) => ({ name: r.name, color: r.color })), rolesMore: Math.max(0, plan.roles.length - 9),
    cats: cats.slice(0, 4), catsMore: Math.max(0, cats.length - 4),
    rolesLabel: L.roles, channelsLabel: L.channels, moreLabel: L.more, moreCatsLabel: L.moreCats,
    tiles: [
      { label: L.roles, count: stats.roles }, { label: L.categories, count: stats.categories }, { label: L.channels, count: stats.channels },
      { label: L.posts, count: stats.posts }, { label: L.features, count: stats.features.length },
    ],
  };
}
