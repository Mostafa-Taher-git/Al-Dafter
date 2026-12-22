import type { ComponentType } from 'react';
import type { DetectedFileFormat, DocumentFileFamily } from '../../../../shared/file-signatures.js';

export type FileDisplayMode = 'compact' | 'card' | 'inline';

export type PdfHighlightColor = 'yellow' | 'blue' | 'green' | 'pink';

export interface PdfAnnotation {
  id: string;
  page: number;
  quote: string;
  note?: string;
  color: PdfHighlightColor;
  createdAt: string;
}

export interface DocumentMeta {
  pageCount?: number;
  sheetCount?: number;
  slideCount?: number;
  width?: number;
  height?: number;
  colorMode?: string;
  depth?: number;
  summary?: string;
  annotations?: PdfAnnotation[];
}

export interface DocumentViewerProps {
  blockId: string;
  assetUrl: string;
  name: string;
  mime: string;
  format: DetectedFileFormat;
  size: number;
  height: number;
  initialPage: number;
  fullscreen: boolean;
  meta: DocumentMeta;
  jumpRequest?: { page: number; nonce: number } | null;
  onPageChange: (page: number) => void;
  onMeta: (meta: DocumentMeta) => void;
  onThumbnail?: (blob: Blob) => void;
  onInsertQuoteToPage?: (quote: string, page: number, note?: string) => void;
  onCopyPageLink?: (page: number) => void;
  onError: (message: string) => void;
}

export interface DocumentViewerRegistration {
  id: string;
  families: ReadonlyArray<DocumentFileFamily>;
  load: () => Promise<{ default: ComponentType<DocumentViewerProps> }>;
}
