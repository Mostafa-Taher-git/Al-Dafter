/* Minimal ES2021-ES2024 + DOM runtime polyfills & boot watchdog.
 * Loaded as a classic synchronous script BEFORE any ES module chunks so
 * split vendor chunks (e.g. vendor-markdown, vendor-editor) evaluate cleanly
 * on older Android WebViews (Android 11 / Chromium 83+).
 * Uses pure ES5 syntax so parsing never fails on legacy WebView engines.
 */
(function installAlDafterPolyfills(root) {
  'use strict';

  function defineMethod(target, name, fn) {
    if (!target || typeof target[name] === 'function') return;
    try {
      Object.defineProperty(target, name, {
        value: fn,
        writable: true,
        configurable: true,
      });
    } catch (_err) {
      target[name] = fn;
    }
  }

  function toIntegerOrInfinity(value) {
    var num = Number(value);
    if (num !== num || num === 0) return 0;
    if (num === Infinity || num === -Infinity) return num;
    return num > 0 ? Math.floor(num) : Math.ceil(num);
  }

  // ES2022: Object.hasOwn
  defineMethod(Object, 'hasOwn', function hasOwn(target, key) {
    if (target === null || target === undefined) {
      throw new TypeError('Cannot convert undefined or null to object');
    }
    return Object.prototype.hasOwnProperty.call(Object(target), key);
  });

  // ES2024: Object.groupBy
  defineMethod(Object, 'groupBy', function groupBy(items, callbackFn) {
    if (typeof callbackFn !== 'function') {
      throw new TypeError('Object.groupBy callback must be a function');
    }
    var result = Object.create(null);
    var list = Array.from(items);
    for (var i = 0; i < list.length; i += 1) {
      var key = String(callbackFn(list[i], i));
      if (!Object.prototype.hasOwnProperty.call(result, key)) result[key] = [];
      result[key].push(list[i]);
    }
    return result;
  });

  // ES2022: Array.prototype.at, String.prototype.at, TypedArray.prototype.at
  function arrayAt(index) {
    var len = this.length >>> 0;
    var relative = toIntegerOrInfinity(index);
    var k = relative >= 0 ? relative : len + relative;
    return k < 0 || k >= len ? undefined : this[k];
  }
  defineMethod(Array.prototype, 'at', arrayAt);

  defineMethod(String.prototype, 'at', function stringAt(index) {
    var str = String(this);
    var len = str.length;
    var relative = toIntegerOrInfinity(index);
    var k = relative >= 0 ? relative : len + relative;
    return k < 0 || k >= len ? undefined : str.charAt(k);
  });

  var typedArrayNames = [
    'Int8Array', 'Uint8Array', 'Uint8ClampedArray',
    'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array',
    'Float32Array', 'Float64Array',
  ];
  for (var t = 0; t < typedArrayNames.length; t += 1) {
    var Ctor = root[typedArrayNames[t]];
    if (typeof Ctor === 'function' && Ctor.prototype) {
      defineMethod(Ctor.prototype, 'at', arrayAt);
    }
  }

  // ES2021: String.prototype.replaceAll
  defineMethod(String.prototype, 'replaceAll', function replaceAll(search, replacement) {
    var str = String(this);
    if (search instanceof RegExp) {
      if (!search.global) {
        throw new TypeError('String.prototype.replaceAll called with a non-global RegExp argument');
      }
      return str.replace(search, replacement);
    }
    var needle = String(search);
    if (typeof replacement === 'function') {
      if (needle === '') {
        var out = '';
        for (var c = 0; c <= str.length; c += 1) {
          out += String(replacement('', c, str));
          if (c < str.length) out += str.charAt(c);
        }
        return out;
      }
      var built = '';
      var pos = 0;
      var idx = str.indexOf(needle, pos);
      while (idx !== -1) {
        built += str.slice(pos, idx) + String(replacement(needle, idx, str));
        pos = idx + needle.length;
        idx = str.indexOf(needle, pos);
      }
      return built + str.slice(pos);
    }
    var rep = String(replacement);
    if (needle === '') {
      return rep + str.split('').join(rep) + rep;
    }
    return str.split(needle).join(rep);
  });

  // ES2023: Array.prototype.findLast & findLastIndex
  defineMethod(Array.prototype, 'findLast', function findLast(predicate, thisArg) {
    if (typeof predicate !== 'function') {
      throw new TypeError('predicate must be a function');
    }
    var len = this.length >>> 0;
    for (var i = len - 1; i >= 0; i -= 1) {
      var val = this[i];
      if (predicate.call(thisArg, val, i, this)) return val;
    }
    return undefined;
  });

  defineMethod(Array.prototype, 'findLastIndex', function findLastIndex(predicate, thisArg) {
    if (typeof predicate !== 'function') {
      throw new TypeError('predicate must be a function');
    }
    var len = this.length >>> 0;
    for (var i = len - 1; i >= 0; i -= 1) {
      if (predicate.call(thisArg, this[i], i, this)) return i;
    }
    return -1;
  });

  // ES2023: Array.prototype.toReversed, toSorted, toSpliced, with
  defineMethod(Array.prototype, 'toReversed', function toReversed() {
    var len = this.length >>> 0;
    var copy = new Array(len);
    for (var i = 0; i < len; i += 1) copy[i] = this[len - 1 - i];
    return copy;
  });

  defineMethod(Array.prototype, 'toSorted', function toSorted(compareFn) {
    if (compareFn !== undefined && typeof compareFn !== 'function') {
      throw new TypeError('compareFn must be a function');
    }
    return Array.prototype.slice.call(this).sort(compareFn);
  });

  defineMethod(Array.prototype, 'toSpliced', function toSpliced() {
    var copy = Array.prototype.slice.call(this);
    Array.prototype.splice.apply(copy, arguments);
    return copy;
  });

  defineMethod(Array.prototype, 'with', function arrayWith(index, value) {
    var len = this.length >>> 0;
    var relative = toIntegerOrInfinity(index);
    var actual = relative >= 0 ? relative : len + relative;
    if (actual < 0 || actual >= len) {
      throw new RangeError('Invalid index: ' + index);
    }
    var copy = Array.prototype.slice.call(this);
    copy[actual] = value;
    return copy;
  });

  // ES2021: WeakRef (Chrome 84+; minimal non-throwing shim for Chrome 83)
  if (typeof root.WeakRef !== 'function') {
    var WeakRefShim = function WeakRef(target) {
      if (target === null || (typeof target !== 'object' && typeof target !== 'function')) {
        throw new TypeError('WeakRef target must be an object');
      }
      this._target = target;
    };
    WeakRefShim.prototype.deref = function deref() {
      return this._target;
    };
    defineMethod(root, 'WeakRef', WeakRefShim);
  }

  // DOM: ParentNode.prototype.replaceChildren (Chrome 86+)
  function polyfillReplaceChildren() {
    while (this.lastChild) this.removeChild(this.lastChild);
    for (var i = 0; i < arguments.length; i += 1) {
      var node = arguments[i];
      if (typeof node === 'string') {
        var doc = this.ownerDocument || (this.nodeType === 9 ? this : root.document);
        this.appendChild(doc.createTextNode(node));
      } else if (node !== null && node !== undefined) {
        this.appendChild(node);
      }
    }
  }
  if (typeof root.Element === 'function' && root.Element.prototype) {
    defineMethod(root.Element.prototype, 'replaceChildren', polyfillReplaceChildren);
  }
  if (typeof root.Document === 'function' && root.Document.prototype) {
    defineMethod(root.Document.prototype, 'replaceChildren', polyfillReplaceChildren);
  }
  if (typeof root.DocumentFragment === 'function' && root.DocumentFragment.prototype) {
    defineMethod(root.DocumentFragment.prototype, 'replaceChildren', polyfillReplaceChildren);
  }

  // Web Crypto: crypto.randomUUID (Chrome 92+)
  if (root.crypto && typeof root.crypto.randomUUID !== 'function' && typeof root.crypto.getRandomValues === 'function') {
    defineMethod(root.crypto, 'randomUUID', function randomUUID() {
      var bytes = new Uint8Array(16);
      root.crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      var hex = '';
      for (var i = 0; i < 16; i += 1) {
        var h = bytes[i].toString(16);
        hex += h.length === 1 ? '0' + h : h;
      }
      return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
    });
  }

  // HTML Spec: structuredClone (Chrome 98+; cycle-safe recursive clone for objects, arrays, Dates, RegExps, Maps, Sets, ArrayBuffers, TypedArrays)
  defineMethod(root, 'structuredClone', function structuredClonePolyfill(value) {
    var seen = typeof WeakMap === 'function' ? new WeakMap() : null;
    function clone(val) {
      if (val === null || typeof val !== 'object') return val;
      if (seen && seen.has(val)) return seen.get(val);
      if (val instanceof Date) return new Date(val.getTime());
      if (val instanceof RegExp) return new RegExp(val.source, val.flags);
      if (val instanceof ArrayBuffer) return val.slice(0);
      if (ArrayBuffer.isView(val)) {
        var bufCopy = val.buffer.slice(val.byteOffset, val.byteOffset + val.byteLength);
        if (val instanceof DataView) return new DataView(bufCopy);
        return new val.constructor(bufCopy);
      }
      if (val instanceof Map) {
        var mapCopy = new Map();
        if (seen) seen.set(val, mapCopy);
        val.forEach(function (v, k) { mapCopy.set(clone(k), clone(v)); });
        return mapCopy;
      }
      if (val instanceof Set) {
        var setCopy = new Set();
        if (seen) seen.set(val, setCopy);
        val.forEach(function (v) { setCopy.add(clone(v)); });
        return setCopy;
      }
      if (Array.isArray(val)) {
        var arrCopy = new Array(val.length);
        if (seen) seen.set(val, arrCopy);
        for (var i = 0; i < val.length; i += 1) arrCopy[i] = clone(val[i]);
        return arrCopy;
      }
      var objCopy = {};
      if (seen) seen.set(val, objCopy);
      var keys = Object.keys(val);
      for (var k = 0; k < keys.length; k += 1) {
        var prop = keys[k];
        objCopy[prop] = clone(val[prop]);
      }
      return objCopy;
    }
    return clone(value);
  });

  // ES2024: Promise.withResolvers
  if (typeof Promise === 'function') {
    defineMethod(Promise, 'withResolvers', function withResolvers() {
      var resolve;
      var reject;
      var promise = new Promise(function (res, rej) {
        resolve = res;
        reject = rej;
      });
      return { promise: promise, resolve: resolve, reject: reject };
    });

    // ES2021: Promise.any
    defineMethod(Promise, 'any', function promiseAny(iterable) {
      var items = Array.from(iterable);
      if (items.length === 0) {
        var emptyErr = new Error('All promises were rejected');
        emptyErr.name = 'AggregateError';
        emptyErr.errors = [];
        return Promise.reject(emptyErr);
      }
      return new Promise(function (resolve, reject) {
        var errors = new Array(items.length);
        var remaining = items.length;
        for (var i = 0; i < items.length; i += 1) {
          (function (idx) {
            Promise.resolve(items[idx]).then(resolve, function (err) {
              errors[idx] = err;
              remaining -= 1;
              if (remaining === 0) {
                var agg = new Error('All promises were rejected');
                agg.name = 'AggregateError';
                agg.errors = errors;
                reject(agg);
              }
            });
          })(i);
        }
      });
    });
  }

  // Startup boot watchdog: never leave the user on a silent black screen if module boot fails.
  if (typeof root.addEventListener === 'function' && root.document) {
    var bootError = null;
    var recordBootError = function (message) {
      if (root.__AL_DAFTER_MOUNTED__ || bootError) return;
      bootError = String(message || 'Unknown startup error').slice(0, 300);
    };
    root.addEventListener('error', function (event) {
      if (root.__AL_DAFTER_MOUNTED__) return;
      var msg = (event && event.error && event.error.message) || (event && event.message) || 'Startup script error';
      recordBootError(msg);
    });
    root.addEventListener('unhandledrejection', function (event) {
      if (root.__AL_DAFTER_MOUNTED__) return;
      var reason = event && event.reason;
      var msg = (reason && reason.message) || String(reason || 'Unhandled startup rejection');
      recordBootError(msg);
    });
    root.setTimeout(function checkBootMounted() {
      if (root.__AL_DAFTER_MOUNTED__) return;
      var container = root.document && root.document.getElementById('root');
      if (!container || container.childElementCount > 0) return;
      var main = root.document.createElement('main');
      main.setAttribute('role', 'alert');
      main.style.cssText = 'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#191919;color:#e6e6e6;font-family:system-ui,-apple-system,sans-serif;box-sizing:border-box;';
      var card = root.document.createElement('div');
      card.style.cssText = 'max-width:420px;width:100%;padding:24px;border-radius:12px;background:#242424;border:1px solid rgba(255,255,255,0.12);';
      var title = root.document.createElement('h1');
      title.textContent = 'AL-Dafter could not finish starting';
      title.style.cssText = 'margin:0 0 10px;font-size:18px;font-weight:600;';
      var body = root.document.createElement('p');
      body.textContent = bootError
        ? 'Startup error: ' + bootError
        : 'The app timed out before mounting. Your local data is safe. Updating Android System WebView or reloading may resolve this.';
      body.style.cssText = 'margin:0 0 16px;font-size:13px;line-height:1.5;color:#b5b5b5;word-break:break-word;';
      var btn = root.document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Reload';
      btn.style.cssText = 'height:36px;padding:0 16px;border:0;border-radius:6px;background:#2383e2;color:#fff;font-size:13px;font-weight:500;cursor:pointer;';
      btn.addEventListener('click', function () {
        if (root.location && typeof root.location.reload === 'function') root.location.reload();
      });
      card.appendChild(title);
      card.appendChild(body);
      card.appendChild(btn);
      main.appendChild(card);
      container.appendChild(main);
    }, 12000);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
