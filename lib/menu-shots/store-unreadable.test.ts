import { afterEach, describe, expect, it, vi } from 'vitest';

import { shotBytes } from './store';

vi.mock('next/cache', () => ({ cacheLife: () => undefined }));

const address = { prefix: '42-1', locale: 'pt', size: 'phone', kind: 'window', file: 'bio.img' };

const release = (manifest: object, picture = new Uint8Array([1])) =>
  vi.fn(async (url: string, _init?: RequestInit) =>
    url.endsWith('manifest.json') ? Response.json(manifest) : new Response(picture),
  );

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('menu shot store with no readable manifest', () => {
  it.each([
    ['a manifest without a prefix', {}],
    ['a prefix that leaves the release', { prefix: '../other' }],
  ])('answers nothing for %s', async (_case, manifest) => {
    vi.stubGlobal('fetch', release(manifest));
    expect(await shotBytes(address)).toBeNull();
  });

  it('answers nothing when the release has no such picture', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
    expect(await shotBytes(address)).toBeNull();
  });

  it('serves only the sets the manifest lists, and asks for no other picture', async () => {
    const fetched = release({ prefix: '42-1', prefixes: ['42-1', '41-1'] });
    vi.stubGlobal('fetch', fetched);
    expect(await shotBytes({ ...address, prefix: '41-1' })).not.toBeNull();
    fetched.mockClear();
    expect(await shotBytes({ ...address, prefix: '7-7' })).toBeNull();
    expect(fetched.mock.calls.map(([url]) => String(url).split('/').at(-1))).toEqual([
      'manifest.json',
      'manifest.json',
    ]);
  });
});
