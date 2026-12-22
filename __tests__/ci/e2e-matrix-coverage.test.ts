import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { E2E_SPEC_FLOOR } from '@/__tests__/helpers/e2e-specs';
import config from '@/playwright.config';
import { parseWorkflow } from '@/scripts/ci/ci-workflow';
import { readE2eSpecs } from '../helpers/e2e-spec-sources';

const ci = readFileSync(`${process.cwd()}/.github/workflows/ci.yml`, 'utf8');
const job = ci.slice(ci.indexOf('\n  e2e-functional:'));
const e2e = parseWorkflow(ci).jobs['e2e-functional'];
const matrix = e2e?.matrixProjects ?? [];

const SHARDED_PROJECTS: Record<string, string[]> = {
  chromium: ['1/2', '2/2'],
  'webkit-desktop': ['1/3', '2/3', '3/3'],
  'webkit-mobile': ['1/3', '2/3', '3/3'],
};

const UNGATED_PROJECTS: readonly string[] = [];

describe('ci.yml e2e-functional matrix', () => {
  it('runs every Playwright project except the declared ungated ones', () => {
    const projects = (config.projects ?? []).map((p) => p.name ?? '');
    const expected = projects.filter((name) => !UNGATED_PROJECTS.includes(name));
    expect(
      [...matrix].sort(),
      'a project missing from the matrix is never run in CI, so its failures stay invisible until someone runs it by hand',
    ).toEqual([...expected].sort());
  });

  it('runs every shard of each sharded project', () => {
    expect(
      e2e?.matrixShards,
      'a dropped shard leaves part of that project unrun in CI, and the run stays green',
    ).toEqual(SHARDED_PROJECTS);
  });

  it('declares every project and shard index exactly once', () => {
    expect(new Set(matrix).size).toBe(matrix.length);
    for (const [project, shards] of Object.entries(e2e?.matrixShards ?? {})) {
      const complete = shards.map((_, index) => `${index + 1}/${shards.length}`);
      expect(shards, project).toEqual(complete);
    }
  });

  it('passes the shard to the page-project step and nowhere else', () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the workflow expression is the literal text under test
    expect(job).toContain("--shard=${{ matrix.shard || '1/1' }} tests/e2e/");
    expect(job.match(/--shard=/g)?.length).toBe(1);
  });

  it('names each failure artifact by the matrix job index, unique per shard', () => {
    expect(job).toContain(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the workflow expression is the literal text under test
      'name: playwright-report-${{ matrix.project }}-${{ strategy.job-index }}',
    );
  });

  it('gates exactly one test step per matrix project', () => {
    expect(job.length, 'e2e-functional job missing from ci.yml').toBeGreaterThan(0);
    const nonComponents =
      job.match(/if: \$\{\{ !endsWith\(matrix\.project, '-components'\) \}\}/g)?.length ?? 0;
    const components = job.split("if: endsWith(matrix.project, '-components')").length - 1;
    expect(
      { nonComponents, components },
      'a dropped or inverted step condition runs a matrix project tests twice or never',
    ).toEqual({ nonComponents: 1, components: 1 });
  });
});

const CROSS_BROWSER_TAG = '@cross-browser';
const SUBPROCESS_TEST_TIMEOUT_MS = 120_000;
const LIST_BUFFER_BYTES = 256 * 1024 * 1024;
const WEBKIT_PROJECTS = ['webkit-desktop', 'webkit-mobile'];
const PAGE_PROJECTS = ['chromium', 'chromium-mobile', ...WEBKIT_PROJECTS];

interface ListedSpec {
  id: string;
  file: string;
  tests: Array<{ projectName: string }>;
}

interface ListedSuite {
  specs?: ListedSpec[];
  suites?: ListedSuite[];
}

function collectSpecs(suite: ListedSuite, into: ListedSpec[]): ListedSpec[] {
  into.push(...(suite.specs ?? []));
  for (const child of suite.suites ?? []) collectSpecs(child, into);
  return into;
}

const LIST_ARGS = ['exec', 'playwright', 'test', '--list', '--reporter=json'];
const run = promisify(execFile);

function listPlaywright(args: string[], env: Record<string, string>) {
  return run('pnpm', [...LIST_ARGS, ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, ...env },
    maxBuffer: LIST_BUFFER_BYTES,
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  });
}

async function listSpecs(
  args: string[] = [],
  env: Record<string, string> = {},
): Promise<ListedSpec[]> {
  const { stdout } = await listPlaywright(args, env);
  const report = JSON.parse(stdout) as { suites: ListedSuite[] };
  return report.suites.flatMap((suite) => collectSpecs(suite, []));
}

async function listTestsPerFile(): Promise<Map<string, Map<string, number>>> {
  const perFile = new Map<string, Map<string, number>>();
  for (const spec of await listSpecs()) {
    const perProject = perFile.get(spec.file) ?? new Map<string, number>();
    for (const test of spec.tests) {
      perProject.set(test.projectName, (perProject.get(test.projectName) ?? 0) + 1);
    }
    perFile.set(spec.file, perProject);
  }
  return perFile;
}

function greps(projectName: string): RegExp[] {
  const grep = config.projects?.find((project) => project.name === projectName)?.grep;
  if (grep === undefined) return [];
  return Array.isArray(grep) ? grep : [grep];
}

