import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import {
  cleanText, fallbackLinkPreview, isPrivateAddress, parseYouTubeId, providerForUrl, safeImageUrl, validatePreviewUrl,
  type LinkPreview,
} from '../shared/link-preview.js';

const MAX_BYTES = 256 * 1024;
const TIMEOUT_MS = 4000;
const MAX_REDIRECTS = 4;

/** Node net.BlockList mirror of all non-public IPv4 and IPv6 ranges. */
const PRIVATE_BLOCKLIST = (() => {
  const list = new BlockList();
  // IPv4 non-public ranges
  list.addSubnet('0.0.0.0', 8, 'ipv4');
  list.addSubnet('10.0.0.0', 8, 'ipv4');
  list.addSubnet('100.64.0.0', 10, 'ipv4');
  list.addSubnet('127.0.0.0', 8, 'ipv4');
  list.addSubnet('169.254.0.0', 16, 'ipv4');
  list.addSubnet('172.16.0.0', 12, 'ipv4');
  list.addSubnet('192.0.0.0', 24, 'ipv4');
  list.addSubnet('192.0.2.0', 24, 'ipv4');
  list.addSubnet('192.168.0.0', 16, 'ipv4');
  list.addSubnet('198.18.0.0', 15, 'ipv4');
  list.addSubnet('198.51.100.0', 24, 'ipv4');
  list.addSubnet('203.0.113.0', 24, 'ipv4');
  list.addSubnet('224.0.0.0', 4, 'ipv4');
  list.addSubnet('240.0.0.0', 4, 'ipv4');
  // IPv6 non-public ranges (including IPv4-mapped ::ffff:0:0/96 handled separately with IPv4 check)
  list.addAddress('::', 'ipv6');
  list.addAddress('::1', 'ipv6');
  list.addSubnet('100::', 64, 'ipv6');
  list.addSubnet('2001:db8::', 32, 'ipv6');
  list.addSubnet('fc00::', 7, 'ipv6');
  list.addSubnet('fe80::', 10, 'ipv6');
  list.addSubnet('fec0::', 10, 'ipv6');
  list.addSubnet('ff00::', 8, 'ipv6');
  return list;
})();

export function isBlockedIpAddress(address: string): boolean {
  const clean = address.trim().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (isPrivateAddress(clean)) return true;
  const family = isIP(clean);
  if (family === 4) return PRIVATE_BLOCKLIST.check(clean, 'ipv4');
  if (family === 6) return PRIVATE_BLOCKLIST.check(clean, 'ipv6');
  return true;
}

interface ResolvedTarget {
  address: string;
  family: 4 | 6;
}

/** Resolve once and reject if ANY address is private/blocked; return the exact validated IP to connect to. */
export async function resolveAndValidateTarget(url: URL): Promise<ResolvedTarget> {
  const rawHost = url.hostname.replace(/^\[|\]$/g, '');
  const literalFamily = isIP(rawHost);
  if (literalFamily === 4 || literalFamily === 6) {
    if (isBlockedIpAddress(rawHost)) throw new Error('Local and private addresses are not allowed.');
    return { address: rawHost, family: literalFamily };
  }
  const addresses = await lookup(rawHost, { all: true, verbatim: true });
  if (addresses.length === 0) throw new Error('The host could not be resolved.');
  for (const entry of addresses) {
    if (isBlockedIpAddress(entry.address)) throw new Error('Local and private addresses are not allowed.');
  }
  const chosen = addresses[0]!;
  return { address: chosen.address, family: chosen.family === 6 ? 6 : 4 };
}

interface GuardedResponse {
  ok: boolean;
  status: number;
  contentType: string;
  location: string | null;
  body: string;
}

/** Connect directly to the already-validated IP (prevents DNS rebinding TOCTOU) with strict size & timeout caps. */
function requestPinned(url: URL, target: ResolvedTarget): Promise<GuardedResponse> {
  return new Promise((resolve, reject) => {
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;
    const port = url.port ? Number(url.port) : isHttps ? 443 : 80;
    const path = `${url.pathname || '/'}${url.search || ''}`;
    const hostHeader = url.port ? `${url.hostname}:${url.port}` : url.hostname;
    let settled = false;
    const finishError = (error: Error): void => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    const pinnedLookup: NonNullable<http.RequestOptions['lookup']> = (_hostname, options, callback) => {
      if (typeof options === 'object' && options && options.all) {
        callback(null, [{ address: target.address, family: target.family }]);
      } else {
        callback(null, target.address, target.family);
      }
    };

    const req = transport.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port,
      path,
      method: 'GET',
      lookup: pinnedLookup,
      ...(isHttps ? { servername: url.hostname.replace(/^\[|\]$/g, '') } : {}),
      headers: {
        host: hostHeader,
        accept: 'text/html,application/xhtml+xml,application/json;q=0.8',
        'accept-encoding': 'identity',
        'user-agent': 'AL-Dafter-LinkPreview/1.0 (+local desktop app)',
      },
      timeout: TIMEOUT_MS,
    }, (res) => {
      const status = res.statusCode ?? 0;
      const contentType = String(res.headers['content-type'] ?? '');
      const rawLocation = res.headers.location;
      const location = Array.isArray(rawLocation) ? rawLocation[0] ?? null : rawLocation ?? null;
      if ([301, 302, 303, 307, 308].includes(status)) {
        res.resume();
        if (!settled) {
          settled = true;
          resolve({ ok: false, status, contentType, location, body: '' });
        }
        return;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      let doneReading = false;
      const complete = (): void => {
        if (settled || doneReading) return;
        doneReading = true;
        settled = true;
        const body = Buffer.concat(chunks, total).toString('utf8');
        resolve({ ok: status >= 200 && status < 300, status, contentType, location: null, body });
      };
      res.on('data', (chunk: Buffer) => {
        if (doneReading) return;
        const remaining = MAX_BYTES - total;
        if (remaining <= 0) {
          res.destroy();
          complete();
          return;
        }
        const slice = chunk.byteLength > remaining ? chunk.subarray(0, remaining) : chunk;
        chunks.push(slice);
        total += slice.byteLength;
        if (total >= MAX_BYTES) {
          res.destroy();
          complete();
        }
      });
      res.on('end', complete);
      res.on('close', complete);
      res.on('error', (error) => finishError(error));
    });

    req.on('timeout', () => {
      req.destroy(new Error('The link preview request timed out.'));
    });
    req.on('error', (error) => finishError(error));
    req.end();
  });
}

