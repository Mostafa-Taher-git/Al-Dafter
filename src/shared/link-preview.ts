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

function isPrivateIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if (![a, b, c, d].every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) return true;
  return a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127) // CGNAT 100.64.0.0/10
    || (a === 169 && b === 254) // Link-local 169.254.0.0/16
    || (a === 172 && b >= 16 && b <= 31) // RFC1918 172.16.0.0/12
    || (a === 192 && b === 0 && c === 0) // IETF Protocol Assignments 192.0.0.0/24
    || (a === 192 && b === 0 && c === 2) // TEST-NET-1
    || (a === 192 && b === 168) // RFC1918 192.168.0.0/16
    || (a === 198 && (b === 18 || b === 19)) // Benchmarking 198.18.0.0/15
    || (a === 198 && b === 51 && c === 100) // TEST-NET-2
    || (a === 203 && b === 0 && c === 113) // TEST-NET-3
    || a >= 224; // Multicast + Reserved + Broadcast (224.0.0.0/3)
}

/** Expand an IPv6 string (including dotted IPv4 suffixes) into 8 16-bit groups, or null if malformed. */
function parseIpv6Groups(raw: string): number[] | null {
  const withoutZone = raw.split('%')[0] ?? '';
  let input = withoutZone;
  // Convert trailing dotted IPv4 (e.g. ::ffff:127.0.0.1) into two hex groups.
  const lastColon = input.lastIndexOf(':');
  if (lastColon !== -1 && input.slice(lastColon + 1).includes('.')) {
    const v4Parts = input.slice(lastColon + 1).split('.').map(Number);
    if (v4Parts.length !== 4 || v4Parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const hi = ((v4Parts[0]! << 8) | v4Parts[1]!).toString(16);
    const lo = ((v4Parts[2]! << 8) | v4Parts[3]!).toString(16);
    input = `${input.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = input.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;
  const parts = [...left, ...Array.from({ length: missing }, () => '0'), ...right];
  if (parts.length !== 8) return null;
  const groups: number[] = [];
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}

/** 4 for dotted IPv4, 6 for anything containing a colon, 0 otherwise. */
function ipVersion(value: string): 0 | 4 | 6 {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) return 4;
  if (value.includes(':')) return 6;
  return 0;
}

/** True for loopback, private, link-local, mapped IPv4-in-IPv6, multicast, and unspecified addresses. */
export function isPrivateAddress(address: string): boolean {
  const value = address.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!value) return true;
  if (ipVersion(value) === 4) {
    const parts = value.split('.').map(Number);
    if (parts.length !== 4) return true;
    return isPrivateIpv4Octets(parts[0]!, parts[1]!, parts[2]!, parts[3]!);
  }
  if (value.includes(':')) {
    const groups = parseIpv6Groups(value);
    if (!groups) return true; // Fail closed on malformed IPv6 literals.
    const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [number, number, number, number, number, number, number, number];
    const isAllZeroPrefix = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
    // Unspecified :: and loopback ::1
    if (isAllZeroPrefix && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) return true;
    // IPv4-mapped IPv6 ::ffff:0:0/96 (covers both ::ffff:127.0.0.1 and WHATWG hex ::ffff:7f00:1)
    if (isAllZeroPrefix && g5 === 0xffff) {
      return isPrivateIpv4Octets((g6 >> 8) & 0xff, g6 & 0xff, (g7 >> 8) & 0xff, g7 & 0xff);
    }
    // IPv4-translated ::ffff:0:0:0/96 and IPv4-compatible ::/96
    if ((g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) || (isAllZeroPrefix && g5 === 0)) {
      return isPrivateIpv4Octets((g6 >> 8) & 0xff, g6 & 0xff, (g7 >> 8) & 0xff, g7 & 0xff);
    }
    // NAT64 well-known prefix 64:ff9b::/96 and local-use 64:ff9b:1::/48
    if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
      return isPrivateIpv4Octets((g6 >> 8) & 0xff, g6 & 0xff, (g7 >> 8) & 0xff, g7 & 0xff);
    }
    if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0x0001) return true;
    // 6to4 2002::/16 (embeds IPv4 in g1:g2)
    if (g0 === 0x2002) {
      return isPrivateIpv4Octets((g1 >> 8) & 0xff, g1 & 0xff, (g2 >> 8) & 0xff, g2 & 0xff);
    }
    // Teredo 2001::/32 (can tunnel private endpoints)
    if (g0 === 0x2001 && g1 === 0x0000) return true;
    // Documentation 2001:db8::/32
    if (g0 === 0x2001 && g1 === 0x0db8) return true;
    // Unique local fc00::/7, link-local fe80::/10, site-local fec0::/10, multicast ff00::/8
    if ((g0 & 0xfe00) === 0xfc00) return true;
    if ((g0 & 0xffc0) === 0xfe80) return true;
    if ((g0 & 0xffc0) === 0xfec0) return true;
    if ((g0 & 0xff00) === 0xff00) return true;
    // Discard-only 100::/64
    if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true;
    return false;
  }
  return false;
}

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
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
