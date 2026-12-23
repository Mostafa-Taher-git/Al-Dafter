import { createCodeBlockSpec } from '@blocknote/core';
import {
  CODE_BLOCK_LANGUAGE_LIST,
  SUPPORTED_CODE_LANGUAGES,
  codeLanguageLabel,
  normalizeCodeLanguage,
  safeCodeLanguage,
  type CodeLanguageOption,
} from './code-languages.js';

export { CODE_BLOCK_LANGUAGE_LIST, codeLanguageLabel, normalizeCodeLanguage, safeCodeLanguage, type CodeLanguageOption };

const baseCodeBlockSpec = createCodeBlockSpec({
  indentLineWithTab: true,
  defaultLanguage: 'text',
  supportedLanguages: SUPPORTED_CODE_LANGUAGES,
});
const baseCodeBlockRender = baseCodeBlockSpec.implementation.render;
const baseCodeBlockParse = baseCodeBlockSpec.implementation.parse;

/**
 * Native BlockNote code block keeping Tab indentation, ```lang input rules and
 * plain-text editing, while replacing BlockNote's native <select> with a
 * Notion-style header bar (Radix language picker trigger + Copy code button)
 * and safely normalizing any unrecognized language so pasting arbitrary
 * Markdown (Obsidian dataview/tasks/custom fences, etc.) can never crash.
 */
export const codeBlockSpec: typeof baseCodeBlockSpec = {
  ...baseCodeBlockSpec,
  implementation: {
    ...baseCodeBlockSpec.implementation,
    parse(element) {
      const parsed = baseCodeBlockParse?.(element);
      if (!parsed || typeof parsed !== 'object') return parsed;
      return {
        ...parsed,
        language: safeCodeLanguage((parsed as { language?: unknown }).language),
      };
    },
    render(block, editor) {
      const rawLang = (block.props as Record<string, unknown>).language;
      const safeLang = safeCodeLanguage(rawLang);
      const safeBlock = rawLang === safeLang
        ? block
        : ({ ...block, props: { ...(block.props as Record<string, unknown>), language: safeLang } } as typeof block);

      if (!baseCodeBlockRender) {
        const dom = document.createElement('div');
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        pre.appendChild(code);
        dom.appendChild(pre);
        return { dom, contentDOM: code };
      }
      const rendered = baseCodeBlockRender.call(this, safeBlock, editor);
      if (rendered.dom instanceof HTMLElement) rendered.dom.setAttribute('dir', 'ltr');
      if (rendered.contentDOM?.parentElement) rendered.contentDOM.parentElement.setAttribute('dir', 'ltr');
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

      const langId = safeLang;
      const langButton = document.createElement('button');
      langButton.type = 'button';
      langButton.className = 'code-block-lang-btn';
      langButton.setAttribute('aria-label', 'Code language');
      langButton.setAttribute('aria-haspopup', 'listbox');
      langButton.dataset.language = langId;

      const langLabel = document.createElement('span');
      langLabel.className = 'code-block-lang-label';
      langLabel.textContent = codeLanguageLabel(rawLang || langId);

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
        const currentLang = safeCodeLanguage(langButton.dataset.language || (block.props as Record<string, unknown>).language);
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
