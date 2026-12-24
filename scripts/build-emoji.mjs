// Rebuild emoji/*.png from emoji-art.mjs:  bun run emoji:build   (optional: pass a path to also write a preview sheet)
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ICONS, render } from '../emoji-art.mjs';

const dir = new URL('../emoji/', import.meta.url).pathname;
for (const icon of ICONS) await Bun.write(dir + icon.key + '.png', render(icon));
console.log('wrote', ICONS.length, 'emojis to', dir);

const sheet = process.argv[2];
if (sheet) {
  // every icon large on Discord's dark background, then all of them at message size on dark and on light
  const cols = 8, cell = 150, rows = Math.ceil(ICONS.length / cols), per = 20, small = Math.ceil(ICONS.length / per) * 36 + 20;
  const cv = createCanvas(cols * cell, rows * cell + small * 2), c = cv.getContext('2d');
  c.fillStyle = '#313338'; c.fillRect(0, 0, cv.width, cv.height);
  c.fillStyle = '#f2f3f5'; c.fillRect(0, rows * cell + small, cv.width, small);
  c.textAlign = 'center'; c.font = '14px sans-serif';
  for (const [i, icon] of ICONS.entries()) {
    const img = await loadImage(dir + icon.key + '.png');
    const x = (i % cols) * cell, y = Math.floor(i / cols) * cell;
    c.drawImage(img, x + 23, y + 14, 104, 104);
    c.fillStyle = '#b5bac1'; c.fillText(icon.key, x + cell / 2, y + 140);
    for (const top of [rows * cell, rows * cell + small]) c.drawImage(img, 120 + (i % per) * 48, top + 10 + Math.floor(i / per) * 36, 28, 28);
  }
  await Bun.write(sheet, cv.toBuffer('image/png'));
}
