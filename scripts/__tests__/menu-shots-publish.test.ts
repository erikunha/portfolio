import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { SECTION_REGISTRY } from '@/content/section-registry';
import { SHOT_KINDS, SHOT_SIZES } from '@/content/section-shot';
import { SITE_LOCALES } from '@/content/site-locale';
import { publish, type Release, stagePictures } from '../menu-shots/publish.ts';

const RELEASE_ASSET_LIMIT = 1000;
const PICTURES_PER_SECTION = SITE_LOCALES.length * SHOT_SIZES.length * SHOT_KINDS.length;
const PICTURES_PER_SET = SECTION_REGISTRY.length * PICTURES_PER_SECTION;
const GROWN_SECTIONS = 12;
const MANIFEST = 'manifest.json';

type Failures = {
  list?: boolean;
  read?: boolean;
  upload?: string;
  replacements?: number;
  refuses?: string;
  remove?: string;
};

function fakeRelease() {
  const stored = new Map<string, string>();
  const failures: Failures = {};
  let most = 0;
  const put = (name: string, content: string) => {
    if (stored.size >= RELEASE_ASSET_LIMIT) throw new Error('release is full');
    stored.set(name, content);
    most = Math.max(most, stored.size);
  };
  const add = (name: string, content: string) => {
    if (failures.upload && name.endsWith(failures.upload)) throw new Error('upload failed');
    put(name, content);
  };
  const release: Release = {
    async assets() {
      if (failures.list) throw new Error('list failed');
      return [...stored.keys()].map((name) => ({ name, uploaded: true }));
    },
    async read(name) {
      const content = stored.get(name);
      if (failures.read || content === undefined) throw new Error(`read ${name} failed`);
      return content;
    },
    async upload(pictures) {
      for (const { name, path } of pictures) add(name, path);
    },
    async add(name, content) {
      add(name, content);
    },
    async replace(name, content) {
      stored.delete(name);
      if (failures.replacements) {
        failures.replacements -= 1;
        throw new Error('replace failed');
      }
      if (failures.refuses && content.includes(failures.refuses)) throw new Error('replace failed');
      put(name, content);
    },
    async remove(name) {
      if (failures.remove === name) throw new Error('remove failed');
      stored.delete(name);
    },
  };
  return { release, stored, failures, most: () => most };
}

let shots: string;
const picturesNamed = (length: number) => Array.from({ length }, (_, index) => `shot-${index}.img`);
const pictures = picturesNamed(PICTURES_PER_SET);

async function folderOf(names: readonly string[]): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'shots-'));
  await Promise.all(names.map((name) => writeFile(join(folder, name), name)));
  await writeFile(join(folder, MANIFEST), JSON.stringify({ commit: 'abc' }));
  return folder;
}

beforeAll(async () => {
  shots = await folderOf(pictures);
});

type Fake = ReturnType<typeof fakeRelease>;
const run = (fake: Fake, id: number, from = shots) =>
  publish(fake.release, { shots: from, prefix: `${id}-1`, pause: () => Promise.resolve() });
const served = (fake: Fake) =>
  (JSON.parse(fake.stored.get('manifest.json') ?? '{}') as { prefix?: string }).prefix;
const setsIn = (fake: Fake) =>
  [
    ...new Set([...fake.stored.keys()].flatMap((name) => /^(\d+-\d+)-/.exec(name)?.[1] ?? [])),
  ].sort();
const complete = (fake: Fake, prefix: string) =>
  pictures.every((name) => fake.stored.has(`${prefix}-${name}`));

