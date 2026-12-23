// Gigglo emoji set "Prism": a glossy gradient tile (squircle) with a solid white glyph that floats on a soft shadow.
// The colour of a tile says what the icon is about. Everything is drawn from the shapes below on a 24x24 grid, so the
// PNGs in emoji/ can be rebuilt any time:  bun run emoji:build
// `chars` are the unicode emojis this icon replaces in the bot's messages (see emoji.mjs).
import { createCanvas, Path2D } from '@napi-rs/canvas';

/** name -> [light (top left), main, deep (bottom right)] */
export const TONES = {
  violet: ['#B79CFF', '#7C4DFF', '#47199F'],
  emerald: ['#6BF5BC', '#12BE83', '#05694C'],
  amber: ['#FFD86B', '#F79F0E', '#B2540A'],
  rose: ['#FF8A9C', '#F4365A', '#9C0F36'],
  sky: ['#86D9FF', '#2D8BFF', '#1B3DB0'],
  gold: ['#FFE69A', '#EDB012', '#94620A'],
  pink: ['#FFA8DA', '#EF4B9F', '#A0185F'],
  teal: ['#72F5E2', '#12B7A8', '#0B5F63'],
  orange: ['#FFBC74', '#FA7316', '#A32F0D'],
  slate: ['#A9B3C9', '#5F6983', '#2A3045'],
};

/* ------------------------------------------------------------------ shapes (SVG path data on the 24 grid) */
const n = (v) => +v.toFixed(2);
const circ = (x, y, r) => `M${n(x - r)} ${y}a${r} ${r} 0 1 0 ${n(2 * r)} 0a${r} ${r} 0 1 0 ${n(-2 * r)} 0z`;
const rr = (x, y, w, h, r) => `M${n(x + r)} ${y}h${n(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${n(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${n(-(w - 2 * r))}a${r} ${r} 0 0 1 ${-r} ${-r}v${n(-(h - 2 * r))}a${r} ${r} 0 0 1 ${r} ${-r}z`;
const star = (points, outer, inner, cx = 12, cy = 12, rot = -Math.PI / 2) => Array.from({ length: points * 2 }, (_, i) => {
  const r = i % 2 ? inner : outer, a = rot + (i * Math.PI) / points;
  return `${i ? 'L' : 'M'}${n(cx + r * Math.cos(a))} ${n(cy + r * Math.sin(a))}`;
}).join('') + 'Z';
const cog = (teeth, outer, inner) => {
  const at = (r, a) => `${n(12 + r * Math.cos(a))} ${n(12 + r * Math.sin(a))}`;
  const step = (Math.PI * 2) / teeth;
  return Array.from({ length: teeth }, (_, i) => {
    const a = i * step - Math.PI / 2;
    return `${i ? 'L' : 'M'}${at(inner, a - step * 0.34)}L${at(outer, a - step * 0.19)}L${at(outer, a + step * 0.19)}L${at(inner, a + step * 0.34)}`;
  }).join('') + 'Z';
};

/* ------------------------------------------------------------------ layers
 * f: white shape   s: white line (width)   soft: see-through white   cut: hole in the glyph   cuts: cut line (width) */
const f = (d) => ({ op: 'f', d });
const s = (d, w = 2.4) => ({ op: 's', d, w });
const soft = (d) => ({ op: 'soft', d });
const cut = (d) => ({ op: 'cut', d });
const cuts = (d, w = 1.8) => ({ op: 'cuts', d, w });

const icon = (key, chars, tone, ...layers) => ({ key, chars, tone, layers });
/** a colour dot: a glass bead instead of a tile */
const dot = (key, chars, tone) => ({ key, chars, tone, kind: 'dot', layers: [] });

