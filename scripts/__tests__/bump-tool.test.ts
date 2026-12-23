import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bumpTool } from '../ci/bump-tool.ts';

const ROOT = process.cwd();
const CI_YAML = '.github/workflows/ci.yml';
const WRAPPER = 'scripts/gates/run-semgrep.ts';
const SKILL = '.agents/skills/semgrep/SKILL.md';
const JOB_TEST = '__tests__/ci/semgrep-ci-job.test.ts';
const COPIED = [CI_YAML, WRAPPER, SKILL, JOB_TEST];
const BUMP_SCRIPT = join(ROOT, 'scripts/ci/bump-tool.ts');
const CHECK_SCRIPT = join(ROOT, 'scripts/gates/check-tool-pins.ts');
const SUBPROCESS_TIMEOUT_MS = 30_000;

const NEXT = '99.0.1';
const DAY_MS = 86_400_000;
const NOW = Date.parse('2027-03-01T12:00:00Z');
const OLD_ENOUGH = new Date(NOW - 7 * DAY_MS).toISOString();
const TOO_YOUNG = new Date(NOW - 7 * DAY_MS + 1).toISOString();

const GITLEAKS_API = `https://api.github.com/repos/gitleaks/gitleaks/releases/tags/v${NEXT}`;
const GITLEAKS_DOWNLOADS = `https://github.com/gitleaks/gitleaks/releases/download/v${NEXT}`;
const TARBALL = `gitleaks_${NEXT}_linux_x64.tar.gz`;
const CHECKSUMS = `gitleaks_${NEXT}_checksums.txt`;
const TARBALL_BYTES = 'the released gitleaks tarball';
const TARBALL_SHA = createHash('sha256').update(TARBALL_BYTES).digest('hex');
const OTHER_SHA = createHash('sha256').update('another file').digest('hex');
const SEMGREP_API = `https://pypi.org/pypi/semgrep/${NEXT}/json`;
const GITLEAKS_LATEST = 'https://api.github.com/repos/gitleaks/gitleaks/releases/latest';
const SEMGREP_LATEST = 'https://pypi.org/pypi/semgrep/json';

type Routes = Record<string, string>;

interface GitleaksRelease {
  publishedAt?: string | null;
  assets?: string[];
  checksums?: string;
  tarball?: string;
}

function gitleaksRoutes({
  publishedAt = OLD_ENOUGH,
  assets = [TARBALL, CHECKSUMS],
  checksums = `${OTHER_SHA}  gitleaks_${NEXT}_darwin_arm64.tar.gz\n${TARBALL_SHA}  ${TARBALL}\n`,
  tarball = TARBALL_BYTES,
}: GitleaksRelease = {}): Routes {
  return {
    [GITLEAKS_API]: JSON.stringify({
      tag_name: `v${NEXT}`,
      published_at: publishedAt,
      assets: assets.map((name) => ({
        name,
        browser_download_url: `${GITLEAKS_DOWNLOADS}/${name}`,
      })),
    }),
    [`${GITLEAKS_DOWNLOADS}/${CHECKSUMS}`]: checksums,
    [`${GITLEAKS_DOWNLOADS}/${TARBALL}`]: tarball,
  };
}

interface PypiFile {
  upload_time_iso_8601?: string;
  yanked: boolean;
}

const file = (uploaded = OLD_ENOUGH, yanked = false): PypiFile => ({
  upload_time_iso_8601: uploaded,
  yanked,
});

const semgrepRoutes = (urls: PypiFile[] = [file(), file()]): Routes => ({
  [SEMGREP_API]: JSON.stringify({ urls }),
});

function fakeFetch(routes: Routes) {
  return vi.fn(async (url: string | URL | Request) => {
    const body = routes[String(url)];
    return body === undefined ? new Response('not found', { status: 404 }) : new Response(body);
  });
}

const workDirs: string[] = [];

