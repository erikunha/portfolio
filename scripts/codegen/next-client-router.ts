import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { isMain } from '../lib/is-main';

const USAGE = 'usage: pnpm next:client-router <next folder>';
const FAILURE_EXIT_CODE = 1;
const MANIFEST = 'package.json';
const COMPONENTS = 'dist/client/components';
const LEAN_DIR = 'dist/client/lean';
const PACKAGE_PREFIX = './';
const HEADER = '"use strict";\nObject.defineProperty(exports, "__esModule", { value: true });\n';
const MODULE_MARKER = '__esModule';
const LISTED_EXPORT = /^ {4}(\w+): (?:null|function)/gm;
const DEFINED_EXPORT = /Object\.defineProperty\(exports, "(\w+)"/g;
const RELATIVE_REQUIRE = /require\("(\.[^"]+)"\)/g;
const ANY_REQUIRE = /require\("([^"]+)"\)/g;
const LINK_STATUS: Record<string, string> = {
  IDLE_LINK_STATUS: '{ pending: false }',
  PENDING_LINK_STATUS: '{ pending: true }',
};
const DEFAULT_EXPORT = 'default';
const LOCATION_BLOCK = '    if (location !== null) {';
const OPTIMISTIC_BINDING = '_optimisticroutes';
const OPTIMISTIC_REQUIRE = /const _optimisticroutes = require\([^\n]+\n/;
const SOURCE_MAP_COMMENT = /\/\/# sourceMappingURL[^\n]*/g;
const INITIAL_STATE = 'router-reducer/create-initial-router-state';
const CACHE = 'segment-cache/cache';
const COPIED_FUNCTIONS = [
  'convertFlightRouterStateToRouteTree',
  'convertRootFlightRouterStateToRouteTree',
  'createMetadataRouteTree',
  'createRootRouteTree',
  'getHeadRequestKey',
  'getStaleTimeMs',
];
const CACHE_STUBBED = ['EntryStatus', 'segmentCacheMap', ...COPIED_FUNCTIONS];
const RENDER_TREE = 'render-tree';
const RENDER_TREE_ROOTS = ['createInitialRenderTreeForHydration', 'isDeferredRsc'];
const RENDER_TREE_KEPT = ['FreshnessPolicy', ...RENDER_TREE_ROOTS];
const COMMENT_END_BEFORE_DECLARATION = /\n ?\*\/ ?(?=(?:async )?function |var |let |const )/g;
const TOP_LEVEL_FUNCTION = /^(?:async )?function (\w+)\(/gm;
const TOP_LEVEL_BINDING = /^(?:var|let|const|class) (\w+)/gm;
const SINGLE_LINE_BINDING = /\n((?:let|const) \w+ = (?!\/\*|_|require)[^\n]*;)/g;
const FRESHNESS_POLICY = /\n(?:var|const|let) FreshnessPolicy[\s\S]*?\n\}[^\n]*\n/;
const LINE_COMMENT = /(?<![:"'`])\/\/[^\n]*/g;
const LONG_DASH = / ?[\u2013\u2014]/g;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const ROUTER_REDUCER = `const types = require("../components/router-reducer/router-reducer-types");
const { createHrefFromUrl } = require("../components/router-reducer/create-href-from-url");
exports.reducer = (state, action) => {
  switch (action.type) {
    case types.ACTION_NAVIGATE:
      return {
        ...state,
        canonicalUrl: action.url.origin === location.origin ? createHrefFromUrl(action.url) : action.url.href,
        pushRef: { pendingPush: action.navigateType === "push", mpaNavigation: true, preserveCustomHistoryState: false },
      };
    case types.ACTION_HMR_REFRESH:
      window.location.reload();
      return state;
    case types.ACTION_RESTORE:
      return {
        ...state,
        canonicalUrl: createHrefFromUrl(action.url),
        renderedSearch: action.historyState ? action.historyState.renderedSearch : state.renderedSearch,
        pushRef: { pendingPush: false, mpaNavigation: false, preserveCustomHistoryState: true },
      };
    case types.ACTION_REFRESH:
    case types.ACTION_SERVER_PATCH:
      return state;
    default:
      throw new Error(\`not in this build: router action \${action.type}\`);
  }
};
`;
const ROUTER_REDUCER_IMPORTS: Record<string, string[]> = {
  'router-reducer/router-reducer-types': [
    'ACTION_NAVIGATE',
    'ACTION_RESTORE',
    'ACTION_REFRESH',
    'ACTION_SERVER_PATCH',
    'ACTION_HMR_REFRESH',
  ],
  'router-reducer/create-href-from-url': ['createHrefFromUrl'],
};

export interface LeanBuild {
  files: Record<string, string>;
  browser: Record<string, string>;
  manifest: string;
}

interface Replacement {
  module: string;
  content: string;
}

const fileName = (module: string) => `${module.slice(module.lastIndexOf('/') + 1)}.js`;
const modulePath = (module: string) => `${COMPONENTS}/${module}.js`;

function readModule(nextDir: string, module: string): string {
  const path = join(nextDir, modulePath(module));
  if (!existsSync(path)) throw new Error(`missing module ${modulePath(module)} in ${nextDir}`);
  return readFileSync(path, 'utf8');
}

function namesMatching(source: string, pattern: RegExp): string[] {
  return Array.from(source.matchAll(pattern), (match) => match[1] as string);
}

function listedExports(nextDir: string, module: string): string[] {
  const names = namesMatching(readModule(nextDir, module), LISTED_EXPORT);
  const unique = [...new Set(names)].filter((name) => name !== DEFAULT_EXPORT).sort();
  if (unique.length === 0) throw new Error(`no export list found in ${modulePath(module)}`);
  return unique;
}

function allExports(nextDir: string, module: string): string[] {
  const source = readModule(nextDir, module);
  const defined = namesMatching(source, DEFINED_EXPORT).filter((name) => name !== MODULE_MARKER);
  const names = defined.length > 0 ? defined : namesMatching(source, LISTED_EXPORT);
  return [...new Set(names)].filter((name) => name !== DEFAULT_EXPORT);
}

function requireExports(nextDir: string, module: string, names: string[]): void {
  const present = allExports(nextDir, module);
  const absent = names.find((name) => !present.includes(name));
  if (absent) throw new Error(`missing export ${absent} in ${modulePath(module)}`);
}

function assertCovered(nextDir: string, module: string, covered: string[]): void {
  const extra = allExports(nextDir, module).filter((name) => !covered.includes(name));
  if (extra.length > 0) {
    throw new Error(`${extra.join(', ')} has no replacement for ${modulePath(module)}`);
  }
}

function routerReducer(nextDir: string): Replacement {
  const module = 'router-reducer/router-reducer';
  requireExports(nextDir, module, ['reducer']);
  assertCovered(nextDir, module, ['reducer']);
  for (const [imported, names] of Object.entries(ROUTER_REDUCER_IMPORTS)) {
    requireExports(nextDir, imported, names);
  }
  return { module, content: HEADER + ROUTER_REDUCER };
}

function links(nextDir: string): Replacement {
  const module = 'links';
  const lines = listedExports(nextDir, module).map(
    (name) => `exports.${name} = ${LINK_STATUS[name] ?? 'nothing'};\n`,
  );
  return { module, content: `${HEADER}const nothing = () => null;\n${lines.join('')}` };
}

function prefetch(nextDir: string): Replacement {
  const module = 'prefetch';
  const provided = ['prefetch', 'prefetchRoute'];
  requireExports(nextDir, module, provided);
  assertCovered(nextDir, module, provided);
  const lines = provided.map((name) => `exports.${name} = () => undefined;\n`);
  return { module, content: HEADER + lines.join('') };
}

function specifierFromLean(nextDir: string, sourceModule: string, specifier: string): string {
  const target = resolve(nextDir, COMPONENTS, dirname(sourceModule), specifier);
  const path = relative(join(nextDir, LEAN_DIR), target);
  return path.startsWith('..') ? path : `./${path}`;
}

function blockEnd(source: string, start: number): number {
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] !== '}') continue;
    depth -= 1;
    if (depth === 0) return index;
  }
  throw new Error(`unclosed "${LOCATION_BLOCK.trim()}" in ${modulePath(INITIAL_STATE)}`);
}

