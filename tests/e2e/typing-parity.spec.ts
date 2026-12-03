import { test, expect } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from './helpers.js';

// Batch 4 — typing/blocks parity. Evidence: notion.com/help/writing-and-editing-basics
// and notion.com/help/keyboard-shortcuts (TEXT, captured 2026-12-03 under .parity/site/).

test.describe('markdown line shortcuts (help TEXT)', () => {
  test('"+" and a./i. create lists, "[]" creates a to-do, double-quote creates a quote', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
    const launched = await launch(dataDir);
    try {
      const { page } = launched;
      await page.locator('.editor-title').press('Enter');
      let block = page.locator('.block-editor').first();

      await block.fill('+'); await page.keyboard.press('Space');
      await expect(page.locator('.page-block').first()).toHaveClass(/block-bulleted/);
      await block.fill('one'); await block.press('Enter');

      block = page.locator('.block-editor').nth(1);
      await block.fill('a.'); await page.keyboard.press('Space');
      await expect(page.locator('.page-block').nth(1)).toHaveClass(/block-numbered/);
      await block.fill('two'); await block.press('Enter');

      block = page.locator('.block-editor').nth(2);
      await block.fill('i.'); await page.keyboard.press('Space');
      await expect(page.locator('.page-block').nth(2)).toHaveClass(/block-numbered/);
      await block.fill('three'); await block.press('Enter');

      block = page.locator('.block-editor').nth(3);
      await block.fill('[]'); await page.keyboard.press('Space');
      await expect(page.locator('.page-block').nth(3)).toHaveClass(/block-checklist/);
      await block.fill('four'); await block.press('Enter');

      block = page.locator('.block-editor').nth(4);
      await block.fill('"'); await page.keyboard.press('Space');
      await expect(page.locator('.page-block').nth(4)).toHaveClass(/block-quote/);
    } finally {
      await launched.app.close();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

test('inline markdown style converts while typing (help TEXT)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.click();
    await page.keyboard.type('make **bold** then *italic* then `code` then ~strike~');
    const text = await block.evaluate((el) => (el.textContent ?? '').replace(/\u200B/g, ''));
    expect(text).toBe('make bold then italic then code then strike');
    const html = await block.evaluate((el) => el.innerHTML);
    expect(html).toMatch(/<(strong|b)>bold<\/(strong|b)>/);
    expect(html).toMatch(/<(em|i)>italic<\/(em|i)>/);
    expect(html).toContain('<code>code</code>');
    expect(html.toLowerCase()).toMatch(/<strike>strike<\/strike>|line-through/);
  } finally {
    await launched.app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('backspace at the start of a paragraph merges it with the previous block', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await page.locator('.editor-title').press('Enter');
    const first = page.locator('.block-editor').first();
    await first.fill('Alpha');
    await first.press('Enter');
    const second = page.locator('.block-editor').nth(1);
    await second.fill('Beta');
    await second.click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await expect(page.locator('.page-block')).toHaveCount(1);
    await expect(page.locator('.block-editor').first()).toHaveText('AlphaBeta');
  } finally {
    await launched.app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('shift+enter keeps one block (line break)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('line one');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('line two');
    await expect(page.locator('.page-block')).toHaveCount(1);
    expect(await block.evaluate((el) => el.textContent ?? '')).toContain('line one');
    expect(await block.evaluate((el) => el.textContent ?? '')).toContain('line two');
  } finally {
    await launched.app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('esc / ctrl+a select blocks, shift+down expands, backspace deletes (help TEXT)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await page.locator('.editor-title').press('Enter');
    const first = page.locator('.block-editor').first();
    await first.fill('One');
    await first.press('Enter');
    await page.locator('.block-editor').nth(1).fill('Two');
    await page.locator('.block-editor').nth(1).press('Enter');
    await page.locator('.block-editor').nth(2).fill('Three');
    const toolbar = page.getByRole('toolbar', { name: 'Text formatting' });
    const count = async (): Promise<number> =>
      Number(await toolbar.getAttribute('data-selected-count').catch(() => '0') ?? '0');

    // esc selects the current block; esc again clears (help TEXT)
    await page.locator('.block-editor').nth(1).click();
    await page.keyboard.press('Escape');
    await expect(toolbar).toBeVisible();
    expect(await count()).toBe(1);
    await page.keyboard.press('Escape');
    await expect(toolbar).toBeHidden();

    // ctrl+a selects the current block; again selects the whole page
    await page.locator('.block-editor').nth(1).click();
    await page.keyboard.press('Control+a');
    await expect(toolbar).toBeVisible();
    expect(await count()).toBe(1);
    await page.keyboard.press('Control+a');
    await expect.poll(count).toBe(3);

    // back to a single-block selection, shift+down expands by one
    await page.keyboard.press('Escape');
    await page.locator('.block-editor').nth(0).click();
    await page.keyboard.press('Control+a');
    await expect.poll(count).toBe(1);
    await page.keyboard.press('Shift+ArrowDown');
    await expect.poll(count).toBe(2);

    // backspace deletes the selected blocks (help TEXT)
    await page.keyboard.press('Backspace');
    await expect.poll(() => page.locator('.page-block').count()).toBe(1);
    await expect(page.locator('.block-editor').first()).toHaveText('Three');
  } finally {
    await launched.app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('ctrl+shift+0..8 converts block kinds (help TEXT)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('Heading me');
    await block.click();
    await page.keyboard.press('Control+Shift+1');
    await expect(page.locator('.page-block').first()).toHaveClass(/block-heading1/);
    await page.keyboard.press('Control+Shift+5');
    await expect(page.locator('.page-block').first()).toHaveClass(/block-bulleted/);
    await page.keyboard.press('Control+Shift+0');
    await expect(page.locator('.page-block').first()).toHaveClass(/block-paragraph/);
  } finally {
    await launched.app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('slash commands: /h1 alias, /turn submenu, /delete action (help TEXT)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await page.locator('.editor-title').press('Enter');
    let block = page.locator('.block-editor').first();
    await block.fill('/h1');
    await expect(page.getByRole('menu', { name: 'Block types' })).toContainText('Heading 1');
    await block.press('Enter');
    await expect(page.locator('.page-block').first()).toHaveClass(/block-heading1/);

    // /turn opens the Turn into submenu (help TEXT)
    await block.press('Enter');
    block = page.locator('.block-editor').nth(1);
    await block.fill('/turn');
    const menu = page.getByRole('menu', { name: 'Block types' });
    await expect(menu.locator('.block-submenu')).toBeVisible();
    await expect(menu.locator('.block-submenu')).toContainText('Heading 1');
    await page.keyboard.press('Escape');

    // /delete removes the current block (help TEXT "/delete")
    await block.fill('/del');
    await expect(menu).toContainText('Delete');
    await block.press('Enter');
    await expect.poll(() => page.locator('.page-block').count()).toBe(1);
  } finally {
    await launched.app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('inline :emoji autocomplete inserts the emoji (help TEXT)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('go :fire');
    await expect(page.getByRole('listbox', { name: 'Emoji' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(block).toContainText('go 🔥');
    await page.keyboard.type(' and :clapping');
    await expect(page.getByRole('listbox', { name: 'Emoji' })).toBeVisible();
    await page.keyboard.press('Enter');
    const text = await block.evaluate((el) => el.textContent ?? '');
    expect(text).toBe('go 🔥 and 👏');
    // "Note:" style colons do not open the menu (word boundary required)
    await page.keyboard.type(' Note: done');
    await expect(page.getByRole('listbox', { name: 'Emoji' })).toHaveCount(0);
  } finally {
    await launched.app?.close();
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});
