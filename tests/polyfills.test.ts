import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { installPolyfills, polyfills } from '../src/pdf/polyfills';

/* The polyfill implementations are tested directly, whatever Node provides natively.
   Where Node has the built-in, the polyfill must behave identically to it. */
type Fn = (...args: any[]) => any;
const name = (owner: string, key: PropertyKey) => `${owner}.${String(key)}`;
function impl(owner: string, key: PropertyKey): Fn {
  const found = polyfills.find(p => p.owner === owner && p.key === key);
  if (!found) throw new Error(`No polyfill for ${name(owner, key)}`);
  return found.value;
}
const IteratorPrototype = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
const outcome = (run: () => unknown) => {
  try {
    return { value: run() };
  } catch (error) {
    return { error: (error as Error).constructor.name };
  }
};

// @feature PDF-09
describe('coverage of PDF.js requirements', () => {
  const pdfjs = resolve('node_modules/pdfjs-dist');
  const read = (path: string) => readFileSync(resolve(pdfjs, path), 'utf8');
  const legacy = read('legacy/build/pdf.mjs') + read('legacy/build/pdf.worker.mjs');
  const modern = read('build/pdf.mjs') + read('build/pdf.worker.mjs');
  const installed = new Set(polyfills.map(p => name(p.owner, p.key)));

  /** Every core-js module PDF.js's legacy build bundles, and how we cover it. */
  const coreJs: Record<string, string[] | { native: string }> = {
    es_array_includes: { native: 'Chrome 47, Firefox 43' },
    es_array_push: { native: 'core-js length bug fix; not needed by evergreen browsers' },
    es_json_parse: { native: 'JSON.parse source text access: Chrome 114, Firefox 135' },
    es_json_stringify: { native: 'well-formed JSON.stringify: Chrome 72, Firefox 64' },
    es_typed_array_with: { native: 'Chrome 110, Firefox 115' },
    web_self: { native: 'self exists in all supported pages and workers' },
    web_dom_exception_stack: { native: 'only adds a stack to DOMException; cosmetic' },
    es_iterator_constructor: ['globalThis.Iterator'],
    es_iterator_drop: ['Iterator.prototype.drop'],
    es_iterator_every: ['Iterator.prototype.every'],
    es_iterator_filter: ['Iterator.prototype.filter'],
    es_iterator_find: ['Iterator.prototype.find'],
    es_iterator_flat_map: ['Iterator.prototype.flatMap'],
    es_iterator_for_each: ['Iterator.prototype.forEach'],
    es_iterator_map: ['Iterator.prototype.map'],
    es_iterator_reduce: ['Iterator.prototype.reduce'],
    es_iterator_some: ['Iterator.prototype.some'],
    es_iterator_take: ['Iterator.prototype.take'],
    es_iterator_to_array: ['Iterator.prototype.toArray'],
    es_map_get_or_insert: ['Map.prototype.getOrInsert'],
    es_map_get_or_insert_computed: ['Map.prototype.getOrInsertComputed'],
    es_weak_map_get_or_insert: ['WeakMap.prototype.getOrInsert'],
    es_weak_map_get_or_insert_computed: ['WeakMap.prototype.getOrInsertComputed'],
    es_math_sum_precise: ['Math.sumPrecise'],
    es_promise_try: ['Promise.try'],
    es_set_difference_v2: ['Set.prototype.difference'],
    es_set_intersection_v2: ['Set.prototype.intersection'],
    es_set_is_disjoint_from_v2: ['Set.prototype.isDisjointFrom'],
    es_set_is_subset_of_v2: ['Set.prototype.isSubsetOf'],
    es_set_is_superset_of_v2: ['Set.prototype.isSupersetOf'],
    es_set_symmetric_difference_v2: ['Set.prototype.symmetricDifference'],
    es_set_union_v2: ['Set.prototype.union'],
    es_uint8_array_from_base64: ['Uint8Array.fromBase64'],
    es_uint8_array_from_hex: ['Uint8Array.fromHex'],
    es_uint8_array_set_from_base64: ['Uint8Array.prototype.setFromBase64'],
    es_uint8_array_set_from_hex: ['Uint8Array.prototype.setFromHex'],
    es_uint8_array_to_base64: ['Uint8Array.prototype.toBase64'],
    es_uint8_array_to_hex: ['Uint8Array.prototype.toHex'],
    web_url_parse: ['URL.parse'],
  };

  it('covers every core-js module the PDF.js legacy build bundles', () => {
    // Webpack marks each bundled module with its path, e.g. `// ./node_modules/core-js/modules/es.iterator.flat-map.js`.
    const modules = new Set(
      [...legacy.matchAll(/^;?\/\/ \.\/node_modules\/core-js\/modules\/((?:es|esnext|web)\.[\w.-]+)\.js$/gm)].map(m =>
        m[1].replaceAll(/[.-]/g, '_'),
      ),
    );
    expect(modules.size).toBeGreaterThan(20); // guards against the pattern silently matching nothing
    // A new entry here means a PDF.js upgrade needs another polyfill (or a documented native reason).
    expect([...modules].filter(module => !(module in coreJs))).toEqual([]);
    for (const module of modules) {
      const coverage = coreJs[module];
      if (Array.isArray(coverage))
        for (const feature of coverage) expect(installed, `${module} → ${feature}`).toContain(feature);
    }
  });

  it('covers the shims PDF.js adds only to its legacy build', () => {
    const shims = (code: string) =>
      new Set([...code.matchAll(/typeof ([\w.]+) !== "function"\) \{\n\s*\1 = /g)].map(m => m[1]));
    const legacyOnly = [...shims(legacy)].filter(shim => !shims(modern).has(shim));
    expect(legacyOnly.sort()).toEqual(['Blob.prototype.bytes', 'Response.prototype.bytes']);
    for (const shim of legacyOnly) expect(installed).toContain(shim);
  });

  it('covers ReadableStream async iteration, which PDF.js uses and Chrome has only from 124', () => {
    // getTextContent() used it up to PDF.js 6.3; reading a saved signature still does.
    expect(modern).toMatch(/for await \(const \w+ of readable\w*\)/);
    expect(installed).toContain('ReadableStream.prototype.values');
    expect(installed).toContain(`ReadableStream.prototype.${String(Symbol.asyncIterator)}`);
  });

  it('ships no webpack/core-js code from PDF.js', () => {
    expect(modern).not.toContain('__webpack_require__');
    expect(modern).not.toContain('core-js');
  });

  it('loads PDF.js only through modules that install the polyfills first', () => {
    const sources = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(file =>
      /\.(ts|svelte)$/.test(file),
    );
    const importers: string[] = [];
    for (const file of sources) {
      const code = readFileSync(resolve('src', file), 'utf8');
      expect(code, file).not.toMatch(/pdfjs-dist\/legacy/);
      // Type-only imports carry no runtime code.
      if (/^import (?!type )[^;]*['"]pdfjs-dist(\/build\/[^'"]*)?['"]|^export [^;]*from ['"]pdfjs-dist/m.test(code))
        importers.push(file.replaceAll('\\', '/'));
    }
    expect(importers.sort()).toEqual(['pdf/pdfjs.ts', 'pdf/worker.ts']);
    for (const file of importers) {
      const firstImport = readFileSync(resolve('src', file), 'utf8').match(/^import .*$/m)?.[0];
      expect(firstImport, file).toBe("import './polyfills';");
    }
    expect(readFileSync('src/pdf/main.ts', 'utf8')).toContain("from './worker?worker&url'");
  });
});

describe('installPolyfills', () => {
  /** A fake global object with an empty owner object for every polyfill. */
  function emptyScope() {
    const scope: any = {};
    for (const { owner } of polyfills) {
      if (owner === 'globalThis') continue;
      owner.split('.').reduce((object, key) => (object[key] ??= {}), scope);
    }
    return scope;
  }
  const lookup = (scope: any, owner: string) =>
    owner === 'globalThis' ? scope : owner.split('.').reduce((o, k) => o[k], scope);

  it('installs every missing feature as a non-enumerable, writable, configurable method', () => {
    const scope = emptyScope();
    installPolyfills(scope);
    for (const { owner, key, value } of polyfills) {
      if (owner === 'globalThis') continue; // the fake scope already defines Iterator
      expect(Object.getOwnPropertyDescriptor(lookup(scope, owner), key), name(owner, key)).toEqual({
        value,
        writable: true,
        configurable: true,
        enumerable: false,
      });
    }
  });

  it('defines the Iterator global before its prototype methods, on the shared iterator prototype', () => {
    const scope: any = {};
    installPolyfills(scope);
    expect(scope.Iterator).toBe(impl('globalThis', 'Iterator'));
    expect(scope.Iterator.prototype).toBe(IteratorPrototype);
    const order = polyfills.map(p => name(p.owner, p.key));
    expect(order.indexOf('globalThis.Iterator')).toBeLessThan(
      order.findIndex(n => n.startsWith('Iterator.prototype.')),
    );
  });

  it('never replaces a native implementation', () => {
    const scope = emptyScope();
    const natives = polyfills.map(({ owner, key }) => {
      const native = function () {
        return 'native';
      };
      lookup(scope, owner)[key] = native;
      return native;
    });
    installPolyfills(scope);
    polyfills.forEach(({ owner, key }, i) => expect(lookup(scope, owner)[key]).toBe(natives[i]));
  });

  it('skips owners that do not exist in the current scope', () => {
    expect(() => installPolyfills({})).not.toThrow();
  });

  it('installed itself on import wherever Node lacks a feature', () => {
    for (const { owner, key } of polyfills) expect(key in lookup(globalThis, owner), name(owner, key)).toBe(true);
  });
});

describe('Iterator helpers', () => {
  const helperNames = [
    'map',
    'filter',
    'take',
    'drop',
    'flatMap',
    'reduce',
    'toArray',
    'forEach',
    'some',
    'every',
    'find',
  ] as const;
  type Helpers = Record<(typeof helperNames)[number], Fn>;
  const polyfilled = Object.fromEntries(helperNames.map(key => [key, impl('Iterator.prototype', key)])) as Helpers;
  const native = Object.fromEntries(helperNames.map(key => [key, IteratorPrototype[key]])) as Helpers;

  /** A plain iterator that records every call made to it. */
  function logged(values: unknown[], log: string[], options: { throwAt?: number; returnThrows?: boolean } = {}) {
    let index = 0;
    return {
      next(...args: unknown[]) {
        log.push(`next(${args.length})`);
        if (index === options.throwAt) throw new Error('next failed');
        return index < values.length ? { value: values[index++], done: false } : { value: undefined, done: true };
      },
      return() {
        log.push('return');
        if (options.returnThrows) throw new EvalError('return failed');
        return {};
      },
    };
  }
  /** Consume a helper through its own next(), so polyfilled helpers are not mixed with native ones. */
  function drain(helper: any, limit = Infinity) {
    const values = [];
    for (let result = helper.next(); !result.done && values.length < limit; result = helper.next())
      values.push(result.value);
    return values;
  }
  const scenarios: Record<string, (h: Helpers, log: string[]) => unknown> = {
    'map with counter': (h, log) => drain(h.map.call(logged([1, 2, 3], log), (x: number, i: number) => [x * 2, i])),
    filter: (h, log) =>
      drain(h.filter.call(logged([1, 2, 3, 4], log), (x: number, i: number) => x % 2 === 0 || i === 0)),
    'take closes once the limit is reached': (h, log) => drain(h.take.call(logged([1, 2, 3, 4, 5], log), 2)),
    'take more than available': (h, log) => drain(h.take.call(logged([1, 2], log), 5)),
    'take(0)': (h, log) => drain(h.take.call(logged([1, 2], log), 0)),
    'take(Infinity)': (h, log) => drain(h.take.call(logged([1, 2], log), Infinity)),
    'take coerces its limit': (h, log) => drain(h.take.call(logged([1, 2, 3], log), '2.9')),
    drop: (h, log) => drain(h.drop.call(logged([1, 2, 3, 4], log), 2)),
    'drop past the end': (h, log) => drain(h.drop.call(logged([1, 2], log), 5)),
    'drop(Infinity)': (h, log) => drain(h.drop.call(logged([1, 2], log), Infinity)),
    'flatMap over arrays and iterators': (h, log) =>
      drain(
        h.flatMap.call(logged([1, 2, 3], log), (x: number, i: number) => (x === 2 ? logged(['a', 'b'], log) : [x, i])),
      ),
    'flatMap rejects strings and closes the source': (h, log) => drain(h.flatMap.call(logged([1, 2], log), () => 'ab')),
    'flatMap early return closes inner then outer': (h, log) => {
      const helper = h.flatMap.call(logged([1, 2], log), () => logged(['a', 'b'], log));
      return [helper.next(), helper.return(), helper.next()];
    },
    'early return closes the source': (h, log) => {
      const helper = h.map.call(logged([1, 2, 3], log), (x: number) => x);
      return [helper.next(), helper.return(), helper.next(), helper.return()];
    },
    'return before starting closes the source': (h, log) => {
      const helper = h.filter.call(logged([1, 2], log), () => true);
      return [helper.return(), helper.next()];
    },
    'a throwing callback closes the source': (h, log) =>
      drain(
        h.map.call(logged([1, 2, 3], log), (x: number) => {
          if (x === 2) throw new Error('mapper failed');
          return x;
        }),
      ),
    'the callback error wins over a throwing return()': (h, log) =>
      drain(
        h.filter.call(logged([1, 2], log, { returnThrows: true }), () => {
          throw new Error('predicate failed');
        }),
      ),
    'a throwing next() is not closed': (h, log) =>
      drain(h.map.call(logged([1, 2, 3], log, { throwAt: 1 }), (x: number) => x)),
    'return() errors propagate from an early return': (h, log) => {
      const helper = h.map.call(logged([1, 2], log, { returnThrows: true }), (x: number) => x);
      helper.next();
      return helper.return();
    },
    'reduce with an initial value': (h, log) =>
      h.reduce.call(logged([1, 2, 3], log), (a: number[], x: number, i: number) => [...a, x + i], []),
    'reduce without an initial value': (h, log) =>
      h.reduce.call(logged([1, 2, 3], log), (a: number, x: number) => a + x),
    'reduce of an empty iterator': (h, log) => h.reduce.call(logged([], log), (a: number, x: number) => a + x),
    'reduce with a throwing reducer': (h, log) =>
      h.reduce.call(
        logged([1, 2, 3], log),
        () => {
          throw new Error('reducer');
        },
        0,
      ),
    toArray: (h, log) => h.toArray.call(logged([1, 2, 3], log)),
    forEach: (h, log) => {
      const seen: unknown[] = [];
      return [h.forEach.call(logged(['a', 'b'], log), (x: unknown, i: number) => seen.push([x, i])), seen];
    },
    'some stops early': (h, log) => h.some.call(logged([1, 2, 3], log), (x: number) => x === 2),
    'some exhausts when nothing matches': (h, log) => h.some.call(logged([1, 2], log), () => 0),
    'every stops early': (h, log) => h.every.call(logged([1, 2, 3], log), (x: number) => x < 2),
    'every exhausts when all match': (h, log) => h.every.call(logged([1, 2], log), () => 'yes'),
    'find returns the first match': (h, log) => h.find.call(logged([1, 2, 3], log), (x: number, i: number) => i === 1),
    'find without a match': (h, log) => h.find.call(logged([1, 2], log), () => false),
  };
  const trace = (helpers: Helpers, scenario: (h: Helpers, log: string[]) => unknown) => {
    const log: string[] = [];
    return { ...outcome(() => scenario(helpers, log)), log };
  };
  for (const [title, scenario] of Object.entries(scenarios)) {
    it(`matches native behaviour: ${title}`, () => {
      expect(trace(polyfilled, scenario)).toEqual(trace(native, scenario));
    });
  }

  it('closes the source when arguments are invalid (current spec)', () => {
    for (const [helper, args, error] of [
      ['map', [1], TypeError],
      ['filter', [null], TypeError],
      ['flatMap', [{}], TypeError],
      ['reduce', ['x'], TypeError],
      ['forEach', [undefined], TypeError],
      ['some', [1], TypeError],
      ['every', [1], TypeError],
      ['find', [1], TypeError],
      ['take', [NaN], RangeError],
      ['take', [-1], RangeError],
      ['drop', ['abc'], RangeError],
      ['drop', [-Infinity], RangeError],
    ] as const) {
      const log: string[] = [];
      expect(() => polyfilled[helper].call(logged([1], log), ...args), helper).toThrow(error);
      expect(log, helper).toEqual(['return']);
    }
    const log: string[] = [];
    expect(() =>
      polyfilled.take.call(logged([1], log), {
        valueOf() {
          throw new SyntaxError('limit');
        },
      }),
    ).toThrow(SyntaxError);
    expect(log).toEqual(['return']);
  });

  it('rejects non-object receivers and non-object results', () => {
    for (const helper of helperNames) expect(() => polyfilled[helper].call(1, () => 0), helper).toThrow(TypeError);
    expect(() => polyfilled.toArray.call({ next: () => 1 })).toThrow(TypeError);
    expect(() => drain(polyfilled.map.call({ next: () => null }, (x: unknown) => x))).toThrow(TypeError);
  });

  it('creates proper iterator helper objects', () => {
    const helper = polyfilled.map.call([1, 2].values(), (x: number) => x + 1);
    expect(Object.prototype.toString.call(helper)).toBe('[object Iterator Helper]');
    expect(Object.getPrototypeOf(Object.getPrototypeOf(helper))).toBe(IteratorPrototype);
    expect(helper[Symbol.iterator]()).toBe(helper);
    expect([...helper]).toEqual([2, 3]);
    const next = Object.getPrototypeOf(helper).next;
    expect(() => next.call({})).toThrow(TypeError);
    // Helpers are lazy: nothing is read until next() is called.
    const log: string[] = [];
    polyfilled.map.call(logged([1], log), (x: unknown) => x);
    expect(log).toEqual([]);
  });

  it('provides an abstract Iterator constructor for PDF.js to extend', () => {
    // eslint-disable-next-line sonarjs/no-globals-shadowing -- the polyfill under test
    const Iterator = impl('globalThis', 'Iterator') as any;
    expect(Iterator.prototype).toBe(IteratorPrototype);
    expect(() => Iterator()).toThrow(TypeError);
    // eslint-disable-next-line sonarjs/inconsistent-function-call -- it must throw with and without `new`
    expect(() => new Iterator()).toThrow(TypeError);
    class Counter extends Iterator {
      count = 0;
      next() {
        return this.count < 2 ? { value: this.count++, done: false } : { value: undefined, done: true };
      }
    }
    const counter = new Counter();
    expect(counter).toBeInstanceOf(Iterator);
    expect(polyfilled.toArray.call(counter)).toEqual([0, 1]);
    // PDF.js adds Iterator.prototype.join on load, reading Iterator.prototype.
    expect(typeof Object.getOwnPropertyDescriptor(Iterator, 'prototype')?.value).toBe('object');
  });
});

describe('Set methods', () => {
  const methods = [
    'union',
    'intersection',
    'difference',
    'symmetricDifference',
    'isSubsetOf',
    'isSupersetOf',
    'isDisjointFrom',
  ] as const;
  /** A set-like whose claimed size may differ from its contents, logging each access. */
  function setLike(values: unknown[], size: unknown, log: string[]) {
    return {
      get size() {
        log.push('size');
        return size;
      },
      get has() {
        log.push('get has');
        return (value: unknown) => {
          log.push(`has(${String(value)})`);
          return values.includes(value);
        };
      },
      get keys() {
        log.push('get keys');
        return () => {
          let index = 0;
          return {
            next() {
              log.push('next');
              return index < values.length ? { value: values[index++], done: false } : { done: true };
            },
            return() {
              log.push('return');
              return {};
            },
          };
        };
      },
    };
  }
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const sample = () => [...new Set(Array.from({ length: Math.floor(random() * 6) }, () => Math.floor(random() * 8)))];

  for (const method of methods) {
    it(`${method} matches native results, order and calls to the other set`, () => {
      const polyfill = impl('Set.prototype', method);
      const native = (Set.prototype as any)[method] as Fn;
      for (let i = 0; i < 300; i++) {
        const mine = sample(),
          theirs = sample();
        if (i % 7 === 0) theirs.push(-0);
        const claimed = i % 3 === 0 ? theirs.length : Math.floor(random() * 9);
        const run = (fn: Fn) => {
          const log: string[] = [];
          const result = outcome(() => fn.call(new Set(mine), setLike(theirs, claimed, log)));
          const value = result.value instanceof Set ? [...result.value] : result.value;
          return { ...result, value, log };
        };
        expect(run(polyfill), `${JSON.stringify(mine)} vs ${JSON.stringify(theirs)} (size ${claimed})`).toEqual(
          run(native),
        );
        expect(outcome(() => polyfill.call(new Set(mine), new Set(theirs)))).toEqual(
          outcome(() => native.call(new Set(mine), new Set(theirs))),
        );
      }
    });

    it(`${method} validates its receiver and argument like native`, () => {
      const polyfill = impl('Set.prototype', method);
      const native = (Set.prototype as any)[method] as Fn;
      const cases: [unknown, unknown][] = [
        [new Map(), new Set()],
        [{}, new Set()],
        [new Set([1]), 1],
        [new Set([1]), null],
        [new Set([1]), { size: NaN, has() {}, keys() {} }],
        [new Set([1]), { size: undefined, has() {}, keys() {} }],
        [new Set([1]), { size: -1, has() {}, keys() {} }],
        [new Set([1]), { size: 1, has: 1, keys() {} }],
        [new Set([1]), { size: 1, has() {}, keys: null }],
        [new Set([1]), { size: '2', has: () => true, keys: () => [][Symbol.iterator]() }],
        [new Set([1]), { size: Infinity, has: () => false, keys: () => [][Symbol.iterator]() }],
      ];
      for (const [receiver, other] of cases) {
        const run = (fn: Fn) => {
          const result = outcome(() => fn.call(receiver, other));
          return result.value instanceof Set ? { value: [...result.value] } : result;
        };
        expect(run(polyfill)).toEqual(run(native));
      }
    });
  }

  it('does not mutate the receiver', () => {
    const set = new Set([1, 2, 3]);
    for (const method of methods) impl('Set.prototype', method).call(set, new Set([2, 4]));
    expect([...set]).toEqual([1, 2, 3]);
  });
});

describe('Map and WeakMap getOrInsert', () => {
  it('getOrInsert returns an existing value or inserts the default', () => {
    const getOrInsert = impl('Map.prototype', 'getOrInsert');
    const map = new Map<unknown, unknown>([['a', 1]]);
    expect(getOrInsert.call(map, 'a', 2)).toBe(1);
    expect(getOrInsert.call(map, 'b', 3)).toBe(3);
    expect(getOrInsert.call(map, 'c', undefined)).toBeUndefined();
    expect([...map]).toEqual([
      ['a', 1],
      ['b', 3],
      ['c', undefined],
    ]);
    getOrInsert.call(map, -0, 'zero');
    expect(Object.is([...map.keys()].at(-1), 0)).toBe(true);
    expect(() => getOrInsert.call({}, 'a', 1)).toThrow(TypeError);
    expect(() => getOrInsert.call(new WeakMap(), {}, 1)).toThrow(TypeError);
  });

  it('getOrInsertComputed only calls the callback for missing keys', () => {
    const computed = impl('Map.prototype', 'getOrInsertComputed');
    const map = new Map<unknown, unknown>([['a', 1]]);
    const calls: unknown[] = [];
    const callback = (key: unknown) => {
      calls.push(key);
      return `made ${String(key)}`;
    };
    expect(computed.call(map, 'a', callback)).toBe(1);
    expect(computed.call(map, 'b', callback)).toBe('made b');
    expect(computed.call(map, 'b', callback)).toBe('made b');
    expect(calls).toEqual(['b']);
    computed.call(map, -0, callback);
    expect(Object.is(calls.at(-1), 0)).toBe(true); // -0 is normalized before the callback sees it
    // The callback's own insertion of the same key is overwritten by its return value.
    expect(
      computed.call(map, 'c', () => {
        map.set('c', 'inner');
        return 'outer';
      }),
    ).toBe('outer');
    expect(map.get('c')).toBe('outer');
    // Errors: the callback is validated even when the key already exists.
    expect(() => computed.call(map, 'a', 1)).toThrow(TypeError);
    expect(() => computed.call(new Set(), 'a', callback)).toThrow(TypeError);
    expect(() =>
      computed.call(map, 'd', () => {
        throw new RangeError('no');
      }),
    ).toThrow(RangeError);
    expect(map.has('d')).toBe(false);
  });

  it('WeakMap versions accept only keys that can be held weakly', () => {
    const getOrInsert = impl('WeakMap.prototype', 'getOrInsert');
    const computed = impl('WeakMap.prototype', 'getOrInsertComputed');
    const map = new WeakMap();
    const key = {},
      fn = () => {},
      symbol = Symbol('local');
    expect(getOrInsert.call(map, key, 1)).toBe(1);
    expect(getOrInsert.call(map, key, 2)).toBe(1);
    expect(computed.call(map, fn, () => 'function')).toBe('function');
    expect(computed.call(map, symbol, () => 'symbol')).toBe('symbol');
    let called = false;
    for (const invalid of ['text', 1, null, undefined, Symbol.for('registered')]) {
      expect(() => getOrInsert.call(map, invalid, 1)).toThrow(TypeError);
      expect(() =>
        computed.call(map, invalid, () => {
          called = true;
        }),
      ).toThrow(TypeError);
    }
    expect(called).toBe(false); // keys are checked before the callback runs
    expect(() => getOrInsert.call(new Map(), key, 1)).toThrow(TypeError);
    expect(() => computed.call(map, {}, 'not callable')).toThrow(TypeError);
  });
});

describe('Math.sumPrecise', () => {
  const sumPrecise = impl('Math', 'sumPrecise');
  /** Every finite double is an integer multiple of 2**-1074, so BigInt gives an exact sum. */
  function scaled(value: number) {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    const bits = view.getBigUint64(0);
    const exponent = Number((bits >> 52n) & 0x7ffn);
    const fraction = bits & ((1n << 52n) - 1n);
    const significand = exponent === 0 ? fraction : fraction | (1n << 52n);
    return (bits >> 63n ? -1n : 1n) * (significand << BigInt(Math.max(exponent, 1) - 1));
  }
  /** Rounds an exact multiple of 2**-1074 to the nearest double, ties to even. */
  function toDouble(total: bigint) {
    if (total === 0n) return 0;
    const sign = total < 0n ? -1 : 1;
    let magnitude = total < 0n ? -total : total;
    const bits = magnitude.toString(2).length;
    if (bits <= 53) return sign * Number(magnitude) * 2 ** -1074;
    const shift = bits - 53;
    const remainder = magnitude & ((1n << BigInt(shift)) - 1n);
    magnitude >>= BigInt(shift);
    const half = 1n << BigInt(shift - 1);
    if (remainder > half || (remainder === half && magnitude & 1n)) magnitude++;
    let result = Number(magnitude);
    let exponent = shift - 1074;
    while (exponent > 0) {
      const step = Math.min(exponent, 1000);
      result *= 2 ** step;
      exponent -= step;
    }
    if (exponent < 0) result *= 2 ** exponent;
    return sign * result;
  }
  const exact = (values: number[]) => toDouble(values.reduce((total, value) => total + scaled(value), 0n));

  it('handles the special cases from the specification', () => {
    expect(Object.is(sumPrecise([]), -0)).toBe(true);
    expect(Object.is(sumPrecise([-0, -0]), -0)).toBe(true);
    expect(Object.is(sumPrecise([-0, 0]), 0)).toBe(true);
    expect(Object.is(sumPrecise([1, -1]), 0)).toBe(true);
    expect(sumPrecise([1e20, 0.1, -1e20])).toBe(0.1);
    expect(sumPrecise([0.1, 0.2, 0.3])).toBe(0.6); // 0.1 + 0.2 + 0.3 is 0.6000000000000001
    expect(sumPrecise([1, 2, 3])).toBe(6);
    expect(sumPrecise([Infinity, 1])).toBe(Infinity);
    expect(sumPrecise([-Infinity, -Infinity])).toBe(-Infinity);
    expect(sumPrecise([Infinity, -Infinity])).toBeNaN();
    expect(sumPrecise([NaN, Infinity])).toBeNaN();
    expect(sumPrecise([1e308, 1e308, -1e308])).toBe(1e308);
    expect(sumPrecise([1e308, 1e308])).toBe(Infinity);
    expect(sumPrecise([-1e308, -1e308])).toBe(-Infinity);
    const max = Number.MAX_VALUE,
      halfUlp = 2 ** 970;
    expect(sumPrecise([max, halfUlp])).toBe(Infinity); // ties to even rounds up to Infinity
    expect(sumPrecise([max, halfUlp, -Number.MIN_VALUE])).toBe(max);
    expect(sumPrecise([-max, -halfUlp, Number.MIN_VALUE])).toBe(-max);
    expect(sumPrecise([max, max, -max, -max, max])).toBe(max);
    expect(sumPrecise([Number.MIN_VALUE, Number.MIN_VALUE])).toBe(2 * Number.MIN_VALUE);
  });

  it('matches exact BigInt summation on random inputs', () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const value = () => {
      const kind = random();
      const sign = random() < 0.5 ? -1 : 1;
      if (kind < 0.1) return sign * Number.MAX_VALUE * (0.5 + random() / 2);
      if (kind < 0.2) return sign * Number.MIN_VALUE * Math.floor(random() * 1e6);
      if (kind < 0.3) return sign * 2 ** Math.floor(random() * 2098 - 1074);
      if (kind < 0.6) return sign * random() * 10 ** Math.floor(random() * 40 - 20);
      return sign * (random() + 1) * 2 ** Math.floor(random() * 2046 - 1022);
    };
    for (let i = 0; i < 3000; i++) {
      const values = Array.from({ length: 1 + Math.floor(random() * 12) }, value);
      if (i % 3 === 0) values.push(...values.slice(0, 3).map(v => -v)); // force cancellation
      if (i % 5 === 0) values.push(Number.MIN_VALUE * (random() < 0.5 ? 1 : -1));
      const expected = values.every(v => Object.is(v, -0)) ? -0 : exact(values);
      expect(sumPrecise(values), JSON.stringify(values)).toBe(expected);
      expect(sumPrecise([...values].reverse()), 'order independent').toBe(expected);
    }
  });

  it('accepts any iterable of numbers and rejects everything else', () => {
    expect(sumPrecise(new Set([1, 2]))).toBe(3);
    expect(
      sumPrecise(
        (function* () {
          yield 0.5;
          yield 0.25;
        })(),
      ),
    ).toBe(0.75);
    expect(() => sumPrecise(null)).toThrow(TypeError);
    expect(() => sumPrecise(undefined)).toThrow(TypeError);
    expect(() => sumPrecise(1)).toThrow(TypeError);
    expect(() => sumPrecise('12')).toThrow(TypeError);
    expect(() => sumPrecise([1, 1n] as unknown[])).toThrow(TypeError);
    expect(() => sumPrecise([NaN, '1'] as unknown[])).toThrow(TypeError); // still type-checked after NaN
    let closed = false;
    const iterable = {
      [Symbol.iterator]: () => ({
        next: () => ({ value: 'x', done: false }),
        return: () => {
          closed = true;
          return {};
        },
      }),
    };
    expect(() => sumPrecise(iterable)).toThrow(TypeError);
    expect(closed).toBe(true);
  });
});

describe('Promise.try', () => {
  const promiseTry = impl('Promise', 'try');

  it('calls the callback synchronously with the arguments', async () => {
    const calls: unknown[] = [];
    const promise = promiseTry.call(
      Promise,
      (...args: unknown[]) => {
        calls.push(args);
        return 'done';
      },
      1,
      2,
    );
    expect(calls).toEqual([[1, 2]]);
    expect(promise).toBeInstanceOf(Promise);
    await expect(promise).resolves.toBe('done');
  });

  it('turns thrown errors and rejected promises into rejections', async () => {
    await expect(
      promiseTry.call(Promise, () => {
        throw new RangeError('sync');
      }),
    ).rejects.toThrow(RangeError);
    await expect(promiseTry.call(Promise, () => Promise.reject(new SyntaxError('async')))).rejects.toThrow(SyntaxError);
    await expect(promiseTry.call(Promise, async () => 'awaited')).resolves.toBe('awaited');
    await expect(promiseTry.call(Promise, 'not callable')).rejects.toThrow(TypeError);
  });

  it('uses the constructor it is called on', async () => {
    class Tracked<T> extends Promise<T> {}
    expect(promiseTry.call(Tracked, () => 1)).toBeInstanceOf(Tracked);
    expect(() => promiseTry.call(undefined, () => 1)).toThrow(TypeError);
    expect(() => promiseTry.call(1, () => 1)).toThrow(TypeError);
  });
});

describe('Uint8Array base64 and hex', () => {
  const fromBase64 = impl('Uint8Array', 'fromBase64');
  const fromHex = impl('Uint8Array', 'fromHex');
  const toBase64 = impl('Uint8Array.prototype', 'toBase64');
  const toHex = impl('Uint8Array.prototype', 'toHex');
  const setFromBase64 = impl('Uint8Array.prototype', 'setFromBase64');
  const setFromHex = impl('Uint8Array.prototype', 'setFromHex');
  const bytes = (...values: number[]) => new Uint8Array(values);
  const detached = () => {
    const array = new Uint8Array(4);
    structuredClone(array.buffer, { transfer: [array.buffer] });
    return array;
  };

  it('round-trips random data exactly like Node Buffer', () => {
    let seed = 3;
    for (let length = 0; length < 300; length++) {
      const data = Uint8Array.from({ length: length % 70 }, () => (seed = (seed * 75 + 74) % 65537) & 255);
      const buffer = Buffer.from(data);
      expect(toBase64.call(data)).toBe(buffer.toString('base64'));
      expect(toBase64.call(data, { alphabet: 'base64url', omitPadding: true })).toBe(buffer.toString('base64url'));
      expect(toBase64.call(data, { omitPadding: true })).toBe(buffer.toString('base64').replace(/=+$/, ''));
      expect(toHex.call(data)).toBe(buffer.toString('hex'));
      expect(fromBase64(buffer.toString('base64'))).toEqual(data);
      expect(fromBase64(buffer.toString('base64url'), { alphabet: 'base64url' })).toEqual(data);
      expect(fromBase64(buffer.toString('base64').replace(/=+$/, ''))).toEqual(data);
      expect(fromBase64(buffer.toString('base64'), { lastChunkHandling: 'strict' })).toEqual(data);
      expect(fromHex(buffer.toString('hex'))).toEqual(data);
      expect(fromHex(buffer.toString('hex').toUpperCase())).toEqual(data);
    }
  });

  it('decodes base64 following each lastChunkHandling mode', () => {
    expect(new TextDecoder().decode(fromBase64('SGVsbG8gV29ybGQ='))).toBe('Hello World');
    expect(fromBase64(' SG Vs\nbG8\t=\r\f ')).toEqual(new TextEncoder().encode('Hello'));
    // Non-zero padding bits are ignored unless strict.
    expect(fromBase64('SGVsbG8gV29ybGR=')).toEqual(fromBase64('SGVsbG8gV29ybGQ='));
    expect(() => fromBase64('SGVsbG8gV29ybGR=', { lastChunkHandling: 'strict' })).toThrow(SyntaxError);
    // Missing padding
    expect(fromBase64('ZXhhZg')).toEqual(bytes(101, 120, 97, 102));
    expect(() => fromBase64('ZXhhZg', { lastChunkHandling: 'strict' })).toThrow(SyntaxError);
    expect(fromBase64('ZXhhZg', { lastChunkHandling: 'stop-before-partial' })).toEqual(bytes(101, 120, 97));
    expect(fromBase64('ZXhhZg=', { lastChunkHandling: 'stop-before-partial' })).toEqual(bytes(101, 120, 97));
    expect(fromBase64('ZXhhZg==', { lastChunkHandling: 'strict' })).toEqual(bytes(101, 120, 97, 102));
    for (const invalid of ['Z', 'ZXhhZ', '=', 'Zg=', 'Zg===', 'Zg==Zg==', 'Zm9v=', 'Z m=9', 'ZXhh*', 'ZXhh\u00a0']) {
      expect(() => fromBase64(invalid), invalid).toThrow(SyntaxError);
    }
    expect(() => fromBase64('Zg=')).toThrow(SyntaxError); // one '=' after two characters needs a second
  });

  it('keeps the two alphabets apart', () => {
    expect(fromBase64('-_8', { alphabet: 'base64url' })).toEqual(bytes(251, 255));
    expect(fromBase64('+/8')).toEqual(bytes(251, 255));
    expect(() => fromBase64('+/8', { alphabet: 'base64url' })).toThrow(SyntaxError);
    expect(() => fromBase64('-_8')).toThrow(SyntaxError);
    expect(toBase64.call(bytes(251, 255))).toBe('+/8=');
    expect(toBase64.call(bytes(251, 255), { alphabet: 'base64url' })).toBe('-_8=');
  });

  it('validates arguments, options and receivers', () => {
    expect(() => fromBase64(1)).toThrow(TypeError);
    expect(() => fromBase64('', null)).toThrow(TypeError);
    expect(() => fromBase64('', 'base64')).toThrow(TypeError);
    expect(() => fromBase64('', { alphabet: 'hex' })).toThrow(TypeError);
    expect(() => fromBase64('', { lastChunkHandling: 'lenient' })).toThrow(TypeError);
    expect(() => fromHex(1)).toThrow(TypeError);
    expect(() => fromHex('abc')).toThrow(SyntaxError);
    expect(() => fromHex('zz')).toThrow(SyntaxError);
    expect(() => fromHex('0x')).toThrow(SyntaxError);
    for (const method of [toBase64, toHex]) {
      expect(() => method.call(new Uint16Array(1))).toThrow(TypeError);
      expect(() => method.call([1, 2])).toThrow(TypeError);
      expect(() => method.call(Buffer.from('a').buffer)).toThrow(TypeError);
      expect(() => method.call(detached())).toThrow(TypeError);
    }
    expect(toBase64.call(Buffer.from('hi'))).toBe('aGk='); // Buffer is a Uint8Array
    expect(() => toBase64.call(bytes(1), { alphabet: 'base32' })).toThrow(TypeError);
    expect(toBase64.call(new Uint8Array(new Uint8Array([0, 1, 2, 3]).buffer, 1, 2))).toBe('AQI='); // respects offsets
  });

  it('setFromBase64 writes what fits and reports what it read', () => {
    const target = new Uint8Array(8);
    expect(setFromBase64.call(target, 'SGVsbG8gV29ybGQ=')).toEqual({ read: 8, written: 6 });
    expect(new TextDecoder().decode(target.subarray(0, 6))).toBe('Hello ');
    expect([...target.subarray(6)]).toEqual([0, 0]);
    expect(setFromBase64.call(new Uint8Array(16), 'SGVsbG8gV29ybGQ=')).toEqual({ read: 16, written: 11 });
    expect(setFromBase64.call(new Uint8Array(0), 'SGVs')).toEqual({ read: 0, written: 0 });
    expect(setFromBase64.call(new Uint8Array(3), ' SGVs bG8=')).toEqual({ read: 5, written: 3 });
    expect(setFromBase64.call(new Uint8Array(4), 'SGVsbG8=')).toEqual({ read: 4, written: 3 });
    expect(setFromBase64.call(new Uint8Array(5), 'SGVsbG8=')).toEqual({ read: 8, written: 5 });
    expect(setFromBase64.call(new Uint8Array(8), 'ZXhhZg', { lastChunkHandling: 'stop-before-partial' })).toEqual({
      read: 4,
      written: 3,
    });
    // Bytes before an error are still written.
    const partial = new Uint8Array(6);
    expect(() => setFromBase64.call(partial, 'SGVs*G8=')).toThrow(SyntaxError);
    expect([...partial]).toEqual([72, 101, 108, 0, 0, 0]);
    expect(() => setFromBase64.call(new Uint16Array(4), 'SGVs')).toThrow(TypeError);
    expect(() => setFromBase64.call(new Uint8Array(4), 5)).toThrow(TypeError);
    expect(() => setFromBase64.call(detached(), 'SGVs')).toThrow(TypeError);
  });

  it('setFromHex writes what fits and reports what it read', () => {
    const target = new Uint8Array(4);
    expect(setFromHex.call(target, 'cafe')).toEqual({ read: 4, written: 2 });
    expect([...target]).toEqual([0xca, 0xfe, 0, 0]);
    expect(setFromHex.call(new Uint8Array(1), 'aabb')).toEqual({ read: 2, written: 1 });
    const partial = new Uint8Array(4);
    expect(() => setFromHex.call(partial, 'aabbzz')).toThrow(SyntaxError);
    expect([...partial]).toEqual([0xaa, 0xbb, 0, 0]);
    const odd = new Uint8Array(2);
    expect(() => setFromHex.call(odd, 'aab')).toThrow(SyntaxError);
    expect([...odd]).toEqual([0, 0]);
    expect(() => setFromHex.call([], 'aa')).toThrow(TypeError);
    expect(() => setFromHex.call(detached(), 'aa')).toThrow(TypeError);
  });
});

describe('URL.parse', () => {
  const parse = impl('URL', 'parse');
  const nativeParse = (URL as any).parse as Fn;
  const cases: unknown[][] = [
    ['https://example.com/a?b#c'],
    ['relative/path'],
    ['relative/path', 'https://example.com/dir/'],
    ['/root', 'https://example.com/a/b'],
    ['https://other.test/', 'not a base'],
    ['relative', 'not a base'],
    [''],
    ['', 'https://example.com/x'],
    ['http://[::1]:80/'],
    ['http://exa mple.com'],
    ['file:///C:/doc.pdf'],
    ['chrome-extension://abc/pdf.html'],
    [new URL('https://object.test/')],
    [42, 'https://n.test/'],
    ['https://example.com', undefined],
    ['x', null],
  ];
  it('matches the native URL.parse', () => {
    for (const args of cases) {
      const result = (fn: Fn) => fn(...args)?.href ?? null;
      expect(result(parse), JSON.stringify(args)).toBe(result(nativeParse));
    }
    expect(parse('https://example.com')).toBeInstanceOf(URL);
  });
  it('still throws when an argument cannot be converted to a string', () => {
    expect(() => parse(Symbol('url'))).toThrow(TypeError);
    expect(() => nativeParse(Symbol('url'))).toThrow(TypeError);
    expect(() => parse('x', Symbol('base'))).toThrow(TypeError);
  });
});

describe('Blob and Response bytes()', () => {
  it('resolves to a Uint8Array of the body, like native bytes()', async () => {
    const blobBytes = impl('Blob.prototype', 'bytes');
    const responseBytes = impl('Response.prototype', 'bytes');
    expect(blobBytes).toBe(responseBytes);
    const blob = new Blob(['héllo', new Uint8Array([0, 255])]);
    const result = await blobBytes.call(blob);
    expect(result).toBeInstanceOf(Uint8Array);
    expect(result).toEqual(await (blob as any).bytes());
    const response = await responseBytes.call(new Response('body'));
    expect(response).toEqual(new TextEncoder().encode('body'));
    expect(await responseBytes.call(new Response(null))).toEqual(new Uint8Array());
    const used = new Response('once');
    await used.text();
    await expect(responseBytes.call(used)).rejects.toThrow(TypeError);
  });
});

describe('ReadableStream async iteration', () => {
  const values = impl('ReadableStream.prototype', 'values');
  const nativeValues = (ReadableStream.prototype as any).values as Fn;
  /** A stream of chunks that records cancellation. */
  function stream(chunks: unknown[], log: string[], failAt = -1) {
    let index = 0;
    return new ReadableStream(
      {
        pull(controller) {
          if (index === failAt) controller.error(new RangeError('stream failed'));
          else if (index < chunks.length) controller.enqueue(chunks[index++]);
          else controller.close();
        },
        cancel(reason) {
          log.push(`cancel(${String(reason)})`);
        },
      },
      { highWaterMark: 0 },
    );
  }
  const iterate = (fn: Fn, target: ReadableStream, options?: unknown) => ({
    [Symbol.asyncIterator]: () => fn.call(target, options),
  });
  async function scenario(fn: Fn, run: (fn: Fn, log: string[]) => Promise<unknown>) {
    const log: string[] = [];
    try {
      return { value: await run(fn, log), log };
    } catch (error) {
      return { error: (error as Error).constructor.name, log };
    }
  }
  const scenarios: Record<string, (fn: Fn, log: string[]) => Promise<unknown>> = {
    'reads every chunk and unlocks': async (fn, log) => {
      const target = stream(['a', 'b', 'c'], log);
      const seen = [];
      for await (const chunk of iterate(fn, target)) seen.push(chunk);
      return [seen, target.locked];
    },
    'breaking early cancels the stream': async (fn, log) => {
      const target = stream(['a', 'b', 'c'], log);
      for await (const chunk of iterate(fn, target)) {
        log.push(String(chunk));
        break;
      }
      return target.locked;
    },
    'preventCancel keeps the rest readable': async (fn, log) => {
      const target = stream(['a', 'b', 'c'], log);
      for await (const chunk of iterate(fn, target, { preventCancel: true })) {
        log.push(String(chunk));
        break;
      }
      const reader = target.getReader();
      return [target.locked, await reader.read()];
    },
    'errors reject and unlock': async (fn, log) => {
      const target = stream(['a', 'b'], log, 1);
      try {
        for await (const chunk of iterate(fn, target)) log.push(String(chunk));
      } catch (error) {
        return [(error as Error).message, target.locked];
      }
    },
    'a locked stream cannot be iterated': async (fn, log) => {
      const target = stream(['a'], log);
      target.getReader();
      return fn.call(target);
    },
    'queued next() calls resolve in order, then return() is done': async (fn, log) => {
      const iterator = fn.call(stream(['a', 'b'], log));
      const results = await Promise.all([iterator.next(), iterator.next(), iterator.next(), iterator.return('r')]);
      return [...results, await iterator.next()];
    },
    'return() passes its value to cancel': async (fn, log) => {
      const iterator = fn.call(stream(['a', 'b'], log));
      await iterator.next();
      return [await iterator.return('why'), await iterator.next()];
    },
    'null options are allowed': async (fn, log) => {
      const iterator = fn.call(stream(['a'], log), null);
      return iterator.next();
    },
  };
  for (const [title, run] of Object.entries(scenarios)) {
    it(`matches native behaviour: ${title}`, async () => {
      expect(await scenario(values, run)).toEqual(await scenario(nativeValues, run));
    });
  }
  it('produces async iterators for both entry points', () => {
    expect(impl('ReadableStream.prototype', Symbol.asyncIterator)).toBe(values);
    const iterator = values.call(new ReadableStream());
    expect(iterator[Symbol.asyncIterator]()).toBe(iterator);
  });
});
