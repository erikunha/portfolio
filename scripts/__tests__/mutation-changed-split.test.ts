import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  instrumentedMutants,
  type LineRange,
  splitSource,
} from '@/scripts/gates/mutation-changed-split.ts';

const SPLIT_TIMEOUT_MS = 60_000;
const FINEST_LIMIT = 1;
const configUrl = new URL('../gates/stryker-changed.config.mjs', import.meta.url).href;
const PRINT_MUTATE = `const { default: config } = await import(${JSON.stringify(configUrl)});
process.stdout.write(JSON.stringify(config.mutate));`;
const projectReader = new URL(
  'dist/src/fs/project-reader.js',
  import.meta.resolve('@stryker-mutator/core/package.json'),
).href;

function changedMutate(files: string[], lines: string): string[] {
  const printed = execFileSync(process.execPath, ['--input-type=module', '-e', PRINT_MUTATE], {
    encoding: 'utf8',
    stdio: 'pipe',
    env: {
      ...process.env,
      STRYKER_CHANGED_RUN_DIR: '/reports',
      STRYKER_CHANGED_FILES: JSON.stringify(files),
      STRYKER_CHANGED_SANDBOX: '/sandbox',
      STRYKER_CHANGED_LINES: lines,
    },
  });
  return JSON.parse(printed) as string[];
}

async function strykerSelection(mutate: string[], candidates: string[]) {
  const { ProjectReader } = await import(projectReader);
  const quiet = () => undefined;
  const reader = new ProjectReader(
    {},
    { warn: quiet, info: quiet, debug: quiet },
    {
      mutate,
      ignorePatterns: [],
      htmlReporter: { fileName: 'r.html' },
      jsonReporter: { fileName: 'r.json' },
    },
  );
  const described: Record<string, { mutate: boolean | object[] }> = reader.resolveFileDescriptions(
    candidates.map((candidate) => resolve(candidate)),
  );
  return Object.entries(described).filter(([, { mutate }]) => mutate !== false);
}

async function mutantsOfPart(file: string, content: string, lines: string) {
  const [selected, ...others] = await strykerSelection([`${file}:${lines}`], [file]);
  expect(others).toEqual([]);
  return instrumentedMutants(file, content, selected?.[1].mutate as true | object[]);
}

function identities(mutants: Awaited<ReturnType<typeof instrumentedMutants>>): string[] {
  return mutants
    .map((mutant) => JSON.stringify([mutant.mutatorName, mutant.replacement, mutant.location]))
    .sort();
}

function tiles(parts: LineRange[], lines: number): void {
  expect(parts[0]?.start).toBe(1);
  expect(parts.at(-1)?.end).toBe(lines);
  for (const [index, part] of parts.slice(1).entries()) {
    expect(part.start).toBe((parts[index]?.end ?? 0) + 1);
  }
}

async function provesEveryMutant(file: string, content: string, limit: number): Promise<number> {
  const { source, parts } = await splitSource(file, content, limit);
  const whole = identities(await instrumentedMutants(file, content, true));
  const union: string[] = [];
  for (const part of parts) {
    const found = identities(await mutantsOfPart(file, content, `${part.start}-${part.end}`));
    expect(found.length, `${file} lines ${part.start}-${part.end}`).toBe(part.mutants);
    union.push(...found);
  }
  tiles(parts, source.lines);
  expect(union.sort()).toEqual(whole);
  return parts.length;
}

function adder(name: string): string {
  return `export function ${name}(a: number, b: number) {\n  return a + b;\n}`;
}

