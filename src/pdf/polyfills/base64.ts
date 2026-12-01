// Uint8Array base64 and hex (Chrome 140, Firefox 133, Safari 18.2).
import { methodsOf, type Polyfill, readOptions } from './shared';

type Alphabet = 'base64' | 'base64url';
type LastChunkHandling = 'loose' | 'strict' | 'stop-before-partial';

interface Decoded {
  read: number;
  bytes: number[];
  error?: SyntaxError;
}

/** How far decoding got: the characters consumed by whole chunks, their bytes, and the chunk being read. */
interface Progress {
  read: number;
  bytes: number[];
  chunk: string;
}

const typedArrayTag = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype),
  Symbol.toStringTag,
)!.get!;

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export const base64Polyfills: Polyfill[] = [
  ...methodsOf('Uint8Array', { fromBase64, fromHex }),
  ...methodsOf('Uint8Array.prototype', { setFromBase64, setFromHex, toBase64, toHex }),
];

function requireUint8Array(value: unknown): Uint8Array {
  if (typedArrayTag.call(value) !== 'Uint8Array') throw new TypeError('Receiver must be a Uint8Array');
  return value as Uint8Array;
}

function requireAttached(bytes: Uint8Array) {
  if ((bytes.buffer as { detached?: boolean }).detached) throw new TypeError('ArrayBuffer is detached');
}

function requireString(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('Argument must be a string');
  return value;
}

function readAlphabet(options: Record<string, unknown>): Alphabet {
  const alphabet = options.alphabet ?? 'base64';
  if (alphabet !== 'base64' && alphabet !== 'base64url')
    throw new TypeError('alphabet must be "base64" or "base64url"');
  return alphabet;
}

function readLastChunkHandling(options: Record<string, unknown>): LastChunkHandling {
  const handling = options.lastChunkHandling ?? 'loose';
  if (handling !== 'loose' && handling !== 'strict' && handling !== 'stop-before-partial') {
    throw new TypeError('lastChunkHandling must be "loose", "strict" or "stop-before-partial"');
  }
  return handling;
}

function skipWhitespace(text: string, index: number) {
  while (index < text.length && '\t\n\f\r '.includes(text[index])) index++;
  return index;
}

/** The base64 digit `char` stands for in `alphabet`, or undefined if it isn't one. */
function standardDigit(char: string, alphabet: Alphabet): string | undefined {
  if (alphabet === 'base64') return BASE64.includes(char) ? char : undefined;
  if (char === '+' || char === '/') return undefined;
  const digit = ({ '-': '+', _: '/' } as Record<string, string>)[char] ?? char;
  return BASE64.includes(digit) ? digit : undefined;
}

/** Decodes 2-4 base64 characters; missing characters count as zero bits. */
function decodeChunk(chunk: string, strict: boolean): number[] {
  const bits = [...chunk.padEnd(4, 'A')].reduce((total, char) => total * 64 + BASE64.indexOf(char), 0);
  const bytes = [bits >> 16, (bits >> 8) & 255, bits & 255];
  const kept = chunk.length - 1;
  if (strict && bytes.slice(kept).some(Boolean)) throw new SyntaxError('Extra bits in the final base64 chunk');
  return bytes.slice(0, kept);
}

/** Whether one more digit would make the chunk decode to more bytes than there is room for. */
function noRoomForDigit(chunk: string, room: number) {
  return (room === 1 && chunk.length === 2) || (room === 2 && chunk.length === 3);
}

const failed = ({ read, bytes }: Progress, message: string): Decoded => ({
  read,
  bytes,
  error: new SyntaxError(message),
});

/** The spec's FromBase64 operation: decodes as much as fits, reporting an error rather than throwing. */
function fromBase64Text(
  text: string,
  alphabet: Alphabet,
  lastChunkHandling: LastChunkHandling,
  maxLength = Infinity,
): Decoded {
  const progress: Progress = { read: 0, bytes: [], chunk: '' };
  if (maxLength === 0) return progress;
  let index = 0;
  for (;;) {
    index = skipWhitespace(text, index);
    if (index === text.length) return atEnd(text, progress, lastChunkHandling);
    const char = text[index++];
    if (char === '=') return atPadding(text, index, progress, lastChunkHandling);
    const digit = standardDigit(char, alphabet);
    if (!digit) return failed(progress, `Invalid ${alphabet} character ${JSON.stringify(char)}`);
    if (noRoomForDigit(progress.chunk, maxLength - progress.bytes.length)) return progress;
    progress.chunk += digit;
    if (progress.chunk.length < 4) continue;
    progress.bytes.push(...decodeChunk(progress.chunk, false));
    progress.chunk = '';
    progress.read = index;
    if (progress.bytes.length === maxLength) return progress;
  }
}

