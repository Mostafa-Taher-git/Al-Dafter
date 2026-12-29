import { useEffect, useState } from 'react';
import {
  ALLOWED_ASSET_MIME, ASSET_CHUNK_BYTES, MAX_ATTACHMENT_SIZE, OPEN_IN_APP_ALLOWLIST,
} from '../shared/asset-limits.js';
import { fileExtension } from '../shared/file-signatures.js';
import { api } from './api';

export interface UploadAssetOptions {
  maxDimension?: number;
  mime?: string;
  quality?: number;
  onProgress?: (loaded: number, total: number) => void;
}

const EXTENSION_MIME_FALLBACK: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  rtf: 'application/rtf',
  psd: 'image/vnd.adobe.photoshop',
  psb: 'image/vnd.adobe.photoshop',
  ai: 'application/illustrator',
  indd: 'application/x-indesign',
  xd: 'application/octet-stream',
  eps: 'application/postscript',
  aep: 'application/octet-stream',
  prproj: 'application/octet-stream',
  svg: 'image/svg+xml',
  zip: 'application/zip',
};

function resolveUploadMime(file: File): string | null {
  if (file.type && ALLOWED_ASSET_MIME.has(file.type)) return file.type;
  const ext = fileExtension(file.name);
  if (ext && OPEN_IN_APP_ALLOWLIST.has(ext)) {
    return EXTENSION_MIME_FALLBACK[ext] ?? (file.type || 'application/octet-stream');
  }
  return null;
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function downscaleImage(file: File, maxDimension: number, mime: string, quality: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: string }> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image processing is not available on this device.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error('The image could not be processed.')), mime, quality);
    });
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type || mime };
  } finally {
    bitmap.close();
  }
}

