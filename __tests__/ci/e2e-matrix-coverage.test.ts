import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import { E2E_SPEC_FLOOR } from '@/__tests__/helpers/e2e-specs';
import config from '@/playwright.config';
import { parseWorkflow } from '@/scripts/ci/ci-workflow';
import { PAGE_STEPS } from '@/scripts/lib/reuse-specs';
import { readE2eSpecs } from '../helpers/e2e-spec-sources';

const ci = readFileSync(`${process.cwd()}/.github/workflows/ci.yml`, 'utf8');
const SELECTED_STEPS: ReadonlySet<string> = new Set([
  PAGE_STEPS.selected,
  PAGE_STEPS.selectedTimed,
]);
const job = ci
  .slice(ci.indexOf('\n  e2e-functional:'))
  .split('\n      - ')
  .filter((block) => ![...SELECTED_STEPS].some((name) => block.startsWith(`name: ${name}\n`)))
  .join('\n      - ');
const e2e = parseWorkflow(ci).jobs['e2e-functional'];
const matrix = e2e?.matrixProjects ?? [];
const fullRunSteps = (e2e?.steps ?? []).filter((step) => !SELECTED_STEPS.has(step.name ?? ''));

const SHARDED_PROJECTS: Record<string, string[]> = {
  chromium: ['1/2', '2/2'],
  'webkit-desktop': ['1/3', '2/3', '3/3'],
  'webkit-mobile': ['1/4', '2/4', '3/4', '4/4'],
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
});

const CROSS_BROWSER_TAG = '@cross-browser';
const SUBPROCESS_TEST_TIMEOUT_MS = 120_000;
const LIST_BUFFER_BYTES = 256 * 1024 * 1024;
const WEBKIT_PROJECTS = ['webkit-desktop', 'webkit-mobile'];
const PAGE_PROJECTS = ['chromium', 'chromium-mobile', ...WEBKIT_PROJECTS];

interface ListedSpec {
  title: string;
  titlePath: string[];
  file: string;
  tags: string[];
  tests: Array<{ projectName: string }>;
}

interface ListedSuite {
  title: string;
  specs?: ListedSpec[];
  suites?: ListedSuite[];
}

function collectSpecs(suite: ListedSuite, parents: string[] = []): ListedSpec[] {
  const path = [...parents, suite.title];
  return [
    ...(suite.specs ?? []).map((spec) => ({ ...spec, titlePath: [...path, spec.title] })),
    ...(suite.suites ?? []).flatMap((child) => collectSpecs(child, path)),
  ];
}

const PLAYWRIGHT_CLI = fileURLToPath(
  new URL('cli.js', import.meta.resolve('playwright/package.json')),
);
const LIST_ARGS = ['test', '--list', '--reporter=json'];
const TRANSFORM_CACHE_VARIABLE = 'PLAYWRIGHT_TRANSFORM_CACHE_DIR';
const TRANSFORM_CACHE_DIRECTORY = join(process.cwd(), 'node_modules/.cache/e2e-matrix-coverage');
const run = promisify(execFile);

function startListing(args: string[], env: Record<string, string>) {
  return run(process.execPath, [PLAYWRIGHT_CLI, ...LIST_ARGS, ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, [TRANSFORM_CACHE_VARIABLE]: TRANSFORM_CACHE_DIRECTORY, ...env },
    maxBuffer: LIST_BUFFER_BYTES,
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  });
}

const listings = new Map<string, ReturnType<typeof startListing>>();

function listPlaywright(args: string[], env: Record<string, string>) {
  const key = JSON.stringify([args, env]);
  const listing = listings.get(key) ?? startListing(args, env);
  listings.set(key, listing);
  return listing;
}

async function listSpecs(
  args: string[] = [],
  env: Record<string, string> = {},
): Promise<ListedSpec[]> {
  const { stdout } = await listPlaywright(args, env);
  const report = JSON.parse(stdout) as { suites: ListedSuite[] };
  return report.suites.flatMap((suite) => collectSpecs(suite));
}

let unfilteredList: Promise<ListedSpec[]> | undefined;

function listEverySpec(): Promise<ListedSpec[]> {
  unfilteredList ??= listSpecs();
  return unfilteredList;
}

async function listWholeProject(project: string): Promise<ListedSpec[]> {
  const directory = project.endsWith('-components')
    ? ''
    : PAGE_SPEC_DIRECTORY.slice(TEST_DIRECTORY.length);
  return (await listEverySpec())
    .filter((spec) => spec.file.startsWith(directory))
    .map((spec) => ({ ...spec, tests: spec.tests.filter((test) => test.projectName === project) }))
    .filter((spec) => spec.tests.length > 0);
}