/** The text ended without padding: the last chunk is decoded, dropped or an error, by `lastChunkHandling`. */
function atEnd(text: string, progress: Progress, lastChunkHandling: LastChunkHandling): Decoded {
  const { read, bytes, chunk } = progress;
  if (chunk.length === 0) return { read: text.length, bytes };
  if (lastChunkHandling === 'stop-before-partial') return { read, bytes };
  if (lastChunkHandling === 'strict' || chunk.length === 1) return failed(progress, 'Incomplete base64 chunk');
  bytes.push(...decodeChunk(chunk, false));
  return { read: text.length, bytes };
}

/** An `=` just before `index`: the padding has to complete the chunk and end the text. */
function atPadding(text: string, index: number, progress: Progress, lastChunkHandling: LastChunkHandling): Decoded {
  const { read, bytes, chunk } = progress;
  if (chunk.length < 2) return failed(progress, 'Unexpected base64 padding');
  index = skipWhitespace(text, index);
  if (chunk.length === 2) {
    if (index === text.length) {
      return lastChunkHandling === 'stop-before-partial'
        ? { read, bytes }
        : failed(progress, 'Incomplete base64 padding');
    }
    if (text[index] === '=') index = skipWhitespace(text, index + 1);
  }
  if (index < text.length) return failed(progress, 'Unexpected data after base64 padding');
  try {
    bytes.push(...decodeChunk(chunk, lastChunkHandling === 'strict'));
  } catch (error) {
    return { read, bytes, error: error as SyntaxError };
  }
  return { read: text.length, bytes };
}

/** The spec's FromHex operation. */
function fromHexText(text: string, maxLength = Infinity): Decoded {
  const bytes: number[] = [];
  if (text.length % 2 !== 0) return { read: 0, bytes, error: new SyntaxError('Hex string must have an even length') };
  let read = 0;
  while (read < text.length && bytes.length < maxLength) {
    const pair = text.slice(read, read + 2);
    if (!/^[0-9a-fA-F]{2}$/.test(pair))
      return { read, bytes, error: new SyntaxError(`Invalid hex digits ${JSON.stringify(pair)}`) };
    bytes.push(parseInt(pair, 16));
    read += 2;
  }
  return { read, bytes };
}

function writeDecoded(target: Uint8Array, decoded: Decoded) {
  requireAttached(target);
  target.set(decoded.bytes);
  if (decoded.error) throw decoded.error;
  return { read: decoded.read, written: decoded.bytes.length };
}

function fromBase64(text: unknown, options?: unknown) {
  const string = requireString(text);
  const settings = readOptions(options);
  const decoded = fromBase64Text(string, readAlphabet(settings), readLastChunkHandling(settings));
  if (decoded.error) throw decoded.error;
  return new Uint8Array(decoded.bytes);
}

function fromHex(text: unknown) {
  const decoded = fromHexText(requireString(text));
  if (decoded.error) throw decoded.error;
  return new Uint8Array(decoded.bytes);
}

function setFromBase64(this: unknown, text: unknown, options?: unknown) {
  const target = requireUint8Array(this);
  const string = requireString(text);
  const settings = readOptions(options);
  const alphabet = readAlphabet(settings);
  const lastChunkHandling = readLastChunkHandling(settings);
  requireAttached(target);
  return writeDecoded(target, fromBase64Text(string, alphabet, lastChunkHandling, target.length));
}

function setFromHex(this: unknown, text: unknown) {
  const target = requireUint8Array(this);
  const string = requireString(text);
  requireAttached(target);
  return writeDecoded(target, fromHexText(string, target.length));
}

function toBase64(this: unknown, options?: unknown) {
  const bytes = requireUint8Array(this);
  const settings = readOptions(options);
  const alphabet = readAlphabet(settings);
  const omitPadding = Boolean(settings.omitPadding);
  requireAttached(bytes);
  const digits = alphabet === 'base64' ? BASE64 : BASE64.slice(0, 62) + '-_';
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const count = Math.min(3, bytes.length - i);
    const bits = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    for (let j = 0; j <= count; j++) output += digits[(bits >> (18 - 6 * j)) & 63];
    if (!omitPadding) output += '='.repeat(3 - count);
  }
  return output;
}

function toHex(this: unknown) {
  const bytes = requireUint8Array(this);
  requireAttached(bytes);
  let output = '';
  for (const byte of bytes) output += byte.toString(16).padStart(2, '0');
  return output;
}
