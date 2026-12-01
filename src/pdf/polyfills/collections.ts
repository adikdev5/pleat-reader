// Set methods (Chrome 122, Firefox 127, Safari 17) and Map/WeakMap upsert (only in the newest
// browsers; not in Chrome 120).
import { Source } from './iterator';
import {
  type AnyFunction,
  methodsOf,
  type Polyfill,
  requireCallable,
  requireObject,
  toIntegerOrInfinity,
} from './shared';

interface SetRecord {
  set: object;
  size: number;
  has: AnyFunction;
  keys: AnyFunction;
}

const setSize = Object.getOwnPropertyDescriptor(Set.prototype, 'size')!.get!;
const { has: setHas, add: setAdd, delete: setDelete, values: setValues } = Set.prototype;

export const collectionPolyfills: Polyfill[] = [
  ...methodsOf('Set.prototype', {
    union,
    intersection,
    difference,
    symmetricDifference,
    isSubsetOf,
    isSupersetOf,
    isDisjointFrom,
  }),
  ...methodsOf(
    'Map.prototype',
    upsert(Map.prototype, () => true),
  ),
  ...methodsOf('WeakMap.prototype', upsert(WeakMap.prototype, canBeHeldWeakly)),
];

/** Size of a real Set; throws TypeError for anything else, like the native methods. */
function thisSetSize(value: unknown): number {
  return setSize.call(value);
}

function copySet(set: unknown) {
  const copy = new Set();
  for (const item of setValues.call(set as Set<unknown>)) setAdd.call(copy, item);
  return copy;
}

/** GetSetRecord: `other` only needs to be set-like (size, has and keys). */
function setRecord(other: unknown): SetRecord {
  requireObject(other, 'Set operation argument must be an object');
  const rawSize = (other as any).size;
  const number = Number(rawSize);
  if (Number.isNaN(number)) throw new TypeError('Set-like size must be a number');
  const size = toIntegerOrInfinity(number);
  if (size < 0) throw new RangeError('Set-like size must not be negative');
  const has = (other as any).has;
  requireCallable(has, 'Set-like has');
  const keys = (other as any).keys;
  requireCallable(keys, 'Set-like keys');
  return { set: other, size, has, keys };
}

function otherHas(record: SetRecord, value: unknown) {
  return Boolean(record.has.call(record.set, value));
}

/** Iterates `other.keys()`; the callback returns true to stop early (closing the iterator). */
function eachOtherKey(record: SetRecord, callback: (key: unknown) => boolean | void) {
  const source = Source.from(record.keys.call(record.set));
  for (let result = source.step(); !result.done; result = source.step()) {
    if (callback(result.value)) {
      source.close();
      return;
    }
  }
}

function union(this: unknown, other: unknown) {
  thisSetSize(this);
  const record = setRecord(other);
  const result = copySet(this);
  eachOtherKey(record, key => {
    setAdd.call(result, key);
  });
  return result;
}

function intersection(this: unknown, other: unknown) {
  const size = thisSetSize(this);
  const record = setRecord(other);
  const result = new Set();
  if (size <= record.size) {
    for (const item of setValues.call(this as Set<unknown>)) {
      if (otherHas(record, item)) setAdd.call(result, item);
    }
  } else {
    eachOtherKey(record, key => {
      if (setHas.call(this as Set<unknown>, key)) setAdd.call(result, key);
    });
  }
  return result;
}

function difference(this: unknown, other: unknown) {
  const size = thisSetSize(this);
  const record = setRecord(other);
  const result = copySet(this);
  if (size <= record.size) {
    for (const item of setValues.call(this as Set<unknown>)) {
      if (otherHas(record, item)) setDelete.call(result, item);
    }
  } else {
    eachOtherKey(record, key => {
      setDelete.call(result, key);
    });
  }
  return result;
}

function symmetricDifference(this: unknown, other: unknown) {
  thisSetSize(this);
  const record = setRecord(other);
  const result = copySet(this);
  eachOtherKey(record, key => {
    if (setHas.call(this as Set<unknown>, key)) setDelete.call(result, key);
    else setAdd.call(result, key);
  });
  return result;
}

function isSubsetOf(this: unknown, other: unknown) {
  const size = thisSetSize(this);
  const record = setRecord(other);
  if (size > record.size) return false;
  for (const item of setValues.call(this as Set<unknown>)) {
    if (!otherHas(record, item)) return false;
  }
  return true;
}

function isSupersetOf(this: unknown, other: unknown) {
  const size = thisSetSize(this);
  const record = setRecord(other);
  if (size < record.size) return false;
  let superset = true;
  eachOtherKey(record, key => {
    if (setHas.call(this as Set<unknown>, key)) return false;
    superset = false;
    return true;
  });
  return superset;
}

function isDisjointFrom(this: unknown, other: unknown) {
  const size = thisSetSize(this);
  const record = setRecord(other);
  if (size <= record.size) {
    for (const item of setValues.call(this as Set<unknown>)) {
      if (otherHas(record, item)) return false;
    }
    return true;
  }
  let disjoint = true;
  eachOtherKey(record, key => {
    if (!setHas.call(this as Set<unknown>, key)) return false;
    disjoint = false;
    return true;
  });
  return disjoint;
}

function upsert(
  methods: { has: AnyFunction; get: AnyFunction; set: AnyFunction },
  validKey: (key: unknown) => boolean,
) {
  return {
    getOrInsert(this: unknown, key: unknown, value: unknown) {
      if (methods.has.call(this, key)) return methods.get.call(this, key);
      methods.set.call(this, key, value);
      return value;
    },
    getOrInsertComputed(this: unknown, key: unknown, callback: unknown) {
      methods.has.call(this, key); // throws for a wrong receiver before anything else
      requireCallable(callback, 'getOrInsertComputed callback');
      if (!validKey(key)) throw new TypeError('Invalid value used as weak map key');
      if (methods.has.call(this, key)) return methods.get.call(this, key);
      const value = callback(Object.is(key, -0) ? 0 : key);
      methods.set.call(this, key, value); // overwrites anything the callback inserted
      return value;
    },
  };
}

function canBeHeldWeakly(key: unknown) {
  return (
    (typeof key === 'object' && key !== null) ||
    typeof key === 'function' ||
    (typeof key === 'symbol' && Symbol.keyFor(key) === undefined)
  );
}
