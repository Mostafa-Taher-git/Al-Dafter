import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const POLYFILL_SOURCE = readFileSync(resolve('src/renderer/public/polyfills.js'), 'utf8');
const INDEX_HTML = readFileSync(resolve('src/renderer/index.html'), 'utf8');

function runInChrome83Sandbox(): vm.Context {
  const sandbox = vm.createContext({
    crypto: {
      getRandomValues(arr: Uint8Array) {
        for (let i = 0; i < arr.length; i += 1) arr[i] = (i * 37 + 11) & 0xff;
        return arr;
      },
    },
  });

  // Strip post-Chrome-83 APIs inside the isolated VM realm to emulate Android 11 WebView (Chromium 83).
  vm.runInContext(`
    delete Object.hasOwn;
    delete Object.groupBy;
    delete Array.prototype.at;
    delete String.prototype.at;
    delete Uint8Array.prototype.at;
    delete String.prototype.replaceAll;
    delete Array.prototype.findLast;
    delete Array.prototype.findLastIndex;
    delete Array.prototype.toReversed;
    delete Array.prototype.toSorted;
    delete Array.prototype.toSpliced;
    delete Array.prototype.with;
    delete globalThis.WeakRef;
    delete globalThis.structuredClone;
    delete Promise.withResolvers;
    delete Promise.any;
    function FakeElement() { this.children = []; }
    Object.defineProperty(FakeElement.prototype, 'lastChild', {
      get() { return this.children.length ? this.children[this.children.length - 1] : null; },
    });
    FakeElement.prototype.removeChild = function (child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
    };
    FakeElement.prototype.appendChild = function (child) {
      this.children.push(child);
      return child;
    };
    globalThis.Element = FakeElement;
    globalThis.document = {
      createTextNode(text) { return { nodeType: 3, textContent: String(text) }; },
    };
  `, sandbox);

  vm.runInContext(POLYFILL_SOURCE, sandbox);
  return sandbox;
}