function withoutLocationBlock(source: string): string {
  const start = source.indexOf(LOCATION_BLOCK);
  if (start < 0) {
    throw new Error(`missing "${LOCATION_BLOCK.trim()}" in ${modulePath(INITIAL_STATE)}`);
  }
  return source.slice(0, start) + source.slice(blockEnd(source, start) + 1);
}

function initialRouterState(nextDir: string): Replacement {
  const trimmed = withoutLocationBlock(readModule(nextDir, INITIAL_STATE));
  if (!OPTIMISTIC_REQUIRE.test(trimmed)) {
    throw new Error(`missing require of ${OPTIMISTIC_BINDING} in ${modulePath(INITIAL_STATE)}`);
  }
  const withoutRequire = trimmed.replace(OPTIMISTIC_REQUIRE, '');
  if (withoutRequire.includes(OPTIMISTIC_BINDING)) {
    throw new Error(`${modulePath(INITIAL_STATE)} still uses ${OPTIMISTIC_BINDING}`);
  }
  const content = withoutRequire
    .replace(
      RELATIVE_REQUIRE,
      (_match, specifier: string) =>
        `require("${specifierFromLean(nextDir, INITIAL_STATE, specifier)}")`,
    )
    .replace(SOURCE_MAP_COMMENT, '');
  return { module: INITIAL_STATE, content };
}

