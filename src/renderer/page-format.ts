import { marked } from 'marked';
import type { Token, Tokens } from 'marked';
import { sanitizeContent } from '../shared/content.js';
import { inlineMathHtml } from '../shared/math.js';
import type { BlockKind, BlockRecord, NewBlockInput, PageDetail } from '../shared/types.js';
import { htmlToBlockInputs } from './clipboard';

export interface PageMarkdownOptions {
  /** Map of workspace page ID -> page title for emitting Obsidian `[[Title]]` wikilinks. */
  pageTitles?: ReadonlyMap<string, string>;
  /** Resolve an `asset:<hash>` reference to an exported relative attachment path (e.g. `attachments/photo.png`). */
  resolveExportAsset?: (ref: string, fallbackName?: string) => string | null;
  /** Emit YAML frontmatter header (`title`, `created`, `updated`, `favorite`). */
  includeFrontmatter?: boolean;
}

function escapeMarkdownText(value: string): string {
  return value.replace(/([\\`*_[\]<>])/g, '\\$1');
}

function stripLeadingPageIcon(label: string): string {
  return label.replace(/^(?:\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*)\s+/u, '').trim();
}

function inlineHtmlToMarkdownFallback(html: string, options: PageMarkdownOptions): string {
  const decode = (v: string): string => v
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'");
  const out = html
    .replace(/^<p\b[^>]*>|<\/p>$/gi, '')
    .replace(/<br\s*\/?>/gi, '  \n')
    .replace(/<span\b[^>]*class="[^"]*inline-equation[^"]*"[^>]*data-equation="([^"]*)"[^>]*>[\s\S]*?<\/span>/gi, (_m, eq: string) => `$${decode(eq)}$`)
    .replace(/<a\b[^>]*data-page-id="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, pid: string, inner: string) => {
      const targetTitle = options.pageTitles?.get(pid);
      const label = stripLeadingPageIcon(decode(inner.replace(/<[^>]+>/g, '')).trim());
      if (targetTitle) return label && label !== targetTitle ? `[[${targetTitle}|${label}]]` : `[[${targetTitle}]]`;
      return `[${label}](#page=${pid})`;
    })
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => `[${decode(inner.replace(/<[^>]+>/g, ''))}](${decode(href)})`)
    .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**')
    .replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*')
    .replace(/<(?:s|strike|del)\b[^>]*>([\s\S]*?)<\/(?:s|strike|del)>/gi, '~~$1~~')
    .replace(/<mark\b[^>]*>([\s\S]*?)<\/mark>/gi, '==$1==')
    .replace(/<span\b[^>]*style="[^"]*background-color\s*:[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '==$1==')
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<[^>]+>/g, '');
  return decode(out).trim();
}

function inlineMarkdown(node: Node, options: PageMarkdownOptions): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeMarkdownText(node.textContent ?? '');
  if (!(node instanceof HTMLElement)) return '';
  const tag = node.tagName.toLowerCase();
  const inner = Array.from(node.childNodes).map((child) => inlineMarkdown(child, options)).join('');
  if (tag === 'strong' || tag === 'b') return `**${inner}**`;
  if (tag === 'em' || tag === 'i') return `*${inner}*`;
  if (tag === 'u') return `<u>${inner}</u>`;
  if (tag === 's' || tag === 'strike' || tag === 'del') return `~~${inner}~~`;
  if (tag === 'code') return `\`${node.textContent ?? ''}\``;
  if (tag === 'mark') return `==${inner}==`;
  if (tag === 'span' && /background-color\s*:/i.test(node.getAttribute('style') ?? '')) return `==${inner}==`;
  if (tag === 'sub') return `<sub>${inner}</sub>`;
  if (tag === 'sup') return `<sup>${inner}</sup>`;
  if (tag === 'br') return '  \n';
  if (tag === 'a') {
    const pageId = node.getAttribute('data-page-id') ?? /^#page=(.+)$/.exec(node.getAttribute('href') ?? '')?.[1];
    if (pageId && options.pageTitles?.has(pageId)) {
      const targetTitle = options.pageTitles.get(pageId)!;
      const plainLabel = stripLeadingPageIcon((node.textContent ?? '').trim());
      return plainLabel && plainLabel !== targetTitle ? `[[${targetTitle}|${plainLabel}]]` : `[[${targetTitle}]]`;
    }
    const href = node.getAttribute('href') ?? '';
    return `[${inner}](${href})`;
  }
  if (tag === 'span' && node.classList.contains('inline-equation')) {
    return `$${node.getAttribute('data-equation') ?? node.textContent ?? ''}$`;
  }
  return inner;
}