const speaker = 'M3.6 9.3h3.2L12 5v14l-5.2-4.3H3.6z';
const lockBody = [f(rr(4.6, 10.4, 14.8, 11, 3.2)), cut(circ(12, 14.9, 1.9)), cut(rr(11.1, 15.2, 1.8, 3.6, 0.9))];
const four = (cx, cy, r) => { const k = r * 0.13; return `M${cx} ${n(cy - r)}C${n(cx + k)} ${n(cy - 3 * k)} ${n(cx + 3 * k)} ${n(cy - k)} ${n(cx + r)} ${cy}C${n(cx + 3 * k)} ${n(cy + k)} ${n(cx + k)} ${n(cy + 3 * k)} ${cx} ${n(cy + r)}C${n(cx - k)} ${n(cy + 3 * k)} ${n(cx - 3 * k)} ${n(cy + k)} ${n(cx - r)} ${cy}C${n(cx - 3 * k)} ${n(cy - k)} ${n(cx - k)} ${n(cy - 3 * k)} ${cx} ${n(cy - r)}z`; };

export const ICONS = [
  // --- status
  icon('check', ['✅', '☑'], 'emerald', s('M5 12.6l4.6 4.6L19.2 7.6', 3.6)),
  icon('cross', ['❌'], 'rose', s('M6.6 6.6l10.8 10.8M17.4 6.6L6.6 17.4', 3.6)),
  icon('warn', ['⚠'], 'amber', f('M10.2 4c.8-1.4 2.8-1.4 3.6 0l7.9 13.7c.8 1.4-.2 3.1-1.8 3.1H4.1c-1.6 0-2.6-1.7-1.8-3.1z'), cut(rr(10.7, 8.2, 2.6, 6.8, 1.3)), cut(circ(12, 17.6, 1.55))),
  icon('info', ['ℹ'], 'sky', f(circ(12, 5.4, 2.3)), f(rr(9.9, 9.4, 4.2, 11.4, 2.1))),
  icon('ban', ['🚫', '⛔'], 'rose', s(circ(12, 12, 8.2), 3), s('M6.4 6.4l11.2 11.2', 3)),
  icon('halt', ['🛑'], 'rose', f('M8.3 2.8h7.4l5.5 5.5v7.4l-5.5 5.5H8.3l-5.5-5.5V8.3z'), cut(rr(6.8, 10.5, 10.4, 3, 1.5))),
  dot('dot_green', ['🟢'], 'emerald'),
  dot('dot_yellow', ['🟡'], 'amber'),
  dot('dot_red', ['🔴'], 'rose'),
  dot('dot_blue', ['🔵'], 'sky'),
  icon('plus', ['➕'], 'emerald', s('M12 4.8v14.4M4.8 12h14.4', 3.8)),
  icon('minus', ['➖'], 'rose', s('M5 12h14', 4)),
  // --- security / moderation
  icon('lock', ['🔒', '🔐'], 'gold', s('M7.8 11V8a4.2 4.2 0 0 1 8.4 0v3', 2.6), ...lockBody),
  icon('unlock', ['🔓'], 'gold', s('M7.8 11V7.2a4.2 4.2 0 0 1 8.2-1.3', 2.6), ...lockBody),
  icon('shield', ['🛡'], 'violet', f('M12 2.4l8.2 3.2v5.8c0 5-3.4 8.7-8.2 10.4-4.8-1.7-8.2-5.4-8.2-10.4V5.6z'), cuts('M8 11.9l2.8 2.8 5.2-5.4', 2.6)),
  icon('siren', ['🚨'], 'rose', f('M6.4 17v-5.2a5.6 5.6 0 0 1 11.2 0V17z'), f(rr(4, 17.6, 16, 3.8, 1.6)), s('M12 2.6v1.6M4.2 5.6l1.5 1.4M19.8 5.6L18.3 7', 2.2), cuts('M9.1 12a2.9 2.9 0 0 1 2.9-2.9', 1.7)),
  icon('key', ['🔑'], 'gold', s(circ(8, 15.6, 4.1), 3), s('M11.2 12.4L20 3.6M16.6 7l3 3M14 9.6l2 2', 2.8)),
  icon('eye', ['👁'], 'slate', f('M1.8 12S5.4 4.8 12 4.8 22.2 12 22.2 12 18.6 19.2 12 19.2 1.8 12 1.8 12z'), cut(circ(12, 12, 4.4)), f(circ(12, 12, 2.6))),
  icon('bug', ['🐛'], 'emerald', f('M7.4 11.2a4.6 4.6 0 0 1 9.2 0v4.2a4.6 4.6 0 0 1-9.2 0z'), f('M8.8 6.4a3.2 3.2 0 0 1 6.4 0z'), s('M7.4 12.2H3.8M16.6 12.2h3.6M8 16.8l-3 2.6M16 16.8l3 2.6M8 9.2L5.4 6.6M16 9.2l2.6-2.6', 2), cuts('M12 10.8v8.6', 1.4)),
  // --- time
  icon('hourglass', ['⏳', '⌛'], 'amber', soft('M6.8 4h10.4v2.4c0 2.4-1.5 3.9-3.3 5.6 1.8 1.7 3.3 3.2 3.3 5.6V20H6.8v-2.4c0-2.4 1.5-3.9 3.3-5.6-1.8-1.7-3.3-3.2-3.3-5.6z'), f('M8.6 7.4h6.8c-.5 1.7-2 2.8-3.4 4.1-1.4-1.3-2.9-2.4-3.4-4.1z'), f('M8.4 19.4c.4-2.3 2-3.3 3.6-3.9 1.6.6 3.2 1.6 3.6 3.9z'), s('M5.6 3.4h12.8M5.6 20.6h12.8', 2.8)),
  icon('alarm', ['⏰'], 'amber', f(circ(12, 13.2, 8.2)), cuts('M12 8.8v4.6l3 1.9', 2.2), s('M3.4 6.2L7 3.2M20.6 6.2L17 3.2', 2.8)),
  icon('stopwatch', ['⏱'], 'amber', f(circ(12, 13.6, 7.9)), f(rr(9.2, 1.9, 5.6, 2.8, 1.1)), s('M12 4v2.4M18.2 7.2l1.6-1.6', 2.2), cuts('M12 13.8l3.4-3.4', 2.4), cut(circ(12, 13.8, 1.7))),
  // --- fun / rewards
  icon('boom', ['💥'], 'orange', f(star(10, 10.6, 6, 12, 12, -1.4)), cut(star(10, 5.4, 3, 12, 12, -1.1)), f(circ(12, 12, 1.9))),
  icon('rocket', ['🚀'], 'sky', f('M12 1.8c3.7 2.5 5.4 6.3 5.4 10.6L15.6 16H8.4l-1.8-3.6C6.6 8.1 8.3 4.3 12 1.8z'), cut(circ(12, 9.2, 2.3)), f('M6.6 11.6l-3 3.4v4l4.2-2.5zM17.4 11.6l3 3.4v4l-4.2-2.5z'), soft('M9.3 17.4h5.4L12 22.8z')),
  icon('party', ['🎉'], 'pink', f('M2.8 21.2L7.6 8.2l8.2 8.2z'), cuts('M5.8 13.2l5 5M9 10.4l4.8 4.8', 1.2), s('M13.4 3.2c1.2 1.4 1.2 2.8 0 4.2M17 11c1.4-1.2 2.8-1.2 4.2 0M17.2 6.8l2.6-2.6', 2.1), f(circ(8.6, 3.8, 1.4)), f(circ(20.4, 16.4, 1.4))),
  icon('trophy', ['🏆'], 'gold', f('M6.8 3h10.4v6.2a5.2 5.2 0 0 1-10.4 0z'), s('M7 5.6H4.2v1.2a3.8 3.8 0 0 0 3.6 3.8M17 5.6h2.8v1.2a3.8 3.8 0 0 1-3.6 3.8', 2.1), f(rr(10.7, 13.6, 2.6, 4.6, 0.6)), f(rr(6.8, 17.6, 10.4, 3.6, 1.4)), cut(star(5, 2.9, 1.3, 12, 8.2))),
  icon('sparkles', ['✨'], 'violet', f(four(10, 11.4, 8.8)), f(four(18.6, 18, 4.2)), f(circ(19.2, 4.8, 1.8))),
  icon('gift', ['🎁'], 'pink', f(rr(3, 8, 18, 4.6, 1.4)), f(rr(4.6, 13.4, 14.8, 8, 1.8)), cut(rr(10.7, 8, 2.6, 13.4, 0.1)), s('M12 7.4C8.8 7.2 6.9 6 6.9 4.6S9.6 1.8 12 7.4c2.4-5.6 5.1-4.2 5.1-2.8s-1.9 2.6-5.1 2.8z', 2)),
  icon('crown', ['👑'], 'gold', f('M3.4 16.8L2.4 7.4l5.4 3.8L12 4.4l4.2 6.8 5.4-3.8-1 9.4z'), f(rr(3.4, 18.4, 17.2, 3, 1.4)), f(circ(2.6, 6.8, 1.6)), f(circ(12, 3.8, 1.8)), f(circ(21.4, 6.8, 1.6))),
  icon('star', ['⭐', '🌟'], 'gold', f(star(5, 10, 4.8, 12, 12.6)), s(star(5, 10, 4.8, 12, 12.6), 1.6)),
  icon('fire', ['🔥'], 'orange', f('M11.8 1.8c1.4 4.4 7.3 6.8 7.3 12.9a7.1 7.1 0 0 1-14.2 0c0-2.6 1.2-4.6 2.6-5.9.1 2.4 1.200 3.6 2.500 3.6-.8-4.1-.5-7.7 1.8-10.6z'), cut('M12.2 12.6c.5 2.3 3.1 3.3 3.1 5.6a3.1 3.1 0 0 1-6.2 0c0-2.200 2.600-3.200 3.100-5.6z')),
  icon('bolt', ['⚡'], 'amber', f('M14 1.6L4.2 13.6h6.2L9.4 22.4l10.4-13h-6.4z')),
  icon('bomb', ['💣'], 'slate', f(circ(10.4, 14.2, 7.4)), f('M13 7l2-2 4 4-2 2z'), s('M17.200 6.800c.8-1.700 2-2.400 3.400-1.800', 1.8), f(four(20.8, 2.9, 2.6)), cuts('M6.4 13.4a4.200 4.200 0 0 1 3.200-3.200', 1.7)),
  icon('gem', ['💎'], 'sky', f('M6.4 3.8h11.200L22.400 9.6 12 21.600 1.600 9.600z'), cuts('M1.600 9.600h20.800M8.4 9.600L12 21M15.600 9.600L12 21M8.4 9.600L10 3.800M15.600 9.600L14 3.800', 1.1)),
  icon('coin', ['💰'], 'gold', f(circ(12, 12, 9.8)), cuts('M14.900 9c-.6-1.1-1.600-1.700-2.900-1.700-1.700 0-2.900.9-2.900 2.300 0 3.100 5.900 1.700 5.900 4.800 0 1.400-1.300 2.400-3 2.400-1.400 0-2.500-.6-3.100-1.800M12 5v14', 2)),
  icon('ticket', ['🎫'], 'violet', f('M2.400 7.800a2.600 2.600 0 0 1 2.600-2.600h14a2.600 2.600 0 0 1 2.600 2.600v1.800a2.400 2.400 0 0 0 0 4.800v1.800a2.600 2.600 0 0 1-2.600 2.600H5a2.600 2.600 0 0 1-2.600-2.600v-1.800a2.400 2.400 0 0 0 0-4.800z'), cuts('M14.8 7.400v1.6M14.800 11.200v1.6M14.800 15v1.600', 1.7), cut(star(5, 3, 1.400, 9, 12.100))),
  icon('robot', ['🤖'], 'teal', f(rr(4.400, 7.800, 15.200, 12.800, 4.200)), s('M12 8V4.400', 2.200), f(circ(12, 3.600, 1.900)), f(rr(1.400, 11.400, 2, 5.400, 1)), f(rr(20.600, 11.400, 2, 5.400, 1)), cut(circ(8.900, 12.900, 1.900)), cut(circ(15.100, 12.900, 1.900)), cut(rr(8.800, 16.400, 6.400, 1.800, 0.900))),
  // --- music
  icon('note', ['🎵'], 'violet', f(circ(6.600, 18, 3.400)), f(circ(17.200, 15.800, 3.400)), s('M9 17.800V6.600M19.600 15.600V4.400', 2.200), f('M7.900 4.800l12.800-2.800v4.200L7.900 9z')),
  icon('headphones', ['🎧'], 'violet', s('M4.200 15v-3a7.800 7.800 0 0 1 15.600 0v3', 2.800), f(rr(2.400, 13, 6, 8.400, 2.600)), f(rr(15.600, 13, 6, 8.400, 2.600))),
  icon('volume', ['🔊'], 'violet', f(speaker), s(speaker, 1.500), s('M15.400 8.800a4.400 4.400 0 0 1 0 6.400M18.400 6a8.400 8.400 0 0 1 0 12', 2.300)),
  icon('mute', ['🔇'], 'slate', f(speaker), s(speaker, 1.500), s('M15.400 9.200l5.600 5.600M21 9.200l-5.600 5.600', 2.500)),
  icon('mic', ['🎙'], 'violet', f(rr(8.400, 2, 7.200, 12.800, 3.600)), s('M5.200 11a6.800 6.800 0 0 0 13.600 0M12 18v3M8.200 21.400h7.600', 2.300)),
  icon('stop', ['⏹'], 'rose', f(rr(5.600, 5.600, 12.800, 12.800, 3))),
  icon('pause', ['⏸'], 'violet', f(rr(5.800, 4.800, 4.600, 14.400, 1.700)), f(rr(13.600, 4.800, 4.600, 14.400, 1.700))),
  icon('skip', ['⏭'], 'violet', f('M5.200 6l9 6-9 6z'), s('M5.200 6l9 6-9 6z', 2.200), f(rr(16.200, 4.800, 3.400, 14.400, 1.400))),
  icon('shuffle', ['🔀'], 'violet', s('M2.800 7h3c5.200 0 5.600 10 10.800 10h3.600M2.800 17h3c1.700 0 3-1.1 4-2.7M13.800 9.400C14.800 7.900 15.900 7 17 7h3', 2.400), s('M17.600 3.800L21 7l-3.400 3.200M17.600 13.800L21 17l-3.400 3.200', 2.400)),
  icon('loop', ['🔁'], 'violet', s('M4 11.200V9.800A3.800 3.800 0 0 1 7.800 6H19M16.200 2.800L19.600 6l-3.4 3.200M20 12.800v1.4a3.800 3.800 0 0 1-3.800 3.8H5M7.800 14.800L4.400 18l3.400 3.2', 2.500)),
  // --- everyday
  icon('search', ['🔎', '🔍'], 'sky', soft(circ(10.400, 10.400, 6.200)), s(circ(10.400, 10.400, 6.400), 2.800), s('M15.400 15.400L20 20', 3.800), cuts('M7.400 10a3.200 3.200 0 0 1 2.600-2.600', 1.500)),
  icon('memo', ['📝'], 'violet', f('M6 2.400h8.800L20.600 8.200V19a2.600 2.600 0 0 1-2.6 2.600H6A2.600 2.600 0 0 1 3.400 19V5A2.600 2.600 0 0 1 6 2.400z'), cuts('M7.600 12.200h8.800M7.600 16.200h6M7.600 8.200h3.400', 1.900)),
  icon('pencil', ['✏'], 'amber', f('M3 21l1.3-5.600L15.500 4.2a2.4 2.400 0 0 1 3.400 0l.9.9a2.4 2.400 0 0 1 0 3.4L8.600 19.7z'), cuts('M13.600 6.100l4.300 4.300M4.600 15.600l3.8 3.800', 1.400)),
  icon('list', ['📜', '📋'], 'violet', s('M9.400 6h11M9.400 12h11M9.400 18h7', 2.800), f(circ(4.300, 6, 1.900)), f(circ(4.300, 12, 1.900)), f(circ(4.300, 18, 1.900))),
  icon('chart', ['📊'], 'sky', f(rr(3.200, 11.400, 4.600, 10, 1.800)), f(rr(9.700, 2.800, 4.600, 18.600, 1.800)), f(rr(16.200, 7.600, 4.600, 13.800, 1.800))),
  icon('home', ['🏠'], 'violet', f('M10.700 2.800a2 2 0 0 1 2.600 0l7.6 6.500a2 2 0 0 1 .7 1.500V19.4a2 2 0 0 1-2 2H4.400a2 2 0 0 1-2-2v-8.6a2 2 0 0 1 .7-1.500z'), cut(rr(9.400, 13.600, 5.200, 7.8, 1.400))),
  icon('link', ['🔗'], 'sky', s('M10 14a4.200 4.200 0 0 0 5.900 0l3.2-3.2a4.200 4.200 0 0 0-5.900-5.900l-1.1 1.1M14 10a4.200 4.200 0 0 0-5.900 0l-3.2 3.2a4.200 4.200 0 0 0 5.900 5.9l1.100-1.1', 2.900)),
  icon('gear', ['⚙'], 'slate', f(cog(8, 10.600, 7.800)), s(cog(8, 10.200, 7.800), 1), cut(circ(12, 12, 3.600))),
  icon('pin', ['📌'], 'rose', f('M8 2.400h8a1.200 1.200 0 0 1 0 2.400h-.6l.6 5.600 3 3.200c.5.600.1 1.6-.7 1.6H5.700c-.8 0-1.200-1-.7-1.6l3-3.2.6-5.600H8a1.200 1.200 0 0 1 0-2.400z'), s('M12 16v5.600', 2.400)),
  icon('folder', ['📁', '📂'], 'amber', soft('M2.600 6.400a2.400 2.400 0 0 1 2.4-2.4h4.200l2.4 2.400H19a2.400 2.400 0 0 1 2.4 2.4V11H2.600z'), f(rr(2.600, 9, 18.800, 11.600, 2.600))),
  icon('clip', ['📎'], 'slate', s('M19.400 11.400l-6.8 6.800a4.400 4.400 0 0 1-6.200-6.2l7.5-7.5a2.900 2.900 0 0 1 4.100 4.100l-7.4 7.4a1.400 1.400 0 0 1-2-2l6.700-6.7', 2.400)),
  icon('users', ['👥', '👤'], 'teal', soft(circ(16.800, 8.200, 3.200)), soft('M15.400 13.400c3.900-.4 7 2.2 7 6.200h-4.8c-.1-2.6-.9-4.700-2.2-6.200z'), f(circ(9, 7.600, 4.200)), f('M2 20.800c0-4.4 3.100-7 7-7s7 2.600 7 7z')),
  icon('broom', ['🧹'], 'amber', s('M20.600 3.400l-7.400 7.400', 2.800), f('M9.200 8.200l6.6 6.6-3 6.800c-4.2.4-9.2-1.8-10.4-4.8z'), cuts('M6.600 15.400l3.2 3.2M9.600 13.200l3 3', 1.300)),
];