describe('cross-browser spec selection', () => {
  it('selects the webkit and mobile projects by tag, never by spec file name', () => {
    for (const name of PAGE_PROJECTS.filter((project) => project !== 'chromium')) {
      const project = config.projects?.find((candidate) => candidate.name === name);
      expect(
        project?.testMatch,
        `${name} lists spec files by name; tag the spec ${CROSS_BROWSER_TAG} instead`,
      ).toBeUndefined();
      const titleOfUntaggedSpec = `[${name}] › e2e/links.spec.ts:1:1 › links renders`;
      const titleOfTaggedSpec = `${titleOfUntaggedSpec} ${CROSS_BROWSER_TAG}`;
      const patterns = greps(name);
      expect(
        patterns.some((pattern) => pattern.test(titleOfTaggedSpec)),
        `${name} must select a test tagged ${CROSS_BROWSER_TAG}`,
      ).toBe(true);
      expect(
        patterns.some((pattern) => pattern.test(titleOfUntaggedSpec)),
        `${name} selects by something other than the tag, such as a spec file name`,
      ).toBe(false);
    }
  });

  it(
    'runs every test of a spec that carries the tag on every webkit project, and nothing else',
    async () => {
      const perFile = await listTestsPerFile();
      const specs = readE2eSpecs();
      expect(
        specs.length,
        'the scan found fewer specs than tests/e2e holds, so it checks fewer and passes',
      ).toBeGreaterThanOrEqual(E2E_SPEC_FLOOR);
      const tagged = new Set(
        specs.filter(({ source }) => source.includes(CROSS_BROWSER_TAG)).map(({ key }) => key),
      );
      const offenders: string[] = [];
      for (const [file, perProject] of perFile) {
        if (!file.startsWith('e2e/')) continue;
        const total = perProject.get('chromium') ?? 0;
        for (const project of WEBKIT_PROJECTS) {
          const selected = perProject.get(project) ?? 0;
          const expected = tagged.has(file) ? total : 0;
          if (selected !== expected) {
            offenders.push(
              `${file} on ${project}: ${selected} of ${total} tests, expected ${expected}`,
            );
          }
        }
      }
      expect(
        offenders,
        `a cross-browser spec has a test without the ${CROSS_BROWSER_TAG} tag, so that test silently skips webkit`,
      ).toEqual([]);
      expect(tagged.size, 'no spec carries the tag, so webkit runs nothing').toBeGreaterThan(0);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});

const SHARD_WEIGHTS_VARIABLE = 'PWTEST_SHARD_WEIGHTS';
const CHROMIUM_SHARD_WEIGHTS = '46:54';
const WEBKIT_SHARD_WEIGHTS = '28:40:32';
const SHARD_WEIGHTS: Record<string, string> = {
  chromium: CHROMIUM_SHARD_WEIGHTS,
  'webkit-desktop': WEBKIT_SHARD_WEIGHTS,
  'webkit-mobile': WEBKIT_SHARD_WEIGHTS,
};
const PAGE_SPEC_DIRECTORY = 'tests/e2e/';
const shardArgs = (project: string, shard: string) => [
  `--project=${project}`,
  `--shard=${shard}`,
  PAGE_SPEC_DIRECTORY,
];

describe('weighted page shards', () => {
  it('gives every sharded project one weight per shard, and no other job any', () => {
    const steps = (e2e?.steps ?? []).filter((step) => step.run?.includes('--shard='));
    expect(steps.map((step) => step.env[SHARD_WEIGHTS_VARIABLE])).toEqual([
      `\${{ startsWith(matrix.project, 'webkit-') && '${WEBKIT_SHARD_WEIGHTS}' || matrix.project == 'chromium' && '${CHROMIUM_SHARD_WEIGHTS}' || '' }}`,
    ]);
    expect(job.split(SHARD_WEIGHTS_VARIABLE)).toHaveLength(2);
    expect(Object.keys(SHARD_WEIGHTS).sort()).toEqual(Object.keys(SHARDED_PROJECTS).sort());
    for (const [project, shards] of Object.entries(SHARDED_PROJECTS)) {
      expect(SHARD_WEIGHTS[project]?.split(':'), project).toHaveLength(shards.length);
    }
  });

  it.each(Object.entries(SHARD_WEIGHTS))(
    'holds every test of %s exactly once across its shards weighted %s',
    { timeout: SUBPROCESS_TEST_TIMEOUT_MS },
    async (project, weights) => {
      const [whole = [], ...parts] = await Promise.all([
        listSpecs([`--project=${project}`, PAGE_SPEC_DIRECTORY]),
        ...(SHARDED_PROJECTS[project] ?? []).map((shard) =>
          listSpecs(shardArgs(project, shard), { [SHARD_WEIGHTS_VARIABLE]: weights }),
        ),
      ]);
      expect(parts).toHaveLength(SHARDED_PROJECTS[project]?.length ?? 0);
      expect(whole.length).toBeGreaterThan(0);
      for (const part of parts) expect(part.length).toBeGreaterThan(0);
      expect(
        parts
          .flat()
          .map((spec) => spec.id)
          .sort(),
      ).toEqual(whole.map((spec) => spec.id).sort());
    },
  );

  it('uses a runner that still reads the weights variable', {
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  }, async () => {
    const mismatched = listPlaywright(shardArgs('webkit-desktop', '1/3'), {
      [SHARD_WEIGHTS_VARIABLE]: '1:1',
    });
    await expect(
      mismatched.catch(({ stdout, stderr }) => Promise.reject(new Error(`${stdout}${stderr}`))),
      `the runner ignores ${SHARD_WEIGHTS_VARIABLE}, so ci.yml balances nothing`,
    ).rejects.toThrow('number of weights must match');
  });
});
