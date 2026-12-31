import { api } from '../../api';
import { decodeDataUrlBytes, loadAssetBytes, normalizeAssetReference } from '../../assets';

const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
};

export function inferMediaFilename(rawUrl: string, name?: string, mime?: string, fallbackBase = 'image'): string {
  const cleanedName = (name ?? '').trim().replace(/[<>:"/\\|?*\u0000-\u001F]+/g, '-');
  const extFromMime = mime ? (MIME_EXTENSIONS[mime.toLowerCase().split(';')[0]!.trim()] ?? '') : '';

  if (cleanedName) {
    if (/\.[a-z0-9]{2,6}$/i.test(cleanedName)) return cleanedName;
    return extFromMime ? `${cleanedName}.${extFromMime}` : cleanedName;
  }

  if (rawUrl && !rawUrl.startsWith('asset:') && !rawUrl.startsWith('data:') && !rawUrl.startsWith('blob:')) {
    try {
      const base = typeof window !== 'undefined' && window.location?.href ? window.location.href : 'https://localhost/';
      const pathname = new URL(normalizeAssetReference(rawUrl), base).pathname;
      const last = decodeURIComponent(pathname.split('/').pop() ?? '').trim();
      const safeLast = last.replace(/[<>:"/\\|?*\u0000-\u001F]+/g, '-');
      if (safeLast && /\.[a-z0-9]{2,6}$/i.test(safeLast)) return safeLast;
      if (safeLast && extFromMime) return `${safeLast}.${extFromMime}`;
    } catch {
      // Fall back below.
    }
  }

  return extFromMime ? `${fallbackBase}.${extFromMime}` : `${fallbackBase}.png`;
}

function bytesToBlob(bytes: Uint8Array, mime: string): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: mime || 'application/octet-stream' });
}

export async function loadMediaBlob(rawUrl: string, fallbackMime = 'application/octet-stream'): Promise<{ blob: Blob; mime: string }> {
  const url = (rawUrl ?? '').trim();
  if (!url) throw new Error('No media attached.');

  if (url.startsWith('asset:') || url.startsWith('local:')) {
    const binary = await loadAssetBytes(url);
    if (!binary) throw new Error('This media is not available on this device yet.');
    const mime = binary.mime || fallbackMime;
    return { blob: bytesToBlob(binary.bytes, mime), mime };
  }

  if (url.startsWith('data:')) {
    const decoded = decodeDataUrlBytes(url);
    if (!decoded) throw new Error('The embedded media could not be decoded.');
    const mime = decoded.mime || fallbackMime;
    return { blob: bytesToBlob(decoded.bytes, mime), mime };
  }

  if (url.startsWith('blob:')) {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Could not read the media data.');
    const blob = await response.blob();
    return { blob, mime: blob.type || fallbackMime };
  }

  const resolved = normalizeAssetReference(url);
  if (/^https?:\/\//i.test(resolved)) {
    let sameOrigin = false;
    try {
      sameOrigin = typeof window !== 'undefined' && new URL(resolved).origin === window.location.origin;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) {
      throw new Error(typeof navigator !== 'undefined' && !navigator.onLine
        ? 'Cannot download remote file while offline.'
        : 'Remote links cannot be downloaded directly; use "Open in browser".');
    }
    let response: Response;
    try {
      response = await fetch(resolved);
    } catch {
      throw new Error('Could not download file; try "Open in browser".');
    }
    if (!response.ok) throw new Error(`Download failed (HTTP ${response.status}).`);
    const blob = await response.blob();
    return { blob, mime: blob.type || fallbackMime };
  }
  if (resolved.startsWith('file://')) {
    const response = await fetch(resolved);
    if (!response.ok) throw new Error(`Download failed (HTTP ${response.status}).`);
    const blob = await response.blob();
    return { blob, mime: blob.type || fallbackMime };
  }

  throw new Error('This media cannot be read.');
}

async function rasterizeImageToPng(blob: Blob | null, imgElement?: HTMLImageElement | null): Promise<{ pngBlob: Blob; pngBytes: Uint8Array }> {
  if (blob && blob.type === 'image/png') {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { pngBlob: blob, pngBytes: bytes };
  }

  // Prefer createImageBitmap when we have a decoded Blob (works reliably even for WebP/AVIF/JPEG).
  if (blob && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, bitmap.width);
        canvas.height = Math.max(1, bitmap.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable.');
        ctx.drawImage(bitmap, 0, 0);
        const pngBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('Could not encode PNG image.'))), 'image/png');
        });
        return { pngBlob, pngBytes: new Uint8Array(await pngBlob.arrayBuffer()) };
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to HTMLImageElement canvas draw.
    }
  }

  // Fallback: render from an already-loaded HTMLImageElement (or temporary Image from blob).
  const drawFromElement = async (source: HTMLImageElement): Promise<{ pngBlob: Blob; pngBytes: Uint8Array }> => {
    const width = source.naturalWidth || source.width;
    const height = source.naturalHeight || source.height;
    if (!width || !height) throw new Error('Image is not loaded yet.');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.drawImage(source, 0, 0, width, height);
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('Could not encode PNG image.'))), 'image/png');
    });
    return { pngBlob, pngBytes: new Uint8Array(await pngBlob.arrayBuffer()) };
  };

  if (blob) {
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode image.'));
        el.src = objUrl;
      });
      return await drawFromElement(img);
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  if (imgElement) {
    return drawFromElement(imgElement);
  }

  throw new Error('Image data is not available.');
}