export async function uploadBytesAsset(bytes: Uint8Array<ArrayBuffer>, mime: string, onProgress?: (loaded: number, total: number) => void): Promise<string> {
  if (bytes.byteLength > MAX_ATTACHMENT_SIZE) {
    throw new Error(`Attachments must be ${Math.round(MAX_ATTACHMENT_SIZE / (1024 * 1024))} MB or smaller.`);
  }
  const id = await sha256(bytes);
  const total = Math.max(1, Math.ceil(bytes.byteLength / ASSET_CHUNK_BYTES));
  const concurrency = Math.min(6, total);
  let nextIndex = 0;
  let completed = 0;
  const worker = async (): Promise<void> => {
    while (true) {
      const index = nextIndex;
      if (index >= total) return;
      nextIndex += 1;
      const part = bytes.subarray(index * ASSET_CHUNK_BYTES, Math.min(bytes.byteLength, (index + 1) * ASSET_CHUNK_BYTES));
      await api.assets.putChunk({ id, mime, size: bytes.byteLength, index, chunk: part });
      completed += 1;
      onProgress?.(completed, total);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return `asset:${id}`;
}

export async function uploadAsset(file: File, options: UploadAssetOptions = {}): Promise<string> {
  const resolvedMime = resolveUploadMime(file);
  if (!resolvedMime) {
    throw new Error('This file type is not supported. Choose a PDF, Office, Adobe, image, audio, video, text, or ZIP file.');
  }
  const maxSource = options.maxDimension ? MAX_ATTACHMENT_SIZE * 2 : MAX_ATTACHMENT_SIZE;
  if (file.size > maxSource) {
    throw new Error(`The source file is too large. Choose a file smaller than ${Math.round(maxSource / (1024 * 1024))} MB.`);
  }
  let bytes = new Uint8Array(await file.arrayBuffer());
  let mime = resolvedMime;
  if (mime.startsWith('image/') && mime !== 'image/svg+xml' && mime !== 'image/vnd.adobe.photoshop' && options.maxDimension) {
    try {
      const processed = await downscaleImage(file, options.maxDimension, options.mime ?? 'image/webp', options.quality ?? 0.86);
      bytes = processed.bytes;
      mime = processed.mime;
    } catch {
      // Keep the original bytes when a platform cannot decode/downscale the image.
    }
  }
  return uploadBytesAsset(bytes, mime, options.onProgress);
}

/**
 * Remaps legacy pre-v0.23.0 bundled cover paths (`/covers/notion-gallery/...`,
 * `/covers/notion/...`) to their current first-party locations so existing
 * vaults continue rendering saved page covers without rewriting stored data.
 */
export function normalizeBundledCoverPath(reference: string): string {
  if (reference.startsWith('/covers/notion-gallery/')) {
    return `/covers/gallery/${reference.slice('/covers/notion-gallery/'.length)}`;
  }
  if (reference.startsWith('/covers/notion/')) {
    return `/covers/space/${reference.slice('/covers/notion/'.length)}`;
  }
  return reference;
}

export function normalizeAssetReference(reference: string): string {
  const normalized = normalizeBundledCoverPath(reference);
  if (!normalized.startsWith('/') || normalized.startsWith('//')) return normalized;
  try { return new URL(normalized.slice(1), document.baseURI).toString(); } catch { return normalized; }
}

/** Decode a `data:` URI inline without calling `fetch()` (which CSP `connect-src` blocks). */
export function decodeDataUrlBytes(reference: string): { mime: string; size: number; bytes: Uint8Array } | null {
  if (!reference.startsWith('data:')) return null;
  const comma = reference.indexOf(',');
  if (comma < 5) return null;
  const header = reference.slice(5, comma);
  const payload = reference.slice(comma + 1);
  const isBase64 = /;base64$/i.test(header);
  const mimeRaw = header.replace(/;base64$/i, '').split(';')[0]?.trim() || 'application/octet-stream';
  try {
    if (isBase64) {
      const cleaned = payload.replace(/\s+/g, '');
      const binary = atob(cleaned);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return { mime: mimeRaw, size: bytes.byteLength, bytes };
    }
    const decoded = decodeURIComponent(payload);
    const bytes = new TextEncoder().encode(decoded);
    return { mime: mimeRaw, size: bytes.byteLength, bytes };
  } catch {
    return null;
  }
}

export async function loadAssetBytes(reference: string): Promise<{ mime: string; size: number; bytes: Uint8Array; partial?: boolean } | null> {
  if (!reference) return null;
  if (reference.startsWith('local:')) {
    const localPath = reference.slice('local:'.length);
    if (typeof api.assets.readLocalFile !== 'function') return null;
    const result = await api.assets.readLocalFile(localPath);
    if (!result || !result.exists) return null;
    return { mime: 'application/octet-stream', size: result.size, bytes: result.bytes, partial: result.partial };
  }
  if (reference.startsWith('asset:')) {
    const id = reference.slice('asset:'.length);
    if (typeof api.assets.getBytes === 'function') {
      const result = await api.assets.getBytes(id);
      if (result) return result;
    }
    const dataUrl = await api.assets.resolve(id);
    const inlineDecoded = decodeDataUrlBytes(dataUrl);
    if (inlineDecoded) return inlineDecoded;
    const response = await fetch(dataUrl);
    const buffer = await response.arrayBuffer();
    return { mime: response.headers.get('content-type') || 'application/octet-stream', size: buffer.byteLength, bytes: new Uint8Array(buffer) };
  }
  if (reference.startsWith('data:')) {
    return decodeDataUrlBytes(reference);
  }
  if (reference.startsWith('blob:')) {
    const response = await fetch(reference);
    const buffer = await response.arrayBuffer();
    return { mime: response.headers.get('content-type') || 'application/octet-stream', size: buffer.byteLength, bytes: new Uint8Array(buffer) };
  }
  return null;
}

export function useAssetUrl(reference: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(reference && !reference.startsWith('asset:') ? normalizeAssetReference(reference) : null);
  useEffect(() => {
    let cancelled = false;
    let createdBlobUrl: string | null = null;
    if (!reference?.startsWith('asset:')) {
      setUrl(reference ? normalizeAssetReference(reference) : null);
      return;
    }
    const resolve = (): void => {
      const id = reference.slice('asset:'.length);
      const loadPromise = typeof api.assets.getBytes === 'function'
        ? api.assets.getBytes(id).then((binary) => {
          if (!binary) return null;
          const copy = new Uint8Array(binary.bytes.byteLength);
          copy.set(binary.bytes);
          const nextUrl = URL.createObjectURL(new Blob([copy], { type: binary.mime || 'application/octet-stream' }));
          if (cancelled) { URL.revokeObjectURL(nextUrl); return null; }
          if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
          createdBlobUrl = nextUrl;
          return nextUrl;
        })
        : api.assets.resolve(id);
      void loadPromise.then((next) => {
        if (!cancelled) setUrl(next);
      }).catch(() => { if (!cancelled) setUrl(null); });
    };
    resolve();
    window.addEventListener('al-dafter:p2p-synced', resolve);
    window.addEventListener('al-dafter:local-mutation', resolve);
    return () => {
      cancelled = true;
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
      window.removeEventListener('al-dafter:p2p-synced', resolve);
      window.removeEventListener('al-dafter:local-mutation', resolve);
    };
  }, [reference]);
  return url;
}

export function AssetImage({ reference, alt = '', ...props }: React.ImgHTMLAttributes<HTMLImageElement> & { reference: string | null | undefined }): React.ReactElement {
  const url = useAssetUrl(reference);
  if (!url) return <span className="asset-image-loading" role="status" aria-label="Loading local asset" />;
  return <img {...props} src={url} alt={alt} />;
}
