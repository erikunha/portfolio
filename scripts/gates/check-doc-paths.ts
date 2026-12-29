import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMain } from '../lib/is-main.ts';

const ROOT_ARG_INDEX = 2;
const SUCCESS_EXIT_CODE = 0;
const FAILURE_EXIT_CODE = 1;
const GIT_NOTHING_IGNORED = 1;
const IGNORE_FIELDS = 4;
const GIT_MAX_BUFFER = 67_108_864;

const LIVING_DOC =
  /^(?:(?:AGENTS|CLAUDE|STANDARDS|REVIEW|ARCHITECTURE|CONTRIBUTING|README)\.md|docs\/(?!policy-test-ledger\.md)[^/]+\.md|(?:docs\/handbook|\.claude|\.agents)\/.+\.md)$/;
const TOP_FOLDERS = new Set([
  '__tests__',
  '.agents',
  '.claude',
  '.codex',
  '.github',
  '.husky',
  '.semgrep',
  '.vscode',
  'app',
  'components',
  'content',
  'design-system',
  'docs',
  'evals',
  'features',
  'lib',
  'patches',
  'public',
  'scripts',
  'tests',
]);
const OMITTED_EXTENSIONS = ['', '.ts', '.tsx'];
const FENCE = /^\s*(?:```|~~~)/;
const CODE_SPAN = /`([^`]+)`/g;
const SUFFIX = /(?:#.*|(?::\d+(?:-\d+)?)+)?[.,;:]*$/;
const NOT_A_LITERAL_PATH = /[*<{$|…]|\.\./;

interface Citation {
  file: string;
  line: number;
  path: string;
}

function livingDocs(root: string): string[] {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: GIT_MAX_BUFFER,
  })
    .split('\0')
    .filter((file) => LIVING_DOC.test(file))
    .filter(
      (file) => existsSync(join(root, file)) && !lstatSync(join(root, file)).isSymbolicLink(),
    );
}

function citations(root: string, file: string): Citation[] {
  let fenced = false;
  return readFileSync(join(root, file), 'utf8')
    .split('\n')
    .flatMap((text, index) => {
      if (FENCE.test(text)) fenced = !fenced;
      if (fenced) return [];
      return [...text.matchAll(CODE_SPAN)].flatMap((span) =>
        (span[1] ?? '')
          .split(/\s+/)
          .map((token) => token.replace(SUFFIX, ''))
          .filter((path) => path.includes('/') && TOP_FOLDERS.has(path.split('/')[0] ?? ''))
          .filter((path) => !NOT_A_LITERAL_PATH.test(path))
          .map((path) => ({ file, line: index + 1, path })),
      );
    });
}

const exists = (root: string, path: string): boolean =>
  OMITTED_EXTENSIONS.some((extension) => existsSync(join(root, `${path}${extension}`)));

function ignoredByTheRepository(root: string, paths: string[]): Set<string> | undefined {
  const result = spawnSync(
    'git',
    ['-c', 'core.excludesFile=/dev/null', 'check-ignore', '--verbose', '-z', '--stdin'],
    { cwd: root, encoding: 'utf8', input: paths.join('\0'), maxBuffer: GIT_MAX_BUFFER },
  );
  if (result.status !== 0 && result.status !== GIT_NOTHING_IGNORED) {
    console.error(`✗ doc-paths: git check-ignore failed: ${result.stderr}`);
    return undefined;
  }
  const fields = result.stdout.split('\0');
  const ignored = new Set<string>();
  for (let start = 0; start + IGNORE_FIELDS <= fields.length; start += IGNORE_FIELDS) {
    const [source = '', , pattern = '', path = ''] = fields.slice(start, start + IGNORE_FIELDS);
    if (source.endsWith('.gitignore') && !pattern.startsWith('!')) ignored.add(path);
  }
  return ignored;
}

export function checkDocPaths(rootArgument: string | undefined): number {
  const root = resolve(rootArgument ?? process.cwd());
  const cited = livingDocs(root).flatMap((file) => citations(root, file));
  const absent = cited.filter(({ path }) => !exists(root, path));
  const ignored = ignoredByTheRepository(
    root,
    absent.map(({ path }) => path),
  );
  if (ignored === undefined) return FAILURE_EXIT_CODE;
  const misses = absent.filter(({ path }) => !ignored.has(path));

  if (cited.length === 0) {
    console.error('✗ doc-paths: 0 paths checked. A gate that reads nothing proves nothing.');
    return FAILURE_EXIT_CODE;
  }
  if (misses.length === 0) {
    console.log(`✓ doc-paths: ${cited.length} paths checked, 0 missing`);
    return SUCCESS_EXIT_CODE;
  }
  console.error(`✗ doc-paths: ${cited.length} paths checked, ${misses.length} missing:`);
  for (const { file, line, path } of misses) console.error(`  ${file}:${line}: ${path}`);
  console.error('  Cite the path as it is now, or drop the claim.');
  return FAILURE_EXIT_CODE;
}

if (isMain(import.meta.url)) process.exit(checkDocPaths(process.argv[ROOT_ARG_INDEX]));
