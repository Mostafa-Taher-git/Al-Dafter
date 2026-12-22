import { test, expect } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, openFirstPage } from './helpers.js';

// Batch 4 — typing/blocks parity, migrated to the BlockNote engine.
// Evidence: notion.com/help/writing-and-editing-basics and
// notion.com/help/keyboard-shortcuts (TEXT, captured 2026-12-03).

test.describe('markdown line shortcuts (help TEXT)', () => {
  test('list, to-do and quote markers convert while typing', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
    const launched = await launch(dataDir);
    try {
      const { page } = launched;
      await openFirstPage(page);
      await page.locator('.editor-title').press('Enter');
      const block = page.locator('.bn-inline-content').first();
      await block.click();

      await page.keyboard.type('- ');
      await expect(page.locator("[data-content-type='bulletListItem']")).toHaveCount(1);
      await page.keyboard.type('one');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');

      await page.keyboard.type('1. ');
      await expect(page.locator("[data-content-type='numberedListItem']")).toHaveCount(1);
      await page.keyboard.type('two');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');

      await page.keyboard.type('[] ');
      await expect(page.locator("[data-content-type='checkListItem']")).toHaveCount(1);
      await page.keyboard.type('three');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');

      await page.keyboard.type('> ');
      await expect(page.locator("[data-content-type='quote']")).toHaveCount(1);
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
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.bn-inline-content').first();
    await block.click();
    await page.keyboard.type('make **bold** then *italic* then `code` then ~~strike~~ ');
    const text = await block.evaluate((el) => (el.textContent ?? '').replace(/\u200B/g, ''));
    expect(text).toBe('make bold then italic then code then strike ');
    const html = await block.evaluate((el) => el.innerHTML);
    expect(html).toMatch(/<(strong|b)>bold<\/(strong|b)>/);
    expect(html).toMatch(/<(em|i)>italic<\/(em|i)>/);
    expect(html).toContain('<code>code</code>');
    expect(html.toLowerCase()).toMatch(/<s>strike<\/s>|line-through/);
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
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    const first = page.locator('.bn-inline-content').first();
    await first.click();
    await page.keyboard.type('Alpha');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Beta');
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await expect(first).toHaveText('AlphaBeta');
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
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.bn-inline-content').first();
    await block.fill('line one');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('line two');
    const text = await block.evaluate((el) => el.textContent ?? '');
    expect(text).toContain('line one');
    expect(text).toContain('line two');
    const withText = await page.locator('.bn-inline-content').evaluateAll((elements) => elements.filter((element) => (element.textContent ?? '').trim()).length);
    expect(withText).toBe(1);
  } finally {
    await launched.app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('slash commands: /h1 converts the block to Heading 1', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.bn-inline-content').first();
    await block.click();
    await page.keyboard.type('/h1');
    await expect(page.locator('.notion-slash-menu')).toContainText('Heading 1');
    await page.keyboard.press('Enter');
    await expect(page.locator('h1.bn-inline-content')).toHaveCount(1);
  } finally {
    await launched.app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
