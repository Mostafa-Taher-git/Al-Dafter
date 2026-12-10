const LOOM_SHARE = /^https?:\/\/(?:www\.)?loom\.com\/(?:share|embed)\/([A-Za-z0-9_-]+)/;

export function loomEmbedUrl(url: string): string | null {
  const match = url.trim().match(LOOM_SHARE);
  return match ? `https://www.loom.com/embed/${match[1]}` : null;
}

export function mapEmbedUrl(url: string): string | null {
  let parsed: URL;
  try { parsed = new URL(url.trim()); } catch { return null; }
  const host = parsed.hostname;
  const isGoogleMaps = host === 'maps.google.com' || (/(^|\.)google\.[a-z.]+$/.test(host) && parsed.pathname.startsWith('/maps'));
  if (!isGoogleMaps) return null;
  const query = parsed.searchParams.get('query') ?? parsed.searchParams.get('q');
  if (query) return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=14&output=embed`;
  const path = parsed.pathname;
  if (path.startsWith('/maps/search/')) return `https://maps.google.com/maps?q=${encodeURIComponent(decodeURIComponent(path.slice('/maps/search/'.length)))}&z=14&output=embed`;
  if (path.startsWith('/maps/place/')) return `https://maps.google.com/maps?q=${encodeURIComponent(decodeURIComponent(path.slice('/maps/place/'.length).split('/')[0] ?? '').replace(/\+/g, ' '))}&z=14&output=embed`;
  if (path.startsWith('/maps/@')) return `https://maps.google.com/maps?q=${encodeURIComponent(decodeURIComponent(path.slice('/maps/@'.length).split(',').slice(0, 2).join(',')))}&z=14&output=embed`;
  return null;
}

export function miroEmbedUrl(url: string): string | null {
  const match = url.trim().match(/^https?:\/\/(?:www\.)?miro\.com\/(?:app\/live-embed|app\/board|board)\/([A-Za-z0-9_-]+)/);
  return match ? `https://miro.com/app/live-embed/${match[1]}` : null;
}

export function typeformEmbedUrl(url: string): string | null {
  const trimmed = url.trim();
  return /^https?:\/\/form\.typeform\.com\/to\/[A-Za-z0-9]+/.test(trimmed) ? trimmed : null;
}

export function codepenEmbedUrl(url: string): string | null {
  const match = url.trim().match(/^https?:\/\/codepen\.io\/([^/]+)\/(?:pen|embed)\/([A-Za-z0-9]+)/);
  return match ? `https://codepen.io/${match[1]}/embed/${match[2]}?default-tab=html%2Cresult` : null;
}

export function figmaEmbedUrl(url: string): string | null {
  const trimmed = url.trim();
  return /^https?:\/\/(?:www\.)?figma\.com\//i.test(trimmed)
    ? `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(trimmed)}`
    : null;
}

/** One entry point for every supported web embed provider. */
export function mediaEmbedUrl(url: string): string | null {
  return loomEmbedUrl(url) ?? mapEmbedUrl(url) ?? miroEmbedUrl(url) ?? typeformEmbedUrl(url)
    ?? codepenEmbedUrl(url) ?? figmaEmbedUrl(url) ?? (videoEmbedUrl(url) || null);
}

export function videoEmbedUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id ? `https://www.youtube.com/embed/${encodeURIComponent(id)}?rel=0&playsinline=1&origin=https%3A%2F%2Fal-dafter.app` : '';
    }
    if (/(^|\.)youtube\.com$/.test(parsed.hostname)) {
      const id = parsed.searchParams.get('v') ?? parsed.pathname.match(/\/(?:embed|shorts)\/([^/]+)/)?.[1];
      return id ? `https://www.youtube.com/embed/${encodeURIComponent(id)}?rel=0&playsinline=1&origin=https%3A%2F%2Fal-dafter.app` : '';
    }
    if (/(^|\.)vimeo\.com$/.test(parsed.hostname)) {
      const id = parsed.pathname.match(/\/(?:video\/)?(\d+)/)?.[1];
      return id ? `https://player.vimeo.com/video/${encodeURIComponent(id)}?dnt=1` : '';
    }
  } catch {
    return '';
  }
  return '';
}

export function safeHttpUrl(value: string): string {
  return /^https?:\/\//i.test(value) ? value : '';
}