async function listTestsPerFile(): Promise<Map<string, Map<string, number>>> {
  const perFile = new Map<string, Map<string, number>>();
  for (const spec of await listEverySpec()) {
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
const WEBKIT_DESKTOP_SHARD_WEIGHTS = '28:40:32';
const WEBKIT_MOBILE_SHARD_WEIGHTS = '29:22:29:20';
const SHARD_WEIGHTS: Record<string, string> = {
  chromium: CHROMIUM_SHARD_WEIGHTS,
  'webkit-desktop': WEBKIT_DESKTOP_SHARD_WEIGHTS,
  'webkit-mobile': WEBKIT_MOBILE_SHARD_WEIGHTS,
};
const TEST_DIRECTORY = 'tests/';
const PAGE_SPEC_DIRECTORY = `${TEST_DIRECTORY}e2e/`;
const shardArgs = (project: string, shard: string) => [
  `--project=${project}`,
  `--shard=${shard}`,
  PAGE_SPEC_DIRECTORY,
];
const listWithMismatchedWeights = () =>
  listPlaywright(shardArgs('webkit-desktop', '1/3'), { [SHARD_WEIGHTS_VARIABLE]: '1:1' });

describe('weighted page shards', () => {
  it('gives every sharded project one weight per shard, and no other job any', () => {
    const steps = fullRunSteps.filter((step) => step.run?.includes('--shard='));
    expect(steps.map((step) => step.env[SHARD_WEIGHTS_VARIABLE])).toEqual([
      `\${{ matrix.project == 'webkit-mobile' && '${WEBKIT_MOBILE_SHARD_WEIGHTS}' || matrix.project == 'webkit-desktop' && '${WEBKIT_DESKTOP_SHARD_WEIGHTS}' || matrix.project == 'chromium' && '${CHROMIUM_SHARD_WEIGHTS}' || '' }}`,
    ]);
    expect(job.split(SHARD_WEIGHTS_VARIABLE)).toHaveLength(2);
    expect(Object.keys(SHARD_WEIGHTS).sort()).toEqual(Object.keys(SHARDED_PROJECTS).sort());
    for (const [project, shards] of Object.entries(SHARDED_PROJECTS)) {
      expect(SHARD_WEIGHTS[project]?.split(':'), project).toHaveLength(shards.length);
    }
  });

  it('uses a runner that still reads the weights variable', {
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  }, async () => {
    const mismatched = listWithMismatchedWeights();
    await expect(
      mismatched.catch(({ stdout, stderr }) => Promise.reject(new Error(`${stdout}${stderr}`))),
      `the runner ignores ${SHARD_WEIGHTS_VARIABLE}, so ci.yml balances nothing`,
    ).rejects.toThrow('number of weights must match');
  });
});

const TIMED_TAG = '@timing';
const TIMED_GREP = `--grep=${TIMED_TAG}`;
const ONE_WORKER = '--workers=1';
const PLAYWRIGHT_RUN = 'pnpm playwright test ';
const TIMED_TESTS_PER_FILE: Record<string, number> = {
  'e2e/journeys/cross-cutting.spec.ts': 3,
  'e2e/journeys/shell-stream-responsiveness.spec.ts': 2,
};
const INP_SPEC = 'inp/inp.spec.ts';
const INP_DIRECTORY = `${TEST_DIRECTORY}inp`;

interface Leg {
  project: string;
  shard: string;
}

const isComponentLeg = ({ project }: Leg): boolean => project.endsWith('-components');

const NOT_SELECTED = "!fromJSON(needs.detect-changes.outputs.pages || '{}')[matrix.project]";
const NOT_REUSED = "!fromJSON(needs.detect-changes.outputs.skip || '{}')[matrix.project]";
const PAGE_STEP_IF = `\${{ !endsWith(matrix.project, '-components') && ${NOT_SELECTED} && ${NOT_REUSED} }}`;
const COMPONENT_STEP_IF =
  "endsWith(matrix.project, '-components') && !fromJSON(needs.detect-changes.outputs.reused || '{}')[matrix.project]";
const TIMED_STEP_IF = `\${{ !cancelled() && steps.server.outcome == 'success' && !endsWith(matrix.project, '-components') && startsWith(matrix.shard || '1/1', '1/') && ${NOT_SELECTED} }}`;

// biome-ignore lint/suspicious/noTemplateCurlyInString: the workflow expression is the literal text under test
const MATRIX_PROJECT_EXPRESSION = '${{ matrix.project }}';
// biome-ignore lint/suspicious/noTemplateCurlyInString: the workflow expression is the literal text under test
const MATRIX_SHARD_EXPRESSION = "${{ matrix.shard || '1/1' }}";

const STEP_SELECTS: Record<string, (leg: Leg) => boolean> = {
  [PAGE_STEP_IF]: (leg) => !isComponentLeg(leg),
  [COMPONENT_STEP_IF]: isComponentLeg,
  [TIMED_STEP_IF]: (leg) => !isComponentLeg(leg) && leg.shard.startsWith('1/'),
};

const testSteps = fullRunSteps.filter((step) => step.run?.startsWith(PLAYWRIGHT_RUN));

function selects(condition: string | undefined, leg: Leg): boolean {
  const predicate = STEP_SELECTS[condition ?? ''];
  if (predicate === undefined) {
    throw new Error(`no known meaning for the step condition ${condition}: add it to STEP_SELECTS`);
  }
  return predicate(leg);
}

function invocations(project: string): { args: string[]; env: Record<string, string> }[] {
  const shards = e2e?.matrixShards[project] ?? ['1/1'];
  return shards.flatMap((shard) =>
    testSteps
      .filter((step) => selects(step.if, { project, shard }))
      .map((step) => ({
        args: (step.run ?? '')
          .slice(PLAYWRIGHT_RUN.length)
          .replace(MATRIX_PROJECT_EXPRESSION, project)
          .replace(MATRIX_SHARD_EXPRESSION, shard)
          .split(' '),
        env:
          step.env[SHARD_WEIGHTS_VARIABLE] === undefined
            ? {}
            : { [SHARD_WEIGHTS_VARIABLE]: SHARD_WEIGHTS[project] ?? '' },
      })),
  );
}

const sortedTests = (specs: ListedSpec[]): string[] =>
  specs
    .flatMap(({ tests, titlePath }) =>
      tests.map(({ projectName }) => JSON.stringify([projectName, ...titlePath])),
    )
    .sort();

async function prefetchListings(): Promise<void> {
  await listEverySpec();
  const queue: (() => Promise<unknown>)[] = [
    () => listSpecs([TIMED_GREP]),
    () => listSpecs([INP_DIRECTORY]),
    listWithMismatchedWeights,
    ...matrix.flatMap((project) =>
      invocations(project).map(
        ({ args, env }) =>
          () =>
            listSpecs(args, env),
      ),
    ),
  ];
  const drain = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) await Promise.allSettled([next()]);
  };
  await Promise.all(Array.from({ length: availableParallelism() }, drain));
}

