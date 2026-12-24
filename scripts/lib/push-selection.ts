import { gitText } from './git.ts';

export interface ChangedFile {
  status: string;
  path: string;
}

export type Classification =
  { kind: 'module' } | { kind: 'read' } | { kind: 'full'; reason: string };

export interface RefUpdate {
  localSha: string;
  remoteSha: string;
  remoteRef: string;
}

export type Range = { kind: 'changes'; files: ChangedFile[] } | { kind: 'full'; reason: string };

export interface SpecLists {
  all: readonly string[];
  policy: readonly string[];
  changed: readonly string[];
  reading: readonly string[];
}

interface SelectedRun {
  mode: 'selected';
  files: string[];
  total: number;
  reasons: { changed: number; policy: number; reading: number };
}

export type Selection = SelectedRun | { mode: 'full'; reason: string };

const PLAIN_STATUSES: readonly string[] = ['A', 'M'];
const UNTRACKED_STATUS = '??';
const DELETED_FLAG = 'D';
const ADDED_FLAG = 'A';
const PORCELAIN_PATH_OFFSET = 3;
const NUL = '\0';
const DEFAULT_BASE_REF = 'origin/main';
const ZERO_SHA = /^0+$/;
const FIELD_SEPARATOR = /\s+/;
const LOCAL_SHA_FIELD = 1;
const REMOTE_REF_FIELD = 2;
const REMOTE_SHA_FIELD = 3;

const LEDGER_PATTERN = /git grep -lE "([^\n]+?)" --/;
export const LEDGER_PATH = 'docs/policy-test-ledger.md';
const EXTRA_READER_PATTERNS: readonly string[] = [
  `(from |import\\(|require\\()["'](node:)?(fs|child_process)`,
  `import\\([^'"]`,
  'import\\.meta\\.glob',
];
const SOURCE_PATHSPECS = ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'].map(
  (extension) => `*.${extension}`,
);

const PLAYWRIGHT_FILE = /^tests\/(?:.*\.spec\.ts|.*-snapshots\/.*\.png)$/;
const TEST_FILE = /\.test\.(?:ts|tsx|mjs)$/;
const SUPPORT_FOLDER = /(?:^|\/)(?:tests|__tests__|__mocks__)\//;

const FULL_RULES: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /(?:^|\/)package\.json$/, reason: 'a package manifest' },
  {
    pattern: /^(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|\.nvmrc)$/,
    reason: 'the lockfile or the toolchain',
  },
  { pattern: /(?:^|\/)tsconfig[^/]*\.json$/, reason: 'a TypeScript config' },
  { pattern: /(?:^|\/)[^/]+\.config(?:\.d)?\.(?:ts|mts|js|mjs|cjs)$/, reason: 'a tool config' },
  {
    pattern:
      /^(?:scripts\/ci\/verify(?:-push)?\.ts|scripts\/lib\/(?:push-selection|git|is-main)\.ts|scripts\/gates\/manifest\.ts|docs\/policy-test-ledger\.md)$/,
    reason: 'the selector or an input it reads',
  },
];

const READ_PATTERNS: readonly RegExp[] = [
  /\.mdx?$/,
  /^(?:docs|public|\.github|\.husky)\//,
  /^(?:app|components|features|design-system)\/.*\.css$/,
];

const MODULE_PATTERNS: readonly RegExp[] = [
  /^(?:app|components|features|lib|content|design-system|evals|scripts)\/.*\.(?:ts|tsx|mjs|js|json)$/,
  /^[^/]+\.(?:ts|tsx)$/,
];

const matches = (patterns: readonly RegExp[], path: string): boolean =>
  patterns.some((pattern) => pattern.test(path));

export function classifyChange({ status, path }: ChangedFile): Classification {
  if (!PLAIN_STATUSES.includes(status)) {
    return { kind: 'full', reason: 'a deleted, renamed or retyped file' };
  }
  const rule = FULL_RULES.find(({ pattern }) => pattern.test(path));
  if (rule) return { kind: 'full', reason: rule.reason };
  if (PLAYWRIGHT_FILE.test(path)) return { kind: 'read' };
  if (SUPPORT_FOLDER.test(path) && !TEST_FILE.test(path)) {
    return { kind: 'full', reason: 'a test setup file, helper or fixture' };
  }
  if (TEST_FILE.test(path)) return { kind: 'module' };
  if (matches(READ_PATTERNS, path)) return { kind: 'read' };
  if (matches(MODULE_PATTERNS, path)) return { kind: 'module' };
  return { kind: 'full', reason: 'a path no rule classifies' };
}

export function fullReasonFor(files: readonly ChangedFile[]): string | undefined {
  for (const file of files) {
    const verdict = classifyChange(file);
    if (verdict.kind === 'full') return `${file.path}: ${verdict.reason}`;
  }
  return undefined;
}

export function parseRefUpdates(input: string): RefUpdate[] {
  return input
    .split('\n')
    .map((line) => line.trim().split(FIELD_SEPARATOR))
    .filter((fields) => fields.length > REMOTE_SHA_FIELD)
    .map((fields) => ({
      localSha: fields[LOCAL_SHA_FIELD] ?? '',
      remoteSha: fields[REMOTE_SHA_FIELD] ?? '',
      remoteRef: fields[REMOTE_REF_FIELD] ?? '',
    }))
    .filter(({ localSha }) => !ZERO_SHA.test(localSha));
}

interface Repo {
  cwd: string;
}

const commitOf = (revision: string, { cwd }: Repo): string =>
  gitText(['rev-parse', '--verify', '--quiet', `${revision}^{commit}`], { cwd });