function wholeFunction(source: string, module: string, name: string): string {
  const start = source.search(new RegExp(`\\n(?:async )?function ${name}\\(`));
  const end = source.indexOf('\n}\n', start);
  if (start < 0 || end < 0) {
    throw new Error(`missing function ${name} in ${modulePath(module)}`);
  }
  return source.slice(start + 1, end + '\n}\n'.length);
}

function assertNoUncopiedCall(source: string, code: string): void {
  const statements = code.replace(LINE_COMMENT, '');
  const helper = namesMatching(source, TOP_LEVEL_FUNCTION).find(
    (name) =>
      !COPIED_FUNCTIONS.includes(name) && new RegExp(`(?<![.\\w])${name}\\(`).test(statements),
  );
  if (helper) {
    throw new Error(`a copied function of ${modulePath(CACHE)} calls ${helper}, not copied`);
  }
}

function copiedRequires(nextDir: string, module: string, source: string, code: string): string {
  const bindings = [...new Set(namesMatching(code, /\b(_[a-z]\w+)\./g))].sort();
  const lines = bindings.map((binding) => {
    const pattern = new RegExp(`const ${binding} = [^\\n]*?${ANY_REQUIRE.source}`);
    const specifier = source.match(pattern)?.[1];
    if (!specifier) throw new Error(`missing require of ${binding} in ${modulePath(module)}`);
    const target = specifier.startsWith('.')
      ? specifierFromLean(nextDir, module, specifier)
      : specifier;
    return `const ${binding} = require("${target}");\n`;
  });
  return lines.join('');
}

function reachableFunctions(source: string): string[] {
  const declared = namesMatching(source, TOP_LEVEL_FUNCTION);
  const reached = [...RENDER_TREE_ROOTS];
  for (let next = 0; next < reached.length; next += 1) {
    const caller = reached[next] as string;
    const body = wholeFunction(source, RENDER_TREE, caller).replace(LINE_COMMENT, '');
    for (const name of declared) {
      if (!reached.includes(name) && new RegExp(`\\b${name}\\(`).test(body)) reached.push(name);
    }
  }
  return reached;
}

function assertBindingsCopied(source: string, body: string): void {
  const statements = body.replace(BLOCK_COMMENT, '').replace(LINE_COMMENT, '');
  const copied = namesMatching(body, TOP_LEVEL_BINDING);
  const absent = namesMatching(source, TOP_LEVEL_BINDING).find(
    (name) => !copied.includes(name) && new RegExp(`(?<![.\\w])${name}\\b`).test(statements),
  );
  if (absent) {
    throw new Error(`a copied function of ${modulePath(RENDER_TREE)} reads ${absent}, not copied`);
  }
}

function renderTree(nextDir: string): Replacement {
  const source = readModule(nextDir, RENDER_TREE).replace(COMMENT_END_BEFORE_DECLARATION, '\n*/\n');
  const code = reachableFunctions(source)
    .map((name) => wholeFunction(source, RENDER_TREE, name))
    .join('');
  const freshnessPolicy = source.match(FRESHNESS_POLICY)?.[0];
  if (!freshnessPolicy) {
    throw new Error(`missing FreshnessPolicy in ${modulePath(RENDER_TREE)}`);
  }
  const bindings = namesMatching(source, SINGLE_LINE_BINDING).filter(
    (line) => !line.includes('require('),
  );
  const copied = `${freshnessPolicy}${bindings.join('\n')}\n${code}`;
  const body = [
    copiedRequires(nextDir, RENDER_TREE, source, code),
    copied,
    ...RENDER_TREE_KEPT.map((name) => `exports.${name} = ${name};\n`),
  ].join('');
  assertBindingsCopied(source, body);
  return stubbed(nextDir, RENDER_TREE, body, RENDER_TREE_KEPT);
}

