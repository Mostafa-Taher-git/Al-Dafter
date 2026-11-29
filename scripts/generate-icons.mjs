import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import pngToIco from 'png-to-ico';
import sharp from 'sharp';

const source = join(process.cwd(), 'assets', 'al-dafter-logo.png');
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
const iconDir = join(process.cwd(), 'build', 'icons');

await mkdir(iconDir, { recursive: true });

const files = [];
for (const size of sizes) {
  const file = join(iconDir, `${size}x${size}.png`);
  await sharp(source)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(file);
  files.push(file);
}

const ico = await pngToIco([16, 32, 48, 256].map((size) => join(iconDir, `${size}x${size}.png`)));
await writeFile(join(process.cwd(), 'build', 'icon.ico'), ico);
await writeFile(join(process.cwd(), 'build', 'icon.png'), await sharp(source).resize(1024, 1024).png().toBuffer());
console.log(`Generated ${sizes.length} PNG sizes and build/icon.ico`);
