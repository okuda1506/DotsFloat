import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { contours } from 'd3-contour';
import sharp from 'sharp';

for (const file of [
  'chat.html',
  'notice.html',
  'pet.html',
  'panel.css',
  'conversation.css',
  'pointer.svg',
])
  copyFileSync('ui/' + file, 'dist/' + file);
const icon = (name) =>
  readFileSync('node_modules/@tabler/icons/icons/outline/' + name + '.svg', 'utf8');
writeFileSync('dist/arrow-right.svg', icon('arrow-right'));
copyFileSync('node_modules/@tabler/icons/LICENSE', 'dist/LICENSE-Tabler.txt');
for (const scale of [1, 2]) {
  const tray = new Resvg(icon('headphones'), { fitTo: { mode: 'width', value: 18 * scale } });
  writeFileSync('dist/trayTemplate' + (scale === 2 ? '@2x' : '') + '.png', tray.render().asPng());
}

const art = sharp('ui/park.png').ensureAlpha();
// Dock and Finder use the same tile. Keep Park's colors and the desktop alpha intact.
const background = new Resvg(readFileSync('ui/icon-background.svg')).render().asPng();
const portrait = await art
  .clone()
  .resize(768, 768, { fit: 'contain', background: '#0000' })
  .png()
  .toBuffer();
await sharp(background)
  .composite([{ input: portrait }])
  .png()
  .toFile('dist/app-icon.png');
await art
  .clone()
  .resize(384, 384, { fit: 'contain', background: '#0000' })
  .png()
  .toFile('dist/park.png');
// Derive the actual clickable silhouette (including headphone gaps) from PNG alpha.
// Polygon coordinates scale with the selected size and follow the animated image.
const side = 128;
const alpha = await art
  .resize(side, side, { fit: 'contain', background: '#0000' })
  .extractChannel('alpha')
  .raw()
  .toBuffer();
const rings = contours().size([side, side]).contour(alpha, 48).coordinates.flat();
const point = ([x, y]) =>
  ((x * 100) / side).toFixed(2) + '% ' + ((y * 100) / side).toFixed(2) + '%';
const polygon = rings.flatMap((ring) => [...ring.map(point), point(rings[0][0])]).join(',');
if (!polygon) throw new Error('No visible mascot pixels');
writeFileSync(
  'dist/pet.css',
  readFileSync('ui/pet.css', 'utf8') + '\n#body{clip-path:polygon(evenodd,' + polygon + ')}',
);