function stubbed(nextDir: string, module: string, body: string, kept: string[]): Replacement {
  requireExports(nextDir, module, kept);
  const name = fileName(module).replace('.js', '');
  const unused = listedExports(nextDir, module)
    .filter((exported) => !kept.includes(exported))
    .map((exported) => `exports.${exported} = unused;\n`);
  const thrower = `const unused = () => { throw new Error("not in this build: ${name}"); };\n`;
  return { module, content: HEADER + body + thrower + unused.join('') };
}

function segmentCache(nextDir: string): Replacement {
  const source = readModule(nextDir, CACHE);
  const code = COPIED_FUNCTIONS.map((name) => `\n${wholeFunction(source, CACHE, name)}`).join('');
  assertNoUncopiedCall(source, code);
  requireExports(nextDir, 'segment-cache/cache-map', ['EntryStatus']);
  const body = [
    copiedRequires(nextDir, CACHE, source, code),
    code,
    'exports.EntryStatus = require("../components/segment-cache/cache-map").EntryStatus;\n',
    'exports.segmentCacheMap = {};\n',
    ...COPIED_FUNCTIONS.map((name) => `exports.${name} = ${name};\n`),
  ].join('');
  return stubbed(nextDir, CACHE, body, CACHE_STUBBED);
}

function optimisticRoutes(nextDir: string): Replacement {
  const inert = ['discoverKnownRoute', 'resetKnownRoutes'];
  const body = inert.map((name) => `exports.${name} = () => undefined;\n`).join('');
  return stubbed(nextDir, 'segment-cache/optimistic-routes', body, inert);
}

function replacements(nextDir: string): Replacement[] {
  return [
    routerReducer(nextDir),
    links(nextDir),
    prefetch(nextDir),
    initialRouterState(nextDir),
    segmentCache(nextDir),
    optimisticRoutes(nextDir),
    stubbed(
      nextDir,
      'app-router-state',
      'exports.navigate = (state, url) => { window.location.assign(url); return state; };\n',
      ['navigate'],
    ),
    stubbed(nextDir, 'router-reducer/fetch-server-response', '', []),
    stubbed(
      nextDir,
      'segment-cache/scheduler',
      'exports.pingPrefetchScheduler = () => undefined;\n',
      ['pingPrefetchScheduler'],
    ),
    renderTree(nextDir),
  ];
}

function assertRequiresResolve(nextDir: string, content: string): void {
  for (const specifier of namesMatching(content, RELATIVE_REQUIRE)) {
    const target = resolve(nextDir, LEAN_DIR, specifier);
    if (!existsSync(target) && !existsSync(`${target}.js`)) {
      throw new Error(`missing module ${relative(nextDir, target)} in ${nextDir}`);
    }
  }
}

function withoutLongDashes(content: string): string {
  return content.replace(LINE_COMMENT, (comment) => comment.replace(LONG_DASH, ','));
}

function manifestWith(nextDir: string, browser: Record<string, string>): string {
  const manifest = JSON.parse(readFileSync(join(nextDir, MANIFEST), 'utf8'));
  const foreign = Object.keys(manifest.browser ?? {}).filter((key) => !(key in browser));
  if (foreign.length > 0) {
    throw new Error(`${MANIFEST} already has browser entries to keep: ${foreign.join(', ')}`);
  }
  return JSON.stringify({ ...manifest, browser }, null, 2);
}

export function renderLeanBuild(folder: string): LeanBuild {
  const nextDir = realpathSync(folder);
  const files: Record<string, string> = {};
  const browser: Record<string, string> = {};
  for (const { module, content } of replacements(nextDir)) {
    assertRequiresResolve(nextDir, content);
    files[fileName(module)] = withoutLongDashes(content);
    browser[`${PACKAGE_PREFIX}${modulePath(module)}`] =
      `${PACKAGE_PREFIX}${LEAN_DIR}/${fileName(module)}`;
  }
  return { files, browser, manifest: manifestWith(nextDir, browser) };
}

function replaceFile(path: string, content: string): void {
  rmSync(path, { force: true });
  writeFileSync(path, content);
}

export function writeLeanBuild(folder: string): LeanBuild {
  const build = renderLeanBuild(folder);
  mkdirSync(join(folder, LEAN_DIR), { recursive: true });
  for (const [name, content] of Object.entries(build.files)) {
    replaceFile(join(folder, LEAN_DIR, name), content);
  }
  replaceFile(join(folder, MANIFEST), build.manifest);
  return build;
}

if (isMain(import.meta.url)) {
  const folder = process.argv[2];
  if (!folder) {
    console.error(USAGE);
    process.exit(FAILURE_EXIT_CODE);
  }
  const { files } = writeLeanBuild(folder);
  console.log(`${Object.keys(files).length} client modules replaced in ${folder}`);
}
