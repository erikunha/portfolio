import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { trackedFiles } from '@/scripts/lib/git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const BROWSER_TEST_FILE = /^(?:tests\/.*\.ts|.*\.e2e\.ts)$/;
const FIXED_WAIT = /\bwaitForTimeout\b/;
const FRAME_WAIT = /\brequestAnimationFrame\b(?!\s*=[^=])/;
const FIXED_WAIT_FILES = ['tests/inp/inp.spec.ts'];
const FRAME_WAIT_FILES = [
  'features/home/footer/ui/Footer.e2e.ts',
  'tests/e2e/_helpers/geometry.ts',
  'tests/e2e/_helpers/hydration.ts',
  'tests/e2e/_helpers/words.ts',
  'tests/e2e/contracts/hydration-mismatch.spec.ts',
  'tests/e2e/contracts/shell-hydration.spec.ts',
  'tests/e2e/journeys/contact-propose.spec.ts',
  'tests/e2e/journeys/cross-cutting.spec.ts',
  'tests/e2e/journeys/shell-stream-responsiveness.spec.ts',
  'tests/e2e/layout/cv-layout.spec.ts',
  'tests/e2e/layout/focus-ring-uniform.spec.ts',
  'tests/e2e/layout/scroll-typing.spec.ts',
  'tests/e2e/layout/to-top-clearance.spec.ts',
  'tests/e2e/layout/to-top-content-clearance.spec.ts',
  'tests/inp/inp.spec.ts',
];

function filesMatching(pattern: RegExp, sources: ReadonlyMap<string, string>): string[] {
  return [...sources]
    .filter(([file, source]) => BROWSER_TEST_FILE.test(file) && pattern.test(source))
    .map(([file]) => file)
    .sort();
}

function browserSources(): Map<string, string> {
  return new Map(
    trackedFiles()
      .filter((file) => BROWSER_TEST_FILE.test(file))
      .map((file) => [file, readFileSync(file, 'utf8')]),
  );
}

describe('filesMatching', () => {
  it('finds a fixed wait in a shared spec and in a co-located spec', () => {
    const sources = new Map([
      ['tests/e2e/a.spec.ts', 'await page.waitForTimeout(500);'],
      ['features/x/X.e2e.ts', 'await page.waitForTimeout(PAUSE_MS);'],
      ['features/x/X.test.ts', 'await page.waitForTimeout(500);'],
      ['tests/e2e/b.spec.ts', 'await expect(row).toBeVisible();'],
    ]);
    expect(filesMatching(FIXED_WAIT, sources)).toEqual([
      'features/x/X.e2e.ts',
      'tests/e2e/a.spec.ts',
    ]);
  });

  it('finds a frame wait whether the frame request is called or passed on', () => {
    const sources = new Map([
      ['tests/e2e/called.spec.ts', 'new Promise((done) => requestAnimationFrame(() => done()))'],
      ['tests/e2e/passed.spec.ts', 'new Promise(requestAnimationFrame)'],
      ['tests/e2e/stubbed.spec.ts', 'window.requestAnimationFrame = () => 0;'],
    ]);
    expect(filesMatching(FRAME_WAIT, sources)).toEqual([
      'tests/e2e/called.spec.ts',
      'tests/e2e/passed.spec.ts',
    ]);
  });
});

describe('browser test waits', () => {
  it(
    'sleep for a fixed time only in the INP spec, which paces real input',
    () => {
      expect(
        filesMatching(FIXED_WAIT, browserSources()),
        'wait for the state the spec needs, not for a fixed time',
      ).toEqual(FIXED_WAIT_FILES);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'wait on animation frames only in the listed files, a list that only shrinks',
    () => {
      expect(
        filesMatching(FRAME_WAIT, browserSources()),
        'Linux WebKit can deliver no frame for seconds: wait for state, or race the frame against a named deadline. Remove a file from the list once it stops using frames; never add one',
      ).toEqual(FRAME_WAIT_FILES);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});
