import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Network, Plus, RotateCcw, Scan, Search, SlidersHorizontal, X } from 'lucide-react';
import { api } from '../api';
import { DEFAULT_GRAPH_SETTINGS } from '../app-defaults';
import type { GraphSettings, PageRecord, SidebarGroup } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { WorkspacePopover } from './RadixUI';
import { shouldAutoFocusInput, useMobilePlatform } from '../viewport';

interface GraphNode {
  id: string;
  kind: 'page' | 'section';
  title: string;
  icon: string;
  x: number;
  y: number;
  radius: number;
  degree: number;
  tone: string;
  pageId?: string;
}

interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'link' | 'parent' | 'section';
}

interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

interface ViewTransform {
  x: number;
  y: number;
  scale: number;
}

interface SimNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  isSection: boolean;
}

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;
const NODE_RENDER_CAP = 400;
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

/** Build a 1–3 character monogram from a section name (capped at 3 words). */
export function sectionMonogram(name: string): string {
  const words = name
    .trim()
    .split(/[\s\-_/]+/)
    .map((raw) => {
      // Strip Arabic definite article "ال" on multi-letter words (e.g. "العمل" -> "ع")
      // so multi-word Arabic sections don't repeat "ا" across every word.
      const word = /^ال[\u0600-\u06FF]{2,}/.test(raw) ? raw.slice(2) : raw;
      const match = /[\p{L}\p{N}]/u.exec(word);
      return match ? match[0].toLocaleUpperCase() : '';
    })
    .filter(Boolean)
    .slice(0, 3);
  if (words.length === 0) return 'S';
  const hasArabic = words.some((ch) => /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(ch));
  return hasArabic ? words.join('\u2009') : words.join('');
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

function buildGraph(
  pages: PageRecord[],
  links: Array<[string, string]>,
  sections: SidebarGroup[],
  includeSections: boolean,
  linkDistance: number,
  repelStrength: number,
): GraphData {
  const sorted = [...pages].sort((a, b) => a.id.localeCompare(b.id));
  const pageIds = new Set(sorted.map((page) => page.id));
  const pageById = new Map(sorted.map((page) => [page.id, page]));

  // Map each visible page to its owning unlocked sidebar section (if any).
  // Unassigned ("Other") pages deliberately get NO hub node so they float freely.
  const activeSections: Array<{ group: SidebarGroup; nodeId: string; memberIds: string[] }> = [];
  const pageSectionNode = new Map<string, string>();
  if (includeSections && sections.length > 0) {
    for (const group of sections) {
      const directMembers = new Set<string>();
      for (const pid of group.pageIds) {
        if (pageIds.has(pid) && !pageSectionNode.has(pid)) {
          directMembers.add(pid);
        }
      }
      if (directMembers.size === 0) continue;
      const nodeId = `section:${group.id}`;
      // Connect top-level pages of this section to the section hub; nested subpages
      // inherit the section through their parent edge so the hierarchy stays clean.
      const hubMembers: string[] = [];
      for (const pid of directMembers) {
        pageSectionNode.set(pid, nodeId);
        const parentId = pageById.get(pid)?.parentId ?? null;
        if (!parentId || !directMembers.has(parentId)) hubMembers.push(pid);
      }
      activeSections.push({ group, nodeId, memberIds: hubMembers });
    }
  }

  const allNodeIds = new Set<string>([...pageIds, ...activeSections.map((s) => s.nodeId)]);
  const edgeMap = new Map<string, GraphEdge>();
  const addEdge = (source: string, target: string, kind: GraphEdge['kind']): void => {
    if (source === target || !allNodeIds.has(source) || !allNodeIds.has(target)) return;
    const [first, second] = source < target ? [source, target] : [target, source];
    const id = `${first}\u0000${second}`;
    const existing = edgeMap.get(id);
    if (!existing || (kind === 'section' && existing.kind !== 'section') || (kind === 'parent' && existing.kind === 'link')) {
      edgeMap.set(id, { id, source, target, kind });
    }
  };

  for (const section of activeSections) {
    for (const memberId of section.memberIds) addEdge(section.nodeId, memberId, 'section');
  }
  for (const page of sorted) {
    if (page.parentId) addEdge(page.parentId, page.id, 'parent');
  }
  for (const [source, target] of links) addEdge(source, target, 'link');

  const edges = [...edgeMap.values()];
  const degrees = new Map<string, number>();
  for (const id of allNodeIds) degrees.set(id, 0);
  for (const edge of edges) {
    degrees.set(edge.source, (degrees.get(edge.source) ?? 0) + 1);
    degrees.set(edge.target, (degrees.get(edge.target) ?? 0) + 1);
  }

  const sectionNodes: GraphNode[] = activeSections.map((section, idx) => {
    const degree = degrees.get(section.nodeId) ?? section.memberIds.length;
    const angle = (idx / Math.max(1, activeSections.length)) * Math.PI * 2 + 0.35;
    const ring = activeSections.length > 1 ? Math.max(130, linkDistance * 1.45) : 0;
    return {
      id: section.nodeId,
      kind: 'section',
      title: section.group.name.trim() || 'Section',
      icon: 'layers',
      x: Math.cos(angle) * ring,
      y: Math.sin(angle) * ring,
      radius: 15 + Math.min(7, Math.sqrt(degree) * 2.2),
      degree,
      tone: 'section',
    };
  });

  const sectionPosById = new Map(sectionNodes.map((node) => [node.id, { x: node.x, y: node.y }]));
  const pageNodes: GraphNode[] = sorted.map((page, index) => {
    const degree = degrees.get(page.id) ?? 0;
    const ownerSectionId = pageSectionNode.get(page.id);
    const anchor = ownerSectionId ? sectionPosById.get(ownerSectionId) : null;
    const angle = index * GOLDEN_ANGLE + hash(page.id) * 0.75;
    const shell = anchor ? 46 + (index % 5) * 16 : 64 * Math.sqrt(index + 0.8);
    return {
      id: page.id,
      kind: 'page',
      pageId: page.id,
      title: page.title.trim() || 'Untitled',
      icon: page.icon,
      x: (anchor?.x ?? 0) + Math.cos(angle) * shell,
      y: (anchor?.y ?? 0) + Math.sin(angle) * shell,
      radius: 8 + Math.min(6, Math.sqrt(degree) * 2),
      degree,
      tone: TONES[Math.floor(hash(`${page.id}:tone`) * TONES.length)] ?? 'blue',
    };
  });

  const nodes = [...sectionNodes, ...pageNodes];
  return {
    nodes: nodes.length > NODE_RENDER_CAP ? nodes : layoutNodes(nodes, edges, linkDistance, repelStrength),
    edges,
  };
}

function layoutNodes(
  nodes: GraphNode[],
  edges: GraphEdge[],
  linkDistance: number,
  repelStrength: number,
): GraphNode[] {
  if (nodes.length <= 1) return nodes;
  const indexById = new Map(nodes.map((node, index) => [node.id, index]));
  const springs: Array<{ a: number; b: number; length: number; stiffness: number }> = [];
  for (const edge of edges) {
    const a = indexById.get(edge.source);
    const b = indexById.get(edge.target);
    if (a !== undefined && b !== undefined) {
      const length = edge.kind === 'section'
        ? linkDistance * 0.88
        : edge.kind === 'parent'
          ? linkDistance * 0.94
          : linkDistance * 1.12;
      const stiffness = edge.kind === 'section' ? 0.018 : 0.012;
      springs.push({ a, b, length, stiffness });
    }
  }
  const forceX = new Float64Array(nodes.length);
  const forceY = new Float64Array(nodes.length);
  const velocityX = new Float64Array(nodes.length);
  const velocityY = new Float64Array(nodes.length);
  const shells = nodes.map((node, index) => (node.kind === 'section' ? 88 : 54 * Math.sqrt(index + 0.5)));
  const phases = nodes.map((node) => hash(node.id) * Math.PI * 2);
  const iterations = Math.max(70, Math.min(220, Math.ceil(24000 / nodes.length)));
  const stride = nodes.length > 240 ? Math.ceil(nodes.length / 100) : 1;
  const repel = clamp(repelStrength, 0.3, 2.5);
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
        const sectionBonus = a.kind === 'section' && b.kind === 'section' ? 2.4 : 1;
        const crowded = distance < a.radius + b.radius + 26;
        const strength = ((crowded ? 5400 : 1900) * repel * sectionBonus) / (distance * distance);
        const fx = (dx / distance) * strength;
        const fy = (dy / distance) * strength;
        forceX[first]! -= fx;
        forceY[first]! -= fy;
        forceX[second]! += fx;
        forceY[second]! += fy;
      }
    }
    for (const spring of springs) {
      const a = nodes[spring.a]!;
      const b = nodes[spring.b]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const strength = (distance - spring.length) * spring.stiffness;
      const fx = (dx / distance) * strength;
      const fy = (dy / distance) * strength;
      forceX[spring.a]! += fx;
      forceY[spring.a]! += fy;
      forceX[spring.b]! -= fx;
      forceY[spring.b]! -= fy;
    }
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index]!;
      const distance = Math.max(1, Math.hypot(node.x, node.y));
      const radial = (shells[index]! - distance) * 0.0035;
      const swirl = Math.sin(phases[index]! + iteration * 0.025) * 0.014;
      forceX[index]! += -node.x * 0.0012 + (node.x / distance) * radial - swirl;
      forceY[index]! += -node.y * 0.0012 + (node.y / distance) * radial + swirl;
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

