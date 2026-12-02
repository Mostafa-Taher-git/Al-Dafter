import { readFileSync, mkdirSync } from 'node:fs';

export const config = JSON.parse(readFileSync(new URL('./scenarios.json', import.meta.url), 'utf8'));

export function ensureDir(path) { mkdirSync(path, { recursive: true }); }

export async function runScenario(page, scenario, adapter) {
  for (const step of scenario.steps) {
    const sel = (key) => adapter.selectors[key] ?? key;
    switch (step.action) {
      case 'wait': await page.waitForTimeout(step.ms ?? 500); break;
      case 'click': await page.locator(sel(step.selector)).first().click({ force: true }); break;
      case 'hover': await page.locator(sel(step.selector)).first().hover({ force: true }); break;
      case 'type': await page.keyboard.type(step.text); break;
      case 'key': await page.keyboard.press(step.key); break;
      case 'enter': await page.keyboard.press('Enter'); break;
      case 'new-page': await adapter.newPage(page); break;
      case 'title': await adapter.setTitle(page, step.text); break;
      case 'hover-table-row': await adapter.hoverTableRow(page); break;
      case 'collapse-sidebar': await adapter.collapseSidebar(page); break;
      case 'hover-peek': await adapter.hoverPeek(page); break;
      default: throw new Error(`Unknown scenario action: ${step.action}`);
    }
  }
}

export function scenarioName(scenario, viewport) {
  return `${scenario.name}-${viewport.name}`;
}