describe('publishing the menu pictures', () => {
  it('uploads a first set under its run and points the manifest at it', async () => {
    const fake = fakeRelease();
    await run(fake, 100);
    expect(served(fake)).toBe('100-1');
    expect(complete(fake, '100-1')).toBe(true);
    expect(fake.stored.has('100-1-manifest.json')).toBe(true);
  });

  it('copies each picture under the name it takes in the release', async () => {
    const files = await stagePictures([
      { name: '100-1-shot-0.img', path: join(shots, 'shot-0.img') },
      { name: '100-1-shot-1.img', path: join(shots, 'shot-1.img') },
    ]);
    expect(files.map((file) => basename(file))).toEqual(['100-1-shot-0.img', '100-1-shot-1.img']);
    expect(await Promise.all(files.map((file) => readFile(file, 'utf8')))).toEqual([
      'shot-0.img',
      'shot-1.img',
    ]);
  });

  it('uploads each picture from the captured folder', async () => {
    const fake = fakeRelease();
    await run(fake, 100);
    expect(fake.stored.get('100-1-shot-7.img')).toBe(join(shots, 'shot-7.img'));
  });

  it('lists in the manifest every set the site may still ask for', async () => {
    const fake = fakeRelease();
    await run(fake, 100);
    await run(fake, 200);
    const { prefixes } = JSON.parse(fake.stored.get('manifest.json') ?? '{}');
    expect(prefixes).toEqual(['200-1', '100-1']);
  });

  it.each(['list', 'read'] as const)('changes nothing when the %s fails', async (failure) => {
    const fake = fakeRelease();
    await run(fake, 100);
    const before = [...fake.stored.keys()].sort();
    fake.failures[failure] = true;
    await expect(run(fake, 200)).rejects.toThrow('failed');
    expect([...fake.stored.keys()].sort()).toEqual(before);
  });

  it('deletes only the files of unfinished runs when no served set is known', async () => {
    const fake = fakeRelease();
    fake.stored.set('50-1-shot-0.img', 'stray');
    fake.stored.set('notes.txt', 'kept');
    fake.failures.upload = 'shot-3.img';
    await expect(run(fake, 100)).rejects.toThrow('upload failed');
    expect(fake.stored.has('50-1-shot-0.img')).toBe(false);
    expect(fake.stored.has('notes.txt')).toBe(true);
  });

  it('does not fill the release while every run fails before the first success', async () => {
    const fake = fakeRelease();
    fake.failures.upload = MANIFEST;
    for (const id of [100, 101, 102]) {
      await expect(run(fake, id)).rejects.toThrow('upload failed');
    }
    expect(fake.most()).toBe(PICTURES_PER_SET);
  });

  it('restores a missing manifest from the newest copy before anything else', async () => {
    const fake = fakeRelease();
    await run(fake, 90);
    await run(fake, 100);
    fake.stored.delete('manifest.json');
    fake.failures.upload = 'shot-3.img';
    await expect(run(fake, 200)).rejects.toThrow('upload failed');
    expect(served(fake)).toBe('100-1');
  });

  it('keeps the served set when a picture fails to upload', async () => {
    const fake = fakeRelease();
    await run(fake, 100);
    fake.failures.upload = 'shot-3.img';
    await expect(run(fake, 200)).rejects.toThrow('upload failed');
    expect(served(fake)).toBe('100-1');
    expect(complete(fake, '100-1')).toBe(true);
  });

  it('tries the manifest again when replacing it fails', async () => {
    const fake = fakeRelease();
    await run(fake, 100);
    fake.failures.replacements = 1;
    await run(fake, 200);
    expect(served(fake)).toBe('200-1');
  });

  it('keeps the pictures when the manifest never goes up, and the next run recovers', async () => {
    const fake = fakeRelease();
    await run(fake, 100);
    fake.failures.replacements = Number.MAX_SAFE_INTEGER;
    await expect(run(fake, 200)).rejects.toThrow('replace failed');
    expect(complete(fake, '100-1')).toBe(true);
    expect(complete(fake, '200-1')).toBe(true);
    fake.failures.replacements = 0;
    fake.failures.upload = 'shot-3.img';
    await expect(run(fake, 300)).rejects.toThrow('upload failed');
    expect(served(fake)).toBe('200-1');
  });

  it('reports a failed deletion after the new set is served', async () => {
    const fake = fakeRelease();
    for (let id = 100; id < 112; id += 1) await run(fake, id);
    fake.stored.set('99-1-shot-0.img', 'left behind');
    fake.stored.set('99-1-shot-1.img', 'left behind');
    fake.failures.remove = '99-1-shot-0.img';
    await expect(run(fake, 200)).rejects.toThrow('99-1-shot-0.img');
    expect(served(fake)).toBe('200-1');
    expect(fake.stored.has('99-1-shot-1.img')).toBe(false);
  });

  it('keeps the ten newest complete sets and drops unfinished ones', async () => {
    const fake = fakeRelease();
    await run(fake, 100);
    fake.failures.upload = 'shot-3.img';
    await expect(run(fake, 101)).rejects.toThrow('upload failed');
    delete fake.failures.upload;
    for (let id = 102; id < 114; id += 1) await run(fake, id);
    expect(setsIn(fake)).toEqual(Array.from({ length: 10 }, (_, i) => `${104 + i}-1`));
  });

  it('keeps an old served set next to ten newer ones', async () => {
    const fake = fakeRelease();
    await run(fake, 100);
    for (let id = 101; id < 112; id += 1) {
      fake.stored.set(`${id}-1-manifest.json`, JSON.stringify({ prefix: `${id}-1` }));
    }
    fake.failures.upload = 'shot-3.img';
    await expect(run(fake, 200)).rejects.toThrow('upload failed');
    expect(complete(fake, '100-1')).toBe(true);
    expect(setsIn(fake)).not.toContain('101-1');
  });

  it('stays under the release asset limit however many runs fail', async () => {
    const fake = fakeRelease();
    await run(fake, 100);
    for (let id = 101; id < 115; id += 1) {
      fake.failures.refuses = `${id}-1`;
      await expect(run(fake, id)).rejects.toThrow('replace failed');
    }
    expect(fake.most()).toBeLessThan(RELEASE_ASSET_LIMIT);
  });

  it('keeps fewer sets when a set grows, with room for one in progress', async () => {
    const grown = await folderOf(picturesNamed(GROWN_SECTIONS * PICTURES_PER_SECTION));
    const fake = fakeRelease();
    await run(fake, 100, grown);
    for (let id = 101; id < 112; id += 1) {
      fake.failures.refuses = `${id}-1`;
      await expect(run(fake, id, grown)).rejects.toThrow('replace failed');
    }
    delete fake.failures.refuses;
    await run(fake, 200, grown);
    expect(fake.most()).toBeLessThanOrEqual(RELEASE_ASSET_LIMIT);
    expect(setsIn(fake)).toHaveLength(8);
  });
});
