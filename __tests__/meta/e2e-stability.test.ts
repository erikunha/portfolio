import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { trackedFiles } from '@/scripts/lib/git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const BROWSER_TEST_FILE = /^(?:tests\/.*\.ts|.*\.e2e\.ts)$/;
const RETRY_BLOCK = /\.toPass\b/;
const RETRY_OVERRIDE = /\bretries\s*:/;
const FRAME_REQUEST = 'requestAnimationFrame';
const DEADLINE_TIMER = 'setTimeout';
const RETRY_BLOCK_FILES = [
  'tests/e2e/contracts/glyph-coverage.spec.ts',
  'tests/e2e/journeys/section-navigation.spec.ts',
];

function browserSources(): Map<string, string> {
  return new Map(
    trackedFiles()
      .filter((file) => BROWSER_TEST_FILE.test(file))
      .map((file) => [file, readFileSync(file, 'utf8')]),
  );
}

function filesMatching(pattern: RegExp, sources: ReadonlyMap<string, string>): string[] {
  return [...sources]
    .filter(([, source]) => pattern.test(source))
    .map(([file]) => file)
    .sort();
}

function isCallTo(node: ts.Node, name: string): boolean {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text === name;
  return ts.isIdentifier(callee) && callee.text === name;
}

function mentions(node: ts.Node, name: string): boolean {
  if (ts.isIdentifier(node) && node.text === name) return true;
  return ts.forEachChild(node, (child) => mentions(child, name) || undefined) ?? false;
}

function armsDeadline(node: ts.Node): boolean {
  if (isCallTo(node, DEADLINE_TIMER)) return true;
  if (isCallTo(node, FRAME_REQUEST)) return false;
  return ts.forEachChild(node, (child) => armsDeadline(child) || undefined) ?? false;
}

function unboundedFrameWaits(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const isPromise = ts.isNewExpression(node) && node.expression.getText(source) === 'Promise';
    if (isPromise && mentions(node, FRAME_REQUEST) && !armsDeadline(node)) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      found.push(`${file}:${line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('unboundedFrameWaits', () => {
  const waits = (text: string) => unboundedFrameWaits('x.ts', text);

  it('reports a frame wait that nothing else can settle', () => {
    expect(waits('new Promise((done) => requestAnimationFrame(() => done()));')).toEqual([
      'x.ts:1',
    ]);
    expect(waits('await new Promise(requestAnimationFrame);')).toEqual(['x.ts:1']);
    expect(waits('new Promise((done) => window.requestAnimationFrame(done));')).toEqual(['x.ts:1']);
  });

  it('does not count a timer that only starts once the frame has arrived', () => {
    expect(
      waits('new Promise((done) => requestAnimationFrame(() => setTimeout(done, 9)));'),
    ).toEqual(['x.ts:1']);
  });

  it('accepts a wait with its own deadline or a timer racing the frame', () => {
    expect(
      waits('new Promise((done, fail) => { setTimeout(fail, 9); requestAnimationFrame(done); });'),
    ).toEqual([]);
    expect(
      waits('new Promise((done) => { requestAnimationFrame(done); setTimeout(done, 9); });'),
    ).toEqual([]);
  });

  it('leaves a frame loop that nobody awaits', () => {
    expect(waits('const loop = () => requestAnimationFrame(loop);')).toEqual([]);
  });
});

describe('browser tests never repeat until they pass', () => {
  it('sees a retry block and a retry override', () => {
    const sources = new Map([
      ['tests/e2e/block.spec.ts', 'await expect(async () => {}).toPass();'],
      ['tests/e2e/override.spec.ts', 'test.describe.configure({ retries: 3 });'],
      ['tests/e2e/poll.spec.ts', 'await expect.poll(read).toBe(1);'],
    ]);
    expect(filesMatching(RETRY_BLOCK, sources)).toEqual(['tests/e2e/block.spec.ts']);
    expect(filesMatching(RETRY_OVERRIDE, sources)).toEqual(['tests/e2e/override.spec.ts']);
  });

  it(
    'use a retry block only in the listed files, a list that only shrinks',
    () => {
      expect(
        filesMatching(RETRY_BLOCK, browserSources()),
        'wait for the state the spec needs; a block repeated until it passes hides the first failure',
      ).toEqual(RETRY_BLOCK_FILES);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'never raise the retry count of a file or a group',
    () => {
      expect(
        filesMatching(RETRY_OVERRIDE, browserSources()),
        'retries belong to playwright.config.ts, where CI fails a test that passed only on retry',
      ).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});

describe('browser test frame waits', () => {
  it(
    'each carry their own deadline',
    () => {
      expect(
        [...browserSources()].flatMap(([file, text]) => unboundedFrameWaits(file, text)),
        'Linux WebKit can deliver no frame for seconds: race the frame against a named deadline',
      ).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});
