import { api, errorMessage } from '@/lib/api';
import { displayTitle } from '@/lib/format';
import { SearchIcon } from '@/lib/icons';
import type { GraphData, GraphEdge, GraphNode, Space, Workspace } from '@/lib/types';
import { useEffect, useMemo, useState } from 'react';

interface Props {
  workspaces: Workspace[];
  spaces: Space[];
  workspaceId: string | null;
  spaceId: string | null;
  onOpenObject: (id: string) => void;
  onError: (msg: string) => void;
}

type Scope = 'all' | 'workspace' | 'space';

export function GraphView({ workspaces, spaces, workspaceId, spaceId, onOpenObject, onError }: Props): React.ReactElement {
  const [scope, setScope] = useState<Scope>('all');
  const [data, setData] = useState<GraphData | null>(null);
  const [query, setQuery] = useState('');
  const [types, setTypes] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [focus, setFocus] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let cancelled = false;
    void api.graph.data(
      scope === 'workspace' ? workspaceId : null,
      scope === 'space' ? spaceId : null,
    ).then((d) => {
      if (cancelled) return;
      setData(d);
      setSelected(null);
      setTypes(new Set(d.nodes.map((n) => n.typeName)));
    }).catch((cause) => { if (!cancelled) onError(errorMessage(cause)); });
    return () => { cancelled = true; };
  }, [scope, workspaceId, spaceId, onError]);

  const visible = useMemo(() => {
    if (!data) return { nodes: [] as GraphNode[], edges: [] as GraphEdge[] };
    const nodes = data.nodes.filter((n) => types.has(n.typeName) &&
      (!query.trim() || n.title.toLowerCase().includes(query.trim().toLowerCase())));
    const ids = new Set(nodes.map((n) => n.id));
    return { nodes, edges: data.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) };
  }, [data, types, query]);

  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const all = visible.nodes;
    const radius = Math.min(320, 90 + all.length * 12);
    all.forEach((node, i) => {
      const angle = (i / Math.max(all.length, 1)) * Math.PI * 2;
      const ring = node.typeName === 'page' ? 0.6 : 1;
      map.set(node.id, { x: 400 + Math.cos(angle) * radius * ring, y: 350 + Math.sin(angle) * radius * ring });
    });
    return map;
  }, [visible.nodes]);

  const neighbors = useMemo(() => {
    if (!focus || !selected) return null;
    const ids = new Set<string>([selected.id]);
    visible.edges.forEach((e) => {
      if (e.from === selected.id) ids.add(e.to);
      if (e.to === selected.id) ids.add(e.from);
    });
    return ids;
  }, [focus, selected, visible.edges]);

  const related = selected ? visible.edges
    .filter((e) => e.from === selected.id || e.to === selected.id)
    .map((e) => ({
      id: e.from === selected.id ? e.to : e.from,
      kind: e.kind,
    })) : [];

  return (
    <section className="space-view graph-view">
      <header className="space-header">
        <div><h2 className="headline-lg">Graph</h2><p className="muted small">Real relationships from saved relations, page hierarchy and wiki links.</p></div>
        <div className="inline-form">
          <select className="select compact" value={scope} onChange={(e) => setScope(e.target.value as Scope)} aria-label="Graph scope">
            <option value="all">Global graph</option>
            <option value="workspace" disabled={!workspaceId}>{workspaces.find((w) => w.id === workspaceId)?.name ?? 'Workspace'}</option>
            <option value="space" disabled={!spaceId}>{spaces.find((s) => s.id === spaceId)?.name ?? 'Space'}</option>
          </select>
          <button className="wb-tool" onClick={() => setZoom((z) => Math.max(0.5, z - 0.1))}>−</button>
          <button className="wb-tool" onClick={() => setZoom((z) => Math.min(2, z + 0.1))}>+</button>
        </div>
      </header>

      <div className="graph-filters">
        <label className="search-trigger graph-search"><SearchIcon size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search graph" dir="auto" />
        </label>
        {[...new Set(data?.nodes.map((n) => n.typeName) ?? [])].map((type) => (
          <button key={type} type="button" className={types.has(type) ? 'chip is-active' : 'chip'}
            onClick={() => setTypes((cur) => {
              const next = new Set(cur);
              if (next.has(type)) next.delete(type); else next.add(type);
              return next;
            })}>{type}</button>
        ))}
        <button className={focus ? 'chip is-active' : 'chip'} onClick={() => setFocus((v) => !v)}>Focus mode</button>
      </div>

      <div className="graph-canvas">
        <svg width="820" height="700" viewBox="0 0 820 700" style={{ transform: `scale(${zoom})`, transformOrigin: 'center' }}>
          {visible.edges.map((edge, i) => {
            const a = positions.get(edge.from); const b = positions.get(edge.to);
            if (!a || !b) return null;
            if (neighbors && (!neighbors.has(edge.from) || !neighbors.has(edge.to))) return null;
            return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--color-border-strong)" strokeWidth="1.2" />;
          })}
          {visible.nodes.map((node) => {
            const p = positions.get(node.id)!;
            if (neighbors && !neighbors.has(node.id)) return null;
            const isSelected = selected?.id === node.id;
            return (
              <g key={node.id} className="graph-node" onClick={() => setSelected(node)} onDoubleClick={() => onOpenObject(node.id)}>
                <circle cx={p.x} cy={p.y} r={isSelected ? 11 : 7}
                  fill={node.typeName === 'page' ? 'var(--color-gold)' : node.typeName === 'task' ? 'var(--color-success)' : 'var(--color-primary)'} />
                <text x={p.x + 12} y={p.y + 4} fill="var(--color-fg)" fontSize="11">{displayTitle(node.title, null).slice(0, 24)}</text>
              </g>
            );
          })}
        </svg>
        {visible.nodes.length === 0 && <div className="empty"><h3>No nodes</h3><p className="muted small">Capture or create a page to grow the graph.</p></div>}
      </div>

      <aside className="graph-inspector">
        {selected ? (
          <>
            <h3 className="headline-sm" dir="auto">{displayTitle(selected.title, null)}</h3>
            <p className="muted small">{selected.typeName} · {related.length} relation(s)</p>
            <div className="row-actions">
              <button className="button primary" onClick={() => onOpenObject(selected.id)}>Open original</button>
              <button className="button" onClick={() => setFocus((v) => !v)}>Focus</button>
            </div>
            <h4 className="muted small">Related</h4>
            <ul className="dash-list">
              {related.map((r, i) => {
                const node = data?.nodes.find((n) => n.id === r.id);
                return <li key={i}><button className="link-button" onClick={() => node && setSelected(node)}>{node ? displayTitle(node.title, null) : r.id}</button><span className="pill">{r.kind}</span></li>;
              })}
            </ul>
          </>
        ) : <p className="muted small">Select a node to inspect it. Double-click to open the original object.</p>}
      </aside>
    </section>
  );
}
