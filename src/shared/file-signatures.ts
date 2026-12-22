import { MAX_PREVIEW_SIZE, OPEN_IN_APP_ALLOWLIST } from './asset-limits.js';

export type DocumentFileFamily =
  | 'pdf'
  | 'word'
  | 'excel'
  | 'powerpoint'
  | 'photoshop'
  | 'illustrator'
  | 'indesign'
  | 'xd'
  | 'aftereffects'
  | 'premiere'
  | 'eps'
  | 'svg'
  | 'text'
  | 'archive'
  | 'generic';

export interface PsdHeaderInfo {
  version: 1 | 2;
  width: number;
  height: number;
  channels: number;
  depth: number;
  colorMode: string;
  estimatedRgbaBytes: number;
}

export interface DetectedFileFormat {
  family: DocumentFileFamily;
  badge: string;
  label: string;
  accent: string;
  extension: string;
  /** Whether a rich in-app viewer exists (or will exist in the Viewer Registry). */
  supportsInlineView: boolean;
  /** Default display mode on desktop vs mobile. */
  defaultDesktopMode: 'inline' | 'card' | 'compact';
  defaultMobileMode: 'card' | 'compact';
  /** Maximum safe size for in-app decoding/preview. */
  maxPreviewBytes: number;
  /** True when the extension is allowed for Desktop `shell.openPath`. */
  safeToOpenInApp: boolean;
  /** Signature-verified binary kind, when header bytes were inspected. */
  signature: 'pdf' | 'zip' | 'psd' | 'psb' | 'ole2' | 'indd' | 'eps' | 'svg' | 'unknown';
  /** Populated for Photoshop PSD/PSB files straight from the 26-byte header (zero pixel decode). */
  psdHeader?: PsdHeaderInfo;
}

const PSD_COLOR_MODES: Record<number, string> = {
  0: 'Bitmap',
  1: 'Grayscale',
  2: 'Indexed',
  3: 'RGB',
  4: 'CMYK',
  7: 'Multichannel',
  8: 'Duotone',
  9: 'Lab',
};

export function fileExtension(name: string): string {
  const clean = name.split(/[?#]/)[0]?.trim() ?? '';
  const dot = clean.lastIndexOf('.');
  if (dot < 0 || dot === clean.length - 1) return '';
  return clean.slice(dot + 1).toLowerCase();
}

export function isSafeOpenInAppExtension(name: string): boolean {
  const ext = fileExtension(name);
  return Boolean(ext) && OPEN_IN_APP_ALLOWLIST.has(ext);
}

/**
 * Inspects the leading magic bytes of a file buffer without trusting the
 * filename extension alone.
 */
export function inspectFileSignature(bytes: Uint8Array | null | undefined): {
  signature: DetectedFileFormat['signature'];
  psdHeader?: PsdHeaderInfo;
} {
  if (!bytes || bytes.byteLength < 4) return { signature: 'unknown' };

  // %PDF-
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return { signature: 'pdf' };
  }

  // 8BPS (Photoshop PSD v1 / PSB v2) — header is 26 bytes, big-endian.
  if (bytes[0] === 0x38 && bytes[1] === 0x42 && bytes[2] === 0x50 && bytes[3] === 0x53 && bytes.byteLength >= 26) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 26));
    const version = view.getUint16(4, false);
    if (version === 1 || version === 2) {
      const channels = view.getUint16(12, false);
      const height = view.getUint32(14, false);
      const width = view.getUint32(18, false);
      const depth = view.getUint16(22, false);
      const colorModeCode = view.getUint16(24, false);
      const estimatedRgbaBytes = width * height * 4;
      return {
        signature: version === 2 ? 'psb' : 'psd',
        psdHeader: {
          version,
          width,
          height,
          channels,
          depth,
          colorMode: PSD_COLOR_MODES[colorModeCode] ?? `Mode ${colorModeCode}`,
          estimatedRgbaBytes,
        },
      };
    }
  }

  // PK\x03\x04 (ZIP / OOXML / Adobe XD)
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05) && (bytes[3] === 0x04 || bytes[3] === 0x06)) {
    return { signature: 'zip' };
  }

  // Legacy Microsoft OLE2 compound document (D0 CF 11 E0 A1 B1 1A E1)
  if (
    bytes.byteLength >= 8
    && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0
    && bytes[4] === 0xa1 && bytes[5] === 0xb1 && bytes[6] === 0x1a && bytes[7] === 0xe1
  ) {
    return { signature: 'ole2' };
  }

  // Adobe InDesign GUID (06 06 ED F5 D8 1D 46 E5)
  if (
    bytes.byteLength >= 8
    && bytes[0] === 0x06 && bytes[1] === 0x06 && bytes[2] === 0xed && bytes[3] === 0xf5
    && bytes[4] === 0xd8 && bytes[5] === 0x1d && bytes[6] === 0x46 && bytes[7] === 0xe5
  ) {
    return { signature: 'indd' };
  }

  // %!PS-Adobe (EPS)
  if (bytes.byteLength >= 10 && bytes[0] === 0x25 && bytes[1] === 0x21 && bytes[2] === 0x50 && bytes[3] === 0x53) {
    return { signature: 'eps' };
  }

  // Check UTF-8 prefix for SVG (<svg or <?xml ... <svg)
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.byteLength, 512))).trimStart();
  if (/^(?:<\?xml[^>]*>\s*)?(?:<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(headText)) {
    return { signature: 'svg' };
  }

  return { signature: 'unknown' };
}