/** Fetch with manual redirects, re-validating every hop and connecting ONLY to the validated IP. */
export async function guardedFetch(rawUrl: string): Promise<{ response: GuardedResponse; finalUrl: URL } | null> {
  let current = new URL(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    validatePreviewUrl(current.href);
    const target = await resolveAndValidateTarget(current);
    const response = await requestPinned(current, target);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (!response.location) return null;
      current = new URL(response.location, current);
      continue;
    }
    return { response, finalUrl: current };
  }
  return null;
}

interface MetaTag { key: string; content: string }

/** Decode the entities sites routinely leave in meta URLs/titles (&amp; in og:image query strings). */
export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#0?39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function metaTags(html: string): Map<string, string> {
  const output = new Map<string, string>();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const attributes: MetaTag[] = [];
    for (const attribute of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
      attributes.push({ key: attribute[1]!.toLowerCase(), content: decodeHtmlEntities(attribute[3] ?? attribute[4] ?? attribute[5] ?? '') });
    }
    const key = attributes.find((attribute) => attribute.key === 'property' || attribute.key === 'name')?.content.toLowerCase();
    const content = attributes.find((attribute) => attribute.key === 'content')?.content;
    if (key && content !== undefined && !output.has(key)) output.set(key, content);
  }
  return output;
}

export function extractMetadata(html: string, url: URL): Partial<LinkPreview> {
  const meta = metaTags(html);
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
  const title = cleanText(meta.get('og:title') ?? meta.get('twitter:title') ?? titleTag, 300);
  const description = cleanText(meta.get('og:description') ?? meta.get('twitter:description') ?? meta.get('description'), 600);
  const image = safeImageUrl(meta.get('og:image') ?? meta.get('twitter:image'), url.href);
  const site = cleanText(meta.get('og:site_name') ?? url.hostname.replace(/^www\./, ''), 120);
  const iconHref = /<link\b[^>]*rel=["'][^"']*icon[^"']*["'][^>]*href=["']([^"']+)["']/i.exec(html)?.[1]
    ?? /<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["'][^"']*icon[^"']*["']/i.exec(html)?.[1]
    ?? '';
  return {
    title: title || site || url.href,
    description,
    image,
    site,
    icon: safeImageUrl(iconHref, url.href),
    author: cleanText(meta.get('author') ?? meta.get('article:author'), 120),
  };
}

/**
 * Resolve metadata for a pasted URL. Never throws: offline, blocked or
 * malformed links return a deterministic fallback with no console noise.
 */
export async function fetchLinkPreview(raw: string): Promise<LinkPreview> {
  const fallback = fallbackLinkPreview(raw);
  try {
    const url = validatePreviewUrl(raw);
    const youtubeId = parseYouTubeId(url.href);
    if (youtubeId) {
      const thumbnail = `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
      try {
        const oembed = await guardedFetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url.href)}&format=json`);
        if (oembed?.response.ok) {
          const payload = JSON.parse(oembed.response.body) as { title?: string; author_name?: string; thumbnail_url?: string };
          return {
            ...fallback,
            provider: 'youtube',
            site: 'YouTube',
            author: cleanText(payload.author_name, 120),
            title: cleanText(payload.title, 300) || fallback.title,
            image: safeImageUrl(payload.thumbnail_url) ?? thumbnail,
            icon: '▶',
          };
        }
      } catch {
        // Offline or blocked oEmbed: the deterministic thumbnail still renders.
      }
      return { ...fallback, provider: 'youtube', site: 'YouTube', image: fallback.image ?? thumbnail, icon: '▶' };
    }
    const fetched = await guardedFetch(url.href);
    if (!fetched) return fallback;
    // Parse HTML even on error statuses (404/403 pages still carry a real
    // title/og tags); non-HTML payloads and empty bodies keep the fallback.
    const contentType = fetched.response.contentType;
    if (contentType && !/text\/html|application\/xhtml|text\/plain/i.test(contentType)) return fallback;
    const html = fetched.response.body;
    if (!html.trim()) return fallback;
    if (!/text\/html|application\/xhtml/i.test(contentType) && !/^\s*(<!doctype|<html)/i.test(html.slice(0, 1024))) return fallback;
    if (!fetched.response.ok && !/<title[\s>]/i.test(html) && !/<meta\b/i.test(html.slice(0, MAX_BYTES))) return fallback;
    const metadata = extractMetadata(html, fetched.finalUrl);
    return { ...fallback, ...metadata, provider: providerForUrl(fetched.finalUrl.href), url: fetched.finalUrl.href };
  } catch {
    return fallback;
  }
}
