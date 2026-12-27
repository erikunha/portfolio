import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';
import { answeringFetch, runGate } from '@/__tests__/helpers/gate-command';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { checkLockfileTrust, type RegistryFetch } from '../gates/check-lockfile-trust';

const FIXTURES = join(import.meta.dirname, 'fixtures/lockfile-trust');
const REGISTRY = 'https://registry.npmjs.org/';
const NOW = new Date('2026-12-22T00:00:00Z');
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const EXIT = { trusted: 0, downgrade: 1, unchecked: 3 };

type Evidence = 'none' | 'provenance' | 'trustedPublisher';
type Release = readonly [version: string, published: string, evidence: Evidence];

const MANIFESTS: Record<Evidence, object> = {
  none: { dist: {} },
  provenance: { dist: { attestations: { provenance: { predicateType: 'slsa' } } } },
  trustedPublisher: { dist: {}, _npmUser: { trustedPublisher: { id: 'github' } } },
};

function packument(name: string, ...releases: Release[]): object {
  return {
    name,
    versions: Object.fromEntries(releases.map(([v, , e]) => [v, MANIFESTS[e]])),
    time: Object.fromEntries(releases.map(([v, published]) => [v, published])),
  };
}

const CHROMIUM = JSON.parse(readFileSync(join(FIXTURES, 'chromium-bidi.json'), 'utf8')) as object;

const DOWNGRADED = packument(
  'left',
  ['1.0.0', '2026-01-01T00:00:00Z', 'provenance'],
  ['1.0.1', '2026-02-01T00:00:00Z', 'none'],
);

const INTEGRITY = { integrity: 'sha512-fixture' };

function lockfile(...entries: (string | readonly [string, object])[]): string {
  const packages = Object.fromEntries(
    entries.map((entry) =>
      typeof entry === 'string'
        ? [entry, { resolution: INTEGRITY }]
        : [entry[0], { resolution: entry[1] }],
    ),
  );
  return stringify({ lockfileVersion: '9.0', packages });
}

let root: string;

const write = (path: string, text: string): void => writeFileSync(join(root, path), text);
const git = (...args: string[]): void => {
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args],
    { cwd: root, env: inheritedEnvWithIsolatedGit(), stdio: 'pipe' },
  );
};
const commit = (): void => {
  git('add', 'pnpm-lock.yaml', 'pnpm-workspace.yaml');
  git('commit', '--quiet', '--allow-empty', '-m', 'state');
};

