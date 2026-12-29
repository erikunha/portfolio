import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  linkSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterAll, describe, expect, it } from 'vitest';
import { renderLeanBuild, writeLeanBuild } from '../codegen/next-client-router';

const ROOT = join(import.meta.dirname, '../..');
const SCRIPT = join(ROOT, 'scripts/codegen/next-client-router.ts');
const NEXT_DIR = dirname(createRequire(join(ROOT, 'package.json')).resolve('next/package.json'));
const LEAN_DIR = 'dist/client/lean';
const LEAN_FILE_COUNT = 10;
const RENDER_TREE = 'dist/client/components/render-tree.js';
const MANIFEST = 'package.json';
const COMPONENTS = 'dist/client/components';
const CACHE = `${COMPONENTS}/segment-cache/cache.js`;
const INITIAL_STATE = `${COMPONENTS}/router-reducer/create-initial-router-state.js`;
const REGENERATE =
  'run scripts/codegen/next-client-router.ts on the folder that `pnpm patch` opens';

interface Manifest {
  browser?: Record<string, string>;
}

const scratchDirs: string[] = [];

const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8');
const manifestOf = (dir: string) => JSON.parse(read(dir, MANIFEST)) as Manifest;
const installedBrowser = manifestOf(NEXT_DIR).browser ?? {};

function unpatchedCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'next-client-router-'));
  scratchDirs.push(dir);
  for (const part of ['dist/client', 'dist/shared']) {
    cpSync(join(NEXT_DIR, part), join(dir, part), { recursive: true });
  }
  rmSync(join(dir, LEAN_DIR), { recursive: true, force: true });
  const { browser: _installed, ...manifest } = manifestOf(NEXT_DIR);
  writeFileSync(join(dir, MANIFEST), JSON.stringify(manifest, null, 2));
  return dir;
}

function edit(dir: string, file: string, from: string | RegExp, to: string): void {
  const before = read(dir, file);
  const after = before.replace(from, to);
  expect(after, `the fixture edit did not apply to ${file}`).not.toBe(before);
  rmSync(join(dir, file));
  writeFileSync(join(dir, file), after);
}

function staleFiles(nextDir: string): string[] {
  return Object.entries(renderLeanBuild(nextDir).files)
    .filter(([name, content]) => {
      const installed = join(NEXT_DIR, LEAN_DIR, name);
      return !existsSync(installed) || readFileSync(installed, 'utf8') !== content;
    })
    .map(([name]) => name);
}

function stubTarget() {
  return '';
}

const stub: unknown = new Proxy(stubTarget, {
  get: (_target, key) => (key === Symbol.toPrimitive ? () => '' : stub),
  apply: () => stub,
  construct: () => stub as object,
});

function evaluate(
  source: string,
  load: (specifier: string) => unknown = () => stub,
  globals: object = {},
): object {
  const exports = {};
  runInNewContext(source, {
    ...globals,
    exports,
    module: { exports },
    require: load,
    process: { env: {} },
  });
  return exports;
}

function exportedNames(file: string): string[] {
  return Object.keys(evaluate(read(NEXT_DIR, file))).sort();
}

afterAll(() => {
  for (const dir of scratchDirs) rmSync(dir, { recursive: true, force: true });
});

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

