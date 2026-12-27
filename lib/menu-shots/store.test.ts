import { afterEach, describe, expect, it, vi } from 'vitest';
import { shotAssetName, shotBytes } from './store';

vi.mock('next/cache', () => ({ cacheLife: () => undefined }));

const address = { locale: 'pt', size: 'phone', kind: 'window', file: 'bio.webp' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('menu shot store', () => {
  it('names the release asset of a known picture', () => {
    expect(shotAssetName(address)).toBe('pt-phone-window-bio.webp');
  });

  it.each([
    { locale: 'es' },
    { size: 'tablet' },
    { kind: 'manifest' },
    { file: 'bio.png' },
    { file: 'unknown.webp' },
    { file: '../bio.webp' },
  ])('refuses %o without asking the release', async (change) => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    expect(await shotBytes({ ...address, ...change })).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  it('ignores the local store on the deployed site', async () => {
    vi.stubEnv('MENU_SHOTS_DIR', '/nowhere');
    vi.stubEnv('VERCEL', '1');
    const fetched = vi.fn(async () => new Response(new Uint8Array([1])));
    vi.stubGlobal('fetch', fetched);
    expect(await shotBytes(address)).toEqual(new Uint8Array([1]));
    expect(fetched).toHaveBeenCalledOnce();
  });

  it('answers nothing when the release has no such picture', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
    expect(await shotBytes(address)).toBeNull();
  });
});
