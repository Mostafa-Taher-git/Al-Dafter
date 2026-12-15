import { useEffect, useMemo, useRef, useState } from 'react';
import { createReactBlockSpec } from '@blocknote/react';
import { ExternalLink, FileCode2, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import { sanitizeContent } from '../../../shared/content.js';

type AnyEditor = { updateBlock: (...args: never[]) => unknown };

function updateProps(editor: AnyEditor, blockId: string, props: Record<string, unknown>): void {
  editor.updateBlock(blockId as never, { props } as never);
}

function readArray(raw: string, fallback: string[]): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string') ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/* ------------------------------------------------------------------ HTML */

export const htmlEmbedSpec = createReactBlockSpec(
  {
    type: 'htmlEmbed',
    content: 'none',
    propSchema: {
      html: { default: '<h2>Hello from local HTML</h2>\n<p>This snippet runs in a sandboxed iframe. No network access.</p>' },
      preview: { default: true },
    },
  },
  {
    render: ({ block, editor }) => {
      const html = String(block.props.html ?? '');
      const preview = Boolean(block.props.preview);
      const fileRef = useRef<HTMLInputElement>(null);
      return (
        <div className="html-block">
          <div className="html-block-toolbar">
            <span><FileCode2 size={14} />HTML</span>
            <button type="button" className={preview ? 'is-active' : ''} onClick={() => updateProps(editor, block.id, { preview: true })}><Play size={12} />Preview</button>
            <button type="button" className={!preview ? 'is-active' : ''} onClick={() => updateProps(editor, block.id, { preview: false })}><Pencil size={12} />Edit</button>
            <button type="button" aria-label="Load an HTML file" onClick={() => fileRef.current?.click()}>Load .html</button>
            <input ref={fileRef} type="file" accept=".html,.htm,text/html" className="visually-hidden" aria-label="Load an HTML file" onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              void file.text().then((text) => updateProps(editor, block.id, { html: text, preview: true }));
            }} />
          </div>
          {preview ? (
            <iframe className="html-block-frame" title="Local HTML preview" sandbox="allow-scripts" srcDoc={html || '<p>Empty HTML snippet.</p>'} />
          ) : (
            <textarea className="html-block-source" value={html} spellCheck={false} aria-label="HTML source" onChange={(event) => updateProps(editor, block.id, { html: event.target.value })} />
          )}
        </div>
      );
    },
  },
)();

/* --------------------------------------------------------------- Mermaid */

interface MermaidNode { id: string; label: string; shape: 'rect' | 'round' | 'diamond' }
interface MermaidEdge { from: string; to: string; label?: string }
interface MermaidGraph { direction: 'TD' | 'LR'; nodes: MermaidNode[]; edges: MermaidEdge[]; layers: string[][] }

export function parseMermaid(code: string): MermaidGraph | null {
  const lines = code.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('%%'));
  const header = /^(?:graph|flowchart)\s+(TD|TB|LR|RL|BT)/i.exec(lines[0] ?? '');
  if (!header) return null;
  const direction: 'TD' | 'LR' = /LR|RL/i.test(header[1]!) ? 'LR' : 'TD';
  const nodes = new Map<string, MermaidNode>();
  const edges: MermaidEdge[] = [];
  const declare = (segment: string): string | null => {
    const match = /^\s*([A-Za-z0-9_]+)\s*(?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\})?/.exec(segment);
    if (!match?.[1]) return null;
    const id = match[1];
    const label = (match[2] ?? match[3] ?? match[4] ?? id).trim() || id;
    const shape: MermaidNode['shape'] = match[4] !== undefined ? 'diamond' : match[3] !== undefined ? 'round' : 'rect';
    if (!nodes.has(id) || label !== id) nodes.set(id, { id, label, shape });
    return id;
  };
  for (const line of lines.slice(1)) {
    if (/^(subgraph|end|classDef|class |style |linkStyle|click)/.test(line)) continue;
    const edgePattern = /([A-Za-z0-9_]+(?:\s*(?:\[[^\]]*\]|\([^)]*\)|\{[^}]*\}))?)\s*(-->|---|==>|-\.->)\s*(?:\|([^|]*)\|\s*)?([A-Za-z0-9_]+(?:\s*(?:\[[^\]]*\]|\([^)]*\)|\{[^}]*\}))?)/g;
    let found = false;
    let match: RegExpExecArray | null;
    while ((match = edgePattern.exec(line))) {
      found = true;
      const from = declare(match[1]!);
      const to = declare(match[4]!);
      if (from && to) edges.push({ from, to, label: match[3]?.trim() || undefined });
    }
    if (!found) declare(line);
  }
  if (nodes.size === 0) return null;
  const incoming = new Map<string, number>([...nodes.keys()].map((id) => [id, 0]));
  for (const edge of edges) incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  const depth = new Map<string, number>([...nodes.keys()].map((id) => [id, 0]));
  for (let pass = 0; pass < nodes.size; pass += 1) {
    let changed = false;
    for (const edge of edges) {
      const next = (depth.get(edge.from) ?? 0) + 1;
      if (next > (depth.get(edge.to) ?? 0) && next < nodes.size) { depth.set(edge.to, next); changed = true; }
    }
    if (!changed) break;
  }
  const layers: string[][] = [];
  for (const [id, level] of depth) (layers[level] ??= []).push(id);
  return { direction, nodes: [...nodes.values()], edges, layers: layers.map((layer) => layer ?? []) };
}