describe('the generated replacement of the Next.js client router', () => {
  it('equals what the patch installed, for the installed Next.js sources', () => {
    const { files } = renderLeanBuild(NEXT_DIR);
    expect(Object.keys(files)).toHaveLength(LEAN_FILE_COUNT);
    expect(readdirSync(join(NEXT_DIR, LEAN_DIR)).sort()).toEqual(Object.keys(files).sort());
    expect(staleFiles(NEXT_DIR), `installed lean files are stale: ${REGENERATE}`).toEqual([]);
  });

  it('writes the installed bytes into an unpatched Next folder', () => {
    const dir = unpatchedCopy();
    writeLeanBuild(dir);
    for (const name of readdirSync(join(NEXT_DIR, LEAN_DIR))) {
      expect(read(dir, `${LEAN_DIR}/${name}`), name).toBe(read(NEXT_DIR, `${LEAN_DIR}/${name}`));
    }
    expect(read(dir, MANIFEST)).toBe(read(NEXT_DIR, MANIFEST));
  });

  it('replaces files without writing through a hard link into the package store', () => {
    const dir = unpatchedCopy();
    writeLeanBuild(dir);
    const storeCopies = [MANIFEST, `${LEAN_DIR}/links.js`].map((file, index) => {
      const storeCopy = join(dir, `store-${index}`);
      writeFileSync(join(dir, file), '{}');
      linkSync(join(dir, file), storeCopy);
      return storeCopy;
    });
    writeLeanBuild(dir);
    for (const storeCopy of storeCopies) expect(readFileSync(storeCopy, 'utf8')).toBe('{}');
  });

  it.each([
    { file: CACHE, copied: 'function getStaleTimeMs(', replacement: 'cache.js' },
    { file: RENDER_TREE, copied: 'function createDeferredRsc(', replacement: 'render-tree.js' },
  ])('reports $replacement as stale when a function it copies changes', (change) => {
    const dir = unpatchedCopy();
    const pristine = renderLeanBuild(dir).files[change.replacement];
    edit(dir, change.file, change.copied, `${change.copied}/* changed */ `);
    expect(renderLeanBuild(dir).files[change.replacement]).not.toBe(pristine);
    expect(staleFiles(dir)).toContain(change.replacement);
  });

  it.each(Object.entries(installedBrowser))('exports every name of %s', (original, lean) => {
    const names = exportedNames(original);
    expect(names.length).toBeGreaterThan(0);
    expect(exportedNames(lean)).toEqual(expect.arrayContaining(names));
  });

  it('maps only files that exist, with the map the generator writes', () => {
    expect(installedBrowser).toEqual(renderLeanBuild(NEXT_DIR).browser);
    expect(Object.keys(installedBrowser)).toHaveLength(LEAN_FILE_COUNT);
    for (const path of Object.entries(installedBrowser).flat()) {
      expect(existsSync(join(NEXT_DIR, path)), `${path} is missing`).toBe(true);
    }
  });
});