describe('pre-module Chrome 83 WebView polyfills', () => {
  it('loads polyfills.js synchronously before any ES module script in index.html', () => {
    const polyfillIdx = INDEX_HTML.indexOf('<script src="/polyfills.js"></script>');
    const moduleIdx = INDEX_HTML.indexOf('<script type="module"');
    expect(polyfillIdx).toBeGreaterThan(-1);
    expect(moduleIdx).toBeGreaterThan(-1);
    expect(polyfillIdx).toBeLessThan(moduleIdx);
  });

  it('installs all ES2021-ES2024 and DOM APIs required by split vendor chunks on Chrome 83', async () => {
    const ctx = runInChrome83Sandbox();

    const results = vm.runInContext(`
      const obj = Object.create(null);
      obj.x = 1;
      const hasOwnOk = Object.hasOwn(obj, 'x') === true && Object.hasOwn(obj, 'y') === false;
      const grouped = Object.groupBy([1, 2, 3, 4], (n) => (n % 2 === 0 ? 'even' : 'odd'));
      const atOk = [10, 20, 30].at(-1) === 30 && 'abc'.at(-1) === 'c' && new Uint8Array([4, 5, 6]).at(-2) === 5;
      const replaceOk = 'a-b-a'.replaceAll('a', 'z') === 'z-b-z'
        && 'a1a2'.replaceAll(/a/g, 'b') === 'b1b2'
        && 'x'.replaceAll('', '-') === '-x-';
      let nonGlobalThrows = false;
      try { 'aa'.replaceAll(/a/, 'b'); } catch (err) { nonGlobalThrows = err instanceof TypeError; }
      const findLastOk = [1, 2, 3, 2].findLast((n) => n === 2) === 2
        && [1, 2, 3, 2].findLastIndex((n) => n === 2) === 3;
      const orig = [3, 1, 2];
      const immutOk = JSON.stringify(orig.toReversed()) === '[2,1,3]'
        && JSON.stringify(orig.toSorted()) === '[1,2,3]'
        && JSON.stringify(orig.toSpliced(1, 1, 9)) === '[3,9,2]'
        && JSON.stringify(orig.with(-1, 8)) === '[3,1,8]'
        && JSON.stringify(orig) === '[3,1,2]';
      const refTarget = { ok: true };
      const weakRefOk = new WeakRef(refTarget).deref() === refTarget;
      const el = new Element();
      el.appendChild({ id: 'old' });
      el.replaceChildren('hello', { id: 'new' });
      const replaceChildrenOk = el.children.length === 2
        && el.children[0].textContent === 'hello'
        && el.children[1].id === 'new';
      const uuid = crypto.randomUUID();
      const uuidOk = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(uuid);

      const cyclic = { bytes: new Uint8Array([7, 8, 9]), when: new Date(1700000000000), set: new Set(['a']), map: new Map([['k', 1]]) };
      cyclic.self = cyclic;
      const cloned = structuredClone(cyclic);
      const cloneOk = cloned !== cyclic
        && cloned.self === cloned
        && cloned.bytes instanceof Uint8Array
        && cloned.bytes !== cyclic.bytes
        && cloned.bytes[1] === 8
        && cloned.when instanceof Date
        && cloned.when.getTime() === 1700000000000
        && cloned.set instanceof Set && cloned.set.has('a')
        && cloned.map instanceof Map && cloned.map.get('k') === 1;

      const wr = Promise.withResolvers();
      wr.resolve(42);
      const anyPromise = Promise.any([Promise.reject(new Error('nope')), Promise.resolve('win')]);
      ({
        hasOwnOk,
        groupedEven: grouped.even.length,
        groupedOdd: grouped.odd.length,
        atOk,
        replaceOk,
        nonGlobalThrows,
        findLastOk,
        immutOk,
        weakRefOk,
        replaceChildrenOk,
        uuidOk,
        cloneOk,
        wrPromise: wr.promise,
        anyPromise,
      });
    `, ctx);

    expect(results.hasOwnOk).toBe(true);
    expect(results.groupedEven).toBe(2);
    expect(results.groupedOdd).toBe(2);
    expect(results.atOk).toBe(true);
    expect(results.replaceOk).toBe(true);
    expect(results.nonGlobalThrows).toBe(true);
    expect(results.findLastOk).toBe(true);
    expect(results.immutOk).toBe(true);
    expect(results.weakRefOk).toBe(true);
    expect(results.replaceChildrenOk).toBe(true);
    expect(results.uuidOk).toBe(true);
    expect(results.cloneOk).toBe(true);
    await expect(results.wrPromise).resolves.toBe(42);
    await expect(results.anyPromise).resolves.toBe('win');
  });

  it('triggers the startup boot watchdog only when #root stays unmounted after timeout', () => {
    let scheduledFn: (() => void) | null = null;
    const listeners: Record<string, Array<(e: unknown) => void>> = {};
    const makeEl = (tag: string): Record<string, unknown> => {
      const children: Array<Record<string, unknown>> = [];
      return {
        tagName: tag,
        style: {},
        children,
        get childElementCount() { return children.length; },
        setAttribute() {},
        addEventListener() {},
        appendChild(child: Record<string, unknown>) { children.push(child); return child; },
      };
    };
    const rootEl = makeEl('div');
    const sandbox = vm.createContext({
      addEventListener(type: string, fn: (e: unknown) => void) {
        listeners[type] = listeners[type] || [];
        listeners[type].push(fn);
      },
      setTimeout(fn: () => void) { scheduledFn = fn; },
      document: {
        getElementById(id: string) { return id === 'root' ? rootEl : null; },
        createElement: makeEl,
      },
      location: { reload() {} },
    });

    vm.runInContext(POLYFILL_SOURCE, sandbox);
    expect(scheduledFn).toBeTypeOf('function');
    listeners.error?.[0]?.({ message: 'Synthetic boot failure' });
    scheduledFn!();
    expect(rootEl.childElementCount).toBe(1);
    const card = ((rootEl.children as Array<Record<string, unknown>>)[0].children as Array<Record<string, unknown>>)[0];
    const body = (card.children as Array<Record<string, unknown>>)[1];
    expect(body.textContent).toContain('Synthetic boot failure');
  });
});