const nulFields = (args: string[], { cwd }: Repo): string[] =>
  gitText(args, { cwd, trim: false, strictUtf8: true }).split(NUL).filter(Boolean);

function committedChanges(base: string, commit: string, repo: Repo): ChangedFile[] {
  const fields = nulFields(['diff', '--name-status', '-z', '--no-renames', base, commit], repo);
  const files: ChangedFile[] = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    files.push({ status: fields[index] ?? '', path: fields[index + 1] ?? '' });
  }
  return files;
}

function workingStatus(flags: string): string {
  if (flags === UNTRACKED_STATUS) return ADDED_FLAG;
  if (flags.includes(DELETED_FLAG)) return DELETED_FLAG;
  return flags.trim().charAt(0);
}

function uncommittedChanges(repo: Repo): ChangedFile[] {
  const args = ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'];
  return nulFields(args, repo).map((entry) => ({
    status: workingStatus(entry.slice(0, PORCELAIN_PATH_OFFSET - 1)),
    path: entry.slice(PORCELAIN_PATH_OFFSET),
  }));
}

function mergeFiles(files: readonly ChangedFile[]): ChangedFile[] {
  const byPath = new Map<string, ChangedFile>();
  for (const file of files) {
    const known = byPath.get(file.path);
    if (!known || PLAIN_STATUSES.includes(known.status)) byPath.set(file.path, file);
  }
  return [...byPath.values()].sort((left, right) => left.path.localeCompare(right.path));
}

const baseFor = (commit: string, remoteSha: string | undefined, repo: Repo): string =>
  remoteSha === undefined || ZERO_SHA.test(remoteSha)
    ? gitText(['merge-base', DEFAULT_BASE_REF, commit], { cwd: repo.cwd })
    : commitOf(remoteSha, repo);

export function resolveRange(updates: readonly RefUpdate[] | null, repo: Repo): Range {
  if (updates?.length === 0) return { kind: 'full', reason: 'git passed no pushed ref' };
  try {
    const head = commitOf('HEAD', repo);
    const files: ChangedFile[] = [];
    for (const update of updates ?? [{ localSha: head, remoteSha: undefined }]) {
      const commit = commitOf(update.localSha, repo);
      if (commit !== head) {
        return {
          kind: 'full',
          reason: 'a pushed commit is not the checked-out HEAD, and tests run on the checkout',
        };
      }
      files.push(...committedChanges(baseFor(commit, update.remoteSha, repo), commit, repo));
    }
    return { kind: 'changes', files: mergeFiles([...files, ...uncommittedChanges(repo)]) };
  } catch (error) {
    const detail = error instanceof Error ? error.message.trim() : String(error);
    return { kind: 'full', reason: `the pushed range cannot be resolved (${detail})` };
  }
}

export function readerPattern(ledger: string): string {
  const pattern = LEDGER_PATTERN.exec(ledger)?.[1];
  if (!pattern) throw new Error(`${LEDGER_PATH} no longer holds the reader pattern`);
  return pattern;
}

export function readerFiles(pattern: string, { cwd }: Repo): string[] {
  const patterns = [pattern, ...EXTRA_READER_PATTERNS].flatMap((entry) => ['-e', entry]);
  return nulFields(['grep', '--untracked', '-z', '-lE', ...patterns, '--', ...SOURCE_PATHSPECS], {
    cwd,
  }).sort((left, right) => left.localeCompare(right));
}

export function selectionFrom({ all, policy, changed, reading }: SpecLists): Selection {
  if (policy.length === 0) {
    return { mode: 'full', reason: 'the policy project listed no test file' };
  }
  const graph = new Set(changed);
  const always = new Set(policy.filter((file) => !graph.has(file)));
  const reads = new Set(reading.filter((file) => !graph.has(file) && !always.has(file)));
  return {
    mode: 'selected',
    files: [...new Set([...graph, ...always, ...reads])].sort((left, right) =>
      left.localeCompare(right),
    ),
    total: new Set(all).size,
    reasons: { changed: graph.size, policy: always.size, reading: reads.size },
  };
}

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

export function uncommittedWarning(repo: Repo): string[] {
  const paths = uncommittedChanges(repo).map((file) => file.path);
  if (paths.length === 0) return [];
  return [
    `Warning: ${plural(paths.length, 'uncommitted file')}. The checks read the working tree, and the push does not carry:`,
    ...paths.map((path) => `  ${path}`),
  ];
}

export function summaryLines(
  selection: Selection,
  run: { changedFiles: number; suiteRan: boolean; notRun?: boolean },
): string[] {
  const blocker = run.notRun ? 'the heavy lock was not free in time' : 'a static gate failed first';
  const skipped = run.suiteRan ? [] : [`No unit test ran, because ${blocker}.`];
  if (selection.mode === 'full') {
    return [
      `Mode: full. ${selection.reason}`,
      ...skipped,
      'Run `pnpm ci:full` before a pull request. CI runs every test.',
    ];
  }
  const { files, total, reasons } = selection;
  return [
    `Mode: selected. ${files.length} of ${total} unit test files for ${plural(run.changedFiles, 'changed file')}.`,
    `  ${reasons.changed} import a changed file or are one`,
    `  ${reasons.policy} more are in the policy project, which always runs`,
    `  ${reasons.reading} more read files or spawn processes, or import a module that does`,
    ...skipped,
    'Coverage thresholds were not checked, because they cannot apply to a partial run.',
    'This selected run does not replace `pnpm ci:full` before a pull request. CI runs every test.',
  ];
}