export function GraphView({
  pages,
  sections = [],
  graphSettings,
  onGraphSettingsChange,
  onOpenPage,
  onError,
}: {
  pages: PageRecord[];
  sections?: SidebarGroup[];
  graphSettings?: Partial<GraphSettings>;
  onGraphSettingsChange?: (patch: Partial<GraphSettings>) => void;
  onOpenPage: (id: string) => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const isMobile = useMobilePlatform();
  const [localPrefs, setLocalPrefs] = useState<GraphSettings>(() => ({
    ...DEFAULT_GRAPH_SETTINGS,
    ...graphSettings,
  }));

  useEffect(() => {
    if (!graphSettings) return;
    setLocalPrefs((current) => ({ ...current, ...graphSettings }));
  }, [graphSettings]);

  const prefs = localPrefs;

  const updatePref = useCallback((patch: Partial<GraphSettings>): void => {
    setLocalPrefs((current) => ({ ...current, ...patch }));
    onGraphSettingsChange?.(patch);
  }, [onGraphSettingsChange]);

  const [data, setData] = useState<GraphData>({ nodes: [], edges: [] });
  const [positions, setPositions] = useState<Map<string, { x: number; y: number }>>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [view, setView] = useState<ViewTransform>({ x: 0, y: 0, scale: 1 });
  const [isPanning, setIsPanning] = useState(false);
  const [layoutNonce, setLayoutNonce] = useState(0);

  const svgRef = useRef<SVGSVGElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const pagesRef = useRef(pages);
  const sectionsRef = useRef(sections);
  const onErrorRef = useRef(onError);
  const viewRef = useRef(view);
  const prefsRef = useRef(prefs);
  pagesRef.current = pages;
  sectionsRef.current = sections;
  onErrorRef.current = onError;
  viewRef.current = view;
  prefsRef.current = prefs;

  const panDragRef = useRef<{ pointerId: number; x: number; y: number; view: ViewTransform } | null>(null);
  const nodeDragRef = useRef<{
    pointerId: number;
    nodeId: string;
    startClientX: number;
    startClientY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickNodeRef = useRef<string | null>(null);

  // Lightweight interactive physics simulation state (auto-sleeps at 0% idle CPU).
  const simNodesRef = useRef<SimNode[]>([]);
  const simEdgesRef = useRef<Array<{ a: number; b: number; kind: GraphEdge['kind'] }>>([]);
  const simRafRef = useRef<number | null>(null);
  const simActiveRef = useRef(false);

  const visiblePages = useMemo(() => pages.filter((page) => page.trashedAt === null && !page.hiddenInTree), [pages]);
  const sectionSignature = useMemo(
    () => sections.map((g) => `${g.id}:${g.name}:${g.pageIds.length}`).join('|'),
    [sections],
  );
  const pageSignature = useMemo(
    () => `${visiblePages.length}:${visiblePages.reduce((sum, page) => sum + page.revision, 0)}`,
    [visiblePages],
  );

  const rawLinksRef = useRef<Array<[string, string]>>([]);
  const currentPagesRef = useRef<PageRecord[]>([]);

  const rebuildGraphLayout = useCallback((resetFit = true): void => {
    const built = buildGraph(
      currentPagesRef.current,
      rawLinksRef.current,
      sectionsRef.current,
      prefsRef.current.showSections,
      prefsRef.current.linkDistance,
      prefsRef.current.repelStrength,
    );
    setData(built);
    const nextPos = new Map<string, { x: number; y: number }>();
    const simNodes: SimNode[] = built.nodes.map((node) => {
      nextPos.set(node.id, { x: node.x, y: node.y });
      return { id: node.id, x: node.x, y: node.y, vx: 0, vy: 0, radius: node.radius, isSection: node.kind === 'section' };
    });
    const idxById = new Map(simNodes.map((n, idx) => [n.id, idx]));
    const simEdges: Array<{ a: number; b: number; kind: GraphEdge['kind'] }> = [];
    for (const edge of built.edges) {
      const a = idxById.get(edge.source);
      const b = idxById.get(edge.target);
      if (a !== undefined && b !== undefined) simEdges.push({ a, b, kind: edge.kind });
    }
    simNodesRef.current = simNodes;
    simEdgesRef.current = simEdges;
    setPositions(nextPos);
    if (resetFit) setLayoutNonce((n) => n + 1);
  }, []);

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
      currentPagesRef.current = current;
      rawLinksRef.current = links;
      rebuildGraphLayout(true);
      setLoading(false);
    }).catch((error) => {
      if (cancelled) return;
      setLoading(false);
      onErrorRef.current(error instanceof Error ? error.message : String(error));
    });
    return () => { cancelled = true; };
  }, [pageSignature, rebuildGraphLayout]);

  // Rebuild graph cleanly when section hubs toggle or sections change.
  useEffect(() => {
    if (loading || currentPagesRef.current.length === 0) return;
    rebuildGraphLayout(true);
  }, [loading, prefs.showSections, sectionSignature, rebuildGraphLayout]);

  const stopPhysicsLoop = useCallback((): void => {
    simActiveRef.current = false;
    if (simRafRef.current !== null) {
      window.cancelAnimationFrame(simRafRef.current);
      simRafRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPhysicsLoop(), [stopPhysicsLoop]);

  const wakePhysics = useCallback((): void => {
    if (!prefsRef.current.physicsEnabled) return;
    const nodes = simNodesRef.current;
    if (nodes.length <= 1 || nodes.length > NODE_RENDER_CAP) return;
    if (simActiveRef.current) return;
    simActiveRef.current = true;
    let frames = 0;

    const tick = (): void => {
      if (!simActiveRef.current) return;
      const list = simNodesRef.current;
      const edges = simEdgesRef.current;
      const pinnedId = nodeDragRef.current?.moved ? nodeDragRef.current.nodeId : null;
      const targetLen = clamp(prefsRef.current.linkDistance, 60, 220);
      const repel = clamp(prefsRef.current.repelStrength, 0.3, 2.5);
      const stride = list.length > 140 ? Math.ceil(list.length / 80) : 1;

      for (let i = 0; i < list.length; i += 1) {
        const a = list[i]!;
        for (let j = i + 1; j < list.length; j += stride) {
          const b = list[j]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.max(14, Math.hypot(dx, dy));
          if (dist > 340) continue;
          const sectionBonus = a.isSection && b.isSection ? 2.2 : 1;
          const f = (1200 * repel * sectionBonus) / (dist * dist);
          const fx = (dx / dist) * f;
          const fy = (dy / dist) * f;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }

      for (const edge of edges) {
        const a = list[edge.a]!;
        const b = list[edge.b]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const rest = edge.kind === 'section' ? targetLen * 0.88 : edge.kind === 'parent' ? targetLen * 0.94 : targetLen * 1.1;
        const k = edge.kind === 'section' ? 0.042 : 0.028;
        const f = (dist - rest) * k;
        const fx = (dx / dist) * f;
        const fy = (dy / dist) * f;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }

      let maxSpeed = 0;
      const nextMap = new Map<string, { x: number; y: number }>();
      for (const node of list) {
        if (node.id === pinnedId) {
          node.vx = 0;
          node.vy = 0;
          nextMap.set(node.id, { x: node.x, y: node.y });
          continue;
        }
        // Very gentle center gravity so detached nodes never drift off into infinity.
        node.vx = (node.vx - node.x * 0.0006) * 0.78;
        node.vy = (node.vy - node.y * 0.0006) * 0.78;
        const speed = Math.hypot(node.vx, node.vy);
        if (speed > 10) {
          node.vx = (node.vx / speed) * 10;
          node.vy = (node.vy / speed) * 10;
        }
        node.x += node.vx;
        node.y += node.vy;
        if (speed > maxSpeed) maxSpeed = speed;
        nextMap.set(node.id, { x: node.x, y: node.y });
      }
      setPositions(nextMap);
      frames += 1;

      if (!pinnedId && (maxSpeed < 0.08 || frames > 240)) {
        stopPhysicsLoop();
        return;
      }
      simRafRef.current = window.requestAnimationFrame(tick);
    };

    simRafRef.current = window.requestAnimationFrame(tick);
  }, [stopPhysicsLoop]);

  // Wake gentle physics re-settle when distance/repel sliders move while physics is enabled.
  useEffect(() => {
    if (loading || simNodesRef.current.length <= 1) return;
    if (prefs.physicsEnabled) {
      wakePhysics();
    } else {
      stopPhysicsLoop();
    }
  }, [loading, prefs.physicsEnabled, prefs.linkDistance, prefs.repelStrength, stopPhysicsLoop, wakePhysics]);

  const positionedNodes = useMemo(
    () => data.nodes.map((node) => {
      const pos = positions.get(node.id);
      return pos ? { ...node, x: pos.x, y: pos.y } : node;
    }),
    [data.nodes, positions],
  );

  const visibleNodes = useMemo(() => {
    const search = normalizeTitle(query);
    return positionedNodes.filter((node) => {
      if (prefs.orphansOnly && (node.kind === 'section' || node.degree > 0)) return false;
      if (search && !normalizeTitle(node.title).includes(search)) return false;
      return true;
    });
  }, [positionedNodes, prefs.orphansOnly, query]);

  const displayNodes = useMemo(() => {
    if (query.trim() || prefs.orphansOnly || visibleNodes.length <= NODE_RENDER_CAP) return visibleNodes;
    return [...visibleNodes]
      .sort((left, right) => (left.kind === 'section' ? -1 : 0) - (right.kind === 'section' ? -1 : 0)
        || right.degree - left.degree
        || left.title.localeCompare(right.title))
      .slice(0, NODE_RENDER_CAP);
  }, [prefs.orphansOnly, query, visibleNodes]);

  const nodeById = useMemo(() => new Map(positionedNodes.map((node) => [node.id, node])), [positionedNodes]);
  const visibleIds = useMemo(() => new Set(displayNodes.map((node) => node.id)), [displayNodes]);
  const visibleEdges = useMemo(
    () => data.edges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target)),
    [data.edges, visibleIds],
  );

  // Obsidian-style hover adjacency map for 1-hop highlight & dimming.
  const adjacency = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const edge of visibleEdges) {
      let a = map.get(edge.source);
      if (!a) { a = new Set(); map.set(edge.source, a); }
      a.add(edge.target);
      let b = map.get(edge.target);
      if (!b) { b = new Set(); map.set(edge.target, b); }
      b.add(edge.source);
    }
    return map;
  }, [visibleEdges]);

  const activeFocusId = draggingNodeId ?? hoveredNodeId;
  const focusedNeighbors = useMemo(
    () => (activeFocusId ? adjacency.get(activeFocusId) ?? new Set<string>() : null),
    [activeFocusId, adjacency],
  );

  const pageCount = useMemo(() => visibleNodes.filter((n) => n.kind === 'page').length, [visibleNodes]);
  const sectionCount = useMemo(() => visibleNodes.filter((n) => n.kind === 'section').length, [visibleNodes]);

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

  const displayNodesRef = useRef(displayNodes);
  displayNodesRef.current = displayNodes;

  const fitGraph = useCallback((): void => {
    const bounds = svgRef.current?.getBoundingClientRect();
    const list = displayNodesRef.current;
    if (!bounds || bounds.width < 10 || bounds.height < 10 || list.length === 0) return;
    let left = Infinity; let right = -Infinity; let top = Infinity; let bottom = -Infinity;
    for (const node of list) {
      const labelWidth = prefsRef.current.showLabels ? Math.min(130, Math.max(40, node.title.length * 3.8)) : 0;
      left = Math.min(left, node.x - node.radius - labelWidth);
      right = Math.max(right, node.x + node.radius + labelWidth);
      top = Math.min(top, node.y - node.radius - (prefsRef.current.showLabels ? 26 : 0));
      bottom = Math.max(bottom, node.y + node.radius + (prefsRef.current.showLabels ? 26 : 0));
    }
    const padding = bounds.width < 500 ? 32 : 64;
    const scale = clamp(Math.min(
      (bounds.width - padding * 2) / Math.max(1, right - left),
      (bounds.height - padding * 2) / Math.max(1, bottom - top),
    ), MIN_ZOOM, 1.3);
    setView({ scale, x: bounds.width / 2 - ((left + right) / 2) * scale, y: bounds.height / 2 - ((top + bottom) / 2) * scale });
  }, []);

  useEffect(() => {
    if (!loading) fitGraph();
  }, [loading, layoutNonce, prefs.orphansOnly, query, fitGraph]);

  // Re-fit smoothly whenever the graph canvas resizes (sidebar toggle, window resize, mobile orientation).
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || loading || typeof ResizeObserver === 'undefined') return;
    let lastW = svg.clientWidth;
    let lastH = svg.clientHeight;
    let raf: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      if (Math.abs(rect.width - lastW) < 4 && Math.abs(rect.height - lastH) < 4) return;
      lastW = rect.width;
      lastH = rect.height;
      if (raf !== null) window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => {
        raf = null;
        fitGraph();
      });
    });
    observer.observe(svg);
    return () => {
      observer.disconnect();
      if (raf !== null) window.cancelAnimationFrame(raf);
    };
  }, [loading, fitGraph]);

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
      panDragRef.current = null;
      nodeDragRef.current = null;
      setDraggingNodeId(null);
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

  const stopPointerInteractions = (event: React.PointerEvent<SVGSVGElement>): void => {
    if (nodeDragRef.current?.pointerId === event.pointerId) {
      const finished = nodeDragRef.current;
      nodeDragRef.current = null;
      setDraggingNodeId(null);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      if (finished.moved) {
        suppressClickNodeRef.current = finished.nodeId;
        window.setTimeout(() => {
          if (suppressClickNodeRef.current === finished.nodeId) suppressClickNodeRef.current = null;
        }, 120);
        wakePhysics();
      } else if (event.type === 'pointerup') {
        const clicked = displayNodesRef.current.find((item) => item.id === finished.nodeId);
        if (clicked) {
          suppressClickNodeRef.current = finished.nodeId;
          window.setTimeout(() => {
            if (suppressClickNodeRef.current === finished.nodeId) suppressClickNodeRef.current = null;
          }, 120);
          if (clicked.kind === 'section') {
            setHoveredNodeId((curr) => (curr === clicked.id ? null : clicked.id));
          } else if (clicked.pageId) {
            onOpenPage(clicked.pageId);
          }
        }
      }
      return;
    }
    if (panDragRef.current?.pointerId === event.pointerId) {
      panDragRef.current = null;
      setIsPanning(false);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }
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
    <div className={`graph-view${isPanning || draggingNodeId ? ' graph-is-panning' : ''}${activeFocusId ? ' has-focus-node' : ''}`}>
      <svg
        ref={svgRef}
        className="graph-canvas"
        width="100%"
        height="100%"
        role="group"
        tabIndex={0}
        aria-label="Workspace graph. Drag empty space to pan, drag a node to move it, or scroll to zoom."
        style={{ touchAction: 'none' }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          const nodeEl = (event.target as Element).closest<SVGGElement>('.graph-node[data-node-id]');
          if (nodeEl) {
            const nodeId = nodeEl.getAttribute('data-node-id');
            if (!nodeId) return;
            // Defer setPointerCapture until actual drag movement (>= 5px) so
            // plain clicks keep their natural target on the <g class="graph-node">.
            nodeDragRef.current = {
              pointerId: event.pointerId,
              nodeId,
              startClientX: event.clientX,
              startClientY: event.clientY,
              moved: false,
            };
            return;
          }
          event.preventDefault();
          setHoveredNodeId(null);
          panDragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, view };
          event.currentTarget.setPointerCapture(event.pointerId);
          setIsPanning(true);
        }}
        onPointerMove={(event) => {
          const nDrag = nodeDragRef.current;
          if (nDrag && nDrag.pointerId === event.pointerId) {
            const dist = Math.hypot(event.clientX - nDrag.startClientX, event.clientY - nDrag.startClientY);
            if (!nDrag.moved && dist < 5) return;
            if (!nDrag.moved) {
              nDrag.moved = true;
              setDraggingNodeId(nDrag.nodeId);
              try {
                event.currentTarget.setPointerCapture(event.pointerId);
              } catch {
                // Synthetic pointer events may not have an active pointer to capture.
              }
            }
            const bounds = svgRef.current?.getBoundingClientRect();
            if (!bounds) return;
            const currentView = viewRef.current;
            const worldX = (event.clientX - bounds.left - currentView.x) / currentView.scale;
            const worldY = (event.clientY - bounds.top - currentView.y) / currentView.scale;
            const simNode = simNodesRef.current.find((n) => n.id === nDrag.nodeId);
            if (simNode) {
              simNode.x = worldX;
              simNode.y = worldY;
              simNode.vx = 0;
              simNode.vy = 0;
            }
            setPositions((prev) => {
              const next = new Map(prev);
              next.set(nDrag.nodeId, { x: worldX, y: worldY });
              return next;
            });
            wakePhysics();
            return;
          }
          const drag = panDragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          setView({ ...drag.view, x: drag.view.x + event.clientX - drag.x, y: drag.view.y + event.clientY - drag.y });
        }}
        onPointerUp={stopPointerInteractions}
        onPointerCancel={stopPointerInteractions}
        onLostPointerCapture={stopPointerInteractions}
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
          {prefs.showLinks && visibleEdges.map((edge) => {
            const source = nodeById.get(edge.source);
            const target = nodeById.get(edge.target);
            if (!source || !target) return null;
            const isHighlighted = activeFocusId !== null && (edge.source === activeFocusId || edge.target === activeFocusId);
            const isDimmed = activeFocusId !== null && !isHighlighted;
            return (
              <line
                key={edge.id}
                className={[
                  'graph-edge',
                  edge.kind === 'parent' ? 'graph-edge-parent' : '',
                  edge.kind === 'section' ? 'graph-edge-section' : '',
                  isHighlighted ? 'is-highlighted' : '',
                  isDimmed ? 'is-dimmed' : '',
                ].filter(Boolean).join(' ')}
                x1={source.x}
                y1={source.y}
                x2={target.x}
                y2={target.y}
                stroke={isHighlighted ? 'var(--blue, #2383e2)' : 'var(--line-strong, #3a3a3a)'}
                strokeWidth={isHighlighted ? 2 : edge.kind === 'section' ? 1.6 : edge.kind === 'parent' ? 1.3 : 1}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
          {displayNodes.map((node) => {
            const label = node.title.length > 34 ? `${node.title.slice(0, 33)}…` : node.title;
            const isHovered = activeFocusId === node.id;
            const isNeighbor = Boolean(focusedNeighbors?.has(node.id));
            const isDimmed = activeFocusId !== null && !isHovered && !isNeighbor;
            const isSection = node.kind === 'section';
            const monogram = isSection ? sectionMonogram(node.title) : '';
            const monogramLetters = monogram.replace(/\u2009/g, '').length;
            return (
              <g
                key={node.id}
                data-node-id={node.id}
                data-node-kind={node.kind}
                className={[
                  'graph-node',
                  `graph-node-${node.tone}`,
                  isSection ? 'graph-node-section' : '',
                  isHovered ? 'is-hovered' : '',
                  isNeighbor ? 'is-neighbor' : '',
                  isDimmed ? 'is-dimmed' : '',
                ].filter(Boolean).join(' ')}
                transform={`translate(${node.x} ${node.y})`}
                role="button"
                aria-label={isSection ? `Section ${node.title}` : `Open page ${node.title}`}
                tabIndex={0}
                onMouseEnter={() => { if (!draggingNodeId) setHoveredNodeId(node.id); }}
                onMouseLeave={() => { if (!draggingNodeId) setHoveredNodeId((curr) => (curr === node.id ? null : curr)); }}
                onFocus={() => setHoveredNodeId(node.id)}
                onBlur={() => setHoveredNodeId((curr) => (curr === node.id ? null : curr))}
                onClick={(event) => {
                  event.stopPropagation();
                  if (suppressClickNodeRef.current === node.id) {
                    suppressClickNodeRef.current = null;
                    return;
                  }
                  if (isSection) {
                    setHoveredNodeId((curr) => (curr === node.id ? null : node.id));
                    return;
                  }
                  if (node.pageId) onOpenPage(node.pageId);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    event.stopPropagation();
                    if (isSection) setHoveredNodeId((curr) => (curr === node.id ? null : node.id));
                    else if (node.pageId) onOpenPage(node.pageId);
                  }
                }}
              >
                <circle className="graph-node-halo" r={node.radius + (isSection ? 10 : 8)} fill="transparent" />
                <circle
                  className="graph-node-circle"
                  r={node.radius}
                  fill={isSection ? 'color-mix(in srgb, var(--blue) 18%, var(--panel-raised))' : 'var(--panel-raised, #252525)'}
                  stroke={isSection ? 'var(--blue, #2383e2)' : 'var(--muted, #9b9b9b)'}
                  strokeWidth={isSection ? 2.2 : 1.4}
                  vectorEffect="non-scaling-stroke"
                />
                {isSection ? (
                  <text
                    className="graph-section-monogram"
                    x={0}
                    y={0.5}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="var(--text-strong, #ffffff)"
                    fontSize={monogramLetters === 1 ? 13 : monogramLetters === 2 ? 10.5 : 8.5}
                    fontWeight={700}
                    pointerEvents="none"
                  >
                    {monogram}
                  </text>
                ) : (
                  <foreignObject
                    x={-node.radius}
                    y={-node.radius}
                    width={node.radius * 2}
                    height={node.radius * 2}
                    className="graph-node-icon"
                    aria-hidden="true"
                    pointerEvents="none"
                  >
                    <div style={{ display: 'grid', placeItems: 'center', width: '100%', height: '100%' }}>
                      <PageIcon name={node.icon} size={Math.round(node.radius)} />
                    </div>
                  </foreignObject>
                )}
                {(prefs.showLabels || isHovered || isNeighbor || isSection) && (
                  <text
                    className={`graph-label${isSection ? ' graph-label-section' : ''}`}
                    x={0}
                    y={node.radius + 18}
                    textAnchor="middle"
                    fill={isSection ? 'var(--text-strong, #fff)' : 'var(--text, #e6e6e6)'}
                    stroke="var(--bg, #191919)"
                    strokeWidth={3}
                    paintOrder="stroke"
                    fontSize={isSection ? 13 : 12}
                    pointerEvents="none"
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="graph-summary" role="status" aria-live="polite">
        <span dir="ltr" style={{ unicodeBidi: 'isolate' }}>
          {sectionCount > 0 ? `${plural(sectionCount, 'section')} · ` : ''}
          {displayNodes.length < visibleNodes.length
            ? `${displayNodes.length} of ${plural(pageCount, 'page')}`
            : plural(pageCount, 'page')}
          {' · '}
          {plural(visibleEdges.length, 'link')}
        </span>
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
            <input ref={searchRef} className="graph-search-input" type="search" dir="auto" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a page…" aria-label="Search graph pages" />
            {query && <button type="button" className="graph-button graph-search-clear" aria-label="Clear graph search" onClick={() => { setQuery(''); searchRef.current?.focus(); }}><X size={14} aria-hidden="true" /></button>}
          </div>
          <label className="graph-setting"><span className="graph-setting-label">Show sections</span><input className="graph-toggle" type="checkbox" checked={prefs.showSections} onChange={(event) => updatePref({ showSections: event.target.checked })} /></label>
          <label className="graph-setting"><span className="graph-setting-label">Show links</span><input className="graph-toggle" type="checkbox" checked={prefs.showLinks} onChange={(event) => updatePref({ showLinks: event.target.checked })} /></label>
          <label className="graph-setting"><span className="graph-setting-label">Show labels</span><input className="graph-toggle" type="checkbox" checked={prefs.showLabels} onChange={(event) => updatePref({ showLabels: event.target.checked })} /></label>
          <label className="graph-setting"><span className="graph-setting-label">Orphans only</span><input className="graph-toggle" type="checkbox" checked={prefs.orphansOnly} onChange={(event) => updatePref({ orphansOnly: event.target.checked })} /></label>
          <label className="graph-setting"><span className="graph-setting-label">Interactive physics</span><input className="graph-toggle" type="checkbox" checked={prefs.physicsEnabled} onChange={(event) => updatePref({ physicsEnabled: event.target.checked })} /></label>
          <div className="graph-slider-row">
            <div className="graph-slider-head"><span>Link distance</span><span>{Math.round(prefs.linkDistance)}</span></div>
            <input
              type="range"
              aria-label="Link distance"
              min={70}
              max={190}
              step={4}
              value={prefs.linkDistance}
              onChange={(event) => updatePref({ linkDistance: Number(event.target.value) })}
            />
          </div>
          <div className="graph-slider-row">
            <div className="graph-slider-head"><span>Repel force</span><span>{prefs.repelStrength.toFixed(1)}×</span></div>
            <input
              type="range"
              aria-label="Repel force"
              min={0.4}
              max={2.2}
              step={0.1}
              value={prefs.repelStrength}
              onChange={(event) => updatePref({ repelStrength: Number(event.target.value) })}
            />
          </div>
          <button
            type="button"
            className="graph-reset-layout"
            onClick={() => {
              stopPhysicsLoop();
              rebuildGraphLayout(true);
            }}
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Reset layout</span>
          </button>
          <p className="graph-settings-note" dir="auto">Trashed, hidden, and locked-section pages are excluded.</p>
        </WorkspacePopover>
      </div>
      <div className="graph-hint">{isMobile ? 'Tap a page to open · Drag nodes · Pinch to zoom' : 'Click a page to open · Drag nodes · Scroll to zoom'}</div>
      {visibleNodes.length === 0 && (
        <div className="graph-state graph-no-results" role="status">
          <Search size={24} aria-hidden="true" /><strong>No matching pages</strong><span>Try another search or show all pages.</span>
          <button type="button" className="graph-button graph-empty-action" onClick={() => { setQuery(''); updatePref({ orphansOnly: false }); searchRef.current?.focus(); }}>Clear filters</button>
        </div>
      )}
    </div>
  );
}
