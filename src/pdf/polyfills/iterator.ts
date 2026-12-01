// Iterator helpers (Chrome 122, Firefox 131, Safari 18.4) and the abstract `Iterator` global.
import { type AnyFunction, methodsOf, type Polyfill, requireObject, toIntegerOrInfinity } from './shared';

interface HelperState {
  generator: Generator;
  source: Source;
  started: boolean;
}

const IteratorPrototype = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
const helperStates = new WeakMap<object, HelperState>();

const IteratorHelperPrototype = Object.create(IteratorPrototype, {
  next: {
    writable: true,
    configurable: true,
    value: function next(this: unknown) {
      const state = helperState(this);
      state.started = true;
      return state.generator.next();
    },
  },
  return: {
    writable: true,
    configurable: true,
    value: function (this: unknown) {
      const state = helperState(this);
      // A generator that never started skips its finally block, so close here.
      if (!state.started) {
        state.started = true;
        state.generator.return(undefined);
        state.source.close();
      }
      return state.generator.return(undefined);
    },
  },
  [Symbol.toStringTag]: { configurable: true, value: 'Iterator Helper' },
});

/** `Iterator` comes first: its prototype methods are installed on it. */
export const iteratorPolyfills: Polyfill[] = [
  { owner: 'globalThis', key: 'Iterator', value: Iterator },
  ...methodsOf('Iterator.prototype', { map, filter, take, drop, flatMap, reduce, toArray, forEach, some, every, find }),
];

/** An underlying iterator plus the bookkeeping needed to close it at most once. */
export class Source {
  done = false;

  constructor(
    readonly iterator: any,
    readonly next: AnyFunction,
  ) {}

  static from(iterator: unknown) {
    requireObject(iterator, 'Iterator helper called on a non-object');
    return new Source(iterator, (iterator as any).next);
  }

  /** Returns the next result. An iterator whose `next` throws is not closed, per spec. */
  step(): { done: boolean; value?: unknown } {
    try {
      const raw: unknown = this.next.call(this.iterator);
      requireObject(raw, 'Iterator result is not an object');
      const result = raw as { done?: unknown; value?: unknown };
      if (result.done) {
        this.done = true;
        return { done: true };
      }
      return { done: false, value: result.value };
    } catch (error) {
      this.done = true;
      throw error;
    }
  }

  /** Normal closing: errors from `return()` propagate. */
  close() {
    if (this.done) return;
    this.done = true;
    const method = this.iterator.return;
    if (method === undefined || method === null) return;
    requireObject(method.call(this.iterator), 'Iterator return() result is not an object');
  }

  /** Closing because of another error: that error wins over any from `return()`. */
  abort(error: unknown): never {
    try {
      this.close();
    } catch {
      /* keep the original error */
    }
    throw error;
  }

  /** Runs a user callback, closing the iterator if it throws. */
  guard<T>(callback: () => T): T {
    try {
      return callback();
    } catch (error) {
      return this.abort(error);
    }
  }
}

function helperState(helper: unknown) {
  const state = helperStates.get(helper as object);
  if (!state) throw new TypeError('Not an iterator helper');
  return state;
}

/** Wraps a lazy helper body so the source is closed on early exit or on error. */
function lazyHelper(source: Source, body: () => Generator): Iterator<unknown> {
  function* run() {
    try {
      yield* body();
    } catch (error) {
      source.abort(error);
    } finally {
      source.close();
    }
  }
  const helper = Object.create(IteratorHelperPrototype);
  helperStates.set(helper, { generator: run(), source, started: false });
  return helper;
}

function validateLimit(source: Source, limit: unknown) {
  const number = source.guard(() => Number(limit));
  if (Number.isNaN(number)) source.abort(new RangeError('limit must be a number'));
  const integer = toIntegerOrInfinity(number);
  if (integer < 0) source.abort(new RangeError('limit must not be negative'));
  return integer;
}

/** The iterator a helper works on, and its callback; the iterator is closed with a TypeError if that can't be called. */
function withCallback(iterator: unknown, callback: unknown, name: string): [Source, AnyFunction] {
  const source: Source = Source.from(iterator);
  if (typeof callback !== 'function') source.abort(new TypeError(`${name} is not a function`));
  return [source, callback as AnyFunction];
}

function map(this: unknown, fn: unknown) {
  const [source, mapper] = withCallback(this, fn, 'mapper');
  return lazyHelper(source, function* () {
    for (let counter = 0; ; counter++) {
      const result = source.step();
      if (result.done) return;
      yield source.guard(() => mapper(result.value, counter));
    }
  });
}

