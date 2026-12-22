import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');

const LISTER_IMPORT = /from '(?:@\/scripts\/lib\/css-files|\.\.\/lib\/css-files(?:\.ts)?)'/;
const HELPER_IMPORT = /from '[^']*\/stylesheets'/;
const SPEC_HELPER_IMPORT = /from '[^']*\/e2e-spec-sources'/;
const FLAT_SPEC_READ = /readdirSync\((?:E2E_DIRECTORY|E2E_DIR)\b/;
const FLAT_CSS_READ = /readdirSync\([^)]*(?:CSS_DIR|PARTIAL_DIR|cssDir|'app\/css')/;

const SCRIPT_READERS = [
  'scripts/gates/check-css-ownership.ts',
  'scripts/gates/check-section-order.ts',
];

const SCAN_PLUS_GRAPH_READERS = ['scripts/gates/lint-css-tokens.ts'];

const TEST_READERS = [
  '__tests__/css/css-compositor-animations.test.ts',
  '__tests__/css/css-referenced-classes.test.ts',
  '__tests__/meta/css-tokens.test.ts',
  '__tests__/meta/glyph-coverage.test.ts',
  '__tests__/meta/leading-integrity.test.ts',
  'scripts/__tests__/primitive-css-colocation.test.ts',
];

const SPEC_READERS = [
  '__tests__/ci/e2e-matrix-coverage.test.ts',
  '__tests__/meta/e2e-route-fetch-teardown.test.ts',
];

const HELPER_READERS = ['__tests__/helpers/components-css.ts', '__tests__/helpers/stylesheets.ts'];

// behavioral-test-allow: the rule is a source-level property (no flat css directory read); no runtime behavior can show that a reader would miss a sheet that does not exist yet
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

describe('stylesheet and spec readers list through the import graph and recursion', () => {
  it.each(SCRIPT_READERS)('%s asks the shared lister', (file) => {
    const source = read(file);
    expect(source).toMatch(LISTER_IMPORT);
    expect(source).not.toMatch(FLAT_CSS_READ);
  });

  it.each(SCAN_PLUS_GRAPH_READERS)('%s adds the sheets the shared lister reaches', (file) => {
    expect(read(file)).toMatch(LISTER_IMPORT);
  });

  it.each(TEST_READERS)('%s asks the shared stylesheet helper', (file) => {
    const source = read(file);
    expect(source).toMatch(HELPER_IMPORT);
    expect(source).not.toMatch(FLAT_CSS_READ);
  });

  it.each(SPEC_READERS)('%s asks the shared e2e spec helper', (file) => {
    const source = read(file);
    expect(source).toMatch(SPEC_HELPER_IMPORT);
    expect(source).not.toMatch(FLAT_SPEC_READ);
  });

  it.each(HELPER_READERS)('%s asks the shared lister', (file) => {
    const source = read(file);
    expect(source).toMatch(LISTER_IMPORT);
    expect(source).not.toMatch(FLAT_CSS_READ);
  });
});
