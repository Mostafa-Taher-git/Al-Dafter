import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createReactBlockSpec } from '@blocknote/react';
import {
  ArrowUpRight, Circle, Eraser, Hand, Minus, MousePointer2, PenLine,
  Redo2, RotateCcw, Square, StickyNote, Trash2, Type, Undo2, ZoomIn, ZoomOut,
} from 'lucide-react';
import type { WhiteboardData, WhiteboardElement } from '../../../shared/types.js';

type Tool = 'select' | 'pan' | 'pen' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'sticky' | 'eraser';
type Point = { x: number; y: number };
type View = { x: number; y: number; scale: number };
type Gesture =
  | { kind: 'draw'; pointerId: number; base: WhiteboardData; element: WhiteboardElement }
  | { kind: 'move'; pointerId: number; start: Point; original: WhiteboardElement; moved: boolean }
  | { kind: 'pan'; pointerId: number; start: Point; view: View };
type Editing = { id: string; draft: WhiteboardElement; original: WhiteboardElement | null };
type History = { past: WhiteboardData[]; future: WhiteboardData[] };

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 4;
const MIN_SIZE = 6;
const MAX_SIZE = 12_000;
const WORLD_LIMIT = 100_000;
const HISTORY_LIMIT = 60;
const DEFAULT_COLOR = '#37352f';
const MIN_FRAME = { width: 320, height: 240 };
const MAX_FRAME = { width: 4800, height: 3200 };
const DEFAULT_FRAME_HEIGHT = 420;
const WORKSPACE_COLORS = [
  { label: 'Default', value: '#37352f' }, { label: 'Gray', value: '#787774' },
  { label: 'Brown', value: '#9f6b53' }, { label: 'Orange', value: '#d9730d' },
  { label: 'Yellow', value: '#cb912f' }, { label: 'Green', value: '#448361' },
  { label: 'Blue', value: '#2563eb' }, { label: 'Purple', value: '#9065b0' },
  { label: 'Pink', value: '#c14c8a' }, { label: 'Red', value: '#d44c47' },
];
const TOOLS: Array<{ id: Tool; label: string; shortcut: string; icon: React.ReactNode }> = [
  { id: 'select', label: 'Select', shortcut: 'V', icon: <MousePointer2 size={15} /> },
  { id: 'pan', label: 'Pan', shortcut: 'H', icon: <Hand size={15} /> },
  { id: 'pen', label: 'Pen', shortcut: 'P', icon: <PenLine size={15} /> },
  { id: 'rect', label: 'Rectangle', shortcut: 'R', icon: <Square size={15} /> },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: <Circle size={15} /> },
  { id: 'line', label: 'Line', shortcut: 'L', icon: <Minus size={15} /> },
  { id: 'arrow', label: 'Arrow', shortcut: 'A', icon: <ArrowUpRight size={15} /> },
  { id: 'text', label: 'Text', shortcut: 'T', icon: <Type size={15} /> },
  { id: 'sticky', label: 'Sticky note', shortcut: 'S', icon: <StickyNote size={15} /> },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: <Eraser size={15} /> },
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
    width: data.width, height: data.height, viewport: data.viewport ? { ...data.viewport } : undefined,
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
export function parseWhiteboardData(raw: string): WhiteboardData {
  try {
    const parsed = JSON.parse(raw || '{}') as Partial<WhiteboardData>;
    return {
      elements: Array.isArray(parsed.elements) ? parsed.elements.filter((element): element is WhiteboardElement => Boolean(element) && typeof element === 'object' && typeof (element as WhiteboardElement).id === 'string' && typeof (element as WhiteboardElement).type === 'string') : [],
      width: typeof parsed.width === 'number' ? parsed.width : undefined,
      height: typeof parsed.height === 'number' ? parsed.height : undefined,
      viewport: parsed.viewport && typeof parsed.viewport.scale === 'number' ? parsed.viewport : undefined,
    };
  } catch {
    return { elements: [] };
  }
}
function boxOf(element: WhiteboardElement): { x: number; y: number; width: number; height: number } {
  return {
    x: finite(element.x), y: finite(element.y),
    width: clamp(Math.abs(finite(element.width)), 0, MAX_SIZE),
    height: clamp(Math.abs(finite(element.height)), 0, MAX_SIZE),
  };
}
function normalizeBox(start: Point, end: Point, minimum = MIN_SIZE): { x: number; y: number; width: number; height: number } {
  return {
    x: clamp(Math.min(start.x, end.x), -WORLD_LIMIT, WORLD_LIMIT),
    y: clamp(Math.min(start.y, end.y), -WORLD_LIMIT, WORLD_LIMIT),
    width: clamp(Math.abs(end.x - start.x), minimum, MAX_SIZE),
    height: clamp(Math.abs(end.y - start.y), minimum, MAX_SIZE),
  };
}
function makeElement(tool: WhiteboardElement['type'], point: Point, color: string): WhiteboardElement {
  const base = { id: createId(), x: point.x, y: point.y, width: 0, height: 0, color };
  if (tool === 'text') return { ...base, type: 'text', x: point.x, y: point.y - 10, width: 260, height: 96, text: '' };
  if (tool === 'sticky') return { ...base, type: 'sticky', x: point.x - 95, y: point.y - 28, width: 190, height: 150, text: '' };
  if (tool === 'pen') return { ...base, type: 'pen', points: [{ ...point }, { ...point }] };
  return { ...base, type: tool, points: tool === 'arrow' || tool === 'line' ? [{ ...point }, { ...point }] : undefined };
}
function updateDrawn(element: WhiteboardElement, rawPoint: Point, shift: boolean): WhiteboardElement {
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
  } else if (shift && (element.type === 'line' || element.type === 'arrow')) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const distance = Math.hypot(dx, dy);
    if (distance > 0) {
      const snapped = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      end = { x: start.x + Math.cos(snapped) * distance, y: start.y + Math.sin(snapped) * distance };
    }
  }
  return {
    ...element, ...normalizeBox(start, end, element.type === 'arrow' || element.type === 'line' ? 12 : MIN_SIZE),
    points: element.type === 'arrow' || element.type === 'line' ? [{ ...start }, { ...end }] : element.points,
  };
}
function srgbToLinear(channel: number): number {
  const normalized = channel / 255;
  return normalized <= 0.03928 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
}
export function readableTextColor(color: string): string {
  const normalized = color.trim();
  const shortMatch = /^#([\da-f]{3})$/i.exec(normalized);
  const fullMatch = /^#([\da-f]{6})$/i.exec(normalized);
  const hex = fullMatch?.[1] ?? (shortMatch ? shortMatch[1]!.split('').map((c) => `${c}${c}`).join('') : null);
  if (!hex) return '#191919';
  const value = Number.parseInt(hex, 16);
  const r = srgbToLinear((value >> 16) & 255);
  const g = srgbToLinear((value >> 8) & 255);
  const b = srgbToLinear(value & 255);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const contrastWhite = 1.05 / (luminance + 0.05);
  const darkLum = 0.0097; // #191919 relative luminance
  const contrastDark = (luminance + 0.05) / (darkLum + 0.05);
  return contrastWhite >= contrastDark ? '#ffffff' : '#191919';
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
function ElementShape({ element, isEditing = false }: { element: WhiteboardElement; isEditing?: boolean }): React.ReactElement {
  const box = boxOf(element), color = element.color ?? DEFAULT_COLOR;
  const inkColor = element.type !== 'sticky' && color.toLowerCase() === DEFAULT_COLOR ? 'var(--text, #37352f)' : color;
  const stroke = { fill: 'none', stroke: inkColor, strokeWidth: element.type === 'pen' ? 2.5 : 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, vectorEffect: 'non-scaling-stroke' as const };
  if (element.type === 'pen') {
    const path = (element.points ?? []).map((point, index) => `${index ? 'L' : 'M'} ${finite(point.x)} ${finite(point.y)}`).join(' ');
    return <><path d={path} fill="none" stroke="transparent" strokeWidth={14} pointerEvents="stroke" data-whiteboard-ui="true" /><path d={path} {...stroke} pointerEvents="none" /></>;
  }
  const inset = element.type === 'sticky' ? 12 : 2;
  const lineStart = element.points?.[0];
  const lineEnd = element.points?.at(-1);
  return <>
    {element.type !== 'line' && element.type !== 'arrow' && (
      <rect {...box} fill="transparent" pointerEvents="all" data-whiteboard-ui="true" />
    )}
    {element.type === 'rect' && <rect {...box} rx={6} {...stroke} pointerEvents="none" />}
    {element.type === 'ellipse' && <ellipse cx={box.x + box.width / 2} cy={box.y + box.height / 2} rx={box.width / 2} ry={box.height / 2} {...stroke} pointerEvents="none" />}
    {element.type === 'line' && lineStart && lineEnd && <>
      <line x1={finite(lineStart.x)} y1={finite(lineStart.y)} x2={finite(lineEnd.x)} y2={finite(lineEnd.y)} fill="none" stroke="transparent" strokeWidth={14} pointerEvents="stroke" data-whiteboard-ui="true" />
      <line x1={finite(lineStart.x)} y1={finite(lineStart.y)} x2={finite(lineEnd.x)} y2={finite(lineEnd.y)} {...stroke} pointerEvents="none" />
    </>}
    {element.type === 'arrow' && lineStart && lineEnd && <>
      <line x1={finite(lineStart.x)} y1={finite(lineStart.y)} x2={finite(lineEnd.x)} y2={finite(lineEnd.y)} fill="none" stroke="transparent" strokeWidth={14} pointerEvents="stroke" data-whiteboard-ui="true" />
      <line x1={finite(lineStart.x)} y1={finite(lineStart.y)} x2={finite(lineEnd.x)} y2={finite(lineEnd.y)} {...stroke} pointerEvents="none" />
      {Math.hypot(lineEnd.x - lineStart.x, lineEnd.y - lineStart.y) >= 3 && (
        <path d={arrowHead(element)} {...stroke} pointerEvents="none" />
      )}
    </>}
    {element.type === 'sticky' && <>
      <rect {...box} rx={6} fill={color} pointerEvents="none" />
      <path d={`M ${box.x + box.width - 18} ${box.y} H ${box.x + box.width} V ${box.y + 18} Z`} fill="#ffffff" fillOpacity={0.28} pointerEvents="none" />
    </>}
    {(element.type === 'text' || element.type === 'sticky') && !isEditing && <text
      x={box.x + inset} y={box.y + (element.type === 'sticky' ? 12 : 2)}
      fontSize={element.type === 'sticky' ? 15 : 18} fontWeight={element.type === 'sticky' ? 500 : 400}
      fontFamily="var(--font-ui, system-ui), sans-serif" fill={element.type === 'sticky' ? readableTextColor(color) : inkColor}
      dominantBaseline="text-before-edge" pointerEvents="none"
    >
      {wrapText(element.text ?? '', box.width, element.type === 'sticky' ? 15 : 18).map((lineText, index) => (
        <tspan key={index} x={box.x + inset} dy={index === 0 ? 0 : (element.type === 'sticky' ? 20 : 24)}>{lineText || ' '}</tspan>
      ))}
    </text>}
  </>;
}
function arrowHead(element: WhiteboardElement): string {
  const start = element.points?.[0] ?? { x: element.x, y: element.y };
  const end = element.points?.at(-1) ?? { x: element.x + element.width, y: element.y + element.height };
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const length = clamp(Math.hypot(end.x - start.x, end.y - start.y) * 0.18, 9, 18);
  const left = { x: end.x - Math.cos(angle - Math.PI / 6) * length, y: end.y - Math.sin(angle - Math.PI / 6) * length };
  const right = { x: end.x - Math.cos(angle + Math.PI / 6) * length, y: end.y - Math.sin(angle + Math.PI / 6) * length };
  return `M ${left.x} ${left.y} L ${end.x} ${end.y} L ${right.x} ${right.y}`;
}

export function WhiteboardCanvas({ data, width, height, onChange }: {
  data: WhiteboardData;
  width: number;
  height: number;
  onChange: (data: WhiteboardData) => void;
}): React.ReactElement {
  const [board, setBoard] = useState(data);
  const [tool, setTool] = useState<Tool>('select');
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<WhiteboardData | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [view, setView] = useState<View>(data.viewport ?? { x: 0, y: 0, scale: 1 });
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [liveFrame, setLiveFrame] = useState<{ width: number; height: number } | null>(null);
  const [history, setHistory] = useState<History>({ past: [], future: [] });
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const worldRef = useRef<SVGGElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const boardRef = useRef(board);
  const previewRef = useRef<WhiteboardData | null>(null);
  const editingRef = useRef<Editing | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const viewRef = useRef(view);
  const historyRef = useRef(history);
  const spaceRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const emittedRef = useRef<string | null>(null);
  const previousPropRef = useRef(data);
  onChangeRef.current = onChange;

  const updateHistory = useCallback((next: History): void => { historyRef.current = next; setHistory(next); }, []);
  const emit = useCallback((next: WhiteboardData): void => {
    boardRef.current = next; setBoard(next);
    emittedRef.current = JSON.stringify({ elements: next.elements, width: next.width, height: next.height });
    onChangeRef.current(next);
  }, []);
  const commit = useCallback((next: WhiteboardData): void => {
    if (next === boardRef.current) return;
    updateHistory({ past: [...historyRef.current.past.slice(-(HISTORY_LIMIT - 1)), copyData(boardRef.current)], future: [] });
    emit(next);
  }, [emit, updateHistory]);
  const showPreview = useCallback((next: WhiteboardData): void => { previewRef.current = next; setPreview(next); }, []);
  const clearPreview = useCallback((): void => { previewRef.current = null; setPreview(null); }, []);
  const updateView = useCallback((next: View): void => { viewRef.current = next; setView(next); }, []);

  useEffect(() => {
    if (data === previousPropRef.current) return;
    previousPropRef.current = data;
    const serialized = JSON.stringify({ elements: data.elements, width: data.width, height: data.height });
    if (emittedRef.current === serialized) { boardRef.current = data; setBoard(data); return; }
    boardRef.current = data; setBoard(data);
    setView(data.viewport ?? { x: 0, y: 0, scale: 1 });
    updateHistory({ past: [], future: [] });
  }, [data, updateHistory]);

  const toWorld = useCallback((clientX: number, clientY: number): Point => {
    const bounds = svgRef.current?.getBoundingClientRect();
    const current = viewRef.current;
    if (!bounds) return { x: 0, y: 0 };
    return {
      x: (clientX - bounds.left - current.x) / current.scale,
      y: (clientY - bounds.top - current.y) / current.scale,
    };
  }, []);
  const zoomAt = useCallback((factor: number): void => {
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const current = viewRef.current;
    const localX = bounds.width / 2, localY = bounds.height / 2;
    const worldX = (localX - current.x) / current.scale, worldY = (localY - current.y) / current.scale;
    const scale = clamp(current.scale * factor, MIN_ZOOM, MAX_ZOOM);
    updateView({ scale, x: localX - worldX * scale, y: localY - worldY * scale });
  }, [updateView]);

  const finishEditing = useCallback((cancel = false): void => {
    const current = editingRef.current;
    if (!current) return;
    editingRef.current = null; setEditing(null); clearPreview();
    if (cancel) { if (!current.original) setSelectedId(null); return; }
    const text = current.draft.text ?? '';
    if (!text.trim()) {
      if (current.original) commit({ ...boardRef.current, elements: boardRef.current.elements.filter((element) => element.id !== current.id) });
      setSelectedId(null);
      return;
    }
    if (!current.original) {
      commit({ ...boardRef.current, elements: [...boardRef.current.elements, current.draft] });
    } else if (text !== (current.original.text ?? '') || current.draft.color !== current.original.color) {
      commit({ ...boardRef.current, elements: boardRef.current.elements.map((element) => element.id === current.id ? { ...current.draft, text } : element) });
    }
  }, [clearPreview, commit]);
  const startEditing = useCallback((element: WhiteboardElement): void => {
    const original = boardRef.current.elements.find((item) => item.id === element.id) ?? null;
    const next = { id: element.id, draft: { ...element, text: element.text ?? '' }, original };
    editingRef.current = next;
    setEditing(next);
    setSelectedId(element.id);
    if (element.color) setColor(element.color);
  }, []);
  useEffect(() => {
    if (!editing) return;
    const frame = requestAnimationFrame(() => {
      const node = editorRef.current;
      if (!node) return;
      node.focus({ preventScroll: true });
      if (editing.original && (editing.draft.text ?? '').length > 0) {
        node.select();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [editing?.id]);

  const undo = useCallback((): void => {
    finishEditing();
    const previous = historyRef.current.past.at(-1);
    if (!previous) return;
    updateHistory({ past: historyRef.current.past.slice(0, -1), future: [copyData(boardRef.current), ...historyRef.current.future] });
    setSelectedId(null); emit(previous);
  }, [emit, finishEditing, updateHistory]);
  const redo = useCallback((): void => {
    finishEditing();
    const next = historyRef.current.future[0];
    if (!next) return;
    updateHistory({ past: [...historyRef.current.past, copyData(boardRef.current)], future: historyRef.current.future.slice(1) });
    setSelectedId(null); emit(next);
  }, [emit, finishEditing, updateHistory]);
  const deleteSelected = useCallback((): void => {
    if (!selectedId) return;
    commit({ ...boardRef.current, elements: boardRef.current.elements.filter((element) => element.id !== selectedId) });
    setSelectedId(null);
  }, [commit, selectedId]);
  const changeColor = useCallback((next: string): void => {
    setColor(next);
    const activeEdit = editingRef.current;
    if (activeEdit) {
      const updatedDraft = { ...activeEdit.draft, color: next };
      const nextEdit = { ...activeEdit, draft: updatedDraft };
      editingRef.current = nextEdit;
      setEditing(nextEdit);
      const baseElements = previewRef.current?.elements ?? boardRef.current.elements;
      const exists = baseElements.some((element) => element.id === updatedDraft.id);
      showPreview({
        ...boardRef.current,
        elements: exists
          ? baseElements.map((element) => element.id === updatedDraft.id ? updatedDraft : element)
          : [...baseElements, updatedDraft],
      });
      return;
    }
    if (selectedId) {
      commit({ ...boardRef.current, elements: boardRef.current.elements.map((element) => element.id === selectedId ? { ...element, color: next } : element) });
    }
  }, [commit, selectedId, showPreview]);

  const handleElementPointerDown = (event: React.PointerEvent<SVGGElement>, element: WhiteboardElement): void => {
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
    if (element.color) setColor(element.color);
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
      const element = makeElement(tool as WhiteboardElement['type'], point, color);
      setSelectedId(element.id);
      showPreview({ ...boardRef.current, elements: [...boardRef.current.elements, element] });
      if (tool === 'text' || tool === 'sticky') { startEditing(element); return; }
      gestureRef.current = { kind: 'draw', pointerId: event.pointerId, base: boardRef.current, element };
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>): void => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.kind === 'pan') {
      updateView({ ...gesture.view, x: gesture.view.x + event.clientX - gesture.start.x, y: gesture.view.y + event.clientY - gesture.start.y });
      return;
    }
    const point = toWorld(event.clientX, event.clientY);
    if (gesture.kind === 'move') {
      if (!gesture.moved && Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) < 1 / viewRef.current.scale) return;
      gesture.moved = true;
      const dx = point.x - gesture.start.x, dy = point.y - gesture.start.y;
      const moved: WhiteboardElement = {
        ...gesture.original,
        x: clamp(gesture.original.x + dx, -WORLD_LIMIT, WORLD_LIMIT),
        y: clamp(gesture.original.y + dy, -WORLD_LIMIT, WORLD_LIMIT),
        points: gesture.original.points?.map((item) => ({ x: item.x + dx, y: item.y + dy })),
      };
      showPreview({ ...boardRef.current, elements: boardRef.current.elements.map((element) => element.id === moved.id ? moved : element) });
      return;
    }
    gesture.element = updateDrawn(gesture.element, point, event.shiftKey);
    showPreview({ ...gesture.base, elements: [...gesture.base.elements, gesture.element] });
  };
  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>): void => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    const final = previewRef.current;
    clearPreview();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (final && (gesture.kind === 'draw' || (gesture.kind === 'move' && gesture.moved))) commit(final);
    if (gesture.kind === 'pan') emit({ ...boardRef.current, viewport: viewRef.current });
  };
  const cancelGesture = (): void => { gestureRef.current = null; clearPreview(); };

  // Two-finger pinch-to-zoom & pan on touch screens (1 finger still draws/selects!).
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    let pinchDist = 0;
    let pinchMidX = 0;
    let pinchMidY = 0;
    const onTouchStart = (event: TouchEvent): void => {
      if (event.touches.length !== 2) return;
      gestureRef.current = null;
      clearPreview();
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
      const bounds = svg.getBoundingClientRect();
      const mx = nextMidX - bounds.left;
      const my = nextMidY - bounds.top;
      const current = viewRef.current;
      const nextScale = clamp(current.scale * (nextDist / pinchDist), MIN_ZOOM, MAX_ZOOM);
      const ratio = nextScale / current.scale;
      const dx = nextMidX - pinchMidX;
      const dy = nextMidY - pinchMidY;
      pinchDist = nextDist;
      pinchMidX = nextMidX;
      pinchMidY = nextMidY;
      updateView({
        scale: nextScale,
        x: mx - (mx - current.x) * ratio + dx,
        y: my - (my - current.y) * ratio + dy,
      });
    };
    const onTouchEnd = (event: TouchEvent): void => {
      if (event.touches.length < 2 && pinchDist > 0) {
        pinchDist = 0;
        emit({ ...boardRef.current, viewport: viewRef.current });
      }
    };
    svg.addEventListener('touchstart', onTouchStart, { passive: true });
    svg.addEventListener('touchmove', onTouchMove, { passive: false });
    svg.addEventListener('touchend', onTouchEnd, { passive: true });
    svg.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      svg.removeEventListener('touchstart', onTouchStart);
      svg.removeEventListener('touchmove', onTouchMove);
      svg.removeEventListener('touchend', onTouchEnd);
      svg.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  const beginResize = (axis: 'right' | 'bottom' | 'corner', event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault(); event.stopPropagation();
    const bounds = containerRef.current?.querySelector<HTMLElement>('.whiteboard-canvas')?.getBoundingClientRect();
    const start = {
      axis,
      x: event.clientX, y: event.clientY,
      width: liveFrame?.width || width || bounds?.width || MIN_FRAME.width,
      height: liveFrame?.height || height || bounds?.height || MIN_FRAME.height,
    };
    const move = (moveEvent: PointerEvent): void => {
      if (start.axis === 'right' || start.axis === 'corner') start.width = clamp(start.width + moveEvent.clientX - start.x, MIN_FRAME.width, MAX_FRAME.width);
      if (start.axis === 'bottom' || start.axis === 'corner') start.height = clamp(start.height + moveEvent.clientY - start.y, MIN_FRAME.height, MAX_FRAME.height);
      start.x = moveEvent.clientX; start.y = moveEvent.clientY;
      setLiveFrame({ width: Math.round(start.width), height: Math.round(start.height) });
    };
    const finish = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      setLiveFrame(null);
      commit({ ...boardRef.current, width: Math.round(start.width), height: Math.round(start.height) });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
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

  const displayed = preview ?? board;
  const selected = displayed.elements.find((element) => element.id === selectedId);
  const selectedBox = selected ? boxOf(selected) : null;
  const selectionPadding = 6 / view.scale;
  const frameWidth = liveFrame?.width ?? (width || 0);
  const frameHeight = liveFrame?.height ?? (height || DEFAULT_FRAME_HEIGHT);

  // BlockNote replaces the block node on the first mousedown inside a block, so
  // a click can lose its mouseup. Run toolbar actions on pointerdown and let
  // the follow-up click (keyboard activation) no-op.
  const pointerAction = (action: () => void) => {
    let fired = 0;
    return {
      onPointerDown: (event: React.PointerEvent) => { event.preventDefault(); event.stopPropagation(); fired = Date.now(); action(); },
      onClick: () => { if (Date.now() - fired < 500) return; action(); },
    };
  };

  const palette = useMemo(() => WORKSPACE_COLORS.map((item) => (
    <button key={item.label} type="button" className={`whiteboard-color-swatch${color === item.value ? ' is-active' : ''}`}
      aria-label={`${item.label} color`} title={item.label} style={{ backgroundColor: item.value }}
      {...pointerAction(() => changeColor(item.value))} />
  )), [changeColor, color]);

  return (
    <div
      className={`whiteboard${spaceHeld ? ' whiteboard-is-panning' : ''}`}
      ref={containerRef}
      contentEditable={false}
      style={{ width: frameWidth ? `${frameWidth}px` : undefined }}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={handleKeyDown}
      onKeyUp={(event) => { if (event.key === ' ') { spaceRef.current = false; setSpaceHeld(false); } }}
      onBlur={() => { spaceRef.current = false; setSpaceHeld(false); }}
    >
      <div className="whiteboard-toolbar" role="toolbar" aria-label="Whiteboard tools">
        <div className="whiteboard-tool-group">
          {TOOLS.map((item) => (
            <button key={item.id} type="button" className={`whiteboard-tool${tool === item.id ? ' whiteboard-is-active' : ''}`}
              aria-pressed={tool === item.id} aria-label={item.label} title={`${item.label} (${item.shortcut})`}
              {...pointerAction(() => { finishEditing(); setTool(item.id); })}>{item.icon}</button>
          ))}
        </div>
        <div className="whiteboard-tool-group">
          <div className="whiteboard-colors" role="group" aria-label="Color palette">{palette}
            <label className="whiteboard-color">Custom<input type="color" value={color} aria-label="Drawing color" onChange={(event) => changeColor(event.target.value)} /></label>
          </div>
          <button type="button" className="whiteboard-action" disabled={!history.past.length} {...pointerAction(undo)} title="Undo (Ctrl/Command+Z)" aria-label="Undo"><Undo2 size={14} /></button>
          <button type="button" className="whiteboard-action" disabled={!history.future.length} {...pointerAction(redo)} title="Redo (Ctrl/Command+Shift+Z)" aria-label="Redo"><Redo2 size={14} /></button>
          {selected && (selected.type === 'text' || selected.type === 'sticky') && <button type="button" className="whiteboard-action" {...pointerAction(() => startEditing(selected))}>Edit text</button>}
          <button type="button" className="whiteboard-action" disabled={!selectedId} {...pointerAction(deleteSelected)} aria-label="Delete selection"><Trash2 size={14} /></button>
          <button type="button" className="whiteboard-action" disabled={!board.elements.length} {...pointerAction(() => { finishEditing(); commit({ ...boardRef.current, elements: [] }); setSelectedId(null); })} aria-label="Clear whiteboard"><RotateCcw size={14} /></button>
        </div>
      </div>
      <div className="whiteboard-canvas" style={{ height: frameHeight || undefined }}>
        <svg ref={svgRef} className="whiteboard-svg" width="100%" height="100%"
          role="application" aria-label="Whiteboard drawing canvas" tabIndex={0} style={{ touchAction: 'none' }}
          onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp}
          onPointerCancel={cancelGesture} onLostPointerCapture={cancelGesture}>
          <title>Whiteboard</title>
          <g ref={worldRef} className="whiteboard-world" transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
            {displayed.elements.map((element) => (
              <g key={element.id} data-element-id={element.id} className={`whiteboard-element${element.id === selectedId ? ' whiteboard-is-selected' : ''}`}
                role="button" tabIndex={0} aria-label={`${element.type} whiteboard element`}
                onFocus={() => { setSelectedId(element.id); if (element.color) setColor(element.color); }}
                onPointerDown={(event) => handleElementPointerDown(event, element)}
                onDoubleClick={(event) => { if (tool === 'select' && (element.type === 'text' || element.type === 'sticky')) { event.stopPropagation(); startEditing(element); } }}>
                <ElementShape element={element} isEditing={editing?.id === element.id} />
              </g>
            ))}
            {selected && selectedBox && (
              <rect className="whiteboard-selection" data-whiteboard-ui="true"
                x={selectedBox.x - selectionPadding} y={selectedBox.y - selectionPadding}
                width={selectedBox.width + selectionPadding * 2} height={selectedBox.height + selectionPadding * 2}
                fill="none" stroke="#2563eb" strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />
            )}
          </g>
        </svg>
        {!displayed.elements.length && !editing && <div className="whiteboard-empty" aria-hidden="true">Choose a tool and start drawing.</div>}
        {editing && (
          <textarea ref={editorRef} className={`whiteboard-text-editor${editing.draft.type === 'sticky' ? ' whiteboard-is-sticky' : ''}`}
            dir="auto"
            aria-label={editing.draft.type === 'sticky' ? 'Sticky note text' : 'Text content'} value={editing.draft.text ?? ''}
            placeholder={editing.draft.type === 'sticky' ? 'Write a note…' : 'Type text…'}
            style={{
              left: view.x + editing.draft.x * view.scale,
              top: view.y + editing.draft.y * view.scale,
              width: Math.max(100, editing.draft.width * view.scale),
              height: Math.max(70, editing.draft.height * view.scale),
              padding: `${(editing.draft.type === 'sticky' ? 12 : 2) * view.scale}px`,
              fontSize: `${(editing.draft.type === 'sticky' ? 15 : 18) * view.scale}px`,
              lineHeight: `${(editing.draft.type === 'sticky' ? 20 : 24) * view.scale}px`,
              fontWeight: editing.draft.type === 'sticky' ? 500 : 400,
              color: editing.draft.type === 'sticky'
                ? readableTextColor(editing.draft.color ?? DEFAULT_COLOR)
                : ((editing.draft.color ?? DEFAULT_COLOR).toLowerCase() === DEFAULT_COLOR ? 'var(--text, #37352f)' : (editing.draft.color ?? DEFAULT_COLOR)),
              caretColor: editing.draft.type === 'sticky'
                ? readableTextColor(editing.draft.color ?? DEFAULT_COLOR)
                : ((editing.draft.color ?? DEFAULT_COLOR).toLowerCase() === DEFAULT_COLOR ? 'var(--text, #37352f)' : (editing.draft.color ?? DEFAULT_COLOR)),
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onChange={(event) => {
              const current = editingRef.current;
              if (!current) return;
              const draft = { ...current.draft, text: event.target.value }, next = { ...current, draft };
              editingRef.current = next; setEditing(next);
              const baseElements = previewRef.current?.elements ?? boardRef.current.elements;
              const exists = baseElements.some((element) => element.id === draft.id);
              showPreview({
                ...boardRef.current,
                elements: exists
                  ? baseElements.map((element) => element.id === draft.id ? draft : element)
                  : [...baseElements, draft],
              });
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
        onPointerDown={(event) => beginResize('right', event)} />
      <div className="whiteboard-resize-handle whiteboard-resize-bottom" role="separator" aria-label="Resize whiteboard height" aria-orientation="horizontal"
        onPointerDown={(event) => beginResize('bottom', event)} />
      <div className="whiteboard-resize-handle whiteboard-resize-corner" role="separator" aria-label="Resize whiteboard width and height"
        onPointerDown={(event) => beginResize('corner', event)} />
      <div className="whiteboard-status">
        <div className="whiteboard-zoom" aria-label="Zoom controls">
          <button type="button" className="whiteboard-action" aria-label="Zoom out" {...pointerAction(() => zoomAt(1 / 1.2))}><ZoomOut size={14} /></button>
          <output className="whiteboard-zoom-level" aria-label="Zoom level">{Math.round(view.scale * 100)}%</output>
          <button type="button" className="whiteboard-action" aria-label="Zoom in" {...pointerAction(() => zoomAt(1.2))}><ZoomIn size={14} /></button>
          <button type="button" className="whiteboard-action" {...pointerAction(() => updateView({ x: 0, y: 0, scale: 1 }))}>Reset</button>
        </div>
      </div>
    </div>
  );
}

export const whiteboardSpec = createReactBlockSpec(
  {
    type: 'whiteboard',
    content: 'none',
    propSchema: {
      data: { default: '{"elements":[]}' },
      width: { default: 0 },
      height: { default: 0 },
    },
  },
  {
    render: ({ block, editor }) => (
      <WhiteboardCanvas
        data={parseWhiteboardData(block.props.data)}
        width={Number(block.props.width) || 0}
        height={Number(block.props.height) || 0}
        onChange={(next) => editor.updateBlock(block.id, {
          props: {
            data: JSON.stringify(next),
            width: Number(next.width) || Number(block.props.width) || 0,
            height: Number(next.height) || Number(block.props.height) || 0,
          },
        })}
      />
    ),
  },
)();
