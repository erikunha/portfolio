import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findViolations, scanRoot } from '../gates/check-test-integrity';

function kinds(source: string, file = 'sample.test.ts') {
  return findViolations(source, file).map((v) => `${v.kind}@${v.line}`);
}

describe('an expectation without a matcher is not an assertion', () => {
  it.each([
    ['expect(value) alone', 'expect(1);'],
    ['expect(value).not alone', 'expect(1).not;'],
    ['expect(value).resolves alone', 'expect(Promise.resolve(1)).resolves;'],
    ['an awaited expect(value) alone', 'await expect(page);'],
    ['expect.poll(fn) alone', 'await expect.poll(() => 1);'],
    ['expect.soft(value) alone', 'expect.soft(1);'],
    ['expectTypeOf(value) alone', 'expectTypeOf(1);'],
    ['an asymmetric matcher alone', 'expect.objectContaining({ a: 1 });'],
    ['expect.any alone', 'expect.any(String);'],
    ['expect.extend alone', 'expect.extend({});'],
  ])('flags a test whose only assertion is %s', (_name, statement) => {
    expect(kinds(`it('a', async () => { ${statement} });`)).toEqual(['no-assertion@1']);
  });

  it('flags a local helper that holds only an expectation without a matcher', () => {
    const source = [
      'function check(value) { expect(value); }',
      "it('a', () => { check(1); });",
    ].join('\n');
    expect(kinds(source)).toEqual(['no-assertion@2']);
  });

  it.each([
    ['a matcher', 'expect(1).toBe(1);'],
    ['a negated matcher', 'expect(1).not.toBe(2);'],
    ['a promise matcher', 'await expect(Promise.resolve(1)).resolves.toBe(1);'],
    ['a rejection matcher', 'await expect(Promise.reject(new Error())).rejects.toThrow();'],
    ['a polled matcher', 'await expect.poll(() => 1).toBe(1);'],
    ['a soft matcher', 'expect.soft(1).toBe(1);'],
    ['a type matcher', 'expectTypeOf(1).toEqualTypeOf<number>();'],
    ['a type assertion', 'assertType<number>(1);'],
    ['a Node assert call', 'assert(true);'],
    ['a Node assert member', 'assert.strictEqual(1, 1);'],
    ['a required assertion count', 'expect.assertions(1);'],
    ['a required assertion', 'expect.hasAssertions();'],
    ['a snapshot', 'expect(1).toMatchSnapshot();'],
    ['an inline snapshot', 'expect(1).toMatchInlineSnapshot();'],
    ['a screenshot', 'await expect(page).toHaveScreenshot();'],
    ['a Playwright matcher', 'await expect(page).toHaveURL("/");'],
    [
      'an asymmetric matcher inside a matcher',
      'expect({ a: 1 }).toEqual(expect.objectContaining({ a: 1 }));',
    ],
  ])('accepts %s', (_name, statement) => {
    expect(kinds(`it('a', async () => { ${statement} });`)).toEqual([]);
  });
});

describe('a declaration that is never used is not an assertion', () => {
  it('flags an assertion inside a function declared in the test and never called', () => {
    const source = ["it('a', () => {", '  function check() { expect(1).toBe(1); }', '});'].join(
      '\n',
    );
    expect(kinds(source)).toEqual(['no-assertion@1']);
  });

  it('flags an assertion inside an arrow bound in the test and never called', () => {
    const source = [
      "it('a', () => {",
      '  const check = () => expect(1).toBe(1);',
      '  void 1;',
      '});',
    ].join('\n');
    expect(kinds(source)).toEqual(['no-assertion@1']);
  });

  it('flags a helper whose own assertion sits in a function it never calls', () => {
    const source = [
      'function verify() {',
      '  const unused = () => expect(1).toBe(1);',
      '}',
      "it('a', () => { verify(); });",
    ].join('\n');
    expect(kinds(source)).toEqual(['no-assertion@4']);
  });

  it.each([
    ['a function the test calls', 'function check() { expect(1).toBe(1); }\n  check();'],
    ['an arrow the test calls', 'const check = () => expect(1).toBe(1);\n  check();'],
    [
      'a function handed to another call by name',
      'const check = (n: number) => expect(n).toBe(1);\n  [1].forEach(check);',
    ],
    [
      'a function expression bound and awaited',
      'const check = async function () { expect(1).toBe(1); };\n  await check();',
    ],
  ])('accepts %s', (_name, body) => {
    expect(kinds(`it('a', async () => {\n  ${body}\n});`)).toEqual([]);
  });

  it.each([
    ['a waitFor callback', 'await vi.waitFor(() => { expect(1).toBe(1); });'],
    ['a poll callback', 'await expect.poll(async () => 1).toBe(1);'],
    ['an inline callback', '[1].forEach((n) => expect(n).toBe(1));'],
    ['a promise callback', 'await Promise.resolve(1).then((n) => { expect(n).toBe(1); });'],
    ['an act callback', 'await act(async () => { expect(1).toBe(1); });'],
    ['an immediately invoked function', '(() => { expect(1).toBe(1); })();'],
    ['a test step', "await test.step('s', async () => { expect(1).toBe(1); });"],
  ])('accepts an assertion inside %s', (_name, statement) => {
    expect(kinds(`it('a', async () => { ${statement} });`)).toEqual([]);
  });
});

