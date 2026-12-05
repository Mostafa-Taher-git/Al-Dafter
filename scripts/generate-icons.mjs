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

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const ico = await pngToIco(icoSizes.map((size) => join(iconDir, `${size}x${size}.png`)));
await writeFile(join(process.cwd(), 'build', 'icon.ico'), ico);
await writeFile(join(process.cwd(), 'build', 'icon.png'), await sharp(source).resize(1024, 1024, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer());

const androidRoot = join(process.cwd(), 'android', 'app', 'src', 'main', 'res');
const densities = [
  ['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192],
];
for (const [density, size] of densities) {
  const mipmap = join(androidRoot, `mipmap-${density}`);
  await mkdir(mipmap, { recursive: true });
  const icon = await sharp(source).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  await writeFile(join(mipmap, 'ic_launcher.png'), icon);
  await writeFile(join(mipmap, 'ic_launcher_round.png'), icon);

  const foregroundSize = Math.round(size * 2.25);
  const logoSize = Math.round(foregroundSize * 0.58);
  const foreground = await sharp({
    create: { width: foregroundSize, height: foregroundSize, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: await sharp(source).resize(logoSize, logoSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(), gravity: 'center' }])
    .png()
    .toBuffer();
  await writeFile(join(mipmap, 'ic_launcher_foreground.png'), foreground);

  const splashWidth = size * 10;
  const splashHeight = size * 15;
  for (const orientation of ['port', 'land']) {
    const width = orientation === 'port' ? splashWidth : splashHeight;
    const height = orientation === 'port' ? splashHeight : splashWidth;
    const splashLogo = Math.round(Math.min(width, height) * 0.28);
    const splashDir = join(androidRoot, `drawable${orientation === 'port' ? '' : '-land'}-${density}`);
    await mkdir(splashDir, { recursive: true });
    const splash = await sharp({ create: { width, height, channels: 4, background: '#191919' } })
      .composite([{ input: await sharp(source).resize(splashLogo, splashLogo, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(), gravity: 'center' }])
      .png()
      .toBuffer();
    await writeFile(join(splashDir, 'splash.png'), splash);
  }
}

// Public web/PWA icons, favicon and macOS ICNS from the same transparent master.
const publicDir = join(process.cwd(), 'src', 'renderer', 'public', 'icons');
await mkdir(publicDir, { recursive: true });
const publicTargets = [
  ['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180], ['al-dafter.png', 1024],
];
for (const [name, size] of publicTargets) {
  await sharp(source).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile(join(publicDir, name));
}
const faviconDir = join(process.cwd(), 'src', 'renderer', 'public');
await mkdir(faviconDir, { recursive: true });
await writeFile(join(faviconDir, 'favicon.png'), await sharp(source).resize(64, 64, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer());
await writeFile(join(faviconDir, 'favicon.ico'), await pngToIco([16, 32, 48].map((size) => join(iconDir, `${size}x${size}.png`))));

const icnsTypes = [[16, 'icp4'], [32, 'icp5'], [64, 'icp6'], [128, 'ic07'], [256, 'ic08'], [512, 'ic09'], [1024, 'ic10'], [32, 'ic11'], [64, 'ic12'], [256, 'ic13'], [512, 'ic14']];
const icnsEntries = [];
for (const [size, type] of icnsTypes) {
  const data = await sharp(source).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const header = Buffer.alloc(8);
  header.write(type, 0, 4, 'ascii');
  header.writeUInt32BE(data.length + 8, 4);
  icnsEntries.push(header, data);
}
const icnsBody = Buffer.concat(icnsEntries);
const icnsHeader = Buffer.alloc(8);
icnsHeader.write('icns', 0, 4, 'ascii');
icnsHeader.writeUInt32BE(icnsBody.length + 8, 4);
await writeFile(join(process.cwd(), 'build', 'icon.icns'), Buffer.concat([icnsHeader, icnsBody]));

// Programmatic transparency assertion: every generated PNG must have alpha 0
// at all four corners (no flattened black outer square).
for (const file of [...files, join(process.cwd(), 'build', 'icon.png'), ...publicTargets.map(([name]) => join(publicDir, name)), join(faviconDir, 'favicon.png')]) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alpha = (x, y) => data[(y * info.width + x) * info.channels + info.channels - 1];
  const corners = [alpha(0, 0), alpha(info.width - 1, 0), alpha(0, info.height - 1), alpha(info.width - 1, info.height - 1)];
  if (corners.some((value) => value !== 0)) throw new Error(`Icon ${file} has opaque corners: ${corners.join(',')}`);
}
console.log(`Generated ${sizes.length} transparent PNG sizes, build/icon.ico (${icoSizes.join('/')}), build/icon.icns, public PWA/favicon icons, and Android launcher/splash assets; corner alpha verified.`);
