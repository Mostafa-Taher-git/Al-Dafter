import { describe, expect, it } from 'vitest';
import { decodePeerInfoPayload, detectLocalDeviceInfo, encodePeerInfoPayload } from '../src/renderer/p2p-sync.js';
import { buildPeerDisplayList, formatDeviceLabel } from '../src/renderer/components/P2PSyncPanel.js';

describe('Encrypted P2P peer device metadata encoding', () => {
  it('round-trips coarse desktop, mobile, and web device descriptors safely', () => {
    for (const sample of [
      { kind: 'desktop' as const, platform: 'Windows' },
      { kind: 'desktop' as const, platform: 'Linux' },
      { kind: 'desktop' as const, platform: 'macOS' },
      { kind: 'mobile' as const, platform: 'Android' },
      { kind: 'mobile' as const, platform: 'iOS' },
      { kind: 'web' as const, platform: 'Web browser' },
    ]) {
      const encoded = encodePeerInfoPayload(sample);
      expect(encoded.byteLength).toBeGreaterThan(0);
      expect(encoded.byteLength).toBeLessThan(128);
      expect(decodePeerInfoPayload(encoded)).toEqual(sample);
    }
  });

  it('rejects untrusted, oversized, or malformed peer info payloads', () => {
    expect(decodePeerInfoPayload(new Uint8Array())).toBeNull();
    expect(decodePeerInfoPayload(new TextEncoder().encode('{bad json'))).toBeNull();
    expect(decodePeerInfoPayload(new TextEncoder().encode(JSON.stringify({ kind: 'server', platform: 'Windows' })))).toBeNull();
    expect(decodePeerInfoPayload(new TextEncoder().encode('x'.repeat(500)))).toBeNull();

    // Arbitrary injected platform string falls back strictly to safe allowlisted label
    const sanitized = decodePeerInfoPayload(new TextEncoder().encode(JSON.stringify({ kind: 'desktop', platform: '<script>alert(1)</script>' })));
    expect(sanitized).toEqual({ kind: 'desktop', platform: 'Desktop' });
  });

  it('detects coarse local device info without throwing in non-browser runtimes', () => {
    const info = detectLocalDeviceInfo();
    expect(['desktop', 'mobile', 'web', 'unknown']).toContain(info.kind);
    expect(info.platform.length).toBeGreaterThan(0);
  });

  it('formats distinct peer device labels and disambiguates duplicate device kinds cleanly', () => {
    expect(formatDeviceLabel('desktop', 'Windows')).toBe('Desktop · Windows');
    expect(formatDeviceLabel('mobile', 'Android')).toBe('Mobile · Android');
    expect(formatDeviceLabel('web', 'Web browser')).toBe('Web browser');
    expect(formatDeviceLabel('unknown', 'Paired device')).toBe('Paired device');

    const mixed = buildPeerDisplayList([
      { peerId: 'peer-a', kind: 'desktop', platform: 'Windows' },
      { peerId: 'peer-b', kind: 'desktop', platform: 'Windows' },
      { peerId: 'peer-c', kind: 'mobile', platform: 'Android' },
      { peerId: 'peer-d', kind: 'unknown', platform: 'Paired device' },
    ], 4);
    expect(mixed.map((p) => p.displayLabel)).toEqual([
      'Desktop · Windows #1',
      'Desktop · Windows #2',
      'Mobile · Android',
      'Paired device',
    ]);

    // Backwards-compatible fallback when older peers report count without peerDevices
    const legacy = buildPeerDisplayList(undefined, 2);
    expect(legacy.map((p) => p.displayLabel)).toEqual(['Paired device #1', 'Paired device #2']);
  });
});
