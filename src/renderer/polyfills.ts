/**
 * Minimal ES2021-ES2023 runtime polyfills so AL-Dafter works smoothly on older
 * Android WebViews (e.g. Android 11 / Chromium 83+) as well as modern browsers.
 */
if (typeof Array.prototype.at !== 'function') {
  Object.defineProperty(Array.prototype, 'at', {
    value<T>(this: T[], index: number): T | undefined {
      const length = this.length;
      const n = Math.trunc(index) || 0;
      const resolved = n < 0 ? length + n : n;
      return resolved < 0 || resolved >= length ? undefined : this[resolved];
    },
    writable: true,
    configurable: true,
  });
}

if (typeof String.prototype.at !== 'function') {
  Object.defineProperty(String.prototype, 'at', {
    value(this: string, index: number): string | undefined {
      const length = this.length;
      const n = Math.trunc(index) || 0;
      const resolved = n < 0 ? length + n : n;
      return resolved < 0 || resolved >= length ? undefined : this.charAt(resolved);
    },
    writable: true,
    configurable: true,
  });
}

if (typeof String.prototype.replaceAll !== 'function') {
  Object.defineProperty(String.prototype, 'replaceAll', {
    value(this: string, search: string | RegExp, replacement: string): string {
      if (search instanceof RegExp) return this.replace(search, replacement);
      return this.split(String(search)).join(replacement);
    },
    writable: true,
    configurable: true,
  });
}

if (typeof (Object as unknown as { hasOwn?: unknown }).hasOwn !== 'function') {
  Object.defineProperty(Object, 'hasOwn', {
    value(target: object, key: PropertyKey): boolean {
      return Object.prototype.hasOwnProperty.call(target, key);
    },
    writable: true,
    configurable: true,
  });
}

if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID !== 'function') {
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value(): string {
      const bytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6]! & 0x0f) | 0x40;
      bytes[8] = (bytes[8]! & 0x3f) | 0x80;
      const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    },
    writable: true,
    configurable: true,
  });
}

if (typeof globalThis.structuredClone !== 'function') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value<T>(value: T): T {
      return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
    },
    writable: true,
    configurable: true,
  });
}