describe('the generator against a Next.js it does not understand', () => {
  it.each([
    {
      change: 'a copied function is gone',
      file: CACHE,
      from: 'function getHeadRequestKey(',
      to: 'function headKey(',
      message: /function getHeadRequestKey.*cache\.js/,
    },
    {
      change: 'a copied function calls a helper that is not copied',
      file: CACHE,
      from: 'function getStaleTimeMs(staleTimeSeconds) {',
      to: 'function getStaleTimeMs(staleTimeSeconds) {\n    createDetachedSegmentCacheEntry();',
      message: /calls createDetachedSegmentCacheEntry/,
    },
    {
      change: 'a copied function uses a binding with no require',
      file: CACHE,
      from: 'const _varypath = ',
      to: 'const _paths = ',
      message: /require of _varypath/,
    },
    {
      change: 'the location block is gone',
      file: INITIAL_STATE,
      from: 'if (location !== null) {',
      to: 'if (location) {',
      message: /location !== null.*create-initial-router-state\.js/,
    },
    {
      change: 'the optimistic routes require is gone',
      file: INITIAL_STATE,
      from: 'const _optimisticroutes = require',
      to: 'const _routes = require',
      message: /require of _optimisticroutes/,
    },
    {
      change: 'optimistic routes are used outside the removed block',
      file: INITIAL_STATE,
      from: 'if (location !== null) {',
      to: '_optimisticroutes.discoverKnownRoute();\n    if (location !== null) {',
      message: /still uses _optimisticroutes/,
    },
    {
      change: 'a replaced export is renamed',
      file: `${COMPONENTS}/app-router-state.js`,
      from: /\bnavigate: (null|function)/g,
      to: 'go: $1',
      message: /export navigate.*app-router-state\.js/,
    },
    {
      change: 'a single export module gains a name',
      file: `${COMPONENTS}/prefetch.js`,
      from: '"use strict";',
      to: '"use strict";\n0 && (module.exports = {\n    warmRoute: null\n});',
      message: /warmRoute.*prefetch\.js/,
    },
    {
      change: 'an action type the reducer handles is renamed',
      file: `${COMPONENTS}/router-reducer/router-reducer-types.js`,
      from: /ACTION_SERVER_PATCH: (null|function)/g,
      to: 'ACTION_PATCH: $1',
      message: /export ACTION_SERVER_PATCH/,
    },
    {
      change: 'the links module lists no export',
      file: `${COMPONENTS}/links.js`,
      from: /^ {4}(\w+): (null|function)/gm,
      to: '$1 = $2',
      message: /export list.*links\.js/,
    },
    {
      change: 'a render tree root function is gone',
      file: RENDER_TREE,
      from: 'function isDeferredRsc(',
      to: 'function isDeferred(',
      message: /function isDeferredRsc.*render-tree\.js/,
    },
    {
      change: 'the freshness policy is gone',
      file: RENDER_TREE,
      from: 'var FreshnessPolicy = ',
      to: 'var Freshness = ',
      message: /missing FreshnessPolicy.*render-tree\.js/,
    },
    {
      change: 'a render tree function reads a binding that is not copied',
      file: RENDER_TREE,
      from: 'const DEFERRED = Symbol();',
      to: 'const DEFERRED = Symbol.for(\n"deferred"\n);',
      message: /reads DEFERRED, not copied/,
    },
  ])('fails and writes nothing when $change', ({ file, from, to, message }) => {
    const dir = unpatchedCopy();
    edit(dir, file, from, to);
    expect(() => writeLeanBuild(dir)).toThrow(message);
    expect(existsSync(join(dir, LEAN_DIR))).toBe(false);
    expect(manifestOf(dir).browser).toBeUndefined();
  });

  it('fails when a replaced module is missing', () => {
    const dir = unpatchedCopy();
    rmSync(join(dir, `${COMPONENTS}/segment-cache/scheduler.js`));
    expect(() => writeLeanBuild(dir)).toThrow(/missing module.*scheduler\.js/);
  });

  it('fails when a module a replacement requires is missing', () => {
    const dir = unpatchedCopy();
    rmSync(join(dir, 'dist/shared/lib/app-router-types.js'));
    expect(() => writeLeanBuild(dir)).toThrow(/missing module.*app-router-types/);
  });

  it('keeps a browser map entry that Next.js ships by failing instead of replacing it', () => {
    const dir = unpatchedCopy();
    const manifest = { ...manifestOf(dir), browser: { './a.js': './b.js' } };
    writeFileSync(join(dir, MANIFEST), JSON.stringify(manifest, null, 2));
    expect(() => writeLeanBuild(dir)).toThrow(/browser.*\.\/a\.js/);
    expect(manifestOf(dir).browser).toEqual({ './a.js': './b.js' });
  });
});

describe('the next-client-router command', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', SCRIPT, ...args], {
      cwd: ROOT,
      encoding: 'utf8',
    });

  it('writes into the Next folder it is given', () => {
    const dir = unpatchedCopy();
    expect(run(dir).status).toBe(0);
    expect(readdirSync(join(dir, LEAN_DIR))).toHaveLength(LEAN_FILE_COUNT);
  });

  it('exits with the usage when no folder is given', () => {
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('usage:');
  });
});

const ORIGIN = 'https://site.test';

function fromNext(specifier: string): unknown {
  const path = relative(NEXT_DIR, resolve(NEXT_DIR, LEAN_DIR, `${specifier}.js`));
  return evaluate(read(NEXT_DIR, path));
}

