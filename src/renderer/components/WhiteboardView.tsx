import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { WhiteboardData } from '../../shared/types.js';

type BoardElement = WhiteboardData['elements'][number];
type Tool = 'select' | 'pan' | 'eraser' | BoardElement['type'];
type Point = { x: number; y: number };
type Frame = { width: number; height: number };
type Box = { x: number; y: number; width: number; height: number };
type View = { x: number; y: number; scale: number };
type Gesture =
  | { kind: 'draw'; pointerId: number; base: WhiteboardData; element: BoardElement }
  | { kind: 'move'; pointerId: number; start: Point; original: BoardElement; moved: boolean }
  | { kind: 'pan'; pointerId: number; start: Point; view: View };
type Editing = { id: string; draft: BoardElement; original: BoardElement | null };
type History = { past: WhiteboardData[]; future: WhiteboardData[] };

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 4;
const MIN_SIZE = 6;
const MAX_SIZE = 12_000;
const WORLD_LIMIT = 100_000;
const HISTORY_LIMIT = 60;
const DEFAULT_COLOR = '#2563eb';
const DEFAULT_FRAME: Frame = { width: 0, height: 0 };
const MIN_FRAME = { width: 320, height: 240 };
const MAX_FRAME = { width: 4800, height: 3200 };
/** Notion's page-icon / annotation palette, used by the floating board toolbar. */
const NOTION_COLORS = [
  { label: 'Default', value: '#37352f' }, { label: 'Gray', value: '#787774' },
  { label: 'Brown', value: '#9f6b53' }, { label: 'Orange', value: '#d9730d' },
  { label: 'Yellow', value: '#cb912f' }, { label: 'Green', value: '#448361' },
  { label: 'Blue', value: '#2563eb' }, { label: 'Purple', value: '#9065b0' },
  { label: 'Pink', value: '#c14c8a' }, { label: 'Red', value: '#d44c47' },
];
const TOOLS: Array<{ id: Tool; label: string; shortcut: string }> = [
  { id: 'select', label: 'Select', shortcut: 'V' }, { id: 'pan', label: 'Pan', shortcut: 'H' },
  { id: 'pen', label: 'Pen', shortcut: 'P' }, { id: 'rect', label: 'Rectangle', shortcut: 'R' },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O' }, { id: 'arrow', label: 'Arrow', shortcut: 'A' },
  { id: 'text', label: 'Text', shortcut: 'T' }, { id: 'sticky', label: 'Sticky', shortcut: 'S' },
  { id: 'eraser', label: 'Eraser', shortcut: 'E' },
];
let fallbackId = 0;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}
function createId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  fallbackId += 1;
  return `whiteboard-${Date.now().toString(36)}-${fallbackId.toString(36)}`;
}
function copyData(data: WhiteboardData): WhiteboardData {
  return {
    elements: data.elements.map((element) => ({ ...element, points: element.points?.map((point) => ({ ...point })) })),
    width: data.width, height: data.height,
  };
}
function sameData(left: WhiteboardData, right: WhiteboardData): boolean {
  if (left === right) return true;
  if (left.width !== right.width || left.height !== right.height) return false;
  return left.elements.length === right.elements.length && left.elements.every((element, index) => {
    const other = right.elements[index];
    return other && element.id === other.id && element.type === other.type && element.x === other.x && element.y === other.y
      && element.width === other.width && element.height === other.height && element.text === other.text && element.color === other.color
      && (element.points?.length ?? 0) === (other.points?.length ?? 0)
      && (element.points ?? []).every((point, pointIndex) => point.x === other.points?.[pointIndex]?.x && point.y === other.points?.[pointIndex]?.y);
  });
}
function boxOf(element: BoardElement): Box {
  const x = finite(element.x), y = finite(element.y);
  return { x, y, width: clamp(Math.abs(finite(element.width)), 0, MAX_SIZE), height: clamp(Math.abs(finite(element.height)), 0, MAX_SIZE) };
}
function normalizeBox(start: Point, end: Point, minimum = MIN_SIZE): Box {
  return {
    x: clamp(Math.min(start.x, end.x), -WORLD_LIMIT, WORLD_LIMIT),
    y: clamp(Math.min(start.y, end.y), -WORLD_LIMIT, WORLD_LIMIT),
    width: clamp(Math.abs(end.x - start.x), minimum, MAX_SIZE),
    height: clamp(Math.abs(end.y - start.y), minimum, MAX_SIZE),
  };
}
function makeElement(tool: BoardElement['type'], point: Point, color: string): BoardElement {
  const base = { id: createId(), x: point.x, y: point.y, width: 0, height: 0, color };
  if (tool === 'text') return { ...base, type: 'text', width: 260, height: 112, text: '' };
  if (tool === 'sticky') return { ...base, type: 'sticky', width: 190, height: 150, text: '' };
  if (tool === 'pen') return { ...base, type: 'pen', points: [{ ...point }, { ...point }] };
  return { ...base, type: tool, points: tool === 'arrow' ? [{ ...point }, { ...point }] : undefined };
}
function updateDrawn(element: BoardElement, rawPoint: Point, shift: boolean): BoardElement {
  if (element.type === 'pen') {
    const origin = element.points?.[0] ?? { x: element.x, y: element.y };
    const point = { x: clamp(rawPoint.x, origin.x - MAX_SIZE, origin.x + MAX_SIZE), y: clamp(rawPoint.y, origin.y - MAX_SIZE, origin.y + MAX_SIZE) };
    const previous = element.points?.at(-1) ?? origin;
    if (Math.hypot(point.x - previous.x, point.y - previous.y) < 1 / MAX_ZOOM) return element;
    const points = [...(element.points ?? []), point];
    const xs = points.map((item) => finite(item.x)), ys = points.map((item) => finite(item.y));
    const x = Math.min(...xs), y = Math.min(...ys);
    return { ...element, points, x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }
  const start = element.points?.[0] ?? { x: element.x, y: element.y };
  let end = {
    x: start.x + clamp(rawPoint.x - start.x, -MAX_SIZE, MAX_SIZE),
    y: start.y + clamp(rawPoint.y - start.y, -MAX_SIZE, MAX_SIZE),
  };
  if (shift && (element.type === 'rect' || element.type === 'ellipse')) {
    const size = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y));
    end = { x: start.x + Math.sign(end.x - start.x || 1) * size, y: start.y + Math.sign(end.y - start.y || 1) * size };
  }
  return { ...element, ...normalizeBox(start, end, element.type === 'arrow' ? 12 : MIN_SIZE), points: element.type === 'arrow' ? [{ ...start }, { ...end }] : element.points };
}
function contentBounds(elements: BoardElement[], fallback: Box): Box {
  if (!elements.length) return fallback;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const element of elements) {
    const box = boxOf(element);
    left = Math.min(left, box.x); top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width); bottom = Math.max(bottom, box.y + box.height);
  }
  return { x: left - 32, y: top - 32, width: right - left + 64, height: bottom - top + 64 };
}
function wrapText(text: string, width: number, fontSize: number): string[] {
  const limit = Math.max(8, Math.floor((width - 24) / (fontSize * 0.58)));
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (!paragraph) { lines.push(''); continue; }
    let current = '';
    for (const word of paragraph.split(/\s+/)) {
      if (current && `${current} ${word}`.length > limit) { lines.push(current); current = word; }
      else current = current ? `${current} ${word}` : word;
      while (current.length > limit) { lines.push(current.slice(0, limit)); current = current.slice(limit); }
    }
    lines.push(current);
  }
  return lines.length ? lines : [''];
}
function readableTextColor(color: string): string {
  const match = /^#([\da-f]{6})$/i.exec(color);
  if (!match) return '#1f2937';
  const value = Number.parseInt(match[1]!, 16);
  const luminance = (0.2126 * ((value >> 16) & 255) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255)) / 255;
  return luminance < 0.48 ? '#ffffff' : '#1f2937';
}
function arrowPath(element: BoardElement): string {
  const start = element.points?.[0] ?? { x: element.x, y: element.y };
  const end = element.points?.at(-1) ?? { x: element.x + element.width, y: element.y + element.height };
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const length = clamp(Math.hypot(end.x - start.x, end.y - start.y) * 0.18, 9, 18);
  const left = { x: end.x - Math.cos(angle - Math.PI / 6) * length, y: end.y - Math.sin(angle - Math.PI / 6) * length };
  const right = { x: end.x - Math.cos(angle + Math.PI / 6) * length, y: end.y - Math.sin(angle + Math.PI / 6) * length };
  return `M ${start.x} ${start.y} L ${end.x} ${end.y} M ${end.x} ${end.y} L ${left.x} ${left.y} M ${end.x} ${end.y} L ${right.x} ${right.y}`;
}
function ElementShape({ element }: { element: BoardElement }): React.ReactElement {
  const box = boxOf(element), color = element.color ?? DEFAULT_COLOR;
  const stroke = { fill: 'none', stroke: color, strokeWidth: element.type === 'pen' ? 2.5 : 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, vectorEffect: 'non-scaling-stroke' as const };
  if (element.type === 'pen') {
    const path = (element.points ?? []).map((point, index) => `${index ? 'L' : 'M'} ${finite(point.x)} ${finite(point.y)}`).join(' ');
    return <><path d={path} fill="none" stroke="transparent" strokeWidth={14} pointerEvents="stroke" data-whiteboard-ui="true" /><path d={path} {...stroke} pointerEvents="none" /></>;
  }
  const inset = element.type === 'sticky' ? 12 : 0;
  return <>
    <rect {...box} fill="transparent" pointerEvents="all" data-whiteboard-ui="true" />
    {element.type === 'rect' && <rect {...box} rx={8} {...stroke} pointerEvents="none" />}
    {element.type === 'ellipse' && <ellipse cx={box.x + box.width / 2} cy={box.y + box.height / 2} rx={box.width / 2} ry={box.height / 2} {...stroke} pointerEvents="none" />}
    {element.type === 'arrow' && <path d={arrowPath(element)} {...stroke} pointerEvents="none" />}
    {element.type === 'sticky' && <>
      <rect {...box} rx={4} fill={color} pointerEvents="none" />
      <path d={`M ${box.x + box.width - 18} ${box.y} H ${box.x + box.width} V ${box.y + 18} Z`} fill="#ffffff" fillOpacity={0.32} pointerEvents="none" />
    </>}
    {(element.type === 'text' || element.type === 'sticky') && <text
      x={box.x + inset} y={box.y + (element.type === 'sticky' ? 14 : 2)}
      fontSize={element.type === 'sticky' ? 15 : 18} fontWeight={element.type === 'sticky' ? 500 : 400}
      fontFamily="system-ui, sans-serif" fill={element.type === 'sticky' ? readableTextColor(color) : color}
      dominantBaseline="text-before-edge" pointerEvents="none"
    >
      {wrapText(element.text ?? '', box.width, element.type === 'sticky' ? 15 : 18).map((line, index) => (
        <tspan key={index} x={box.x + inset} dy={index === 0 ? 0 : (element.type === 'sticky' ? 20 : 24)}>{line || ' '}</tspan>
      ))}
    </text>}
  </>;
}

