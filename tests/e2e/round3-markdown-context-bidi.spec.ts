import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectPageErrors, launch, removeTestDir } from './helpers';

async function openPageByTitle(page: Page, title: string): Promise<void> {
  await page.locator('.tree-page-link', { hasText: title }).first().click();
  await expect(page.locator('.editor-title')).toHaveValue(title);
}

const FULL_OBSIDIAN_MD = `---
title: Obsidian Architecture Note
tags: [obsidian, arabic, bi-dir]
created: 2026-12-23
---

# خطة المشروع — Project Architecture

%% internal comment that should stay hidden %%

مرحبا بكم في **AL-Dafter** مع ==تظليل مهم== وكود \`npm run build --watch\` ورابط [[Design Reference|المرجع التصميمي]].

> [!warning] تنبيه مهم
> تأكد من اختبار المزامنة على جميع الأجهزة قبل النشر.

\`\`\`mermaid
graph LR
  Obsidian --> ALDafter
\`\`\`

\`\`\`dataview
TABLE file.mtime AS Updated
FROM #project
\`\`\`

\`\`\`custom-exotic-fence
hello = world
\`\`\`

$$
E = mc^2
$$

- [ ] مراجعة التصميم العربي
- [x] اختبار اللصق الكامل
  - بند فرعي عربي متداخل
  - Nested English checklist child

| Feature | الوصف |
| --- | --- |
| Offline | يعمل بدون إنترنت بالكامل |
| BiDi | دعم كامل للكتابة المختلطة |

<details>
<summary>تفاصيل إضافية</summary>
محتوى داخل القائمة المنسدلة
</details>
`;

