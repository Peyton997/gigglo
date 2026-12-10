// Gigglo emoji set, Noir style: a dark disc with a hairline ring and a flat, single-colour glyph (status icons are
// the reverse: a solid coloured disc with a dark glyph). Everything is drawn from the SVG paths below on a 24x24 grid,
// so the PNGs in emoji/ can be rebuilt any time:  bun run emoji:build
// `chars` are the unicode emojis this icon replaces in the bot's messages (see emoji.mjs).
import { createCanvas, Path2D } from '@napi-rs/canvas';

export const PALETTE = {
  disc: '#131317', ring: '#2A2A2F', ink: '#F4F4F0', dark: '#0A0A0B',
  green: '#3DDC84', red: '#FF5A5F', amber: '#FFB547', blue: '#5AA9FF', gold: '#F5C451', orange: '#FF8A3D',
  violet: '#A78BFA', pink: '#FF7AB6', teal: '#2DD4BF', grey: '#9A9AA3',
};
const P = PALETTE;

const star = (n, outer, inner, cx = 12, cy = 12.5, rot = -Math.PI / 2) => {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? inner : outer, a = rot + (i * Math.PI) / n;
    d += `${i ? 'L' : 'M'}${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  }
  return d + 'Z';
};

// kind: 'status' = solid disc + dark glyph; 'line' (default) = dark disc + coloured strokes; 'dot' = a colour dot
export const ICONS = [
  // --- status
  { key: 'check', chars: ['✅', '☑'], color: P.green, kind: 'status', paths: ['M7 12.5l3.5 3.5L17.5 8.5'] },
  { key: 'cross', chars: ['❌'], color: P.red, kind: 'status', paths: ['M8 8l8 8M16 8l-8 8'] },
  { key: 'warn', chars: ['⚠'], color: P.amber, kind: 'status', paths: ['M12 7v6.5', 'M12 16.8v.2'] },
  { key: 'info', chars: ['ℹ'], color: P.blue, kind: 'status', paths: ['M12 11v5.5', 'M12 7.8v.2'] },
  { key: 'ban', chars: ['🚫', '⛔'], color: P.red, kind: 'status', paths: ['M12 5.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z', 'M7.4 16.6L16.6 7.4'] },
  { key: 'halt', chars: ['🛑'], color: P.red, kind: 'status', paths: ['M9 5.5h6L18.5 9v6L15 18.5H9L5.5 15V9z'] },
  { key: 'dot_green', chars: ['🟢'], color: P.green, kind: 'dot' },
  { key: 'dot_yellow', chars: ['🟡'], color: P.amber, kind: 'dot' },
  { key: 'dot_red', chars: ['🔴'], color: P.red, kind: 'dot' },
  { key: 'dot_blue', chars: ['🔵'], color: P.blue, kind: 'dot' },
  { key: 'plus', chars: ['➕'], color: P.green, kind: 'status', paths: ['M12 7v10M7 12h10'] },
  { key: 'minus', chars: ['➖'], color: P.red, kind: 'status', paths: ['M7 12h10'] },
  // --- security / moderation
  { key: 'lock', chars: ['🔒', '🔐'], color: P.gold, paths: ['M7 11h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3', 'M12 14.5v2'] },
  { key: 'unlock', chars: ['🔓'], color: P.gold, paths: ['M7 11h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z', 'M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2', 'M12 14.5v2'] },
  { key: 'shield', chars: ['🛡'], color: P.blue, paths: ['M12 3.5l7 3v5c0 4.3-2.9 7.7-7 9.5-4.1-1.8-7-5.2-7-9.5v-5z', 'M9 12l2.2 2.2L15.2 10'] },
  { key: 'siren', chars: ['🚨'], color: P.red, paths: ['M7 19v-6a5 5 0 0 1 10 0v6', 'M5 19h14', 'M12 3.5v2', 'M4.8 7l1.5 1.5', 'M19.2 7l-1.5 1.5'] },
  { key: 'key', chars: ['🔑'], color: P.gold, paths: ['M4 15.5a4 4 0 1 0 8 0 4 4 0 1 0-8 0z', 'M11 12.5L20 3.5', 'M17 6.5l2.5 2.5', 'M14.5 9l2 2'] },
  { key: 'eye', chars: ['👁'], color: P.grey, paths: ['M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z', 'M12 9.2a2.8 2.8 0 1 0 .01 0z'] },
  { key: 'bug', chars: ['🐛'], color: P.green, paths: ['M9 8.5a3 3.5 0 0 1 6 0v6a3 3.5 0 0 1-6 0z', 'M9 11.5H5', 'M15 11.5h4', 'M9.2 15.5L6.5 17.5', 'M14.8 15.5l2.7 2', 'M9.5 6L7.5 4', 'M14.5 6l2-2'] },
  // --- time
  { key: 'hourglass', chars: ['⏳', '⌛'], color: P.amber, paths: ['M7 4h10', 'M7 20h10', 'M8 4v3.5a4 4 0 0 0 1.6 3.2L12 12l-2.4 1.3A4 4 0 0 0 8 16.5V20', 'M16 4v3.5a4 4 0 0 1-1.6 3.2L12 12l2.4 1.3A4 4 0 0 1 16 16.5V20'] },
  { key: 'alarm', chars: ['⏰'], color: P.amber, paths: ['M12 6.5a7 7 0 1 0 .01 0z', 'M12 9.5v3.5l2.2 1.4', 'M4.5 5.5l2.8-2', 'M19.5 5.5l-2.8-2'] },
  { key: 'stopwatch', chars: ['⏱'], color: P.amber, paths: ['M12 7.5a6.5 6.5 0 1 0 .01 0z', 'M12 10.5v3.2l2 1.2', 'M10 3.5h4', 'M12 3.5v1.5'] },
  // --- fun / rewards
  { key: 'boom', chars: ['💥'], color: P.orange, draw: (c) => { c.stroke(new Path2D(star(9, 9.5, 5))); } },
  { key: 'rocket', chars: ['🚀'], color: P.blue, paths: ['M12 3c3 2.4 4.5 5.8 4.5 10l-2 3h-5l-2-3c0-4.2 1.5-7.6 4.5-10z', 'M12 10.5a1.3 1.3 0 1 0 .01 0z', 'M9.5 16l-3 3', 'M14.5 16l3 3', 'M12 18.5v2.5'] },
  { key: 'party', chars: ['🎉'], color: P.pink, paths: ['M4.5 20l4-11.5 7.5 7.5z', 'M13 5.5v2', 'M17.5 9.5h2', 'M16.5 4.5l1 1', 'M19 14.5l1.2 1'] },
  { key: 'trophy', chars: ['🏆'], color: P.gold, paths: ['M8 4h8v5a4 4 0 0 1-8 0z', 'M8 6H5v1a3 3 0 0 0 3 3', 'M16 6h3v1a3 3 0 0 1-3 3', 'M12 13v4', 'M9 20h6', 'M10 17h4'] },
  { key: 'sparkles', chars: ['✨'], color: P.gold, paths: ['M11 3.5c.6 4.5 1.6 5.5 6 6-4.4.6-5.4 1.5-6 6-.6-4.5-1.6-5.4-6-6 4.4-.5 5.4-1.5 6-6z', 'M18.5 15.5v4', 'M16.5 17.5h4'] },
  { key: 'gift', chars: ['🎁'], color: P.pink, paths: ['M4 10h16v3.5H4z', 'M5.5 13.5V20h13v-6.5', 'M12 10v10', 'M12 10C9 9.5 7.5 8.5 7.5 7s2.5-2 4.5 3c2-5 4.5-4 4.5-3s-1.5 2.5-4.5 3'] },
  { key: 'crown', chars: ['👑'], color: P.gold, paths: ['M4 17.5L3 8l5 3.8L12 5l4 6.8L21 8l-1 9.5z', 'M5 20.5h14'] },
  { key: 'star', chars: ['⭐', '🌟'], color: P.gold, draw: (c) => { c.stroke(new Path2D(star(5, 9, 4))); } },
  { key: 'fire', chars: ['🔥'], color: P.orange, paths: ['M12 3c1 3.6 5.5 5.6 5.5 10.6a5.5 5.5 0 0 1-11 0c0-2 1-3.6 2.1-4.6.1 2 1 3 2.1 3C10 8.7 10 6 12 3z'] },
  { key: 'bolt', chars: ['⚡'], color: P.amber, paths: ['M13 3L5.5 13H11l-1 8L18.5 11H13z'] },
  { key: 'bomb', chars: ['💣'], color: P.grey, paths: ['M10.5 8.5a6 6 0 1 0 .01 0z', 'M14.8 8.2L17 6', 'M17 6l1.5.2L19 4.5', 'M19.5 7.5h1.5', 'M17.5 3.5v-1'] },
  { key: 'gem', chars: ['💎'], color: P.blue, paths: ['M6.5 4.5h11l4 5L12 20.5 2.5 9.5z', 'M2.5 9.5h19', 'M9.5 4.5L8 9.5l4 11', 'M14.5 4.5l1.5 5-4 11'] },
  { key: 'coin', chars: ['💰'], color: P.gold, paths: ['M12 4a8 8 0 1 0 .01 0z', 'M12 7v10', 'M14.6 9.6c-.5-.9-1.5-1.4-2.6-1.4-1.5 0-2.6.8-2.6 2s1.1 1.7 2.6 2 2.6.8 2.6 2-1.1 2-2.6 2c-1.1 0-2.1-.5-2.6-1.4'] },
  { key: 'ticket', chars: ['🎫'], color: P.violet, paths: ['M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z', 'M14 6.5v1.5', 'M14 11v2', 'M14 16v1.5'] },
  { key: 'robot', chars: ['🤖'], color: P.teal, paths: ['M6.5 8.5h11a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1z', 'M12 8.5V5.5', 'M12 4.2v.1', 'M9.5 12.5v1.5', 'M14.5 12.5v1.5', 'M9.5 16.5h5', 'M3.5 12v3.5', 'M20.5 12v3.5'] },
  // --- music
  { key: 'note', chars: ['🎵'], color: P.violet, paths: ['M9 17.5V6l10-2v11.5', 'M6 17.5a3 3 0 1 0 6 0 3 3 0 0 0-6 0z', 'M16 15.5a3 3 0 1 0 6 0 3 3 0 0 0-6 0z'] },
  { key: 'headphones', chars: ['🎧'], color: P.violet, paths: ['M4 15v-3a8 8 0 0 1 16 0v3', 'M4 15h3v5H5.5A1.5 1.5 0 0 1 4 18.5z', 'M20 15h-3v5h1.5a1.5 1.5 0 0 0 1.5-1.5z'] },
  { key: 'volume', chars: ['🔊'], color: P.violet, paths: ['M4 10v4h4l5 4V6l-5 4z', 'M16 9.2a4 4 0 0 1 0 5.6', 'M18.6 6.6a8 8 0 0 1 0 10.8'] },
  { key: 'mute', chars: ['🔇'], color: P.grey, paths: ['M4 10v4h4l5 4V6l-5 4z', 'M16.5 9.5l5 5', 'M21.5 9.5l-5 5'] },
  { key: 'mic', chars: ['🎙'], color: P.violet, paths: ['M9.5 4.5a2.5 2.5 0 0 1 5 0v6a2.5 2.5 0 0 1-5 0z', 'M6 11a6 6 0 0 0 12 0', 'M12 17v3.5', 'M9 20.5h6'] },
  { key: 'stop', chars: ['⏹'], color: P.red, fill: true, paths: ['M7.5 7.5h9v9h-9z'] },
  { key: 'pause', chars: ['⏸'], color: P.ink, fill: true, paths: ['M8 6.5h2.8v11H8z', 'M13.2 6.5H16v11h-2.8z'] },
  { key: 'skip', chars: ['⏭'], color: P.ink, fill: true, paths: ['M6.5 6.5l8 5.5-8 5.5z', 'M16.5 6.5h2.2v11h-2.2z'] },
  { key: 'shuffle', chars: ['🔀'], color: P.ink, paths: ['M3.5 7h3c5 0 5 10 10 10h3', 'M3.5 17h3c1.4 0 2.4-.8 3.3-2', 'M13.5 9c.9-1.2 1.9-2 3.3-2h3', 'M17.5 4l3 3-3 3', 'M17.5 14l3 3-3 3'] },
  { key: 'loop', chars: ['🔁'], color: P.ink, paths: ['M4 11V9a3 3 0 0 1 3-3h12', 'M16 3l3 3-3 3', 'M20 13v2a3 3 0 0 1-3 3H5', 'M8 21l-3-3 3-3'] },
  // --- everyday
  { key: 'search', chars: ['🔎', '🔍'], color: P.blue, paths: ['M10.5 4a6.5 6.5 0 1 0 .01 0z', 'M15.3 15.3L20 20'] },
  { key: 'memo', chars: ['📝'], color: P.ink, paths: ['M7 3.5h7.5L19 8v12.5H7z', 'M14.5 3.5V8H19', 'M10 12.5h6', 'M10 16.5h6'] },
  { key: 'pencil', chars: ['✏'], color: P.ink, paths: ['M5 19l.9-4L16.5 4.4a2 2 0 0 1 2.8 2.8L8.7 17.8z', 'M14.5 6.5l3 3'] },
  { key: 'list', chars: ['📜', '📋'], color: P.ink, paths: ['M5 7h14', 'M5 12h14', 'M5 17h9'] },
  { key: 'chart', chars: ['📊'], color: P.blue, paths: ['M6 20v-8', 'M12 20V5', 'M18 20v-5'] },
  { key: 'home', chars: ['🏠'], color: P.ink, paths: ['M4 11l8-7 8 7', 'M6 9.6V20h12V9.6', 'M10 20v-5.5h4V20'] },
  { key: 'link', chars: ['🔗'], color: P.blue, paths: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'] },
  { key: 'gear', chars: ['⚙'], color: P.grey, draw: (c) => { c.stroke(new Path2D(star(8, 8.6, 6.4, 12, 12, -Math.PI / 8))); c.stroke(new Path2D('M12 9.2a2.8 2.8 0 1 0 .01 0z')); } },
  { key: 'pin', chars: ['📌'], color: P.red, paths: ['M9 3.5h6l-.8 5 3 3.5H6.8l3-3.5z', 'M12 12v8.5'] },
  { key: 'folder', chars: ['📁', '📂'], color: P.amber, paths: ['M3.5 7.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.2h8a1.5 1.5 0 0 1 1.5 1.5V17.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z'] },
  { key: 'clip', chars: ['📎'], color: P.grey, paths: ['M18.5 11.5l-6.2 6.2a4 4 0 0 1-5.7-5.7l7-7a2.7 2.7 0 0 1 3.8 3.8l-7 7a1.3 1.3 0 0 1-1.9-1.9l6.3-6.3'] },
  { key: 'users', chars: ['👥', '👤'], color: P.teal, paths: ['M5.8 8.5a3.2 3.2 0 1 0 6.4 0 3.2 3.2 0 1 0-6.4 0z', 'M3.5 19.5c.4-3 2.6-4.7 5.5-4.7s5.1 1.7 5.5 4.7', 'M15.5 5.4a3.2 3.2 0 0 1 0 6', 'M17 14.9c1.9.5 3.2 2 3.5 4.6'] },
  { key: 'broom', chars: ['🧹'], color: P.amber, paths: ['M19 3.5L11.5 11', 'M8.5 10.5l5 5-2.6 4.5c-3 .2-6.4-1.5-7.4-3.5z', 'M7.5 15.5l2.5 2.5'] },
];

export const SIZE = 128;

/** Draw one icon and return its PNG bytes (128x128, transparent corners). */
export function render(icon) {
  const cv = createCanvas(SIZE, SIZE), c = cv.getContext('2d');
  const status = icon.kind === 'status';
  c.beginPath(); c.arc(64, 64, 61, 0, Math.PI * 2);
  c.fillStyle = status ? icon.color : P.disc; c.fill();
  c.lineWidth = 3; c.strokeStyle = status ? icon.color : P.ring; c.stroke();
  if (icon.kind === 'dot') {
    c.beginPath(); c.arc(64, 64, 30, 0, Math.PI * 2); c.fillStyle = icon.color; c.fill();
    c.beginPath(); c.arc(64, 64, 30, 0, Math.PI * 2); c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,.22)'; c.stroke();
    return cv.toBuffer('image/png');
  }
  c.save();
  c.translate(28, 28); c.scale(3, 3); // 24-unit grid -> a 72px box in the middle
  c.lineWidth = status ? 2.4 : 1.9; c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = status ? P.dark : icon.color; c.fillStyle = icon.color;
  if (icon.draw) icon.draw(c);
  for (const d of icon.paths || []) {
    const p = new Path2D(d);
    icon.fill ? c.fill(p) : c.stroke(p);
    icon.fill && c.stroke(p);
  }
  c.restore();
  return cv.toBuffer('image/png');
}
