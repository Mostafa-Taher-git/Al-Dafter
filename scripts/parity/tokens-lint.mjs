import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// Reports raw colour/font-size literals in renderer components. Non-blocking in
// Phase 1: it produces the violation list that later phases must clear.
const roots = ['src/renderer'];
const colour = /#[0-9a-fA-F]{3,8}\b|rgba?\(/;
const fontSize = /(?:^|[\s:])font-size:\s*\d+(?:\.\d+)?px/;
const violations = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx|ts|css)$/.test(entry) && !p.endsWith('parity-tokens.css')) {
      const text = readFileSync(p, 'utf8');
      const lines = text.split('\n');
      lines.forEach((line, i) => {
        if (colour.test(line) && !line.trim().startsWith('--')) violations.push(`${p}:${i + 1} colour: ${line.trim().slice(0, 90)}`);
        if (fontSize.test(line)) violations.push(`${p}:${i + 1} font-size: ${line.trim().slice(0, 90)}`);
      });
    }
  }
};
roots.forEach(walk);
writeFileSync('.parity/ref/tokens/tokens-lint.txt', violations.join('\n'));
console.log('hardcoded values:', violations.length, '(list: .parity/ref/tokens/tokens-lint.txt)');
process.exit(0);
