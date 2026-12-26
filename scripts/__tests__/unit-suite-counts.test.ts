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

  it('treats Redis as an edge when the mock factory builds the shared fake', () => {
    write(
      'lib/a.test.ts',
      [
        `${MOCK_CALL}('@/lib/redis/redis', () => fakeRedisModule());`,
        `${DO_MOCK_CALL}(import('@/lib/redis/redis'), async () => (await import('@/tests/support/fake-redis')).fakeRedisModule());`,
      ].join('\n'),
    );
    expect(counts()).toMatchObject({
      'unit/owned-mocks': 0,
      'unit/redis-mocks-without-fake': 0,
    });
  });

  it('counts a Redis mock whose factory does not build the shared fake', () => {
    write('lib/a.test.ts', `${MOCK_CALL}('@/lib/redis/redis', () => other);`);
    write('lib/b.test.ts', `${MOCK_CALL}('@/lib/redis/redis');`);
    write('lib/c.test.ts', `${MOCK_CALL}('@/lib/redis/redis', () => ({ fakeRedisModule }));`);
    expect(counts()).toMatchObject({
      'unit/owned-mocks': 0,
      'unit/redis-mocks-without-fake': 3,
    });
  });

  it('keeps counting other owned mocks beside a Redis mock', () => {
    write(
      'lib/a.test.ts',
      [
        `${MOCK_CALL}('@/lib/redis/redis', () => fakeRedisModule());`,
        `${MOCK_CALL}('@/lib/redis/keys', () => fakeRedisModule());`,
      ].join('\n'),
    );
    expect(counts()).toMatchObject({
      'unit/owned-mocks': 1,
      'unit/redis-mocks-without-fake': 0,
    });
  });

  it('counts dynamic import mocks by module and by file', () => {
    write('lib/a.test.ts', `${MOCK_CALL}(import('./local')); ${DO_MOCK_CALL}(import('ai'));`);
    write(
      'lib/b.test.ts',
      `${DO_MOCK_CALL}(import('@/lib/log')); ${MOCK_CALL}(import('ai/test'));`,
    );
    expect(counts()).toMatchObject({ 'unit/owned-mocks': 2, 'unit/ai-mock-files': 1 });
  });

  it('ignores mock examples inside fixture strings and comments', () => {
    write(
      'lib/a.test.ts',
      `const sample = "${DO_MOCK_CALL}(import('./local'))"; // ${MOCK_CALL}('ai')`,
    );
    expect(counts()).toMatchObject({ 'unit/owned-mocks': 0, 'unit/ai-mock-files': 0 });
  });

  it('counts promises timers under their imported names only when called', () => {
    write(
      'lib/a.test.ts',
      "import { setTimeout as pause } from 'node:timers/promises'; await pause(1);",
    );
    write('lib/b.test.ts', "import { setTimeout } from 'timers/promises'; await setTimeout(1);");
    write('lib/c.test.ts', "import { setTimeout as pause } from 'node:timers/promises';");
    expect(counts()['unit/real-wait-files']).toBe(2);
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

  it('allows large arguments unrelated to test timeouts', () => {
    write('lib/clock.test.ts', 'advance(clock, 20_000);');
    expect(counts()['unit/real-wait-files']).toBe(0);
  });

  it.each([
    'await new Promise<void>((resolve) => { setTimeout(resolve, 5); });',
    'await new Promise(function (resolve) { setTimeout(resolve, 5); });',
    'await new Promise(resolve => setTimeout(resolve, 5));',
    'await page.waitForTimeout(1);',
    'await sleep(1);',
    'await new Promise(resolve => { const delay = 1; setTimeout(resolve, delay); });',
    "it('slow', async () => {}, 10_000, );",
    "it('slow', { timeout: 10_000 }, () => {});",
    "it('slow', () => {}, 10000);",
  ])('detects a unit wait in %s', (body) => {
    write('lib/wait.test.ts', body);
    expect(counts()['unit/real-wait-files']).toBe(1);
  });

  it('counts explicit jsdom suites and structural assertions in HTML fixtures', () => {
    write('lib/render.test.ts', "// @vitest-environment jsdom\nview.queryByTestId('ready');\n");
    write('features/reading/reading-views.test.tsx', "expect(item).toHaveClass('print');\n");
    const result = counts();
    expect(result['unit/test-id-lines']).toBe(1);
    expect(result['unit/class-assertion-lines']).toBe(1);
  });

  it('counts test ids and class assertions independently of selectors', () => {
    write(
      'components/a.test.tsx',
      [
        "screen.getByTestId('item');",
        'const item = <span data-testid="item" />;',
        "expect(item).toHaveClass('selected');",
      ].join('\n'),
    );
    expect(counts()['unit/test-id-lines']).toBe(2);
    expect(counts()['unit/class-assertion-lines']).toBe(1);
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
    write('features/reading/reading-views.test.tsx', "html.querySelector('a');\n");
    expect(counts()['unit/query-lines']).toBe(2);
  });

  it('counts files calling vi.resetModules once each', () => {
    write('lib/a.test.ts', `${RESET_MODULES_CALL}();\n${RESET_MODULES_CALL}();\n`);
    expect(counts()['unit/reset-modules-files']).toBe(1);
  });
});