/**
 * Copies an image to the OS clipboard as PNG so it can be pasted both inside
 * AL-Dafter and into any external desktop/mobile application.
 */
export async function copyImageToClipboard(rawUrl: string, imgElement?: HTMLImageElement | null): Promise<void> {
  let blob: Blob | null = null;
  try {
    const loaded = await loadMediaBlob(rawUrl, 'image/png');
    blob = loaded.blob;
  } catch (err) {
    if (!imgElement) throw err;
  }

  const { pngBlob, pngBytes } = await rasterizeImageToPng(blob, imgElement);

  // Desktop Electron path: write native OS clipboard bitmap directly via main process.
  if (typeof api.desktop?.copyImage === 'function') {
    const ok = await api.desktop.copyImage(pngBytes);
    if (ok) return;
  }

  // Browser / PWA / WebView path: standard Async Clipboard API.
  if (typeof navigator !== 'undefined' && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return;
  }

  throw new Error('Image clipboard is not supported in this browser.');
}

/**
 * Downloads any AL-Dafter media/image (`asset:`, `local:`, `data:`, `blob:`,
 * bundled `/covers/...`, or `http(s):`) as a real file with a clean filename.
 */
export async function downloadMediaAsset(
  rawUrl: string,
  name?: string,
  fallbackMime = 'image/png',
  imgElement?: HTMLImageElement | null,
): Promise<string> {
  const url = (rawUrl ?? '').trim();
  if (!url) throw new Error('No file attached to download.');

  let blob: Blob;
  let mime = fallbackMime;

  try {
    const loaded = await loadMediaBlob(url, fallbackMime);
    blob = loaded.blob;
    mime = loaded.mime;
  } catch (err) {
    // If a cross-origin http(s) image is already painted clean on an <img> element,
    // rasterize it locally; otherwise surface the actionable error toast instead of
    // silently launching an external browser window on Download.
    if (imgElement) {
      try {
        const png = await rasterizeImageToPng(null, imgElement);
        blob = png.pngBlob;
        mime = 'image/png';
      } catch {
        throw err;
      }
    } else {
      throw err;
    }
  }

  const fallbackBase = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'download';
  const filename = inferMediaFilename(url, name, mime, fallbackBase);
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  return filename;
}
