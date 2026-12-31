import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { publish, type Release } from '../menu-shots/publish.ts';

const prefix = '11-1';
const retired = ['1-1-first.img', '1-1-second.img', '1-1-manifest.json'];
let shots: string;

beforeAll(async () => {
  shots = await mkdtemp(join(tmpdir(), 'menu-cleanup-'));
  await writeFile(join(shots, 'manifest.json'), '{}');
  await writeFile(join(shots, 'first.img'), 'picture');
});

function publishWithCleanup({
  survivors = [],
  failRefresh = false,
  failRemoval = true,
}: {
  survivors?: string[];
  failRefresh?: boolean;
  failRemoval?: boolean;
} = {}) {
  const stored = new Map<string, string>();
  for (let run = 1; run <= 10; run += 1) {
    const manifest = JSON.stringify({ prefix: `${run}-1` });
    stored.set(`${run}-1-first.img`, 'picture');
    stored.set(`${run}-1-second.img`, 'picture');
    stored.set(`${run}-1-manifest.json`, manifest);
    stored.set('manifest.json', manifest);
  }
  const removals: string[] = [];
  let refreshes = 0;
  const release: Release = {
    async assets() {
      if (removals.length > 0) {
        refreshes += 1;
        if (failRefresh) throw new Error('inventory unavailable');
      }
      return [...stored.keys()].map((name) => ({ name, uploaded: name !== '1-1-first.img' }));
    },
    async read(name) {
      const value = stored.get(name);
      if (value === undefined) throw new Error(`missing ${name}`);
      return value;
    },
    async upload(pictures) {
      for (const { name, path } of pictures) stored.set(name, path);
    },
    async add(name, content) {
      stored.set(name, content);
    },
    async replace(name, content) {
      stored.set(name, content);
    },
    async remove(name) {
      removals.push(name);
      if (!survivors.includes(name)) stored.delete(name);
      if (failRemoval) throw new Error('HTTP 500');
    },
  };
  const result = publish(release, { shots, prefix, pause: () => Promise.resolve() });
  return {
    result,
    removals,
    refreshes: () => refreshes,
    served: () => JSON.parse(stored.get('manifest.json') ?? '{}').prefix,
  };
}

describe('final cleanup after publishing menu pictures', () => {
  it('accepts confirmed deletions after errors without retrying them', async () => {
    const cleanup = publishWithCleanup();
    await expect(cleanup.result).resolves.toBeUndefined();
    expect(cleanup.served()).toBe(prefix);
    expect(cleanup.removals).toEqual(retired);
    expect(cleanup.refreshes()).toBe(1);
  });

  it('reports only surviving names, including an incomplete upload', async () => {
    const cleanup = publishWithCleanup({ survivors: ['1-1-first.img', '1-1-manifest.json'] });
    await expect(cleanup.result).rejects.toThrow(
      /^could not delete 1-1-first\.img, 1-1-manifest\.json$/,
    );
    expect(cleanup.removals).toEqual(retired);
    expect(cleanup.refreshes()).toBe(1);
  });

  it('fails when the inventory cannot confirm the deletions', async () => {
    const cleanup = publishWithCleanup({ failRefresh: true });
    await expect(cleanup.result).rejects.toThrow('inventory unavailable');
    expect(cleanup.removals).toEqual(retired);
    expect(cleanup.refreshes()).toBe(1);
  });

  it('skips the extra inventory read when every deletion succeeds', async () => {
    const cleanup = publishWithCleanup({ failRemoval: false });
    await cleanup.result;
    expect(cleanup.removals).toEqual(retired);
    expect(cleanup.refreshes()).toBe(0);
  });
});
