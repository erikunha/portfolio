import { afterEach, describe, expect, it, vi } from 'vitest';

import { shotAssetName, shotBytes } from './store';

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

describe('menu shot store', () => {
  it('names the release asset of a known picture', () => {
    expect(shotAssetName(address)).toBe('pt-phone-window-bio.img');
  });

  it.each([
    { locale: 'es' },
    { size: 'tablet' },
    { kind: 'manifest' },
    { file: 'bio.png' },
    { file: 'unknown.img' },
    { file: '../bio.img' },
  ])('refuses %o without asking the release', async (change) => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    expect(await shotBytes({ ...address, ...change })).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  it('ignores the local store on the deployed site', async () => {
    vi.stubEnv('MENU_SHOTS_DIR', '/nowhere');
    vi.stubEnv('VERCEL', '1');
    const fetched = release({ prefix: '42-1' });
    vi.stubGlobal('fetch', fetched);
    expect(await shotBytes(address)).toEqual(new Uint8Array([1]));
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it('reads the picture the manifest points at', async () => {
    const fetched = release({ prefix: '42-1' });
    vi.stubGlobal('fetch', fetched);
    await shotBytes(address);
    expect(fetched.mock.calls.map(([url]) => String(url).split('/').at(-1))).toEqual([
      'manifest.json',
      '42-1-pt-phone-window-bio.img',
    ]);
  });

  it('refuses a picture larger than its limit', async () => {
    vi.stubGlobal('fetch', release({ prefix: '42-1' }, new Uint8Array(600_000)));
    expect(await shotBytes(address)).toBeNull();
  });

  const releasing = (...manifests: string[]) => {
    let read = 0;
    return vi.fn(async (url: string) => {
      if (!url.endsWith('manifest.json')) return new Response(new Uint8Array([1]));
      const prefix = manifests[Math.min(read++, manifests.length - 1)] ?? '';
      return prefix ? Response.json({ prefix }) : new Response(null, { status: 500 });
    });
  };
  const asked = (fetched: ReturnType<typeof releasing>) =>
    fetched.mock.calls.map(([url]) => String(url).split('/').at(-1));

  it('serves a re-run of an older publication', async () => {
    vi.stubGlobal('fetch', releasing('100-1', '99-2'));
    expect(await shotBytes({ ...address, prefix: '99-2' })).not.toBeNull();
  });

  it('serves a set published after the manifest it holds', async () => {
    vi.stubGlobal('fetch', releasing('100-1', '101-1'));
    expect(await shotBytes({ ...address, prefix: '101-1' })).not.toBeNull();
  });

  it('asks for no picture of an invented set', async () => {
    const fetched = releasing('100-1');
    vi.stubGlobal('fetch', fetched);
    expect(await shotBytes({ ...address, prefix: '999-1' })).toBeNull();
    expect(asked(fetched)).toEqual(['manifest.json', 'manifest.json']);
  });

  it('keeps the last good manifest when reading it again fails', async () => {
    vi.stubGlobal('fetch', releasing('100-1'));
    await shotBytes({ ...address, prefix: '100-1' });
    vi.stubGlobal('fetch', releasing(''));
    expect(await shotBytes({ ...address, prefix: '100-1' })).not.toBeNull();
  });
});