beforeEach(() => {
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) {
    vi.stubEnv(name, undefined);
  }
  root = mkdtempSync(join(tmpdir(), 'lockfile-trust-'));
  write('pnpm-lock.yaml', lockfile('kept@1.0.0'));
  write('pnpm-workspace.yaml', stringify({ trustPolicy: 'no-downgrade' }));
  git('init', '--quiet');
  commit();
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

interface Registry {
  fetch: RegistryFetch;
  urls: string[];
  inits: RequestInit[];
}

function registry(...packuments: object[]): Registry {
  const byName = new Map(
    packuments.map((entry) => [(entry as { name: string }).name, entry] as const),
  );
  const urls: string[] = [];
  const inits: RequestInit[] = [];
  const fetch: RegistryFetch = async (url, init) => {
    urls.push(url);
    inits.push(init);
    const found = byName.get(decodeURIComponent(url.slice(REGISTRY.length)));
    return found === undefined
      ? new Response('{"error":"Not found"}', { status: 404 })
      : new Response(JSON.stringify(found));
  };
  return { fetch, urls, inits };
}

async function check(fetch: RegistryFetch, argv: string[] = []) {
  const lines: string[] = [];
  const code = await checkLockfileTrust({
    root,
    argv,
    fetch,
    now: NOW,
    wait: async () => undefined,
    log: (line) => lines.push(line),
  });
  return { code, text: lines.join('\n') };
}

const add = (...entries: (string | readonly [string, object])[]): void =>
  write('pnpm-lock.yaml', lockfile('kept@1.0.0', ...entries));

const exclude = (...specs: string[]): void =>
  write('pnpm-workspace.yaml', stringify({ trustPolicyExclude: specs }));

describe('the trust rule of pnpm', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('fails a recorded downgrade and names the version, its evidence and the stronger one', async () => {
    add('chromium-bidi@157.0.8090-0');
    const { code, text } = await check(registry(CHROMIUM).fetch);
    expect(code).toBe(EXIT.downgrade);
    expect(text).toContain('chromium-bidi@157.0.8090-0');
    expect(text).toContain('no trust evidence');
    expect(text).toContain('17.0.2');
    expect(text).toContain('trusted publisher');
  });

  it('passes the same version when trustPolicyExclude names it, without a request', async () => {
    add('chromium-bidi@157.0.8090-0');
    exclude('chromium-bidi@157.0.8090-0');
    const served = registry(CHROMIUM);
    const { code, text } = await check(served.fetch);
    expect(code).toBe(EXIT.trusted);
    expect(text).toContain('1 excluded');
    expect(served.urls).toEqual([]);
  });

  it.each([
    ['a name alone', ['left']],
    ['a name pattern', ['le*']],
    ['a version union', ['left@0.9.0 || 1.0.1']],
    ['a negated name', ['!other']],
  ])('exempts by %s', async (_label, specs) => {
    add('left@1.0.1');
    exclude(...specs);
    expect((await check(registry(DOWNGRADED).fetch)).code).toBe(EXIT.trusted);
  });

  it('lets only the first rule that matches a name speak, as pnpm does', async () => {
    add('left@1.0.1');
    exclude('left@0.9.0', 'left@1.0.1');
    expect((await check(registry(DOWNGRADED).fetch)).code).toBe(EXIT.downgrade);
  });

  it('cannot check with an exclusion that pnpm itself would refuse', async () => {
    add('left@1.0.1');
    exclude('left@^1.0.0');
    const { code, text } = await check(registry(DOWNGRADED).fetch);
    expect(code).toBe(EXIT.unchecked);
    expect(text).toContain('left@^1.0.0');
  });

  it('passes a version older than trustPolicyIgnoreAfter', async () => {
    add('left@1.0.1');
    write('pnpm-workspace.yaml', stringify({ trustPolicyIgnoreAfter: 60 }));
    expect((await check(registry(DOWNGRADED).fetch)).code).toBe(EXIT.trusted);
  });

  it('fails provenance that follows a trusted publisher', async () => {
    add('step@2.0.0');
    const served = registry(
      packument(
        'step',
        ['1.0.0', '2026-01-01T00:00:00Z', 'trustedPublisher'],
        ['2.0.0', '2026-02-01T00:00:00Z', 'provenance'],
      ),
    );
    const { code, text } = await check(served.fetch);
    expect(code).toBe(EXIT.downgrade);
    expect(text).toContain('provenance attestation');
  });

  it('passes provenance that follows provenance', async () => {
    add('same@1.0.1');
    const served = registry(
      packument(
        'same',
        ['1.0.0', '2026-01-01T00:00:00Z', 'provenance'],
        ['1.0.1', '2026-02-01T00:00:00Z', 'provenance'],
      ),
    );
    expect((await check(served.fetch)).code).toBe(EXIT.trusted);
  });

  it('passes a new package with no history of evidence', async () => {
    add('fresh@1.0.0');
    const served = registry(packument('fresh', ['1.0.0', '2026-01-01T00:00:00Z', 'none']));
    const { code, text } = await check(served.fetch);
    expect(code).toBe(EXIT.trusted);
    expect(text).toContain('1 trusted');
  });

  it('orders by publish date and not by version number', async () => {
    add('late@9.0.0');
    const served = registry(
      packument(
        'late',
        ['9.0.0', '2026-01-01T00:00:00Z', 'none'],
        ['1.0.0', '2026-02-01T00:00:00Z', 'trustedPublisher'],
      ),
    );
    expect((await check(served.fetch)).code).toBe(EXIT.trusted);
  });

  it.each([
    ['a stable pin ignores an earlier prerelease', '2.0.0', EXIT.trusted],
    ['a prerelease pin counts an earlier prerelease', '2.0.0-rc.1', EXIT.downgrade],
  ])('%s', async (_label, pinned, expected) => {
    add(`pre@${pinned}`);
    const served = registry(
      packument(
        'pre',
        ['1.0.0-beta.0', '2026-01-01T00:00:00Z', 'provenance'],
        [pinned, '2026-02-01T00:00:00Z', 'none'],
      ),
    );
    expect((await check(served.fetch)).code).toBe(expected);
  });
});

