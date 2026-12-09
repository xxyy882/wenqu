import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const root = path.resolve('.');
const svg = path.join(root, 'public', 'icon.svg');
await fs.mkdir(path.join(root, 'build'), { recursive: true });

for (const size of [180, 192, 512]) {
  await sharp(svg, { density: 384 })
    .resize(size, size)
    .png()
    .toFile(path.join(root, 'public', `icon-${size}.png`));
}

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const buffers = [];
for (const size of icoSizes) {
  buffers.push(await sharp(svg, { density: 384 }).resize(size, size).png().toBuffer());
}
const ico = await pngToIco(buffers);
await fs.writeFile(path.join(root, 'build', 'icon.ico'), ico);
await fs.writeFile(path.join(root, 'build', 'icon.png'), await sharp(svg, { density: 384 }).resize(512, 512).png().toBuffer());
console.log('icons generated');
