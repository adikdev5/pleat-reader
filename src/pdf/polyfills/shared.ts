// What every polyfill group shares: the entry shape and the argument checks the specifications ask for.
export type AnyFunction = (...args: any[]) => any;

export interface Polyfill {
  /** Dotted path from the global object, or `globalThis` for a global binding. */
  owner: string;
  key: PropertyKey;
  value: AnyFunction;
}

/** One entry per function, all on the same owner. */
export function methodsOf(owner: string, functions: Record<string, AnyFunction>): Polyfill[] {
  return Object.entries(functions).map(([key, value]) => ({ owner, key, value }));
}

export function requireObject(value: unknown, message: string): asserts value is object {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) throw new TypeError(message);
}

export function requireCallable(value: unknown, name: string): asserts value is AnyFunction {
  if (typeof value !== 'function') throw new TypeError(`${name} is not a function`);
}

/** ECMAScript ToIntegerOrInfinity. */
export function toIntegerOrInfinity(value: unknown) {
  const number = Number(value);
  return Number.isNaN(number) ? 0 : Math.trunc(number) + 0;
}

export function readOptions(options: unknown): Record<string, unknown> {
  if (options === undefined) return {};
  requireObject(options, 'Options must be an object');
  return options as Record<string, unknown>;
}