describe('what could not be checked is never passed', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('exits 3 on a network failure, after three attempts', async () => {
    add('left@1.0.1');
    let calls = 0;
    const { code, text } = await check(async () => {
      calls += 1;
      throw new TypeError('fetch failed');
    });
    expect(code).toBe(EXIT.unchecked);
    expect(calls).toBe(3);
    expect(text).toContain('left@1.0.1');
    expect(text).toContain('fetch failed');
  });

  it('retries a server error and then judges the answer', async () => {
    add('left@1.0.1');
    let calls = 0;
    const { code } = await check(async () => {
      calls += 1;
      return calls === 1
        ? new Response('', { status: 503 })
        : new Response(JSON.stringify(DOWNGRADED));
    });
    expect(code).toBe(EXIT.downgrade);
    expect(calls).toBe(2);
  });

  it('exits 3 on a 404 without retrying', async () => {
    add('gone@1.0.0');
    const served = registry();
    const { code, text } = await check(served.fetch);
    expect(code).toBe(EXIT.unchecked);
    expect(text).toContain('404');
    expect(served.urls).toHaveLength(1);
  });

  it.each([
    ['a body that is not JSON', 'oops'],
    ['no time field', JSON.stringify({ name: 'bad', versions: { '1.0.0': {} } })],
    ['no time for the version', JSON.stringify({ name: 'bad', versions: {}, time: {} })],
    [
      'no manifest for the version',
      JSON.stringify({ name: 'bad', versions: {}, time: { '1.0.0': '2026-01-01T00:00:00Z' } }),
    ],
    [
      'an unreadable date',
      JSON.stringify({ name: 'bad', versions: { '1.0.0': {} }, time: { '1.0.0': 'soon' } }),
    ],
  ])('exits 3 on %s', async (_label, body) => {
    add('bad@1.0.0');
    expect((await check(async () => new Response(body))).code).toBe(EXIT.unchecked);
  });

  it.each([
    ['a git URL', 'dep@https://codeload.github.com/o/dep/tar.gz/abc', INTEGRITY],
    ['a tarball resolution', 'dep@1.0.0', { ...INTEGRITY, tarball: 'https://example.test/d.tgz' }],
    ['a resolution with no integrity', 'dep@1.0.0', { type: 'git', commit: 'abc' }],
  ])('exits 3 on %s, which the registry cannot answer for', async (_label, key, resolution) => {
    add([key, resolution]);
    const served = registry(packument('dep', ['1.0.0', '2026-01-01T00:00:00Z', 'none']));
    expect((await check(served.fetch)).code).toBe(EXIT.unchecked);
    expect(served.urls).toEqual([]);
  });

  it('exits 1 and still names the unchecked entry when both happen', async () => {
    add('left@1.0.1', 'gone@1.0.0');
    const { code, text } = await check(registry(DOWNGRADED).fetch);
    expect(code).toBe(EXIT.downgrade);
    expect(text).toContain('gone@1.0.0');
  });

  it.each([
    ['an unknown base', ['--base', 'no-such-ref']],
    ['an unknown flag', ['--every']],
  ])('exits 3 on %s', async (_label, argv) => {
    expect((await check(registry().fetch, argv)).code).toBe(EXIT.unchecked);
  });
});

