import katex from 'katex';

export interface MathRenderResult {
  html: string;
  error: string | null;
}

export function renderMath(expression: string, display = false): MathRenderResult {
  try {
    return {
      html: katex.renderToString(expression, {
        displayMode: display,
        throwOnError: true,
        strict: 'ignore',
        trust: false,
      }),
      error: null,
    };
  } catch (error) {
    return {
      html: '',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function inlineMathHtml(expression: string): string {
  const rendered = renderMath(expression, false);
  if (rendered.error) return `<span class="inline-equation is-invalid" data-equation="${escapeAttribute(expression)}">${escapeHtml(expression)}</span>`;
  return `<span class="inline-equation" data-equation="${escapeAttribute(expression)}">${rendered.html}</span>`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/"/g, '&quot;');
}
