import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseObsidianMarkdownToBlocks, shouldUseObsidianMarkdownPaste } from '../src/renderer/components/editor/obsidian-paste.js';
import { safeCodeLanguage } from '../src/renderer/components/editor/code-languages.js';
import { detectTextDirection, hasArabicScript, resolveBlockDirection } from '../src/renderer/components/editor/bidi.js';
import { Vault } from '../src/shared/data/vault.js';

describe('Round 3: code-languages safety', () => {
  it('normalizes known aliases and falls back to text for unknown Obsidian fence languages', () => {
    expect(safeCodeLanguage('ts')).toBe('typescript');
    expect(safeCodeLanguage('py')).toBe('python');
    expect(safeCodeLanguage('mermaid')).toBe('mermaid');
    expect(safeCodeLanguage('dataview')).toBe('dataview');
    expect(safeCodeLanguage('cmd')).toBe('batch');
    expect(safeCodeLanguage('Plain text')).toBe('text');
    expect(safeCodeLanguage('totally-custom-obsidian-plugin-lang')).toBe('text');
    expect(safeCodeLanguage('')).toBe('text');
  });
});

describe('Round 3: Obsidian Markdown paste parser', () => {
  it('parses full Obsidian markdown with frontmatter, callouts, mermaid, unknown code fences, math, highlights, wikilinks, tables, details, and RTL wrappers', () => {
    const md = `---
title: "My Obsidian Vault Note"
tags: [arabic, study]
created: 2026-12-23
---

# خطة العمل — Project Plan

%% hidden obsidian comment %%

This has ==highlighted text==, **bold**, *italic*, ~~strike~~, \`npm run build\`, $a^2 + b^2$, price $5 to $10, [[Linked Target|Custom Alias]], and [[Missing Note]].

> [!warning] انتبه هنا
> سطر تحذير أول بالعربية
> Second warning line

\`\`\`mermaid
graph TD
  A --> B
\`\`\`

\`\`\`unknown-custom-dsl
foo = bar
\`\`\`

$$
E = mc^2
$$

- [ ] Task one
- [x] Task two
  - عنصر فرعي بالعربية
  - Nested English bullet

| Feature | الوصف |
| :--- | ---: |
| Sync | مزامنة محلية |

<details>
<summary>Toggle details</summary>
Inside toggle body
</details>

<div dir="rtl">
## قسم عربي داخل وسم HTML
مرحبا بكم في **AL-Dafter**
</div>

[Safe link](https://obsidian.md) and [Blocked](javascript:alert(1))
`;

    const result = parseObsidianMarkdownToBlocks(md, [
      { id: 'page-123', title: 'Linked Target', icon: '📘' },
    ]);

    expect(result.hadFrontmatter).toBe(true);
    expect(result.title).toBe('My Obsidian Vault Note');

    const types = result.blocks.map((block) => block.type);
    expect(types).toContain('heading');
    expect(types).toContain('callout');
    expect(types).toContain('mermaid');
    expect(types).toContain('codeBlock');
    expect(types).toContain('equation');
    expect(types).toContain('checkListItem');
    expect(types).toContain('table');
    expect(types).toContain('toggle');
    // Frontmatter must NOT become a divider at block 0
    expect(result.blocks[0]?.type).toBe('heading');

    // Obsidian comment must be stripped
    expect(JSON.stringify(result.blocks)).not.toContain('hidden obsidian comment');

    // Callout converts to native callout with orange warning styling
    const callout = result.blocks.find((block) => block.type === 'callout');
    expect(callout?.props?.color).toBe('orange');
    expect(callout?.props?.icon).toBe('⚠️');

    // Mermaid fence converts to native mermaid block
    const mermaid = result.blocks.find((block) => block.type === 'mermaid');
    expect(String(mermaid?.props?.code ?? '')).toContain('A --> B');

    // Unknown fence falls back safely to text language (never crashes BlockNote)
    const code = result.blocks.find((block) => block.type === 'codeBlock');
    expect(code?.props?.language).toBe('text');
    expect(code?.content).toBe('foo = bar');

    // Block equation converts cleanly
    const eq = result.blocks.find((block) => block.type === 'equation');
    expect(eq?.props?.expression).toBe('E = mc^2');

    // Inline paragraph contains highlight, inline equation, wikilink chip, and leaves currency as text
    const intro = result.blocks[1];
    const introContent = Array.isArray(intro?.content) ? intro.content as Array<Record<string, unknown>> : [];
    expect(introContent.some((item) => item.type === 'text' && (item.styles as Record<string, unknown>)?.backgroundColor === 'yellow' && item.text === 'highlighted text')).toBe(true);
    expect(introContent.some((item) => item.type === 'inlineEquation' && (item.props as Record<string, unknown>)?.expression === 'a^2 + b^2')).toBe(true);
    expect(introContent.some((item) => item.type === 'pageLink' && (item.props as Record<string, unknown>)?.pageId === 'page-123' && (item.props as Record<string, unknown>)?.title === 'Custom Alias')).toBe(true);
    expect(introContent.some((item) => item.type === 'text' && String(item.text).includes('$5 to $10'))).toBe(true);

    // Nested list children preserved under checklist item
    const checkedItem = result.blocks.find((block) => block.type === 'checkListItem' && block.props?.checked === true);
    expect(checkedItem?.children?.length).toBe(2);

    // Unsafe javascript: links are never emitted as link nodes
    const lastBlock = result.blocks[result.blocks.length - 1];
    expect(JSON.stringify(lastBlock)).not.toContain('javascript:');
    expect(JSON.stringify(lastBlock)).toContain('https://obsidian.md');
  });

  it('decides cleanly when to use Obsidian markdown paste vs inline/HTML paste', () => {
    expect(shouldUseObsidianMarkdownPaste('https://example.com/page')).toBe(false);
    expect(shouldUseObsidianMarkdownPaste('plain word')).toBe(false);
    expect(shouldUseObsidianMarkdownPaste('# Heading\n\nParagraph')).toBe(true);
    expect(shouldUseObsidianMarkdownPaste('line 1\nline 2')).toBe(true);
    expect(shouldUseObsidianMarkdownPaste('plain word', '<p><strong>rich</strong></p>')).toBe(false);
    expect(shouldUseObsidianMarkdownPaste('# Title\n- item', '<div class="cm-line"># Title</div>')).toBe(true);
    expect(shouldUseObsidianMarkdownPaste('Text with ==highlight==')).toBe(true);
    expect(shouldUseObsidianMarkdownPaste('Link to [[Another Page]]')).toBe(true);
  });
});

