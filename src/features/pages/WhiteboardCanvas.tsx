import { api, errorMessage } from '@/lib/api';
import type { WhiteboardDoc, WhiteboardEdge, WhiteboardNode } from '@/lib/types';
import { useEffect, useRef, useState } from 'react';

interface Props {
  objectId: string;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  expanded?: boolean;
  onToggleExpanded?: () => void;
}

export function WhiteboardCanvas({ objectId, onError, onNotice, expanded, onToggleExpanded }: Props): React.ReactElement {
  const [doc, setDoc] = useState<WhiteboardDoc | null>(null);
  const [tool, setTool] = useState<'select' | 'sticky' | 'text' | 'shape' | 'connect'>('select');
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const boardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    void api.whiteboards.get(objectId).then((d) => { if (!cancelled) setDoc(d); })
      .catch((cause) => { if (!cancelled) onError(errorMessage(cause)); });
    return () => { cancelled = true; };
  }, [objectId, onError]);

  const persist = async (next: WhiteboardDoc): Promise<void> => {
    setDoc(next);
    try {
      const saved = await api.whiteboards.save(objectId, next.nodes, next.edges);
      setDoc(saved);
      onNotice('Whiteboard saved.');
    } catch (cause) { onError(errorMessage(cause)); }
  };

  const addNode = (event: React.MouseEvent): void => {
    if (tool === 'select' || tool === 'connect' || !doc) return;
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = (event.clientX - rect.left) / zoom;
    const y = (event.clientY - rect.top) / zoom;
    const node: WhiteboardNode = {
      id: `n-${Date.now()}`, kind: tool, text: tool === 'sticky' ? 'New note' : tool === 'shape' ? 'Shape' : 'Text',
      x, y, objectId: null,
    };
    void persist({ ...doc, nodes: [...doc.nodes, node] });
    setTool('select');
  };

  const handleNodeClick = (node: WhiteboardNode): void => {
    if (!doc) return;
    if (tool === 'connect') {
      if (!connectFrom) { setConnectFrom(node.id); return; }
      if (connectFrom === node.id) { setConnectFrom(null); return; }
      const edge: WhiteboardEdge = { id: `e-${Date.now()}`, from: connectFrom, to: node.id };
      void persist({ ...doc, edges: [...doc.edges, edge] });
      setConnectFrom(null);
      setTool('select');
    } else {
      const text = window.prompt('Node text', node.text);
      if (text === null) return;
      void persist({ ...doc, nodes: doc.nodes.map((n) => n.id === node.id ? { ...n, text } : n) });
    }
  };

  if (!doc) return <div className="canvas-loading muted small">Loading whiteboard…</div>;

  return (
    <div className={expanded ? 'whiteboard-canvas is-expanded' : 'whiteboard-canvas'}>
      <div className="whiteboard-toolbar">
        {(['select', 'sticky', 'text', 'shape', 'connect'] as const).map((t) => (
          <button key={t} type="button" className={tool === t ? 'wb-tool is-active' : 'wb-tool'} onClick={() => { setTool(t); setConnectFrom(null); }}>
            {t}
          </button>
        ))}
        <span className="grow" />
        <button className="wb-tool" onClick={() => setZoom((z) => Math.max(0.5, z - 0.15))}>−</button>
        <span className="mono small">{Math.round(zoom * 100)}%</span>
        <button className="wb-tool" onClick={() => setZoom((z) => Math.min(2, z + 0.15))}>+</button>
        {onToggleExpanded && <button className="wb-tool" onClick={onToggleExpanded}>{expanded ? 'Collapse' : 'Expand'}</button>}
      </div>
      <div className="whiteboard-surface" ref={boardRef} onClick={addNode}>
        <div className="whiteboard-layer" style={{ transform: `scale(${zoom})` }}>
          <svg className="wb-edges" width="2000" height="1200" aria-hidden="true">
            {doc.edges.map((edge) => {
              const a = doc.nodes.find((n) => n.id === edge.from);
              const b = doc.nodes.find((n) => n.id === edge.to);
              if (!a || !b) return null;
              return <line key={edge.id} x1={a.x + 60} y1={a.y + 30} x2={b.x + 60} y2={b.y + 30}
                stroke="var(--color-accent)" strokeWidth="2" markerEnd="url(#wb-arrow)" />;
            })}
            <defs><marker id="wb-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
              <path d="M0 0 L6 3 L0 6Z" fill="var(--color-accent)" /></marker></defs>
          </svg>
          {doc.nodes.map((node) => (
            <button key={node.id} type="button" className={`wb-node wb-${node.kind}`}
              style={{ left: node.x, top: node.y }}
              onClick={(e) => { e.stopPropagation(); handleNodeClick(node); }}
              draggable
              onDragEnd={(e) => {
                const rect = boardRef.current?.getBoundingClientRect();
                if (!rect) return;
                const x = (e.clientX - rect.left) / zoom;
                const y = (e.clientY - rect.top) / zoom;
                void persist({ ...doc, nodes: doc.nodes.map((n) => n.id === node.id ? { ...n, x, y } : n) });
              }}>
              {node.text}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">Select a tool, then click the canvas. Drag nodes to move. Connect links real nodes; removing a node never deletes any original object.</p>
    </div>
  );
}
