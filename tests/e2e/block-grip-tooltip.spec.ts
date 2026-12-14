import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console.error: ${message.text()}`); });
  return errors;
}

test('block grip shows the Drag to move tooltip on hover and flips in RTL', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-grip-tip-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Grip tooltip page', parentId: null });
      const pageRecord = created.page ?? created;
      await window.alDafter.blocks.insert(pageRecord.id, [{ kind: 'paragraph', content: 'Grip target block', data: {} }]);
      return pageRecord.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    await expect(page.locator('.bn-inline-content').first()).toBeVisible();

    const grip = page.locator('.bn-side-menu .bn-button:has(> svg[data-test="dragHandle"])').first();
    await page.locator('.bn-inline-content').first().hover({ position: { x: 30, y: 8 } });
    await expect(grip).toBeVisible();
    await grip.hover();
    // The tooltip fades in after a short hover delay, like Notion's.
    await expect.poll(async () => grip.evaluate((element) => {
      const style = getComputedStyle(element, '::after');
      return { content: style.content, opacity: style.opacity };
    }), { timeout: 8000 }).toMatchObject({ content: '"Drag to move, click to open menu"', opacity: '1' });

    // No clipping: the tooltip pseudo sits on the content side of the grip and
    // the grip itself is well inside the viewport at desktop width.
    const gripBox = await grip.boundingBox();
    expect(gripBox).toBeTruthy();
    expect(gripBox!.x).toBeGreaterThan(0);
    expect(gripBox!.x + gripBox!.width).toBeLessThan(1440);

    // The + button shows its own tooltip on hover.
    const plus = page.locator('.bn-side-menu .bn-button:has(> svg[data-test="dragHandleAdd"])').first();
    await plus.hover();
    await expect.poll(async () => plus.evaluate((element) => {
      const style = getComputedStyle(element, '::after');
      return { content: style.content, opacity: style.opacity };
    }), { timeout: 8000 }).toMatchObject({ content: '"Click to add below"', opacity: '1' });

    // RTL: the tooltip anchors with the logical inline-end inset, so it flips
    // to the content side instead of running off the right edge.
    await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
    const rtlInset = await grip.evaluate((element) => getComputedStyle(element, '::after').insetInlineStart);
    // calc(100% + 6px) of the 24px grip resolves to 30px on the inline-end side.
    expect(rtlInset).toBe('30px');
    await page.evaluate(() => document.documentElement.removeAttribute('dir'));

    await expect(grip).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
