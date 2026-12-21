import type { ComponentType } from 'react';
import type { DetectedFileFormat, DocumentFileFamily } from '../../../../shared/file-signatures.js';

export type FileDisplayMode = 'compact' | 'card' | 'inline';

export interface DocumentMeta {
  pageCount?: number;
  sheetCount?: number;
  slideCount?: number;
  width?: number;
  height?: number;
  colorMode?: string;
  depth?: number;
  summary?: string;
}

export interface DocumentViewerProps {
  assetUrl: string;
  name: string;
  mime: string;
  format: DetectedFileFormat;
  size: number;
  height: number;
  initialPage: number;
  fullscreen: boolean;
  onPageChange: (page: number) => void;
  onMeta: (meta: DocumentMeta) => void;
  onThumbnail?: (blob: Blob) => void;
  onError: (message: string) => void;
}

export interface DocumentViewerRegistration {
  id: string;
  families: ReadonlyArray<DocumentFileFamily>;
  load: () => Promise<{ default: ComponentType<DocumentViewerProps> }>;
}
