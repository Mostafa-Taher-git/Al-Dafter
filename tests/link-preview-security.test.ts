import { describe, expect, it } from 'vitest';
import { isBlockedHostname, isPrivateAddress, validatePreviewUrl } from '../src/shared/link-preview.js';
import { guardedFetch, isBlockedIpAddress, resolveAndValidateTarget } from '../src/main/link-preview.js';

describe('Link-preview SSRF & IPv6-mapped address hardening', () => {
  it('blocks IPv4-mapped IPv6 addresses in both dotted and WHATWG hex forms', () => {
    const blockedUrls = [
      'http://127.0.0.1/',
      'http://localhost:8080/',
      'http://[::1]/',
      'http://[::]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:192.168.1.1]/',
      'http://[::ffff:10.0.0.1]/',
      'http://[::ffff:169.254.169.254]/latest/meta-data/',
      'http://[::ffff:7f00:1]/',
      'http://[::ffff:c0a8:101]/',
      'http://[64:ff9b::127.0.0.1]/',
      'http://[fe80::1]/',
      'http://[fc00::1]/',
      'http://[fd12:3456:789a::1]/',
      'http://100.64.0.1/',
      'http://198.18.0.1/',
      'http://224.0.0.1/',
      'http://service.internal/',
      'http://printer.local/',
    ];
    for (const raw of blockedUrls) {
      expect(() => validatePreviewUrl(raw), `validatePreviewUrl should reject ${raw}`).toThrow();
    }
  });

  it('allows genuinely public IPv4 and IPv6 addresses while blocking private mapped ones via net.BlockList', () => {
    expect(isPrivateAddress('93.184.216.34')).toBe(false);
    expect(isPrivateAddress('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
    expect(isPrivateAddress('::ffff:93.184.216.34')).toBe(false);
    expect(isBlockedIpAddress('93.184.216.34')).toBe(false);
    expect(isBlockedIpAddress('127.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('::ffff:7f00:1')).toBe(true);
    expect(isBlockedIpAddress('::ffff:192.168.1.1')).toBe(true);
    expect(isBlockedIpAddress('fe80::1')).toBe(true);
    expect(isBlockedIpAddress('fc00::1')).toBe(true);
    expect(isBlockedHostname('example.com')).toBe(false);
    expect(isBlockedHostname('[::ffff:7f00:1]')).toBe(true);
  });

  it('rejects private IP literals in resolveAndValidateTarget and guardedFetch before opening any socket', async () => {
    await expect(resolveAndValidateTarget(new URL('http://[::ffff:127.0.0.1]/'))).rejects.toThrow(/private/i);
    await expect(resolveAndValidateTarget(new URL('http://[::ffff:192.168.1.1]/'))).rejects.toThrow(/private/i);
    await expect(guardedFetch('http://[::ffff:127.0.0.1]/')).rejects.toThrow(/private/i);
    await expect(guardedFetch('http://[::ffff:192.168.1.1]/')).rejects.toThrow(/private/i);
  });
});
