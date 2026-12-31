import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createReactBlockSpec } from '@blocknote/react';
import {
  ArrowUpRight, Circle, Eraser, Hand, ImagePlus, Minus, MousePointer2, PenLine,
  Redo2, RotateCcw, Square, StickyNote, Trash2, Type, Undo2, Unlink2, ZoomIn, ZoomOut,
} from 'lucide-react';
import type { WhiteboardAnchor, WhiteboardBinding, WhiteboardData, WhiteboardElement } from '../../../shared/types.js';
import { normalizeAssetReference, uploadAsset, useAssetUrl } from '../../assets';
import { useEditorUI } from './editor-context';

type Tool = 'select' | 'pan' | 'pen' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'sticky' | 'eraser';
type ResizeDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type Point = { x: number; y: number };
type View = { x: number; y: number; scale: number };
type SnapFeedback = { elementId: string; anchor: WhiteboardAnchor; point: Point } | null;

type Gesture =
  | { kind: 'draw'; pointerId: number; base: WhiteboardData; element: WhiteboardElement }
  | { kind: 'move'; pointerId: number; start: Point; baseElements: WhiteboardElement[]; targetId: string; movedIds: Set<string>; moved: boolean }
  | { kind: 'resize'; pointerId: number; dir: ResizeDir; start: Point; baseElements: WhiteboardElement[]; original: WhiteboardElement; moved: boolean }
  | { kind: 'endpoint'; pointerId: number; end: 'start' | 'end'; baseElements: WhiteboardElement[]; original: WhiteboardElement; moved: boolean }
  | { kind: 'pan'; pointerId: number; start: Point; view: View };

type Editing = { id: string; draft: WhiteboardElement; original: WhiteboardElement | null };
type History = { past: WhiteboardData[]; future: WhiteboardData[] };

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 4;
const MIN_SIZE = 16;
const MAX_SIZE = 12_000;
const WORLD_LIMIT = 100_000;
const HISTORY_LIMIT = 60;
const DEFAULT_COLOR = '#37352f';
const MIN_FRAME = { width: 320, height: 240 };
const MAX_FRAME = { width: 4800, height: 3200 };
const DEFAULT_FRAME_HEIGHT = 420;
const SNAP_SCREEN_RADIUS = 22;
const CONNECTABLE_TYPES = new Set<WhiteboardElement['type']>(['rect', 'ellipse', 'sticky', 'text', 'image']);
const ANCHORS: WhiteboardAnchor[] = ['top', 'right', 'bottom', 'left'];
const RESIZE_DIRS: Array<{ dir: ResizeDir; cursor: string; label: string }> = [
  { dir: 'nw', cursor: 'nwse-resize', label: 'Resize top-left' },
  { dir: 'n', cursor: 'ns-resize', label: 'Resize top' },
  { dir: 'ne', cursor: 'nesw-resize', label: 'Resize top-right' },
  { dir: 'e', cursor: 'ew-resize', label: 'Resize right' },
  { dir: 'se', cursor: 'nwse-resize', label: 'Resize bottom-right' },
  { dir: 's', cursor: 'ns-resize', label: 'Resize bottom' },
  { dir: 'sw', cursor: 'nesw-resize', label: 'Resize bottom-left' },
  { dir: 'w', cursor: 'ew-resize', label: 'Resize left' },
];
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
function cloneElement(element: WhiteboardElement): WhiteboardElement {
  return {
    ...element,
    points: element.points?.map((point) => ({ ...point })),
    startBinding: element.startBinding ? { ...element.startBinding } : undefined,
    endBinding: element.endBinding ? { ...element.endBinding } : undefined,
  };
}
function copyData(data: WhiteboardData): WhiteboardData {
  return {
    elements: data.elements.map(cloneElement),
    width: data.width,
    height: data.height,
    viewport: data.viewport ? { ...data.viewport } : undefined,
  };
}

export function parseWhiteboardData(raw: string): WhiteboardData {
  try {
    const parsed = JSON.parse(raw || '{}') as Partial<WhiteboardData>;
    return {
      elements: Array.isArray(parsed.elements)
        ? parsed.elements.filter((element): element is WhiteboardElement =>
          Boolean(element) && typeof element === 'object' && typeof (element as WhiteboardElement).id === 'string' && typeof (element as WhiteboardElement).type === 'string')
        : [],
      width: typeof parsed.width === 'number' ? parsed.width : undefined,
      height: typeof parsed.height === 'number' ? parsed.height : undefined,
      viewport: parsed.viewport && typeof parsed.viewport.scale === 'number' ? parsed.viewport : undefined,
    };
  } catch {
    return { elements: [] };
  }
}

export function boxOf(element: WhiteboardElement): { x: number; y: number; width: number; height: number } {
  return {
    x: finite(element.x),
    y: finite(element.y),
    width: clamp(Math.abs(finite(element.width)), 0, MAX_SIZE),
    height: clamp(Math.abs(finite(element.height)), 0, MAX_SIZE),
  };
}

function normalizeBox(start: Point, end: Point, minimum = 0): { x: number; y: number; width: number; height: number } {
  return {
    x: clamp(Math.min(start.x, end.x), -WORLD_LIMIT, WORLD_LIMIT),
    y: clamp(Math.min(start.y, end.y), -WORLD_LIMIT, WORLD_LIMIT),
    width: clamp(Math.abs(end.x - start.x), minimum, MAX_SIZE),
    height: clamp(Math.abs(end.y - start.y), minimum, MAX_SIZE),
  };
}

