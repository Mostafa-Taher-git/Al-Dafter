import { test, expect, mkdtempSync, rmSync, tmpdir, join, DatabaseSync, electron, Vault, launch, openFirstPage, openSettings, removeTestDir, silentWavDataUrl, seedSprint5Database } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

test('serializes delayed autosaves and queues title/favorite mutations', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, {
      AL_DAFTER_TEST_BLOCK_DELAY_MS: '2000',
      AL_DAFTER_TEST_PAGE_DELAY_MS: '2000',
    });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    const block = page.locator('.bn-inline-content').first();
    await block.fill('النسخة الأولى');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('النسخة الثانية');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks[0]?.content ?? '';
    })).toContain('النسخة الثانية');

    await page.locator('.editor-title').fill('عنوان بعد السباق');
    await page.getByRole('button', { name: 'Add to Favorites', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Remove from Favorites', exact: true })).toHaveClass(/is-favorite/);
    await expect(page.locator('.editor-title')).toHaveValue('عنوان بعد السباق');
    await expect(page.locator('.save-state')).not.toHaveClass(/is-saving/);

    await block.fill('النسخة الثالثة');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await page.locator('.editor-title').fill('عنوان ثابت أثناء الحفظ');
    await expect(page.locator('.save-state')).not.toHaveClass(/is-saving/);
    await expect(page.locator('.editor-title')).toHaveValue('عنوان ثابت أثناء الحفظ');
    await page.locator('.editor-title').press('Enter');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)?.title))
      .toBe('عنوان ثابت أثناء الحفظ');
    await expect(page.locator('.save-state')).not.toHaveClass(/is-saving/);

    await page.locator('.editor-title').fill('عنوان قديم أثناء الحفظ');
    await page.locator('.editor-title').press('Enter');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await page.locator('.editor-title').fill('عنوان أحدث أثناء الحفظ');
    await expect(page.locator('.save-state')).not.toHaveClass(/is-saving/);
    await expect(page.locator('.editor-title')).toHaveValue('عنوان أحدث أثناء الحفظ');
    await page.locator('.editor-title').press('Enter');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)?.title))
      .toBe('عنوان أحدث أثناء الحفظ');
    const errors = await page.locator('.toast.error').allTextContents();
    expect(errors.join(' ')).not.toMatch(/changed in another window/);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('retries a transient block save without losing the draft', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_FAIL_BLOCK_ONCE: '1' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    await page.locator('.bn-inline-content').first().fill('Draft survives a transient failure');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks[0]?.content ?? '';
    })).toContain('Draft survives a transient failure');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('keeps a successful save when page refresh fails once', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_FAIL_PAGE_GET_ONCE: '1' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    await page.locator('.bn-inline-content').first().fill('Saved before refresh failed');
    await expect.poll(() => page.evaluate(async () => {
      try {
        const pages = await window.alDafter.pages.list(false);
        const target = pages.find((item) => !item.hiddenInTree)!;
        const detail = await window.alDafter.pages.get(target.id);
        return detail.blocks[0]?.content ?? '';
      } catch {
        // The one injected pages:get failure may land on this probe instead of
        // the app's own post-save refresh; the save itself must still survive.
        return '';
      }
    })).toContain('Saved before refresh failed');
    await expect(page.locator('.toast.error')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('web-style background flush invalidates an older in-flight save', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    const block = page.locator('.bn-inline-content').first();
    await block.fill('Older in-flight draft');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('Newer flushed draft');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await block.fill('Third current draft');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks[0]?.content ?? '';
    })).toContain('Third current draft');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('background flush keeps the authoritative revision after a delayed response', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_RESPONSE_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    const block = page.locator('.bn-inline-content').first();
    await block.fill('Committed older draft');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('Flushed newer draft');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await block.fill('Current third draft');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks[0]?.content ?? '';
    })).toContain('Current third draft');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('dismissal flush reconciles a committed in-flight save', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_RESPONSE_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    const block = page.locator('.bn-inline-content').first();
    await block.fill('Committed before dismissal');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('Latest draft at dismissal');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await app.close();
    app = undefined;
    const reopened = await launch(dataDir);
    app = reopened.app;
    await openFirstPage(reopened.page);
    await reopened.page.locator('.editor-title').press('Enter');
    await reopened.page.waitForSelector('.bn-inline-content');
    await expect(reopened.page.locator('.bn-inline-content').first()).toContainText('Latest draft at dismissal');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('dismissal flush reconciles sanitized in-flight markup', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_RESPONSE_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    const block = page.locator('.bn-inline-content').first();
    await block.evaluate((element) => {
      element.innerHTML = '<p>Safe <strong>markup</strong></p><script>bad()</script>';
      element.dispatchEvent(new InputEvent('input', { bubbles: true }));
    });
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('Newer after sanitized markup');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await app.close();
    app = undefined;
    const reopened = await launch(dataDir);
    app = reopened.app;
    await openFirstPage(reopened.page);
    await reopened.page.locator('.editor-title').press('Enter');
    await reopened.page.waitForSelector('.bn-inline-content');
    await expect(reopened.page.locator('.bn-inline-content').first()).toContainText('Newer after sanitized markup');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('dismissal flush preserves an empty latest draft', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_RESPONSE_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    const block = page.locator('.bn-inline-content').first();
    await block.fill('Committed text');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await app.close();
    app = undefined;
    const reopened = await launch(dataDir);
    app = reopened.app;
    await openFirstPage(reopened.page);
    await reopened.page.locator('.editor-title').press('Enter');
    await reopened.page.waitForSelector('.bn-inline-content');
    await expect(reopened.page.locator('.bn-inline-content').first()).toHaveText('');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('flushes the latest block edit when the app closes immediately', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    await openFirstPage(launched.page);
    await launched.page.locator('.editor-title').press('Enter');
    await launched.page.waitForSelector('.bn-inline-content');
    await launched.page.locator('.bn-inline-content').first().fill('آخر كلمة قبل الإغلاق');
    await app.close();
    app = undefined;

    const reopened = await launch(dataDir);
    app = reopened.app;
    await openFirstPage(reopened.page);
    await reopened.page.locator('.editor-title').press('Enter');
    await reopened.page.waitForSelector('.bn-inline-content');
    await expect(reopened.page.locator('.bn-inline-content').first()).toContainText('آخر كلمة قبل الإغلاق');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});



