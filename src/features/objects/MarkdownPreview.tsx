// Small, safe Markdown preview — React nodes only, no dangerouslySetInnerHTML.
import { Fragment, type ReactElement, type ReactNode } from 'react';

function inline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\]|\*[^*]+\*)/g);
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index} className="md-code">{part.slice(1, -1)}</code>;
    if (part.startsWith('[[') && part.endsWith(']]')) return <span key={index} className="md-link">{part.slice(2, -2)}</span>;
    if (part.startsWith('*') && part.endsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>;
    return <Fragment key={index}>{part}</Fragment>;
  });
}

export function MarkdownPreview({ source }: { source: string }): ReactElement {
  const lines = source.split('\n');
  const blocks: ReactNode[] = [];
  let inCode = false;
  let code: string[] = [];

  lines.forEach((line, index) => {
    if (line.trim().startsWith('```')) {
      if (inCode) {
        blocks.push(<pre key={index} dir="ltr"><code>{code.join('\n')}</code></pre>);
        code = [];
      }
      inCode = !inCode;
      return;
    }
    if (inCode) { code.push(line); return; }
    if (/^### /.test(line)) blocks.push(<h3 key={index}>{inline(line.slice(4))}</h3>);
    else if (/^## /.test(line)) blocks.push(<h2 key={index}>{inline(line.slice(3))}</h2>);
    else if (/^# /.test(line)) blocks.push(<h1 key={index}>{inline(line.slice(2))}</h1>);
    else if (/^\s*[-*] \[[ xX]\] /.test(line)) {
      const checked = /\[[xX]\]/.test(line);
      blocks.push(<label key={index} className="md-check"><input type="checkbox" checked={checked} readOnly /> {inline(line.replace(/^\s*[-*] \[[ xX]\] /, ''))}</label>);
    } else if (/^\s*[-*] /.test(line)) blocks.push(<li key={index}>{inline(line.replace(/^\s*[-*] /, ''))}</li>);
    else if (line.trim() === '') blocks.push(<div key={index} className="md-gap" />);
    else blocks.push(<p key={index}>{inline(line)}</p>);
  });
  if (inCode) blocks.push(<pre dir="ltr"><code>{code.join('\n')}</code></pre>);

  return <article className="markdown-preview">{blocks.length ? blocks : <p className="muted">Empty note.</p>}</article>;
}