/** Compute the exact world-space coordinate of an element's connection anchor. */
export function anchorPoint(element: WhiteboardElement, anchor: WhiteboardAnchor): Point {
  const box = boxOf(element);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  switch (anchor) {
    case 'top': return { x: cx, y: box.y };
    case 'right': return { x: box.x + box.width, y: cy };
    case 'bottom': return { x: cx, y: box.y + box.height };
    case 'left': return { x: box.x, y: cy };
    default: return { x: cx, y: cy };
  }
}

/** Find the best connectable element + anchor near `point` (world space). */
export function findSnapTarget(
  elements: WhiteboardElement[],
  point: Point,
  scale = 1,
  excludeElementId?: string,
): SnapFeedback {
  const radius = SNAP_SCREEN_RADIUS / Math.max(0.25, finite(scale, 1));
  let best: { target: NonNullable<SnapFeedback>; dist: number } | null = null;
  // Walk top-most elements first so overlapping cards prefer the front-most element.
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    const el = elements[i]!;
    if (!CONNECTABLE_TYPES.has(el.type) || el.id === excludeElementId) continue;
    const box = boxOf(el);
    if (box.width < 4 || box.height < 4) continue;
    const pad = radius;
    const nearBox = point.x >= box.x - pad && point.x <= box.x + box.width + pad
      && point.y >= box.y - pad && point.y <= box.y + box.height + pad;
    if (!nearBox) continue;
    const inside = point.x >= box.x && point.x <= box.x + box.width
      && point.y >= box.y && point.y <= box.y + box.height;
    let closestAnchor: WhiteboardAnchor = 'top';
    let closestPoint = anchorPoint(el, 'top');
    let closestDist = Math.hypot(point.x - closestPoint.x, point.y - closestPoint.y);
    for (const anchor of ANCHORS) {
      const pt = anchorPoint(el, anchor);
      const d = Math.hypot(point.x - pt.x, point.y - pt.y);
      if (d < closestDist) {
        closestDist = d;
        closestAnchor = anchor;
        closestPoint = pt;
      }
    }
    if (closestDist <= radius || inside) {
      const score = closestDist <= radius ? closestDist : closestDist * 0.5;
      if (!best || score < best.dist) {
        best = { target: { elementId: el.id, anchor: closestAnchor, point: closestPoint }, dist: score };
      }
    }
  }
  return best ? best.target : null;
}

/** Update any arrow/line endpoints whose `startBinding` or `endBinding` references a moved/resized element. */
export function recomputeConnectedArrows(elements: WhiteboardElement[], skipArrowId?: string): WhiteboardElement[] {
  const byId = new Map(elements.map((el) => [el.id, el]));
  let changed = false;
  const next = elements.map((el) => {
    if ((el.type !== 'arrow' && el.type !== 'line') || el.id === skipArrowId) return el;
    if (!el.startBinding && !el.endBinding) return el;
    const currentStart = el.points?.[0] ?? { x: el.x, y: el.y };
    const currentEnd = el.points?.at(-1) ?? { x: el.x + el.width, y: el.y + el.height };
    let start = currentStart;
    let end = currentEnd;
    let startBinding = el.startBinding;
    let endBinding = el.endBinding;

    if (startBinding) {
      const target = byId.get(startBinding.elementId);
      if (target) start = anchorPoint(target, startBinding.anchor);
      else startBinding = undefined;
    }
    if (endBinding) {
      const target = byId.get(endBinding.elementId);
      if (target) end = anchorPoint(target, endBinding.anchor);
      else endBinding = undefined;
    }
    if (
      start.x === currentStart.x && start.y === currentStart.y
      && end.x === currentEnd.x && end.y === currentEnd.y
      && startBinding === el.startBinding && endBinding === el.endBinding
    ) {
      return el;
    }
    changed = true;
    const box = normalizeBox(start, end, 0);
    return {
      ...el,
      ...box,
      points: [{ ...start }, { ...end }],
      startBinding,
      endBinding,
    };
  });
  return changed ? next : elements;
}

/** Guard against accidental zero-size clicks/taps that leave invisible ghost dots on the canvas. */
export function shouldCommitDrawnElement(element: WhiteboardElement, scale = 1): boolean {
  const inv = 1 / Math.max(0.25, scale);
  if (element.type === 'pen') {
    const pts = element.points ?? [];
    if (pts.length < 2) return false;
    let totalLen = 0;
    for (let i = 1; i < pts.length; i += 1) {
      totalLen += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    }
    return totalLen >= 4 * inv || Math.hypot(element.width, element.height) >= 4 * inv;
  }
  if (element.type === 'line' || element.type === 'arrow') {
    const start = element.points?.[0] ?? { x: element.x, y: element.y };
    const end = element.points?.at(-1) ?? { x: element.x + element.width, y: element.y + element.height };
    return Math.hypot(end.x - start.x, end.y - start.y) >= 8 * inv;
  }
  if (element.type === 'rect' || element.type === 'ellipse') {
    return Math.hypot(element.width, element.height) >= 8 * inv && (element.width >= 4 * inv || element.height >= 4 * inv);
  }
  return true;
}

