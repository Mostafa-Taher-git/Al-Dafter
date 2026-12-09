import { isIP } from 'node:net';

/** Metadata resolved for a pasted URL. Shared by main, the browser fallback and tests. */
export interface LinkPreview {
  url: string;
  title: string;
  site: string;
  description: string;
  image: string | null;
  icon: string | null;
  provider: 'youtube' | 'vimeo' | 'loom' | 'web';
  author: string;
}

const PRIVATE_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];

/** 4 for dotted IPv4, 6 for anything containing a colon, 0 otherwise. */
function ipVersion(value: string): 0 | 4 | 6 {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) return 4;
  if (value.includes(':')) return 6;
  return 0;
}

/** True for loopback, private, link-local and unspecified IPv4/IPv6 addresses. */
export function isPrivateAddress(address: string): boolean {
  const value = address.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!value) return true;
  if (value === '::1' || value === '::' || value === '0.0.0.0') return true;
  if (value.startsWith('fe80:') || value.startsWith('fc') || value.startsWith('fd')) return true;
  const v4 = value.startsWith('::ffff:') ? value.slice('::ffff:'.length) : value;
  if (ipVersion(v4) !== 4) return false;
  const parts = v4.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  return a === 0 || a === 10 || a === 127
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 100 && b >= 64 && b <= 127);
}

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost') return true;
  if (PRIVATE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  if (ipVersion(host) !== 0 && isPrivateAddress(host)) return true;
  return false;
}

/** Validate a URL before any DNS lookup or fetch. Throws with a clean message. */
export function validatePreviewUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Enter a valid http(s) URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only http and https links can be previewed.');
  if (url.username || url.password) throw new Error('Links with credentials are not allowed.');
  if (isBlockedHostname(url.hostname)) throw new Error('Local and private addresses are not allowed.');
  return url;
}

export function parseYouTubeId(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (host === 'youtu.be') return url.pathname.split('/').filter(Boolean)[0] ?? null;
  if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
    return url.searchParams.get('v') ?? url.pathname.match(/\/(?:embed|shorts|live)\/([^/?#]+)/)?.[1] ?? null;
  }
  return null;
}

export function providerForUrl(raw: string): LinkPreview['provider'] {
  if (parseYouTubeId(raw)) return 'youtube';
  try {
    const host = new URL(raw).hostname.toLowerCase();
    if (host === 'vimeo.com' || host.endsWith('.vimeo.com')) return 'vimeo';
    if (host === 'loom.com' || host.endsWith('.loom.com')) return 'loom';
  } catch { /* fall through */ }
  return 'web';
}

/** Deterministic offline fallback: a clean hostname/path card with no errors. */
export function fallbackLinkPreview(raw: string): LinkPreview {
  let url = raw;
  let site = '';
  let path = '';
  try {
    const parsed = new URL(raw);
    url = parsed.href;
    site = parsed.hostname.replace(/^www\./, '');
    path = decodeURIComponent(parsed.pathname).replace(/\/$/, '');
  } catch {
    site = raw.replace(/^https?:\/\//i, '').split('/')[0] ?? raw;
  }
  const title = `${site}${path && path !== '/' ? path : ''}` || raw;
  const youtubeId = parseYouTubeId(url);
  return {
    url,
    title,
    site,
    description: '',
    image: youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg` : null,
    icon: null,
    provider: providerForUrl(url),
    author: '',
  };
}

/** Keep only a plain http(s) image URL, stripped of markup. */
export function safeImageUrl(value: string | null | undefined, base?: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim(), base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** Collapse HTML/entities to one clean line of plain text. */
export function cleanText(value: string | null | undefined, max = 300): string {
  if (!value) return '';
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#3?9;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
