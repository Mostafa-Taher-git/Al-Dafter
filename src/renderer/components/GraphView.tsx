import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Network, Plus, Scan, Search, SlidersHorizontal, X } from 'lucide-react';
import { api } from '../api';
import type { PageRecord } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { WorkspacePopover } from './RadixUI';
import { shouldAutoFocusInput, useMobilePlatform } from '../viewport';

interface GraphNode {
  id: string; title: string; icon: string; x: number; y: number;
  radius: number; degree: number; tone: string;
}
interface GraphEdge { id: string; source: string; target: string; parent: boolean }
interface GraphData { nodes: GraphNode[]; edges: GraphEdge[] }
interface ViewTransform { x: number; y: number; scale: number }

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;
const TONES = ['blue', 'green', 'amber', 'violet', 'rose'];
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

function hash(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result = Math.imul(result ^ value.charCodeAt(index), 16777619);
  }
  return (result >>> 0) / 4294967295;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizeTitle(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function extractLinks(html: string, ids: Set<string>, titles: Map<string, string[]>): Set<string> {
  const document = new DOMParser().parseFromString(html, 'text/html');
  document.querySelectorAll('script, style, noscript, code, pre').forEach((node) => node.remove());
  const targets = new Set<string>();
  document.querySelectorAll('a[href]').forEach((anchor) => {
    const match = /#page=([^&#\s]+)/i.exec(anchor.getAttribute('href') ?? '');
    if (!match?.[1]) return;
    try {
      const id = decodeURIComponent(match[1]);
      if (ids.has(id)) targets.add(id);
    } catch { /* A malformed link does not invalidate the rest of the block. */ }
  });
  for (const match of (document.body.textContent ?? '').matchAll(/\[\[([^\[\]\r\n]+)\]\]/g)) {
    const title = normalizeTitle((match[1] ?? '').split('|')[0] ?? '');
    for (const id of titles.get(title) ?? []) targets.add(id);
  }
  return targets;
}

function buildGraph(pages: PageRecord[], links: Array<[string, string]>): GraphData {
  const sorted = [...pages].sort((a, b) => a.id.localeCompare(b.id));
  const ids = new Set(sorted.map((page) => page.id));
  const edgeMap = new Map<string, GraphEdge>();
  const addEdge = (source: string, target: string, parent: boolean): void => {
    if (source === target || !ids.has(source) || !ids.has(target)) return;
    const [first, second] = source < target ? [source, target] : [target, source];
    const id = `${first}\u0000${second}`;
    const existing = edgeMap.get(id);
    if (!existing || (parent && !existing.parent)) edgeMap.set(id, { id, source, target, parent });
  };
  for (const page of sorted) if (page.parentId) addEdge(page.parentId, page.id, true);
  for (const [source, target] of links) addEdge(source, target, false);
  const edges = [...edgeMap.values()];
  const degrees = new Map(sorted.map((page) => [page.id, 0]));
  for (const edge of edges) {
    degrees.set(edge.source, (degrees.get(edge.source) ?? 0) + 1);
    degrees.set(edge.target, (degrees.get(edge.target) ?? 0) + 1);
  }
  const nodes = sorted.map((page, index) => {
    const degree = degrees.get(page.id) ?? 0;
    const shell = 52 * Math.sqrt(index + 0.5);
    const angle = index * GOLDEN_ANGLE + hash(page.id) * 0.75;
    return {
      id: page.id, title: page.title.trim() || 'Untitled', icon: page.icon,
      x: Math.cos(angle) * shell, y: Math.sin(angle) * shell,
      radius: 8 + Math.min(6, Math.sqrt(degree) * 2), degree,
      tone: TONES[Math.floor(hash(`${page.id}:tone`) * TONES.length)] ?? 'blue',
    };
  });
  return { nodes: nodes.length > 400 ? nodes : layoutNodes(nodes, edges), edges };
}

function layoutNodes(nodes: GraphNode[], edges: GraphEdge[]): GraphNode[] {
  if (nodes.length <= 1) return nodes;
  const indexById = new Map(nodes.map((node, index) => [node.id, index]));
  const springs: Array<{ a: number; b: number; length: number }> = [];
  for (const edge of edges) {
    const a = indexById.get(edge.source);
    const b = indexById.get(edge.target);
    if (a !== undefined && b !== undefined) springs.push({ a, b, length: edge.parent ? 104 : 122 });
  }
  const forceX = new Float64Array(nodes.length);
  const forceY = new Float64Array(nodes.length);
  const velocityX = new Float64Array(nodes.length);
  const velocityY = new Float64Array(nodes.length);
  const shells = nodes.map((_, index) => 52 * Math.sqrt(index + 0.5));
  const phases = nodes.map((node) => hash(node.id) * Math.PI * 2);
  const iterations = Math.max(60, Math.min(220, Math.ceil(24000 / nodes.length)));
  const stride = nodes.length > 240 ? Math.ceil(nodes.length / 100) : 1;
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    forceX.fill(0);
    forceY.fill(0);
    for (let first = 0; first < nodes.length; first += 1) {
      const a = nodes[first]!;
      for (let second = first + 1; second < nodes.length; second += stride) {
        const b = nodes[second]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.max(12, Math.hypot(dx, dy));
        const crowded = distance < a.radius + b.radius + 24;
        const strength = (crowded ? 5200 : 1800) / (distance * distance);
        const fx = (dx / distance) * strength;
        const fy = (dy / distance) * strength;
        forceX[first]! -= fx; forceY[first]! -= fy;
        forceX[second]! += fx; forceY[second]! += fy;
      }
    }
    for (const spring of springs) {
      const a = nodes[spring.a]!;
      const b = nodes[spring.b]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const strength = (distance - spring.length) * 0.012;
      const fx = (dx / distance) * strength;
      const fy = (dy / distance) * strength;
      forceX[spring.a]! += fx; forceY[spring.a]! += fy;
      forceX[spring.b]! -= fx; forceY[spring.b]! -= fy;
    }
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index]!;
      const distance = Math.max(1, Math.hypot(node.x, node.y));
      const radial = (shells[index]! - distance) * 0.004;
      const swirl = Math.sin(phases[index]! + iteration * 0.025) * 0.018;
      forceX[index]! += -node.x * 0.001 + (node.x / distance) * radial - swirl;
      forceY[index]! += -node.y * 0.001 + (node.y / distance) * radial + swirl;
      velocityX[index] = (velocityX[index]! + forceX[index]!) * 0.82;
      velocityY[index] = (velocityY[index]! + forceY[index]!) * 0.82;
      const speed = Math.hypot(velocityX[index]!, velocityY[index]!);
      const limit = speed > 12 ? 12 / speed : 1;
      node.x += velocityX[index]! * limit;
      node.y += velocityY[index]! * limit;
    }
  }
  const centerX = nodes.reduce((sum, node) => sum + node.x, 0) / nodes.length;
  const centerY = nodes.reduce((sum, node) => sum + node.y, 0) / nodes.length;
  return nodes.map((node) => ({ ...node, x: node.x - centerX, y: node.y - centerY }));
}

