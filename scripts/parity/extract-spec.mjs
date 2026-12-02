import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
const selector = process.argv[2];
if (!selector) { console.error('usage: node scripts/parity/extract-spec.mjs <selector> [name]'); process.exit(1); }
const name = process.argv[3] ?? selector.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40);
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes('app.notion.com')) ?? ctx.pages()[0];
await page.bringToFront();
await page.waitForTimeout(400);
const data = await page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return { error: `not found: ${sel}` };
  const box = el.getBoundingClientRect().toJSON();
  const props = ['display','position','width','height','minWidth','minHeight','padding','margin','gap','border','borderRadius','boxShadow','color','backgroundColor','fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','opacity','cursor','transition','transitionDuration','transitionTimingFunction','transitionDelay','zIndex','overflow','textAlign'];
  const style = Object.fromEntries(props.map((p) => [p, getComputedStyle(el)[p]]));
  const tree = [];
  const walk = (node, depth) => {
    if (depth > 3 || tree.length > 60) return;
    const r = node.getBoundingClientRect();
    tree.push(`${'  '.repeat(depth)}${node.tagName.toLowerCase()}${node.getAttribute('role') ? `[role=${node.getAttribute('role')}]` : ''}${node.getAttribute('aria-label') ? `[aria-label=${node.getAttribute('aria-label')}]` : ''} ${Math.round(r.width)}x${Math.round(r.height)}`);
    for (const child of node.children) walk(child, depth + 1);
  };
  walk(el, 0);
  return { selector: sel, box, style, tree, animations: el.getAnimations().map((a) => ({ duration: a.effect?.getTiming().duration, easing: a.effect?.getTiming().easing })) };
}, selector);
mkdirSync('docs/parity/specs', { recursive: true });
const md = `# ${name}\n\nSelector: \`${selector}\`\n\n## Geometry\n\n\`\`\`json\n${JSON.stringify(data.box ?? data.error, null, 1)}\n\`\`\`\n\n## Computed style\n\n| Property | Value |\n|---|---|\n${Object.entries(data.style ?? {}).map(([k, v]) => `| ${k} | ${String(v).replace(/\|/g, '\\|')} |`).join('\n')}\n\n## DOM tree\n\n\`\`\`text\n${(data.tree ?? []).join('\n')}\n\`\`\`\n\n## Animations\n\n\`\`\`json\n${JSON.stringify(data.animations ?? [], null, 1)}\n\`\`\`\n`;
writeFileSync(`docs/parity/specs/${name}.md`, md);
console.log('spec', `docs/parity/specs/${name}.md`, data.error ?? 'ok');
process.exit(0);
