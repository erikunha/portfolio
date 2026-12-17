import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { trackedFiles } from '@/scripts/lib/git';
import {
  type ListedSuite,
  type Listing,
  listPlaywright,
  spawnListing,
} from '../helpers/playwright-listing';

const ROOT = process.cwd();
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SNAPSHOT_PNG = /^(.+)-snapshots\/(.+)-([a-z]+)\.png$/;
const SNAPSHOT_DIRECTORY = '-snapshots/';
const RUNNER_ENV_BY_PLATFORM: Record<string, Record<string, string | undefined>> = {
  darwin: { CI: undefined },
  linux: { CI: '1', E2E_DS_COMPONENTS_VISUAL: '1' },
};

type Matrix = Map<string, Set<string>>;

function collect(suite: ListedSuite, rootDir: string, into: Matrix): void {
  const spec = resolve(rootDir, suite.file);
  for (const entry of suite.specs ?? []) {
    for (const listed of entry.tests) {
      into.set(spec, (into.get(spec) ?? new Set()).add(listed.projectName));
    }
  }
  for (const child of suite.suites ?? []) collect(child, rootDir, into);
}

function readMatrix(listing: Listing): { matrix: Matrix; projects: string[] } {
  const matrix: Matrix = new Map();
  const rootDir = listing.config.rootDir;
  for (const suite of listing.suites) collect(suite, rootDir, matrix);
  const projects = [...new Set([...matrix.values()].flatMap((names) => [...names]))];
  return { matrix, projects };
}

const listMatrix = (platform: string): Listing =>
  listPlaywright(RUNNER_ENV_BY_PLATFORM[platform] ?? {}, spawnListing(ROOT));

function orphanBaselines(
  files: string[],
  matrixByPlatform: Record<string, { matrix: Matrix; projects: string[] }>,
  root: string,
): string[] {
  return files.filter((file) => {
    const match = SNAPSHOT_PNG.exec(file);
    if (!match) return false;
    const [, specPath = '', stem = '', platform = ''] = match;
    const runner = matrixByPlatform[platform];
    if (!runner) return true;
    const project = [...runner.projects]
      .sort((a, b) => b.length - a.length)
      .find((name) => stem.endsWith(`-${name}`));
    if (!project) return true;
    return !runner.matrix.get(resolve(root, specPath))?.has(project);
  });
}

describe('orphanBaselines', () => {
  const projects = ['chromium', 'chromium-mobile'];
  const matrix: Matrix = new Map([['/r/tests/a.spec.ts', new Set(['chromium'])]]);
  const runners = { darwin: { matrix, projects } };

  it('keeps a baseline whose spec runs on the project it names', () => {
    expect(
      orphanBaselines(['tests/a.spec.ts-snapshots/shot-chromium-darwin.png'], runners, '/r'),
    ).toEqual([]);
  });

  it('reads a mobile suffix as its own project, not as chromium', () => {
    const file = 'tests/a.spec.ts-snapshots/shot-chromium-mobile-darwin.png';
    expect(orphanBaselines([file], runners, '/r')).toEqual([file]);
  });

  it('flags a platform no runner uses', () => {
    const file = 'tests/a.spec.ts-snapshots/shot-chromium-linux.png';
    expect(orphanBaselines([file], runners, '/r')).toEqual([file]);
  });
});

describe('tracked screenshot baselines', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('all belong to a spec, project and platform that Playwright runs', () => {
    const matrixByPlatform = Object.fromEntries(
      Object.keys(RUNNER_ENV_BY_PLATFORM).map((platform) => [
        platform,
        readMatrix(listMatrix(platform)),
      ]),
    );
    const snapshots = trackedFiles().filter((file) => file.includes(SNAPSHOT_DIRECTORY));
    expect(
      orphanBaselines(snapshots, matrixByPlatform, ROOT),
      'no Playwright project runs these baselines, so no gate reads them; git rm them or fix the project grep',
    ).toEqual([]);
  });
});

const COMPONENTS_SPEC = 'tests/e2e/layout/design-system-components.spec.ts';
const COMPONENTS_PROJECT = 'chromium';
const COMPONENTS_PLATFORMS = ['darwin', 'linux'];
const CAPTURE_LITERAL = /'([a-z0-9-]+)\.png'/g;
const TEST_DECLARATION = /^\s*test\('/gm;

function capturedStems(source: string): string[] {
  return [...source.matchAll(CAPTURE_LITERAL)].map((match) => match[1] ?? '');
}

function expectedBaselines(spec: string, stems: string[]): string[] {
  return stems.flatMap((stem) =>
    COMPONENTS_PLATFORMS.map(
      (platform) => `${spec}${SNAPSHOT_DIRECTORY}${stem}-${COMPONENTS_PROJECT}-${platform}.png`,
    ),
  );
}

function componentBaselineGaps(
  spec: string,
  stems: string[],
  files: string[],
): { missing: string[]; stray: string[] } {
  const expected = expectedBaselines(spec, stems);
  const present = files.filter((file) => file.startsWith(`${spec}${SNAPSHOT_DIRECTORY}`));
  return {
    missing: expected.filter((file) => !present.includes(file)),
    stray: present.filter((file) => !expected.includes(file)),
  };
}

describe('componentBaselineGaps', () => {
  const spec = 'tests/a.spec.ts';
  const dir = `${spec}${SNAPSHOT_DIRECTORY}`;
  const both = [`${dir}button-chromium-darwin.png`, `${dir}button-chromium-linux.png`];

  it('accepts a capture that has its darwin and linux baselines', () => {
    expect(componentBaselineGaps(spec, ['button'], both)).toEqual({ missing: [], stray: [] });
  });

  it('names the linux twin a capture lacks', () => {
    expect(componentBaselineGaps(spec, ['button'], [both[0] ?? ''])).toEqual({
      missing: [`${dir}button-chromium-linux.png`],
      stray: [],
    });
  });

  it('names the darwin twin a capture lacks', () => {
    expect(componentBaselineGaps(spec, ['button'], [both[1] ?? ''])).toEqual({
      missing: [`${dir}button-chromium-darwin.png`],
      stray: [],
    });
  });

  it('names a baseline whose capture left the spec', () => {
    expect(componentBaselineGaps(spec, [], both)).toEqual({ missing: [], stray: both });
  });
});

describe('capturedStems', () => {
  it('reads the screenshot name of every capture call', () => {
    const source = "await snapshotLocator(page, page.locator('#a'), 'a-variants.png');";
    expect(capturedStems(source)).toEqual(['a-variants']);
  });
});

describe('design-system component baselines', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const source = readFileSync(resolve(ROOT, COMPONENTS_SPEC), 'utf8');
  const stems = capturedStems(source);

  it('reads one capture per test of the spec', () => {
    expect(stems.length).toBeGreaterThan(0);
    expect(stems).toHaveLength([...source.matchAll(TEST_DECLARATION)].length);
  });

  it('each capture has a darwin and a linux baseline, so CI compares what a Mac compares', () => {
    const snapshots = trackedFiles().filter((file) => file.includes(SNAPSHOT_DIRECTORY));
    expect(
      componentBaselineGaps(COMPONENTS_SPEC, stems, snapshots),
      'a baseline is missing or has no capture: regenerate darwin with --update-snapshots and linux with the update_visual_baselines dispatch (artifact ds-components-baselines-chromium)',
    ).toEqual({ missing: [], stray: [] });
  });
});