function filter(this: unknown, fn: unknown) {
  const [source, predicate] = withCallback(this, fn, 'predicate');
  return lazyHelper(source, function* () {
    for (let counter = 0; ; counter++) {
      const result = source.step();
      if (result.done) return;
      if (source.guard(() => predicate(result.value, counter))) yield result.value;
    }
  });
}

function take(this: unknown, limit: unknown) {
  const source: Source = Source.from(this);
  let remaining = validateLimit(source, limit);
  return lazyHelper(source, function* () {
    for (;;) {
      if (remaining === 0) return; // the finally block in lazyHelper closes the source
      if (remaining !== Infinity) remaining--;
      const result = source.step();
      if (result.done) return;
      yield result.value;
    }
  });
}

function drop(this: unknown, limit: unknown) {
  const source: Source = Source.from(this);
  let remaining = validateLimit(source, limit);
  return lazyHelper(source, function* () {
    while (remaining > 0) {
      if (remaining !== Infinity) remaining--;
      if (source.step().done) return;
    }
    for (;;) {
      const result = source.step();
      if (result.done) return;
      yield result.value;
    }
  });
}

/** GetIteratorFlattenable with the reject-primitives (and so reject-strings) option. */
function flattenable(value: unknown) {
  requireObject(value, 'flatMap mapper must return an iterable or iterator object');
  const method = (value as any)[Symbol.iterator];
  const iterator = method === undefined || method === null ? value : method.call(value);
  return Source.from(iterator);
}

function flatMap(this: unknown, fn: unknown) {
  const [source, mapper] = withCallback(this, fn, 'mapper');
  return lazyHelper(source, function* () {
    for (let counter = 0; ; counter++) {
      const result = source.step();
      if (result.done) return;
      const inner = source.guard(() => flattenable(mapper(result.value, counter)));
      try {
        for (;;) {
          const item = inner.step();
          if (item.done) break;
          yield item.value;
        }
      } finally {
        inner.close();
      }
    }
  });
}

function reduce(this: unknown, fn: unknown, ...initial: unknown[]) {
  const [source, reducer] = withCallback(this, fn, 'reducer');
  let accumulator: unknown,
    counter = 0;
  if (initial.length) accumulator = initial[0];
  else {
    const first = source.step();
    if (first.done) throw new TypeError('Reduce of empty iterator with no initial value');
    accumulator = first.value;
    counter = 1;
  }
  for (; ; counter++) {
    const result = source.step();
    if (result.done) return accumulator;
    const previous = accumulator;
    accumulator = source.guard(() => reducer(previous, result.value, counter));
  }
}

function toArray(this: unknown) {
  const source: Source = Source.from(this);
  const items: unknown[] = [];
  for (let result = source.step(); !result.done; result = source.step()) items.push(result.value);
  return items;
}

function forEach(this: unknown, fn: unknown) {
  const [source, callback] = withCallback(this, fn, 'callback');
  for (let counter = 0; ; counter++) {
    const result = source.step();
    if (result.done) return;
    source.guard(() => callback(result.value, counter));
  }
}

/** Shared loop for some/every/find: stops (closing the source) at the first decisive item. */
function search(iterator: unknown, predicate: unknown, stopWhen: boolean) {
  const source: Source = Source.from(iterator);
  if (typeof predicate !== 'function') source.abort(new TypeError('predicate is not a function'));
  for (let counter = 0; ; counter++) {
    const result = source.step();
    if (result.done) return { found: false, value: undefined };
    if (Boolean(source.guard(() => predicate(result.value, counter))) === stopWhen) {
      source.close();
      return { found: true, value: result.value };
    }
  }
}

function some(this: unknown, predicate: unknown) {
  return search(this, predicate, true).found;
}

function every(this: unknown, predicate: unknown) {
  return !search(this, predicate, false).found;
}

function find(this: unknown, predicate: unknown) {
  return search(this, predicate, true).value;
}

/** The abstract `Iterator` global; PDF.js reads `Iterator.prototype` at load time. */
// eslint-disable-next-line sonarjs/no-globals-shadowing -- this is the polyfill for that global
function Iterator(this: unknown) {
  if (new.target === undefined || new.target === Iterator)
    throw new TypeError('Iterator cannot be constructed directly');
}

Object.defineProperty(Iterator, 'prototype', { value: IteratorPrototype, writable: false });