function makeElement(
  tool: Exclude<WhiteboardElement['type'], 'image'>,
  point: Point,
  color: string,
  startBinding?: WhiteboardBinding,
): WhiteboardElement {
  const base = { id: createId(), x: point.x, y: point.y, width: 0, height: 0, color };
  if (tool === 'text') return { ...base, type: 'text', x: point.x, y: point.y - 10, width: 260, height: 96, fontSize: 18, text: '' };
  if (tool === 'sticky') return { ...base, type: 'sticky', x: point.x - 95, y: point.y - 28, width: 190, height: 150, fontSize: 15, text: '' };
  if (tool === 'pen') return { ...base, type: 'pen', points: [{ ...point }] };
  return {
    ...base,
    type: tool,
    points: tool === 'arrow' || tool === 'line' ? [{ ...point }, { ...point }] : undefined,
    ...(startBinding ? { startBinding } : {}),
  };
}

function updateDrawn(
  element: WhiteboardElement,
  rawPoint: Point,
  shift: boolean,
  endBinding?: WhiteboardBinding,
): WhiteboardElement {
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
  } else if (shift && !endBinding && (element.type === 'line' || element.type === 'arrow')) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const distance = Math.hypot(dx, dy);
    if (distance > 0) {
      const snapped = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      end = { x: start.x + Math.cos(snapped) * distance, y: start.y + Math.sin(snapped) * distance };
    }
  }
  const isConnector = element.type === 'arrow' || element.type === 'line';
  return {
    ...element,
    ...normalizeBox(start, end, 0),
    points: isConnector ? [{ ...start }, { ...end }] : element.points,
    ...(isConnector ? { endBinding } : {}),
  };
}

