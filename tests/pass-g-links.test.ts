import { describe, expect, it } from 'vitest';
import {
  cleanText, fallbackLinkPreview, isBlockedHostname, isPrivateAddress, parseYouTubeId, safeImageUrl, validatePreviewUrl,
} from '../src/shared/link-preview.js';
import { inlineFromHtml, inlineToHtml } from '../src/renderer/components/editor/blocknote-persistence.js';
import { decodeHtmlEntities, extractMetadata } from '../src/main/link-preview.js';

describe('link preview SSRF validation', () => {
  it('blocks loopback, private, link-local and unspecified addresses', () => {
    for (const raw of ['http://127.0.0.1/x', 'http://localhost:3000', 'http://192.168.1.1', 'http://169.254.169.254/latest/meta-data', 'http://10.0.0.5', 'http://172.16.4.2', 'http://0.0.0.0', 'http://[::1]/', 'http://[fc00::1]/', 'http://[fe80::1]/']) {
      expect(() => validatePreviewUrl(raw), raw).toThrow();
    }
  });

  it('blocks non-http schemes and credentialed URLs', () => {
    for (const raw of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://example.com', 'https://user:pass@example.com']) {
      expect(() => validatePreviewUrl(raw), raw).toThrow();
    }
  });

  it('allows public http(s) hosts', () => {
    expect(validatePreviewUrl('https://example.com/page').hostname).toBe('example.com');
    expect(validatePreviewUrl('http://8.8.8.8/').hostname).toBe('8.8.8.8');
  });

  it('classifies individual addresses', () => {
    expect(isPrivateAddress('10.1.2.3')).toBe(true);
    expect(isPrivateAddress('172.31.255.255')).toBe(true);
    expect(isPrivateAddress('172.32.0.1')).toBe(false);
    expect(isPrivateAddress('192.168.0.1')).toBe(true);
    expect(isPrivateAddress('169.254.1.1')).toBe(true);
    expect(isPrivateAddress('127.0.0.2')).toBe(true);
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    expect(isPrivateAddress('::1')).toBe(true);
    expect(isPrivateAddress('fd12:3456::1')).toBe(true);
    expect(isPrivateAddress('2606:4700::1111')).toBe(false);
    expect(isBlockedHostname('my-router.local')).toBe(true);
    expect(isBlockedHostname('example.com')).toBe(false);
  });
});

describe('YouTube URL parsing', () => {
  it('extracts the video id from every common form', () => {
    expect(parseYouTubeId('https://youtu.be/xL4y2KyrXj0')).toBe('xL4y2KyrXj0');
    expect(parseYouTubeId('https://www.youtube.com/watch?v=xL4y2KyrXj0')).toBe('xL4y2KyrXj0');
    expect(parseYouTubeId('https://youtube.com/embed/xL4y2KyrXj0')).toBe('xL4y2KyrXj0');
    expect(parseYouTubeId('https://www.youtube.com/shorts/xL4y2KyrXj0')).toBe('xL4y2KyrXj0');
    expect(parseYouTubeId('https://vimeo.com/12345')).toBeNull();
  });

  it('builds the deterministic offline YouTube card', () => {
    const preview = fallbackLinkPreview('https://youtu.be/xL4y2KyrXj0');
    expect(preview.provider).toBe('youtube');
    expect(preview.image).toBe('https://i.ytimg.com/vi/xL4y2KyrXj0/hqdefault.jpg');
    expect(preview.site).toBe('youtu.be');
  });
});

describe('metadata sanitizing', () => {
  it('cleans HTML and entities to plain text', () => {
    expect(cleanText('<b>Hello</b> &amp; <i>world</i>\n\n next')).toBe('Hello & world next');
    expect(cleanText('a'.repeat(400), 10)).toHaveLength(10);
  });

  it('only accepts http(s) image URLs', () => {
    expect(safeImageUrl('https://example.com/a.png')).toBe('https://example.com/a.png');
    expect(safeImageUrl('javascript:alert(1)')).toBeNull();
    expect(safeImageUrl('data:image/png;base64,xxx')).toBeNull();
    expect(safeImageUrl('/relative.png', 'https://example.com/x')).toBe('https://example.com/relative.png');
  });
});

describe('generic web metadata extraction', () => {
  it('decodes entities in meta values so og:image query strings survive', () => {
    expect(decodeHtmlEntities('https://x.test/a?b=1&amp;c=2')).toBe('https://x.test/a?b=1&c=2');
    expect(decodeHtmlEntities('Tom &amp; Jerry &#8212; &#x2014;')).toBe('Tom & Jerry — —');
  });

  it('reads title, description, image and icon from a plain web page', () => {
    const html = `<!doctype html><html><head><title>Fallback &amp; Title</title>
      <meta property="og:title" content="Prayer Times in Cairo">
      <meta property="og:description" content="Today&#39;s timings &amp; adhan">
      <meta property="og:image" content="https://cdn.test/img.jpg?utm_source=en&amp;utm_campaign=index">
      <meta property="og:site_name" content="AlAdhan">
      <link rel="icon" href="/favicon.png"></head><body></body></html>`;
    const metadata = extractMetadata(html, new URL('https://www.aladhan.com/prayer-times/Cairo'));
    expect(metadata.title).toBe('Prayer Times in Cairo');
    expect(metadata.description).toBe("Today's timings & adhan");
    expect(metadata.image).toBe('https://cdn.test/img.jpg?utm_source=en&utm_campaign=index');
    expect(metadata.site).toBe('AlAdhan');
    expect(metadata.icon).toBe('https://www.aladhan.com/favicon.png');
  });

  it('falls back to the title tag and hostname for pages without og tags', () => {
    const metadata = extractMetadata('<html><head><title>Example Domain</title></head></html>', new URL('https://example.com/'));
    expect(metadata.title).toBe('Example Domain');
    expect(metadata.site).toBe('example.com');
  });
});

describe('webMention HTML round-trip', () => {
  it('serializes and restores the chip metadata', () => {
    const content = [{
      type: 'webMention',
      props: {
        url: 'https://youtu.be/xL4y2KyrXj0', title: 'A great video', site: 'YouTube', author: 'Creator',
        icon: '▶', image: 'https://i.ytimg.com/vi/xL4y2KyrXj0/hqdefault.jpg', provider: 'youtube',
      },
    }];
    const html = inlineToHtml(content);
    expect(html).toContain('class="web-mention-token"');
    expect(html).toContain('href="https://youtu.be/xL4y2KyrXj0"');
    expect(html).toContain('data-site="YouTube"');
    expect(html).toContain('data-author="Creator"');
    expect(html).toContain('data-provider="youtube"');
    const restored = inlineFromHtml(html);
    expect(restored).toHaveLength(1);
    expect(restored[0]?.type).toBe('webMention');
    expect(restored[0]?.props).toMatchObject({
      url: 'https://youtu.be/xL4y2KyrXj0', title: 'A great video', site: 'YouTube', author: 'Creator', provider: 'youtube',
    });
  });

  it('keeps ordinary links as links', () => {
    const restored = inlineFromHtml('<a href="https://example.com">Example</a>');
    expect(restored[0]?.type).toBe('link');
  });
});
