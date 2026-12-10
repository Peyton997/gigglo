// Rebuild emoji/*.png from emoji-art.mjs:  bun run emoji:build   (optional: pass a path to also write a preview sheet)
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ICONS, render } from '../emoji-art.mjs';

const dir = new URL('../emoji/', import.meta.url).pathname;
for (const icon of ICONS) await Bun.write(dir + icon.key + '.png', render(icon));
console.log('wrote', ICONS.length, 'emojis to', dir);

const sheet = process.argv[2];
if (sheet) {
  const cols = 10, cell = 140, rows = Math.ceil(ICONS.length / cols);
  const cv = createCanvas(cols * cell, rows * cell), c = cv.getContext('2d');
  const half = cols * cell / 2;
  for (const [x0, bg] of [[0, '#313338'], [half, '#f2f3f5']]) { c.fillStyle = bg; c.fillRect(x0, 0, half, rows * cell); }
  // one sheet, dark theme on the left half of the grid and light theme on the right half
  for (const [i, icon] of ICONS.entries()) {
    const img = await loadImage(dir + icon.key + '.png');
    const col = i % cols, row = Math.floor(i / cols);
    c.fillStyle = col < cols / 2 ? '#313338' : '#f2f3f5'; c.fillRect(col * cell, row * cell, cell, cell);
    c.drawImage(img, col * cell + 6, row * cell + 6, 128, 128);
  }
  await Bun.write(sheet, cv.toBuffer('image/png'));
}
