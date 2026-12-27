import { createHash } from 'node:crypto';
import { isArrayBuffer, isSharedArrayBuffer } from 'node:util/types';

const HASH_NAMES = new Map([
  ['SHA-1', 'sha1'],
  ['SHA-256', 'sha256'],
  ['SHA-384', 'sha384'],
  ['SHA-512', 'sha512'],
]);

const subtlePrototype: SubtleCrypto = Object.getPrototypeOf(crypto.subtle);
const nativeDigest = subtlePrototype.digest.bind(crypto.subtle);

function hashName(algorithm: AlgorithmIdentifier): string | undefined {
  const name = typeof algorithm === 'string' ? algorithm : algorithm?.name;
  return typeof name === 'string' ? HASH_NAMES.get(name.toUpperCase()) : undefined;
}

function inputBytes(data: BufferSource): Uint8Array | undefined {
  if (isArrayBuffer(data)) return new Uint8Array(data);
  if (!ArrayBuffer.isView(data) || isSharedArrayBuffer(data.buffer)) return undefined;
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

async function digestOnTestThread(
  algorithm: AlgorithmIdentifier,
  data: BufferSource,
): Promise<ArrayBuffer> {
  const hash = hashName(algorithm);
  const bytes = inputBytes(data);
  if (hash === undefined || bytes === undefined) return nativeDigest(algorithm, data);
  return Uint8Array.from(createHash(hash).update(bytes).digest()).buffer;
}

Object.defineProperty(crypto.subtle, 'digest', {
  configurable: true,
  writable: true,
  value: digestOnTestThread,
});