describe('what the scanner does not decide', () => {
  it('accepts an assertion in a branch no input reaches, which only a run can tell', () => {
    const source = ["it('a', () => {", '  if (false) { expect(1).toBe(1); }', '});'].join('\n');
    expect(kinds(source)).toEqual([]);
  });

  it('accepts an assertion after an early return, which only a run can tell', () => {
    const source = ["it('a', () => {", '  return;', '  expect(1).toBe(1);', '});'].join('\n');
    expect(kinds(source)).toEqual([]);
  });
});

describe('helpers that live in another module', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function tree(files: Record<string, string>): string {
    const root = mkdtempSync(join(tmpdir(), 'integrity-assertions-'));
    roots.push(root);
    for (const [name, body] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), body);
    }
    return root;
  }

  const verdicts = (root: string) => scanRoot(root).violations.map((v) => `${v.file}:${v.kind}`);

  it('counts an imported helper that asserts with a matcher', () => {
    const root = tree({
      'helper.ts': 'export function verify(value) { expect(value).toBe(1); }',
      'a.test.ts': "import { verify } from './helper';\nit('a', () => { verify(1); });",
    });
    expect(verdicts(root)).toEqual([]);
  });

  it('flags an imported helper that holds only an expectation without a matcher', () => {
    const root = tree({
      'helper.ts': 'export function verify(value) { expect(value); }',
      'a.test.ts': "import { verify } from './helper';\nit('a', () => { verify(1); });",
    });
    expect(verdicts(root)).toEqual(['a.test.ts:no-assertion']);
  });

  it('follows aliases, default and star re-exports and a cycle to the assertion', () => {
    const root = tree({
      'lib/direct.ts': 'export default function check() { expect(1).toBe(1); }',
      'lib/chain.ts': [
        "import check from '@/lib/direct';",
        'export function a(): void { b(); }',
        'export function b(): void { a(); check(); }',
        'function hidden() { a(); }',
        'export { hidden as renamed };',
        'export function idle(): void { idle(); }',
      ].join('\n'),
      'lib/index.ts': "export * from './chain';\nexport * from './index';",
      'a.test.ts': [
        "import { renamed, idle } from './lib';",
        "import check from './lib/direct.ts';",
        "it('a', () => { renamed(); });",
        "it('b', () => { check(); });",
        "it('c', () => { idle(); });",
      ].join('\n'),
    });
    expect(verdicts(root)).toEqual(['a.test.ts:no-assertion']);
  });

  it('reads past an import path that goes through a file', () => {
    const root = tree({
      'helper.ts': 'export function verify() { expect(1).toBe(1); }',
      'a.test.ts': "import { gone } from './helper.ts/inner';\nit('a', () => { gone(); });",
    });
    expect(verdicts(root)).toEqual(['a.test.ts:no-assertion']);
  });

  it('flags an imported helper whose assertion sits in a function it never calls', () => {
    const root = tree({
      'helper.ts': 'export function verify() { const unused = () => expect(1).toBe(1); }',
      'a.test.ts': "import { verify } from './helper';\nit('a', () => { verify(); });",
    });
    expect(verdicts(root)).toEqual(['a.test.ts:no-assertion']);
  });
});
