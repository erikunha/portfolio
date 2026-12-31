import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { isMain } from '../lib/is-main.ts';

const RELEASE = 'menu-shots';
const MANIFEST = 'manifest.json';
const PICTURE_SUFFIX = '.img';
const MOST_KEPT_SETS = 10;
const RELEASE_ASSET_LIMIT = 1000;
const SETS_BESIDE_THE_KEPT = 2;
const REPLACE_ATTEMPTS = 3;
const RETRY_PAUSE_MS = 5_000;
const PREFIX = /^\d+-\d+$/;
const SET_ASSET = /^(\d+-\d+)-/;
const PREFIX_ARGUMENT = 3;
const SHOTS_ARGUMENT = 2;
const OUTPUT_LIMIT_BYTES = 4_194_304;

export type Asset = { name: string; uploaded: boolean };
export type Picture = { name: string; path: string };
export type Release = {
  assets(): Promise<Asset[]>;
  read(name: string): Promise<string>;
  upload(pictures: readonly Picture[]): Promise<void>;
  add(name: string, content: string): Promise<void>;
  replace(name: string, content: string): Promise<void>;
  remove(name: string): Promise<void>;
};
export type Publication = { shots: string; prefix: string; pause: () => Promise<unknown> };

const newestFirst = (left: string, right: string) => {
  const [leftRun = 0, leftAttempt = 0] = left.split('-').map(Number);
  const [rightRun = 0, rightAttempt = 0] = right.split('-').map(Number);
  return rightRun - leftRun || rightAttempt - leftAttempt;
};

const completeSets = (assets: Asset[]) =>
  assets
    .filter(({ name, uploaded }) => uploaded && name.endsWith(`-${MANIFEST}`))
    .map(({ name }) => name.slice(0, -MANIFEST.length - 1))
    .sort(newestFirst);

const keptSetCount = (assetsPerSet: number) =>
  Math.max(
    0,
    Math.min(
      MOST_KEPT_SETS,
      Math.floor((RELEASE_ASSET_LIMIT - 1) / assetsPerSet) - SETS_BESIDE_THE_KEPT,
    ),
  );

function staleAssets(assets: Asset[], served: string | null, keptSets: number): string[] {
  const kept = new Set([served, ...completeSets(assets).slice(0, keptSets)]);
  return assets
    .map(({ name }) => name)
    .filter((name) => {
      const set = SET_ASSET.exec(name)?.[1];
      return set !== undefined && !kept.has(set);
    });
}

function prefixOf(manifest: string, name: string): string {
  const { prefix } = JSON.parse(manifest) as { prefix?: unknown };
  if (typeof prefix !== 'string' || !PREFIX.test(prefix)) {
    throw new Error(`${name} names no picture set`);
  }
  return prefix;
}

async function replaceManifest(release: Release, manifest: string, pause: Publication['pause']) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await release.replace(MANIFEST, manifest);
      return;
    } catch (error) {
      if (attempt === REPLACE_ATTEMPTS) throw error;
      await pause();
    }
  }
}

async function servedSet(release: Release, pause: Publication['pause']): Promise<string | null> {
  const assets = await release.assets();
  if (assets.some(({ name, uploaded }) => uploaded && name === MANIFEST)) {
    return prefixOf(await release.read(MANIFEST), MANIFEST);
  }
  const [newest] = completeSets(assets);
  if (!newest) return null;
  await replaceManifest(release, await release.read(`${newest}-${MANIFEST}`), pause);
  return newest;
}

async function prune(release: Release, served: string | null, keptSets: number): Promise<string[]> {
  const kept: string[] = [];
  for (const name of staleAssets(await release.assets(), served, keptSets)) {
    try {
      await release.remove(name);
    } catch (error) {
      console.error(`could not delete ${name}: ${String(error)}`);
      kept.push(name);
    }
  }
  return kept;
}

async function uploadSet(
  release: Release,
  { shots, prefix }: Publication,
  pictures: string[],
  manifest: string,
) {
  await release.upload(
    pictures.map((name) => ({ name: `${prefix}-${name}`, path: join(shots, name) })),
  );
  await release.add(`${prefix}-${MANIFEST}`, manifest);
}