beforeAll(async () => {
  await Promise.allSettled([prefetchListings()]);
}, SUBPROCESS_TEST_TIMEOUT_MS);

describe('timed specs', () => {
  it('tags exactly the named wall-clock tests, on the page projects only', {
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  }, async () => {
    const tagged = await listSpecs([TIMED_GREP]);
    const counts: Record<string, Record<string, number>> = {};
    for (const spec of tagged) {
      for (const { projectName } of spec.tests) {
        const perFile = counts[projectName] ?? {};
        counts[projectName] = perFile;
        perFile[spec.file] = (perFile[spec.file] ?? 0) + 1;
      }
    }
    expect(counts).toEqual(
      Object.fromEntries(PAGE_PROJECTS.map((project) => [project, TIMED_TESTS_PER_FILE])),
    );
  });

  it.each(matrix)(
    'runs every test of %s exactly once across the ci.yml steps, the timed ones with one worker',
    { timeout: SUBPROCESS_TEST_TIMEOUT_MS },
    async (project) => {
      const [whole, ...runs] = await Promise.all([
        listWholeProject(project),
        ...invocations(project).map(async ({ args, env }) => ({
          args,
          specs: await listSpecs(args, env),
        })),
      ]);
      const listed = runs as { args: string[]; specs: ListedSpec[] }[];
      const expected = sortedTests(whole as ListedSpec[]);
      expect(expected.length).toBeGreaterThan(0);
      for (const run of listed) expect(run.specs.length, run.args.join(' ')).toBeGreaterThan(0);
      expect(
        sortedTests(listed.flatMap((run) => run.specs)),
        'a test that no step selects never runs, and one that two select runs twice',
      ).toEqual(expected);
      expect(
        listed
          .filter((run) => !run.args.includes(ONE_WORKER))
          .flatMap((run) => run.specs)
          .filter((spec) => spec.tags.includes(TIMED_TAG.slice(1)))
          .map((spec) => spec.file),
        'a timed test shares its runner with another worker',
      ).toEqual([]);
    },
  );

  it('runs the sharded page step before the timed one, so it never depends on it', () => {
    const order = testSteps.map((step) => step.if);
    expect(order.indexOf(PAGE_STEP_IF)).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(TIMED_STEP_IF)).toBeGreaterThan(order.indexOf(PAGE_STEP_IF));
    expect(order).toHaveLength(Object.keys(STEP_SELECTS).length);
  });

  it('keeps the lab INP guard one file on one project, so its own step is one worker', {
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  }, async () => {
    const specs = await listSpecs([INP_DIRECTORY]);
    expect(config.fullyParallel).toBe(false);
    expect([...new Set(specs.map((spec) => spec.file))]).toEqual([INP_SPEC]);
    expect([...new Set(specs.flatMap((spec) => spec.tests.map((t) => t.projectName)))]).toEqual([
      'chromium',
    ]);
  });
});
