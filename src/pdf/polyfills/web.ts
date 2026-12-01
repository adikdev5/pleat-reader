// Promise.try (Chrome 128, Firefox 134, Safari 18.2) and web APIs: URL.parse (Chrome 126, Firefox 126,
// Safari 18), Blob/Response bytes() (Chrome 132, Firefox 128, Safari 18), and ReadableStream async
// iteration (Chrome 124, Firefox 110), which PDF.js uses to read a saved signature.
import { type AnyFunction, type Polyfill, readOptions, requireObject } from './shared';

const AsyncIteratorPrototype = Object.getPrototypeOf(Object.getPrototypeOf(async function* () {}.prototype));

export const webPolyfills: Polyfill[] = [
  { owner: 'Promise', key: 'try', value: promiseTry },
  { owner: 'URL', key: 'parse', value: urlParse },
  { owner: 'Blob.prototype', key: 'bytes', value: bytes },
  { owner: 'Response.prototype', key: 'bytes', value: bytes },
  { owner: 'ReadableStream.prototype', key: 'values', value: streamValues },
  { owner: 'ReadableStream.prototype', key: Symbol.asyncIterator, value: streamValues },
];

function promiseTry(this: unknown, callback: unknown, ...args: unknown[]) {
  requireObject(this, 'Promise.try called on a non-object');
  let resolve!: (value: unknown) => void, reject!: (reason: unknown) => void;
  const promise = new (this as PromiseConstructor)((a, b) => {
    resolve = a;
    reject = b;
  });
  try {
    resolve((callback as AnyFunction)(...args));
  } catch (error) {
    reject(error);
  }
  return promise;
}

function urlParse(url: unknown, base?: unknown) {
  // Argument conversion errors (such as a Symbol) still throw, as they do natively.
  const href = `${url as string}`;
  const baseHref = base === undefined ? undefined : `${base as string}`;
  try {
    return new URL(href, baseHref);
  } catch {
    return null;
  }
}

async function bytes(this: Blob | Response) {
  return new Uint8Array(await this.arrayBuffer());
}

function streamValues(this: ReadableStream, options?: unknown) {
  const preventCancel = Boolean(readOptions(options ?? undefined).preventCancel);
  const reader = this.getReader(); // throws if the stream is locked
  let finished = false;
  let ongoing: Promise<unknown> = Promise.resolve();
  const finish = () => {
    finished = true;
    reader.releaseLock();
  };
  const next = async () => {
    if (finished) return { value: undefined, done: true };
    try {
      const result = await reader.read();
      if (result.done) finish();
      return result.done ? { value: undefined, done: true } : { value: result.value, done: false };
    } catch (error) {
      finish();
      throw error;
    }
  };
  const close = async (value: unknown) => {
    if (finished) return { value, done: true };
    finished = true;
    const cancelled = preventCancel ? undefined : reader.cancel(value);
    reader.releaseLock();
    await cancelled;
    return { value, done: true };
  };
  // Calls are queued so a return() waits for pending next() calls, as native iterators do.
  const queue = <T>(step: () => Promise<T>) => {
    const result = ongoing.then(step, step);
    ongoing = result.catch(() => undefined);
    return result;
  };
  return Object.create(AsyncIteratorPrototype, {
    next: { writable: true, configurable: true, value: () => queue(next) },
    return: { writable: true, configurable: true, value: (value?: unknown) => queue(() => close(value)) },
  });
}