export async function publish(release: Release, publication: Publication): Promise<void> {
  const { shots, prefix, pause } = publication;
  if (!PREFIX.test(prefix)) throw new Error(`"${prefix}" is not a run and attempt`);
  const captured = JSON.parse(await readFile(join(shots, MANIFEST), 'utf8')) as object;
  const pictures = (await readdir(shots)).filter((name) => name.endsWith(PICTURE_SUFFIX));
  if (pictures.length === 0) throw new Error(`no pictures in ${shots}`);
  const keptSets = keptSetCount(pictures.length + 1);

  const served = await servedSet(release, pause);
  await prune(release, served, keptSets);
  const earlier = completeSets(await release.assets()).slice(0, keptSets - 1);
  const manifest = JSON.stringify({ ...captured, prefix, prefixes: [prefix, ...earlier] }, null, 2);
  await uploadSet(release, publication, pictures, manifest);
  await replaceManifest(release, manifest, pause);
  const failed = await prune(release, prefix, keptSets);
  if (failed.length === 0) return;
  const present = new Set((await release.assets()).map(({ name }) => name));
  const remaining = failed.filter((name) => present.has(name));
  if (remaining.length > 0) throw new Error(`could not delete ${remaining.join(', ')}`);
}

const run = promisify(execFile);
const gh = async (...args: string[]) =>
  (await run('gh', args, { maxBuffer: OUTPUT_LIMIT_BYTES })).stdout;
const lines = (output: string) => output.split('\n').filter(Boolean);

const staging = () => mkdtemp(join(tmpdir(), 'menu-shots-'));

export async function stagePictures(pictures: readonly Picture[]): Promise<string[]> {
  const folder = await staging();
  return Promise.all(
    pictures.map(async ({ name, path }) => {
      const file = join(folder, name);
      await copyFile(path, file);
      return file;
    }),
  );
}

async function stageText(name: string, content: string): Promise<string> {
  const file = join(await staging(), name);
  await writeFile(file, content);
  return file;
}

export function githubRelease(repository: string): Release {
  const findOrCreate = async () => {
    const tags = lines(
      await gh('api', '--paginate', `repos/${repository}/releases`, '--jq', '.[].tag_name'),
    );
    if (!tags.includes(RELEASE)) {
      await gh(
        ...['release', 'create', RELEASE, '--latest=false'],
        ...['--title', 'Section menu pictures', '--notes', 'Written by menu-shots.yml.'],
      );
    }
    return (await gh('api', `repos/${repository}/releases/tags/${RELEASE}`, '--jq', '.id')).trim();
  };
  let known: Promise<string> | undefined;
  const releaseId = () =>
    (known ??= findOrCreate().catch((error: unknown) => {
      known = undefined;
      throw error;
    }));
  return {
    async assets() {
      const id = await releaseId();
      const rows = await gh(
        ...['api', '--paginate', `repos/${repository}/releases/${id}/assets?per_page=100`],
        ...['--jq', '.[] | {name, uploaded: (.state == "uploaded")}'],
      );
      return lines(rows).map((row) => JSON.parse(row) as Asset);
    },
    read: (name) => gh('release', 'download', RELEASE, '--pattern', name, '--output', '-'),
    async upload(pictures) {
      await gh('release', 'upload', RELEASE, ...(await stagePictures(pictures)));
    },
    async add(name, content) {
      await gh('release', 'upload', RELEASE, await stageText(name, content));
    },
    async replace(name, content) {
      await gh('release', 'upload', RELEASE, await stageText(name, content), '--clobber');
    },
    async remove(name) {
      await gh('release', 'delete-asset', RELEASE, name, '--yes');
    },
  };
}

if (isMain(import.meta.url)) {
  const repository = process.env.GH_REPO;
  const shots = process.argv[SHOTS_ARGUMENT];
  const prefix = process.argv[PREFIX_ARGUMENT];
  if (!repository || !shots || !prefix) {
    throw new Error(
      'usage: GH_REPO=owner/name node scripts/menu-shots/publish.ts <shots> <prefix>',
    );
  }
  await publish(githubRelease(repository), { shots, prefix, pause: () => sleep(RETRY_PAUSE_MS) });
}