function contentMarkdown(html: string, options: PageMarkdownOptions = {}): string {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') return inlineHtmlToMarkdownFallback(html, options);
  const document = new DOMParser().parseFromString(html, 'text/html');
  return Array.from(document.body.childNodes).map((node) => inlineMarkdown(node, options)).join('').trim();
}

function dataText(block: BlockRecord, key: string): string {
  const value = block.data[key];
  return typeof value === 'string' ? value : '';
}

function yamlEscape(value: string): string {
  return /[:#[\]{},&*!?|<>=%@`"'\n]/.test(value) ? JSON.stringify(value) : value;
}

export function pageToMarkdown(detail: PageDetail, options: PageMarkdownOptions = {}): string {
  const lines: string[] = [];
  if (options.includeFrontmatter) {
    lines.push(
      '---',
      `title: ${yamlEscape(detail.page.title || 'Untitled')}`,
      `created: ${new Date(detail.page.createdAt).toISOString()}`,
      `updated: ${new Date(detail.page.updatedAt).toISOString()}`,
      ...(detail.page.favorite ? ['favorite: true'] : []),
      '---',
      '',
    );
  }
  lines.push(`# ${detail.page.title}`, '');

  let numberedCounter = 0;
  let lastBlockKind: BlockKind | null = null;

  const writeBlock = (block: BlockRecord): void => {
    const text = contentMarkdown(block.content, options);
    const indentLevel = typeof block.data.indent === 'number' && block.data.indent > 0 ? Math.min(5, Math.floor(block.data.indent)) : 0;
    const indent = '  '.repeat(indentLevel);

    if (block.kind !== 'numbered') {
      numberedCounter = 0;
    } else if (lastBlockKind !== 'numbered') {
      const explicitStart = typeof block.data.start === 'number' && block.data.start > 1 ? Math.floor(block.data.start) : 1;
      numberedCounter = explicitStart;
    } else {
      numberedCounter += 1;
    }
    lastBlockKind = block.kind;

    switch (block.kind) {
      case 'heading1': case 'toggleHeading1': lines.push(`# ${text}`, ''); break;
      case 'heading2': case 'toggleHeading2': lines.push(`## ${text}`, ''); break;
      case 'heading3': case 'toggleHeading3': lines.push(`### ${text}`, ''); break;
      case 'heading4': case 'toggleHeading4': lines.push(`#### ${text}`, ''); break;
      case 'bulleted': lines.push(`${indent}- ${text}`); break;
      case 'numbered': lines.push(`${indent}${numberedCounter}. ${text}`); break;
      case 'checklist': lines.push(`${indent}- [${block.checked ? 'x' : ' '}] ${text}`); break;
      case 'toggle': lines.push(`${indent}- ${text}`); break;
      case 'quote': lines.push(`> ${text.replace(/\n/g, '\n> ')}`, ''); break;
      case 'callout': {
        const bodyLines = text.split('\n');
        lines.push(`> [!note] ${bodyLines[0] ?? ''}`);
        for (const rest of bodyLines.slice(1)) lines.push(`> ${rest}`);
        lines.push('');
        break;
      }
      case 'code': {
        const language = dataText(block, 'language');
        const codePlain = block.content.replace(/^<p>|<\/p>$/g, '').replace(/<[^>]*>/g, '')
          .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
        lines.push(`\`\`\`${language === 'Plain text' || language === 'text' ? '' : language}`, codePlain, '```', '');
        break;
      }
      case 'mermaid':
        lines.push('```mermaid', dataText(block, 'code'), '```', '');
        break;
      case 'divider': lines.push('---', ''); break;
      case 'equation': lines.push('$$', dataText(block, 'expression'), '$$', ''); break;
      case 'image': {
        const rawUrl = dataText(block, 'url');
        const exported = options.resolveExportAsset?.(rawUrl, dataText(block, 'name') || 'image.png');
        if (exported) lines.push(`![[${exported}]]`, '');
        else lines.push(`![${dataText(block, 'caption')}](${rawUrl})`, '');
        break;
      }
      case 'audio': case 'video': {
        const rawUrl = dataText(block, 'url');
        const exported = options.resolveExportAsset?.(rawUrl, dataText(block, 'caption') || `${block.kind}.bin`);
        if (exported) lines.push(`![[${exported}]]`, '');
        else lines.push(`[${text || rawUrl}](${rawUrl})`, '');
        break;
      }
      case 'embed': lines.push(`[${text || dataText(block, 'url')}](${dataText(block, 'url')})`, ''); break;
      case 'bookmark': lines.push(`[${dataText(block, 'title') || text}](${dataText(block, 'url')})`, ''); break;
      case 'file': {
        const rawRef = dataText(block, 'fileData') || dataText(block, 'url');
        const fileName = dataText(block, 'name') || text || 'attachment';
        const exported = options.resolveExportAsset?.(rawRef, fileName);
        if (exported) lines.push(`![[${exported}]]`, '');
        else lines.push(`[${fileName}](${rawRef})`, '');
        break;
      }
      case 'page': {
        const targetId = dataText(block, 'pageId');
        const targetTitle = options.pageTitles?.get(targetId);
        if (targetTitle) lines.push(`[[${targetTitle}]]`, '');
        break;
      }
      case 'table': {
        const rows = Array.isArray(block.data.rows) ? block.data.rows : [];
        rows.forEach((row, rowIndex) => {
          if (!Array.isArray(row)) return;
          const cells = row.map((cell) => String(cell ?? '').replace(/\|/g, '\\|'));
          lines.push(`| ${cells.join(' | ')} |`);
          if (rowIndex === 0) lines.push(`| ${cells.map(() => '---').join(' | ')} |`);
        });
        lines.push('');
        break;
      }
      case 'toc': {
        for (const heading of detail.blocks.filter((item) => /^(heading|toggleHeading)[1-4]$/.test(item.kind))) {
          lines.push(`- [${contentMarkdown(heading.content, options)}](#${heading.id})`);
        }
        lines.push('');
        break;
      }
      case 'whiteboard': lines.push(`[Whiteboard: ${Array.isArray(block.data.elements) ? block.data.elements.length : 0} elements]`, ''); break;
      case 'columnList': {
        const children = detail.blocks.filter((item) => item.data.columnListId === block.id);
        for (const child of children) writeBlock(child);
        break;
      }
      default: if (text) lines.push(`${indent}${text}`, '');
    }
  };
  for (const block of detail.blocks) {
    if (typeof block.data.columnListId === 'string') continue;
    writeBlock(block);
  }
  if (detail.children.length && !options.includeFrontmatter) {
    lines.push('## Subpages', '');
    for (const child of detail.children) {
      const childLink = options.pageTitles?.has(child.id)
        ? `[[${child.title || 'Untitled'}]]`
        : `[${child.title || 'Untitled'}](#page=${child.id})`;
      lines.push(`- ${childLink}`);
    }
  }
  return lines.join('\n').trim();
}

export function pageToHtml(detail: PageDetail): string {
  const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const renderBlock = (block: BlockRecord): string => {
    const content = block.content || `<p>${escape(dataText(block, 'title') || dataText(block, 'url') || '')}</p>`;
    switch (block.kind) {
      case 'heading1': case 'toggleHeading1': return `<h1 id="${block.id}">${content}</h1>`;
      case 'heading2': case 'toggleHeading2': return `<h2 id="${block.id}">${content}</h2>`;
      case 'heading3': case 'toggleHeading3': return `<h3 id="${block.id}">${content}</h3>`;
      case 'heading4': case 'toggleHeading4': return `<h4 id="${block.id}">${content}</h4>`;
      case 'bulleted': return `<ul><li>${content}</li></ul>`;
      case 'numbered': return `<ol><li>${content}</li></ol>`;
      case 'checklist': return `<p>${block.checked ? '☑' : '☐'} ${content}</p>`;
      case 'quote': return `<blockquote style="font-size:1.2em">${content}</blockquote>`;
      case 'callout': return `<blockquote>${escape(dataText(block, 'icon') || '💡')} ${content}</blockquote>`;
      case 'code': return `<pre><code>${escape(block.content.replace(/<[^>]*>/g, ''))}</code></pre>`;
      case 'divider': return '<hr>';
      case 'equation': return `<div class="equation">${inlineMathHtml(dataText(block, 'expression'))}</div>`;
      case 'image': {
        const url = dataText(block, 'url');
        return url ? `<figure><img src="${escape(url)}" alt="${escape(dataText(block, 'caption'))}"><figcaption>${escape(dataText(block, 'caption'))}</figcaption></figure>` : '';
      }
      case 'audio': case 'video': {
        const url = dataText(block, 'url');
        return url ? `<${block.kind} controls src="${escape(url)}"></${block.kind}>` : '';
      }
      case 'bookmark': return `<p><a href="${escape(dataText(block, 'url'))}">${escape(dataText(block, 'title') || textOf(content))}</a></p>`;
      case 'file': return `<p><a href="${escape(dataText(block, 'url') || dataText(block, 'fileData'))}">${escape(dataText(block, 'name') || 'File')}</a></p>`;
      case 'table': {
        const rows = Array.isArray(block.data.rows) ? block.data.rows : [];
        return `<table>${rows.map((row) => Array.isArray(row) ? `<tr>${row.map((cell) => `<td>${escape(String(cell ?? ''))}</td>`).join('')}</tr>` : '').join('')}</table>`;
      }
      case 'toc': return `<nav>${detail.blocks.filter((item) => /^(heading|toggleHeading)[1-4]$/.test(item.kind)).map((item) => `<a href="#${item.id}">${escape(textOf(item.content))}</a>`).join('<br>')}</nav>`;
      case 'whiteboard': return `<p>[Whiteboard: ${Array.isArray(block.data.elements) ? block.data.elements.length : 0} elements]</p>`;
      case 'columnList': return `<section>${detail.blocks.filter((item) => item.data.columnListId === block.id).map(renderBlock).join('')}</section>`;
      default: return content;
    }
  };
  const body = detail.blocks.filter((block) => typeof block.data.columnListId !== 'string').map(renderBlock).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escape(detail.page.title)}</title><style>body{max-width:760px;margin:48px auto;padding:0 24px;font:16px/1.6 system-ui,sans-serif;color:#2c2c2b}img{max-width:100%}pre{white-space:pre-wrap;background:#f6f5f4;padding:16px;border-radius:6px}blockquote{border-left:3px solid #ccc;margin:16px 0;padding:8px 16px}table{border-collapse:collapse}td{border:1px solid #ddd;padding:8px}.katex{font-size:1.2em}</style></head><body><h1>${escape(detail.page.title)}</h1>${body}${detail.children.length ? `<h2>Subpages</h2><ul>${detail.children.map((child) => `<li><a href="#page=${child.id}">${escape(child.title)}</a></li>`).join('')}</ul>` : ''}</body></html>`;
}

function textOf(html: string): string {
  const document = new DOMParser().parseFromString(html, 'text/html');
  return document.body.textContent?.trim() ?? '';
}

function markdownInline(text: string): string {
  const html = marked.parseInline(text, { async: false });
  return sanitizeContent(String(html).replace(/\$\$([^$]+)\$\$/g, (_match, expression: string) => inlineMathHtml(expression)));
}

export function markdownToBlocks(markdown: string): NewBlockInput[] {
  const mathBlocks: string[] = [];
  const source = markdown.replace(/\r\n?/g, '\n').replace(/\$\$([^$]+?)\$\$/gs, (_match, expression: string) => {
    const index = mathBlocks.push(expression.trim()) - 1;
    return `\n\nALDAFTERMATHBLOCK${index}\n\n`;
  });
  const tokens = marked.lexer(source, { gfm: true });
  const blocks: NewBlockInput[] = [];
  const walk = (items: Token[], depth = 0): void => {
    for (const token of items) {
      if (token.type === 'heading') {
        const heading = token as Tokens.Heading;
        blocks.push({ kind: `heading${Math.max(1, Math.min(4, heading.depth))}` as BlockKind, content: markdownInline(heading.text) });
      } else if (token.type === 'paragraph') {
        const paragraph = token as Tokens.Paragraph;
        const match = /^ALDAFTERMATHBLOCK(\d+)$/.exec(paragraph.text?.trim() ?? '');
        blocks.push(match
          ? { kind: 'equation', data: { expression: mathBlocks[Number(match[1])] ?? '' } }
          : { kind: 'paragraph', content: markdownInline(paragraph.text ?? ''), data: depth ? { indent: Math.min(5, depth) } : {} });
      } else if (token.type === 'list') {
        const list = token as Tokens.List;
        for (const item of list.items) {
          const listItem = item as Tokens.ListItem;
          const task = listItem.task ? listItem : undefined;
          const inlineTokens = listItem.tokens.filter((child) => child.type !== 'checkbox' && child.type !== 'list');
          const text = inlineTokens.map((child) => (child as Tokens.Text).text ?? '').join(' ');
          blocks.push({
            kind: task ? 'checklist' : list.ordered ? 'numbered' : 'bulleted',
            content: markdownInline(text),
            checked: Boolean(task?.checked),
            data: { indent: Math.min(5, depth) },
          });
          const nested = listItem.tokens.filter((child) => child.type === 'list');
          if (nested.length > 0) walk(nested, depth + 1);
        }
      } else if (token.type === 'blockquote') {
        const quote = token as Tokens.Blockquote;
        const inner: NewBlockInput[] = [];
        const before = blocks.length;
        walk(quote.tokens, depth);
        inner.push(...blocks.splice(before));
        const text = inner.map((block) => contentMarkdown(block.content ?? '')).join(' ');
        blocks.push({ kind: 'quote', content: markdownInline(text), data: { size: 'default' } });
      } else if (token.type === 'code') {
        const code = token as Tokens.Code;
        blocks.push({ kind: 'code', content: sanitizeContent(`<pre>${escapeHtml(code.text)}</pre>`), data: { language: code.lang || 'Plain text' } });
      } else if (token.type === 'hr') {
        blocks.push({ kind: 'divider', content: '' });
      } else if (token.type === 'table') {
        const table = token as Tokens.Table;
        const rows = [table.header.map((cell) => markdownInline(cell.text)), ...table.rows.map((row) => row.map((cell) => markdownInline(cell.text)))];
        blocks.push({ kind: 'table', data: { rows } });
      } else if (token.type === 'html') {
        const html = token as Tokens.HTML;
        blocks.push(...htmlToBlockInputs(html.raw));
      }
    }
  };
  walk(tokens);
  return blocks;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function htmlToPageBlocks(html: string): { title: string; blocks: NewBlockInput[] } {
  const document = new DOMParser().parseFromString(html, 'text/html');
  document.querySelectorAll('script,style,noscript,svg,canvas,iframe').forEach((node) => node.remove());
  const title = (document.querySelector('title')?.textContent ?? document.querySelector('h1')?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const blocks = htmlToBlockInputs(document.body.innerHTML);
  if (title && blocks[0] && /^heading[1-4]$/.test(blocks[0].kind) && textOf(blocks[0].content ?? '') === title) blocks.shift();
  return { title, blocks };
}
