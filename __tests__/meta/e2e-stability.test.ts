import { readFileSync } from 'node:fs';
import ts from '@typescript/typescript6';
import { describe, expect, it } from 'vitest';
import { trackedFiles } from '@/scripts/lib/git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const BROWSER_TEST_FILE = /^(?:tests\/.*\.ts|.*\.e2e\.ts)$/;
const RETRY_BLOCK = /\.toPass\b/;
const RETRY_OVERRIDE = /\bretries\s*:/;
const FRAME_REQUEST = 'requestAnimationFrame';
const DEADLINE_TIMER = 'setTimeout';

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

function namedFunctions(root: ts.Node): Map<string, ts.FunctionLikeDeclaration> {
  const named = new Map<string, ts.FunctionLikeDeclaration>();
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name) named.set(node.name.text, node);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const value = node.initializer;
      if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) {
        named.set(node.name.text, value);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return named;
}

function armsDeadline(promise: ts.NewExpression): boolean {
  const [executor] = promise.arguments ?? [];
  if (!executor || !(ts.isArrowFunction(executor) || ts.isFunctionExpression(executor))) {
    return false;
  }
  const helpers = namedFunctions(executor);
  const entered = new Set<ts.FunctionLikeDeclaration>();
  const enter = (run: ts.FunctionLikeDeclaration): boolean => {
    if (entered.has(run) || !run.body) return false;
    entered.add(run);
    return arms(run.body);
  };
  const arms = (node: ts.Node): boolean => {
    if (ts.isFunctionLike(node)) return false;
    if (isCallTo(node, DEADLINE_TIMER)) return true;
    if (isCallTo(node, FRAME_REQUEST)) return false;
    if (ts.isCallExpression(node)) {
      let callee: ts.Expression = node.expression;
      while (ts.isParenthesizedExpression(callee)) callee = callee.expression;
      if (ts.isArrowFunction(callee) || ts.isFunctionExpression(callee)) {
        if (enter(callee)) return true;
      }
      const helper = ts.isIdentifier(callee) ? helpers.get(callee.text) : undefined;
      if (helper && enter(helper)) return true;
    }
    return ts.forEachChild(node, (child) => arms(child) || undefined) ?? false;
  };
  return enter(executor);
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

  it('does not count a timer that only the frame callback can reach', () => {
    expect(
      waits(
        'new Promise((done) => { const late = () => setTimeout(done, 9); requestAnimationFrame(late); });',
      ),
    ).toEqual(['x.ts:1']);
    expect(
      waits(
        'new Promise((done) => { function late() { setTimeout(done, 9); } requestAnimationFrame(late); });',
      ),
    ).toEqual(['x.ts:1']);
  });

  it('accepts a deadline armed by a helper the executor calls', () => {
    expect(
      waits(
        'new Promise((done) => { const arm = () => setTimeout(done, 9); arm(); requestAnimationFrame(done); });',
      ),
    ).toEqual([]);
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
    'never use a retry block',
    () => {
      const sources = browserSources();
      expect(sources.size).toBeGreaterThan(0);
      expect(
        filesMatching(RETRY_BLOCK, sources),
        'wait for the state the spec needs; a block repeated until it passes hides the first failure',
      ).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'never raise the retry count of a file or a group',
    () => {
      const sources = browserSources();
      expect(sources.size).toBeGreaterThan(0);
      expect(
        filesMatching(RETRY_OVERRIDE, sources),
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
      const sources = browserSources();
      expect(sources.size).toBeGreaterThan(0);
      expect(
        [...sources].flatMap(([file, text]) => unboundedFrameWaits(file, text)),
        'Linux WebKit can deliver no frame for seconds: race the frame against a named deadline',
      ).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});
