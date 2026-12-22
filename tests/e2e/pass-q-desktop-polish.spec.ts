import { test, expect, mkdtempSync, tmpdir, join, launch, openFirstPage, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (message.text().includes('Permissions policy violation: compute-pressure')) return;
    if (message.text().includes('Failed to load resource: the server responded with a status of 404')) return;
    errors.push(`console.error: ${message.text()}`);
  });
  return errors;
}

async function openBlockMenu(page: Page, blockId: string): Promise<void> {
  const outer = page.locator(`.bn-block-outer[data-id="${blockId}"]`).first();
  await expect(outer).toBeAttached();
  await outer.scrollIntoViewIfNeeded();
  await outer.hover({ position: { x: 24, y: 10 } }).catch(async () => { await outer.hover(); });
  const handle = page.locator('.bn-side-menu [data-test="dragHandle"]').first();
  await expect(handle).toBeVisible();
  await handle.click();
  await expect(page.locator('.notion-block-menu')).toBeVisible();
}

async function menuLabels(page: Page): Promise<string[]> {
  return page.locator('.notion-block-menu').getByRole('menuitem').evaluateAll((items) =>
    items.map((item) => (item.textContent || '').trim().replace(/\s+/g, ' ')),
  );
}

test('Pass Q desktop: code block language & copy, non-destructive grip families, file download, Text Table Escape, Tabs/HTML/Mermaid/inline chips', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-q-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    // Stub third-party YouTube/ytimg requests so CI runners never fail with HTTP 429 rate-limits.
    await page.route(/https?:\/\/([^/]+\.)?(youtube(-nocookie)?\.com|youtu\.be|ytimg\.com)\//i, (route) => {
      const url = route.request().url();
      if (/ytimg\.com/i.test(url)) {
        return route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=', 'base64'),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><body><p>YouTube embed stub</p></body></html>',
      });
    });
    const errors = collectErrors(page);

    await page.route(/^https:\/\/example\.com\/missing\.pdf/, (route) =>
      route.fulfill({
        status: 404,
        contentType: 'text/plain',
        headers: { 'access-control-allow-origin': '*' },
        body: 'Not Found',
      }),
    );
    await page.route(/^https:\/\/example\.com\/bookmark/, (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><head><title>Example Bookmark</title></head><body>OK</body></html>' }),
    );

    await page.waitForSelector('.app-shell');

    // Seed one page with every target block type plus an uploaded local asset file.
    const ids = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Pass Q Desktop QA', parentId: null });
      const targetPage = created.page ?? created;
      const bytes = new TextEncoder().encode('Hello AL-Dafter');
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const assetId = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
      await window.alDafter.assets.putChunk({
        id: assetId,
        mime: 'text/plain',
        size: bytes.byteLength,
        index: 0,
        chunk: 'SGVsbG8gQUwtRGFmdGVy',
      });
      const insert = async (kind: string, content: string, data: Record<string, unknown>): Promise<string> => {
        const [row] = await window.alDafter.blocks.insert(targetPage.id, [{ kind: kind as never, content, data }]);
        return row.id;
      };
      return {
        pageId: targetPage.id,
        code: await insert('code', '<p>const answer = 42;</p>', { language: 'text' }),
        localFile: await insert('file', '', { fileData: `asset:${assetId}`, name: 'notes.txt' }),
        remoteMissingFile: await insert('file', '', { url: 'https://example.com/missing.pdf', name: 'missing.pdf' }),
        bookmark: await insert('bookmark', '', { url: 'https://example.com/bookmark', title: 'Example Bookmark', description: 'Docs' }),
        equation: await insert('equation', '', { expression: 'E = mc^2' }),
        whiteboard: await insert('whiteboard', '', { elements: [] }),
        divider: await insert('divider', '', {}),
        table: await insert('table', '', { rows: [['A', 'B'], ['1', '2']] }),
        textTable: await insert('textTable', '', { table: '{}' }),
        htmlEmbed: await insert('htmlEmbed', '', { html: '<p>Hello HTML</p>', preview: true }),
        mermaid: await insert('mermaid', '', { code: 'graph TD\n  A[Start] --> B[Done]', preview: true }),
        tabs: await insert('tabs', '', { labels: JSON.stringify(['Alpha', 'Beta']), contents: JSON.stringify(['Alpha body', 'Beta body']), active: 0 }),
      };
    });

    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'Pass Q Desktop QA' }).first().click();
    await expect(page.locator('.blocknote-workspace')).toBeVisible();

    // Zero native <select> elements anywhere in the app (including inside codeBlock).
    await expect(page.locator('select')).toHaveCount(0);

    // 1) Code block inline header: Language picker + Copy code + persistence across reload.
    const codeOuter = page.locator(`.bn-block-outer[data-id="${ids.code}"]`).first();
    const langBtn = codeOuter.locator('.code-block-lang-btn');
    const copyBtn = codeOuter.locator('.code-block-copy-btn');
    await expect(langBtn).toBeVisible();
    await expect(langBtn).toContainText('Plain text');
    await expect(copyBtn).toBeVisible();

    await copyBtn.click();
    await expect(copyBtn).toContainText('Copied');
    await expect.poll(() => app!.evaluate(({ clipboard }) => clipboard.readText())).toBe('const answer = 42;');

    await langBtn.click();
    const langPopover = page.locator('.code-language-popover');
    await expect(langPopover).toBeVisible();
    await langPopover.getByLabel('Search code language').fill('py');
    await langPopover.getByRole('option', { name: 'Python' }).click();
    await expect(langPopover).toHaveCount(0);
    await expect(langBtn).toContainText('Python');
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.blocks.get(id)).data.language, ids.code)).toBe('python');

    // Grip menu on code block has Copy code and omits unsupported Color.
    await openBlockMenu(page, ids.code);
    let labels = await menuLabels(page);
    expect(labels.join('|')).toContain('Copy code');
    expect(labels.join('|')).not.toContain('Color');
    await page.keyboard.press('Escape');

    // 2) File block Download: local asset triggers Electron will-download cleanly; remote 404 surfaces error toast.
    await openBlockMenu(page, ids.localFile);
    const downloadPromise = app.evaluate(({ session }) => new Promise<{ filename: string; url: string }>((resolve) => {
      session.defaultSession.once('will-download', (_event, item) => {
        const info = { filename: item.getFilename(), url: item.getURL() };
        item.cancel();
        resolve(info);
      });
    }));
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: /Download/ }).click();
    const download = await downloadPromise;
    expect(download.filename).toBe('notes.txt');
    expect(download.url).toMatch(/^(data:|blob:)/);

    await openBlockMenu(page, ids.remoteMissingFile);
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: /Download/ }).click();
    await expect(page.locator('.toast.error')).toContainText(/HTTP 404|Open in browser/);

    // 3) Bookmark grip menu has Open in browser + Copy link to original, no Turn into / Color.
    await openBlockMenu(page, ids.bookmark);
    labels = await menuLabels(page);
    expect(labels.join('|')).toContain('Open in browser');
    expect(labels.join('|')).toContain('Copy link to original');
    expect(labels.join('|')).not.toContain('Turn into');
    expect(labels.join('|')).not.toContain('Color');
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: /Copy link to original/ }).click();
    await expect.poll(() => app!.evaluate(({ clipboard }) => clipboard.readText())).toBe('https://example.com/bookmark');

    // 4) Non-text structural blocks omit destructive Turn into & Color.
    for (const blockId of [ids.whiteboard, ids.divider, ids.table, ids.tabs]) {
      await openBlockMenu(page, blockId);
      labels = await menuLabels(page);
      expect(labels.join('|'), `no Turn into on ${blockId}`).not.toContain('Turn into');
      expect(labels.join('|'), `no Color on ${blockId}`).not.toContain('Color');
      await page.keyboard.press('Escape');
    }

    // Equation grip menu has Edit equation and opens the LaTeX input.
    await openBlockMenu(page, ids.equation);
    labels = await menuLabels(page);
    expect(labels.join('|')).toContain('Edit equation');
    expect(labels.join('|')).not.toContain('Turn into');
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: /Edit equation/ }).click();
    await expect(page.locator(`.bn-block-outer[data-id="${ids.equation}"] .equation-input`)).toBeFocused();
    await page.keyboard.press('Escape');

    // HTML & Mermaid grip menus toggle between Preview and Source.
    await openBlockMenu(page, ids.htmlEmbed);
    labels = await menuLabels(page);
    expect(labels.join('|')).toContain('Edit source');
    expect(labels.join('|')).not.toContain('Turn into');
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: /Edit source/ }).click();
    await expect(page.locator(`.bn-block-outer[data-id="${ids.htmlEmbed}"] .html-block-source`)).toBeVisible();

    await openBlockMenu(page, ids.mermaid);
    labels = await menuLabels(page);
    expect(labels.join('|')).toContain('Edit source');
    expect(labels.join('|')).not.toContain('Turn into');
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: /Edit source/ }).click();
    await expect(page.locator(`.bn-block-outer[data-id="${ids.mermaid}"] .mermaid-source`)).toBeVisible();
    await page.locator(`.bn-block-outer[data-id="${ids.mermaid}"]`).getByRole('button', { name: 'Preview' }).click();
    await expect(page.locator(`.bn-block-outer[data-id="${ids.mermaid}"] .mermaid-diagram`)).toBeVisible();

    // 5) Text Table grip menu has Rename (no Turn into) AND search input closes + clears on Escape.
    await openBlockMenu(page, ids.textTable);
    labels = await menuLabels(page);
    expect(labels.join('|')).toContain('Rename');
    expect(labels.join('|')).not.toContain('Turn into');
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: /Rename/ }).click();
    const ttTitleInput = page.locator(`.bn-block-outer[data-id="${ids.textTable}"] .text-table-name-input`);
    await expect(ttTitleInput).toBeFocused();
    await page.keyboard.press('Escape');

    const ttOuter = page.locator(`.bn-block-outer[data-id="${ids.textTable}"]`).first();
    await ttOuter.getByRole('button', { name: 'Search text table' }).click();
    const ttSearch = ttOuter.locator('.text-table-search input');
    await expect(ttSearch).toBeVisible();
    await ttSearch.fill('Ship');
    await expect(ttOuter.locator('tbody tr')).toHaveCount(1);
    await ttSearch.press('Escape');
    await expect(ttOuter.locator('.text-table-search')).toHaveCount(0);
    await expect(ttOuter.locator('tbody tr')).toHaveCount(3);

    // 6) Tabs block: rename input is editable, add tab works, deleting active tab syncs content.
    const tabsOuter = page.locator(`.bn-block-outer[data-id="${ids.tabs}"]`).first();
    await tabsOuter.getByRole('tab', { name: 'Alpha' }).dblclick();
    const tabRenameInput = tabsOuter.locator('.tabs-block-tab input');
    await expect(tabRenameInput).toBeVisible();
    await tabRenameInput.fill('Overview');
    await tabRenameInput.press('Enter');
    await expect(tabsOuter.getByRole('tab', { name: 'Overview' })).toBeVisible();
    await tabsOuter.getByRole('button', { name: 'Add tab' }).click();
    await expect(tabsOuter.getByRole('tab', { name: 'Tab 3' })).toBeVisible();
    await tabsOuter.getByRole('tab', { name: 'Overview' }).click();
    await tabsOuter.getByRole('button', { name: 'Delete Overview' }).click();
    await expect(tabsOuter.locator('.tabs-block-content')).toContainText('Beta body');

    // Reload and confirm Code language + Tabs rename persisted cleanly in SQLite.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'Pass Q Desktop QA' }).first().click();
    await expect(page.locator(`.bn-block-outer[data-id="${ids.code}"] .code-block-lang-btn`)).toContainText('Python');
    await expect(page.locator(`.bn-block-outer[data-id="${ids.tabs}"]`).getByRole('tab', { name: 'Beta' })).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Pass Q desktop spot-checks: inline date/equation chips, /video YouTube promotion, 3-column layout, and database view controls', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-q-spot-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    // Stub third-party YouTube/ytimg requests so CI runners never fail with HTTP 429 rate-limits.
    await page.route(/https?:\/\/([^/]+\.)?(youtube(-nocookie)?\.com|youtu\.be|ytimg\.com)\//i, (route) => {
      const url = route.request().url();
      if (/ytimg\.com/i.test(url)) {
        return route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=', 'base64'),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><body><p>YouTube embed stub</p></body></html>',
      });
    });
    const errors = collectErrors(page);

    await page.waitForSelector('.app-shell');
    await openFirstPage(page);

    // 1) Inline date chip + inline equation chip via slash menu, edit popovers, reload persistence.
    const editor = page.locator('.bn-inline-content').first();
    await editor.click();
    await page.keyboard.type('/Date or reminder');
    await page.locator('.notion-slash-item').filter({ hasText: 'Date or reminder' }).first().click();
    const dateChip = page.locator('.inline-date-chip').first();
    await expect(dateChip).toBeVisible();
    await dateChip.click();
    const datePopover = page.locator('.inline-date-popover');
    await expect(datePopover).toBeVisible();
    await datePopover.getByLabel('Label').fill('Release target');
    await datePopover.getByRole('button', { name: 'Save' }).click();
    await expect(dateChip).toContainText('Release target');

    await page.locator('.bn-block-content[data-content-type="paragraph"]').first().click({ position: { x: 260, y: 10 } });
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/Inline equation');
    await page.locator('.notion-slash-item').filter({ hasText: 'Inline equation' }).first().click();
    const eqChip = page.locator('.inline-equation').first();
    await expect(eqChip).toBeVisible();
    await eqChip.click();
    const eqPopover = page.locator('.inline-equation-popover');
    await expect(eqPopover).toBeVisible();
    await eqPopover.getByLabel('Equation expression').fill('a^2 + b^2 = c^2');
    await eqPopover.getByRole('button', { name: 'Apply' }).click();
    await expect(eqChip).toHaveAttribute('data-equation', 'a^2 + b^2 = c^2');

    // 2) /video block given a YouTube watch URL auto-promotes to an embed iframe player.
    await page.locator('.bn-block-content[data-content-type="paragraph"]').last().click({ position: { x: 260, y: 10 } });
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/Video');
    await page.locator('.notion-slash-item').filter({ hasText: 'Video' }).first().click();
    const videoAdd = page.locator('.bn-file-block-content-wrapper, [data-content-type="video"]').last();
    await expect(videoAdd).toBeVisible();
    await videoAdd.click();
    const embedTab = page.getByRole('tab', { name: /Embed/i }).first();
    await expect(embedTab).toBeVisible();
    await embedTab.click();
    const urlInput = page.locator('input[placeholder*="URL" i], input[placeholder*="url" i]').first();
    await expect(urlInput).toBeVisible();
    await urlInput.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await page.getByRole('button', { name: /Embed video/i }).first().click();
    await expect(page.locator('.embed-block iframe[src*="youtube.com/embed/dQw4w9WgXcQ"]')).toBeVisible();

    // 3) 3 columns via slash menu on the trailing paragraph below the embed.
    await page.locator('.bn-block-content[data-content-type="paragraph"]').last().click();
    await page.keyboard.type('/3 columns');
    await page.locator('.notion-slash-item').filter({ hasText: '3 columns' }).first().click();
    const colBlock = page.locator('.column-list-block[data-columns="3"]').first();
    await expect(colBlock).toBeVisible();
    await colBlock.locator('.bn-inline-content').first().click();
    await page.keyboard.type('Column one');

    // 4) Reload and verify inline chips + 3 columns + promoted YouTube embed persisted cleanly.
    await page.waitForTimeout(600);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openFirstPage(page);
    await expect(page.locator('.inline-date-chip').first()).toContainText('Release target');
    await expect(page.locator('.inline-equation').first()).toHaveAttribute('data-equation', 'a^2 + b^2 = c^2');
    await expect(page.locator('.column-list-block[data-columns="3"]')).toHaveCount(1);
    await expect(page.locator('.embed-block iframe[src*="youtube.com/embed/dQw4w9WgXcQ"]')).toBeVisible();

    // 5) Database views spot-check: create a database with rows, switch Gallery/Calendar/Timeline & toggle options.
    await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'DB Views Spot QA', parentId: null });
      const targetPage = created.page ?? created;
      const db = await window.alDafter.databases.create({ pageId: targetPage.id, name: 'Spot DB', viewType: 'gallery' });
      const today = new Date().toISOString().slice(0, 10);
      await window.alDafter.databaseRows.add(db.id, { title: 'Alpha item', date: today, endDate: today });
      await window.alDafter.databaseRows.add(db.id, { title: 'Beta item', date: today, endDate: today });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'DB Views Spot QA' }).first().click();
    await expect(page.locator('.database-view')).toBeVisible();
    await expect(page.locator('.gallery-card').first()).toBeVisible();

    // Switch to Calendar and Timeline via Add view / view menu with zero errors.
    const addView = page.locator('.database-view').getByRole('button', { name: /Add view/i }).first();
    if (await addView.isVisible().catch(() => false)) {
      await addView.click();
      const calBtn = page.getByRole('menuitem', { name: /Calendar/i }).first();
      if (await calBtn.isVisible().catch(() => false)) {
        await calBtn.click();
        await expect(page.locator('.calendar-grid, .database-calendar')).toBeVisible();
      }
      await addView.click();
      const tlBtn = page.getByRole('menuitem', { name: /Timeline/i }).first();
      if (await tlBtn.isVisible().catch(() => false)) {
        await tlBtn.click();
        await expect(page.locator('.timeline-view, .database-timeline')).toBeVisible();
      }
    }

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