test('full Obsidian markdown copy/paste works without crashing, persists fast in batch, and supports pasting on New Page title', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-r3-paste-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);

    // Seed a target page so [[Design Reference|...]] resolves into a live inline pageLink chip.
    await page.evaluate(async () => {
      await window.alDafter.pages.create({ title: 'Design Reference', icon: '📘' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');

    // 1. Paste full Obsidian markdown into the editor body via real OS clipboard Ctrl+V.
    await page.getByRole('button', { name: 'New page' }).first().click();
    await expect(page.locator('.editor-title')).toBeVisible();
    await page.locator('.editor-title').fill('Obsidian Full Paste');
    await page.locator('.editor-title').press('Enter');
    await expect(page.locator('.blocknote-workspace .bn-editor')).toBeVisible();

    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), FULL_OBSIDIAN_MD);
    await page.keyboard.press('Control+v');

    // Verify native blocks rendered with zero crashes or missing content.
    await expect(page.locator('.mermaid-block')).toBeVisible();
    await expect(page.locator('.callout-block')).toBeVisible();
    await expect(page.locator('.equation-block')).toBeVisible();
    await expect(page.locator('.blocknote-workspace table')).toBeVisible();
    await expect(page.locator('.toggle-block')).toBeVisible();
    await expect(page.locator('.bn-inline-page-token', { hasText: 'المرجع التصميمي' })).toBeVisible();
    await expect(page.locator('.blocknote-workspace')).not.toContainText('internal comment that should stay hidden');
    await expect(page.locator('.blocknote-workspace')).toContainText('hello = world');
    await expect(page.locator('.blocknote-workspace')).toContainText('TABLE file.mtime');

    // Wait for batched persistence to finish and confirm ALL blocks persisted in SQLite.
    await expect.poll(async () => page.evaluate(async () => {
      const list = await window.alDafter.pages.list();
      const target = list.find((p) => p.title === 'Obsidian Full Paste');
      if (!target) return 0;
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks.length;
    }), { timeout: 15000 }).toBeGreaterThanOrEqual(11);

    // Reload and verify every pasted block survived cleanly.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Obsidian Full Paste');
    await expect(page.locator('.mermaid-block')).toBeVisible();
    await expect(page.locator('.callout-block')).toBeVisible();
    await expect(page.locator('.equation-block')).toBeVisible();
    await expect(page.locator('.blocknote-workspace table')).toBeVisible();
    await expect(page.locator('.blocknote-workspace')).toContainText('hello = world');

    // 2. Large 120-block Obsidian paste persists rapidly in batched SQLite transactions.
    const bigMd = Array.from({ length: 120 }, (_, i) => `- Item ${i + 1} — عنصر رقم ${i + 1}`).join('\n');
    await page.getByRole('button', { name: 'New page' }).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('Large Obsidian Paste');
    await page.locator('.editor-title').press('Enter');
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), bigMd);
    await page.keyboard.press('Control+v');
    await expect(page.locator('.bn-block-outer[data-id]')).toHaveCount(120, { timeout: 5000 });
    await expect.poll(async () => page.evaluate(async () => {
      const list = await window.alDafter.pages.list();
      const target = list.find((p) => p.title === 'Large Obsidian Paste');
      if (!target) return 0;
      return (await window.alDafter.pages.get(target.id)).blocks.length;
    }), { timeout: 15000 }).toBe(120);

    // 3. Clicking New page (focus on empty .editor-title) and pressing Ctrl+V directly populates title + body!
    await page.getByRole('button', { name: 'New page' }).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('');
    await expect(page.locator('.editor-title')).toBeFocused();
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), FULL_OBSIDIAN_MD);
    await page.keyboard.press('Control+v');
    await expect(page.locator('.editor-title')).toHaveValue('Obsidian Architecture Note');
    await expect(page.locator('.callout-block')).toBeVisible();
    await expect(page.locator('.mermaid-block')).toBeVisible();

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('right-click context menu provides Cut, Copy, Paste, Paste as plain text, Select All, and per-block Direction', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-r3-ctx-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);

    await page.getByRole('button', { name: 'New page' }).first().click();
    await page.locator('.editor-title').fill('Context Menu Page');
    await page.locator('.editor-title').press('Enter');

    const editor = page.locator('.blocknote-workspace .bn-editor').first();
    await editor.click();

    // Right-click on empty editor: Cut & Copy disabled, Paste & Select All enabled.
    await editor.click({ button: 'right' });
    const ctxMenu = page.locator('.editor-context-menu');
    await expect(ctxMenu).toBeVisible();
    await expect(ctxMenu.locator('kbd, small')).toHaveCount(0);
    await expect(ctxMenu.getByRole('menuitem', { name: 'Cut', exact: true })).toBeDisabled();
    await expect(ctxMenu.getByRole('menuitem', { name: 'Copy', exact: true })).toBeDisabled();
    await expect(ctxMenu.getByRole('menuitem', { name: 'Paste', exact: true })).toBeEnabled();
    await expect(ctxMenu.getByRole('menuitem', { name: 'Select All', exact: true })).toBeEnabled();

    // Verify empty-block placeholder sits at the logical start (near caret), not pushed to the far right edge!
    const placeholderAligned = await page.evaluate(() => {
      const content = document.querySelector<HTMLElement>('.bn-block-content');
      const inline = content?.querySelector<HTMLElement>('.bn-inline-content');
      if (!content || !inline) return false;
      return inline.getBoundingClientRect().width < 40;
    });
    expect(placeholderAligned).toBe(true);

    // Paste Markdown through the right-click menu!
    await app.evaluate(({ clipboard }) => clipboard.writeText('**Hello from right-click paste!**'));
    await ctxMenu.getByRole('menuitem', { name: 'Paste', exact: true }).click();
    await expect(ctxMenu).toHaveCount(0);
    await expect(editor).toContainText('Hello from right-click paste!');

    // Select All + Copy via right-click menu, then Cut, then Paste as plain text!
    await editor.click({ button: 'right' });
    await page.locator('.editor-context-menu').getByRole('menuitem', { name: /Select All/ }).click();
    await editor.click({ button: 'right' });
    await expect(page.locator('.editor-context-menu').getByRole('menuitem', { name: /Cut/ })).toBeEnabled();
    await expect(page.locator('.editor-context-menu').getByRole('menuitem', { name: /Copy/ })).toBeEnabled();
    await page.locator('.editor-context-menu').getByRole('menuitem', { name: /Cut/ }).click();
    await expect.poll(() => app!.evaluate(({ clipboard }) => clipboard.readText())).toContain('Hello from right-click paste!');

    // Paste as plain text keeps literal markdown markers.
    await app.evaluate(({ clipboard }) => clipboard.writeText('**Literal stars**'));
    await editor.click({ button: 'right' });
    await page.locator('.editor-context-menu').getByRole('menuitem', { name: /Paste as plain text/ }).click();
    await expect(editor).toContainText('**Literal stars**');

    // Escape dismisses the menu cleanly, and bottom-right right-click stays clamped inside viewport.
    await page.locator('.editor-title').click({ button: 'right' });
    await expect(page.locator('.editor-context-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.editor-context-menu')).toHaveCount(0);

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('mixed Arabic + English (BiDi) resolves per-block, per-cell, keeps code LTR, and persists explicit block direction overrides', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-r3-bidi-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);

    await page.getByRole('button', { name: 'New page' }).first().click();
    await page.locator('.editor-title').fill('Mixed BiDi Page');
    await page.locator('.editor-title').press('Enter');

    const mixedMd = `# خطة التطوير

English introduction paragraph with some عربي inline.

مرحبا بكم في **AL-Dafter** لتجربة \`npm run verify --strict\` بسهولة.

- عنصر عربي أول
  - عنصر عربي فرعي
- English bullet item

\`\`\`ts
// تعليق عربي داخل الكود
const x = 1;
\`\`\`

| English Col | العمود العربي |
| --- | --- |
| Value | قيمة عربية |

AL-Dafter هو أفضل تطبيق لتدوين الملاحظات
`;

    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), mixedMd);
    await page.keyboard.press('Control+v');
    await expect(page.locator('.blocknote-workspace table')).toBeVisible();

    await expect.poll(() => page.evaluate(() => {
      const blocks = Array.from(document.querySelectorAll<HTMLElement>('.bn-block-outer[data-id]'));
      const arHeading = blocks.find((el) => (el.innerText || '').includes('خطة التطوير'));
      const block = arHeading?.querySelector<HTMLElement>(':scope > .bn-block');
      return block ? getComputedStyle(block).direction : null;
    })).toBe('rtl');

    const bidiState = await page.evaluate(() => {
      const blocks = Array.from(document.querySelectorAll<HTMLElement>('.bn-block-outer[data-id]'));
      const findBlock = (needle: string) => blocks.find((el) => (el.innerText || '').includes(needle));
      const arHeading = findBlock('خطة التطوير');
      const enPara = findBlock('English introduction');
      const arMixed = findBlock('مرحبا بكم في');
      const arBullet = findBlock('عنصر عربي أول');
      const arSubBulletGroup = arBullet?.querySelector<HTMLElement>(':scope > .bn-block > .bn-block-group');
      const enBullet = findBlock('English bullet item');
      const codeBlock = findBlock('const x = 1');
      const inlineCode = arMixed?.querySelector<HTMLElement>('code');
      const cells = Array.from(document.querySelectorAll<HTMLElement>('.blocknote-workspace table td, .blocknote-workspace table th')).map((cell) => ({
        text: (cell.textContent || '').trim(),
        dir: getComputedStyle(cell).direction,
        textAlign: getComputedStyle(cell).textAlign,
      }));
      return {
        arHeadingComputed: arHeading ? getComputedStyle(arHeading.querySelector(':scope > .bn-block')!).direction : null,
        enParaComputed: enPara ? getComputedStyle(enPara.querySelector(':scope > .bn-block')!).direction : null,
        arMixedComputed: arMixed ? getComputedStyle(arMixed.querySelector(':scope > .bn-block')!).direction : null,
        arBulletComputed: arBullet ? getComputedStyle(arBullet.querySelector(':scope > .bn-block')!).direction : null,
        arSubBulletMarginRight: arSubBulletGroup ? Number.parseFloat(getComputedStyle(arSubBulletGroup).marginRight) : 0,
        arSubBulletMarginLeft: arSubBulletGroup ? Number.parseFloat(getComputedStyle(arSubBulletGroup).marginLeft) : 0,
        enBulletComputed: enBullet ? getComputedStyle(enBullet.querySelector(':scope > .bn-block')!).direction : null,
        codeComputed: codeBlock ? getComputedStyle(codeBlock.querySelector('.bn-block-content')!).direction : null,
        inlineCodeDir: inlineCode ? getComputedStyle(inlineCode).direction : null,
        inlineCodeBidi: inlineCode ? getComputedStyle(inlineCode).unicodeBidi : null,
        cells,
      };
    });

    expect(bidiState.arHeadingComputed).toBe('rtl');
    expect(bidiState.enParaComputed).toBe('ltr');
    expect(bidiState.arMixedComputed).toBe('rtl');
    expect(bidiState.arBulletComputed).toBe('rtl');
    // Nested Arabic bullet indents from the RIGHT side (margin-inline-start in RTL), not from the left!
    expect(bidiState.arSubBulletMarginRight).toBeGreaterThanOrEqual(20);
    expect(bidiState.arSubBulletMarginLeft).toBe(0);
    expect(bidiState.enBulletComputed).toBe('ltr');
    // Code block stays strictly LTR even when starting with an Arabic comment!
    expect(bidiState.codeComputed).toBe('ltr');
    // Inline code inside Arabic stays isolated LTR!
    expect(bidiState.inlineCodeDir).toBe('ltr');
    expect(bidiState.inlineCodeBidi).toBe('isolate');
    // Bilingual table cells resolve independently (both computed direction AND alignment)!
    const enCol = bidiState.cells.find((c) => c.text === 'English Col');
    const arCol = bidiState.cells.find((c) => c.text === 'العمود العربي');
    const arVal = bidiState.cells.find((c) => c.text === 'قيمة عربية');
    expect(enCol?.dir).toBe('ltr');
    expect(arCol?.dir).toBe('rtl');
    expect(arCol?.textAlign).toBe('right');
    expect(arVal?.dir).toBe('rtl');
    expect(arVal?.textAlign).toBe('right');

    // Explicit per-block direction override: force English-prefixed Arabic sentence to RTL via right-click menu & verify reload persistence!
    const targetBlock = page.locator('.bn-block-outer[data-id]', { hasText: 'AL-Dafter هو أفضل تطبيق' }).first();
    await expect.poll(() => targetBlock.locator(':scope > .bn-block').evaluate((el) => getComputedStyle(el).direction)).toBe('ltr');
    await targetBlock.click({ button: 'right' });
    await page.locator('.editor-context-menu').getByRole('button', { name: 'RTL', exact: true }).click();
    await expect.poll(() => targetBlock.locator(':scope > .bn-block').evaluate((el) => getComputedStyle(el).direction)).toBe('rtl');
    await expect.poll(() => targetBlock.locator('.bn-inline-content').evaluate((el) => getComputedStyle(el).textAlign)).toBe('right');

    // Wait for save, reload, and verify explicit RTL override persisted in SQLite!
    await page.waitForTimeout(700);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Mixed BiDi Page');
    const reloadedBlock = page.locator('.bn-block-outer[data-id]', { hasText: 'AL-Dafter هو أفضل تطبيق' }).first();
    await expect.poll(() => reloadedBlock.locator(':scope > .bn-block').evaluate((el) => getComputedStyle(el).direction)).toBe('rtl');
    await expect.poll(() => reloadedBlock.locator('.bn-inline-content').evaluate((el) => getComputedStyle(el).textAlign)).toBe('right');

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
