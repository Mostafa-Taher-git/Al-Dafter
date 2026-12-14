import { lookup } from 'node:dns/promises';
import {
  cleanText, fallbackLinkPreview, isPrivateAddress, parseYouTubeId, providerForUrl, safeImageUrl, validatePreviewUrl,
  type LinkPreview,
} from '../shared/link-preview.js';

const MAX_BYTES = 256 * 1024;
const TIMEOUT_MS = 4000;
const MAX_REDIRECTS = 4;

/** Resolve a hostname and reject if ANY address is private (DNS rebinding guard). */
async function assertPublicResolution(url: URL): Promise<void> {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname) || url.hostname.includes(':')) return;
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (addresses.length === 0) throw new Error('The host could not be resolved.');
  for (const entry of addresses) {
    if (isPrivateAddress(entry.address)) throw new Error('Local and private addresses are not allowed.');
  }
}

async function readLimited(response: Response, limit = MAX_BYTES): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const slice = value.subarray(0, limit - total);
    chunks.push(slice);
    total += slice.length;
  }
  await reader.cancel().catch(() => undefined);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.length; }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

/** Fetch with manual redirects, re-validating every hop, 4s timeout and a 256 KB cap. */
async function guardedFetch(rawUrl: string): Promise<{ response: Response; finalUrl: URL } | null> {
  let current = new URL(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    validatePreviewUrl(current.href);
    await assertPublicResolution(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(current.href, {
        redirect: 'manual',
        credentials: 'omit',
        signal: controller.signal,
        headers: {
          accept: 'text/html,application/xhtml+xml,application/json;q=0.8',
          'user-agent': 'AL-Dafter-LinkPreview/1.0 (+local desktop app)',
        },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) return null;
        current = new URL(location, current);
        continue;
      }
      return { response, finalUrl: current };
    } finally {
      clearTimeout(timer);
    }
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
          const payload = JSON.parse(await readLimited(oembed.response)) as { title?: string; author_name?: string; thumbnail_url?: string };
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
    const contentType = fetched.response.headers.get('content-type') ?? '';
    if (contentType && !/text\/html|application\/xhtml|text\/plain/i.test(contentType)) return fallback;
    const html = await readLimited(fetched.response);
    if (!html.trim()) return fallback;
    if (!/text\/html|application\/xhtml/i.test(contentType) && !/^\s*(<!doctype|<html)/i.test(html.slice(0, 1024))) return fallback;
    if (!fetched.response.ok && !/<title[\s>]/i.test(html) && !/<meta\b/i.test(html.slice(0, MAX_BYTES))) return fallback;
    const metadata = extractMetadata(html, fetched.finalUrl);
    return { ...fallback, ...metadata, provider: providerForUrl(fetched.finalUrl.href), url: fetched.finalUrl.href };
  } catch {
    return fallback;
  }
}