export function WhiteboardView({ data, revision, onChange }: { data: WhiteboardData; revision: number; onChange: (data: WhiteboardData) => void }): React.ReactElement {
  const [board, setBoard] = useState(data), [tool, setTool] = useState<Tool>('select'), [color, setColor] = useState(DEFAULT_COLOR);
  const [selectedId, setSelectedId] = useState<string | null>(null), [preview, setPreview] = useState<WhiteboardData | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null), [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [keyboardPoint, setKeyboardPoint] = useState<Point | null>(null), [canvasFocused, setCanvasFocused] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 }), [spaceHeld, setSpaceHeld] = useState(false);
  const [frame, setFrame] = useState<Frame>(() => ({ width: finite(data.width ?? 0), height: finite(data.height ?? 0) }));
  const [exporting, setExporting] = useState(false), [exportMessage, setExportMessage] = useState('');
  const [history, setHistory] = useState<History>({ past: [], future: [] });
  const containerRef = useRef<HTMLDivElement>(null), svgRef = useRef<SVGSVGElement>(null), worldRef = useRef<SVGGElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null), boardRef = useRef(board), previewRef = useRef<WhiteboardData | null>(null);
  const editingRef = useRef<Editing | null>(null), gestureRef = useRef<Gesture | null>(null), viewRef = useRef(view);
  const historyRef = useRef(history), spaceRef = useRef(false), onChangeRef = useRef(onChange);
  const emittedRef = useRef<WhiteboardData | null>(null), previousPropRef = useRef(data), fittedRef = useRef(false);
  const revisionRef = useRef(revision), expectedRevisionRef = useRef(revision), pendingChangesRef = useRef(0);
  const frameRef = useRef(frame), resizeRef = useRef<{ pointerId: number; axis: 'right' | 'bottom' | 'corner'; x: number; y: number; width: number; height: number } | null>(null);
  frameRef.current = frame;
  const helpId = useId();
  revisionRef.current = revision;
  onChangeRef.current = onChange;
  const updateHistory = useCallback((next: History): void => { historyRef.current = next; setHistory(next); }, []);
  const applyBoard = useCallback((next: WhiteboardData): void => {
    emittedRef.current = next;
    pendingChangesRef.current += 1;
    expectedRevisionRef.current = Math.max(expectedRevisionRef.current, revisionRef.current + 1);
    boardRef.current = next; setBoard(next); onChangeRef.current(next);
  }, []);
  const commit = useCallback((next: WhiteboardData): void => {
    if (next === boardRef.current) return;
    updateHistory({ past: [...historyRef.current.past.slice(-(HISTORY_LIMIT - 1)), copyData(boardRef.current)], future: [] });
    applyBoard(next);
  }, [applyBoard, updateHistory]);
  const showPreview = useCallback((next: WhiteboardData): void => { previewRef.current = next; setPreview(next); }, []);
  const clearPreview = useCallback((): void => { previewRef.current = null; setPreview(null); }, []);
  const updateView = useCallback((next: View): void => { viewRef.current = next; setView(next); }, []);

  useEffect(() => {
    if (data === previousPropRef.current) return;
    previousPropRef.current = data;
    if (emittedRef.current && sameData(data, emittedRef.current)) {
      pendingChangesRef.current = 0;
      expectedRevisionRef.current = Math.max(expectedRevisionRef.current, revision);
      boardRef.current = data; setBoard(data);
      setFrame({ width: finite(data.width ?? 0), height: finite(data.height ?? 0) });
      return;
    }
    if (pendingChangesRef.current > 0 || revision < expectedRevisionRef.current) return;
    expectedRevisionRef.current = revision;
    emittedRef.current = data;
    boardRef.current = data; setBoard(data);
    setFrame({ width: finite(data.width ?? 0), height: finite(data.height ?? 0) });
    updateHistory({ past: [], future: [] }); setSelectedId(null);
    editingRef.current = null; setEditing(null); clearPreview();
  }, [data, revision, updateHistory, clearPreview]);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = (): void => {
      const bounds = container.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0) setSize({ width: bounds.width, height: bounds.height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  const toWorld = useCallback((clientX: number, clientY: number): Point => {
    const svg = svgRef.current, matrix = worldRef.current?.getScreenCTM();
    if (svg && matrix) {
      const point = svg.createSVGPoint(); point.x = clientX; point.y = clientY;
      const transformed = point.matrixTransform(matrix.inverse());
      return { x: transformed.x, y: transformed.y };
    }
    const bounds = svg?.getBoundingClientRect(), current = viewRef.current;
    return { x: ((clientX - (bounds?.left ?? 0)) - current.x) / current.scale, y: ((clientY - (bounds?.top ?? 0)) - current.y) / current.scale };
  }, []);
  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number): void => {
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const current = viewRef.current;
    const localX = clientX === undefined ? bounds.width / 2 : clientX - bounds.left;
    const localY = clientY === undefined ? bounds.height / 2 : clientY - bounds.top;
    const worldX = (localX - current.x) / current.scale, worldY = (localY - current.y) / current.scale;
    const scale = clamp(current.scale * factor, MIN_ZOOM, MAX_ZOOM);
    updateView({ scale, x: localX - worldX * scale, y: localY - worldY * scale });
  }, [updateView]);
  const fitBoard = useCallback((): void => {
    if (!boardRef.current.elements.length) { updateView({ x: 0, y: 0, scale: 1 }); return; }
    const bounds = contentBounds(boardRef.current.elements, { x: 0, y: 0, width: size.width, height: size.height });
    const scale = clamp(Math.min((size.width - 64) / bounds.width, (size.height - 64) / bounds.height), MIN_ZOOM, MAX_ZOOM);
    updateView({ scale, x: size.width / 2 - (bounds.x + bounds.width / 2) * scale, y: size.height / 2 - (bounds.y + bounds.height / 2) * scale });
  }, [size, updateView]);
  useEffect(() => {
    if (!fittedRef.current && size.width > 0 && size.height > 0) { fittedRef.current = true; fitBoard(); }
  }, [fitBoard, size.height, size.width]);

  const finishEditing = useCallback((cancel = false): void => {
    const current = editingRef.current;
    if (!current) return;
    editingRef.current = null; setEditing(null); clearPreview();
    if (cancel) { if (!current.original) setSelectedId(null); return; }
    const text = current.draft.text ?? '';
    if (!text.trim()) {
      if (current.original) commit({ elements: boardRef.current.elements.filter((element) => element.id !== current.id) });
      setSelectedId(null);
      return;
    }
    if (!current.original) commit({ elements: [...boardRef.current.elements, current.draft] });
    else if (text !== (current.original.text ?? '')) commit({ elements: boardRef.current.elements.map((element) => element.id === current.id ? { ...current.draft, text } : element) });
  }, [clearPreview, commit]);
  const startEditing = useCallback((element: BoardElement): void => {
    const original = boardRef.current.elements.find((item) => item.id === element.id) ?? null;
    const next = { id: element.id, draft: { ...element, text: element.text ?? '' }, original };
    editingRef.current = next; setEditing(next); setSelectedId(element.id);
    if (original) showPreview({ elements: boardRef.current.elements.map((item) => item.id === element.id ? next.draft : item) });
  }, [showPreview]);
  useEffect(() => {
    if (!editing) return;
    const frame = requestAnimationFrame(() => { editorRef.current?.focus(); editorRef.current?.select(); });
    return () => cancelAnimationFrame(frame);
  }, [editing?.id]);
  const undo = useCallback((): void => {
    finishEditing();
    const previous = historyRef.current.past.at(-1);
    if (!previous) return;
    updateHistory({ past: historyRef.current.past.slice(0, -1), future: [copyData(boardRef.current), ...historyRef.current.future] });
    setSelectedId(null); applyBoard(previous);
  }, [applyBoard, finishEditing, updateHistory]);
  const redo = useCallback((): void => {
    finishEditing();
    const next = historyRef.current.future[0];
    if (!next) return;
    updateHistory({ past: [...historyRef.current.past, copyData(boardRef.current)], future: historyRef.current.future.slice(1) });
    setSelectedId(null); applyBoard(next);
  }, [applyBoard, finishEditing, updateHistory]);
  const deleteSelected = useCallback((): void => {
    if (!selectedId) return;
    commit({ elements: boardRef.current.elements.filter((element) => element.id !== selectedId) }); setSelectedId(null);
  }, [commit, selectedId]);
  const changeColor = (next: string): void => {
    setColor(next);
    if (selectedId) commit({ elements: boardRef.current.elements.map((element) => element.id === selectedId ? { ...element, color: next } : element) });
  };
  const handleElementPointerDown = (event: React.PointerEvent<SVGGElement>, element: BoardElement): void => {
    if (tool !== 'select' && tool !== 'eraser' && tool !== 'pan') return;
    if (event.button !== 0) return;
    if (tool === 'eraser') {
      event.stopPropagation(); event.preventDefault();
      commit({ ...boardRef.current, elements: boardRef.current.elements.filter((item) => item.id !== element.id) });
      setSelectedId(null);
      return;
    }
    if (tool === 'pan' || spaceRef.current) return;
    event.stopPropagation(); event.preventDefault();
    if (editingRef.current) { finishEditing(); return; }
    svgRef.current?.setPointerCapture(event.pointerId);
    gestureRef.current = { kind: 'move', pointerId: event.pointerId, start: toWorld(event.clientX, event.clientY), original: element, moved: false };
    setSelectedId(element.id);
  };
  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>): void => {
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault(); event.currentTarget.focus({ preventScroll: true });
    if (editingRef.current) { finishEditing(); return; }
    const point = toWorld(event.clientX, event.clientY);
    if (tool === 'select' || tool === 'pan' || spaceRef.current || event.button === 1) {
      gestureRef.current = { kind: 'pan', pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, view: viewRef.current };
      setSelectedId(null);
    } else if (tool === 'eraser') {
      setSelectedId(null);
    } else {
      const element = makeElement(tool, point, color);
      setSelectedId(element.id); showPreview({ elements: [...boardRef.current.elements, element] });
      if (tool === 'text' || tool === 'sticky') { startEditing(element); return; }
      gestureRef.current = { kind: 'draw', pointerId: event.pointerId, base: boardRef.current, element };
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>): void => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.kind === 'pan') {
      updateView({ ...gesture.view, x: gesture.view.x + event.clientX - gesture.start.x, y: gesture.view.y + event.clientY - gesture.start.y }); return;
    }
    const point = toWorld(event.clientX, event.clientY);
    if (gesture.kind === 'move') {
      if (!gesture.moved && Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) < 1 / viewRef.current.scale) return;
      gesture.moved = true;
      const dx = point.x - gesture.start.x, dy = point.y - gesture.start.y;
      const moved = {
        ...gesture.original,
        x: clamp(gesture.original.x + dx, -WORLD_LIMIT, WORLD_LIMIT),
        y: clamp(gesture.original.y + dy, -WORLD_LIMIT, WORLD_LIMIT),
        width: clamp(gesture.original.width, gesture.original.type === 'text' || gesture.original.type === 'sticky' ? 80 : MIN_SIZE, MAX_SIZE),
        height: clamp(gesture.original.height, gesture.original.type === 'text' || gesture.original.type === 'sticky' ? 60 : MIN_SIZE, MAX_SIZE),
        points: gesture.original.points?.map((item) => ({ x: item.x + dx, y: item.y + dy })),
      };
      showPreview({ elements: boardRef.current.elements.map((element) => element.id === moved.id ? moved : element) }); return;
    }
    gesture.element = updateDrawn(gesture.element, point, event.shiftKey);
    showPreview({ elements: [...gesture.base.elements, gesture.element] });
  };
  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>): void => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    const final = previewRef.current;
    clearPreview();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (final && (gesture.kind === 'draw' || (gesture.kind === 'move' && gesture.moved))) commit(final);
  };
  const cancelGesture = (): void => { gestureRef.current = null; clearPreview(); };

  const createAtKeyboardPoint = (): void => {
    if (tool === 'select' || tool === 'pan' || tool === 'eraser') return;
    const point = keyboardPoint ?? { x: size.width / 2, y: size.height / 2 };
    let element = makeElement(tool, point, color);
    setSelectedId(element.id);
    if (tool === 'text' || tool === 'sticky') { startEditing(element); return; }
    const end = tool === 'pen' ? { x: point.x + 80, y: point.y + 40 } : { x: point.x + 120, y: point.y + 80 };
    element = updateDrawn(element, end, false);
    setKeyboardPoint(end);
    commit({ elements: [...boardRef.current.elements, element] });
  };

  const beginResize = (axis: 'right' | 'bottom' | 'corner', event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault(); event.stopPropagation();
    const bounds = containerRef.current?.querySelector<HTMLElement>('.whiteboard-canvas')?.getBoundingClientRect();
    resizeRef.current = {
      pointerId: event.pointerId, axis, x: event.clientX, y: event.clientY,
      width: frameRef.current.width || bounds?.width || MIN_FRAME.width,
      height: frameRef.current.height || bounds?.height || MIN_FRAME.height,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    if (resize.axis === 'right' || resize.axis === 'corner') resize.width = clamp(resize.width + event.clientX - resize.x, MIN_FRAME.width, MAX_FRAME.width);
    if (resize.axis === 'bottom' || resize.axis === 'corner') resize.height = clamp(resize.height + event.clientY - resize.y, MIN_FRAME.height, MAX_FRAME.height);
    resize.x = event.clientX; resize.y = event.clientY;
    setFrame({ width: resize.width, height: resize.height });
  };
  const endResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    commit({ ...boardRef.current, width: resize.width, height: resize.height });
  };

  const exportPng = async (): Promise<void> => {
    finishEditing();
    const world = worldRef.current;
    if (!world) return;
    setExporting(true); setExportMessage('');
    try {
      const bounds = contentBounds(boardRef.current.elements, { x: 0, y: 0, width: size.width, height: size.height });
      const ratio = Math.min(1, 4096 / Math.max(bounds.width, bounds.height));
      const output = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      output.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      output.setAttribute('width', String(Math.max(1, Math.round(bounds.width * ratio))));
      output.setAttribute('height', String(Math.max(1, Math.round(bounds.height * ratio))));
      output.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`);
      const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      background.setAttribute('x', String(bounds.x)); background.setAttribute('y', String(bounds.y));
      background.setAttribute('width', String(bounds.width)); background.setAttribute('height', String(bounds.height)); background.setAttribute('fill', '#ffffff');
      const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      group.innerHTML = world.innerHTML;
      group.querySelectorAll('[data-whiteboard-ui]').forEach((node) => node.remove());
      output.append(background, group);
      const source = new XMLSerializer().serializeToString(output);
      const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }));
      const image = new Image();
      try {
        await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('Could not render whiteboard image.')); image.src = url; });
      } finally { URL.revokeObjectURL(url); }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bounds.width * ratio)); canvas.height = Math.max(1, Math.round(bounds.height * ratio));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas export is unavailable.');
      context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Could not create PNG.');
      const downloadUrl = URL.createObjectURL(blob), anchor = document.createElement('a');
      anchor.href = downloadUrl; anchor.download = `whiteboard-${new Date().toISOString().slice(0, 10)}.png`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      setExportMessage('PNG exported.');
    } catch (error) { setExportMessage(error instanceof Error ? error.message : 'PNG export failed.'); }
    finally { setExporting(false); }
  };
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement;
    if (target.closest('button, input, textarea, select, [contenteditable="true"]')) return;
    const key = event.key.toLowerCase(), modifier = event.metaKey || event.ctrlKey;
    if (modifier && key === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
    if (modifier && key === 'y') { event.preventDefault(); redo(); return; }
    if (key === 'delete' || key === 'backspace') { event.preventDefault(); deleteSelected(); return; }
    if (key === 'escape') { finishEditing(true); setSelectedId(null); return; }
    if (key === ' ') { event.preventDefault(); spaceRef.current = true; setSpaceHeld(true); return; }
    if (!modifier && !event.altKey) {
      const shortcut = TOOLS.find((item) => item.shortcut.toLowerCase() === key);
      if (shortcut) { event.preventDefault(); finishEditing(); setTool(shortcut.id); }
    }
  };
  const displayed = preview ?? board, selected = displayed.elements.find((element) => element.id === selectedId);
  const selectedBox = selected ? boxOf(selected) : null, selectionPadding = 6 / view.scale;
  const canvasWidth = size.width || 1000, canvasHeight = size.height || 650;

  return <div className={`whiteboard${spaceHeld ? ' whiteboard-is-panning' : ''}`} ref={containerRef}
    style={{ width: frame.width ? `${frame.width}px` : undefined }} onKeyDown={handleKeyDown}
    onKeyUp={(event) => { if (event.key === ' ') { spaceRef.current = false; setSpaceHeld(false); } }}
    onBlur={() => { spaceRef.current = false; setSpaceHeld(false); }}>
    <div className="whiteboard-toolbar" role="toolbar" aria-label="Whiteboard tools">
      <div className="whiteboard-tool-group">
        {TOOLS.map((item) => (
          <button key={item.id} type="button" className={`whiteboard-tool${tool === item.id ? ' whiteboard-is-active' : ''}`}
            aria-pressed={tool === item.id} title={`${item.label} (${item.shortcut})`}
            onClick={() => { finishEditing(); setTool(item.id); }}>{item.label}</button>
        ))}
      </div>
      <div className="whiteboard-tool-group">
        <div className="whiteboard-colors" role="group" aria-label="Notion color palette">
          {NOTION_COLORS.map((item) => (
            <button key={item.label} type="button" className={`whiteboard-color-swatch${color === item.value ? ' is-active' : ''}`}
              aria-label={`${item.label} color`} title={item.label} style={{ backgroundColor: item.value }}
              onClick={() => changeColor(item.value)} />
          ))}
          <label className="whiteboard-color">Custom<input type="color" value={color} aria-label="Drawing color" onChange={(event) => changeColor(event.target.value)} /></label>
        </div>
        <button type="button" className="whiteboard-action" disabled={!history.past.length} onClick={undo} title="Undo (Ctrl/Command+Z)">Undo</button>
        <button type="button" className="whiteboard-action" disabled={!history.future.length} onClick={redo} title="Redo (Ctrl/Command+Shift+Z)">Redo</button>
        {selected && (selected.type === 'text' || selected.type === 'sticky') && <button type="button" className="whiteboard-action" onClick={() => startEditing(selected)}>Edit text</button>}
        <button type="button" className="whiteboard-action" disabled={!selectedId} onClick={deleteSelected}>Delete</button>
        <button type="button" className="whiteboard-action" disabled={!board.elements.length} onClick={() => { finishEditing(); commit({ elements: [] }); setSelectedId(null); }}>Clear</button>
        <button type="button" className="whiteboard-action" disabled={exporting} onClick={() => void exportPng()}>{exporting ? 'Exporting…' : 'Export PNG'}</button>
      </div>
    </div>
    <div className="whiteboard-canvas" style={{ height: frame.height || undefined }}>
      <svg ref={svgRef} className="whiteboard-svg" viewBox={`0 0 ${canvasWidth} ${canvasHeight}`} width="100%" height="100%"
        role="application" aria-label="Whiteboard drawing canvas" aria-describedby={helpId} tabIndex={0} style={{ touchAction: 'none' }}
        onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp}
        onPointerCancel={cancelGesture} onLostPointerCapture={cancelGesture}
        onFocus={() => { setCanvasFocused(true); setKeyboardPoint((current) => current ?? { x: size.width / 2, y: size.height / 2 }); }}
        onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setCanvasFocused(false); }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const step = event.shiftKey ? 5 : 20;
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault(); event.stopPropagation();
            setKeyboardPoint((current) => {
              const point = current ?? { x: size.width / 2, y: size.height / 2 };
              return { x: point.x + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0) / view.scale, y: point.y + (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0) / view.scale };
            });
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault(); event.stopPropagation(); createAtKeyboardPoint();
          }
        }}>
        <title>Whiteboard</title>
        <g ref={worldRef} className="whiteboard-world" transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          {displayed.elements.map((element) => (
            <g key={element.id} data-element-id={element.id} className={`whiteboard-element${element.id === selectedId ? ' whiteboard-is-selected' : ''}`}
              role="button" tabIndex={0} aria-label={`${element.type} whiteboard element`}
              onFocus={() => setSelectedId(element.id)}
              onPointerDown={(event) => handleElementPointerDown(event, element)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault(); event.stopPropagation();
                  if (element.type === 'text' || element.type === 'sticky') startEditing(element);
                  else setSelectedId(element.id);
                  return;
                }
                if (event.key === 'Delete' || event.key === 'Backspace') {
                  event.preventDefault(); event.stopPropagation(); deleteSelected(); return;
                }
                if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
                event.preventDefault(); event.stopPropagation();
                const step = event.shiftKey ? 1 : 10;
                const dx = (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0) / view.scale;
                const dy = (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0) / view.scale;
                commit({ elements: boardRef.current.elements.map((item) => item.id === element.id ? { ...item, x: item.x + dx, y: item.y + dy, points: item.points?.map((point) => ({ x: point.x + dx, y: point.y + dy })) } : item) });
              }}
              onDoubleClick={(event) => { if (tool === 'select' && (element.type === 'text' || element.type === 'sticky')) { event.stopPropagation(); startEditing(element); } }}>
              <ElementShape element={element} />
            </g>
          ))}
          {selected && selectedBox && (
            <rect className="whiteboard-selection" data-whiteboard-ui="true"
              x={selectedBox.x - selectionPadding} y={selectedBox.y - selectionPadding}
              width={selectedBox.width + selectionPadding * 2} height={selectedBox.height + selectionPadding * 2}
              fill="none" stroke="#2563eb" strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}
          {canvasFocused && keyboardPoint && tool !== 'select' && <circle className="whiteboard-keyboard-cursor" data-whiteboard-ui="true" cx={keyboardPoint.x} cy={keyboardPoint.y} r={5 / view.scale} fill="none" stroke="#2563eb" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        </g>
      </svg>
      {!displayed.elements.length && !editing && <div className="whiteboard-empty" aria-hidden="true">Choose a tool and start drawing.</div>}
      {editing && (
        <textarea ref={editorRef} className={`whiteboard-text-editor${editing.draft.type === 'sticky' ? ' whiteboard-is-sticky' : ''}`}
          aria-label={editing.draft.type === 'sticky' ? 'Sticky note text' : 'Text content'} value={editing.draft.text ?? ''}
          placeholder={editing.draft.type === 'sticky' ? 'Write a note…' : 'Type text…'}
          style={{
            left: view.x + editing.draft.x * view.scale, top: view.y + editing.draft.y * view.scale,
            width: Math.max(100, editing.draft.width * view.scale), height: Math.max(70, editing.draft.height * view.scale),
            color: editing.draft.type === 'sticky' ? readableTextColor(editing.draft.color ?? DEFAULT_COLOR) : editing.draft.color ?? DEFAULT_COLOR,
          }}
        onChange={(event) => {
          const current = editingRef.current;
          if (!current) return;
          const draft = { ...current.draft, text: event.target.value }, next = { ...current, draft };
          editingRef.current = next; setEditing(next);
          showPreview({ elements: (previewRef.current?.elements ?? boardRef.current.elements).map((element) => element.id === draft.id ? draft : element) });
        }}
        onBlur={() => finishEditing()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape') { event.preventDefault(); finishEditing(true); }
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); finishEditing(); }
        }}
        />
      )}
    </div>
    <div className="whiteboard-resize-handle whiteboard-resize-right" role="separator" aria-label="Resize whiteboard width" aria-orientation="vertical"
      onPointerDown={(event) => beginResize('right', event)} onPointerMove={moveResize} onPointerUp={endResize} onPointerCancel={endResize} />
    <div className="whiteboard-resize-handle whiteboard-resize-bottom" role="separator" aria-label="Resize whiteboard height" aria-orientation="horizontal"
      onPointerDown={(event) => beginResize('bottom', event)} onPointerMove={moveResize} onPointerUp={endResize} onPointerCancel={endResize} />
    <div className="whiteboard-resize-handle whiteboard-resize-corner" role="separator" aria-label="Resize whiteboard width and height"
      onPointerDown={(event) => beginResize('corner', event)} onPointerMove={moveResize} onPointerUp={endResize} onPointerCancel={endResize} />
    <div className="whiteboard-status">
      <span id={helpId}>Drag to draw or move. Hold Space to pan. Drag the frame handles to resize. Use the controls to zoom.</span>
      {exportMessage && <span className={exportMessage === 'PNG exported.' ? 'whiteboard-notice' : 'whiteboard-error'} role={exportMessage === 'PNG exported.' ? 'status' : 'alert'}>{exportMessage}</span>}
      <div className="whiteboard-zoom" aria-label="Zoom controls">
        <button type="button" className="whiteboard-action" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.2)}>−</button>
        <output className="whiteboard-zoom-level" aria-label="Zoom level">{Math.round(view.scale * 100)}%</output>
        <button type="button" className="whiteboard-action" aria-label="Zoom in" onClick={() => zoomAt(1.2)}>+</button>
        <button type="button" className="whiteboard-action" onClick={fitBoard}>Fit</button>
      </div>
    </div>
  </div>;
}