describe('Round 3: BiDi direction detection for mixed Arabic + English', () => {
  it('detects first strong directional character while skipping emojis, numbers, and punctuation', () => {
    expect(detectTextDirection('مرحبا بكم في AL-Dafter')).toBe('rtl');
    expect(detectTextDirection('📌 2026 — خطة المشروع')).toBe('rtl');
    expect(detectTextDirection('1. الخطوة الأولى: setup')).toBe('rtl');
    expect(detectTextDirection('Welcome to الدفتر')).toBe('ltr');
    expect(detectTextDirection('🚀 2026 — Project Plan')).toBe('ltr');
    expect(detectTextDirection('12345 --- !!!')).toBeNull();
    expect(detectTextDirection('')).toBeNull();
  });

  it('honors explicit block direction overrides and falls back cleanly', () => {
    expect(resolveBlockDirection('AL-Dafter هو أفضل تطبيق', 'rtl', 'ltr')).toBe('rtl');
    expect(resolveBlockDirection('مرحبا world', 'ltr', 'rtl')).toBe('ltr');
    expect(resolveBlockDirection('مرحبا world', 'auto', 'ltr')).toBe('rtl');
    expect(resolveBlockDirection('12345', 'auto', 'rtl')).toBe('rtl');
    expect(resolveBlockDirection('12345', 'auto', 'ltr')).toBe('ltr');
  });

  it('detects Arabic script accurately', () => {
    expect(hasArabicScript('Hello world')).toBe(false);
    expect(hasArabicScript('Hello مرحبا world')).toBe(true);
  });
});

describe('Round 3: Vault batched insertBlocks (__prev__) & textDirection persistence', () => {
  it('chains __prev__ inserts in exact order mid-page and persists textDirection', () => {
    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-r3-vault-'));
    const vault = new Vault(dir);
    try {
      const created = vault.createPage({ title: 'Batch Test' });
      const initial = vault.insertBlocks(created.page.id, [
        { kind: 'paragraph', content: '<p>First</p>' },
        { kind: 'paragraph', content: '<p>Last</p>' },
      ]);
      const inserted = vault.insertBlocks(created.page.id, [
        { kind: 'paragraph', content: '<p>Mid 1</p>', afterId: initial[0]!.id, data: { textDirection: 'rtl' } },
        { kind: 'paragraph', content: '<p>Mid 2</p>', afterId: '__prev__' },
        { kind: 'paragraph', content: '<p>Mid 3</p>', afterId: '__prev__', data: { textDirection: 'ltr' } },
      ]);
      expect(inserted).toHaveLength(3);
      const all = vault.getPage(created.page.id).blocks;
      expect(all.map((b) => b.content)).toEqual([
        '<p>First</p>',
        '<p>Mid 1</p>',
        '<p>Mid 2</p>',
        '<p>Mid 3</p>',
        '<p>Last</p>',
      ]);
      expect(all[1]!.data.textDirection).toBe('rtl');
      expect(all[2]!.data.textDirection).toBeUndefined();
      expect(all[3]!.data.textDirection).toBe('ltr');
    } finally {
      vault.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
