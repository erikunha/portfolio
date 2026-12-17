import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UNIT_COUNT_IDS, unitSuiteCounts } from '../gates/unit-suite-counts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const FIRE_EVENT = 'fireEvent';
const MATCH_MEDIA = 'matchMedia';
const MOCK_CALL = 'vi.mock';
const DO_MOCK_CALL = 'vi.doMock';
const STUB_GLOBAL_CALL = 'vi.stubGlobal';
const RESET_MODULES_CALL = 'vi.resetModules';
const mockOf = (specifier: string): string => `${MOCK_CALL}('${specifier}', () => ({}));`;

let root = '';

function write(file: string, body: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), body);
}

function counts(): Record<string, number> {
  execFileSync('git', ['add', '-A'], { cwd: root });
  return unitSuiteCounts(root);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'unit-counts-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('unitSuiteCounts', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('reports zero for every counter on a clean tree', () => {
    write('lib/a.test.ts', "import { it } from 'vitest';\nit('a', () => {});\n");
    const result = counts();
    expect(Object.keys(result).sort()).toEqual([...UNIT_COUNT_IDS].sort());
    expect(Object.values(result).every((value) => value === 0)).toBe(true);
  });

  it('counts owned vi.mock and vi.doMock calls but not package mocks', () => {
    write(
      'lib/a.test.ts',
      [
        mockOf('@/lib/log/log'),
        `${DO_MOCK_CALL}('./local', () => ({}));`,
        mockOf('server-only'),
      ].join('\n'),
    );
    expect(counts()['unit/owned-mocks']).toBe(2);
  });

  it('counts files that mock the whole ai module once each', () => {
    write('lib/a.test.ts', `${mockOf('ai')}\n${mockOf('ai')}\n`);
    write('lib/b.test.ts', `${mockOf('ai/test')}\n`);
    expect(counts()['unit/ai-mock-files']).toBe(1);
  });

  it('counts files with a locally defined observer, worker or matchMedia stub', () => {
    write('lib/a.test.ts', `${STUB_GLOBAL_CALL}('ResizeObserver', FakeResizeObserver);\n`);
    write('lib/b.test.tsx', `${STUB_GLOBAL_CALL}('IntersectionObserver', Local);\n`);
    write('lib/c.test.ts', `window.${MATCH_MEDIA} = () => ({});\n`);
    write('lib/d.test.ts', `${STUB_GLOBAL_CALL}('IntersectionObserver', undefined);\n`);
    write('tests/support/ok.test.ts', `${STUB_GLOBAL_CALL}('Worker', FakeWorker);\n`);
    expect(counts()['unit/local-fakes']).toBe(3);
  });

  it('counts files importing fireEvent', () => {
    write('lib/a.test.tsx', `import { ${FIRE_EVENT}, render } from '@testing-library/react';\n`);
    write('lib/b.test.tsx', "import { render } from '@testing-library/react';\n");
    expect(counts()['unit/fireevent-files']).toBe(1);
  });

  it('counts real waits only outside policy tests and end-to-end folders', () => {
    write('lib/a.test.ts', 'await new Promise((r) => setTimeout(r, 5));\n');
    write('lib/b.test.ts', "it('slow', async () => {}, 20_000);\n");
    write('lib/c.test.ts', "it('fast', async () => {}, 5_000);\n");
    write('scripts/__tests__/p.test.ts', 'await sleep(5);\n');
    write('tests/e2e/x.test.ts', 'await page.waitForTimeout(5);\n');
    expect(counts()['unit/real-wait-files']).toBe(2);
  });

  it('counts querySelector lines in UI unit files only', () => {
    write(
      'components/a.test.tsx',
      [
        "container.querySelector('.x');",
        "container.querySelectorAll('.y');",
        "screen.getByRole('button');",
      ].join('\n'),
    );
    write('scripts/__tests__/p.test.ts', "html.querySelector('a');\n");
    write('__tests__/reading-views.test.tsx', "html.querySelector('a');\n");
    expect(counts()['unit/query-lines']).toBe(2);
  });

  it('counts files calling vi.resetModules once each', () => {
    write('lib/a.test.ts', `${RESET_MODULES_CALL}();\n${RESET_MODULES_CALL}();\n`);
    expect(counts()['unit/reset-modules-files']).toBe(1);
  });
});
