/**
 * Single source of truth for asset storage, preview, and P2P sync limits
 * across SQLite (Desktop), IndexedDB (Mobile/PWA), CRDT sync, and Renderer.
 */

/** Binary chunk size (64 KiB). Legacy 24 KiB chunks remain fully readable. */
export const ASSET_CHUNK_BYTES = 64 * 1024;

/** Maximum Base64 character length for a single 64 KiB chunk (plus padding). */
export const ASSET_CHUNK_BASE64_MAX = 87_388;

/** Maximum local attachment size stored inside SQLite / IndexedDB (100 MiB). */
export const MAX_ATTACHMENT_SIZE = 100 * 1024 * 1024;

/** Maximum chunk count for a local attachment (2,048 × 64 KiB = 128 MiB cap). */
export const MAX_ATTACHMENT_CHUNKS = 2_048;

/** Maximum asset size automatically synced through Yjs/WebRTC P2P CRDT (16 MiB). */
export const MAX_AUTO_SYNC_SIZE = 16 * 1024 * 1024;

/** Maximum chunk count accepted inside a P2P CRDT workspace snapshot. */
export const MAX_SYNC_CHUNKS = 1_024;

/** Maximum size for a custom uploaded ringtone (512 KiB) so vaults & P2P sync stay fast. */
export const MAX_RINGTONE_SIZE = 512 * 1024;

/** Maximum number of custom workspace ringtones. */
export const MAX_CUSTOM_RINGTONES = 20;

/** Allowed audio MIME types for custom workspace ringtones. */
export const ALLOWED_RINGTONE_MIME = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/webm',
]);

/** Allowed audio file extensions for custom workspace ringtones. */
export const ALLOWED_RINGTONE_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'webm']);

/** Safe per-family interactive preview ceilings to prevent OOM on desktop/mobile. */
export const MAX_PREVIEW_SIZE = {
  pdf: 64 * 1024 * 1024,
  office: 32 * 1024 * 1024,
  adobe: 80 * 1024 * 1024,
  svg: 4 * 1024 * 1024,
  text: 4 * 1024 * 1024,
} as const;

/**
 * Strict allowlist of non-executable document/media/creative extensions allowed
 * for Desktop `shell.openPath`. Scripts, installers, executables, and HTML are
 * permanently forbidden.
 */
export const OPEN_IN_APP_ALLOWLIST = new Set([
  // Documents
  'pdf', 'txt', 'md', 'markdown', 'csv', 'tsv', 'rtf', 'epub',
  // Microsoft Office
  'docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt',
  // Adobe Creative
  'psd', 'psb', 'ai', 'indd', 'xd', 'eps', 'aep', 'prproj', 'xmp',
  // Images / Media
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'svg',
  'mp3', 'wav', 'ogg', 'm4a', 'mp4', 'webm', 'mov',
  // Archives (data only)
  'zip',
]);

/** Allowed MIME types for uploadAsset (extensions are also inspected via magic bytes). */
export const ALLOWED_ASSET_MIME = new Set([
  // Media
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml', 'image/bmp', 'image/tiff',
  'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/webm',
  'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime',
  // Documents & text
  'application/pdf', 'text/plain', 'text/markdown', 'text/csv', 'text/tab-separated-values', 'application/rtf', 'text/rtf',
  // Microsoft Office
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  // Adobe Creative
  'image/vnd.adobe.photoshop', 'application/x-photoshop', 'application/photoshop',
  'application/postscript', 'application/illustrator',
  'application/x-indesign',
  // Archives & generic binary (browsers often send empty or octet-stream for .psd/.ai/.xd/.indd)
  'application/zip', 'application/x-zip-compressed', 'application/octet-stream',
]);
