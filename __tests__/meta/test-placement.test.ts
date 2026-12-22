import { describe, expect, it } from 'vitest';
import { trackedFiles } from '@/scripts/lib/git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const LIB_TESTS_FOLDER = /^lib\/(?:.*\/)?__tests__\//;
const NO_TESTS_FOLDER_ROOTS =
  /^(?:components|content|evals|design-system|features|app)\/(?:.*\/)?__tests__\//;
const ROOT_FILE = /^__tests__\/[^/]+$/;
const TESTS_SUBFOLDER_TEST = /^__tests__\/([^/]+)\/.*\.test\.[a-z]+$/;

const POLICY_FOLDERS: ReadonlySet<string> = new Set([
  'agent',
  'api',
  'ci',
  'css',
  'e2e-helpers',
  'helpers',
  'meta',
  'scripts',
  'support',
]);

const CROSS_FEATURE_ROOT_TESTS: readonly string[] = [
  '__tests__/branch-coverage-gaps.test.tsx',
  '__tests__/brand-assets.test.ts',
  '__tests__/company-links.test.ts',
  '__tests__/content-single-source.test.ts',
  '__tests__/cv-summary-eval-counts.test.ts',
  '__tests__/hire-action-labels.test.tsx',
  '__tests__/identity-consistency.test.ts',
  '__tests__/identity-keep-tail.test.tsx',
  '__tests__/island-fallback-box.test.tsx',
  '__tests__/lazy-barrels.test.ts',
  '__tests__/metric-consistency.test.ts',
  '__tests__/next-config-flags.test.ts',
  '__tests__/next-config-prefetch.test.ts',
  '__tests__/removed-claims.test.ts',
  '__tests__/retired-claims.test.ts',
  '__tests__/seo-jsonld.test.ts',
];

function misplacedTests(files: readonly string[]): string[] {
  return files.filter((file) => {
    const folder = TESTS_SUBFOLDER_TEST.exec(file)?.[1];
    return (
      LIB_TESTS_FOLDER.test(file) ||
      NO_TESTS_FOLDER_ROOTS.test(file) ||
      (ROOT_FILE.test(file) && !CROSS_FEATURE_ROOT_TESTS.includes(file)) ||
      (folder !== undefined && !POLICY_FOLDERS.has(folder))
    );
  });
}

describe('misplacedTests', () => {
  it('reports each rule violation and no clean path', () => {
    const violations = [
      'lib/ask/__tests__/x.test.ts',
      '__tests__/ask-x.test.ts',
      'components/Foo/__tests__/x.test.tsx',
      '__tests__/contact-y.test.ts',
      '__tests__/agent-z.test.ts',
      'app/api/ask/__tests__/r.test.ts',
      'lib/__tests__/env.test.ts',
      '__tests__/contact/x.test.ts',
      '__tests__/ask/x.test.ts',
      '__tests__/asking.test.ts',
    ];
    const clean = [
      'lib/env.test.ts',
      'lib/ask/x.test.ts',
      '__tests__/api/x.test.ts',
      '__tests__/meta/x.test.ts',
      '__tests__/seo-jsonld.test.ts',
      'scripts/__tests__/x.test.ts',
    ];
    expect(misplacedTests([...violations, ...clean])).toEqual(violations);
  });
});

describe('test placement', () => {
  it(
    'keeps every tracked test where the placement rule puts it',
    () => {
      expect(
        misplacedTests(trackedFiles()),
        'move the test beside its module, or into a policy folder of __tests__/ (see STANDARDS.md chapter 4)',
      ).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'drops a root test from the list once the file has left the root',
    () => {
      const tracked = new Set(trackedFiles());
      expect(CROSS_FEATURE_ROOT_TESTS.filter((file) => !tracked.has(file))).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});