/** Resize any non-connector element cleanly from any of the 8 box handles. */
export function resizeElementFromHandle(
  original: WhiteboardElement,
  dir: ResizeDir,
  dx: number,
  dy: number,
  shiftKey: boolean,
): WhiteboardElement {
  const minW = original.type === 'sticky' ? 100 : original.type === 'text' ? 60 : original.type === 'image' ? 40 : MIN_SIZE;
  const minH = original.type === 'sticky' ? 64 : original.type === 'text' ? 32 : original.type === 'image' ? 40 : MIN_SIZE;
  const origBox = boxOf(original);
  const origW = Math.max(minW, origBox.width);
  const origH = Math.max(minH, origBox.height);

  let left = origBox.x;
  let right = origBox.x + origW;
  let top = origBox.y;
  let bottom = origBox.y + origH;

  const isW = dir === 'w' || dir === 'nw' || dir === 'sw';
  const isE = dir === 'e' || dir === 'ne' || dir === 'se';
  const isN = dir === 'n' || dir === 'nw' || dir === 'ne';
  const isS = dir === 's' || dir === 'sw' || dir === 'se';
  const isCorner = (isW || isE) && (isN || isS);

  if (isW) left = Math.min(right - minW, origBox.x + dx);
  if (isE) right = Math.max(left + minW, origBox.x + origW + dx);
  if (isN) top = Math.min(bottom - minH, origBox.y + dy);
  if (isS) bottom = Math.max(top + minH, origBox.y + origH + dy);

  let width = clamp(right - left, minW, MAX_SIZE);
  let height = clamp(bottom - top, minH, MAX_SIZE);

  // Preserve aspect ratio by default when corner-resizing images (or when Shift is held on shapes).
  const keepRatio = isCorner && (original.type === 'image' ? !shiftKey : shiftKey);
  if (keepRatio && origW > 0 && origH > 0) {
    const ratio = origW / origH;
    const scaleX = width / origW;
    const scaleY = height / origH;
    if (Math.abs(scaleX - 1) >= Math.abs(scaleY - 1)) {
      height = clamp(width / ratio, minH, MAX_SIZE);
      width = clamp(height * ratio, minW, MAX_SIZE);
    } else {
      width = clamp(height * ratio, minW, MAX_SIZE);
      height = clamp(width / ratio, minH, MAX_SIZE);
    }
    if (isW) left = right - width;
    if (isN) top = bottom - height;
  }

  const next: WhiteboardElement = {
    ...cloneElement(original),
    x: clamp(left, -WORLD_LIMIT, WORLD_LIMIT),
    y: clamp(top, -WORLD_LIMIT, WORLD_LIMIT),
    width: Math.round(width * 10) / 10,
    height: Math.round(height * 10) / 10,
  };

  if (original.type === 'text' && isCorner) {
    const baseFont = original.fontSize ?? 18;
    const scaleFactor = Math.sqrt((width / origW) * (height / origH));
    next.fontSize = clamp(Math.round(baseFont * scaleFactor), 10, 120);
  } else if (original.type === 'sticky' && isCorner) {
    const baseFont = original.fontSize ?? 15;
    const scaleFactor = Math.sqrt((width / origW) * (height / origH));
    next.fontSize = clamp(Math.round(baseFont * (0.5 + 0.5 * scaleFactor)), 11, 48);
  } else if (original.type === 'pen' && original.points?.length) {
    const sx = origBox.width > 0 ? width / origBox.width : 1;
    const sy = origBox.height > 0 ? height / origBox.height : 1;
    next.points = original.points.map((pt) => ({
      x: left + (pt.x - origBox.x) * sx,
      y: top + (pt.y - origBox.y) * sy,
    }));
  }

  return next;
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
  const b = srgbToLinear((value) & 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const contrastWhite = 1.05 / (lum + 0.05);
  const darkLum = 0.0097;
  const contrastDark = (lum + 0.05) / (darkLum + 0.05);
  return contrastWhite >= contrastDark ? '#ffffff' : '#191919';
}
function wrapText(text: string, width: number, fontSize: number): string[] {
  const limit = Math.max(4, Math.floor((width - 20) / (fontSize * 0.58)));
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

function WhiteboardImageShape({ element }: { element: WhiteboardElement }): React.ReactElement {
  const box = boxOf(element);
  const rawSrc = element.src ?? '';
  const resolved = useAssetUrl(rawSrc || null);
  const isAsyncAsset = rawSrc.startsWith('asset:');
  const href = rawSrc ? (isAsyncAsset ? (resolved ?? '') : (resolved ?? normalizeAssetReference(rawSrc))) : '';
  return (
    <>
      <rect {...box} rx={6} fill="transparent" pointerEvents="all" data-whiteboard-ui="true" />
      {href ? (
        <image
          href={href}
          x={box.x}
          y={box.y}
          width={Math.max(1, box.width)}
          height={Math.max(1, box.height)}
          preserveAspectRatio="none"
          pointerEvents="none"
        />
      ) : (
        <rect
          {...box}
          rx={6}
          fill="var(--surface, rgba(127,127,127,0.12))"
          stroke="var(--line-strong, rgba(127,127,127,0.35))"
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
      )}
    </>
  );
}

function ElementShape({ element, isEditing = false }: { element: WhiteboardElement; isEditing?: boolean }): React.ReactElement {
  const box = boxOf(element), color = element.color ?? DEFAULT_COLOR;
  const inkColor = element.type !== 'sticky' && color.toLowerCase() === DEFAULT_COLOR ? 'var(--text, #37352f)' : color;
  const stroke = { fill: 'none', stroke: inkColor, strokeWidth: element.type === 'pen' ? 2.5 : 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, vectorEffect: 'non-scaling-stroke' as const };
  if (element.type === 'image') {
    return <WhiteboardImageShape element={element} />;
  }
  if (element.type === 'pen') {
    const path = (element.points ?? []).map((point, index) => `${index ? 'L' : 'M'} ${finite(point.x)} ${finite(point.y)}`).join(' ');
    return (
      <>
        <path d={path} fill="none" stroke="transparent" strokeWidth={18} pointerEvents="stroke" data-whiteboard-ui="true" />
        <path d={path} {...stroke} pointerEvents="none" />
      </>
    );
  }
  const inset = element.type === 'sticky' ? 12 : 2;
  const lineStart = element.points?.[0];
  const lineEnd = element.points?.at(-1);
  const fontSize = element.fontSize ?? (element.type === 'sticky' ? 15 : 18);
  const lineHeight = Math.round(fontSize * 1.33);
  const hitBox = {
    x: box.width < 20 ? box.x - (20 - box.width) / 2 : box.x,
    y: box.height < 20 ? box.y - (20 - box.height) / 2 : box.y,
    width: Math.max(20, box.width),
    height: Math.max(20, box.height),
  };
  return (
    <>
      {element.type !== 'line' && element.type !== 'arrow' && (
        <rect {...hitBox} fill="transparent" pointerEvents="all" data-whiteboard-ui="true" />
      )}
      {element.type === 'rect' && <rect {...box} rx={6} {...stroke} pointerEvents="none" />}
      {element.type === 'ellipse' && <ellipse cx={box.x + box.width / 2} cy={box.y + box.height / 2} rx={box.width / 2} ry={box.height / 2} {...stroke} pointerEvents="none" />}
      {element.type === 'line' && lineStart && lineEnd && (
        <>
          <line x1={finite(lineStart.x)} y1={finite(lineStart.y)} x2={finite(lineEnd.x)} y2={finite(lineEnd.y)} fill="none" stroke="transparent" strokeWidth={16} pointerEvents="stroke" data-whiteboard-ui="true" />
          <line x1={finite(lineStart.x)} y1={finite(lineStart.y)} x2={finite(lineEnd.x)} y2={finite(lineEnd.y)} {...stroke} pointerEvents="none" />
        </>
      )}
      {element.type === 'arrow' && lineStart && lineEnd && (
        <>
          <line x1={finite(lineStart.x)} y1={finite(lineStart.y)} x2={finite(lineEnd.x)} y2={finite(lineEnd.y)} fill="none" stroke="transparent" strokeWidth={16} pointerEvents="stroke" data-whiteboard-ui="true" />
          <line x1={finite(lineStart.x)} y1={finite(lineStart.y)} x2={finite(lineEnd.x)} y2={finite(lineEnd.y)} {...stroke} pointerEvents="none" />
          {Math.hypot(lineEnd.x - lineStart.x, lineEnd.y - lineStart.y) >= 3 && (
            <path d={arrowHead(element)} {...stroke} pointerEvents="none" />
          )}
        </>
      )}
      {element.type === 'sticky' && (
        <>
          <rect {...box} rx={6} fill={color} pointerEvents="none" />
          <path d={`M ${box.x + box.width - 18} ${box.y} H ${box.x + box.width} V ${box.y + 18} Z`} fill="#ffffff" fillOpacity={0.28} pointerEvents="none" />
        </>
      )}
      {(element.type === 'text' || element.type === 'sticky') && !isEditing && (
        <text
          x={box.x + inset} y={box.y + (element.type === 'sticky' ? 12 : 2)}
          fontSize={fontSize} fontWeight={element.type === 'sticky' ? 500 : 400}
          fontFamily="var(--font-ui, system-ui), sans-serif" fill={element.type === 'sticky' ? readableTextColor(color) : inkColor}
          dominantBaseline="text-before-edge" pointerEvents="none"
        >
          {wrapText(element.text ?? '', box.width, fontSize).map((lineText, index) => (
            <tspan key={index} x={box.x + inset} dy={index === 0 ? 0 : lineHeight}>{lineText || ' '}</tspan>
          ))}
        </text>
      )}
    </>
  );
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

function removeElementAndClearBindings(elements: WhiteboardElement[], idToRemove: string): WhiteboardElement[] {
  return elements
    .filter((item) => item.id !== idToRemove)
    .map((item) => {
      if (item.startBinding?.elementId !== idToRemove && item.endBinding?.elementId !== idToRemove) return item;
      return {
        ...item,
        startBinding: item.startBinding?.elementId === idToRemove ? undefined : item.startBinding,
        endBinding: item.endBinding?.elementId === idToRemove ? undefined : item.endBinding,
      };
    });
}

async function measureImageDimensions(file: File): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const size = { width: bitmap.width || 300, height: bitmap.height || 200 };
      bitmap.close();
      return size;
    } catch { /* fall through */ }
  }
  const objUrl = URL.createObjectURL(file);
  try {
    return await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth || 300, height: img.naturalHeight || 200 });
      img.onerror = () => resolve({ width: 300, height: 200 });
      img.src = objUrl;
    });
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export function WhiteboardCanvas({ data, width, height, onChange }: {
  data: WhiteboardData;
  width: number;
  height: number;
  onChange: (data: WhiteboardData) => void;
}): React.ReactElement {
  const ui = useEditorUI();
  const [board, setBoard] = useState(data);
  const [tool, setTool] = useState<Tool>('select');
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<WhiteboardData | null>(null);
  const [snapFeedback, setSnapFeedback] = useState<SnapFeedback>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [view, setView] = useState<View>(data.viewport ?? { x: 0, y: 0, scale: 1 });
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [liveFrame, setLiveFrame] = useState<{ width: number; height: number } | null>(null);
  const [history, setHistory] = useState<History>({ past: [], future: [] });
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const worldRef = useRef<SVGGElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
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
  const clearPreview = useCallback((): void => { previewRef.current = null; setPreview(null); setSnapFeedback(null); }, []);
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
      if (current.original) {
        commit({ ...boardRef.current, elements: removeElementAndClearBindings(boardRef.current.elements, current.id) });
      }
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

  const insertImageFile = useCallback(async (file: File): Promise<void> => {
    if (!file.type.startsWith('image/')) {
      ui.onError('Choose an image file (PNG, JPG, WebP, GIF, or SVG).');
      return;
    }
    try {
      const [dims, src] = await Promise.all([
        measureImageDimensions(file),
        uploadAsset(file, file.type === 'image/svg+xml' || file.type === 'image/gif' ? {} : { maxDimension: 1920, mime: 'image/webp', quality: 0.86 }),
      ]);
      const bounds = svgRef.current?.getBoundingClientRect();
      const currentView = viewRef.current;
      const centerWorld: Point = bounds
        ? { x: (bounds.width / 2 - currentView.x) / currentView.scale, y: (bounds.height / 2 - currentView.y) / currentView.scale }
        : { x: 200, y: 160 };
      const maxInitialW = 320;
      const scale = dims.width > maxInitialW ? maxInitialW / dims.width : 1;
      const w = Math.max(60, Math.round(dims.width * scale));
      const h = Math.max(40, Math.round(dims.height * scale));
      const el: WhiteboardElement = {
        id: createId(),
        type: 'image',
        x: Math.round(centerWorld.x - w / 2),
        y: Math.round(centerWorld.y - h / 2),
        width: w,
        height: h,
        src,
      };
      finishEditing();
      commit({ ...boardRef.current, elements: [...boardRef.current.elements, el] });
      setSelectedId(el.id);
      setTool('select');
    } catch (error) {
      ui.onError(error instanceof Error ? error.message : String(error));
    }
  }, [commit, finishEditing, ui]);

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
    commit({ ...boardRef.current, elements: removeElementAndClearBindings(boardRef.current.elements, selectedId) });
    setSelectedId(null);
  }, [commit, selectedId]);

  const detachSelectedArrow = useCallback((): void => {
    if (!selectedId) return;
    const target = boardRef.current.elements.find((el) => el.id === selectedId);
    if (!target || (target.type !== 'arrow' && target.type !== 'line')) return;
    if (!target.startBinding && !target.endBinding) return;
    commit({
      ...boardRef.current,
      elements: boardRef.current.elements.map((el) =>
        el.id === selectedId ? { ...el, startBinding: undefined, endBinding: undefined } : el),
    });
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
      commit({ ...boardRef.current, elements: removeElementAndClearBindings(boardRef.current.elements, element.id) });
      setSelectedId(null);
      return;
    }
    if (tool === 'pan' || spaceRef.current) return;
    event.stopPropagation(); event.preventDefault();
    if (editingRef.current) { finishEditing(); return; }
    try { svgRef.current?.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
    // Moving an arrow/line moves the arrow AND any elements currently bound to its start/end!
    const movedIds = new Set<string>([element.id]);
    if (element.type === 'arrow' || element.type === 'line') {
      if (element.startBinding?.elementId) movedIds.add(element.startBinding.elementId);
      if (element.endBinding?.elementId) movedIds.add(element.endBinding.elementId);
    }
    gestureRef.current = {
      kind: 'move',
      pointerId: event.pointerId,
      start: toWorld(event.clientX, event.clientY),
      baseElements: boardRef.current.elements.map(cloneElement),
      targetId: element.id,
      movedIds,
      moved: false,
    };
    setSelectedId(element.id);
    if (element.color) setColor(element.color);
  };

  const handleResizeHandlePointerDown = (event: React.PointerEvent<SVGRectElement>, element: WhiteboardElement, dir: ResizeDir): void => {
    if (event.button !== 0) return;
    event.stopPropagation(); event.preventDefault();
    if (editingRef.current) finishEditing();
    try { svgRef.current?.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
    gestureRef.current = {
      kind: 'resize',
      pointerId: event.pointerId,
      dir,
      start: toWorld(event.clientX, event.clientY),
      baseElements: boardRef.current.elements.map(cloneElement),
      original: cloneElement(element),
      moved: false,
    };
  };

  const handleEndpointPointerDown = (event: React.PointerEvent<SVGCircleElement>, element: WhiteboardElement, end: 'start' | 'end'): void => {
    if (event.button !== 0) return;
    event.stopPropagation(); event.preventDefault();
    if (editingRef.current) finishEditing();
    try { svgRef.current?.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
    gestureRef.current = {
      kind: 'endpoint',
      pointerId: event.pointerId,
      end,
      baseElements: boardRef.current.elements.map(cloneElement),
      original: cloneElement(element),
      moved: false,
    };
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
      let startPoint = point;
      let startBinding: WhiteboardBinding | undefined;
      if (tool === 'arrow' || tool === 'line') {
        const snap = findSnapTarget(boardRef.current.elements, point, viewRef.current.scale);
        if (snap) {
          startPoint = snap.point;
          startBinding = { elementId: snap.elementId, anchor: snap.anchor };
          setSnapFeedback(snap);
        }
      }
      const element = makeElement(tool as Exclude<WhiteboardElement['type'], 'image'>, startPoint, color, startBinding);
      setSelectedId(element.id);
      showPreview({ ...boardRef.current, elements: [...boardRef.current.elements, element] });
      if (tool === 'text' || tool === 'sticky') { startEditing(element); return; }
      gestureRef.current = { kind: 'draw', pointerId: event.pointerId, base: boardRef.current, element };
    }
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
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
      const dx = point.x - gesture.start.x;
      const dy = point.y - gesture.start.y;
      const translated = gesture.baseElements.map((el) => {
        if (!gesture.movedIds.has(el.id)) return el;
        return {
          ...el,
          x: clamp(el.x + dx, -WORLD_LIMIT, WORLD_LIMIT),
          y: clamp(el.y + dy, -WORLD_LIMIT, WORLD_LIMIT),
          points: el.points?.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })),
        };
      });
      const synced = recomputeConnectedArrows(translated, gesture.targetId);
      showPreview({ ...boardRef.current, elements: synced });
      return;
    }
    if (gesture.kind === 'resize') {
      const dx = point.x - gesture.start.x;
      const dy = point.y - gesture.start.y;
      if (!gesture.moved && Math.hypot(dx, dy) < 1 / viewRef.current.scale) return;
      gesture.moved = true;
      const resized = resizeElementFromHandle(gesture.original, gesture.dir, dx, dy, event.shiftKey);
      const updated = gesture.baseElements.map((el) => (el.id === resized.id ? resized : el));
      showPreview({ ...boardRef.current, elements: recomputeConnectedArrows(updated) });
      return;
    }
    if (gesture.kind === 'endpoint') {
      gesture.moved = true;
      const otherBinding = gesture.end === 'start' ? gesture.original.endBinding : gesture.original.startBinding;
      const snap = findSnapTarget(gesture.baseElements, point, viewRef.current.scale, otherBinding?.elementId);
      setSnapFeedback(snap);
      const targetPt = snap ? snap.point : point;
      const nextBinding: WhiteboardBinding | undefined = snap ? { elementId: snap.elementId, anchor: snap.anchor } : undefined;
      const oldStart = gesture.original.points?.[0] ?? { x: gesture.original.x, y: gesture.original.y };
      const oldEnd = gesture.original.points?.at(-1) ?? { x: gesture.original.x + gesture.original.width, y: gesture.original.y + gesture.original.height };
      const nextStart = gesture.end === 'start' ? targetPt : oldStart;
      const nextEnd = gesture.end === 'end' ? targetPt : oldEnd;
      const box = normalizeBox(nextStart, nextEnd, 0);
      const updatedArrow: WhiteboardElement = {
        ...gesture.original,
        ...box,
        points: [{ ...nextStart }, { ...nextEnd }],
        startBinding: gesture.end === 'start' ? nextBinding : gesture.original.startBinding,
        endBinding: gesture.end === 'end' ? nextBinding : gesture.original.endBinding,
      };
      showPreview({
        ...boardRef.current,
        elements: gesture.baseElements.map((el) => (el.id === updatedArrow.id ? updatedArrow : el)),
      });
      return;
    }
    // Drawing gesture
    let targetPoint = point;
    let endBinding: WhiteboardBinding | undefined;
    if (gesture.element.type === 'arrow' || gesture.element.type === 'line') {
      const snap = findSnapTarget(gesture.base.elements, point, viewRef.current.scale, gesture.element.startBinding?.elementId);
      setSnapFeedback(snap);
      if (snap) {
        targetPoint = snap.point;
        endBinding = { elementId: snap.elementId, anchor: snap.anchor };
      }
    }
    gesture.element = updateDrawn(gesture.element, targetPoint, event.shiftKey, endBinding);
    showPreview({ ...gesture.base, elements: [...gesture.base.elements, gesture.element] });
  };

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>): void => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    const final = previewRef.current;
    clearPreview();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (gesture.kind === 'draw') {
      if (final && shouldCommitDrawnElement(gesture.element, viewRef.current.scale)) {
        commit(final);
      } else {
        setSelectedId(null);
      }
      return;
    }
    if (final && (gesture.kind === 'move' || gesture.kind === 'resize' || gesture.kind === 'endpoint') && gesture.moved) {
      commit(final);
    }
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
  }, [clearPreview, emit, updateView]);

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
      if (key === 'i') { event.preventDefault(); finishEditing(); imageInputRef.current?.click(); return; }
      const shortcut = TOOLS.find((item) => item.shortcut.toLowerCase() === key);
      if (shortcut) { event.preventDefault(); finishEditing(); setTool(shortcut.id); }
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea')) return;
    const files = Array.from(event.clipboardData?.files ?? []);
    let imageFile = files.find((f) => f.type.startsWith('image/'));
    if (!imageFile && event.clipboardData?.items) {
      for (const item of Array.from(event.clipboardData.items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const extracted = item.getAsFile();
          if (extracted) { imageFile = extracted; break; }
        }
      }
    }
    if (imageFile) {
      event.preventDefault();
      event.stopPropagation();
      void insertImageFile(imageFile);
    }
  };

  const displayed = preview ?? board;
  const selected = displayed.elements.find((element) => element.id === selectedId);
  const selectedBox = selected ? boxOf(selected) : null;
  const isSelectedConnector = Boolean(selected && (selected.type === 'arrow' || selected.type === 'line'));
  const isSelectedBound = Boolean(isSelectedConnector && (selected?.startBinding || selected?.endBinding));
  const selectionPadding = 6 / view.scale;
  const handleSize = 9 / view.scale;
  const endpointRadius = 6 / view.scale;
  const snapTargetEl = snapFeedback ? displayed.elements.find((el) => el.id === snapFeedback.elementId) ?? null : null;
  const frameWidth = liveFrame?.width ?? (width || 0);
  const frameHeight = liveFrame?.height ?? (height || DEFAULT_FRAME_HEIGHT);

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

  const handleCoords = (box: { x: number; y: number; width: number; height: number }, dir: ResizeDir): Point => {
    const x1 = box.x - selectionPadding;
    const x2 = box.x + box.width + selectionPadding;
    const xm = (x1 + x2) / 2;
    const y1 = box.y - selectionPadding;
    const y2 = box.y + box.height + selectionPadding;
    const ym = (y1 + y2) / 2;
    switch (dir) {
      case 'nw': return { x: x1, y: y1 };
      case 'n': return { x: xm, y: y1 };
      case 'ne': return { x: x2, y: y1 };
      case 'e': return { x: x2, y: ym };
      case 'se': return { x: x2, y: y2 };
      case 's': return { x: xm, y: y2 };
      case 'sw': return { x: x1, y: y2 };
      case 'w': return { x: x1, y: ym };
    }
  };

  return (
    <div
      className={`whiteboard${spaceHeld ? ' whiteboard-is-panning' : ''}`}
      ref={containerRef}
      contentEditable={false}
      style={{ width: frameWidth ? `${frameWidth}px` : undefined }}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={handleKeyDown}
      onPasteCapture={handlePaste}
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
          <button
            type="button"
            className="whiteboard-tool"
            aria-label="Insert image"
            title="Insert image (I)"
            onClick={(event) => { event.stopPropagation(); finishEditing(); imageInputRef.current?.click(); }}
          >
            <ImagePlus size={15} />
          </button>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/*"
            className="visually-hidden"
            aria-label="Upload whiteboard image"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void insertImageFile(file);
            }}
          />
        </div>
        <div className="whiteboard-tool-group">
          <div className="whiteboard-colors" role="group" aria-label="Color palette">{palette}
            <label className="whiteboard-color">Custom<input type="color" value={color} aria-label="Drawing color" onChange={(event) => changeColor(event.target.value)} /></label>
          </div>
          <button type="button" className="whiteboard-action" disabled={!history.past.length} {...pointerAction(undo)} title="Undo (Ctrl/Command+Z)" aria-label="Undo"><Undo2 size={14} /></button>
          <button type="button" className="whiteboard-action" disabled={!history.future.length} {...pointerAction(redo)} title="Redo (Ctrl/Command+Shift+Z)" aria-label="Redo"><Redo2 size={14} /></button>
          {selected && (selected.type === 'text' || selected.type === 'sticky') && (
            <button type="button" className="whiteboard-action" {...pointerAction(() => startEditing(selected))}>Edit text</button>
          )}
          {isSelectedBound && (
            <button type="button" className="whiteboard-action" {...pointerAction(detachSelectedArrow)} title="Detach connected endpoints" aria-label="Detach arrow">
              <Unlink2 size={14} />
            </button>
          )}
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

            {/* Active snap target highlight while connecting an arrow/line endpoint */}
            {snapTargetEl && snapFeedback && (
              <g className="whiteboard-snap-overlay" data-whiteboard-ui="true" pointerEvents="none">
                {(() => {
                  const sb = boxOf(snapTargetEl);
                  return (
                    <>
                      <rect
                        x={sb.x - 4 / view.scale} y={sb.y - 4 / view.scale}
                        width={sb.width + 8 / view.scale} height={sb.height + 8 / view.scale}
                        rx={8 / view.scale} fill="none" stroke="#2563eb" strokeWidth={1.5}
                        strokeDasharray="4 3" vectorEffect="non-scaling-stroke" opacity={0.85}
                      />
                      {ANCHORS.map((anchor) => {
                        const pt = anchorPoint(snapTargetEl, anchor);
                        const isActive = snapFeedback.anchor === anchor;
                        return (
                          <circle
                            key={anchor}
                            cx={pt.x} cy={pt.y}
                            r={(isActive ? 6 : 4) / view.scale}
                            fill={isActive ? '#2563eb' : '#ffffff'}
                            stroke="#2563eb" strokeWidth={2}
                            vectorEffect="non-scaling-stroke"
                          />
                        );
                      })}
                    </>
                  );
                })()}
              </g>
            )}

            {/* Selection box + 8-direction resize handles for shapes/text/sticky/image/pen */}
            {selected && selectedBox && !isSelectedConnector && !editing && (
              <g className="whiteboard-selection-group" data-whiteboard-ui="true">
                <rect className="whiteboard-selection" data-whiteboard-ui="true"
                  x={selectedBox.x - selectionPadding} y={selectedBox.y - selectionPadding}
                  width={selectedBox.width + selectionPadding * 2} height={selectedBox.height + selectionPadding * 2}
                  fill="none" stroke="#2563eb" strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                {tool === 'select' && RESIZE_DIRS.map(({ dir, cursor, label }) => {
                  const pt = handleCoords(selectedBox, dir);
                  const hitPad = (typeof document !== 'undefined' && document.documentElement.dataset.mobile === 'true' ? 32 : 18) / view.scale;
                  return (
                    <g key={dir} data-whiteboard-ui="true">
                      <rect
                        className="whiteboard-el-resize-handle"
                        data-wb-resize={dir}
                        data-whiteboard-ui="true"
                        role="button"
                        aria-label={label}
                        x={pt.x - hitPad / 2}
                        y={pt.y - hitPad / 2}
                        width={hitPad}
                        height={hitPad}
                        fill="transparent"
                        style={{ cursor }}
                        onPointerDown={(event) => handleResizeHandlePointerDown(event, selected, dir)}
                      />
                      <rect
                        data-whiteboard-ui="true"
                        x={pt.x - handleSize / 2}
                        y={pt.y - handleSize / 2}
                        width={handleSize}
                        height={handleSize}
                        rx={2 / view.scale}
                        fill="#ffffff"
                        stroke="#2563eb"
                        strokeWidth={1.75}
                        vectorEffect="non-scaling-stroke"
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Draggable Start/End connector handles for selected arrow/line */}
            {selected && isSelectedConnector && (
              <g className="whiteboard-connector-handles" data-whiteboard-ui="true">
                {(() => {
                  const startPt = selected.points?.[0] ?? { x: selected.x, y: selected.y };
                  const endPt = selected.points?.at(-1) ?? { x: selected.x + selected.width, y: selected.y + selected.height };
                  const endpointHitRadius = Math.max(endpointRadius, 13 / view.scale);
                  return (
                    <>
                      <circle
                        className="whiteboard-endpoint-handle"
                        data-wb-endpoint="start"
                        data-wb-bound={selected.startBinding ? 'true' : 'false'}
                        data-whiteboard-ui="true"
                        role="button"
                        aria-label={selected.startBinding ? 'Drag start point (connected)' : 'Drag start point'}
                        cx={startPt.x} cy={startPt.y} r={endpointHitRadius}
                        fill="transparent"
                        style={{ cursor: 'grab' }}
                        onPointerDown={(event) => handleEndpointPointerDown(event, selected, 'start')}
                      />
                      <circle
                        data-whiteboard-ui="true"
                        cx={startPt.x} cy={startPt.y} r={endpointRadius}
                        fill={selected.startBinding ? '#2563eb' : '#ffffff'}
                        stroke={selected.startBinding ? '#ffffff' : '#2563eb'}
                        strokeWidth={2} vectorEffect="non-scaling-stroke"
                        pointerEvents="none"
                      />
                      <circle
                        className="whiteboard-endpoint-handle"
                        data-wb-endpoint="end"
                        data-wb-bound={selected.endBinding ? 'true' : 'false'}
                        data-whiteboard-ui="true"
                        role="button"
                        aria-label={selected.endBinding ? 'Drag tip (connected)' : 'Drag tip'}
                        cx={endPt.x} cy={endPt.y} r={endpointHitRadius}
                        fill="transparent"
                        style={{ cursor: 'grab' }}
                        onPointerDown={(event) => handleEndpointPointerDown(event, selected, 'end')}
                      />
                      <circle
                        data-whiteboard-ui="true"
                        cx={endPt.x} cy={endPt.y} r={endpointRadius}
                        fill={selected.endBinding ? '#2563eb' : '#ffffff'}
                        stroke={selected.endBinding ? '#ffffff' : '#2563eb'}
                        strokeWidth={2} vectorEffect="non-scaling-stroke"
                        pointerEvents="none"
                      />
                    </>
                  );
                })()}
              </g>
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
              fontSize: `${(editing.draft.fontSize ?? (editing.draft.type === 'sticky' ? 15 : 18)) * view.scale}px`,
              lineHeight: `${Math.round((editing.draft.fontSize ?? (editing.draft.type === 'sticky' ? 15 : 18)) * 1.33) * view.scale}px`,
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