export function detectFileFormat(name: string, mime = '', headerBytes?: Uint8Array | null): DetectedFileFormat {
  const ext = fileExtension(name);
  const { signature, psdHeader } = inspectFileSignature(headerBytes);
  const safeToOpenInApp = isSafeOpenInAppExtension(name);

  // Adobe Illustrator (.ai) — often carries a PDF-compatible stream!
  if (ext === 'ai' || mime === 'application/illustrator') {
    const pdfCompatible = signature === 'pdf' || signature === 'unknown';
    return {
      family: 'illustrator',
      badge: 'Ai',
      label: 'Adobe Illustrator',
      accent: '#FF9A00',
      extension: ext || 'ai',
      supportsInlineView: pdfCompatible,
      defaultDesktopMode: pdfCompatible ? 'card' : 'compact',
      defaultMobileMode: pdfCompatible ? 'card' : 'compact',
      maxPreviewBytes: MAX_PREVIEW_SIZE.pdf,
      safeToOpenInApp,
      signature,
    };
  }

  // PDF (signature-verified OR .pdf extension/mime)
  if (signature === 'pdf' || ext === 'pdf' || mime === 'application/pdf') {
    return {
      family: 'pdf',
      badge: 'PDF',
      label: 'PDF Document',
      accent: '#E53935',
      extension: ext || 'pdf',
      supportsInlineView: true,
      defaultDesktopMode: 'inline',
      defaultMobileMode: 'card',
      maxPreviewBytes: MAX_PREVIEW_SIZE.pdf,
      safeToOpenInApp: true,
      signature,
    };
  }

  // Photoshop PSD / PSB
  if (signature === 'psd' || signature === 'psb' || ext === 'psd' || ext === 'psb' || /photoshop/i.test(mime)) {
    return {
      family: 'photoshop',
      badge: ext === 'psb' || signature === 'psb' ? 'Psb' : 'Ps',
      label: 'Adobe Photoshop',
      accent: '#31A8FF',
      extension: ext || 'psd',
      supportsInlineView: true,
      defaultDesktopMode: 'inline',
      defaultMobileMode: 'card',
      maxPreviewBytes: MAX_PREVIEW_SIZE.adobe,
      safeToOpenInApp,
      signature,
      psdHeader,
    };
  }

  // Microsoft Word (.docx / .doc / .rtf)
  if (ext === 'docx' || mime.includes('wordprocessingml')) {
    return {
      family: 'word',
      badge: 'W',
      label: 'Word Document',
      accent: '#2B579A',
      extension: 'docx',
      supportsInlineView: true,
      defaultDesktopMode: 'inline',
      defaultMobileMode: 'card',
      maxPreviewBytes: MAX_PREVIEW_SIZE.office,
      safeToOpenInApp,
      signature,
    };
  }
  if (ext === 'doc' || ext === 'rtf' || mime === 'application/msword') {
    return {
      family: 'word',
      badge: ext === 'rtf' ? 'RTF' : 'DOC',
      label: 'Word Document',
      accent: '#2B579A',
      extension: ext || 'doc',
      supportsInlineView: false,
      defaultDesktopMode: 'compact',
      defaultMobileMode: 'compact',
      maxPreviewBytes: 0,
      safeToOpenInApp,
      signature,
    };
  }

  // Microsoft Excel (.xlsx / .csv / .tsv / .xls)
  if (ext === 'xlsx' || ext === 'csv' || ext === 'tsv' || mime.includes('spreadsheetml') || mime === 'text/csv') {
    return {
      family: 'excel',
      badge: ext === 'csv' ? 'CSV' : ext === 'tsv' ? 'TSV' : 'X',
      label: ext === 'csv' || ext === 'tsv' ? 'Spreadsheet' : 'Excel Workbook',
      accent: '#217346',
      extension: ext || 'xlsx',
      supportsInlineView: true,
      defaultDesktopMode: 'inline',
      defaultMobileMode: 'card',
      maxPreviewBytes: MAX_PREVIEW_SIZE.office,
      safeToOpenInApp,
      signature,
    };
  }
  if (ext === 'xls' || mime === 'application/vnd.ms-excel') {
    return {
      family: 'excel',
      badge: 'XLS',
      label: 'Excel Workbook',
      accent: '#217346',
      extension: 'xls',
      supportsInlineView: false,
      defaultDesktopMode: 'compact',
      defaultMobileMode: 'compact',
      maxPreviewBytes: 0,
      safeToOpenInApp,
      signature,
    };
  }

  // Microsoft PowerPoint (.pptx / .ppt)
  if (ext === 'pptx' || mime.includes('presentationml')) {
    return {
      family: 'powerpoint',
      badge: 'P',
      label: 'PowerPoint Deck',
      accent: '#D24726',
      extension: 'pptx',
      supportsInlineView: true,
      defaultDesktopMode: 'inline',
      defaultMobileMode: 'card',
      maxPreviewBytes: MAX_PREVIEW_SIZE.office,
      safeToOpenInApp,
      signature,
    };
  }
  if (ext === 'ppt' || mime === 'application/vnd.ms-powerpoint') {
    return {
      family: 'powerpoint',
      badge: 'PPT',
      label: 'PowerPoint Deck',
      accent: '#D24726',
      extension: 'ppt',
      supportsInlineView: false,
      defaultDesktopMode: 'compact',
      defaultMobileMode: 'compact',
      maxPreviewBytes: 0,
      safeToOpenInApp,
      signature,
    };
  }

  // Adobe InDesign, XD, After Effects, Premiere Pro, EPS
  if (signature === 'indd' || ext === 'indd') {
    return { family: 'indesign', badge: 'Id', label: 'Adobe InDesign', accent: '#FF3366', extension: 'indd', supportsInlineView: true, defaultDesktopMode: 'inline', defaultMobileMode: 'card', maxPreviewBytes: MAX_PREVIEW_SIZE.adobe, safeToOpenInApp, signature };
  }
  if (ext === 'xd') {
    return { family: 'xd', badge: 'Xd', label: 'Adobe XD', accent: '#FF61F6', extension: 'xd', supportsInlineView: true, defaultDesktopMode: 'inline', defaultMobileMode: 'card', maxPreviewBytes: MAX_PREVIEW_SIZE.adobe, safeToOpenInApp, signature };
  }
  if (ext === 'aep') {
    return { family: 'aftereffects', badge: 'Ae', label: 'After Effects', accent: '#9999FF', extension: 'aep', supportsInlineView: false, defaultDesktopMode: 'compact', defaultMobileMode: 'compact', maxPreviewBytes: 0, safeToOpenInApp, signature };
  }
  if (ext === 'prproj') {
    return { family: 'premiere', badge: 'Pr', label: 'Premiere Pro', accent: '#9999FF', extension: 'prproj', supportsInlineView: false, defaultDesktopMode: 'compact', defaultMobileMode: 'compact', maxPreviewBytes: 0, safeToOpenInApp, signature };
  }
  if (signature === 'eps' || ext === 'eps') {
    return { family: 'eps', badge: 'EPS', label: 'EPS Vector', accent: '#FF9A00', extension: 'eps', supportsInlineView: true, defaultDesktopMode: 'card', defaultMobileMode: 'card', maxPreviewBytes: MAX_PREVIEW_SIZE.adobe, safeToOpenInApp, signature };
  }

  // SVG (rendered strictly sanitized as an image, never raw HTML/script execution)
  if (signature === 'svg' || ext === 'svg' || mime === 'image/svg+xml') {
    return { family: 'svg', badge: 'SVG', label: 'Vector Graphic', accent: '#F59E0B', extension: 'svg', supportsInlineView: true, defaultDesktopMode: 'card', defaultMobileMode: 'card', maxPreviewBytes: MAX_PREVIEW_SIZE.svg, safeToOpenInApp, signature };
  }

  if (ext === 'txt' || ext === 'md' || ext === 'markdown' || mime.startsWith('text/')) {
    return { family: 'text', badge: (ext || 'TXT').toUpperCase().slice(0, 4), label: 'Text File', accent: '#6B7280', extension: ext || 'txt', supportsInlineView: true, defaultDesktopMode: 'compact', defaultMobileMode: 'compact', maxPreviewBytes: MAX_PREVIEW_SIZE.text, safeToOpenInApp, signature };
  }

  if (signature === 'zip' || ext === 'zip' || mime === 'application/zip') {
    return { family: 'archive', badge: 'ZIP', label: 'ZIP Archive', accent: '#8B5CF6', extension: 'zip', supportsInlineView: false, defaultDesktopMode: 'compact', defaultMobileMode: 'compact', maxPreviewBytes: 0, safeToOpenInApp, signature };
  }

  return {
    family: 'generic',
    badge: (ext || 'FILE').toUpperCase().slice(0, 4),
    label: ext ? `${ext.toUpperCase()} File` : 'Attachment',
    accent: '#64748B',
    extension: ext,
    supportsInlineView: false,
    defaultDesktopMode: 'compact',
    defaultMobileMode: 'compact',
    maxPreviewBytes: 0,
    safeToOpenInApp,
    signature,
  };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