export const SIZE = 128;
const BIG = 512; // drawn four times larger and scaled down, so the edges stay crisp

/** A squircle (rounder and softer than a rounded rectangle). */
function squircle(c, cx, cy, r, power = 4.6) {
  c.beginPath();
  for (let i = 0; i <= 360; i++) {
    const a = (i * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
    const x = cx + r * Math.sign(co) * Math.abs(co) ** (2 / power), y = cy + r * Math.sign(si) * Math.abs(si) ** (2 / power);
    i ? c.lineTo(x, y) : c.moveTo(x, y);
  }
  c.closePath();
}
const gradient = (c, x0, y0, x1, y1, stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach(([at, col]) => g.addColorStop(at, col)); return g; };
const radial = (c, x, y, r0, r1, stops) => { const g = c.createRadialGradient(x, y, r0, x, y, r1); stops.forEach(([at, col]) => g.addColorStop(at, col)); return g; };

function tile(c, [light, main, deep]) {
  squircle(c, 256, 256, 250);
  c.fillStyle = gradient(c, 60, 20, 452, 492, [[0, light], [0.48, main], [1, deep]]); c.fill();
  c.save(); c.clip();
  c.fillStyle = radial(c, 120, 60, 0, 380, [[0, 'rgba(255,255,255,.34)'], [1, 'rgba(255,255,255,0)']]); c.fillRect(0, 0, BIG, BIG);
  // the sheen: a soft glass highlight over the upper half
  c.beginPath(); c.ellipse(256, -70, 420, 300, 0, 0, Math.PI * 2);
  c.fillStyle = gradient(c, 0, 0, 0, 240, [[0, 'rgba(255,255,255,.26)'], [1, 'rgba(255,255,255,.04)']]); c.fill();
  c.restore();
  // the rim: lit from above
  squircle(c, 256, 256, 243);
  c.lineWidth = 12; c.strokeStyle = gradient(c, 0, 6, 0, 506, [[0, 'rgba(255,255,255,.75)'], [0.42, 'rgba(255,255,255,.10)'], [1, 'rgba(255,255,255,.30)']]); c.stroke();
}

/** A glass bead for the colour dots. */
function bead(c, [light, main, deep]) {
  c.save();
  c.shadowColor = main; c.shadowBlur = 56;
  c.beginPath(); c.arc(256, 256, 176, 0, Math.PI * 2); c.fillStyle = main; c.fill();
  c.restore();
  c.beginPath(); c.arc(256, 256, 176, 0, Math.PI * 2);
  c.fillStyle = radial(c, 200, 178, 10, 290, [[0, light], [0.5, main], [1, deep]]); c.fill();
  c.lineWidth = 9; c.strokeStyle = 'rgba(255,255,255,.34)'; c.stroke();
  c.beginPath(); c.ellipse(214, 168, 76, 44, -0.6, 0, Math.PI * 2);
  c.fillStyle = gradient(c, 190, 130, 240, 220, [[0, 'rgba(255,255,255,.85)'], [1, 'rgba(255,255,255,0)']]); c.fill();
}

/** The glyph on its own layer, so holes show the tile behind and the whole shape casts one shadow. */
function glyph(layers) {
  const cv = createCanvas(BIG, BIG), c = cv.getContext('2d');
  const unit = 14.4; // 24 grid -> a 346px box in the middle
  c.translate(256 - 12 * unit, 256 - 12 * unit); c.scale(unit, unit);
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const { op, d, w } of layers) {
    const p = new Path2D(d);
    c.globalCompositeOperation = op === 'cut' || op === 'cuts' ? 'destination-out' : 'source-over';
    c.fillStyle = c.strokeStyle = op === 'soft' ? 'rgba(255,255,255,.46)' : '#fff';
    if (op === 's' || op === 'cuts') { c.lineWidth = w; c.stroke(p); } else c.fill(p);
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-atop'; // a faint shading towards the bottom gives the glyph some body
  c.fillStyle = gradient(c, 0, 90, 0, 430, [[0, 'rgba(255,255,255,0)'], [1, 'rgba(120,110,190,.16)']]); c.fillRect(0, 0, BIG, BIG);
  return cv;
}

/** Draw one icon and return its PNG bytes (128x128, transparent corners). */
export function render(ic) {
  const big = createCanvas(BIG, BIG), c = big.getContext('2d');
  const tone = TONES[ic.tone];
  if (ic.kind === 'dot') bead(c, tone);
  else {
    tile(c, tone);
    c.save();
    c.shadowColor = `${tone[2]}D0`; c.shadowBlur = 30; c.shadowOffsetY = 16;
    c.drawImage(glyph(ic.layers), 0, 0);
    c.restore();
  }
  const out = createCanvas(SIZE, SIZE), o = out.getContext('2d');
  o.imageSmoothingEnabled = true; o.imageSmoothingQuality = 'high';
  o.drawImage(big, 0, 0, SIZE, SIZE);
  return out.toBuffer('image/png');
}
