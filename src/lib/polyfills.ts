/**
 * Compatibility shims for PDF.js and older WebViews.
 *
 * pdfjs-dist 4+ uses the ES2023/ES2025 Uint8Array helpers (toHex, toBase64,
 * fromBase64, ...) and Promise.withResolvers. Some Android WebViews and older
 * browsers implement the rest of the app but not these newer methods. Loading
 * this module before the PDF parser keeps the parser from crashing with
 * "a.toHex is not a function".
 */

type AnyRecord = Record<string, any>;

function define(target: AnyRecord, name: string, value: unknown): void {
  if (typeof target[name] === 'function') return;
  try {
    Object.defineProperty(target, name, {
      configurable: true,
      writable: true,
      value,
    });
  } catch {
    try {
      target[name] = value;
    } catch {
      // A frozen built-in is unusual; PDF.js will report its own error.
    }
  }
}

const uint8Proto = Uint8Array.prototype as unknown as AnyRecord;
const uint8Ctor = Uint8Array as unknown as AnyRecord;

define(uint8Proto, 'toHex', function toHex(this: Uint8Array): string {
  let output = '';
  for (let index = 0; index < this.length; index += 1) {
    output += this[index].toString(16).padStart(2, '0');
  }
  return output;
});

define(uint8Proto, 'toBase64', function toBase64(this: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < this.length; index += chunk) {
    binary += String.fromCharCode(...this.subarray(index, index + chunk));
  }
  return btoa(binary);
});

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

define(uint8Ctor, 'fromBase64', function fromBase64(value: string): Uint8Array {
  return decodeBase64(String(value));
});

define(uint8Proto, 'setFromBase64', function setFromBase64(this: Uint8Array, value: string) {
  const bytes = decodeBase64(String(value));
  const written = Math.min(bytes.length, this.length);
  this.set(bytes.subarray(0, written));
  return { read: String(value).length, written };
});

define(uint8Ctor, 'fromHex', function fromHex(value: string): Uint8Array {
  const text = String(value);
  if (text.length % 2 !== 0) throw new SyntaxError('Invalid hex string');
  const bytes = new Uint8Array(text.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = Number.parseInt(text.slice(index * 2, index * 2 + 2), 16);
    if (Number.isNaN(byte)) throw new SyntaxError('Invalid hex string');
    bytes[index] = byte;
  }
  return bytes;
});

define(uint8Proto, 'setFromHex', function setFromHex(this: Uint8Array, value: string) {
  const bytes = (uint8Ctor.fromHex as (text: string) => Uint8Array)(String(value));
  const written = Math.min(bytes.length, this.length);
  this.set(bytes.subarray(0, written));
  return { read: String(value).length, written };
});

const promiseCtor = Promise as unknown as AnyRecord;

define(promiseCtor, 'withResolvers', function withResolvers<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
});

define(promiseCtor, 'try', function promiseTry<T>(callback: (...args: any[]) => T | PromiseLike<T>, ...args: any[]) {
  return new Promise<T>((resolve, reject) => {
    try {
      resolve(callback(...args));
    } catch (error) {
      reject(error);
    }
  });
});

const arrayProto = Array.prototype as unknown as AnyRecord;

define(arrayProto, 'at', function at(this: unknown[], index: number) {
  const length = this.length;
  const normalized = Math.trunc(index) || 0;
  const actual = normalized < 0 ? length + normalized : normalized;
  return actual < 0 || actual >= length ? undefined : this[actual];
});

define(arrayProto, 'findLast', function findLast<T>(this: T[], predicate: (value: T, index: number, array: T[]) => unknown) {
  for (let index = this.length - 1; index >= 0; index -= 1) {
    if (predicate(this[index], index, this)) return this[index];
  }
  return undefined;
});

define(arrayProto, 'findLastIndex', function findLastIndex<T>(this: T[], predicate: (value: T, index: number, array: T[]) => unknown) {
  for (let index = this.length - 1; index >= 0; index -= 1) {
    if (predicate(this[index], index, this)) return index;
  }
  return -1;
});

define(arrayProto, 'toReversed', function toReversed<T>(this: T[]) {
  return this.slice().reverse();
});

define(arrayProto, 'toSorted', function toSorted<T>(this: T[], compareFn?: (a: T, b: T) => number) {
  return this.slice().sort(compareFn);
});

define(arrayProto, 'toSpliced', function toSpliced<T>(this: T[], start: number, deleteCount?: number, ...items: T[]) {
  const copy = this.slice();
  if (deleteCount === undefined) copy.splice(start);
  else copy.splice(start, deleteCount, ...items);
  return copy;
});

define(arrayProto, 'with', function withValue<T>(this: T[], index: number, value: T) {
  const normalized = Math.trunc(index) || 0;
  const actual = normalized < 0 ? this.length + normalized : normalized;
  if (actual < 0 || actual >= this.length) throw new RangeError('Invalid index');
  const copy = this.slice();
  copy[actual] = value;
  return copy;
});

const arrayCtor = Array as unknown as AnyRecord;
define(arrayCtor, 'fromAsync', async function fromAsync<T>(iterable: Iterable<T> | AsyncIterable<T>) {
  const result: T[] = [];
  for await (const item of iterable) result.push(item);
  return result;
});

const stringProto = String.prototype as unknown as AnyRecord;
define(stringProto, 'at', function at(this: string, index: number) {
  const normalized = Math.trunc(index) || 0;
  const actual = normalized < 0 ? this.length + normalized : normalized;
  return actual < 0 || actual >= this.length ? undefined : this[actual];
});

const math = Math as unknown as AnyRecord;
define(math, 'sumPrecise', function sumPrecise(values: Iterable<number>) {
  let total = 0;
  for (const value of values) total += Number(value);
  return total;
});

const objectCtor = Object as unknown as AnyRecord;
define(objectCtor, 'groupBy', function groupBy<T>(values: Iterable<T>, keyFn: (value: T, index: number) => PropertyKey) {
  const result: Record<PropertyKey, T[]> = {};
  let index = 0;
  for (const value of values) {
    const key = keyFn(value, index);
    (result[key] ??= []).push(value);
    index += 1;
  }
  return result;
});

const mapCtor = Map as unknown as AnyRecord;
define(mapCtor, 'groupBy', function groupBy<T>(values: Iterable<T>, keyFn: (value: T, index: number) => unknown) {
  const result = new Map<unknown, T[]>();
  let index = 0;
  for (const value of values) {
    const key = keyFn(value, index);
    const group = result.get(key) ?? [];
    group.push(value);
    result.set(key, group);
    index += 1;
  }
  return result;
});

export {};
