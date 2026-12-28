import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { githubRelease } from '../menu-shots/publish.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const REPOSITORY = 'example/site';
const RELEASE_ID = 41;
const ASSET = { name: 'manifest.json', uploaded: true };
const LIST = `api --paginate repos/${REPOSITORY}/releases --jq .[].tag_name`;
const CREATE = 'release create menu-shots ';

const FAKE_GH = `#!${process.execPath}
const { appendFileSync, existsSync, unlinkSync, writeFileSync } = require('node:fs');
const call = process.argv.slice(2).join(' ');
const here = (name) => __dirname + '/' + name;
const fail = (message) => {
  process.stderr.write(message);
  process.exit(1);
};
appendFileSync(here('calls'), call + '\\n');
if (call === ${JSON.stringify(LIST)}) {
  if (existsSync(here('outage'))) {
    unlinkSync(here('outage'));
    fail('HTTP 502');
  }
  if (existsSync(here('listed'))) process.stdout.write('menu-shots\\n');
} else if (call.startsWith(${JSON.stringify(CREATE)})) {
  if (existsSync(here('release'))) fail('HTTP 422: Release.tag_name already exists');
  writeFileSync(here('release'), '');
} else if (call === 'api repos/${REPOSITORY}/releases/tags/menu-shots --jq .id') {
  if (!existsSync(here('release'))) fail('HTTP 404');
  process.stdout.write('${RELEASE_ID}\\n');
} else if (call.startsWith('api --paginate repos/${REPOSITORY}/releases/${RELEASE_ID}/assets?per_page=100 ')) {
  process.stdout.write(${JSON.stringify(`${JSON.stringify(ASSET)}\n`)});
} else {
  fail('unknown call: ' + call);
}
`;

const folders: string[] = [];

async function fakeGh(...markers: ('release' | 'listed' | 'outage')[]) {
  const folder = await mkdtemp(join(tmpdir(), 'fake-gh-'));
  folders.push(folder);
  await writeFile(join(folder, 'gh'), FAKE_GH);
  await chmod(join(folder, 'gh'), 0o755);
  await Promise.all(markers.map((marker) => writeFile(join(folder, marker), '')));
  vi.stubEnv('PATH', folder);
  return async () => (await readFile(join(folder, 'calls'), 'utf8')).split('\n').filter(Boolean);
}

const creations = (calls: string[]) => calls.filter((call) => call.startsWith(CREATE));

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true })));
});

describe('the GitHub release of the menu pictures', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('creates a missing release once while the release list still does not show it', async () => {
    const calls = await fakeGh();
    const release = githubRelease(REPOSITORY);

    await expect(release.assets()).resolves.toEqual([ASSET]);
    await expect(release.assets()).resolves.toEqual([ASSET]);

    expect(creations(await calls())).toHaveLength(1);
    expect((await calls()).filter((call) => call === LIST)).toHaveLength(1);
  });

  it('reads the assets of a release that already exists without creating it', async () => {
    const calls = await fakeGh('release', 'listed');

    await expect(githubRelease(REPOSITORY).assets()).resolves.toEqual([ASSET]);

    expect(creations(await calls())).toEqual([]);
  });

  it('asks for the release again after a failed lookup', async () => {
    await fakeGh('release', 'listed', 'outage');
    const release = githubRelease(REPOSITORY);

    await expect(release.assets()).rejects.toThrow('HTTP 502');
    await expect(release.assets()).resolves.toEqual([ASSET]);
  });
});
