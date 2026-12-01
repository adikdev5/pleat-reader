// Math.sumPrecise (Firefox 137; not in Chrome 120). Shewchuk's exact summation with overflow
// tracking, following the proposal's reference implementation: https://github.com/tc39/proposal-math-sum
import type { Polyfill } from './shared';

const MAX_DOUBLE = Number.MAX_VALUE;
const MAX_ULP = 2 ** (1023 - 52);

export const sumPolyfills: Polyfill[] = [{ owner: 'Math', key: 'sumPrecise', value: sumPrecise }];

/** Error-free addition; requires |x| >= |y|. */
function twoSum(x: number, y: number) {
  const hi = x + y;
  return { hi, lo: y - (hi - x) };
}

function sumPrecise(items: unknown) {
  if (items === null || items === undefined) throw new TypeError('Math.sumPrecise requires an iterable');
  const partials: number[] = [];
  let overflow = 0; // multiples of 2**1024 held outside the partials
  let nan = false,
    plusInfinity = false,
    minusInfinity = false,
    finite = false;
  for (const value of items as Iterable<unknown>) {
    if (typeof value !== 'number') throw new TypeError('Math.sumPrecise requires numbers'); // for-of closes the iterator
    if (Number.isNaN(value)) nan = true;
    else if (value === Infinity) plusInfinity = true;
    else if (value === -Infinity) minusInfinity = true;
    else if (!Object.is(value, -0)) {
      finite = true;
      overflow += addPartial(partials, value);
    }
  }
  if (nan || (plusInfinity && minusInfinity)) return NaN;
  if (plusInfinity) return Infinity;
  if (minusInfinity) return -Infinity;
  if (!finite) return -0; // the sum of nothing, or of -0 only
  return roundPartials(partials, overflow);
}

/**
 * Adds `value` to the partials, which stay non-overlapping and ordered from the smallest. Returns the
 * multiples of 2**1024 that overflowed.
 */
function addPartial(partials: number[], value: number): number {
  let overflow = 0;
  let x = value;
  let used = 0;
  for (let y of partials) {
    if (Math.abs(x) < Math.abs(y)) [x, y] = [y, x];
    let { hi, lo } = twoSum(x, y);
    if (Math.abs(hi) === Infinity) {
      const sign = hi === Infinity ? 1 : -1;
      overflow += sign;
      x = x - sign * 2 ** 1023 - sign * 2 ** 1023;
      if (Math.abs(x) < Math.abs(y)) [x, y] = [y, x];
      ({ hi, lo } = twoSum(x, y));
    }
    if (lo !== 0) partials[used++] = lo;
    x = hi;
  }
  partials.length = used;
  if (x !== 0) partials.push(x);
  return overflow;
}

/** The exact total of the partials and the overflow, rounded to the nearest double. */
function roundPartials(partials: number[], overflow: number): number {
  let hi = 0;
  if (overflow !== 0) {
    const folded = foldOverflow(partials, overflow);
    if ('total' in folded) return folded.total;
    hi = folded.hi;
  }
  // Add the partials from the largest, stopping once precision is lost.
  let lo = 0;
  let n = partials.length - 1;
  while (n >= 0) {
    ({ hi, lo } = twoSum(hi, partials[n--]));
    if (lo !== 0) break;
  }
  // A remainder of exactly half an ULP rounds by the sign of the next partial.
  if (n >= 0 && ((lo < 0 && partials[n] < 0) || (lo > 0 && partials[n] > 0))) {
    const y = lo * 2;
    const x = hi + y;
    if (y === x - hi) hi = x;
  }
  return hi;
}

/**
 * Folds the overflow into the largest partial. Gives the final total when it is out of range, and
 * otherwise the new largest value, leaving any remainder at the top of the partials.
 */
function foldOverflow(partials: number[], overflow: number): { total: number } | { hi: number } {
  const next = partials.pop() ?? 0;
  if (Math.abs(overflow) > 1 || (overflow > 0 && next > 0) || (overflow < 0 && next < 0)) {
    return { total: overflow > 0 ? Infinity : -Infinity };
  }
  // Halve everything so the arithmetic itself cannot overflow.
  const halves = twoSum(overflow * 2 ** 1023, next / 2);
  const hi = halves.hi;
  const lo = halves.lo * 2;
  if (Math.abs(2 * hi) === Infinity) return { total: pastMaxValue(hi, lo, partials.at(-1) ?? 0) };
  if (lo !== 0) partials.push(lo);
  return { hi: hi * 2 };
}

/** A total past MAX_VALUE: exactly half an ULP above rounds to Infinity unless a smaller partial pulls it back. */
function pastMaxValue(hi: number, lo: number, below: number) {
  const sign = hi > 0 ? 1 : -1;
  const pulledBack = hi === sign * 2 ** 1023 && lo === -sign * (MAX_ULP / 2) && sign * below < 0;
  return sign * (pulledBack ? MAX_DOUBLE : Infinity);
}
