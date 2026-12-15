import { createCodeBlockSpec } from '@blocknote/core';

export interface CodeLanguageOption {
  id: string;
  name: string;
  aliases?: string[];
}

export const CODE_BLOCK_LANGUAGE_LIST: readonly CodeLanguageOption[] = [
  { id: 'text', name: 'Plain text', aliases: ['txt', 'plain', 'plaintext'] },
  { id: 'javascript', name: 'JavaScript', aliases: ['js', 'jsx'] },
  { id: 'typescript', name: 'TypeScript', aliases: ['ts', 'tsx'] },
  { id: 'python', name: 'Python', aliases: ['py'] },
  { id: 'html', name: 'HTML', aliases: ['htm', 'xml'] },
  { id: 'css', name: 'CSS', aliases: ['scss', 'less'] },
  { id: 'json', name: 'JSON' },
  { id: 'bash', name: 'Bash', aliases: ['sh', 'shell', 'zsh', 'powershell', 'ps1'] },
  { id: 'sql', name: 'SQL' },
  { id: 'markdown', name: 'Markdown', aliases: ['md'] },
  { id: 'yaml', name: 'YAML', aliases: ['yml'] },
  { id: 'rust', name: 'Rust', aliases: ['rs'] },
  { id: 'go', name: 'Go', aliases: ['golang'] },
  { id: 'java', name: 'Java' },
  { id: 'c', name: 'C' },
  { id: 'cpp', name: 'C++', aliases: ['c++', 'cc'] },
  { id: 'csharp', name: 'C#', aliases: ['cs'] },
  { id: 'php', name: 'PHP' },
  { id: 'ruby', name: 'Ruby', aliases: ['rb'] },
  { id: 'swift', name: 'Swift' },
  { id: 'kotlin', name: 'Kotlin', aliases: ['kt'] },
  { id: 'dart', name: 'Dart' },
  { id: 'dockerfile', name: 'Dockerfile', aliases: ['docker'] },
  { id: 'diff', name: 'Diff' },
];

const SUPPORTED_LANGUAGES: Record<string, { name: string; aliases?: string[] }> = Object.fromEntries(
  CODE_BLOCK_LANGUAGE_LIST.map((entry) => [entry.id, { name: entry.name, ...(entry.aliases ? { aliases: entry.aliases } : {}) }]),
);

export function normalizeCodeLanguage(raw: unknown): string {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value) return 'text';
  for (const entry of CODE_BLOCK_LANGUAGE_LIST) {
    if (entry.id === value || entry.name.toLowerCase() === value || entry.aliases?.includes(value)) return entry.id;
  }
  return value;
}

export function codeLanguageLabel(raw: unknown): string {
  const normalized = normalizeCodeLanguage(raw);
  const found = CODE_BLOCK_LANGUAGE_LIST.find((entry) => entry.id === normalized);
  if (found) return found.name;
  return normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1) : 'Plain text';
}

const baseCodeBlockSpec = createCodeBlockSpec({
  indentLineWithTab: true,
  defaultLanguage: 'text',
  supportedLanguages: SUPPORTED_LANGUAGES,
});
const baseCodeBlockRender = baseCodeBlockSpec.implementation.render;

/**
 * Native BlockNote code block keeping Tab indentation, ```lang input rules and
 * plain-text editing, while replacing BlockNote's native <select> with a
 * Notion-style header bar (Radix language picker trigger + Copy code button).
 */
export const codeBlockSpec: typeof baseCodeBlockSpec = {
  ...baseCodeBlockSpec,
  implementation: {
    ...baseCodeBlockSpec.implementation,
    render(block, editor) {
      if (!baseCodeBlockRender) {
        const dom = document.createElement('div');
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        pre.appendChild(code);
        dom.appendChild(pre);
        return { dom, contentDOM: code };
      }
      const rendered = baseCodeBlockRender.call(this, block, editor);
      // Strip BlockNote's native <select> wrapper: AL-Dafter uses portaled Radix popovers only.
      for (const select of Array.from(rendered.dom.querySelectorAll('select'))) {
        if (select.parentElement && select.parentElement !== rendered.dom) select.parentElement.remove();
        else select.remove();
      }

      const header = document.createElement('div');
      header.className = 'code-block-header';
      header.setAttribute('contenteditable', 'false');
      header.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });

      const langId = normalizeCodeLanguage((block.props as Record<string, unknown>).language);
      const langButton = document.createElement('button');
      langButton.type = 'button';
      langButton.className = 'code-block-lang-btn';
      langButton.setAttribute('aria-label', 'Code language');
      langButton.setAttribute('aria-haspopup', 'listbox');
      langButton.dataset.language = langId;

      const langLabel = document.createElement('span');
      langLabel.className = 'code-block-lang-label';
      langLabel.textContent = codeLanguageLabel(langId);

      const chevron = document.createElement('span');
      chevron.className = 'code-block-lang-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.textContent = '▾';

      langButton.append(langLabel, chevron);
      langButton.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      langButton.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
      });
      langButton.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const currentLang = normalizeCodeLanguage(langButton.dataset.language || (block.props as Record<string, unknown>).language);
        document.dispatchEvent(new CustomEvent('al-dafter:code-language-menu', {
          detail: {
            blockId: block.id,
            language: currentLang,
            rect: langButton.getBoundingClientRect(),
            button: langButton,
          },
        }));
      });

      let copyTimer: number | null = null;
      const copyButton = document.createElement('button');
      copyButton.type = 'button';
      copyButton.className = 'code-block-copy-btn';
      copyButton.setAttribute('aria-label', 'Copy code');
      copyButton.textContent = 'Copy';
      copyButton.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      copyButton.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
      });
      copyButton.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const text = rendered.contentDOM?.textContent ?? '';
        const markCopied = (): void => {
          copyButton.textContent = 'Copied';
          copyButton.classList.add('is-copied');
          if (copyTimer !== null) window.clearTimeout(copyTimer);
          copyTimer = window.setTimeout(() => {
            copyButton.textContent = 'Copy';
            copyButton.classList.remove('is-copied');
            copyTimer = null;
          }, 1500);
        };
        void navigator.clipboard.writeText(text).then(markCopied).catch(() => {
          try {
            const area = document.createElement('textarea');
            area.value = text;
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            document.execCommand('copy');
            area.remove();
            markCopied();
          } catch { /* ignore */ }
        });
      });

      header.append(langButton, copyButton);
      rendered.dom.insertBefore(header, rendered.dom.firstChild);

      const originalDestroy = rendered.destroy;
      const originalIgnoreMutation = (rendered as { ignoreMutation?: (mutation: MutationRecord) => boolean }).ignoreMutation;
      return {
        ...rendered,
        ignoreMutation: (mutation: MutationRecord) =>
          header.contains(mutation.target) || Boolean(originalIgnoreMutation?.(mutation)),
        destroy: () => {
          if (copyTimer !== null) window.clearTimeout(copyTimer);
          originalDestroy?.();
        },
      } as typeof rendered;
    },
  },
};
