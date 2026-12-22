import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { DocumentFileFamily } from '../../../../shared/file-signatures.js';
import type { DocumentViewerProps, DocumentViewerRegistration } from './types';

/**
 * Modular lazy-loaded Viewer Registry.
 * Each renderer bundle is dynamically imported ONLY when a block of that family
 * actually enters Inline View or Full Screen — keeping cold startup fast and RAM flat.
 */
const REGISTRATIONS: ReadonlyArray<DocumentViewerRegistration> = [
  {
    id: 'pdf',
    families: ['pdf', 'illustrator'],
    load: () => import('./PdfDocumentViewer'),
  },
  {
    id: 'word',
    families: ['word'],
    load: () => import('./WordDocumentViewer'),
  },
  {
    id: 'excel',
    families: ['excel'],
    load: () => import('./SpreadsheetDocumentViewer'),
  },
  {
    id: 'powerpoint',
    families: ['powerpoint'],
    load: () => import('./PresentationDocumentViewer'),
  },
  {
    id: 'photoshop',
    families: ['photoshop'],
    load: () => import('./PsdDocumentViewer'),
  },
  {
    id: 'adobe-preview',
    families: ['xd', 'indesign', 'eps'],
    load: () => import('./AdobePreviewViewer'),
  },
  {
    id: 'svg',
    families: ['svg'],
    load: () => import('./SafeSvgViewer'),
  },
  {
    id: 'text',
    families: ['text'],
    load: () => import('./PlainTextViewer'),
  },
];

const lazyCache = new Map<string, LazyExoticComponent<ComponentType<DocumentViewerProps>>>();

export function resolveDocumentViewer(family: DocumentFileFamily): DocumentViewerRegistration | null {
  return REGISTRATIONS.find((entry) => entry.families.includes(family)) ?? null;
}

export function getLazyDocumentViewer(
  family: DocumentFileFamily,
): LazyExoticComponent<ComponentType<DocumentViewerProps>> | null {
  const reg = resolveDocumentViewer(family);
  if (!reg) return null;
  let cached = lazyCache.get(reg.id);
  if (!cached) {
    cached = lazy(reg.load);
    lazyCache.set(reg.id, cached);
  }
  return cached;
}

export function hasRegisteredViewer(family: DocumentFileFamily): boolean {
  return resolveDocumentViewer(family) !== null;
}
