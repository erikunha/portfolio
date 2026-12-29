import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { TEST_SOURCE } from './check-comments.ts';

const runFile = promisify(execFile);

const TOOL_ROOT = join(import.meta.dirname, '..', '..');
const BIOME_BIN = join(TOOL_ROOT, 'node_modules', '.bin', 'biome');
const SCANNED_ROOTS = [
  'app',
  'components',
  'content',
  'design-system',
  'evals',
  'features',
  'lib',
  'scripts',
];
const COUNT_PREFIX = 'biome/';
const BYTES_PER_KIB = 1024;
const BYTES_PER_MIB = BYTES_PER_KIB * BYTES_PER_KIB;
const OUTPUT_BUFFER_MIB = 256;
const OUTPUT_BUFFER = OUTPUT_BUFFER_MIB * BYTES_PER_MIB;
const COGNITIVE_LIMIT = 15;
const PARAMETER_LIMIT = 4;
const FUNCTION_LINE_LIMIT = 50;

interface CountedRule {
  readonly group: string;
  readonly name: string;
  readonly options?: Record<string, number>;
}

const COUNTED_RULES: readonly CountedRule[] = [
  { group: 'style', name: 'noMagicNumbers' },
  {
    group: 'complexity',
    name: 'noExcessiveCognitiveComplexity',
    options: { maxAllowedComplexity: COGNITIVE_LIMIT },
  },
  { group: 'complexity', name: 'useMaxParams', options: { max: PARAMETER_LIMIT } },
  {
    group: 'complexity',
    name: 'noExcessiveLinesPerFunction',
    options: { maxLines: FUNCTION_LINE_LIMIT },
  },
  { group: 'complexity', name: 'noVoid' },
];

interface Diagnostic {
  category: string;
  location: { path: string | { file?: string } };
}

type Rules = Record<string, Record<string, unknown>>;

function countingConfig(root: string): string {
  const config = JSON.parse(readFileSync(join(root, 'biome.json'), 'utf8'));
  config.vcs = { enabled: false };
  config.assist = { enabled: false };
  delete config.plugins;
  config.linter ??= {};
  config.linter.rules ??= {};
  const rules = config.linter.rules as Rules;
  for (const rule of COUNTED_RULES) {
    rules[rule.group] ??= {};
    const group = rules[rule.group] as Record<string, unknown>;
    group[rule.name] =
      rule.options === undefined ? 'error' : { level: 'error', options: rule.options };
  }
  return JSON.stringify(config);
}

const fileOf = (diagnostic: Diagnostic): string => {
  const { path } = diagnostic.location;
  return typeof path === 'string' ? path : (path.file ?? '');
};

export async function biomeCounts(root: string): Promise<Record<string, number>> {
  const scratch = mkdtempSync(join(tmpdir(), 'biome-counts-'));
  try {
    writeFileSync(join(scratch, 'biome.json'), countingConfig(root));
    const targets = SCANNED_ROOTS.filter((dir) => existsSync(join(root, dir)));
    const only = COUNTED_RULES.map((rule) => `--only=${rule.group}/${rule.name}`);
    let stdout = '';
    try {
      ({ stdout } = await runFile(
        BIOME_BIN,
        [
          'lint',
          `--config-path=${scratch}`,
          '--reporter=json',
          '--max-diagnostics=none',
          ...only,
          ...targets,
        ],
        {
          cwd: root,
          encoding: 'utf8',
          maxBuffer: OUTPUT_BUFFER,
        },
      ));
    } catch (error) {
      stdout = String((error as { stdout?: string }).stdout ?? '');
    }
    const diagnostics = (JSON.parse(stdout) as { diagnostics: Diagnostic[] }).diagnostics;
    return Object.fromEntries(
      COUNTED_RULES.map((rule) => [
        `${COUNT_PREFIX}${rule.name}`,
        diagnostics.filter(
          (diagnostic) =>
            diagnostic.category === `lint/${rule.group}/${rule.name}` &&
            !TEST_SOURCE.test(fileOf(diagnostic)),
        ).length,
      ]),
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