function hydratedRouter() {
  const calls: string[] = [];
  const location = {
    origin: ORIGIN,
    assign: () => calls.push('assign'),
    replace: () => calls.push('replace'),
    reload: () => calls.push('reload'),
  };
  const source = renderLeanBuild(NEXT_DIR).files['router-reducer.js'] as string;
  // behavioral-test-allow: the generated reducer is evaluated and its behavior asserted
  const types = fromNext('../components/router-reducer/router-reducer-types') as Record<
    string,
    string
  >;
  const { reducer } = evaluate(source, fromNext, { location, window: { location } }) as {
    reducer: (state: object, action: object) => unknown;
  };
  return { calls, types, reducer };
}

describe('the hand written replacements', () => {
  it.each([
    { navigateType: 'push', href: `${ORIGIN}/cv?a=1#b`, canonicalUrl: '/cv?a=1#b', push: true },
    {
      navigateType: 'replace',
      href: 'https://other.test/x',
      canonicalUrl: 'https://other.test/x',
      push: false,
    },
  ])('leaves a $navigateType navigation to the app router as a page load', (row) => {
    const { calls, types, reducer } = hydratedRouter();
    const next = reducer(
      { tree: 'kept' },
      { type: types.ACTION_NAVIGATE, url: new URL(row.href), navigateType: row.navigateType },
    );
    expect(next).toEqual({
      tree: 'kept',
      canonicalUrl: row.canonicalUrl,
      pushRef: {
        pendingPush: row.push,
        mpaNavigation: true,
        preserveCustomHistoryState: false,
      },
    });
    expect(calls).toEqual([]);
  });

  it('reloads the page on a development refresh', () => {
    const { calls, types, reducer } = hydratedRouter();
    const state = { tree: 'kept' };
    expect(reducer(state, { type: types.ACTION_HMR_REFRESH })).toBe(state);
    expect(calls).toEqual(['reload']);
  });

  it('lets the development refresh reset the known routes', () => {
    const source = renderLeanBuild(NEXT_DIR).files['optimistic-routes.js'] as string;
    const routes = evaluate(source) as { resetKnownRoutes: () => void };
    expect(() => routes.resetKnownRoutes()).not.toThrow();
  });
});

const ONLY_THE_REPLACED_REDUCER =
  'the action reducer runs only from router-reducer.js, which is replaced';

const CALLERS_THAT_NEVER_RUN: Record<string, { calls: string[]; reason: string }> = {
  'router-reducer/reducers/navigate-reducer.js': {
    calls: ['app-router-state.completeHardNavigation'],
    reason: `bfcache.js reads only a constant from it, and ${ONLY_THE_REPLACED_REDUCER}`,
  },
  'router-reducer/reducers/refresh-reducer.js': {
    calls: [
      'app-router-state.navigateToKnownRoute',
      'render-tree.getCurrentNavigationLock',
      'segment-cache/cache.invalidateSegmentCacheEntries',
    ],
    reason: ONLY_THE_REPLACED_REDUCER,
  },
  'router-reducer/reducers/restore-reducer.js': {
    calls: [
      'app-router-state.completeHardNavigation',
      'app-router-state.completeTraverseNavigation',
      'render-tree.resetNavigationLockToPending',
      'render-tree.spawnDynamicRequests',
      'render-tree.startPPRNavigation',
    ],
    reason: ONLY_THE_REPLACED_REDUCER,
  },
  'router-reducer/reducers/server-action-reducer.js': {
    calls: [
      'app-router-state.completeHardNavigation',
      'app-router-state.navigateToKnownRoute',
      'render-tree.getCurrentNavigationLock',
      'router-reducer/fetch-server-response.stripIsPartialByte',
      'segment-cache/cache.invalidateEntirePrefetchCache',
      'segment-cache/scheduler.startRevalidationCooldown',
    ],
    reason: `${ONLY_THE_REPLACED_REDUCER}; this site has no Server Action`,
  },
  'router-reducer/reducers/server-patch-reducer.js': {
    calls: [
      'app-router-state.completeHardNavigation',
      'app-router-state.navigateToKnownRoute',
      'render-tree.getCurrentNavigationLock',
    ],
    reason: ONLY_THE_REPLACED_REDUCER,
  },
};

