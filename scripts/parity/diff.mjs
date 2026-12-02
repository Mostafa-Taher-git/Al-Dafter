import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { PNG } from 'pngjs';

const refDir = '.parity/ref';
const outDir = '.parity/out';
const diffDir = '.parity/diff';
const { mkdirSync } = await import('node:fs');
mkdirSync(diffDir, { recursive: true });
const rows = [];
const files = readdirSync(refDir).filter((f) => f.endsWith('.png'));
for (const file of files) {
  if (!existsSync(`${outDir}/${file}`)) continue;
  const a = PNG.sync.read(readFileSync(`${refDir}/${file}`));
  const b = PNG.sync.read(readFileSync(`${outDir}/${file}`));
  const w = Math.min(a.width, b.width);
  const h = Math.min(a.height, b.height);
  let diff = 0;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const ia = (y * a.width + x) * 4;
    const ib = (y * b.width + x) * 4;
    const dr = Math.abs(a.data[ia] - b.data[ib]);
    const dg = Math.abs(a.data[ia + 1] - b.data[ib + 1]);
    const db = Math.abs(a.data[ia + 2] - b.data[ib + 2]);
    if (dr + dg + db > 30) diff += 1;
  }
  const score = +(100 * diff / (w * h)).toFixed(3);
  // side-by-side
  const side = new PNG({ width: a.width + b.width, height: Math.max(a.height, b.height) });
  PNG.bitblt(a, side, 0, 0, a.width, a.height, 0, 0);
  PNG.bitblt(b, side, 0, 0, b.width, b.height, a.width, 0);
  writeFileSync(`${diffDir}/side-${file}`, PNG.sync.write(side));
  // diff image
  const d = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const ia = (y * a.width + x) * 4;
    const ib = (y * b.width + x) * 4;
    const o = (y * w + x) * 4;
    const delta = Math.abs(a.data[ia] - b.data[ib]) + Math.abs(a.data[ia + 1] - b.data[ib + 1]) + Math.abs(a.data[ia + 2] - b.data[ib + 2]);
    d.data[o] = delta > 30 ? 255 : 0; d.data[o + 1] = 0; d.data[o + 2] = 0; d.data[o + 3] = 255;
  }
  writeFileSync(`${diffDir}/diff-${file}`, PNG.sync.write(d));
  rows.push({ scenario: file.replace('.png', ''), score, status: score <= 3 ? 'WITHIN FULL-SCREEN THRESHOLD' : 'OVER THRESHOLD' });
}
const html = `<!doctype html><meta charset="utf-8"><title>AL-Dafter parity diff</title><h1>Parity diff (full screen threshold 3%)</h1><table border="1" cellpadding="6"><tr><th>Scenario</th><th>Diff %</th><th>Status</th><th>Images</th></tr>${rows.map((r) => `<tr><td>${r.scenario}</td><td>${r.score}</td><td>${r.status}</td><td><a href="side-${r.scenario}.png">side</a> <a href="diff-${r.scenario}.png">diff</a></td></tr>`).join('')}</table>`;
writeFileSync(`${diffDir}/index.html`, html);
writeFileSync(`${diffDir}/scores.json`, JSON.stringify(rows, null, 1));
console.log(rows.map((r) => `${r.scenario}: ${r.score}%`).join('\n') || 'no pairs');
