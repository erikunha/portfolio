import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isLocalStore, shotBytes, shotPrefix } from './store';

const life = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ cacheLife: life }));

const RELEASE = 'https://github.com/erikunha/portfolio/releases/download/menu-shots';
const ASSET = 'pt-phone-window-bio.img';
const PICTURE_LIMIT = 512 * 1024;
const MANIFEST_LIMIT = 64 * 1024;
const HOUR = 3600;
const address = { prefix: '42-10', locale: 'pt', size: 'phone', kind: 'window', file: 'bio.img' };

const release = (manifest: object, picture: () => Response = () => new Response('p')) =>
  vi.fn(async (url: string, _init?: RequestInit) =>
    url.endsWith('manifest.json') ? Response.json(manifest) : picture(),
  );
const asked = (fetched: ReturnType<typeof release>) => fetched.mock.calls.map(([url]) => url);

beforeEach(() => {
  life.mockClear();
  vi.stubEnv('VERCEL', '');
  vi.stubEnv('MENU_SHOTS_DIR', '');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the set of pictures the menu asks for', () => {
  it('has no name until a manifest is read, and asks again within minutes', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 500 }));

    expect(await shotPrefix()).toBe('none');
    expect(life).toHaveBeenCalledWith('minutes');
  });

  it('is the newest one of the release, kept for an hour and usable for thirty days', async () => {
    const fetched = release({ prefix: '42-10' });
    vi.stubGlobal('fetch', fetched);

    expect(await shotPrefix()).toBe('42-10');
    expect(asked(fetched)).toEqual([`${RELEASE}/manifest.json`]);
    expect(life).toHaveBeenCalledWith({ stale: HOUR, revalidate: HOUR, expire: 30 * 24 * HOUR });
  });

  it('is the local folder on a developer machine', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'menu-shots-'));
    await writeFile(join(directory, ASSET), 'local picture');
    vi.stubEnv('MENU_SHOTS_DIR', directory);
    const fetched = release({ prefix: '42-10' });
    vi.stubGlobal('fetch', fetched);

    expect(isLocalStore()).toBe(true);
    expect(await shotPrefix()).toBe('local');
    expect(new TextDecoder().decode((await shotBytes(address)) ?? undefined)).toBe('local picture');
    expect(fetched).not.toHaveBeenCalled();
  });

  it('is the release when no folder is named', () => {
    expect(isLocalStore()).toBe(false);
  });
});

describe('a picture of the release', () => {
  it('is asked for at the address of its set, with a time limit, and kept for thirty days', async () => {
    const fetched = release({ prefix: '42-10' });
    vi.stubGlobal('fetch', fetched);

    await shotBytes(address);

    expect(asked(fetched).at(-1)).toBe(`${RELEASE}/42-10-${ASSET}`);
    expect(fetched.mock.lastCall?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(life).toHaveBeenLastCalledWith({
      stale: HOUR,
      revalidate: HOUR,
      expire: 30 * 24 * HOUR,
    });
  });

  it.each([
    ['at the limit', PICTURE_LIMIT, PICTURE_LIMIT],
    ['one byte over it', PICTURE_LIMIT + 1, undefined],
  ])('of a size %s is served only within the limit', async (_case, size, served) => {
    vi.stubGlobal(
      'fetch',
      release({ prefix: '42-10' }, () => new Response(new Uint8Array(size))),
    );

    expect((await shotBytes(address))?.byteLength).toBe(served);
  });

  it('that declares more than the limit is refused before its body is read', async () => {
    const answer = new Response('p', { headers: { 'content-length': `${PICTURE_LIMIT + 1}` } });
    vi.stubGlobal(
      'fetch',
      release({ prefix: '42-10' }, () => answer),
    );

    expect(await shotBytes(address)).toBeNull();
    expect(answer.bodyUsed).toBe(false);
  });

  it('that declares exactly the limit is served', async () => {
    vi.stubGlobal(
      'fetch',
      release(
        { prefix: '42-10' },
        () => new Response('p', { headers: { 'content-length': `${PICTURE_LIMIT}` } }),
      ),
    );

    expect(await shotBytes(address)).not.toBeNull();
  });

  it('that the release refuses is not served, whatever its body says', async () => {
    vi.stubGlobal(
      'fetch',
      release({ prefix: '42-10' }, () => new Response('p', { status: 500 })),
    );

    expect(await shotBytes(address)).toBeNull();
  });
});

describe('a set the kept manifest does not name', () => {
  it('is looked up in a manifest that is at most a minute old', async () => {
    let read = 0;
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('manifest.json')
        ? Response.json({ prefix: read++ ? '43-10' : '42-10' })
        : new Response('p'),
    );

    expect(await shotBytes({ ...address, prefix: '43-10' })).not.toBeNull();
    expect(life).toHaveBeenCalledWith({ stale: 30, revalidate: 60, expire: 61 });
  });

  it.each(['x42-10', '42-10x', '42', 'latest'])(
    'is not looked up again when its name is %s, which no publication has',
    async (prefix) => {
      const fetched = release({ prefix: '42-10' });
      vi.stubGlobal('fetch', fetched);

      expect(await shotBytes({ ...address, prefix })).toBeNull();
      expect(asked(fetched)).toEqual([`${RELEASE}/manifest.json`]);
    },
  );
});

describe('a manifest', () => {
  it.each([
    ['a name that is a number', 7],
    ['a name with a path before it', '../42-11'],
    ['a name with a path after it', '42-11/..'],
    ['a name of 65 letters', 'a'.repeat(65)],
  ])('with %s leaves the last good set in place', async (_case, prefix) => {
    vi.stubGlobal('fetch', release({ prefix: '42-10' }));
    await shotPrefix();
    vi.stubGlobal('fetch', release({ prefix }));

    expect(await shotPrefix()).toBe('42-10');
  });

  it('keeps only the older sets that have a valid name', async () => {
    vi.stubGlobal('fetch', release({ prefix: '42-10', prefixes: ['41-1', '../40', 9] }));

    expect(await shotBytes({ ...address, prefix: '41-1' })).not.toBeNull();
    expect(await shotBytes({ ...address, prefix: '../40' })).toBeNull();
  });

  it('larger than its limit is not read', async () => {
    vi.stubGlobal('fetch', release({ prefix: '42-10' }));
    await shotPrefix();
    vi.stubGlobal('fetch', release({ prefix: '43-10', note: 'n'.repeat(MANIFEST_LIMIT) }));

    expect(await shotPrefix()).toBe('42-10');
  });
});