afterEach(() => {
  vi.useRealTimers();
  for (const dir of workDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repositoryCopy(): string {
  const root = mkdtempSync(join(tmpdir(), 'bump-tool-'));
  workDirs.push(root);
  for (const path of COPIED) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(ROOT, path), join(root, path));
  }
  return root;
}

const read = (root: string, path: string): string => readFileSync(join(root, path), 'utf8');

const snapshot = (root: string): Record<string, string> =>
  Object.fromEntries(COPIED.map((path) => [path, read(root, path)]));

function edit(root: string, path: string, from: string | RegExp, to: string): void {
  const before = read(root, path);
  const after = before.replace(from, to);
  if (after === before) throw new Error(`the fixture edit of ${path} changed nothing`);
  writeFileSync(join(root, path), after);
}

function captured(root: string, pattern: RegExp): string {
  const value = pattern.exec(read(root, CI_YAML))?.[1];
  if (value === undefined) throw new Error(`no match for ${pattern} in ${CI_YAML}`);
  return value;
}

const pinned = {
  gitleaks: (root: string) => captured(root, /GITLEAKS_VERSION:\s*(\d+\.\d+\.\d+)/),
  semgrep: (root: string) => captured(root, /semgrep==(\d+\.\d+\.\d+)/),
};

const escapeDots = (version: string): string => version.replaceAll('.', '\\.');

function expectedAfterBump(tool: 'gitleaks' | 'semgrep', root: string): Record<string, string> {
  const before = snapshot(root);
  const from = pinned[tool](root);
  if (tool === 'gitleaks') {
    const oldSha = captured(root, /GITLEAKS_SHA256:\s*([0-9a-f]{64})/);
    return {
      ...before,
      [CI_YAML]: read(root, CI_YAML)
        .replace(`GITLEAKS_VERSION: ${from}`, `GITLEAKS_VERSION: ${NEXT}`)
        .replace(oldSha, TARBALL_SHA),
    };
  }
  return Object.fromEntries(
    Object.entries(before).map(([path, text]) => [
      path,
      text
        .replaceAll(`semgrep==${from}`, `semgrep==${NEXT}`)
        .replaceAll(`semgrep==${escapeDots(from)}`, `semgrep==${escapeDots(NEXT)}`)
        .replaceAll(`Semgrep is pinned to \`${from}\``, `Semgrep is pinned to \`${NEXT}\``),
    ]),
  );
}

const releaseRoutes = { gitleaks: gitleaksRoutes, semgrep: semgrepRoutes };

interface Attempt {
  name?: string;
  version?: string;
  allowYoung?: boolean;
  routes?: Routes;
}

function bump(
  root: string,
  { name = 'gitleaks', version = NEXT, allowYoung = false, routes }: Attempt = {},
) {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  const fetchImpl = fakeFetch(routes ?? { ...gitleaksRoutes(), ...semgrepRoutes() });
  return { fetchImpl, result: bumpTool({ name, version, root, allowYoung, fetchImpl }) };
}

async function expectRefusal(root: string, attempt: Attempt, reason: RegExp) {
  const before = snapshot(root);
  const { fetchImpl, result } = bump(root, attempt);
  await expect(result).rejects.toThrow(reason);
  expect(snapshot(root)).toEqual(before);
  return fetchImpl;
}

function runWithFakeFetch(root: string, args: string[], routes: Routes) {
  const preload = join(root, 'fake-fetch.mjs');
  writeFileSync(
    preload,
    `const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (url) => {
  const body = routes[String(url)];
  return body === undefined ? new Response('not found', { status: 404 }) : new Response(body);
};
`,
  );
  return spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, ...args], {
    cwd: root,
    encoding: 'utf8',
  });
}

const TOOLS = ['gitleaks', 'semgrep'] as const;