const BOUND_REQUIRE = /(?:(\w+)|\{([^}]*)\}) = (?:\w+\._\()?require\("(\.[^"]+)"\)/g;
const INLINE_REQUIRE = /require\("(\.[^"]+)"\)\.(\w+)/g;
const THROWING_EXPORT = /^exports\.(\w+) = unused;/gm;

function throwingExports(nextDir: string): Map<string, string[]> {
  const { files, browser } = renderLeanBuild(nextDir);
  return new Map(
    Object.entries(browser).map(([original, lean]) => {
      const content = files[lean.slice(lean.lastIndexOf('/') + 1)] as string;
      const names = Array.from(content.matchAll(THROWING_EXPORT), (match) => match[1] as string);
      return [join(original), names];
    }),
  );
}

function usedNames(source: string, file: string, throwing: Map<string, string[]>): string[] {
  const target = (specifier: string) => join(dirname(file), specifier).replace(/(\.js)?$/, '.js');
  const label = (path: string, name: string) =>
    `${relative(COMPONENTS, path).replace(/\.js$/, '')}.${name}`;
  const bound = Array.from(source.matchAll(BOUND_REQUIRE)).flatMap(
    ([, binding, destructured, specifier = '']) =>
      (throwing.get(target(specifier)) ?? [])
        .filter((name) =>
          binding
            ? new RegExp(`\\b${binding}\\.${name}\\b`).test(source)
            : new RegExp(`\\b${name}\\b`).test(destructured ?? ''),
        )
        .map((name) => label(target(specifier), name)),
  );
  const inline = Array.from(source.matchAll(INLINE_REQUIRE))
    .filter(([, specifier = '', name = '']) => throwing.get(target(specifier))?.includes(name))
    .map(([, specifier = '', name = '']) => label(target(specifier), name));
  return [...new Set([...bound, ...inline])].sort();
}

function callersOfThrowingExports(nextDir: string): Record<string, string[]> {
  const throwing = throwingExports(nextDir);
  const files = readdirSync(join(nextDir, 'dist/client'), { recursive: true, encoding: 'utf8' });
  const callers: Record<string, string[]> = {};
  for (const name of files) {
    const file = join('dist/client', name);
    if (!file.endsWith('.js') || file.startsWith(LEAN_DIR) || throwing.has(file)) continue;
    const used = usedNames(read(nextDir, file), file, throwing);
    if (used.length > 0) callers[relative(COMPONENTS, file)] = used;
  }
  return callers;
}

describe('the exports that throw', () => {
  it('are called only by modules that never run', () => {
    const expected = Object.entries(CALLERS_THAT_NEVER_RUN).map(([file, { calls }]) => [
      file,
      calls,
    ]);
    expect(callersOfThrowingExports(NEXT_DIR)).toEqual(Object.fromEntries(expected));
  });

  it.each([
    'const _s = require("./segment-cache/scheduler");\n(0, _s.startRevalidationCooldown)();',
    'const { startRevalidationCooldown } = require("./segment-cache/scheduler");',
    'require("./segment-cache/scheduler").startRevalidationCooldown();',
  ])('are reported when a new module calls one: %s', (source) => {
    const dir = unpatchedCopy();
    writeFileSync(join(dir, COMPONENTS, 'new-caller.js'), source);
    expect(callersOfThrowingExports(dir)['new-caller.js']).toEqual([
      'segment-cache/scheduler.startRevalidationCooldown',
    ]);
  });
});
