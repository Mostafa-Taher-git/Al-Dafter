import { test, expect, mkdtempSync, rmSync, tmpdir, join, DatabaseSync, electron, Vault, launch, openSettings, removeTestDir, silentWavDataUrl, seedSprint5Database, selectOption } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

test('creates, edits, and persists an Arabic page without login or AI', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByText('Ask AI', { exact: true })).toHaveCount(0);

    await page.keyboard.press('Control+n');
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('مسودة الفكرة');
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor');

    const firstBlock = page.locator('.block-editor').first();
    await firstBlock.fill('هذه فكرة عربية محفوظة محليًا.');
    await firstBlock.press('Enter');
    await expect(page.locator('.page-block')).toHaveCount(2);
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => item.title === 'مسودة الفكرة');
      if (!target) return '';
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks.map((block) => block.content).join('');
    })).toContain('هذه فكرة عربية محفوظة محليًا.');

    await app.close();
    app = undefined;
    const reopened = await launch(dataDir);
    app = reopened.app;
    await reopened.page.locator('.page-tree-row').filter({ hasText: 'مسودة الفكرة' }).locator('.tree-page-link').click();
    await expect(reopened.page.locator('.editor-title')).toHaveValue('مسودة الفكرة');
    await expect(reopened.page.locator('.block-editor').first()).toContainText('هذه فكرة عربية محفوظة محليًا.');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('uploads local image and file block assets and keeps them after reload', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.keyboard.press('Control+n');
    await page.locator('.editor-title').fill('Uploaded assets');
    await page.locator('.editor-title').press('Tab');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.pages.list(false)).some((item) => item.title === 'Uploaded assets'))).toBe(true);
    await page.evaluate(async () => {
      const current = await window.alDafter.pages.list(false);
      const detail = await window.alDafter.pages.get(current.find((item) => item.title === 'Uploaded assets')!.id);
      await window.alDafter.blocks.insert(detail.page.id, [{ kind: 'image', content: '' }, { kind: 'file', content: '' }]);
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Uploaded assets' }).locator('.tree-page-link').click();
    await page.getByLabel('Upload block image').setInputFiles({
      name: 'local-image.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64'),
    });
    await expect(page.locator('.image-block img')).toHaveAttribute('src', /^data:image\//);
    await page.getByLabel('Upload file block').setInputFiles({
      name: 'local-note.txt', mimeType: 'text/plain', buffer: Buffer.from('local file contents'),
    });
    await expect(page.locator('.file-block a[download]')).toHaveAttribute('href', /^data:text\/plain;base64,/);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Uploaded assets' }).locator('.tree-page-link').click();
    await expect(page.locator('.image-block img')).toHaveAttribute('src', /^data:image\//);
    await expect(page.locator('.file-block a[download]')).toHaveAttribute('href', /^data:text\/plain;base64,/);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('matches Notion page icons, covers, title focus, typography, and lock behavior', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1151, height: 793 });
    await page.keyboard.press('Control+n');
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('Sprint 2 Audit');

    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    await page.getByRole('tab', { name: 'Icons', exact: true }).click();
    await page.getByLabel('Filter icons').fill('rocket');
    await page.getByRole('gridcell', { name: 'Rocket', exact: true }).click();
    await expect.poll(() => page.locator('.editor-icon-wrap').evaluate((el) => el.getBoundingClientRect().width)).toBe(78);
    const iconWithoutCover = await page.locator('.editor-icon-wrap').boundingBox();
    const titleWithoutCover = await page.locator('.editor-title').boundingBox();
    expect((titleWithoutCover?.y ?? 0) - ((iconWithoutCover?.y ?? 0) + (iconWithoutCover?.height ?? 0))).toBeGreaterThanOrEqual(39);
    await page.getByRole('button', { name: 'Change page icon', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Add icon', exact: true })).toBeAttached();

    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    await page.getByRole('tab', { name: 'Upload', exact: true }).click();
    await page.getByLabel('Upload custom icon').setInputFiles({
      name: 'custom-icon.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64'),
    });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.editor-icon-wrap img')).toBeVisible();
    await page.getByRole('button', { name: 'Change page icon', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();

    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add cover', exact: true }).click();
    await page.locator('.cover-grid button').first().click();
    await expect.poll(() => page.locator('.page-cover').evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(200);
    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    await page.getByRole('tab', { name: 'Icons', exact: true }).click();
    await page.getByRole('gridcell', { name: 'Rocket', exact: true }).click();
    const coverBoxForIcon = await page.locator('.page-cover').boundingBox();
    const iconWithCover = await page.locator('.editor-icon-wrap').boundingBox();
    expect((coverBoxForIcon?.y ?? 0) + (coverBoxForIcon?.height ?? 0) - (iconWithCover?.y ?? 0)).toBeGreaterThanOrEqual(38);
    expect((coverBoxForIcon?.y ?? 0) + (coverBoxForIcon?.height ?? 0) - (iconWithCover?.y ?? 0)).toBeLessThanOrEqual(40);
    await page.locator('.page-cover').hover();
    await page.getByRole('button', { name: 'Reposition', exact: true }).click();
    const coverBox = await page.locator('.page-cover-image').boundingBox();
    await page.mouse.move(coverBox!.x + 400, coverBox!.y + 80);
    await page.mouse.down();
    await page.mouse.move(coverBox!.x + 400, coverBox!.y + 150, { steps: 8 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => item.title === 'Sprint 2 Audit');
      return current?.coverPosition;
    })).not.toBe('center 50%');

    await page.locator('.page-cover').hover();
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    await page.getByRole('tab', { name: 'Upload', exact: true }).click();
    await page.getByLabel('Upload cover image').setInputFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64'),
    });
    await expect.poll(() => page.locator('.page-cover-image').evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('data:image/');
    await page.locator('.page-cover').hover();
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.locator('.page-cover')).toHaveCount(0);

    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('Body sample');
    await block.fill('');
    await page.locator('.editor-title').click();
    await page.locator('.editor-title').press('Enter');
    await expect(block).toBeFocused();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await expect(page.locator('.editor-title')).toBeFocused();
    await expect(page.locator('.page-block')).toHaveCount(0);

    await page.locator('.editor-title').press('Enter');
    await page.locator('.block-editor').first().fill('Body sample');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Appearance & layout', exact: true }).click();
    const appearance = page.getByRole('dialog', { name: 'Appearance and layout' });
    await appearance.getByRole('button', { name: /Serif/ }).click();
    await page.keyboard.press('Escape');
    await expect.poll(() => page.locator('.block-editor').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('17px');
    await expect.poll(() => page.locator('.block-editor').first().evaluate((el) => getComputedStyle(el).lineHeight)).toBe('27.2px');

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Appearance & layout', exact: true }).click();
    await appearance.getByRole('button', { name: /Mono/ }).click();
    await expect.poll(() => page.locator('.block-editor').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('15px');
    await appearance.getByRole('button', { name: /Serif/ }).click();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Appearance & layout', exact: true }).click();
    await appearance.getByRole('switch', { name: 'Small text' }).click();
    await appearance.getByRole('switch', { name: 'Full width' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.editor-page')).toHaveClass(/small-text/);
    await expect(page.locator('.editor-page')).toHaveClass(/full-width/);
    await expect.poll(() => page.locator('.block-editor').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('14px');
    await expect.poll(() => page.locator('.editor-title').evaluate((el) => getComputedStyle(el).fontSize)).toBe('32px');

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Lock page', exact: true }).click();
    await expect(page.locator('.locked-title')).toHaveText('Sprint 2 Audit');
    await expect(page.locator('.block-editor-static')).toHaveText('Body sample');
    await expect(page.locator('main [role="textbox"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Appearance & layout', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Lock page', exact: true }).click();
    await expect(page.locator('input.editor-title')).toBeEditable();

    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => item.title === 'Sprint 2 Audit');
      return current ? { fontStyle: current.fontStyle, smallText: current.smallText, fullWidth: current.fullWidth, locked: current.locked } : null;
    })).toEqual({ fontStyle: 'serif', smallText: true, fullWidth: true, locked: false });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('types normally with slash blocks and opens linked pages from the graph', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('/heading');
    const menu = page.locator('.block-menu.is-slash');
    await expect(menu).toBeVisible();
    const bounds = await menu.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(1280);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(800);
    await block.press('Enter');
    await expect(page.locator('.page-block').first()).toHaveClass(/block-heading1/);
    await block.fill('Typed normally');
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks[0]?.kind + ':' + detail.blocks[0]?.content;
    })).toContain('heading1:Typed normally');
    await block.press('Enter');
    const linkedBlock = page.locator('.block-editor').nth(1);
    await linkedBlock.fill('/Ideas');
    await expect(page.locator('.block-menu.is-slash')).toBeVisible();
    await linkedBlock.press('Enter');
    await expect(linkedBlock.locator('a')).toHaveAttribute('href', /#page=/);
    await page.locator('.sidebar-nav').getByRole('button', { name: 'Graph', exact: true }).click();
    await expect(page.locator('.graph-summary')).toContainText('1 link');
    await page.getByRole('button', { name: 'Open page Ideas', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Ideas');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('matches Notion block shortcuts, typography, toggles, and code controls', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    let block = page.locator('.block-editor').first();
    await expect(block).toHaveAttribute('data-placeholder', 'Press / to insert blocks');
    await block.fill('/'); await block.press('Enter');
    await expect(page.locator('.page-block').first()).toHaveClass(/block-paragraph/);

    await block.fill('#'); await page.keyboard.press('Space');
    await expect(page.locator('.page-block').first()).toHaveClass(/block-heading1/);
    await expect.poll(() => block.evaluate((el) => getComputedStyle(el).fontSize)).toBe('30px');
    await block.fill('Heading one'); await block.press('Enter');
    block = page.locator('.block-editor').nth(1);
    await block.fill('##'); await page.keyboard.press('Space');
    await expect(page.locator('.page-block').nth(1)).toHaveClass(/block-heading2/);
    await expect.poll(() => block.evaluate((el) => getComputedStyle(el).lineHeight)).toBe('31.2px');
    await block.press('Enter');

    block = page.locator('.block-editor').nth(2);
    await block.fill('-'); await page.keyboard.press('Space');
    await block.fill('Bullet one'); await block.press('Enter');
    block = page.locator('.block-editor').nth(3);
    await block.fill('Bullet two'); await page.keyboard.press('Tab');
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.find((item) => item.content.includes('Bullet two'))?.data.indent;
    })).toBe(1);
    await block.fill(''); await block.press('Enter');
    await expect(page.locator('.page-block').nth(3)).toHaveClass(/block-paragraph/);

    block = page.locator('.block-editor').nth(3);
    // Help TEXT (writing-and-editing + keyboard-shortcuts): ">" + space creates a
    // TOGGLE list; '"' + space creates a quote. Updated from the old ">" = quote
    // expectation — see REVIEW.md Batch 4 (help TEXT beats the shipped deviation).
    await block.fill('>'); await page.keyboard.press('Space');
    await expect(page.locator('.page-block').nth(3)).toHaveClass(/block-toggle/);
    await expect(page.locator('.page-block').nth(3).getByRole('button', { name: 'Collapse Toggle list' })).toBeVisible();
    await block.fill('Toggle item');
    await block.press('Enter');

    block = page.locator('.block-editor').nth(4);
    await block.fill('# >'); await page.keyboard.press('Space');
    await expect(page.locator('.page-block').nth(4)).toHaveClass(/block-toggleHeading1/);
    await block.fill('Toggle heading'); await block.press('Enter');
    const nested = page.locator('.block-editor').nth(5);
    await nested.fill('Nested content');
    await page.locator('.page-block').nth(4).getByRole('button', { name: 'Collapse Toggle heading 1' }).click();
    await expect(nested).toBeHidden();
    await page.locator('.page-block').nth(4).getByRole('button', { name: 'Expand Toggle heading 1' }).click();
    await expect(nested).toBeVisible();

    await page.locator('.editor-title').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    block = page.locator('.block-editor').last();
    await block.fill('/code'); await block.press('Enter');
    const codeBlock = page.locator('.code-block');
    await expect(codeBlock).toBeVisible();
    const codeEditor = codeBlock.locator('.code-editor');
    await codeEditor.fill('const value = 1;');
    await selectOption(codeBlock.getByLabel('Code language'), 'JavaScript');
    await codeBlock.getByRole('button', { name: 'Wrap code' }).click();
    await codeEditor.click(); await page.keyboard.press('Tab');
    await expect.poll(() => codeEditor.evaluate((el) => el.innerHTML.includes('  ') || el.innerHTML.includes('&nbsp;'))).toBe(true);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(codeEditor).not.toBeFocused();
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      const code = detail.blocks.find((item) => item.kind === 'code');
      return code ? { language: code.data.language, wrap: code.data.wrap, content: code.content } : null;
    })).toMatchObject({ language: 'JavaScript', wrap: true, content: 'const value = 1;' });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('creates persistent whiteboards, extra blocks, and threaded page comments', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await expect(page.getByText('Ask AI', { exact: true })).toHaveCount(0);
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('/whiteboard');
    await expect(page.locator('.block-menu.is-slash')).toBeVisible();
    await block.press('Enter');
    const whiteboardBlock = page.locator('.block-whiteboard');
    await expect(whiteboardBlock).toBeVisible();
    await whiteboardBlock.hover();
    await whiteboardBlock.getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    const boardMenu = page.locator('.block-action-menu');
    await expect(boardMenu).toBeVisible();
    await expect(page.getByLabel('Search block actions', { exact: true })).toBeFocused();
    await boardMenu.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
    const turnMenu = boardMenu.getByRole('menu', { name: 'Turn into' });
    await expect(turnMenu.getByRole('menuitem', { name: 'Text', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(turnMenu.getByRole('menuitem', { name: 'Heading 1', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
    const canvas = await page.locator('.whiteboard-canvas').boundingBox();
    expect(canvas).not.toBeNull();
    await page.mouse.move(canvas!.x + 80, canvas!.y + 80);
    await page.mouse.down();
    await page.mouse.move(canvas!.x + 220, canvas!.y + 180, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator('.whiteboard-element')).toHaveCount(1);
    await page.locator('.whiteboard-svg').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(page.locator('.whiteboard-element')).toHaveCount(2);
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      const board = detail.blocks.find((item) => item.kind === 'whiteboard');
      return Array.isArray(board?.data.elements) ? board.data.elements.length : 0;
    })).toBe(2);
    await page.evaluate(async (audioUrl) => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      await window.alDafter.blocks.insert(current.id, [
        { kind: 'heading4', content: '<p>Fourth heading</p>' },
        { kind: 'table', data: { rows: [['A', 'B'], ['C', 'D']] } },
        { kind: 'image', data: { url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', caption: 'Pixel' } },
        { kind: 'audio', data: { url: audioUrl, caption: 'Audio caption' } },
        { kind: 'embed', data: { url: 'https://example.com' } },
        { kind: 'toc' },
        { kind: 'equation', data: { expression: 'E = mc²' } },
        { kind: 'toggle', content: '<p>Toggle heading</p>', data: { collapsed: false } },
        { kind: 'paragraph', content: '<p>Nested text</p>', data: { indent: 1 } },
      ]);
    }, silentWavDataUrl());
    await app.close();
    app = undefined;
    const reopened = await launch(dataDir);
    app = reopened.app;
    const restored = reopened.page;
    await expect(restored.locator('.whiteboard-element')).toHaveCount(2);
    await expect(restored.locator('.block-heading4')).toBeVisible();
    await expect(restored.locator('.simple-table-block')).toBeVisible();
    await expect(restored.locator('.image-block img')).toBeVisible();
    await expect(restored.locator('.audio-block')).toBeVisible();
    await expect(restored.getByLabel('Audio caption', { exact: true })).toHaveValue('Audio caption');
    await expect.poll(() => restored.locator('.audio-block audio').evaluate((element) => (element as HTMLAudioElement).error?.code ?? 0)).toBe(0);
    await expect.poll(() => restored.locator('.audio-block audio').evaluate((element) => (element as HTMLAudioElement).readyState)).toBeGreaterThanOrEqual(1);
    await expect(restored.locator('.embed-block-preview')).toBeVisible();
    await expect(restored.locator('.toc-block')).toBeVisible();
    await expect(restored.locator('.equation-block')).toBeVisible();
    await expect(restored.locator('.block-toggle')).toBeVisible();
    const boardId = await restored.locator('.block-whiteboard').getAttribute('data-block-id');
    const boardBlock = restored.locator(`[data-block-id="${boardId}"]`);
    const restoredMenu = restored.locator('.block-action-menu');
    await boardBlock.hover();
    await boardBlock.getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    await restoredMenu.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
    await restoredMenu.getByRole('menu', { name: 'Turn into' }).getByRole('menuitem', { name: 'Text', exact: true }).click();
    await expect(boardBlock).toHaveClass(/block-paragraph/);
    await boardBlock.hover();
    await boardBlock.getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    await restoredMenu.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
    await restoredMenu.getByRole('menu', { name: 'Turn into' }).getByRole('menuitem', { name: 'Whiteboard', exact: true }).click();
    await expect(boardBlock.locator('.whiteboard-element')).toHaveCount(2);
    await restored.getByLabel('Equation expression', { exact: true }).fill('x = y + 1');
    await expect(restored.getByLabel('Equation expression', { exact: true })).toHaveValue('x = y + 1');
    await restored.getByLabel('Image caption', { exact: true }).fill('Local caption');
    await restored.locator('.image-block').hover();
    await restored.getByRole('button', { name: 'Align image right', exact: true }).click();
    await restored.getByRole('button', { name: 'Image size small', exact: true }).click();
    await expect(restored.locator('.image-block > img')).toHaveAttribute('style', /width: 50%/);
    await expect(restored.locator('.image-block')).toHaveClass(/align-right/);
    await expect.poll(() => restored.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      const image = detail.blocks.find((item) => item.kind === 'image');
      return image ? { caption: image.data.caption, align: image.data.align, width: image.data.width } : null;
    })).toEqual({ caption: 'Local caption', align: 'right', width: 50 });
    await restored.getByLabel('Web embed URL', { exact: true }).fill('https://example.org');
    await expect(restored.getByLabel('Web embed URL', { exact: true })).toHaveValue('https://example.org');
    await restored.getByRole('button', { name: 'Add comment', exact: true }).click();
    await restored.getByLabel('Add a comment', { exact: true }).fill('Root comment');
    await restored.getByRole('button', { name: 'Send comment', exact: true }).click();
    const root = restored.locator('.page-comment:not(.is-reply)').filter({ hasText: 'Root comment' }).first();
    await root.hover();
    await root.locator(':scope > .page-comment-body > .page-comment-actions').getByRole('button', { name: 'Comment actions', exact: true }).click();
    await root.getByRole('button', { name: 'Reply', exact: true }).click();
    await restored.getByLabel('Write a reply', { exact: true }).fill('Thread reply');
    await restored.getByRole('button', { name: 'Send reply', exact: true }).click();
    await expect(restored.getByText('Thread reply', { exact: true })).toBeVisible();
    await root.hover();
    await root.locator(':scope > .page-comment-body > .page-comment-actions').getByRole('button', { name: 'Comment actions', exact: true }).click();
    await root.getByRole('button', { name: 'Resolve', exact: true }).click();
    await expect(root.locator('.comment-resolved')).toBeVisible();
    await app.close();
    app = undefined;
    const commented = await launch(dataDir);
    app = commented.app;
    await expect(commented.page.getByText('Root comment', { exact: true })).toBeVisible();
    await expect(commented.page.getByText('Thread reply', { exact: true })).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('uses Notion-style block handles for duplicate, add-below, and keyboard dismissal', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    const firstBlock = page.locator('.page-block').first();
    await firstBlock.locator('.block-editor').fill('Duplicate this block');
    await page.locator('.editor-title').click();
    await expect(firstBlock).toBeVisible();
    await firstBlock.hover();
    await firstBlock.getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    const handleMenu = page.locator('.block-action-menu');
    await expect(handleMenu).toBeVisible();
    await expect(page.getByLabel('Search block actions', { exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(handleMenu.getByRole('menuitem', { name: 'Turn into', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(handleMenu.getByRole('menuitem', { name: 'Color', exact: true })).toBeFocused();
    await handleMenu.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
    const turnMenu = handleMenu.getByRole('menu', { name: 'Turn into' });
    await expect(turnMenu.getByRole('menuitem', { name: 'Text', exact: true })).toBeVisible();
    await expect(turnMenu.getByRole('menuitem', { name: 'Heading 1', exact: true })).toBeVisible();
    await handleMenu.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
    await expect(page.locator('.page-block')).toHaveCount(2);
    await expect(page.locator('.block-editor').filter({ hasText: 'Duplicate this block' })).toHaveCount(2);

    const duplicate = page.locator('.page-block').nth(1);
    await duplicate.hover();
    const addBelow = duplicate.getByRole('button', { name: 'Click to add below. Alt-click to add a block above', exact: true });
    const handle = duplicate.getByRole('button', { name: 'Drag to move, click to open menu', exact: true });
    const addBox = await addBelow.boundingBox();
    const handleBox = await handle.boundingBox();
    expect(addBox?.width).toBe(24);
    expect(handleBox?.width).toBe(18);
    expect(await addBelow.evaluate((el) => getComputedStyle(el).height)).toBe('24px');
    expect(await handle.evaluate((el) => getComputedStyle(el).height)).toBe('24px');
    expect(Math.abs((addBox?.y ?? 0) - (handleBox?.y ?? 0))).toBeLessThanOrEqual(1);
    await addBelow.click();
    await expect(page.locator('.page-block')).toHaveCount(3);
    await expect(page.locator('.block-editor').nth(2)).toBeFocused();

    await page.locator('.page-block').first().hover();
    await page.locator('.page-block').first().getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.block-action-menu')).toHaveCount(0);
    await expect(page.locator('.page-block').first().getByRole('button', { name: 'Drag to move, click to open menu', exact: true })).toBeFocused();
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.filter((block) => block.content.includes('Duplicate this block')).length;
    })).toBe(2);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('reorders blocks with Notion keyboard shortcuts and drag-and-drop', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    let block = page.locator('.block-editor').first();
    await block.fill('Alpha'); await block.press('Enter');
    block = page.locator('.block-editor').nth(1);
    await block.fill('Beta'); await block.press('Enter');
    block = page.locator('.block-editor').nth(2);
    await block.fill('Gamma');
    const topLevel = page.locator('.page-blocks > .page-block');
    await expect(topLevel).toHaveCount(3);
    await topLevel.nth(0).locator('.block-editor').press('Control+Shift+ArrowDown');
    await expect.poll(() => topLevel.locator('.block-editor').allTextContents()).toEqual(['Beta', 'Alpha', 'Gamma']);
    const targetBox = await topLevel.nth(2).boundingBox();
    expect(targetBox).not.toBeNull();
    await topLevel.nth(0).hover();
    const dragHandle = topLevel.nth(0).getByRole('button', { name: 'Drag to move, click to open menu', exact: true });
    await expect(dragHandle.locator('..')).toHaveCSS('opacity', '1');
    const handleBox = await dragHandle.boundingBox();
    expect(handleBox).not.toBeNull();
    await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox!.x + 100, targetBox!.y + targetBox!.height - 2, { steps: 8 });
    await expect(topLevel.nth(2)).toHaveClass(/is-drop-after/);
    await page.mouse.up();
    await expect.poll(() => topLevel.locator('.block-editor').allTextContents()).toEqual(['Alpha', 'Gamma', 'Beta']);
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.map((item) => item.content.replace(/<[^>]+>/g, ''));
    })).toEqual(['Alpha', 'Gamma', 'Beta']);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('formats, duplicates, transforms, and deletes a multi-block selection', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    let block = page.locator('.block-editor').first();
    await block.fill('Alpha'); await block.press('Enter');
    block = page.locator('.block-editor').nth(1);
    await block.fill('Beta'); await block.press('Enter');
    block = page.locator('.block-editor').nth(2);
    await block.fill('Gamma');
    const topLevel = page.locator('.page-blocks > .page-block');
    const selectBlocks = async (start: number, end: number): Promise<void> => {
      await page.evaluate(({ start, end }) => {
        const editors = Array.from(document.querySelectorAll<HTMLElement>('.page-blocks > .page-block > .block-editor'));
        const range = document.createRange();
        range.setStart(editors[start]!, 0);
        range.setEnd(editors[end]!, editors[end]!.childNodes.length);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.querySelector('.page-blocks')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      }, { start, end });
    };
    await selectBlocks(0, 1);
    const toolbar = page.getByRole('toolbar', { name: 'Text formatting' });
    await expect(toolbar).toBeVisible();
    const toolbarBox = await toolbar.boundingBox();
    const panelBox = await toolbar.locator('.format-toolbar-panel').boundingBox();
    expect(toolbarBox!.width).toBeGreaterThan(300);
    expect(toolbarBox!.height).toBeLessThan(60);
    expect(panelBox!.width).toBeGreaterThan(280);
    expect(panelBox!.height).toBeLessThan(60);
    await toolbar.getByRole('button', { name: 'Bold', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.slice(0, 2).map((item) => /<(b|strong)>/.test(item.content));
    })).toEqual([true, true]);
    await expect(toolbar).toHaveAttribute('data-selected-count', '2');
    expect(await page.evaluate(() => window.getSelection()?.toString())).toContain('Alpha');
    await page.keyboard.press('Control+Shift+S');
    await page.keyboard.press('Control+E');
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.slice(0, 2).map((item) => item.content.includes('<code>') && /(line-through|<s>|<strike>|<del>)/.test(item.content));
    })).toEqual([true, true]);

    await toolbar.getByRole('button', { name: 'Duplicate selection', exact: true }).click();
    await expect(topLevel).toHaveCount(5);
    expect(await topLevel.locator('.block-editor').allTextContents()).toEqual(['Alpha', 'Alpha', 'Beta', 'Beta', 'Gamma']);
    await selectBlocks(0, 1);
    await toolbar.getByRole('button', { name: /Normal Text|Text/ }).click();
    await page.getByRole('menu', { name: 'Block type' }).getByRole('menuitem', { name: 'Heading 1', exact: true }).click();
    await expect(topLevel.nth(0)).toHaveClass(/block-heading1/);
    await expect(topLevel.nth(1)).toHaveClass(/block-heading1/);
    await selectBlocks(0, 1);
    await toolbar.getByRole('button', { name: 'Delete selection', exact: true }).click();
    await expect(topLevel).toHaveCount(3);
    expect(await topLevel.locator('.block-editor').allTextContents()).toEqual(['Beta', 'Beta', 'Gamma']);
    await page.evaluate(() => {
      const editor = document.querySelectorAll<HTMLElement>('.page-blocks > .page-block > .block-editor')[2]!;
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      const text = walker.nextNode();
      if (!text) throw new Error('Text node missing');
      const range = document.createRange();
      range.setStart(text, 1);
      range.setEnd(text, 4);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.querySelector('.page-blocks')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await toolbar.getByRole('button', { name: 'Inline code', exact: true }).click();
    const gamma = topLevel.nth(2).locator('.block-editor');
    expect(await gamma.textContent()).toBe('Gamma');
    expect(await gamma.innerHTML()).toContain('<code>amm</code>');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('creates an inline subpage block from the slash command menu (Section 0.5)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('/page');
    const menu = page.locator('.block-menu.is-slash');
    await expect(menu.getByRole('menuitem', { name: 'Page', exact: true })).toBeVisible();
    await block.press('Enter');
    // Normal inline `page` block, drag-reorderable, not a fake Subpages box.
    const pageBlock = page.locator('.block-page').first();
    await expect(pageBlock).toBeVisible();
    await expect(pageBlock.locator('a.inline-page-block')).toHaveAttribute('href', /^#page=/);
    await expect(pageBlock).toContainText('Untitled');
    await expect(page.locator('.subpages')).toHaveCount(0);
    const childPageId = (await pageBlock.locator('a.inline-page-block').getAttribute('href'))!.replace('#page=', '');
    await expect.poll(() => page.evaluate(async (id) => {
      const pages = await window.alDafter.pages.list(false);
      const child = pages.find((item) => item.id === id);
      if (!child) return null;
      return { title: child.title, parentTitle: pages.find((item) => item.id === child.parentId)?.title ?? null };
    }, childPageId)).toMatchObject({ title: '', parentTitle: 'New page' });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('duplicates and moves pages and opens comments from the top bar', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.keyboard.press('Control+n');
    await page.locator('.editor-title').fill('Move me');
    await page.locator('.editor-title').press('Enter');
    await page.locator('.block-editor').first().fill('Content copied with the page');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.pages.list(false)).some((item) => item.title === 'Move me'))).toBe(true);
    await page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => item.title === 'Move me');
      if (!current) throw new Error('Source page missing');
      await window.alDafter.blocks.insert(current.id, Array.from({ length: 200 }, (_, index) => ({ kind: 'paragraph', content: `<p>Bulk block ${index + 1}</p>` })));
    });

    await expect(page.getByLabel('Add a comment', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Comments', exact: true }).click();
    await expect(page.getByLabel('Add a comment', { exact: true })).toBeFocused();
    await page.getByLabel('Add a comment', { exact: true }).fill('A local comment');
    await page.getByRole('button', { name: 'Send comment', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Comments, 1', exact: true })).toBeVisible();

    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    const actions = page.getByRole('menu', { name: 'Page actions' });
    await expect(page.getByLabel('Search page actions', { exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(actions.getByRole('menuitem', { name: /^Copy link/ })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(actions.getByRole('menuitem', { name: 'Copy page contents', exact: true })).toBeFocused();
    await actions.getByRole('menuitem', { name: 'Copy page contents', exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('Content copied with the page');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Duplicate/ }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Move me copy');
    await expect(page.locator('.block-editor').first()).toContainText('Content copied with the page');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const copy = pages.find((item) => item.title === 'Move me copy');
      return copy ? (await window.alDafter.pages.get(copy.id)).blocks.length : 0;
    })).toBe(201);

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Move to', exact: true }).click();
    const moveDialog = page.getByRole('dialog', { name: 'Move to' });
    await expect(moveDialog).toBeVisible();
    await moveDialog.getByRole('option', { name: /Ideas/ }).click();
    await moveDialog.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(moveDialog).toHaveCount(0);
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const copy = pages.find((item) => item.title === 'Move me copy');
      const destination = pages.find((item) => item.title === 'Ideas');
      return Boolean(copy && destination && copy.parentId === destination.id);
    })).toBe(true);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('serializes a pending title save before moving a page', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_PAGE_DELAY_MS: '2000' });
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').fill('Pending title before move');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Move to', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Move to' });
    await dialog.getByRole('option', { name: /Ideas/ }).click();
    await dialog.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'More page actions', exact: true })).toBeFocused();
    await expect(page.locator('.editor-title')).toHaveValue('Pending title before move');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const moved = pages.find((item) => item.title === 'Pending title before move');
      const destination = pages.find((item) => item.title === 'Ideas');
      return Boolean(moved && destination && moved.parentId === destination.id);
    })).toBe(true);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('does not replace a dirty editor when a delayed remote refresh completes', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, {
      AL_DAFTER_TEST_PAGE_GET_DELAY_MS: '1200',
      AL_DAFTER_TEST_BLOCK_DELAY_MS: '1500',
    });
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await expect(block).toBeVisible();
    await page.clock.install();
    await page.evaluate(() => history.replaceState(null, '', '?dirty-refresh-test'));
    const external = Vault.open(dataDir);
    const current = external.listPages(false).find((item) => !item.hiddenInTree)!;
    external.updatePage(current.id, { title: 'Remote refresh title', expectedRevision: current.revision });
    external.close();
    await page.clock.fastForward(2000);
    await block.fill('Local edit during delayed refresh');
    await page.waitForTimeout(1500);
    await expect(block).toContainText('Local edit during delayed refresh');
    await expect(page.locator('.editor-title')).toHaveValue('New page');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Phase 2 renders inline math, KaTeX equations, bookmarks, and large quotes', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.keyboard.press('Control+n');
    const first = page.locator('.block-editor').first();
    await first.click();
    await first.pressSequentially('Inline $$x^2$$');
    await expect(page.locator('.inline-equation .katex')).toHaveCount(1);
    await first.press('Enter');
    const equation = page.locator('.block-editor').nth(1);
    await equation.fill('/equation');
    await equation.press('Enter');
    const expression = page.getByRole('textbox', { name: 'Equation expression', exact: true });
    await expect(expression).toBeVisible();
    await expression.fill('\\frac{a}{b}');
    await expect(page.locator('.equation-preview .katex')).toBeVisible();
    await expression.fill('\\invalid{');
    await expect(page.locator('.equation-error')).toContainText('Undefined control sequence');
    await expression.press('Tab');
    await page.waitForTimeout(700);

    await page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      let current: Awaited<ReturnType<typeof window.alDafter.pages.list>>[number] | undefined;
      for (const candidate of pages) {
        const candidateDetail = await window.alDafter.pages.get(candidate.id);
        if (candidateDetail.blocks.some((block) => block.content.includes('inline-equation'))) {
          current = candidate;
          break;
        }
      }
      if (!current) throw new Error('Phase 2 page missing');
      const detail = await window.alDafter.pages.get(current.id);
      const afterId = detail.blocks.at(-1)?.id ?? null;
      await window.alDafter.blocks.insert(current.id, [
        { kind: 'bookmark', afterId, data: { url: 'https://www.notion.com/help', title: 'Notion Help', description: 'Documentation' } },
      ]);
    });
    await page.locator('.page-tree-row').filter({ hasText: 'Untitled' }).locator('.tree-page-link').click();
    await expect(page.getByRole('textbox', { name: 'Bookmark title', exact: true })).toHaveValue('Notion Help');
    await expect(page.locator('.bookmark-card')).toContainText('https://www.notion.com/help');
    await page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      let current: Awaited<ReturnType<typeof window.alDafter.pages.list>>[number] | undefined;
      for (const candidate of pages) {
        const candidateDetail = await window.alDafter.pages.get(candidate.id);
        if (candidateDetail.blocks.some((block) => block.content.includes('inline-equation'))) {
          current = candidate;
          break;
        }
      }
      if (!current) throw new Error('Phase 2 page missing');
      const detail = await window.alDafter.pages.get(current.id);
      await window.alDafter.blocks.insert(current.id, [{ kind: 'quote', content: '<p>Large quotation</p>', data: { size: 'large' }, afterId: detail.blocks.at(-1)?.id ?? null }]);
    });
    await page.locator('.page-tree-row').filter({ hasText: 'Untitled' }).locator('.tree-page-link').click();
    await expect(page.locator('.quote-large')).toContainText('Large quotation');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Phase 2 inserts canonical page mentions and supports undo and redo', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.keyboard.press('Control+n');
    const first = page.locator('.block-editor').first();
    await first.click();
    await first.pressSequentially('@Ideas');
    await expect(page.getByRole('listbox', { name: 'Mention a page' })).toBeVisible();
    await page.getByRole('option', { name: /Ideas/ }).click();
    await expect(page.locator('.notion-page-mention-token')).toContainText('Ideas');
    await expect(page.locator('.notion-page-mention-token')).toHaveAttribute('data-page-id', /./);
    await page.waitForTimeout(700);
    await first.fill('Undo target');
    await page.waitForTimeout(700);
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled();
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      for (const candidate of pages) {
        const detail = await window.alDafter.pages.get(candidate.id);
        if (detail.blocks.some((block) => block.content.includes('notion-page-mention-token'))) {
          return detail.blocks.map((block) => block.content).join('');
        }
      }
      return '';
    })).not.toContain('Undo target');
    await expect(first).not.toContainText('Undo target');
    await page.keyboard.press('Control+Shift+z');
    await expect(first).toContainText('Undo target');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Phase 2 shows canonical backlinks and a searchable read-only Trash preview', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const ids = await page.evaluate(async () => {
      const target = await window.alDafter.pages.create({ title: 'Lifecycle target', icon: '🎯' });
      const source = await window.alDafter.pages.create({ title: 'Lifecycle source', icon: '🔗' });
      await window.alDafter.blocks.insert(source.page.id, [{ kind: 'paragraph', content: `<p><a href=\"#page=${target.page.id}\" data-page-id=\"${target.page.id}\">Lifecycle target</a></p>` }]);
      await window.alDafter.blocks.insert(target.page.id, [{ kind: 'paragraph', content: '<p>Trashed preview content</p>' }]);
      return { target: target.page.id, source: source.page.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Lifecycle target' }).locator('.tree-page-link').click();
    await expect(page.getByRole('button', { name: '1 backlink', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '1 backlink', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Backlinks' })).toContainText('Lifecycle source');
    await page.keyboard.press('Escape');
    await page.evaluate(async (id) => { await window.alDafter.pages.trash(id); }, ids.target);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Quick actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search pages in Trash' }).fill('Lifecycle target');
    await expect(page.locator('.trash-row')).toContainText('Lifecycle target');
    await expect(page.locator('.trash-preview')).toContainText('Trashed preview content');
    await expect(page.locator('.trash-preview')).toContainText('This page is in Trash');
    await page.locator('.trash-row').getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.locator('.trash-row')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
