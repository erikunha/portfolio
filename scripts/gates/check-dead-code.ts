import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMain } from '../lib/is-main.ts';

const TEST_FILES = [
  '**/*.{test,spec,e2e}.{ts,tsx}',
  '**/*.{contract,fake,setup}.{ts,tsx}',
  '**/__tests__/**',
  'tests/**',
];
const TEST_SUPPORT =
  /(^|\/)(__tests__|tests|testing|fixtures)\/|\.(test|spec|e2e|contract|fake|setup)\.|^(playwright|vitest)[.\w-]*\.config\./;
const TEST_BLIND_KINDS: ReadonlySet<string> = new Set([
  'files',
  'dependencies',
  'exports',
  'types',
  'enumMembers',
  'namespaceMembers',
]);
const NOT_A_KIND: ReadonlySet<string> = new Set(['file', 'owners']);
const KNIP_BIN = join(import.meta.dirname, '../../node_modules/knip/bin/knip.js');
const KNIP_ISSUES_FOUND = 1;
const KNIP_OUTPUT_LIMIT = 67_108_864;

interface KnipConfig {
  readonly entry?: readonly string[];
  readonly project?: readonly string[];
}

interface KnipEntry {
  readonly name: string;
}

interface KnipReport {
  readonly issues: readonly Readonly<Record<string, unknown>>[];
}

interface Finding {
  readonly file: string;
  readonly kind: string;
  readonly name: string;
}

const names = (value: unknown): string[] =>
  (value as readonly (KnipEntry | readonly KnipEntry[])[]).map((item) =>
    [item]
      .flat()
      .map((entry) => entry.name)
      .join(' = '),
  );

function runKnip(root: string, extra: readonly string[]): Finding[] {
  const run = spawnSync(
    process.execPath,
    [KNIP_BIN, '--no-progress', '--reporter', 'json', ...extra],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: KNIP_OUTPUT_LIMIT,
      env: { ...process.env, STRYKER_SHARD_FILES: '[]' },
    },
  );
  if (run.stdout === '' || (run.status !== 0 && run.status !== KNIP_ISSUES_FOUND)) {
    throw new Error(`knip did not finish: ${run.error?.message ?? run.stderr}`);
  }
  const report = JSON.parse(run.stdout) as KnipReport;
  return report.issues.flatMap((issue) =>
    Object.entries(issue)
      .filter(([kind]) => !NOT_A_KIND.has(kind))
      .flatMap(([kind, value]) =>
        names(value).map((name) => ({ file: String(issue.file), kind, name })),
      ),
  );
}

function withoutTests(config: KnipConfig): KnipConfig {
  return {
    ...config,
    entry: (config.entry ?? []).filter((pattern) => !pattern.includes('.e2e.')),
    project: [...(config.project ?? []), ...TEST_FILES.map((pattern) => `!${pattern}`)],
    ...{ vitest: false, playwright: false, ignoreExportsUsedInFile: true },
  };
}

function findingsWithoutTests(root: string): Finding[] {
  const config = JSON.parse(readFileSync(join(root, 'knip.json'), 'utf8')) as KnipConfig;
  const directory = mkdtempSync(join(tmpdir(), 'knip-without-tests-'));
  try {
    const path = join(directory, 'knip.json');
    writeFileSync(path, JSON.stringify(withoutTests(config)));
    return runKnip(root, ['--config', path]).filter(
      (finding) => TEST_BLIND_KINDS.has(finding.kind) && !TEST_SUPPORT.test(finding.file),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function deadCode(root: string): string[] {
  const findings = [...runKnip(root, []), ...findingsWithoutTests(root)];
  const lines = findings.map(({ file, kind, name }) => `${file}: ${kind}: ${name}`);
  return [...new Set(lines)].sort();
}

if (isMain(import.meta.url)) {
  const lines = deadCode(process.cwd());
  if (lines.length > 0) {
    process.stderr.write(`${lines.join('\n')}\n\ncheck-dead-code: ${lines.length} finding(s)\n`);
    process.exitCode = 1;
  }
}
