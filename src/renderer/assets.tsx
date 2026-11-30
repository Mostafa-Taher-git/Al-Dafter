import { useEffect, useState } from 'react';
import { api } from './api';

const CHUNK_SIZE = 24 * 1024;
const MAX_ASSET_SIZE = 16 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp',
  'audio/mpeg', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/webm',
  'video/mp4', 'video/webm', 'video/ogg',
  'application/pdf', 'text/plain', 'text/markdown', 'text/csv',
  'application/zip', 'application/octet-stream',
]);

export interface UploadAssetOptions {
  maxDimension?: number;
  mime?: string;
  quality?: number;
  onProgress?: (loaded: number, total: number) => void;
}

function bytesToBase64(bytes: Uint8Array<ArrayBuffer>): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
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

export async function uploadAsset(file: File, options: UploadAssetOptions = {}): Promise<string> {
  if (!ALLOWED_MIME.has(file.type)) throw new Error('This file type is not supported. Choose an image, audio, video, PDF, text, or ZIP file.');
  if (file.size > MAX_ASSET_SIZE * 2) throw new Error('The source file is too large. Choose a file smaller than 32 MB.');
  let bytes = new Uint8Array(await file.arrayBuffer());
  let mime = file.type;
  if (file.type.startsWith('image/') && options.maxDimension) {
    try {
      const processed = await downscaleImage(file, options.maxDimension, options.mime ?? 'image/webp', options.quality ?? 0.86);
      bytes = processed.bytes;
      mime = processed.mime;
    } catch {
      // Keep the original bytes when a platform cannot decode/downscale the image.
    }
  }
  if (bytes.byteLength > MAX_ASSET_SIZE) throw new Error('The processed asset is larger than 16 MB.');
  const id = await sha256(bytes);
  const total = Math.max(1, Math.ceil(bytes.byteLength / CHUNK_SIZE));
  for (let index = 0; index < total; index += 1) {
    const part = bytes.subarray(index * CHUNK_SIZE, Math.min(bytes.byteLength, (index + 1) * CHUNK_SIZE));
    await api.assets.putChunk({ id, mime, size: bytes.byteLength, index, chunk: bytesToBase64(part) });
    options.onProgress?.(index + 1, total);
  }
  return `asset:${id}`;
}

function normalizeAssetReference(reference: string): string {
  if (!reference.startsWith('/') || reference.startsWith('//')) return reference;
  try { return new URL(reference.slice(1), document.baseURI).toString(); } catch { return reference; }
}

export function useAssetUrl(reference: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(reference && !reference.startsWith('asset:') ? normalizeAssetReference(reference) : null);
  useEffect(() => {
    let cancelled = false;
    if (!reference?.startsWith('asset:')) {
      setUrl(reference ? normalizeAssetReference(reference) : null);
      return;
    }
    const resolve = (): void => {
      void api.assets.resolve(reference.slice('asset:'.length)).then((next) => {
        if (!cancelled) setUrl(next);
      }).catch(() => { if (!cancelled) setUrl(null); });
    };
    resolve();
    window.addEventListener('al-dafter:p2p-synced', resolve);
    window.addEventListener('al-dafter:local-mutation', resolve);
    return () => {
      cancelled = true;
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
