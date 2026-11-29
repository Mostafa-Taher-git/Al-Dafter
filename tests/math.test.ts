import { describe, expect, it } from 'vitest';
import { inlineMathHtml, renderMath } from '../src/shared/math.js';
import { sanitizeContent } from '../src/shared/content.js';

describe('math rendering', () => {
  it('renders block and inline KaTeX with accessible MathML', () => {
    const block = renderMath('x^2 + y^2 = z^2', true);
    expect(block.error).toBeNull();
    expect(block.html).toContain('katex-display');
    expect(block.html).toContain('<math');
    const inline = inlineMathHtml('\\frac{a}{b}');
    expect(inline).toContain('data-equation="\\frac{a}{b}"');
    expect(sanitizeContent(inline)).toContain('<math');
  });

  it('returns parse errors without throwing and preserves invalid source', () => {
    const invalid = renderMath('\\invalid{', true);
    expect(invalid.html).toBe('');
    expect(invalid.error).toContain('Undefined control sequence');
    const inline = inlineMathHtml('\\invalid{');
    expect(inline).toContain('is-invalid');
    expect(inline).toContain('\\invalid{');
  });

  it('does not allow KaTeX trust directives to execute arbitrary HTML', () => {
    const rendered = renderMath('\\href{javascript:alert(1)}{x}', false);
    expect(rendered.error).toBeNull();
    expect(sanitizeContent(rendered.html)).not.toContain('href=');
  });
});