describe('which entries it reads', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it.each([
    ['another integrity', { integrity: 'sha512-other' }, EXIT.trusted, 1],
    ['a tarball URL', { ...INTEGRITY, tarball: 'https://example.test/k.tgz' }, EXIT.unchecked, 0],
  ])(
    'reads a known version again when it now resolves to %s',
    async (_label, resolution, code, requests) => {
      write('pnpm-lock.yaml', lockfile(['kept@1.0.0', resolution]));
      const served = registry(packument('kept', ['1.0.0', '2026-01-01T00:00:00Z', 'none']));
      const result = await check(served.fetch);
      expect(result.text).toContain('1 entries');
      expect(result.code).toBe(code);
      expect(served.urls).toHaveLength(requests);
    },
  );

  it('makes no request when the lockfile has no new entry', async () => {
    const served = registry();
    const { code, text } = await check(served.fetch);
    expect(code).toBe(EXIT.trusted);
    expect(text).toContain('0 entries');
    expect(served.urls).toEqual([]);
  });

  it('compares with the merge base of origin/main by default', async () => {
    git('checkout', '--quiet', '-b', 'work');
    add('left@1.0.1');
    commit();
    git('checkout', '--quiet', '-b', 'ahead');
    add('left@1.0.1', 'other@1.0.0');
    commit();
    git('checkout', '--quiet', 'work');
    git('update-ref', 'refs/remotes/origin/main', 'ahead');
    add('left@1.0.1', 'other@1.0.0');
    const served = registry(DOWNGRADED);
    await check(served.fetch);
    expect(served.urls).toEqual([`${REGISTRY}other`]);
  });

  it('compares with the ref that --base names', async () => {
    add('left@1.0.1');
    commit();
    const served = registry(DOWNGRADED);
    expect((await check(served.fetch, ['--base', 'HEAD'])).code).toBe(EXIT.trusted);
    expect(served.urls).toEqual([]);
    expect((await check(served.fetch, ['--base', 'HEAD~1'])).code).toBe(EXIT.downgrade);
  });

  it.each([
    ['is not in the clone after a history rewrite', 'a'.repeat(40)],
    ['is all zeros', '0'.repeat(40)],
  ])('reads every entry when the previous commit %s', async (_label, previous) => {
    add('left@1.0.1');
    commit();
    const served = registry(
      DOWNGRADED,
      packument('kept', ['1.0.0', '2026-01-01T00:00:00Z', 'none']),
    );
    const { code, text } = await check(served.fetch, ['--base', previous]);
    expect(code).toBe(EXIT.downgrade);
    expect(text).toContain(`${previous} is not a commit of this clone, so every entry is read`);
    expect([...served.urls].sort()).toEqual([`${REGISTRY}kept`, `${REGISTRY}left`]);
  });

  it('reads every entry with --all, one request for each name', async () => {
    write('pnpm-lock.yaml', lockfile('left@1.0.0', 'left@1.0.1', '@s/p@1.0.0'));
    const served = registry(
      DOWNGRADED,
      packument('@s/p', ['1.0.0', '2026-01-01T00:00:00Z', 'none']),
    );
    const { code, text } = await check(served.fetch, ['--all']);
    expect(code).toBe(EXIT.downgrade);
    expect(text).toContain('3 entries');
    expect([...served.urls].sort()).toEqual([`${REGISTRY}@s%2Fp`, `${REGISTRY}left`]);
  });

  it('sends the package name and nothing that identifies the caller', async () => {
    vi.stubEnv('NPM_TOKEN', 'secret-value');
    add('left@1.0.1');
    const served = registry(DOWNGRADED);
    await check(served.fetch);
    expect(served.urls).toEqual([`${REGISTRY}left`]);
    expect(Object.keys(served.inits[0] ?? {}).sort()).toEqual(['headers', 'signal']);
    expect(served.inits[0]?.headers).toEqual({ accept: 'application/json' });
  });

  it('refuses to request a name that is not a package name', async () => {
    add('..@1.0.0');
    const served = registry();
    expect((await check(served.fetch)).code).toBe(EXIT.unchecked);
    expect(served.urls).toEqual([]);
  });

  it('keeps the requests in flight under its limit', async () => {
    const names = Array.from({ length: 40 }, (_, index) => `p${index}`);
    add(...names.map((name) => `${name}@1.0.0`));
    let inFlight = 0;
    let peak = 0;
    const { code } = await check(async (url) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setImmediate(resolve));
      inFlight -= 1;
      const name = url.slice(REGISTRY.length);
      const body = packument(name, ['1.0.0', '2026-01-01T00:00:00Z', 'none']);
      return new Response(JSON.stringify(body));
    });
    expect(code).toBe(EXIT.trusted);
    expect(peak).toBe(8);
  });
});

describe('the command check:lockfile-trust runs', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const check = () =>
    runGate('lockfile-trust', {
      cwd: root,
      env: { NODE_OPTIONS: answeringFetch(root, { [`${REGISTRY}left`]: DOWNGRADED }) },
    });

  it('exits 1 and names a new entry that lost its trust evidence', () => {
    write('pnpm-lock.yaml', lockfile('kept@1.0.0', 'left@1.0.1'));

    const { status, output } = check();

    expect(output).toContain('DOWNGRADE left@1.0.1');
    expect(status).toBe(EXIT.downgrade);
  });

  it('exits 0 on a new entry that kept it', () => {
    write('pnpm-lock.yaml', lockfile('kept@1.0.0', 'left@1.0.0'));

    const { status, output } = check();

    expect(status, output).toBe(EXIT.trusted);
  });
});