function MermaidDiagram({ code }: { code: string }): React.ReactElement {
  const graph = useMemo(() => parseMermaid(code), [code]);
  if (!graph) return <div className="mermaid-fallback"><FileCode2 size={20} /><span>Diagram preview supports <code>graph TD</code> / <code>graph LR</code> flowcharts.</span></div>;
  const box = { width: 148, height: 42 };
  const gap = graph.direction === 'TD' ? { x: 40, y: 66 } : { x: 74, y: 34 };
  const positions = new Map<string, { x: number; y: number }>();
  let offset = 0;
  graph.layers.forEach((layer, level) => {
    layer.forEach((id, index) => {
      const span = layer.length;
      const along = offset + index;
      positions.set(id, graph.direction === 'TD'
        ? { x: index * (box.width + gap.x) + (offset - (span - 1) * 0), y: level * (box.height + gap.y) }
        : { x: level * (box.width + gap.x), y: along * (box.height + gap.y) });
    });
    offset += Math.max(1, layer.length);
  });
  const maxX = Math.max(...[...positions.values()].map((position) => position.x)) + box.width;
  const maxY = Math.max(...[...positions.values()].map((position) => position.y)) + box.height;
  const width = Math.max(260, maxX + 24);
  const height = Math.max(120, maxY + 24);
  return (
    <svg className="mermaid-diagram" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Mermaid diagram preview">
      <defs>
        <marker id="mermaid-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
        </marker>
      </defs>
      {graph.edges.map((edge, index) => {
        const from = positions.get(edge.from);
        const to = positions.get(edge.to);
        if (!from || !to) return null;
        const x1 = from.x + box.width / 2;
        const y1 = from.y + box.height;
        const x2 = to.x + box.width / 2;
        const y2 = to.y;
        const horizontal = graph.direction === 'LR';
        const startX = horizontal ? from.x + box.width : x1;
        const startY = horizontal ? from.y + box.height / 2 : y1;
        const endX = horizontal ? to.x : x2;
        const endY = horizontal ? to.y + box.height / 2 : y2;
        const midX = (startX + endX) / 2;
        const midY = (startY + endY) / 2;
        return (
          <g key={`${edge.from}-${edge.to}-${index}`} className="mermaid-edge">
            <path d={horizontal ? `M${startX},${startY} C${midX},${startY} ${midX},${endY} ${endX},${endY}` : `M${startX},${startY} C${startX},${midY} ${endX},${midY} ${endX},${endY}`} fill="none" markerEnd="url(#mermaid-arrow)" />
            {edge.label && <text x={midX} y={midY - 4} textAnchor="middle">{edge.label}</text>}
          </g>
        );
      })}
      {[...graph.nodes].map((node) => {
        const position = positions.get(node.id);
        if (!position) return null;
        return (
          <g key={node.id} className={`mermaid-node shape-${node.shape}`} transform={`translate(${position.x} ${position.y})`}>
            {node.shape === 'diamond'
              ? <polygon points={`${box.width / 2},0 ${box.width},${box.height / 2} ${box.width / 2},${box.height} 0,${box.height / 2}`} />
              : <rect width={box.width} height={box.height} rx={node.shape === 'round' ? box.height / 2 : 8} />}
            <text x={box.width / 2} y={box.height / 2 + 4} textAnchor="middle">{node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

export const mermaidSpec = createReactBlockSpec(
  {
    type: 'mermaid',
    content: 'none',
    propSchema: {
      code: { default: 'graph TD\n  A[Idea] --> B[Draft]\n  B --> C{Review}\n  C --> D[Ship]\n  B --> E[Revise]' },
      preview: { default: true },
    },
  },
  {
    render: ({ block, editor }) => {
      const code = String(block.props.code ?? '');
      const preview = Boolean(block.props.preview);
      return (
        <div className="mermaid-block">
          <div className="mermaid-toolbar">
            <span>◇ Mermaid</span>
            <button type="button" className={preview ? 'is-active' : ''} onClick={() => updateProps(editor, block.id, { preview: true })}><Play size={12} />Preview</button>
            <button type="button" className={!preview ? 'is-active' : ''} onClick={() => updateProps(editor, block.id, { preview: false })}><Pencil size={12} />Code</button>
          </div>
          {preview
            ? <MermaidDiagram code={code} />
            : <textarea className="mermaid-source" value={code} spellCheck={false} aria-label="Mermaid source" onChange={(event) => updateProps(editor, block.id, { code: event.target.value })} />}
        </div>
      );
    },
  },
)();

/* ----------------------------------------------------------------- Tabs */

export const tabsSpec = createReactBlockSpec(
  {
    type: 'tabs',
    content: 'none',
    propSchema: {
      labels: { default: JSON.stringify(['Tab 1', 'Tab 2']) },
      contents: { default: JSON.stringify(['First tab content.', 'Second tab content.']) },
      active: { default: 0 },
    },
  },
  {
    render: ({ block, editor }) => {
      const labels = readArray(String(block.props.labels ?? '[]'), ['Tab 1']);
      const contents = readArray(String(block.props.contents ?? '[]'), ['']);
      const active = Math.max(0, Math.min(labels.length - 1, Number(block.props.active ?? 0)));
      const contentRef = useRef<HTMLDivElement>(null);
      const [renaming, setRenaming] = useState<number | null>(null);
      const [renameDraft, setRenameDraft] = useState('');
      const activeHtml = contents[active] ?? '';
      useEffect(() => {
        const element = contentRef.current;
        if (!element) return;
        const clean = sanitizeContent(activeHtml);
        if (document.activeElement !== element || element.innerHTML !== clean) {
          if (document.activeElement !== element) element.innerHTML = clean;
        }
      }, [active, activeHtml]);
      const save = (index: number, value: string): void => {
        const next = contents.slice();
        next[index] = sanitizeContent(value);
        updateProps(editor, block.id, { contents: JSON.stringify(next) });
      };
      const setLabels = (next: string[]): void => updateProps(editor, block.id, { labels: JSON.stringify(next) });
      const startRename = (index: number): void => {
        setRenameDraft(labels[index] ?? '');
        setRenaming(index);
      };
      const commitRename = (index: number): void => {
        const next = labels.slice();
        next[index] = renameDraft.trim() || `Tab ${index + 1}`;
        setLabels(next);
        setRenaming(null);
      };
      return (
        <div className="tabs-block">
          <div className="tabs-block-bar" role="tablist" aria-label="Tabs">
            {labels.map((label, index) => (
              <span key={`${index}-${label}`} className={`tabs-block-tab ${index === active ? 'is-active' : ''}`}>
                {renaming === index
                  ? <input
                      autoFocus
                      value={renameDraft}
                      aria-label={`Rename ${label}`}
                      onChange={(event) => setRenameDraft(event.target.value)}
                      onBlur={() => commitRename(index)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
                        if (event.key === 'Escape') { event.preventDefault(); setRenaming(null); }
                      }}
                    />
                  : <button type="button" role="tab" aria-selected={index === active} onClick={() => updateProps(editor, block.id, { active: index })} onDoubleClick={() => startRename(index)}>{label}</button>}
                {labels.length > 1 && <button type="button" className="tabs-block-delete" aria-label={`Delete ${label}`} onClick={() => {
                  const nextLabels = labels.filter((_, item) => item !== index);
                  const nextContents = contents.filter((_, item) => item !== index);
                  const nextActive = Math.min(active, nextLabels.length - 1);
                  updateProps(editor, block.id, { labels: JSON.stringify(nextLabels), contents: JSON.stringify(nextContents), active: nextActive });
                  if (contentRef.current) contentRef.current.innerHTML = sanitizeContent(nextContents[nextActive] ?? '');
                }}><X size={10} /></button>}
              </span>
            ))}
            <button type="button" className="tabs-block-add" aria-label="Add tab" onClick={() => {
              const nextLabels = [...labels, `Tab ${labels.length + 1}`];
              const nextContents = [...contents, ''];
              updateProps(editor, block.id, { labels: JSON.stringify(nextLabels), contents: JSON.stringify(nextContents), active: labels.length });
            }}><Plus size={12} /></button>
          </div>
          <div
            ref={contentRef}
            className="tabs-block-content"
            contentEditable
            suppressContentEditableWarning
            role="tabpanel"
            aria-label={labels[active]}
            data-placeholder="Type in this tab…"
            onBlur={(event) => save(active, event.currentTarget.innerHTML)}
          />
        </div>
      );
    },
  },
)();
