import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settlesWithoutAnEventLoopTurn } from '@/tests/support/microtask-settlement';

const subtlePrototype: SubtleCrypto = Object.getPrototypeOf(crypto.subtle);
const nativeDigest = subtlePrototype.digest.bind(crypto.subtle);
const text = new TextEncoder().encode('203.0.113.7salt');

const hex = (digest: ArrayBuffer) => Buffer.from(digest).toString('hex');

async function failureOf(work: Promise<unknown>) {
  const error = await work.then(
    () => undefined,
    (reason: Error) => reason,
  );
  return { name: error?.name, message: error?.message };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('crypto.subtle.digest in a unit test', () => {
  it('settles before the event loop turns, so a fake clock cannot pass it', async () => {
    const work = crypto.subtle.digest('SHA-256', text);

    expect(await settlesWithoutAnEventLoopTurn(work)).toBe(true);
  });

  it('is told apart from the native digest, which needs the thread pool', async () => {
    const work = nativeDigest('SHA-256', text);

    expect(await settlesWithoutAnEventLoopTurn(work)).toBe(false);
    await work;
  });

  it('stays off the thread pool after a test restores its mocks and global stubs', async () => {
    vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(new ArrayBuffer(0));
    vi.restoreAllMocks();
    vi.stubGlobal('crypto', { subtle: {} });
    vi.unstubAllGlobals();

    const work = crypto.subtle.digest('SHA-256', text);

    expect(await settlesWithoutAnEventLoopTurn(work)).toBe(true);
  });

  it.each([
    ['SHA-1', 'sha1'],
    ['SHA-256', 'sha256'],
    ['SHA-384', 'sha384'],
    ['SHA-512', 'sha512'],
  ])('gives the native bytes for %s', async (algorithm, name) => {
    const expected = createHash(name).update(text).digest('hex');

    expect(hex(await crypto.subtle.digest(algorithm, text))).toBe(expected);
    expect(hex(await nativeDigest(algorithm, text))).toBe(expected);
  });

  it.each<[string, AlgorithmIdentifier, BufferSource]>([
    ['a lower case name', 'sha-256', text],
    ['an algorithm object', { name: 'SHA-256' }, text],
    ['an ArrayBuffer', 'SHA-256', text.slice().buffer],
    ['a view into part of a buffer', 'SHA-256', text.subarray(3, 9)],
    ['a DataView', 'SHA-256', new DataView(text.slice().buffer, 2, 5)],
  ])('gives the native bytes for %s', async (_, algorithm, data) => {
    expect(hex(await crypto.subtle.digest(algorithm, data))).toBe(
      hex(await nativeDigest(algorithm, data)),
    );
  });

  it.each<[string, AlgorithmIdentifier, unknown]>([
    ['an unknown algorithm', 'MD5', text],
    ['an algorithm without a name', {} as Algorithm, text],
    ['text in place of bytes', 'SHA-256', '203.0.113.7'],
    ['shared memory', 'SHA-256', new Uint8Array(new SharedArrayBuffer(4))],
  ])('refuses %s with the native error', async (_, algorithm, data) => {
    const native = await failureOf(nativeDigest(algorithm, data as BufferSource));

    expect(native.name).toEqual(expect.any(String));
    expect(await failureOf(crypto.subtle.digest(algorithm, data as BufferSource))).toEqual(native);
  });
});