describe('the cuts of a large file', () => {
  it.each([
    'features/links/model/qr.ts',
    'features/ask/server/preflight.ts',
    'evals/ask/run-evaluation.ts',
    'features/measured/server/lighthouse-scores.ts',
  ])(
    'lose and repeat no mutant of %s, even cut at every statement',
    async (file) => {
      const content = readFileSync(file, 'utf8');

      expect(await provesEveryMutant(file, content, FINEST_LIMIT)).toBeGreaterThan(5);
    },
    SPLIT_TIMEOUT_MS,
  );

  it('keep each part of a large file under the limit', { timeout: SPLIT_TIMEOUT_MS }, async () => {
    const file = 'features/links/model/qr.ts';
    const content = readFileSync(file, 'utf8');
    const limit = Math.ceil((await instrumentedMutants(file, content, true)).length / 4);

    const { parts } = await splitSource(file, content, limit);

    expect(parts.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...parts.map((part) => part.mutants))).toBeLessThanOrEqual(limit);
    expect(await provesEveryMutant(file, content, limit)).toBe(parts.length);
  });

  it('would lose a mutant if a cut went through a statement', async () => {
    const content = adder('one');

    const upper = await mutantsOfPart('lib/one.ts', content, '1-2');
    const lower = await mutantsOfPart('lib/one.ts', content, '3-3');

    expect(await instrumentedMutants('lib/one.ts', content, true)).toHaveLength(2);
    expect([...upper, ...lower].map((mutant) => mutant.mutatorName)).toEqual([
      'ArithmeticOperator',
    ]);
  });

  it('keeps statements that share a line in one part', async () => {
    const content = [
      'export const first = (a: number) => a + 1; export const second = (a: number) => {',
      '  return a - 1;',
      '}; export const third = (a: number) => a * 2;',
      adder('fourth'),
    ].join('\n');

    const { parts } = await splitSource('lib/shared.ts', content, FINEST_LIMIT);

    expect(parts.map(({ start, end }) => [start, end])).toEqual([
      [1, 3],
      [4, 6],
    ]);
    await provesEveryMutant('lib/shared.ts', content, FINEST_LIMIT);
  });

  it('balances the parts instead of filling the first ones', async () => {
    const content = Array.from({ length: 6 }, (_, i) => adder(`add${i}`)).join('\n');
    const each = (await instrumentedMutants('lib/six.ts', adder('one'), true)).length;

    const { parts } = await splitSource('lib/six.ts', content, each * 5);

    expect(parts.map((part) => part.mutants)).toEqual([each * 3, each * 3]);
  });

  it('keeps one statement above the limit whole, next to the others', async () => {
    const big = `export function big(a: number) {\n${'  a = a + 1;\n'.repeat(4)}  return a;\n}`;
    const content = [adder('small'), big, adder('last')].join('\n');

    const { parts } = await splitSource('lib/big.ts', content, 3);

    expect(parts).toHaveLength(3);
    expect(parts[1]?.mutants).toBeGreaterThan(3);
    await provesEveryMutant('lib/big.ts', content, 3);
  });

  it('leaves a file whole when it fits the limit', async () => {
    const content = [adder('one'), adder('two')].join('\n');

    const { source, parts } = await splitSource('lib/small.ts', content);

    expect(parts).toEqual([{ file: 'lib/small.ts', start: 1, end: source.lines, mutants: 4 }]);
  });

  it('does not cut a file whose Stryker comments reach past their statement', async () => {
    const content = [adder('one'), '// Stryker disable all', adder('two'), adder('three')].join(
      '\n',
    );

    const { parts } = await splitSource('lib/disabled.ts', content, FINEST_LIMIT);

    expect(parts).toHaveLength(1);
  });

  it('counts a file of declarations as one part with no mutant', async () => {
    const { parts } = await splitSource('lib/types.d.ts', 'export type Value = number;\n');

    expect(parts).toEqual([{ file: 'lib/types.d.ts', start: 1, end: 2, mutants: 0 }]);
  });
});

describe('the line range in the Stryker configuration', { timeout: SPLIT_TIMEOUT_MS }, () => {
  it('selects only the literal file when its name holds glob characters', async () => {
    const file = 'lib/with{a,b}[1].ts';

    const selected = await strykerSelection(changedMutate([file], '2-4'), [
      file,
      'lib/witha1.ts',
      'lib/withb1.ts',
    ]);

    expect(selected).toEqual([
      [
        resolve(file),
        {
          mutate: [{ start: { line: 1, column: 0 }, end: { line: 3, column: expect.any(Number) } }],
        },
      ],
    ]);
  });

  it('adds the range after the file, and nothing without a range', () => {
    expect(changedMutate(['lib/a.ts'], '2-4')).toEqual(['lib/a.ts:2-4']);
    expect(changedMutate(['lib/a.ts'], '')).toEqual(['lib/a.ts']);
  });

  it.each(['1', '0-4', 'a-b', '2-4,6-8'])('refuses the range %j', (lines) => {
    expect(() => changedMutate(['lib/a.ts'], lines)).toThrow('STRYKER_CHANGED_LINES');
  });

  it('refuses one range for two files', () => {
    expect(() => changedMutate(['lib/a.ts', 'lib/b.ts'], '1-4')).toThrow('STRYKER_CHANGED_LINES');
  });
});