describe('bumping a supported tool', { timeout: SUBPROCESS_TIMEOUT_MS }, () => {
  it.each(TOOLS)(
    'rewrites every copy of the %s pin and then passes the pin check',
    async (tool) => {
      const root = repositoryCopy();
      const expected = expectedAfterBump(tool, root);
      const current = { gitleaks: pinned.gitleaks(root), semgrep: pinned.semgrep(root) };
      const latest = { ...current, [tool]: NEXT };

      await bump(root, { name: tool, routes: releaseRoutes[tool]() }).result;

      expect(snapshot(root)).toEqual(expected);
      const check = runWithFakeFetch(root, [CHECK_SCRIPT], {
        [GITLEAKS_LATEST]: JSON.stringify({ tag_name: `v${latest.gitleaks}` }),
        [SEMGREP_LATEST]: JSON.stringify({ info: { version: latest.semgrep } }),
      });
      expect({ status: check.status, stderr: check.stderr }).toEqual({ status: 0, stderr: '' });
      expect(check.stdout).toContain(`${tool}: pinned ${NEXT}, latest ${NEXT}`);
    },
  );

  it('reports the previous version and the files it rewrote', async () => {
    const root = repositoryCopy();
    const from = pinned.semgrep(root);

    const result = await bump(root, { name: 'semgrep' }).result;

    expect(result.from).toBe(from);
    expect([...result.files].sort()).toEqual([...COPIED].sort());
  });

  it('sends GITHUB_TOKEN to the GitHub API and not to the download host', async () => {
    vi.stubEnv('GITHUB_TOKEN', 'token-under-test');

    const { fetchImpl, result } = bump(repositoryCopy());
    await result;

    const sent = fetchImpl.mock.calls.map((call) => {
      const [url, init] = call as unknown as [string, RequestInit];
      return [new URL(url).host, new Headers(init.headers).get('authorization')];
    });
    expect(sent).toEqual([
      ['api.github.com', 'Bearer token-under-test'],
      ['github.com', null],
      ['github.com', null],
    ]);
  });

  it.each(TOOLS)('changes nothing and asks nobody when %s is already at it', async (tool) => {
    const root = repositoryCopy();
    const before = snapshot(root);

    const { fetchImpl, result } = bump(root, { name: tool, version: pinned[tool](root) });

    expect((await result).files).toEqual([]);
    expect(snapshot(root)).toEqual(before);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('a refused bump leaves every file untouched', () => {
  it('refuses an unknown tool', async () => {
    const fetchImpl = await expectRefusal(
      repositoryCopy(),
      { name: 'trivy' },
      /unknown tool "trivy".*gitleaks, semgrep/,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(['', '99.0', 'v99.0.1', '99.0.1-rc1', '99.0.1\n', '99.0.1/../latest'])(
    'refuses the malformed version %j before any request',
    async (version) => {
      const fetchImpl = await expectRefusal(repositoryCopy(), { version }, /not a version/);
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it.each(TOOLS)('refuses a %s release that does not exist', async (name) => {
    await expectRefusal(repositoryCopy(), { name, routes: {} }, /no release 99\.0\.1/);
  });

  it('passes on a registry error that is not a missing release', async () => {
    const root = repositoryCopy();
    const before = snapshot(root);
    const fetchImpl = vi.fn(async () => new Response('no', { status: 401 }));

    await expect(
      bumpTool({ name: 'gitleaks', version: NEXT, root, allowYoung: false, fetchImpl }),
    ).rejects.toThrow(/HTTP 401/);
    expect(snapshot(root)).toEqual(before);
  });

  it('refuses a release without the pinned tarball', async () => {
    const routes = gitleaksRoutes({ assets: [CHECKSUMS] });
    await expectRefusal(repositoryCopy(), { routes }, /lacks the asset.*linux_x64/);
  });

  it('refuses a release without a checksums file', async () => {
    const routes = gitleaksRoutes({ assets: [TARBALL] });
    await expectRefusal(repositoryCopy(), { routes }, /lacks the asset.*checksums\.txt/);
  });

  it('refuses a checksums file that does not list the tarball', async () => {
    const routes = gitleaksRoutes({ checksums: `${TARBALL_SHA}  ${TARBALL}.sig\n` });
    await expectRefusal(repositoryCopy(), { routes }, /checksums.*does not list/);
  });

  it('refuses a tarball whose bytes do not match the released hash', async () => {
    const routes = gitleaksRoutes({ tarball: 'tampered bytes' });
    await expectRefusal(repositoryCopy(), { routes }, /hash mismatch/);
  });

  it.each([
    ['gitleaks', gitleaksRoutes({ publishedAt: TOO_YOUNG })],
    ['semgrep', semgrepRoutes([file(), file(TOO_YOUNG)])],
  ])('refuses a %s release younger than 7 days', async (name, routes) => {
    await expectRefusal(repositoryCopy(), { name, routes }, /less than 7 days.*--allow-young/);
  });

  it.each([
    ['gitleaks', gitleaksRoutes({ publishedAt: TOO_YOUNG })],
    ['semgrep', semgrepRoutes([file(TOO_YOUNG)])],
  ])('accepts a young %s release when the flag is given', async (name, routes) => {
    const root = repositoryCopy();

    await bump(root, { name, routes, allowYoung: true }).result;

    expect(pinned[name as 'gitleaks' | 'semgrep'](root)).toBe(NEXT);
  });

  it.each([
    ['gitleaks', gitleaksRoutes({ publishedAt: null })],
    ['semgrep', semgrepRoutes([{ yanked: false }])],
  ])('refuses a %s release with no publish date, flag or not', async (name, routes) => {
    await expectRefusal(
      repositoryCopy(),
      { name, routes, allowYoung: true },
      /no readable publish date/,
    );
  });

  it('refuses a semgrep release with no files', async () => {
    const attempt = { name: 'semgrep', routes: semgrepRoutes([]) };
    await expectRefusal(repositoryCopy(), attempt, /no release 99\.0\.1/);
  });

  it('refuses a semgrep release with a yanked file', async () => {
    const attempt = { name: 'semgrep', routes: semgrepRoutes([file(), file(OLD_ENOUGH, true)]) };
    await expectRefusal(repositoryCopy(), attempt, /yanked/);
  });

  it.each([
    ['the install hint', WRAPPER, /semgrep==\d+\.\d+\.\d+/, 'semgrep==0.0.1'],
    ['the skill sentence', SKILL, /pinned to `\d+\.\d+\.\d+/, 'pinned to `0.0.1'],
    [
      'one of two skill copies',
      SKILL,
      /(Local install.*)semgrep==\d+\.\d+\.\d+/,
      '$1semgrep==0.0.1',
    ],
    ['the job test', JOB_TEST, /semgrep==\d+\\\.\d+\\\.\d+/, 'semgrep==0\\.0\\.1'],
    ['a removed copy', WRAPPER, /semgrep==\d+\.\d+\.\d+/, 'semgrep'],
  ])('refuses when %s does not match the current pin', async (_label, path, from, to) => {
    const root = repositoryCopy();
    edit(root, path, from, to);

    const fetchImpl = await expectRefusal(
      root,
      { name: 'semgrep' },
      new RegExp(`${path.replaceAll('.', '\\.')}.*does not match`),
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('refuses a drifted copy even when asked for the current version', async () => {
    const root = repositoryCopy();
    const version = pinned.semgrep(root);
    edit(root, WRAPPER, `semgrep==${version}`, 'semgrep==0.0.1');

    await expectRefusal(root, { name: 'semgrep', version }, /does not match/);
  });

  it('refuses when a second pinned hash would be overwritten with the same value', async () => {
    const root = repositoryCopy();
    edit(root, CI_YAML, /( +)GITLEAKS_SHA256: .*\n/, `$&$1GITLEAKS_SHA256: ${OTHER_SHA}\n`);

    await expectRefusal(root, {}, /ci\.yml.*exactly one pinned hash/);
  });

  it('refuses when the pinned hash cannot be read', async () => {
    const root = repositoryCopy();
    edit(root, CI_YAML, /GITLEAKS_SHA256: [0-9a-f]{64}/, 'GITLEAKS_SHA256: unset');

    await expectRefusal(root, {}, /ci\.yml.*hash/);
  });
});

describe('the bump:tool command', { timeout: SUBPROCESS_TIMEOUT_MS }, () => {
  const released = (publishedAt: string): Routes => gitleaksRoutes({ publishedAt });
  const longAgo = '2020-01-01T00:00:00Z';

  it('rewrites the repository it is run in', () => {
    const root = repositoryCopy();

    const run = runWithFakeFetch(root, [BUMP_SCRIPT, 'gitleaks', NEXT], released(longAgo));

    expect({ status: run.status, stderr: run.stderr }).toEqual({ status: 0, stderr: '' });
    expect(run.stdout).toContain(CI_YAML);
    expect(pinned.gitleaks(root)).toBe(NEXT);
  });

  it('takes --allow-young for a release published just now', () => {
    const root = repositoryCopy();
    const args = [BUMP_SCRIPT, 'gitleaks', NEXT, '--allow-young'];

    const run = runWithFakeFetch(root, args, released(new Date().toISOString()));

    expect(run.status).toBe(0);
    expect(pinned.gitleaks(root)).toBe(NEXT);
  });

  it('exits 1 with the reason and writes nothing for a release published just now', () => {
    const root = repositoryCopy();
    const before = snapshot(root);
    const args = [BUMP_SCRIPT, 'gitleaks', NEXT];

    const run = runWithFakeFetch(root, args, released(new Date().toISOString()));

    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/less than 7 days/);
    expect(snapshot(root)).toEqual(before);
  });

  it.each([[['gitleaks']], [['gitleaks', NEXT, 'semgrep']], [['gitleaks', NEXT, '--allow-yong']]])(
    'exits 1 and writes nothing for the arguments %j',
    (args) => {
      const root = repositoryCopy();
      const before = snapshot(root);

      const run = runWithFakeFetch(root, [BUMP_SCRIPT, ...args], released(longAgo));

      expect(run.status).toBe(1);
      expect(run.stderr).toMatch(/usage: pnpm bump:tool <name> <version>/);
      expect(snapshot(root)).toEqual(before);
    },
  );
});