export function GraphView({ pages, onOpenPage, onError }: {
  pages: PageRecord[];
  onOpenPage: (id: string) => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const isMobile = useMobilePlatform();
  const [data, setData] = useState<GraphData>({ nodes: [], edges: [] });
  const [loading, setLoading] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showLinks, setShowLinks] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [orphansOnly, setOrphansOnly] = useState(false);
  const [view, setView] = useState<ViewTransform>({ x: 0, y: 0, scale: 1 });
  const [isPanning, setIsPanning] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const pagesRef = useRef(pages);
  const onErrorRef = useRef(onError);
  const dragRef = useRef<{ pointerId: number; x: number; y: number; view: ViewTransform } | null>(null);
  pagesRef.current = pages;
  onErrorRef.current = onError;

  const visiblePages = useMemo(() => pages.filter((page) => page.trashedAt === null && !page.hiddenInTree), [pages]);
  // Cheap change signal: graph links do not depend on titles or icons.
  const pageSignature = useMemo(() => `${visiblePages.length}:${visiblePages.reduce((sum, page) => sum + page.revision, 0)}`, [visiblePages]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void api.graphLinks().then((payload) => {
      if (cancelled) return;
      const byId = new Map(pagesRef.current.map((page) => [page.id, page]));
      const current = payload.pages
        .map((entry) => byId.get(entry.id))
        .filter((page): page is PageRecord => Boolean(page) && page!.trashedAt === null && !page!.hiddenInTree)
        .sort((a, b) => a.id.localeCompare(b.id));
      const ids = new Set(current.map((page) => page.id));
      const titles = new Map<string, string[]>();
      for (const page of current) {
        const key = normalizeTitle(page.title);
        if (!key) continue;
        const values = titles.get(key) ?? [];
        values.push(page.id);
        titles.set(key, values);
      }
      const links: Array<[string, string]> = [];
      for (const block of payload.links) {
        if (!ids.has(block.pageId)) continue;
        for (const target of extractLinks(block.content, ids, titles)) links.push([block.pageId, target]);
      }
      setData(buildGraph(current, links));
      setLoading(false);
    }).catch((error) => {
      if (cancelled) return;
      setLoading(false);
      onErrorRef.current(error instanceof Error ? error.message : String(error));
    });
    return () => { cancelled = true; };
  }, [pageSignature]);

  const visibleNodes = useMemo(() => {
    const search = normalizeTitle(query);
    return data.nodes.filter((node) => (!search || normalizeTitle(node.title).includes(search))
      && (!orphansOnly || node.degree === 0));
  }, [data.nodes, query, orphansOnly]);
  const NODE_RENDER_CAP = 400;
  const displayNodes = useMemo(() => {
    if (query.trim() || orphansOnly || visibleNodes.length <= NODE_RENDER_CAP) return visibleNodes;
    // Bound the SVG work on huge workspaces: draw the most connected pages,
    // search narrows the rest. The simulation itself is already iteration-capped.
    return [...visibleNodes].sort((left, right) => right.degree - left.degree || left.title.localeCompare(right.title)).slice(0, NODE_RENDER_CAP);
  }, [orphansOnly, query, visibleNodes]);
  const nodeById = useMemo(() => new Map(data.nodes.map((node) => [node.id, node])), [data.nodes]);
  const visibleIds = useMemo(() => new Set(displayNodes.map((node) => node.id)), [displayNodes]);
  const visibleEdges = useMemo(() => data.edges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target)), [data.edges, visibleIds]);

  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number): void => {
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const x = clientX === undefined ? bounds.width / 2 : clientX - bounds.left;
    const y = clientY === undefined ? bounds.height / 2 : clientY - bounds.top;
    setView((current) => {
      const scale = clamp(current.scale * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = scale / current.scale;
      return { scale, x: x - (x - current.x) * ratio, y: y - (y - current.y) * ratio };
    });
  }, []);

  const fitGraph = useCallback((): void => {
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds || displayNodes.length === 0) return;
    let left = Infinity; let right = -Infinity; let top = Infinity; let bottom = -Infinity;
    for (const node of displayNodes) {
      const labelWidth = showLabels ? Math.min(130, Math.max(40, node.title.length * 3.8)) : 0;
      left = Math.min(left, node.x - node.radius - labelWidth);
      right = Math.max(right, node.x + node.radius + labelWidth);
      top = Math.min(top, node.y - node.radius - (showLabels ? 26 : 0));
      bottom = Math.max(bottom, node.y + node.radius + (showLabels ? 26 : 0));
    }
    const padding = bounds.width < 500 ? 32 : 64;
    const scale = clamp(Math.min(
      (bounds.width - padding * 2) / Math.max(1, right - left),
      (bounds.height - padding * 2) / Math.max(1, bottom - top),
    ), MIN_ZOOM, 1.3);
    setView({ scale, x: bounds.width / 2 - ((left + right) / 2) * scale, y: bounds.height / 2 - ((top + bottom) / 2) * scale });
  }, [displayNodes, showLabels]);

  useEffect(() => { if (!loading) fitGraph(); }, [loading, fitGraph]);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || loading) return;
    const handleWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const amount = event.deltaMode === 1 ? 0.035 : event.ctrlKey ? 0.008 : 0.0015;
      zoomAt(Math.exp(-event.deltaY * amount), event.clientX, event.clientY);
    };
    let pinchDist = 0;
    let pinchMidX = 0;
    let pinchMidY = 0;
    const onTouchStart = (event: TouchEvent): void => {
      if (event.touches.length !== 2) return;
      dragRef.current = null;
      setIsPanning(false);
      const a = event.touches[0]!;
      const b = event.touches[1]!;
      pinchDist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      pinchMidX = (a.clientX + b.clientX) / 2;
      pinchMidY = (a.clientY + b.clientY) / 2;
    };
    const onTouchMove = (event: TouchEvent): void => {
      if (event.touches.length !== 2 || pinchDist < 8) return;
      event.preventDefault();
      const a = event.touches[0]!;
      const b = event.touches[1]!;
      const nextDist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const nextMidX = (a.clientX + b.clientX) / 2;
      const nextMidY = (a.clientY + b.clientY) / 2;
      const factor = nextDist / pinchDist;
      const dx = nextMidX - pinchMidX;
      const dy = nextMidY - pinchMidY;
      pinchDist = nextDist;
      pinchMidX = nextMidX;
      pinchMidY = nextMidY;
      setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
      zoomAt(factor, nextMidX, nextMidY);
    };
    const onTouchEnd = (event: TouchEvent): void => {
      if (event.touches.length < 2) pinchDist = 0;
    };
    svg.addEventListener('wheel', handleWheel, { passive: false });
    svg.addEventListener('touchstart', onTouchStart, { passive: true });
    svg.addEventListener('touchmove', onTouchMove, { passive: false });
    svg.addEventListener('touchend', onTouchEnd, { passive: true });
    svg.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      svg.removeEventListener('wheel', handleWheel);
      svg.removeEventListener('touchstart', onTouchStart);
      svg.removeEventListener('touchmove', onTouchMove);
      svg.removeEventListener('touchend', onTouchEnd);
      svg.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [loading, zoomAt]);

  const closeSettings = useCallback((): void => {
    setSettingsOpen(false);
  }, []);
  useEffect(() => {
    if (!settingsOpen || !shouldAutoFocusInput()) return;
    const frame = window.requestAnimationFrame(() => searchRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [settingsOpen]);

  const stopPanning = (event: React.PointerEvent<SVGSVGElement>): void => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setIsPanning(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  if (loading) return (
    <div className="graph-view graph-loading" role="status" aria-live="polite" aria-busy="true">
      <Network size={30} aria-hidden="true" /><strong>Loading workspace graph</strong><span>Reading page links…</span>
    </div>
  );
  if (data.nodes.length === 0) return (
    <div className="graph-view graph-empty" role="status">
      <Network size={32} aria-hidden="true" /><strong>No pages to graph</strong>
      <span>Visible workspace pages will appear here. Trashed and hidden pages are excluded.</span>
    </div>
  );

  return (
    <div className={`graph-view${isPanning ? ' graph-is-panning' : ''}`}>
      <svg
        ref={svgRef} className="graph-canvas" width="100%" height="100%" role="group" tabIndex={0}
        aria-label="Workspace graph. Drag empty space or use arrow keys to pan. Scroll or use plus and minus to zoom."
        style={{ touchAction: 'none' }}
        onPointerDown={(event) => {
          if (event.button !== 0 || (event.target as Element).closest('.graph-node')) return;
          event.preventDefault();
          dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, view };
          event.currentTarget.setPointerCapture(event.pointerId);
          setIsPanning(true);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          setView({ ...drag.view, x: drag.view.x + event.clientX - drag.x, y: drag.view.y + event.clientY - drag.y });
        }}
        onPointerUp={stopPanning} onPointerCancel={stopPanning} onLostPointerCapture={stopPanning}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const distance = 48;
          if (event.key === 'ArrowLeft') setView((current) => ({ ...current, x: current.x + distance }));
          else if (event.key === 'ArrowRight') setView((current) => ({ ...current, x: current.x - distance }));
          else if (event.key === 'ArrowUp') setView((current) => ({ ...current, y: current.y + distance }));
          else if (event.key === 'ArrowDown') setView((current) => ({ ...current, y: current.y - distance }));
          else if (event.key === '+' || event.key === '=') zoomAt(1.2);
          else if (event.key === '-') zoomAt(1 / 1.2);
          else if (event.key === '0' || event.key.toLowerCase() === 'f') fitGraph();
          else return;
          event.preventDefault();
        }}
      >
        <rect className="graph-background" width="100%" height="100%" fill="transparent" />
        <g className="graph-world" transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          {showLinks && visibleEdges.map((edge) => {
            const source = nodeById.get(edge.source);
            const target = nodeById.get(edge.target);
            if (!source || !target) return null;
            return (
              <line key={edge.id} className={`graph-edge${edge.parent ? ' graph-edge-parent' : ''}`}
                x1={source.x} y1={source.y} x2={target.x} y2={target.y}
                stroke="var(--line-strong, #3a3a3a)" strokeWidth={edge.parent ? 1.4 : 1} vectorEffect="non-scaling-stroke" />
            );
          })}
          {displayNodes.map((node) => {
            const label = node.title.length > 34 ? `${node.title.slice(0, 33)}…` : node.title;
            return (
              <g key={node.id} className={`graph-node graph-node-${node.tone}`} transform={`translate(${node.x} ${node.y})`}
                role="button" aria-label={`Open page ${node.title}`} tabIndex={0}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => { event.stopPropagation(); onOpenPage(node.id); }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault(); event.stopPropagation(); onOpenPage(node.id);
                  }
                }}
              >
                <circle className="graph-node-halo" r={node.radius + 8} fill="transparent" />
                <circle className="graph-node-circle" r={node.radius} fill="var(--panel-raised, #252525)"
                  stroke="var(--muted, #9b9b9b)" strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
                <foreignObject x={-node.radius} y={-node.radius} width={node.radius * 2} height={node.radius * 2}
                  className="graph-node-icon" aria-hidden="true" pointerEvents="none">
                  <div style={{ display: 'grid', placeItems: 'center', width: '100%', height: '100%' }}>
                    <PageIcon name={node.icon} size={Math.round(node.radius)} />
                  </div>
                </foreignObject>
                {showLabels && (
                  <text className="graph-label" x={0} y={node.radius + 18} textAnchor="middle"
                    fill="var(--text, #e6e6e6)" stroke="var(--bg, #191919)" strokeWidth={3}
                    paintOrder="stroke" fontSize={12} pointerEvents="none">
                    {label}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="graph-summary" role="status" aria-live="polite">
        {displayNodes.length < visibleNodes.length ? `${displayNodes.length} of ${plural(visibleNodes.length, 'page')}` : plural(visibleNodes.length, 'page')} · {plural(visibleEdges.length, 'link')}
      </div>
      <div className="graph-controls" role="group" aria-label="Graph controls">
        <button type="button" className="graph-button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomAt(1 / 1.2)}><Minus size={16} aria-hidden="true" /></button>
        <span className="graph-zoom-level" aria-label={`Zoom ${Math.round(view.scale * 100)} percent`}>{Math.round(view.scale * 100)}%</span>
        <button type="button" className="graph-button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomAt(1.2)}><Plus size={16} aria-hidden="true" /></button>
        <button type="button" className="graph-button" aria-label="Fit graph to view" title="Fit graph to view" onClick={fitGraph}><Scan size={16} aria-hidden="true" /></button>
        <WorkspacePopover
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          className="graph-settings"
          role="dialog"
          ariaLabel="Graph settings"
          mobileSheet
          trigger={<button type="button" className="graph-button" aria-label="Graph settings" title="Graph settings" aria-expanded={settingsOpen}><SlidersHorizontal size={16} aria-hidden="true" /></button>}
        >
          <div className="graph-settings-header">
            <strong>Graph settings</strong>
            <button type="button" className="graph-button graph-settings-close" aria-label="Close graph settings" onClick={closeSettings}><X size={16} aria-hidden="true" /></button>
          </div>
          <div className="graph-search">
            <Search size={15} aria-hidden="true" />
            <input ref={searchRef} className="graph-search-input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a page…" aria-label="Search graph pages" />
            {query && <button type="button" className="graph-button graph-search-clear" aria-label="Clear graph search" onClick={() => { setQuery(''); searchRef.current?.focus(); }}><X size={14} aria-hidden="true" /></button>}
          </div>
          <label className="graph-setting"><span className="graph-setting-label">Show links</span><input className="graph-toggle" type="checkbox" checked={showLinks} onChange={(event) => setShowLinks(event.target.checked)} /></label>
          <label className="graph-setting"><span className="graph-setting-label">Show labels</span><input className="graph-toggle" type="checkbox" checked={showLabels} onChange={(event) => setShowLabels(event.target.checked)} /></label>
          <label className="graph-setting"><span className="graph-setting-label">Orphans only</span><input className="graph-toggle" type="checkbox" checked={orphansOnly} onChange={(event) => setOrphansOnly(event.target.checked)} /></label>
          <p className="graph-settings-note">Trashed and hidden pages are not included.</p>
        </WorkspacePopover>
      </div>
      <div className="graph-hint">{isMobile ? 'Drag to pan · Pinch to zoom' : 'Drag to pan · Scroll to zoom'}</div>
      {visibleNodes.length === 0 && (
        <div className="graph-state graph-no-results" role="status">
          <Search size={24} aria-hidden="true" /><strong>No matching pages</strong><span>Try another search or show all pages.</span>
          <button type="button" className="graph-button graph-empty-action" onClick={() => { setQuery(''); setOrphansOnly(false); searchRef.current?.focus(); }}>Clear filters</button>
        </div>
      )}
    </div>
  );
}
